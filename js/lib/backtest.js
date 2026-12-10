// 백테스트 엔진.
// 원칙
//  - 신호는 그 봉의 종가까지의 자료로만 만들고, 체결은 기본적으로 '다음 봉 시가'에 한다(미래 참조 방지).
//  - 수수료·슬리피지·매도세를 매번 뺀다(매도세는 파는 쪽에만: 매수는 나갈 때, 공매도는 들어갈 때). 손절·익절·추적손절은 봉 안의 고가·저가로 확인한다.
//  - 봉이 시작할 때 이미 손절가나 익절가를 넘어 있으면 그 시가에 체결한다(시가는 그 봉의 첫 값이라 앞뒤가 분명하다).
//  - 봉 안에서 손절과 익절이 모두 닿으면 손절이 먼저 났다고 본다(보수적 가정).
//  - 공매도는 넣은 돈보다 더 잃을 수 있다. 봉 안의 고가에서 자산이 0이 되면 그 값에 강제로 닫고, 그 뒤로는 거래하지 않는다(stats.ruined).
//  - 주식 수는 소수점까지 살 수 있다고 가정한다. 공매도는 대여 비용을 계산하지 않는다.
import { summarize, barsPerYear, mean, kelly, isNum } from './stats.js';

export const DEFAULT_COSTS = { feeBps: 5, slipBps: 5, taxBps: 0 };

export const RUIN_REASON = '강제 청산(자금 소진)';
// 1년의 봉 수는 구간마다 세지 않고 받은 봉 전체에서 한 번 정한다. 앞 구간, 뒤 구간, 전체를 다른 배수로 연환산하면 서로 견줄 수 없다.
// 전체로도 정할 수 없으면(분봉 장 하나) null 을 줘, 통계가 연환산하지 않은 까닭을 적게 한다.
const ppyKept = new WeakMap();
export function ppyOf(bars) {
  let v = ppyKept.get(bars.t);
  if (v === undefined) { const py = barsPerYear(bars.t); v = py.sure ? py.ppy : null; ppyKept.set(bars.t, v); }
  return v;
}
// 자산 곡선의 통계. 자금이 바닥난 봉(dead, 없으면 -1)이 있으면 그 봉까지만 센다: 그 뒤는 0 ÷ 0 이라 수익률이 없다.
function statsOf(equity, ts, bench, dead, ppy) {
  if (dead < 0) return summarize(equity, ts, { bench, ppy });
  const k = dead + 1, st = summarize(equity.slice(0, k), ts.slice(0, k), { bench: bench.slice(0, k), ppy });
  return { ...st, ruined: true, ruinIdx: dead };
}

