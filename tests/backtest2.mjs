// 백테스트 엔진 검산(lib/backtest.js): 손으로 따라간 예제, 이 파일에 따로 짠 엔진과의 대조, 자금 소진, 앞쪽 봉(지표 준비), 끝나지 않은 봉.
// 실행(stock_dashboard 폴더에서): jsc -m tests/backtest2.mjs
// 기대값은 봉 몇 개를 손으로 따라가 적은 값이거나, 아래 refEngine(엔진 코드를 부르지 않는 별도 계산)의 값이다.
import * as B from '../web/js/lib/backtest.js';
import * as ST from '../web/js/lib/strategies.js';
import { withPre } from '../web/js/lib/multibt.js';
import { readSettings, mergeSettings, firstRange, taxOf, capitalOf } from '../web/js/lib/btsettings.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (name, a, b, tol = 1e-9) => check(name, a === b || Math.abs(a - b) <= tol, `받음 ${a} 기대 ${b}`);
const eq = (name, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); check(name, x === y, `받음 ${x} 기대 ${y}`); };
const T0 = 1764547200, D = 86400;   // 2025-12-01(월) 00:00 UTC
const bars = (rows) => ({ t: rows.map((_, i) => T0 + i * D), o: rows.map((r) => r[0]), h: rows.map((r) => r[1]), l: rows.map((r) => r[2]), c: rows.map((r) => r[3]), v: rows.map(() => 1), gmtoffset: 0 });
const on = (n, ...ks) => Array.from({ length: n }, (_, i) => ks.includes(i));
const rng = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const Z = { feeBps: 0, slipBps: 0, taxBps: 0 };
// 0번 봉은 늘 100 근처에서 신호만 낸다. rows 는 1번 봉부터다.
const first = [100, 101, 99, 100], run = (rows, sig, o) => B.runBacktest(bars([first, ...rows]), sig, { ...Z, ...o });
const t0 = (r) => [r.trades[0].exitIdx, r.trades[0].reason, +r.trades[0].exitPrice.toFixed(6), +r.trades[0].ret.toFixed(6)];
const L = { entry: on(5, 0), exit: on(5) }, Sh = { entry: on(5), exit: on(5), short: on(5, 0), cover: on(5) };

// ---------------------------------------------------------------- 1. 손으로 따라간 청산
// 추적손절 10%: 1번 봉 시가 100 에 사고 고가 120 → 2번 봉부터 기준 108
eq('추적손절', t0(run([[100, 120, 95, 118], [115, 118, 107, 110], [110, 111, 109, 110]], L, { trailingPct: 10 })), [2, '추적손절', 108, 0.08]);
eq('추적손절: 갭이면 시가', t0(run([[100, 120, 95, 118], [105, 106, 100, 101], [101, 102, 100, 101]], L, { trailingPct: 10 })), [2, '추적손절(갭)', 105, 0.05]);
eq('추적손절: 공매도는 위쪽', t0(run([[100, 104, 80, 82], [84, 89, 83, 85], [85, 86, 84, 85]], Sh, { trailingPct: 10, allowShort: true })), [2, '추적손절', 88, 0.12]);
eq('추적손절이 손절보다 높으면 그것', t0(run([[100, 120, 96, 118], [115, 118, 94, 95], [95, 96, 94, 95]], L, { trailingPct: 10, stopLossPct: 5 })), [2, '추적손절', 108, 0.08]);
eq('손절이 추적손절보다 높으면 손절', t0(run([[100, 101, 96, 98], [98, 99, 94, 95]], L, { trailingPct: 10, stopLossPct: 5 })), [2, '손절', 95, -0.05]);
eq('익절', t0(run([[100, 105, 98, 104], [106, 111, 105, 109], [109, 110, 108, 109]], L, { takeProfitPct: 10 })), [2, '익절', 110, 0.1]);
eq('익절 갭(손절을 쓰지 않을 때도)', t0(run([[100, 105, 98, 104], [112, 115, 109, 113], [113, 114, 112, 113]], L, { takeProfitPct: 10 })), [2, '익절(갭)', 112, 0.12]);
eq('손절 갭', t0(run([[100, 105, 98, 104], [90, 92, 88, 91]], L, { stopLossPct: 5 })), [2, '손절(갭)', 90, -0.1]);
eq('들어간 봉의 익절은 목표가', t0(run([[100, 111, 99, 108], [108, 109, 107, 108]], L, { takeProfitPct: 10 })), [1, '익절', 110, 0.1]);
eq('봉 안에서 둘 다 닿으면 손절 먼저', t0(run([[100, 111, 94, 108], [108, 109, 107, 108]], L, { takeProfitPct: 10, stopLossPct: 5 })), [1, '손절', 95, -0.05]);
// 시가가 이미 익절가 위면 시가에 익절이 먼저다. 그 뒤 저가가 손절가에 닿아도 이미 판 뒤다
eq('시가가 익절가 위 → 시가에 익절(뒤에 손절가에 닿아도)', t0(run([[100, 105, 98, 104], [112, 113, 94, 95]], L, { takeProfitPct: 10, stopLossPct: 5 })), [2, '익절(갭)', 112, 0.12]);
eq('공매도: 시가가 익절가 아래 → 시가에 익절', t0(run([[100, 102, 95, 96], [88, 106, 87, 105]], Sh, { takeProfitPct: 10, stopLossPct: 5, allowShort: true })), [2, '익절(갭)', 88, 0.12]);
eq('공매도 익절·손절', [t0(run([[100, 101, 89, 92], [92, 93, 91, 92]], Sh, { takeProfitPct: 10, allowShort: true })), t0(run([[100, 106, 99, 104], [104, 105, 103, 104]], Sh, { stopLossPct: 5, allowShort: true }))], [[1, '익절', 90, 0.1], [1, '손절', 105, -0.05]]);
eq('공매도를 켜지 않으면 안 한다', run([[100, 104, 80, 82], [84, 85, 83, 84]], { short: on(3, 0) }, {}).trades.length, 0);
eq('보유 기간 2 = 들어간 봉 뒤로 두 번째 봉 종가', t0(run([[100, 101, 99, 100], [101, 102, 100, 101], [102, 103, 101, 102.5], [103, 104, 102, 103]], L, { maxHoldBars: 2 })), [3, '보유 기간 만료', 102.5, 0.025]);
eq('마지막 봉에서 들어감: 그 봉 종가로 평가만', (({ trades, position }) => [trades.length, trades[0].entryIdx, trades[0].open, +trades[0].ret.toFixed(6), position[2]])(run([[100, 101, 99, 100], [100, 104, 99, 103]], { entry: on(3, 1) }, {})), [1, 2, true, 0.03, 1]);
eq('마지막 봉의 신호는 체결하지 않음', run([[100, 101, 99, 100], [100, 104, 99, 103]], { entry: on(3, 2) }, {}).trades.length, 0);
{ const r = run([[100, 101, 99, 100], [110, 111, 109, 110], [120, 121, 119, 120]], { entry: on(4, 0), short: on(4, 1) }, { allowShort: true }); eq('뒤집기', r.trades.map((x) => [x.dir, x.entryIdx, x.exitIdx, x.open, +x.ret.toFixed(6)]), [[1, 1, 2, false, 0.1], [-1, 2, 3, true, -0.090909]]); }
{ const r = run([[100, 101, 99, 100], [110, 111, 109, 110]], { entry: on(3, 0) }, { fraction: 0.5 }); near('절반만 사면 자산은 절반만 는다', r.equity[2], 1.05); near('거래 수익률은 쓴 돈 기준', r.trades[0].ret, 0.1); }
eq('사서 보유는 다음 봉 시가에', run([[100, 101, 99, 105], [110, 111, 109, 110]], { entry: on(3) }, {}).bench.map((x) => +x.toFixed(6)), [1, 1.05, 1.1]);

