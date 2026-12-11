// 헤더의 가격 시각, 자료를 받은 시각, 장 일정은 서로 다른 증거다. 조회 성공만으로 체결이 새로 생기지는 않는다.
import { fmt } from './dom.js';
import { marketOf, normalizeSymbol } from '../data/api.js';

const DAY = 86400, KST = 9 * 3600, MIN = 60;
const valid = t => Number.isFinite(t) && t > 0 && t < 8640000000000;
const tail = a => a && a[a.length - 1];
const example = b => b.meta?.quoteTimeKind === 'example' || b.evidenceKind === 'example';
const lastBar = b => tail(b.tRaw || b.t);
const stockZone = { KR: 'Asia/Seoul', US: 'America/New_York' };
const local = (t, b, now) => {
  const tz = b.meta?.exchangeTimezoneName, off = b.gmtoffset || 0;
  if (tz) { const dt = fmt.at(t, tz); return now - t > 180 * DAY ? dt.slice(0, 10) : dt.slice(5); }
  return now - t > 180 * DAY ? fmt.date(t, off) : fmt.dt(t, off);
};

// 기존 quoteStamp() 사용처(일지 포함)의 문구는 유지한다. future 에는 '방금'을 붙이지 않는다.
export function quoteStamp(b, now = Date.now() / 1000) {
  const m = b.meta || {};
  let kind, at, label, title;
  if (example(b)) {
    kind = 'example'; at = m.regularMarketTime ?? b.lastTime; label = '예시 기준'; title = '지어낸 시세의 기준 시각입니다. 실제 체결이 아닙니다.';
  } else if (m.quoteTimeKind === 'reference') {
    // 체험판이 넣는 임의의 16시를 발표·체결 시각으로 쓰지 않는다.
    kind = 'reference'; at = b.interval === '1d' ? lastBar(b) ?? b.lastTime : b.lastTime; label = '자료 기준일'; title = '공식 자료의 기준일입니다. 체결 시각이 아닙니다.';
  } else if (b.live) {
    kind = 'source'; at = b.live.time; label = '시세 시각'; title = `이 값은 ${b.live.source || '시세 제공처'}에서 받습니다. 제공처의 시세 시각이며 개별 체결 시각은 아닙니다.`;
  } else if (valid(m.regularMarketTime) && !(b.emptyLast && !Number.isFinite(m.regularMarketPrice))) {
    kind = 'trade'; at = m.regularMarketTime; label = '마지막 체결'; title = '시세 제공처가 알려 준 마지막 체결 시각(거래소 현지 시각)';
  } else if (valid(m.quoteReceivedAt)) {
    kind = 'receipt'; at = m.quoteReceivedAt; label = '최근 조회'; title = '거래소의 캔들 응답을 받은 한국 시각입니다. 체결 시각은 제공되지 않습니다.';
  } else {
    kind = 'bar'; at = lastBar(b) ?? b.lastTime; label = '마지막 봉'; title = '체결 시각이 없어 마지막 봉의 기준 시각만 표시합니다.';
  }
  if (!valid(at)) return { kind, text: `${kind === 'example' ? '예시 기준' : kind === 'reference' ? '자료 기준일' : '시세 시각'} 미제공`, title };
  const off = b.gmtoffset || 0, future = kind === 'reference' ? fmt.date(at, off) > fmt.date(now, off) : at > now;
  const text = label + ' ' + (kind === 'reference' ? fmt.date(at, off) : kind === 'receipt' ? `${now - at > 180 * DAY ? fmt.date(at, KST) : fmt.dt(at, KST)} KST` : local(at, b, now));
  return { kind, text, title, time: at, future, at: !future && ['source', 'trade', 'receipt'].includes(kind) ? at : undefined };
}

