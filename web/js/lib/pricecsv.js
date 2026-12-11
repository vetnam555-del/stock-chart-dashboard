// 로컬 파일 전용. 시세 공급자, 앱 상태, 저장소에 의존하지 않는다.
import { DEFAULT_COSTS, readyIndex, runStrategy } from './backtest.js';
import { strategyById } from './strategies.js';
import { maxDrawdown } from './stats.js';

export const MAX_BYTES = 2 * 1024 * 1024, MAX_BARS = 10000;
const DAY = 86400, REQUIRED = ['date', 'open', 'high', 'low', 'close', 'volume'];
const HEADERS = new Map(Object.entries({ date: 'date', 날짜: 'date', 일자: 'date', 거래일: 'date', open: 'open', 시가: 'open', high: 'high', 고가: 'high', low: 'low', 저가: 'low', close: 'close', 종가: 'close', volume: 'volume', 거래량: 'volume', symbol: 'symbol', ticker: 'symbol', 종목코드: 'symbol' }));
export const CURRENCIES = ['KRW', 'USD', 'JPY', 'HKD', 'CNY', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'SGD', 'TWD'];
export const ZONES = new Map([['Asia/Seoul', '서울'], ['America/New_York', '뉴욕'], ['Asia/Tokyo', '도쿄'], ['Asia/Hong_Kong', '홍콩'], ['Europe/London', '런던'], ['Europe/Berlin', '베를린'], ['other', '그 밖의 시간대']]);
export const BASES = new Map([['raw', '원주가'], ['adjusted', '수정 OHLC']]);
const strat = strategyById('emaPullback'), firstSignal = readyIndex(strat, strat.defaults);
export const MIN_STRATEGY_BARS = firstSignal + 2;
const fail = (msg) => { throw new Error(msg); };
const rowError = (line, msg) => fail(`${line}행: ${msg}`);
export const checkSize = (bytes) => {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) fail('빈 파일입니다. 열 이름과 일봉이 들어 있는 CSV를 선택하세요.');
  if (bytes > MAX_BYTES) fail('2 MiB를 넘는 파일입니다. 한 종목의 기간을 줄여 다시 내보내세요.');
};