// ---------------------------------------------------------------- 2. 최대 유리·최대 불리: 닫는 값까지 넣는다
{ const r = run([[100, 120, 95, 118], [118, 119, 110, 115], [115, 116, 114, 115]], { entry: on(4, 0), exit: on(4, 2) }, {}); eq('신호 청산', t0(r), [3, '신호', 115, 0.15]); near('최대 유리', r.trades[0].mfe, 0.2); near('최대 불리', r.trades[0].mae, -0.05); near('보유 봉', r.trades[0].bars, 2); near('노출: 4봉 중 봉 1·2', r.stats.exposure, 0.5); }
{ const r = run([[100, 104, 80, 82], [84, 85, 83, 84], [85, 86, 84, 85]], { short: on(4, 0), cover: on(4, 2) }, { allowShort: true }); near('공매도 최대 유리', r.trades[0].mfe, 0.2); near('공매도 최대 불리', r.trades[0].mae, -0.04); near('공매도 수익', r.trades[0].ret, 0.15); }
{ const r = run([[100, 101, 94, 96], [96, 97, 95, 96]], L, { stopLossPct: 5 }); near('들어간 봉에서 손절: 최대 불리 -5%', r.trades[0].mae, -0.05); }
{ const r = run([[100, 101, 99, 100], [100, 111, 99, 108]], L, { takeProfitPct: 10 }); near('익절: 최대 유리 +10%', r.trades[0].mfe, 0.1); }
{ const r = run([[100, 101, 99, 100], [90, 92, 88, 91]], { entry: on(3, 0), exit: on(3, 1) }, {}); near('신호 청산이 갭 아래 시가: 최대 불리 -10%', r.trades[0].mae, -0.1); }

// ---------------------------------------------------------------- 3. 비용: 수수료 0.10% · 슬리피지 0.20% · 매도세 0.18%
{ const c = { feeBps: 10, slipBps: 20, taxBps: 18 }, rows = [[100, 101, 99, 100], [100, 101, 99, 100], [110, 111, 109, 110]];
  near('매수 왕복 비용', run(rows, { entry: on(4, 0), exit: on(4, 2) }, c).trades[0].ret, (110 * 0.998 * (1 - 0.001 - 0.0018)) / (100 * 1.002 * 1.001) - 1, 1e-12);
  near('공매도: 매도세는 들어갈 때', run(rows, { short: on(4, 0), cover: on(4, 2) }, { ...c, allowShort: true }).trades[0].ret, (1 - 0.001 - 0.0018) - ((110 * 1.002) / (100 * 0.998)) * 1.001, 1e-12);
  near('기본 비용은 0.05%씩, 세금 0', B.runBacktest(bars([first, ...rows]), { entry: on(4, 0), exit: on(4, 2) }).trades[0].ret, (110 * 0.9995 * 0.9995) / (100 * 1.0005 * 1.0005) - 1, 1e-12);
  // 100 에 공매도해 90 에 되사기, 수수료 0.05% · 세금 0.2% · 슬리피지 0: 0.9975 − 0.9 × 1.0005 = 0.09705
  near('공매도 100 → 90', run([[100, 101, 99, 100], [90, 91, 89, 90]], { short: on(3, 0), cover: on(3, 1) }, { feeBps: 5, taxBps: 20, allowShort: true }).trades[0].ret, 0.09705, 1e-12); }

// ---------------------------------------------------------------- 4. 노출도: 봉 안에서 나간 봉도 들고 있던 봉이다
{ const n = 11, rows = Array.from({ length: n - 1 }, () => [100, 101, 99, 100]), always = { entry: on(n, ...Array.from({ length: n }, (_, i) => i)) };
  near('최대 보유 1봉: 봉 1~10 을 모두 들고 있음', run(rows, always, { maxHoldBars: 1 }).stats.exposure, 10 / 11);
  near('들어간 봉마다 손절: 노출 0 이 아님', run(rows, always, { stopLossPct: 0.5 }).stats.exposure, 10 / 11);
  near('종가 체결: 봉 0 종가에 사서 봉 1~3 을 들고 봉 3 종가에 팔면 3/11', run(rows, { entry: on(n, 0), exit: on(n, 3) }, { execution: 'close' }).stats.exposure, 3 / 11); }

