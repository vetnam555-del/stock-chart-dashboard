// 차트 보기의 입력 맞춤(지표 매개변수)과 52주 신고가·신저가의 달력 계산을 검사한다. 기대값은 손으로 따진 것이다.
// 실행(stock_dashboard 폴더에서): jsc -m tests/chartinput.mjs
import { fitParam, fitParams, INDICATORS } from '../web/js/views/chartdefs.js';
import { detectEvents, windowExtremeByTime, WEEKS52 } from '../web/js/lib/patterns.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };

section('지표 매개변수 맞춤', () => {
  const n = { key: 'n', label: '기간', def: 20, min: 1, max: 500, step: 1 };
  check('정수가 아닌 기간은 가까운 정수로', fitParam(n, 20.5) === 21 && fitParam(n, 20.4) === 20 && fitParam(n, '14.6') === 15);
  check('범위 밖은 끝값으로', fitParam(n, -3) === 1 && fitParam(n, 0) === 1 && fitParam(n, 1000000) === 500);
  check('숫자가 아니면 기본값', fitParam(n, 'abc') === 20 && fitParam(n, '') === 20 && fitParam(n, NaN) === 20 && fitParam(n, Infinity) === 20);
  const k = { key: 'k', label: '배수', def: 2, min: 0.5, max: 4, step: 0.5 };
  check('0.5 눈금', fitParam(k, 2.3) === 2.5 && fitParam(k, 2.2) === 2 && fitParam(k, 0.1) === 0.5 && fitParam(k, 9) === 4);
  const f = { key: 'f', label: '가속', def: 0.02, min: 0.01, max: 0.2, step: 0.01 };
  check('0.01 눈금(소수 오차 없이)', fitParam(f, 0.037) === 0.04 && fitParam(f, 0.2) === 0.2 && fitParam(f, 0.005) === 0.01);
  const def = { params: [n, k] };
  check('저장값 묶음 맞춤(없는 값은 기본값)', JSON.stringify(fitParams(def, { n: 20.5 })) === '{"n":21,"k":2}' && JSON.stringify(fitParams(def, null)) === '{"n":20,"k":2}');
  // 모든 지표의 기본값은 그대로 통과해야 한다(기본값이 범위·눈금 밖이면 정의가 잘못된 것)
  const bad = [];
  for (const d of INDICATORS) for (const p of d.params) if (fitParam(p, p.def) !== p.def) bad.push(`${d.id}.${p.key}=${p.def}→${fitParam(p, p.def)}`);
  check(`지표 ${INDICATORS.length}가지의 기본값이 모두 범위·눈금 안`, bad.length === 0, bad.join(', '));
});

section('52주를 달력으로', () => {
  const D = 86400;
  // 매일(가상자산처럼 365봉/년) 종가 i
  const t = [], c = [];
  for (let i = 0; i < 400; i++) { t.push(i * D); c.push(i); }
  const hh = windowExtremeByTime(c, t, WEEKS52, true), ll = windowExtremeByTime(c, t, WEEKS52, false);
  check('자료가 52주(364일)가 안 되면 값이 없음', Number.isNaN(hh[363]) && hh[364] === 364);
  check('창은 앞 364일을 빼고 자기까지: 365일째의 최저는 1일째 값', ll[364] === 1 && ll[399] === 36);
  // 주식처럼 주말이 빠진 자료(1년 ≈ 260봉): 252봉 창보다 길다
  const ts = [], cs = [];
  for (let d = 0; ts.length < 600; d++) { if (d % 7 === 5 || d % 7 === 6) continue; ts.push(d * D); cs.push(100); }
  cs[10] = 200;   // 10번째 봉(14일째)에 높은 값
  const h2 = windowExtremeByTime(cs, ts, WEEKS52, true);
  const k1 = ts.findIndex((x) => x > 14 * D + WEEKS52 - 1);   // 14일째가 창에서 빠지는 첫 봉
  check('주중만 있는 자료: 높은 값은 364일 동안 창에 남음', h2[k1 - 1] === 200 && h2[k1] === 100 && k1 - 10 === 260, `${k1}`);
});

section('52주 신고가 사건(가상자산 일봉)', () => {
  const D = 86400, n = 420, t = [], c = [];
  for (let i = 0; i < n; i++) { t.push(i * D); c.push(i < 100 ? 150 : 100 - (i % 3)); }   // 처음 100일은 150, 그 뒤로 98~100
  c[410] = 140;   // 410일째에 140: 앞 364일(46~409일째) 최고는 150(46~99일째)이므로 신고가가 아니다
  const o = c.slice(), h = c.map((x) => x + 1), l = c.map((x) => x - 1), v = c.map(() => 1);
  const evT = detectEvents(o, h, l, c, v, t).filter((e) => e.id === 'high52w').map((e) => e.i);
  const ev252 = detectEvents(o, h, l, c, v).filter((e) => e.id === 'high52w').map((e) => e.i);
  check('달력 52주로는 신고가가 아님', !evT.includes(410), JSON.stringify(evT));
  check('예전처럼 252봉으로 재면 신고가로 잘못 나옴(고친 까닭)', ev252.includes(410), JSON.stringify(ev252));
  c[412] = 151;
  const ev2 = detectEvents(o, h, l, c.map((x) => x), v, t).filter((e) => e.id === 'high52w').map((e) => e.i);
  check('150 을 넘으면 신고가', ev2.includes(412));
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
