// 기관 보유·내부자 거래·실적 예상치·실적 달력 계산 검산. 기대값은 손으로 계산해 적었다.
// 실행: jsc -m tests/ownership.mjs  (macOS 에 들어 있는 JavaScriptCore) 또는 node tests/ownership.mjs
import * as O from '../web/js/lib/ownership.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const nearAbs = (a, b, tol) => Math.abs(a - b) <= tol;
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n')[0] : ''}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 2026-12-07 에 받은 실제 응답에서 옮겨 적은 값(애플)
const AAPL_SURPRISE = [{ quarter: 'Sep 2026', reported: '2026-11-02', eps: 2.05, consensus: 1.98, surprisePct: 3.54 }, { quarter: 'Jun 2026', reported: '2026-07-30', eps: 1.91, consensus: 1.88, surprisePct: 1.6 },
  { quarter: 'Mar 2026', reported: '2026-04-30', eps: 2.01, consensus: 1.92, surprisePct: 4.69 }, { quarter: 'Dec 2025', reported: '2026-01-29', eps: 2.84, consensus: 2.65, surprisePct: 7.17 }];
const AAPL_YEARLY = [{ end: 'Sep 2027', consensus: 9.45, high: 10.5, low: 8.34, n: 13, up: 1, down: 1 }, { end: 'Sep 2028', consensus: 10.41, high: 11.04, low: 8.57, n: 10, up: 1, down: 0 }];
const AAPL_HOLDERS = [{ name: 'Vanguard Group Inc', date: '2025-12-31', shares: 1426283914, change: 26856752, changePct: 1.919, valueK: 493308817 },
  { name: 'Blackrock, Inc.', date: '2026-09-30', shares: 1157077341, change: -5919598, changePct: -0.509, valueK: 400198340 },
  { name: 'Vanguard Capital Management Llc', date: '2026-09-30', shares: 955227784, change: -3880127, changePct: -0.405, valueK: 330384634 },
  { name: 'State Street Corp', date: '2026-09-30', shares: 622507478, change: 7377549, changePct: 1.199, valueK: 215306661 }];
const AAPL_POSITIONS = [{ key: 'increased', holders: 2694, shares: 278153775 }, { key: 'decreased', holders: 3437, shares: 227585424 }, { key: 'held', holders: 397, shares: 10660022115 },
  { key: 'total', holders: 6528, shares: 11165761314 }, { key: 'new', holders: 182, shares: 41070314 }, { key: 'soldOut', holders: 89, shares: 9350350 }];