// ---------------------------------------------------------------- 5. 공매도로 자금이 모두 없어질 때
{ const S = { short: on(6, 0, 3), cover: on(6) }, o = { allowShort: true }, flat = [100, 101, 99, 100];
  const a = run([[100, 150, 99, 140], [140, 210, 85, 90], flat, flat, flat], S, { ...o, takeProfitPct: 10 });
  eq('봉 안에서 자금 소진: 같은 봉의 익절보다 먼저, 200 에 닫고 -100%', [...t0(a), a.trades.length], [2, B.RUIN_REASON, 200, -1, 1]);
  eq('그 뒤로 자산은 0 이고 다시 들어가지 않음', [a.equity.slice(2), a.position.slice(2)], [[0, 0, 0, 0], [0, 0, 0, 0]]);
  check('통계: 자금 소진 표시, 총수익률·최대 낙폭 -100%, 수익률이 숫자', a.stats.ruined === true && a.stats.totalReturn === -1 && a.stats.maxDrawdown === -1 && Number.isFinite(a.stats.var95) && a.stats.ruinIdx === 2, JSON.stringify(a.stats));
  near('노출도도 자금이 없어진 봉까지만: 봉 0~2 가운데 봉 1·2', a.stats.exposure, 2 / 3);
  const b = run([flat, [250, 260, 240, 250], flat, flat, flat], { short: on(6, 0), cover: on(6, 1) }, o);
  eq('되사기 신호인데 시가가 두 배를 넘음: 시가에 닫고 -100% 에서 멈춤', [...t0(b), b.equity[2], b.stats.ruined], [2, B.RUIN_REASON, 250, -1, 0, true]);
  eq('신호도 손절도 없이 시가가 두 배를 넘음: 두 배 값이 아니라 시가에 닫음', t0(run([flat, [250, 260, 240, 250], flat, flat, flat], { short: on(6, 0) }, o)), [2, B.RUIN_REASON, 250, -1]);
  const c = run([flat, [250, 260, 240, 250], flat, flat, flat], S, { ...o, stopLossPct: 50 });
  eq('손절가를 갭으로 넘음: -100% 에서 멈춤', [...t0(c), c.equity[5]], [2, B.RUIN_REASON, 250, -1, 0]);
  const d = run([flat, [250, 260, 240, 250], flat, flat, flat], S, { ...o, fraction: 0.5 });
  eq('절반만 공매도: 자산 1 - 0.5×1.5 = 0.25 가 남아 소진이 아님(고가 260 에서도 0.2)', [d.stats.ruined === undefined, +d.equity[2].toFixed(6)], [true, 0.25]);
  const e = run([flat, [140, 190, 130, 180], flat, flat, flat], S, { ...o, ...{ feeBps: 10, slipBps: 20 } });
  check('두 배에 못 미치면 소진이 아님', !e.stats.ruined && e.equity.every((x) => x > 0));
  // 순위: 소진된 결과는 이익 합/손실 합이 아무리 커도 맨 뒤
  const up = { trades: 5, ruined: true, profitFactor: 2.7, sharpe: 3, totalReturn: -1 };
  check('순위 값: 소진이면 가장 나쁨', B.rankValue(up, 'profitFactor') === -Infinity && B.rankValue(up, 'sharpe') === -Infinity && B.rankValue({ ...up, ruined: false }, 'sharpe') === 3);
  // 앞·뒤 구간 판정. 손실 거래가 없으면 이익 합/손실 합이 무한대다
  const pf = (x, more) => ({ profitFactor: x, ...more }), V = (a, b) => B.holdoutVerdict(pf(a), b == null ? null : pf(b), 'profitFactor');
  eq('판정(이익 합/손실 합)', [V(Infinity, 1.9), V(Infinity, 0.9), V(Infinity, Infinity), V(3, Infinity), V(3, 2), V(3, 1.9), V(0.9, 5), V(NaN, 5), V(3, null)], ['kept', 'weaker', 'kept', 'kept', 'kept', 'weaker', 'bad', 'bad', null]);
  eq('판정: 뒤 구간에서 소진, 앞 구간에서 소진, 샤프', [B.holdoutVerdict(pf(3), pf(2, { ruined: true }), 'profitFactor'), B.holdoutVerdict(pf(3, { ruined: true }), pf(2), 'profitFactor'), B.holdoutVerdict({ sharpe: 1 }, { sharpe: 0.5 }, 'sharpe'), B.holdoutVerdict({ sharpe: 1 }, { sharpe: 0.49 }, 'sharpe')], ['ruined', 'bad', 'kept', 'weaker']);
  check('순위 값: 손실 거래가 없으면 무한대 그대로', B.rankValue(pf(Infinity), 'profitFactor') === Infinity);
  // k = 0: 소진되는 공매도, k = 1: 5% 잃는 매수. 격자 탐색은 k = 1 을 앞에 둔다
  const rows = [first, flat, [100, 104, 60, 62], [62, 63, 61, 62], [62, 64, 60, 62], [200, 230, 190, 220], [95, 96, 94, 95]], st = { defaults: { k: 0 }, params: [], signals: (bb, p) => (p.k ? { entry: on(7, 0), exit: on(7, 5) } : { short: on(7, 0, 3), cover: on(7, 2) }) };
  const g = B.gridSearch(bars(rows), st, { k: [0, 1] }, { ...Z, allowShort: true }, { metric: 'profitFactor', minTrades: 1 });
  eq('격자 탐색: 소진된 조합은 맨 뒤, 쓸 수 없음', g.rows.map((r) => [r.params.k, r.ok, !!r.stats.ruined]), [[1, true, false], [0, false, true]]);
}
// 워크포워드: 시험 구간에서 소진되면 거기서 멈추고 자산은 0, 통계는 숫자
{ const n = 140, c = Array.from({ length: n }, (_, i) => (i < 70 ? 100 : 300)), b = { t: c.map((_, k) => T0 + k * D), o: c, h: c, l: c, c, v: c, gmtoffset: 0 };
  const st = { id: 'x', defaults: {}, params: [], signals: () => ({ short: on(n, 61) }) }, w = B.walkForward(b, st, {}, { ...Z, allowShort: true }, { train: 60, test: 20, minTrades: 0 });
  eq('워크포워드: 소진된 구간에서 멈춤', [w.folds.length, w.folds[0].testReturn, w.stats.ruined, w.stats.totalReturn, w.equity[w.equity.length - 1], w.equity.length === w.t.length], [1, -1, true, -1, 0, true]);
  check('워크포워드: 소진된 구간의 시험 샤프는 가장 나쁜 값', w.folds[0].testSharpe === -Infinity, `${w.folds[0].testSharpe}`); }

