import { searchEquities } from './equity-catalog.js';
// 웹에서 바로 여는 판(체험판)의 서버 대역. 화면이 부르는 /api/… 를 브라우저 안에서 받아 답한다.
//  실제 값: 가상자산(바이낸스·빗썸 공개 주소), 환율 기준값(유럽중앙은행, frankfurter.dev 로 받음), 국채 수익률·경제 통계(data/*.json. 만든 날의 공식 통계)
//  지어낸 값: 이름에 '예시'가 든 회사·지수·ETF·선물. 기호와 날짜로 정한 난수라 언제 열어도 지난 값이 같다. 실제 시장과 아무 관계가 없다.
const DAY = 86400, AT = Date.UTC(2026, 11, 1) / 1000, FROM = Date.UTC(2014, 0, 2) / 1000;   // AT: 예시 값이 기준값과 같아지는 날
const REPO = 'https://github.com/vetnam555-del/stock-chart-dashboard';
const now = () => Date.now() / 1000, has = Number.isFinite;
export class Fail extends Error { constructor(message, status = 404) { super(message); this.status = status; } }
const only = (what) => new Fail(`${what} 웹 체험판에 넣지 않았습니다. 내려받아 쓰는 판에서 볼 수 있습니다`, 404);

// ---------------------------------------------------------------- 난수
export function hash(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } x ^= x >>> 13; x = Math.imul(x, 0x5bd1e995); return (x ^ (x >>> 15)) >>> 0; }
const rnd = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// ---------------------------------------------------------------- 예시 종목
const PLACE = {
  US: { tz: 'America/New_York', zone: ['EST', 'EDT'], off: -18000, open: 34200, close: 57600, ccy: 'USD', mkt: '^GSPC' },
  KR: { tz: 'Asia/Seoul', zone: ['KST'], off: 32400, open: 32400, close: 55800, ccy: 'KRW', mkt: '^KS11' },
  JP: { tz: 'Asia/Tokyo', zone: ['JST'], off: 32400, open: 32400, close: 55800, ccy: 'JPY', mkt: '^N225' },
  HK: { tz: 'Asia/Hong_Kong', zone: ['HKT'], off: 28800, open: 34200, close: 57600, ccy: 'HKD', mkt: '^HSI' },
  CN: { tz: 'Asia/Shanghai', zone: ['CST'], off: 28800, open: 34200, close: 54000, ccy: 'CNY', mkt: '000001.SS' },
  TW: { tz: 'Asia/Taipei', zone: ['CST'], off: 28800, open: 32400, close: 48600, ccy: 'TWD', mkt: '^TWII' },
};
const T = {};
const put = (sym, name, place, type, px, mu, beta, vol, more = {}) => { T[sym] = { sym, name: name.startsWith('예시') ? name : `${name}(예시)`, place, type, px, mu, beta, vol, ...more }; };
// 회사: shares 주식 수, pe 기준값에서의 PER, m 순이익률, g 해마다 느는 비율, div 한 해 배당수익률
const co = (sym, name, place, px, mu, beta, vol, sector, shares, pe, m, g, div = 0) => put(sym, name, place, 'EQUITY', px, mu, beta, vol, { sector, shares, pe, m, g, div });
co('EXCHIP', '예시반도체', 'US', 180, 0.28, 1.6, 0.30, '반도체', 24e8, 34, 0.42, 0.30, 0.001); co('EXSOFT', '예시소프트', 'US', 420, 0.17, 1.0, 0.16, '소프트웨어', 7e9, 30, 0.34, 0.14, 0.008); co('EXPHON', '예시디바이스', 'US', 240, 0.18, 1.1, 0.16, '전자기기', 14e9, 29, 0.25, 0.08, 0.005);
co('EXNET', '예시네트웍스', 'US', 95, 0.12, 1.1, 0.24, '인터넷', 5e9, 22, 0.24, 0.11); co('EXAUTO', '예시모터스', 'US', 260, 0.14, 1.7, 0.42, '자동차', 3e9, 70, 0.07, 0.15); co('EXSHOP', '예시스토어', 'US', 64, 0.06, 0.7, 0.18, '유통', 2e9, 19, 0.05, 0.05, 0.02);
co('EXBIO', '예시바이오', 'US', 38, 0.02, 0.9, 0.40, '제약', 8e8, 26, 0.16, 0.06); co('EXFOOD', '예시푸드', 'US', 72, 0.05, 0.5, 0.11, '식품', 43e8, 23, 0.22, 0.04, 0.03);
// 한국 예시 종목의 코드에는 거래소가 종목코드에 쓰지 않는 글자 U 를 넣어 실제 종목과 겹치지 않게 했다
co('0001U0.KS', '예시전자', 'KR', 70000, 0.10, 1.1, 0.20, '반도체', 59e8, 14, 0.12, 0.09, 0.021); co('0002U0.KS', '예시메모리', 'KR', 210000, 0.20, 1.5, 0.32, '반도체', 7e8, 11, 0.22, 0.18, 0.007); co('0003U0.KS', '예시자동차', 'KR', 190000, 0.06, 0.9, 0.22, '자동차', 2e8, 6, 0.07, 0.06, 0.045);
co('0004U0.KS', '예시플랫폼', 'KR', 160000, 0.04, 1.0, 0.27, '인터넷', 15e7, 24, 0.15, 0.10, 0.006); co('0005U0.KS', '예시화학', 'KR', 85000, -0.04, 1.2, 0.30, '화학', 7e7, 18, 0.04, 0.02, 0.018); co('0006U0.KQ', '예시바이오랩', 'KR', 42000, 0.03, 1.1, 0.50, '제약', 5e7, 45, 0.18, 0.15);
co('EX01.T', '예시공업', 'JP', 2800, 0.09, 1.0, 0.18, '자동차', 13e9, 10, 0.09, 0.05, 0.027);
for (const [s, n, p, px, mu, v] of [['^GSPC', '미국 대형주 지수', 'US', 5000, 0.10, 0.16], ['^IXIC', '미국 기술주 지수', 'US', 16000, 0.14, 0.08], ['^DJI', '미국 우량주 지수', 'US', 40000, 0.08, 0.04], ['^KS11', '한국 종합 지수', 'KR', 2500, 0.04, 0.16], ['^KQ11', '한국 성장주 지수', 'KR', 800, 0.04, 0.10], ['^N225', '일본 대표 지수', 'JP', 30000, 0.08, 0.18],
  ['^HSI', '홍콩 대표 지수', 'HK', 20000, 0.01, 0.20], ['000001.SS', '중국 종합 지수', 'CN', 3000, 0.02, 0.16], ['^TWII', '대만 종합 지수', 'TW', 18000, 0.10, 0.17]]) put(s, n, p, 'INDEX', px, mu, 1, v, { market: !/IXIC|DJI|KQ11/.test(s) });
for (const [s, n, px, mu, b, v] of [['SPY', '미국 대형주 ETF', 500, 0.10, 1, 0.004], ['QQQ', '미국 기술주 ETF', 400, 0.14, 1.2, 0.07], ['XLK', '기술 업종 ETF', 200, 0.17, 1.25, 0.08], ['XLC', '커뮤니케이션 업종 ETF', 90, 0.10, 1.05, 0.09], ['XLY', '경기소비재 업종 ETF', 180, 0.10, 1.15, 0.09], ['XLP', '필수소비재 업종 ETF', 75, 0.06, 0.55, 0.07], ['XLF', '금융 업종 ETF', 45, 0.09, 1.0, 0.10], ['XLV', '헬스케어 업종 ETF', 140, 0.08, 0.7, 0.08],
  ['XLI', '산업재 업종 ETF', 120, 0.09, 1.0, 0.07], ['XLE', '에너지 업종 ETF', 85, 0.04, 0.9, 0.22], ['XLB', '소재 업종 ETF', 85, 0.06, 1.0, 0.10], ['XLU', '유틸리티 업종 ETF', 70, 0.06, 0.5, 0.12], ['XLRE', '부동산 업종 ETF', 40, 0.05, 0.85, 0.12]]) put(s, n, 'US', 'ETF', px, mu, b, v, { div: 0.013, shares: 8e8 });
for (const [s, n, px, mu, v, carry] of [['CL', '원유 선물', 70, 0, 0.34, -0.04], ['NG', '천연가스 선물', 3, 0, 0.55, 0.06], ['GC', '금 선물', 2000, 0.08, 0.15, 0.04], ['HG', '구리 선물', 4, 0.04, 0.22, 0.02], ['ZC', '옥수수 선물', 450, 0, 0.24, 0.05], ['ES', '미국 대형주 지수 선물', 5000, 0.10, 0.17, 0.03], ['SI', '은 선물', 25, 0.06, 0.28, 0.04]]) put(`${s}=F`, n, 'US', 'FUTURE', px, mu, 0.1, v, { carry });
put('^VIX', '변동성 지수', 'US', 'INDEX', 16, 0, 0, 0, { vix: true });
export const EXAMPLES = T;
export const COINS = [['BTC', '비트코인'], ['ETH', '이더리움'], ['SOL', '솔라나'], ['XRP', '리플'], ['BNB', 'BNB'], ['DOGE', '도지코인'], ['ADA', '에이다'], ['AVAX', '아발란체'], ['LINK', '체인링크'], ['LTC', '라이트코인'], ['DOT', '폴카닷'], ['TRX', '트론']];
const COIN = Object.fromEntries(COINS);

