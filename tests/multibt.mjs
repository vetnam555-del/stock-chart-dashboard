// 여러 종목으로 시험(lib/multibt.js)과 나눠서 하는 계산(lib/backtest.js 의 …Steps, runSteps, cacheSignals) 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/multibt.mjs
// 기대값은 손으로 적은 작은 예제이거나, 이 파일 안에서 종목마다 따로 돌려 다시 모은 값이다.
import * as B from '../web/js/lib/backtest.js';
import * as M from '../web/js/lib/multibt.js';
import * as ST from '../web/js/lib/strategies.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (name, a, b, tol = 1e-9) => check(name, a === b || Math.abs(a - b) <= tol, `받음 ${a} 기대 ${b}`);
const eq = (name, a, b) => { const x = JSON.stringify(a), y = JSON.stringify(b); check(name, x === y, `받음 ${x} 기대 ${y}`); };
const T0 = 1388620800, D = 86400;   // 2014-01-02 00:00 UTC
const rng = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
// from: 시작 날(T0 에서 며칠 뒤). 주말을 넣지 않은 연속 날짜라 봉 수와 날 수가 같다
function walk(seed, n, from = 0, drift = 0.0005, gmtoffset = 0) {
  const R = rng(seed), b = { t: [], o: [], h: [], l: [], c: [], v: [], gmtoffset }; let p = 100;
  for (let i = 0; i < n; i++) { const o = p * (1 + (R() - 0.5) * 0.01), c = o * (1 + drift + (R() - 0.5) * 0.03); b.t.push(T0 + (from + i) * D); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) * (1 + R() * 0.004)); b.l.push(Math.min(o, c) * (1 - R() * 0.004)); b.v.push(1000); p = c; }
  return b;
}
const item = (symbol, bars, more = {}) => ({ symbol, name: symbol, bars, off: 0, endIdx: bars.t.length - 1, ...more });
const O = { feeBps: 5, slipBps: 5, taxBps: 20, stopLossPct: 8, allowShort: true };

// ---------------------------------------------------------------- 1. 한 종목만 넣으면 순위표와 같다
{ const b = walk(11, 1500), off = 300, end = 1498, r = M.crossLeaderboard([item('A', b, { off, endIdx: end })], ST.STRATEGIES, O), lb = B.leaderboard(b, ST.STRATEGIES, { ...O, startIdx: off, endIdx: end });
  eq('종목 하나의 값은 순위표와 같음(모든 전략의 전체·앞·뒤·비교 기준)', lb.map((x) => r.symbols[0].rows[x.id]), lb);
  const bh = lb.find((x) => x.id === 'buyHold'), list = lb.filter((x) => x.id !== 'buyHold');
  for (const x of list) { const a = r.rows.find((y) => y.id === x.id), won = x.full.sharpe > bh.bench.sharpe, won2 = won && x.last.sharpe > bh.benchLast.sharpe;
    check(`${x.id}: 모은 값 = 그 종목의 값`, a.n === 1 && Math.abs(a.sharpe - x.full.sharpe) < 1e-12 && a.trades === x.full.trades && Math.abs(a.winRate - x.full.tradeWinRate) < 1e-12 && Math.abs(a.expectancy - x.full.expectancy) < 1e-12 && a.beat === (won ? 1 : 0) && a.beatLast + a.few === (won2 ? 1 : 0), JSON.stringify(a)); }
  // 종목마다 다른 매도 세금: 그 종목만 따로 돌린 값과 같고 다른 종목에는 영향이 없다
  { const t2 = M.crossLeaderboard([item('A', b, { off, endIdx: end, opts: { taxBps: 0 } }), item('B', b, { off, endIdx: end })], ST.STRATEGIES, O), g = (k, o) => [t2.symbols[k].rows.smaCross.full.totalReturn, B.leaderboard(b, ST.STRATEGIES, { ...O, ...o, startIdx: off, endIdx: end }).find((x) => x.id === 'smaCross').full.totalReturn];
    eq('종목마다의 세금', [g(0, { taxBps: 0 }), g(1, {})].map(([x, y]) => x === y), [true, true]); check('세금이 있는 쪽이 낮다', g(0, {})[0] > g(1, {})[0]); }
  eq('해 본 조합 수는 사서 보유를 뺀 전략 수', r.tried, ST.STRATEGIES.length - 1);
  eq('샤프 중앙값이 큰 순서', r.rows.map((x) => x.sharpe), r.rows.map((x) => x.sharpe).sort((x, y) => y - x));
  eq('나눈 날짜 = 순위표의 앞 구간 끝(300 + floor(1199 × 0.7) = 1139번 봉)', [r.cut.symbol, r.cut.day], ['A', Math.floor(b.t[1139] / D)]);
  eq('기간과 봉 수', [r.symbols[0].from, r.symbols[0].to, r.symbols[0].n, r.symbols[0].front, r.symbols[0].back, r.symbols[0].dead], [b.t[300], b.t[1498], 1199, 840, 359, 0]); }