// ---------------------------------------------------------------- 6. 따로 짠 엔진과 대조(무작위 봉 × 무작위 신호 × 무작위 설정)
// 매수와 공매도를 따로 풀어 쓰고, 현금과 주식 수를 그대로 들고 간다. lib 의 함수를 부르지 않는다.
function refEngine(b, s, o) {
  const f = o.feeBps / 10000, sl = o.slipBps / 10000, tx = o.taxBps / 10000, n = b.c.length, trades = [], curve = [];
  let money = 1, qty = 0, T = null, broke = false, orders = [], held = 0, alive = 0;   // held: 들고 있던 봉, alive: 자금이 남아 있던 봉
  const buyLong = (px, i) => { const spend = money * o.fraction, p = px * (1 + sl); T = { side: 'L', start: money, spend, i, p, top: p, best: p, worst: p }; qty = spend / (1 + f) / p; money -= spend; };
  const sellShort = (px, i) => { const size = money * o.fraction, p = px * (1 - sl); T = { side: 'S', start: money, spend: size, i, p, low: p, best: p, worst: p }; qty = -size / p; money += size - size * f - size * tx; };
  const leave = (px, i, why) => {
    const p = T.side === 'L' ? px * (1 - sl) : px * (1 + sl), amount = Math.abs(qty) * p;
    if (T.side === 'L') money += amount - amount * f - amount * tx; else money -= amount + amount * f;
    if (T.side === 'S' && money <= T.start * 1e-12) { money = 0; broke = true; why = B.RUIN_REASON; }
    T.best = T.side === 'L' ? Math.max(T.best, p) : Math.min(T.best, p); T.worst = T.side === 'L' ? Math.min(T.worst, p) : Math.max(T.worst, p);
    trades.push({ side: T.side, in: T.i, out: i, pin: T.p, pout: p, ret: (money - T.start) / T.spend, why, best: T.best, worst: T.worst }); qty = 0; T = null;
  };
  const inside = (i) => {
    const O = b.o[i], H = b.h[i], Lo = b.l[i], later = i > T.i;
    if (T.side === 'L') {
      const lines = []; if (o.stopLossPct) lines.push([T.p * (1 - o.stopLossPct / 100), '손절']); if (o.trailingPct) lines.push([T.top * (1 - o.trailingPct / 100), '추적손절']);
      lines.sort((x, y) => y[0] - x[0]); const stop = lines[0], goal = o.takeProfitPct ? T.p * (1 + o.takeProfitPct / 100) : Infinity;
      if (later && stop && O <= stop[0]) return leave(O, i, `${stop[1]}(갭)`);
      if (later && O >= goal) return leave(O, i, '익절(갭)');
      if (stop && Lo <= stop[0]) return leave(stop[0], i, stop[1]);
      if (H >= goal) return leave(goal, i, '익절');
      T.top = Math.max(T.top, H); T.best = Math.max(T.best, H); T.worst = Math.min(T.worst, Lo);
    } else {
      const lines = []; if (o.stopLossPct) lines.push([T.p * (1 + o.stopLossPct / 100), '손절']); if (o.trailingPct) lines.push([T.low * (1 + o.trailingPct / 100), '추적손절']);
      lines.sort((x, y) => x[0] - y[0]); const stop = lines[0], goal = o.takeProfitPct ? T.p * (1 - o.takeProfitPct / 100) : -Infinity, zero = money / Math.abs(qty);
      if (later && stop && O >= stop[0]) return leave(O, i, `${stop[1]}(갭)`);
      if (later && O <= goal) return leave(O, i, '익절(갭)');
      if (stop && H >= stop[0]) return leave(stop[0], i, stop[1]);
      if (H >= zero) return leave(later && O > zero ? O : zero, i, B.RUIN_REASON);
      if (Lo <= goal) return leave(goal, i, '익절');
      T.low = Math.min(T.low, Lo); T.best = Math.min(T.best, Lo); T.worst = Math.max(T.worst, H);
    }
    if (o.maxHoldBars && i === T.i + o.maxHoldBars) leave(b.c[i], i, '보유 기간 만료');
    return null;
  };
  const obey = (list, px, i) => { for (const what of list) { if (what === 'out' && T) leave(px, i, '신호'); else if (what === 'L' && !T && !broke) buyLong(px, i); else if (what === 'S' && !T && !broke) sellShort(px, i); } };
  for (let i = 0; i < n; i++) {
    if (!broke) alive++;
    obey(orders, b.o[i], i); orders = [];
    if (T) { held++; inside(i); }
    if (i < n - 1) {
      const side = T ? T.side : '-', sh = o.allowShort && s.short[i], todo = [];
      if (side === 'L' && (s.exit[i] || sh)) { todo.push('out'); if (sh) todo.push('S'); }
      else if (side === 'S' && (s.cover[i] || s.entry[i])) { todo.push('out'); if (s.entry[i]) todo.push('L'); }
      else if (side === '-') { if (s.entry[i]) todo.push('L'); else if (sh) todo.push('S'); }
      if (o.execution === 'close') obey(todo, b.c[i], i); else orders = todo;
    }
    curve.push(money + qty * b.c[i]);
  }
  if (T) trades.push({ side: T.side, in: T.i, out: n - 1, pin: T.p, pout: b.c[n - 1], ret: (money + qty * b.c[n - 1] - T.start) / T.spend, why: '기간 끝(보유 중)', best: T.best, worst: T.worst });
  return { trades, curve, broke, exposure: held / alive };
}
{ const R = rng(20261210), pick = (...a) => a[Math.floor(R() * a.length)], why = {}; let bad = 0, total = 0, ruined = 0, detail = '';
  for (let k = 0; k < 400; k++) {
    const bare = k % 4 === 0;   // 네 판에 한 판은 공매도만, 손절·익절 없이(자금이 바닥나는 길을 자주 지나게)
    const n = 60 + Math.floor(R() * 120), wild = pick(0.01, 0.03, 0.12, 0.3), rows = []; let p = 100;
    for (let i = 0; i < n; i++) { const O = p * (1 + (R() - 0.5) * wild), C = O * (1 + (R() - 0.5) * wild * 2), H = Math.max(O, C) * (1 + R() * wild), Lo = Math.min(O, C) * (1 - R() * wild * 0.9); rows.push([O, H, Lo, C]); p = C; }
    const some = (q) => Array.from({ length: n }, () => R() < q), s = { entry: some(bare ? 0 : pick(0.05, 0.3)), exit: some(pick(0.03, 0.2)), short: some(pick(0.05, 0.3)), cover: some(bare ? 0.02 : pick(0.03, 0.2)) };
    const o = { feeBps: pick(0, 5, 30), slipBps: pick(0, 5, 40), taxBps: pick(0, 18), stopLossPct: bare ? 0 : pick(0, 0, 3, 8, 50), takeProfitPct: bare ? pick(0, 60) : pick(0, 0, 4, 12), trailingPct: bare ? 0 : pick(0, 0, 4, 10), maxHoldBars: bare ? 0 : pick(0, 0, 1, 3, 9), allowShort: bare || pick(true, true, false), fraction: pick(1, 1, 0.5), execution: pick('nextOpen', 'nextOpen', 'close') };
    const b = bars(rows), a = B.runBacktest(b, s, o), r = refEngine(b, s, o), close = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y));
    total += r.trades.length; if (r.broke) ruined++; for (const t of r.trades) why[t.why] = (why[t.why] || 0) + 1;
    const same = a.trades.length === r.trades.length && a.equity.every((x, i) => close(x, r.curve[i])) && !!a.stats.ruined === r.broke && close(a.stats.exposure, r.exposure) && a.trades.every((t, i) => { const q = r.trades[i], d = q.side === 'L' ? 1 : -1;
      return t.dir === d && t.entryIdx === q.in && t.exitIdx === q.out && t.reason === q.why && close(t.entryPrice, q.pin) && close(t.exitPrice, q.pout) && close(t.ret, q.ret) && close(t.mfe, d * (q.best / q.pin - 1)) && close(t.mae, d * (q.worst / q.pin - 1)); });
    const range = a.trades.every((t) => { const e = t.dir * (t.exitPrice / t.entryPrice - 1); return t.mfe >= 0 && t.mae <= 0 && e <= t.mfe + 1e-12 && e >= t.mae - 1e-12; });
    if (!same || !range) { bad++; if (!detail) detail = JSON.stringify(o); }
  }
  check('따로 짠 엔진과 400판: 거래·자산 곡선·노출도·자금 소진·최대 유리와 불리가 모두 같음', bad === 0, `다른 판 ${bad} ${detail}`);
  check('대조가 모든 청산 사유를 거침', total > 5000 && ruined > 10 && ['신호', '손절', '손절(갭)', '추적손절', '추적손절(갭)', '익절', '익절(갭)', '보유 기간 만료', '기간 끝(보유 중)', B.RUIN_REASON].every((x) => why[x] > 10), `${total} ${ruined} ${JSON.stringify(why)}`); }

// ---------------------------------------------------------------- 7. 거래 통계
{ const s = B.tradeStats([0.1, -0.05, -0.05, 0.2, 0].map((ret, i) => ({ ret, bars: i }))); near('승률', s.tradeWinRate, 0.4); near('평균 이익', s.avgWin, 0.15); near('평균 손실', s.avgLoss, -0.1 / 3); near('손익비', s.payoff, 4.5); near('이익 합/손실 합', s.profitFactor, 3); near('기대값', s.expectancy, 0.04); eq('연속 손실(본전도 손실로 셈)', s.maxLossStreak, 2); near('켈리', s.kelly, 0.4 - 0.6 / 4.5); near('최고', s.bestTrade, 0.2); near('최저', s.worstTrade, -0.05); near('평균 보유', s.avgBars, 2);
  check('손실 거래가 없으면 무한대', B.tradeStats([{ ret: 0.1, bars: 1 }]).profitFactor === Infinity); }
// 손절 뒤 곧바로 다시 들어간 횟수: 늘 진입 조건이 참, 봉마다 5% 넘게 빠짐 → 다음 봉 시가(또는 같은 봉 종가)에 되삼
{ const rows = Array.from({ length: 5 }, () => [100, 101, 90, 95]), all = { entry: on(6, 0, 1, 2, 3, 4, 5) };
  eq('손절 뒤 재진입 횟수', [B.quickReentries(run(rows, all, { stopLossPct: 5 })), B.quickReentries(run(rows, all, { stopLossPct: 5, execution: 'close' })), B.quickReentries(run(rows, { entry: on(6, 0, 3) }, { stopLossPct: 5 }))], [4, 4, 0]); }