// ---------------------------------------------------------------- 날짜(예시 종목은 주말만 쉰다)
const nth = (y, m, n) => { const d = new Date(Date.UTC(y, m, 1)).getUTCDay(); return Date.UTC(y, m, 1 + ((7 - d) % 7) + 7 * (n - 1)) / 1000; };
const usSummer = (day) => { const y = new Date(day * 1000).getUTCFullYear(); return day >= nth(y, 2, 2) && day < nth(y, 10, 1); };
const offOf = (P, day) => P.off + (P.tz === 'America/New_York' && usSummer(day) ? 3600 : 0);   // day: 그 나라 날짜의 세계시 0시
const weekday = (day) => { const d = new Date(day * 1000).getUTCDay(); return d > 0 && d < 6; };
const localDay = (P, ts) => { const d = Math.floor((ts + P.off) / DAY) * DAY; return Math.floor((ts + offOf(P, d)) / DAY) * DAY; };
const iso = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
const minutes = (P) => (P.close - P.open) / 60;

// ---------------------------------------------------------------- 예시 일봉
const days = new Map();
// 한 종목의 모든 일봉 { day[], o, h, l, c, v }. 오늘 장이 열렸으면 지금 시각까지의 봉을 끝에 붙인다.
function rawDaily(sym) {
  if (days.has(sym)) return days.get(sym);
  const x = T[sym], P = PLACE[x.place], list = []; for (let d = FROM - (FROM % DAY); d <= localDay(P, now()) + DAY; d += DAY) if (weekday(d)) list.push(d);
  const n = list.length, c = new Array(n), o = new Array(n), h = new Array(n), l = new Array(n), v = new Array(n), ret = new Array(n);
  if (x.vix) {   // 예시 지수의 최근 출렁임과 하락에서 만든다
    const m = rawDaily('^GSPC'), r = rnd(hash(sym)); let prev = x.px;
    for (let i = 0; i < n; i++) { const a = m.ret.slice(Math.max(0, i - 20), i + 1), sd = Math.sqrt(a.reduce((s, q) => s + q * q, 0) / a.length) * Math.sqrt(252) * 100, drop = m.ret.slice(Math.max(0, i - 4), i + 1).reduce((s, q) => s + q, 0); c[i] = Math.max(10, 0.8 * prev + 0.2 * (sd * 1.1 + 3) - drop * 45 + gauss(r) * 0.5); o[i] = i ? (prev + c[i]) / 2 : c[i]; h[i] = Math.max(o[i], c[i]) * (1 + r() * 0.04); l[i] = Math.min(o[i], c[i]) * (1 - r() * 0.04); v[i] = 0; ret[i] = i ? c[i] / prev - 1 : 0; prev = c[i]; }
    const out = { day: list, o, h, l, c, v, ret }; days.set(sym, out); return out;
  }
  const M = x.market ? null : rawDaily(P.mkt), r = rnd(hash(sym)), cum = new Array(n), gap = new Array(n), hi = new Array(n), lo = new Array(n); let s = 0, vol = 1;
  for (let i = 0; i < n; i++) {
    const z = gauss(r), jump = r() < 0.006 ? gauss(r) * 3 : 0; vol = Math.min(2.6, Math.max(0.55, 0.93 * vol + 0.07 * (0.35 + 0.82 * Math.abs(z + jump)))); const sd = (x.vol / Math.sqrt(252)) * vol, e = sd * (z + jump);
    const mr = M ? M.ret[i] - T[P.mkt].mu / 252 : 0, q = Math.max(-0.28, Math.min(0.28, x.mu / 252 + (M ? x.beta * mr : 0) + e)), wide = sd + (M ? Math.abs(mr) * x.beta * 0.5 : 0) + 0.002;
    ret[i] = q; s += Math.log(1 + q); cum[i] = s; gap[i] = q * r() * 0.6; hi[i] = Math.abs(gauss(r)) * wide * 0.55; lo[i] = Math.abs(gauss(r)) * wide * 0.55; v[i] = Math.exp(gauss(r) * 0.28) * (0.7 + 12 * Math.abs(q)) * vol;
  }
  let a = 0; while (a + 1 < n && list[a + 1] <= AT) a++;
  const tick = tickOf(x), avg = x.type === 'INDEX' ? 3e9 : x.type === 'FUTURE' ? 2e5 : x.type === 'ETF' ? 4e7 : x.shares * 0.004;
  for (let i = 0; i < n; i++) { const p = x.px * Math.exp(cum[i] - cum[a]), b = i ? x.px * Math.exp(cum[i - 1] - cum[a]) : p; c[i] = tick(p); o[i] = tick(b * (1 + gap[i])); h[i] = tick(Math.max(o[i], c[i]) * (1 + hi[i])); l[i] = tick(Math.min(o[i], c[i]) * (1 - lo[i])); h[i] = Math.max(h[i], o[i], c[i]); l[i] = Math.min(l[i], o[i], c[i]); v[i] = Math.round(avg * v[i]); }
  const out = { day: list, o, h, l, c, v, ret }; days.set(sym, out); return out;
}
// 값의 최소 눈금. 한국 주식은 실제 호가 단위를 따른다
function tickOf(x) {
  if (x.place === 'KR' && x.type === 'EQUITY') return (p) => { const u = p < 2000 ? 1 : p < 5000 ? 5 : p < 20000 ? 10 : p < 50000 ? 50 : p < 200000 ? 100 : p < 500000 ? 500 : 1000; return Math.round(p / u) * u; };
  const d = x.place === 'JP' && x.type === 'EQUITY' ? 1 : x.px < 10 ? 3 : 2; return (p) => +p.toFixed(d);
}
// 하루의 1분 길. 그날의 시가에서 종가로 가며 고가와 저가에 닿는다
const paths = new Map();
function path(sym, i) {
  const key = `${sym}|${i}`; if (paths.has(key)) return paths.get(key);
  const x = T[sym], D = rawDaily(sym), n = minutes(PLACE[x.place]), r = rnd(hash(key)), w = new Float64Array(n + 1); for (let k = 1; k <= n; k++) w[k] = w[k - 1] + gauss(r);
  const o = D.o[i], c = D.c[i], top = Math.max(o, c), bot = Math.min(o, c), unit = Math.max(D.h[i] - D.l[i], o * 0.001) / Math.sqrt(n) / 1.3, p = new Float64Array(n + 1); let a = 0, b = 0;
  for (let k = 0; k <= n; k++) { p[k] = o + ((c - o) * k) / n + (w[k] - (w[n] * k) / n) * unit; if (p[k] > p[a]) a = k; if (p[k] < p[b]) b = k; }
  const up = p[a] - top, dn = bot - p[b], tick = tickOf(x);
  for (let k = 0; k <= n; k++) { if (p[k] > top && up > 0) p[k] = top + ((p[k] - top) * (D.h[i] - top)) / up; else if (p[k] < bot && dn > 0) p[k] = bot - ((bot - p[k]) * (bot - D.l[i])) / dn; p[k] = tick(p[k]); }
  if (up <= 0) p[Math.min(n - 1, Math.max(1, a))] = D.h[i]; if (dn <= 0) p[Math.min(n - 1, Math.max(1, b))] = D.l[i];   // 시가나 종가가 그날의 끝값이면 바로 옆 1분에서 고가·저가에 닿게 한다 p[0] = o; p[n] = c;
  const vol = new Float64Array(n); let s = 0; for (let k = 0; k < n; k++) { const u = (k + 0.5) / n; vol[k] = (0.5 + 2.4 * (2 * u - 1) ** 2) * (0.5 + r()); s += vol[k]; } for (let k = 0; k < n; k++) vol[k] = Math.round((D.v[i] * vol[k]) / s);
  const out = { p, vol }; if (paths.size > 3000) paths.clear(); paths.set(key, out); return out;
}
const bar = (t, o) => ({ t, o, h: o, l: o, c: o, v: 0 }), grow = (b, hi, lo, c, v) => { if (hi > b.h) b.h = hi; if (lo < b.l) b.l = lo; b.c = c; b.v += v; };
function slice(q, i, a, b) { const out = bar(0, q.p[a]); for (let k = a; k < b; k++) grow(out, Math.max(q.p[k], q.p[k + 1]), Math.min(q.p[k], q.p[k + 1]), q.p[k + 1], q.vol[k]); return out; }
const session = (P, day) => { const z = offOf(P, day); return { start: day + P.open - z, end: day + P.close - z }; };
export function daily(sym) {
  const x = T[sym], P = PLACE[x.place], D = rawDaily(sym), ts = now(), out = [];
  for (let i = 0; i < D.day.length; i++) { const s = session(P, D.day[i]); if (s.start + 60 > ts) break; if (s.end <= ts) out.push({ t: s.start, day: D.day[i], i, o: D.o[i], h: D.h[i], l: D.l[i], c: D.c[i], v: D.v[i] }); else { const k = Math.min(minutes(P), Math.floor((ts - s.start) / 60)), b = slice(path(sym, i), i, 0, k); out.push({ ...b, t: s.start, day: D.day[i], i, live: k }); } }
  return out;
}
const STEP = { '1m': 1, '2m': 2, '5m': 5, '15m': 15, '30m': 30, '60m': 60, '1h': 60, '90m': 90 };
const SPAN = { '1mo': 31, '2mo': 61, '3mo': 92, '6mo': 183, '1y': 365, '2y': 730, '5y': 1826, '10y': 3652, '60d': 60, '7d': 7 };
const cutRange = (list, range) => { const d = /^(\d+)d$/.exec(range || ''); if (d && +d[1] <= 10) { const keep = [...new Set(list.map((b) => b.day))].slice(-d[1]); return list.filter((b) => b.day >= keep[0]); } if (!SPAN[range]) return list; const from = now() - SPAN[range] * DAY; return list.filter((b) => b.t >= from); };
const monday = (day) => day - ((new Date(day * 1000).getUTCDay() + 6) % 7) * DAY, first = (day) => { const d = new Date(day * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; };
function group(list, keyOf, P) { const out = []; let key = null; for (const b of list) { const k = keyOf(b.day); if (k !== key) { out.push({ ...b, t: k - (P ? offOf(P, k) : 0), day: k, v: 0 }); key = k; } grow(out[out.length - 1], b.h, b.l, b.c, b.v); } return out; }

const NAMES = { INDEX: '예시 지수', ETF: '예시 ETF', EQUITY: '예시 시세', FUTURE: '예시 선물' };
function metaOf(x, P, all, interval) {
  const last = all[all.length - 1], before = all[all.length - 2] || last, z = offOf(P, last.day), ss = session(P, last.day), year = all.slice(-252), zone = P.zone[z === P.off ? 0 : P.zone.length - 1], span = (a, b) => ({ timezone: zone, start: a, end: b, gmtoffset: z });
  return { currency: P.ccy, symbol: x.sym, exchangeName: 'DEMO', quoteTimeKind: 'example', fullExchangeName: NAMES[x.type], instrumentType: x.type, firstTradeDate: FROM, regularMarketTime: Math.floor(last.live ? ss.start + last.live * 60 : ss.end), gmtoffset: z, timezone: zone, exchangeTimezoneName: P.tz, regularMarketPrice: last.c, fiftyTwoWeekHigh: Math.max(...year.map((b) => b.h)), fiftyTwoWeekLow: Math.min(...year.map((b) => b.l)), regularMarketDayHigh: last.h, regularMarketDayLow: last.l, regularMarketVolume: last.v,
    longName: x.name, shortName: x.name, chartPreviousClose: before.c, previousClose: before.c, priceHint: 2, dataGranularity: interval, currentTradingPeriod: { pre: span(ss.start, ss.start), regular: span(ss.start, ss.end), post: span(ss.end, ss.end) }, hasPrePostMarketData: false };
}
const pack = (sym, interval, bars, meta, more = {}) => ({ t: bars.map((b) => b.t), o: bars.map((b) => b.o), h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c), v: bars.map((b) => b.v), symbol: sym, interval, meta, evidenceKind: meta.exchangeName === 'DEMO' ? 'example' : ['BNC', 'BTH', 'DAILY'].includes(meta.exchangeName) ? 'observed' : 'unknown', adj: null, dividends: [], splits: [], droppedBars: 0, lastBarRepaired: null, gapBeforeLast: false, liveRowMerged: false, patched: {}, volumeFixed: [], openVolumeMissing: null, emptyLast: false, snapLast: null, krTail: null, source: '지어낸 예시 값', fetchedAt: Math.floor(now()), ...more });

