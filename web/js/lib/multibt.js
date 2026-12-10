// 같은 전략들을 여러 종목에 돌려 본다. 한 종목에서만 1등인 전략은 우연히 맞았을 수 있어, 전략마다 여러 종목에서 어땠는지를 모아 본다.
//  - 종목마다 lib/backtest.js 의 순위표(leaderboard)를 그대로 부른다. 한 종목만 넣으면 순위표와 같은 값이 나온다.
//  - 앞 구간과 뒤 구간은 모든 종목을 같은 날짜(가장 일찍 시작한 종목의 70% 자리)에서 나눈다. 봉 수로 나누면 상장이 늦은 종목만 다른 때를 시험하게 된다.
//    그래서 늦게 상장한 종목은 뒤 구간이 자기 기간의 30% 보다 길다.
//  - 앞이나 뒤의 봉이 너무 적은 종목은 값을 내되 모을 때는 뺀다(use: false, why 에 까닭).
import { marketOf, mapLimit, noReturns } from '../data/api.js';
import { leaderboardSteps, rankValue, deadSpan, spanOf, adjustBars, closedPeriodIndex, breathe } from './backtest.js';
import { isNum } from './stats.js';
import { warmRange, splitPre } from './warmup.js';
import { usableEnd } from './paper.js';
import { lastClosedIndex } from './alerts.js';

export const MAX_SYMBOLS = 24, MIN_FRONT = 252, MIN_BACK = 126, MIN_LAST = 3;   // 종목 수 한도, 앞·뒤에 있어야 할 봉 수, 뒤 구간에 있어야 할 거래 수

// 봉 i 의 현지 날짜(1970-01-01 부터 센 날 수)
const dayOf = (b, i) => Math.floor((b.t[i] + (b.gmtoffset || 0)) / 86400);
const endOf = (x) => (x.endIdx == null ? x.bars.t.length - 1 : x.endIdx);

// 모든 종목을 나눌 날짜: 가장 일찍 시작한 종목(같으면 봉이 많은 쪽)을 봉 수로 나눈 자리의 날짜. 이 날까지가 앞 구간이다.
// list: [{ symbol, name, bars, off(계산할 첫 봉), endIdx(계산할 마지막 봉), openIdx(아직 끝나지 않은 봉), opts(이 종목에만 쓸 설정, 시장마다 다른 매도 세금처럼) }]
export function commonCut(list, split = 0.7) {
  let ref = null;
  for (const x of list) { const d = dayOf(x.bars, x.off || 0), n = endOf(x) - (x.off || 0) + 1; if (n > 0 && (!ref || d < ref.d || (d === ref.d && n > ref.n))) ref = { x, d, n }; }
  return ref ? { day: dayOf(ref.x.bars, spanOf(ref.x.bars, { startIdx: ref.x.off, endIdx: ref.x.endIdx }, split).cut), symbol: ref.x.symbol } : null;
}
// 그 날짜까지의 마지막 봉(하나도 없으면 첫 봉의 앞)
export function cutIndex(x, day) { let i = endOf(x); while (i >= (x.off || 0) && dayOf(x.bars, i) > day) i--; return i; }

// 걸음마다 { done, total(종목 수), symbols(끝낸 종목들), cut(나눈 날짜) } 을 내놓는다. 도중에 멈추면 그때까지의 symbols 와 cut 을 summarizeCross 에 넣어 쓴다.
export function* crossSteps(list, strategies, opts = {}, { split = 0.7 } = {}) {
  const cut = commonCut(list, split), symbols = [];
  for (const x of list) {
    const b = x.bars, off = x.off || 0, end = endOf(x), at = cutIndex(x, cut ? cut.day : 0), front = Math.max(0, at - off + 1), back = Math.max(0, end - at);
    const why = front < MIN_FRONT ? `앞 구간이 ${front}봉뿐` : back < MIN_BACK ? `뒤 구간이 ${back}봉뿐` : null;
    const run = leaderboardSteps(b, strategies, { ...opts, ...x.opts, startIdx: off, endIdx: end, openIdx: x.openIdx }, { cut: at });
    let s = run.next(); while (!s.done) { yield { done: symbols.length + s.value.done / s.value.total, total: list.length, symbols, cut }; s = run.next(); }
    // dead: 가장 긴 지표가 준비될 때까지 사고팔 수 없던 봉 수(앞쪽 봉이 넉넉하면 0)
    const dead = Math.max(0, ...strategies.map((g) => (deadSpan(g, g.defaults, off) || { n: 0 }).n));
    symbols.push({ symbol: x.symbol, name: x.name, n: end - off + 1, from: b.t[off], to: b.t[end], gmtoffset: b.gmtoffset || 0, front, back, dead, use: !why, why, rows: Object.fromEntries(s.value.map((r) => [r.id, r])) });
    yield { done: symbols.length, total: list.length, symbols, cut };
  }
  return summarizeCross(symbols, strategies, cut);
}
export function crossLeaderboard(...a) { const g = crossSteps(...a); let x = g.next(); while (!x.done) x = g.next(); return x.value; }