section('날짜와 종목 기호', () => {
  check('달 번호: Sep 2026', O.monthIndex('Sep 2026') === 24320);            // 2026×12 + 8
  check('달 번호: Oct/2026', O.monthIndex('Oct/2026') === 24321);
  check('달 번호: 2026-12-09', O.monthIndex('2026-12-09') === 24323);
  check('달 번호: 2026-09', O.monthIndex('2026-09') === 24320);
  check('달 번호: 긴 달 이름', O.monthIndex('September 2026') === 24320);
  check('달 번호: 읽지 못하면 NaN', Number.isNaN(O.monthIndex('Q3 2026')) && Number.isNaN(O.monthIndex('')) && Number.isNaN(O.monthIndex(null)) && Number.isNaN(O.monthIndex('2026-13')));
  check('달 이름표', O.monthLabel(24320) === '2026-09' && O.monthLabel(24323) === '2026-12' && O.monthLabel(NaN) === '-');
  check('석 달 전', O.addMonths('2026-12-07', -3) === '2026-09-07');
  check('열두 달 전', O.addMonths('2026-12-07', -12) === '2025-12-07');
  check('해를 넘는 석 달 전', O.addMonths('2026-01-15', -3) === '2025-10-15');
  check('말일 맞춤(평년)', O.addMonths('2026-05-31', -3) === '2026-02-28');
  check('말일 맞춤(윤년)', O.addMonths('2024-05-31', -3) === '2024-02-29');
  check('석 달 뒤', O.addMonths('2026-11-30', 3) === '2027-02-28');
  check('잘못된 날짜는 null', O.addMonths('12/07/2026', -3) === null && O.addMonths(null, 1) === null);
  check('날짜 차이', O.dayDiff('2026-12-07', '2026-12-09') === 2 && O.dayDiff('2026-12-31', '2027-01-02') === 2 && O.dayDiff('2026-12-09', '2026-12-07') === -2 && Number.isNaN(O.dayDiff('x', '2026-12-07')));
  check('요일', O.weekdayKo('2026-12-07') === '월' && O.weekdayKo('2026-12-09') === '수' && O.weekdayKo('2026-12-13') === '일' && O.weekdayKo('') === '');
  check('이 컴퓨터 날짜', O.localIso(new Date(2026, 11, 7, 23, 59)) === '2026-12-07' && O.localIso(new Date(2026, 0, 5)) === '2026-01-05');
  // 미국 동부: 겨울(EST)은 UTC−5, 여름(EDT)은 UTC−4
  check('미국 동부 날짜: 겨울 자정 앞뒤', O.easternIso(new Date(Date.UTC(2026, 11, 8, 4, 59))) === '2026-12-07' && O.easternIso(new Date(Date.UTC(2026, 11, 8, 5, 0))) === '2026-12-08', `${O.easternIso(new Date(Date.UTC(2026, 11, 8, 4, 59)))}`);
  check('미국 동부 날짜: 여름 자정 앞뒤', O.easternIso(new Date(Date.UTC(2026, 6, 1, 3, 59))) === '2026-06-30' && O.easternIso(new Date(Date.UTC(2026, 6, 1, 4, 0))) === '2026-07-01', `${O.easternIso(new Date(Date.UTC(2026, 6, 1, 3, 59)))}`);
  check('기호 맞춤', O.normSym(' brk-b ') === 'BRK.B' && O.normSym('AAPL') === 'AAPL' && O.normSym(null) === '');
  check('야후 표기로', O.yahooSym('LEN.B') === 'LEN-B' && O.yahooSym('hei.a') === 'HEI-A' && O.yahooSym('AVGO') === 'AVGO');
});