// 석 달마다 같은 배당
function dividendsOf(x, all) { if (!x.div) return []; const out = []; for (const b of all) { const d = new Date(b.day * 1000), m = d.getUTCMonth(); if (m % 3 !== 1 || d.getUTCDate() < 10) continue; const key = `${d.getUTCFullYear()}-${m}`; if (out.length && out[out.length - 1].key === key) continue; out.push({ key, t: b.t, amount: tickOf({ ...x, place: 'US', px: x.px < 1000 ? 1 : 1e4 })((b.c * x.div) / 4) }); } return out.filter((q) => q.amount > 0).map(({ t, amount }) => ({ t, amount })); }
function adjusted(all, divs) { const out = all.map((b) => b.c); let k = divs.length - 1, f = 1; for (let i = all.length - 1; i >= 0; i--) { out[i] = all[i].c * f; while (k >= 0 && divs[k].t >= all[i].t) { if (i > 0) f *= 1 - divs[k].amount / all[i - 1].c; k--; } } return out; }

// 만기가 따로 있는 선물(CLF27.NYM): 앞 만기의 값에 남은 달만큼의 차이를 더한다
const FUT = /^(CL|NG|GC|HG|ZC|ES|SI)([FGHJKMNQUVXZ])(\d\d)\.(NYM|CMX|CBT|CME)$/;
function futureOf(sym) { const m = FUT.exec(sym); if (!m) return null; const x = T[`${m[1]}=F`], month = 'FGHJKMNQUVXZ'.indexOf(m[2]), end = Date.UTC(2000 + +m[3], month, 1) / 1000; return { x, f: (t) => Math.exp(x.carry * Math.max(0, (end - t) / (365 * DAY))), season: m[1] === 'NG' ? 1 + 0.12 * Math.cos(((month - 0.5) / 12) * 2 * Math.PI) : 1 }; }

export function exampleChart(sym, interval, range) {
  const fut = futureOf(sym), x = fut ? fut.x : T[sym], P = PLACE[x.place]; let all = daily(x.sym);
  if (fut) { const k = tickOf(x); all = all.map((b) => { const f = fut.f(b.t) * fut.season; return { ...b, o: k(b.o * f), h: k(b.h * f), l: k(b.l * f), c: k(b.c * f) }; }); }
  const meta = metaOf({ ...x, sym, name: fut ? `${x.name} ${sym}` : x.name }, P, all, interval);
  if (STEP[interval]) {
    if (x.vix) throw new Fail('예시 변동성 지수는 일봉만 있습니다'); const step = STEP[interval], out = [];
    for (const d of cutRange(all, range)) { const s = session(P, d.day), q = path(x.sym, d.i), end = d.live || minutes(P); for (let a = 0; a < end; a += step) { const b = slice(q, d.i, a, Math.min(end, a + step)); b.t = s.start + a * 60; b.day = d.day; out.push(b); } }
    return pack(sym, interval, out, meta);
  }
  if (interval === '1wk' || interval === '1mo') return pack(sym, interval, cutRange(group(all, interval === '1wk' ? monday : first, P), range), meta);
  const divs = dividendsOf(x, all), adj = adjusted(all, divs), keep = cutRange(all.map((b, i) => ({ ...b, adj: adj[i] })), range), from = keep.length ? keep[0].t : 0;
  return pack(sym, '1d', keep, meta, { adj: keep.map((b) => b.adj), dividends: divs.filter((d) => d.t >= from) });
}

