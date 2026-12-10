// 가치평가 계산 검산: 기간 고르기, 환율 바꾸기, 이자를 내기 전 현금흐름, 주식 수 기준, 분할과 떼어 내기, F 점수·Z 점수·동종 비교.
// 기대값은 손으로 구했거나 2026-12-10 에 받은 실제 값에서 따로 셈한 숫자다. 실행: jsc -m tests/valuation2.mjs
import * as V from '../web/js/lib/valuation.js';
import * as C from '../web/js/views/common.js';
import { getBars } from '../web/js/data/api.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const eq = (name, a, b) => check(name, same(a, b), `받음 ${JSON.stringify(a)} 기대 ${JSON.stringify(b)}`);
const is = (name, a, b, tol = 1e-9) => check(name, near(a, b, tol), `받음 ${a} 기대 ${b}`);
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };
const ts = (d) => Date.parse(d) / 1000, P = (o) => Object.entries(o).map(([date, value]) => ({ date, value }));
const y2 = (a, b) => P({ '2024-12-31': a, '2025-12-31': b });

// ---------------------------------------------------------------- 최근 12개월 값 고르기
section('기간 고르기', () => {
  // 에이비엘바이오: 잉여현금흐름의 '최근 12개월' 값은 2022-06-30 에서 멈췄고 분기 값은 2026-06-30 까지 있다. 매출은 2026-09-30 까지
  const q = (v) => P(Object.fromEntries(['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30'].map((d, i) => [d, v[i]])));
  const fund = { annual: { NetIncome: y2(-30, -40), TotalRevenue: y2(50, 80), FreeCashFlow: y2(-20, -60) },
    quarterly: { FreeCashFlow: q([-5, -10, -12, -20]), TotalRevenue: [...q([10, 9, 8, 7]), { date: '2026-09-30', value: 6 }], InterestExpense: q([1, 1, 1, 2]), EBIT: q([-10, -20, -15, -5]) },
    trailing: { FreeCashFlow: P({ '2022-06-30': 41 }), InterestExpense: P({ '2022-06-30': 0.04 }), NetIncome: P({ '2022-06-30': -3, '2026-09-30': -82 }), TotalRevenue: P({ '2022-06-30': 60, '2026-09-30': 30 }) } };
  const r = V.buildRatios(fund, 10), basis = (k) => r.items.find((i) => i.key === k).basis;
  eq('멈춘 최근 12개월 값 대신 네 분기 합 −47', [r.fcf, r.fcfDate], [-47, '2026-06-30']);
  is('FCF 마진은 같은 날에 끝난 값끼리: −47 ÷ 34', r.byKey.fcfMargin, -47 / 34);
  is('이자보상배율 −50 ÷ 5', r.byKey.interestCover, -10);
  check('기준에 실제로 쓴 기간을 적음', /네 분기 합\(2026-06-30까지\)/.test(basis('fcfMargin')) && /최근 12개월\(2026-09-30까지\)/.test(basis('psr')), basis('fcfMargin'));
  eq('매출은 가장 최근 값 30', r.revenue, 30);

  // 애플: 이자비용은 2023년 연간 값이 마지막. 2026년 EBIT 와 나누지 않는다
  const a = V.buildRatios({ annual: { NetIncome: P({ '2023-09-30': 97, '2026-09-30': 132 }), EBIT: P({ '2023-09-30': 118, '2026-09-30': 158 }), InterestExpense: P({ '2023-09-30': 4 }) }, trailing: { EBIT: P({ '2026-09-30': 158 }) } }, 10);
  check('몇 해 전에서 멈춘 이자비용으로는 비율을 내지 않음', Number.isNaN(a.byKey.interestCover) && /2023-09-30에서 멈춰/.test(a.items.find((i) => i.key === 'interestCover').basis));

  // 반년마다 내는 회사: 분기 칸의 값 넷은 2년 치라서 더하지 않고 연간 값을 쓴다
  const half = V.periodFlows({ annual: { NetIncome: P({ '2025-12-31': 10 }) }, quarterly: { NetIncome: P({ '2024-06-30': 4, '2024-12-31': 5, '2025-06-30': 6, '2025-12-31': 4 }) } });
  eq('반년 값 넷은 더하지 않음', [half.flow('NetIncome').v, half.flow('NetIncome').kind], [10, 'annual']);
  const gapQ = V.periodFlows({ annual: {}, quarterly: { NetIncome: P({ '2025-03-31': 1, '2025-06-30': 2, '2025-12-31': 4, '2026-03-31': 8, '2026-06-30': 16 }) } });
  check('빠진 분기가 있으면 더하지 않음', Number.isNaN(gapQ.flow('NetIncome').v));
  // 12월 결산 회사: 다른 값은 9월까지 있어도, 연간만 있는 항목은 가장 최근 회계연도 값(273일 전)을 쓴다
  const c = V.periodFlows({ annual: { NetIncome: y2(1, 2), FreeCashFlow: y2(3, 4) }, trailing: { NetIncome: P({ '2026-09-30': 5 }) } });
  // 최근 값(2026-09-30)보다 303일 앞에서 끝난 최근 12개월 값은 오래된 것이다(한도 200일). 184일 앞의 것은 쓴다
  const t = (d) => V.periodFlows({ annual: {}, trailing: { NetIncome: P({ '2026-09-30': 5 }), FreeCashFlow: P({ [d]: 7 }) } }).flow('FreeCashFlow').v;
  eq('최근 12개월 값은 200일 넘게 묵으면 쓰지 않음', [Number.isNaN(t('2025-12-01')), t('2026-03-30')], [true, 7]);
  eq('가장 최근 회계연도의 연간 값은 씀', [c.flow('FreeCashFlow').v, c.flow('FreeCashFlow').date, c.flow('NetIncome').v], [4, '2025-12-31', 5]);
  const old = V.periodFlows({ annual: { NetIncome: y2(1, 2) }, trailing: { NetIncome: P({ '2025-06-30': 9 }) } });
  eq('최근 12개월 값이 연간 값보다 오래됐으면 연간 값', old.flow('NetIncome').v, 2);
  const yo = V.buildRatios({ annual: { NetIncome: P({ '2022-12-31': 10, '2025-12-31': 20 }) } }, 1);
  check('한 해 떨어진 값이 아니면 성장률을 내지 않음', Number.isNaN(yo.byKey.niGrowth));
});