const SH = (st) => (st ? rankValue(st, 'sharpe') : NaN);
// 전략마다 모은 값. 사서 보유와 견줄 때는 순위표처럼 '사서 보유' 줄의 비교 기준을 쓴다.
export function summarizeCross(symbols, strategies, cut = null) {
  const used = symbols.filter((s) => s.use), rows = [];
  for (const g of strategies) {
    const got = used.map((s) => ({ r: s.rows[g.id], h: s.rows.buyHold })).filter(({ r }) => r && r.full), hold = g.id === 'buyHold';
    if (!got.length) continue;
    const sh = got.map(({ r }) => SH(r.full)).filter((v) => !Number.isNaN(v)), sh2 = got.map(({ r }) => SH(r.last)).filter((v) => !Number.isNaN(v));
    let beat = 0, beatLast = 0, few = 0, trades = 0, wins = 0, sum = 0, ruined = 0;
    for (const { r, h } of got) {
      const ref = h && h.full ? h : r, st = r.full;
      if (st.ruined) ruined++;
      if (st.trades > 0) { trades += st.trades; wins += st.trades * st.tradeWinRate; sum += st.trades * st.expectancy; }
      if (hold || !(SH(st) > SH(ref.bench))) continue;
      beat++;
      if (SH(r.last) > SH(ref.benchLast)) { if (r.last.trades >= MIN_LAST) beatLast++; else few++; }
    }
    // n: 모은 종목 수, valued: 샤프를 낼 수 있던 종목 수(한 번도 거래하지 않으면 샤프가 없다), few: 뒤에서도 이겼지만 거래가 적어 세지 않은 종목 수
    rows.push({ id: g.id, name: g.name, hold, n: got.length, valued: sh.length, sharpe: middle(sh), sharpeLast: middle(sh2), beat: hold ? null : beat, beatLast: hold ? null : beatLast, few, ruined,
      trades, winRate: trades ? wins / trades : NaN, expectancy: trades ? sum / trades : NaN });
  }
  rows.sort((a, b) => (isNum(b.sharpe) ? b.sharpe : -1e9) - (isNum(a.sharpe) ? a.sharpe : -1e9));
  const plain = strategies.filter((g) => g.id !== 'buyHold');
  return { cut, symbols, used: used.length, rows, tried: symbols.reduce((k, s) => k + plain.filter((g) => s.rows[g.id] && s.rows[g.id].full).length, 0) };
}
// 중앙값. 자금이 모두 없어진 종목(-무한대)도 가장 나쁜 값으로 함께 센다.
function middle(v) { const s = [...v].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)), k = s.length >> 1; return !s.length ? NaN : s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }

// ---------------------------------------------------------------- 계산할 봉 준비(백테스트 화면의 ①과 ⑥이 함께 쓴다)
// 고른 기간(raw)의 앞쪽에 더 긴 자료(long)의 봉을 붙인다. 지표가 준비된 채로 고른 기간의 첫 봉부터 사고팔 수 있게 하려는 것이다.
// 두 자료의 봉이나 배당 조정이 서로 맞지 않으면 붙이지 않는다(null). 같은 조정이라도 제공처가 준 수정주가는 요청마다 100만분의 1쯤 다르므로 10만분의 1까지는 같은 것으로 본다. 가장 긴 지표가 400봉이라 1,500봉이면 앞 값을 물려받는 지표도 자리 잡는다.
const PRE_MAX = 1500;
export function withPre(long, raw) {
  const pre = splitPre(long, raw); if (!pre) return null;
  const n = pre.t.length, from = Math.max(0, n - PRE_MAX), b = { ...raw };
  if (Array.isArray(raw.adj)) { const a = long.adj && long.adj[n]; if (!isNum(a) || !isNum(raw.adj[0]) || Math.abs(a - raw.adj[0]) > 1e-5 * Math.abs(raw.adj[0])) return null; }
  for (const k of ['t', 'tRaw', 'o', 'h', 'l', 'c', 'v', 'adj']) if (Array.isArray(raw[k])) { if (!Array.isArray(long[k])) return null; b[k] = long[k].slice(from, n).concat(raw[k]); }
  return { bars: b, off: n - from };
}
// 받은 봉을 계산할 꼴로 바꾼다. raw: 고른 기간, wide: 더 긴 기간(없으면 null). ①과 ⑥이 같은 값을 내도록 함께 쓴다.
//  vis: 고른 기간을 수정주가로 바꾼 것, bars: 앞쪽에 지표 준비용 봉 off 개를 붙인 것, closed: 끝난 마지막 봉, endIdx: 계산에 쓰는 마지막 봉
export function prepareBars(raw, wide, { symbol, interval, adjusted = true, nowSec = Date.now() / 1000 }) {
  const adj = (b) => (adjusted ? adjustBars(b) : b), got = wide ? withPre(wide, raw) : null, vis = adj(raw), bars = got ? adj(got.bars) : vis, off = got ? got.off : 0;
  // 주봉·월봉은 그 주와 그 달이 끝났는지 달력으로, 일봉과 분봉은 조건 알림과 같은 규칙으로 본다. 분봉 끝의 "지금 값만 담은 줄"은 봉이 아니라서 뺀다.
  const closed = interval === '1wk' || interval === '1mo' ? closedPeriodIndex(bars, interval, nowSec, marketOf(symbol) === 'CRYPTO') : lastClosedIndex(bars, interval, nowSec);
  return { vis, bars, off, closed, endIdx: raw.c.length ? Math.max(off, Math.min(usableEnd(bars, interval, Infinity).last, closed + 1)) : -1 };
}
export const MULTI_RANGE = '10y';
// ⑥에 넣을 종목들의 일봉을 받아 계산할 꼴로 만든다. get(간격, 기간, 기호)는 봉을 받는 함수, check 는 멈췄으면 오류를 던지는 함수.
// 저장해 둔 시세가 바로 나오면 await 만으로는 화면이 쉬지 못해 종목 24개가 한 덩어리로 돈다(1.5초쯤 멈춤). 그래서 무거운 조각(두 기간 받기, 이어 붙이기)마다 차례를 넘긴다.
export async function loadItems(list, get, { adjusted = true, nowSec, check = () => {}, onStep = null } = {}) {
  const wr = warmRange('1d', MULTI_RANGE), rest = async () => { await breathe(); check(); };
  return mapLimit(list, 4, async (w) => {
    await rest(); let lost = false; const near = get('1d', MULTI_RANGE, w.symbol); near.catch(() => {});   // 아래에서 기다리기 전에 실패해도 '처리하지 않은 오류'로 남지 않게
    await rest(); const far = wr ? get('1d', wr, w.symbol).catch(() => { lost = true; return null; }) : null, raw = await near, wide = await far;
    if (!raw.c.length) throw new Error('받은 봉이 없습니다'); if (noReturns(raw)) throw new Error(noReturns(raw));
    await rest(); const p = prepareBars(raw, wide, { symbol: w.symbol, interval: '1d', adjusted, nowSec });
    return { symbol: w.symbol, name: w.name || w.symbol, kind: raw.meta ? raw.meta.instrumentType : '', bars: p.bars, off: p.off, endIdx: p.endIdx, openIdx: p.endIdx > p.closed ? p.endIdx : undefined, lost };
  }, onStep);
}