// ---------------------------------------------------------------- 실제 값: 가상자산
const net = new Map(), feeds = new Map();
// 이 탭에서 실제로 공급처에 보낸 요청만 센다. 사용자의 검색어·기호·URL·파일 내용은 기록하지 않는다.
const diag = { calls: 0, hits: 0, errors: 0, byHost: {}, recent: [] };
const feedHost = u => /^https:\/\/(api\.(?:binance\.com|bithumb\.com|frankfurter\.dev))\//.exec(u)?.[1];
// 대기열부터 본문 수신까지 한 번에 제한한다. 같은 요청은 합치고, 제한 응답은 공급처 전체에 적용한다.
async function getTimed(url, ttl, what, fromNetwork = true, decode) {
  const budget = 15000, hit = net.get(url), host = feedHost(url);
  if (hit && Date.now() - hit.at < (hit.pending ? budget : ttl)) { if (host && !hit.pending) diag.hits++; return hit.p; }
  if (!feeds.has(what)) feeds.set(what, { active: 0, queue: [], until: 0 });
  const feed = feeds.get(what), limited = () => new Fail(`${what} 요청이 제한되었습니다. ${Math.max(1, Math.ceil((feed.until - Date.now()) / 1000))}초 뒤에 다시 받아 주세요`, 503);
  if (Date.now() < feed.until) throw limited();
  if (feed.queue.length >= 60) throw new Fail(`${what}에 대기 중인 요청이 많습니다. 잠시 뒤 다시 받아 주세요`, 503);
  const rec = { at: Date.now(), pending: true, p: null };
  rec.p = (async () => {
    let wake, timer, done = false, startedAt = null;
    const record = status => { if (host && startedAt !== null) { if (status !== 200) diag.errors++; diag.recent.push({ host, status, ms: Math.max(0, Date.now() - startedAt) }); if (diag.recent.length > 80) diag.recent.shift(); } };
    const gate = new Promise((go) => { if (feed.active < 3) { feed.active++; go(); } else { wake = go; feed.queue.push(go); } });
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => {
      if (done) return; done = true;
      reject(new Fail(`${what} 응답 시간이 초과되었습니다. 잠시 뒤 다시 받아 주세요`, 504));
      controller?.abort();
    }, budget); });
    const read = async () => {
      await gate;
      if (done) return;
      if (Date.now() < feed.until) throw limited();
      if (host) { startedAt = Date.now(); diag.calls++; diag.byHost[host] = (diag.byHost[host] || 0) + 1; }
      let r; try { r = await realFetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', ...(fromNetwork ? { cache: 'no-store' } : {}), ...(controller ? { signal: controller.signal } : {}) }); }
      catch (_) { throw new Fail(`${what}에 닿지 못했습니다. 인터넷 연결을 확인한 뒤 다시 받아 주세요`, 502); }
      if (done) return;  // 취소를 무시한 전송이 뒤늦게 끝나도 새 캐시·제한 시간을 건드리지 않는다.
      if (r.status === 429 || r.status === 418) {
        const retry = r.headers?.get?.('Retry-After'), ms = /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
        feed.until = Math.max(feed.until, Date.now() + (has(ms) ? Math.max(1000, ms) : 30000)); throw limited();
      }
      if (!r.ok) { const missing = r.status === 400 || r.status === 404; throw new Fail(missing ? `${what}에 없는 종목이거나 받을 수 없는 기간입니다` : `${what}이 답하지 않았습니다(${r.status})`, missing ? 404 : 502); }
      let value; try { value = await r.json(); } catch (_) { throw new Fail(`${what}의 응답 본문을 읽지 못했습니다. 다시 받아 주세요`, 502); }
      if (done) return;
      const receivedAt = Math.floor(now()); return { value: decode ? decode(value, receivedAt) : value, receivedAt };
    };
    try {
      const result = await Promise.race([deadline, read()]); rec.pending = false; rec.at = Date.now();
      // 최신 페이지가 비어 실패한 조회는 곧바로 다시 받을 수 있다. 상장 전 과거 페이지의 빈 결과는 재사용한다.
      if (decode && !result.value.length && ttl <= budget && net.get(url) === rec) net.delete(url);
      record(200); return result;
    } catch (e) { record(e.status || 502); throw e; }
    finally {
      done = true; if (typeof clearTimeout === 'function') clearTimeout(timer);
      const i = wake ? feed.queue.indexOf(wake) : -1;
      if (i !== -1) feed.queue.splice(i, 1); else if (feed.queue.length) feed.queue.shift()(); else feed.active--;
    }
  })();
  net.set(url, rec); rec.p.catch(() => { if (net.get(url) === rec) net.delete(url); });
  if (net.size > 300) net.delete(net.keys().next().value); return rec.p;
}
const get = (url, ttl, what) => getTimed(url, ttl, what, false).then((r) => r.value);
const PAIR = /^([A-Z0-9]{2,12})-(USD|USDT|USDC|KRW|EUR|BTC|ETH)$/, BN = { '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '60m': '1h', '1h': '1h', '1d': '1d', '1wk': '1w', '1mo': '1M' }, SEC = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '60m': 3600, '1h': 3600, '1d': DAY, '1wk': 7 * DAY, '1mo': 30 * DAY };
const startOf = (range) => { const d = /^(\d+)d$/.exec(range || ''), span = d ? +d[1] : SPAN[range]; return span ? now() - span * DAY : Date.UTC(2017, 0, 1) / 1000; };
async function binance(market, interval, range, decode) {
  const step = SEC[interval] * 1000, size = step * 1000, end = Date.now(), from = Math.max(Date.UTC(2009, 0, 1), Math.floor(startOf(range) * 1000 / step) * step), pages = Math.ceil((end - from) / size), out = [];
  for (let i = Math.max(0, pages - 60); i < pages; i++) {
    const s = from + i * size, past = i < pages - 1;
    const { value } = await getTimed(`https://api.binance.com/api/v3/klines?symbol=${market}&interval=${BN[interval]}&startTime=${s}${past ? '&endTime=' + (s + size - 1) : ''}&limit=1000`, past ? 36e5 : 8000, '바이낸스', true, (rows, at) => decode(rows, at, s, past ? s + size : Infinity));
    out.push(...value);
  }
  return out;
}
// 빗썸은 체결이 없는 시간의 봉을 주지 않는다. 시각 간격을 추측하지 않고 가장 오래된 봉 직전부터 이어 받는다(to: 한국 시각, 미포함).
async function bithumb(market, interval, range, decode) {
  const kind = { '1d': 'days', '1wk': 'weeks', '1mo': 'months' }[interval] || `minutes/${STEP[interval]}`, from = startOf(range), out = [];
  let to = 0;
  for (let i = 0; i <= 90; i++) {
    const url = `https://api.bithumb.com/v1/candles/${kind}?market=${market}&count=200${to ? '&to=' + new Date((to + 32400) * 1000).toISOString().slice(0, 19) : ''}`;
    const { value } = await getTimed(url, to ? 36e5 : 8000, '빗썸', true, (rows, at) => decode(rows, at, 0, to ? to * 1000 : Infinity));
    out.push(...value);
    if (value.length < 200 || value[value.length - 1].t <= from - SEC[interval]) break;
    to = value[value.length - 1].t;
  }
  return out.reverse().filter((b) => b.t >= from - SEC[interval]);
}
async function coinBars(sym, interval, range) {
  const m = PAIR.exec(sym); if (!m) throw new Fail('체험판에서 열 수 없는 가상자산입니다'); if (!Object.hasOwn(BN, interval)) throw new Fail('체험판에 없는 봉 간격입니다');
  const base = m[1], quote = m[2] === 'USD' ? 'USDT' : m[2], kr = quote === 'KRW', market = kr ? 'KRW-' + base : base + quote, what = kr ? '빗썸' : '바이낸스';
  const invalid = (field) => new Fail(`${what} ${market} 봉의 ${field} 확인에 실패해 시세와 수익률을 계산하지 않았습니다`, 502);
  const num = (x) => typeof x === 'number' || (typeof x === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(x)) ? Number(x) : NaN;
  const decode = (rows, receivedAt, lo, hi) => {
    if (!Array.isArray(rows) || rows.length > (kr ? 200 : 1000)) throw invalid('응답 형식');
    let previous;
    return rows.map((k) => {
      if (kr ? (!k || typeof k !== 'object' || Array.isArray(k)) : (!Array.isArray(k) || k.length < 8)) throw invalid('자료 형식');
      if (kr && 'market' in k && k.market !== market) throw invalid('거래쌍');
      let ms;
      if (kr) {
        // timestamp는 봉 시작이 아니다. UTC 시작 시각만 읽고, 2월 30일처럼 자동 보정된 날짜도 거른다.
        const stamp = typeof k.candle_date_time_utc === 'string' && /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.000)?Z?$/.exec(k.candle_date_time_utc);
        ms = stamp ? Date.parse(stamp[1] + 'Z') : NaN;
        if (!has(ms) || new Date(ms).toISOString().slice(0, 19) !== stamp[1]) throw invalid('시각');
      } else ms = num(k[0]);  // [0]은 봉 시작(ms). [6]은 아직 오지 않았을 수도 있는 종료 시각이다.
      if (!Number.isSafeInteger(ms) || ms < Date.UTC(2009, 0, 1) || ms % 60000 !== 0 || ms > receivedAt * 1000 || ms < lo || ms >= hi || (previous != null && (kr ? ms >= previous : ms <= previous))) throw invalid('시각 또는 순서');
      previous = ms;
      const [o, h, l, c, v] = (kr ? [k.opening_price, k.high_price, k.low_price, k.trade_price, k.candle_acc_trade_price] : [k[1], k[2], k[3], k[4], k[7]]).map(num);
      if (![o, h, l, c].every((p) => has(p) && p > 0) || l > Math.min(o, c) || h < Math.max(o, c)) throw invalid('시가·고가·저가·종가');
      if (!has(v) || v < 0) throw invalid('거래대금');
      return { t: ms / 1000, o, h, l, c, v, receivedAt };  // v는 수량이 아니라 호가 통화 단위. 무거래 봉의 0은 유효하다.
    });
  };
  const bars = await (kr ? bithumb : binance)(market, interval, range, decode);
  if (!bars.length) throw new Fail(`${what} ${market}의 요청 기간에 받은 봉이 없어 시세와 수익률을 계산할 수 없습니다`, 404);
  return { bars, kr, base, quote };
}
async function coinChart(sym, interval, range) {
  const { bars, kr, base, quote } = await coinBars(sym, interval, range), last = bars[bars.length - 1], z = kr ? 32400 : 0, zone = kr ? ['KST', 'Asia/Seoul'] : ['UTC', 'UTC'], d0 = Math.floor((now() + z) / DAY) * DAY - z, name = `${COIN[base] || base}${kr ? '(원화)' : ''}`, span = (a, b) => ({ timezone: zone[0], start: a, end: b, gmtoffset: z });
  let year, dailyError;
  try { year = interval === '1d' && range === '1y' ? bars : (await coinBars(sym, '1d', '1y')).bars; } catch (e) { dailyError = e.message; }
  const weeks = year?.filter((b) => b.t > now() - 52 * 7 * DAY), days = year || (interval === '1d' ? bars : []), tip = days[days.length - 1], today = tip && now() - tip.t < DAY ? tip : null, prev = days[days.length - 2], before = today && prev && today.t - prev.t === DAY ? prev.c : null;
  const meta = { currency: quote, symbol: sym, marketPair: `${base}/${quote}`, exchangeName: kr ? 'BTH' : 'BNC', fullExchangeName: kr ? '빗썸' : '바이낸스', instrumentType: 'CRYPTOCURRENCY', firstTradeDate: bars[0].t, quoteReceivedAt: last.receivedAt, gmtoffset: z, timezone: zone[0], exchangeTimezoneName: zone[1], regularMarketPrice: last.c, fiftyTwoWeekHigh: weeks?.length ? Math.max(...weeks.map((b) => b.h)) : null, fiftyTwoWeekLow: weeks?.length ? Math.min(...weeks.map((b) => b.l)) : null, regularMarketDayHigh: today?.h ?? null, regularMarketDayLow: today?.l ?? null, regularMarketVolume: today?.v ?? null, longName: name, shortName: name, chartPreviousClose: before, previousClose: before, priceHint: 2, dataGranularity: interval, currentTradingPeriod: { pre: span(d0, d0), regular: span(d0, d0 + DAY - 60), post: span(d0 + DAY - 60, d0 + DAY - 60) }, hasPrePostMarketData: false };
  return pack(sym, interval, bars, meta, { adj: interval === '1d' ? bars.map((b) => b.c) : null, source: `${kr ? '빗썸' : '바이낸스'} 공개 시세(${base}/${quote})`, fetchedAt: last.receivedAt, ...(dailyError ? { partial: true, errors: { daily: dailyError } } : {}) });
}

