// 예상 가격 모아 보기의 계산 검산. 기대값은 손으로 구했거나, 같은 값을 내야 하는 다른 보기의 계산을 따로 불러 견준 것이다.
import * as T from '../web/js/lib/targets.js';
import * as F from '../web/js/lib/forecast.js';
import * as V from '../web/js/lib/valuation.js';
import * as C from '../web/js/views/common.js';
import { monteCarlo, simpleReturns, rng } from '../web/js/lib/stats.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const is = (name, a, b, tol = 1e-9) => check(name, near(a, b, tol), `받음 ${a} 기대 ${b}`);
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `받음 ${JSON.stringify(a)} 기대 ${JSON.stringify(b)}`);
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };

// 평일만 있는 가짜 일봉
const r = rng(5), c = [100], t = []; let d = Date.UTC(2021, 0, 4) / 1000;
for (let i = 0; i < 1250; i++) { while ([0, 6].includes(new Date(d * 1000).getUTCDay())) d += 86400; t.push(d); d += 86400; if (i) c.push(c[i - 1] * (1 + (r() - 0.49) * 0.03)); }

section('전망 범위', () => {
  for (const H of [20, 60, 120]) { const x = T.coneRow(c, t, H), k = F.gbmCone(c, H), cal = F.coneCalibration(c, H);
    eq(`${H}봉: 성과·위험의 기본값과 같은 다섯 값`, [x.lo, x.q1, x.mid, x.q3, x.hi], k.bands.map((b) => b[H])); is(`${H}봉: 지난날 맞은 비율은 90% 띠의 것`, x.info.hit, cal.rows[2].coverage); is(`${H}봉: 견준 시점 수`, x.info.n, cal.n); }
  check('60봉(평일만)은 약 2.8개월', Math.abs(T.coneRow(c, t, 60).info.months - 84 / 30.44) < 0.08, T.coneRow(c, t, 60).info.months);
  check('봉이 21개면 값 대신 까닭', /21개뿐/.test(T.coneRow(c.slice(0, 21), t, 60).why) && !T.coneRow(c.slice(0, 22), t.slice(0, 22), 60).why);
  const short = T.coneRow(c.slice(0, 200), t.slice(0, 200), 60); check('봉이 모자라면 범위는 내고 맞은 비율은 비움', short.lo < short.hi && Number.isNaN(short.info.hit));
  check('값이 멈춘 종목은 폭 없는 띠 대신 까닭', /움직이지 않아/.test(T.coneRow(new Array(300).fill(10), t, 60).why));
});

section('1년 모의 범위', () => {
  const i = T.yearInput(c, t), last = c[c.length - 1], mc = monteCarlo(i.ret, i.opt), y = T.yearRow(last, i, mc);
  check('최근 3년의 수익률(평일 약 783일)', Math.abs(i.ret.length - 783) <= 2 && !i.all, i.ret.length); check('달력으로 1년 뒤(평일 약 261봉)', Math.abs(i.horizon - 261) <= 1, i.horizon);
  eq('끝 값은 성과·위험 카드가 적는 끝 가격과 같음', [y.lo, y.mid, y.hi].map((x) => +x.toFixed(6)), [mc.finalP05, mc.finalP50, mc.finalP95].map((x) => +(last * (1 + x)).toFixed(6)));
  const s = T.yearInput(c.slice(-120), t.slice(-120)); check('1년이 안 되는 종목: 받은 것을 다 쓰고 1년 봉 수를 어림', s.all && s.ret.length === 119 && Math.abs(s.horizon - 261) <= 4, s.horizon);
  check('봉이 모자라면 까닭', /개뿐/.test(T.yearRow(1, T.yearInput(c.slice(0, 10), t.slice(0, 10)), null).why));
  eq('수익률 순서를 그대로 씀', i.ret.slice(-2), simpleReturns(c).slice(-2));
});

