// 조건 알림의 계산. 조건식(lib/strategies.js 의 수식)을 봉마다 참/거짓으로 바꾸고, "거짓이었다가 참이 된" 때를 찾는다.
// 원칙
//  - 끝난 봉 기준(closed): 봉이 끝나야 확정된 것으로 본다(끝났는지는 lib/paper.js 의 usableEnd·dailyClosed 가 가린다).
//    만들 때 이미 끝나 있던 봉은 지난 일로 치고, 그 뒤에 끝나는 봉부터 본다.
//    닫아 둔 사이에 지나간 봉도 다음에 볼 때 하나씩 따져서 적는다("뒤늦게"). 다만 제공처가 주는 기간까지만이다
//    (1분봉 7일, 5·15·30분봉 60일, 60분봉 2년). 그보다 오래 닫아 두어 보지 못한 기간이 있으면 gap 으로 알린다.
//  - 이미 본 봉의 값이 뒤에 고쳐져 거짓이 참으로 바뀌면, 그 봉으로 한 번 울린다(그러지 않으면 조건이 계속 참이라 영영 울리지 않는다).
//    다만 봉은 그대로인데 받은 기간이 달라져 바뀐 것(obv 처럼 첫 봉부터 쌓는 값)은 일어난 일이 아니므로 울리지 않는다(revised).
//  - 지금 값 기준(live): 아직 끝나지 않은 봉의 지금 값으로 본다. 빨리 알 수 있지만 봉이 끝나기 전에 뒤집힐 수 있고,
//    닫아 둔 사이에 참이 됐다가 거짓으로 돌아간 것은 알 수 없다. 해외 분봉은 마지막 줄이 값만 담은 줄(거래량 0)이라, 차트처럼 앞 봉에 합친 뒤에 본다(foldSnap).
//    그 줄만 보면 거래량 조건은 영영 참이 되지 않고, 봉 안에서 스친 고가·저가도 놓친다.
//  - 같은 봉(같은 때)으로는 한 번만 울린다. 조건이 계속 참이면 다시 울리지 않고, 거짓이 됐다가 다시 참이 될 때 울린다.
//  - 봉의 시각은 세계시(tRaw)로 적는다. 액면분할이 있으면 봉을 알림을 만든 때의 값으로 되돌려 따진다(조건식의 가격은 적은 때의 뜻 그대로).
import { evalFormula } from './strategies.js';
import { usableEnd, BAR_SECONDS, gapHold, GAP_HOLD_TEXT, dataDelay, lateness, lateGap, dailyClosed, closedAt, rawT, tzOf, offsetAt, oldToRaw, sessionOn, splitScale, splitFactor, scaleBars, validHead, refOf, foldSnap } from './paper.js';
import { isNum } from './stats.js';

export { dailyClosed, closedAt, endFix } from './paper.js';

const DAY = 86400;
// 받아 올 기간: 지표가 자리 잡을 만큼(200일선 등). 오래 닫아 두었다가 열면 한 번은 제공처가 주는 가장 긴 기간(LONG)을 받는다
export const ALERT_RANGE = { '1m': '5d', '5m': '1mo', '15m': '60d', '30m': '60d', '60m': '6mo', '1d': '2y' };
const LONG_RANGE = { '1m': '7d', '5m': '60d', '60m': '2y', '1d': '5y' }, SHORT_DAYS = { '1m': 4, '5m': 25, '60m': 170, '1d': 700 };
export function alertRange(interval, seenT, nowSec) {
  return SHORT_DAYS[interval] && seenT > 0 && nowSec - seenT > SHORT_DAYS[interval] * DAY ? LONG_RANGE[interval] : ALERT_RANGE[interval] || '2y';
}
// 두 기간 가운데 긴 쪽(하나가 없으면 다른 쪽)
const RANGE_ORDER = ['5d', '7d', '1mo', '60d', '6mo', '2y', '5y'];
export const longerRange = (a, b) => (RANGE_ORDER.indexOf(b) > RANGE_ORDER.indexOf(a) ? b : a);
export const ALERT_INTERVALS = ['1m', '5m', '15m', '30m', '60m', '1d'];
export const validAlert = (a) => validHead(a) && typeof a.expr === 'string' && Array.isArray(a.log) && a.log.every((x) => !!x && typeof x === 'object' && isNum(x.t));

