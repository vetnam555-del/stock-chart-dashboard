// 차트의 봉 자료 맞추기: 지표·신호 예열, 그림의 점을 봉 번호로 바꾸기, 새 시세를 마지막 봉에 반영하기, 다른 종목과 견주기, 되감기.
// 예열: 화면에 보이는 기간보다 앞쪽 봉을 더 받아 지표와 신호를 계산한 뒤, 보이는 기간만큼만 잘라 쓴다.
// 왜: 200일 이동평균은 봉이 200개 쌓여야 처음 값이 나오고, RSI·ATR·ADX 처럼 앞 값을 물려받는 지표는
//     시작점이 가까우면 값이 조금 다르다(기간 100짜리는 2년 자료로도 0.1~0.3 차이). 앞쪽 봉을 더 넣으면 다른 차트 도구의 값과 맞는다.
//     신호도 같다. 52주 신고가는 1년어치 앞 봉이 있어야 가릴 수 있어, 1년 차트만으로 찾으면 거의 빠진다.
// 화면에 그리는 봉, 매물대, 지지·저항은 고른 기간 그대로 두고, 지표와 신호·모양 찾기에만 앞쪽 봉을 쓴다.

// 고른 기간 → 지표·신호 계산용으로 받아 올 더 긴 기간(없으면 예열하지 않음)
export const WARM_RANGE = {
  '1m': { '1d': '5d', '5d': '7d' },
  '5m': { '1d': '5d', '5d': '1mo', '1mo': '60d' },
  '15m': { '5d': '1mo', '1mo': '60d' },
  '30m': { '5d': '1mo', '1mo': '60d' },
  '60m': { '1mo': '6mo', '3mo': '1y', '6mo': '2y', '1y': '2y' },
  '1d': { '3mo': '2y', '6mo': '2y', '1y': '5y', '2y': '5y', '5y': '10y', '10y': 'max' },
  '1wk': { '1y': '5y', '2y': '10y', '5y': '10y', '10y': 'max' },
  '1mo': { '5y': '10y', '10y': 'max' },
};
export const warmRange = (interval, range) => (WARM_RANGE[interval] && WARM_RANGE[interval][range]) || null;

const KEYS = ['t', 'o', 'h', 'l', 'c', 'v'], EXTRA = ['f'];   // f: 수정주가 ÷ 원래 종가(있을 때만)

// 긴 자료(long)에서 화면 자료(bars)의 첫 봉보다 앞선 부분만 떼어 낸다.
// 두 자료가 같은 눈금 위에 있을 때만 쓴다(화면 자료의 첫 봉 시각이 긴 자료에도 그대로 있어야 한다). 아니면 null.
export function splitPre(long, bars) {
  if (!long || !bars || !Array.isArray(long.t) || !Array.isArray(bars.t) || !bars.t.length) return null;
  const t0 = bars.t[0]; let off = -1;
  for (let i = 0; i < long.t.length; i++) { if (long.t[i] === t0) { off = i; break; } if (long.t[i] > t0) break; }
  if (off <= 0) return null;                                    // 못 찾았거나 앞쪽 봉이 하나도 없다
  // 첫 봉의 값도 같아야 한다(수정주가 여부가 다르거나 다른 종목이면 어긋난다)
  const a = long.c[off], b = bars.c[0];
  if (!(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)))) return null;
  const pre = {}; for (const k of KEYS) pre[k] = (long[k] || []).slice(0, off);
  for (const k of EXTRA) if (Array.isArray(long[k])) pre[k] = long[k].slice(0, off);
  return pre;
}

// 앞쪽 봉 + 화면 봉. 그 밖의 값(통화, 시차 등)은 화면 자료 것을 그대로 쓴다.
export function joinBars(pre, bars) {
  if (!pre || !pre.t || !pre.t.length) return bars;
  const out = { ...bars }; for (const k of KEYS) out[k] = pre[k].concat(bars[k]);
  for (const k of EXTRA) if (Array.isArray(pre[k]) && Array.isArray(bars[k])) out[k] = pre[k].concat(bars[k]); else delete out[k];
  return out;
}

// 앞쪽 봉까지 넣어 찾은 신호·모양을 화면 자료의 봉 번호로 옮긴다. 화면보다 앞에서 난 것은 버린다.
// 화면 안에서 확인된 모양도 그 재료인 고점·저점(points)은 화면보다 앞일 수 있으므로, points 는 음수를 그대로 둔다.
export function shiftSignals(list, off) {
  if (!off) return list;
  const out = [];
  for (const s of list) {
    if (s.i < off) continue;
    const y = { ...s, i: s.i - off }; if (Number.isInteger(s.at)) y.at = s.at - off; if (Array.isArray(s.points)) y.points = s.points.map((p) => p - off);
    out.push(y);
  }
  return out;
}