// getBars 의 symbol 은 요청 기호, meta.symbol 은 제공처의 기호. 둘 중 하나라도 다른 종목이면 버린다.
export function quoteValues(b, symbol) {
  const m = b.meta || {}, sym = normalizeSymbol(symbol), n = b.c?.length;
  if (!sym || normalizeSymbol(b.symbol) !== sym || (m.symbol && normalizeSymbol(m.symbol) !== sym)) throw new Error('요청한 종목과 다른 시세가 돌아왔습니다');
  if (!n) throw new Error('받은 봉이 없습니다');
  // 체결 시각과 짝을 이루는 가격을 우선한다. 마지막 일봉이 비었거나 따로 갱신되어 두 값이 다를 수 있다.
  const timedPrice = valid(m.regularMarketTime) && Number.isFinite(m.regularMarketPrice);
  const price = timedPrice ? m.regularMarketPrice : b.c[n - 1];
  if (!Number.isFinite(price) || (['EQUITY', 'ETF', 'CRYPTOCURRENCY'].includes(m.instrumentType) && price <= 0)) throw new Error('가격을 확인할 수 없습니다');
  let prev = n > 1 ? b.c[n - 2] : NaN;
  if (timedPrice && valid(lastBar(b))) {
    const date = t => fmt.date(t, b.gmtoffset || 0);
    if (date(m.regularMarketTime) !== date(lastBar(b))) prev = Number.isFinite(m.previousClose) ? m.previousClose : NaN;
  }
  return { price, prev };
}

// 동일 종목의 늦은 응답(A→B→A 포함)이나 더 오래된 시각이 먼저 받은 가격을 덮지 않게 한다.
export function createQuoteFeed() {
  let request = null, quote = null, failure = null;
  return {
    get quote() { return quote; }, get failure() { return failure; },
    begin(symbol) { if (request?.symbol !== symbol) { quote = null; failure = null; } return request = { symbol }; },
    current(key) { return key === request; },
    accept(key, bars, now = Date.now() / 1000) {
      if (key !== request) return null;
      const values = quoteValues(bars, key.symbol), stamp = quoteStamp(bars, now), older = quote && quoteStamp(quote.bars, now);
      const marketClock = s => ['source', 'trade'].includes(s.kind) ? 'market' : s.kind;
      const future = stamp.future || (valid(bars.fetchedAt) && bars.fetchedAt > now) || (valid(lastBar(bars)) && lastBar(bars) > now);
      const issue = future ? '미래 시각이 포함된 응답' : older?.time && stamp.time && marketClock(older) === marketClock(stamp) && stamp.time < older.time ? '앞선 값보다 오래된 응답' : null;
      if (issue) { const e = new Error(issue); e.quoteIssue = issue; throw e; }
      failure = null; return quote = { symbol: key.symbol, bars, ...values };
    },
    fail(key, e) { if (key === request) failure = e; },
  };
}

// 휴일 달력을 추정하지 않는다. 현지 주말 또는 제공처가 특정 날짜에 준 정규장 구간만 읽는다.
function stockSession(b, market, now) {
  const zone = stockZone[market], date = t => fmt.at(t, zone, false), day = date(now);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(), weekend = weekday === 0 || weekday === 6;
  const reg = b.meta?.currentTradingPeriod?.regular;
  let start, end;
  if (reg && valid(reg.start) && valid(reg.end) && reg.start < reg.end && reg.end - reg.start < 12 * 3600 && date(reg.start) === date(reg.end)) {
    start = reg.start; end = reg.end;
    // 한국 제공처가 15:30 대신 15:00을 보내는 경우(server.py _closed_left). 수능일 10시 개장도 구분한다.
    if (market === 'KR') {
      const clock = t => fmt.at(t, zone).slice(11), exam = date(start).slice(5, 7) === '11' && new Date(`${date(start)}T00:00:00Z`).getUTCDay() === 4 && clock(start) === '10:00';
      if (clock(end) === '15:00' || (exam && clock(end) === '16:00')) end += 30 * MIN;
      if (exam && clock(end) === '15:30') end += 3600;
    }
  }
  const same = start && date(start) === day;
  const phase = weekend ? 'weekend' : !same ? 'unknown' : now < start ? 'before' : now < end ? 'session' : 'after';
  return { phase, start, end, day, date, weekday };
}
const PHASE = { weekend: '주말 휴장', before: '정규장 시작 전', session: '정규장 시간대', after: '정규장 종료', unknown: '장 상태 미확인' };