// ---------------------------------------------------------------- 2. 여러 종목: 같은 날짜에서 나누고, 짧은 종목은 모을 때 뺀다
{ const A = walk(1, 2000), C = walk(2, 1200, 800, 0.001, 32400), S = walk(3, 700, 1300), L = walk(5, 1450, 0, -0.0002), list = [item('C', C), item('A', A), item('S', S), item('L', L)], keep = JSON.stringify(list.map((x) => x.bars.c.slice(0, 5)));
  // A: 0~1999일, 나눔 1400일. C: 800일에 시작 → 600번 봉. S: 1300일에 시작 → 앞 101봉뿐. L: 1449일에 끝남 → 뒤 49봉뿐
  const r = M.crossLeaderboard(list, ST.STRATEGIES, O), by = (s) => r.symbols.find((x) => x.symbol === s);
  eq('나눔은 가장 일찍 시작하고 봉이 많은 종목에서', [r.cut.symbol, r.cut.day - T0 / D], ['A', 1400]);
  eq('앞·뒤 봉 수', ['A', 'C', 'S', 'L'].map((s) => [by(s).front, by(s).back, by(s).use]), [[1401, 599, true], [601, 599, true], [101, 599, false], [1401, 49, false]]);
  eq('뺀 까닭', [by('S').why, by('L').why, r.used], ['앞 구간이 101봉뿐', '뒤 구간이 49봉뿐', 2]);
  // 따로 다시 모으기: 종목마다 엔진을 직접 불러 전체·뒤 구간을 구하고 손으로 센다
  for (const id of ['smaCross', 'rsiReversion', 'supertrend']) {
    const s = ST.strategyById(id), one = [[A, 1400], [C, 600]].map(([b, cut]) => { const f = B.runStrategy(b, s, s.defaults, O), l = B.runStrategy(b, s, s.defaults, { ...O, startIdx: cut + 1 }); return { f, l }; }), row = r.rows.find((x) => x.id === id);
    const rets = one.flatMap((x) => x.f.trades.map((t) => t.ret));
    near(`${id}: 두 종목의 중앙값은 평균`, row.sharpe, (one[0].f.stats.sharpe + one[1].f.stats.sharpe) / 2); near(`${id}: 뒤 구간도`, row.sharpeLast, (one[0].l.stats.sharpe + one[1].l.stats.sharpe) / 2);
    eq(`${id}: 이긴 종목 수`, row.beat, one.filter((x) => x.f.stats.sharpe > x.f.benchStats.sharpe).length);
    eq(`${id}: 뒤에서도 이긴 종목 수(거래가 적어 세지 않은 것 포함)`, row.beatLast + row.few, one.filter((x) => x.f.stats.sharpe > x.f.benchStats.sharpe && x.l.stats.sharpe > x.l.benchStats.sharpe).length);
    eq(`${id}: 거래 수`, row.trades, rets.length); near(`${id}: 승률은 모든 거래에서`, row.winRate, rets.filter((x) => x > 0).length / rets.length); near(`${id}: 기대값은 모든 거래의 평균`, row.expectancy, rets.reduce((a, b) => a + b, 0) / rets.length); }
  eq('받은 봉은 건드리지 않음', JSON.stringify(list.map((x) => x.bars.c.slice(0, 5))), keep);
  eq('짧은 종목도 자기 값은 있음', [Number.isFinite(by('S').rows.smaCross.full.sharpe), r.tried], [true, 4 * (ST.STRATEGIES.length - 1)]); }