const isView = (x) => typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(x);
const plain = (v) => v === null || typeof v !== 'object';

// 긴 자료로 계산한 지표 결과에서 앞쪽 off 개를 잘라 화면 자료 길이에 맞춘다.
// 봉마다 값을 담은 배열(길이가 longN 이거나, 앞날 칸을 덧붙여 조금 더 긴 것)은 앞을 자르고,
// 봉 번호(i)를 가진 표시(점·글자)는 번호를 off 만큼 당기고 화면 밖으로 나간 것은 버린다. 그 밖의 값은 그대로 둔다.
export function sliceTail(x, longN, off, maxExtra = 400) {
  if (!off) return x;
  if (isView(x)) return x.length >= longN && x.length <= longN + maxExtra ? x.slice(off) : x;
  if (Array.isArray(x)) {
    const perBar = x.length >= longN && x.length <= longN + maxExtra;
    if (perBar && x.every(plain)) return x.slice(off);
    const indexed = (y) => y && typeof y === 'object' && !Array.isArray(y) && Number.isInteger(y.i);
    // 봉 번호를 가진 표시들의 목록(길이와 상관없이): 번호를 당기고 화면 밖은 버린다
    if (x.length && x.every((y) => plain(y) || indexed(y)) && x.some(indexed)) {
      const out = [];
      for (const y of x) { if (!indexed(y)) continue; if (y.i - off >= 0) out.push({ ...sliceTail(y, longN, off, maxExtra), i: y.i - off }); }
      return out;
    }
    // 봉마다 객체 하나씩 든 배열은 앞을 자르고, 나머지 목록(계열 묶음 등)은 안으로 들어간다
    return (perBar ? x.slice(off) : x).map((y) => sliceTail(y, longN, off, maxExtra));
  }
  if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x)) o[k] = sliceTail(x[k], longN, off, maxExtra); return o; }
  return x;
}

// ---------------------------------------------------------------- 봉의 기간
// 봉 간격 종류: 'intra'(분·시간봉) | 'day' | 'week' | 'month'. 자료에 적힌 간격(interval)을 먼저 보고, 없으면 봉 사이 시간의 중앙값으로 가른다.
export function barKind(b) {
  const iv = b.interval;
  if (typeof iv === 'string') { if (/mo$/.test(iv)) return 'month'; if (/wk$/.test(iv)) return 'week'; if (/d$/.test(iv)) return 'day'; if (/m$|h$/.test(iv)) return 'intra'; }
  const g = midGap(b.t);
  return !g || (g >= 20 * 3600 && g < 5 * 86400) ? 'day' : g < 20 * 3600 ? 'intra' : g < 20 * 86400 ? 'week' : 'month';
}
// 봉 사이 시간의 중앙값(초, 앞 200개로). 봉이 셋이 안 되면 0
export function midGap(t) {
  const gaps = []; for (let i = 1; i < t.length && gaps.length < 200; i++) gaps.push(t[i] - t[i - 1]);
  if (gaps.length < 2) return 0;
  gaps.sort((x, y) => x - y); return gaps[gaps.length >> 1];
}
// 현지 시각(초)이 든 기간의 번호: 날, 주(월요일 시작), 달
const DAY = 86400;
const periodNo = { day: (x) => Math.floor(x / DAY), week: (x) => Math.floor((Math.floor(x / DAY) + 3) / 7), month: (x) => { const d = new Date(x * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); } };

// 분·시간봉이 든 거래일의 번호. 미국 선물과 달러 지수는 전날 저녁 18시(곡물은 20시)에 열려 오후에 닫으므로 저녁 봉을 다음 날로 센다
// (안 그러면 일요일 저녁 6시간이 하루가 된다). 달러 지수는 일요일에만 17시에 열어, 일요일로 떨어진 봉은 월요일로 넘긴다. 주식·환율·가상자산은 현지 날짜 그대로다. 날마다 다시 쌓는 값(VWAP)과 앞 거래일의 값은 모두 이것으로 날을 가른다.
export function tradeDays(b) {
  const eve = /(=F|\.(NYM|CMX|CBT|CME|NYB))$/i.test(b.symbol || ''), off = (b.gmtoffset || 0) + (eve ? 6 * 3600 : 0);
  return b.t.map((t) => { const d = Math.floor((t + off) / DAY); return eve && (d + 4) % 7 === 0 ? d + 1 : d; });   // 1970-01-01 은 목요일
}
// 해마다의 고가·저가·종가: Map(해 → { H, L, C }). 월봉(b)으로 낸다. 월봉은 해를 걸치지 않지만 주봉은 걸쳐서, 주봉만 모으면 12월 말의 값이 다음 해에 섞이거나 빠진다
export function yearLevels(b) {
  const out = new Map();
  b.t.forEach((t, i) => { const y = new Date((t + (b.gmtoffset || 0)) * 1000).getUTCFullYear(), x = out.get(y); if (!x) out.set(y, { H: b.h[i], L: b.l[i], C: b.c[i] }); else { x.H = Math.max(x.H, b.h[i]); x.L = Math.min(x.L, b.l[i]); x.C = b.c[i]; } });
  return out;
}
// 거래량이 0 이거나 빈 봉의 비율
export const emptyVolume = (v) => (v.length ? v.filter((x) => !(x > 0)).length / v.length : 1);

