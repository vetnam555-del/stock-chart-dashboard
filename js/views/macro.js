// 거시 지표: 세계 지수, 미국 금리 곡선과 장단기 차이, 변동성(VIX), 달러·환율, 원자재·비트코인, 미국 업종 ETF, 그리고 경제 발표 통계.
// 그리고 두 주치 경제 지표 발표 일정(나스닥, 계산은 lib/econcal.js).
// 위쪽 칸들은 시장에서 거래되는 가격·금리다(종가만 받는 가벼운 주소를 쓴다). 아래 세 칸은 발표 통계다(최근 10년):
// 미국 물가·고용은 미국 노동통계국, 나라별 정책금리·물가는 국제결제은행(둘 다 월별),
// 나라별 성장률·실업률·산업생산·경기선행지수·소매판매·무역·장기 금리·심리지수는 OECD(분기·월별)와 세계은행(연간)에서 온다.
// 선물 만기 곡선은 고른 상품 하나의 만기들만 그때 받는다(계산은 lib/macrostats.js 의 futuresCurve).
import { h, mount, fmt, card, note, warn, table, chg, fill, stat, isNum, segmented, field, button, select, checkbox, store, toast } from '../ui/dom.js';
import { xyPlot, spark, meter } from '../ui/plots.js';
import { apiGet, INDEXES, MACRO, SECTOR_ETFS, getMacroUS, getMacroWorld, getMacroGrowth, getMacroYields, getEconCalendar, getEarningsCalendar, isUsListed } from '../data/api.js';
import { mean } from '../lib/stats.js';
import { billDiscountToBey } from '../lib/valuation.js';
import * as MS from '../lib/macrostats.js';
import * as EC from '../lib/econcal.js';

const YIELDS = [['^IRX', '3개월'], ['^FVX', '5년'], ['^TNX', '10년'], ['^TYX', '30년']];
const YIELD_SET = new Set(YIELDS.map((y) => y[0]));
const OTHERS = MACRO.filter((m) => !YIELD_SET.has(m.symbol)); // VIX, 달러 지수, 환율, 원자재, 비트코인
const PERIODS = [['d1', '1일'], ['w1', '1주'], ['m1', '1개월'], ['m3', '3개월'], ['y1', '1년']];
const DXY = 'DX-Y.NYB';
const sparkOf = (symbols, range, force) => apiGet('spark', { symbols: symbols.join(','), interval: '1d', range }, { ttl: 60000, force });
const head = (title, sub = null) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, title), sub ? h('span', { class: 'sub' }, sub) : null);
const dg = (v) => (Math.abs(v) >= 10000 ? 0 : 2);