// 나눈 날짜보다 늦게 상장했거나 먼저 끝난 종목: 한쪽이 비어도 다른 값은 나온다
{ const r = M.crossLeaderboard([item('A', walk(1, 2000)), item('새', walk(4, 200, 1800)), item('옛', walk(6, 900))], ST.STRATEGIES, O), [a, b, c] = r.symbols;
  eq('앞이 비거나 뒤가 빈 종목', [a.use, b.front, b.back, b.use, c.front, c.back, c.use], [true, 0, 200, false, 900, 0, false]);
  eq('오류 없이 없는 구간만 비움', [b.rows.smaCross.error, b.rows.smaCross.first, !!b.rows.smaCross.full, !!b.rows.smaCross.last, c.rows.smaCross.error, !!c.rows.smaCross.first, c.rows.smaCross.last, c.rows.volBreakout.last], [undefined, null, true, true, undefined, true, null, null]);
  check('아직 오지 않은 지표 준비 봉 수', b.dead === 199 && a.dead === 199, `${b.dead} ${a.dead}`);   // rsi2 의 200봉 평균이 가장 길다
  eq('종목이 없으면 빈 결과', (({ cut, used, rows, tried }) => [cut, used, rows, tried])(M.crossLeaderboard([], ST.STRATEGIES, O)), [null, 0, [], 0]); }
// 같은 날짜라도 시차가 다르면 현지 날짜로 나눈다: 한국 봉은 세계시로 전날 15시(현지 0시)
{ const k = walk(9, 10, 0, 0, 32400); k.t = k.t.map((x) => x - 32400); const x = item('K', k); eq('현지 날짜로 자른다', [M.cutIndex(x, T0 / D + 4), M.cutIndex(x, T0 / D - 1), M.cutIndex(x, T0 / D + 99), M.cutIndex({ ...x, off: 6 }, T0 / D + 4)], [4, -1, 9, 5]); }

// ---------------------------------------------------------------- 3. 모으기: 손으로 적은 통계로
{ const st = (sharpe, trades = 10, wr = 0.5, ex = 0.01, more = {}) => ({ sharpe, trades, tradeWinRate: wr, expectancy: ex, ...more }), S = [{ id: 'x', name: '가' }, { id: 'buyHold', name: '사서 보유' }];
  const sym = (s, full, last, b, bl, use = true) => ({ symbol: s, use, rows: { x: { full, last, bench: st(9), benchLast: st(9) }, buyHold: { full: st(b, 1), last: st(bl, 1), bench: st(b), benchLast: st(bl) } } });
  const r = M.summarizeCross([sym('a', st(1.0, 10, 0.6, 0.02), st(0.9, 5), 0.5, 0.4), sym('b', st(0.8, 30, 0.4, 0.01), st(0.9, 2), 0.5, 0.4), sym('c', st(0.7, 0, NaN, NaN), st(0.1, 5), 0.5, 0.4), sym('d', st(0.2, 20, 0.5, -0.01), st(2, 9), 0.5, 0.4), sym('e', st(5, 99, 1, 1), st(5, 99), 0, 0, false)], S), x = r.rows.find((q) => q.id === 'x'), h = r.rows.find((q) => q.id === 'buyHold');
  // a: 이기고 뒤에서도. b: 이겼지만 뒤 거래 2번. c: 이겼지만 뒤에서 짐. d: 전체에서 짐(뒤에서 이겨도 세지 않음). e: 뺀 종목
  eq('사서 보유 줄의 기준과 견준다', [x.n, x.beat, x.beatLast, x.few, x.trades, h.beat, h.beatLast], [4, 3, 1, 1, 60, null, null]);
  near('중앙값 (0.7 + 0.8) ÷ 2', x.sharpe, 0.75); near('승률 (6 + 12 + 10) ÷ 60', x.winRate, 28 / 60); near('기대값 (0.2 + 0.3 − 0.2) ÷ 60', x.expectancy, 0.3 / 60);
  const z = M.summarizeCross([sym('a', st(3, 5, 1, 0.1, { ruined: true }), st(1), 0.5, 0.4), sym('b', st(1), st(1), 0.5, 0.4), sym('c', st(2), st(1), 0.5, 0.4), sym('d', st(NaN, 0), st(NaN, 0), 0.5, 0.4)], S).rows.find((q) => q.id === 'x');
  eq('자금이 없어진 종목은 가장 나쁜 값으로, 거래가 없던 종목은 샤프 없음으로', [z.sharpe, z.ruined, z.valued, z.n, z.beat], [1, 1, 3, 4, 2]); }