export function runBacktest(bars, sig, opts = {}) {
  const { feeBps = 5, slipBps = 5, taxBps = 0, stopLossPct = 0, takeProfitPct = 0, trailingPct = 0, maxHoldBars = 0,
    allowShort = false, fraction = 1, execution = 'nextOpen' } = opts;
  const { o, h, l, c, t } = bars, n = c.length;
  const startIdx = Math.max(0, opts.startIdx || 0), endIdx = Math.min(n - 1, opts.endIdx == null ? n - 1 : opts.endIdx);
  const fee = feeBps / 1e4, slip = slipBps / 1e4, tax = taxBps / 1e4;
  const len = endIdx - startIdx + 1;
  if (len < 2) return null;
  const equity = new Array(len), position = new Array(len).fill(0), trades = [];
  let cash = 1, pos = 0, dir = 0, entryPx = 0, entryIdx = -1, entryEq = 1, entryAt = 'open', extreme = 0, mfe = 0, mae = 0;
  let pendEnter = 0, pendExit = false, inMarket = 0, ruinAt = -1;

  // where: 체결이 봉의 어디에서 났는지(open 시가, close 종가, inside 봉 안). 봉의 시각은 시작 시각이라, 종가에 산 거래를 그 시각에 산 것으로 읽지 않게 따로 남긴다
  const openPos = (d, px, i, where) => {
    if (ruinAt >= 0) return;
    // 매수: 수수료까지 합쳐 notional 을 쓴다. 공매도: 판 돈에서 수수료와 매도세를 뗀다(공매도는 들어갈 때가 파는 때다).
    const notional = cash * fraction, fill = px * (1 + d * slip), units = d > 0 ? notional / (fill * (1 + fee)) : notional / fill;
    entryEq = cash; cash += d > 0 ? -notional : notional * (1 - fee - tax);
    pos = d * units; dir = d; entryPx = fill; entryIdx = i; entryAt = where; extreme = fill; mfe = 0; mae = 0;
  };
  const closePos = (px, i, reason, where) => {
    const fill = px * (1 - dir * slip), gross = Math.abs(pos) * fill, e = dir * (fill / entryPx - 1);
    cash += pos * fill - gross * (fee + (dir > 0 ? tax : 0));
    // 어느 길로 닫았든(신호, 갭, 손절) 자산이 바닥나면 0에서 멈춘다. 1e-12 는 0에 딱 맞게 닫을 때 생기는 계산 꼬리를 지우는 여유
    if (cash <= entryEq * 1e-12) { cash = 0; ruinAt = i; reason = RUIN_REASON; }
    // 닫는 봉은 아래 riskCheck 의 기록을 거치지 않으므로 체결가를 여기서 넣는다. 그러지 않으면 -5%에 손절한 거래의 최대 불리가 0%로 남는다
    if (e > mfe) mfe = e;
    if (e < mae) mae = e;
    trades.push({ dir, entryIdx, exitIdx: i, entryPrice: entryPx, exitPrice: fill, ret: (cash - entryEq) / (entryEq * fraction),
      bars: i - entryIdx, reason, mfe, mae, open: false, entryAt, exitAt: where });
    pos = 0; dir = 0;
  };
  const riskCheck = (i) => {
    if (!dir) return;
    const up = dir > 0;
    const stop = stopLossPct > 0 ? entryPx * (1 - dir * stopLossPct / 100) : null;
    const trail = trailingPct > 0 ? extreme * (1 - dir * trailingPct / 100) : null;
    const tp = takeProfitPct > 0 ? entryPx * (1 + dir * takeProfitPct / 100) : null;
    let stopLvl = stop, why = '손절';
    if (trail != null && (stopLvl == null || (up ? trail > stopLvl : trail < stopLvl))) { stopLvl = trail; why = '추적손절'; }
    const afterEntry = i !== entryIdx;
    // 순서: 시가가 손절가를 넘음 → 시가가 익절가를 넘음 → 봉 안 손절 → 자금 소진 → 봉 안 익절
    if (stopLvl != null && afterEntry && (up ? o[i] <= stopLvl : o[i] >= stopLvl)) { closePos(o[i], i, why + '(갭)', 'open'); return; }
    if (tp != null && afterEntry && (up ? o[i] >= tp : o[i] <= tp)) { closePos(o[i], i, '익절(갭)', 'open'); return; }
    if (stopLvl != null && (up ? l[i] <= stopLvl : h[i] >= stopLvl)) { closePos(stopLvl, i, why, 'inside'); return; }
    if (!up && cash + pos * h[i] <= 0) { closePos(Math.max(afterEntry ? o[i] : 0, cash / -pos), i, RUIN_REASON, 'inside'); return; }
    if (tp != null && (up ? h[i] >= tp : l[i] <= tp)) { closePos(tp, i, '익절', 'inside'); return; }
    // 유리했던·불리했던 최대 폭 기록, 추적손절 기준 갱신(이번 봉의 고가/저가는 다음 봉부터 반영)
    const fav = up ? h[i] / entryPx - 1 : 1 - l[i] / entryPx, adv = up ? l[i] / entryPx - 1 : 1 - h[i] / entryPx;
    if (fav > mfe) mfe = fav;
    if (adv < mae) mae = adv;
    if (up ? h[i] > extreme : l[i] < extreme) extreme = up ? h[i] : l[i];
    if (maxHoldBars > 0 && i - entryIdx >= maxHoldBars) closePos(c[i], i, '보유 기간 만료', 'close');
  };
  const at = (arr, i) => !!(arr && arr[i]);

  for (let i = startIdx; i <= endIdx; i++) {
    if (pendExit && dir) closePos(o[i], i, '신호', 'open');
    pendExit = false;
    if (pendEnter && !dir) openPos(pendEnter, o[i], i, 'open');
    pendEnter = 0;
    if (dir) inMarket++;   // 시가 체결 뒤, 손절 확인 전에 센다. 그래야 그 봉 안에서 나간 봉도 들고 있던 봉으로 친다
    riskCheck(i);
    if (i < endIdx) {
      let wantExit = false, wantEnter = 0;
      if (dir > 0 && (at(sig.exit, i) || (allowShort && at(sig.short, i)))) { wantExit = true; if (allowShort && at(sig.short, i)) wantEnter = -1; }
      else if (dir < 0 && (at(sig.cover, i) || at(sig.entry, i))) { wantExit = true; if (at(sig.entry, i)) wantEnter = 1; }
      else if (!dir) { if (at(sig.entry, i)) wantEnter = 1; else if (allowShort && at(sig.short, i)) wantEnter = -1; }
      if (execution === 'close') {
        if (wantExit && dir) closePos(c[i], i, '신호', 'close');
        if (wantEnter && !dir) openPos(wantEnter, c[i], i, 'close');
      } else { pendExit = wantExit; pendEnter = wantEnter; }
    } else if (dir) {
      // 기간이 끝났을 때 들고 있는 포지션은 팔지 않고 종가로 평가만 한다(매도 비용 없음)
      trades.push({ dir, entryIdx, exitIdx: i, entryPrice: entryPx, exitPrice: c[i], ret: (cash + pos * c[i] - entryEq) / (entryEq * fraction),
        bars: i - entryIdx, reason: '기간 끝(보유 중)', mfe, mae, open: true, entryAt, exitAt: 'close' });
    }
    equity[i - startIdx] = cash + pos * c[i];
    position[i - startIdx] = dir;
  }
  // 비교 기준: 전략이 가장 빨리 살 수 있는 봉(다음 봉 시가, 또는 종가 체결이면 첫 봉 종가)에 사서 끝까지 보유. 같은 비용 적용.
  const first = execution === 'close' ? startIdx : Math.min(startIdx + 1, endIdx);
  const b0 = (execution === 'close' ? c[first] : o[first]) * (1 + slip), units = 1 / (b0 * (1 + fee));
  const bench = new Array(len);
  for (let i = startIdx; i <= endIdx; i++) bench[i - startIdx] = i < first ? 1 : units * c[i];
  const ts = t.slice(startIdx, endIdx + 1);
  const ppy = ppyOf(bars), st = statsOf(equity, ts, bench, ruinAt < 0 ? -1 : ruinAt - startIdx, ppy);
  const bst = summarize(bench, ts, { ppy });
  // 노출도: 자금이 없어졌으면 다른 통계처럼 그 봉까지만 센다(그 뒤의 봉은 들고 싶어도 들 수 없던 봉이다)
  return { equity, bench, position, trades, t: ts, startIdx, endIdx, stats: { ...st, ...tradeStats(trades), exposure: inMarket / (ruinAt < 0 ? len : ruinAt - startIdx + 1) },
    benchStats: bst, opts: { feeBps, slipBps, taxBps, stopLossPct, takeProfitPct, trailingPct, maxHoldBars, allowShort, fraction, execution } };
}

