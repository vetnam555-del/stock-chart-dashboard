// 로컬 서버(/api/...)에서 자료를 받아 온다. 브라우저는 바깥 사이트에 직접 요청하지 않는다.
import { dividendCloses } from '../lib/stats.js';

const mem = new Map();
const SHORT_TTL = 45000, MEM_MAX = 400;   // 일부만 받은 답을 다시 쓰는 시간(밀리초), 기억해 두는 답의 수
const OFFLINE = "대시보드 서버에 닿지 않습니다. 서버 창이 닫혔다면 폴더의 '대시보드 열기.command'를 두 번 눌러 다시 켠 뒤 이 화면을 새로 고쳐 주세요";
// 시세 출처가 영어로 주는 까닭 가운데 아는 것만 우리말로 바꿔 쓴다. 모르는 글은 화면에 섞지 않고 오류의 detail 에만 남긴다.
const WHY = [
  [/No data found|delisted/i, '기호를 다시 확인하거나 위쪽 찾기 칸에서 이름으로 찾아 보세요. 상장 폐지된 종목일 수도 있습니다'],
  [/must be within the last|not available for startTime/i, '이 봉 간격은 최근 기간만 받을 수 있습니다. 기간을 줄여 보세요'],
  [/Data doesn't exist for startDate/i, '이 기간에는 거래 기록이 없습니다'],
];
const whyText = (t) => { const hit = WHY.find(([re]) => re.test(t)); return hit ? hit[1] : /[가-힣]/.test(t) ? t.slice(0, 160) : ''; };
// 일부를 받지 못한 답인가. 이런 답은 짧게만 다시 쓴다(잠시 뒤 나머지를 받을 수 있으므로).
export const isPartial = (j) => !!j && (j.partial === true || j.stale === true || (Array.isArray(j.errors) ? j.errors.length > 0 : !!j.errors && typeof j.errors === 'object' && Object.keys(j.errors).length > 0));

export async function apiGet(path, params = {}, { ttl = 30000, force = false } = {}) {
  const qs = Object.entries(params).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'), url = `/api/${path}${qs ? `?${qs}` : ''}`;
  const hit = mem.get(url);
  if (!force && hit && Date.now() - hit.at < (hit.short ? Math.min(ttl, SHORT_TTL) : ttl)) return hit.p;
  const rec = { at: Date.now(), p: null, short: false };
  rec.p = fetch(url).catch(() => { const err = new Error(OFFLINE); err.offline = true; throw err; }).then(async (r) => {
    let j = null; try { j = await r.json(); } catch (e) { /* JSON 이 아님 */ }
    if (!r.ok || !j || j.error) {
      const er = (j && j.error) || {}, d = er.detail, raw = typeof d === 'string' ? d : d && typeof d.yahoo === 'string' ? d.yahoo : d && d.yahoo && typeof d.yahoo.description === 'string' ? d.yahoo.description : '', more = raw ? whyText(raw) : '';
      const err = new Error(`${er.message || `요청 실패(${r.status})`}${more ? ` — ${more}` : ''}`); err.status = r.status; err.detail = raw; throw err;
    }
    if (path === 'chart') checkChartResponse(j, params);   // 헤더뿐 아니라 차트·백테스트·근거 집계도 잘못 온 자료를 쓰지 않는다.
    rec.short = isPartial(j);
    return j;
  });
  mem.delete(url); mem.set(url, rec); rec.p.catch(() => { if (mem.get(url) === rec) mem.delete(url); });
  if (mem.size > MEM_MAX) for (const k of [...mem.keys()].slice(0, 100)) mem.delete(k);
  return rec.p;
}
function checkChartResponse(b, req) {
  const sym = normalizeSymbol(req.symbol), iv = s => s === '1h' ? '60m' : s;
  if (!sym || normalizeSymbol(b.symbol) !== sym || (b.meta?.symbol && normalizeSymbol(b.meta.symbol) !== sym)) throw new Error('요청한 종목과 다른 시세가 돌아와 분석을 멈췄습니다');
  if (b.interval && req.interval && iv(b.interval) !== iv(req.interval)) throw new Error('요청과 다른 봉 간격이 돌아와 분석을 멈췄습니다');
  if (!Array.isArray(b.t) || !['o', 'h', 'l', 'c', 'v'].every(k => Array.isArray(b[k]) && b[k].length === b.t.length) || (b.adj != null && (!Array.isArray(b.adj) || b.adj.length !== b.t.length))) throw new Error('봉마다 가격·거래량 자료 수가 맞지 않아 분석을 멈췄습니다');
  for (let i = 0; i < b.t.length; i++) {
    if (!Number.isFinite(b.t[i]) || (i > 0 && b.t[i] <= b.t[i - 1])) throw new Error('봉 시각이 중복되거나 순서가 어긋나 분석을 멈췄습니다');
    if (![b.o[i], b.h[i], b.l[i], b.c[i]].every(Number.isFinite)) throw new Error('가격이 비어 있는 봉이 있어 분석을 멈췄습니다');
  }
}
// 한 번에 60개까지만 받는 주소에 나눠 묻고 하나로 합친다. items 는 { 기호: 값 } 꼴이다.
// 실패한 묶음이 있으면 partial 로 알리고 errors 에 { 기호: 까닭 } 으로 적는다. 모두 실패하면 그 까닭을 던진다.
const MANY = 60;
async function askMany(path, symbols, params, opts) {
  const list = [...new Set(symbols.map((x) => String(x).trim()).filter(Boolean))], parts = []; for (let i = 0; i < list.length; i += MANY) parts.push(list.slice(i, i + MANY));
  if (parts.length < 2) return apiGet(path, { symbols: list.join(','), ...params }, opts);
  const got = await mapLimit(parts, 3, (p) => apiGet(path, { symbols: p.join(','), ...params }, opts)), ok = got.filter((x) => x && !x.error), bad = got.filter((x) => x && x.error);
  if (!ok.length) throw new Error(bad[0].error);
  const out = { ...ok[0], items: {}, cut: [], skipped: [], errors: {}, partial: bad.length > 0 || ok.some(isPartial) };
  for (const x of ok) { Object.assign(out.items, x.items); out.cut.push(...(x.cut || [])); out.skipped.push(...(x.skipped || [])); if (x.errors && !Array.isArray(x.errors)) Object.assign(out.errors, x.errors); }
  got.forEach((x, i) => { if (x && x.error) for (const s of parts[i]) out.errors[s] = x.error; });
  return out;
}

export const INTERVALS = [['1m', '1분'], ['5m', '5분'], ['15m', '15분'], ['30m', '30분'], ['60m', '60분'], ['1d', '일'], ['1wk', '주'], ['1mo', '월']];
export const RANGES = { '1m': ['1d', '5d', '7d'], '5m': ['1d', '5d', '1mo', '60d'], '15m': ['5d', '1mo', '60d'], '30m': ['5d', '1mo', '60d'], '60m': ['1mo', '3mo', '6mo', '1y', '2y'], '1d': ['3mo', '6mo', '1y', '2y', '5y', '10y', 'max'], '1wk': ['1y', '2y', '5y', '10y', 'max'], '1mo': ['5y', '10y', 'max'] };
export const DEFAULT_RANGE = { '1m': '1d', '5m': '5d', '15m': '1mo', '30m': '1mo', '60m': '3mo', '1d': '1y', '1wk': '5y', '1mo': 'max' };
export const RANGE_LABEL = { '1d': '1일', '5d': '5일', '7d': '7일', '1mo': '1개월', '60d': '60일', '3mo': '3개월', '6mo': '6개월', '1y': '1년', '2y': '2년', '5y': '5년', '10y': '10년', max: '전체' };
export const isIntraday = (interval) => /m$|h$/.test(interval) && interval !== '1mo';

// 봉의 시각은 세계시로 오고, 화면과 계산은 모두 "t + gmtoffset = 현지 시각"으로 읽는다. gmtoffset 은 지금의 시차 하나뿐이라
// 서머타임이 바뀌기 전 봉은 한 시간 어긋난다. 분봉은 시각이, 0시로 찍혀 오는 봉(환율·선물의 일봉, 미국의 주봉·월봉)은 날짜가 하루 앞으로 밀린다.
// 그래서 그런 봉의 t 를 그 차이만큼 옮긴 새 배열을 준다(배당·분할의 시각도 같이). 옮긴 봉 수를 돌려준다.
// 시간대마다 시차 셈을 하나씩 만들어 두고 계속 쓴다. 시각을 현지 시각으로 푸는 일(formatToParts)이 비싸, 봉마다 날마다 하면 40년치 일봉에서 화면이 멈춘다.
// 한 주의 시작과 끝 시차가 같으면 그 주는 모두 같다고 본다. 다르면(바뀌는 주) 하루 단위로, 바뀌는 날은 봉마다 셈한다
const DAY = 86400, WEEK = 7 * DAY, zones = new Map();
function zoneOffset(tz) {
  if (!zones.has(tz)) {
    let f = null; try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch (e) { /* 모르는 시간대 */ }
    const exact = (ts) => { const p = {}; for (const x of f.formatToParts(new Date(ts * 1000))) p[x.type] = +x.value; return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - ts; };
    const edges = new Map(), days = new Map(), edge = (k) => { if (!edges.has(k)) edges.set(k, exact(k * WEEK)); return edges.get(k); };
    const dayOff = (ts) => { const k = Math.floor(ts / DAY); if (!days.has(k)) { const a = exact(k * DAY), b = exact(k * DAY + DAY - 1); days.set(k, a === b ? a : null); } const v = days.get(k); return v == null ? exact(ts) : v; };
    zones.set(tz, f && ((ts) => { const k = Math.floor(ts / WEEK), a = edge(k); return a === edge(k + 1) ? a : dayOff(ts); }));
  }
  return zones.get(tz);
}
export function dstNormalize(out) {
  const tz = out.meta && out.meta.exchangeTimezoneName, off = out.gmtoffset; if (!tz || !out.t || !out.t.length) return 0;
  const offAt = zoneOffset(tz); if (!offAt || !Number.isFinite(out.t[0])) return 0;
  const t2 = out.t.map((ts) => ts + (offAt(ts) - off)); let moved = 0;
  for (let i = 0; i < t2.length; i++) { if (!Number.isFinite(t2[i]) || (i && t2[i] <= t2[i - 1])) return 0; if (t2[i] !== out.t[i]) moved++; }
  if (moved) { out.t = t2; for (const k of ['dividends', 'splits']) if (Array.isArray(out[k])) out[k] = out[k].map((x) => ({ ...x, t: x.t + (offAt(x.t) - off) })); }
  return moved;
}

// 값의 단위. 돈이 아닌 것에 통화를 붙이지 않는다: 지수는 pt, 금리는 %, 환율은 'KRW/USD'(1달러에 몇 원)꼴. 소수 자릿수(fmt.price)도 이 단위로 정한다.
const YIELDS = /^(\^(TNX|TYX|FVX|IRX)|(2YY|5YY|10Y|30Y)=F)$/i;
export function priceUnit(symbol, meta = {}) {
  const s = String(symbol || '').toUpperCase(), ccy = meta.currency || '', fx = /^([A-Z]{3})?([A-Z]{3})=X$/.exec(s);
  if (YIELDS.test(s)) return '%';
  if (fx) return `${fx[2]}/${fx[1] || 'USD'}`;
  return String(meta.instrumentType || '').toUpperCase() === 'INDEX' || s.startsWith('^') ? 'pt' : ccy;
}
// 통화의 잔돈 단위로 값을 매기는 거래소가 있다(런던 펜스, 남아공 센트, 이스라엘 아고라, 미국 곡물 선물의 센트). { ccy: 큰 단위, per: 큰 단위 1 에 해당하는 수 }
const MINOR = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS', USX: 'USD' };
export const majorUnit = (ccy) => (MINOR[ccy] ? { ccy: MINOR[ccy], per: 100 } : { ccy: ccy || '', per: 1 });
export const UNIT_NAME = { GBp: '펜스(100분의 1 파운드)', GBX: '펜스(100분의 1 파운드)', ZAc: '남아공 센트(100분의 1 랜드)', ILA: '아고라(100분의 1 셰켈)', USX: '미국 센트(100분의 1 달러)', pt: '지수 포인트', '%': '연 금리(%)' };

// 봉 자료. 돌려주는 모양: {symbol, interval, t,o,h,l,c,v, adj, dividends, splits, meta, gmtoffset, currency, name}
//  t: 화면·계산용 시각(t + gmtoffset = 현지 시각). tRaw: 받은 그대로의 세계시. 기록에 남겨 나중에 같은 봉을 찾을 때는 꼭 tRaw 를 쓴다(t 는 서머타임이 바뀌면 달라진다).
//  currency: 값의 단위(priceUnit. 지수 pt, 환율 KRW/USD). money: 돈으로 셈할 때의 통화(자금·손익 칸에 쓴다). tz: 거래소의 시간대 이름.
//  live: 한국 종목의 일·주·월봉 마지막 값이 장중에 네이버에서 온 지금 값이면 { source, time, delayedTime }, 아니면 null(liveNote 로 글을 얻는다). 분봉은 늘 늦은 값이다.
//  openVolumeMissing: 분봉에서 장 첫 봉의 거래량이 0 으로 온 날 { days, of }. 15·30분봉에는 처음 5분치만 빠진 첫 봉의 시각 short(세계시)와, 그것을 확인하지 못했는지 shortUnknown 도 온다. 장 시간이나 거래량이 없는 종목은 null(openVolumeNote 로 글을 얻는다).
//  dayCheck: 분봉을 일봉과 견준 것 { of, openOff, volumeOff }. 시가가 다른 날과 거래량 합이 1.2배를 넘는 날의 첫 봉 시각(세계시). 견주지 못했으면 null(openPriceNote, tailNote 로 글을 얻는다).
//  rounded: 값이 아주 작은 가상자산이라 출처가 종가를 반올림해 보냈으면 true. 등락률과 지표를 믿을 수 없으니 ROUNDED_TEXT 를 적는다.
export async function getBars(symbol, interval = '1d', range = '1y', opts = {}) {
  const j = await apiGet('chart', { symbol, interval, range }, { ttl: isIntraday(interval) ? 20000 : 60000, ...opts });
  const m = j.meta || {};
  const out = { ...j, tRaw: j.t, gmtoffset: m.gmtoffset || 0, tz: m.exchangeTimezoneName || '', currency: priceUnit(j.symbol || symbol, m), money: majorUnit(m.currency).ccy, name: m.longName || m.shortName || j.symbol, lastTime: m.regularMarketTime || m.quoteReceivedAt || j.t[j.t.length - 1] };
  out.live = m.liveTime ? { source: m.liveSource, time: m.liveTime, delayedTime: m.delayedTime || null } : null;
  if (sourceRounded(out.symbol || symbol, out.c)) out.rounded = true;
  out.dstShifted = dstNormalize(out);   // 받은 자료(j)는 여러 곳이 같이 쓰므로 건드리지 않고 새 배열을 넣는다
  const dv = dividendCloses(out); if (dv && dv.rebuilt) { out.adj = dv.c; out.adjRebuilt = true; }   // 배당이 거의 빠진 수정 종가(런던·요하네스버그·텔아비브)를 배당 기록으로 다시 만든다
  return out;
}
const clock = (t, off) => new Date((t + off) * 1000).toISOString().slice(11, 16);
// 지금 값을 어디서 언제 받았는지 적는 글 { text, title }. 늦은 값을 그대로 쓰고 있으면 null
export const liveNote = (b) => (b && b.live ? { text: `${b.live.source} ${clock(b.live.time, b.gmtoffset || 0)} 값`, title: `장이 열려 있는 동안 한국 종목의 현재 값은 ${b.live.source}에서 받습니다(비공식, 거의 실시간). 1분봉~60분봉과 그 봉을 쓰는 알림·모의 운용은 20분쯤 늦은 시세를 그대로 씁니다.` } : null);

// ---------------------------------------------------------------- 믿기 어려운 값
// 시세 제공처는 가상자산의 지난 종가를 소수 여섯째 자리까지만 보낸다. 0.0000034 인 종목은 0.000003 이나 0.000004 로만 와서
// 움직이지 않은 날도 +33% 로 나온다. 한 칸이 값의 0.5% 를 넘으면 등락과 지표를 셈하지 않는다(마지막 봉은 지금 값이라 빼고 본다).
const STEP = 1e-6;
export function sourceRounded(symbol, c) {
  if (marketOf(symbol) !== 'CRYPTO' || !c) return false;
  const v = c.slice(-61, -1).filter(Number.isFinite); if (v.length < 10) return false;
  const mid = v.slice().sort((a, b) => a - b)[v.length >> 1];
  return STEP / mid >= 0.005 && v.filter((x) => Math.abs(x / STEP - Math.round(x / STEP)) < 0.01).length >= v.length * 0.9;
}
export const ROUNDED_TEXT = '시세 제공처가 지난 종가를 소수 여섯째 자리(0.000001)까지만 보냅니다. 이 종목은 값이 아주 작아 등락률과 지표가 크게 틀어지므로 셈하지 않았습니다.';
// 이 봉들로 수익률을 셈할 수 없으면 그 까닭, 셈할 수 있으면 null. 값이 0 이하였던 날이 들어 있으면(2020-04-20 의 원유 선물 -37.63, 2020년 3월의 단기 금리)
// '몇 % 변했나'가 뜻을 잃고 백테스트의 자산이 0 아래로 내려간다.
// from: 실제로 셈을 시작하는 봉의 번호. 그 앞은 지표를 미리 데우는 데만 쓰는 봉이라 보지 않는다.
export function noReturns(b, from = 0) {
  if (!b || !b.c) return null; if (b.rounded) return ROUNDED_TEXT;
  let i = b.c.length - 1; while (i >= from && !(b.c[i] <= 0 || b.l[i] <= 0 || b.o[i] <= 0)) i--;
  return i < from ? null : `이 기간에는 값이 0 아래로 내려간 날이 있어(마지막은 ${new Date((b.t[i] + (b.gmtoffset || 0)) * 1000).toISOString().slice(0, 10)}) 수익률을 셈할 수 없습니다. 그날 뒤부터 시작하는 더 짧은 기간을 골라 주세요.`;
}
// 가상자산의 분봉 거래량을 쓰는 곳에 적는 글. 다른 시장이나 일봉 이상이면 null
export const cryptoVolumeNote = (b) => (b && b.symbol && marketOf(b.symbol) === 'CRYPTO' && isIntraday(b.interval || '') ? '가상자산의 분봉·시간봉 거래량은 출처 값이 자주 비거나 일봉 합계와 달라 참고만 할 값입니다' : null);

// 분봉에서 장 첫 봉의 거래량이 비어 온 날이 있으면 적는 글, 없으면 null. 기간을 잘라 낸 봉에도 맞도록 날 수를 그 봉에서 다시 센다.
// 거래량이 0 인데 값이 움직인 첫 봉만 센다. 잘라 낸 봉은 첫날이 장 중간부터일 수 있어, 장을 여는 시각의 봉이 아니면 그날은 세지 않는다.
export function openVolumeNote(b) {
  if (!b || !b.openVolumeMissing || !b.t || !b.t.length || !b.v || !isIntraday(b.interval || '')) return null;
  const off = b.gmtoffset || 0, day = (t) => Math.floor((t + off) / DAY), tod = (t) => (((t + off) % DAY) + DAY) % DAY, reg = ((b.meta || {}).currentTradingPeriod || {}).regular;
  const step = { '1m': 60, '2m': 120, '5m': 300, '15m': 900, '30m': 1800, '90m': 5400 }[b.interval] || 3600, part = new Set(b.openVolumeMissing.short || []), raw = b.tRaw && b.tRaw.length === b.t.length ? b.tRaw : b.t; let days = 0, of = 0, short = 0;
  for (let i = 0; i < b.t.length; i++) {
    if (i ? day(b.t[i]) === day(b.t[i - 1]) : reg && Number.isFinite(reg.start) && tod(b.t[0]) >= tod(reg.start) + step) continue;
    of++;
    if (part.has(raw[i])) short++; else if (!b.v[i] && !(b.o[i] === b.h[i] && b.h[i] === b.l[i] && b.l[i] === b.c[i])) days++;
  }
  const says = [days && `${days}일은 장 첫 봉의 거래량이 출처에 비어 있어 0으로 들어 있습니다.`, short && `${short}일은 장 첫 봉의 거래량에 처음 5분치가 빠져 있어 실제보다 적습니다.`].filter(Boolean);
  if (says.length) return `받은 ${of}일 가운데 ${says.join(' 또 ')} VWAP·매물대·OBV 같은 거래량 지표는 그만큼 어긋날 수 있습니다.`;
  return b.openVolumeMissing.shortUnknown ? '장 첫 봉의 거래량에 처음 5분치가 빠졌는지 이번에는 확인하지 못했습니다. 잠시 뒤 다시 받으면 확인합니다.' : null;
}

// 장을 연 직후의 체결이 분봉에 빠져 그날 첫 봉의 시가가 일봉과 다른 날이 많으면 적는 글, 없으면 null. 시가·고가·저가가 다른 것이라 거래량 지표를 켜지 않아도 알린다.
//  서버가 일봉과 견준 것(dayCheck)이 있으면 그것을 쓴다. 나라를 가리지 않고 조금씩 다른 날은 있으므로 넷에 하루가 넘을 때만 적는다(2026-12-11 에 재 봄: 도요타 21일 가운데 14일, 애플 22일 가운데 6일, SAP 0일).
//  견주지 못했으면 1·2·5분봉에서 장 첫 봉이 아예 없는 날을 센다.
export function openPriceNote(b) {
  if (!b || !b.t || !b.t.length || !isIntraday(b.interval || '')) return null;
  const off = b.gmtoffset || 0, day = (t) => Math.floor((t + off) / DAY), tod = (t) => (((t + off) % DAY) + DAY) % DAY, raw = b.tRaw && b.tRaw.length === b.t.length ? b.tRaw : b.t;
  const firsts = []; for (let i = 0; i < b.t.length; i++) if (!i || day(b.t[i]) !== day(b.t[i - 1])) firsts.push(i);
  const of = firsts.length, c = b.dayCheck, reg = ((b.meta || {}).currentTradingPeriod || {}).regular, who = (n) => (of === 1 ? '이날은' : `받은 ${of}일 가운데 ${n}일은`);
  if (c && c.of) {
    const bad = new Set(c.openOff || []), n = firsts.filter((i) => bad.has(raw[i])).length;
    return n > of / 4 ? `${who(n)} 첫 봉의 시가가 일봉 시가와 0.1% 넘게 다릅니다. 장을 연 직후의 체결이 출처의 분봉에 빠진 것이어서, 그날의 고가·저가·거래량과 첫머리 값도 일봉과 다를 수 있습니다.` : null;
  }
  const step = { '1m': 60, '2m': 120, '5m': 300 }[b.interval]; if (!b.openVolumeMissing || !step || !reg || !Number.isFinite(reg.start)) return null;
  const opens = tod(reg.start), n = firsts.filter((i) => tod(b.t[i]) >= opens + step && tod(b.t[i]) < opens + 900).length;
  return n ? `${who(n)} 장을 연 직후의 봉이 없습니다(출처가 빠뜨렸거나 거래가 없던 날). 시가와 첫머리 값이 일봉과 다를 수 있습니다.` : null;
}

// 분봉의 장 끝이 어떻게 채워졌는지, 무엇이 빠졌는지 알려 주는 글. 알릴 것이 없으면 null.
//  한국(주식·코스피·코스닥): 시세 제공처의 분봉이 날마다 15:00 앞에서 끝나 서버가 채운다(server.py 의 kr_fill_tail).
//  일본·대만·중국·독일·네덜란드·영국: 마지막 봉과 그날 종가가 다르다(2026-12-03~08 의 도요타·TSMC·귀주모태·SAP·ASML·셸에서 최대 0.7%).
const AUCTION_OUT = /\.(T|TW|TWO|SS|SZ|DE|AS|L)$/;
//  서버가 거래량을 고친 봉이 있으면(volumeFixed: 봉 하나에 하루 누적 거래량이 들어온 것) 그 말도 잇고, 고친 뒤에도 하루 합이 일봉보다 훨씬 큰 날(dayCheck.volumeOff)이 있으면 믿기 어렵다고 적는다.
export function tailNote(b) {
  if (!b || !isIntraday(b.interval) || !b.t || !b.t.length) return null;
  const n = (b.volumeFixed || []).length, odd = volumeOffDays(b);
  const all = [sessionNote(b), n && { text: `거래량 오류 ${n}봉을 고침`, title: '시세 제공처가 봉 하나에 그날 그때까지의 거래량을 통째로 넣어 보낸 것이 있어, 다시 받은 값이나 앞뒤 봉의 중앙값으로 바꿨습니다.' },
    odd && { text: `${odd}일은 거래량을 믿기 어려움`, title: '하루치 분봉 거래량을 더한 값이 그날 일봉 거래량의 1.2배를 넘습니다. 시세 제공처가 누적 거래량을 섞어 보낸 것으로 보이지만 어느 봉인지 가려내지 못했습니다. 그날의 거래량 지표와 거래량 조건은 참고만 하세요.' }].filter(Boolean);
  return all.length ? { text: all.map((x) => x.text).join(' · '), title: all.map((x) => x.title).join(' ') } : null;
}
// 분봉 거래량의 하루 합이 일봉과 크게 다른 날 수(받은 봉 안의 날만)
export const volumeOffDays = (b) => { const s = new Set((b && b.dayCheck && b.dayCheck.volumeOff) || []); return s.size ? (b.tRaw || b.t).filter((t) => s.has(t)).length : 0; };
function sessionNote(b) {
  const k = b.krTail;
  if (k && (k.full || k.closeOnly || k.none)) {
    const p = [k.full && `${k.full}일은 네이버 분봉으로 채움`, k.closeOnly && `${k.closeOnly}일은 종가만`, k.none && `${k.none}일은 빠짐`].filter(Boolean);
    return { text: `15:00~15:30: ${p.join(', ')}`, title: `시세 제공처(Yahoo)의 한국 분봉은 날마다 15:00 앞에서 끝납니다. 네이버가 분봉을 주는 최근 6거래일은 15:00~15:30 을 그대로 채우고, 그보다 오래된 날은 종가 봉 하나만 붙입니다(거래량은 알 수 없어 0). 한 번 채운 날은 이 컴퓨터에 모아 둡니다.${k.pending && k.pending.length ? ' 아직 받는 중인 날이 있어 잠시 뒤 다시 채웁니다.' : ''}` };
  }
  if (AUCTION_OUT.test(String(b.symbol).toUpperCase())) return { text: '장 끝 단일가 체결은 빠져 있음', title: '이 거래소의 분봉에는 장을 마칠 때 한 번에 맺는 종가 체결이 들어 있지 않아, 그날 마지막 봉의 종가가 일봉 종가와 조금 다를 수 있습니다.' };
  return null;
}
export const getSpark = (symbols, interval = '1d', range = '1mo', opts = {}) => askMany('spark', symbols, { interval, range }, { ttl: 60000, ...opts });
export const searchSymbols = (q) => apiGet('search', { q }, { ttl: 300000 });
export const getNews = (q, lang = 'ko') => apiGet('news', { q, lang }, { ttl: 300000 });
export const getFundamentals = (symbol) => apiGet('fundamentals', { symbol }, { ttl: 3600000 });
export const getSecFacts = (symbol) => apiGet('sec/facts', { symbol }, { ttl: 3600000 });
// older 를 켜면 최근 목록 앞의 오래된 정기 보고까지 받는다(1994년부터, 회사에 따라 10초쯤)
export const getSecFilings = (symbol, older = false) => apiGet('sec/filings', older ? { symbol, older: 1 } : { symbol }, { ttl: 900000 });
export const getKrDaily = (code, start, end) => apiGet('kr/daily', { code, start, end }, { ttl: 300000 });
// exchange: 'binance' | 'upbit' (가상자산) | 'krx' (한국 주식, 네이버 호가. symbol 은 여섯 자리 종목코드)
export const getOrderbook = (exchange, symbol, limit = 20) => apiGet('orderbook', { exchange, symbol, limit }, { ttl: 0, force: true });
export const getStatus = () => apiGet('status', {}, { ttl: 0, force: true });

// ---- 미국 상장 종목만 되는 자료(나스닥 사이트가 쓰는 공개 주소, 비공식): 옵션, 기관 보유, 내부자 거래, 실적 예상·달력, 요약
export const isUsListed = (symbol) => /^[A-Z][A-Z0-9]{0,5}([.-][A-Z]{1,2})?$/.test(String(symbol || '').toUpperCase()) && marketOf(symbol) === 'US';
// 옵션 시세(지연). expiry 가 없으면 모든 만기의 등가 근처 행사가, 있으면 그 만기의 모든 행사가. rows: [{ e: 만기, k: 행사가, c: [체결가, 매수호가, 매도호가, 거래량, 미결제약정], p: [...] }]
export const getOptions = (symbol, expiry = null) => apiGet('options', expiry ? { symbol, expiry } : { symbol }, { ttl: 120000 });
export const getHolders = (symbol) => apiGet('us/holders', { symbol }, { ttl: 3600000 });
export const getInsiders = (symbol) => apiGet('us/insiders', { symbol }, { ttl: 3600000 });
export const getEarnings = (symbol) => apiGet('us/earnings', { symbol }, { ttl: 3600000 });
export const getEarningsCalendar = (days = 10, symbols = [], back = 0) => apiGet('us/calendar', { days, back, symbols: symbols.join(',') }, { ttl: 1800000 });
export const getUsSummary = (symbol) => apiGet('us/summary', { symbol }, { ttl: 1800000 });
// 미국 상장 보통주·예탁증서 전체(약 5,300개): { columns, rows: [[기호, 이름, 값, 등락%, 거래량, 시가총액, 부문, 산업, 나라, 거래대금]…] }
export const getUsList = () => apiGet('us/list', {}, { ttl: 900000 });
// 같은 산업에서 시가총액이 가까운 회사. 산업을 알 수 없거나(버크셔) ETF 면 오류(404)나 industry: null
export const getUsPeers = (symbol) => apiGet('us/peers', { symbol }, { ttl: 3600000 });
// ---- 한국 상장 종목만 되는 자료(네이버 금융 모바일 화면이 쓰는 주소, 비공식): 시가총액·배수·목표가, 투자자별 순매수 60거래일, 실적과 증권사 추정치
// 종목코드는 여섯 자리이고 뒤 두 자리에는 글자가 올 수 있다(0193W0 같은 새 ETF, 00088K 같은 우선주)
const KR_SYMBOL = /^(\d{4}[0-9A-Z]{2})\.(KS|KQ)$/i;
export const isKrCode = (code) => /^\d{4}[0-9A-Z]{2}$/i.test(String(code || ''));
export const isKrListed = (symbol) => KR_SYMBOL.test(String(symbol || ''));
// 시장의 시가총액 위 1,000개와 그날 많이 오르내린 100개씩: market 은 'KOSPI' | 'KOSDAQ'. 열은 getUsList 와 같고 부문 칸에는 주식/ETF/ETN 이 들어 있다
export const getKrList = (market) => apiGet('kr/list', { market }, { ttl: 600000 });
// 업종 79개의 등락. no 를 주면 그 업종의 종목
export const getKrIndustries = (no = null, opts = {}) => apiGet('kr/industries', no == null ? {} : { no }, { ttl: 600000, ...opts });
export const getKrSummary = (symbol) => apiGet('kr/summary', { symbol }, { ttl: 600000 });
// 시가총액(미국 상장: 나스닥, 한국: 네이버). items: { 기호: { marketCap, currency } }  다른 시장은 skipped 에 담긴다
export const getCaps = (symbols) => askMany('caps', symbols, {}, { ttl: 1800000 });
// ---- 경제 발표 통계: 미국 물가·고용(미국 노동통계국), 나라별 정책금리·물가(국제결제은행). 월별, 최근 10년
export const getMacroUS = () => apiGet('macro/us', {}, { ttl: 3600000 });
export const getMacroWorld = () => apiGet('macro/world', {}, { ttl: 3600000 });
// 나라별 성장·고용: OECD 의 분기 성장률, 월별 실업률·산업생산·경기선행지수와 세계은행의 연간 성장률·실업률
// 미국 재무부의 만기별 국채 수익률(하루 한 번): { columns: ['date','m3','y2','y5','y10','y30'], rows: [['2026-12-09', …], …], missingYears, stale, source, fetchedAt }
export const getMacroYields = () => apiGet('macro/yields', {}, { ttl: 3600000 });
export const getMacroGrowth = () => apiGet('macro/growth', {}, { ttl: 3600000 });
// 경제 지표 발표 일정: { days: [{ date(미국 동부 날짜), rows: [[시각(세계시 초)|null, 나라, 지표 이름(영어), 결과, 예상, 이전]…], failed }], shift }
export const getEconCalendar = (days = 14, back = 2) => apiGet('macro/calendar', { days, back }, { ttl: 900000 });

// 여러 개를 한꺼번에 받되 동시에 limit 개까지만 요청한다. 실패한 항목은 {error} 로 남긴다.
export async function mapLimit(items, limit, fn, onProgress = null) {
  const out = new Array(items.length); let next = 0, done = 0;
  const worker = async () => { while (next < items.length) { const i = next++; try { out[i] = await fn(items[i], i); } catch (e) { out[i] = { error: e.message || String(e) }; } done++; if (onProgress) onProgress(done, items.length); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// 야후 기호의 꼬리 → [나라, 그 나라의 대표 지수, 지수 이름]. 2026-12-10 에 지수마다 5년치 일봉이 오는 것을 확인했다.
// 지수가 없는 꼬리(태국·사우디아라비아·폴란드·베트남·필리핀)는 야후가 지금 값만 주고 지난 봉을 주지 않는 곳이다.
const PLACE = {
  DE: ['독일', '^GDAXI', '독일 DAX'], F: ['독일', '^GDAXI', '독일 DAX'], BE: ['독일', '^GDAXI', '독일 DAX'], DU: ['독일', '^GDAXI', '독일 DAX'], HM: ['독일', '^GDAXI', '독일 DAX'], MU: ['독일', '^GDAXI', '독일 DAX'], SG: ['독일', '^GDAXI', '독일 DAX'],
  L: ['영국', '^FTSE', '영국 FTSE 100'], IL: ['영국', '^FTSE', '영국 FTSE 100'], PA: ['프랑스', '^FCHI', '프랑스 CAC 40'], AS: ['네덜란드', '^AEX', '네덜란드 AEX'], MI: ['이탈리아', 'FTSEMIB.MI', '이탈리아 FTSE MIB'], MC: ['스페인', '^IBEX', '스페인 IBEX 35'], SW: ['스위스', '^SSMI', '스위스 SMI'],
  BR: ['벨기에', '^BFX', '벨기에 BEL 20'], ST: ['스웨덴', '^OMX', '스웨덴 OMX 30'], HE: ['핀란드', '^OMXH25', '핀란드 OMX 25'], CO: ['덴마크', '^OMXC25', '덴마크 OMX 25'], OL: ['노르웨이', 'OSEBX.OL', '노르웨이 OSEBX'], VI: ['오스트리아', '^ATX', '오스트리아 ATX'], LS: ['포르투갈', 'PSI20.LS', '포르투갈 PSI'], IR: ['아일랜드', '^ISEQ', '아일랜드 ISEQ'], AT: ['그리스', 'GD.AT', '그리스 종합'],
  TO: ['캐나다', '^GSPTSE', '캐나다 TSX'], V: ['캐나다', '^GSPTSE', '캐나다 TSX'], NE: ['캐나다', '^GSPTSE', '캐나다 TSX'], CN: ['캐나다', '^GSPTSE', '캐나다 TSX'], MX: ['멕시코', '^MXX', '멕시코 IPC'], SA: ['브라질', '^BVSP', '브라질 보베스파'],
  AX: ['호주', '^AXJO', '호주 ASX 200'], NZ: ['뉴질랜드', '^NZ50', '뉴질랜드 NZX 50'], NS: ['인도', '^NSEI', '인도 니프티 50'], BO: ['인도', '^BSESN', '인도 센섹스'], SI: ['싱가포르', '^STI', '싱가포르 STI'], KL: ['말레이시아', '^KLSE', '말레이시아 KLCI'], JK: ['인도네시아', '^JKSE', '인도네시아 종합'],
  TA: ['이스라엘', 'TA35.TA', '이스라엘 TA-35'], IS: ['튀르키예', 'XU100.IS', '튀르키예 BIST 100'], JO: ['남아공', '^J203.JO', '남아공 종합'], BK: ['태국'], SR: ['사우디아라비아'], WA: ['폴란드'], VN: ['베트남'], PS: ['필리핀'], SN: ['칠레'], BA: ['아르헨티나'], PR: ['체코'], BD: ['헝가리'], QA: ['카타르'], AE: ['아랍에미리트'],
};
const suffixOf = (symbol) => { const m = /\.([A-Z]{1,4})$/.exec(String(symbol || '').toUpperCase()); return m ? m[1] : ''; };
// 손으로 친 기호를 야후 표기로: 'brk.b' → 'BRK-B'
export const normalizeSymbol = (symbol) => String(symbol || '').trim().toUpperCase().replace(/^([A-Z]{1,5})\.([AB])$/, '$1-$2');
// 가상자산의 쌍(server.py 의 CRYPTO_RE 와 같은 목록). 버크셔(BRK-B), 우선주(BAC-PL)와 겹치지 않게 뒤에 올 수 있는 것을 정해 둔다
const CRYPTO_PAIR = /^[A-Z0-9]+-(USD|KRW|USDT|USDC|EUR|GBP|JPY|CNY|INR|CAD|AUD|BTC|ETH)$/;
export function marketOf(symbol) {
  const s = String(symbol || '').toUpperCase();
  if (/\.(KS|KQ)$/.test(s)) return 'KR'; if (/\.T$/.test(s)) return 'JP'; if (/\.HK$/.test(s)) return 'HK'; if (/\.(SS|SZ)$/.test(s)) return 'CN'; if (/\.(TW|TWO)$/.test(s)) return 'TW';
  if (CRYPTO_PAIR.test(s)) return 'CRYPTO'; if (/=X$/.test(s)) return 'FX'; if (/=F$|\.(NYM|CMX|CBT|CME)$/.test(s)) return 'FUT'; if (s.startsWith('^') || /\.NYB$/.test(s)) return 'INDEX';
  if (/\.[A-Z]{1,4}$/.test(s) && !/\.[AB]$/.test(s)) return 'ETC'; return 'US';
}
export const MARKET_NAME = { KR: '한국', US: '미국', JP: '일본', HK: '홍콩', CN: '중국', TW: '대만', CRYPTO: '가상자산', FX: '환율', FUT: '선물', INDEX: '지수', ETC: '기타' };
// 화면에 적을 시장 이름. 유럽 등은 나라 이름으로(SAP.DE → 독일)
export const marketName = (symbol) => { const m = marketOf(symbol), p = m === 'ETC' ? PLACE[suffixOf(symbol)] : null; return p ? p[0] : MARKET_NAME[m]; };

const SP500 = ['^GSPC', 'S&P 500'];
const BENCH = { KR: ['^KS11', '코스피'], JP: ['^N225', '닛케이 225'], HK: ['^HSI', '항셍'], CN: ['000001.SS', '상하이종합'], TW: ['^TWII', '대만 가권'], CRYPTO: ['BTC-USD', '비트코인'], US: SP500 };
// 뉴욕과 다른 시간에 마감하는 지수들. 이런 것을 S&P 500 과 날짜로 맞추면 같은 날의 움직임이 하루 어긋나 베타·상관이 실제보다 작게 나온다
const NY_HOURS = ['TO', 'V', 'NE', 'CN', 'MX', 'SA', 'SN', 'BA', 'NYB', ''];
const AWAY = new Set(['^KS11', '^KQ11', '^KS200', '^N225', '^HSI', '^HSCE', '000001.SS', '399001.SZ', '^TWII', '^STOXX50E', '^STOXX', '^TOPX', ...Object.entries(PLACE).filter(([k]) => !NY_HOURS.includes(k)).map(([, v]) => v[1]).filter(Boolean)]);
const TOTAL_RETURN = new Set(['^GDAXI', '^BVSP', '^NZ50']);
// 비교할 지수. { symbol, name, away, total }
//  away: 이 종목과 비교 지수의 마감 시각이 달라 베타·상관·알파를 믿기 어렵다(화면은 까닭을 적고, 할인율에는 베타 1 을 쓴다).
//  total: 배당을 다시 넣은 것으로 셈하는 지수(나머지는 배당을 뺀 가격 지수).
// 비교할 지수가 자기 자신이면(S&P 500) symbol 이 같다.
export function benchmarkFor(symbol) {
  const s = String(symbol || '').toUpperCase(), m = marketOf(s), tail = suffixOf(s);
  let b = /\.KQ$/.test(s) ? ['^KQ11', '코스닥'] : /\.SZ$/.test(s) ? ['399001.SZ', '선전 성분'] : m === 'ETC' ? ((PLACE[tail] || [])[1] ? PLACE[tail].slice(1) : SP500) : BENCH[m] || SP500;
  if (b[0] === s) b = SP500;
  const away = b === SP500 && (AWAY.has(s) || (m === 'ETC' && !NY_HOURS.includes(tail)));
  return { symbol: b[0], name: b[1], away, total: TOTAL_RETURN.has(b[0]) };
}
// 비교 지수에 대해 화면에 적는 글(화면마다 다르게 쓰지 않게). away: 마감 시각이 다를 때만 있고 아니면 null, dividend: 지수가 배당을 넣는지
export const benchmarkNotes = (b) => ({
  away: b && b.away ? `비교 지수(${b.name})와 이 종목은 장을 마치는 시각이 달라, 날짜로 맞추면 같은 소식이 하루 어긋나 잡힙니다. 그래서 베타·상관은 실제보다 작게, 알파는 크게 나올 수 있습니다.` : null,
  dividend: b && b.total ? `${b.name}: 배당을 다시 넣은 것으로 셈하는 지수` : b ? `${b.name}: 배당을 넣지 않은 가격 지수` : '',
});
// 뉴스 검색어와 언어. 회사 이름의 꼬리(Inc. 따위)는 낱말째로만 지운다(Cincinnati 의 'inc' 를 지우면 안 된다)
const LEGAL = /(^|[\s,])(?:Inc|Incorporated|Corporation|Corp|Co\.?,?\s*Ltd|Ltd|Limited|Holdings|PLC|N\.V|S\.A)\.?(?=[\s,]|$)/gi;
export function plainName(name) { let s = String(name || ''), p; do { p = s; s = s.replace(LEGAL, '$1'); } while (s !== p); return s.replace(/,/g, ' ').replace(/\s+/g, ' ').trim(); }
export function newsQuery(symbol, name) {
  const m = marketOf(symbol), base = plainName(name || symbol) || String(symbol);
  if (m === 'KR') return { q: `${base} 주가`, lang: 'ko' };
  if (m === 'JP') return /[가-힣]/.test(base) ? { q: `${base} 주가`, lang: 'ko' } : { q: `${base} 株価`, lang: 'ja' };   // 우리말 이름으로는 일본어 기사를 찾지 못한다
  if (m === 'US') return { q: `${symbol} ${base} stock`, lang: 'en' };
  return { q: `${base}`, lang: 'en' };
}
// 한국 종목의 여섯 자리 코드(없으면 null)
export const yahooToKrCode = (symbol) => { const m = KR_SYMBOL.exec(String(symbol || '')); return m ? m[1].toUpperCase() : null; };

export const DEFAULT_WATCH = [
  { symbol: 'NVDA', name: '엔비디아' }, { symbol: 'AAPL', name: '애플' }, { symbol: 'MSFT', name: '마이크로소프트' }, { symbol: 'GOOGL', name: '알파벳' }, { symbol: 'AMZN', name: '아마존' }, { symbol: 'META', name: '메타' },
  { symbol: 'TSLA', name: '테슬라' }, { symbol: 'AVGO', name: '브로드컴' }, { symbol: 'AMD', name: 'AMD' }, { symbol: 'TSM', name: 'TSMC(ADR)' },
  { symbol: '005930.KS', name: '삼성전자' }, { symbol: '000660.KS', name: 'SK하이닉스' }, { symbol: '373220.KS', name: 'LG에너지솔루션' }, { symbol: '005380.KS', name: '현대차' }, { symbol: '035420.KS', name: 'NAVER' }, { symbol: '035720.KS', name: '카카오' },
  { symbol: '7203.T', name: '토요타' }, { symbol: '6758.T', name: '소니그룹' }, { symbol: '0700.HK', name: '텐센트' }, { symbol: '9988.HK', name: '알리바바' }, { symbol: '600519.SS', name: '귀주모태' }, { symbol: '2330.TW', name: 'TSMC' },
  { symbol: 'BTC-USD', name: '비트코인' }, { symbol: 'ETH-USD', name: '이더리움' },
];
export const INDEXES = [{ symbol: '^GSPC', name: 'S&P 500' }, { symbol: '^IXIC', name: '나스닥' }, { symbol: '^DJI', name: '다우' }, { symbol: '^KS11', name: '코스피' }, { symbol: '^KQ11', name: '코스닥' }, { symbol: '^N225', name: '닛케이 225' }, { symbol: '^HSI', name: '항셍' }, { symbol: '000001.SS', name: '상하이종합' }, { symbol: '^TWII', name: '대만 가권' }];
export const MACRO = [{ symbol: '^VIX', name: 'VIX(변동성 지수)', unit: '' }, { symbol: '^TNX', name: '미국 10년 금리', unit: '%' }, { symbol: '^FVX', name: '미국 5년 금리', unit: '%' }, { symbol: '^IRX', name: '미국 3개월 금리', unit: '%' }, { symbol: '^TYX', name: '미국 30년 금리', unit: '%' },
  { symbol: 'DX-Y.NYB', name: '달러 지수', unit: '' }, { symbol: 'KRW=X', name: '원/달러', unit: '원' }, { symbol: 'JPY=X', name: '엔/달러', unit: '엔' }, { symbol: 'GC=F', name: '금 선물', unit: '$' }, { symbol: 'CL=F', name: 'WTI 원유 선물', unit: '$' }, { symbol: 'HG=F', name: '구리 선물', unit: '$' }, { symbol: 'BTC-USD', name: '비트코인', unit: '$' }];
export const SECTOR_ETFS = [['XLK', '기술'], ['XLC', '커뮤니케이션'], ['XLY', '경기소비재'], ['XLP', '필수소비재'], ['XLF', '금융'], ['XLV', '헬스케어'], ['XLI', '산업재'], ['XLE', '에너지'], ['XLB', '소재'], ['XLU', '유틸리티'], ['XLRE', '부동산']].map(([symbol, name]) => ({ symbol, name }));