// ---------------------------------------------------------------- 4. 나눠서 돌려도 한 번에 돌린 것과 같다. 멈추면 버린다
{ const b = walk(21, 1500), s = ST.strategyById('ichimoku'), o = { feeBps: 5, slipBps: 5, stopLossPct: 5 }, w = { train: 300, test: 100 }; let calls = 0, steps = [];
  const spy = { ...s, signals: (x, p) => { calls++; return s.signals(x, p); } };
  // 워크포워드를 신호를 기억하지 않는 옛 방식으로 다시: 구간마다 격자 탐색 → 고른 조합을 다음 구간에
  const direct = []; for (let a = 0; a + 320 < 1500; a += 100) { const g = B.gridSearch(b, s, s.grid, { ...o, startIdx: a, endIdx: a + 299 }, { minTrades: 2, maxCombos: 200 }), best = g.rows.find((r) => r.ok) || g.rows[0]; direct.push([a, JSON.stringify(best.params), B.runStrategy(b, s, best.params, { ...o, startIdx: a + 300, endIdx: Math.min(1499, a + 399) }).stats.trades]); }
  const sync = B.walkForward(b, spy, s.grid, o, w); eq('워크포워드: 구간마다 따로 계산한 것과 같은 선택', sync.folds.map((f) => [f.trainFrom, JSON.stringify(f.params), f.trades]), direct); eq('신호는 조합마다 한 번만', calls, 27);
  const chunk = await B.runSteps(B.walkForwardSteps(b, s, s.grid, o, w), { slice: 0, onStep: (x) => steps.push(x.done / x.total) }); eq('워크포워드: 나눠서 = 한 번에', chunk, sync);
  check('진행은 0보다 크고 1 이하이며 줄지 않음', steps.length === 27 * direct.length && steps.every((x, i) => x > 0 && x <= 1 + 1e-12 && (!i || x >= steps[i - 1])) && Math.abs(steps[steps.length - 1] - 1) < 1e-12, `${steps.length} ${steps[steps.length - 1]}`);
  const c = B.cacheSignals(b, s), other = walk(22, 400); eq('탐색: 기억한 신호로 나눠서 = 한 번에', [await B.runSteps(B.gridSearchSteps(b, c, s.grid, o)), await B.runSteps(B.optimizeWithHoldoutSteps(b, c, s.grid, o))], [B.gridSearch(b, s, s.grid, o), B.optimizeWithHoldout(b, s, s.grid, o)]);
  eq('다른 봉에는 기억한 신호를 쓰지 않음', B.runStrategy(other, c, s.defaults, o), B.runStrategy(other, s, s.defaults, o)); check('두 번 감싸지 않고, 변동성 돌파는 감싸지 않음', B.cacheSignals(b, c) === c && B.cacheSignals(b, ST.strategyById('volBreakout')) === ST.strategyById('volBreakout'));
  eq('순위표: 나눠서 = 한 번에', [...await B.runSteps(B.leaderboardSteps(b, ST.STRATEGIES, o))], [...B.leaderboard(b, ST.STRATEGIES, o)]);
  let seen = 0, err = null; try { await B.runSteps(B.gridSearchSteps(b, s, s.grid, o), { slice: 0, onStep: () => { seen++; }, stopped: () => seen >= 5 }); } catch (e) { err = e; } check('멈추면 그 자리에서 끝남', err && err.stopped === true && seen === 5, `${seen} ${err}`);
  let part = null; try { await B.runSteps(M.crossSteps([item('A', b), item('B', walk(23, 1500)), item('C', walk(24, 1500))], ST.STRATEGIES, o), { slice: 0, onStep: (x) => { part = x; }, stopped: () => part && part.symbols.length === 2 }); } catch (e) { err = e; }
  eq('여러 종목: 멈추면 끝낸 종목까지 모을 수 있음', [part.symbols.length, part.total, part.cut.symbol, M.summarizeCross(part.symbols, ST.STRATEGIES).rows.every((r) => r.n === 2)], [2, 3, 'A', true]);
  let boom = null; try { await B.runSteps(B.gridSearchSteps(b, { ...s, signals: () => { throw new Error('계산 오류'); } }, s.grid, o)); } catch (e) { boom = e; } check('계산 오류는 그대로 전달', boom && boom.message === '계산 오류' && !boom.stopped); }