export function tradeStats(trades) {
  const rets = trades.map((x) => x.ret), wins = rets.filter((r) => r > 0), losses = rets.filter((r) => r <= 0);
  const sumW = wins.reduce((a, b) => a + b, 0), sumL = losses.reduce((a, b) => a + b, 0);
  let streak = 0, maxLossStreak = 0;
  for (const r of rets) { if (r <= 0) { streak++; if (streak > maxLossStreak) maxLossStreak = streak; } else streak = 0; }
  const avgWin = wins.length ? sumW / wins.length : NaN, avgLoss = losses.length ? sumL / losses.length : NaN;
  const payoff = wins.length && losses.length && avgLoss < 0 ? avgWin / Math.abs(avgLoss) : NaN;
  const wr = rets.length ? wins.length / rets.length : NaN;
  return { trades: rets.length, tradeWinRate: wr, avgWin, avgLoss, payoff, profitFactor: sumL < 0 ? sumW / Math.abs(sumL) : (sumW > 0 ? Infinity : NaN),
    expectancy: rets.length ? mean(rets) : NaN, avgBars: trades.length ? mean(trades.map((x) => x.bars)) : NaN, maxLossStreak,
    bestTrade: rets.length ? Math.max(...rets) : NaN, worstTrade: rets.length ? Math.min(...rets) : NaN, kelly: kelly(wr, payoff) };
}

// 변동성 돌파(당일 시가 + k x 전일 변동폭을 넘으면 그 가격에 사서 당일 종가에 판다). 일봉 전용.
// 첫 봉에서도 거래가 날 수 있으므로 통계는 첫 봉 앞 종가(자산 1, 아직 아무것도 하지 않은 때)에서 센다.
// 사서 보유는 첫 봉 시가에 다른 전략과 같은 비용(슬리피지·수수료)으로 산다.
// range.minBars: 이보다 봉이 적으면 null(모의 운용은 첫날 하나만으로도 셈한다).
// range.openIdx: 아직 끝나지 않은 봉의 번호(부르는 쪽이 시각을 보고 정한다). 그 봉에서 들어갔으면 아직 팔지 않은 것으로 적고 매도 비용을 빼지 않는다.
export function runVolatilityBreakout(bars, { k = 0.5, feeBps = 5, slipBps = 5, taxBps = 0, maFilter = 0 } = {}, range = {}) {
  const { o, h, l, c, t } = bars, n = c.length, fee = feeBps / 1e4, slip = slipBps / 1e4, tax = taxBps / 1e4;
  const startIdx = Math.max(1, range.startIdx || 1), endIdx = Math.min(n - 1, range.endIdx == null ? n - 1 : range.endIdx);
  const equity = [], position = [], trades = [], bench = [];
  let eq = 1, ma = null;
  if (maFilter > 0) { ma = new Array(n).fill(NaN); let s = 0; for (let i = 0; i < n; i++) { s += c[i]; if (i >= maFilter) s -= c[i - maFilter]; if (i >= maFilter - 1) ma[i] = s / maFilter; } }
  const b0 = o[startIdx] * (1 + slip), units = 1 / (b0 * (1 + fee));
  for (let i = startIdx; i <= endIdx; i++) {
    const target = o[i] + k * (h[i - 1] - l[i - 1]);
    const ok = !ma || (isNum(ma[i - 1]) && o[i] > ma[i - 1]);
    let inPos = 0;
    // 출처의 값은 32비트 소수라 12.15 가 12.1499996 으로 온다(오차 1억분의 6 안쪽). 목표가에 꼭 닿은 날을 놓치지 않게 그 셋을 더한 만큼 봐준다
    if (ok && h[i] >= target * (1 - 3e-7) && target > 0 && h[i - 1] > l[i - 1]) {
      const buy = Math.max(target, o[i]) * (1 + slip), sell = c[i] * (1 - slip);
      const held = i === range.openIdx, px = held ? c[i] : sell, r = (held ? c[i] : sell * (1 - fee - tax)) / (buy * (1 + fee)) - 1;
      eq *= 1 + r; inPos = 1;
      trades.push({ dir: 1, entryIdx: i, exitIdx: i, entryPrice: buy, exitPrice: px, ret: r, bars: 0, reason: held ? '장중(아직 청산 전)' : '당일 종가 청산',
        mfe: Math.max(0, h[i] / buy - 1, px / buy - 1), mae: Math.min(0, l[i] / buy - 1, px / buy - 1), open: held, entryAt: target > o[i] ? 'inside' : 'open', exitAt: 'close' });
    }
    equity.push(eq); position.push(inPos); bench.push(units * c[i]);
  }
  const ts = t.slice(startIdx, endIdx + 1);
  if (equity.length < (range.minBars || 2)) return null;
  // 돌려주는 곡선은 봉과 같은 길이(첫 봉 끝의 값부터). 통계에만 첫 봉 앞 종가의 출발점(1)을 붙인다.
  const tS = [t[startIdx - 1], ...ts], eqS = [1, ...equity], bS = [1, ...bench], ppy = ppyOf(bars);
  return { equity, bench, position, trades, t: ts, startIdx, endIdx,
    stats: { ...summarize(eqS, tS, { bench: bS, ppy }), ...tradeStats(trades), exposure: trades.length / equity.length },
    benchStats: summarize(bS, tS, { ppy }), opts: { feeBps, slipBps, taxBps, k, maFilter, execution: '장중 목표가' } };
}