// 세계시 ts(초)에 그 시간대의 시차(초). 서머타임을 따진다. 시간대를 모르거나 ts 가 숫자가 아니면 null
const ZONES = new Map();
export function zoneOffset(ts, tz) {
  if (!tz || !Number.isFinite(ts)) return null;
  if (!ZONES.has(tz)) { let f = null; try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch (e) { /* 모르는 이름 */ } ZONES.set(tz, f); }
  const f = ZONES.get(tz); if (!f) return null;
  const p = {}; for (const x of f.formatToParts(new Date(ts * 1000))) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - Math.floor(ts);
}
// 현지 시각(초)이 든 기간의 마지막 날(YYYY-MM-DD). 주봉은 그 주의 일요일, 월봉은 그 달의 말일, 나머지는 그날
export function periodLastDay(at, kind) {
  const d = new Date(Math.floor(at / DAY) * DAY * 1000);
  if (kind === 'week') d.setUTCDate(d.getUTCDate() + 6 - ((d.getUTCDay() + 6) % 7)); else if (kind === 'month') d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}

// 그림의 점(현지 시각 at, 초)이 놓일 봉 번호. T 는 봉들의 현지 시각(오름차순), gap 은 분봉 한 개의 길이.
//  그 시각이 든 봉이 있으면 그 봉, 없으면(휴장일 등) 바로 뒤의 봉이다. 그래서 주봉에 찍은 점을 일봉에서 보면 그 주의 첫 거래일에 놓인다.
//  받은 자료 밖이면 끝 봉에 붙이지 않고 봉 사이 평균 시간으로 어림한 번호를 준다(est: true). 중앙값으로 어림하면 주말·휴일이 빠져 훨씬 멀리 놓인다.
export function indexOfTime(T, at, kind, gap = 0) {
  const n = T.length; if (!n) return { i: 0, est: true };
  const no = periodNo[kind], k = no ? no(at) : 0, reached = no ? (x) => no(x) >= k : (x) => x + gap > at;
  const mean = n > 1 && T[n - 1] > T[0] ? (T[n - 1] - T[0]) / (n - 1) : gap || DAY;
  if (no ? no(T[0]) > k : T[0] > at) return { i: -Math.max(1, Math.round((T[0] - at) / mean)), est: true };
  if (!reached(T[n - 1])) return { i: n - 1 + Math.max(1, Math.round((at - T[n - 1]) / mean)), est: true };
  let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (reached(T[m])) hi = m; else lo = m + 1; }
  return { i: lo, est: false };
}

// ---------------------------------------------------------------- 새 시세를 마지막 봉에 반영
// 위쪽 시세 줄이 주기적으로 받는 일봉(q)으로 일·주·월봉 차트(raw)의 마지막 봉을 고친 새 자료를 준다.
//  바꿀 것이 없으면 null, 차트에 아직 없는 새 기간이 시작됐으면 'new'(차트 자료를 다시 받아야 한다).
export function mergeQuote(raw, q) {
  if (!raw || !q || !raw.t || !q.t || !raw.t.length || !q.t.length || (raw.symbol && q.symbol && raw.symbol !== q.symbol)) return null;
  const kind = barKind(raw), no = periodNo[kind]; if (!no || (raw.lastTime > 0 && q.lastTime > 0 && q.lastTime < raw.lastTime)) return null;
  const n = raw.t.length - 1, m = q.t.length - 1, k = no(raw.t[n] + (raw.gmtoffset || 0)), key = (j) => no(q.t[j] + (q.gmtoffset || 0));
  if (key(m) < k) return null;
  if (key(m) > k) return 'new';
  let from = m; while (from > 0 && key(from - 1) === k) from--;
  let h = kind === 'day' ? -Infinity : raw.h[n], l = kind === 'day' ? Infinity : raw.l[n], v = 0; const c = q.c[m];
  for (let j = from; j <= m; j++) { if (q.h[j] > h) h = q.h[j]; if (q.l[j] < l) l = q.l[j]; v += q.v[j] || 0; }
  if (![h, l, c].every(Number.isFinite)) return null;
  if (kind !== 'day' && from === 0) v = Math.max(v, raw.v[n]);   // 그 주·달의 첫날까지 받지 못했으면 거래량 합이 모자란다
  if (c === raw.c[n] && h === raw.h[n] && l === raw.l[n] && v === raw.v[n]) return null;
  const put = (a, x) => { const y = a.slice(); y[n] = x; return y; };
  return { ...raw, h: put(raw.h, h), l: put(raw.l, l), c: put(raw.c, c), v: put(raw.v, v), ...(Array.isArray(raw.adj) && raw.c[n] ? { adj: put(raw.adj, (raw.adj[n] / raw.c[n]) * c) } : {}), lastTime: q.lastTime || raw.lastTime };
}