section('실적과 예상치', () => {
  check('퍼센트 수 → 비율', near(O.pctUnit(3.54), 0.0354) && Number.isNaN(O.pctUnit(null)) && Number.isNaN(O.pctUnit('3.54')));
  check('예상 대비 차이', near(O.surpriseRatio(2.05, 1.98), 7 / 198), `${O.surpriseRatio(2.05, 1.98)}`);       // 0.07 ÷ 1.98 = 0.035353…
  check('예상 대비 차이: 출처 값 3.54% 와 반올림 범위에서 같음', nearAbs(O.surpriseRatio(2.05, 1.98) * 100, 3.54, 0.005));
  check('예상 대비 차이: 예상치가 적자', near(O.surpriseRatio(-0.10, -0.20), 0.5));                                // (−0.10 − −0.20) ÷ 0.20
  check('예상 대비 차이: 예상치 0 이면 NaN', Number.isNaN(O.surpriseRatio(0.1, 0)) && Number.isNaN(O.surpriseRatio(null, 1)));
  check('선행 주가수익비율', near(O.forwardPE(350, 9.45), 7000 / 189), `${O.forwardPE(350, 9.45)}`);              // 350 ÷ 9.45 = 37.037037…
  check('선행 주가수익비율 값', nearAbs(O.forwardPE(350, 9.45), 37.037037, 1e-6));
  check('선행 주가수익비율: 예상 이익이 0 이하면 NaN', Number.isNaN(O.forwardPE(350, 0)) && Number.isNaN(O.forwardPE(350, -1.2)) && Number.isNaN(O.forwardPE(NaN, 9.45)) && Number.isNaN(O.forwardPE(0, 9.45)));
  check('성장률', nearAbs(O.growthRate(8.81, 9.45), 0.0726447, 1e-6), `${O.growthRate(8.81, 9.45)}`);            // 0.64 ÷ 8.81
  check('성장률 2', near(O.growthRate(9.45, 10.41), 32 / 315), `${O.growthRate(9.45, 10.41)}`);                  // 0.96 ÷ 9.45 = 0.1015873…
  check('성장률: 줄어드는 경우', near(O.growthRate(2, 1.5), -0.25));
  check('성장률: 기준이 0 이하면 NaN', Number.isNaN(O.growthRate(0, 1)) && Number.isNaN(O.growthRate(-1, 1)) && Number.isNaN(O.growthRate(1, null)));
  check('목표가 차이', nearAbs(O.targetGap(360, 349), 0.0315186, 1e-6), `${O.targetGap(360, 349)}`);              // 11 ÷ 349
  check('목표가 차이: 아래', near(O.targetGap(90, 100), -0.1) && Number.isNaN(O.targetGap(null, 100)) && Number.isNaN(O.targetGap(100, 0)));

  const rows = O.surpriseRows([AAPL_SURPRISE[2], AAPL_SURPRISE[0], AAPL_SURPRISE[3], AAPL_SURPRISE[1]]);
  check('실적 줄: 최근 분기부터', same(rows.map((r) => r.label), ['2026-09', '2026-06', '2026-03', '2025-12']));
  check('실적 줄: 출처의 차이 값을 비율로', near(rows[0].surprise, 0.0354) && rows[0].fromSource === true && near(rows[3].surprise, 0.0717));
  const noSrc = O.surpriseRows([{ quarter: 'Sep 2026', eps: 2.05, consensus: 1.98 }])[0];
  check('실적 줄: 출처 값이 없으면 직접 계산', near(noSrc.surprise, 7 / 198) && noSrc.fromSource === false);
  check('실적 줄: 빈 입력', O.surpriseRows(null).length === 0 && O.surpriseRows([]).length === 0);

  const tr = O.trailingEps(AAPL_SURPRISE);
  check('최근 4분기 합', nearAbs(tr.eps, 8.81, 1e-9), `${tr.eps}`);                                               // 2.05 + 1.91 + 2.01 + 2.84
  check('최근 4분기 합: 기간', tr.from === '2025-12' && tr.to === '2026-09' && tr.lastMonth === 24320);
  check('최근 4분기 합: 3개뿐이면 NaN', Number.isNaN(O.trailingEps(AAPL_SURPRISE.slice(0, 3)).eps));
  check('최근 4분기 합: 분기가 이어지지 않으면 NaN', Number.isNaN(O.trailingEps([AAPL_SURPRISE[0], AAPL_SURPRISE[1], AAPL_SURPRISE[2], { quarter: 'Sep 2025', eps: 1.5, consensus: 1.4 }]).eps));
  check('최근 4분기 합: 값이 빈 분기가 있으면 NaN', Number.isNaN(O.trailingEps([AAPL_SURPRISE[0], AAPL_SURPRISE[1], { quarter: 'Mar 2026', eps: null }, AAPL_SURPRISE[3]]).eps));

  const yo = O.yearlyOutlook(AAPL_YEARLY, 350, tr);
  check('연간 전망: 첫 줄 선행 주가수익비율', nearAbs(yo[0].pe, 37.037037, 1e-6));
  check('연간 전망: 첫 줄 성장률은 지난 회계연도 합과 견줌', yo[0].baseKind === 'reported' && nearAbs(yo[0].growth, 0.0726447, 1e-6) && yo[0].baseLabel === '2026-09');
  check('연간 전망: 둘째 줄', nearAbs(yo[1].pe, 33.621518, 1e-6) && yo[1].baseKind === 'forecast' && near(yo[1].growth, 32 / 315) && yo[1].baseLabel === '2027-09', `${yo[1].pe}`);   // 350 ÷ 10.41
  check('연간 전망: 줄 모양', yo[0].label === '2027-09' && yo[0].n === 13 && yo[0].up === 1 && yo[0].down === 1 && yo[0].high === 10.5 && yo[0].low === 8.34);
  // 엔비디아: 마지막 발표 분기가 2026-10, 첫 연간 예상이 2027-01 → 12달 차이가 아니므로 첫 줄 성장률은 비운다
  const nv = O.yearlyOutlook([{ end: 'Jan 2027', consensus: 9.6 }, { end: 'Jan 2028', consensus: 16.31 }], 180,
    O.trailingEps([{ quarter: 'Oct 2026', eps: 2.68 }, { quarter: 'Jul 2026', eps: 2.22 }, { quarter: 'Apr 2026', eps: 1.87 }, { quarter: 'Jan 2026', eps: 1.57 }]));
  check('연간 전망: 회계연도가 안 맞으면 첫 줄 성장률 없음', Number.isNaN(nv[0].growth) && nv[0].baseKind === null && near(nv[0].pe, 18.75));          // 180 ÷ 9.6
  check('연간 전망: 둘째 줄은 앞 줄과 견줌', nearAbs(nv[1].growth, 0.6989583, 1e-6), `${nv[1].growth}`);                                                // 16.31 ÷ 9.6 − 1
  check('연간 전망: 주가가 없으면 주가수익비율만 비움', Number.isNaN(O.yearlyOutlook(AAPL_YEARLY, NaN, tr)[0].pe) && nearAbs(O.yearlyOutlook(AAPL_YEARLY, NaN, tr)[0].growth, 0.0726447, 1e-6));
  check('연간 전망: 적자 예상이면 둘 다 비움', Number.isNaN(O.yearlyOutlook([{ end: 'Dec 2026', consensus: -0.5 }, { end: 'Dec 2027', consensus: 0.2 }], 10)[0].pe) && Number.isNaN(O.yearlyOutlook([{ end: 'Dec 2026', consensus: -0.5 }, { end: 'Dec 2027', consensus: 0.2 }], 10)[1].growth));
  check('예상치 줄: 빈 입력', O.forecastRows(null).length === 0 && O.yearlyOutlook([], 100).length === 0);
});

