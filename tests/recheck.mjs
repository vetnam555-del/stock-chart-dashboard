// 다 만든 뒤의 되짚기(2026-12-10)에서 찾아 고친 것의 검산. 기대값은 손으로 구했다. 실행: jsc -m tests/recheck.mjs
import * as A from '../web/js/lib/analysis.js';
import * as AL from '../web/js/lib/alerts.js';
import * as B from '../web/js/lib/backtest.js';
import * as P from '../web/js/lib/paper.js';
import * as ST from '../web/js/lib/strategies.js';
import * as V from '../web/js/lib/valuation.js';
import { taxOf, taxFree } from '../web/js/lib/btsettings.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n').slice(0, 3).join(' < ') : ''}`); } };
const D = 86400, MON = Date.UTC(2026, 8, 7) / 1000;   // 2026-09-07 월요일
const mk = (rows, extra = {}) => ({ t: rows.map((r) => r[0]), o: rows.map((r) => r[1]), h: rows.map((r) => r[2]), l: rows.map((r) => r[3]), c: rows.map((r) => r[4]), v: rows.map(() => 1000), gmtoffset: 0, ...extra });
const FREE = { feeBps: 0, slipBps: 0, taxBps: 0 };

section('수정주가의 반올림 꼬리', () => {
  // 삼성전자 2026-05-29: 시가 309,500 · 전일 폭 19,000 · 목표 319,000 = 고가. 날마다 비율이 천만분의 몇씩 흔들린다
  const b = mk([[MON, 300000, 310000, 291000, 305000], [MON + D, 309500, 319000, 305000, 312000], [MON + 2 * D, 312000, 313000, 310000, 311000]]);
  for (const [a, z] of [[0.9871234, 0.9871231], [0.9871231, 0.9871234], [1, 1]]) {
    const adj = B.adjustBars({ ...b, adj: [305000 * a, 312000 * z, 311000 * a] }), r = B.runVolatilityBreakout(adj, { k: 0.5, ...FREE });
    eq(`고가가 목표가에 딱 닿은 날도 산다(${a}, ${z})`, r.trades.map((x) => x.entryIdx), [1]);
  }
  const just = mk([[MON, 300000, 310000, 291000, 305000], [MON + D, 309500, 318500, 305000, 312000], [MON + 2 * D, 312000, 313000, 310000, 311000]]);
  eq('한 호가(500원) 못 미친 날은 사지 않음', B.runVolatilityBreakout(just, { k: 0.5, ...FREE }).trades.length, 0);
  const flat = B.adjustBars({ ...mk([[0, 1, 233500, 1, 230000], [D, 1, 233500, 1, 233500]]), adj: [230000 * 0.9912345, 233500 * 0.9912349] });
  check('종가가 앞 봉 고가와 같기만 하면 넘은 것이 아님', !(flat.c[1] > flat.h[0]) && flat.c[1] === flat.h[0], [flat.c[1], flat.h[0]]);
  const div = B.adjustBars({ ...mk([[0, 100, 101, 99, 100], [D, 100, 101, 99, 100]]), adj: [99.98, 100] });
  eq('아주 작은 배당(0.02%)도 그대로 반영', [div.c, div.h[0]], [[99.98, 100], 101 * 0.9998]);
});

section("'지금 값' 일봉 알림", () => {
  const b = (px) => mk([[MON - 2 * D, 990, 995, 985, 990], [MON - D, 990, 995, 985, 990], [MON, 990, 995, 985, 990], [MON + D, 992, 1010, 980, px]], { tz: 'UTC' }), at = (h, m = 0) => MON + D + h * 3600 + m * 60;
  const a = AL.newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 1000', mode: 'live' }, b(999), at(9)), rang = [];
  for (const [px, t] of [[1003, at(10, 10)], [996, at(11)], [1008, at(13, 40)], [1009, at(13, 45)], [998, at(13, 46)], [1001, at(13, 50)], [999, at(14)], [1002, at(14, 10)]]) for (const f of AL.applyCheck(a, AL.checkAlert(a, b(px), t), t)) rang.push([AL.firedAt(a, f), f.price]);
  eq('거짓이 됐다 다시 참이 되면 같은 날에도 울리고, 15분 안에는 쉼', rang, [[at(10, 10), 1003], [at(13, 40), 1008], [at(14, 10), 1002]]);
  eq('울린 수와 기록 수', [a.fires, a.log.length], [3, 3]);
  const c = AL.newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 1000', mode: 'live' }, b(999), at(9)), res = AL.checkAlert(c, b(1005), at(10));
  AL.applyCheck(c, res, at(10)); eq('다른 탭이 먼저 적은 울림은 다시 울리지 않음', AL.applyCheck(c, res, at(10) + 5).length, 0);
  eq('끝난 봉 기준은 봉의 시각을 그대로', AL.firedAt({ mode: 'closed' }, { t: 5, at: 9 }), 5);
});

section('모의 운용', () => {
  const day = (k) => MON + k * D, rows = []; for (let k = 0; k < 40; k++) if (k % 7 < 5) rows.push([day(k), 100 + k, 103 + k, 99 + k, 101 + k]);
  const cut = (n, now) => mk(rows.slice(0, n), { meta: { regularMarketTime: now } }), end = (n) => rows[n - 1][0] + 40 * 3600;
  const start = (cfg, n) => P.newRun({ symbol: 'T', name: 'T', interval: '1d', cfg }, cut(n, end(n)), end(n));
  const tw = { mode: 'preset', strat: 'timeWindow', params: { enter: 1, exit: 5 }, opts: { ...FREE, execution: 'nextOpen' } }, r = start(tw, 5);
  let late = 0, all = 0;
  for (let n = 6; n <= rows.length; n++) for (const now of [rows[n - 1][0] + 60, end(n)]) { const e = P.evaluate(r, cut(n, now), now); if (e.status !== 'ok') continue; for (const x of P.mergeEvents(r, e, now, { gap: 600, watch: 0 })) { all++; if (x.late) late++; } }
  check('시간 창: 늘 보고 있으면 뒤늦게가 없음', all >= 6 && late === 0, [all, late]);
  eq('시간 창의 체결 방식은 설정과 상관없이 종가', [P.optsOf(tw).execution, P.optsOf({ ...tw, strat: 'smaCross' }).execution], ['close', 'nextOpen']);
  const vb = start({ mode: 'preset', strat: 'volBreakout', params: { k: 0.3 }, opts: FREE }, 5), e1 = P.evaluate(vb, cut(6, end(6)), end(6));
  eq('변동성 돌파: 시작한 다음 봉 하나가 끝나면 바로 셈함', [e1.status, e1.events.map((x) => [x.kind, x.t])], ['ok', [['buy', rows[5][0]], ['sell', rows[5][0]]]]);
  check('그 봉의 곡선과 값', e1.curve.equity.length === 1 && Math.abs(e1.equity - rows[5][4] / (rows[5][1] + 0.3 * 4)) < 1e-12, [e1.equity, rows[5]]);
  const e2 = P.evaluate(vb, cut(7, end(7)), end(7)); eq('다음 날에도 첫 거래는 그대로', e2.events.slice(0, 2).map((x) => [x.key, x.price]), e1.events.map((x) => [x.key, x.price]));
});

section('한국 ETF 의 매도 세금', () => {
  const st = { taxes: { KR: 0.2, US: 0.1 } };
  eq('ETF 는 0, 주식과 다른 시장은 적은 대로', [taxOf(st, 'KR', 'ETF'), taxOf(st, 'KR', 'EQUITY'), taxOf(st, 'KR'), taxOf(st, 'US', 'ETF'), taxFree('KR', 'etf')], [0, 0.2, 0.2, 0.1, true]);
});

section('앞 거래일이 비어 온 때의 갭', () => {
  const rows = []; for (let i = 0; i < 40; i++) rows.push([MON + i * D, 100, 102, 98, 100]); rows.push([MON + 41 * D, 106, 108, 105, 107]);
  const tags = (b) => A.quickScan(b).tags.map((x) => x.text).filter((x) => /갭/.test(x)), has = (b) => A.quickScan(b).events.some((e) => e.id === 'gapUp');
  eq('빠진 날이 없으면 갭 상승', [tags(mk(rows)), has(mk(rows))], [['갭 상승'], true]);
  eq('앞 날이 비었으면 갭으로 치지 않음', [tags(mk(rows, { gapBeforeLast: true })), has(mk(rows, { gapBeforeLast: true }))], [[], false]);
  eq('마지막 봉을 잘라 내면 표시도 사라짐', [A.cutBars(mk(rows, { gapBeforeLast: true }), 40).gapBeforeLast, A.cutBars(mk(rows, { gapBeforeLast: true }), 41).gapBeforeLast], [false, true]);
});

section('은행의 피오트로스키와 우선주의 DCF', () => {
  const y = (a, b) => [{ date: '2024-12-31', value: a }, { date: '2025-12-31', value: b }];
  const annual = { NetIncome: y(50, 57), TotalAssets: y(4000, 4400), OperatingCashFlow: y(-40, -148), TotalDebt: y(750, 900), TotalRevenue: y(170, 180), OrdinarySharesNumber: y(2800, 2700) };
  const raw = V.piotroski({ annual }), bank = V.piotroski({ annual }, { financial: true });
  eq('금융업이면 현금흐름 두 항목을 판정하지 않음', [raw.known - bank.known, bank.items[1].pass, bank.items[3].pass, bank.items[1].why, bank.score === raw.score], [2, null, null, '금융업이라 보지 않음', true]);
  check('영업현금흐름이 없는 은행도 나머지는 셈함', V.piotroski({ annual: { ...annual, OperatingCashFlow: undefined } }, { financial: true }).known === bank.known);
  const L = (o) => A.investorChecklists({ ratios: { byKey: {} }, fund: { annual: {} }, bars: null, price: 155800, dcfPerShare: 414060, ...o })[0].items.find((x) => /DCF/.test(x.label));
  eq('우선주는 판정하지 않고 까닭을 적음', [L({}).pass, L({ pref: true }).pass, /우선주 주가와 견주지 않음/.test(L({ pref: true }).value)], [true, null, true]);
});

out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