// ---------------------------------------------------------------- 8. 변동성 돌파
// 전날 폭 10, k 0.5 → 목표 105
{ const b = bars([[100, 105, 95, 100], [100, 112, 98, 110], [110, 112, 108, 109]]), r = B.runVolatilityBreakout(b, { k: 0.5, ...Z }); near('돌파 수익', r.trades[0].ret, 110 / 105 - 1); near('돌파 최대 유리', r.trades[0].mfe, 112 / 105 - 1); near('돌파 최대 불리', r.trades[0].mae, 98 / 105 - 1); eq('돌파 거래 수', r.trades.length, 1); near('노출', r.stats.exposure, 0.5);
  near('기본값 k 0.5, 비용 0.05%', B.runVolatilityBreakout(b).trades[0].ret, (110 * 0.9995 * 0.9995) / (105 * 1.0005 * 1.0005) - 1, 1e-12);
  // 슬리피지 1%: 산 값 106.05 가 그 봉 고가 105.1 보다 높고, 저가(=종가) 98 에서 판 값 97.02 는 저가보다 낮다
  const q = B.runVolatilityBreakout(bars([[100, 105, 95, 100], [100, 105.1, 98, 98], [99, 100, 98, 99]]), { k: 0.5, feeBps: 0, slipBps: 100 }).trades[0];
  near('돌파: 최대 유리는 0 이상', q.mfe, 0); near('돌파: 최대 불리는 판 값까지', q.mae, 97.02 / 106.05 - 1); }
{ const b = { t: [0, 1, 2, 3, 4].map((i) => T0 + i * D), o: [10, 10, 12, 8, 8], h: [11, 11, 14, 14, 14], l: [9, 9, 11, 7, 7], c: [10, 10, 13, 9, 9], v: [1, 1, 1, 1, 1] }, r = B.runVolatilityBreakout(b, { k: 0.5, feeBps: 0, slipBps: 0, maFilter: 2 }); eq('이동평균 필터: 봉 2 한 번만', r.trades.map((x) => [x.entryIdx, x.entryPrice, x.exitPrice]), [[2, 13, 13]]); }
// 아직 끝나지 않은 봉(openIdx)에서 들어간 것은 팔지 않은 것으로 적고 매도 비용을 빼지 않는다
{ const b = bars([[100, 105, 95, 100], [100, 112, 98, 110], [110, 125, 108, 120]]), c = { k: 0.5, feeBps: 10, slipBps: 20, taxBps: 18 }, vb = ST.strategyById('volBreakout');
  const a = B.runStrategy(b, vb, { k: 0.5, maFilter: 0 }, c), z = B.runStrategy(b, vb, { k: 0.5, maFilter: 0 }, { ...c, openIdx: 2 }), T = z.trades[1];   // 봉 2 목표 = 110 + 0.5 × 14 = 117
  eq('끝난 봉이면 판 것, 끝나지 않았으면 들고 있는 것', [a.trades[1].open, a.trades[1].reason, T.open, T.reason, T.exitPrice], [false, '당일 종가 청산', true, '장중(아직 청산 전)', 120]);
  near('들고 있는 값: 매도 비용 없음', T.ret, 120 / (117 * 1.002 * 1.001) - 1, 1e-12); near('앞 거래는 그대로', z.trades[0].ret, a.trades[0].ret, 1e-15); }

// ---------------------------------------------------------------- 9. 수정주가, 앞뒤 나눔
eq('수정주가', (({ o, h, l, c }) => ({ o, h, l, c }))(B.adjustBars({ o: [8, 18], h: [12, 22], l: [6, 16], c: [10, 20], adj: [5, 20], v: [1, 1] })), { o: [4, 18], h: [6, 22], l: [3, 16], c: [5, 20] });
eq('수정주가가 빠진 봉은 원래 값 그대로', (({ o, c }) => ({ o, c }))(B.adjustBars({ o: [8, 18], h: [12, 22], l: [6, 16], c: [10, 20], adj: [5, null], v: [1, 1] })), { o: [4, 18], c: [5, 20] });
{ const n = 100, b = bars(Array.from({ length: n }, (_, i) => { const x = 100 + 10 * Math.sin(i / 4); return [x, x + 1, x - 1, x]; }));
  const st = { defaults: {}, params: [], signals: (bb, q) => ({ entry: bb.c.map((_, i) => i % 8 === q.a), exit: bb.c.map((_, i) => i % 8 === q.a + 2) }) };
  const r = B.optimizeWithHoldout(b, st, { a: [0, 1, 2, 3] }, Z); eq('100봉의 70%: 0~70 에서 고르고 71~99 에 적용', [r.cut, r.outOfSample.startIdx, r.outOfSample.endIdx], [70, 71, 99]);
  const hand = [0, 1, 2, 3].map((a) => B.runStrategy(b, st, { a }, { ...Z, startIdx: 0, endIdx: 70 }).stats.sharpe); near('앞 구간에서 가장 좋은 값', r.best.stats.sharpe, Math.max(...hand)); near('0보다 큰 조합의 비율', r.positiveShare, hand.filter((x) => x > 0).length / 4);
  eq('뒤 구간은 고른 조합 그대로', r.outOfSample.trades, B.runStrategy(b, st, r.best.params, { ...Z, startIdx: 71, endIdx: 99 }).trades);
  // 이익 합/손실 합의 경계는 0 이 아니라 1. 한 봉씩 네 번 사는 조합 넷: 0 = 모두 이익(무한대), 1 = +10% 두 번에 -20% 두 번(1보다 작음), 2 = +20% 두 번에 -10% 두 번(1보다 큼), 3 = 모두 손해(0)
  { const gain = [[0.1, 0.1, 0.1, 0.1], [0.1, -0.2, 0.1, -0.2], [0.2, -0.1, 0.2, -0.1], [-0.1, -0.1, -0.1, -0.1]], all = [], at = [];   // 조합마다 자기 자리의 봉에서만 산다
    for (const g of gain) { const mine = []; for (const x of g) { mine.push(all.length); all.push([100, 100, 100, 100], [100, Math.max(100, 100 * (1 + x)), Math.min(100, 100 * (1 + x)), 100 * (1 + x)], [100 * (1 + x), 100 * (1 + x), 100 * (1 + x), 100 * (1 + x)]); } at.push(mine); }
    const front = all.length; for (let i = 0; i < 30; i++) all.push([100, 100, 100, 100]);
    const pick = { defaults: {}, params: [], signals: (bb, q) => ({ entry: on(all.length, ...at[q.a]), exit: on(all.length, ...at[q.a].map((i) => i + 1)) }) };
    const h = B.optimizeWithHoldout(bars(all), pick, { a: [0, 1, 2, 3] }, Z, { split: (front + 1) / all.length, metric: 'profitFactor', minTrades: 1 }), pf = (a) => h.inSample.rows.find((x) => x.params.a === a).stats.profitFactor;
    eq('이익 합/손실 합: 조합마다의 값', [pf(0) === Infinity, +pf(1).toFixed(9), +pf(2).toFixed(9), pf(3)], [true, 0.5, 2, 0]);
    near('1보다 컸던 조합은 넷 가운데 둘(0보다 큰 것은 셋)', h.positiveShare, 0.5); }
  // 보이는 기간이 40~98 이면 나눔도 그 안에서: 40 + floor(59 × 0.7) = 81
  const v = B.optimizeWithHoldout(b, st, { a: [0, 1] }, { ...Z, startIdx: 40, endIdx: 98 }); eq('앞쪽 봉이 붙어 있으면 보이는 기간에서 나눔', [v.cut, v.outOfSample.startIdx, v.outOfSample.endIdx], [81, 82, 98]); }

