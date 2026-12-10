// 가치평가·종합 판단·기간 계산·입력 검사 검산(2026-12-08 독립 점검 A-2·6·7·8·9·13·15·20 을 고친 것).
// 기대값은 손으로 구한 숫자이고, 구현을 다른 구현과 견주지 않는다. 실행: jsc -m tests/judge.mjs
import * as A from '../web/js/lib/analysis.js';
import * as EV from '../web/js/lib/eventstudy.js';
import * as V from '../web/js/lib/valuation.js';
import * as PF from '../web/js/lib/portfolio.js';
import * as S from '../web/js/lib/stats.js';
import { evalFormula } from '../web/js/lib/strategies.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };
const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

// 평일만 있는 주식 같은 일봉(14:30 UTC)과 날마다 있는 가상자산 같은 일봉(00:00 UTC). 마지막 날은 2026-12-07(월)
function weekdays(from, to, hour = 14.5) { const t = []; for (let d = Date.UTC(...from); d <= Date.UTC(...to); d += 86400000) { const w = new Date(d).getUTCDay(); if (w !== 0 && w !== 6) t.push(d / 1000 + hour * 3600); } return t; }
function everyday(from, to) { const t = []; for (let d = Date.UTC(...from); d <= Date.UTC(...to); d += 86400000) t.push(d / 1000); return t; }