// ---------------------------------------------------------------- 비율 전체(손 계산)
const base = { NetIncome: y2(80, 100), TotalAssets: y2(1000, 1000), OperatingCashFlow: y2(90, 150), TotalDebt: y2(300, 200), CurrentAssets: y2(200, 300), CurrentLiabilities: y2(100, 100), GrossProfit: y2(300, 440), TotalRevenue: y2(1000, 1100), OrdinarySharesNumber: y2(100, 100) };
section('비율', () => {
  const fund = { annual: { ...base, StockholdersEquity: y2(400, 500), TotalLiabilitiesNetMinorityInterest: y2(600, 450), CashAndCashEquivalents: y2(1, 50), EBIT: y2(100, 180), InterestExpense: y2(10, -20), EBITDA: y2(1, 210), FreeCashFlow: y2(50, 110), OperatingIncome: y2(100, 165), CapitalExpenditure: y2(-30, -55), DilutedEPS: y2(0.8, 0.99) } };
  const r = V.buildRatios(fund, 30, { dividendsPerShareTtm: 0.6, dividendCount: 4 }), want = { per: 30, pbr: 6, psr: 3000 / 1100, evEbitda: 3150 / 210, evSales: 3150 / 1100, pfcf: 3000 / 110, fcfYield: 110 / 3000, divYield: 0.02, grossMargin: 0.4, opMargin: 0.15, netMargin: 100 / 1100, fcfMargin: 0.1,
    roe: 0.2, roa: 0.1, liabEquity: 450 / 550, debtEquity: 0.4, currentRatio: 3, interestCover: 9, revGrowth: 0.1, niGrowth: 0.25, capexSales: 0.05, cashConv: 1.5 };
  for (const [k, v] of Object.entries(want)) is(`비율 ${k}`, r.byKey[k], v);
  eq('순차입금·주당순자산·주당순이익', [r.netDebt, r.bvps, r.eps], [150, 5, 0.99]);
  check('이름: 부채비율은 부채총계, 차입금비율은 차입금', r.items.find((i) => i.key === 'liabEquity').label === '부채비율(부채총계 ÷ 자본총계)' && r.items.find((i) => i.key === 'debtEquity').label === '차입금비율(차입금 ÷ 자기자본)');
  // 네이버 금융이 적은 부채비율과 맞춰 본다(단위 조 원): 현대차 2026.06 191.33%, 삼성전자 2026.09 28.94%. 지배주주 몫 자기자본(122.328조)으로 나누면 211.8%가 된다
  const le = (tl, ta, se, d) => V.buildRatios({ annual: {}, quarterly: { TotalLiabilitiesNetMinorityInterest: P({ [d]: tl }), TotalAssets: P({ [d]: ta }), StockholdersEquity: P({ [d]: se }) } }, 1).byKey.liabEquity;
  eq('부채비율은 네이버 금융과 같음', [le(259.0957, 394.5122, 122.328, '2026-06-30'), le(177.7303, 791.8419, 604.5, '2026-09-30')].map((x) => (x * 100).toFixed(2)), ['191.33', '28.94']);
  eq('자본총계가 0 이하이면 비움', [le(10, 10, 1, '2026-06-30'), le(12, 10, 1, '2026-06-30')].map(Number.isNaN), [true, true]);
  check('배당 횟수를 기준에 적음', /4회/.test(r.items.find((i) => i.key === 'divYield').basis));
  // 분기 차입금은 있는데 그날의 자기자본이 없으면, 둘 다 있는 날(2025-12-31)로 나눈다
  const q = V.buildRatios({ ...fund, quarterly: { TotalDebt: P({ '2026-03-31': 250 }) } }, 30);
  is('잔액끼리도 같은 날의 값으로 나눔', q.byKey.debtEquity, 0.4); eq('순차입금에는 최근 차입금', q.netDebt, 200);
  check('차입금 줄이 아예 없으면 0 으로 보고 알림', (() => { const { TotalDebt, ...rest } = fund.annual, x = V.buildRatios({ annual: rest }, 30); return x.netDebt === -50 && /차입금 항목이 없어/.test(x.netDebtNote); })());
  const y = (a) => a.map((value, i) => ({ date: `202${i}-12-31`, value }));
  is('3년 성장: 100 → 133.1', V.buildRatios({ annual: { TotalRevenue: y([50, 100, 110, 121, 133.1]) } }, 1).byKey.revCagr3, 0.1);
  // 해마다 10% 늘었는데 2022년 값이 빠진 자료. 줄 번호로 세 줄 앞(2021년)을 3년 앞으로 보면 13.6%가 된다
  const hole = P({ '2021-12-31': 100, '2023-12-31': 121, '2024-12-31': 133.1, '2025-12-31': 146.41 }), hr = V.buildRatios({ annual: { TotalRevenue: hole } }, 1);
  is('빠진 해가 있으면 날짜로 세어 2년 치로', hr.byKey.revCagr3, 0.1); check('실제로 쓴 기간을 적음', /2023-12-31 → 2025-12-31, 2년치뿐/.test(hr.items.find((i) => i.key === 'revCagr3').basis));
  eq('견줄 해가 없으면 없음', [V.spanCagr(P({ '2025-12-31': 1 }), 3), V.spanCagr([], 3), V.spanCagr(P({ '2021-12-31': 1, '2025-12-31': 2 }), 3)].map((x) => [Number.isNaN(x.value), x.years]), [[true, 0], [true, 0], [true, 0]]);
  eq('적자가 끼면 이익 성장률 없음', [y2(-5, 10), y2(5, -10)].map((x) => Number.isNaN(V.buildRatios({ annual: { NetIncome: x } }, 1).byKey.niGrowth)), [true, true]);
  // 다시 계산한 값(derived)이 든 비율에만 표시
  const dv = V.buildRatios({ annual: { ...fund.annual, TotalRevenue: y2(1000, 1100).map((p) => ({ ...p, derived: true })) } }, 30), mark = dv.items.filter((i) => i.derived).map((i) => i.key);
  eq('다시 계산한 매출이 든 비율 표시', mark, ['psr', 'evSales', 'grossMargin', 'opMargin', 'netMargin', 'fcfMargin', 'revGrowth', 'revCagr3', 'capexSales']);
});

// ---------------------------------------------------------------- 우선주 배당과 우선주 자본(JP모건 2026-09-30, 단위 10억 달러)
section('보통주 몫', () => {
  const T = (v) => P({ '2026-09-30': v }), fund = { annual: {}, quarterly: { StockholdersEquity: T(372.4), CommonStockEquity: T(351.33), OrdinarySharesNumber: T(2.6556) }, trailing: { NetIncome: T(65.98), NetIncomeCommonStockholders: T(64.53), TotalRevenue: T(198.7) } };
  const r = V.buildRatios(fund, 312.69), cap = 2.6556 * 312.69;
  is('PER 은 우선주 배당을 뺀 순이익으로', r.byKey.per, cap / 64.53); is('PBR 은 우선주 자본을 뺀 자기자본으로', r.byKey.pbr, cap / 351.33); is('주당순이익', r.eps, 64.53 / 2.6556); is('주당순자산', r.bvps, 351.33 / 2.6556);
  is('순이익률은 전체 순이익으로', r.byKey.netMargin, 65.98 / 198.7); is('ROE 는 둘 다 보통주 몫', r.byKey.roe, 64.53 / 351.33);
  const n = V.buildRatios({ ...fund, quarterly: { StockholdersEquity: T(372.4), OrdinarySharesNumber: T(2.6556) } }, 312.69);
  is('보통주 자본이 없으면 전체 자기자본', n.byKey.pbr, cap / 372.4); is('그때 ROE 는 섞지 않음', n.byKey.roe, 65.98 / 372.4);
  const other = V.buildRatios({ ...fund, trailing: { NetIncome: T(65.98), NetIncomeCommonStockholders: P({ '2025-06-30': 50 }) } }, 312.69);
  is('기간이 다른 보통주 몫 순이익은 쓰지 않음', other.byKey.per, cap / 65.98);
});

// ---------------------------------------------------------------- 환율과 잔돈 단위
section('통화 바꾸기', () => {
  const fund = { currency: 'GBP', annual: { NetIncome: y2(80, 100), StockholdersEquity: y2(400, 500), TotalRevenue: y2(1000, 1100), OrdinarySharesNumber: y2(100, 100) }, quarterly: {}, trailing: {} }, s = V.scaleFund(fund, 100), r = V.buildRatios(s, 1500);
  eq('돈은 100배, 주식 수는 그대로, 원본은 그대로', [s.annual.NetIncome[1].value, s.annual.OrdinarySharesNumber[1].value, fund.annual.NetIncome[1].value], [10000, 100, 100]);
  // 1,500펜스 = 15파운드. 시가총액 1,500파운드 ÷ 순이익 100 = 15배
  is('펜스 주가의 PER 15', r.byKey.per, 15); is('PBR 3', r.byKey.pbr, 3); is('주당순이익 100펜스', r.eps, 100); is('순이익률은 그대로', r.byKey.netMargin, 100 / 1100);
  // TSMC 예탁증서(2026-12-09): 순이익 2.528조 대만달러, 보통주 259.3억 주, 1 ADR = 5주, 1 TWD = 0.0303049 USD, 341.43 USD
  const tsm = V.scaleFund({ annual: { NetIncome: P({ '2026-09-30': 2.528e12 }), OrdinarySharesNumber: P({ '2026-09-30': 2.593e10 }) } }, 0.0303049), t = V.buildRatios(tsm, 341.43, { shareFactor: 5 });
  is('TSMC PER: 341.43 ÷ (2.528조 × 0.0303049 ÷ 51.86억)', t.byKey.per, 341.43 / ((2.528e12 * 0.0303049) / 5.186e9)); check('PER 이 그럴듯한 값(23배 안팎)', t.byKey.per > 22 && t.byKey.per < 24, String(t.byKey.per));
  check('환율이 없으면 시가총액 배수는 비움', Number.isNaN(V.buildRatios(fund, 1500, { sameCurrency: false }).byKey.per));
});

