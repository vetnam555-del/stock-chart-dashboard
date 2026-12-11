// 한눈에의 5년 기본 전략 및 보지 않은 구간 수익이, 같은 일봉으로 상세 ①·③을 실행한 결과와 일치해야 한다.
import { overviewBt, overviewWalk } from '../web/js/lib/overviewbt.js';
import { prepareBars } from '../web/js/lib/multibt.js';
import { runStrategy, walkForward } from '../web/js/lib/backtest.js';
import { strategyById } from '../web/js/lib/strategies.js';
const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0;
const ok = (name, v) => { if (v) pass++; else { fail++; out('실패: ' + name); } };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b));
const D = 86400, T0 = Date.UTC(2020, 0, 1) / 1000, symbol = 'BTC-USD';
function fixture(n, flat = false) {
  const t = Array.from({ length: n }, (_, i) => T0 + i * D), c = t.map((_, i) => flat ? 100 : 90 + i * .055 + 12 * Math.sin(i / 18) + 5 * Math.cos(i / 9));
  const o = c.map((x, i) => flat ? x : x * (i % 3 === 0 ? 1.003 : .993));
  return { symbol, interval: '1d', gmtoffset: 0, currency: 'USD', t, o, c, l: c.map((x, i) => Math.min(x, o[i]) * .97), h: c.map((x, i) => Math.max(x, o[i]) * 1.025), v: t.map(() => 100), adj: c.map((x, i) => x * (i < 420 ? .98 : 1)) };
}
const crop = (x, i, j) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Array.isArray(v) ? v.slice(i, j) : v]));
const wide = fixture(1122), raw = crop(wide, 250), nowSec = raw.t[raw.c.length - 1] + 1234;
const p = overviewBt(raw, wide, symbol, nowSec), st = strategyById('emaPullback');
const b = prepareBars(raw, wide, { symbol, interval: '1d', adjusted: true, nowSec }), spec = { startIdx: b.off, endIdx: b.endIdx, openIdx: b.endIdx > b.closed ? b.endIdx : undefined, feeBps: 5, slipBps: 5, taxBps: 0, execution: 'nextOpen' };
const full = runStrategy(b.bars, st, st.defaults, spec), w = walkForward(b.bars, st, st.grid, spec, { train: 504, test: 126, metric: 'sharpe', minTrades: 2 }), actual = await overviewWalk(p);
eq('예열·미완료 봉 및 다음 시가 비용 처리', p.opts, { feeBps: 5, slipBps: 5, taxBps: 0, execution: 'nextOpen', startIdx: 250, endIdx: 1121, openIdx: 1121 });
eq('전체 기간 전략과 보유', [p.full.stats.totalReturn, p.full.benchStats.totalReturn], [full.stats.totalReturn, full.benchStats.totalReturn]);
eq('시험 기간 전략과 같은 기간 단순 보유', [actual.strategyReturn, actual.holdReturn], [w.stats.totalReturn, w.benchStats.totalReturn]);
eq('수익 구간과 거래 표본', [actual.wins, actual.folds, actual.trades], [w.folds.filter(f => f.testReturn > 0).length, w.folds.length, w.folds.reduce((n, f) => n + f.trades, 0)]);
eq('예열·학습 기간을 제외한 시험 기간 표시', [actual.trainBars, actual.from, actual.to], [504, raw.t[504], raw.t[raw.t.length - 1]]);
ok('시험 및 전체 보유 구간이 명확히 다름', actual.holdReturn !== p.full.benchStats.totalReturn && actual.trades > 0);
const short = overviewBt(crop(wide, 250, 774), wide, symbol, nowSec);
eq('예열까지는 525봉이 넘어도 표시 기간 524봉이면 시험하지 않음', await overviewWalk(short), null);
const young = overviewBt(crop(wide, 250, 775), null, symbol, nowSec), yw = await overviewWalk(young);
eq('예열을 못 받아도 525번째 봉에서 첫 21봉 시험 구간을 얻음', [yw.folds, yw.from, yw.to], [1, wide.t[754], wide.t[774]]);
const flat = await overviewWalk(overviewBt(fixture(700, true), null, symbol, nowSec));
eq('거래 0회는 누락이 아닌 시험 결과로 구분', [flat.strategyReturn, flat.wins, flat.folds, flat.trades], [0, 0, 2, 0]);
ok('매수할 때 드는 비용은 0회 전략과 달리 단순 보유에 반영', flat.holdReturn < 0);
ok('빈 시세나 한 봉뿐이면 가짜 성과를 내지 않음', !!overviewBt(fixture(0), null, symbol, nowSec).error && !!overviewBt(fixture(1), null, symbol, nowSec).error);
ok('신뢰하기 어려운 시세는 상세와 같이 제외', !!overviewBt({ ...raw, rounded: true }, null, symbol, nowSec).error);
let stopped = false; try { await overviewWalk(p, () => true); } catch (e) { stopped = e.stopped; } ok('떠난 화면의 순차 계산을 중단', stopped);
out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`); if (fail) throw new Error(`실패 ${fail}건`);