// ---------------------------------------------------------------- 실제 값: 환율(유럽중앙은행 기준환율, 영업일마다 한 번)과 미국 국채 수익률
const ECB = new Set('USD EUR JPY GBP KRW CNY HKD CAD AUD CHF SEK NZD SGD INR MXN BRL THB IDR MYR PHP NOK DKK PLN CZK HUF ILS ZAR TRY ISK RON'.split(' ')), FX = /^([A-Z]{3})?([A-Z]{3})=X$/;
const rates = (base, list, range) => get(`https://api.frankfurter.dev/v1/${iso(Math.max(startOf(range === 'max' ? '10y' : range) - 10 * DAY, Date.UTC(2010, 0, 4) / 1000))}..?base=${base}&symbols=${list}`, 36e5, '환율 서버(frankfurter.dev)').then((j) => Object.entries(j.rates).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, r]) => [Date.parse(d) / 1000, r]));
function closes(sym, name, unit, rows, interval, range, source, type) {
  if (STEP[interval]) throw new Fail('체험판에서 이 종목은 하루에 한 번 정해지는 값이라 일봉부터 볼 수 있습니다');
  const all = rows.filter((r) => has(r[1])).map(([t, c], i, a) => { const o = i ? a[i - 1][1] : c; return { t, day: t, o, h: Math.max(o, c), l: Math.min(o, c), c, v: 0 }; }); if (!all.length) throw new Fail('받은 값이 없습니다');
  const last = all[all.length - 1], before = all[all.length - 2] || last, year = all.slice(-252), span = (a, b) => ({ timezone: 'UTC', start: a, end: b, gmtoffset: 0 }), bars = interval === '1d' ? all : group(all, interval === '1wk' ? monday : first, null), cut = cutRange(bars, range);
  return pack(sym, interval, cut.length > 4 ? cut : bars.slice(-22), { currency: unit, symbol: sym, exchangeName: 'DAILY', quoteTimeKind: 'reference', fullExchangeName: '하루 한 번', instrumentType: type, firstTradeDate: all[0].t, regularMarketTime: last.t + 16 * 3600, gmtoffset: 0, timezone: 'UTC', exchangeTimezoneName: 'UTC', regularMarketPrice: last.c, fiftyTwoWeekHigh: Math.max(...year.map((b) => b.c)), fiftyTwoWeekLow: Math.min(...year.map((b) => b.c)), longName: name, shortName: name, chartPreviousClose: before.c, previousClose: before.c, priceHint: 4, dataGranularity: interval, currentTradingPeriod: { pre: span(last.t, last.t), regular: span(last.t, last.t + 16 * 3600), post: span(last.t + 16 * 3600, last.t + 16 * 3600) }, hasPrePostMarketData: false }, { source });
}
const dataUrl = (f) => new URL(`data/${f}.json`, import.meta.url).href, file = (f) => get(dataUrl(f), 864e5, '체험판 자료');
const YIELD = { '^IRX': ['m3', '미국 3개월 금리'], '^FVX': ['y5', '미국 5년 금리'], '^TNX': ['y10', '미국 10년 금리'], '^TYX': ['y30', '미국 30년 금리'] };
async function dailyOnly(sym, interval, range) {
  if (YIELD[sym]) { const j = await file('yields'), k = j.columns.indexOf(YIELD[sym][0]); return closes(sym, YIELD[sym][1], 'USD', j.rows.map((r) => [Date.parse(r[0]) / 1000, sym === '^IRX' && has(r[k]) ? +((360 * r[k]) / (365 + (91 * r[k]) / 100)).toFixed(3) : r[k]]), interval, range, '미국 재무부(공식)', 'INDEX'); }
  if (sym === 'DX-Y.NYB') { const rows = await rates('USD', 'EUR,JPY,GBP,CAD,SEK,CHF', range); return closes(sym, '달러 지수(기준환율로 셈)', 'USD', rows.map(([t, r]) => [t, +(50.14348112 * r.EUR ** 0.576 * r.JPY ** 0.136 * r.GBP ** 0.119 * r.CAD ** 0.091 * r.SEK ** 0.042 * r.CHF ** 0.036).toFixed(3)]), interval, range, '유럽중앙은행 기준환율로 셈', 'INDEX'); }
  const m = FX.exec(sym), a = (m && m[1]) || 'USD', b = m && m[2]; if (!m || !ECB.has(a) || !ECB.has(b) || a === b) return null;
  return closes(sym, `${a}/${b}`, b, (await rates(a, b, range)).map(([t, r]) => [t, r[b]]), interval, range, '유럽중앙은행 기준환율(영업일마다 한 번)', 'CURRENCY');
}

async function chart(sym, interval = '1d', range = '1y') {
  if (T[sym] || futureOf(sym)) return exampleChart(sym, interval, range);
  if (/-(USD|USDT|USDC|KRW|EUR|BTC|ETH)$/.test(sym)) return coinChart(sym, interval, range);
  const d = await dailyOnly(sym, interval, range); if (d) return d;
  throw new Fail('웹 체험판에는 이 종목이 없습니다. 가상자산과 예시 종목만 열 수 있고, 실제 주식은 내려받아 쓰는 판에서 볼 수 있습니다');
}