// ---------------------------------------------------------------- 이자를 내기 전 현금흐름과 DCF
section('이자를 내기 전 현금흐름', () => {
  const F = (o) => V.periodFlows({ annual: { NetIncome: y2(1, 1), ...o } }), end = '2025-12-31';
  const a = V.unleveredFcf(F({ FreeCashFlow: y2(0, 100), InterestExpense: y2(0, 30), InterestIncome: y2(0, 10) }), end, { taxRate: 0.25 });
  eq('100 + (30 − 10) × 0.75 = 115', [a.raw, a.adj, a.value, a.why], [100, 15, 115, 'net']);
  eq('이자수익이 더 많으면 줄어듦: 100 + (10 − 50) × 0.75', V.unleveredFcf(F({ FreeCashFlow: y2(0, 100), InterestExpense: y2(0, -10), InterestIncome: y2(0, 50) }), end, { taxRate: 0.25 }).value, 70);
  eq('이자수익 줄이 없고 빚이 많으면 이자비용만', V.unleveredFcf(F({ FreeCashFlow: y2(0, 100), InterestExpense: y2(0, 20) }), end, { taxRate: 0.25, netDebt: 5 }).value, 115);
  eq('이자수익 줄이 없고 현금이 많으면 그대로', [V.unleveredFcf(F({ FreeCashFlow: y2(0, 100), InterestExpense: y2(0, 20) }), end, { netDebt: -5 })].map((x) => [x.value, Number.isNaN(x.adj), x.why])[0], [100, true, 'noIncome']);
  eq('같은 기간의 이자비용이 없으면 그대로', [V.unleveredFcf(F({ FreeCashFlow: y2(0, 100), InterestExpense: P({ '2023-12-31': 20 }) }), end, { netDebt: 5 })].map((x) => [x.value, x.why])[0], [100, 'noExpense']);
  // 빚으로 산 회사도 값이 맞아야 한다: 이자 전 100, 성장 0, 할인율 10% → 기업가치 1,000. 빚 400(이자 5% = 20, 세율 25% → 세후 15)이면 이자 낸 뒤 85, 주주 몫 600
  const u = V.unleveredFcf(F({ FreeCashFlow: y2(0, 85), InterestExpense: y2(0, 20), InterestIncome: y2(0, 0) }), end, { taxRate: 0.25 }), d = V.dcf({ fcf0: u.value, growth: 0, years: 5, terminalGrowth: 0, wacc: 0.1, netDebt: 400, shares: 10 });
  is('이자를 두 번 빼지 않음: 주당 60', d.perShare, 60);
  // 10% 로 해마다 10% 늘면 해마다 현재가치 100: 2년 200 + 잔존 100 × 1.1² ÷ 0.1 ÷ 1.1² = 1,000
  is('DCF 손 계산 1,200', V.dcf({ fcf0: 100, growth: 0.1, years: 2, terminalGrowth: 0, wacc: 0.1 }).enterpriseValue, 1200);
});

section('손으로 바꾼 DCF 가정의 기록', () => {
  const on = { unit: 'USD', finUnit: 'TWD', k: 0.03 }, off = { unit: 'TWD', finUnit: 'TWD', k: 1 };   // 환율이 있을 때, 받지 못했을 때
  const trip = (over, held, w, r) => V.readDcf(V.writeDcf(over, held, w.unit), r);
  eq('환율 없이 넣은 1조 TWD 는 환율이 돌아오면 300억 USD', trip({ fcf0: 1e12, growth: 0.1 }, null, off, on), { over: { fcf0: 3e10, growth: 0.1 }, held: null });
  const back = V.readDcf({ fcf0: 4e10, growth: 0.1, unit: 'USD' }, off);
  eq('USD 로 적은 금액은 환율이 없으면 쓰지 않고 들고 있음', back, { over: { growth: 0.1 }, held: { fcf0: 4e10, unit: 'USD' } });
  eq('그동안 다른 가정을 바꾸고 새 금액을 넣어도 적힌 금액은 그대로', V.writeDcf({ growth: 0.2, fcf0: 1e12, netDebt: 5 }, back.held, 'TWD'), { growth: 0.2, fcf0: 4e10, unit: 'USD' });
  eq('단위 없는 옛 기록은 재무제표 통화', [V.readDcf({ fcf0: 1e12, netDebt: -1e11 }, on).over, V.readDcf({ fcf0: 1e12 }, off).over], [{ fcf0: 3e10, netDebt: -3e9 }, { fcf0: 1e12 }]);
  eq('환율 없이 고친 옛 기록도 TWD 로 남음', V.writeDcf({ fcf0: 1e12, growth: 0.1 }, null, 'TWD'), { fcf0: 1e12, growth: 0.1, unit: 'TWD' });
  eq('펜스 종목: 같은 단위는 그대로, 옛 기록(GBP)은 100배', [V.readDcf({ fcf0: 7, unit: 'GBp' }, { unit: 'GBp', finUnit: 'GBP', k: 100 }).over, V.readDcf({ fcf0: 7 }, { unit: 'GBp', finUnit: 'GBP', k: 100 }).over], [{ fcf0: 7 }, { fcf0: 700 }]);
  eq('바꾼 것이 없으면 빈 기록', [V.writeDcf({}, null, 'USD'), V.readDcf({}, on), V.readDcf(null, on)], [{}, { over: {}, held: null }, { over: {}, held: null }]);
  eq('금액이 없으면 단위가 달라도 들고 있을 것이 없음', V.readDcf({ growth: 0.1, interest: false, unit: 'USD' }, off), { over: { growth: 0.1, interest: false }, held: null });
});

// ---------------------------------------------------------------- 주식 수 기준
section('주식 수 기준', () => {
  const brk = V.shareBasisCheck(1418900 * 571.489990234375, 1260862822299, V.KNOWN_CLASS['BRK-B']);
  eq('버크셔 B주: 재면 1,555분의 1이지만 정관의 1,500을 씀', [brk.status, brk.factor, brk.official, Math.round(1 / brk.ratio)], ['adjusted', 1 / 1500, true, 1555]);
  const f = { annual: {}, quarterly: { OrdinarySharesNumber: P({ '2026-09-30': 1418900 }) }, trailing: { NetIncome: P({ '2026-09-30': 7.708e10 }) } }, r = V.buildRatios(f, 571.49, { shareFactor: brk.factor });
  is('버크셔 B주의 PER: 571.49 × 1,418,900 × 1,500 ÷ 770.8억', r.byKey.per, (571.49 * 1418900 * 1500) / 7.708e10); check('15~17배', r.byKey.per > 15 && r.byKey.per < 17);
  const un = V.shareBasisCheck(1, 1555); check('정관 비율을 모르면 정수로 맞추지 않고 잰 비율 그대로(어림값)', un.status === 'adjusted' && un.approx && near(un.factor, 1 / 1555) && !un.rounded);
  const m = V.shareBasisCheck(5.5, 1); check('5.5배: 가까운 정수라고 하지 않고 잰 비율로', m.status === 'adjusted' && m.factor === 5.5 && m.approx && !m.rounded, JSON.stringify(m));
  eq('기준 경계', [0.91, 1.09, 0.85, 1.2, 1.3, 2.05, 0.5, 4.3, 3.5, 4.45, 5.9, 8.1].map((x) => { const c = V.shareBasisCheck(x * 100, 100); return [c.status, c.factor, !!c.far]; }),
    [['ok', 1, false], ['ok', 1, false], ['gap', 1, false], ['gap', 1, false], ['gap', 1, true], ['adjusted', 2, false], ['adjusted', 0.5, false], ['adjusted', 4, false], ['gap', 1, true], ['gap', 1, true], ['adjusted', 6, false], ['adjusted', 8, false]]);
});

