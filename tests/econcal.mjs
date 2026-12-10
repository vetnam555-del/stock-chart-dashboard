// 경제 지표 일정 읽기(web/js/lib/econcal.js) 검산: 이름, 값 적기, 한국 날짜, 오늘의 발표. 실행: jsc -m tests/econcal.mjs
// 줄의 모양과 이름은 2026-12-10 에 서버의 /api/macro/calendar 가 준 실제 응답에서 옮겨 적었다. 기대값은 손으로 구했다.
import * as E from '../web/js/lib/econcal.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; fails.push(`${name} ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); } };
const utc = (y, m, d, hh = 0, mi = 0) => Date.UTC(y, m - 1, d, hh, mi) / 1000;
const US = 'United States', KR = 'South Korea';

// ---- 이름: 앞서 영어로 남던 것
const ko = (e, c = US) => { const x = E.econName(e, c); return [x.ko, x.level, x.kind]; };
eq('금리 전망은 때마다 다른 이름', ['Current', '1st Yr', 'Longer'].map((x) => ko(`Interest Rate Projection - ${x}`)[0]), ['연준 위원들의 금리 전망(올해 말)', '연준 위원들의 금리 전망(내년 말)', '연준 위원들의 금리 전망(장기)']);
eq('앞에 나라 이름이 붙은 것', [ko('US Leading Index'), ko('French Car Registration', 'France'), ko('U.K. Construction Output', 'United Kingdom'), ko('HSBC India Services PMI', 'India'), ko('Italian Monthly Unemployment Rate', 'Italy')].map((x) => x[0]), ['경기 동행·선행지수', '자동차 판매·등록', '건설 생산·수주', '서비스업 구매관리자지수', '실업률']);
eq('한국의 서비스업 생산, 미국 재고·심리', [ko('Service Sector Output', KR)[0], ko('Business Inventories')[0], ko('NAHB Housing Market Index')[0], ko('Philly Fed New Orders')[0]], ['서비스업 생산', '기업 재고', '주택건설업 체감지수(NAHB)', '필라델피아 제조업 지수(세부)']);
eq('큰 발표의 정도는 그대로', ['CPI', 'Nonfarm Payrolls', 'GDP', 'Unemployment Rate', 'Retail Sales', 'Fed Interest Rate Decision', 'Imports', 'WPI', 'Factory Orders'].map((e) => ko(e)[1]), [3, 3, 3, 3, 3, 3, 1, 1, 1]);
eq('도쿄 물가 두 가지를 구분', [ko('Tokyo Core CPI', 'Japan')[0], ko('CPI Tokyo Ex Food & Energy', 'Japan')[0]], ['도쿄 소비자물가(신선식품 뺌)', '도쿄 소비자물가(식품·에너지 뺌)']);
eq('모르는 이름은 영어 그대로', ko('Some Brand New Survey'), ['Some Brand New Survey', 1, 'other']);

// ---- 값 적기
eq('K·M·B·T 를 만·억·조로(적힌 자릿수 그대로)', ['215K', '3.65M', '1.309M', '449.26B', '17,764.1B', '-42.65B', '$-45.2B', '500K', '5.4K', '75.321K', '0.215M'].map(E.econText), ['21.5만', '365만', '130.9만', '4,492.6억', '17.7641조', '-426.5억', '-452억 달러', '50만', '5,400', '7.5321만', '21.5만']);
eq('퍼센트·숫자·빈칸은 그대로', ['3.7%', '444.4', '-0.20%', 'n/a', null, undefined, ' '].map(E.econText), ['3.7%', '444.4', '-0.20%', 'n/a', null, null, null]);

// ---- 단위와 '증감'. 값은 2026-12-10 응답의 줄 그대로. 원유 재고·취업자의 값은 수준이 아니라 앞 조사보다 늘고 준 양이다(쿠싱 재고 -0.530M, 취업자 -6K)
const unit = (c, e, a, x = null, p = null) => { const r = E.econRows({ days: [{ date: '2026-12-09', rows: [[1, c, e, a, x, p]] }] })[0]; return [r.ko, E.econShown(r, a), r.ask]; };
eq('재고와 취업자는 증감이라고 적고 단위를 붙임', [unit(US, 'Crude Oil Inventories', '2.360M', '1.500M', '3.288M'), unit(US, 'Nonfarm Payrolls', '-6K', '92K', '144K'), unit(US, 'ADP Nonfarm Employment Change', '76K'), unit(US, 'Natural Gas Storage', '-24B'), unit('Canada', 'Employment Change', '23.9K'), unit(US, 'Heating Oil Stockpiles', '-0.938M')],
  [['원유 재고 증감', '236만 배럴', null], ['비농업 취업자 수 증감', '-6,000명', null], ['민간 고용(ADP) 증감', '7.6만 명', null], ['에너지 재고·생산 증감', '-240억 세제곱피트', null], ['고용(세부) 증감', '2.39만 명', null], ['에너지 재고·생산 증감', '-93.8만 배럴', null]]);