// 전략 한 번 실행(전략 정의의 종류에 맞는 엔진을 고른다)
export function runStrategy(bars, strat, params, opts = {}) {
  if (strat.custom) return strat.custom(bars, params, opts);
  const sig = strat.signals(bars, params);
  return runBacktest(bars, sig, { ...opts, ...(strat.forceOpts ? strat.forceOpts(params) : {}) });
}

// '사서 보유' 전략은 비교 기준과 같아야 하므로 손절·익절·추적 손절·최대 보유를 끄고 돌린다(켜면 여러 번 팔고 다시 사서 기준이 아니게 된다).
export const holdOpts = (strat, opts = {}) => (strat && strat.id === 'buyHold' ? { ...opts, stopLossPct: 0, takeProfitPct: 0, trailingPct: 0, maxHoldBars: 0 } : opts);

// 진입 신호가 처음 나올 수 있는 봉의 번호(0부터). 그 앞에서는 지표 값이 없어 사고팔 수 없다. 직접 쓴 수식처럼 알 수 없으면 null.
const READY = {
  smaCross: (p) => p.slow - 1, emaCross: (p) => p.slow - 1, emaPullback: (p) => Math.max(p.n - 1 + p.look, p.slow - 1), rsiReversion: (p) => p.n, rsi2: (p) => Math.max(2, p.trend - 1),
  macdCross: (p) => p.slow + p.signal - 2, bbReversion: (p) => p.n - 1, bbBreakout: (p) => p.n - 1, donchian: (p) => p.entryN, momentum: (p) => p.n, supertrend: (p) => p.n,
  ichimoku: (p) => p.span + p.base - 1, volBreakout: (p) => Math.max(1, p.maFilter || 0), timeWindow: () => 0, buyHold: () => 0,
};
export const readyIndex = (strat, params) => (strat && READY[strat.id] ? READY[strat.id]({ ...strat.defaults, ...params }) : null);
// 지표가 준비되지 않아 사고팔 수 없는 앞쪽 봉: { from: 세기 시작한 봉, n: 봉 수 }. off 는 계산할 첫 봉(그 앞은 지표 준비용 봉). 직접 쓴 수식이면 null.
// 변동성 돌파는 앞 봉이 있어야 목표가가 나와 0번 봉에서는 사서 보유도 시작하지 않는다. 앞쪽 봉이 붙어 있으면(off ≥ 1) 다른 전략처럼 off 부터 센다.
export function deadSpan(strat, params, off = 0) {
  const k = readyIndex(strat, params), from = Math.max(off, strat && strat.custom ? 1 : 0);
  return k == null ? null : { from, n: Math.max(0, k - from) };
}

// 지금 든 쪽(pos: 1 매수, -1 공매도, 0 현금)에서 살펴볼 조건. on: 봉마다의 참·거짓, acts: 참이면 든 쪽이 바뀌는 조건인지(엔진이 보는 것과 같다).
// 공매도를 켜면 들고 있는 것을 닫는 길이 둘이다: 닫는 조건, 그리고 반대쪽으로 들어가는 조건. 매수의 청산 조건은 공매도와 상관이 없다.
export function sideConditions(sig, pos, allowShort = false) {
  const list = !(allowShort && sig.short) ? [['진입', sig.entry, pos === 0], ['청산', sig.exit, pos > 0]]
    : pos > 0 ? [['매수 청산', sig.exit, true], ['공매도 진입', sig.short, true]] : pos < 0 ? [['공매도 청산(되사기)', sig.cover, true], ['매수 진입', sig.entry, true]] : [['매수 진입', sig.entry, true], ['공매도 진입', sig.short, true]];
  return list.filter((x) => x[1]).map(([label, on, acts]) => ({ label, on, acts }));
}

// 손절·익절·추적 손절·보유 기간으로 나온 뒤 곧바로 같은 쪽으로 다시 들어간 횟수(다음 봉 시가, 또는 종가 체결이면 같은 봉 종가).
export function quickReentries(r) {
  const gap = r.opts && r.opts.execution === 'close' ? 0 : 1; let k = 0;
  for (let i = 1; i < r.trades.length; i++) { const a = r.trades[i - 1], b = r.trades[i]; if (/^(손절|추적손절|익절|보유 기간 만료)/.test(a.reason) && a.dir === b.dir && b.entryIdx === a.exitIdx + gap) k++; }
  return k;
}

// 36시간 넘게 장이 닫힌 동안(주말과 연휴) 들고 있던 거래의 수. 당일에 닫는 줄 알고 쓰는 분봉 전략에서, 닫힌 사이의 값 차이가 섞였는지 알려 주는 데 쓴다.
export function heldOverBreak(trades, t) {
  return trades.filter((x) => { for (let i = x.entryIdx + 1; i <= x.exitIdx; i++) if (t[i] - t[i - 1] > 36 * 3600) return true; return false; }).length;
}

