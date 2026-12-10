// 2026-12-10 에 찾은 문제들의 검산: 급히 늘어난 현금흐름의 주의, 놓친 '지금 값' 알림, 분봉의 값만 담은 줄, 장 첫 봉이 없는 날, 감가상각비 글.
// 실행(stock_dashboard 폴더에서): jsc -m tests/handover.mjs
import * as C from '../web/js/views/common.js';
import * as T from '../web/js/lib/targets.js';
import * as V from '../web/js/lib/valuation.js';
import * as A2 from '../web/js/lib/analysis.js';
import * as B2 from '../web/js/lib/backtest.js';
import * as S2 from '../web/js/lib/strategies.js';
import { investorChecklists } from '../web/js/lib/analysis.js';
import { newAlert, checkAlert, applyCheck, LIVE_REST } from '../web/js/lib/alerts.js';
import { foldSnap } from '../web/js/lib/paper.js';
import { openVolumeNote, openPriceNote } from '../web/js/data/api.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), [got, want]);
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack}`); } };

const base = { fcf0: 196, growth: 0.1, growthEnd: 0.04, years: 5, terminalGrowth: 0.025, wacc: 0.09, netDebt: 0, shares: 10 };
const fund = (...x) => ({ annual: { FreeCashFlow: x.map((value, i) => ({ date: `${2023 + i}-12-31`, value })) }, quarterly: {}, trailing: {} });
const val = (f, b = base) => { const F = { sameCurrency: true, finCurrency: 'USD', money: '달러', per: 1, k: 1, fund: f, calc: f, ratios: { fcfDate: '2026-09-30', netDebt: 0 } }; return { bars: { currency: 'USD' }, errors: {}, F, dcfInfo: { base: b, cash: { adj: NaN, raw: b.fcf0 }, usable: true, reason: '' } }; };

section('급히 늘어난 현금흐름', () => {
  const now = C.dcfNow(val(fund(5, 8, 14)), {}), j = now.jump;
  eq('평균 9 의 21.8배', [j.avg, j.n, +j.ratio.toFixed(1)], [9, 3, 21.8]); check('평균을 넣은 주당 가치를 함께 냄', Math.abs(j.perShare - V.dcf({ ...base, fcf0: 9 }).perShare) < 1e-9);
  check('줄에도 실림', T.dcfRow(now).info.jump === j); const t = C.jumpText(val(fund(5, 8, 14)).F, j, 'USD', 100);
  check('글: 배율, 평균, 평균으로 낸 값과 현재가 대비', /21\.8배/.test(t) && /3개 연도 평균/.test(t) && /평균을 넣으면 주당 가치는/.test(t) && /현재가 대비/.test(t), t);
  check('1.8배까지는 주의 없음, 넘으면 주의', C.dcfNow(val(fund(10, 10, 10), { ...base, fcf0: 18 }), {}).jump === null && !!C.dcfNow(val(fund(10, 10, 10), { ...base, fcf0: 18.1 }), {}).jump);
  check('한 해치뿐이면 견주지 않음', C.dcfNow(val(fund(5)), {}).jump === null); check('직접 평균을 넣으면 사라짐', C.dcfNow(val(fund(5, 8, 14)), { fcf0: 9, unit: 'USD' }).jump === null);
  const m = C.dcfNow(val(fund(-50, -20, 10)), {}).jump; check('평균이 0 이하여도 알림', m && Number.isNaN(m.perShare) && /평균이 0 이하/.test(C.jumpText(val(fund(1)).F, m, 'USD')), m);
  check('마지막 세 해만 씀', C.dcfNow(val(fund(1000, 5, 8, 14)), {}).jump.avg === 9);
});
section('버핏식 점검표', () => {
  const L = (o) => investorChecklists({ ratios: { byKey: {} }, fund: { annual: {} }, bars: null, price: 100, dcfPerShare: 200, ...o })[0].items.find((x) => /DCF/.test(x.label));
  eq('늘지 않았으면 그대로 판정', [L({}).pass, L({ dcfPerShare: 110 }).pass], [true, false]); const a = L({ dcfJump: { ratio: 21.8, perShare: 25 } });
  check('평균으로 낸 값과 판정이 갈리면 정하지 않음', a.pass === null && /21\.8배/.test(a.value) && /평균으로 셈하면 25/.test(a.value) && /갈려/.test(a.value), a); eq('둘 다 넘으면 통과', L({ dcfJump: { ratio: 2, perShare: 130 } }).pass, true);
  eq('둘 다 못 넘으면 아님', L({ dcfPerShare: 110, dcfJump: { ratio: 2, perShare: 60 } }).pass, false); eq('평균이 0 이하면 정하지 않음', L({ dcfJump: { ratio: NaN, perShare: NaN } }).pass, null);
});
section('너무 커서 뺀 배수', () => {
  const im = [{ name: 'PER', perShare: 120, n: 5, multiple: 20 }], big = [{ key: 'pfcf', name: 'P/FCF', multiple: 180, max: 100 }];
  eq('뺀 배수를 알림', T.peersRow({ ok: 5, implied: im, extreme: big }).info.big, [{ name: 'P/FCF', multiple: 180, max: 100 }]); eq('없으면 빈 목록', T.peersRow({ ok: 5, implied: im }).info.big, []);
  check('남은 것이 없으면 까닭에 적음', /P\/FCF 중앙값이 180배/.test(T.peersRow({ ok: 5, implied: [], extreme: big }).why));
});

section('쉬는 동안 다시 참이 된 지금 값 알림', () => {
  const T0 = 1767225600, bars = (c) => ({ t: [T0 - 86400, T0, T0 + 86400], o: [100, 100, c], h: [100, 100, c], l: [100, 100, c], c: [100, 100, c], v: [1, 1, 1], gmtoffset: 0 });
  const make = () => { const a = newAlert({ symbol: 'X', interval: '1d', expr: 'close < 90', mode: 'live' }, bars(100), T0 + 86400); return a; };
  const run = (steps) => { const a = make(), n0 = T0 + 90000, got = []; for (const [m, c] of steps) { const now = n0 + m * 60; if (applyCheck(a, checkAlert(a, bars(c), now), now).length) got.push(m); } return got; };
  eq('쉬는 시간(분)', LIVE_REST / 60, 15);
  eq('울림 → 풀림 → 5분 뒤 다시 참이고 계속 참: 쉬는 시간이 끝나면 한 번 울림', run([[0, 85], [2, 95], [5, 85], [10, 84], [14, 84], [15, 84], [16, 84], [40, 84]]), [0, 15]);
  eq('쉬는 동안 다시 풀렸으면 울리지 않음', run([[0, 85], [2, 95], [5, 85], [10, 95], [16, 95]]), [0]); eq('그 뒤 새로 참이 되면 바로 울림', run([[0, 85], [2, 95], [5, 85], [10, 95], [16, 95], [20, 85], [21, 85]]), [0, 20]);
  eq('계속 참이면 한 번만', run([[0, 85], [5, 85], [20, 85], [60, 85]]), [0]);
  // 다른 탭이 먼저 울렸으면 이 탭은 울리지 않는다
  const a = make(), n0 = T0 + 90000, r = checkAlert(a, bars(85), n0); applyCheck(a, r, n0); eq('같은 결과를 두 번 적지 않음', applyCheck(a, r, n0 + 1).length, 0);
});

section('분봉의 값만 담은 줄', () => {
  const d = Date.UTC(2026, 11, 9) / 1000, at = (h, m, s = 0) => d + h * 3600 + m * 60 + s, reg = { start: at(14, 30), end: at(21, 0) };
  const mk = (t, more = {}) => ({ interval: '5m', gmtoffset: -18000, snapLast: true, meta: { exchangeTimezoneName: 'America/New_York', currentTradingPeriod: { regular: reg } }, t, o: t.map(() => 10), h: t.map(() => 11), l: t.map(() => 9), c: t.map((_, i) => (i === t.length - 1 ? 12 : 10)), v: t.map((_, i) => (i === t.length - 1 ? 0 : 5)), ...more });
  const a = foldSnap(mk([at(15, 0), at(15, 5), at(15, 8, 20)])); eq('끝나지 않은 봉에 합침', [a.t.length, a.c[1], a.h[1], a.l[1], a.v[1], a.snapFolded], [2, 12, 12, 9, 5, 'merge']);
  const b = foldSnap(mk([at(15, 0), at(15, 5), at(15, 10, 7)])); eq('새 봉이 막 시작했으면 봉의 시작에 맞춤', [b.t.length, b.t[2], b.snapFolded], [3, at(15, 10), 'start']);
  const e = foldSnap(mk([at(20, 50), at(20, 55), at(21, 0)])); eq('장이 끝난 값은 마지막 봉에 합침', [e.t.length, e.t[1], e.c[1]], [2, at(20, 55), 12]);
  const raw = mk([at(15, 0), at(15, 5), at(15, 8)]), keep = JSON.stringify(raw); foldSnap(raw); check('받은 자료는 고치지 않음', JSON.stringify(raw) === keep);
  const no = mk([at(15, 0), at(15, 5), at(15, 10)], { snapLast: false }), day = mk([at(0, 0), at(24, 0)], { interval: '1d' }); check('표시가 없거나 일봉이면 그대로', foldSnap(no) === no && foldSnap(day) === day);
  const z = foldSnap(mk([at(15, 0), at(15, 5), at(15, 8)], { tRaw: [1, 2, 3].map((i) => at(15, 0) + (i < 3 ? (i - 1) * 300 : 480)), adj: [10, 10, 12] })); eq('세계시 시각과 수정주가도 같은 길이', [z.tRaw.length, z.adj], [2, [10, 12]]);
});

section('장 첫 봉이 없는 날', () => {
  const d0 = Date.UTC(2026, 11, 7) / 1000, day = (k, from) => [0, 1, 2, 3].map((i) => d0 + k * 86400 + from * 60 + i * 300), t = [...day(0, 0), ...day(1, 5), ...day(2, 5), ...day(3, 60)];
  const b = { symbol: '7203.T', interval: '5m', gmtoffset: 32400, meta: { currentTradingPeriod: { regular: { start: d0, end: d0 + 23400 } } }, openVolumeMissing: { days: 0, of: 4 }, t, o: t.map(() => 5), h: t.map(() => 6), l: t.map(() => 4), c: t.map(() => 5), v: t.map(() => 9) };
  check('받은 4일 가운데 2일(한 시간 늦게 연 날은 세지 않음)', /^받은 4일 가운데 2일은 장을 연 직후의 봉이 없습니다/.test(openPriceNote(b)), openPriceNote(b));
  check('다 있으면 글이 없음', openPriceNote({ ...b, ...Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, b[k].slice(0, 4)])) }) === null);
});

section('식이 참이었던 봉 수', () => {
  const on = Array.from({ length: 300 }, (_, i) => i % 4 === 0);
  eq('최근 252봉', S2.trueCount(on, 0, 299), { hit: 63, of: 252, kind: '' }); eq('계산 구간 앞은 세지 않음', S2.trueCount(on, 290, 299), { hit: 2, of: 10, kind: '' });
  eq('한 번도 없음', S2.trueCount(on.map(() => false), 0, 299).kind, 'never'); eq('절반 넘게', S2.trueCount(on.map((x) => !x), 0, 299).kind, 'often'); eq('꼭 절반은 아님', S2.trueCount([true, false], 0, 1).kind, '');
  eq('끝난 봉이 없음', S2.trueCount([], 0, -1), { hit: 0, of: 0, kind: '' });
});

section('변동성 돌파: 목표가에 꼭 닿은 날', () => {
  const f = Math.fround, mk = (top) => ({ t: [0, 1, 2].map((i) => i * 86400), o: [12.1, 12, 12.1].map(f), h: [12.3, top, 12.1].map(f), l: [12, 11.9, 12].map(f), c: [12.1, 12.05, 12].map(f), v: [1, 1, 1], gmtoffset: 0 });
  const hit = (top) => B2.runStrategy(mk(top), S2.strategyById('volBreakout'), { k: 0.5, maFilter: 0 }, { feeBps: 0, slipBps: 0 }).trades.filter((t) => t.entryIdx === 1).length;
  check('이 값은 32비트로 오면 목표가보다 작음', f(12.15) < f(12) + 0.5 * (f(12.3) - f(12))); eq('꼭 닿으면 체결, 1센트 모자라면 아님', [hit(12.15), hit(12.14)], [1, 0]);
});

section('오래 멈춘 종목: 출처끼리 마지막 값이 다름', () => {
  const b = { c: [47981] }; eq('크게 다르면 알림', A2.stopPriceGap(b, [{ date: '20261210', c: 3670 }]), { price: 3670, date: '20261210' });
  eq('20% 안쪽이거나 자료가 없으면 없음', [A2.stopPriceGap({ c: [100] }, [{ c: 115 }]), A2.stopPriceGap(b, []), A2.stopPriceGap(b, null)], [null, null, null]);
});

section('은행의 피오트로스키 점수', () => {
  const pio = { score: 4, known: 5, items: [] }, pick = (fin) => A2.fundamentalLens({ byKey: {} }, pio, { financial: fin ? { financial: true, reason: '은행' } : null }).items.find((x) => /피오트로스키/.test(x.label));
  eq('은행은 일부러 세지 않은 것', [pick(true).dir, pick(true).why], [null, 'skip']); eq('다른 회사는 값이 모자란 것', [pick(false).dir, pick(false).why], [null, 'empty']);
});

out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