eq('수준인 값에는 증감을 붙이지 않음', [unit(US, 'Initial Jobless Claims', '181K'), unit(US, 'Existing Home Sales', '3.65M'), unit(US, 'CPI', '3.7%'), unit(US, 'U.S. Baker Hughes Oil Rig Count', '413')], [['신규 실업수당 청구', '18.1만 명', null], ['기존 주택 판매', '365만', null], ['소비자물가', '3.7%', null], ['에너지 재고·생산', '413', null]]);
const NOCCY = '출처가 통화를 적지 않음';
eq('금액: 미국과 (USD) 만 달러, 나머지는 통화를 모른다고 알림', [unit(US, 'Exports', '331.40B'), unit('China', 'Trade Balance', '791.03B'), unit('China', 'Trade Balance (USD)', '117.54B'), unit(KR, 'FX Reserves - USD', '449.26B'), unit('Germany', 'German Trade Balance', '11.9B'), unit('France', 'French Reserve Assets Total', '346,987.0M'), unit(US, 'US Foreign Buying, T-bonds', '80.80B'), unit(US, 'Federal Budget Balance', '$-264.7B'), unit('Japan', 'Foreign Bonds Buying', '-37.1B')],
  [['수출', '3,314억 달러', null], ['무역수지', '7,910.3억', NOCCY], ['무역수지(달러 기준)', '1,175.4억 달러', null], ['외환보유액', '4,492.6억 달러', null], ['무역수지', '119억', NOCCY], ['외환보유액', '3,469.87억', NOCCY], ['나라 사이의 투자 자금', '808억 달러', null], ['연방 재정수지', '-2,647억 달러', null], ['나라 사이의 투자 자금', '-371억', NOCCY]]);
eq('출처의 단위가 틀린 중국 수출, 비율로 온 수출', [unit('China', 'Exports', '23.40M', null, '28.70M'), unit('China', 'Exports', '5.8%')], [['수출', '2,340만', '출처의 단위가 잘못된 것으로 보임'], ['수출', '5.8%', null]]);

// ---- 한국 날짜와 오늘의 발표
eq('한국 시각', [E.seoulDay(utc(2026, 12, 10, 14, 59)), E.seoulDay(utc(2026, 12, 10, 15)), E.seoulTime(utc(2026, 12, 10, 13, 30)), E.addDays('2026-12-31', 1), E.addDays('2026-03-01', -1)], ['2026-12-10', '2026-12-11', '22:30', '2027-01-01', '2026-02-28']);
const cal = { days: [
  { date: '2026-12-09', rows: [[utc(2026, 12, 9, 19), US, 'Fed Interest Rate Decision', '4.00%', '4.00%', '4.00%'], [utc(2026, 12, 9, 12), US, 'MBA Mortgage Applications', '1.1%', null, '2.0%']] },
  { date: '2026-12-10', rows: [[utc(2026, 12, 10, 13, 30), US, 'CPI', null, '3.7%', '3.7%'], [utc(2026, 12, 10, 13, 30), US, 'CPI', null, '-0.1%', '0.4%'], [utc(2026, 12, 10, 0), KR, 'Unemployment Rate', null, null, '2.5%'], [utc(2026, 12, 10, 21), US, 'Fed Waller Speaks', null, null, null], [null, 'Russia', 'Russia - Non Trading Day', null, null, null], [null, US, 'United States - Christmas', null, null, null], [null, US, 'United States - Christmas', null, null, null]] },
  { date: '2026-12-11', rows: [] }] };