// 주봉·월봉에서 이미 끝난 마지막 봉의 번호(없으면 -1). 일봉·분봉은 lib/alerts.js 의 lastClosedIndex 를 쓴다(장 끝 시각을 안다).
// always: 주말에도 거래되는 종목(가상자산). 아니면 금요일이 지나면 그 주가 끝난 것으로 본다.
export function closedPeriodIndex(bars, interval, nowSec, always = false) {
  const off = bars.gmtoffset || 0, now = nowSec + off, DAY = 86400;
  const monday = (x) => { const d = Math.floor(x / DAY); return d - ((d + 3) % 7); };   // 1970-01-01 은 목요일
  const ended = (x) => { if (interval === '1wk') return now >= (monday(x) + (always ? 7 : 5)) * DAY; const d = new Date(x * 1000); return now >= Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000; };
  let k = bars.t.length - 1;
  while (k >= 0 && !ended(bars.t[k] + off)) k--;
  return k;
}

// ---------------------------------------------------------------- 나눠서 하는 계산
// 탐색·워크포워드·순위표는 몇 초씩 걸린다. 한 번에 돌리면 그동안 화면이 멈추므로 한 걸음(조합 하나, 전략 하나)마다 쉬어 갈 수 있는 제너레이터(이름 끝이 Steps)로 쓴다.
// 화면은 runSteps 로 나눠 돌리고, 검사처럼 화면이 없는 곳은 같은 계산을 한 번에 끝내는 함수(gridSearch 등)를 쓴다. 두 길의 결과는 같다.
// 걸음마다 내놓는 값: { done: 끝낸 걸음 수, total: 전체 걸음 수 }
const drain = (gen) => { let x = gen.next(); while (!x.done) x = gen.next(); return x.value; };

// 화면에 차례를 넘긴다. 보통은 setTimeout 이 다른 일(그리기, 시세 갱신)과 고르게 번갈아 돈다.
// 창이 가려지면 setTimeout 이 1초에 한 번으로 느려지므로 그때는 느려지지 않는 메시지 통로를 쓴다.
let port = null; const waiting = [];
export const breathe = () => new Promise((ok) => {
  if (typeof document === 'undefined' || !document.hidden || typeof MessageChannel === 'undefined') { setTimeout(ok, 0); return; }
  if (!port) { const ch = new MessageChannel(); ch.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); }; port = ch.port2; }
  waiting.push(ok); port.postMessage(0);
});
// 오래 걸리는 일 하나. stop(true) 는 사용자가 멈춘 것, stop() 은 설정이 바뀌거나 화면을 떠나 버린 것.
// check(): 멈췄으면 오류를 던진다. wait(p): p 를 기다리다가 멈추면 p 가 끝나지 않았어도 바로 오류로 끝난다(느린 시세 요청을 기다리지 않게).
export function newJob() {
  let no; const err = () => { const e = new Error('계산을 멈췄습니다'); e.stopped = true; return e; }, halted = new Promise((_, f) => { no = f; }); halted.catch(() => {});
  const j = { off: false, user: false, stop(byUser = false) { if (j.off) return; j.off = true; j.user = byUser; no(err()); }, check() { if (j.off) throw err(); }, wait: (p) => Promise.race([p, halted]) };
  return j;
}
// 계산을 slice 밀리초쯤씩 나눠 돌린다. stopped() 가 참이 되면 계산을 버리고 stopped 표시가 붙은 오류를 던진다.
export async function runSteps(gen, { slice = 16, onStep = null, stopped = () => false } = {}) {
  for (;;) {
    if (stopped()) { gen.return(); const e = new Error('계산을 멈췄습니다'); e.stopped = true; throw e; }
    const t0 = Date.now(); let x;
    do { x = gen.next(); if (x.done) return x.value; } while (Date.now() - t0 < slice);
    if (onStep) onStep(x.value);
    await breathe();
  }
}

// 같은 봉에서 같은 매개변수의 신호를 다시 계산하지 않게 기억해 둔다. 신호는 전체 봉으로 만들어 구간(앞·뒤, 워크포워드의 각 구간)이 달라도 같다.
// 참·거짓만 1바이트로 남긴다(봉 1만 7천 개 × 조합 수십 개를 들고 있어도 몇 MB 안쪽).
export function cacheSignals(bars, strat) {
  if (strat.custom || strat.cached) return strat;
  const kept = new Map(), pack = (a) => { const u = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) u[i] = a[i] ? 1 : 0; return u; };
  return { ...strat, cached: true, signals(b, p) {
    if (b !== bars) return strat.signals(b, p);
    const key = JSON.stringify(p); let hit = kept.get(key);
    if (!hit) { hit = {}; for (const [k, v] of Object.entries(strat.signals(b, p))) if (v) hit[k] = pack(v); kept.set(key, hit); }
    return hit;
  } };
}

function combos(grid) {
  const keys = Object.keys(grid);
  let out = [{}];
  for (const k of keys) { const next = []; for (const base of out) for (const v of grid[k]) next.push({ ...base, [k]: v }); out = next; }
  return out;
}