section('기관 보유', () => {
  check('발행 주식 수', O.sharesOutstanding(14532) === 14532000000 && Number.isNaN(O.sharesOutstanding(0)) && Number.isNaN(O.sharesOutstanding(null)));
  check('발행 주식 대비', nearAbs(O.shareOfOutstanding(1426283914, 14532), 0.09814781, 1e-8), `${O.shareOfOutstanding(1426283914, 14532)}`);   // 1,426,283,914 ÷ 14,532,000,000
  check('발행 주식 대비: 값이 없으면 NaN', Number.isNaN(O.shareOfOutstanding(null, 14532)) && Number.isNaN(O.shareOfOutstanding(100, null)));
  check('기관 합계 ÷ 발행 주식 이 출처의 보유 비율 76.83% 와 0.05%p 안', nearAbs(O.shareOfOutstanding(11165761314, 14532), 0.7683, 0.0005), `${O.shareOfOutstanding(11165761314, 14532)}`);
  const pr = O.positionRows([AAPL_POSITIONS[4], AAPL_POSITIONS[3], AAPL_POSITIONS[0], AAPL_POSITIONS[5], AAPL_POSITIONS[2], AAPL_POSITIONS[1], { key: 'Other Positions', holders: 1, shares: 2 }]);
  check('움직임 표 순서', same(pr.map((r) => r.key), ['increased', 'decreased', 'held', 'total', 'new', 'soldOut', 'Other Positions']));
  check('움직임 표 이름', same(pr.map((r) => r.label), ['늘린 곳', '줄인 곳', '그대로 둔 곳', '합계', '새로 산 곳', '모두 판 곳', 'Other Positions']));
  check('움직임 표: 주식 수가 뜻하는 것(그대로 둔 곳은 없음)', same(pr.map((r) => r.means), ['늘린 주식', '줄인 주식', '', '보유 주식', '늘린 주식', '줄인 주식', '']));
  check('움직임 표 값', pr[0].holders === 2694 && pr[0].shares === 278153775 && pr[5].holders === 89);
  const au = O.positionsAddUp(AAPL_POSITIONS);
  check('세 줄의 합 = 합계', au.holders === true && au.shares === true);                                           // 2694+3437+397 = 6528, 주식 수도 같음
  check('세 줄의 합이 다르면 false', O.positionsAddUp([{ key: 'increased', holders: 1, shares: 1 }, { key: 'decreased', holders: 1, shares: 1 }, { key: 'held', holders: 1, shares: 1 }, { key: 'total', holders: 4, shares: 3 }]).holders === false);
  check('견줄 값이 없으면 null', O.positionsAddUp([{ key: 'increased', holders: 1, shares: 1 }]).holders === null && O.positionsAddUp(null).shares === null);

  const rows = O.holderRows(AAPL_HOLDERS, 14532);
  check('기관 줄: 가치는 달러', rows[0].value === 493308817000 && rows[1].value === 400198340000);
  check('기관 줄: 변동 % 는 비율', near(rows[0].changeRatio, 0.01919) && near(rows[1].changeRatio, -0.00509));
  check('기관 줄: 발행 주식 대비', nearAbs(rows[1].pctOut, 0.07962272, 1e-8), `${rows[1].pctOut}`);              // 1,157,077,341 ÷ 14,532,000,000
  check('기관 줄: 값이 비면 NaN', Number.isNaN(O.holderRows([{ name: 'X', shares: null, valueK: null, changePct: null }], 100)[0].value) && O.holderRows([{}], 100)[0].name === '-');
  const top = O.topHolders([rows[3], rows[1], rows[0], rows[2]], 3);
  check('상위 3곳: 보고가 멈춘 옛 뱅가드 줄은 빼고 순서대로', same(top.rows.map((r) => r.name), ['Blackrock, Inc.', 'Vanguard Capital Management Llc', 'State Street Corp']));
  check('상위 3곳: 주식 수 합', top.shares === 2734812603);                                                        // 1,157,077,341 + 955,227,784 + 622,507,478
  check('상위 3곳: 발행 주식 대비 합', nearAbs(top.pctOut, 0.18819244, 1e-8), `${top.pctOut}`);                   // 2,734,812,603 ÷ 14,532,000,000
  check('뺀 줄을 돌려줌', same(top.stale.map((r) => r.name), ['Vanguard Group Inc']) && same(O.supersededHolders(rows).map((r) => r.name), ['Vanguard Group Inc']));
  const H = (name, date, shares = 1) => ({ name, date, shares });
  check('한 분기 늦은 곳(92일)과 날짜 없는 곳은 남김', O.staleHolders([H('A', '2026-09-30'), H('Norges Bank', '2026-06-30'), H('B', null)]).length === 0 && O.staleHolders([H('B', null)]).length === 0);
  check('100일 경계', same(O.staleHolders([H('A', '2026-09-30'), H('B', '2026-06-22'), H('C', '2026-06-21')]).map((r) => r.name), ['C']));   // 100일, 101일
  const rivn = [H('Vanguard Capital Management Llc', '2026-09-30', 5), H('Two Sigma Advisers, Lp', '2025-12-31', 3)];
  check('대신하는 줄이 없는 옛 보고는 빼되 겹쳤다고 하지 않음', O.topHolders(rivn).shares === 5 && O.topHolders(rivn).stale.length === 1 && O.supersededHolders(rivn).length === 0);
  check('새 뱅가드 줄이 없으면 겹친 것이 아님', O.supersededHolders([H('Vanguard Group Inc', '2025-12-31'), H('Blackrock, Inc.', '2026-09-30')]).length === 0);
  check('상위: 발행 주식 수가 없으면 합도 NaN', Number.isNaN(O.topHolders(O.holderRows(AAPL_HOLDERS, null), 3).pctOut) && O.topHolders([], 10).rows.length === 0);
  const hp = O.holderPrice(rows);
  check('가치 ÷ 주식 수 = 주당 345.87', nearAbs(hp.price, 345.87, 0.005) && hp.same === true && hp.n === 4, `${hp.price}`);
  check('주가가 서로 다르면 same 아님', O.holderPrice([{ value: 1e9, shares: 1e7 }, { value: 1e9, shares: 9e6 }]).same === false);
  check('작은 가치는 빼고 본다', O.holderPrice([{ value: 5000, shares: 10 }]).n === 0 && Number.isNaN(O.holderPrice([]).price));
  const rd = O.reportDates(rows);
  check('보고 기준일 묶음', same(rd.groups, [{ date: '2026-09-30', n: 3 }, { date: '2025-12-31', n: 1 }]) && rd.latest === '2026-09-30' && rd.oldest === '2025-12-31');
});