// ---------------------------------------------------------------- 경제 발표 통계(월별). 계산은 lib/macrostats.js 가 한다
// 미국(노동통계국). kind: yoy = 전년 같은 달 대비 %, mom = 전달 대비 %, level = 받은 값 그대로(%), diff = 전달 대비 증감(받은 값은 천 명 단위)
const US_STATS = [
  { id: 'cpi', label: '소비자물가 전년 대비', series: 'CUUR0000SA0', kind: 'yoy', digits: 2, desc: '소비자물가지수(모든 품목, 계절 조정 전)를 1년 전 같은 달과 견준 값' },
  { id: 'core', label: '근원 물가 전년 대비', series: 'CUUR0000SA0L1E', kind: 'yoy', digits: 2, desc: '식품·에너지를 뺀 소비자물가지수(계절 조정 전)를 1년 전 같은 달과 견준 값' },
  { id: 'cpim', label: '소비자물가 전달 대비', series: 'CUSR0000SA0', kind: 'mom', digits: 2, desc: '소비자물가지수(모든 품목, 계절 조정)를 바로 앞 달과 견준 값' },
  { id: 'ppi', label: '생산자물가 전년 대비', series: 'WPUFD4', kind: 'yoy', digits: 2, desc: '생산자물가지수(최종 수요, 계절 조정 전)를 1년 전 같은 달과 견준 값' },
  { id: 'unemp', label: '실업률', series: 'LNS14000000', kind: 'level', digits: 1, desc: '실업률(계절 조정)' },
  { id: 'jobs', label: '비농업 취업자 증감', series: 'CES0000000001', kind: 'diff', digits: 1, desc: '비농업 취업자 수(계절 조정)가 바로 앞 달보다 늘거나 준 수' },
  { id: 'wage', label: '시간당 임금 전년 대비', series: 'CES0500000003', kind: 'yoy', digits: 2, desc: '민간 부문 평균 시간당 임금(계절 조정)을 1년 전 같은 달과 견준 값' },
  { id: 'part', label: '경제활동참가율', series: 'LNS11300000', kind: 'level', digits: 1, desc: '경제활동참가율(계절 조정)' },
];
const SPANS = [[120, '10년'], [60, '5년'], [36, '3년']];
// 나라(국제결제은행의 지역 기호). 색은 이 순서로 나라에 고정한다: 앞의 여덟은 실선, 그 뒤는 같은 색 차례를 점선으로 쓴다(고른 나라가 바뀌어도 같은 나라는 같은 색·같은 선).
// 독일·프랑스는 성장·고용 칸에만 나온다(정책금리는 유로 지역 하나라서). 앞 나라들의 색이 바뀌지 않게 맨 뒤에 붙였다.
const AREA_NAME = { US: '미국', XM: '유로 지역', JP: '일본', GB: '영국', CN: '중국', KR: '한국', IN: '인도', BR: '브라질', CA: '캐나다', AU: '호주', CH: '스위스', MX: '멕시코', DE: '독일', FR: '프랑스' };
const AREA_ORDER = ['US', 'XM', 'JP', 'GB', 'CN', 'KR', 'IN', 'BR', 'CA', 'AU', 'CH', 'MX', 'DE', 'FR'];
const DEFAULT_AREAS = ['US', 'KR', 'JP', 'XM', 'CN', 'GB'], MAX_AREAS = 6;
// 국제결제은행이 '정책금리'로 싣는 금리는 나라마다 종류가 다르다. 그 자료의 설명 칸(COMPILATION)을 2026-12-10 에 읽고 옮겼다.
const POLICY_KIND = { US: '연방기금금리 목표 범위의 가운데 값', XM: '예금 금리', JP: '하루짜리 금리 목표', GB: '영국 중앙은행 기준금리', CN: '대출우대금리(1년) †', KR: '한국은행 기준금리', IN: '하루짜리 환매조건부채권 금리', BR: '하루짜리(셀릭) 금리 목표', CA: '하루짜리 금리 목표', AU: '하루짜리 금리 목표', CH: '스위스 중앙은행 정책금리', MX: '하루짜리 금리 목표' };
// 최근 10년 안에 싣는 금리의 종류가 바뀐 나라: [바뀐 달, 설명]. 그 나라를 골랐을 때 그림의 그달에 번호 붙은 세로선을 긋고 아래에 풀이를 적는다.
const POLICY_BREAK = {
  XM: ['2024-09', '유로 지역: 9월 18일부터 예금 금리, 그 전은 주요 재융자 금리. 그달에 0.75%p 내려 보이지만 0.50%p는 기준이 바뀐 차이이고 실제 인하는 0.25%p입니다. 그 전 값은 같은 때의 예금 금리보다 높게 적혀 있습니다.'],
  JP: ['2024-03', '일본: 3월 21일부터 하루짜리 금리 목표, 그 전은 은행이 일본은행에 맡긴 돈의 일부에 매기던 금리.'],
  CN: ['2019-08', '중국: 8월 20일부터 대출우대금리(1년), 그 전은 1년 만기 공식 대출 금리.'],
  CH: ['2019-06', '스위스: 6월 13일부터 정책금리, 그 전은 목표 범위의 가운데 값.'],
};
const CN_TIP = '1년 만기 대출우대금리(은행이 우량 고객에게 매기는 대출 금리) 기준';
const SLOTS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'], DASHES = [null, [6, 4], [2, 3]];
const { priceStats, signed } = MS;
const pctText = (v, d = 2) => (isNum(v) ? `${fmt.num(v, d)}%` : '-');
const rateDigits = (v) => (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 ? 3 : 2);   // 정책금리: 3.875 처럼 셋째 자리가 있으면 그대로 적는다
const rateText = (v) => (isNum(v) ? `${fmt.num(v, rateDigits(v))}%` : '-');
const ppText = (v, d = 2) => (isNum(v) ? `${signed(v, fmt.num(v, d))}%p` : '-');
const manText = (v, d = 1) => (isNum(v) ? `${signed(v, fmt.num(v / 10, d))}만 명` : '-');   // 천 명 단위로 온 값을 만 명으로 적는다
const statSeries = (st, raw) => (st.kind === 'yoy' ? MS.yoy(raw) : st.kind === 'mom' ? MS.mom(raw) : st.kind === 'diff' ? MS.diff(raw) : MS.fillGaps(raw));
const statVal = (st, v) => (st.kind === 'diff' ? manText(v, st.digits) : pctText(v, st.digits));
// 앞선 값과의 차이는 화면에 적힌(반올림한) 값끼리 뺀다. 2.56% 와 2.45% 를 나란히 적고 차이를 +0.12%p 라고 하면 셈이 어긋나 보이기 때문이다.
const shownNum = (v, d) => Number(fmt.num(v, d).replace(/,/g, ''));
const statShown = (st, v) => shownNum(st.kind === 'diff' ? v / 10 : v, st.digits);
const statDelta = (st, a, b) => { if (!isNum(a) || !isNum(b)) return '-'; const d = statShown(st, a) - statShown(st, b), t = signed(d, fmt.num(d, st.digits)); return st.kind === 'diff' ? `${t}만 명` : `${t}%p`; };
const stampOf = (ts) => (isNum(ts) ? fmt.bar(ts, -new Date(ts * 1000).getTimezoneOffset() * 60, true) : '알 수 없음');
const group = (label, control) => h('div', { class: 'field' }, h('span', { class: 'field-l' }, label), control);   // 누름단추 묶음용 이름표(label 로 감싸면 이름표를 눌렀을 때 첫 단추가 눌린다)
// 발표 통계는 한 번 받으면 오래 쓴다(서버가 반나절 저장). 받지 못했을 때 '다시 시도'를 연달아 눌러도 출처를 거듭 부르지 않게 1분은 쉰다
// (미국 노동통계국은 열쇠 없이 하루 25번까지만 답한다). 화면에서 출처를 억지로 다시 부르는 길은 두지 않는다.
const guarded = (get) => {
  let failAt = 0, failMsg = '';
  return async () => {
    const wait = 60000 - (Date.now() - failAt); if (wait > 0) throw new Error(`${failMsg} (방금 받지 못해 ${Math.ceil(wait / 1000)}초 뒤에 다시 받을 수 있습니다)`);
    try { return await get(); } catch (e) { failAt = Date.now(); failMsg = (e && e.message) || String(e); throw e; }
  };
};
const usGet = guarded(() => getMacroUS()), worldGet = guarded(() => getMacroWorld()), growthGet = guarded(() => getMacroGrowth());
// 그림 옆에 두는 '표로 보기'. 달 이름이 YYYY-MM 로 나오고 최근 달만 추리도록 그림에 딸린 기본 표 대신 쓴다. build() 가 표를 돌려준다.
function tableToggle(label, build) {
  const box = h('div', { hidden: true }), btn = button(label, () => { box.hidden = !box.hidden; btn.setAttribute('aria-expanded', String(!box.hidden)); btn.textContent = box.hidden ? label : '표 닫기'; if (!box.hidden) mount(box, build()); }, 'xs ghost');
  btn.setAttribute('aria-expanded', 'false');
  return { btn, box, refresh: () => { if (!box.hidden) mount(box, build()); } };
}
// ---- 경제 지표 일정. 나라 이름은 출처(나스닥)의 영어 이름이 열쇠다
const CAL_MAIN = ['United States', 'South Korea', 'Euro Zone', 'China', 'Japan', 'United Kingdom'];
const CAL_LEVELS = [[3, '가장 큰 발표만'], [2, '자주 말하는 것까지'], [1, '모두']];
const CAL_SIDE = new Set(['auction', 'position', 'speech']);   // 처음에는 감추는 종류(중앙은행 총재·의장의 연설은 정도가 3 이라 늘 보인다)
const WEEK = ['일', '월', '화', '수', '목', '금', '토'], dayText = (day) => { const d = new Date(`${day}T00:00:00Z`); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WEEK[d.getUTCDay()]})`; };
const EARN_WHEN = { after: ['새벽', '미국 장 마감 뒤'], pre: ['밤', '미국 장 시작 전'] };   // 출처는 시각이 아니라 장 앞뒤만 알려 준다
// 미국 물가·임금 발표의 두 줄(전년 대비·전월 대비)을 노동통계국 통계로 가려 낸다: 이름 → [전년 대비를 낼 계열, 전월 대비를 낼 계열(계절 조정)].
// 견주는 것은 '직전' 값이고, 발표한 달의 두 달 앞 통계다(12월에 나오는 것은 11월 값이고 직전은 10월 값).
const CAL_BLS = { CPI: ['CUUR0000SA0', 'CUSR0000SA0'], 'Core CPI': ['CUUR0000SA0L1E', null], PPI: ['WPUFD4', null], 'Average Hourly Earnings': ['CES0500000003', 'CES0500000003'] };
const blsBefore = (us) => (row) => {
  const ids = row.country === 'United States' ? CAL_BLS[row.event] : null, S = (us && us.series) || {}; if (!ids || !isNum(row.t)) return null;
  const at = MS.shiftMonth(MS.secToMonth(row.t), -2), val = (id, fn) => (id && S[id] ? MS.valueAt(fn(S[id]), at) : null); return { yoy: val(ids[0], MS.yoy), mom: val(ids[1], MS.mom) };
};
const gone = (text) => h('span', { class: 'muted' }, text);
// 나라의 색·선 모양·이름. 발표 통계 칸들이 같은 나라에 같은 색을 쓰도록 AREA_ORDER 의 자리로 정한다(목록에 없는 기호는 그 뒤 차례).
const areaStyle = (order) => {
  const slotOf = (a) => { const i = AREA_ORDER.includes(a) ? AREA_ORDER.indexOf(a) : AREA_ORDER.length + order.filter((x) => !AREA_ORDER.includes(x)).indexOf(a); return { color: SLOTS[i % 8], dash: DASHES[Math.min(2, Math.floor(i / 8))] }; };
  const nameOf = (a) => AREA_NAME[a] || a, lineName = (a) => `${nameOf(a)}${slotOf(a).dash ? ' (점선)' : ''}`;
  const swBg = (a) => { const s = slotOf(a); return s.dash ? `repeating-linear-gradient(90deg, var(${s.color}) 0 3px, transparent 3px 5px)` : `var(${s.color})`; };   // 점선 나라는 색 표시도 끊어 그린다
  return { slotOf, nameOf, lineName, swBg };
};
// 나라별 성장·고용·경기(OECD 는 분기·월별, 세계은행은 연간). grp·from 은 서버 응답에서의 자리, cal 은 기간 단위(lib/macrostats.js 의 CAL),
// calc: 'yoy' 는 받은 지수로 전년 같은 기간 대비를 이 화면에서 계산한다는 뜻('gap' 은 두 열의 차이, 'range' 는 그 나라의 최근 10년 범위에서의 자리), zero 는 0 선을, base 는 기준선을 긋는다.
// tab 은 통계 묶음이다(없으면 base). 열넷을 한 표에 다 놓으면 읽을 수 없어 묶음마다 표를 따로 둔다.
const G_TABS = [['base', '성장·고용·경기'], ['trade', '소비·무역·금리'], ['mood', '심리']], tabOf = (st) => st.tab || 'base';
const G_STATS = [
  { id: 'gdpYoy', grp: 'quarterly', cal: 'quarter', label: '성장률(전년 같은 분기 대비)', col: '성장률 · 전년 대비', short: '성장률', digits: 2, zero: true, org: 'OECD', code: 'B1GQ_Q · GY', desc: '실질 국내총생산(계절 조정)을 1년 전 같은 분기와 견준 값' },
  { id: 'gdpQoq', grp: 'quarterly', cal: 'quarter', label: '성장률(전분기 대비)', col: '성장률 · 전분기 대비', short: '성장률', digits: 2, zero: true, org: 'OECD', code: 'B1GQ_Q · G1', desc: '실질 국내총생산(계절 조정)을 바로 앞 분기와 견준 값. 연율로 바꾸지 않은 값이라, 전분기 대비를 연율로 적는 미국 발표문의 숫자는 이 값의 네 배쯤입니다' },
  { id: 'unemp', grp: 'monthly', cal: 'month', label: '실업률', col: '실업률', short: '실업률', digits: 1, org: 'OECD', code: 'UNEMP', desc: '실업률(계절 조정, 경제활동인구 대비)' },
  { id: 'ipYoy', grp: 'monthly', from: 'ipIndex', calc: 'yoy', cal: 'month', label: '산업생산(전년 같은 달 대비)', col: '산업생산 · 전년 대비', short: '산업생산', digits: 2, zero: true, org: 'OECD', code: 'PRVM · BTE · IX', desc: '산업생산 지수(건설 제외, 계절 조정)를 1년 전 같은 달과 견준 값. 받은 지수로 이 화면에서 계산했습니다' },
  { id: 'cli', grp: 'monthly', cal: 'month', label: '경기선행지수', col: '경기선행지수', short: '경기선행지수', digits: 2, unit: '', base: 100, org: 'OECD', code: 'LI', desc: 'OECD 경기선행지수(진폭 조정). 장기 추세 수준을 100으로 둔 지수라 100 위아래와 오르내림을 함께 봅니다' },
  { id: 'wbGdp', grp: 'annual', from: 'gdp', cal: 'year', label: '연간 성장률(세계은행)', col: '연간 성장률(세계은행)', digits: 2, zero: true, org: '세계은행', code: 'NY.GDP.MKTP.KD.ZG', desc: '실질 국내총생산의 한 해 성장률' },
  { id: 'wbUnemp', grp: 'annual', from: 'unemp', cal: 'year', label: '연간 실업률(세계은행)', col: '연간 실업률(세계은행)', digits: 2, org: '세계은행', code: 'SL.UEM.TOTL.ZS', desc: '한 해 실업률. 국제노동기구가 나라끼리 견줄 수 있게 추정한 값이라 각 나라의 발표와 다를 수 있습니다' },
  { id: 'retailYoy', tab: 'trade', grp: 'monthly', cal: 'month', label: '소매판매(전년 같은 달 대비)', col: '소매판매 · 전년 대비', short: '소매판매', digits: 2, zero: true, org: 'OECD', code: 'TOVM · G47 · GY', desc: '가게와 온라인에서 팔린 양(물가 영향을 뺀 값, 계절 조정)을 1년 전 같은 달과 견준 값' },
  { id: 'exportsYoy', tab: 'trade', grp: 'monthly', cal: 'month', label: '수출(전년 같은 달 대비)', col: '수출 · 전년 대비', short: '수출·수입', digits: 2, zero: true, org: 'OECD', code: 'EX · GY', desc: '상품 수출액(달러로 바꾼 값, 계절 조정)을 1년 전 같은 달과 견준 값. 그 나라 돈의 값이 오르내린 몫도 섞여 있습니다' },
  { id: 'importsYoy', tab: 'trade', grp: 'monthly', from: 'imports', calc: 'yoy', cal: 'month', label: '수입(전년 같은 달 대비)', col: '수입 · 전년 대비', short: '수출·수입', digits: 2, zero: true, org: 'OECD', code: 'IM · USD', desc: '상품 수입액(달러로 바꾼 값, 계절 조정)을 1년 전 같은 달과 견준 값. 받은 금액으로 이 화면에서 계산했고, 그 나라 돈의 값이 오르내린 몫도 섞여 있습니다' },
  { id: 'tradeGap', tab: 'trade', grp: 'monthly', from: 'exports', less: 'imports', calc: 'gap', cal: 'month', label: '무역수지(수출 − 수입)', col: '무역수지(한 달)', short: '수출·수입', digits: 0, unit: 'usd', zero: true, org: 'OECD', code: 'EX − IM · USD', desc: '한 달 상품 수출액에서 수입액을 뺀 값(계절 조정, 억 달러). 여행·운송 같은 서비스는 들어 있지 않고, 이 화면에서 뺀 값이라 각 나라의 발표와 다를 수 있습니다' },
  { id: 'longRate', tab: 'trade', grp: 'monthly', cal: 'month', label: '장기 금리', col: '장기 금리', short: '장기 금리', digits: 2, org: 'OECD', code: 'IRLT', desc: '대개 10년 만기 국채 금리의 한 달 평균(연 %)', odd: { BR: '국채 금리가 아니라 국책은행 대출에 쓰는 금리로 보입니다. 석 달마다 한 번만 바뀌고 정책금리보다 훨씬 낮습니다' } },
  { id: 'consumerConf', tab: 'mood', grp: 'monthly', calc: 'range', cal: 'month', label: '소비자 심리', col: '소비자 심리 · 10년 범위에서의 자리', short: '소비자 심리', digits: 0, org: 'OECD', code: 'CCICP', desc: '살림살이와 경기를 소비자에게 물어 만든 지수(계절 조정)가 그 나라의 최근 10년 범위에서 어디쯤인지. 가장 낮았던 달이 0%, 가장 높았던 달이 100%입니다' },
  { id: 'businessConf', tab: 'mood', grp: 'monthly', calc: 'range', cal: 'month', label: '제조업 심리', col: '제조업 심리 · 10년 범위에서의 자리', short: '제조업 심리', digits: 0, org: 'OECD', code: 'BCICP · C', desc: '주문과 생산을 제조업체에 물어 만든 지수(계절 조정)가 그 나라의 최근 10년 범위에서 어디쯤인지. 가장 낮았던 달이 0%, 가장 높았던 달이 100%입니다' },
];
const LATE_GROUPS = [['분기 성장률', ['gdpYoy', 'gdpQoq']], ['실업률', ['unemp']], ['산업생산', ['ipYoy']], ['경기선행지수', ['cli']], ['세계은행 연간 값', ['wbGdp', 'wbUnemp']], ['소매판매', ['retailYoy']], ['수출·수입', ['exportsYoy', 'importsYoy', 'tradeGap']], ['장기 금리', ['longRate']], ['소비자 심리', ['consumerConf']], ['제조업 심리', ['businessConf']]];
const ENDED = 12;   // 달·분기 통계가 이보다 여러 달 밀려 있으면 그 나라는 더 나오지 않는 것으로 보고 표와 그림에서 뺀다(예: 영국 제조업 심리는 2021-12 가 마지막)
const PERIOD_NAME = { month: '달', quarter: '분기', year: '해' }, FLAG_NAME = { E: '추정', P: '잠정' };
const GROWTH_ERR = { oecdQuarterly: 'OECD 분기 성장률', oecdMonthly: 'OECD 월별 통계(실업률·산업생산·경기선행지수)', oecdMore: 'OECD 월별 통계(소매판매·수출입·장기 금리·심리)', worldBank: '세계은행 연간 값' };
const GROWTH_PART = { oecdQuarterly: 'OECD 분기', oecdMonthly: 'OECD 고용·경기', oecdMore: 'OECD 소비·무역·금리·심리', worldBank: '세계은행' };   // 받은 시각을 요청마다 적을 때 쓰는 짧은 이름
// OECD 의 유로 지역 묶음 기호 풀이. 유로스타트는 EA20 을 '스무 나라(2023~2025년)', 2026년부터를 스물한 나라(EA21)로 적는다
const EA_GLOSS = { EA20: '스무 나라 기준이라 2026년에 유로를 쓰기 시작한 불가리아는 빠져 있음' };
const gVal = (st, v) => (st.unit === '' ? fmt.num(v, st.digits) : st.unit === 'usd' ? `${fmt.num(v * 10, st.digits)}억 달러` : pctText(v, st.digits));   // 금액은 십억 달러로 온다
// ---- 선물 만기 곡선. ends 는 마지막 거래일을 세는 규칙(lib/macrostats.js 의 lastTradeDay). 거래가 있는 달만 적는다(codes: F 1월 · G 2월 · H 3월 · J 4월 · K 5월 · M 6월 · N 7월 · Q 8월 · U 9월 · V 10월 · X 11월 · Z 12월)
const FUTURES = [
  { id: 'CL', name: '원유(예시)', root: 'CL', tail: '.NYM', codes: 'FGHJKMNQUVXZ', ends: 'oil', unit: '1배럴에 달러', digits: 2, why: '당장 쓸 원유가 모자라면 가까운 만기가 비싸지고, 남아돌면 먼 만기가 비싸지는 편입니다.' },
  { id: 'NG', name: '천연가스(예시)', root: 'NG', tail: '.NYM', codes: 'FGHJKMNQUVXZ', ends: 'gas', unit: '열량 100만 BTU에 달러', digits: 3, why: '난방을 많이 하는 겨울 만기가 비싸고 봄 만기가 싼 모양이 흔합니다. 철에 따른 차이이지 값이 오르내린다는 신호가 아닙니다.' },
  { id: 'GC', name: '금(예시)', root: 'GC', tail: '.CMX', codes: 'GJMQZ', ends: 'metal', unit: '1트로이온스(약 31.1g)에 달러', digits: 1, why: '금은 보관하기 쉬워서, 만기까지의 이자와 보관료만큼 먼 만기가 비싼 모양이 보통입니다.' },
  { id: 'HG', name: '구리(예시)', root: 'HG', tail: '.CMX', codes: 'HKNUZ', ends: 'metal', unit: '1파운드(약 454g)에 달러', digits: 3, why: '창고에 쌓인 구리가 넉넉하면 먼 만기가 비싸고, 모자라면 가까운 만기가 비싸지는 편입니다.' },
  { id: 'ZC', name: '옥수수(예시)', root: 'ZC', tail: '.CBT', codes: 'HKNUZ', ends: 'corn', unit: '1부셸(약 25kg)에 센트', digits: 2, why: '미국의 가을 수확을 사이에 두고 값이 갈립니다. 7월 만기까지는 앞선 가을에 거둔 것, 12월 만기는 그해 가을에 새로 거둘 것의 값입니다.' },
  { id: 'ES', name: 'S&P 500(예시)', root: 'ES', tail: '.CME', codes: 'HMUZ', ends: 'index', unit: '지수', digits: 2, why: '만기까지의 이자에서 배당을 뺀 만큼 만기마다 값이 다릅니다. 먼 만기가 비싸다고 해서 시장이 상승을 내다본다는 뜻은 아닙니다.' },
];

export default {
  id: 'macro', title: '거시 지표', uses: [],
  async render(root, ctx) {
    let alive = true, period = 'm1', G = {}, forceNext = false, loadNo = 0;
    const el = Object.fromEntries(['idx', 'cal', 'curve', 'spread', 'vix', 'dxy', 'others', 'fut', 'sector', 'us', 'world', 'growth'].map((k) => [k, h('div', { class: 'col' })])), stamp = h('span', { class: 'muted' });
    // 묶음별로 따로 받는다(지수·그 밖의 지표·업종·금리). 한 묶음이 늦거나 실패해도 나머지 칸은 먼저 채워지고,
    // 실패한 묶음은 비워 두어 '다시 시도'를 누르면 새로 요청한다.
    const GROUPS = { idx: [INDEXES.map((x) => x.symbol), '1y'], oth: [OTHERS.map((x) => x.symbol), '1y'], sec: [SECTOR_ETFS.map((x) => x.symbol), '1y'], yld: [YIELDS.map((y) => y[0]), '5y'] };
    const grp = (key) => {
      if (!G[key]) { const bag = G, [symbols, range] = GROUPS[key], pr = sparkOf(symbols, range, forceNext).then((r) => r.items || {}); pr.catch(() => { if (bag[key] === pr) bag[key] = null; }); G[key] = pr; }
      return G[key];
    };
    const errOf = (items, symbol) => (items[symbol] && items[symbol].error) || '자료 없음';

    // 표: 이름, 현재 값, 기간별 등락, 1년 추이선, 1년 범위에서의 자리. 좁은 화면에도 들어가도록 기호는 이름의 풍선말로 돌리고 1주 넘는 등락은 소수 한 자리로 적는다
    const posCell = (s) => { const m = meter(s.last, s.lo, s.hi, { label: `1년 종가 범위 ${fmt.num(s.lo, dg(s.lo))} ~ ${fmt.num(s.hi, dg(s.hi))}`, text: fmt.pct(s.pos, 0) }); if (m.lastChild && m.lastChild.style) m.lastChild.style.minWidth = '32px'; return h('div', { style: { minWidth: '96px' } }, m); };
    const priceTable = (rows, first, onRow = null) => table({ rows, onRow, columns: [
      { key: 'name', label: first, render: (r) => h('span', { title: `기호 ${r.symbol}` }, r.name) },
      { key: 'last', label: '현재', align: 'r', value: (r) => (r.s ? r.s.last : NaN), render: (r) => (r.s ? fmt.num(r.s.last, dg(r.s.last)) : h('span', { class: 'muted' }, r.err)) },
      ...PERIODS.map(([k, label]) => ({ key: k, label, align: 'r', value: (r) => (r.s ? r.s[k] : NaN), render: (r) => (r.s ? chg(r.s[k], k === 'd1' ? 2 : 1) : '') })),
      { key: 'sp', label: '1년 추이', render: (r) => (r.s ? spark(r.s.c, { w: 84, h: 24 }) : '') },
      { key: 'pos', label: '1년 범위에서의 자리', title: '최근 1년 종가의 가장 낮은 값(0%)과 높은 값(100%) 사이에서 지금이 어디쯤인지', value: (r) => (r.s ? r.s.pos : NaN), render: (r) => (r.s ? posCell(r.s) : '') }] });
    // 기준일: 가장 많은 날짜를 적고, 다른 날짜인 항목만 따로 적는다
    const dateNote = (rows) => {
      const ok = rows.filter((r) => r.s); if (!ok.length) return '';
      const cnt = new Map(); ok.forEach((r) => { const d = fmt.date(r.s.lastT); cnt.set(d, (cnt.get(d) || 0) + 1); });
      const main = [...cnt.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0][0], other = ok.filter((r) => fmt.date(r.s.lastT) !== main);
      return ` 기준일 ${main}${other.length ? `(다른 날: ${other.map((r) => `${r.name} ${fmt.date(r.s.lastT)}`).join(', ')})` : ''}.`;
    };
    const rowsOf = (list, items) => list.map((x) => ({ ...x, s: priceStats(x.symbol, items[x.symbol]), err: errOf(items, x.symbol) }));

    const idxP = async () => { const items = await grp('idx'), rows = rowsOf(INDEXES, items); return [priceTable(rows, '지수', (r) => ctx.go('chart', r.symbol)), note(`행을 누르면 그 지수의 차트로 갑니다. 1년 범위에서의 자리는 최근 1년 종가의 가장 낮은 값(0%)과 높은 값(100%) 사이에서 지금이 어디쯤인지입니다.${dateNote(rows)}`)]; };

    // 경제 지표 일정: 한국 날짜로 묶은 두 주. 고른 나라와 정도는 이 브라우저에 기억해 둔다
    const cui = { countries: CAL_MAIN, level: 2, side: false, ...(store.get('macro:calendar', {}) || {}) };
    if (!Array.isArray(cui.countries)) cui.countries = CAL_MAIN; if (!CAL_LEVELS.some((x) => x[0] === cui.level)) cui.level = 2;
    const calP = async () => {
      const watch = ctx.watch.list().filter((w) => isUsListed(w.symbol)), d = await getEconCalendar(14, 2), days = d.days || []; if (!days.length) throw new Error('일정 응답에 날짜가 없습니다');
      // 한국의 하루는 출처의 날짜 이틀에 걸친다. 받은 첫날의 한국 날짜와 마지막 날의 다음 날은 반쪽이라 뺀다
      const first = EC.addDays(days[0].date, 1), lastDay = days[days.length - 1].date, inside = (x) => x.day >= first && x.day <= lastDay, all = EC.econRows(d).filter(inside);
      const present = new Set(all.map((x) => x.country)), others = [...present].filter((c) => !CAL_MAIN.includes(c)).sort((a, b) => EC.countryKo(a).localeCompare(EC.countryKo(b), 'ko'));
      let earn = [], more = false, us = null, drawNo = 0;
      const pickBox = h('div', { class: 'row', role: 'group', 'aria-label': '일정을 볼 나라' }), list = h('div', { class: 'tbl-wrap mac-cal', tabindex: 0, role: 'region', 'aria-label': '경제 지표 일정 표' }), count = h('span', { class: 'muted' }), erBox = h('div', { class: 'col' });
      const save = () => store.set('macro:calendar', { countries: cui.countries, level: cui.level, side: cui.side });
      const origin = (x, text) => (text && EC.econShown(x, text) !== text ? `출처의 글: ${text}` : null);
      const value = (x, text) => h('td', { class: 'r num', title: origin(x, text) }, EC.econShown(x, text) || h('span', { class: 'muted' }, '-'));
      const surprise = (x) => { const g = EC.econSurprise(x); return g ? h('div', { class: 'muted mac-sur' }, g.dir > 0 ? '▲ 예상보다 높음' : g.dir < 0 ? '▼ 예상보다 낮음' : '= 예상과 같음') : null; };
      const line = (x, same, basis, now) => {
        const b = basis.get(x), showEn = x.kind === 'data' && (x.level === 1 || same.get(`${x.country}|${x.ko}`).size > 1);   // 여러 지표를 한 이름으로 묶은 것은 원래 이름도 적어 구분한다
        const late = !x.actual && isNum(x.t) && x.t < now - 900 && (x.kind === 'data' || /Rate Decision$/i.test(x.event));
        return h('tr', null, h('td', { class: 'num' }, isNum(x.t) ? EC.seoulTime(x.t) : h('span', { class: 'muted' }, '시각 없음')),
          h('td', { class: 'mac-ev' }, h('span', { class: 'muted' }, `${x.countryKo} `), h('span', { class: x.level === 3 ? 'b' : '', title: x.event }, x.ko), x.twin ? h('span', { class: 'muted' }, ` · ${b || '기준 모름'}`) : null, showEn ? h('div', { class: 'muted mac-sur' }, x.event) : null, x.ask ? h('div', { class: 'muted mac-sur' }, x.ask) : null),
          x.actual ? h('td', { class: 'r num' }, h('span', { class: 'b', title: origin(x, x.actual) }, EC.econShown(x, x.actual)), surprise(x)) : h('td', { class: 'r' }, h('span', { class: 'muted' }, late ? '아직 없음' : '-')),
          value(x, x.consensus), value(x, x.previous));
      };
      const earnLine = (e) => h('tr', null, h('td', null, h('span', { class: 'muted' }, EARN_WHEN[e.when] ? EARN_WHEN[e.when][0] : '시각 없음')), h('td', { class: 'mac-ev' }, h('span', { class: 'muted' }, '관심 종목 '), h('button', { type: 'button', class: 'mac-link', title: '이 종목의 가치평가 보기로 가기', onclick: () => ctx.go('valuation', e.symbol) }, `${e.name}(${e.symbol}) 실적 발표`), EARN_WHEN[e.when] ? h('div', { class: 'muted mac-sur' }, EARN_WHEN[e.when][1]) : null),
        h('td', { class: 'r muted' }, '-'), h('td', { class: 'r num' }, isNum(e.eps) ? [`${fmt.num(e.eps, 2)}달러`, h('div', { class: 'muted mac-sur' }, '한 주당 순이익')] : '-'), h('td', { class: 'r num' }, isNum(e.lastEps) ? [`${fmt.num(e.lastEps, 2)}달러`, h('div', { class: 'muted mac-sur' }, '지난해 같은 분기')] : '-'));
      // 표 그리기. '모두'에 나라를 여럿 고르면 수백 줄이라, 누른 일이 끝난 다음 차례부터 조금씩 만들어 날짜를 이어 붙인다.
      // keep: 뒤늦게 온 자료로 다시 그릴 때. 다 만든 다음 한 번에 바꿔 끼워, 읽던 자리와 초점이 그대로 남게 한다.
      const draw = (keep = false) => {
        const mine = ++drawNo, live = () => alive && mine === drawNo;
        setTimeout(() => {
          if (!live()) return;
          const rows = all.filter((x) => cui.countries.includes(x.country) && x.level >= cui.level && (cui.side || !CAL_SIDE.has(x.kind) || x.level === 3)), basis = EC.twinBasis(rows, blsBefore(us)), now = Date.now() / 1000, today = EC.seoulDay(now);
          const byDay = new Map(EC.econByDay(rows).map((g) => [g.day, g.rows])); for (const e of earn) if (!byDay.has(e.day)) byDay.set(e.day, []);
          const order = [...byDay.keys()].sort(), body = (day) => {
            const rs = byDay.get(day), es = earn.filter((e) => e.day === day), same = new Map(); for (const x of rs) { const k = `${x.country}|${x.ko}`; if (!same.has(k)) same.set(k, new Set()); same.get(k).add(x.event); }
            return h('tbody', null, h('tr', { class: 'day' }, h('th', { colspan: 5, scope: 'rowgroup' }, dayText(day), day === today ? h('b', null, ' · 오늘') : null)), es.filter((e) => e.when === 'after').map(earnLine), rs.map((x) => line(x, same, basis, now)), es.filter((e) => e.when !== 'after').map(earnLine));
          };
          count.textContent = `발표 ${fmt.int(rows.length)}건${earn.length ? ` · 관심 종목 실적 ${earn.length}건` : ''}`;
          const tbl = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, '한국 시각'), h('th', { scope: 'col' }, '발표'), ['나온 값', '예상', '직전'].map((x) => h('th', { class: 'r', scope: 'col' }, x)))));
          const put = () => { const top = keep ? list.scrollTop : 0, had = list.contains(document.activeElement); mount(list, order.length ? tbl : note(cui.countries.length ? '고른 나라와 정도에 맞는 발표가 이 기간에 없습니다.' : '나라를 하나 이상 골라 주세요.')); list.scrollTop = top; if (had) list.focus({ preventScroll: true }); };
          let at = 0; const step = () => {
            if (!live()) return; const t0 = performance.now(), start = at === 0;
            while (at < order.length && performance.now() - t0 < 12) tbl.append(body(order[at++]));
            if (keep ? at >= order.length : start) put(); if (at < order.length) setTimeout(step, 0);
          }; step();
        }, 0);
      };
      const drawPicks = () => {
        const shown = [...CAL_MAIN, ...others.filter((c) => more || cui.countries.includes(c))];
        mount(pickBox, shown.map((c) => { const on = cui.countries.includes(c); return h('button', { type: 'button', class: `btn sm${on ? ' on' : ''}`, 'aria-pressed': String(on), dataset: { c }, onclick: () => flip(c) }, EC.countryKo(c)); }),
          others.length ? h('button', { type: 'button', class: 'btn sm ghost', 'aria-expanded': String(more), onclick: () => { more = !more; drawPicks(); focusPick(); } }, more ? '접기' : `다른 나라 ${others.length}곳`) : null);
      };
      // 초점은 누른 나라에 둔다. 접힌 채로 뺀 나라는 단추가 사라지므로 '다른 나라' 단추로 옮긴다
      const focusPick = (c = null) => { const b = [...pickBox.children].find((x) => c !== null && x.dataset.c === c) || pickBox.lastChild; if (b) b.focus(); };
      const flip = (c) => { cui.countries = cui.countries.includes(c) ? cui.countries.filter((x) => x !== c) : [...cui.countries, c]; save(); drawPicks(); focusPick(c); draw(); };
      drawPicks(); draw();
      usGet().then((x) => { if (alive && list.isConnected) { us = x; draw(true); } }).catch(() => { /* 노동통계국을 못 받으면 '기준 모름'으로 둔다 */ });
      // 관심 종목 실적은 덧붙이는 것이라 일정을 먼저 보여 주고, 오는 대로 끼워 넣는다
      if (watch.length) {
        mount(erBox, note('관심 종목의 실적 일정을 받는 중입니다.'));
        getEarningsCalendar(13, watch.map((w) => w.symbol), 2).then((er) => {
          if (!alive || !erBox.isConnected) return; earn = EC.earningsRows(er, watch).filter(inside);
          const seen = (er.days || []).filter((x) => x.date <= lastDay), miss = seen.filter((x) => x.count === null).map((x) => x.date.slice(5));
          mount(erBox, miss.length ? warn(`실적 일정 가운데 받지 못한 날이 있습니다(미국 날짜 ${miss.join(', ')}).`) : null,
            seen.length ? note(`관심 종목(미국 상장)의 실적 발표는 미국 날짜 ${dayText(seen[0].date)}부터 ${dayText(seen[seen.length - 1].date)}까지 찾았습니다. 그 앞뒤의 발표는 이 표에 없습니다. 출처: 체험판 실적 달력(비공식).`) : null);
          if (earn.length) draw(true);
        }).catch((e) => { if (alive) mount(erBox, warn(`관심 종목의 실적 일정은 받지 못했습니다(${(e && e.message) || e}).`)); });
      }
      const bad = days.filter((x) => x.failed).map((x) => x.date.slice(5));
      return [bad.length ? warn(`받지 못한 날이 있어 그날의 발표는 빠져 있습니다(미국 날짜 ${bad.join(', ')}).`) : null,
        h('div', { class: 'row' }, h('b', null, '나라'), pickBox), h('div', { class: 'row', style: { alignItems: 'flex-end' } }, group('얼마나 큰 발표까지', segmented(CAL_LEVELS, cui.level, (v) => { cui.level = +v; save(); draw(); }, '얼마나 큰 발표까지')), checkbox('그 밖의 연설·국채 입찰·선물 포지션도 보기', cui.side, (v) => { cui.side = v; save(); draw(); }), count), list, erBox,
        note("시각은 모두 한국 시각입니다. 출처는 중요도를 주지 않습니다. 발표의 크기는 이 대시보드가 이름을 보고 나눈 것이며, 굵은 글씨가 가장 큰 발표입니다. 중앙은행 총재·의장의 연설은 늘 보입니다. '예상보다 높음·낮음'은 숫자를 견준 말일 뿐 좋고 나쁨을 뜻하지 않습니다."),
        note("같은 이름이 두 줄이면 전월 대비와 전년 대비처럼 기준이 다른 값입니다. 출처가 어느 쪽인지 적지 않습니다. 미국 물가와 임금은 노동통계국 통계와 맞춰 확인되는 것만 적고, 나머지는 '기준 모름'으로 둡니다. 예상은 발표가 가까워져야 채워지고, 발표 시각과 날짜는 바뀔 수 있습니다."),
        note(`출처의 K·M·B 단위는 만·억·조로 바꿔 적었습니다. 출처는 금액에 통화를 적지 않습니다. 미국 금액과 이름에 달러라고 적힌 것에만 '달러'를 붙였고, '출처가 통화를 적지 않음'이라고 적힌 값은 대개 그 나라 돈이며 원이 아닐 수 있습니다. '증감'은 앞 조사보다 늘거나 준 양입니다. 출처가 단위를 잘못 적는 일도 있으니 이상하게 크거나 작은 값은 그 나라의 발표문으로 확인해 주세요. 출처: ${d.source || '알 수 없음'} · 받은 시각 ${stampOf(d.fetchedAt)}.`)];
    };

    // 금리: 5년치 종가에서 지금·한 달 전·1년 전 값을 뽑는다
    const yieldData = async () => {
      const items = await grp('yld');
      return YIELDS.map(([symbol, label]) => {
        const it = items[symbol]; if (!it || it.error || !Array.isArray(it.c) || it.c.length < 30) return { symbol, label, err: errOf(items, symbol) };
        // ^IRX 는 3개월 국채의 할인율이라 채권 수익률(^FVX·^TNX·^TYX)보다 조금 낮게 적힌다. 같은 잣대로 견주게 채권 환산 수익률로 바꾼다
        return { symbol, label, ...MS.levelStats(symbol, it, symbol === '^IRX' ? (x) => billDiscountToBey(x, 91) : undefined) };
      });
    };
    const curveP = async () => {
      const ys = await yieldData(), ok = ys.filter((y) => !y.err), pf = (v) => `${fmt.num(v, 2)}%`;
      if (ok.length < 2) return note(`미국 금리를 받지 못했습니다: ${ys.map((y) => `${y.label}(${y.err || '받음'})`).join(', ')}`);
      return [xyPlot({ height: 220, xType: 'category', categories: ok.map((y) => y.label), yFormat: pf, title: '미국 국채 수익률 곡선',
        series: [{ name: '지금', y: ok.map((y) => y.now), color: '--s1' }, { name: '한 달 전', y: ok.map((y) => y.m1), color: '--s2', dash: [6, 4] }, { name: '1년 전', y: ok.map((y) => y.y1), color: '--s3', dash: [2, 3] }] }),
      h('div', { class: 'stats' }, ok.map((y) => stat(`미국 ${y.label}`, pf(y.now), `한 달 전보다 ${ppText(y.now - y.m1)}`))),
      note(`기준일 ${fmt.date(ok[ok.length - 1].lastT)}. 만기 사이 간격은 실제 길이와 달리 같은 폭으로 그렸습니다. 3개월 값은 할인율로 적히는 ^IRX를 채권 환산 수익률(365 × 할인율 ÷ (360 − 할인율 × 91일))로 바꾼 값입니다${(() => { const b = ok.find((y) => y.symbol === '^IRX'); return b ? `(지금 할인율 ${pf(b.rawNow)} → ${pf(b.now)})` : ''; })()}.${ok.length < ys.length ? ` 받지 못한 만기: ${ys.filter((y) => y.err).map((y) => y.label).join(', ')}.` : ''}`)];
    };
    // 금리 차이 둘: 10년 − 3개월은 시세 출처에서, 10년 − 2년은 재무부의 하루 한 번 값에서(두 만기를 같은 표에서 받아 날짜와 잣대가 맞는다)
    let spreadKind = '3m';
    const spread2P = async () => {
      const d = await getMacroYields(), i2 = d.columns.indexOf('y2'), i10 = d.columns.indexOf('y10'), pts = d.rows.filter((r) => isNum(r[i2]) && isNum(r[i10])).map((r) => [Date.parse(`${r[0]}T00:00:00Z`) / 1000, r[i10] - r[i2], r[i2], r[i10]]).filter((p, i, a) => p[0] > a[a.length - 1][0] - 1826 * 86400);
      if (pts.length < 30) throw new Error('2년과 10년 금리가 함께 있는 날이 모자랍니다');
      const y = pts.map((p) => p[1]), end = pts[pts.length - 1], neg = y.filter((v) => v < 0).length / y.length;
      return [d.missingYears.length ? warn(`받지 못해 빠진 해: ${d.missingYears.join(', ')}.`) : null, d.stale ? warn('새 값을 받지 못해 전에 받아 둔 값을 보여 줍니다.') : null,
        xyPlot({ height: 220, xType: 'time', yFormat: (v) => `${fmt.num(v, 1)}%p`, title: '미국 10년 − 2년 금리 차이', series: [{ name: '10년 − 2년', type: 'area', x: pts.map((p) => p[0]), y, color: '--s1' }], hlines: [{ y: 0, label: '0 아래 = 장단기 금리 역전', dash: false }] }),
        h('div', { class: 'stats' }, stat('지금 차이', ppText(end[1]), `10년 ${fmt.num(end[3], 2)}% − 2년 ${fmt.num(end[2], 2)}%`), stat('역전이던 날', fmt.pct(neg, 0), `최근 ${fmt.int(y.length)}거래일 가운데`), stat('가장 낮았을 때 · 높았을 때', `${fmt.num(Math.min(...y), 2)} · ${fmt.num(Math.max(...y), 2)}`, '%p')),
        note(`기준일 ${fmt.date(end[0])}. 미국 재무부가 하루 한 번 발표하는 만기별 수익률이라 장중에는 바뀌지 않습니다. 0 아래(역전)는 과거에 경기 둔화보다 먼저 나타난 적이 많았지만, 언제 얼마나 나빠질지를 알려 주지는 않습니다. 출처: ${d.source}.`)];
    };
    const spreadP = async () => {
      if (spreadKind === '2y') return spread2P();
      const ys = await yieldData(), a = ys.find((y) => y.symbol === '^TNX'), b = ys.find((y) => y.symbol === '^IRX');
      if (!a || !b || a.err || b.err) return note('10년과 3개월 금리를 함께 받지 못해 차이를 그리지 못했습니다.');
      const m = new Map(); b.t.forEach((t, i) => m.set(t, b.c[i]));   // t 는 둘 다 같은 시장 날짜의 0시다
      const x = [], y = []; a.t.forEach((t, i) => { const v = m.get(t); if (isNum(v)) { x.push(t); y.push(a.c[i] - v); } });
      if (y.length < 30) return note('두 금리가 함께 있는 날이 모자라 차이를 그리지 못했습니다.');
      const last = y[y.length - 1], neg = y.filter((v) => v < 0).length / y.length;
      return [xyPlot({ height: 220, xType: 'time', yFormat: (v) => `${fmt.num(v, 1)}%p`, title: '미국 10년 − 3개월 금리 차이', series: [{ name: '10년 − 3개월', type: 'area', x, y, color: '--s1' }], hlines: [{ y: 0, label: '0 아래 = 장단기 금리 역전', dash: false }] }),
        h('div', { class: 'stats' }, stat('지금 차이', ppText(last), last < 0 ? '역전(단기 금리가 더 높음)' : '장기 금리가 더 높음'), stat('역전이던 날', fmt.pct(neg, 0), `최근 ${fmt.int(y.length)}거래일 가운데`), stat('가장 낮았을 때 · 높았을 때', `${fmt.num(Math.min(...y), 2)} · ${fmt.num(Math.max(...y), 2)}`, '%p')),
        note('장기 금리에서 단기 금리를 뺀 값입니다. 시장 시세로 셈해 장중에도 바뀌므로, 재무부가 하루 한 번 내는 값으로 셈한 10년 − 2년 차이와는 기준일이 다를 수 있습니다. 3개월 쪽은 할인율로 적히는 ^IRX를 10년 금리와 같은 채권 수익률 잣대로 바꿔서 뺐습니다(바꾸지 않으면 3개월 금리가 연 4% 안팎일 때 약 0.1%p 낮게 들어가 차이가 그만큼 크게 나옵니다). 0 아래(역전)는 과거에 경기 둔화보다 먼저 나타난 적이 많았지만, 언제 얼마나 나빠질지를 알려 주지는 않습니다.')];
    };

    const vixP = async () => {
      const items = await grp('oth'), s = priceStats('^VIX', items['^VIX']);
      if (!s) return note(`VIX를 받지 못했습니다: ${errOf(items, '^VIX')}`);
      const zone = s.last >= 30 ? '30 이상: 크게 불안해하는 구간' : s.last >= 20 ? '20~30: 평소보다 불안한 구간' : s.last >= 15 ? '15~20: 평소 수준' : '15 아래: 잔잔한 구간';
      return [xyPlot({ height: 220, xType: 'time', yFormat: (v) => fmt.num(v, 0), title: '변동성 지수(예시) 1년 추이', series: [{ name: '변동성 지수(예시)', x: s.t, y: s.c, color: '--s1' }], hlines: [{ y: 20, label: '20' }, { y: 30, label: '30' }] }),
        h('div', { class: 'stats' }, stat('지금', fmt.num(s.last, 2), zone), stat('하루 변화', chg(s.d1, 1), `한 달 전보다 ${fmt.spct(s.m1, 0)}`),
          stat('1년 범위에서의 자리', fmt.pct(s.pos, 0), `종가 ${fmt.num(s.lo, 1)}(0%) ~ ${fmt.num(s.hi, 1)}(100%)`, '최근 1년 종가의 가장 낮은 값과 높은 값 사이에서 지금이 어디쯤인지'),
          stat('1년 중 이보다 낮았던 날', fmt.pct(s.below, 0), `${fmt.int(s.n)}거래일 가운데 · 20 넘은 날 ${fmt.pct(s.c.filter((v) => v > 20).length / s.n, 0)}`, '최근 1년의 거래일 가운데 종가가 지금보다 낮았던 날의 비율')),
        note("'1년 범위에서의 자리'와 '1년 중 이보다 낮았던 날'은 서로 다른 값입니다. 며칠만 크게 치솟은 해에는 범위가 넓어져, 앞의 값은 낮은데 뒤의 값은 높을 수 있습니다."),
        note('이 값은 예시 지수의 출렁임에서 지어낸 것입니다. 실제 VIX는 S&P 500 옵션 가격에 담긴 앞으로 30일의 예상 변동성(연율 %)입니다. 주가가 급히 내릴 때 치솟는 경향이 있습니다. 구간 설명은 흔히 쓰는 어림 기준입니다.')];
    };

    const dxyP = async () => {
      const items = await grp('oth'), s = priceStats(DXY, items[DXY]);
      if (!s) return note(`달러 지수를 받지 못했습니다: ${errOf(items, DXY)}`);
      return [xyPlot({ height: 220, xType: 'time', yFormat: (v) => fmt.num(v, 1), title: '달러 지수 1년 추이', series: [{ name: '달러 지수', x: s.t, y: s.c, color: '--s1' }] }),
        h('div', { class: 'stats' }, stat('지금', fmt.num(s.last, 2), `1년 범위에서의 자리 ${fmt.pct(s.pos, 0)}`), stat('하루 변화', chg(s.d1, 2), `한 달 전보다 ${fmt.spct(s.m1, 1)}`), stat('1년 범위(종가)', `${fmt.num(s.lo, 1)} ~ ${fmt.num(s.hi, 1)}`, `1년 전보다 ${fmt.spct(s.y1, 1)}`)),
        note('달러 지수는 유로·엔·파운드 등 여섯 통화에 견준 달러의 값입니다(유로 비중이 절반을 넘습니다). 오르면 달러가 강해진 것입니다.')];
    };

    const othersP = async () => {
      const items = await grp('oth'), rows = rowsOf(OTHERS, items), minis = OTHERS.filter((x) => x.symbol !== '^VIX' && x.symbol !== DXY).map((x) => {
        const s = priceStats(x.symbol, items[x.symbol]); if (!s) return h('div', { class: 'col' }, h('b', null, x.name), note(`받지 못했습니다: ${errOf(items, x.symbol)}`));
        const d = dg(s.last), lab = (text) => h('span', { class: 'muted' }, text);
        return h('div', { class: 'col' }, h('div', { class: 'row' }, h('b', null, x.name), h('span', { class: 'grow' }), h('span', { class: 'num b' }, fmt.num(s.last, d))), h('div', { class: 'row' }, lab('1일'), chg(s.d1, 1), lab('1개월'), chg(s.m1, 1), lab('1년'), chg(s.y1, 0)),
          xyPlot({ height: 120, xType: 'time', table: false, yFormat: (v) => fmt.num(v, d), title: `${x.name} 1년 추이`, series: [{ name: x.name, x: s.t, y: s.c, color: '--s1' }] }));
      });
      return [priceTable(rows, '이름', (r) => ctx.go('chart', r.symbol)), h('div', { class: 'grid g3' }, minis),
        note(`원/달러·엔/달러는 1달러의 값이라, 오르면 원·엔이 약해진 것입니다. 금·원유·구리는 출처가 만기를 이어 붙인 선물 가격(달러)이라, 늘 가장 가까운 만기의 값인 것은 아닙니다. 작은 그림은 최근 1년 종가이며 값은 위 표에 있습니다. 행을 누르면 차트로 갑니다.${dateNote(rows)}`)];
    };

    // 선물 만기 곡선: 고른 상품의 만기들만 한 번에 받는다
    const saved = store.get('macro:futures', null); let product = FUTURES.find((x) => x.id === saved) || FUTURES[0];
    const futP = async (force) => {
      const p = product, nowSec = Date.now() / 1000, today = MS.localDays(`${p.root}=F`, [nowSec])[0], months = MS.futuresMonths(p, nowSec), items = (await sparkOf(months.filter((m) => m.last >= today).map((m) => m.symbol), '3mo', force)).items || {};
      const list = months.map((m) => { const it = items[m.symbol]; return it && !it.error && Array.isArray(it.c) && it.c.length ? { ...m, t: MS.localDays(m.symbol, it.t), c: it.c } : m; }), cv = MS.futuresCurve(list, { today });
      if (!cv) throw new Error(`${p.name} 선물의 만기별 값을 받지 못했습니다`);
      const { rows, over, lost, blank } = cv, near = rows[0], far = rows[rows.length - 1], val = (v) => (isNum(v) ? fmt.num(v, p.digits) : '-'), dated = (d) => fmt.date(d).slice(5), old = cv.agoDay !== null, hidden = [...lost, ...blank].some((m) => m < near.month), quiet = rows.filter((x) => x.quiet).length;
      const side = (v) => (!isNum(v) ? '-' : Math.abs(v) < 0.0005 ? '거의 같음' : v > 0 ? '먼 만기가 더 비쌈' : '먼 만기가 더 쌈'), hiR = rows.reduce((m, x) => (x.price > m.price ? x : m)), loR = rows.reduce((m, x) => (x.price < m.price ? x : m));
      const nowName = `${dated(cv.day)} 값`, dots = (quietOnes) => rows.flatMap((x, i) => (x.quiet === quietOnes ? [{ x: i, y: x.price, label: `${x.month} 만기`, tip: `가까운 만기보다 ${fmt.spct(x.vsNear, 1)}` }] : []));
      const tbl = tableToggle('표로 보기', () => table({ maxHeight: 300, rows, columns: [{ key: 'month', label: '만기' }, { key: 'price', label: nowName, align: 'r', render: (x) => val(x.price) }, { key: 'vsNear', label: '가까운 만기보다', align: 'r', render: (x) => fmt.spct(x.vsNear, 1) },
        ...(old ? [{ key: 'before', label: `${dated(cv.agoDay)} 값`, align: 'r', render: (x) => val(x.before) }, { key: 'bn', label: '그때 가까운 만기보다', align: 'r', render: (x) => (isNum(x.beforeVsNear) ? fmt.spct(x.beforeVsNear, 1) : '-') }] : []), { key: 'q', label: '최근 거래', render: (x) => (x.quiet ? h('span', { class: 'muted' }, `${dated(cv.newest)} 값 없음`) : '있음') }] }));
      return [h('div', { class: 'row' }, h('span', { class: 'muted' }, `${p.name} · ${p.unit}`), h('span', { class: 'grow' }), tbl.btn),
        xyPlot({ height: 240, xType: 'category', categories: rows.map((x) => x.month), table: false, legend: true, yFormat: val, xLabel: '만기', yLabel: '값', title: `${p.name} 선물 만기 곡선`, tipExtra: (i) => (rows[i] ? `가까운 만기보다 ${fmt.spct(rows[i].vsNear, 1)}` : null),
          series: [old ? { name: `한 달 전(${dated(cv.agoDay)})`, y: rows.map((x) => x.before), color: '--s2', dash: [6, 4] } : null, { name: nowName, y: rows.map((x) => x.price), color: '--s1' }, { name: '거래가 있던 만기', type: 'scatter', color: '--s1', r: 4, labels: false, noLegend: true, points: dots(false) }, quiet ? { name: `${dated(cv.newest)}에 거래가 없던 만기`, type: 'scatter', color: '--text-3', r: 4, labels: false, points: dots(true) } : null] }),
        tbl.box,
        h('div', { class: 'stats' }, stat(`${hidden ? '받은 것 가운데 ' : ''}가장 가까운 만기(${near.month})`, val(near.price), old ? `한 달 전 ${val(near.before)}` : null), stat(`가장 먼 만기(${far.month})`, val(far.price), `가까운 만기보다 ${fmt.spct(far.vsNear, 1)} · ${side(far.vsNear)}`),
          old ? stat('한 달 전의 차이', isNum(far.beforeVsNear) ? fmt.spct(far.beforeVsNear, 1) : '-', `같은 두 만기 · ${side(far.beforeVsNear)}`) : null, stat('가장 비싼 · 싼 만기', [h('span', { style: { whiteSpace: 'nowrap' } }, `${hiR.month} ·`), ' ', h('span', { style: { whiteSpace: 'nowrap' } }, loR.month)], `${val(hiR.price)} · ${val(loR.price)}`)),
        lost.length || blank.length ? warn([lost.length ? `값을 받지 못해 빠진 만기: ${lost.join(', ')}.` : '', blank.length ? `${fmt.date(cv.day)}의 값이 없어 빠진 만기: ${blank.join(', ')}.` : '', hidden ? `그래서 여기서 '가까운 만기'는 실제로 가장 가까운 만기가 아니라 ${near.month} 만기입니다.` : ''].filter(Boolean).join(' ')) : null,
        note(`오른쪽으로 올라가는 모양은 먼 만기가 더 비싸다는 뜻이고(콘탱고라고 부릅니다), 내려가는 모양은 더 싸다는 뜻입니다(백워데이션). 먼 만기가 비쌀 때는 만기마다 선물을 갈아타는 원자재 ETF·ETN이 갈아탈 때마다 비용을 치를 수 있습니다. 곡선의 모양은 앞날의 값을 내다본 것이 아닙니다. ${p.why}`),
        note(`모든 만기를 같은 날(${fmt.date(cv.day)})의 값으로 견줍니다. 가장 최근 날(${fmt.date(cv.newest)})의 값은 만기마다 마지막에 거래된 때가 달라 쓰지 않습니다.${old ? ` 한 달 전 곡선은 같은 만기들의 ${fmt.date(cv.agoDay)} 값입니다.` : ' 한 달 전 값은 만기들이 고르게 남아 있지 않아 그리지 못했습니다.'} 먼 만기는 거래가 드물어, 실제로 거래된 값이 아니라 거래소가 매긴 정산 가격일 때가 많습니다.${quiet ? ` 회색 점은 ${fmt.date(cv.newest)}에 아직 거래가 없던 만기입니다.` : ''}${over.length ? ` ${over.join(', ')} 만기는 거래가 끝났거나 며칠 안에 끝나서 뺐습니다.` : ''}`)];
    };
    const loadFut = (force = false) => fill(el.fut, () => futP(force));

    // 미국 업종 ETF: 기간을 바꿔 가며 등락과 S&P 500 대비 성과를 본다
    const sectorBox = h('div', { class: 'col' }); let sectorData = null;
    const drawSector = () => {
      if (!sectorData) return; const { rows, spx } = sectorData, label = PERIODS.find((p) => p[0] === period)[1], base = spx ? spx[period] : NaN, sorted = [...rows].sort((a, b) => b.s[period] - a.s[period]);
      const n50 = rows.filter((r) => r.a50 === true).length, k50 = rows.filter((r) => r.a50 !== null).length, n200 = rows.filter((r) => r.a200 === true).length, k200 = rows.filter((r) => r.a200 !== null).length;
      const mark = (v) => (v === null ? h('span', { class: 'mark-na', title: '봉이 모자라 계산하지 못함' }, '?') : h('span', null, h('span', { class: v ? 'mark-pass' : 'mark-fail', 'aria-hidden': 'true' }, v ? '✔' : '✘'), v ? ' 위' : ' 아래'));
      mount(sectorBox,
        xyPlot({ height: 250, xType: 'category', categories: sorted.map((r) => r.name), yFormat: (v) => fmt.spct(v, 1), title: `미국 업종 ETF ${label} 등락`, series: [{ name: `${label} 등락`, type: 'bar', y: sorted.map((r) => r.s[period]), colors: (v) => (v >= 0 ? '--up' : '--down') }],
          hlines: isNum(base) ? [{ y: base, label: `S&P 500(예시) ${fmt.spct(base, 1)}` }] : [], tipExtra: (i) => (sorted[i] && isNum(base) ? `S&P 500(예시) 대비 ${ppText((sorted[i].s[period] - base) * 100, 1)}` : null) }),
        h('div', { class: 'stats' }, stat('50일 평균 위에 있는 업종', `${n50} / ${k50}`, '많을수록 오름세가 넓게 퍼짐'), stat('200일 평균 위에 있는 업종', `${n200} / ${k200}`, '긴 흐름 기준'), stat(`S&P 500(예시)보다 나은 업종(${label})`, isNum(base) ? `${rows.filter((r) => r.s[period] > base).length} / ${rows.length}` : '-', isNum(base) ? `S&P 500(예시) ${fmt.spct(base, 1)}` : 'S&P 500(예시)을 받지 못함'),
          stat(`가장 강한 · 약한 업종(${label})`, `${sorted[0].name} · ${sorted[sorted.length - 1].name}`, `${fmt.spct(sorted[0].s[period], 1)} · ${fmt.spct(sorted[sorted.length - 1].s[period], 1)}`)),
        table({ rows: sorted, onRow: (r) => ctx.go('chart', r.symbol), columns: [{ key: 'name', label: '업종', render: (r) => h('span', null, r.name, ' ', h('span', { class: 'muted' }, r.symbol)) },
          ...PERIODS.map(([k, lb]) => ({ key: k, label: lb, align: 'r', value: (r) => r.s[k], render: (r) => chg(r.s[k], 2) })),
          { key: 'rel', label: `S&P 500(예시) 대비(${label})`, align: 'r', value: (r) => r.s[period] - base, render: (r) => ppText((r.s[period] - base) * 100, 2) }, { key: 'a50', label: '50일 평균', render: (r) => mark(r.a50) }, { key: 'a200', label: '200일 평균', render: (r) => mark(r.a200) }] }),
        note('업종은 미국 업종별 ETF 11개(XLK 등)의 종가로 봅니다(배당 제외). 막대는 오르내림 색, 점선은 같은 기간 S&P 500(예시)의 등락입니다. 행을 누르면 그 ETF의 차트로 갑니다.'));
    };
    const sectorP = async () => {
      const items = await grp('sec'), idx = await grp('idx').catch(() => ({})), rows = SECTOR_ETFS.map((x) => { const s = priceStats(x.symbol, items[x.symbol]); if (!s) return null; const ma = (k) => (s.n >= k ? mean(s.c.slice(-k)) : NaN), m50 = ma(50), m200 = ma(200); return { ...x, s, a50: isNum(m50) ? s.last > m50 : null, a200: isNum(m200) ? s.last > m200 : null }; }).filter(Boolean);
      if (!rows.length) return note('업종 ETF 시세를 받지 못했습니다.');
      sectorData = { rows, spx: priceStats('^GSPC', idx['^GSPC']) }; drawSector(); return sectorBox;
    };

    // ---- 경제 발표 통계. 고른 통계·기간·나라는 이 브라우저에 기억해 둔다
    const ui = { stat: 'cpi', span: 120, areas: DEFAULT_AREAS, ...(store.get('macro:stats', {}) || {}) };
    if (!US_STATS.some((s) => s.id === ui.stat)) ui.stat = 'cpi'; if (!SPANS.some((s) => s[0] === ui.span)) ui.span = 120; if (!Array.isArray(ui.areas)) ui.areas = DEFAULT_AREAS;
    const saveUi = () => store.set('macro:stats', { stat: ui.stat, span: ui.span, areas: ui.areas });
    const sourceLine = (d, every = '달마다 한 번', got = stampOf(d.fetchedAt)) => note(`출처: ${d.source || '알 수 없음'} · 받은 시각 ${got} · 발표 뒤에 수정될 수 있는 값입니다. ${every} 나오는 통계라 위의 '새로 받기'로는 다시 받지 않습니다(서버가 반나절 동안 저장해 둡니다).`);
    const staleWarn = (d) => (d.stale ? warn(`새 값을 받지 못해 전에 받아 둔 값을 보여 줍니다(받은 시각 ${stampOf(d.fetchedAt)}). 그 뒤에 나온 발표는 빠져 있을 수 있습니다.`) : null);

    // 미국 물가·고용: 통계 칸 8개, 고른 통계의 선 그림, 최근 24개월 표
    const usP = async () => {
      const d = await usGet(), S = d.series || {}, got = US_STATS.map((st) => { const raw = S[st.series] || []; return { st, raw, pts: statSeries(st, raw) }; });
      if (!got.some((g) => MS.lastValid(g.pts))) throw new Error('미국 노동통계국 응답에 쓸 수 있는 값이 없습니다');
      const cur = () => got.find((g) => g.st.id === ui.stat) || got[0], pickStat = (id) => { ui.stat = id; saveUi(); draw(); };
      const tiles = got.map(({ st, pts }) => {
        const last = MS.lastValid(pts), prev = MS.prevValid(pts);
        return h('button', { type: 'button', class: 'stat', title: '누르면 아래 그림이 이 통계로 바뀝니다', onclick: () => pickStat(st.id), style: { border: '0', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '1px' } },
          h('span', { class: 'stat-l' }, st.label), h('span', { class: 'stat-v' }, last ? statVal(st, last.value) : '-'), h('span', { class: 'stat-s' }, last ? `${last.month} 기준` : '받은 값이 없습니다'),
          h('span', { class: 'stat-s' }, last && prev ? `${prev.month} ${statVal(st, prev.value)}보다 ${statDelta(st, last.value, prev.value)}` : '견줄 앞선 값이 없습니다'),
          h('span', { style: { marginTop: '3px' }, title: '최근 24개월' }, spark(MS.tail(pts, 24).map((p) => p[1]), { w: 120, h: 26, flat: true })));
      });
      const plot = xyPlot({ height: 260, xType: 'time', table: false, xFormat: MS.secToMonth, xTip: MS.secToMonth, title: '미국 물가·고용 통계 추이(월별)', series: [] }), info = h('div', { class: 'col' });
      const pick = select(US_STATS.map((s) => [s.id, s.label]), ui.stat, pickStat, { 'aria-label': '그림으로 볼 통계', title: '그림으로 볼 통계' });
      const tbl = tableToggle('표로 보기 (최근 24개월)', () => {
        const { st, raw, pts } = cur(), w = MS.tail(pts, 25), rawAt = new Map(MS.clean(raw)), rows = w.map(([m, v], i) => ({ m, v, prev: i ? w[i - 1][1] : null, raw: rawAt.get(m) })).slice(-24).reverse();
        return table({ maxHeight: 300, rows, columns: [{ key: 'm', label: '달' },
          { key: 'v', label: st.label, align: 'r', render: (r) => (isNum(r.v) ? statVal(st, r.v) : gone(st.kind === 'level' || !isNum(r.raw) ? '값 없음' : '견줄 달 없음')) },
          { key: 'd', label: '앞 달보다', align: 'r', render: (r) => statDelta(st, r.v, r.prev) },
          ...(st.kind === 'level' ? [] : [{ key: 'raw', label: st.kind === 'diff' ? '취업자 수(천 명)' : st.id === 'wage' ? '시간당 임금(달러)' : '지수', align: 'r', render: (r) => (isNum(r.raw) ? fmt.num(r.raw, st.kind === 'diff' ? 0 : st.id === 'wage' ? 2 : 3) : gone('값 없음')) }])] });
      });
      const draw = () => {
        const { st, pts } = cur(), win = MS.tail(pts, ui.span), iso = MS.isolated(win), miss = MS.missingMonths(win), cv = plot.querySelector('canvas');
        got.forEach((g, i) => { const on = g.st.id === st.id; tiles[i].setAttribute('aria-pressed', String(on)); tiles[i].style.boxShadow = on ? 'inset 0 -2px 0 var(--s1)' : 'none'; });
        pick.value = st.id; if (cv) cv.setAttribute('aria-label', `미국 ${st.label} 추이(월별)`);
        plot.update({ yFormat: (v) => statVal(st, v), hlines: st.kind === 'level' ? [] : [{ y: 0, scale: false, dash: false }],
          series: [{ name: st.label, x: win.map((p) => MS.monthToSec(p[0])), y: win.map((p) => p[1]), color: '--s1' },
            iso.length ? { name: '앞뒤 달이 없는 값', type: 'scatter', color: '--s1', labels: false, noLegend: true, points: iso.map(([m, v]) => ({ x: MS.monthToSec(m), y: v, label: m })) } : null] });
        mount(info, MS.lastValid(win) ? null : warn(`${st.label}: 이 기간에 받은 값이 없어 그림이 비어 있습니다.`), note(`${st.label}: ${st.desc}. 미국 노동통계국 통계 번호 ${st.series}.${st.kind === 'level' ? '' : ' 받은 값으로 이 화면에서 계산했습니다.'}${miss.length ? ` 선이 끊긴 달(값이 없거나 견줄 달이 없음): ${miss.join(', ')}.` : ''}${st.kind === 'yoy' ? ' 전년 대비는 1년 전 값이 있어야 해서, 받은 10년 가운데 첫 해는 그리지 못합니다.' : ''}${ui.span === 120 && (st.id === 'jobs' || st.id === 'unemp') ? ' 2020년 봄의 큰 값 때문에 눈금이 눌려 보이면 기간을 줄여 보세요.' : ''}`));
        tbl.refresh();
      };
      // 지수는 새 달까지 나왔는데 견줄 달이 없어 계산이 한 달 앞에서 멈춘 통계를 적어 둔다
      const behind = got.map(({ st, raw, pts }) => { const a = MS.lastValid(raw), b = MS.lastValid(pts); return st.kind !== 'level' && a && b && a.month !== b.month ? `${st.label}: ${a.month} 값은 나왔지만 견줄 달(${MS.shiftMonth(a.month, st.kind === 'yoy' ? -12 : -1)}) 값이 없어 ${b.month}까지만 계산했습니다.` : null; }).filter(Boolean);
      draw();
      return [staleWarn(d), h('div', { class: 'stats', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' } }, tiles), behind.length ? note(behind.join(' ')) : null,
        h('div', { class: 'row', style: { alignItems: 'flex-end', marginTop: '4px' } }, field('그림으로 볼 통계', pick), group('기간', segmented(SPANS, ui.span, (v) => { ui.span = +v; saveUi(); draw(); }, '그림의 기간')), h('span', { class: 'grow' }), tbl.btn),
        plot, tbl.box, info,
        note('통계 칸을 누르거나 위에서 고르면 그 통계의 그림이 나옵니다. 칸의 작은 선은 최근 24개월이고, 앞선 값과의 차이는 적힌 값끼리 뺀 것입니다. 전년 대비·전달 대비·증감은 받은 지수와 취업자 수로 이 화면에서 계산한 값이며, 발표문은 물가 상승률을 소수 한 자리로 적으므로 끝자리가 다르게 보일 수 있습니다.'),
        sourceLine(d)];
    };

    // 나라별 정책금리와 물가: 표, 그리고 고른 나라(여섯까지)의 선 그림 둘
    const worldP = async () => {
      const d = await worldGet(), pol = d.policy || {}, cpi = d.cpi || {};
      const codes = [...new Set([...(Array.isArray(d.areas) ? d.areas : []), ...Object.keys(pol), ...Object.keys(cpi)])], order = [...AREA_ORDER.filter((a) => codes.includes(a)), ...codes.filter((a) => !AREA_ORDER.includes(a))];
      const have = order.filter((a) => MS.lastValid(pol[a] || []) || MS.lastValid(cpi[a] || []));
      if (!have.length) throw new Error('국제결제은행 응답에 쓸 수 있는 값이 없습니다');
      const { nameOf, slotOf, lineName, swBg } = areaStyle(order);
      let sel = have.filter((a) => ui.areas.includes(a)).slice(0, MAX_AREAS); if (!sel.length) sel = have.filter((a) => DEFAULT_AREAS.includes(a));
      const rows = have.map((a) => ({ a, name: nameOf(a), pol: MS.lastValid(pol[a] || []), yr: MS.changeFromYearAgo(pol[a] || []), cpi: MS.lastValid(cpi[a] || []), real: MS.realRate(pol[a] || [], cpi[a] || []) }));
      const cnMark = (r, text) => (r.a === 'CN' ? h('span', { title: CN_TIP }, text, ' †') : text);   // 중국만 대출 금리라 눈에 보이는 표시를 단다
      const tblEl = table({ rows, columns: [
        { key: 'name', label: '나라', render: (r) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, h('i', { class: 'sw', style: { background: sel.includes(r.a) ? swBg(r.a) : 'transparent' } }), r.name) },
        { key: 'pol', label: '정책금리', align: 'r', value: (r) => (r.pol ? r.pol.value : NaN), render: (r) => (r.pol ? cnMark(r, rateText(r.pol.value)) : '-') }, { key: 'polM', label: '기준 달', render: (r) => (r.pol ? r.pol.month : '-') },
        { key: 'yr', label: '1년 전 대비', align: 'r', title: '정책금리가 1년 전 같은 달보다 얼마나 달라졌는지(%p)', value: (r) => (r.yr && isNum(r.yr.change) ? r.yr.change : NaN), render: (r) => (r.yr && isNum(r.yr.change) ? ppText(r.yr.change, rateDigits(r.yr.change)) : '-') },
        { key: 'cpi', label: '물가 상승률', align: 'r', title: '소비자물가의 전년 같은 달 대비', value: (r) => (r.cpi ? r.cpi.value : NaN), render: (r) => (r.cpi ? pctText(r.cpi.value, 2) : '-') }, { key: 'cpiM', label: '기준 달', render: (r) => (r.cpi ? r.cpi.month : '-') },
        { key: 'real', label: '실질금리', align: 'r', title: '정책금리 − 물가 상승률', value: (r) => (r.real ? r.real.real : NaN), render: (r) => (r.real ? cnMark(r, `${pctText(r.real.real, 2)}${r.real.sameMonth ? '' : ' ※'}`) : '-') },
        { key: 'kind', label: '정책금리로 쓴 금리', render: (r) => POLICY_KIND[r.a] || '-' }] });
      const mk = (title, yFormat) => xyPlot({ height: 260, xType: 'time', table: false, legend: true, xFormat: MS.secToMonth, xTip: MS.secToMonth, yFormat, hlines: [{ y: 0, scale: false, dash: false }], title, series: [] });
      const pPlot = mk('나라별 정책금리(월별)', rateText), cPlot = mk('나라별 물가 상승률(전년 같은 달 대비, 월별)', (v) => pctText(v, 2)), togBox = h('div', { class: 'row', role: 'group', 'aria-label': '그림에 올릴 나라' }), count = h('span', { class: 'muted' }), empty = h('div'), breakBox = h('div');
      const lines = (src) => { const al = MS.align(sel.map((a) => src[a] || [])), x = al.months.map(MS.monthToSec); return { al, series: sel.map((a, i) => ({ name: lineName(a), x, y: al.values[i], color: slotOf(a).color, dash: slotOf(a).dash || undefined })) }; };
      const monthTable = (src, text) => { const { al } = lines(src), n = al.months.length, idx = Array.from({ length: Math.min(24, n) }, (_, k) => n - 1 - k); return sel.length ? table({ maxHeight: 300, rows: idx.map((i) => ({ i })), columns: [{ key: 'm', label: '달', render: (r) => al.months[r.i] }, ...sel.map((a, k) => ({ key: a, label: nameOf(a), align: 'r', render: (r) => (isNum(al.values[k][r.i]) ? text(al.values[k][r.i]) : gone('값 없음')) }))] }) : note('나라를 하나 이상 골라 주세요.'); };
      const pT = tableToggle('표로 보기 (최근 24개월)', () => monthTable(pol, rateText)), cT = tableToggle('표로 보기 (최근 24개월)', () => monthTable(cpi, (v) => pctText(v, 2)));
      const draw = () => {
        mount(togBox, have.map((a) => { const on = sel.includes(a); return h('button', { type: 'button', class: `btn sm${on ? ' on' : ''}`, 'aria-pressed': String(on), dataset: { area: a }, onclick: () => toggle(a) }, on ? h('i', { class: 'sw', style: { background: swBg(a), marginRight: '5px' } }) : null, lineName(a)); }));
        count.textContent = `${sel.length} / ${MAX_AREAS} 나라`; mount(empty, sel.length ? null : note('그림에 올릴 나라를 하나 이상 골라 주세요.'));
        tblEl.update(rows);
        // 싣는 금리의 종류가 바뀐 달: 고른 나라 가운데 그런 나라가 있을 때만 번호 붙은 세로선과 풀이를 함께 둔다
        const months = lines(pol).al.months, cuts = sel.filter((a) => POLICY_BREAK[a] && months.length && POLICY_BREAK[a][0] > months[0]).sort((a, b) => (POLICY_BREAK[a][0] < POLICY_BREAK[b][0] ? -1 : 1));
        pPlot.update({ series: lines(pol).series, vlines: cuts.map((a, i) => ({ x: MS.monthToSec(POLICY_BREAK[a][0]), color: slotOf(a).color, label: String(i + 1) })) });
        mount(breakBox, cuts.length ? [note(h('b', null, '금리의 종류가 바뀐 달(번호 붙은 세로선)')), cuts.map((a, i) => note(`${i + 1}. ${POLICY_BREAK[a][0]} ${POLICY_BREAK[a][1]}`))] : null);
        cPlot.update({ series: lines(cpi).series }); pT.refresh(); cT.refresh();
      };
      const toggle = (a) => {
        if (sel.includes(a)) sel = sel.filter((x) => x !== a);
        else if (sel.length >= MAX_AREAS) { toast(`한 그림에는 ${MAX_AREAS} 나라까지만 올립니다. 먼저 하나를 빼 주세요.`); return; }
        else sel = have.filter((x) => x === a || sel.includes(x));
        ui.areas = sel; saveUi(); draw(); const b = togBox.querySelector(`[data-area="${a}"]`); if (b) b.focus();
      };
      draw();
      const errs = Object.entries(d.errors || {}), diffM = rows.filter((r) => r.real && !r.real.sameMonth);
      const sub = (title, sub2, t) => h('div', { class: 'row' }, h('b', null, title), h('span', { class: 'muted' }, sub2), h('span', { class: 'grow' }), t.btn);
      return [staleWarn(d), errs.length ? warn(`일부를 받지 못했습니다: ${errs.map(([k, v]) => `${k === 'policy' ? '정책금리' : k === 'cpi' ? '물가' : k}(${String(v).slice(0, 80)})`).join(', ')}`) : null, tblEl,
        note(`실질금리는 정책금리에서 물가 상승률을 뺀 값으로, 저마다 가장 최근에 나온 값을 씁니다.${diffM.length ? ` ※ 표시는 두 값의 기준 달이 서로 다른 나라입니다(${diffM.length}곳, 물가가 금리보다 늦게 나오기 때문이며 달은 기준 달 칸에 있습니다).` : ''} 1년 전 대비는 정책금리가 1년 전 같은 달보다 달라진 폭입니다. 머리글을 누르면 정렬됩니다.`),
        h('div', { class: 'row', style: { marginTop: '4px' } }, h('b', null, '그림에 올릴 나라'), togBox, count), empty,
        h('div', { class: 'grid g2' }, h('div', { class: 'col' }, sub('정책금리', '최근 10년', pT), pPlot, breakBox, pT.box), h('div', { class: 'col' }, sub('물가 상승률', '전년 같은 달 대비, 최근 10년', cT), cPlot, cT.box)),
        note('† 중국 값은 1년 만기 대출우대금리(은행이 우량 고객에게 매기는 대출 금리)입니다. 다른 나라의 하루짜리 금리와 성격이 달라, 중국의 정책금리와 실질금리는 다른 나라와 그대로 견주기 어렵습니다.'),
        note('정책금리는 국제결제은행이 모은 월말 값입니다. 나라마다 싣는 금리의 종류가 달라 표의 마지막 칸에 적었습니다. 미국은 목표 범위의 가운데 값이라 3.75~4.00%면 3.875%로 적힙니다. 물가 상승률은 소비자물가의 전년 같은 달 대비입니다. 같은 값이 석 달씩 이어지는 나라(예: 호주)는 분기 통계를 달마다 되풀이해 적은 것으로 보입니다. 색과 선 모양은 나라마다 정해져 있어 나라를 바꿔 골라도 그대로입니다(뒤쪽 네 나라는 점선). 값이 없는 달은 선을 잇지 않습니다.'),
        sourceLine(d)];
    };

    // 나라별 성장·고용·경기: 가장 최근 값의 표(값마다 기준 시점), 그리고 고른 통계 하나를 고른 나라(여섯까지)의 선 그림으로
    const gui = { stat: 'gdpYoy', span: 120, areas: DEFAULT_AREAS, ...(store.get('macro:growth', {}) || {}) };
    if (!G_STATS.some((s) => s.id === gui.stat)) gui.stat = 'gdpYoy'; if (!SPANS.some((s) => s[0] === gui.span)) gui.span = 120; if (!Array.isArray(gui.areas)) gui.areas = DEFAULT_AREAS;
    const saveGui = () => store.set('macro:growth', { stat: gui.stat, span: gui.span, areas: gui.areas });
    const growthP = async () => {
      const d = await growthGet(), nowMonth = MS.secToMonth(Date.now() / 1000), ended = [];   // ended: 오래 전에 끊겨 뺀 [통계, 나라, 마지막 달]
      const data = G_STATS.map((st) => {
        const cal = MS.CAL[st.cal], raw = ((d[st.grp] || {})[st.from || st.id]) || {}, less = st.less ? ((d[st.grp] || {})[st.less]) || {} : null, by = {}, own = {};
        for (const a of Object.keys(raw)) {
          const last = cal.lastValid(raw[a]); if (st.cal !== 'year' && last && MS.monthsLate(last.period, nowMonth) > ENDED) { ended.push([st, a, last.period]); continue; }
          if (st.calc === 'range') { const o = MS.ownRange(raw[a]); if (o) { own[a] = o; by[a] = o.points; } } else by[a] = st.calc === 'yoy' ? cal.yoy(raw[a]) : st.calc === 'gap' ? MS.gap(raw[a], less[a] || []) : cal.clean(raw[a]);
        }
        return { st, cal, raw, by, own };
      });
      const codes = [...new Set([...(Array.isArray(d.areas) ? d.areas : []), ...data.flatMap((g) => Object.keys(g.by))])], order = [...AREA_ORDER.filter((a) => codes.includes(a)), ...codes.filter((a) => !AREA_ORDER.includes(a))];
      const lastOf = (g, a) => (g.by[a] ? g.cal.lastValid(g.by[a]) : null), got = (g) => Object.keys(g.by).some((a) => lastOf(g, a));   // got: 값이 있는 나라가 하나라도 있나(없으면 그 요청을 통째로 못 받은 것)
      const have = order.filter((a) => data.some((g) => lastOf(g, a)));
      if (!have.length) throw new Error('OECD·세계은행 응답에 쓸 수 있는 값이 없습니다');
      const { nameOf, slotOf, lineName, swBg } = areaStyle(order), names = (list) => list.map(nameOf).join(', ');
      let sel = have.filter((a) => gui.areas.includes(a)).slice(0, MAX_AREAS); if (!sel.length) sel = have.filter((a) => DEFAULT_AREAS.includes(a));
      // 표: 나라마다 통계별 가장 최근 값. 값 아래에 그 값의 기준 시점(과 OECD 가 붙인 추정·잠정 표시)을 적는다
      const rows = have.map((a) => { const c = {}; for (const g of data) { const last = lastOf(g, a); if (last) c[g.st.id] = { ...last, flag: g.st.calc ? null : MS.flagAt(g.raw[a], last.period), own: g.own[a] }; } return { a, name: nameOf(a), c }; });
      const ownText = (o) => `지수 ${fmt.num(o.last.value, 1)}${isNum(o.change) ? `, 석 달 전보다 ${signed(o.change, fmt.num(o.change, 1))}` : ''}`;
      const cell = (st, c, a) => (c ? h('div', null, h('div', { class: 'num' }, gVal(st, c.value), st.odd && st.odd[a] ? h('span', { title: st.odd[a] }, ' ‡') : null), c.own ? h('div', { class: 'muted num mac-sur' }, ownText(c.own)) : null, h('div', { class: 'muted', style: { fontSize: '11px' } }, `${MS.periodLabel(c.period)}${c.flag ? ` · ${FLAG_NAME[c.flag] || `표시 ${c.flag}`}` : ''}`)) : h('span', { class: 'muted', title: '이 출처에 이 나라의 값이 없습니다' }, '없음'));
      const cur = () => data.find((g) => g.st.id === gui.stat) || data[0], tab = () => tabOf(cur().st), inTab = () => data.filter((g) => tabOf(g.st) === tab()), tables = {}, tblBox = h('div'), lastIn = {};
      const tblEl = () => tables[tab()] || (tables[tab()] = table({ rows, columns: [
        { key: 'name', label: '나라', render: (r) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } }, h('i', { class: 'sw', style: { background: sel.includes(r.a) ? swBg(r.a) : 'transparent' } }), r.name) },
        ...inTab().map(({ st }) => ({ key: st.id, label: st.col, align: 'r', title: `${st.label}: ${st.desc}`, value: (r) => (r.c[st.id] ? r.c[st.id].value : NaN), render: (r) => cell(st, r.c[st.id], r.a) }))] }));
      const plot = xyPlot({ height: 280, xType: 'time', table: false, legend: true, title: '나라별 성장·고용 통계 추이', series: [] }), info = h('div', { class: 'col' }), late = h('div'), foot = h('div');
      const togBox = h('div', { class: 'row', role: 'group', 'aria-label': '그림에 올릴 나라' }), count = h('span', { class: 'muted' });
      const pick = select([], null, (v) => { gui.stat = v; saveGui(); draw(); }, { 'aria-label': '그림으로 볼 통계', title: '그림으로 볼 통계' });
      const showTab = () => { mount(tblBox, tblEl()); mount(pick, inTab().map(({ st }) => h('option', { value: st.id }, st.label))); mount(late, lateNote()); mount(foot, footNote()); };
      const setTab = (v) => { lastIn[tab()] = gui.stat; gui.stat = lastIn[v] || G_STATS.find((s) => tabOf(s) === v).id; saveGui(); showTab(); draw(); };
      // 고른 통계를 고른 나라들의 한 기간 축에 맞추고, 고른 기간만큼만 남긴다(10년 = 달 120 · 분기 40 · 해 10)
      const windowOf = () => {
        const g = cur(), n = Math.max(2, Math.round((gui.span / 12) * g.cal.perYear)), on = sel.filter((a) => lastOf(g, a));
        const al = g.cal.align(on.map((a) => g.by[a])), from = Math.max(0, al.periods.length - n);
        return { g, on, off: sel.filter((a) => !on.includes(a)), periods: al.periods.slice(from), values: al.values.map((v) => v.slice(from)) };
      };
      const tbl = tableToggle('표로 보기 (최근 값)', () => {
        const { g, on, periods, values } = windowOf(), keep = Math.min(periods.length, g.st.cal === 'month' ? 24 : 12), idx = Array.from({ length: keep }, (_, k) => periods.length - 1 - k);
        return on.length ? table({ maxHeight: 300, rows: idx.map((i) => ({ i })), columns: [{ key: 'p', label: PERIOD_NAME[g.st.cal], render: (r) => MS.periodLabel(periods[r.i]) }, ...on.map((a, k) => ({ key: a, label: nameOf(a), align: 'r', render: (r) => (isNum(values[k][r.i]) ? gVal(g.st, values[k][r.i]) : gone('값 없음')) }))] }) : note('이 통계에 값이 있는 나라를 하나 이상 골라 주세요.');
      });
      const draw = () => {
        const { g, on, off, periods, values } = windowOf(), { st, cal } = g, x = periods.map(cal.toSec), cv = plot.querySelector('canvas'), series = [], cuts = [];
        on.forEach((a, i) => {
          const s = slotOf(a), pts = periods.map((p, k) => [p, values[i][k]]), iso = cal.isolated(pts), miss = cal.missing(pts);
          series.push({ name: lineName(a), x, y: values[i], color: s.color, dash: s.dash || undefined });
          if (iso.length) series.push({ name: `${nameOf(a)}: 앞뒤 기간이 없는 값`, type: 'scatter', color: s.color, labels: false, noLegend: true, points: iso.map(([p, v]) => ({ x: cal.toSec(p), y: v, label: MS.periodLabel(p) })) });
          if (miss.length) cuts.push(`${nameOf(a)} ${miss.map(MS.periodLabel).join('·')}`);
        });
        mount(togBox, have.map((a) => { const isOn = sel.includes(a); return h('button', { type: 'button', class: `btn sm${isOn ? ' on' : ''}`, 'aria-pressed': String(isOn), dataset: { area: a }, onclick: () => toggle(a) }, isOn ? h('i', { class: 'sw', style: { background: swBg(a), marginRight: '5px' } }) : null, lineName(a)); }));
        count.textContent = `${sel.length} / ${MAX_AREAS} 나라`; pick.value = st.id; if (cv) cv.setAttribute('aria-label', `나라별 ${st.label} 추이`);
        tblEl().update(rows);
        plot.update({ yMin: st.calc === 'range' ? 0 : null, yMax: st.calc === 'range' ? 100 : null, xFormat: cal.fromSec, xTip: (sec) => MS.periodLabel(cal.fromSec(sec)), yFormat: (v) => gVal(st, v), hlines: st.zero ? [{ y: 0, scale: false, dash: false }] : st.base ? [{ y: st.base, scale: false, label: `${st.base} = 장기 추세` }] : [], series });
        mount(info, !sel.length ? note('그림에 올릴 나라를 하나 이상 골라 주세요.') : !on.length ? warn(got(g) ? `${st.label}: 고른 나라 가운데 이 통계에 값이 있는 곳이 없어 그림이 비어 있습니다.` : `${st.label}: 이번에 이 통계를 받지 못해 그림이 비어 있습니다.`) : null,
          note(`${st.label}: ${st.desc}. 출처 ${st.org}(통계 기호 ${st.code}).${off.length && got(g) ? ` 고른 나라 가운데 이 통계에 값이 없는 곳: ${names(off)}.` : ''}${on.filter((a) => st.odd && st.odd[a]).map((a) => ` ${nameOf(a)}: ${st.odd[a]}.`).join('')}${cuts.length ? ` 값이 없어 선이 끊긴 곳: ${cuts.join(', ')}.` : ''}${gui.span === 120 && st.cal !== 'year' && !['cli', 'longRate', 'tradeGap'].includes(st.id) && st.calc !== 'range' ? ' 2020년의 큰 값 때문에 눈금이 눌려 보이면 기간을 줄여 보세요.' : ''}`));
        tbl.refresh();
      };
      const toggle = (a) => {
        if (sel.includes(a)) sel = sel.filter((x) => x !== a);
        else if (sel.length >= MAX_AREAS) { toast(`한 그림에는 ${MAX_AREAS} 나라까지만 올립니다. 먼저 하나를 빼 주세요.`); return; }
        else sel = have.filter((x) => x === a || sel.includes(x));
        gui.areas = sel; saveGui(); draw(); const b = togBox.querySelector(`[data-area="${a}"]`); if (b) b.focus();
      };
      // 얼마나 늦은 값인지: 보고 있는 묶음의 통계마다 가장 최근 값의 기준 시점(나라마다 다르면 범위)과 그 기간이 끝난 뒤로 지난 달 수
      const ago = (p) => Math.max(0, MS.monthsLate(p, nowMonth) || 0);
      const lateNote = () => {
        const on = inTab(), parts = LATE_GROUPS.map(([title, ids]) => {
          const ps = on.filter((g) => ids.includes(g.st.id)).flatMap((g) => have.map((a) => lastOf(g, a)).filter(Boolean).map((l) => ({ p: l.period, k: g.cal.index(l.period) })));
          if (!ps.length) return null; const lo = ps.reduce((m, v) => (v.k < m.k ? v : m)), hi = ps.reduce((m, v) => (v.k > m.k ? v : m));
          return lo.k === hi.k ? `${title} ${MS.periodLabel(hi.p)}(끝난 지 ${ago(hi.p)}달)` : `${title} ${MS.periodLabel(lo.p)} ~ ${MS.periodLabel(hi.p)}(끝난 지 ${ago(hi.p)}~${ago(lo.p)}달)`;
        }).filter(Boolean);
        const holes = on.map((g) => { const none = have.filter((a) => !lastOf(g, a)); return !none.length ? null : got(g) ? `${g.st.col}(${names(none)})` : `${g.st.col}(이번에 받지 못함)`; }).filter(Boolean), cut = ended.filter(([st]) => on.some((g) => g.st === st)).map(([st, a, p]) => `${st.short} ${nameOf(a)} ${MS.periodLabel(p)}`);
        const flagged = rows.some((r) => on.some((g) => r.c[g.st.id] && r.c[g.st.id].flag));
        return note(`값 아래의 작은 글자는 그 값의 기준 시점이며 나라마다 다릅니다.${parts.length ? ` 지금(${nowMonth}) 가장 최근 값은 ${parts.join(' · ')}입니다.` : ''}${holes.length ? ` 값이 없는 칸: ${holes.join(', ')}.` : ''}${cut.length ? ` 출처가 더 싣지 않아 뺀 것(마지막 달): ${cut.join(', ')}.` : ''}${flagged ? " '추정'·'잠정'은 OECD가 그 값에 붙인 표시로, 뒤에 바뀔 가능성이 더 큰 값입니다." : ''} 머리글을 누르면 정렬됩니다.`);
      };
      // 유로 지역은 OECD 가 통계마다 다른 묶음 기호로 낸다(서버가 어느 기호의 값을 썼는지 알려 준다)
      const eaNote = () => {
        const eaBy = new Map(); for (const { st } of inTab()) { const code = ((d.oecdCodes || {})[st.from || st.id] || {}).XM; if (code && st.short) eaBy.set(code, [...new Set([...(eaBy.get(code) || []), st.short])]); }
        return eaBy.size > 1 ? ` 유로 지역 값은 OECD가 통계마다 다른 묶음으로 냅니다(${[...eaBy.entries()].map(([code, list]) => `${list.join('·')} ${code}${EA_GLOSS[code] ? ` — ${EA_GLOSS[code]}` : ''}`).join(', ')}).` : '';
      };
      // 두 출처 견주기: 세계은행 연간 값이 있는 마지막 해에, OECD 분기 성장률(전년 대비)의 네 분기 평균과 얼마나 다른가
      const gq = data.find((g) => g.st.id === 'gdpYoy'), ga = data.find((g) => g.st.id === 'wbGdp'), yrs = have.map((a) => lastOf(ga, a)).filter(Boolean).map((l) => l.period).sort(), yr = yrs.length ? yrs[yrs.length - 1] : null;
      const cmp = yr ? have.map((a) => { const m = gq.by[a] ? MS.yearMeanOfQuarters(gq.by[a], yr) : null, w = ga.by[a] ? ga.cal.valueAt(ga.by[a], yr) : null; return isNum(m) && isNum(w) ? { a, d: m - w } : null; }).filter(Boolean) : [];
      const worst = cmp.reduce((m, v) => (!m || Math.abs(v.d) > Math.abs(m.d) ? v : m), null);
      const cmpNote = worst ? ` 같은 해(${MS.periodLabel(yr)})의 OECD 분기 성장률(전년 대비) 네 분기 평균과 세계은행 연간 성장률을 견주면 ${cmp.length}개 나라 가운데 ${cmp.filter((v) => Math.abs(v.d) <= 0.3).length}곳이 0.3%p 안이고, 가장 큰 차이는 ${nameOf(worst.a)} ${ppText(worst.d, 2)}입니다. 세계은행 값은 호주(6월에 끝나는 회계연도)·인도(3월에 끝나는 회계연도)처럼 회계연도 기준인 나라가 있고 수정되는 때도 다를 수 있습니다.` : '';
      // 서버는 네 요청(OECD 분기, OECD 월별 둘, 세계은행)을 따로 받아 따로 저장한다: 못 받은 것은 errors 에, 예전 저장본으로 채운 것은 staleParts 에 온다
      const ats = Object.entries(d.partsAt || {}).filter(([k, t]) => GROWTH_PART[k] && isNum(t)), atAll = ats.map(([, t]) => t);
      const gotText = ats.length > 1 && Math.max(...atAll) - Math.min(...atAll) > 600 ? ats.map(([k, t]) => `${GROWTH_PART[k]} ${stampOf(t)}`).join(', ') : stampOf(d.fetchedAt);
      // 묶음마다 다른 풀이
      const footNote = () => note(`${{
        base: `성장률(분기)·실업률·산업생산·경기선행지수는 OECD가 모은 값이고, 연간 성장률·연간 실업률은 세계은행 값입니다${d.worldBankUpdated ? `(자료 갱신일 ${d.worldBankUpdated})` : ''}. 연간 값은 한 해가 끝나고 여러 달 뒤에 나오므로 1년 넘게 지난 때의 숫자일 수 있습니다. 실업률은 나라마다 조사 방식이 달라 수준을 그대로 견주기 어렵고, 세계은행의 연간 실업률은 국제노동기구의 추정치라 OECD의 월별 값과 조금 다릅니다.${eaNote()}${cmpNote}`,
        trade: `모두 OECD가 모은 월별 값입니다. 소매판매는 팔린 양이라 물가가 오른 몫이 빠져 있습니다. 수출·수입·무역수지는 달러로 바꾼 금액이라 물가와 환율이 오르내린 몫이 들어 있고, 서비스는 빠져 있습니다. 장기 금리는 정책금리와 달리 시장에서 정해지는 금리이며 한 달 평균입니다.${data.some((g) => tabOf(g.st) === 'trade' && g.st.odd && g.by.BR) ? ' ‡ 브라질의 장기 금리는 국채 금리가 아니라 국책은행 대출에 쓰는 금리로 보여, 다른 나라와 그대로 견주기 어렵습니다.' : ''}${eaNote()}`,
        mood: `심리지수는 나라마다 묻는 방식과 눈금이 달라 값을 나라끼리 견줄 수 없습니다. 그래서 그 나라의 최근 10년 범위에서의 자리로 바꿔 적었습니다. 낮을수록 그 나라의 지난 10년에 견줘 분위기가 나쁘다는 뜻입니다. 자리 아래의 지수와 석 달 전보다 달라진 폭은 그 나라의 눈금 그대로입니다. 2020년처럼 크게 떨어진 달이 있는 나라는 다른 달의 자리가 높게 나옵니다.${eaNote()}`,
      }[tab()]} 색과 선 모양은 위 칸과 같은 나라에 같게 정해져 있습니다(뒤쪽 여섯 나라는 점선). 값이 없는 기간은 선을 잇지 않습니다.`);
      showTab(); draw();
      const errs = Object.entries(d.errors || {}), old = (Array.isArray(d.staleParts) ? d.staleParts : []).map((k) => `${GROWTH_ERR[k] || k}(받은 시각 ${stampOf((d.partsAt || {})[k])})`);
      return [old.length ? warn(`새 값을 받지 못해 전에 받아 둔 값을 보여 주는 부분: ${old.join(', ')}. 그 뒤에 나온 발표는 빠져 있을 수 있습니다.`) : null,
        errs.length ? warn(`일부를 받지 못해 받은 것만 보여 줍니다: ${errs.map(([k, v]) => `${GROWTH_ERR[k] || k}(${String(v).slice(0, 90)})`).join(', ')}. 서버가 15분쯤(요청 제한에 걸렸으면 한 시간쯤) 쉬었다가 다시 받아 보므로, 그 뒤에 이 화면을 새로 고치면 채워집니다.`) : null,
        h('div', { class: 'row' }, group('통계 묶음', segmented(G_TABS, tab(), setTab, '표와 그림으로 볼 통계 묶음'))), tblBox, late,
        h('div', { class: 'row', style: { alignItems: 'flex-end', marginTop: '4px' } }, field('그림으로 볼 통계', pick), group('기간', segmented(SPANS, gui.span, (v) => { gui.span = +v; saveGui(); draw(); }, '그림의 기간')), h('span', { class: 'grow' }), tbl.btn),
        h('div', { class: 'row' }, h('b', null, '그림에 올릴 나라'), togBox, count),
        plot, tbl.box, info,
        foot,
        sourceLine(d, '분기·달·해마다 한 번', gotText)];
    };

    const load = (force = false) => {
      const mine = ++loadNo, keys = Object.keys(GROUPS);
      G = {}; forceNext = force; const all = keys.map(grp); forceNext = false; // 네 묶음을 한꺼번에 요청한다
      stamp.textContent = '받는 중…';
      const top = [fill(el.idx, idxP), fill(el.cal, calP)]; fill(el.curve, curveP); fill(el.spread, spreadP); fill(el.vix, vixP); fill(el.dxy, dxyP); fill(el.others, othersP); loadFut(force); fill(el.sector, sectorP);
      Promise.allSettled(all).then((rs) => {
        if (!alive || mine !== loadNo) return; const okN = rs.filter((r) => r.status === 'fulfilled').length;
        stamp.textContent = okN ? `받은 시각 ${new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}${okN < rs.length ? ` · ${rs.length - okN}묶음은 받지 못했습니다` : ''}` : '받지 못했습니다';
      });
      return Promise.allSettled(top);
    };

    const usCard = card(head('미국 물가·고용(발표 통계)', '미국 노동통계국 · 월별'), el.us), worldCard = card(head('나라별 정책금리와 물가', '국제결제은행 · 월별'), el.world), growthCard = card(head('나라별 성장·고용·소비·무역·심리', 'OECD · 세계은행 · 분기·월별·연간'), el.growth);
    const calCard = card(head('경제 지표 일정', '지난 하루 이틀과 앞으로 두 주'), el.cal);
    for (const c of [calCard, usCard]) c.classList.add('jump');   // 좁은 화면에서 위에 붙어 있는 차림표에 제목이 가리지 않게 자리를 둔다
    root.append(
      h('div', { class: 'view-h' }, h('h2', null, '거시 지표'), h('span', { class: 'sub' }, '세계 지수, 경제 지표 일정, 미국 금리, 변동성, 달러·환율, 원자재와 선물 만기, 미국 업종, 그리고 물가·고용·정책금리·성장률 같은 발표 통계를 한 화면에서 봅니다.')),
      h('div', { class: 'toolbar' }, button('새로 받기', () => load(true), 'sm'), stamp, h('span', { class: 'grow' }), button('발표 통계로 가기 ↓', () => usCard.scrollIntoView({ block: 'start' }), 'sm')),
      note('위쪽 칸들은 시장에서 거래되는 가격·금리이고, 맨 아래 세 칸은 발표 통계입니다(최근 10년). 미국 물가·고용은 미국 노동통계국, 나라별 정책금리·물가는 국제결제은행, 나라별 성장률·실업률·소매판매·무역·장기 금리·심리는 OECD와 세계은행에서 받습니다. 발표 통계는 기준 시점이 몇 달씩 늦고, 나라마다 최신 시점이 다릅니다.'),
      note('지수와 선물은 지어낸 예시 값입니다. 환율은 유럽중앙은행의 하루 한 번 기준환율, 금리는 함께 저장한 공식 통계입니다. 항목마다 자료 기준일을 확인하세요. 환율·가상자산은 24시간 거래라 기준 시각이 다릅니다. 등락은 종가 기준이며 1주·1개월·3개월은 달력으로 7·30·91일 전의 마지막 종가, 1년은 1년 전 첫 종가와 견준 값입니다.'),
      h('div', { class: 'col', style: { gap: '12px', marginTop: '10px' } },
        card(head('세계 지수', '미국·한국·일본·홍콩·중국·대만'), el.idx),
        calCard,
        h('div', { class: 'grid g2' }, card(head('미국 국채 수익률 곡선', '만기별 금리'), el.curve), card(head('장단기 금리 차이', '5년'), h('div', { class: 'toolbar' }, segmented([['3m', '10년 − 3개월'], ['2y', '10년 − 2년']], spreadKind, (v) => { spreadKind = v; fill(el.spread, spreadP); }, '어느 금리 차이를 볼지')), el.spread)),
        h('div', { class: 'grid g2' }, card(head('변동성 지수(예시)', '1년'), el.vix), card(head('달러 지수', '1년'), el.dxy)),
        card(head('변동성·달러·환율·원자재·가상자산', '기간별 등락'), el.others),
        card(head('선물 만기 곡선', '만기가 다르면 값도 다릅니다'), h('div', { class: 'toolbar' }, group('상품', segmented(FUTURES.map((x) => [x.id, x.name]), product.id, (v) => { product = FUTURES.find((x) => x.id === v); store.set('macro:futures', v); loadFut(); }, '만기 곡선을 볼 상품'))), el.fut),
        card(head('미국 업종', 'ETF 11개'), h('div', { class: 'toolbar' }, field('기간', segmented(PERIODS, period, (v) => { period = v; drawSector(); }, '업종 등락을 볼 기간'))), el.sector),
        usCard, worldCard, growthCard));
    const first = load();
    // 일지의 점검표에서 일정으로 바로 온 때. 위의 지수 표가 채워지면 일정 칸이 아래로 밀리므로 다 채운 뒤 한 번 더 맞춘다. 그사이 손으로 움직였으면 두지 않는다
    if (ctx.shared && ctx.shared.macroFocus === 'calendar') {
      delete ctx.shared.macroFocus; let mine = true; const hands = ['wheel', 'touchmove', 'keydown', 'pointerdown'], stop = () => { mine = false; for (const k of hands) window.removeEventListener(k, stop); }, go = () => { if (alive && mine) calCard.scrollIntoView({ block: 'start' }); };
      for (const k of hands) window.addEventListener(k, stop, { passive: true }); setTimeout(go, 0); first.then(() => { go(); stop(); });
    }
    fill(el.us, usP); fill(el.world, worldP); fill(el.growth, growthP);   // 발표 통계는 처음 한 번만 받는다('새로 받기'와 따로)
    return () => { alive = false; };
  },
};