// ---------------------------------------------------------------- 액면분할과 떼어 내기
section('분할과 떼어 내기', () => {
  const S = (d, num, den) => ({ t: ts(d), num, den }), kind = (n, d) => V.splitInfo(S('2020-01-01', n, d)).kind;
  eq('주식 수가 바뀐 일', [[2, 1], [3, 2], [1, 8], [1, 1000], [1.05, 1], [103, 100], [21, 20], [1500, 1000], [4000, 1000]].map(([a, b]) => kind(a, b)), Array(9).fill('split'));
  eq('떼어 내면서 고친 주가 비율', [[1281, 1000], [1253, 1000], [1324, 1000], [2376, 1000], [10000, 4798], [10000, 9947]].map(([a, b]) => kind(a, b)), Array(6).fill('spinoff'));
  eq('섞인 것·잘못된 것', [kind(1907, 2000), V.splitInfo(null).kind, V.splitInfo({ num: 0, den: 1 }).kind], ['mixed', 'none', 'none']);
  eq('구글 C주 배분 1998:1000 은 2배', [V.splitInfo(S('2014-04-03', 1998, 1000)).kind, V.shareFactorOf(S('2014-04-03', 1998, 1000)), kind(2010, 1000) === 'split' && V.shareFactorOf(S('2014-04-03', 2010, 1000)) === 2, kind(2011, 1000)], ['split', 2, true, 'spinoff']);
  is('구글 2011년 29.76 → 0.744(2배, 20배)', 29.76 / V.epsShareFactor('2014-02-12', [S('2014-04-03', 1998, 1000), S('2022-07-18', 20, 1)], null).factor, 0.744);
  const GE = [S('2019-02-26', 104, 100), S('2021-08-02', 1, 8), S('2023-01-04', 1281, 1000), S('2024-04-02', 1253, 1000)], f = (d) => V.epsShareFactor(d, GE, null).factor;
  is('GE 2020년에 낸 값: 1:8 병합만(주당 0.50 → 4.00)', 0.5 / f('2020-02-24'), 4); eq('GE 2022·2024년에 낸 값은 그대로', [f('2022-02-11'), f('2024-02-02')], [1, 1]);
  eq('주식 수에도 떼어 내기 비율은 쓰지 않음', V.splitAdjustedShares({ date: '2022-12-31', value: 1000 }, GE), 1000); eq('진짜 분할은 반영', V.splitAdjustedShares({ date: '2023-12-31', value: 10 }, [S('2024-06-10', 10, 1)]), 100);
  // 하니웰 2026-06-29: 1907:2000. 발행 주식 317,358,518 ÷ 희석 평균 642,800,000 = 0.494 → 2:1 병합
  const hon = [S('2025-10-30', 1061, 1000), S('2026-06-29', 1907, 2000)], facts = { sharesOutstanding: { date: '2026-09-30', value: 317358518 }, series: { sharesDiluted: [{ date: '2024-12-31', filed: '2026-02-17', value: 655300000 }, { date: '2025-12-31', filed: '2026-02-17', value: 642800000 }] } }, h = V.epsShareFactor('2026-02-17', hon, facts);
  eq('하니웰: 주식 수로 재서 1/2', [h.factor, h.unclear], [0.5, false]); is('2025년 주당순이익 7.36 → 14.72', 7.36 / h.factor, 14.72);
  eq('잴 주식 수가 없으면 모른다고 함', [V.epsShareFactor('2026-02-17', hon, {}).factor, V.epsShareFactor('2026-02-17', hon, {}).unclear], [1, true]);
  eq('회계연도 이름표(존슨앤드존슨·엔비디아)', ['2021-01-03', '2022-01-02', '2023-01-01', '2023-12-31', '2025-12-28', '2026-01-25'].map(V.fiscalYear), ['2020', '2021', '2022', '2023', '2025', '2026']);
});

// ---------------------------------------------------------------- 배당
section('배당 12개월', () => {
  const now = ts('2026-12-10'), D = (list, amount = 1) => list.map((d) => ({ t: ts(d), amount })), n = (l) => V.ttmDividends(D(l), now).n;
  eq('분기 배당: 작년 배당락일이 365일 안쪽이어도 4회', n(['2025-12-12', '2026-03-06', '2026-06-05', '2026-09-04', '2026-12-04']), 4);
  eq('분기 배당: 올해 것이 아직이면 작년 것을 세어 4회(370일 전)', n(['2025-12-05', '2026-03-06', '2026-06-05', '2026-09-04']), 4);
  // 날마다 세어도 늘 4회(배당락일이 해마다 ±4일 움직이는 3년)
  const q = []; for (let i = 0; i < 16; i++) q.push({ t: ts('2023-02-08') + Math.round(i * 91.3125 + [0, 3, -4, 2, -2, 4, 1][i % 7]) * 86400, amount: 0.25 });
  const c = new Set(), m = []; for (let d = ts('2024-06-01'); d < ts('2026-10-01'); d += 86400) c.add(V.ttmDividends(q, d).n); eq('분기 배당은 날마다 4회', [...c], [4]);
  for (let y = 2023; y <= 2026; y++) for (let k = 1; k <= 12; k++) m.push({ t: ts(`${y}-${String(k).padStart(2, '0')}-${String(26 + (k % 3)).padStart(2, '0')}`), amount: 0.1 });
  const cm = new Set(); for (let d = ts('2025-01-05'); d < ts('2026-12-20'); d += 86400) cm.add(V.ttmDividends(m, d).n); eq('월 배당은 날마다 12회', [...cm].sort(), [12]);
  check('배당을 멈춘 회사는 비움', Number.isNaN(V.ttmDividends(D(['2024-05-06', '2024-08-07'], 0.125), now).sum));
  is('특별 배당도 더함', V.ttmDividends([...D(['2026-03-06', '2026-06-05', '2026-09-04', '2026-12-04'], 1), { t: ts('2026-07-01'), amount: 15 }], now).sum, 19);
});