// ---------------------------------------------------------------- 되감기: 앞에서 n 개의 봉만 남긴 자료
export function headBars(bars, n) {
  const out = { ...bars }; for (const k of [...KEYS, ...EXTRA, 'adj', 'tRaw']) if (Array.isArray(bars[k])) out[k] = bars[k].slice(0, n);
  return out;
}

// ---------------------------------------------------------------- 다른 종목과 견주기
// main 의 봉마다 그때까지 나온 other 의 마지막 종가. 일·주·월봉은 현지 날짜(주, 달)로, 분봉은 세계시로 맞춘다.
//  한쪽만 쉬는 날은 앞 값을 이어 쓰고, other 의 첫 봉보다 앞이면 빈 값(NaN)이다. 뒤에 나온 값을 앞으로 당겨 쓰지 않는다.
export function asOfAlign(main, other) {
  const no = periodNo[barKind(main)], keys = (b) => (no ? b.t.map((t) => no(t + (b.gmtoffset || 0))) : b.tRaw || b.t), A = keys(main), B = keys(other);
  let j = -1; return A.map((k) => { while (j + 1 < B.length && B[j + 1] <= k) j++; return j < 0 ? NaN : other.c[j]; });
}
// 분봉은 여는 시간이 같은 시장끼리만 견준다. x = { symbol, tz, market }(market 은 api.js 의 marketOf)
export function sameHours(a, b) {
  const kind = (x) => (['CRYPTO', 'FX', 'FUT'].includes(x.market) ? x.market : '거래소');
  return !!a.tz && a.tz === b.tz && kind(a) === kind(b);
}
// from 번째 봉부터 보아 모든 계열에 0 보다 큰 값이 있는 첫 봉. 없으면 -1
export function commonStart(lists, from = 0) {
  const n = Math.min(...lists.map((a) => a.length)); for (let i = Math.max(0, from); i < n; i++) if (lists.every((a) => a[i] > 0)) return i;
  return -1;
}
// 화면의 첫 봉(i0)에서 볼 때의 기준 봉과, 기준을 뒤로 미룬 계열들의 번호(그 앞 봉까지 값이 없던 것). 하나만 늦게 상장해도 모두의 기준이 밀리므로 화면에 까닭을 적는다.
export function compareBase(lists, i0) {
  const base = commonStart(lists, i0), from = Math.max(0, i0);
  return { base, late: base > from ? lists.map((a, k) => (a[base - 1] > 0 ? -1 : k)).filter((k) => k >= 0) : [] };
}
// 기준 봉에서 잰 등락(%)과 상대 강도(기준 봉에서 100, 오르면 a 가 b 보다 많이 오른 것). 기준 봉보다 앞은 빈 값
export const changeFrom = (a, base) => a.map((v, i) => (i >= base && v > 0 ? (v / a[base] - 1) * 100 : NaN));
export const strengthFrom = (a, b, base) => a.map((v, i) => (i >= base && v > 0 && b[i] > 0 ? (v / a[base] / (b[i] / b[base])) * 100 : NaN));

// 아주 싼 가상자산은 시세 제공처가 값을 0.000001 같은 단위로 반올림해 보낸다. 그 단위가 지금 값의 2%를 넘으면 { step, share } 를 준다.
export function coarseStep(c, most = 60, limit = 0.02) {
  const xs = c.slice(-most).filter((x) => x > 0), last = xs[xs.length - 1]; if (xs.length < 10) return null;
  for (let e = Math.ceil(Math.log10(last)); e >= -14; e--) {
    const step = 10 ** e, ok = xs.filter((x) => { const k = x / step; return Math.abs(k - Math.round(k)) < 1e-4 * Math.max(1, k); }).length;
    if (ok >= xs.length * 0.95) return step / last > limit ? { step, share: step / last } : null;
  }
  return null;
}