// 순위용 값. 손실 거래가 없어 무한대가 된 값(이익 합/손실 합)은 가장 좋게, 값이 없으면 가장 나쁘게 친다.
// 연환산 값(샤프·소르티노·연환산 수익률·칼마)을 낼 수 없는 기간(분봉 장 하나, 80일 미만 등)이면 같은 기간끼리 순서가 같은 값으로 대신 줄 세운다:
//   샤프·소르티노 → 봉 하나 기준 값(연환산 배수만 빠짐), 연환산 수익률 → 총수익률, 칼마 → 총수익률 ÷ 최대 낙폭.
const ANN = { sharpe: 1, sortino: 1, cagr: 1, calmar: 1 };
function fallbackOf(st, metric) {
  if (!st || st.ruined || !ANN[metric] || isNum(st[metric]) || st[metric] === Infinity) return NaN;
  if (metric === 'sharpe' || metric === 'sortino') return st.perBar ? st.perBar[metric] : NaN;
  if (metric === 'cagr') return st.totalReturn;
  return st.maxDrawdown < 0 ? st.totalReturn / Math.abs(st.maxDrawdown) : NaN;
}
//   자금이 모두 없어진 결과(ruined)는 다른 값이 어떻든 가장 나쁜 것으로 친다(-무한대). 청산 전까지 번 돈 때문에 이익 합/손실 합은 좋게 나올 수 있다.
export function rankValue(st, metric) { const x = st ? st[metric] : NaN; return st && st.ruined ? -Infinity : isNum(x) || x === Infinity ? x : fallbackOf(st, metric); }
export const FALLBACK_NAME = { sharpe: '봉 하나 기준 샤프(연환산하지 않음)', sortino: '봉 하나 기준 소르티노(연환산하지 않음)', cagr: '총수익률', calmar: '총수익률 ÷ 최대 낙폭' };
const usedFallback = (rows, metric, get = (r) => r.stats) => rows.some((r) => { const st = get(r); return st && !isNum(st[metric]) && isNum(fallbackOf(st, metric)); });
const metricOf = (st, metric) => { const x = rankValue(st, metric); return isNum(x) ? x : x === Infinity ? Number.MAX_VALUE : -Number.MAX_VALUE; };

// 앞 구간에서 고른 조합이 뒤 구간에서도 통했는지. a·b 는 앞·뒤 구간의 통계. 돌려주는 값: 'ruined' | 'bad'(앞에서도 좋지 않음) | 'kept' | 'weaker' | null(뒤 구간 없음)
//   이어짐: 두 값이 모두 경계(이익 합/손실 합은 1, 나머지는 0)를 넘고, 뒤쪽이 경계를 넘은 폭이 앞쪽의 절반 이상.
//   한쪽이라도 손실 거래가 없으면(무한대) 절반인지 잴 수 없으므로 경계를 넘었는지만 본다.
export const metricZero = (metric) => (metric === 'profitFactor' ? 1 : 0);
export function holdoutVerdict(a, b, metric) {
  if (!b) return null;
  const z = metricZero(metric), x = rankValue(a, metric), y = rankValue(b, metric);
  if (y === -Infinity) return 'ruined';
  if (!(x > z)) return 'bad';
  return y > z && (x === Infinity || y === Infinity || y - z >= 0.5 * (x - z)) ? 'kept' : 'weaker';
}

// 순위표의 한 줄이 뒤 구간에서도 이어졌는지. 돌려주는 값: 'kept' | 'few'(이어졌지만 뒤 구간 거래가 minLast 번에 못 미침) | 'no' | 'unsure'(판단할 수 없음)
//   두 구간의 샤프는 같은 단위로만 견준다: 둘 다 연환산 값이 있으면 그것으로, 하나라도 없으면 둘 다 봉 하나 기준 값으로.
//   전체로는 연환산할 수 있는데 한쪽 구간의 수익률이 20개에 못 미치거나 거래가 한 번도 없으면 판단하지 않는다(몇 개 안 되는 값으로 '이어짐'이라고 적지 않게).
//   사서 보유는 늘 거래가 1번이라 'few' 로 치지 않는다.
export function keptVerdict({ id, full, first, last }, minLast = 3) {
  if (!first || !last) return 'unsure';
  if (last.ruined || first.ruined) return 'no';
  if (isNum(full.sharpe) && [first, last].some((x) => x.n < 20 || !x.trades)) return 'unsure';
  const both = isNum(first.sharpe) && isNum(last.sharpe), [a, b] = [first, last].map((x) => (both ? x.sharpe : x.perBar.sharpe));
  if (!isNum(a) || !isNum(b)) return 'unsure';
  return !(a > 0 && b > 0 && b >= 0.5 * a) ? 'no' : id !== 'buyHold' && last.trades < minLast ? 'few' : 'kept';
}

// 매개변수 격자 탐색. 결과는 지표가 좋은 순서.
export const gridSearch = (...a) => drain(gridSearchSteps(...a));
export function* gridSearchSteps(bars, strat, grid, opts = {}, { metric = 'sharpe', minTrades = 3, maxCombos = 600 } = {}) {
  let list = combos(grid).map((p) => ({ ...strat.defaults, ...p })).filter((p) => !strat.valid || strat.valid(p)), done = 0;
  const total = list.length;
  if (list.length > maxCombos) { const stepN = list.length / maxCombos; list = Array.from({ length: maxCombos }, (_, i) => list[Math.floor(i * stepN)]); }
  const rows = [];
  for (const p of list) {
    const r = runStrategy(bars, strat, p, opts);
    if (r) rows.push({ params: p, stats: r.stats, ok: r.stats.trades >= minTrades && !r.stats.ruined });
    yield { done: ++done, total: list.length };
  }
  rows.sort((a, b) => (b.ok - a.ok) || (metricOf(b.stats, metric) - metricOf(a.stats, metric)));
  return { rows, tested: rows.length, total, metric, fallback: usedFallback(rows, metric) ? FALLBACK_NAME[metric] : null };
}