// ---------------------------------------------------------------- 예시 재무(해마다 g 씩 느는 회사). 식으로 이어지는 항목은 서로 맞는다
const quarterEnd = (ts) => { const d = new Date(ts * 1000); return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 0) / 1000; };
const prevEnd = (t) => quarterEnd(t - 5 * DAY), lastQuarter = () => { let q = quarterEnd(now()); if (now() - q < 45 * DAY) q = prevEnd(q); return q; };
function quarter(x, end) {
  const r = rnd(hash(`${x.sym}|${iso(end)}`)), m = new Date(end * 1000).getUTCMonth(), season = { 2: 0.95, 5: 0.97, 8: 1.0, 11: 1.08 }[m], grown = Math.exp(Math.log(1 + x.g) * ((end - AT) / (365.25 * DAY)));
  const rev = ((x.px * x.shares) / x.pe / x.m / 4) * grown * season * (0.98 + 0.04 * r()), ni = rev * x.m * (0.94 + 0.12 * r()), tax = ni * 0.25, interest = rev * 0.004, pre = ni + tax, ebit = pre + interest, da = rev * 0.05, rd = rev * (x.m > 0.15 ? 0.12 : 0.03), gross = ebit + rd + rev * 0.1, ocf = ni + da * 1.02, capex = -rev * 0.06;
  return { TotalRevenue: rev, OperatingRevenue: rev, CostOfRevenue: rev - gross, GrossProfit: gross, ResearchAndDevelopment: rd, OperatingIncome: ebit * 0.98, EBIT: ebit, EBITDA: ebit + da, PretaxIncome: pre, TaxProvision: tax, NetIncome: ni, NetIncomeCommonStockholders: ni, InterestExpense: interest, InterestIncome: rev * 0.003, NetInterestIncome: -rev * 0.001, ReconciledDepreciation: da, DepreciationAndAmortization: da, OperatingCashFlow: ocf, CapitalExpenditure: capex, FreeCashFlow: ocf + capex, CashDividendsPaid: -ni * Math.min(0.6, x.div * x.pe), RepurchaseOfCapitalStock: -ni * 0.15 };
}
function balance(x, end) { const a = ((x.px * x.shares) / x.pe / x.m) * Math.exp(Math.log(1 + x.g) * ((end - AT) / (365.25 * DAY))), assets = a * 1.4, equity = assets * 0.58, debt = assets * 0.14, cash = assets * 0.12, sti = assets * 0.08, ca = assets * 0.42, cl = assets * 0.24; return { TotalAssets: assets, CurrentAssets: ca, CurrentLiabilities: cl, WorkingCapital: ca - cl, TotalLiabilitiesNetMinorityInterest: assets - equity, StockholdersEquity: equity, CommonStockEquity: equity, RetainedEarnings: equity * 0.7, TotalDebt: debt, NetDebt: debt - cash, InvestedCapital: equity + debt, CashAndCashEquivalents: cash, CashCashEquivalentsAndShortTermInvestments: cash + sti, AccountsReceivable: a * 0.14, Inventory: a * 0.08, ShareIssued: x.shares, OrdinarySharesNumber: x.shares }; }
const sum = (list) => list.reduce((s, q) => { for (const k of Object.keys(q)) s[k] = (s[k] || 0) + q[k]; return s; }, {}), back = (end, n) => { const out = [end]; while (out.length < n) out.unshift(prevEnd(out[0])); return out; };
export function fundamentals(sym) {
  const x = T[sym]; if (!x || x.type !== 'EQUITY') throw new Fail('이 종목의 재무 자료를 받지 못했습니다 (지수·환율·일부 ETF는 재무 자료가 없습니다)'); const ccy = PLACE[x.place].ccy, q = back(lastQuarter(), 22), out = { annual: {}, quarterly: {}, trailing: {} };
  const add = (box, end, v, period) => { for (const [k, n] of Object.entries(v)) (out[box][k] = out[box][k] || []).push({ date: iso(end), value: Math.round(n), currency: ccy, period }); };
  for (const e of q.slice(-5)) add('quarterly', e, { ...quarter(x, e), ...balance(x, e) }, '3M'); for (const e of q.slice(-2)) add('trailing', e, sum(back(e, 4).map((d) => quarter(x, d))), '12M'); for (const e of q.filter((d) => new Date(d * 1000).getUTCMonth() === 11).slice(-4)) add('annual', e, { ...sum(back(e, 4).map((d) => quarter(x, d))), ...balance(x, e) }, '12M');
  return { symbol: sym, ...out, currency: ccy, errors: [], partial: false, filled: {}, thinDepreciation: [], empty: [], evidenceKind: 'example', source: '지어낸 예시 재무제표', fetchedAt: Math.floor(now()) };
}
const ttmEps = (x) => sum(back(lastQuarter(), 4).map((d) => quarter(x, d))).NetIncome / x.shares;
const lastOf = (sym) => { const a = daily(sym), b = a[a.length - 1]; return { price: b.c, prev: (a[a.length - 2] || b).c, volume: b.v, all: a }; };
const PLACE_OF = { US: '미국', KR: '대한민국', JP: '일본' }, COLS = ['symbol', 'name', 'price', 'changePct', 'volume', 'marketCap', 'sector', 'industry', 'country', 'value'];
const row = (x) => { const q = lastOf(x.sym); return [x.sym, x.name, q.price, +((q.price / q.prev - 1) * 100).toFixed(2), q.volume, Math.round(q.price * x.shares), x.place === 'KR' ? '주식' : `예시 ${x.sector}`, x.place === 'KR' ? null : `예시 ${x.sector}`, PLACE_OF[x.place], Math.round(q.price * q.volume)]; };
const companies = (f) => Object.values(T).filter((x) => x.type === 'EQUITY' && f(x)), need = (sym, place) => { const x = T[sym]; if (!x || x.place !== place) throw new Fail('웹 체험판에는 이 종목의 자료가 없습니다'); return x; };
const usSummary = (x) => { const p = lastOf(x.sym).price, etf = x.type === 'ETF', yearly = x.div ? +(p * x.div).toFixed(2) : null; return { assetClass: etf ? 'etf' : 'stocks', marketCap: Math.round(p * x.shares), sector: etf ? null : `예시 ${x.sector}`, industry: etf ? null : `예시 ${x.sector}`, target1y: etf ? null : +(x.px * (1.06 + (hash(x.sym) % 12) / 100)).toFixed(2), annualDividend: yearly, dividendYieldPct: yearly ? +(x.div * 100).toFixed(2) : null, exDividend: null, exchange: '예시', aum: etf ? Math.round(p * x.shares) : null, expenseRatioPct: etf ? 0.09 : null }; };

// ---------------------------------------------------------------- 예시 옵션: 블랙-숄즈 값에 호가 폭을 붙인 것
const cdf = (z) => { const k = 1 / (1 + 0.2316419 * Math.abs(z)), p = 1 - 0.3989422804 * Math.exp((-z * z) / 2) * k * (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429)))); return z < 0 ? 1 - p : p; };
function options(sym, expiry) {
  const x = need(sym, 'US'); if (!['EQUITY', 'ETF'].includes(x.type)) throw new Fail('옵션은 예시 미국 주식과 ETF에만 있습니다'); const spot = lastOf(sym).price, day = localDay(PLACE.US, now()), list = []; let f = day; while (new Date(f * 1000).getUTCDay() !== 5) f += DAY; for (const w of [0, 1, 2, 3, 5, 9, 13, 26, 39, 52, 78]) list.push(f + w * 7 * DAY);
  const raw = Math.hypot(x.vol, x.beta * 0.16), base = Math.max(0.12, raw), step = [0.5, 1, 2.5, 5, 10, 25].find((s) => spot / s < 90) || 50, r = 0.04, rows = [], cent = (v) => +Math.max(0, v).toFixed(2);
  for (const e of list) { if (expiry && iso(e) !== expiry) continue; const yr = Math.max((e + 16 * 3600 + 18000 - now()) / (365 * DAY), 0.001), sd = base * Math.sqrt(yr), wide = expiry ? Math.max(0.12, 3 * sd) : Math.min(0.12, Math.max(0.03, 1.2 * sd));
    for (let k = Math.ceil((spot * Math.exp(-wide)) / step) * step; k <= spot * Math.exp(wide); k = +(k + step).toFixed(2)) { const u = Math.log(k / spot), iv = base * (1 + 0.02 / Math.sqrt(yr + 0.05)) + Math.max(-0.06, -0.22 * u) + 0.35 * u * u, d1 = (-u + (r - (x.div || 0) + (iv * iv) / 2) * yr) / (iv * Math.sqrt(yr)), d2 = d1 - iv * Math.sqrt(yr), S = spot * Math.exp(-(x.div || 0) * yr), K = k * Math.exp(-r * yr), g = rnd(hash(`${sym}|${e}|${k}`)), near = Math.exp(-((u / Math.max(sd, 0.02)) ** 2) / 2);
      const leg = (v, tilt) => { const half = Math.max(0.01, v * 0.012 + 0.01), oi = Math.round(6000 * near * tilt * (0.3 + g()) * (k % (step * 2) === 0 ? 1.8 : 1)); return [cent(v + (g() - 0.5) * half), cent(v - half), cent(v + half), Math.round(oi * g() * 0.4) || null, oi]; };
      rows.push({ e: iso(e), k, c: leg(S * cdf(d1) - K * cdf(d2), u >= 0 ? 1.2 : 0.6), p: leg(K * cdf(-d2) - S * cdf(-d1), u <= 0 ? 1.1 : 0.5) }); } }
  if (!rows.length) throw new Fail('이 만기의 예시 옵션이 없습니다'); const d = new Date(day * 1000), M = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return { symbol: sym, assetClass: x.type === 'ETF' ? 'etf' : 'stocks', expiry: expiry || null, spot, asOf: `${M[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`, expiries: expiry ? [expiry] : list.map(iso), total: rows.length, rows, side: ['last', 'bid', 'ask', 'volume', 'openInterest'], source: '지어낸 예시 옵션', fetchedAt: Math.floor(now()) };
}