// 따옴표·이스케이프·쉼표를 읽되, 한 셀이 여러 줄인 표나 깨진 따옴표는 고쳐 쓰지 않는다.
function cells(line, num) {
  if (!line.trim()) rowError(num, '중간에 빈 행이 있습니다. 빠진 자료인지 확인하세요.');
  if (line.length > 1024) rowError(num, '한 줄이 너무 깁니다(최대 1,024자).');
  const out = []; let i = 0;
  for (;;) {
    let val = '';
    if (line[i] === '"') {
      let closed = false; i++;
      while (i < line.length) { const ch = line[i++]; if (ch !== '"') val += ch; else if (line[i] === '"') { val += '"'; i++; } else { closed = true; break; } }
      if (!closed || (i < line.length && line[i] !== ',')) rowError(num, '따옴표가 닫히지 않았거나 뒤에 다른 문자가 있습니다.');
    } else {
      const begin = i; while (i < line.length && line[i] !== ',') i++;
      val = line.slice(begin, i); if (val.includes('"')) rowError(num, '따옴표는 셀 전체를 감싸야 합니다.');
    }
    out.push(val.trim()); if (i === line.length) break;
    if (out.length >= 7) rowError(num, '열이 너무 많습니다. 필수 6열과 선택 symbol만 남기세요. 천 단위 쉼표는 큰따옴표로 감싸세요.');
    i++;
  }
  return out;
}
function calendar(value, line) {
  const m = /^(\d{4})([-./]?)(\d{2})\2(\d{2})$/.exec(value);
  if (!m || m[1] === '0000') rowError(line, '날짜는 연·월·일만 적으세요(예: 2024-02-29).');
  const date = `${m[1]}-${m[3]}-${m[4]}`, ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) rowError(line, '달력에 없는 날짜입니다.');
  return { date, t: ms / 1000 };
}
function number(value, key, line) {
  if (!value) rowError(line, `${key} 값이 비었습니다. 빈칸을 0으로 바꾸지 않습니다.`);
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,8})?$/.test(value)) rowError(line, `${key} 숫자 형식을 확인하세요. 단위, 음수, 지수 표기는 받지 않습니다.`);
  const str = value.replace(/,/g, ''), n = Number(str);
  if (key === 'volume') {
    if (!Number.isSafeInteger(n) || (str.includes('.') && /[1-9]/.test(str.split('.')[1]))) rowError(line, '거래량은 0 이상의 안전한 정수여야 합니다.');
  } else if (!(n > 0 && n <= 1e12)) rowError(line, `${key} 가격은 0보다 크고 1조 이하여야 합니다.`);
  return n;
}
export function parsePriceCsv(text) {
  if (typeof text !== 'string') fail('UTF-8 CSV 파일을 선택하세요.');
  // 파일 읽기 전에 실제 바이트 크기를 별도로 확인한다. 문자열 직접 호출에서도 메모리 사용을 제한한다.
  checkSize(text.length);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufffd]/.test(text)) fail('읽을 수 없는 문자입니다. 원본을 UTF-8 CSV로 다시 내보내세요.');
  const lines = text.replace(/^\ufeff/, '').trimEnd().split(/\r\n|\r|\n/, MAX_BARS + 2);
  if (lines.length > MAX_BARS + 1) fail('일봉은 최대 10,000개까지 읽습니다. 기간을 줄여 주세요.');
  const keys = cells(lines[0], 1).map((cell) => {
    const key = HEADERS.get(cell.toLowerCase());
    if (!key) rowError(1, '지원하지 않는 열입니다. 필수 6열과 선택 symbol만 남기세요. 수정종가만 원래 OHLC와 섞지 마세요.');
    return key;
  });
  if (keys.length !== new Set(keys).size) rowError(1, '같은 열 이름이 두 번 들어 있습니다.');
  for (const k of REQUIRED) if (!keys.includes(k)) rowError(1, `필수 열 ${k}가 없습니다.`);
  if (lines.length < 2) fail('열 이름만 있고 일봉이 없습니다.');
  const rows = [], seen = new Set(); let symbol = null, up = false, down = false;
  for (let i = 1; i < lines.length; i++) {
    const line = i + 1, fields = cells(lines[i], line);
    if (fields.length !== keys.length) rowError(line, '열 개수가 첫 행과 다릅니다. 빠진 값 또는 따옴표 없는 천 단위 쉼표를 확인하세요.');
    const row = { line };
    keys.forEach((k, j) => {
      const v = fields[j];
      if (k === 'date') Object.assign(row, calendar(v, line));
      else if (k === 'symbol') {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9.:_-]{0,39}$/.test(v)) rowError(line, 'symbol을 빈칸 없이 영문·숫자 종목코드로 적으세요.');
        const ticker = v.toUpperCase(); if (symbol !== null && symbol !== ticker) rowError(line, '여러 종목이 섞였습니다. 한 파일에는 한 종목만 담으세요.');
        symbol = ticker;
      } else row[k] = number(v, k, line);
    });
    if (row.low > Math.min(row.open, row.close) || row.high < Math.max(row.open, row.close)) rowError(line, '저가 ≤ 시가·종가 ≤ 고가여야 합니다. 가격 보정 기준도 확인하세요.');
    if (seen.has(row.date)) rowError(line, `${row.date} 날짜가 중복됩니다. 어느 행도 임의로 선택하지 않습니다.`);
    if (i > 1) { if (rows[i - 2].t < row.t) up = true; else down = true; }
    seen.add(row.date); rows.push(row);
  }
  const order = !down ? 'asc' : !up ? 'desc' : 'mixed';
  if (order === 'desc') rows.reverse(); else if (order === 'mixed') rows.sort((a, b) => a.t - b.t);
  return { rows, symbol, order };
}