// ---------------------------------------------------------------- 10. 앞쪽 봉(지표 준비)을 붙여 돌리기
{ const R = rng(99), n = 700, rows = []; let p = 100;
  for (let i = 0; i < n; i++) { const O = p * (1 + (R() - 0.5) * 0.01), C = O * (1 + (R() - 0.49) * 0.03); rows.push([O, Math.max(O, C) * 1.004, Math.min(O, C) * 0.996, C]); p = C; }
  const b = bars(rows), pre = 300, sma = ST.strategyById('smaCross'), P = { fast: 10, slow: 60 };
  const cold = B.runStrategy({ ...b, t: b.t.slice(pre), o: b.o.slice(pre), h: b.h.slice(pre), l: b.l.slice(pre), c: b.c.slice(pre), v: b.v.slice(pre) }, sma, P, Z), warm = B.runStrategy(b, sma, P, { ...Z, startIdx: pre });
  check('앞쪽 봉이 없으면 봉 59 신호 → 봉 60 체결이 가장 빠름, 있으면 봉 1 부터', cold.trades[0].entryIdx >= 60 && warm.trades[0].entryIdx < pre + 60 && warm.trades[0].entryIdx > pre, `${cold.trades[0].entryIdx} ${warm.trades[0].entryIdx - pre}`);
  check('곡선은 보이는 기간만', warm.equity.length === n - pre && warm.t[0] === b.t[pre] && warm.equity[0] === 1);
  near('비교 기준은 앞쪽 봉과 상관없음', warm.benchStats.totalReturn, cold.benchStats.totalReturn, 1e-12);
  const lb = B.leaderboard(b, ST.STRATEGIES, { ...Z, startIdx: pre }), row = (id) => lb.find((x) => x.id === id), cut = pre + Math.floor((n - pre) * 0.7), o = { ...Z, startIdx: pre };
  near('순위표: 앞 구간은 보이는 기간의 70%', row('momentum').first.totalReturn, B.runStrategy(b, ST.strategyById('momentum'), { n: 126 }, { ...o, endIdx: cut }).stats.totalReturn, 1e-12);
  near('순위표: 뒤 30% 의 사서 보유 = 봉 cut+2 시가에 사서 끝까지', row('momentum').benchLast.totalReturn, b.c[n - 1] / b.o[cut + 2] - 1, 1e-12);
  const wf = B.walkForward(b, sma, { fast: [5, 10], slow: [20, 40] }, o, { train: 200, test: 50 }); eq('워크포워드: 보이는 첫 봉부터', [wf.folds[0].trainFrom, wf.folds[0].testFrom, wf.folds[wf.folds.length - 1].testTo], [pre, pre + 200, n - 1]);
  // 순위표의 사서 보유는 손절을 켜도 비교 기준과 같다
  const stop = B.leaderboard(b, ST.STRATEGIES, { feeBps: 5, slipBps: 5, stopLossPct: 2, takeProfitPct: 3, trailingPct: 2, maxHoldBars: 5 }), bh = stop.find((x) => x.id === 'buyHold');
  check('순위표의 사서 보유: 손절 설정과 상관없이 거래 1번, 비교 기준과 같음(전체·앞·뒤)', bh.full.trades === 1 && [['full', 'bench'], ['first', 'benchFirst'], ['last', 'benchLast']].every(([x, y]) => Math.abs(bh[x].totalReturn - bh[y].totalReturn) < 1e-12 && Math.abs(bh[x].sharpe - bh[y].sharpe) < 1e-9), JSON.stringify([bh.full.trades, bh.full.totalReturn, bh.bench.totalReturn]));
  check('다른 전략에는 손절이 그대로 걸림', stop.find((x) => x.id === 'momentum').full.trades > lb.find((x) => x.id === 'momentum').full.trades);
}
// 앞쪽 봉 붙이기(withPre): 봉 열 개짜리 긴 자료에서 뒤 네 개가 고른 기간
{ const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i)), mk = (from, n, k = 1) => ({ t: seq(n, (i) => T0 + (from + i) * D), tRaw: seq(n, (i) => T0 + (from + i) * D + 3600), o: seq(n, (i) => from + i + 1), h: seq(n, (i) => from + i + 2), l: seq(n, (i) => from + i), c: seq(n, (i) => from + i + 1.5), v: seq(n, () => 7), adj: seq(n, (i) => (from + i + 1.5) * 0.9 * k), currency: 'USD', name: from ? '고른 기간' : '긴 자료' });
  const raw = mk(6, 4), w = withPre(mk(0, 10), raw);
  eq('앞 6봉이 붙고 나머지 값은 고른 기간 것', [w.off, w.bars.name, w.bars.t.length, w.bars.tRaw[0], w.bars.c.slice(5, 7), raw.c.length], [6, '고른 기간', 10, T0 + 3600, [6.5, 7.5], 4]);
  eq('수정주가도 같이 붙음', B.adjustBars(w.bars).c.map((x) => +x.toFixed(6)), seq(10, (i) => +((i + 1.5) * 0.9).toFixed(6)));
  check('배당 조정이 서로 다르면 붙이지 않음', withPre(mk(0, 10, 0.98), raw) === null);
  check('긴 자료에 수정주가가 없으면 붙이지 않음, 앞쪽 봉이 없거나 자료가 없어도 null', withPre({ ...mk(0, 10), adj: null }, raw) === null && withPre(raw, raw) === null && withPre(null, raw) === null);
  check('제공처의 끝자리 차이(100만분의 몇)는 같은 조정으로 봄, 작은 배당(0.02%)은 다른 조정', withPre(mk(0, 10, 1 + 4e-6), raw) !== null && withPre(mk(0, 10, 1 - 2e-4), raw) === null);
  const far = withPre(mk(0, 2000), mk(1900, 100)); eq('붙이는 봉은 1,500개까지', [far.off, far.bars.t[0], far.bars.t.length], [1500, T0 + 400 * D, 1600]); }
// 신호가 처음 나올 수 있는 봉: 무작위 봉 여러 벌에서 실제로 나온 가장 이른 진입·공매도 신호와 같아야 한다
{ const alt = { smaCross: { fast: 3, slow: 9 }, emaCross: { fast: 3, slow: 9 }, emaPullback: { n: 5, slow: 12, look: 3 }, rsiReversion: { n: 6, buy: 48, sell: 60 }, rsi2: { trend: 15, buy: 30, exitMa: 5 }, macdCross: { fast: 3, slow: 10, signal: 4 }, bbReversion: { n: 8, k: 1 }, bbBreakout: { n: 8, k: 1 }, donchian: { entryN: 7, exitN: 4 }, momentum: { n: 11 }, supertrend: { n: 6, m: 2 }, ichimoku: { conv: 4, base: 7, span: 14 }, volBreakout: { k: 0.3, maFilter: 9 }, buyHold: {} };
  const seen = Object.fromEntries(Object.keys(alt).map((k) => [k, Infinity])), R = rng(4242);
  for (let k = 0; k < 100; k++) { let p = 100; const rows = Array.from({ length: 60 }, () => { const O = p * (1 + (R() - 0.5) * 0.01), C = O * (1 + (R() - 0.5) * 0.05); p = C; return [O, Math.max(O, C) * 1.01, Math.min(O, C) * 0.99, C]; }), b = bars(rows);
    for (const id of Object.keys(alt)) { const s = ST.strategyById(id); let i;
      if (s.custom) { const r = s.custom(b, alt[id], {}); i = r.trades.length ? r.trades[0].entryIdx : -1; } else { const g = s.signals(b, alt[id]); i = g.entry.findIndex((x, j) => x || (g.short && g.short[j])); }
      if (i >= 0 && i < seen[id]) seen[id] = i; } }
  for (const id of Object.keys(alt)) eq(`신호가 처음 나올 수 있는 봉: ${id}`, B.readyIndex(ST.strategyById(id), alt[id]), seen[id]);
  check('모든 전략에 값이 있고, 직접 쓴 수식은 모름(null)', ST.STRATEGIES.every((s) => Number.isInteger(B.readyIndex(s, s.defaults))) && B.readyIndex(ST.formulaStrategy('close > sma(20)', '0'), {}) === null); }