const base = { fcf0: 100, growth: 0.1, growthEnd: 0.04, years: 5, terminalGrowth: 0.025, wacc: 0.09, netDebt: 50, shares: 10 };
const val = (o = {}, f = {}) => ({ bars: { currency: 'USD' }, errors: {}, F: { sameCurrency: true, finCurrency: 'USD', k: 1, ratios: { fcfDate: '2026-09-30' }, ...f }, dcfInfo: { base, cash: { adj: 5, raw: 95 }, usable: true, reason: '', ...o } });
section('DCF', () => {
  const now = C.dcfNow(val(), {}), x = T.dcfRow(now); is('기본 가정의 값', x.mid, V.dcf(base).perShare); is('낮은 끝: 할인율 +1%p, 영구 성장 −0.5%p', x.lo, V.dcf({ ...base, wacc: 0.1, terminalGrowth: 0.02 }).perShare); is('높은 끝: 할인율 −1%p, 영구 성장 +0.5%p', x.hi, V.dcf({ ...base, wacc: 0.08, terminalGrowth: 0.03 }).perShare); eq('바꾼 값 없음', [now.changed, now.date], [0, '2026-09-30']);
  const my = C.dcfNow(val(), { wacc: 0.12, unit: 'USD' }); is('가치평가에서 바꾼 할인율을 씀', my.result.perShare, V.dcf({ ...base, wacc: 0.12 }).perShare); eq('바꾼 개수를 셈', my.changed, 1);
  const off = C.dcfNow(val(), { interest: false, unit: 'USD' }); is('이자를 되돌리지 않기로 했으면 낸 뒤 값 95', off.result.perShare, V.dcf({ ...base, fcf0: 95 }).perShare);
  check('재무제표 없음', /비어/.test(C.dcfNow({ errors: { fund: '재무제표 자료가 비어 있습니다' }, F: null }, {}).why)); check('우선주는 까닭만', /우선주/.test(C.dcfNow(val({}, { pref: { symbol: '005930.KS' } }), {}).why)); check('환율 없음', /환율/.test(C.dcfNow(val({}, { sameCurrency: false }), {}).why));
  eq('금융업은 기본 가정으로 내지 않음', C.dcfNow(val({ usable: false, reason: '금융업이라 맞지 않음' }), {}).why, '금융업이라 맞지 않음.'); check('직접 넣은 값이 있으면 그 값으로 냄', C.dcfNow(val({ usable: false, reason: 'x' }), { fcf0: 80, unit: 'USD' }).result.perShare > 0);
  check('주당 가치가 0 이하면 까닭', /순차입금/.test(C.dcfNow(val({ base: { ...base, netDebt: 1e6 } }), {}).why)); check('현금흐름이 0 이하면 까닭', /0 이하/.test(C.dcfNow(val(), { fcf0: -1, unit: 'USD' }).why)); check('까닭만 있으면 줄에도 까닭만', T.dcfRow({ why: 'ㄱ' }).why === 'ㄱ' && T.dcfRow({ why: 'ㄱ' }).mid === undefined);
});

section('비슷한 회사', () => {
  const im = [{ name: 'PER', perShare: 120, n: 5, multiple: 20 }, { name: 'PBR', perShare: 60, n: 4, multiple: 3 }, { name: 'PSR', perShare: 500, n: 2, multiple: 9 }], x = T.peersRow({ ok: 5, far: 1, thin: false, implied: im });
  eq('배수마다 따로 찍고 하나로 모으지 않음', [x.marks.map((m) => [m.label, m.v]), x.lo, x.hi, x.mid], [[['PBR', 60], ['PER', 120]], 60, 120, undefined]); eq('값이 두 곳뿐인 배수는 빼고 셈', x.info.left, 1);
  check('두 곳뿐인 비교군은 까닭', /2곳뿐/.test(T.peersRow({ ok: 2, implied: im }).why)); check('크기가 비슷한 곳이 없으면 까닭', /크기가 비슷한/.test(T.peersRow({ ok: 5, thin: true, implied: im }).why)); check('적자면 까닭', /적자/.test(T.peersRow({ ok: 5, implied: [] }).why));
  const peer = (per) => ({ ratios: { byKey: { per } } }), cm = V.comps({ ratios: { shares: 10, netIncome: 50, sameCurrency: true, byKey: {} } }, [peer(10), peer(20), peer(30)]);
  eq('가치평가의 계산이 이름과 배수를 함께 줌', [cm.implied[0].name, cm.implied[0].multiple, cm.implied[0].perShare, cm.implied[0].n], ['PER', 20, 100, 3]);
});