// ---------------------------------------------------------------- 피오트로스키·알트만·동종 비교
section('건전성 점수', () => {
  const bits = (x) => x.items.map((t) => (t.pass === null ? '-' : +t.pass)).join(''), turn = Object.fromEntries(Object.entries(base).map(([k, [a, b]]) => [k, y2(b.value, a.value)])), F = (o = {}) => V.piotroski({ annual: { ...base, ...o } });
  eq('좋아진 해 9 / 9', [F().score, F().known, bits(F()), F().date], [9, 9, '111111111', '2025-12-31']); { const b = V.piotroski({ annual: turn }); eq('나빠진 해 4 / 9', [b.score, b.known, bits(b)], [4, 9, '110100100']); }
  eq('매출총이익률 30% → 29.1% 이면 그 항목만 미달', bits(F({ GrossProfit: y2(300, 320) })), '111111101'); eq('주식을 1% 더 찍음', bits(F({ OrdinarySharesNumber: y2(100, 101) })), '111111011');
  eq('적자·현금 유출', bits(F({ NetIncome: y2(80, -10), OperatingCashFlow: y2(90, -20) })).slice(0, 4), '0000');
  const { GrossProfit, TotalDebt, ...rest } = base, c = V.piotroski({ annual: rest }); eq('없는 항목은 세지 않음', [c.score, c.known, bits(c)], [7, 7, '1111-11-1']);
  eq('한 해만 있으면 없음', [V.piotroski({ annual: { ...base, NetIncome: [base.NetIncome[1]] } }), V.piotroski({ annual: {} })], [null, null]);
  eq('한 해 앞 값이 빠진 항목은 더 옛날 값과 견주지 않음', bits(F({ TotalDebt: P({ '2023-12-31': 900, '2025-12-31': 200 }) })), '1111-1111');
  // 삼성전자(억 주): 연간 59.401 → 66.302, 분기 57.926 으로 되돌아감. 현대차(만 주) 20,495 → 26,155, 분기 20,275. 정말 늘린 곳은 되돌아가지 않는다
  const sh = (a, b, q, symbol = '005930.KS') => ({ symbol, annual: { ...base, OrdinarySharesNumber: y2(a, b) }, quarterly: { OrdinarySharesNumber: P(q) } });
  const ss = sh(59.401, 66.302, { '2025-09-30': 58.282, '2025-12-31': 66.302, '2026-03-31': 57.926, '2026-06-30': 65.666 }), hd = sh(20495, 26155, { '2025-12-31': 26155, '2026-03-31': 20275 }), real = sh(100, 115, { '2025-12-31': 115, '2026-03-31': 115.2 });
  eq('주식 수 기준이 바뀐 곳은 판정하지 않음', [ss, hd, real].map((x) => bits(V.piotroski(x))[6]), ['-', '-', '0']); check('까닭을 적음', /기준이 바뀌어/.test(V.piotroski(ss).items[6].why) && V.piotroski(ss).known === 8);
  // 정말로 바뀐 것: 연말 앞의 분기가 한 해 앞 값에 가까운 것은 당연하다. 슈퍼마이크로(백만 주, 2026-06-30 결산), 보다폰(백만 주, 자사주를 조금씩 소각), 4분기에 늘린 곳
  const smci = { annual: { ...base, OrdinarySharesNumber: y2(594.137, 656.882) }, quarterly: { OrdinarySharesNumber: P({ '2024-12-31': 594.137, '2025-03-31': 596.8, '2025-06-30': 598.9, '2025-09-30': 601.4, '2025-12-31': 656.882, '2026-03-31': 659.2 }) } };
  const vod = sh(24970, 23090, { '2024-12-31': 24970, '2025-06-30': 23990, '2025-12-31': 23090 }), late = sh(100, 115, { '2024-12-31': 100, '2025-03-31': 100, '2025-06-30': 100, '2025-09-30': 100, '2025-12-31': 115 }), buy = sh(100, 93, { '2024-12-31': 100, '2025-03-31': 98, '2025-06-30': 96, '2025-09-30': 95, '2025-12-31': 93 });
  for (const symbol of ['005930.KS', 'SMCI']) eq(`정말로 늘거나 준 주식은 판정함(${symbol})`, [smci, vod, late, buy].map((x) => [V.shareBasisSwitch({ ...x, symbol }), bits(V.piotroski({ ...x, symbol }))[6]]), [[false, '0'], [false, '1'], [false, '0'], [false, '1']]);
  // 연말이 오기 전에 벗어났다가 돌아온 때도 잡는다(삼성전자가 2026년 말에도 같은 일을 되풀이하면)
  eq('연말 앞에서 돌아온 것도 기준이 바뀐 것', V.shareBasisSwitch(sh(66.302, 57.9, { '2025-03-31': 57.926, '2025-06-30': 65.666, '2025-09-30': 65.119 })), true);
  eq('다른 나라 종목에는 쓰지 않음(엑슨모빌처럼 늘렸다가 되사들이는 곳)', V.shareBasisSwitch({ ...hd, symbol: 'XOM' }), false);
  eq('우선주 수만큼 늘었으면 기준이 바뀐 것', V.shareBasisSwitch({ symbol: '051910.KS', annual: { OrdinarySharesNumber: y2(100, 112), ShareIssued: y2(100, 112), PreferredSharesNumber: y2(13, 13) } }), true);
  eq('주당순이익 채우기: 순이익 ÷ 주식 수, 기준이 바뀐 곳은 채우지 않음', [V.fillEps({ annual: base }).fund.annual.DilutedEPS.map((p) => p.value), V.fillEps(ss).made], [[0.8, 1], false]);
  // LG전자(백만 주): 연간 162.9 → 162.6, 분기 162.6 → 179.4. 연간만 채우고 분기는 비운 까닭을 남긴다
  const lg = { symbol: '066570.KS', annual: { NetIncome: y2(80, 100), OrdinarySharesNumber: y2(162.9, 162.6) }, quarterly: { NetIncome: P({ '2026-03-31': 10, '2026-06-30': 10 }), OrdinarySharesNumber: P({ '2026-03-31': 162.6, '2026-06-30': 179.4 }) } }, f = V.fillEps(lg).fund;
  eq('주식 수가 뛴 기간 종류만 채우지 않음', [f.annual.DilutedEPS.length, f.quarterly.DilutedEPS, f.epsHeld, lg.epsHeld], [2, undefined, ['quarterly'], undefined]);
  eq('한국 밖 종목은 주식이 늘었어도 채움: 100 ÷ 656.882', V.fillEps({ ...smci, symbol: 'SMCI' }).fund.annual.DilutedEPS[1].value, 100 / 656.882);

  const Z = (re, eb) => ({ annual: { TotalAssets: y2(1, 1000), TotalLiabilitiesNetMinorityInterest: y2(1, 500), WorkingCapital: y2(1, 100), RetainedEarnings: y2(1, re), EBIT: y2(1, eb), TotalRevenue: y2(1, 1100) } });
  is('Z = 0.12 + 0.28 + 0.495 + 2.4 + 1.1 = 4.395', V.altmanZ(Z(200, 150), 2000).z, 4.395); eq('Z 구간', [V.altmanZ(Z(200, 150), 2000).zone, V.altmanZ(Z(200, 150), 300).zone, V.altmanZ(Z(-500, 0), 300).zone], ['안전 구간', '회색 구간', '주의 구간']);
  // 경계: 0.12 + 0.14 + 0.33 + 1.1 = 1.69 에 0.6 × 시가총액 ÷ 500 을 더한다. 175 → 1.90, 50 → 1.75, 1000 → 2.89, 1100 → 3.01
  eq('Z 구간의 경계', [175, 50, 1000, 1100].map((m) => { const r = V.altmanZ(Z(100, 100), m); return [r.z.toFixed(2), r.zone]; }), [['1.90', '회색 구간'], ['1.75', '주의 구간'], ['2.89', '회색 구간'], ['3.01', '안전 구간']]);
  eq('Z: 자료가 없거나 날짜가 다르면 없음', [V.altmanZ({ annual: {} }, 1), V.altmanZ({ annual: { ...Z(200, 150).annual, EBIT: P({ '2023-12-31': 150 }) } }, 2000)], [null, null]);
  // 분기 재무상태표(1,000 → 2,000 으로 커짐)와 최근 12개월 손익이 있으면 그것을 쓴다: 1.2×0.1 + 1.4×0.3 + 3.3×0.2 + 0.6×2 + 1.0 = 3.4
  const zb = Z(200, 150), later = { annual: zb.annual, quarterly: { TotalAssets: P({ '2026-03-31': 2000, '2026-06-30': 9000 }), TotalLiabilitiesNetMinorityInterest: P({ '2026-03-31': 1000 }), WorkingCapital: P({ '2026-03-31': 200 }), RetainedEarnings: P({ '2026-03-31': 600 }) }, trailing: { EBIT: P({ '2026-06-30': 400 }), TotalRevenue: P({ '2026-06-30': 2000 }) } }, zl = V.altmanZ(later, 2000);
  is('Z: 네 값이 모두 있는 가장 최근 분기와 최근 12개월', zl.z, 3.4); eq('두 기준일을 함께 줌', [zl.date, zl.flowDate, /최근 12개월/.test(zl.flowBasis)], ['2026-03-31', '2026-06-30', true]);
  is('그레이엄 수 √(22.5 × 4 × 10) = 30', V.grahamNumber(4, 10), 30); eq('그레이엄: 음수면 없음', [V.grahamNumber(-4, 10), V.grahamNumber(4, -10)].map(Number.isNaN), [true, true]);
});
section('우선주의 회사 전체 값, 할인율이 빈 때', () => {
  // 보통주 900주 + 우선주 100주, 우선주 50원·보통주 100원. 순이익 1,000, 순차입금 1,000, EBITDA 5,000, 잉여현금흐름 2,000
  const y = (v) => P({ '2025-12-31': v }), fund = { annual: { NetIncome: y(1000), TotalRevenue: y(10000), EBITDA: y(5000), FreeCashFlow: y(2000), StockholdersEquity: y(20000), TotalAssets: y(40000), TotalDebt: y(3000), CashAndCashEquivalents: y(2000), OrdinarySharesNumber: y(1000) } };
  const own = V.buildRatios(fund, 50), pref = V.buildRatios(fund, 50, { capPrice: 100 }), none = V.buildRatios(fund, 50, { capPrice: NaN }), k = pref.byKey;
  eq('PER·PBR 은 이 종목의 주가로(50 ÷ 1, 50 ÷ 20)', [k.per, k.pbr, none.byKey.per, own.byKey.per], [50, 2.5, 50, 50]);
  eq('회사 전체의 값은 보통주 주가로: 시가총액 10만, EV 10.1만', [pref.companyCap, pref.enterpriseValue, k.evEbitda, k.pfcf, k.fcfYield], [100000, 101000, 20.2, 50, 0.02]); eq('우선주 주가로 내던 값(절반)', [own.enterpriseValue, own.companyCap], [51000, 50000]);
  eq('보통주 주가를 모르면 그것들만 비움', [none.companyCap, none.byKey.evEbitda, none.byKey.pfcf, none.byKey.fcfYield, none.byKey.psr].map((x) => (Number.isNaN(x) ? '-' : x)), ['-', '-', '-', '-', 5]);
  check('할인율이 숫자가 아니면 그렇다고 적음', /할인율 값이 없습니다/.test(V.dcf({ fcf0: 100, wacc: NaN }).error) && /커야/.test(V.dcf({ fcf0: 100, wacc: 0.02 }).error));
});
section('동종 비교', () => {
  const R = (per, pbr, psr, evEbitda, pfcf) => ({ ratios: { byKey: { per, pbr, psr, evEbitda, pfcf } } }), t = { shares: 10, sameCurrency: true, netIncome: 50, revenue: 400, equity: 200, ebitda: 80, netDebt: 60, fcf: 30, byKey: {} }, peers = [R(10, 1, 2, 5, 12), R(20, 3, 4, 7, 18), R(NaN, 2, 3, 9, 15)];
  eq('중앙값 15·3·2·7·15 로 본 주당 가치', V.comps({ ratios: t }, peers).implied.map((x) => x.perShare), [75, 120, 40, 50, 45]);
  eq('PER·PBR 은 보통주 몫에 곱함', V.comps({ ratios: { ...t, netIncomeCommon: 40, equityCommon: 150 } }, peers).implied.map((x) => x.perShare), [60, 120, 30, 50, 45]);
  const big = V.comps({ ratios: t }, [R(10, 1, 2, 5, 262.4)]); eq('지나치게 큰 중앙값은 곱하지 않고 알림', [big.implied.length, big.extreme.map((x) => [x.name, x.multiple, x.max])], [4, [['P/FCF', 262.4, 100]]]);
  const lone = V.comps({ ratios: t }, [60, NaN, NaN, NaN, NaN].map((x, i) => R(x, i + 1, 2, 5, 12))); eq('배수마다 쓴 회사 수: PER 은 다섯 가운데 한 곳', [lone.counts.per, lone.counts.pbr, lone.implied[0].n, lone.implied[0].basis, lone.implied[2].basis], [1, 5, 1, 'PER 60.0배 (5곳 가운데 1곳)', 'PBR 3.0배']);
  eq('통화를 맞추지 못했으면 없음', V.comps({ ratios: { ...t, sameCurrency: false } }, peers).implied, []);
});