// 지표가 준비되지 않아 사고팔 수 없던 봉: 사서 보유가 사는 봉부터 그 전략이 가장 빨리 살 수 있는 봉까지의 거리와 같아야 한다
{ const R = rng(77), cases = [['volBreakout', { k: 0.3, maFilter: 20 }, 0], ['volBreakout', { k: 0.3, maFilter: 20 }, 9], ['volBreakout', { k: 0.3, maFilter: 20 }, 30], ['volBreakout', { k: 0.3, maFilter: 0 }, 0], ['smaCross', { fast: 3, slow: 20 }, 0], ['smaCross', { fast: 3, slow: 20 }, 9], ['smaCross', { fast: 3, slow: 20 }, 30]], gap = cases.map(() => Infinity);
  for (let k = 0; k < 300; k++) { let p = 100; const b = bars(Array.from({ length: 60 }, () => { const O = p * (1 + (R() - 0.5) * 0.01), C = O * (1 + (R() - 0.5) * 0.05); p = C; return [O, Math.max(O, C) * 1.01, Math.min(O, C) * 0.99, C]; }));
    cases.forEach(([id, p2, off], j) => { const r = B.runStrategy(b, ST.strategyById(id), p2, { ...Z, startIdx: off }); if (!r.trades.length) return;
      const hold = id === 'volBreakout' ? r.startIdx : r.startIdx + 1; gap[j] = Math.min(gap[j], r.trades[0].entryIdx - hold); }); }
  eq('사고팔 수 없던 봉 수: 실제로 나온 가장 이른 거래와 같음', cases.map(([id, p2, off]) => B.deadSpan(ST.strategyById(id), p2, off).n), gap);
  eq('손으로: 평균 20봉짜리 변동성 돌파, 앞쪽 봉 0·9·30개', [0, 9, 30].map((off) => B.deadSpan(ST.strategyById('volBreakout'), { maFilter: 20 }, off)), [{ from: 1, n: 19 }, { from: 9, n: 11 }, { from: 30, n: 0 }]);
  check('직접 쓴 수식은 알 수 없음(null)', B.deadSpan(ST.formulaStrategy('close > 1', '0'), {}, 0) === null); }

// 체결이 봉의 어디에서 났는지: 다음 봉 시가, 신호 봉 종가, 봉 안(손절·익절), 갭이면 시가, 보유 기간이 차면 종가
{ const at = (r) => r.trades.map((x) => `${x.entryAt}>${x.exitAt}`).join(), flat = [100, 101, 99, 100];
  eq('체결 자리: 신호', [at(run([flat, flat, flat], { entry: on(4, 0), exit: on(4, 1) })), at(run([flat, flat, flat], { entry: on(4, 0), exit: on(4, 1) }, { execution: 'close' }))], ['open>open', 'close>close']);
  eq('체결 자리: 익절, 손절 갭, 보유 기간, 기간 끝', [at(run([[100, 111, 99, 108], flat], L, { takeProfitPct: 10 })), at(run([[100, 105, 98, 104], [90, 92, 88, 91]], L, { stopLossPct: 5 })), at(run([flat, flat, flat], L, { maxHoldBars: 1 })), at(run([flat, flat], L))], ['open>inside', 'open>open', 'open>close', 'open>close']);
  eq('체결 자리: 변동성 돌파는 목표가에 사서 종가에', at(B.runStrategy(bars([first, [100, 105, 99, 104], flat]), ST.strategyById('volBreakout'), { k: 0.5, maFilter: 0 }, Z)), 'inside>close'); }
// 순위표의 '뒤에서도 이어짐'
{ const st = (sharpe, per = sharpe / 16, n = 200, trades = 10, o = {}) => ({ sharpe, n, trades, perBar: { sharpe: per }, ...o }), v = (first, last, full = st(1), id = 'x') => B.keptVerdict({ id, full, first, last });
  eq('이어짐의 네 갈래', [v(st(1), st(0.5)), v(st(1), st(0.49)), v(st(-1), st(2)), v(st(1), st(0.8, 0.05, 200, 2)), v(st(1), st(0.8, 0.05, 200, 1), st(1), 'buyHold')], ['kept', 'no', 'no', 'few', 'kept']);
  eq('뒤 구간의 수익률이 20개에 못 미치거나 거래가 없으면 판단하지 않음', [v(st(1), st(NaN, 0.3, 17)), v(st(1), st(NaN, NaN, 200, 0)), v(st(NaN, NaN, 200, 0), st(1)), v(st(1), null)], ['unsure', 'unsure', 'unsure', 'unsure']);
  eq('한쪽만 연환산되면 둘 다 봉 하나 기준으로(연환산 2.4 와 봉 하나 0.1 을 섞으면 약해진 것으로 잘못 나온다)', v(st(2.4, 0.15), st(NaN, 0.1, 100)), 'kept');
  eq('전체도 연환산할 수 없는 분봉 하루는 전처럼 봉 하나 기준으로', [v(st(NaN, 0.1, 15), st(NaN, 0.06, 9), st(NaN, 0.1)), v(st(NaN, 0.1, 15), st(NaN, 0.04, 9), st(NaN, 0.1))], ['kept', 'no']);
  eq('자금이 없어진 구간이 있으면 이어진 것이 아님', v(st(1), st(1, 0.1, 100, 5, { ruined: true })), 'no');
  // 월봉 61봉: 뒤 구간이 18봉이라 샤프가 없다. 어느 전략도 이어졌다거나 이어지지 않았다고 적지 않는다
  const R = rng(5), c = [100]; for (let i = 1; i < 61; i++) c.push(c[i - 1] * (1 + (R() - 0.45) * 0.1));
  const mb = { t: c.map((_, i) => Date.UTC(2021, i, 1) / 1000), o: c, h: c.map((x) => x * 1.02), l: c.map((x) => x * 0.98), c, v: c.map(() => 1), gmtoffset: 0 }, lb = B.leaderboard(mb, ST.STRATEGIES.filter((s) => ST.fitsInterval(s, '1mo')), Z);
  check('월봉 5년: 모두 판단하지 않음', lb.length === 13 && lb.every((r) => B.keptVerdict(r) === 'unsure'), lb.map((r) => B.keptVerdict(r)).join()); }