section('내부자 거래', () => {
  check('종류 옮기기', O.tradeTypeKo('Sell') === '매도' && O.tradeTypeKo('Automatic Sell') === '자동 매도' && O.tradeTypeKo('Buy') === '매수' && O.tradeTypeKo('Option Execute') === '옵션 행사'
    && O.tradeTypeKo('Disposition (Non Open Market)') === '장외 처분' && O.tradeTypeKo('Acquisition (Non Open Market)') === '장외 취득' && O.tradeTypeKo('Gift') === '증여');
  check('종류: 모르는 값은 원문', O.tradeTypeKo('Conversion') === 'Conversion' && O.tradeTypeKo('toString') === 'toString');
  check('종류: 빈 값', O.tradeTypeKo(null) === '-' && O.tradeTypeKo('') === '-');
  check('관계 옮기기', O.relationKo('Officer') === '임원' && O.relationKo('Director') === '이사' && O.relationKo('Beneficial Owner (10% or more)') === 'Beneficial Owner (10% or more)' && O.relationKo(undefined) === '-');
  check('보유 형태 옮기기', O.ownKo('Direct') === '직접' && O.ownKo('Indirect') === '간접' && O.ownKo('Trust') === 'Trust');
  check('거래 방향', O.tradeDir('Buy') === 1 && O.tradeDir('Sell') === -1 && O.tradeDir('Automatic Sell') === -1 && O.tradeDir('Option Execute') === 0 && O.tradeDir('Disposition (Non Open Market)') === 0 && O.tradeDir('Gift') === 0 && O.tradeDir(null) === 0);
  check('금액', nearAbs(O.tradeValue(2398, 350.93), 841530.14, 0.005), `${O.tradeValue(2398, 350.93)}`);          // 2,398 × 350.93
  check('금액 2', nearAbs(O.tradeValue(55000, 356.26), 19594300, 0.005));                                          // 55,000 × 356.26
  check('금액: 단가가 없거나 0 이면 NaN', Number.isNaN(O.tradeValue(100, null)) && Number.isNaN(O.tradeValue(100, 0)) && Number.isNaN(O.tradeValue(null, 10)));
  const ir = O.insiderRows([{ insider: 'NEWSTEAD JENNIFER', relation: 'Officer', date: '2026-12-01', type: 'Automatic Sell', own: 'Direct', shares: 2398, price: 350.93, held: 20404 },
    { insider: 'A B', relation: 'Director', date: '2026-10-15', type: 'Gift', own: 'Indirect', shares: 100, price: 0, held: 5 }, { insider: null, relation: null, date: null, type: null, own: null, shares: null, price: null, held: null }]);
  check('거래 줄: 옮긴 값', ir[0].typeKo === '자동 매도' && ir[0].relation === '임원' && ir[0].own === '직접' && ir[0].dir === -1 && nearAbs(ir[0].value, 841530.14, 0.005) && ir[0].held === 20404);
  check('거래 줄: 단가 0 은 빈 값', Number.isNaN(ir[1].price) && Number.isNaN(ir[1].value) && ir[1].typeKo === '증여' && ir[1].own === '간접');
  check('거래 줄: 빈 줄', ir[2].insider === '-' && ir[2].typeKo === '-' && Number.isNaN(ir[2].shares) && ir[2].date === null);

  const T = [{ date: '2026-12-01', type: 'Automatic Sell', shares: 100 }, { date: '2026-11-20', type: 'Sell', shares: 200 }, { date: '2026-11-10', type: 'Disposition (Non Open Market)', shares: 50 },
    { date: '2026-10-05', type: 'Option Execute', shares: 300 }, { date: '2026-09-07', type: 'Buy', shares: 40 }, { date: '2026-09-06', type: 'Sell', shares: 1000 },
    { date: '2026-01-15', type: 'Acquisition (Non Open Market)', shares: 500 }, { date: '2025-12-07', type: 'Gift', shares: 70 }, { date: '2025-12-06', type: 'Buy', shares: 9999 }];
  const t3 = O.insiderTally(T, '2026-09-07');
  check('3개월 집계: 줄 수(시작 날 포함)', t3.n === 5);
  check('3개월 집계: 장내 매수', t3.buys.n === 1 && t3.buys.shares === 40);
  check('3개월 집계: 장내 매도', t3.sells.n === 2 && t3.sells.shares === 300);                                     // 100 + 200
  check('3개월 집계: 장외 처분', t3.offSells.n === 1 && t3.offSells.shares === 50);
  check('3개월 집계: 매도 전체(장외 처분 포함)', t3.sellsAll.n === 3 && t3.sellsAll.shares === 350);
  check('3개월 집계: 매수 전체(장외 취득 포함, 이 기간에는 없음)', t3.offBuys.n === 0 && t3.buysAll.n === 1 && t3.buysAll.shares === 40);
  check('3개월 집계: 순매수', t3.netOpen === -260 && t3.netAll === -310);                                          // 40 − 300, 40 − 350
  check('3개월 집계: 종류별', t3.byType.length === 5 && t3.byType.every((g) => g.n === 1) && t3.byType.find((g) => g.type === 'Option Execute').shares === 300);
  const w = O.insiderWindows(T, '2026-12-07', 20);
  check('기간: 3달 전·12달 전', w.m3.since === '2026-09-07' && w.m12.since === '2025-12-07');
  check('12개월 집계: 장내', w.m12.n === 8 && w.m12.buys.n === 1 && w.m12.sells.n === 3 && w.m12.sells.shares === 1300 && w.m12.netOpen === -1260);                 // 40 − (100 + 200 + 1000)
  check('12개월 집계: 장외 취득·처분을 더한 값', w.m12.offBuys.n === 1 && w.m12.offBuys.shares === 500 && w.m12.buysAll.n === 2 && w.m12.buysAll.shares === 540 && w.m12.sellsAll.n === 4 && w.m12.sellsAll.shares === 1350);
  check('12개월 집계: 순매수(장외 포함)', w.m12.netAll === -810);                                                   // 540 − 1350
  // 엔비디아의 실제 3개월 값(2026-12-08 에 받은 응답): 종류별 주식 수 합계는 장외 취득 172,507 · 자동 매도 1,595,378 · 매도 1,366,000 · 장외 처분 598,153.
  // 나스닥 집계는 산 주식 172,507 · 판 주식 3,559,531 · 순매수 −3,387,024 였다. 같은 식으로 세면 같은 값이 나와야 한다.
  const nv = O.insiderTally([{ date: '2026-10-01', type: 'Acquisition (Non Open Market)', shares: 172507 }, { date: '2026-10-02', type: 'Automatic Sell', shares: 1595378 }, { date: '2026-10-02', type: 'Sell', shares: 1366000 }, { date: '2026-10-03', type: 'Disposition (Non Open Market)', shares: 598153 }]);
  check('나스닥 집계와 같은 식: 산 주식·판 주식·순매수', nv.buysAll.shares === 172507 && nv.sellsAll.shares === 3559531 && nv.netAll === -3387024 && nv.buys.n === 0 && nv.netOpen === -2961378);
  check('12개월 집계: 종류는 많은 순', w.m12.byType[0].type === 'Sell' && w.m12.byType[0].n === 2);
  check('받은 줄이 기간을 덮음', w.m3.covered === true && w.m12.covered === true && w.oldest === '2025-12-06' && w.received === 9);
  const w2 = O.insiderWindows(T.slice(0, 8), '2026-12-07', 20);
  check('가장 오래된 줄이 기간 시작과 같은 날이면 덮었다고 보지 않음', w2.m12.covered === false && w2.m3.covered === true);
  check('전체를 다 받았으면 덮은 것', O.insiderWindows(T.slice(0, 3), '2026-12-07', 3).m12.covered === true);
  const e = O.insiderWindows([], '2026-12-07', 0);
  check('빈 목록', e.m3.n === 0 && e.m3.netAll === 0 && e.m12.sellsAll.n === 0 && e.oldest === null && e.m12.covered === true);
  check('날짜 없이 세면 전부', O.insiderTally(T).n === 9 && O.insiderTally(T).buys.shares === 10039);
});