// ---------------------------------------------------------------- SEC 분기 값, 성장률, 공시 목록, 비교할 회사
section('SEC 분기 값', () => {
  const day = (d) => ({ date: d }), F = (filed, o) => Object.entries(o).map(([d, value]) => ({ ...day(d), value, filed }));
  // 애플 2025 회계연도(단위 십억 달러): 124.3 + 95.359 + 94.036, 연간 416.161 → 4분기 102.466. 주당순이익 7.46 − 2.40 − 1.65 − 1.57 = 1.84
  const Q = { '2024-12-28': 124.3, '2025-03-29': 95.359, '2025-06-28': 94.036 }, E = { '2024-12-28': 2.4, '2025-03-29': 1.65, '2025-06-28': 1.57 };
  const facts = { quarterly: { revenue: F('2026-01-30', Q), epsDiluted: F('2026-01-30', E) }, series: { revenue: F('2025-10-31', { '2024-09-28': 391.035, '2025-09-27': 416.161 }), epsDiluted: F('2025-10-31', { '2025-09-27': 7.46 }) } };
  const r = V.secQuarters(facts, []).rows, q4 = r[r.length - 1];
  eq('줄: 세 분기와 계산한 4분기(앞 분기가 없는 2024년은 만들지 않음)', r.map((x) => x.date), ['2024-12-28', '2025-03-29', '2025-06-28', '2025-09-27']);
  is('4분기 매출 102.466', q4.revenue, 102.466); is('4분기 주당순이익 1.84', q4.epsDiluted, 1.84); eq('계산한 값만 표시', [q4.made, r[0].made], [{ revenue: true, epsDiluted: true }, {}]);
  eq('분할을 모르면 주당순이익 4분기는 만들지 않음', V.secQuarters(facts, null).rows.map((x) => x.epsDiluted), [2.4, 1.65, 1.57, undefined]);
  // 4:1 분할이 세 분기를 보고한 뒤, 연간 보고 앞에 있었다: 분기 12·8·8 → 3·2·2, 연간은 이미 분할 뒤 값 10 → 4분기 3. 맞추지 않고 빼면 −18 이 된다
  const sp = { quarterly: { epsDiluted: F('2020-07-31', { '2019-12-28': 12, '2020-03-28': 8, '2020-06-27': 8 }) }, series: { epsDiluted: F('2020-10-30', { '2020-09-26': 10 }) } };
  eq('액면분할을 먼저 맞추고 뺌', V.secQuarters(sp, [{ t: ts('2020-08-31'), num: 4, den: 1 }]).rows.map((x) => x.epsDiluted), [3, 2, 2, 3]);
  const own = { ...facts, quarterly: { revenue: F('2026-01-30', { ...Q, '2025-09-27': 102.5 }) } }; eq('따로 보고한 4분기가 있으면 그 값', [V.secQuarters(own, []).rows[3].revenue, V.secQuarters(own, []).rows[3].made], [102.5, {}]);
  const hole = { ...facts, quarterly: { revenue: F('2026-01-30', { '2024-12-28': 124.3, '2025-06-28': 94.036 }) } }; eq('빠진 분기가 있으면 만들지 않음', V.secQuarters(hole, []).rows.length, 2);
  const tagMix = { ...facts, series: { revenue: F('2025-10-31', { '2025-09-27': 300 }) } }; eq('매출 4분기가 0 이하로 나오면(뜻이 다른 항목) 버림', V.secQuarters(tagMix, []).rows.length, 3);
  const mixed = V.secQuarters({ quarterly: { epsDiluted: F('2026-02-17', { '2025-09-30': 2 }) }, series: {} }, [{ t: ts('2026-06-29'), num: 1907, den: 2000 }]); eq('맞출 수 없는 주당순이익은 비우고 알림', [mixed.rows, mixed.unclear], [[], true]);
  eq('자료가 없으면 빈 줄', [V.secQuarters({}, []).rows, V.secQuarters(null, null).rows], [[], []]);
});
section('SEC 분기 값이 연간과 맞지 않는 해', () => {
  // 해마다 q = [앞 세 분기, 4분기(null 이면 보고하지 않음)], 연간 값
  const mk = (years) => { const quarterly = { revenue: [], netIncome: [] }, series = { revenue: [], netIncome: [] };
    for (const [y, a, q] of years) { q.forEach((value, i) => { if (value !== null) quarterly.revenue.push({ date: `${y}-${['03-31', '06-30', '09-30', '12-31'][i]}`, value }); if (i < 3) quarterly.netIncome.push({ date: `${y}-${['03-31', '06-30', '09-30'][i]}`, value: 1 }); }); series.revenue.push({ date: `${y}-12-31`, value: a }); series.netIncome.push({ date: `${y}-12-31`, value: 5 }); }
    return { quarterly, series }; };
  const run = (years) => { const r = V.secQuarters(mk(years), []); return { odd: r.odd.map((d) => d.slice(0, 4)), at: (d, k = 'revenue') => (r.rows.find((x) => x.date === d) || {})[k] }; };
  const N = null, flat = (y, s = 23) => [y, s * 4, [s, s, s, s]];
  // 존슨앤드존슨(십억 달러): 2021년 연간만 78.74 로 고쳐 적음. 앞 세 분기 22.3 + 23.3 + 23.3 을 빼면 9.84
  const jnj = run([flat(2019, 20.5), [2020, 82.6, [20.7, 18.3, 21.1, N]], [2021, 78.74, [22.3, 23.3, 23.3, N]], flat(2022), flat(2023, 21.3)]);
  eq('연간만 고쳐 적은 해: 계산한 4분기를 모두 비우고 알림', [jnj.odd, jnj.at('2021-12-31'), jnj.at('2021-12-31', 'netIncome'), jnj.at('2021-09-30')], [['2021'], undefined, undefined, 23.3]);
  is('다른 해의 계산한 4분기는 그대로: 82.6 − 60.1', jnj.at('2020-12-31'), 22.5); eq('순이익의 4분기도', jnj.at('2020-12-31', 'netIncome'), 2);
  // GE 2015년: 분기 2.87 + 2.69 + 2.66 + 2.58 = 10.8, 연간 117.39
  const ge = run([[2015, 117.39, [2.87, 2.69, 2.66, 2.58]], [2016, 119.47, [27.84, 33.49, 29.27, 2.65]]]);
  eq('분기 합이 연간과 크게 다르면 그 해 분기 매출을 비움', [ge.odd, ge.at('2015-06-30'), ge.at('2016-03-31'), ge.at('2015-06-30', 'netIncome')], [['2015', '2016'], undefined, undefined, 1]);
  // 해마다 한 분기에 몰리는 곳은 버리지 않는다: 인튜이트(마지막 분기가 나머지 평균의 0.5배), 세금 신고 회사(9배)
  const part = (r) => [2018, 2019, 2020, 2021, 2022].map((y, i) => [y, 30 + 10 * r * [1, 0.95, 1.05, 1.1, 1][i], [10, 10, 10, N]]);
  eq('계절을 타는 회사는 그대로', [0.5, 9].map((r) => run(part(r)).odd), [[], []]); is('그 4분기', run(part(0.5)).at('2022-12-31'), 5);
  eq('급히 크는 회사도 그대로(엔비디아 1.71배, 앞뒤 해 1.29·1.38배)', run([[2022, 41.9, [10, 10, 10, N]], [2023, 47.1, [10, 10, 10, N]], [2024, 42.9, [10, 10, 10, N]], [2025, 43.8, [10, 10, 10, N]]]).odd, []);
  eq('견줄 해가 적어도 4분기가 나머지 평균의 0.7~1.5배를 벗어나면 비움(하니웰 2023년 0.64배)', run([[2022, 40.5, [10, 10, 10, N]], [2023, 36.4, [10, 10, 10, N]], [2024, 40.8, [10, 10, 10, N]]]).odd, ['2023']);
  // 구글 2012년: 0.86배. 크기만으로는 멀쩡해 보이지만 다른 해는 1.13~1.21배로 고르다
  eq('고른 회사에서 혼자 어긋난 해', run([1.18, 1.21, 1.16, 0.86, 1.18, 1.13, 1.19].map((r, i) => [2009 + i, 30 + 10 * r, [10, 10, 10, N]])).odd, ['2012']);
  // 네 분기를 다 보고했고 합이 연간과 같으면, 한 분기가 크게 달라도 회사가 보고한 값이다(H&R 블록 2014년 16.7배)
  eq('합이 맞는 보고 값은 건드리지 않음', run([[2013, 120, [10, 10, 10, 90]], [2014, 197, [10, 10, 10, 167]], [2015, 120, [10, 10, 10, 90]]]).odd, []);
});
section('연평균 성장률과 공시 목록', () => {
  const s = P({ '2015-12-31': 100, '2020-12-31': 200, '2024-12-31': 300, '2025-12-31': 400 });
  is('5년: 200 → 400', V.yearsCagr(s, 5), 2 ** 0.2 - 1); is('10년: 100 → 400', V.yearsCagr(s, 10), 4 ** 0.1 - 1); eq('그 해 값이 없거나 적자면 없음', [V.yearsCagr(s, 3), V.yearsCagr(P({ '2020-12-31': -1, '2025-12-31': 4 }), 5), V.yearsCagr([], 5)].map(Number.isNaN), [true, true, true]);
  is('52주 회계연도(날짜가 며칠 다름)', V.yearsCagr(P({ '2021-01-03': 1, '2025-12-28': 32 }), 5), 1);
  const f = (form, filed, url) => ({ form, filed, url: `https://www.sec.gov/Archives/edgar/data/${url}` });
  const a = [f('10-K', '2026-01-02', '1/000000000126000001/a.htm'), f('8-K', '2015-11-01', '1/000000000115000009/b.htm')], b = [f('8-K', '2015-11-01', '2/0000000001-15-000009.txt'), f('10-K405', '1999-03-01', '1/0000000001-99-000003.txt')];
  eq('같은 접수 번호는 한 번만, 최근 것부터', V.mergeFilings(a, b).map((x) => x.form), ['10-K', '8-K', '10-K405']); eq('순서가 바뀌어도 날짜순', V.mergeFilings(b, a).map((x) => x.filed), ['2026-01-02', '2015-11-01', '1999-03-01']);
});
section('비교할 회사', () => {
  const R = (s, name, cap, country = 'United States') => [s, name, 1, 0, 1, cap, 'T', 'I', country, 1];
  eq('이름 앞부분', ['Alphabet Inc.', 'Alphabet Inc. Class C Capital Stock', 'Bank of America Corporation', 'Bank of New York Mellon Corporation (The)', 'Liberty Media Corporation Series C'].map(V.companyKey), ['alphabet', 'alphabet', 'bank america', 'bank new york', 'liberty media']);
  // 크기 100 인 회사: 10~1,000 안에서 미국 회사를 크기가 가까운 순서로, 그다음 외국 회사
  const rows = [R('FAR', 'Far', 5), R('ADR', 'Foreign', 100, 'Taiwan'), R('B', 'Bee', 300), R('A', 'Aye', 90), R('A2', 'Aye Class B', 95), R('ME2', 'Self Inc. Class C', 100), R('C', 'Cee', 900)];
  eq('크기 안: 미국 먼저, 같은 회사의 다른 주식과 자기 회사는 뺌', V.pickPeers(rows, 100, { not: ['Self Corp'] }), ['A2', 'B', 'C', 'ADR']);
  eq('n 곳까지만', V.pickPeers(rows, 100, { not: ['Self'], n: 2 }), ['A2', 'B']);
  eq('크기 맞는 곳이 모자라면 least 까지만 채움', V.pickPeers([R('A', 'a1', 1), R('B', 'b1', 2), R('C', 'c1', 3), R('D', 'd1', 4), R('E', 'e1', 5)], 1000), ['E', 'D', 'C', 'B']);
  eq('least 0 이면 채우지 않음', V.pickPeers([R('A', 'a1', 1)], 1000, { least: 0 }), []); eq('빈 입력·시가총액 없음', [V.pickPeers(null, 1), V.pickPeers(rows, NaN)], [[], []]);
});