// 마지막으로 끝난 봉의 번호(없으면 -1)
export function lastClosedIndex(bars, interval, nowSec) {
  const n = bars.t.length; if (!n) return -1;
  if ((BAR_SECONDS[interval] || DAY) >= DAY) return dailyClosed(bars, nowSec) ? n - 1 : n - 2;
  return usableEnd(bars, interval, nowSec).last;
}

const truthy = (arr, i) => i >= 0 && i < arr.length && !!arr[i];
// 마지막으로 본 봉의 값. 분할을 재는 자(refOf)에, 뒤에 고쳐졌는지 가릴 나머지 값 [시가, 고가, 저가, 거래량]을 더한다
const seenBar = (T, b, i) => ({ ...refOf(T, b, i), b: [b.o[i], b.h[i], b.l[i], b.v ? b.v[i] : 0] });
// 이미 본 봉 s 가 참이 된 것이 그 봉의 값이 고쳐졌기 때문인가: 그때 본 값을 도로 넣어도 참이면 까닭이 다른 데 있다. 그때 값을 모르면(예전 기록) 고쳐진 것으로 본다
function revised(a, b, s) {
  const r = a.ref; if (!r || !r.b || r.t !== rawT(b)[s]) return true;
  const put = (x, y) => { const z = x.slice(); z[s] = y; return z; }, [o, h, l, v] = r.b;
  return !evalFormula(a.expr, { ...b, o: put(b.o, o), h: put(b.h, h), l: put(b.l, l), c: put(b.c, r.c), v: b.v ? put(b.v, v) : b.v })[s];
}

// 새 알림. 식이 잘못됐으면 예외를 던진다.
export function newAlert({ symbol, name, interval, expr, mode = 'closed', currency = '', gmtoffset = 0 }, bars, nowSec) {
  const text = String(expr || '').trim();
  if (!text) throw new Error('조건식이 비어 있습니다');
  if (!ALERT_INTERVALS.includes(interval)) throw new Error('알림은 1분봉에서 일봉까지만 걸 수 있습니다');
  const live = mode === 'live', got = bars; if (live) bars = foldSnap(got, interval);
  const n = bars.t.length, T = rawT(bars); if (n < 3) throw new Error('봉이 너무 적어 걸 수 없습니다');
  const arr = evalFormula(text, bars);
  const i = lastClosedIndex(got, interval, nowSec);
  return { id: String(Math.round(nowSec * 1000)), v: 2, createdAt: Math.round(nowSec), symbol, name, interval, expr: text, mode: live ? 'live' : 'closed', currency, gmtoffset, tz: tzOf(bars),
    seenT: live ? T[n - 1] : (i >= 0 ? T[i] : 0), state: live ? truthy(arr, n - 1) : truthy(arr, i), price: bars.c[n - 1], ref: i >= 0 ? seenBar(rawT(got), got, i) : null, splits: [],
    fires: 0, lastFire: null, log: [], checkedAt: Math.round(nowSec), error: null };
}