// ---------------------------------------------------------------- A-2 예탁증서(ADR) 주식 수 기준
section('A-2 주식 수 기준', () => {
  // BP(2026-12-08): 재무제표 주식 수 15,453,548,807 × 주가 44.46 = 6,870.6억, 나스닥 요약 1,163.9억 → 5.903배 → 1 ADR = 보통주 6주
  const bp = V.shareBasisCheck(15453548807 * 44.46, 116393185628);
  check('BP: 5.90배 → 6 으로 맞춤', bp.status === 'adjusted' && bp.factor === 6 && bp.rounded && near(bp.ratio, 5.9029, 1e-3), JSON.stringify(bp));
  check('SHEL 2.0175배 → 2', V.shareBasisCheck(2.0175, 1).factor === 2);
  check('HSBC 4.9946배 → 5', V.shareBasisCheck(4.9946, 1).factor === 5);
  check('AAPL 1.000005배·BAC 1.0029배는 그대로', V.shareBasisCheck(1.000005, 1).status === 'ok' && V.shareBasisCheck(1.0029, 1).factor === 1);
  check('15% 차이는 고치지 않고 알림만', V.shareBasisCheck(1.15, 1).status === 'gap' && V.shareBasisCheck(1.15, 1).factor === 1);
  check('0.25배(1 ADR = 보통주 1/4주) → 1/4', V.shareBasisCheck(0.25, 1).factor === 0.25);
  const odd = V.shareBasisCheck(3.5, 1);
  check('정수에서 10% 넘게 먼 3.5배는 고치지 않고 경고(잰 비율로 맞추지 않음)', odd.status === 'gap' && odd.far && odd.factor === 1, JSON.stringify(odd));
  // 2026-12-09 실제 값: 리오 틴토(RIO) 1,624,781,958주 × 79.715 = 1,296.4억, 나스닥 1,001.4억 → 1.29배(두 법인 합계 대 영국 법인 몫)
  const rio = V.shareBasisCheck(1624781958 * 79.71499633789062, 100137676109);
  check('RIO 1.29배: 주식 수를 줄이지 않고 경고(줄이면 PER 이 29% 낮게 나옴)', rio.status === 'gap' && rio.far && rio.factor === 1 && near(rio.ratio, 1.2946, 1e-3), JSON.stringify(rio));
  // 디아지오(DEO) 2,224,584,768주 × 104.95 = 2,334.7억, 나스닥 638.2억 → 3.66배, 1 ADR = 보통주 4주
  const deo = V.shareBasisCheck(2224584768 * 104.94999694824219, 63820019541);
  check('DEO 3.66배 → 4 로 맞춤(잰 비율 3.66 을 쓰면 9% 어긋남)', deo.status === 'adjusted' && deo.factor === 4 && deo.rounded, JSON.stringify(deo));
  check('BHP 1.999배·PBR 2.001배 → 2, INFY 0.998배·TTE 1.011배는 그대로', V.shareBasisCheck(1.999, 1).factor === 2 && V.shareBasisCheck(2.001, 1).factor === 2 && V.shareBasisCheck(0.998, 1).status === 'ok' && V.shareBasisCheck(1.011, 1).status === 'ok');
  check('1.15배는 가까운 차이로 알림만(경고 아님)', !V.shareBasisCheck(1.15, 1).far);
  check('견줄 값이 없으면 unknown', V.shareBasisCheck(100, NaN).status === 'unknown' && V.shareBasisCheck(100, null).factor === 1);

  // 손으로: 순이익 600, 자기자본 1,200, 보통주 600주, ADR 1주 = 보통주 6주, ADR 가격 6
  const fund = { annual: { NetIncome: [{ date: '2024-12-31', value: 600 }], StockholdersEquity: [{ date: '2024-12-31', value: 1200 }], OrdinarySharesNumber: [{ date: '2024-12-31', value: 600 }],
    DilutedEPS: [{ date: '2024-12-31', value: 1 }] }, quarterly: {}, trailing: {} };
  const raw = V.buildRatios(fund, 6), adr = V.buildRatios(fund, 6, { shareFactor: 6 });
  check('맞추기 전: 시가총액 3,600, PER 6, PBR 3, EPS 1(보고 값)', raw.marketCap === 3600 && near(raw.byKey.per, 6) && near(raw.byKey.pbr, 3) && raw.eps === 1 && raw.shareFactor === 1);
  check('맞춘 뒤: 주식 수 100, 시가총액 600, PER 1, PBR 0.5', adr.shares === 100 && adr.marketCap === 600 && near(adr.byKey.per, 1) && near(adr.byKey.pbr, 0.5), JSON.stringify({ s: adr.shares, m: adr.marketCap }));
  check('맞춘 뒤: 주당순이익 6(= 600 ÷ 100, 보통주 기준 보고 값 1 은 쓰지 않음), 주당순자산 12', adr.eps === 6 && adr.bvps === 12 && /순이익/.test(adr.epsBasis), adr.epsBasis);
  check('맞춘 뒤 그레이엄 수 √(22.5×6×12) = 40.249', near(V.grahamNumber(adr.eps, adr.bvps), 40.24922359, 1e-8));
  const noEps = V.buildRatios({ ...fund, annual: { ...fund.annual, DilutedEPS: [] } }, 6);
  check('EPS 보고가 없으면 순이익 ÷ 주식 수 = 1 과 그 기준을 적음', noEps.eps === 1 && /순이익/.test(noEps.epsBasis), noEps.epsBasis);
  check('EPS 기준 표기(보고 값)', /희석/.test(raw.epsBasis), raw.epsBasis);
  // DCF 의 주당 가치도 같은 비율로 바뀐다: 자기자본 가치 1,200 ÷ 600주 = 2, ÷ 100주 = 12
  check('DCF 주당 가치: 주식 수만 바뀌면 6배', near(V.dcf({ fcf0: 100, growth: 0, years: 1, terminalGrowth: 0, wacc: 0.1, netDebt: -100, shares: 100 }).perShare / V.dcf({ fcf0: 100, growth: 0, years: 1, terminalGrowth: 0, wacc: 0.1, netDebt: -100, shares: 600 }).perShare, 6));
});