// 지금 = 한국 12-10 09:30. 미국 동부 12-09 14:00 의 연준 결정은 한국 12-10 04:00 이라 들어오고, 12-10 16:00(한국 12-11 06:00)의 연설은 빠진다
const now = utc(2026, 12, 10, 0, 30), T = E.todaysEvents(cal, { nowSec: now });
eq('오늘의 발표: 이른 순, 시각 없는 것은 뒤, 같은 휴장은 한 줄', T.map((r) => [r.t ? E.seoulTime(r.t) : null, r.countryKo, r.ko]), [['04:00', '미국', '연준 기준금리 결정'], ['09:00', '한국', '실업률'], ['22:30', '미국', '소비자물가'], ['22:30', '미국', '소비자물가'], [null, '러시아', '증시 휴장'], [null, '미국', '증시 휴장']]);
eq('쌍둥이 표시는 발표에만', T.map((r) => r.twin), [false, false, true, true, false, false]);
eq('나라와 정도로 거름', E.todaysEvents(cal, { nowSec: now, countries: [KR], minLevel: 3 }).map((r) => r.ko), ['실업률']);
eq('한국 자정이 지나면 다음 날', E.todaysEvents(cal, { nowSec: utc(2026, 12, 10, 15) }).map((r) => r.ko), ['연준 인사 연설(Waller)']);
eq('줄의 모양은 econRows 와 같음', Object.keys(T[0]), Object.keys(E.econRows(cal)[0]));
eq('자료가 없어도 빈 목록', [E.todaysEvents(null, { nowSec: now }), E.todaysEvents({ days: [] }, { nowSec: now })], [[], []]);
eq('날짜별 묶음', E.econByDay(E.econRows(cal)).map((g) => [g.day, g.rows.length]), [['2026-12-09', 1], ['2026-12-10', 6], ['2026-12-11', 1]]);

// ---- 같은 이름 두 줄의 기준. 2026-12-10 응답: 미국 CPI 직전 값 3.7%·0.4%, 기존 주택 판매 3.75M·-5.5%, 한국 GDP 0.6%·3.7%
const R = (rows) => E.econRows({ days: [{ date: '2026-12-10', rows }] }), t0 = utc(2026, 12, 10, 13, 30), basis = (rows, f) => { const m = E.twinBasis(rows, f); return rows.map((r) => m.get(r) || null); };
const cpi = R([[t0, US, 'CPI', null, '3.7%', '3.7%'], [t0, US, 'CPI', null, '-0.1%', '0.4%']]);
eq('직전 값이 전년 대비 통계와 같은 줄을 가림', basis(cpi, () => ({ yoy: 3.72 })), ['전년 대비', '전월 대비']);
eq('둘 다 맞거나 둘 다 아니면 적지 않음', [basis(cpi, () => ({ yoy: 2.1 })), basis(cpi), basis(R([[t0, US, 'CPI', null, null, '0.4%'], [t0, US, 'CPI', null, null, '0.4%']]), () => ({ yoy: 0.4 })), basis(cpi, () => ({ yoy: 3.7, mom: 3.7 }))], [[null, null], [null, null], [null, null], [null, null]]);
eq('전년 대비를 몰라도 전월 대비로 가림(2026-10 계절 조정 물가 +0.35%)', basis(cpi, () => ({ yoy: null, mom: 0.35 })), ['전년 대비', '전월 대비']);
eq('대소문자만 다른 이름도 같은 발표', R([[t0, US, 'PCE Price index', null, null, '3.8%'], [t0, US, 'PCE price index', null, null, '0.3%'], [t0, US, 'PCE Prices', null, null, '2.1%']]).map((r) => r.twin), [true, true, false]);
eq('단위가 다르면 변화율과 값', basis(R([[t0, US, 'Existing Home Sales', null, '3.65M', '3.75M'], [t0, US, 'Existing Home Sales', null, null, '-5.5%']])), ['값 자체', '변화율']);

// ---- 관심 종목 실적. 장 마감 뒤 발표는 한국 날짜로 다음 날, 버크셔는 기호의 점·붙임표가 달라도 찾는다
const ec = { columns: ['symbol', 'name', 'time', 'marketCap', 'epsForecast', 'estimates', 'fiscalQuarter', 'lastYearEps', 'lastYearDate'], days: [{ date: '2026-12-31', rows: [['AVGO', 'Broadcom', 'after', 1, 1.87, 9, 'Oct/2026', 1.42, '2025-12-11'], ['BRK.B', 'Berkshire', 'pre', 1, null, 0, '', null, null], ['ZZZ', 'Other', 'pre', 1, 1, 1, '', 1, null]] }] };
eq('실적 줄', E.earningsRows(ec, [{ symbol: 'AVGO', name: '브로드컴' }, { symbol: 'BRK-B', name: '' }]).map((r) => [r.day, r.symbol, r.name, r.when, r.eps, r.lastEps]), [['2027-01-01', 'AVGO', '브로드컴', 'after', 1.87, 1.42], ['2026-12-31', 'BRK-B', 'Berkshire', 'pre', null, null]]);
eq('실적 달력이 없으면 빈 목록', E.earningsRows(null, []), []);

out(fails.map((x) => `✗ ${x}`).join('\n')); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
if (fail) throw new Error(`검산 실패 ${fail}건`);