// 계산할 구간(opts.startIdx ~ opts.endIdx, 없으면 전체)과 그 구간을 앞뒤로 나누는 봉. 앞쪽에 지표 준비용 봉을 붙여 와도 나눔은 보이는 기간에서 한다.
export function spanOf(bars, opts, split) {
  const n = bars.c.length, s0 = Math.max(0, opts.startIdx || 0), end = Math.min(n - 1, opts.endIdx == null ? n - 1 : opts.endIdx);
  return { s0, end, cut: s0 + Math.floor((end - s0 + 1) * split) };
}

// 앞 구간(표본 내)에서 고른 매개변수를 뒤 구간(표본 외)에 그대로 적용해 본다.
export const optimizeWithHoldout = (...a) => drain(optimizeWithHoldoutSteps(...a));
export function* optimizeWithHoldoutSteps(bars, strat, grid, opts = {}, { split = 0.7, metric = 'sharpe', minTrades = 3 } = {}) {
  const { s0, end, cut } = spanOf(bars, opts, split);
  const is = yield* gridSearchSteps(bars, strat, grid, { ...opts, startIdx: s0, endIdx: cut }, { metric, minTrades });
  const best = is.rows.find((r) => r.ok) || is.rows[0];
  if (!best) return null;
  const oos = runStrategy(bars, strat, best.params, { ...opts, startIdx: cut + 1, endIdx: end });
  const positive = is.rows.filter((r) => metricOf(r.stats, metric) > metricZero(metric)).length;
  return { inSample: is, best, outOfSample: oos, cut, positiveShare: is.rows.length ? positive / is.rows.length : NaN, fallback: is.fallback };
}

// 시험 구간이 포지션을 든 채 끝났을 때, 그 구간 마지막 종가에 정리했다면 남는 비율(매도 비용·슬리피지를 뺀 값 ÷ 종가 평가액).
// runBacktest 는 기간 끝의 포지션을 비용 없이 종가로 평가만 하므로(보유 중), 다음 구간으로 넘어갈 때는 여기서 비용을 뺀다.
function exitCostFactor(r, bars) {
  const tr = r.trades[r.trades.length - 1], o = r.opts || {};
  if (!tr || !tr.open) return 1;
  const fee = (o.feeBps || 0) / 1e4, slip = (o.slipBps || 0) / 1e4, tax = (o.taxBps || 0) / 1e4, frac = o.fraction || 1;
  const E = r.equity[r.equity.length - 1], c = bars.c[r.endIdx], entryEq = E / (1 + tr.ret * frac);
  if (!(E > 0) || !(c > 0) || !(entryEq > 0)) return 1;
  const units = tr.dir > 0 ? (entryEq * frac) / (tr.entryPrice * (1 + fee)) : (entryEq * frac) / tr.entryPrice;
  const loss = tr.dir > 0 ? units * c * slip + units * c * (1 - slip) * (fee + tax) : units * c * slip + units * c * (1 + slip) * fee;
  return Math.max(0, (E - loss) / E);
}

// 워크포워드: 학습 구간에서 최적값을 고르고 바로 다음 시험 구간에 적용하기를 반복한다. 시험 구간 성과만 이어 붙인다.
//  - 구간마다 현금으로 새로 시작한다. 앞 구간 끝에 들고 있던 포지션은 그 구간 마지막 종가에 판 것으로 보고 매도 비용을 뺀다
//    (마지막 구간의 포지션만은 다른 백테스트처럼 비용 없이 종가로 평가한다). 다음 구간은 새 신호가 나야 다시 들어간다.
//  - 비교 기준(사서 보유)은 첫 시험 구간에서 전략이 가장 빨리 살 수 있는 봉에, 같은 비용으로 사서 끝까지 든다.
export const walkForward = (...a) => drain(walkForwardSteps(...a));
export function* walkForwardSteps(bars, plain, grid, opts = {}, { train = 504, test = 126, metric = 'sharpe', minTrades = 2 } = {}) {
  const strat = cacheSignals(bars, plain), { s0, end } = spanOf(bars, opts, 1), n = end + 1, folds = [], equity = [1], ts = [], idx = [];
  const total = Math.ceil((n - 20 - train - s0) / test);   // 아래 반복이 도는 횟수(진행 표시용)
  let start = s0, prev = null, firstR = null, dead = -1;
  while (start + train + 20 < n) {
    const trEnd = start + train - 1, teStart = trEnd + 1, teEnd = Math.min(n - 1, teStart + test - 1);
    const search = gridSearchSteps(bars, strat, grid, { ...opts, startIdx: start, endIdx: trEnd }, { metric, minTrades, maxCombos: 200 });
    let x = search.next(); while (!x.done) { yield { done: folds.length + x.value.done / x.value.total, total }; x = search.next(); }
    const g = x.value;
    const best = g.rows.find((r) => r.ok) || g.rows[0];
    if (!best) break;
    const r = runStrategy(bars, strat, best.params, { ...opts, startIdx: teStart, endIdx: teEnd });
    if (!r) break;
    if (prev) {
      const kf = exitCostFactor(prev.r, bars);
      if (kf < 1) { equity[equity.length - 1] *= kf; prev.fold.testReturn = (1 + prev.fold.testReturn) * kf - 1; prev.fold.boundaryCost = 1 - kf; }
    }
    const base = equity[equity.length - 1];
    if (!ts.length) { ts.push(bars.t[teStart - 1]); firstR = r; }
    for (let k = 0; k < r.equity.length; k++) { equity.push(base * r.equity[k]); ts.push(r.t[k]); idx.push(r.startIdx + k); }
    const fold = { trainFrom: start, trainTo: trEnd, testFrom: teStart, testTo: teEnd, params: best.params,
      trainMetric: best.stats ? rankValue(best.stats, metric) : NaN, trainFallback: !!g.fallback, testReturn: r.stats.totalReturn, testSharpe: r.stats.ruined ? -Infinity : r.stats.sharpe, trades: r.stats.trades, boundaryCost: 0 };
    folds.push(fold); prev = { r, fold };
    if (r.stats.ruined) { dead = equity.length - r.equity.length + r.stats.ruinIdx; break; }   // 자금이 모두 없어지면 다음 구간은 없다
    start += test;
  }
  if (folds.length < 1 || equity.length < 3) return null;
  const fo = firstR.opts || {}, fee = (fo.feeBps || 0) / 1e4, slip = (fo.slipBps || 0) / 1e4, f0 = idx[0];
  const first = fo.execution === 'nextOpen' ? Math.min(f0 + 1, idx[idx.length - 1]) : f0, px = fo.execution === 'close' ? bars.c[first] : bars.o[first];
  const units = 1 / (px * (1 + slip) * (1 + fee));
  const bench = [1, ...idx.map((i) => (i < first ? 1 : units * bars.c[i]))];
  return { folds, equity, bench, t: ts, stats: statsOf(equity, ts, bench, dead, ppyOf(bars)), benchStats: summarize(bench, ts, { ppy: ppyOf(bars) }) };
}