// ---------------------------------------------------------------- 자료 모으기(views/common.js): 가짜 서버로 펜스·환율·성장률 글까지 이어서 본다
const day0 = Math.floor(Date.now() / 86400000) * 86400, RATE = 0.03;
const chart = (symbol, price, currency) => { const n = 5, t = Array.from({ length: n }, (_, i) => day0 - (n - i) * 86400), f = () => Array(n).fill(price); return { symbol, t, o: f(), h: f(), l: f(), c: f(), v: f(), adj: null, dividends: [], splits: [], interval: '1d', meta: { symbol, currency, instrumentType: /=X$/.test(symbol) ? 'CURRENCY' : 'EQUITY', exchangeTimezoneName: 'UTC', gmtoffset: 0 } }; };
// 순이익 100, 자기자본 500, 잉여현금흐름 110, 이자비용 20, 이자수익 50, 보통주 100주
const fin = (symbol, currency, o = {}) => ({ symbol, currency, quarterly: {}, trailing: {}, partial: false, annual: { ...base, StockholdersEquity: y2(400, 500), FreeCashFlow: y2(50, 110), InterestExpense: y2(10, 20), InterestIncome: y2(10, 50), CashAndCashEquivalents: y2(1, 50), ...o } });
const DATA = { 'TSCO.L': [1500, 'GBp', fin('TSCO.L', 'GBP')], 'TWX.DE': [60, 'USD', fin('TWX.DE', 'TWD')], 'NOFX.DE': [60, 'USD', fin('NOFX.DE', 'ZZZ')], 'NOREV.DE': [60, 'EUR', fin('NOREV.DE', 'EUR', { TotalRevenue: [], InterestExpense: [] })], 'ONE.DE': [60, 'EUR', fin('ONE.DE', 'EUR', { InterestIncome: [], TotalRevenue: P({ '2022-12-31': 100, '2023-12-31': 150, '2024-12-31': 90, '2025-12-31': 133.1 }) })] };
globalThis.fetch = (url) => {
  const q = Object.fromEntries((url.split('?')[1] || '').split('&').map((x) => x.split('=').map(decodeURIComponent))), s = q.symbol, d = DATA[s];
  const body = /\/chart/.test(url) ? (d ? chart(s, d[0], d[1]) : s === 'TWDUSD=X' ? chart(s, RATE, 'USD') : null) : /\/fundamentals/.test(url) && d ? d[2] : null;
  return Promise.resolve({ ok: !!body, status: body ? 200 : 502, json: () => Promise.resolve(body || { error: { message: '없음' } }) });
};
const load = (s) => { const b = getBars(s, '1d', '5y'); return C.loadFundamentals(s, b); };
const wired = async () => {
  const p = await load('TSCO.L'), pk = p.ratios.byKey;
  // 1,500펜스 × 100주 = 1,500파운드. 순이익 100파운드
  eq('런던: 파운드 재무제표와 펜스 주가를 100배로 맞춤', [pk.per, pk.pbr, p.ratios.eps, p.ratios.marketCap / p.per, p.money, p.per, p.k, p.sameCurrency, p.fx], [15, 3, 100, 1500, 'GBP', 100, 100, true, null]);
  const t = await load('TWX.DE');
  is('대만달러 재무제표를 환율로 바꿈: 60 × 100 ÷ (100 × 0.03)', t.ratios.byKey.per, 2000); eq('쓴 환율을 남기고 추이 표는 원래 통화', [t.k, t.fx.rate, t.fx.from, t.fx.to, t.money, t.finCurrency, t.fund.annual.NetIncome[1].value, t.calc.annual.NetIncome[1].value], [RATE, RATE, 'TWD', 'USD', 'USD', 'TWD', 100, 100 * RATE]);
  const x = await load('NOFX.DE');
  eq('환율을 받지 못하면 시가총액 배수를 비우고 재무제표 통화로 둠', [x.sameCurrency, Number.isNaN(x.ratios.byKey.per), Number.isNaN(x.ratios.marketCap), x.k, x.per, x.money, !!x.fxError, x.ratios.byKey.netMargin], [false, true, true, 1, 1, 'ZZZ', true, 100 / 1100]);
  const dx = C.defaultDcf(x); check('그때 DCF 는 내지 않고 까닭을 적음', !dx.usable && /환율도 받지 못해/.test(dx.reason), dx.reason);
  const has = (d, re) => d.why.some((w) => re.test(w)), dt = C.defaultDcf(t), n = await load('NOREV.DE'), dn = C.defaultDcf(n), o = await load('ONE.DE'), d1 = C.defaultDcf(o);
  check('성장률 글: 매출 두 해면 한 해 성장률 10%', has(dt, /매출 한 해 성장률 10\.0%/) && near(dt.base.growth, 0.1), dt.why.join(' / '));
  check('성장률 글: 네 해가 있으면 3년 연평균 10%', has(d1, /매출 3년 연평균 성장률 10\.0%/) && near(d1.base.growth, 0.1), d1.why.join(' / '));
  check('성장률 글: 매출이 없으면 정해 둔 기본값', has(dn, /매출 자료가 없어 정해 둔 기본값 5%/) && dn.base.growth === 0.05 && !has(dn, /연평균/), dn.why.join(' / '));
  // 이자수익(50)이 이자비용(20)보다 많다: 110 − 30 × 0.79 = 86.3 (대만달러), × 0.03
  is('기준 잉여현금흐름은 이자를 뺀 값', dt.base.fcf0, 86.3 * RATE); check('빼는 때에는 뺐다고 적음', has(dt, /이자수익 .* − 이자비용 .*뺐습니다/) && !has(dt, /더했습니다/), dt.why[0]);
  check('더하는 때에는 더했다고 적음', d1.cash.adj > 0 && has(d1, /더했습니다/) && !has(d1, /뺐습니다/), d1.why[0]);
  const it = [C.dcfIntro(dt.cash, true), C.dcfIntro(dt.cash, false), C.dcfIntro(dn.cash, true)];
  eq('DCF 첫 글: 켬 · 끔 · 이자비용 자료 없음', it.map((s) => [/^이자를 내기 전의/.test(s), /빼지 않습니다/.test(s), /이자비용 자료가 없어/.test(s)]), [[true, true, false], [false, false, false], [false, false, true]]);
};

await wired().catch((e) => { fail++; fails.push(`자료 모으기: 예외 ${e && e.message}`); });
out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