function krSummary(sym) {
  const x = need(sym, 'KR'), q = lastOf(sym), eps = ttmEps(x), b = balance(x, lastQuarter()), bps = b.StockholdersEquity / x.shares, won = (v) => Math.round(v), year = q.all.slice(-252), cap = q.price * x.shares, r = rnd(hash(`${sym}|flow`));
  const flows = q.all.slice(-61).reverse().slice(0, 60).map((d) => { const f = Math.round(d.v * (r() - 0.5) * 0.3), o = Math.round(d.v * (r() - 0.5) * 0.2); return { date: iso(d.day), foreign: f, organ: o, individual: -f - o, foreignHoldPct: +(30 + r()).toFixed(2), close: d.c, volume: d.v }; }).reverse();
  const table = (ends, sumN, nextEnd) => { const all = [...ends.map((e) => [e, false]), [nextEnd, true]], vals = all.map(([e]) => { const v = sum(back(e, sumN).map((d) => quarter(x, d))), bs = balance(x, e), e1 = v.NetIncome / x.shares, b1 = bs.StockholdersEquity / x.shares; return [v.TotalRevenue / 1e8, v.OperatingIncome / 1e8, v.NetIncome / 1e8, v.NetIncome / 1e8, 0, (v.OperatingIncome / v.TotalRevenue) * 100, (v.NetIncome / v.TotalRevenue) * 100, (v.NetIncome / bs.StockholdersEquity) * (400 / sumN), 72.4, 130, 900, e1, q.price / (e1 * (4 / sumN)), b1, q.price / b1, x.div * q.price * (sumN / 4)]; });
    return { periods: all.map(([e, est]) => ({ key: iso(e).slice(0, 7).replace('-', ''), title: iso(e).slice(0, 7).replace('-', '.'), est })), rows: ['매출액', '영업이익', '당기순이익', '지배주주순이익', '비지배주주순이익', '영업이익률', '순이익률', 'ROE', '부채비율', '당좌비율', '유보율', 'EPS', 'PER', 'BPS', 'PBR', '주당배당금'].map((title, i) => ({ title, values: vals.map((v) => +v[i].toFixed(i > 4 && i !== 11 && i !== 13 ? 2 : 0)) })) }; };
  const qs = back(lastQuarter(), 22), ys = qs.filter((d) => new Date(d * 1000).getUTCMonth() === 11).slice(-3), y = new Date(ys[ys.length - 1] * 1000).getUTCFullYear(), nq = quarterEnd(qs[qs.length - 1] + 100 * DAY);
  return { code: sym.slice(0, 6), name: x.name, kind: 'stock', marketCap: won(cap), per: +(q.price / eps).toFixed(2), eps: won(eps), estPer: +(q.price / eps / (1 + x.g)).toFixed(2), estEps: won(eps * (1 + x.g)), pbr: +(q.price / bps).toFixed(2), bps: won(bps), basis: `${iso(lastQuarter()).slice(0, 7).replace('-', '.')}.`, dividendYieldPct: x.div ? +(x.div * 100).toFixed(2) : null, dividend: x.div ? won(q.price * x.div) : null, dividendBasis: `${y}.12.`, foreignRatePct: 30.5, high52: Math.max(...year.map((d) => d.h)), low52: Math.min(...year.map((d) => d.l)), etf: null, consensus: { date: iso(q.all[q.all.length - 1].day), recommMean: 3.8, targetMean: won(x.px * 1.15) }, research: [],
    peers: companies((z) => z.place === 'KR' && z.sym !== sym).map((z) => { const p = lastOf(z.sym); return { code: z.sym.slice(0, 6), symbol: z.sym, name: z.name, close: p.price, changePct: +((p.price / p.prev - 1) * 100).toFixed(2), marketCap: won(p.price * z.shares) }; }), flows, finance: { annual: table(ys, 4, Date.UTC(y + 1, 11, 31) / 1000), quarter: table(qs.slice(-5), 1, nq) }, errors: {}, partial: false, source: '지어낸 예시 자료', fetchedAt: Math.floor(now()) };
}
function earnings(sym) {
  const x = need(sym, 'US'); if (x.type !== 'EQUITY') return { symbol: sym, surprise: [], quarterly: [], yearly: [], nextDate: null, summary: usSummary(x), errors: {}, partial: false, source: '지어낸 예시 자료', fetchedAt: Math.floor(now()) }; const M = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), label = (e) => { const d = new Date(e * 1000); return `${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }, qs = back(lastQuarter(), 4), eps = (e) => +(quarter(x, e).NetIncome / x.shares).toFixed(2), r = rnd(hash(`${sym}|e`)), next = []; let e = lastQuarter(); while (next.length < 5) { e = quarterEnd(e + 100 * DAY); next.push(e); }
  const est = (end, v) => ({ end: label(end), consensus: +v.toFixed(2), high: +(v * 1.08).toFixed(2), low: +(v * 0.92).toFixed(2), n: 12, up: 1, down: 1 }), y = new Date().getUTCFullYear();
  return { symbol: sym, surprise: qs.slice().reverse().map((q) => { const a = eps(q), c = +(a * (0.95 + 0.08 * r())).toFixed(2); return { quarter: label(q), reported: iso(q + 32 * DAY), eps: a, consensus: c, surprisePct: +((a / c - 1) * 100).toFixed(2) }; }), quarterly: next.map((q) => est(q, eps(q))), yearly: [0, 1, 2].map((k) => { const end = Date.UTC(y + k, 11, 31) / 1000; return est(end, sum(back(end, 4).map((d) => quarter(x, d))).NetIncome / x.shares); }), nextDate: iso(next[0] + 32 * DAY), summary: usSummary(x), errors: {}, partial: false, source: '지어낸 예시 실적', fetchedAt: Math.floor(now()) };
}
async function orderbook(ex, sym, limit) {
  const at = () => Date.now() / 1000, n = Math.min(+limit || 20, 100);
  if (ex === 'binance') { const step = [5, 10, 20, 50, 100].find((k) => k >= n) || 100, j = await get(`https://api.binance.com/api/v3/depth?symbol=${encodeURIComponent(sym)}&limit=${step}`, 0, '바이낸스'), f = (l) => l.slice(0, n).map((x) => x.map(Number)); return { exchange: ex, symbol: sym, bids: f(j.bids), asks: f(j.asks), source: '바이낸스 공개 호가', extra: null, fetchedAt: at() }; }
  if (ex === 'upbit') { const j = await get(`https://api.bithumb.com/v1/orderbook?markets=${encodeURIComponent(sym)}`, 0, '빗썸'), u = j[0].orderbook_units.slice(0, n); return { exchange: ex, symbol: sym, bids: u.map((x) => [x.bid_price, x.bid_size]), asks: u.map((x) => [x.ask_price, x.ask_size]), source: '빗썸 공개 호가', extra: null, fetchedAt: at() }; }
  const x = T[`${sym}.KS`] || T[`${sym}.KQ`]; if (!x) throw new Fail('웹 체험판에는 이 종목의 호가가 없습니다. 예시 종목(0001U0~0006U0)만 볼 수 있습니다', 409); const q = lastOf(x.sym), k = tickOf(x), u = Math.max(1, k(q.price * 1.004) - q.price > 0 ? [1, 5, 10, 50, 100, 500, 1000].filter((s) => q.price % s === 0 && s <= q.price * 0.004).pop() || 1 : 1), r = rnd(hash(x.sym) ^ Math.floor(now() / 3)), qty = () => Math.round((q.volume / 900) * (0.4 + r())) + 1, asks = [1, 2, 3, 4, 5].map((i) => [q.price + u * i, qty()]), bids = [0, 1, 2, 3, 4].map((i) => [q.price - u * i, qty()]), tot = (l) => l.reduce((s, z) => s + z[1], 0);
  return { exchange: 'krx', symbol: sym, bids, asks, source: '지어낸 예시 호가', extra: { prevClose: q.prev, totalAsk: tot(asks) * 3, totalBid: tot(bids) * 3 }, fetchedAt: at() };
}