// 예전 판이 적은 알림(v 없음)의 시각을 세계시로 옮긴다(lib/paper.js 의 migrateRun 과 같은 규칙). 시간대를 알아야 하므로 시세를 받았을 때 한다.
// 옮기고 보니 같은 봉이 두 번 적혀 있으면 먼저 적은 것만 두고 나머지는 dups 에 남긴다.
export function migrateAlert(a, bars) {
  const tz = tzOf(bars); if (a.v >= 2 || (!tz && (BAR_SECONDS[a.interval] || DAY) < DAY)) return false;
  // "지금 값" 알림은 일봉이라도 마지막 줄의 시각을 적는다. 일봉의 시각은 옮겨진 적이 없으므로 간격만 보면 된다
  const raw = oldToRaw(a.interval, tz), at = (x) => (isNum(x.at) ? x.at : a.checkedAt || a.createdAt || 0), byT = new Map(), dups = [];
  for (const x of a.log.slice().sort((p, q) => at(p) - at(q))) { const t = raw(x.t, at(x)); if (byT.has(t)) dups.push(x); else byT.set(t, { ...x, t }); }
  a.log = [...byT.values()].sort((p, q) => at(q) - at(p) || q.t - p.t); if (dups.length) { a.dups = dups; a.fires = Math.max(a.log.length, (a.fires || 0) - dups.length); }
  if (a.lastFire && isNum(a.lastFire.t)) a.lastFire = { ...a.lastFire, t: raw(a.lastFire.t, at(a.lastFire)) };
  if (a.seenT) a.seenT = raw(a.seenT, a.checkedAt || a.createdAt || 0);
  a.tz = tz; a.v = 2; if (!a.splits) a.splits = [];
  return true;
}

// seenT(마지막으로 본 봉)와 받은 첫 봉 사이에 보지 못한 봉이 있었을 수 있는가. 밤새 쉰 것이나 주말만 낀 것은 아니라고 본다.
function missedAfter(bars, seenT, step) {
  const T = rawT(bars), first = T[0]; if (!(seenT > 0) || first <= seenT + step) return false;
  const a = sessionOn(bars, seenT), b = sessionOn(bars, first); if (!a || !b) return true;   // 하루 종일 열리는 시장은 빈틈이 곧 빠진 봉이다
  if (a[1] - (seenT + step) > step || first - b[0] > step) return true;                      // 본 날의 나머지, 받은 첫날의 앞부분이 빠짐
  const tz = tzOf(bars), day = (t) => Math.floor((t + (tz ? offsetAt(tz, t) : bars.gmtoffset || 0)) / DAY);
  for (let d = day(seenT) + 1; d < day(first); d++) if (![0, 6].includes(new Date(d * DAY * 1000).getUTCDay())) return true;
  return false;
}