// ---------------------------------------------------------------- A-8 금융업
section('A-8 금융업', () => {
  const bank = V.cashFlowFit({ sector: 'Finance', industry: 'Major Banks' }), oil = V.cashFlowFit({ sector: 'Energy', industry: 'Integrated oil Companies' }), none = V.cashFlowFit(null);
  check('나스닥 업종 Finance → 금융업', bank.financial && bank.known && /Major Banks/.test(bank.reason));
  check('Energy → 금융업 아님, 요약 없음 → 모름', !oil.financial && oil.known && !none.financial && !none.known);
  // 업종 자료가 없을 때: 2026-12-09 에 Yahoo 연간 손익계산서에서 받은 값(단위 10억, 마지막 연도)
  const F = (o) => ({ annual: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [{ date: '2025-12-31', value: v * 1e9 }]])) });
  const SAMPLES = {
    'KB금융': [true, { OperatingRevenue: 21231.6, InterestIncome: 29156.1, NetInterestIncome: 13073.1, TotalPremiumsEarned: 276.7 }],
    '신한지주': [true, { OperatingRevenue: 18390.8, InterestIncome: 27988.8, NetInterestIncome: 11694.5, TotalPremiumsEarned: -135.5 }],
    '미래에셋증권': [true, { OperatingRevenue: 3138.5, InterestIncome: 5805.3, NetInterestIncome: 384.6 }],
    '삼성화재': [true, { OperatingRevenue: 20676.5, InterestIncome: 2559.2, NetInterestIncome: -599.0, TotalPremiumsEarned: 17456.4 }],
    '미쓰비시UFJ': [true, { OperatingRevenue: 7417.2, InterestIncome: 8723.9, NetInterestIncome: 3006.1 }],
    'HSBC': [true, { OperatingRevenue: 71.0, InterestIncome: 97.9, NetInterestIncome: 34.8, TotalPremiumsEarned: 1.8 }],
    '삼성전자': [false, { OperatingRevenue: 333605.9, CostOfRevenue: 202235.5, GrossProfit: 131370.4, InterestIncome: 4593.1, NetInterestIncome: 3987.3 }],
    '네이버': [false, { OperatingRevenue: 12035.0, GrossProfit: 12035.0, InterestIncome: 222.5, NetInterestIncome: 244.6 }],
    '한국전력': [false, { OperatingRevenue: 96567.6, CostOfRevenue: 80704.8, GrossProfit: 15862.8, InterestIncome: 440.4, NetInterestIncome: -3917.4 }],
    '텐센트': [false, { OperatingRevenue: 751.8, CostOfRevenue: 329.2, GrossProfit: 422.6, InterestIncome: 16.9, NetInterestIncome: 3.5 }],
    '자료 빈 종목': [false, {}],
  };
  for (const [name, [want, o]] of Object.entries(SAMPLES)) {
    const r = V.cashFlowFit(null, F(o));
    check(`요약 없을 때 손익계산서로: ${name} → ${want ? '금융업(추정)' : '금융업 아님'}`, r.financial === want && (!want || (r.guessed && /손익계산서로 추정/.test(r.reason))), r.reason);
  }
  check('나스닥 업종이 있으면 그것을 따름(손익계산서가 은행 모양이어도 Energy 면 금융업 아님)', !V.cashFlowFit({ sector: 'Energy' }, F(SAMPLES['KB금융'][1])).financial);
  const ratios = { byKey: { revGrowth: 0.05, niGrowth: 0.05, opMargin: 0.3, roe: 0.1, debtEquity: 1, interestCover: NaN, fcfMargin: 0.4, cashConv: 1.5, per: 10, fcfYield: 0.128 }, eps: 4, bvps: 40, sameCurrency: true };
  const L = A.fundamentalLens(ratios, null, { financial: bank }), by = Object.fromEntries(L.items.map((x) => [x.label, x]));
  check('금융업: FCF 마진·FCF 수익률·영업현금흐름/순이익은 근거로 세지 않음', by['FCF 마진'].dir === null && by['FCF 수익률'].dir === null && by['영업현금흐름/순이익'].dir === null && /근거로 세지 않음/.test(by['FCF 수익률'].note));
  check('금융업: 다른 항목은 그대로(영업이익률 30% → 강세, PER 10 → 강세)', by['영업이익률'].dir === 1 && by.PER.dir === 1);
  const L2 = A.fundamentalLens(ratios, null);
  check('금융업이 아니면 FCF 수익률 12.8% → 강세', Object.fromEntries(L2.items.map((x) => [x.label, x]))['FCF 수익률'].dir === 1);
  const ic = A.investorChecklists({ ratios, fund: { annual: {} }, bars: null, price: 46.54, dcfPerShare: 139.09, financial: bank });
  const buf = ic.find((x) => x.id === 'buffett'), dcfItem = buf.items.find((x) => /DCF/.test(x.label));
  check('금융업: 점검표의 DCF 조건은 ? 로 두고 까닭을 적음', dcfItem.pass === null && /금융업/.test(dcfItem.value), JSON.stringify(dcfItem));
  const ic2 = A.investorChecklists({ ratios, fund: { annual: {} }, bars: null, price: 46.54, dcfPerShare: 139.09 });
  check('금융업이 아니면 139.09 ≥ 46.54 × 1.25 → 충족', ic2[0].items.find((x) => /DCF/.test(x.label)).pass === true);
  const gr = ic.find((x) => x.id === 'graham').items.find((x) => /그레이엄/.test(x.label));
  check('그레이엄 수 줄에 쓴 주당순이익을 적음(√(22.5×4×40) = 60)', /60/.test(gr.value) && gr.pass === true, gr.value);
});

