// 경제 발표 통계 계산(web/js/lib/macrostats.js)과 한국 주식 모의 체결(web/js/views/orderbook.js 의 순수 계산) 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/macrostats.mjs    견본 응답 파일을 읽으므로 jsc 로 돌린다.
// 견본: tests/fixtures/api/macro_us.json, macro_world.json = 2026-12-08 에 로컬 서버의 /api/macro/us, /api/macro/world 가 준 응답 그대로.
//       tests/fixtures/api/macro_growth.json = 2026-12-08 에 서버의 나라별 성장·고용 함수(/api/macro/growth)가 준 응답 그대로.
//       이 견본의 기대값은 서버를 거치지 않고 OECD·세계은행에서 따로 받은 원본(CSV·JSON)의 줄을 눈으로 읽어 적었다.
// 기대값은 모두 손으로(또는 이 계산과 따로) 구해 숫자로 적어 둔 것이다. 견본을 새로 받으면 '실제 값' 묶음의 기대값도 함께 고쳐야 한다.
import * as MS from '../web/js/lib/macrostats.js';
import { calendarReturn } from '../web/js/lib/analysis.js';
import { simulate, simulateShares, krxOpen, positions } from '../web/js/views/orderbook.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [], infos = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => typeof a === 'number' && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const nearAbs = (a, b, tol) => typeof a === 'number' && Math.abs(a - b) <= tol;
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n')[0] : ''}`); } };
const info = (text) => infos.push(text);
const read = (p) => { if (typeof readFile === 'function') return JSON.parse(readFile(p)); throw new Error('견본 파일을 읽지 못했습니다(jsc 로 실행하세요)'); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const at = (pts, ym) => { const p = pts.find((x) => x[0] === ym); return p ? p[1] : undefined; };

section('달 다루기', () => {
  check('달 번호', MS.monthIndex('2026-01') === 2026 * 12 && MS.monthIndex('2025-12') === 2026 * 12 - 1);
  check('달 형식이 아니면 NaN', ['2026-13', '2026-1', '2026-00', '26-01', '', null, undefined, 202601].every((x) => Number.isNaN(MS.monthIndex(x))));
  check('달 번호 → 달', MS.indexMonth(2026 * 12 + 10) === '2026-11' && MS.indexMonth(2026 * 12) === '2026-01' && MS.indexMonth(1.5) === null);
  check('달 옮기기(해 넘김)', MS.shiftMonth('2026-01', -1) === '2025-12' && MS.shiftMonth('2025-12', 1) === '2026-01' && MS.shiftMonth('2026-03', -12) === '2025-03' && MS.shiftMonth('2026-10', -12) === '2025-10' && MS.shiftMonth('아님', 1) === null);
  check('달 사이', MS.monthsBetween('2026-09', '2026-11') === 2 && MS.monthsBetween('2026-11', '2025-11') === -12);
  // 1970-01-01 부터 2026-11-01 까지 20,758일(평년 365일 × 56 + 윤일 14 + 2026년 1~10월 304일) × 86,400초
  check('그림용 시각(초)', MS.monthToSec('1970-01') === 0 && MS.monthToSec('1970-02') === 31 * 86400 && MS.monthToSec('2026-11') === 1793491200, `${MS.monthToSec('2026-11')}`);
  check('시각 → 달', MS.secToMonth(1793491200) === '2026-11' && MS.secToMonth(1793491200 - 1) === '2026-10' && MS.secToMonth(1793491200 + 15 * 86400) === '2026-11' && MS.secToMonth(NaN) === null);
  check('잘못된 달은 시각이 NaN', Number.isNaN(MS.monthToSec('2026-13')) && Number.isNaN(MS.monthToSec(null)));
});

section('다듬기와 빈 달 채우기', () => {
  const messy = [['2024-03', 3], ['2024-01', 1], ['나쁜 달', 9], ['2024-03', null], null, ['2024-05', '5'], ['2024-01', 11]];
  check('순서·중복·형식 다듬기', same(MS.clean(messy), [['2024-01', 11], ['2024-03', 3], ['2024-05', null]]), JSON.stringify(MS.clean(messy)));
  check('빈 달은 null 로 채운다', same(MS.fillGaps(messy), [['2024-01', 11], ['2024-02', null], ['2024-03', 3], ['2024-04', null], ['2024-05', null]]));
  check('빈 입력', same(MS.clean(null), []) && same(MS.fillGaps([]), []) && same(MS.yoy(undefined), []) && MS.lastValid([]) === null && MS.prevValid(null) === null);
});

section('전년 같은 달 대비', () => {
  // 손 계산: 103 ÷ 100 = 1.03 → 3%, 107.1 ÷ 102 = 1.05 → 5%
  const idx = [['2024-01', 100], ['2024-02', 102], ['2024-03', 101], ['2024-04', 101], ['2024-05', 101], ['2024-06', 101], ['2024-07', 101], ['2024-08', 101], ['2024-09', 101], ['2024-10', 101], ['2024-11', 101], ['2024-12', 101], ['2025-01', 103], ['2025-02', 107.1]];
  const y = MS.yoy(idx);
  check('줄 수는 달 수와 같다', y.length === 14 && y[0][0] === '2024-01' && y[13][0] === '2025-02');
  check('첫 12달은 견줄 달이 없어 null', y.slice(0, 12).every((p) => p[1] === null));
  check('3% 와 5%', near(y[12][1], 3, 1e-9) && near(y[13][1], 5, 1e-9), `${y[12][1]} ${y[13][1]}`);
  // 1년 전 같은 달이 없으면 null: 값이 null 인 경우, 줄이 아예 없는 경우
  const holeNull = idx.map((p) => (p[0] === '2024-02' ? ['2024-02', null] : p)), holeGone = idx.filter((p) => p[0] !== '2024-02');
  check('1년 전 값이 null 이면 null', at(MS.yoy(holeNull), '2025-02') === null && near(at(MS.yoy(holeNull), '2025-01'), 3));
  check('1년 전 줄이 없어도 null(줄 번호가 아니라 달로 견준다)', at(MS.yoy(holeGone), '2025-02') === null && near(at(MS.yoy(holeGone), '2025-01'), 3) && MS.yoy(holeGone).length === 14);
  check('이번 달 값이 없으면 null', at(MS.yoy(idx.map((p) => (p[0] === '2025-01' ? ['2025-01', null] : p))), '2025-01') === null);
  check('순서가 뒤섞여 와도 같다', same(MS.yoy([...idx].reverse()), y));
  check('기준값이 0 이하이면 null', at(MS.yoy([['2024-01', 0], ['2025-01', 5]]), '2025-01') === null && at(MS.yoy([['2024-01', -2], ['2025-01', 5]]), '2025-01') === null);
  check('값이 내려가면 음수', near(at(MS.yoy([['2024-01', 200], ['2025-01', 190]]), '2025-01'), -5));
});

section('전달 대비와 증감', () => {
  // 손 계산: 101 ÷ 100 → 1%, 104.03 ÷ 103 → 1%. 바로 앞 달이 없으면 null
  const m = MS.mom([['2026-01', 100], ['2026-02', 101], ['2026-03', null], ['2026-04', 103], ['2026-05', 104.03]]);
  check('전달 대비 %', m[0][1] === null && near(m[1][1], 1) && m[2][1] === null && m[3][1] === null && near(m[4][1], 1), JSON.stringify(m));
  check('앞 달 줄이 없어도 null', at(MS.mom([['2026-01', 100], ['2026-03', 103]]), '2026-03') === null);
  // 손 계산: 159,215 − 159,071 = 144, 159,209 − 159,215 = −6 (천 명)
  const d = MS.diff([['2026-09', 159071], ['2026-10', 159215], ['2026-11', 159209]]);
  check('전달 대비 증감', d[0][1] === null && d[1][1] === 144 && d[2][1] === -6, JSON.stringify(d));
  const dd = MS.diff([['2026-01', 10], ['2026-02', null], ['2026-03', 13], ['2026-04', 14]]);
  check('증감도 앞 달이 없으면 null', dd[1][1] === null && dd[2][1] === null && dd[3][1] === 1);
  check('12달 앞과의 차이', at(MS.diff([['2025-11', 4.5], ['2026-11', 3.875]], 12), '2026-11') === -0.625);
});

section('마지막 값과 그 앞 값, 1년 전 대비', () => {
  const s = [['2026-08', 4.1], ['2026-09', 4.2], ['2026-10', null], ['2026-11', 4.0], ['2026-12', null]];
  check('마지막 유효값과 그 달', same(MS.lastValid(s), { month: '2026-11', value: 4.0 }));
  check('그 앞 유효값(빈 달을 건너뜀)', same(MS.prevValid(s), { month: '2026-09', value: 4.2 }));
  check('값이 하나뿐이면 앞 값은 없다', MS.prevValid([['2026-11', 4]]) === null && MS.lastValid([['2026-11', null]]) === null);
  check('그 달의 값', MS.valueAt(s, '2026-09') === 4.2 && MS.valueAt(s, '2026-10') === null && MS.valueAt(s, '2020-01') === null && MS.valueAt(s, '나쁨') === null);
  // 손 계산: 3.875 − 4.5 = −0.625 %p
  const c = MS.changeFromYearAgo([['2025-11', 4.5], ['2026-05', 4.0], ['2026-11', 3.875]]);
  check('1년 전 대비 변화', c.month === '2026-11' && c.baseMonth === '2025-11' && c.base === 4.5 && c.change === -0.625, JSON.stringify(c));
  const c2 = MS.changeFromYearAgo([['2026-05', 4.0], ['2026-11', 3.875]]);
  check('1년 전 같은 달이 없으면 변화는 null', c2.change === null && c2.base === null && c2.baseMonth === '2025-11' && c2.value === 3.875);
  check('값이 없으면 null', MS.changeFromYearAgo([['2026-11', null]]) === null);
});

section('실질금리', () => {
  // 손 계산: 3.0 − 2.818941 = 0.181059 (같은 달), 3.875 − 3.737685 = 0.137315 (금리 2026-11, 물가 2026-09 → 두 달 차이)
  const a = MS.realRate([['2026-09', 3.0], ['2026-10', 3.0]], [['2026-09', 2.878866], ['2026-10', 2.818941]]);
  check('같은 달', nearAbs(a.real, 0.181059, 1e-12) && a.sameMonth === true && a.gapMonths === 0 && a.rateMonth === '2026-10' && a.inflationMonth === '2026-10', JSON.stringify(a));
  const b = MS.realRate([['2026-10', 3.875], ['2026-11', 3.875]], [['2026-09', 3.737685], ['2026-10', null]]);
  check('기준 달이 다르면 알려 준다', nearAbs(b.real, 0.137315, 1e-12) && b.sameMonth === false && b.gapMonths === 2 && b.rateMonth === '2026-11' && b.inflationMonth === '2026-09' && b.rate === 3.875 && b.inflation === 3.737685, JSON.stringify(b));
  check('물가가 금리보다 높으면 음수', nearAbs(MS.realRate([['2026-11', 1.25]], [['2026-09', 2.097902]]).real, -0.847902, 1e-12));
  check('한쪽이 없으면 null', MS.realRate([['2026-11', 3]], [['2026-11', null]]) === null && MS.realRate([], [['2026-11', 2]]) === null);
});

section('빠진 달, 외톨이 값, 줄 맞추기', () => {
  const s = [['2025-08', null], ['2025-09', 4.4], ['2025-10', null], ['2025-11', 4.5], ['2025-12', null], ['2026-01', null], ['2026-02', 4.4], ['2026-03', 4.3], ['2026-04', null]];
  check('사이에서 빠진 달만 꼽는다', same(MS.missingMonths(s), ['2025-10', '2025-12', '2026-01']), JSON.stringify(MS.missingMonths(s)));
  check('앞뒤가 모두 없는 값', same(MS.isolated(s), [['2025-09', 4.4], ['2025-11', 4.5]]), JSON.stringify(MS.isolated(s)));
  check('값이 없으면 빈 목록', same(MS.missingMonths([['2026-01', null]]), []) && same(MS.isolated([]), []));
  check('마지막 n 달', same(MS.tail(s, 3), [['2026-02', 4.4], ['2026-03', 4.3], ['2026-04', null]]) && MS.tail(s, 99).length === 9 && MS.tail(s, 0).length === 0);
  const al = MS.align([[['2026-02', 1], ['2026-04', 3]], [['2026-03', 20], ['2026-05', 40]], []]);
  check('여러 열을 한 달 축에', same(al.months, ['2026-02', '2026-03', '2026-04', '2026-05']) && same(al.values, [[1, null, 3, null], [null, 20, null, 40], [null, null, null, null]]), JSON.stringify(al));
  check('빈 목록 맞추기', same(MS.align([]), { months: [], values: [] }) && same(MS.align([[], []]), { months: [], values: [[], []] }));
});

// ---- 실제 값: 2026-12-08 에 받은 응답(견본 파일)으로 견준다
section('실제 값: 미국 노동통계국', () => {
  const us = read('tests/fixtures/api/macro_us.json'), S = us.series;
  const ids = ['CUUR0000SA0', 'CUSR0000SA0', 'CUUR0000SA0L1E', 'LNS14000000', 'LNS11300000', 'CES0000000001', 'CES0500000003', 'WPUFD4'];
  check('통계 8개가 다 있다', ids.every((k) => Array.isArray(S[k]) && S[k].length >= 100), ids.map((k) => `${k}:${S[k] ? S[k].length : '없음'}`).join(' '));
  check('달이 빠짐없이 순서대로 온다', ids.every((k) => same(MS.fillGaps(S[k]).map((p) => p[0]), S[k].map((p) => p[0]))));
  check('실업률 마지막 값 2026-11 4.0', same(MS.lastValid(S.LNS14000000), { month: '2026-11', value: 4.0 }), JSON.stringify(MS.lastValid(S.LNS14000000)));
  check('실업률 그 앞 값 2026-10 4.1', same(MS.prevValid(S.LNS14000000), { month: '2026-10', value: 4.1 }));
  check('실업률에서 빠진 달은 2025-10 하나', same(MS.missingMonths(S.LNS14000000), ['2025-10']), JSON.stringify(MS.missingMonths(S.LNS14000000)));
  check('경제활동참가율 마지막 값 2026-11 61.8', same(MS.lastValid(S.LNS11300000), { month: '2026-11', value: 61.8 }));
  const cpi = MS.yoy(S.CUUR0000SA0), core = MS.yoy(S.CUUR0000SA0L1E), cm = MS.mom(S.CUSR0000SA0), ppi = MS.yoy(S.WPUFD4), wage = MS.yoy(S.CES0500000003), jobs = MS.diff(S.CES0000000001);
  // 손 계산: 336.94 ÷ 324.8 = 1.0373768… → 3.73768%
  check('소비자물가 전년 대비 2026-09 = 3.73768%', nearAbs(at(cpi, '2026-09'), 3.7376847, 1e-6), `${at(cpi, '2026-09')}`);
  check('2025-10 지수가 없어 2025-10 과 2026-10 의 전년 대비는 null', at(S.CUUR0000SA0, '2025-10') === null && at(cpi, '2025-10') === null && at(cpi, '2026-10') === null && at(S.CUUR0000SA0, '2026-10') === 337.511);
  check('그래서 소비자물가 전년 대비의 마지막 값은 2026-09', MS.lastValid(cpi).month === '2026-09' && MS.lastValid(S.CUUR0000SA0).month === '2026-10');
  check('받은 첫 해(2017)는 전년 대비가 없다', cpi.slice(0, 12).every((p) => p[1] === null) && cpi[0][0] === '2017-01' && typeof at(cpi, '2018-01') === 'number');
  // 손 계산: 339.287 ÷ 330.804 → 2.56436%, 337.476 ÷ 336.298 → 0.35028%, 160.248 ÷ 150.439 → 6.52025%, 38.1 ÷ 37.0 → 2.97297%
  check('근원 물가 전년 대비 2026-09 = 2.56436%', nearAbs(at(core, '2026-09'), 2.5643584, 1e-6) && MS.lastValid(core).month === '2026-09', `${at(core, '2026-09')}`);
  check('소비자물가 전달 대비 2026-10 = 0.35028%', nearAbs(at(cm, '2026-10'), 0.3502846, 1e-6) && MS.lastValid(cm).month === '2026-10', `${at(cm, '2026-10')}`);
  check('전달 대비는 2025-10 과 그 다음 달이 null', at(cm, '2025-10') === null && at(cm, '2025-11') === null && typeof at(cm, '2025-12') === 'number');
  check('생산자물가 전년 대비 2026-10 = 6.52025%', nearAbs(at(ppi, '2026-10'), 6.5202507, 1e-6), `${at(ppi, '2026-10')}`);
  check('시간당 임금 전년 대비 2026-11 = 2.97297%', nearAbs(at(wage, '2026-11'), 2.9729730, 1e-6), `${at(wage, '2026-11')}`);
  // 손 계산: 159,209 − 159,215 = −6, 159,215 − 159,071 = +144 (천 명)
  check('비농업 취업자 증감 2026-11 = −6천, 2026-10 = +144천', at(jobs, '2026-11') === -6 && at(jobs, '2026-10') === 144, `${at(jobs, '2026-11')} ${at(jobs, '2026-10')}`);
  info(`미국: 실업률 ${MS.lastValid(S.LNS14000000).value}% (${MS.lastValid(S.LNS14000000).month}), 소비자물가 전년 대비 ${MS.lastValid(cpi).value.toFixed(4)}% (${MS.lastValid(cpi).month}), 취업자 증감 ${at(jobs, '2026-11')}천 명 (2026-11)`);
});

section('실제 값: 국제결제은행, 그리고 두 출처 맞대 보기', () => {
  const us = read('tests/fixtures/api/macro_us.json'), w = read('tests/fixtures/api/macro_world.json');
  const areas = ['US', 'XM', 'JP', 'GB', 'CN', 'KR', 'IN', 'BR', 'CA', 'AU', 'CH', 'MX'];
  check('열두 나라의 정책금리와 물가가 다 있다', same(w.areas, areas) && areas.every((a) => MS.lastValid(w.policy[a]) && MS.lastValid(w.cpi[a])));
  // 노동통계국 지수로 계산한 전년 대비와 국제결제은행이 주는 미국 물가 상승률을 같은 달끼리 견준다(서로 다른 출처)
  const mine = MS.yoy(us.series.CUUR0000SA0); let n = 0, worst = 0, worstM = '', bad2 = 0;
  for (const [ym, b] of w.cpi.US) { const a = at(mine, ym); if (typeof a !== 'number' || typeof b !== 'number') continue; n++; const d = Math.abs(a - b); if (d > worst) { worst = d; worstM = ym; } if (a.toFixed(2) !== b.toFixed(2)) bad2++; }
  check('같은 달이 100달 넘게 겹친다', n >= 100, `${n}달`);
  check('소수 둘째 자리까지 모두 같다', bad2 === 0 && worst < 0.005, `다른 달 ${bad2}개, 가장 큰 차이 ${worst}`);
  check('2026-09: 계산값 3.737685 = 국제결제은행 3.737685', at(w.cpi.US, '2026-09') === 3.737685 && nearAbs(at(mine, '2026-09'), 3.737685, 1e-6));
  check('2025-09 · 2026-05 도 같다', nearAbs(at(mine, '2025-09'), 3.012677, 1e-6) && nearAbs(at(mine, '2026-05'), 4.248674, 1e-6), `${at(mine, '2025-09')} ${at(mine, '2026-05')}`);
  check('두 출처 모두 2025-10 과 2026-10 이 비어 있다', at(w.cpi.US, '2025-10') === null && at(w.cpi.US, '2026-10') === null && at(mine, '2025-10') === null && at(mine, '2026-10') === null);
  info(`미국 소비자물가 전년 대비: 노동통계국 지수로 계산한 값과 국제결제은행 값이 겹치는 ${n}달에서 가장 큰 차이 ${worst.toExponential(2)}%p (${worstM}), 소수 둘째 자리가 다른 달 ${bad2}개`);
  // 마지막 값과 1년 전 대비(손 계산: 한국 3.0 − 2.5 = +0.5, 일본 1.25 − 0.5 = +0.75, 브라질 13.75 − 15.0 = −1.25, 미국 3.875 − 3.875 = 0)
  const yr = (a) => MS.changeFromYearAgo(w.policy[a]);
  check('정책금리 마지막 값', same(MS.lastValid(w.policy.US), { month: '2026-11', value: 3.875 }) && same(MS.lastValid(w.policy.KR), { month: '2026-10', value: 3.0 }) && same(MS.lastValid(w.policy.JP), { month: '2026-11', value: 1.25 }) && same(MS.lastValid(w.policy.IN), { month: '2026-09', value: 5.25 }));
  check('정책금리 1년 전 대비', yr('KR').change === 0.5 && yr('KR').baseMonth === '2025-10' && yr('JP').change === 0.75 && yr('BR').change === -1.25 && yr('US').change === 0, `${yr('KR').change} ${yr('JP').change} ${yr('BR').change} ${yr('US').change}`);
  check('물가 마지막 값(빈 끝 달은 건너뜀)', same(MS.lastValid(w.cpi.US), { month: '2026-09', value: 3.737685 }) && same(MS.lastValid(w.cpi.KR), { month: '2026-10', value: 2.818941 }));
  // 실질금리(손 계산): 한국 3.0 − 2.818941 = 0.181059 (같은 달), 미국 3.875 − 3.737685 = 0.137315 (두 달 차이), 스위스 0 − 1.456053, 브라질 13.75 − 4.6283607092 = 9.1216392908 (한 달 차이)
  const rr = (a) => MS.realRate(w.policy[a], w.cpi[a]);
  check('실질금리 한국(같은 달)', nearAbs(rr('KR').real, 0.181059, 1e-9) && rr('KR').sameMonth === true, JSON.stringify(rr('KR')));
  check('실질금리 미국(기준 달 다름)', nearAbs(rr('US').real, 0.137315, 1e-9) && rr('US').sameMonth === false && rr('US').gapMonths === 2 && rr('US').rateMonth === '2026-11' && rr('US').inflationMonth === '2026-09', JSON.stringify(rr('US')));
  check('실질금리 스위스·브라질', nearAbs(rr('CH').real, -1.456053, 1e-9) && rr('CH').gapMonths === 1 && nearAbs(rr('BR').real, 9.1216392908, 1e-9) && rr('BR').gapMonths === 1, `${rr('CH').real} ${rr('BR').real}`);
  const al = MS.align(areas.map((a) => w.policy[a]));
  check('열두 나라를 한 달 축에 맞추면 2016-09 ~ 2026-11', al.months[0] === '2016-09' && al.months[al.months.length - 1] === '2026-11' && al.months.length === 123 && al.values.every((v) => v.length === 123), `${al.months[0]} ${al.months[al.months.length - 1]} ${al.months.length}`);
  info(`실질금리: 한국 ${rr('KR').real.toFixed(3)}% (같은 달 ${rr('KR').rateMonth}), 미국 ${rr('US').real.toFixed(3)}% (금리 ${rr('US').rateMonth} · 물가 ${rr('US').inflationMonth})`);
});

// ---- 한국 주식 모의 체결: 한 주 단위. 호가는 2026-12-08 새벽 /api/orderbook?exchange=krx&symbol=005930 이 준 5단계
section('한국 주식 모의 체결(한 주 단위)', () => {
  const bk = { asks: [[186100, 6843], [186200, 3828], [186300, 1629], [186400, 2450], [186500, 1886]], bids: [[186000, 14227], [185900, 3877], [185800, 5610], [185700, 3197], [185600, 5193]] };
  // 100만 원으로 사기: 1,000,000 ÷ 186,100 = 5.37 → 5주, 930,500원, 남는 돈 69,500원. 중간값 186,050 대비 50원 = 2.68745bp
  const a = simulateShares(bk, 'buy', 'quote', 1000000);
  check('금액 기준 매수는 한 주 단위로 내림', a.qty === 5 && a.cost === 930500 && a.left === 69500 && a.avg === 186100 && a.used === 1 && a.partial === false && a.total === 5, JSON.stringify(a));
  check('미끄러짐', nearAbs(a.slipBp, (50 / 186050) * 1e4, 1e-9) && nearAbs(a.impactBp, 0, 1e-9) && a.mid === 186050);
  // 7,000주 사기: 6,843주 × 186,100 + 157주 × 186,200 = 1,302,715,700원
  const b = simulateShares(bk, 'buy', 'qty', 7000);
  check('수량 기준 매수(두 단계)', b.qty === 7000 && b.cost === 1302715700 && b.used === 2 && b.last === 186200 && b.partial === false && nearAbs(b.avg, 1302715700 / 7000, 1e-6), JSON.stringify(b));
  // 20,000주 사기: 보이는 매도 잔량은 16,636주뿐 → 3,098,157,600원어치만 채워지고 '다 채워지지 않음'
  const c = simulateShares(bk, 'buy', 'qty', 20000);
  check('보이는 5단계보다 큰 주문은 일부만', c.qty === 16636 && c.cost === 3098157600 && c.used === 5 && c.partial === true && c.last === 186500, JSON.stringify(c));
  check('딱 5단계 합만큼이면 다 채워진 것', simulateShares(bk, 'buy', 'qty', 16636).partial === false && simulateShares(bk, 'buy', 'qty', 16637).partial === true);
  const d = simulateShares(bk, 'buy', 'quote', 5000000000);
  check('금액이 5단계를 넘으면 일부만, 남는 돈을 알려 준다', d.qty === 16636 && d.partial === true && d.left === 5000000000 - 3098157600, JSON.stringify(d));
  check('한 주 값에 못 미치는 금액이면 null', simulateShares(bk, 'buy', 'quote', 100000) === null && simulateShares(bk, 'buy', 'qty', 0.5) === null && simulateShares(bk, 'buy', 'qty', 0) === null && simulateShares(null, 'buy', 'qty', 1) === null);
  check('소수 수량은 내림', simulateShares(bk, 'buy', 'qty', 2.9).qty === 2);
  // 15,000주 팔기: 14,227주 × 186,000 + 773주 × 185,900 = 2,789,922,700원
  const e = simulateShares(bk, 'sell', 'qty', 15000);
  check('수량 기준 매도(매수 호가를 위에서부터)', e.qty === 15000 && e.cost === 2789922700 && e.used === 2 && e.last === 185900 && e.partial === false && e.slipBp > 0, JSON.stringify(e));
  const z = simulateShares({ asks: [[100, 0], [101, 5]], bids: [[99, 5]] }, 'buy', 'qty', 3);
  check('잔량이 0 인 단계는 건너뛴다', z.qty === 3 && z.cost === 303 && z.used === 1 && z.last === 101 && z.partial === false, JSON.stringify(z));
  // 가상자산용 계산은 그대로다(소수 수량): 8개 = 5 × 101 + 3 × 102 = 811
  const k = simulate({ bids: [[99, 10], [98, 20]], asks: [[101, 5], [102, 10]] }, 'buy', 'qty', 8);
  check('가상자산 계산은 바뀌지 않았다', k.qty === 8 && k.cost === 811 && k.avg === 101.375 && k.partial === false && simulate(bk, 'buy', 'quote', 1000000).qty > 5.37 && simulate(bk, 'buy', 'quote', 1000000).qty < 5.38);
  // 모의 장부: 거래소|종목 으로 따로 센다(같은 원화라도 업비트와 한국 주식은 다른 줄)
  const pos = positions([{ t: 1, ex: 'krx', pair: '005930', side: 'buy', qty: 5, avg: 186100, fee: 140 }, { t: 2, ex: 'upbit', pair: 'KRW-BTC', side: 'buy', qty: 0.01, avg: 150000000, fee: 750 }, { t: 3, ex: 'krx', pair: '005930', side: 'sell', qty: 2, avg: 187100, fee: 56 }]);
  const p = pos.find((x) => x.key === 'krx|005930');
  check('모의 장부는 종목마다 따로', pos.length === 2 && p.qty === 3 && p.avg === 186100 && p.realized === 2000 && p.fees === 196 && p.n === 2, JSON.stringify(pos));
});

section('한국 정규장 시간(평일 09:00~15:30 한국 시각)', () => {
  const t = (iso) => Date.parse(iso);   // 2026-12-08 은 화요일, 12-12 는 토요일, 12-14 는 월요일
  check('화요일 09:00 열림 · 08:59 닫힘', krxOpen(t('2026-12-08T00:00:00Z')) === true && krxOpen(t('2026-12-07T23:59:59Z')) === false);
  check('15:29 열림 · 15:30 닫힘', krxOpen(t('2026-12-08T06:29:59Z')) === true && krxOpen(t('2026-12-08T06:30:00Z')) === false);
  check('토요일·일요일은 닫힘', krxOpen(t('2026-12-12T01:00:00Z')) === false && krxOpen(t('2026-12-13T03:00:00Z')) === false);
  check('월요일 08:59 닫힘 · 09:00 열림(날짜가 넘어가는 시각)', krxOpen(t('2026-12-13T23:59:00Z')) === false && krxOpen(t('2026-12-14T00:00:00Z')) === true);
  check('금요일 15:00 열림(세계 표준시로는 06:00)', krxOpen(t('2026-12-11T06:00:00Z')) === true);
});

// ---- 분기·해 자료와 나라별 성장·고용(OECD, 세계은행)
const Q = MS.CAL.quarter, Y = MS.CAL.year, M = MS.CAL.month;

section('분기·해 다루기', () => {
  check('분기 번호', MS.quarterIndex('2026-Q1') === 2026 * 4 && MS.quarterIndex('2025-Q4') === 2026 * 4 - 1 && MS.quarterIndex('2026-Q3') === 8106);
  check('분기 형식이 아니면 NaN', ['2026-Q5', '2026-Q0', '2026Q1', '2026-q1', '2026-03', '26-Q1', '', null, undefined].every((x) => Number.isNaN(MS.quarterIndex(x))));
  check('분기 번호 → 분기', MS.indexQuarter(8106) === '2026-Q3' && MS.indexQuarter(8104) === '2026-Q1' && MS.indexQuarter(8103) === '2025-Q4' && MS.indexQuarter(1.5) === null && MS.indexQuarter(-1) === null);
  // 1970-01-01 부터 2026-01-01 까지 20,454일(365 × 56 + 윤일 14), 2026-07-01 까지는 181일 더(31+28+31+30+31+30) = 20,635일
  check('그림용 시각(분기 첫날)', MS.quarterToSec('1970-Q1') === 0 && MS.quarterToSec('1970-Q2') === 90 * 86400 && MS.quarterToSec('2026-Q1') === 20454 * 86400 && MS.quarterToSec('2026-Q3') === 1782864000, `${MS.quarterToSec('2026-Q3')}`);
  check('시각 → 분기', MS.secToQuarter(1782864000) === '2026-Q3' && MS.secToQuarter(1782864000 - 1) === '2026-Q2' && MS.secToQuarter(1782864000 + 91 * 86400) === '2026-Q3' && MS.secToQuarter(1782864000 + 92 * 86400) === '2026-Q4' && MS.secToQuarter(NaN) === null);
  check('해 번호', MS.yearIndex('2025') === 2025 && MS.yearIndex(2025) === 2025 && ['25', '2025-01', '2025-Q1', 202601, 2025.5, '', null, undefined].every((x) => Number.isNaN(MS.yearIndex(x))));
  check('해 번호 → 해', MS.indexYear(2025) === '2025' && MS.indexYear(2025.5) === null && MS.indexYear(-1) === null);
  check('그림용 시각(해 첫날)', MS.yearToSec('1970') === 0 && MS.yearToSec('1971') === 365 * 86400 && MS.yearToSec('2026') === 1767225600 && Number.isNaN(MS.yearToSec('26')));
  check('시각 → 해', MS.secToYear(1767225600) === '2026' && MS.secToYear(1767225600 - 1) === '2025' && MS.secToYear(null) === null);
  check('묶음에 든 한 해의 기간 수와 시각 함수', M.perYear === 12 && Q.perYear === 4 && Y.perYear === 1 && Q.toSec('2026-Q3') === 1782864000 && Q.fromSec(1782864000) === '2026-Q3' && Y.toSec('2026') === 1767225600 && Y.fromSec(1767225600) === '2026' && M.toSec('2026-11') === 1793491200 && M.fromSec(1793491200) === '2026-11');
});

section('분기 계산(달 계산과 같은 규칙을 분기 단위로)', () => {
  const pts = [['2024-Q1', 100], ['2024-Q2', 102], ['2024-Q3', 101], ['2024-Q4', 104], ['2025-Q1', 103], ['2025-Q2', 107.1], ['2025-Q4', 110]];   // 2025-Q3 이 없다
  check('순서·중복·형식 다듬기(표시 칸은 버리고 달 형식은 뺀다)', same(Q.clean([['2025-Q2', 5, 'E'], ['2025-Q1', 4], ['2025-03', 9], ['2025-Q2', null], null, ['나쁜 분기', 1]]), [['2025-Q1', 4], ['2025-Q2', 5]]), JSON.stringify(Q.clean([['2025-Q2', 5, 'E'], ['2025-Q1', 4], ['2025-03', 9], ['2025-Q2', null]])));
  const f = Q.fillGaps(pts);
  check('빈 분기는 null 로 채운다', f.length === 8 && same(f[6], ['2025-Q3', null]) && same(f[7], ['2025-Q4', 110]) && same(f[0], ['2024-Q1', 100]));
  // 손 계산: 103 ÷ 100 → 3%, 107.1 ÷ 102 = 1.05 → 5%, 110 ÷ 104 = 1.0576923… → 5.76923…%. 2025-Q3 은 값이 없어 null
  const y = Q.yoy(pts);
  check('전년 같은 분기 대비(네 분기 앞과 견준다)', y.length === 8 && y.slice(0, 4).every((p) => p[1] === null) && near(at(y, '2025-Q1'), 3, 1e-12) && near(at(y, '2025-Q2'), 5, 1e-12) && at(y, '2025-Q3') === null && near(at(y, '2025-Q4'), (110 / 104 - 1) * 100, 1e-12) && nearAbs(at(y, '2025-Q4'), 5.769230769, 1e-8), JSON.stringify(y));
  const q = Q.prev(pts);
  check('전분기 대비(앞 분기가 없으면 null)', at(q, '2024-Q1') === null && near(at(q, '2024-Q2'), 2, 1e-12) && nearAbs(at(q, '2024-Q3'), (101 / 102 - 1) * 100, 1e-12) && at(q, '2025-Q3') === null && at(q, '2025-Q4') === null);
  check('증감', at(Q.diff(pts), '2024-Q2') === 2 && at(Q.diff(pts), '2025-Q4') === null && at(Q.diff(pts, 4), '2025-Q4') === 6);
  check('마지막 값과 그 앞 값(빈 분기를 건너뛴다)', same(Q.lastValid(pts), { period: '2025-Q4', value: 110 }) && same(Q.prevValid(pts), { period: '2025-Q2', value: 107.1 }) && Q.lastValid([]) === null && Q.prevValid([['2025-Q1', 1]]) === null);
  check('값 찾기', Q.valueAt(pts, '2025-Q2') === 107.1 && Q.valueAt(pts, '2025-Q3') === null && Q.valueAt(pts, '2025-06') === null);
  check('선이 끊기는 분기와 외딴 값', same(Q.missing(pts), ['2025-Q3']) && same(Q.isolated(pts), [['2025-Q4', 110]]));
  check('마지막 세 분기', same(Q.tail(pts, 3), [['2025-Q2', 107.1], ['2025-Q3', null], ['2025-Q4', 110]]) && same(Q.tail(pts, 0), []));
  check('분기 옮기기(해 넘김)', Q.shift('2025-Q4', 1) === '2026-Q1' && Q.shift('2026-Q1', -1) === '2025-Q4' && Q.shift('2025-Q2', -4) === '2024-Q2' && Q.shift('아님', 1) === null);
  const al = Q.align([[['2024-Q4', 1], ['2025-Q2', 3]], [['2025-Q1', 10]], []]);
  check('여러 열을 한 분기 축에 맞추기', same(al.periods, ['2024-Q4', '2025-Q1', '2025-Q2']) && same(al.values, [[1, null, 3], [null, 10, null], [null, null, null]]), JSON.stringify(al));
  check('빈 입력', same(Q.align([]), { periods: [], values: [] }) && same(Q.clean(null), []) && same(Q.yoy(undefined), []));
  // 해: 2024 는 210 ÷ 200 → 5%, 2025 는 값이 없고 2026 은 견줄 2025 가 없다
  const ay = Y.yoy([['2023', 200], ['2024', 210], ['2026', 231]]);
  check('해 단위 계산', same(ay.map((p) => p[0]), ['2023', '2024', '2025', '2026']) && ay[0][1] === null && near(ay[1][1], 5, 1e-12) && ay[2][1] === null && ay[3][1] === null && same(Y.align([[['2023', 1]], [['2025', 2]]]).periods, ['2023', '2024', '2025']) && same(Y.lastValid([['2024', 1], ['2025', null]]), { period: '2024', value: 1 }));
  // 달 묶음은 예전 달 함수와 같은 계산이고, 돌려주는 이름만 period / periods 다
  const mp = [['2024-01', 1], ['2024-03', 3]];
  check('달 묶음은 달 함수와 같은 결과', same(M.clean(mp), MS.clean(mp)) && same(M.fillGaps(mp), MS.fillGaps(mp)) && same(M.lastValid(mp), { period: '2024-03', value: 3 }) && same(MS.lastValid(mp), { month: '2024-03', value: 3 }) && same(M.align([mp]).periods, MS.align([mp]).months) && same(M.missing(mp), MS.missingMonths(mp)));
});

section('기간 이름·끝나는 달·얼마나 늦었나·표시', () => {
  check('기간 종류', MS.periodKind('2026-11') === 'month' && MS.periodKind('2026-Q3') === 'quarter' && MS.periodKind('2025') === 'year' && MS.periodKind(2025) === 'year' && ['2026-13', '2026-Q5', '20256', '', null, undefined].every((x) => MS.periodKind(x) === null));
  check('기간이 끝나는 달', MS.periodEndMonth('2026-Q1') === '2026-03' && MS.periodEndMonth('2026-Q3') === '2026-09' && MS.periodEndMonth('2026-Q4') === '2026-12' && MS.periodEndMonth('2025') === '2025-12' && MS.periodEndMonth('2026-11') === '2026-11' && MS.periodEndMonth('아님') === null);
  check('화면에 적는 이름', MS.periodLabel('2026-Q3') === '2026년 3분기' && MS.periodLabel('2025') === '2025년' && MS.periodLabel('2026-11') === '2026-11' && MS.periodLabel('아님') === '-' && MS.periodLabel(null) === '-');
  // 2026-12 에 보면: 3분기(9월에 끝남)는 3달, 11월 값은 1달, 8월 값은 4달, 2025년(12월에 끝남)은 12달 전에 끝난 기간이다
  check('끝난 뒤로 지난 달 수', MS.monthsLate('2026-Q3', '2026-12') === 3 && MS.monthsLate('2026-11', '2026-12') === 1 && MS.monthsLate('2026-08', '2026-12') === 4 && MS.monthsLate('2025', '2026-12') === 12 && MS.monthsLate('2026-Q4', '2026-12') === 0 && MS.monthsLate('2027-Q1', '2026-12') === -3);
  check('형식이 아니면 null', MS.monthsLate('아님', '2026-12') === null && MS.monthsLate('2026-11', '아님') === null);
  const raw = [['2026-Q2', 1.2], ['2026-Q3', 1.3, 'E'], ['2026-Q4', 1.4, '']];
  check('관측 표시 읽기', MS.flagAt(raw, '2026-Q3') === 'E' && MS.flagAt(raw, '2026-Q2') === null && MS.flagAt(raw, '2026-Q4') === null && MS.flagAt(raw, '2027-Q1') === null && MS.flagAt(null, '2026-Q3') === null);
  const pts = [['2024-Q1', 100], ['2024-Q2', 102], ['2024-Q3', 101], ['2024-Q4', 104], ['2025-Q1', 103], ['2025-Q2', 107.1], ['2025-Q4', 110]];
  // (100 + 102 + 101 + 104) ÷ 4 = 101.75. 2025 는 3분기가 없어 평균을 내지 않는다
  check('한 해 네 분기의 평균(하나라도 없으면 null)', MS.yearMeanOfQuarters(pts, '2024') === 101.75 && MS.yearMeanOfQuarters(pts, 2024) === 101.75 && MS.yearMeanOfQuarters(pts, '2025') === null && MS.yearMeanOfQuarters(pts, '2023') === null && MS.yearMeanOfQuarters(pts, '아님') === null && MS.yearMeanOfQuarters(null, '2024') === null);
});

section('실제 값: 나라별 성장·고용(OECD, 세계은행)', () => {
  const g = read('tests/fixtures/api/macro_growth.json'), us = read('tests/fixtures/api/macro_us.json');
  const qy = g.quarterly.gdpYoy, qq = g.quarterly.gdpQoq, un = g.monthly.unemp, cli = g.monthly.cli, ip = g.monthly.ipIndex, ag = g.annual.gdp, au = g.annual.unemp;
  check('나라 열넷(국제결제은행 칸의 열둘에 독일·프랑스)', same(g.areas, ['US', 'XM', 'JP', 'GB', 'CN', 'KR', 'IN', 'BR', 'CA', 'AU', 'CH', 'MX', 'DE', 'FR']) && Object.keys(g.errors).length === 0);
  // 서버는 세 요청(OECD 분기·OECD 월별·세계은행)을 따로 받아 따로 저장한다: 받은 때는 요청마다 적고, fetchedAt 은 그 가운데 가장 오래된 것
  const gotAt = g.partsAt || {}, parts = ['oecdQuarterly', 'oecdMonthly', 'worldBank'];
  check('세 요청을 모두 새로 받은 답(예전 저장본으로 채운 것 없음, 받은 때는 요청마다)', same(g.staleParts, []) && same(Object.keys(gotAt).sort(), [...parts].sort()) && parts.every((k) => Number.isInteger(gotAt[k]) && gotAt[k] > 1.7e9) &&
    g.fetchedAt === Math.min(...parts.map((k) => gotAt[k])) && Math.max(...parts.map((k) => gotAt[k])) - g.fetchedAt < 120);
  // OECD 원본 CSV 의 줄: USA…GY,2026-Q3,2.29019938899164 / KOR 3.3563251545051 / CHN 4.5 / EA20 1.28608185787111(E) / DEU 1.14111583959826(P)
  check('성장률(전년 같은 분기 대비)의 마지막 값', same(Q.lastValid(qy.US), { period: '2026-Q3', value: 2.29019938899164 }) && Q.lastValid(qy.KR).value === 3.3563251545051 && Q.lastValid(qy.CN).value === 4.5 && Q.lastValid(qy.XM).value === 1.28608185787111 && Q.lastValid(qy.DE).value === 1.14111583959826, JSON.stringify(Q.lastValid(qy.US)));
  check('성장률(전분기 대비)의 마지막 값', Q.lastValid(qq.US).value === 1.05371142286008 && Q.lastValid(qq.KR).value === 0.968100415187911 && same(Q.lastValid(qq.JP), { period: '2026-Q3', value: -0.023832602733786 }));
  check('2020년 2분기 미국(코로나 때의 큰 값도 그대로)', Q.valueAt(qy.US, '2020-Q2') === -7.39861495878541);
  check('추정·잠정 표시', MS.flagAt(qy.XM, '2026-Q3') === 'E' && MS.flagAt(qy.DE, '2026-Q3') === 'P' && MS.flagAt(qy.KR, '2026-Q3') === null && MS.flagAt(qy.KR, '2025-Q1') === 'P' && MS.flagAt(qy.US, '2026-Q3') === null);
  const al = Q.align([qy.US, qy.XM]);
  check('두 나라를 한 분기 축에 맞추면 2016-Q1 ~ 2026-Q3(43분기)', al.periods.length === 43 && al.periods[0] === '2016-Q1' && al.periods[42] === '2026-Q3' && al.values.every((v) => v.length === 43 && v.every(MS.isNum)));
  check('열네 나라 모두 2026년 3분기까지', g.areas.every((a) => Q.lastValid(qy[a]).period === '2026-Q3' && Q.lastValid(qq[a]).period === '2026-Q3' && Q.missing(qy[a]).length === 0));
  // 실업률: OECD 원본 줄 USA 2026-11 = 4, GBR 2026-08 = 4.6(영국은 석 달 더 늦다), EA 2026-10 = 6.6, KOR 2026-10 = 2.5. 미국 2025-10 은 원본에 줄이 없다
  check('실업률의 마지막 값과 기준 달', same(M.lastValid(un.US), { period: '2026-11', value: 4 }) && same(M.lastValid(un.GB), { period: '2026-08', value: 4.6 }) && same(M.lastValid(un.XM), { period: '2026-10', value: 6.6 }) && same(M.lastValid(un.KR), { period: '2026-10', value: 2.5 }));
  check('미국 실업률의 빈 달(2025-10)은 메우지 않는다', same(M.missing(un.US), ['2025-10']) && M.valueAt(un.US, '2025-09') === 4.4 && M.valueAt(un.US, '2025-10') === null && M.valueAt(un.US, '2025-11') === 4.5);
  check('월별 실업률이 없는 나라는 줄이 아예 없다', ['CN', 'IN', 'BR', 'CH'].every((a) => un[a] === undefined) && Object.keys(un).length === 10);
  check('얼마나 늦은 값인가(2026-12 에 보면)', MS.monthsLate(M.lastValid(un.GB).period, '2026-12') === 4 && MS.monthsLate(M.lastValid(un.US).period, '2026-12') === 1 && MS.monthsLate(Q.lastValid(qy.KR).period, '2026-12') === 3 && MS.monthsLate(Y.lastValid(ag.KR).period, '2026-12') === 12);
  // 다른 출처와 견주기: 미국 실업률은 미국 노동통계국(LNS14000000)에서 따로 받은 견본과 달마다 같아야 한다
  const bls = new Map(MS.clean(us.series.LNS14000000).filter((p) => MS.isNum(p[1]))), mine = M.clean(un.US).filter((p) => MS.isNum(p[1]) && bls.has(p[0]));
  check('미국 실업률: OECD 값과 미국 노동통계국 값이 겹치는 118달 모두 같다', mine.length === 118 && mine[0][0] === '2017-01' && mine[mine.length - 1][0] === '2026-11' && mine.every((p) => p[1] === bls.get(p[0])), `${mine.length}달`);
  check('경기선행지수', same(M.lastValid(cli.CN), { period: '2026-11', value: 96.4911335473613 }) && M.lastValid(cli.US).value === 100.937941541251 && M.lastValid(cli.KR).value === 101.278823257313 && cli.XM === undefined && cli.CH === undefined && Object.keys(cli).length === 12);
  // 산업생산 전년 대비: 지수 130.659147736341 ÷ 118.529552588179 − 1 = 10.2333931777…%. OECD 가 직접 낸 증가율 줄(KOR…GR…GY,2026-10)은 10.2333931777379
  const ky = M.yoy(ip.KR), uy = M.yoy(ip.US), jy = M.yoy(ip.JP);
  check('산업생산 전년 대비(지수로 계산)가 OECD 의 증가율과 같다', M.valueAt(ip.KR, '2026-10') === 130.659147736341 && M.valueAt(ip.KR, '2025-10') === 118.529552588179 && nearAbs(at(ky, '2026-10'), 10.2333931777379, 1e-9) && nearAbs(at(uy, '2026-10'), 1.65938838577238, 1e-9) && nearAbs(at(jy, '2026-10'), 0.48828125, 1e-9), `${at(ky, '2026-10')} ${at(uy, '2026-10')} ${at(jy, '2026-10')}`);
  check('전년 대비는 지수의 첫 해에는 없고 그 뒤로는 10년 넘게 있다', at(ky, '2015-12') === null && MS.isNum(at(ky, '2016-01')) && M.lastValid(ky).period === '2026-10' && ky.filter((p) => MS.isNum(p[1])).length === 130 && M.lastValid(M.yoy(ip.DE)).period === '2026-09');
  // 세계은행 원본 JSON 의 값: KOR 2025 성장률 1.00701840291242, CHN 2025 실업률 4.615, EMU 2025 성장률 1.4110724231835
  check('세계은행 연간 값', same(Y.lastValid(ag.KR), { period: '2025', value: 1.00701840291242 }) && Y.valueAt(au.CN, '2025') === 4.615 && Y.valueAt(ag.XM, '2025') === 1.4110724231835 && Y.valueAt(ag.US, '2025') === 2.16138195623856 && ag.KR.length === 12 && ag.KR[0][0] === '2014' && Object.keys(ag).length === 14 && Object.keys(au).length === 14 && g.worldBankUpdated === '2026-11-11');
  // 두 출처 견주기(2025년). 한국: (−0.032512053365941 + 0.769195006736578 + 2.08506962965129 + 1.73392340319165) ÷ 4 = 1.138918996553394 → 세계은행 1.00701840291242 보다 0.1319%p 높다.
  // 호주: (1.63516722738994 + 2.31896730786261 + 2.42612658139869 + 2.53335692085039) ÷ 4 = 2.228404509375408 → 세계은행 1.35039785076631 보다 0.8780%p 높다(세계은행의 호주 값은 6월에 끝나는 회계연도 기준)
  const diffOf = (a) => MS.yearMeanOfQuarters(qy[a], '2025') - Y.valueAt(ag[a], '2025');
  check('분기 평균과 연간 값의 차이(한국·호주, 손 계산)', nearAbs(MS.yearMeanOfQuarters(qy.KR, '2025'), 1.138918996553394, 1e-12) && nearAbs(diffOf('KR'), 0.13190059364097, 1e-10) && nearAbs(MS.yearMeanOfQuarters(qy.AU, '2025'), 2.228404509375408, 1e-12) && nearAbs(diffOf('AU'), 0.878006658609098, 1e-10), `${diffOf('KR')} ${diffOf('AU')}`);
  const ds = g.areas.map((a) => ({ a, d: diffOf(a) })), within = ds.filter((x) => Math.abs(x.d) <= 0.3), worst = ds.reduce((m, x) => (Math.abs(x.d) > Math.abs(m.d) ? x : m));
  check('2025년: 열네 나라 가운데 열 곳이 0.3%p 안, 가장 큰 차이는 호주', ds.every((x) => MS.isNum(x.d)) && within.length === 10 && worst.a === 'AU' && ds.every((x) => Math.abs(x.d) < 1), JSON.stringify(ds.map((x) => [x.a, +x.d.toFixed(3)])));
  check('유로 지역에 쓴 OECD 기호', g.oecdCodes.gdpYoy.XM === 'EA20' && g.oecdCodes.unemp.XM === 'EA' && g.oecdCodes.ipIndex.XM === 'EA20' && g.oecdCodes.cli.XM === undefined && g.oecdCodes.gdpYoy.KR === 'KOR');
  info(`성장·고용: 한국 성장률 ${Q.lastValid(qy.KR).value.toFixed(2)}% (${MS.periodLabel(Q.lastValid(qy.KR).period)}), 실업률 ${M.lastValid(un.KR).value}% (${M.lastValid(un.KR).period}), 산업생산 전년 대비 ${at(ky, '2026-10').toFixed(2)}% (2026-10), 세계은행 연간 성장률 ${Y.lastValid(ag.KR).value.toFixed(2)}% (${MS.periodLabel(Y.lastValid(ag.KR).period)})`);
  info(`OECD 분기 성장률의 2025년 평균 − 세계은행 2025년 연간 성장률: ${ds.map((x) => `${x.a} ${x.d >= 0 ? '+' : ''}${x.d.toFixed(2)}`).join(', ')} (%p)`);
});

section('시장 시세의 일봉 날짜', () => {
  const u = (y, m, d, hh = 0, mi = 0) => Date.UTC(y, m - 1, d, hh, mi) / 1000, iso = (x) => new Date(x * 1000).toISOString().slice(0, 10);
  // 환율: 런던 0시. 2026-07-06(월) 봉은 07-05 23:00 으로, 12-07(월) 봉은 12-07 00:00 으로 찍혀 온다
  check('환율 여름 봉은 월요일, 겨울 봉도 월요일', same(MS.localDays('KRW=X', [u(2026, 7, 5, 23), u(2026, 12, 7)]).map(iso), ['2026-07-06', '2026-12-07']));
  check('시장마다 제 날짜', same(['^GSPC', 'GC=F', '^KS11', '000001.SS', 'BTC-USD', 'DX-Y.NYB'].map((s) => MS.zoneOf(s)), ['America/New_York', 'America/New_York', 'Asia/Seoul', 'Asia/Shanghai', 'UTC', 'America/New_York']));
  check('장중의 마지막 봉(시각이 섞여 와도)과 선물의 조기 마감 봉', same(MS.localDays('GC=F', [u(2026, 11, 25, 5), u(2026, 11, 27, 14, 30), u(2026, 12, 1, 2)]).map(iso), ['2026-11-25', '2026-11-27', '2026-11-30']));
  // 1주 전: 2026-03-08(일)에 미국 서머타임이 시작된다. 03-10(화) 13:30 봉의 7일 전은 03-03(화) 14:30 봉(값 102)이지 03-02(월, 101) 봉이 아니다
  const days = [[3, 2, 14.5, 101], [3, 3, 14.5, 102], [3, 4, 14.5, 103], [3, 5, 14.5, 104], [3, 6, 14.5, 105], [3, 9, 13.5, 106], [3, 10, 13.5, 107]], t = days.map(([m, d, h]) => u(2026, m, d) + h * 3600), c = days.map((x) => x[3]);
  check('서머타임이 시작된 주의 1주 등락', near(calendarReturn(MS.localDays('^GSPC', t), c, { days: 7 }), 107 / 102 - 1));
  // 손계산의 반대쪽: 받은 시각 그대로 초로 자르던 예전 방식은 03-02 봉을 골랐다
  check('예전 방식은 하루 이른 봉을 골랐음(이 검사가 잡으려는 잘못)', c[t.reduce((k, x, i) => (x <= t[6] - 7 * 86400 ? i : k), -1)] === 101);
  // 조기 마감 봉(12-04 가 14:30 으로 찍힘)에서 잰 1주: 12-11 05:00 의 7일 전은 12-04 봉
  const g = [u(2026, 12, 3, 5), u(2026, 12, 4, 14, 30), u(2026, 12, 7, 5), u(2026, 12, 11, 5)];
  check('조기 마감 봉도 그날로 침', near(calendarReturn(MS.localDays('GC=F', g), [10, 20, 30, 40], { days: 7 }), 1));
  // 화면이 쓰는 묶음 계산도 같은 봉을 고른다: 1주 등락, 기준일, 1년 범위에서의 자리와 이보다 낮았던 날(둘은 다른 값)
  const s = MS.priceStats('^GSPC', { t, c }), m = MS.priceStats('GC=F', { t: g, c: [10, 20, 30, 40] }), fx = MS.priceStats('KRW=X', { t: [u(2026, 7, 2, 23), u(2026, 7, 5, 23)], c: [1400, 1386] });
  check('표의 1주 등락: 서머타임이 시작된 주와 조기 마감 봉', near(s.w1, 107 / 102 - 1) && near(m.w1, 1) && iso(s.lastT) === '2026-03-10' && Number.isNaN(s.m1));
  check('환율의 기준일은 런던 날짜, 하루 등락', iso(fx.lastT) === '2026-07-06' && same(fx.t.map(iso), ['2026-07-03', '2026-07-06']) && near(fx.d1, -0.01));
  const v = MS.priceStats('^VIX', { t: [u(2026, 12, 1, 14), u(2026, 12, 2, 14), u(2026, 12, 3, 14), u(2026, 12, 4, 14)], c: [15, 16, 45, 18] });
  check('범위에서의 자리 (18−15)÷30 = 10%, 이보다 낮았던 날 2÷4 = 50%', near(v.pos, 0.1) && v.below === 0.5 && v.lo === 15 && v.hi === 45);
  check('값이 모자라거나 오류면 없음', MS.priceStats('^VIX', { error: '자료 없음' }) === null && MS.priceStats('^VIX', { t: [1], c: [1] }) === null && MS.priceStats('^VIX', undefined) === null);
  // 금리: 2026-03-10 의 30일 앞은 02-08(일) → 02-06 봉, 1년 앞은 2025-03-10 봉. 2025-03-10 은 서머타임(13:20), 02-06 은 겨울 시각(14:20)으로 찍힌다
  const y = MS.levelStats('^TNX', { t: [u(2025, 3, 7, 14, 20), u(2025, 3, 10, 13, 20), u(2026, 2, 6, 14, 20), u(2026, 2, 9, 14, 20), u(2026, 3, 10, 13, 20)], c: [4.1, 4.2, 4.3, 4.4, 4.5] }, (x) => x * 2);
  check('금리의 한 달 전·1년 전과 잣대 바꾸기', y.m1 === 8.6 && y.y1 === 8.4 && y.now === 9 && y.rawNow === 4.5 && iso(y.lastT) === '2026-03-10');
  check('두 금리의 봉 시각이 조금 달라도 같은 날로 짝지어진다(날짜의 0시로 맞춤)', same(MS.levelStats('^IRX', { t: [u(2026, 3, 9, 13, 20), u(2026, 3, 10, 18, 59)], c: [4, 4] }).t, MS.levelStats('^TNX', { t: [u(2026, 3, 9, 13, 20), u(2026, 3, 10, 13, 20)], c: [4, 4] }).t) && y.t.every((x) => x % 86400 === 0));
  check('반올림해서 0 이 된 값에는 + 를 붙이지 않는다', same([[0.004, '0.00'], [0, '0.00'], [0.25, '0.25'], [-0.25, '-0.25'], [NaN, '-']].map(([a, b]) => MS.signed(a, b)), ['0.00', '0.00', '+0.25', '-0.25', '-']));
});

section('나라마다 잣대가 다른 값: 그 나라의 범위에서의 자리', () => {
  // 2016-01 = 10, 달마다 1씩 올라 2017-12 = 33(24달), 그 뒤 2018-01 = 20. 범위 10~33, 마지막 자리 = (20 − 10) ÷ 23 = 43.478…%, 석 달 전(2017-10) 값은 31
  const pts = Array.from({ length: 24 }, (_, i) => [MS.indexMonth(2016 * 12 + i), 10 + i]).concat([['2018-01', 20]]), o = MS.ownRange(pts);
  check('자리·범위·석 달 전보다', near(o.last.pos, 1000 / 23) && o.lo === 10 && o.hi === 33 && o.last.month === '2018-01' && o.change === -11 && at(o.points, '2016-01') === 0 && at(o.points, '2017-12') === 100);
  // 마지막 24달만 보면 2016-01(10)은 빠지고 가장 낮은 값은 2016-02 의 11: (20 − 11) ÷ 22
  const w = MS.ownRange(pts, 24); check('고른 달 수만큼만 본다', w.points.length === 24 && w.lo === 11 && near(w.last.pos, 900 / 22));
  check('자료가 짧거나 값이 모두 같으면 없음', MS.ownRange(pts.slice(0, 23)) === null && MS.ownRange(pts.map((p) => [p[0], 5])) === null && MS.ownRange([]) === null);
  check('석 달 전 값이 없으면 변화도 없음', MS.ownRange(pts.map((p) => (p[0] === '2017-10' ? [p[0], null] : p))).change === null);
  check('두 열의 차이(한쪽이 없는 달은 비움)', same(MS.gap([['2026-01', 5], ['2026-02', 7], ['2026-03', 9]], [['2026-01', 6], ['2026-03', 4]]), [['2026-01', -1], ['2026-02', null], ['2026-03', 5]]));
});

section('선물 만기 곡선', () => {
  const d = (m, dd, y = 2026) => Date.UTC(y, m - 1, dd) / 1000, CL = { root: 'CL', tail: '.NYM', codes: 'FGHJKMNQUVXZ' };
  const months = MS.futuresMonths(CL, d(12, 10)); check('원유: 12월부터 열두 달 뒤까지, 해가 바뀌면 연도도 바뀜', months.length === 13 && months[0].symbol === 'CLZ26.NYM' && months[1].symbol === 'CLF27.NYM' && months[1].month === '2027-01' && months[12].symbol === 'CLZ27.NYM');
  check('거래가 있는 달만', same(MS.futuresMonths({ root: 'ES', tail: '.CME', codes: 'HMUZ' }, d(1, 5)).map((x) => x.symbol), ['ESH26.CME', 'ESM26.CME', 'ESU26.CME', 'ESZ26.CME']) && same(MS.futuresMonths({ root: 'GC', tail: '.CMX', codes: 'GJMQZ' }, d(11, 30, 2029)).map((x) => x.symbol), ['GCZ29.CMX', 'GCG30.CMX', 'GCJ30.CMX', 'GCM30.CMX', 'GCQ30.CMX']));
  // 2026-12-10 에 받은 구리 값 그대로. 12-09 에는 2월물만 마지막 거래가 일러 5.557 로 움푹 들어가 있고, 10월물은 거래가 없어 그날 줄이 없다
  const mk = (symbol, month, ...v) => ({ symbol, month, t: [d(11, 6), d(11, 9), d(12, 8), d(12, 9)].filter((_, i) => v[i] !== null), c: v.filter((x) => x !== null) });
  const hg = [mk('HGZ26', '2026-12', 6.2375, 6.3445, 5.5025, 5.603), mk('HGF27', '2027-01', 6.275, 6.384, 5.526, 5.633), mk('HGG27', '2027-02', 6.3065, 6.416, 5.554, 5.557), mk('HGH27', '2027-03', 6.338, 6.4485, 5.5805, 5.666), mk('HGV27', '2027-10', 6.55, 6.665, 5.774, null)];
  const r = MS.futuresCurve(hg), g = r.rows[2];
  check('가장 새 날은 쓰지 않고 그 앞날로 맞춘다', r.day === d(12, 8) && r.newest === d(12, 9) && r.rows.length === 5 && r.rows.every((x, i) => i === 0 || x.price > r.rows[i - 1].price));
  check('한 달 전은 30일 앞(11-08 일요일)의 앞선 거래일 11-06', r.agoDay === d(11, 6) && g.before === 6.3065 && near(g.vsNear, 5.554 / 5.5025 - 1) && near(g.beforeVsNear, 6.3065 / 6.2375 - 1));
  check('가장 새 날에 값이 없던 만기만 표시', same(r.rows.map((x) => x.quiet), [false, false, false, false, true]));
  // 이미 끝난 만기(마지막 줄이 11-20)는 빠지고, 남은 첫 만기가 기준이 된다
  const gone = { symbol: 'HGX26', month: '2026-11', t: [d(11, 6), d(11, 20)], c: [6.2, 5.9] }, r2 = MS.futuresCurve([gone, ...hg]);
  check('끝난 만기는 빠진다', r2.day === d(12, 8) && r2.rows[0].symbol === 'HGZ26' && r2.rows[0].vsNear === 0);
  // 가장 가까운 만기에 12-08 값이 없으면 넷이 있어도(80%) 그날을 쓰지 않고 11-09 로 물러난다. 거기서 30일 앞은 없다
  const r3 = MS.futuresCurve([mk('HGZ26', '2026-12', 6.2375, 6.3445, null, 5.603), ...hg.slice(1)]); check('가장 가까운 만기의 값이 꼭 있어야 한다', r3.day === d(11, 9) && r3.agoDay === null && r3.rows.every((x) => x.before === null && x.beforeVsNear === null));
  // 마지막 거래일(달력을 보고 손으로 셈). 원유 2026-12: 11-25(수)의 3거래일 전 = 11-20(금), 실제로 받은 CLZ26 의 마지막 봉도 11-20. 2026-08: 7-25 가 토요일이라 7-24(금)의 3거래일 전 = 7-21
  const lt = (rule, m) => new Date(MS.lastTradeDay(rule, m) * 1000).toISOString().slice(0, 10);
  check('마지막 거래일', same([lt('oil', '2026-12'), lt('oil', '2026-08'), lt('gas', '2027-01'), lt('metal', '2026-12'), lt('corn', '2026-12'), lt('corn', '2026-03'), lt('index', '2026-12'), lt('index', '2027-01')], ['2026-11-20', '2026-07-21', '2026-12-29', '2026-12-29', '2026-12-14', '2026-03-13', '2026-12-18', '2027-01-15']) && Number.isNaN(MS.lastTradeDay('', '2026-12')) && Number.isNaN(MS.lastTradeDay('oil', '아님')));
  check('만기 목록에 마지막 거래일이 붙는다', MS.futuresMonths({ ...CL, ends: 'oil' }, d(12, 10))[0].last === d(11, 20));
  // 빠진 만기의 까닭. 원유 2026-11-23: 12월물은 11-20 에 끝났다. 새 값이 없는 것은 '아직 거래가 없어서'가 아니다
  const cl = (symbol, month, last, t, c) => ({ symbol, month, last, t, c }), T3 = [d(11, 19), d(11, 20), d(11, 23)];
  const e1 = [cl('CLZ26', '2026-12', d(11, 20), T3.slice(0, 2), [84, 83.98]), cl('CLF27', '2027-01', d(12, 22), T3, [82, 82.5, 83]), cl('CLG27', '2027-02', d(1, 20, 2027), T3, [81, 81.5, 82])], x1 = MS.futuresCurve(e1, { today: d(11, 23) });
  check('어제 끝난 만기는 가까운 만기로 쓰지 않는다', x1.rows[0].symbol === 'CLF27' && x1.rows[0].vsNear === 0 && x1.day === d(11, 20) && x1.rows.every((x) => !x.quiet) && same([x1.over, x1.lost, x1.blank], [['2026-12'], [], []]));
  check('끝난 다음 날이 토요일이어도 같다(새 봉이 없어도 날짜로 안다)', MS.futuresCurve(e1.map((x) => ({ ...x, t: x.t.slice(0, 2), c: x.c.slice(0, 2) })), { today: d(11, 21) }).rows[0].symbol === 'CLF27');
  // 휴일 때문에 하루 일찍 끝난 만기: 천연가스 2026-12 는 주말만 세면 11-26(추수감사절)이라 실제로는 11-25 에 끝난다
  const e2 = MS.futuresCurve([cl('NGZ26', '2026-12', d(11, 26), [d(11, 24), d(11, 25)], [3, 3.1]), cl('NGF27', '2027-01', d(12, 29), [d(11, 24), d(11, 25), d(11, 26)], [3.2, 3.3, 3.4]), cl('NGG27', '2027-02', d(1, 27, 2027), [d(11, 24), d(11, 25), d(11, 26)], [3.1, 3.2, 3.3])], { today: d(11, 26) });
  check('휴일로 하루 일찍 끝난 만기도 안다', e2.rows[0].symbol === 'NGF27' && same(e2.over, ['2026-12']));
  // 거래 중인 가장 가까운 만기를 못 받았으면 '끝났다'가 아니라 '못 받았다'
  const ng = [{ symbol: 'NGZ26', month: '2026-12', last: d(11, 26) }, { symbol: 'NGF27', month: '2027-01', last: d(12, 29) }, cl('NGG27', '2027-02', d(1, 27, 2027), [d(12, 8), d(12, 9)], [3.1, 3.2]), cl('NGH27', '2027-03', d(2, 24, 2027), [d(12, 8), d(12, 9)], [3, 3.1])], x2 = MS.futuresCurve(ng, { today: d(12, 10) });
  check('못 받은 만기와 끝난 만기를 가른다', same([x2.over, x2.lost, x2.blank], [['2026-12'], ['2027-01'], []]) && x2.rows[0].symbol === 'NGG27');
  check('거래가 남은 만기가 오늘 아직 조용한 것은 끝난 것이 아니다', (() => { const q = MS.futuresCurve([cl('HGZ26', '2026-12', d(12, 29), [d(12, 7), d(12, 8)], [5.5, 5.5]), cl('HGF27', '2027-01', d(1, 27, 2027), [d(12, 7), d(12, 8), d(12, 9)], [5.6, 5.6, 5.6])], { today: d(12, 9) }); return q.rows[0].symbol === 'HGZ26' && q.rows[0].quiet && q.over.length === 0; })());
  // 먼 만기 하나(다섯 가운데 하나)가 비면 그 만기만 빼고 그날을 쓴다
  const r4 = MS.futuresCurve([...hg.slice(0, 4), mk('HGV27', '2027-10', 6.55, 6.665, null, 5.9)]); check('다섯 가운데 넷이면 그날을 쓰고 빈 만기는 뺀다', r4.day === d(12, 8) && r4.rows.length === 4 && same([r4.blank, r4.lost, r4.over], [['2027-10'], [], []]));
  check('만기가 하나뿐이거나 없으면 없음', MS.futuresCurve([hg[0]]) === null && MS.futuresCurve([]) === null);
  check('0 이하의 값(2020년 4월 원유)에서는 비율을 내지 않는다', MS.futuresCurve([mk('A', '2020-05', null, null, -37.63, 10), mk('B', '2020-06', null, null, 20.43, 21)]).rows.every((x) => x.vsNear === null));
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
for (const i of infos) out(`  참고: ${i}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