// 여러 전략을 기본값으로 돌려 위험 대비 수익이 좋은 순으로 줄 세운다. 뒤쪽 30% 구간 성과를 함께 보여 준다.
// bench·benchFirst·benchLast: 전체·앞·뒤 구간의 사서 보유(비교 기준). 변동성 돌파는 그날 시가부터 세므로 다른 전략과 조금 다르다.
// cut: 앞뒤를 나누는 봉을 직접 정할 때(여러 종목을 같은 날짜에서 나누는 lib/multibt.js). 없으면 split 비율로 나눈다.
export const leaderboard = (...a) => drain(leaderboardSteps(...a));
export function* leaderboardSteps(bars, strategies, opts = {}, { split = 0.7, cut: at = null } = {}) {
  const cut = at == null ? spanOf(bars, opts, split).cut : at, rows = [], list = strategies.filter((s) => !s.hidden); let done = 0;
  for (const plain of list) {
    const s = cacheSignals(bars, plain), o = holdOpts(s, opts), step = () => ({ done: ++done, total: list.length * 3 });
    try {
      const full = runStrategy(bars, s, s.defaults, o); yield step();
      if (!full) { done += 2; continue; }
      const first = runStrategy(bars, s, s.defaults, { ...o, endIdx: cut }); yield step();
      const lastPart = runStrategy(bars, s, s.defaults, { ...o, startIdx: cut + 1 }); yield step();
      rows.push({ id: s.id, name: s.name, full: full.stats, bench: full.benchStats, first: first && first.stats, last: lastPart && lastPart.stats, benchFirst: first && first.benchStats, benchLast: lastPart && lastPart.benchStats });
    } catch (e) { rows.push({ id: s.id, name: s.name, error: String(e.message || e) }); }
  }
  rows.sort((a, b) => metricOf(b.full, 'sharpe') - metricOf(a.full, 'sharpe'));
  rows.fallback = usedFallback(rows.filter((r) => r.full), 'sharpe', (r) => r.full) ? FALLBACK_NAME.sharpe : null;
  return rows;
}

// 배당을 반영한 수정주가 봉으로 바꾼다(수정종가/종가 비율을 시·고·저·종에 똑같이 곱한다).
// 출처의 수정 종가는 소수 일곱 자리쯤에서 반올림돼 비율이 날마다 천만분의 몇씩 흔들린다. 그대로 곱하면 원래 같던 두 날의 값(목표가와 고가, 직전 고가와 종가)이
// 어긋나므로, 앞 봉과 사실상 같은 비율이면 앞의 것을 그대로 쓴다. 배당락은 아무리 작아도 이보다 훨씬 크다.
export function adjustBars(bars) {
  if (!bars.adj) return bars;
  let held = NaN;
  const f = bars.c.map((v, i) => { if (!(v > 0 && isNum(bars.adj[i]))) return 1; const x = bars.adj[i] / v; if (!(Math.abs(x / held - 1) < 2e-6)) held = x; return held; });   // 수정주가가 빠진 봉은 원래 값 그대로 둔다(0이 되지 않게)
  return { ...bars, o: bars.o.map((v, i) => v * f[i]), h: bars.h.map((v, i) => v * f[i]), l: bars.l.map((v, i) => v * f[i]), c: bars.c.map((v, i) => (v > 0 ? v * f[i] : isNum(bars.adj[i]) ? bars.adj[i] : v)), adjusted: true };
}