// ---------------------------------------------------------------- A-7 뉴스 낱말
section('A-7 뉴스 낱말', () => {
  const T = A.headlineTone;
  check('Bank 안의 ban 은 세지 않음', T('Bank of America backs a Marin food center expected to generate an estimated $9.7 million') === 0);
  check('executive 안의 cut 은 세지 않음', T('Why some investors want the executive out') === 0);
  check('Topical 안의 top 은 세지 않음', T('Topical update for investors') === 0);
  check('downgrades → 부정', T('Morgan Stanley downgrades Bank of America') === -1);
  check('plunged, miss → 부정', T('Shares plunged after earnings miss') === -1);
  check('surges, record → 긍정', T('Stock surges to record high') === 1);
  check('dropping(자음 겹침) → 부정, fell(불규칙) → 부정', T('Bitcoin dropping again') === -1 && T('Oil prices fell') === -1);
  // 독립 재점검 지적: 굴린 꼴이 다른 낱말을 만들거나 원화(won)를 'win'으로 세던 것
  check('won(원화)·wind·band·wines 는 세지 않음', T('Samsung to invest 10 trillion won in new plant') === 0 && T('Company to wind down retail unit') === 0 && T('Stock pierces upper Bollinger band') === 0 && T('Napa wines face tariffs') === 0);
  check('e 로 끝나는 말의 굴린 꼴은 셈(raised, declined, surging)', T('Analyst raised target') === 1 && T('Sales declined') === -1 && T('Shares surging') === 1);
  check('한국어: 조사가 붙은 꼴은 셈(급등세 → 긍정)', T('삼성전자 급등세 이어가') === 1);
  check('한국어: 낱말 가운데의 말은 세지 않음(여론조사, 안철수)', T('여론조사 결과 발표') === 0 && T('안철수 의원 발언') === 0);
  check('한국어: 연기금은 연기(미룸)로 세지 않음 → 확대만 긍정', T('국민연금 연기금 매수 확대') === 1);
  check('한국어: 감소·하락 → 부정', T('수출 감소에 주가 하락') === -1);
  check('한국어: 두 낱말짜리(깜짝 실적) → 긍정', T('깜짝 실적 발표') === 1);
  check('한국어 합성어: 주가급등·실적개선·매출증가세 → 긍정', T('주가급등') === 1 && T('3분기 실적개선 기대') === 1 && T('매출증가세 지속') === 1);
  check('한국어 합성어: 수출감소·영업익부진·주가하락세 → 부정', T('반도체 수출감소') === -1 && T('영업익부진 우려') === -1 && T('주가하락세') === -1);
  check('한국어 합성어: 앞말이 시세·실적 말이 아니면 세지 않음(여론조사·대량철수·결정연기)', T('여론조사') === 0 && T('대량철수') === 0 && T('결정연기') === 0);
  check('한국어 합성어: 앞말 뒤라도 다른 뜻이 섞이는 말은 세지 않음(실적조사, 주가최대)', T('실적조사') === 0 && T('주가최대') === 0);
  check('한국어 합성어: 앞말만 있는 낱말(주가는, 실적이)은 세지 않음', T('주가는 실적이 결정') === 0);
  check('한국어 합성어: 긴 앞말부터 맞춤(영업이익감소 → 부정 한 번)', T('영업이익감소') === -1);
  const nl = A.newsLens(['Bank of America backs a Marin food center', 'Bank of America stock rating reiterated', 'Bank of America Secures XRP Ledger Patent', 'Is Morgan Stanley Wrong to Give Up on Bank of America?', 'Bank Of America Could Be 24% Undervalued']
    .map((title) => ({ title, t: 1000, source: 'x' })), 2000);
  check('은행 이름만 든 제목 다섯 개 → 부정 0건', nl.neg === 0 && nl.pos === 0, `${nl.pos}/${nl.neg}`);
  check('검색어: BAC BAC stock → BAC stock', JSON.stringify(A.tidyNewsQuery({ q: 'BAC BAC stock', lang: 'en' })) === JSON.stringify({ q: 'BAC stock', lang: 'en' }));
  check('검색어: 한글이 들면 한국어 뉴스', A.tidyNewsQuery({ q: '비트코인', lang: 'en' }).lang === 'ko' && A.tidyNewsQuery({ q: 'AAPL Apple stock', lang: 'en' }).q === 'AAPL Apple stock');
});