section('실적 발표 달력', () => {
  const cal = { columns: ['symbol', 'name', 'time', 'marketCap', 'epsForecast', 'estimates', 'fiscalQuarter', 'lastYearEps', 'lastYearDate'], days: [
    { date: '2026-12-08', count: 3, rows: [['BHP', 'BHP Group Limited', '', 193096417000, null, 1, 'Sep/2026', null, null], ['GME', 'GameStop', 'after', 1e10, 0.2, 3, 'Oct/2026', 0.06, '2025-12-09'], ['TINY', 'Tiny Co', 'pre', null, null, null, 'Oct/2026', null, null]] },
    { date: '2026-12-09', count: 41, rows: [['ADBE', 'Adobe Inc.', 'after', 1.5e11, 5.4, 10, 'Nov/2026', 4.81, '2025-12-10'], ['AVGO', 'Broadcom Inc.', 'after', 1514099970000, 3.45, 11, 'Oct/2026', 1.61, '2025-12-11'], ['BRK.B', 'Berkshire', 'pre', 1e12, 5, 3, 'Sep/2026', 4, '2025-11-01']] },
    { date: '2026-12-10', count: null, rows: [] }] };
  check('시간 이름', O.calTimeKo('pre') === '장 전' && O.calTimeKo('after') === '장 뒤' && O.calTimeKo('') === '미정' && O.calTimeKo(null) === '미정');
  const r = O.calRow(['AVGO', 'Broadcom Inc.', 'after', 1514099970000, 3.45, 11, 'Oct/2026', 1.61, '2025-12-11']);
  check('한 줄 풀기', r.symbol === 'AVGO' && r.name === 'Broadcom Inc.' && r.time === 'after' && r.marketCap === 1514099970000 && r.epsForecast === 3.45 && r.estimates === 11 && r.fiscalQuarter === 'Oct/2026' && r.lastYearEps === 1.61 && r.lastYearDate === '2025-12-11');
  const r2 = O.calRow(['x', 5, 'ABC'], ['name', 'epsForecast', 'symbol']);
  check('한 줄 풀기: 열 순서가 달라도', r2.symbol === 'ABC' && r2.name === 'x' && r2.epsForecast === 5 && Number.isNaN(r2.marketCap) && r2.time === '');
  check('한 줄 풀기: 빈 값', Number.isNaN(O.calRow(['BHP', 'BHP', '', 1, null, 1, 'Sep/2026', null, null]).epsForecast) && O.calRow(null).symbol === '');
  const days = O.calendarDays(cal);
  check('날짜별 줄', days.length === 3 && days[0].count === 3 && days[1].rows[1].symbol === 'AVGO' && days[2].count === null && days[2].rows.length === 0);
  check('달력 범위', same(O.calendarRange(cal), { from: '2026-12-08', to: '2026-12-10', days: 3, missing: ['2026-12-10'] }));
  check('빈 달력', same(O.calendarRange(null), { from: null, to: null, days: 0, missing: [] }) && O.calendarDays({}).length === 0);
  const f = O.findInCalendar(cal, 'avgo');
  check('달력에서 종목 찾기', f && f.date === '2026-12-09' && f.time === 'after' && f.epsForecast === 3.45 && f.estimates === 11);
  check('달력에서 찾기: 야후 표기(BRK-B)로도', (O.findInCalendar(cal, 'BRK-B') || {}).date === '2026-12-09' && (O.findInCalendar(cal, 'brk.b') || {}).symbol === 'BRK.B');
  check('달력에서 찾기: 없으면 null', O.findInCalendar(cal, 'AAPL') === null && O.findInCalendar(cal, '') === null && O.findInCalendar(null, 'AAPL') === null);
  const s1 = O.splitDay(days[1].rows, ['BRK-B'], 1);
  check('하루 나누기: 관심 종목 먼저', same(s1.watch.map((x) => x.symbol), ['BRK.B']) && same(s1.top.map((x) => x.symbol), ['AVGO']) && same(s1.rest.map((x) => x.symbol), ['ADBE']));
  const s0 = O.splitDay(days[0].rows, [], 2);
  check('하루 나누기: 시가총액 큰 순, 없는 곳은 맨 뒤', s0.watch.length === 0 && same(s0.top.map((x) => x.symbol), ['BHP', 'GME']) && same(s0.rest.map((x) => x.symbol), ['TINY']));
  check('하루 나누기: 묶음(Set)도 받는다', O.splitDay(days[1].rows, new Set(['AVGO', 'ADBE']), 8).watch.length === 2 && O.splitDay(days[1].rows, new Set(['AVGO', 'ADBE']), 8).watch[0].symbol === 'AVGO');
  check('하루 나누기: 빈 날', same(O.splitDay([], ['AAPL'], 8), { watch: [], top: [], rest: [] }));
  const ev = O.watchEvents(cal, ['GME', 'AVGO', 'BRK-B', 'AAPL']);
  check('관심 종목 일정: 날짜 순, 같은 날은 시가총액 큰 순', same(ev.map((x) => `${x.date} ${x.symbol}`), ['2026-12-08 GME', '2026-12-09 AVGO', '2026-12-09 BRK.B']));
  check('관심 종목 일정: 없으면 빈 목록', O.watchEvents(cal, ['AAPL', 'NVDA']).length === 0 && O.watchEvents(cal, []).length === 0);
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