// 지금까지의 봉으로 다시 본다. 알림 기록(a)은 고치지 않고, 바뀔 값만 돌려준다.
// 돌려주는 값: { ok, error, state, seenT, price, fired: [{ t, price, late, lateWhy }], splits, ref, gap }  값(price)은 지금 시세의 값이다
//  gap: { from, to, crossed } 봉을 받지 못해 따지지 못한 기간. crossed 면 그사이에 조건이 거짓에서 참으로 바뀐 것은 확실하다(언제인지는 모른다)
// opt.gap: "뒤늦게"로 보지 않는 여유(초). 확인하는 쪽이 자기 확인 간격에 맞춰 넘긴다(lib/paper.js 의 lateness). opt.watch: 끊김 없이 확인해 온 때(watcher)
export function checkAlert(a, got, nowSec, opt = {}) {
  const bars = a.mode === 'live' ? foldSnap(got, a.interval) : got, n = bars.t.length, T = rawT(bars); if (n < 2) return { ok: false, error: '봉이 너무 적습니다' };
  const step = BAR_SECONDS[a.interval] || DAY, price = bars.c[n - 1], wait = (message) => ({ ok: true, hold: true, message, state: !!a.state, seenT: a.seenT, price, fired: [] });
  const sc = splitScale(a, got), b = sc.hold ? bars : scaleBars(bars, sc.factor), g = bars === got || sc.hold ? b : scaleBars(got, sc.factor), GT = rawT(got);
  let arr;
  try { arr = evalFormula(a.expr, b); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  // 제공처가 직전 봉을 비워 보낸 동안(lib/paper.js 의 gapHold)이나 분할이 덜 반영된 동안은 아무것도 바꾸지 않고 기다린다. 가격만 새로 적는다
  if (gapHold(bars, a.interval, nowSec)) return wait(GAP_HOLD_TEXT);
  if (sc.hold) return wait(sc.message);
  const i = lastClosedIndex(got, a.interval, nowSec), fired = [], more = { splits: sc.splits, ref: i >= 0 && (a.mode === 'live' || T[i] >= (a.seenT || 0)) ? seenBar(GT, g, i) : a.ref || null };
  if (a.mode === 'live') {
    const state = truthy(arr, n - 1);
    return { ok: true, state, seenT: T[n - 1], price, fired: state && (!a.state || a.owed) ? [{ t: T[n - 1], price, late: false }] : [], ...more };
  }
  if (i < 0) return { ok: true, state: !!a.state, seenT: a.seenT, price, fired, ...more };
  const delay = dataDelay(bars, nowSec), gap = isNum(opt.gap) ? opt.gap : lateGap(step);
  const fire = (j) => { const why = lateness(closedAt(bars, j, a.interval), delay, gap, nowSec, a.checkedAt, opt.watch); fired.push(why ? { t: T[j], price: bars.c[j], late: true, lateWhy: why } : { t: T[j], price: bars.c[j], late: false }); };
  // 지난번에 거짓으로 본 봉이 값이 고쳐져 참이 됨
  const s = T.indexOf(a.seenT); if (s >= 0 && s <= i && !a.state && arr[s] && revised(a, b, s)) fire(s);
  // 그 봉에서 거짓→참으로 바뀌었는가. 맨 앞 봉은 앞 봉이 없어 따지지 않는다.
  for (let j = Math.max(1, T.findIndex((t) => t > a.seenT)); j <= i; j++) if (T[j] > a.seenT && arr[j] && !arr[j - 1]) fire(j);
  if (missedAfter(bars, a.seenT, step)) more.gap = { from: a.seenT, to: T[0], crossed: !a.state && !!arr[0] };
  return { ok: true, state: truthy(arr, i), seenT: Math.max(a.seenT || 0, T[i]), price, fired, ...more };
}

// 확인 결과를 알림 기록에 반영한다(기록을 고친다). 새로 울린 것을 돌려준다.
//  checkedAt 은 시세를 받아 실제로 따져 본 때다. 받지 못했으면 triedAt 만 적는다(그래야 그사이에 지나간 일을 "보고 있었다"고 잘못 적지 않는다).
export const LIVE_REST = 900, LIVE_AWAY = 600;   // LIVE_AWAY: 확인이 이만큼 끊겼으면 화면을 닫아 두었던 것으로 본다
// 울림이 참이 된 때. '지금 값'은 봉의 시각(일봉이면 장 시작)이 아니라 확인한 때다. 쉬느라 미뤄 울린 것(since)은 울린 때가 아니라 처음 참으로 본 때다
export const firedAt = (a, f) => (a.mode === 'live' ? (isNum(f.since) ? f.since : isNum(f.at) ? f.at : f.t) : f.t);
export function applyCheck(a, res, nowSec, logMax = 30) {
  a.triedAt = Math.round(nowSec);
  if (!res.ok) { a.error = res.error; a.hold = false; return []; }
  const was = !!a.state && !a.owed, prev = a.checkedAt;   // 이 결과를 셈하는 사이에 다른 탭이 먼저 참으로 적었으면 그 탭이 이미 울렸다
  a.checkedAt = a.triedAt;
  a.error = null; a.hold = !!res.hold; a.state = res.state; a.seenT = res.seenT; if (isNum(res.price)) a.price = res.price;
  if (res.hold && res.message) a.holdWhy = res.message; else delete a.holdWhy;
  if (res.splits) a.splits = res.splits; if (res.ref) a.ref = res.ref; if (res.gap) a.gap = { ...res.gap, at: a.triedAt };
  // 끝난 봉은 같은 봉으로 한 번만. '지금 값'은 일봉이면 하루 종일 같은 봉이라, 거짓이 됐다가 다시 참이 되면 또 울린다(checkAlert 가 바뀐 때만 준다).
  // 값이 기준을 오르내리며 떨릴 때 확인할 때마다 울리지 않게 LIVE_REST 동안은 쉰다. 쉬느라 울리지 않은 것은 참이 된 때와 그때 값을 owed 에 적어 두고, 쉬는 시간이 끝났을 때도 참이면 그때 한 번 울린다.
  // 이때 기록에는 울린 때의 값이 아니라 적어 둔 때와 값을 쓰고 늦은 까닭을 남긴다: 쉬느라(rest), 그사이 닫아 두어서(away)
  const live = a.mode === 'live', have = new Set(live ? [] : (a.log || []).map((x) => x.t)), fresh = [];
  if (live && !res.hold && !res.state) delete a.owed;
  for (const f of res.fired) {
    if (have.has(f.t) || (live && was)) continue;
    if (live && a.lastFire && nowSec - (a.lastFire.at || 0) < LIVE_REST) { if (!a.owed || typeof a.owed !== 'object') a.owed = { t: f.t, price: f.price, at: Math.round(nowSec) }; continue; }
    const o = live && a.owed && typeof a.owed === 'object' && isNum(a.owed.at) ? a.owed : null; delete a.owed;
    const rec = { t: f.t, price: f.price, at: Math.round(nowSec), late: !!f.late }; if (f.late && f.lateWhy) rec.lateWhy = f.lateWhy;
    if (o) Object.assign(rec, { t: o.t, price: o.price, since: o.at, late: true, lateWhy: isNum(prev) && nowSec - prev > LIVE_AWAY ? 'away' : 'rest' });
    a.log = [rec, ...(a.log || [])].slice(0, logMax); a.fires = (a.fires || 0) + 1; a.lastFire = rec; fresh.push(rec); have.add(f.t);
  }
  return fresh;
}

// 분할이 있었으면 { typed: 조건에 적은 가격, now: 지금 값으로 고친 가격 }. 조건이 "가격 비교 하나"가 아니면 둘 다 null. 분할이 없으면 null.
export function splitNote(a) {
  const f = splitFactor(a); if (f === 1) return null;
  const m = /^\s*(?:close|open|high|low|종가|시가|고가|저가)\s*(?:>=|<=|>|<)\s*(\d+\.?\d*)\s*$/i.exec(a.expr);
  return m ? { typed: Number(m[1]), now: Number(m[1]) / f } : { typed: null, now: null };
}

// 쓰기 쉬운 조건 틀. make(값) → 조건식
export const ALERT_TEMPLATES = [
  { id: 'above', label: '가격이 ○ 위로', ask: '가격', make: (v) => `close > ${v}` },
  { id: 'below', label: '가격이 ○ 아래로', ask: '가격', make: (v) => `close < ${v}` },
  { id: 'rsiLow', label: 'RSI 30 아래로', make: () => 'rsi(14) < 30' },
  { id: 'rsiHigh', label: 'RSI 70 위로', make: () => 'rsi(14) > 70' },
  { id: 'ma20up', label: '20일선 위로 올라섬', make: () => 'cross(close, sma(close, 20))' },
  { id: 'ma20dn', label: '20일선 아래로 내려감', make: () => 'crossdown(close, sma(close, 20))' },
  { id: 'golden', label: '20·60 이평 골든크로스', make: () => 'cross(sma(close, 20), sma(close, 60))' },
  { id: 'high20', label: '20봉 신고가 돌파', make: () => 'close > ref(highest(high, 20), 1)' },
  { id: 'volx2', label: '거래량이 20봉 평균의 2배', make: () => 'volume > 2 * sma(volume, 20)' },
  { id: 'macdUp', label: 'MACD 시그널 상향 돌파', make: () => 'cross(macd(), macdsignal())' },
  { id: 'bbLow', label: '볼린저 하단 아래로', make: () => 'close < bblower(20, 2)' },
  { id: 'drop3', label: '하루에 3% 넘게 내림', make: () => 'pct(close, 1) < -3' },
];