// ---------------------------------------------------------------- 찾기
const clean = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');
export function search(q) {
  const k = clean(q), out = []; if (!k) return { items: [], errors: [], partial: false };
  // 표기한 거래쌍만 돌려준다. BTCUSDT 검색에 빗썸 BTC/KRW가 같이 나오지 않게 한다.
  const pair = /^([A-Z0-9]{2,12})[-/]?(USDT|USDC|KRW|USD|EUR|BTC|ETH)$/.exec(k), won = /^KRW-([A-Z0-9]{2,12})$/.exec(k);
  const base = won ? won[1] : pair && pair[1], unit = won ? 'KRW' : pair && pair[2];
  if (base && COIN[base] && base !== unit && !(base === 'LTC' && unit === 'KRW')) return { items: [{ symbol: base + '-' + (unit === 'USDT' || unit === 'USD' ? 'USD' : unit), name: COIN[base] + (unit === 'KRW' ? '(원화)' : ''), exchange: (unit === 'KRW' ? '빗썸 ' : '바이낸스 ') + base + '/' + (unit === 'USD' ? 'USDT' : unit), type: 'CRYPTOCURRENCY', via: '체험판' }], errors: [], partial: false };
  for (const [c, name] of COINS) for (const [tail, what] of [['USD', ''], ['KRW', '(원화)']]) { const s = `${c}-${tail}`; if (s === 'LTC-KRW') continue; if (clean(name).includes(k) || s.includes(k)) out.push({ symbol: s, name: name + what, exchange: tail === 'KRW' ? '빗썸 원화 시세' : '바이낸스 USDT 시세', type: 'CRYPTOCURRENCY', via: '체험판' }); }
  for (const x of Object.values(T)) if (clean(x.name).includes(k) || x.sym.includes(k) || (x.sector && clean(x.sector).includes(k))) out.push({ symbol: x.sym, name: x.name, exchange: '예시 값', type: x.type, via: '체험판' });
  if (!out.length && PAIR.test(k)) out.push({ symbol: k, name: k, exchange: '가상자산', type: 'CRYPTOCURRENCY', via: '체험판' });
  const fx = FX.exec(k), ref = !!YIELD[k] || k === 'DX-Y.NYB' || (fx && ECB.has(fx[1] || 'USD') && ECB.has(fx[2]) && (fx[1] || 'USD') !== fx[2]);
  if (!out.length && (ref || futureOf(k))) out.push({ symbol: k, name: (YIELD[k] || [])[1] || k, exchange: ref ? '공식 기준 자료' : '예시 값', via: '체험판' });
  const exampleTicker = !!T[k] && ['ETF', 'INDEX', 'FUTURE'].includes(T[k].type);
  const desk = searchEquities(q).slice(0, 10).map(e => ({ symbol: e.symbol, name: e.name, exchange: e.exchange + ' 실제 주식 화면', type: 'EQUITY', desk: true }));
  if (desk.length) return { items: [...desk, ...out].slice(0,12), errors: [], partial: false, stockMissing: false, exampleTicker: false };
  return { items: out.sort((a, b) => (b.symbol === k) - (a.symbol === k)).slice(0, 12), stockMissing: !out.length, exampleTicker, errors: [], partial: false };
}

const listOf = (market, currency, f) => { const rows = companies(f).map(row).sort((a, b) => b[5] - a[5]); return { market, currency, columns: COLS, rows, total: rows.length, dropped: 0, errors: {}, partial: false, marketStatus: 'CLOSE', source: '지어낸 예시 종목', fetchedAt: Math.floor(now()) }; };
export const ROUTES = {
  chart: (q) => chart(q.symbol, q.interval, q.range),
  async spark(q) {
    const list = (q.symbols || '').split(',').filter(Boolean).slice(0, 60), items = {}, errors = {}, skipped = [];
    await Promise.all(list.map(async (s) => { try { if (FX.test(s) && STEP[q.interval]) { const b = await chart(s, '1d', '1mo'); items[s] = { t: [b.meta.regularMarketTime], c: [b.meta.regularMarketPrice], prevClose: b.meta.chartPreviousClose }; return; } const b = await chart(s, q.interval || '1d', q.range || '1mo'); items[s] = { t: b.t, c: b.c, prevClose: b.meta.chartPreviousClose }; } catch (e) { if (e.status === 404) skipped.push(s); else errors[s] = e.message; } }));
    return { items, errors, skipped, cut: [], source: '체험판 자료', fetchedAt: Math.floor(now()) };
  },
  search: (q) => search(q.q), fundamentals: (q) => fundamentals(q.symbol), options: (q) => options(q.symbol, q.expiry),
  orderbook: (q) => orderbook(q.exchange, q.symbol, q.limit),
  news() { throw only('뉴스는'); }, 'sec/facts'() { throw only('미국 공시 자료는'); }, 'sec/filings'() { throw only('미국 공시 목록은'); }, 'kr/daily'() { throw only('한국 일봉 견주기는'); }, 'us/holders'() { throw only('기관 보유 자료는'); }, 'us/insiders'() { throw only('내부자 거래 자료는'); }, 'us/calendar'() { throw only('실적 발표 달력은'); }, 'macro/calendar'() { throw only('경제 지표 일정은'); },
  'us/earnings': (q) => earnings(q.symbol), 'us/summary': (q) => { const x = need(q.symbol, 'US'); return { ...usSummary(x), symbol: x.sym, source: '지어낸 예시 자료', fetchedAt: Math.floor(now()) }; },
  'us/list': () => listOf('US', 'USD', (x) => x.place === 'US'), 'kr/list': (q) => listOf(q.market, 'KRW', (x) => x.sym.endsWith(q.market === 'KOSDAQ' ? '.KQ' : '.KS')),
  'us/peers'(q) { const x = need(q.symbol, 'US'); if (x.type !== 'EQUITY') throw new Fail('ETF에는 비슷한 회사가 없습니다'); return { symbol: x.sym, sector: `예시 ${x.sector}`, industry: `예시 ${x.sector}`, marketCap: Math.round(lastOf(x.sym).price * x.shares), columns: COLS, peers: companies((z) => z.place === 'US' && z !== x).map(row), sized: false, source: '지어낸 예시 종목', fetchedAt: Math.floor(now()) }; },
  'kr/summary': (q) => krSummary(q.symbol),
  'kr/industries'(q) {
    const by = [...new Set(companies((x) => x.place === 'KR').map((x) => x.sector))]; if (q.no != null) { const s = by[q.no - 1]; if (!s) throw new Fail('없는 업종입니다'); return { no: +q.no, name: `예시 ${s}`, currency: 'KRW', columns: COLS, rows: companies((x) => x.place === 'KR' && x.sector === s).map(row), source: '지어낸 예시 종목', fetchedAt: Math.floor(now()) }; }
    return { rows: by.map((s, i) => { const c = companies((x) => x.place === 'KR' && x.sector === s).map((x) => row(x)[3]); return { no: i + 1, name: `예시 ${s}`, changePct: +(c.reduce((a, b) => a + b, 0) / c.length).toFixed(2), count: c.length, up: c.filter((v) => v > 0).length, down: c.filter((v) => v < 0).length, flat: c.filter((v) => v === 0).length }; }), marketStatus: 'CLOSE', source: '지어낸 예시 업종', fetchedAt: Math.floor(now()) };
  },
  caps(q) { const items = {}, skipped = []; for (const s of (q.symbols || '').split(',').filter(Boolean)) { const x = T[s]; if (x && x.shares && x.place !== 'JP') items[s] = { marketCap: Math.round(lastOf(s).price * x.shares), currency: PLACE[x.place].ccy, from: '예시', kind: x.type === 'ETF' ? 'aum' : 'cap' }; else skipped.push(s); } return { items, errors: {}, skipped, cut: [], source: '지어낸 예시 값', fetchedAt: Math.floor(now()) }; },
  'macro/us': () => file('macro_us'), 'macro/world': () => file('macro_world'), 'macro/growth': () => file('macro_growth'), 'macro/yields': () => file('yields'),
  status: () => ({ ok: true, mode: 'browser', userAgent: '웹 체험판(서버 없음)', allowedHosts: ['api.binance.com', 'api.bithumb.com', 'api.frankfurter.dev'], uptimeSec: Math.round((typeof performance !== 'undefined' ? performance.now() : 0) / 1000), upstreamCalls: diag.calls, cacheHits: diag.hits, errors: diag.errors, byHost: { ...diag.byHost }, recent: diag.recent.slice(), serverTime: Math.floor(now()) }),
};
let realFetch = null;
export async function answer(path, params) {
  const f = ROUTES[path]; if (!f) return [404, { error: { message: '없는 주소입니다' } }];
  try { return [200, await f(params)]; } catch (e) { return [e.status || 500, { error: { message: e instanceof Fail ? e.message : `체험판 안에서 오류가 났습니다: ${e.message}` } }]; }
}
export function install(win) {
  const counted = win.fetch.bind(win); realFetch = counted;
  win.fetch = async (u, o) => { const s = typeof u === 'string' ? u : u.url; if (!s.startsWith('/api/')) return counted(u, o); const url = new URL(s, 'http://x'), [status, body] = await answer(url.pathname.slice(5), Object.fromEntries(url.searchParams)); return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); };
}
if (typeof window !== 'undefined' && window.document) install(window);
export const REPO_URL = REPO;