// ---------------------------------------------------------------- A-6 달력 기간
section('A-6 달력 기간', () => {
  const st = weekdays([2024, 0, 1], [2026, 11, 7]);
  check('주식: 30일 전(11-07 토) → 그 앞 금요일 11-06', day(st[A.calendarBack(st, { days: 30 })]) === '2026-11-06');
  check('주식: 7일 전 → 11-30(월)', day(st[A.calendarBack(st, { days: 7 })]) === '2026-11-30');
  check('주식: 1년 전(2025-12-07 일) → 2025-12-05(금)', day(st[A.calendarBack(st, { years: 1 })]) === '2025-12-05');
  const cr = everyday([2024, 11, 7], [2026, 11, 7]), n = cr.length;
  check('가상자산: 1년 전 = 365봉 전, 30일 전 = 30봉 전', A.calendarBack(cr, { years: 1 }) === n - 1 - 365 && A.calendarBack(cr, { days: 30 }) === n - 31);
  check('가상자산: 최근 1년 창은 365봉', n - A.yearStart({ c: cr, t: cr }) === 365);
  check('시각이 없으면 예전처럼 252봉', A.yearStart({ c: new Array(400).fill(1) }) === 148);
  check('자료가 1년보다 짧으면 처음부터', A.yearStart({ c: cr.slice(-100), t: cr.slice(-100) }) === 0 && A.calendarBack(cr.slice(-10), { days: 30 }) === -1);
  // 서머타임: 3월 20일 13:30 UTC(여름 시각)에서 30일 전 → 2월 18일 14:30 UTC(겨울 시각) 봉을 잡아야 한다
  const dst = [...weekdays([2026, 1, 2], [2026, 2, 6]), ...weekdays([2026, 2, 9], [2026, 2, 20], 13.5)];
  check('서머타임으로 한 시간 밀린 봉도 잡음', day(dst[A.calendarBack(dst, { days: 30 })]) === '2026-02-18');
  const c = cr.map((_, i) => 100 + i);
  check('달력 등락: 30일 전 종가와 견줌', near(A.calendarReturn(cr, c, { days: 30 }), (100 + n - 1) / (100 + n - 31) - 1));

  // 52주 위치: 300봉 전에 고가 200 이 있다. 가상자산(365봉/해)에는 1년 안, 주식(약 261봉/해)에는 1년 밖
  const flat = (t, spikeBack) => { const m = t.length, b = { t, o: [], h: [], l: [], c: [], v: [] }; for (let i = 0; i < m; i++) { b.o.push(100); b.c.push(100); b.h.push(i === m - 1 - spikeBack ? 200 : 101); b.l.push(99); b.v.push(1000); } return b; };
  const qc = A.quickScan(flat(cr.slice(-600), 300)), qs = A.quickScan(flat(st.slice(-600), 300)), qs2 = A.quickScan(flat(st.slice(-600), 240));
  check('가상자산: 300봉 전 고가가 1년 안이라 위치 (100−99)/(200−99) = 1/101', near(qc.pos52, 1 / 101), String(qc.pos52));
  check('주식: 300봉 전은 1년 밖이라 위치 (100−99)/(101−99) = 0.5', near(qs.pos52, 0.5), String(qs.pos52));
  check('주식: 240봉 전은 1년 안이라 1/101', near(qs2.pos52, 1 / 101), String(qs2.pos52));
  const tl = A.technicalLens(flat(cr.slice(-600), 300)), it = tl.items.find((x) => /고저 범위/.test(x.label));
  check('기술 근거의 이름표: 최근 1년(365봉)', it && it.label === '최근 1년(365봉) 고저 범위 안 위치' && it.value === '1%', it && `${it.label} ${it.value}`);
});