export function quoteFreshness(b, { now = Date.now() / 1000, failed = null } = {}) {
  const stamp = quoteStamp(b, now), m = b.meta || {}, market = marketOf(b.symbol), kind = stamp.kind;
  const coin = market === 'CRYPTO' || m.instrumentType === 'CRYPTOCURRENCY';
  const stock = !coin && !!stockZone[market] && (!m.instrumentType || ['EQUITY', 'ETF'].includes(m.instrumentType));
  const tags = [], tips = []; let warning = false;
  const add = (text, detail, warn = false) => { tags.push(text); if (detail) tips.push(detail); warning ||= warn; };
  if (failed) add(`${failed.quoteIssue || '갱신 실패'}: 앞서 받은 값`, failed.message, true);
  if (kind === 'example') add('예시 가격', '실제 시장의 시세가 아닙니다.');
  else if (kind === 'reference') add(m.instrumentType === 'CURRENCY' ? '기준환율' : '공식 기준값', '장중 가격이 아닙니다.');
  const real = kind !== 'example' && kind !== 'reference';
  const cacheFuture = valid(b.fetchedAt) && b.fetchedAt > now;
  if (stamp.future || cacheFuture) add('미래 시각: 확인 필요', '제공처 시각과 기기 시계가 맞지 않아 신선도를 판단할 수 없습니다.', true);
  if (b.stale || (real && valid(b.fetchedAt) && now - b.fetchedAt > 15 * MIN)) add('오래된 저장본', '제공처 응답이 오래된 저장본이거나, 원래 조회 후 15분을 넘었습니다.', true);
  if (real) {
    const ss = stock ? stockSession(b, market, now) : null;
    if (ss) add(PHASE[ss.phase], '거래소 현지 날짜와 제공처의 정규장 일정 기준입니다. 평일 휴장이나 종목별 거래 정지를 임의로 판정하지 않습니다.');
    else if (coin) add('24시간 시장', '거래소 점검 여부나 체결 발생을 뜻하지 않습니다.');
    if (kind === 'receipt' || kind === 'bar' || !stamp.time) {
      add('체결 시각 미제공', '캔들 조회나 마지막 봉의 시각은 실제 체결 시각이 아닙니다.', kind !== 'receipt' || !stamp.time);
      if (kind === 'receipt' && now - stamp.time > 5 * MIN) add('조회 후 5분 경과', '5분 넘게 새로 받은 캔들 응답이 없습니다.', true);
      if (coin && b.interval === '1d' && valid(lastBar(b)) && now - lastBar(b) > DAY + 5 * MIN) add('지난 일봉 값', '최근에 조회했더라도 마지막 일봉이 하루 이상 전의 값입니다.', true);
    } else if (!stamp.future && !cacheFuture) {
      const t = stamp.time, age = now - t, limit = (coin || kind === 'source' ? 5 : 20) * MIN;
      if (ss && ['weekend', 'before', 'after'].includes(ss.phase)) {
        // 오래된 장중 값이나 거래정지를 종가로 부르지 않는다. 직전 거래일은 확인되는 범위에서만 인정한다.
        const prior = ss.weekday === 0 ? 2 : ss.weekday === 1 ? 3 : 1;
        const want = ss.phase === 'after' ? ss.day : ss.date(now - prior * DAY);
        const sameSession = valid(ss.end) && ss.date(ss.end) === ss.date(t);
        const closeClock = market === 'KR' ? '15:30' : '16:00';
        const nearEnd = sameSession ? t >= ss.end - MIN && t <= ss.end + 5 * MIN : fmt.at(t, stockZone[market]).slice(11) === closeClock;
        if (kind === 'trade' && ss.date(t) === want && nearEnd) add('마지막 정규장 값', '제공처가 마감 무렵에 기록한 정규장 값입니다. 시간외 시세는 포함하지 않습니다.');
        else add('마감값 미확인', '마지막 시각만으로 직전 정규장의 마감값이라고 확인할 수 없습니다.', true);
      } else if (age > limit) add(`${limit / MIN}분 넘은 ${kind === 'source' ? '시세' : '체결'}`, '거래가 뜸하거나 제공이 늦을 수 있습니다. 새 조회가 이 시각을 바꾸지는 않습니다.', true);
    }
  }
  return { stamp, text: tags.join(' · '), title: tips.join(' '), warning };
}