export function marketDays(zone, now = Date.now()) {
  if (!ZONES.has(zone) || !Number.isFinite(now)) fail('거래소 시간대를 확인하세요.');
  if (zone === 'other') { const day = (h) => new Date(now + h * 3600000).toISOString().slice(0, 10); return { cutoff: day(-12), latest: day(14) }; }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (key) => parts.find((p) => p.type === key).value;
  const date = `${get('year')}-${get('month')}-${get('day')}`; return { cutoff: date, latest: date };
}
function costBps(value, fallback) {
  if (value === undefined) return fallback;
  if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(String(value)) || Number(value) > 5) fail('비용은 0~5% 범위에서 소수점 둘째 자리까지 적으세요.');
  return Math.round(Number(value) * 100);
}
export function analyzePriceCsv(parsed, { currency, basis, zone, feePct, slipPct, now = Date.now() }) {
  if (!CURRENCIES.includes(currency) || !BASES.has(basis)) fail('파일에 맞는 통화와 가격 보정 기준을 선택하세요.');
  const feeBps = costBps(feePct, DEFAULT_COSTS.feeBps), slipBps = costBps(slipPct, DEFAULT_COSTS.slipBps);
  const { cutoff, latest } = marketDays(zone, now), all = parsed.rows, last = all[all.length - 1];
  if (last.date > latest) rowError(last.line, `${last.date}은 미래 날짜입니다. 파일과 거래소 시간대를 확인하세요.`);
  const rows = all.filter((r) => r.date < cutoff), n = rows.length, closes = rows.map((r) => r.close);
  const dd = n >= 2 ? maxDrawdown(closes) : null;
  let gap = null, longGaps = 0;
  for (let i = 1; i < n; i++) { const days = (rows[i].t - rows[i - 1].t) / DAY; if (days >= 5) longGaps++; if (days > 7 && (!gap || days > gap.days)) gap = { days, from: rows[i - 1].date, to: rows[i].date }; }
  const out = { currency, basis, zone, feeBps, slipBps, cutoff, lastFileDate: last.date, count: all.length, excluded: all.length - n, rows,
    gap, change: n >= 2 ? closes[n - 1] / closes[0] - 1 : null, dd, zeroVolume: rows.filter((r) => r.volume === 0).length, study: null, reason: '' };
  if (n < MIN_STRATEGY_BARS) out.reason = `전략 비교에는 확정 일봉 ${MIN_STRATEGY_BARS}개 이상이 필요합니다(첫 신호까지 ${firstSignal + 1}봉, 다음 시가 1봉). 현재 ${n}개입니다.`;
  else if (out.zeroVolume) out.reason = '거래량이 0인 봉이 있어 시가 체결을 가정할 수 없습니다. 전략과 보유 비교를 생략합니다.';
  else if (longGaps * 2 >= n - 1) out.reason = '날짜 간격의 절반 이상이 5일 이상입니다. 주봉·월봉이나 누락된 일봉일 수 있어 전략을 계산하지 않습니다.';
  else {
    const col = (k) => rows.map((r) => r[k]);
    const bars = { t: col('t'), o: col('open'), h: col('high'), l: col('low'), c: closes, v: col('volume'), gmtoffset: 0 };
    const r = runStrategy(bars, strat, strat.defaults, { startIdx: firstSignal, endIdx: n - 1, execution: 'nextOpen', feeBps, slipBps, taxBps: 0 });
    if (!r || !r.equity.every(Number.isFinite) || !r.bench.every(Number.isFinite)) out.reason = '수치 범위를 벗어나 안정적으로 비교할 수 없습니다.';
    else out.study = { start: rows[firstSignal].date, firstOpen: rows[firstSignal + 1].date, end: rows[n - 1].date, bars: n - firstSignal,
      ret: r.stats.totalReturn, hold: r.benchStats.totalReturn, closed: r.trades.filter((tr) => !tr.open).length, open: r.trades.some((tr) => tr.open), entries: r.trades.length };
  }
  return out;
}

// 긴 파일은 구간마다 종가의 최댓값·최솟값을 시간순으로 남긴다. 통계는 늘 원래 모든 봉으로 계산한다.
export function closePlot(rows, bins = 240) {
  if (rows.length < 2) return null;
  const n = rows.length, min = Math.min(...rows.map((r) => r.close)), max = Math.max(...rows.map((r) => r.close));
  const idx = [0], step = Math.max(1, Math.ceil((n - 2) / bins));
  for (let lo = 1; lo < n - 1; lo += step) {
    let mi = lo, ma = lo; for (let i = lo + 1; i < Math.min(n - 1, lo + step); i++) { if (rows[i].close < rows[mi].close) mi = i; if (rows[i].close > rows[ma].close) ma = i; }
    idx.push(Math.min(mi, ma)); if (mi !== ma) idx.push(Math.max(mi, ma));
  }
  idx.push(n - 1);
  return { min, max, points: idx.map((i) => `${(4 + 632 * i / (n - 1)).toFixed(2)},${(min === max ? 80 : 154 - 148 * (rows[i].close - min) / (max - min)).toFixed(2)}`).join(' ') };
}