// ---------------------------------------------------------------- A-20 닮은 추세 지표 묶기
section('A-20 추세 묶음', () => {
  const r = S.rng(5), t = weekdays([2023, 0, 2], [2026, 11, 7]), b = { t, o: [], h: [], l: [], c: [], v: [] }; let px = 100;
  for (let i = 0; i < t.length; i++) { const op = px, cl = op * Math.exp(0.002 + r.normal() * 0.01); b.o.push(op); b.c.push(cl); b.h.push(Math.max(op, cl) * 1.003); b.l.push(Math.min(op, cl) * 0.997); b.v.push(1e6); px = cl; }
  const L = A.technicalLens(b), fam = L.items.filter((x) => x.group === 'trend');
  // 묶음 10개: 종가와 이동평균 4(가중치 1·1·1·2) + 배열 2 + 200일선 기울기 1 + MACD 1 + 방향지수 1.5 + 슈퍼트렌드 1 + 일목 1 = 12.5 → 3
  // 같은 지표에서 나온 교차 신호(가중치 1씩)도 이 묶음에 든다(2026-12-10). 지표와 신호를 따로 센다.
  const sig = fam.filter((x) => x.label.startsWith('최근 신호'));
  check('추세 묶음: 지표 10개(12.5) + 교차 신호(1씩) → 3', fam.length - sig.length === 10 && L.trendGroup.nIndicators === 10 && L.trendGroup.nSignals === sig.length && near(L.trendGroup.rawWeight, 12.5 + sig.length) && near(fam.reduce((s, x) => s + x.weight, 0), 3), JSON.stringify(L.trendGroup));
  // 독립 재점검 지적: 봉이 모자라 방향을 못 정한 항목(dir=null)은 묶음 합에서 뺀다
  { const b2 = { t: b.t.slice(-100), o: b.o.slice(-100), h: b.h.slice(-100), l: b.l.slice(-100), c: b.c.slice(-100), v: b.v.slice(-100) }, L2 = A.technicalLens(b2), known = L2.items.filter((x) => x.group === 'trend' && x.dir !== null);
    check('봉 100개: 방향을 정한 추세 항목의 가중치 합이 3(자료 부족 항목은 빼고 셈)', near(known.reduce((s, x) => s + x.weight, 0), Math.min(3, L2.trendGroup.rawWeight)) && L2.trendGroup.weight === Math.min(3, L2.trendGroup.rawWeight), JSON.stringify(L2.trendGroup)); }
  check('묶음 밖(RSI) 가중치는 그대로 1', L.items.find((x) => x.label === 'RSI(14)').weight === 1);
});

// ---------------------------------------------------------------- A-13 최대 비중, A-15 수량 계산
section('A-13·15 입력', () => {
  const cols = [1, 2, 3, 4, 5, 6].map((s) => { const r = S.rng(s), a = []; for (let i = 0; i < 300; i++) a.push(0.0004 * s + r.normal() * 0.01); return a; });
  const a5 = PF.allocate(cols, { ppy: 252, rf: 0.03, cap: 0.05 }), a40 = PF.allocate(cols, { ppy: 252, rf: 0.03, cap: 0.4 });
  check('6종목에 최대 5% → 1/6 로 올려 씀을 알림', a5.capRaised === true && near(a5.capUsed, 1 / 6) && a5.capRequested === 0.05);
  check('그때 최대 샤프·최소 분산은 모두 1/6', a5.methods.maxSharpe.w.every((w) => near(w, 1 / 6, 1e-6)) && a5.methods.minVar.w.every((w) => near(w, 1 / 6, 1e-6)));
  check('6종목에 최대 40% 는 그대로', a40.capRaised === false && a40.capUsed === 0.4);
  const P = A.positionSize;
  check('자금 −1,000 → 0주', P({ capital: -1000, riskPct: 0.05, entry: 349.46, stop: 334.52 }).qty === 0);
  check('위험 −5% → 0주(예전에는 −34주)', P({ capital: 10000, riskPct: -0.05, entry: 349.46, stop: 334.52 }).qty === 0 && P({ capital: 10000, riskPct: -0.05, entry: 349.46, stop: 334.52 }).invalid);
  check('거래 단위 0 → 0주', P({ capital: 10000, riskPct: 0.01, entry: 100, stop: 90, lot: 0 }).qty === 0);
  check('정상: 위험 100 ÷ 주당 10 = 10주', P({ capital: 10000, riskPct: 0.01, entry: 100, stop: 90 }).qty === 10);
});

// ---------------------------------------------------------------- A-20 단기 국채 할인율
section('A-20 ^IRX', () => {
  // 할인율 3.6%, 91일: 365 × 0.036 ÷ (360 − 0.036 × 91) = 13.14 ÷ 356.724 = 3.68352%
  check('할인율 3.6% → 채권 환산 3.68352%', near(V.billDiscountToBey(3.6, 91), 3.68352003, 1e-8), String(V.billDiscountToBey(3.6)));
  check('할인율 0 → 0, 값 없음 → NaN', V.billDiscountToBey(0) === 0 && Number.isNaN(V.billDiscountToBey(NaN)));
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