// ---------------------------------------------------------------- 10. 저장해 둔 설정(lib/btsettings.js)
{ const DEF = { strat: 'emaPullback', params: {}, ranges: {}, multi: {}, capitals: {}, taxes: {}, fee: 0.05, capital: null }, RG = ['1y', '2y', '5y', '10y', 'max'];
  eq('처음 고르는 기간', [firstRange('1d', RG), firstRange('1wk', RG), firstRange('1mo', RG), firstRange('60m', ['1mo', '6mo', '2y']), firstRange('1d', ['1y'])], ['5y', '10y', 'max', '2y', '1y']);
  // 예전 모양: 세금과 자금이 하나씩
  const old = { fee: 0.1, tax: 0.2, capital: 2e7, ranges: { '1mo': '5y', '1d': '2y' }, params: { rsi2: { buy: 5 } } }, st = readSettings(old, DEF);
  eq('예전 세금은 한국 것으로, 다른 시장은 0', [taxOf(st, 'KR'), taxOf(st, 'US'), taxOf(st, 'CRYPTO')], [0.2, 0, 0]);
  eq('예전 자금은 통화를 몰라 그대로 남기고 어느 통화에도 쓰지 않음', [st.capital, capitalOf(st, 'KRW'), capitalOf(st, 'USD')], [2e7, null, null]);
  eq('월봉의 예전 기본값(5년)은 한 번만 지우고 다른 설정은 그대로', [st.ranges, st.params, st.fee, st.strat], [{ '1d': '2y' }, { rsi2: { buy: 5 } }, 0.1, 'emaPullback']);
  eq('새로 고른 5년은 남음, 이미 나눠 둔 세금은 덮지 않음', [readSettings({ v: 2, ranges: { '1mo': '5y' } }, DEF).ranges, readSettings({ tax: 0.2, taxes: { KR: 0.15 } }, DEF).taxes], [{ '1mo': '5y' }, { KR: 0.15 }]);
  eq('읽을 수 없는 모양이면 기본값', [null, 3, [], { params: 5, taxes: 'x' }].map((x) => { const s = readSettings(x, DEF); return [s.strat, s.params, s.taxes]; }), [0, 0, 0, 0].map(() => ['emaPullback', {}, {}]));
  check('쓸 수 없는 값은 세금 0, 자금 없음', taxOf({ taxes: { KR: -1 } }, 'KR') === 0 && taxOf({ taxes: { KR: 'a' } }, 'KR') === 0 && capitalOf({ capitals: { KRW: 0 } }, 'KRW') === null);
  // 창 두 개가 같은 저장 값에서 시작해 번갈아 바꾼다
  let disk = { fee: 0.1, strat: 'rsi2', params: { rsi2: { buy: 5 }, smaCross: { fast: 10 } }, ranges: { '1d': '2y' } };
  const win = () => { const s = readSettings(disk, DEF); let base = JSON.parse(JSON.stringify(s)); return { s, save() { disk = mergeSettings(disk, base, s); base = JSON.parse(JSON.stringify(s)); } }; }, A = win(), C = win();
  A.s.stop = 7; A.s.params.emaCross = { fast: 5 }; A.s.taxes.KR = 0.15; A.save();
  C.s.take = 15; C.s.capitals.USD = 5000; delete C.s.params.rsi2; C.s.ranges['1wk'] = '10y'; C.save();
  A.s.trail = 3; A.save();
  eq('두 창에서 바꾼 것이 모두 남고, 한 창에서 되돌린 기본값도 남음', [disk.stop, disk.take, disk.trail, disk.fee, disk.params, disk.ranges, disk.taxes, disk.capitals], [7, 15, 3, 0.1, { smaCross: { fast: 10 }, emaCross: { fast: 5 } }, { '1d': '2y', '1wk': '10y' }, { KR: 0.15 }, { USD: 5000 }]);
  check('화면에 열어 둔 값은 다른 창 때문에 바뀌지 않음', A.s.take === undefined && A.s.params.rsi2.buy === 5);
  const m = mergeSettings(old, readSettings(old, DEF), { ...readSettings(old, DEF), capital: null, capitals: { KRW: 2e7 } });
  eq('저장할 때 예전 모양도 옮겨 적음', [m.tax, m.taxes, m.capital, m.capitals, m.v, 'tax' in m], [undefined, { KR: 0.2 }, null, { KRW: 2e7 }, 2, false]); }

// ---------------------------------------------------------------- 10-1. 지금 든 쪽에 맞는 조건(화면의 '지금 값 기준' 글)
{ const sg = { entry: [false], exit: [true], short: [true], cover: [false] }, say = (pos, sh, s = sg) => B.sideConditions(s, pos, sh).map((x) => `${x.label} ${x.on[0] ? '참' : '거짓'}`);
  eq('공매도 중: 되사기와 매수 진입을 본다(매수 청산이 참이어도 닫지 않음)', say(-1, true), ['공매도 청산(되사기) 거짓', '매수 진입 거짓']);
  eq('매수 중·현금', [say(1, true), say(0, true)], [['매수 청산 참', '공매도 진입 참'], ['매수 진입 거짓', '공매도 진입 참']]);
  eq('공매도를 켜지 않았거나 그 전략에 공매도가 없으면 진입·청산', [say(1, false), say(0, true, { entry: [true], exit: [false] })], [['진입 거짓', '청산 참'], ['진입 참', '청산 거짓']]);
  eq('되사기 조건이 따로 없으면 매수 진입만', say(-1, true, { entry: [true], exit: [false], short: [false] }), ['매수 진입 참']);
  // 엔진과 대조: 봉 k 까지 돌렸을 때 든 쪽에서 '움직일 조건'이 참인 것과, 봉 k+1 까지 돌리면 그 시가에 거래가 생기는 것이 늘 같아야 한다
  const R = rng(31), some = (q, n) => Array.from({ length: n }, () => R() < q); let bad = 0, moved = 0, seen = {};
  for (let g = 0; g < 60; g++) { const n = 40, rows = Array.from({ length: n }, () => [100, 101, 99, 100 + R()]), s = { entry: some(0.2, n), exit: some(0.2, n), short: some(0.2, n), cover: some(0.2, n) }, sh = g % 3 > 0, b = bars(rows);
    for (let k = 2; k < n - 1; k++) { const a = B.runBacktest(b, s, { ...Z, allowShort: sh, endIdx: k }), z = B.runBacktest(b, s, { ...Z, allowShort: sh, endIdx: k + 1 }), pos = a.position[k];
      const will = B.sideConditions(s, pos, sh).some((x) => x.acts && x.on[k]), did = z.trades.some((t) => t.entryIdx === k + 1 || (!t.open && t.exitIdx === k + 1)); seen[`${pos}${sh}`] = 1; if (did) moved++; if (will !== did) bad++; } }
  check('움직일 조건이 엔진의 다음 봉 체결과 같음', bad === 0 && moved > 300 && Object.keys(seen).length === 5, `${bad} ${moved} ${JSON.stringify(seen)}`); }

// ---------------------------------------------------------------- 11. 주봉·월봉에서 끝난 마지막 봉
{ const U = (m, d, h = 0) => Date.UTC(2026, m - 1, d, h) / 1000, wk = { t: [U(11, 23), U(11, 30), U(12, 7)], gmtoffset: 0 }, ci = B.closedPeriodIndex;   // 12-07 은 월요일
  eq('주봉: 수요일에는 이번 주가 안 끝남, 토요일이면 끝남', [ci(wk, '1wk', U(12, 9)), ci(wk, '1wk', U(12, 11, 23)), ci(wk, '1wk', U(12, 12))], [1, 1, 2]);
  eq('주봉(가상자산): 토요일에도 안 끝남, 다음 월요일이면 끝남', [ci(wk, '1wk', U(12, 12), true), ci(wk, '1wk', U(12, 14), true)], [1, 2]);
  eq('주봉: 같은 주의 "지금 값" 줄이 하나 더 와도 둘 다 뺌', ci({ t: [...wk.t, U(12, 9, 16)], gmtoffset: 0 }, '1wk', U(12, 9, 17)), 1);
  const mo = { t: [U(10, 1), U(11, 1), U(12, 1)], gmtoffset: 0 }; eq('월봉: 달이 끝나야 끝남', [ci(mo, '1mo', U(12, 31, 23)), ci(mo, '1mo', Date.UTC(2027, 0, 1) / 1000)], [1, 2]);
  // 현지 시각 기준: 한국(+9)은 세계시 12-11 15:00 이 토요일 0시
  eq('주봉: 현지 시각으로 셈', [ci({ t: wk.t.map((x) => x - 32400), gmtoffset: 32400 }, '1wk', U(12, 11, 14)), ci({ t: wk.t.map((x) => x - 32400), gmtoffset: 32400 }, '1wk', U(12, 11, 15))], [1, 2]);
  eq('빈 자료', ci({ t: [], gmtoffset: 0 }, '1wk', U(12, 9)), -1); }

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