// 시세를 저장해 둔 값으로 바로 받아도 한 덩어리로 돌지 않는다: 차례를 넘길 때(setTimeout)마다 무거운 조각(시세 받기, 준비)을 하나만 한다.
// 준비(prepareBars)는 받은 봉의 시각(t)을 처음 읽는 때에 한 조각으로 센다
{ let work = 0, most = 0, total = 0; const timer = globalThis.setTimeout, turn = () => { most = Math.max(most, work); work = 0; }; globalThis.setTimeout = (f, ms) => timer(() => { turn(); f(); }, ms); const did = () => { work++; total++; };
  const names = Array.from({ length: 24 }, (_, i) => ({ symbol: `S${i}`, name: `종목${i}` })), one = walk(5, 300), long = walk(5, 300);
  const counted = () => { let fresh = true; const b = { ...one }; Object.defineProperty(b, 't', { enumerable: true, get: () => { if (fresh) { fresh = false; did(); } return one.t; } }); return b; };
  const get = (iv, range, symbol) => { did(); return symbol === 'S3' ? Promise.reject(new Error('없음')) : symbol === 'S4' && range === 'max' ? Promise.reject(new Error('앞쪽 없음')) : Promise.resolve(range === 'max' ? long : counted()); };
  let steps = []; const got = await M.loadItems(names, get, { nowSec: T0 + 4000 * D, onStep: (d) => steps.push(d) }); turn(); globalThis.setTimeout = timer;
  check('시세 24종목(저장해 둔 값): 한 번에 한 조각씩', most === 1 && total === 24 + 24 + 23, `${most} ${total}`);
  eq('순서대로, 못 받은 종목은 오류로, 앞쪽만 못 받으면 표시하고 계산', [got.map((x, i) => x.error || x.symbol === names[i].symbol), got[4].lost, got[5].lost, steps.length], [names.map((x, i) => (i === 3 ? '없음' : true)), true, false, 24]);
  // 멈추기: 시세 요청이 끝나기를 기다리지 않고 바로 끝난다
  const job = B.newJob(); let asked = 0, late = null; const slow = () => { asked++; return new Promise((ok) => { late = () => ok(one); }); }, p = job.wait(M.loadItems(names, slow, { check: job.check })); setTimeout(() => job.stop(true), 0);
  let err = null; try { await p; } catch (e) { err = e; } check('멈추면 요청이 안 끝나도 바로 끝남', err && err.stopped === true && job.off && job.user && asked <= 8, `${err} ${asked}`);
  late(); await new Promise((ok) => setTimeout(ok, 0)); await new Promise((ok) => setTimeout(ok, 0)); check('늦게 온 답으로 새 요청을 하지 않음', asked <= 8, `${asked}`);
  const q = B.newJob(); eq('멈추지 않으면 값을 그대로 전달, 버린 일은 사용자가 멈춘 것이 아님', [await q.wait(Promise.resolve(7)), q.off, (q.stop(), q.off), q.user], [7, false, true, false]); }
// 봉이 두 개에 못 미치는 구간은 오류가 아니라 '계산 못 함'
eq('빈 구간', [B.runBacktest(walk(1, 50), { entry: [] }, { startIdx: 30, endIdx: 10 }), B.runBacktest(walk(1, 50), { entry: [] }, { startIdx: 49 })], [null, null]);

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f.slice(0, 600)}`);
if (fail) throw new Error(`실패 ${fail}건`);