section('목표가와 벌어진 정도', () => {
  eq('목표가', T.targetRow({ value: 150, date: '2026-12-09', from: 'ㄴ' }), { key: 'target', group: 'view', mid: 150, info: { date: '2026-12-09', from: 'ㄴ' } });
  for (const v of [NaN, null, undefined, 0, -3]) check(`목표가 ${v}는 값이 아님`, !!T.targetRow({ value: v }).why && T.targetRow({ value: v }).mid === undefined);
  const rows = [{ key: 'cone', group: 'move', mid: 1, lo: 0.5, hi: 9999 }, { key: 'dcf', group: 'worth', mid: 80, lo: 60, hi: 100 }, { key: 'peers', group: 'worth', marks: [{ label: 'PBR', v: 40 }, { label: 'PER', v: 90 }] }, T.targetRow({ value: 120 })], s = T.spread(rows);
  eq('움직임으로 만든 범위는 빼고 가장 낮은 값과 높은 값', [s.low, s.high, s.ratio, s.n], [{ key: 'peers', label: 'PBR', v: 40 }, { key: 'target', label: '', v: 120 }, 3, 4]); eq('값이 하나뿐이면 견주지 않음', T.spread(rows.slice(0, 2)), null);
});

section('가로축', () => {
  const A = T.axis([{ lo: 80, hi: 130, mid: 100 }], 100); check('모든 값과 현재가가 안에 있고 눈금이 둥근 수', A.lo < 80 && A.hi > 130 && A.ticks.every((x) => x % 5 === 0) && A.ticks.length >= 3 && A.ticks.length <= 8, JSON.stringify(A)); is('자리: 양 끝', A.at(A.lo) + A.at(A.hi), 1); eq('안쪽 값은 밖이 아님', [80, 100, 130].map(A.out), [0, 0, 0]);
  const B = T.axis([{ lo: 50, hi: 900, mid: 120 }], 100); eq('현재가의 3배에서 자르고 밖이라고 알림', [B.hi, B.out(900), B.at(900), B.out(120)], [300, 1, 1, 0]);
  const N = T.axis([{ lo: -20, hi: 90, mid: 40 }], 100); eq('0 아래는 그리지 않음', [N.lo, N.out(-20), N.at(-20)], [0, -1, 0]);
  check('받지 못한 줄은 축에 넣지 않음', T.axis([{ why: 'x', lo: 1, hi: 9e9 }, { lo: 90, hi: 110 }], 100).hi < 120);
  for (const px of [0.0000034, 0.5, 7, 352.27, 186900, 6.2e6]) { const Z = T.axis([{ lo: px * 0.6, hi: px * 1.9, mid: px }], px), gaps = Z.ticks.slice(1).map((x, i) => x - Z.ticks[i]); check(`현재가 ${px}: 눈금 3~8개가 같은 간격`, Z.ticks.length >= 3 && Z.ticks.length <= 8 && gaps.every((g) => near(g / gaps[0], 1, 1e-6)), JSON.stringify(Z.ticks)); }
  const one = T.axis([], 100); check('값이 하나도 없어도 축은 있음', one.hi > one.lo && one.out(100) === 0);
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
