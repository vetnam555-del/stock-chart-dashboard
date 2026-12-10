// 캔들 모양 검사: 2차로 더한 모양 40가지, 기존 모양의 세부 이름 15가지, 선택 표시 6가지.
// TA-Lib 회귀 검사 자료(tests/fixtures)에는 캔들 모양(CDL) 함수의 기준값이 없어서, 손으로 만든 봉으로 본다.
//  1) 모양마다 '나와야 하는 봉'에서 나오는지, 그리고 조건 하나를 살짝 어긴 봉에서는 안 나오는지 둘 다 본다.
//     (조건을 하나씩 지운 코드로 이 검사를 돌려, 지운 것을 잡아내는지 따로 확인했다. 잡지 못하는 것은 다른 조건에 이미 들어 있는 조건이다.)
//  2) 위아래 짝이 있는 모양은 봉을 뒤집어(값 → 200 - 값) 짝 모양에도 같은 검사를 한다.
//  3) 처음부터 있던 25가지는 무작위 봉에서 나온 횟수와 순서 요약값을 적어 두고, 뜻하지 않게 바뀌지 않았는지 본다.
//     여러 봉으로 된 것 가운데 여덟 가지는 이 파일에서 따로 쓴 규칙으로도 찾아 자리까지 견준다.
//  4) 뒤쪽 봉을 잘라 내도 앞쪽 결과가 바뀌지 않는지(미래 봉을 보지 않는지) 본다.
// 실행: jsc -m tests/patterns.mjs
import { CANDLE_PATTERNS, CANDLE_VARIANTS, CANDLE_TRAITS, candlePatterns } from '../web/js/lib/patterns.js';

let pass = 0, fail = 0;
const failed = [];
function check(name, cond, detail = '') {
  if (cond) pass++;
  else { fail++; failed.push(name + (detail ? '  →  ' + detail : '')); }
}
function section(t) { print('· ' + t); }

// ---- 만든 봉 ----
// 바탕 20봉. 내림: 시가 120-k, 종가 = 시가 - 1, 위아래 꼬리 0.25(마지막 봉 시가 101, 종가 100).
//            오름: 시가 80+k, 종가 = 시가 + 1, 위아래 꼬리 0.25(마지막 봉 시가 99, 종가 100).
// 바탕에서는 몸통 1, 범위 1.5, ATR 1.5 → '거의 같다'의 허용 폭은 0.15 안팎(뒤에 붙인 봉에 따라 0.2 까지).
// 그래서 '같다'는 0 ~ 0.05 차이로, '다르다'는 0.5 넘는 차이로 만든다. 긴 몸통은 2.5 넘게, 작은 몸통은 0.5 아래로 만든다.
function base(trend) {
  const rows = [];
  for (let k = 0; k < 20; k++) rows.push(trend === 'down' ? [120 - k, 120.25 - k, 118.75 - k, 119 - k] : [80 + k, 81.25 + k, 79.75 + k, 81 + k]);
  return rows;
}
// 바탕 뒤에 bars([시가, 고가, 저가, 종가] 들)를 붙여 돌리고, 마지막 봉에 나온 것만 돌려준다.
function run(trend, bars, opts) {
  const rows = base(trend).concat(bars);
  for (const [o, h, l, c] of rows) if (!(h >= Math.max(o, c) && l <= Math.min(o, c))) throw new Error('고가·저가가 맞지 않는 봉: ' + JSON.stringify([o, h, l, c]));
  const o = rows.map((r) => r[0]), h = rows.map((r) => r[1]), l = rows.map((r) => r[2]), c = rows.map((r) => r[3]);
  return candlePatterns(o, h, l, c, opts).filter((e) => e.i === rows.length - 1);
}
// 목록의 방향. 잠자리·비석 도지만 앞선 추세로 정해진다
const dirOf = (id, trend) => (id === 'dragonfly' || id === 'gravestone' ? (trend === 'down' ? 1 : -1) : CANDLE_PATTERNS[id].dir);
const show = (es) => es.map((e) => e.id + (e.variant ? '(' + e.variant + ')' : '')).join(', ') || '없음';

// 위아래 짝. 값을 200 - 값으로 뒤집으면 고가와 저가, 양봉과 음봉, 내림 바탕과 오름 바탕이 서로 바뀐다(바탕의 마지막 종가는 둘 다 100).
const TWIN = {};
for (const [a, z] of [['closingMarubozuBull', 'closingMarubozuBear'], ['beltHoldBull', 'beltHoldBear'], ['dojiStarBull', 'dojiStarBear'], ['counterattackBull', 'counterattackBear'],
  ['separatingLinesBull', 'separatingLinesBear'], ['triStarBull', 'triStarBear'], ['tasukiGapUp', 'tasukiGapDown'], ['gapThreeMethodsUp', 'gapThreeMethodsDown'], ['threeLineStrikeBull', 'threeLineStrikeBear'],
  ['risingThreeMethods', 'fallingThreeMethods'], ['breakawayBull', 'breakawayBear'], ['hikkakeBull', 'hikkakeBear'],
  ['haramiCrossBull', 'haramiCrossBear'], ['morningDojiStar', 'eveningDojiStar'], ['abandonedBabyBull', 'abandonedBabyBear'], ['kickingBull', 'kickingBear'], ['hikkakeModBull', 'hikkakeModBear'],
  ['longLeggedDoji', 'longLeggedDoji'], ['rickshawMan', 'rickshawMan'], ['spinningTop', 'spinningTop'], ['highWave', 'highWave'], ['longLineBull', 'longLineBear'], ['shortLineBull', 'shortLineBear'],
  // 처음부터 있던 모양(세부 이름이 붙는 자리, '대신 나와야 하는 모양'에 쓴다)
  ['doji', 'doji'], ['dragonfly', 'gravestone'], ['hammer', 'shootingStar'], ['hangingMan', 'invertedHammer'], ['marubozuBull', 'marubozuBear'], ['engulfingBull', 'engulfingBear'], ['haramiBull', 'haramiBear'],
  ['piercing', 'darkCloud'], ['morningStar', 'eveningStar'], ['threeSoldiers', 'threeCrows'], ['tweezerBottom', 'tweezerTop'], ['threeInsideUp', 'threeInsideDown'], ['threeOutsideUp', 'threeOutsideDown']]) { TWIN[a] = z; TWIN[z] = a; }
const flipBars = (bars) => bars.map(([o, h, l, c]) => [200 - o, 200 - l, 200 - h, 200 - c]);
const flipTrend = (t) => (t === 'down' ? 'up' : 'down');
const FLIPPED = ' (위아래 뒤집은 봉)';

const fired = new Set(), refused = new Set();   // 나오는 예와 안 나오는 예를 둘 다 본 것
const positives = [];                            // 나오는 예 모음: 뒤에서 추세를 뒤집어 다시 돌린다

// 모양 id 가 마지막 봉에 나와야 한다
function yes(label, trend, bars, id, twin = true) {
  const es = run(trend, bars), e = es.find((x) => x.id === id);
  fired.add(id);
  positives.push({ label, trend, bars, id });
  check(`${label}: 나옴`, !!e && e.dir === CANDLE_PATTERNS[id].dir && (e.variant || e.name === CANDLE_PATTERNS[id].name), '마지막 봉에 나온 것: ' + show(es));
  if (twin && TWIN[id]) yes(label + FLIPPED, flipTrend(trend), flipBars(bars), TWIN[id], false);
}
// 모양 id 가 마지막 봉에 나오면 안 된다. instead 를 주면 그 모양은 나와야 한다(바로 옆 모양과 갈리는지 보려는 것)
function no(label, trend, bars, id, instead = null, twin = true) {
  const es = run(trend, bars);
  refused.add(id);
  check(`${label}: 안 나옴`, !es.some((x) => x.id === id), '마지막 봉에 나온 것: ' + show(es));
  if (instead) check(`${label}: 대신 ${instead}`, es.some((x) => x.id === instead), '마지막 봉에 나온 것: ' + show(es));
  if (twin && TWIN[id]) no(label + FLIPPED, flipTrend(trend), flipBars(bars), TWIN[id], instead ? TWIN[instead] || null : null, false);
}
// 기존 모양 host 가 세부 이름 variant 로 나와야 한다
function yesVar(label, trend, bars, host, variant, twin = true) {
  const es = run(trend, bars), e = es.find((x) => x.id === host);
  fired.add(variant);
  check(`${label}: 세부 이름으로 나옴`, !!e && e.variant === variant && e.name === CANDLE_VARIANTS[variant].name && e.dir === dirOf(host, trend), '마지막 봉에 나온 것: ' + show(es));
  if (twin && TWIN[variant] && TWIN[host]) yesVar(label + FLIPPED, flipTrend(trend), flipBars(bars), TWIN[host], TWIN[variant], false);
}
// 세부 이름 variant 가 붙으면 안 된다. host 를 주면 그 모양 자체는 나와야 한다
function noVar(label, trend, bars, variant, host = null, twin = true) {
  const es = run(trend, bars);
  refused.add(variant);
  check(`${label}: 세부 이름 안 붙음`, !es.some((x) => x.variant === variant), '마지막 봉에 나온 것: ' + show(es));
  if (host) check(`${label}: ${host} 는 나옴`, es.some((x) => x.id === host), '마지막 봉에 나온 것: ' + show(es));
  if (twin && TWIN[variant]) noVar(label + FLIPPED, flipTrend(trend), flipBars(bars), TWIN[variant], host ? TWIN[host] || null : null, false);
}
// 선택 표시: { traits: true } 로 부를 때만 나와야 한다
function yesTrait(label, trend, bars, id, twin = true) {
  const on = run(trend, bars, { traits: true }), off = run(trend, bars), e = on.find((x) => x.id === id);
  fired.add(id);
  check(`${label}: 켜면 나옴`, !!e && e.trait === true && e.dir === 0 && e.name === CANDLE_TRAITS[id].name, '마지막 봉에 나온 것: ' + show(on));
  check(`${label}: 끄면 안 나옴`, !off.some((x) => x.id === id || x.trait), '마지막 봉에 나온 것: ' + show(off));
  if (twin && TWIN[id]) yesTrait(label + FLIPPED, flipTrend(trend), flipBars(bars), TWIN[id], false);
}
function noTrait(label, trend, bars, id, instead = null, twin = true) {
  const on = run(trend, bars, { traits: true });
  refused.add(id);
  check(`${label}: 안 나옴`, !on.some((x) => x.id === id), '마지막 봉에 나온 것: ' + show(on));
  if (instead) check(`${label}: 대신 ${instead}`, on.some((x) => x.id === instead), '마지막 봉에 나온 것: ' + show(on));
  if (twin && TWIN[id]) noTrait(label + FLIPPED, flipTrend(trend), flipBars(bars), TWIN[id], instead ? TWIN[instead] || null : null, false);
}

const OLD_IDS = ['doji', 'dragonfly', 'gravestone', 'hammer', 'hangingMan', 'invertedHammer', 'shootingStar', 'marubozuBull', 'marubozuBear', 'engulfingBull', 'engulfingBear', 'haramiBull', 'haramiBear',
  'piercing', 'darkCloud', 'morningStar', 'eveningStar', 'threeSoldiers', 'threeCrows', 'tweezerTop', 'tweezerBottom', 'threeInsideUp', 'threeInsideDown', 'threeOutsideUp', 'threeOutsideDown'];
const NEW_IDS = Object.keys(CANDLE_PATTERNS).filter((k) => !OLD_IDS.includes(k));

// 자주 쓰는 봉
const LONG_BLACK = [100, 100.25, 95.75, 96];   // 내림 바탕 뒤의 긴 음봉(몸통 4)
const LONG_WHITE = [100, 104.25, 99.75, 104];  // 오름 바탕 뒤의 긴 양봉(몸통 4)

// ============================================================
section('목록');
{
  check('목록은 65가지(처음 25 + 더한 40)', Object.keys(CANDLE_PATTERNS).length === 65 && NEW_IDS.length === 40);
  check('처음 25가지 id 가 모두 남아 있음', OLD_IDS.every((k) => CANDLE_PATTERNS[k]));
  check('세부 이름 15가지', Object.keys(CANDLE_VARIANTS).length === 15);
  check('선택 표시 6가지', Object.keys(CANDLE_TRAITS).length === 6);
  check('목록 항목마다 이름·방향·설명', Object.values(CANDLE_PATTERNS).every((d) => typeof d.name === 'string' && d.name && [-1, 0, 1].includes(d.dir) && typeof d.desc === 'string' && d.desc));
  check('더한 모양의 설명은 영어 이름으로 끝남', NEW_IDS.every((k) => /\([A-Z][A-Za-z\- ]+\)$/.test(CANDLE_PATTERNS[k].desc)), NEW_IDS.filter((k) => !/\([A-Z][A-Za-z\- ]+\)$/.test(CANDLE_PATTERNS[k].desc)).join(', '));
  check('세부 이름·선택 표시의 설명도 영어 이름으로 끝남', [...Object.values(CANDLE_VARIANTS), ...Object.values(CANDLE_TRAITS)].every((d) => d.name && /\([A-Z][A-Za-z\- ]+\)$/.test(d.desc)));
  const names = [...Object.values(CANDLE_PATTERNS), ...Object.values(CANDLE_VARIANTS), ...Object.values(CANDLE_TRAITS)].map((d) => d.name);
  check('이름이 서로 겹치지 않음', new Set(names).size === names.length, names.filter((x, i) => names.indexOf(x) !== i).join(', '));
  const keys = [...Object.keys(CANDLE_PATTERNS), ...Object.keys(CANDLE_VARIANTS), ...Object.keys(CANDLE_TRAITS)];
  check('id 가 세 목록 사이에서 겹치지 않음', new Set(keys).size === keys.length);
  check('세부 이름이 붙는 모양(of)은 모두 목록에 있음', Object.values(CANDLE_VARIANTS).every((v) => Array.isArray(v.of) && v.of.length && v.of.every((k) => CANDLE_PATTERNS[k])));
  check('방향을 매기지 않은 새 모양은 삼선 반격 둘뿐', NEW_IDS.filter((k) => CANDLE_PATTERNS[k].dir === 0).sort().join() === 'threeLineStrikeBear,threeLineStrikeBull');
  check('짝 모양은 방향이 반대', Object.keys(TWIN).filter((k) => CANDLE_PATTERNS[k]).every((k) => CANDLE_PATTERNS[k].dir === -CANDLE_PATTERNS[TWIN[k]].dir || (CANDLE_PATTERNS[k].dir === 0 && CANDLE_PATTERNS[TWIN[k]].dir === 0)));
}

// ============================================================
section('봉 하나: 종가 장대, 샅바형');
{
  // 종가 장대 양봉: 긴 양봉이 고가에서 마감(위꼬리 0), 아래꼬리는 있음. 몸통 4 / 범위 4.5
  yes('종가 장대 양봉', 'down', [[100, 104, 99.5, 104]], 'closingMarubozuBull');
  no('종가 장대 양봉 — 위꼬리 0.5 가 생김', 'down', [[100, 104.5, 99.5, 104]], 'closingMarubozuBull');
  no('종가 장대 양봉 — 몸통이 길지 않음(1)', 'down', [[100, 101, 99.9, 101]], 'closingMarubozuBull');
  no('종가 장대 양봉 — 몸통이 범위의 절반(아래꼬리 3)', 'down', [[100, 103, 97, 103]], 'closingMarubozuBull');
  no('종가 장대 양봉 — 꼬리가 아예 없으면 장대 양봉', 'down', [[100, 104, 100, 104]], 'closingMarubozuBull', 'marubozuBull');
  no('종가 장대 양봉 — 양쪽 꼬리가 모두 범위의 4%', 'down', [[100, 104.32, 99.82, 104.14]], 'closingMarubozuBull');
  yes('종가 장대 음봉', 'up', [[100, 100.5, 96, 96]], 'closingMarubozuBear');
  no('종가 장대 음봉 — 아래꼬리 0.5 가 생김', 'up', [[100, 100.5, 95.5, 96]], 'closingMarubozuBear');
  // 상승 샅바형: 하락 뒤 저가에서 출발(아래꼬리 0)한 긴 양봉, 위꼬리는 조금 있음
  yes('상승 샅바형', 'down', [[99, 103.5, 99, 103]], 'beltHoldBull');
  no('상승 샅바형 — 같은 봉이 상승 뒤에 나옴', 'up', [[99, 103.5, 99, 103]], 'beltHoldBull');
  no('상승 샅바형 — 저가가 시가보다 0.5 낮음', 'down', [[99, 103.5, 98.5, 103]], 'beltHoldBull');
  no('상승 샅바형 — 몸통이 범위의 절반(위꼬리 3)', 'down', [[99, 105, 99, 102]], 'beltHoldBull');
  no('상승 샅바형 — 몸통이 길지 않음(1)', 'down', [[99, 100.1, 99, 100]], 'beltHoldBull');
  no('상승 샅바형 — 양쪽 꼬리가 모두 범위의 4%', 'down', [[100, 104.32, 99.82, 104.14]], 'beltHoldBull');
  {
    const es = run('down', [[100, 104.32, 99.82, 104.14]]);
    check('양쪽 꼬리가 4% 인 긴 봉(몸통 92%)은 장대 봉도 아님', !es.some((x) => x.id === 'marubozuBull'), show(es));
  }
  yes('하락 샅바형', 'up', [[101, 101, 96.5, 97]], 'beltHoldBear');
  no('하락 샅바형 — 같은 봉이 하락 뒤에 나옴', 'down', [[101, 101, 96.5, 97]], 'beltHoldBear');
  no('하락 샅바형 — 고가가 시가보다 0.5 높음', 'up', [[101, 101.5, 96.5, 97]], 'beltHoldBear');
}

// ============================================================
section('봉 둘: 도지 별형, 같은 종가 바닥형, 반격형, 걸침·진입·공격형, 갈림길형');
{
  // 상승 도지 별형: 하락 중 긴 음봉(종가 96) 아래로 몸통이 떨어진 도지
  yes('상승 도지 별형', 'down', [LONG_BLACK, [95, 95.5, 94.5, 95.05]], 'dojiStarBull');
  no('상승 도지 별형 — 도지가 음봉 몸통 안에 있음', 'down', [LONG_BLACK, [96.5, 97, 96, 96.55]], 'dojiStarBull', 'haramiBull');
  no('상승 도지 별형 — 도지가 아니라 작은 음봉', 'down', [LONG_BLACK, [95.4, 95.6, 94.6, 94.8]], 'dojiStarBull');
  no('상승 도지 별형 — 앞 음봉이 길지 않음(몸통 1)', 'down', [[100, 100.25, 98.75, 99], [98, 98.5, 97.5, 98.05]], 'dojiStarBull');
  no('상승 도지 별형 — 앞 봉이 긴 양봉', 'down', [[96, 100.25, 95.75, 100], [95, 95.5, 94.5, 95.05]], 'dojiStarBull');
  no('상승 도지 별형 — 상승 뒤(추세가 반대)', 'up', [[104, 104.25, 99.75, 100], [99, 99.5, 98.5, 99.05]], 'dojiStarBull');
  yes('상승 도지 별형 — 비석 도지여도 됨(내린 뒤라 둘 다 상승 쪽)', 'down', [LONG_BLACK, [95, 96, 95, 95.02]], 'dojiStarBull');
  no('상승 도지 별형 — 갭이 0.02 뿐(허용 폭 안)', 'down', [LONG_BLACK, [95.98, 96.5, 95.3, 95.93]], 'dojiStarBull');
  yes('하락 도지 별형', 'up', [LONG_WHITE, [105, 105.5, 104.5, 104.95]], 'dojiStarBear');
  no('하락 도지 별형 — 도지가 양봉 몸통 안에 있음', 'up', [LONG_WHITE, [103.5, 104, 103, 103.45]], 'dojiStarBear', 'haramiBear');
  yes('하락 도지 별형 — 잠자리 도지여도 됨(오른 뒤라 둘 다 하락 쪽)', 'up', [LONG_WHITE, [105, 105, 104, 104.98]], 'dojiStarBear');

  // 같은 종가 바닥형: 긴 음봉(종가 96) 뒤, 더 낮게 출발한 음봉이 같은 96 에 마감
  yes('같은 종가 바닥형', 'down', [LONG_BLACK, [98, 98.25, 95.9, 96]], 'matchingLow');
  no('같은 종가 바닥형 — 종가가 0.6 더 낮음', 'down', [LONG_BLACK, [98, 98.25, 95.2, 95.4]], 'matchingLow');
  no('같은 종가 바닥형 — 종가가 0.4 높으면 잉태형(집비둘기)', 'down', [LONG_BLACK, [98, 98.25, 96.2, 96.4]], 'matchingLow', 'haramiBull');
  no('같은 종가 바닥형 — 둘째 봉이 양봉', 'down', [LONG_BLACK, [95, 96.1, 94.9, 96]], 'matchingLow');
  no('같은 종가 바닥형 — 둘째 봉이 도지(몸통 0.3, 범위 6.5)', 'down', [LONG_BLACK, [96.3, 99.5, 93.0, 96.0]], 'matchingLow');
  no('같은 종가 바닥형 — 둘째 봉이 앞 종가에서 그대로 출발한 작은 음봉(갭 없는 시장의 꼴)', 'down', [LONG_BLACK, [96.1, 96.3, 95.9, 96.0]], 'matchingLow');
  no('같은 종가 바닥형 — 둘째 봉이 첫 봉보다 높게 출발', 'down', [LONG_BLACK, [101, 101.2, 95.9, 96]], 'matchingLow');
  no('같은 종가 바닥형 — 첫 음봉이 길지 않음(몸통 1)', 'down', [[100, 100.25, 98.75, 99], [99.6, 99.8, 98.9, 99]], 'matchingLow');

  // 상승 반격형: 긴 음봉(종가 96) 뒤 92 에서 출발한 긴 양봉이 96 까지 되돌림
  yes('상승 반격형', 'down', [LONG_BLACK, [92, 96.2, 91.8, 96]], 'counterattackBull');
  no('상승 반격형 — 종가가 0.8 못 미침', 'down', [LONG_BLACK, [92, 95.4, 91.8, 95.2]], 'counterattackBull');
  no('상승 반격형 — 둘째 봉 몸통이 짧음(1)', 'down', [LONG_BLACK, [95, 96.2, 94.8, 96]], 'counterattackBull');
  no('상승 반격형 — 꼬리가 몸통의 열 배인 도지', 'down', [LONG_BLACK, [93, 110, 78, 96]], 'counterattackBull');
  no('상승 반격형 — 첫 음봉이 길지 않음(몸통 1)', 'down', [[100, 100.25, 98.75, 99], [96, 99.2, 95.8, 99]], 'counterattackBull');
  yes('하락 반격형', 'up', [LONG_WHITE, [108, 108.2, 103.8, 104]], 'counterattackBear');
  no('하락 반격형 — 종가가 0.8 위에서 멈춤', 'up', [LONG_WHITE, [108, 108.2, 104.6, 104.8]], 'counterattackBear');

  // 걸침·진입·공격형: 긴 음봉(저가 95.5, 종가 96) 뒤 저가 아래에서 출발한 양봉이 어디서 마감하는가
  const BLACK = [100, 100.25, 95.5, 96];
  yes('걸침형(음봉의 저가 95.5 에서 마감)', 'down', [BLACK, [94.5, 95.6, 94.3, 95.5]], 'onNeck');
  no('걸침형 — 저가에 0.6 못 미침', 'down', [BLACK, [94, 95.0, 93.8, 94.9]], 'onNeck');
  no('걸침형 — 시가가 저가보다 0.05 만 낮음(뚜렷한 갭이 아님)', 'down', [BLACK, [95.45, 95.6, 95.3, 95.5]], 'onNeck');
  no('걸침형 — 도지면 별형으로 읽음', 'down', [BLACK, [95.1, 97.5, 93.5, 95.4]], 'onNeck', 'dojiStarBull');
  no('걸침형 — 앞 음봉이 길지 않음(몸통 1)', 'down', [[100, 100.25, 98.5, 99], [97.5, 98.6, 97.3, 98.5]], 'onNeck');
  yes('진입형(음봉 종가를 0.2 넘겨 마감)', 'down', [BLACK, [95.0, 96.3, 94.8, 96.2]], 'inNeck');
  no('진입형 — 몸통의 25% 까지 들어가면 공격형', 'down', [BLACK, [95.0, 97.1, 94.8, 97.0]], 'inNeck', 'thrusting');
  no('진입형 — 음봉 종가에 1.1 못 미침', 'down', [BLACK, [94, 95.0, 93.8, 94.9]], 'inNeck');
  no('진입형 — 시가가 음봉의 저가 위(갭 없음)', 'down', [BLACK, [95.8, 96.3, 95.7, 96.2]], 'inNeck');
  yes('공격형(몸통의 25% 까지 들어감, 절반 98 아래)', 'down', [BLACK, [95.0, 97.1, 94.8, 97.0]], 'thrusting');
  no('공격형 — 절반(98)을 넘기면 관통형', 'down', [BLACK, [95.0, 98.6, 94.8, 98.5]], 'thrusting', 'piercing');
  no('공격형 — 시가가 음봉의 저가 위(갭 없음)', 'down', [BLACK, [95.8, 97.1, 95.7, 97.0]], 'thrusting');
  no('공격형 — 음봉 종가에도 못 미침', 'down', [BLACK, [94, 95.0, 93.8, 94.9]], 'thrusting');
  no('걸침·진입·공격형 — 상승 뒤에는 안 나옴', 'up', [[104, 104.25, 99.5, 100], [99, 100.1, 98.8, 100]], 'inNeck');

  // 상승 갈림길형: 상승 중 음봉(시가 101) 뒤 같은 101 에서 출발한 긴 양봉
  yes('상승 갈림길형', 'up', [[101, 101.25, 99.5, 99.75], [101, 104.2, 100.9, 104]], 'separatingLinesBull');
  no('상승 갈림길형 — 시가가 0.6 다름', 'up', [[101, 101.25, 99.5, 99.75], [101.6, 104.8, 101.5, 104.6]], 'separatingLinesBull');
  no('상승 갈림길형 — 둘째 양봉이 짧음(몸통 0.8)', 'up', [[101, 101.25, 99.5, 99.75], [101, 101.9, 100.9, 101.8]], 'separatingLinesBull');
  no('상승 갈림길형 — 첫 봉이 양봉', 'up', [[101, 102.5, 100.9, 102.25], [101, 104.2, 100.9, 104]], 'separatingLinesBull');
  no('상승 갈림길형 — 둘째 봉이 음봉', 'up', [[101, 101.25, 99.5, 99.75], [101, 101.1, 97.8, 98]], 'separatingLinesBull');
  no('상승 갈림길형 — 첫 봉의 몸통이 거의 없어 시가와 종가가 붙어 있음(갭 없는 시장의 꼴)', 'up', [[100.1, 100.6, 99.4, 100.0], [100.1, 103.3, 100.0, 103.1]], 'separatingLinesBull');
  yes('하락 갈림길형', 'down', [[99, 100.5, 98.75, 100.25], [99, 99.1, 95.8, 96]], 'separatingLinesBear');
  no('하락 갈림길형 — 시가가 0.6 다름', 'down', [[99, 100.5, 98.75, 100.25], [98.4, 98.5, 95.2, 95.4]], 'separatingLinesBear');
}

// ============================================================
section('봉 셋: 세 별형, 까마귀형, 타스키 갭, 갭 삼법형, 나란히형, 샌드위치형');
{
  // 상승 세 별형: 도지 셋, 가운데가 아래로 떨어짐
  const T1 = [99, 99.5, 98.5, 99.05], T2 = [97, 97.5, 96.5, 97.05], T3 = [98.5, 99, 98, 98.55];
  yes('상승 세 별형', 'down', [T1, T2, T3], 'triStarBull');
  no('상승 세 별형 — 가운데 도지가 떨어져 있지 않음', 'down', [T1, [99.2, 99.7, 98.7, 99.25], T3], 'triStarBull');
  no('상승 세 별형 — 가운데 도지가 셋째 도지와 겹침', 'down', [T1, T2, [97.02, 97.5, 96.5, 97.07]], 'triStarBull');
  no('상승 세 별형 — 첫 봉이 도지가 아님', 'down', [[99.3, 99.5, 98.5, 98.9], T2, T3], 'triStarBull');
  no('상승 세 별형 — 가운데가 도지가 아님', 'down', [T1, [97.3, 97.5, 96.5, 96.9], T3], 'triStarBull');
  no('상승 세 별형 — 가운데 봉이 고가 = 저가(값이 한 점)', 'down', [T1, [97, 97, 97, 97], T3], 'triStarBull');
  no('상승 세 별형 — 셋째가 도지가 아님', 'down', [T1, T2, [98.5, 99.3, 98, 99.2]], 'triStarBull');
  yes('상승 세 별형 — 셋째가 비석 도지여도 됨', 'down', [T1, T2, [98.5, 99.5, 98.5, 98.52]], 'triStarBull');
  yes('하락 세 별형', 'up', [[101, 101.5, 100.5, 100.95], [103, 103.5, 102.5, 102.95], [101.5, 102, 101, 101.45]], 'triStarBear');
  no('하락 세 별형 — 가운데 도지가 떨어져 있지 않음', 'up', [[101, 101.5, 100.5, 100.95], [100.8, 101.3, 100.3, 100.75], [101.5, 102, 101, 101.45]], 'triStarBear');

  // 까마귀형: 긴 양봉(100→104), 갭 상승한 음봉(106→105), 그 몸통 안에서 출발해 양봉 몸통 안(102)에 마감한 음봉
  const C2 = [106, 106.2, 104.8, 105];
  yes('까마귀형', 'up', [LONG_WHITE, C2, [105.5, 105.6, 101.8, 102]], 'twoCrows');
  no('까마귀형 — 셋째 봉이 양봉 종가 위(104.5)에 마감', 'up', [LONG_WHITE, C2, [105.5, 105.6, 104.3, 104.5]], 'twoCrows');
  no('까마귀형 — 셋째 봉이 첫 양봉의 시가 아래(99.5)까지 내려감', 'up', [LONG_WHITE, C2, [105.5, 105.6, 99.3, 99.5]], 'twoCrows');
  no('까마귀형 — 셋째 봉이 둘째 시가 위(106.5)에서 출발', 'up', [LONG_WHITE, C2, [106.5, 106.6, 101.8, 102]], 'twoCrows');
  no('까마귀형 — 셋째 봉이 둘째 종가 아래(104.6)에서 출발', 'up', [LONG_WHITE, C2, [104.6, 104.7, 101.8, 102]], 'twoCrows');
  no('까마귀형 — 둘째 음봉이 갭 없이 양봉 몸통 안에 마감', 'up', [LONG_WHITE, [105, 105.2, 103.3, 103.5], [104.5, 104.6, 101.8, 102]], 'twoCrows');
  no('까마귀형 — 첫 양봉이 길지 않음(몸통 1)', 'up', [[100, 101.25, 99.75, 101], [102.5, 102.7, 101.8, 102], [102.3, 102.4, 100.3, 100.5]], 'twoCrows');
  no('까마귀형 — 가운데가 작은 별이고 절반 아래로 마감하면 석별형', 'up', [LONG_WHITE, [106, 106.2, 105.4, 105.6], [105.9, 106, 100.8, 101]], 'twoCrows', 'eveningStar');
  // 상승 갭 까마귀형: 둘째 음봉(105.5→105)을 셋째 음봉(106→104.5)이 감싸되 양봉 종가(104) 위에 남음
  const U2 = [105.5, 105.7, 104.8, 105];
  yes('상승 갭 까마귀형', 'up', [LONG_WHITE, U2, [106, 106.2, 104.3, 104.5]], 'upsideGapTwoCrows');
  no('상승 갭 까마귀형 — 셋째 봉이 갭을 메움(103.5)', 'up', [LONG_WHITE, U2, [106, 106.2, 103.3, 103.5]], 'upsideGapTwoCrows');
  no('상승 갭 까마귀형 — 셋째 봉이 둘째 시가 아래에서 출발', 'up', [LONG_WHITE, U2, [105.4, 105.5, 104.3, 104.5]], 'upsideGapTwoCrows');
  no('상승 갭 까마귀형 — 셋째 봉이 둘째 종가 위(105.3)에 마감', 'up', [LONG_WHITE, U2, [106.5, 106.7, 105.2, 105.3]], 'upsideGapTwoCrows');
  no('상승 갭 까마귀형 — 첫 양봉이 길지 않음(몸통 1)', 'up', [[100, 101.25, 99.75, 101], [102.5, 102.7, 101.8, 102], [102.8, 102.9, 101.3, 101.5]], 'upsideGapTwoCrows');
  no('상승 갭 까마귀형 — 첫 봉이 긴 음봉', 'up', [[104, 104.25, 99.75, 100], [102, 102.2, 100.8, 101], [102.5, 102.6, 100.3, 100.5]], 'upsideGapTwoCrows');
  no('상승 갭 까마귀형 — 둘째 봉이 양봉', 'up', [LONG_WHITE, [105, 106.2, 104.8, 106], [105.8, 105.9, 104.3, 104.5]], 'upsideGapTwoCrows');

  // 상승 타스키 갭: 양봉(고가 102.25), 갭 상승한 양봉(103.5→105.5, 저가 103.25), 그 몸통 안에서 출발해 갭 안(102.8)에 마감한 음봉
  const UP1 = [100, 102.25, 99.75, 102], UP2 = [103.5, 105.75, 103.25, 105.5];
  yes('상승 타스키 갭', 'up', [UP1, UP2, [104.5, 104.7, 102.6, 102.8]], 'tasukiGapUp');
  no('상승 타스키 갭 — 첫 봉 몸통까지 내려오면 갭 삼법형', 'up', [UP1, UP2, [104.5, 104.7, 101.3, 101.5]], 'tasukiGapUp', 'gapThreeMethodsUp');
  no('상승 타스키 갭 — 첫 봉의 위꼬리(102.1)까지 내려옴', 'up', [UP1, UP2, [104.5, 104.7, 102.0, 102.1]], 'tasukiGapUp');
  no('상승 타스키 갭 — 둘째 몸통 안(104)에서 멈춤, 갭에 못 들어감', 'up', [UP1, UP2, [104.5, 104.7, 103.9, 104]], 'tasukiGapUp');
  no('상승 타스키 갭 — 셋째 봉이 둘째 종가 위(106)에서 출발', 'up', [UP1, UP2, [106, 106.2, 102.6, 102.8]], 'tasukiGapUp');
  no('상승 타스키 갭 — 셋째 봉이 둘째 시가 아래(103.4)에서 출발', 'up', [UP1, UP2, [103.4, 103.5, 102.6, 102.8]], 'tasukiGapUp');
  no('상승 타스키 갭 — 둘째 봉이 갭을 두지 않음', 'up', [UP1, [102.1, 104.35, 101.85, 104.1], [103.5, 103.7, 101.9, 102.05]], 'tasukiGapUp');
  no('상승 타스키 갭 — 첫 봉이 음봉', 'up', [[102, 102.25, 99.75, 100], UP2, [104.5, 104.7, 102.6, 102.8]], 'tasukiGapUp');
  yes('상승 갭 삼법형', 'up', [UP1, UP2, [104.5, 104.7, 101.3, 101.5]], 'gapThreeMethodsUp');
  no('상승 갭 삼법형 — 첫 봉의 위꼬리까지만 내려옴', 'up', [UP1, UP2, [104.5, 104.7, 102.0, 102.1]], 'gapThreeMethodsUp');
  no('상승 갭 삼법형 — 첫 봉의 시가 아래(99.5)까지 내려감', 'up', [UP1, UP2, [104.5, 104.7, 99.3, 99.5]], 'gapThreeMethodsUp');
  no('상승 갭 삼법형 — 둘째 봉이 갭을 두지 않음', 'up', [UP1, [102.1, 104.35, 101.85, 104.1], [103.5, 103.7, 101.3, 101.5]], 'gapThreeMethodsUp');
  no('상승 갭 삼법형 — 첫 봉이 음봉', 'up', [[102, 102.25, 99.75, 100], UP2, [104.5, 104.7, 100.8, 101]], 'gapThreeMethodsUp');
  // 하락 타스키 갭: 음봉(저가 97.75), 갭 하락한 음봉(96.5→94.5, 고가 96.75), 그 몸통 안에서 출발해 갭 안(97.2)에 마감한 양봉
  const DN1 = [100, 100.25, 97.75, 98], DN2 = [96.5, 96.75, 94.25, 94.5];
  yes('하락 타스키 갭', 'down', [DN1, DN2, [95.5, 97.4, 95.3, 97.2]], 'tasukiGapDown');
  no('하락 타스키 갭 — 첫 봉 몸통까지 올라가면 갭 삼법형', 'down', [DN1, DN2, [95.5, 98.7, 95.3, 98.5]], 'tasukiGapDown', 'gapThreeMethodsDown');
  no('하락 타스키 갭 — 첫 봉의 아래꼬리(97.9)까지 올라감', 'down', [DN1, DN2, [95.5, 98.0, 95.3, 97.9]], 'tasukiGapDown');
  yes('하락 갭 삼법형', 'down', [DN1, DN2, [95.5, 98.7, 95.3, 98.5]], 'gapThreeMethodsDown');
  no('하락 갭 삼법형 — 첫 봉의 아래꼬리까지만 올라감', 'down', [DN1, DN2, [95.5, 98.0, 95.3, 97.9]], 'gapThreeMethodsDown');

  // 상승 나란히형: 갭 상승한 양봉(103.5→105)과 시가·크기가 비슷한 양봉(103.5→105.1)
  const SIDE = [103.5, 105.25, 103.25, 105];
  yes('상승 나란히형', 'up', [UP1, SIDE, [103.5, 105.35, 103.3, 105.1]], 'sideBySideWhiteUp');
  yes('상승 나란히형(셋째 시가가 0.05 높아도 나란한 것으로 봄)', 'up', [UP1, SIDE, [103.55, 105.35, 103.3, 105.1]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 셋째 봉 시가가 1 높음', 'up', [UP1, SIDE, [104.5, 106.3, 104.4, 106.1]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 셋째 봉 몸통이 훨씬 큼(4)', 'up', [UP1, SIDE, [103.5, 107.7, 103.3, 107.5]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 갭이 없음', 'up', [UP1, [102, 103.75, 101.75, 103.5], [102, 103.85, 101.8, 103.6]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 셋째 봉 저가가 첫 봉 고가 밑으로 내려감', 'up', [UP1, SIDE, [103.5, 105.35, 102.0, 105.1]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 둘째 봉이 음봉', 'up', [UP1, [105, 105.25, 103.25, 103.5], [105, 106.75, 104.8, 106.5]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 셋째 봉이 음봉', 'up', [UP1, [105, 106.75, 104.75, 106.5], [105, 105.2, 103.3, 103.5]], 'sideBySideWhiteUp');
  no('상승 나란히형 — 첫 봉이 음봉', 'up', [[102, 102.25, 99.75, 100], SIDE, [103.5, 105.35, 103.3, 105.1]], 'sideBySideWhiteUp');
  // 하락 나란히형: 음봉(저가 97.75) 아래로 갭을 두고 나란한 양봉 둘(95→96.5, 95→96.6)
  const SD = [95, 96.75, 94.75, 96.5];
  yes('하락 나란히형', 'down', [DN1, SD, [95, 96.85, 94.8, 96.6]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 셋째 봉 시가가 1 높음', 'down', [DN1, SD, [96, 97.7, 95.8, 97.5]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 셋째 봉 몸통이 훨씬 작음(0.4)', 'down', [DN1, SD, [95, 95.6, 94.8, 95.4]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 둘째 봉 고가가 갭을 메움(98)', 'down', [DN1, [95, 98.0, 94.75, 96.5], [95, 96.85, 94.8, 96.6]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 셋째 봉 고가가 갭을 메움(98)', 'down', [DN1, SD, [95, 98.0, 94.8, 96.6]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 첫 봉이 양봉', 'down', [[98, 100.25, 97.75, 100], SD, [95, 96.85, 94.8, 96.6]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 둘째 봉이 음봉', 'down', [DN1, [96.5, 96.7, 95.3, 95.5], [96.5, 97.6, 96.4, 97.5]], 'sideBySideWhiteDown');
  no('하락 나란히형 — 셋째 봉이 음봉', 'down', [DN1, SD, [95, 95.2, 93.3, 93.5]], 'sideBySideWhiteDown');

  // 샌드위치형: 음봉(종가 98), 그 종가 위에서 논 양봉(저가 98.3), 더 높게 출발해 다시 98 에 마감한 음봉
  const SW = [98.5, 100.6, 98.3, 100.4];
  yes('샌드위치형', 'down', [DN1, SW, [100.8, 101, 97.9, 98]], 'stickSandwich');
  no('샌드위치형 — 셋째 봉 종가가 0.7 높음', 'down', [DN1, SW, [100.8, 101, 98.6, 98.7]], 'stickSandwich');
  no('샌드위치형 — 가운데 양봉이 첫 종가 아래까지 내려감', 'down', [DN1, [98.5, 100.6, 97.5, 100.4], [100.8, 101, 97.9, 98]], 'stickSandwich');
  no('샌드위치형 — 셋째 봉이 가운데 양봉의 종가 아래에서 출발', 'down', [DN1, SW, [99.5, 99.7, 97.9, 98]], 'stickSandwich');
  no('샌드위치형 — 첫 봉이 양봉', 'down', [[96, 98.25, 95.75, 98], SW, [100.8, 101, 97.9, 98]], 'stickSandwich');
  no('샌드위치형 — 가운데 봉이 음봉', 'down', [DN1, [100.4, 100.6, 98.3, 98.5], [100.8, 101, 97.9, 98]], 'stickSandwich');
  no('샌드위치형 — 셋째 봉이 첫 종가 언저리에 머문 작은 양봉', 'down', [DN1, [98.03, 98.06, 98.02, 98.05], [98.07, 98.11, 98.06, 98.10]], 'stickSandwich');
}

// ============================================================
section('봉 셋: 주춤형, 둔화형, 남쪽 세 별형, 삼천 바닥형');
{
  // 상승 주춤형: 긴 양봉 둘(100→103, 101.5→106) 뒤 그 종가에 얹힌 작은 양봉(106→106.4)
  const W1 = [100, 103.25, 99.75, 103], W2 = [101.5, 106.25, 101.25, 106], W3 = [106, 106.6, 105.9, 106.4];
  yes('상승 주춤형', 'up', [W1, W2, W3], 'stalledPattern');
  no('상승 주춤형 — 셋째 양봉이 작지 않음(몸통 2)', 'up', [W1, W2, [106, 108.2, 105.9, 108]], 'stalledPattern');
  no('상승 주춤형 — 셋째 봉이 둘째 종가보다 0.3 아래에서 출발', 'up', [W1, W2, [105.7, 106.5, 105.6, 106.3]], 'stalledPattern');
  no('상승 주춤형 — 셋째 봉이 작은 음봉', 'up', [W1, W2, [106.6, 106.7, 106.1, 106.2]], 'stalledPattern');
  no('상승 주춤형 — 셋째 종가(105.97)가 둘째 종가에 못 미침', 'up', [W1, W2, [105.9, 106.3, 105.6, 105.97]], 'stalledPattern');
  no('상승 주춤형 — 첫 양봉이 길지 않음(몸통 1)', 'up', [[100, 101.25, 99.75, 101], [100.5, 104.25, 100.3, 104], [104, 104.6, 103.9, 104.4]], 'stalledPattern');
  no('상승 주춤형 — 둘째 양봉이 길지 않음(몸통 1)', 'up', [W1, [102.5, 103.75, 102.3, 103.5], [103.5, 104.1, 103.4, 103.9]], 'stalledPattern');
  no('상승 주춤형 — 둘째 종가가 첫 종가보다 낮음', 'up', [[100, 105.25, 99.75, 105], [101.5, 104.75, 101.3, 104.5], [104.5, 105, 104.4, 104.9]], 'stalledPattern');
  no('상승 주춤형 — 둘째 봉이 첫 봉 시가 아래에서 출발', 'up', [W1, [99.8, 106.25, 99.6, 106], W3], 'stalledPattern');
  no('상승 주춤형 — 둘째 봉이 첫 종가 위로 갭을 두고 출발', 'up', [W1, [104, 108.75, 103.8, 108.5], [108.5, 109.1, 108.4, 108.9]], 'stalledPattern');
  no('상승 주춤형 — 하락 뒤', 'down', [W1, W2, W3], 'stalledPattern');
  {
    // 몸통이 아주 작은 봉(0.02)이 갭으로만 오르는 바탕: 범위는 3 이라 '거의 같다'의 폭(0.3)이 '긴 몸통'(0.024 초과)보다 크다.
    // 이런 자료에서는 시가·종가의 차례만으로 봉 색이 정해지지 않으므로, 첫 봉과 둘째 봉이 양봉인지 따로 보는지 확인한다.
    const tiny = [];
    for (let k = 0; k < 20; k++) tiny.push([80 + k, 81.52 + k, 78.5 + k, 80.02 + k]);
    const lastOf = (bars) => {
      const rows = tiny.concat(bars), o = rows.map((r) => r[0]), h = rows.map((r) => r[1]), l = rows.map((r) => r[2]), c = rows.map((r) => r[3]);
      return candlePatterns(o, h, l, c).filter((e) => e.i === rows.length - 1);
    };
    const ok = lastOf([[100, 101.6, 98.5, 100.1], [100.05, 101.85, 98.55, 100.35], [100.35, 101.87, 98.85, 100.37]]);
    check('상승 주춤형(몸통이 아주 작은 바탕): 나옴', ok.some((x) => x.id === 'stalledPattern'), show(ok));
    const firstBlack = lastOf([[100.1, 101.6, 98.5, 100.0], [100.15, 101.95, 98.65, 100.45], [100.45, 101.97, 98.95, 100.47]]);
    check('상승 주춤형(몸통이 아주 작은 바탕) — 첫 봉이 음봉: 안 나옴', !firstBlack.some((x) => x.id === 'stalledPattern'), show(firstBlack));
    const secondBlack = lastOf([[100, 101.6, 98.5, 100.1], [100.35, 101.85, 98.65, 100.15], [100.36, 101.88, 98.86, 100.38]]);
    check('상승 주춤형(몸통이 아주 작은 바탕) — 둘째 봉이 음봉: 안 나옴', !secondBlack.some((x) => x.id === 'stalledPattern'), show(secondBlack));
  }

  // 상승 둔화형: 몸통 3 → 2.5 → 1.5 로 줄고 위꼬리 0.2 → 0.6 → 1.4 로 길어짐, 저마다 앞 몸통 안에서 출발
  const A1 = [100, 103.2, 99.75, 103], A2 = [101.5, 104.6, 101.4, 104], A3 = [103, 105.9, 102.9, 104.5];
  yes('상승 둔화형', 'up', [A1, A2, A3], 'advanceBlock');
  no('상승 둔화형 — 셋째 봉 위꼬리가 짧으면 적삼병', 'up', [A1, A2, [103, 104.9, 102.9, 104.5]], 'advanceBlock', 'threeSoldiers');
  no('상승 둔화형 — 셋째 봉 위꼬리가 둘째보다 짧음(실한 봉도 아님)', 'up', [A1, A2, [103, 104.9, 101.9, 104.5]], 'advanceBlock');
  no('상승 둔화형 — 둘째 봉 위꼬리가 첫 봉보다 길지 않음', 'up', [A1, [101.5, 104.1, 101.4, 104], A3], 'advanceBlock');
  no('상승 둔화형 — 셋째 봉 몸통이 둘째보다 큼', 'up', [A1, A2, [103, 108.5, 102.9, 106]], 'advanceBlock');
  no('상승 둔화형 — 둘째 몸통이 첫 몸통보다 큼', 'up', [A1, [101.5, 105.6, 101.4, 105], [103.5, 107.4, 103.4, 105.5]], 'advanceBlock');
  no('상승 둔화형 — 둘째 봉이 첫 종가 위에서 출발', 'up', [A1, [103.6, 106.7, 103.5, 106.1], [105.1, 108.0, 105.0, 106.6]], 'advanceBlock');
  no('상승 둔화형 — 셋째 봉이 둘째 종가 위에서 출발', 'up', [A1, A2, [104.3, 107.2, 104.2, 105.8]], 'advanceBlock');
  no('상승 둔화형 — 둘째 종가가 첫 종가보다 낮음', 'up', [[100, 105.2, 99.75, 105], [101.5, 105.1, 101.4, 104.5], [103, 106.4, 102.9, 105]], 'advanceBlock');
  no('상승 둔화형 — 셋째 종가가 둘째 종가보다 낮음', 'up', [A1, A2, [103, 105.2, 102.9, 103.8]], 'advanceBlock');
  no('상승 둔화형 — 첫 양봉이 길지 않음(몸통 1.1)', 'up', [[100, 101.3, 99.75, 101.1], [100.5, 102.1, 100.4, 101.5], [101, 102.9, 100.9, 101.8]], 'advanceBlock');
  no('상승 둔화형 — 조건은 맞지만 셋째 봉이 실하면 적삼병으로만 읽음', 'up', [A1, [101.5, 104.4, 101.4, 104], [103, 105.6, 102.95, 105.0]], 'advanceBlock', 'threeSoldiers');
  no('상승 둔화형 — 하락 뒤', 'down', [A1, A2, A3], 'advanceBlock');

  // 남쪽 세 별형: 아래꼬리 긴 긴 음봉, 더 작고 저가가 높은 음봉, 그 범위 안의 꼬리 없는 작은 음봉
  const S1 = [100, 100.2, 94, 96.5], S2 = [98.5, 98.7, 95, 96.2], S3 = [96.4, 96.4, 95.6, 95.6];
  yes('남쪽 세 별형', 'down', [S1, S2, S3], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 봉이 아래꼬리를 달고 둘째 저가 밑으로 감', 'down', [S1, S2, [96.4, 96.4, 94.8, 95.6]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 봉에 위꼬리(범위의 25%)', 'down', [S1, S2, [96.2, 96.4, 95.6, 95.6]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 봉에 아래꼬리(범위의 20%)', 'down', [S1, S2, [96.4, 96.4, 95.4, 95.6]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 봉이 둘째 고가 위에 있음', 'down', [S1, S2, [99.5, 99.5, 98.9, 98.9]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 봉이 둘째 저가 아래에 있음', 'down', [S1, S2, [95.2, 95.2, 94.6, 94.6]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 봉이 양봉', 'down', [S1, S2, [95.6, 96.4, 95.6, 96.4]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 셋째 몸통이 둘째보다 큼', 'down', [S1, [97.2, 97.4, 95, 96.9], [96.6, 96.6, 95.6, 95.6]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 둘째 봉이 저가를 낮춤', 'down', [S1, [98.5, 98.7, 93.5, 96.2], S3], 'threeStarsInSouth');
  no('남쪽 세 별형 — 둘째 봉 고가가 첫 봉 고가 위', 'down', [S1, [98.5, 100.6, 95, 96.2], S3], 'threeStarsInSouth');
  no('남쪽 세 별형 — 둘째 봉에 아래꼬리가 없음', 'down', [S1, [98.5, 98.7, 96.2, 96.2], [97.0, 97.0, 96.4, 96.4]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 둘째 몸통이 첫 몸통보다 큼', 'down', [S1, [99.9, 100.1, 95, 96.2], S3], 'threeStarsInSouth');
  no('남쪽 세 별형 — 둘째 봉이 양봉', 'down', [S1, [96.2, 98.7, 95, 98.5], S3], 'threeStarsInSouth');
  no('남쪽 세 별형 — 첫 봉에 아래꼬리가 거의 없음', 'down', [[100, 100.2, 96.3, 96.5], [98.5, 98.7, 96.4, 96.6], [96.9, 96.9, 96.5, 96.5]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 첫 봉이 길지 않음(몸통 1)', 'down', [[100, 100.2, 97.5, 99], [99.6, 99.8, 98, 98.8], [98.9, 98.9, 98.4, 98.4]], 'threeStarsInSouth');
  no('남쪽 세 별형 — 첫 봉이 양봉', 'down', [[96.5, 100.2, 94, 100], S2, S3], 'threeStarsInSouth');
  no('남쪽 세 별형 — 세 봉이 모두 실하면 흑삼병으로만 읽음', 'down', [[100, 100.2, 94.8, 96.5], [98.5, 98.7, 95.0, 95.9], [96.4, 96.4, 95.1, 95.1]], 'threeStarsInSouth', 'threeCrows');
  no('남쪽 세 별형 — 상승 뒤', 'up', [S1, S2, S3], 'threeStarsInSouth');

  // 삼천 바닥형: 긴 음봉(저가 95.75), 몸통은 그 안인데 새 저가(94.5)를 찍고 되돌린 음봉, 그 종가(97) 아래의 작은 양봉
  const R2 = [98, 98.2, 94.5, 97], R3 = [95.8, 96.3, 95.7, 96.2];
  yes('삼천 바닥형', 'down', [LONG_BLACK, R2, R3], 'uniqueThreeRiver');
  no('삼천 바닥형 — 셋째 봉이 둘째 종가 위(97.3)에 마감', 'down', [LONG_BLACK, R2, [96.9, 97.4, 96.8, 97.3]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 셋째 봉이 음봉', 'down', [LONG_BLACK, R2, [96.2, 96.3, 95.7, 95.8]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 셋째 양봉이 작지 않음(몸통 1.8)', 'down', [LONG_BLACK, R2, [95.0, 96.9, 94.9, 96.8]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 셋째 봉이 둘째 저가 아래에서 출발', 'down', [LONG_BLACK, R2, [94.3, 94.8, 94.2, 94.7]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 둘째 봉이 새 저가를 찍지 않음', 'down', [LONG_BLACK, [98, 98.2, 96, 97], [96.1, 96.6, 96.0, 96.5]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 둘째 봉 아래꼬리가 몸통보다 짧음', 'down', [LONG_BLACK, [98, 98.2, 95.5, 96.3], [95.8, 96.2, 95.7, 96.1]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 둘째 봉이 첫 종가 아래에 마감', 'down', [LONG_BLACK, [98, 98.2, 93, 95.5], [94.8, 95.3, 94.7, 95.2]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 둘째 봉이 첫 시가 위에서 출발', 'down', [LONG_BLACK, [100.5, 100.7, 93, 97.5], R3], 'uniqueThreeRiver');
  no('삼천 바닥형 — 둘째 봉이 양봉', 'down', [LONG_BLACK, [97, 98.2, 94.5, 98], R3], 'uniqueThreeRiver');
  no('삼천 바닥형 — 첫 음봉이 길지 않음(몸통 1)', 'down', [[100, 100.25, 98.75, 99], [99.8, 99.9, 97.5, 99.2], [98.4, 98.9, 98.3, 98.8]], 'uniqueThreeRiver');
  no('삼천 바닥형 — 상승 뒤', 'up', [LONG_BLACK, R2, R3], 'uniqueThreeRiver');
}

// ============================================================
section('봉 넷: 삼선 반격, 어린 제비 감춤형');
{
  const W = [[100, 102.2, 99.8, 102], [101, 104.2, 100.8, 104], [103, 106.2, 102.8, 106]], ST = [106.5, 106.7, 99.3, 99.5];
  yes('세 양봉 뒤 삼선 반격(106.5 에서 출발해 첫 시가 100 아래로 마감)', 'up', [...W, ST], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 음봉이 첫 시가 위(100.5)에서 멈춤', 'up', [...W, [106.5, 106.7, 100.3, 100.5]], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 음봉이 셋째 종가 아래(105.5)에서 출발', 'up', [...W, [105.5, 105.7, 99.3, 99.5]], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 둘째 종가가 첫 종가보다 낮음', 'up', [W[0], [101, 102.0, 100.8, 101.8], W[2], ST], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 셋째 종가가 둘째 종가보다 낮음', 'up', [W[0], W[1], [103, 104.1, 102.8, 103.9], [104.5, 104.7, 99.3, 99.5]], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 둘째 봉이 첫 시가 아래에서 출발', 'up', [W[0], [99.9, 104.2, 99.7, 104], W[2], ST], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 셋째 봉이 둘째 시가 아래에서 출발', 'up', [W[0], W[1], [100.9, 106.2, 100.7, 106], ST], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 가운데 봉이 음봉', 'up', [W[0], [104, 104.2, 102.3, 102.5], W[2], ST], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 첫 봉이 음봉', 'up', [[100.5, 102.2, 99.8, 100.3], W[1], W[2], ST], 'threeLineStrikeBull');
  no('세 양봉 뒤 삼선 반격 — 셋째 봉이 음봉', 'up', [W[0], W[1], [106.3, 106.5, 104.2, 104.4], [106.5, 106.7, 99.3, 99.5]], 'threeLineStrikeBull');
  const B = [[100, 100.2, 97.8, 98], [99, 99.2, 95.8, 96], [97, 97.2, 93.8, 94]];
  yes('세 음봉 뒤 삼선 반격', 'down', [...B, [93.5, 100.7, 93.3, 100.5]], 'threeLineStrikeBear');
  no('세 음봉 뒤 삼선 반격 — 양봉이 첫 시가 아래(99.5)에서 멈춤', 'down', [...B, [93.5, 99.7, 93.3, 99.5]], 'threeLineStrikeBear');
  check('삼선 반격은 방향 0', CANDLE_PATTERNS.threeLineStrikeBull.dir === 0 && CANDLE_PATTERNS.threeLineStrikeBear.dir === 0);

  // 어린 제비 감춤형: 꼬리 없는 음봉 둘, 갭 하락했지만 위꼬리가 앞 몸통(94)까지 닿은 음봉, 그 봉을 꼬리째 감싼 음봉
  const M = [[100, 100, 97, 97], [97, 97, 94, 94]], M3 = [93, 95, 91.9, 92], M4 = [95.5, 95.6, 91, 91.2];
  yes('어린 제비 감춤형', 'down', [...M, M3, M4], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 넷째 봉이 셋째의 고가(95)를 감싸지 못함', 'down', [...M, M3, [94.5, 94.6, 91, 91.2]], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 넷째 봉이 셋째의 저가(91.9) 아래로 마감하지 못함', 'down', [...M, M3, [95.5, 95.6, 92.1, 92.3]], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 셋째 봉 위꼬리가 앞 몸통에 닿지 않음', 'down', [...M, [93, 93.5, 91.9, 92], M4], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 셋째 봉이 갭 없이 앞 몸통 안에서 출발', 'down', [...M, [95, 96, 91.9, 92], [96.5, 96.6, 91, 91.2]], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 셋째 봉이 양봉', 'down', [...M, [92, 95, 91.9, 93], M4], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 둘째 봉에 꼬리가 있음', 'down', [M[0], [97, 97.6, 93.4, 94], M3, M4], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 둘째 봉 종가가 첫 봉보다 높음', 'down', [M[0], [100.5, 100.5, 97.5, 97.5], [96.5, 98.5, 95.4, 95.5], [99, 99.1, 94.5, 94.7]], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 첫 봉에 꼬리가 있음', 'down', [[100, 100.6, 96.4, 97], M[1], M3, M4], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 첫 봉이 양봉', 'down', [[97.5, 100, 97.5, 100], M[1], M3, M4], 'concealingBabySwallow');
  no('어린 제비 감춤형 — 상승 뒤', 'up', [...M, M3, M4], 'concealingBabySwallow');
}

// ============================================================
section('봉 다섯: 삼법형, 매트 홀드, 사다리 바닥형, 이탈형');
{
  // 상승 삼법형: 긴 양봉(100→104), 그 범위 안에서 내려오는 작은 봉 셋, 다시 긴 양봉이 104 위로 마감
  const MID_DN = [[103.5, 103.7, 102.6, 102.8], [102.9, 103.1, 102.0, 102.2], [102.3, 102.5, 101.4, 101.6]], LAST = [102, 105.7, 101.9, 105.5];
  yes('상승 삼법형', 'up', [LONG_WHITE, ...MID_DN, LAST], 'risingThreeMethods');
  no('상승 삼법형 — 마지막 양봉이 첫 종가(104)를 못 넘김', 'up', [LONG_WHITE, ...MID_DN, [102, 103.9, 101.9, 103.7]], 'risingThreeMethods');
  no('상승 삼법형 — 마지막 양봉이 길지 않음(몸통 0.8)', 'up', [LONG_WHITE, [103.9, 104.1, 103.5, 103.7], [103.8, 104.0, 103.4, 103.6], [103.7, 103.9, 103.3, 103.5], [103.6, 104.5, 103.5, 104.4]], 'risingThreeMethods');
  no('상승 삼법형 — 마지막 봉이 셋째 작은 봉의 종가 아래에서 출발', 'up', [LONG_WHITE, ...MID_DN, [101.4, 105.7, 101.3, 105.5]], 'risingThreeMethods');
  no('상승 삼법형 — 마지막 봉이 음봉', 'up', [LONG_WHITE, ...MID_DN, [108, 108.1, 104.3, 104.5]], 'risingThreeMethods');
  no('상승 삼법형 — 가운데 봉이 첫 봉의 저가 밑으로 내려감', 'up', [LONG_WHITE, MID_DN[0], MID_DN[1], [102.3, 102.5, 99.3, 101.6], LAST], 'risingThreeMethods');
  no('상승 삼법형 — 가운데 봉이 첫 봉의 고가 위로 올라감', 'up', [LONG_WHITE, [103.5, 104.6, 102.6, 102.8], MID_DN[1], MID_DN[2], LAST], 'risingThreeMethods');
  no('상승 삼법형 — 첫 작은 봉이 큼(몸통 2.2)', 'up', [LONG_WHITE, [103.9, 104, 101.6, 101.7], [101.8, 102, 101.2, 101.4], [101.5, 101.6, 100.9, 101.1], [101.5, 105.7, 101.4, 105.5]], 'risingThreeMethods');
  no('상승 삼법형 — 둘째 작은 봉이 큼(몸통 2.2)', 'up', [LONG_WHITE, [103.5, 103.7, 103.0, 103.2], [103.6, 103.8, 101.2, 101.4], [101.5, 101.7, 100.8, 101.0], [101.5, 105.7, 101.4, 105.5]], 'risingThreeMethods');
  no('상승 삼법형 — 셋째 작은 봉이 큼(몸통 2.2)', 'up', [LONG_WHITE, [103.5, 103.7, 103.0, 103.2], [103.1, 103.3, 102.6, 102.8], [103.0, 103.2, 100.6, 100.8], [101.2, 105.7, 101.1, 105.5]], 'risingThreeMethods');
  no('상승 삼법형 — 가운데 세 봉이 올라가는 흐름', 'up', [LONG_WHITE, [102.0, 102.9, 101.9, 102.7], [102.6, 103.4, 102.5, 103.2], [103.1, 103.9, 103.0, 103.7], [103.9, 105.7, 103.8, 105.5]], 'risingThreeMethods');
  no('상승 삼법형 — 첫 양봉이 길지 않음(몸통 1)', 'up', [[100, 101.25, 99.75, 101], [100.9, 101.0, 100.5, 100.6], [100.7, 100.8, 100.3, 100.4], [100.5, 100.6, 100.1, 100.2], [100.3, 102.7, 100.2, 102.5]], 'risingThreeMethods');
  no('상승 삼법형 — 첫 봉이 긴 음봉', 'up', [[104, 104.25, 99.75, 100], [101.5, 101.7, 100.9, 101.1], [101.2, 101.4, 100.6, 100.8], [100.9, 101.1, 100.3, 100.5], [100.6, 104.2, 100.5, 104]], 'risingThreeMethods');
  // 하락 삼법형
  const MID_UP = [[96.5, 97.4, 96.3, 97.2], [97.1, 98.0, 96.9, 97.8], [97.7, 98.6, 97.5, 98.4]];
  yes('하락 삼법형', 'down', [LONG_BLACK, ...MID_UP, [98, 98.1, 94.3, 94.5]], 'fallingThreeMethods');
  no('하락 삼법형 — 마지막 음봉이 첫 종가(96) 위에서 멈춤', 'down', [LONG_BLACK, ...MID_UP, [98, 98.1, 96.1, 96.3]], 'fallingThreeMethods');
  no('하락 삼법형 — 가운데 봉이 첫 봉의 고가 위로 올라감', 'down', [LONG_BLACK, MID_UP[0], MID_UP[1], [97.7, 100.6, 97.5, 98.4], [98, 98.1, 94.3, 94.5]], 'fallingThreeMethods');

  // 매트 홀드: 긴 양봉(종가 104) 위로 갭을 두고 뜬 작은 봉 셋이 조금씩 밀리다, 마지막 양봉이 그 고가(105.7) 위로 마감
  const MAT = [[105.5, 105.7, 104.6, 104.8], [104.9, 105.1, 104.1, 104.3], [104.4, 104.6, 103.6, 103.8]], MLAST = [104.2, 106.7, 104.1, 106.5];
  yes('매트 홀드형', 'up', [LONG_WHITE, ...MAT, MLAST], 'matHold');
  no('매트 홀드형 — 마지막 양봉이 세 봉의 고가를 못 넘김', 'up', [LONG_WHITE, ...MAT, [104.2, 105.5, 104.1, 105.3]], 'matHold');
  no('매트 홀드형 — 마지막 봉이 셋째 작은 봉의 종가 아래에서 출발', 'up', [LONG_WHITE, ...MAT, [103.4, 106.7, 103.35, 106.5]], 'matHold');
  no('매트 홀드형 — 첫 작은 봉이 갭 없이 몸통 안에서 놀면 상승 삼법형', 'up', [LONG_WHITE, ...MID_DN, LAST], 'matHold', 'risingThreeMethods');
  no('매트 홀드형 — 작은 봉이 첫 양봉의 시가(100) 밑으로 내려감', 'up', [LONG_WHITE, MAT[0], MAT[1], [104.4, 104.6, 99.6, 103.8], MLAST], 'matHold');
  no('매트 홀드형 — 작은 봉들이 밀리지 않고 올라감', 'up', [LONG_WHITE, [104.5, 104.9, 104.4, 104.8], [104.7, 105.1, 104.6, 105.0], [104.9, 105.3, 104.8, 105.2], [105.3, 106.7, 105.25, 106.5]], 'matHold');
  no('매트 홀드형 — 첫 양봉이 길지 않음(몸통 1)', 'up', [[100, 101.25, 99.75, 101], [101.5, 101.6, 101.2, 101.3], [101.4, 101.5, 101.1, 101.2], [101.3, 101.4, 101.0, 101.1], [101.2, 102.2, 101.15, 102]], 'matHold');
  no('매트 홀드형 — 하락 뒤', 'down', [LONG_WHITE, ...MAT, MLAST], 'matHold');

  // 사다리 바닥형: 시가·종가가 내려가는 음봉 셋, 위꼬리 달린 음봉, 그 시가 위에서 출발해 고가 위로 마감한 양봉
  const L3 = [[100, 100.2, 97.8, 98], [99, 99.2, 96.8, 97], [98, 98.2, 95.8, 96]], L4 = [96.5, 97.5, 95.4, 95.5], L5 = [97, 98.6, 96.9, 98.5];
  yes('사다리 바닥형', 'down', [...L3, L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 다섯째 봉이 넷째 시가 아래에서 출발', 'down', [...L3, L4, [96, 98.6, 95.9, 98.5]], 'ladderBottom');
  no('사다리 바닥형 — 다섯째 봉이 넷째 고가(97.5)를 못 넘김', 'down', [...L3, L4, [96.7, 97.5, 96.6, 97.4]], 'ladderBottom');
  no('사다리 바닥형 — 다섯째 봉이 음봉', 'down', [...L3, L4, [99.5, 99.6, 97.7, 97.8]], 'ladderBottom');
  no('사다리 바닥형 — 넷째 봉에 위꼬리가 없음', 'down', [...L3, [96.5, 96.6, 95.4, 95.5], L5], 'ladderBottom');
  no('사다리 바닥형 — 넷째 봉이 셋째 종가 위(96.2)에 마감', 'down', [...L3, [97, 98, 96.1, 96.2], [97.3, 98.7, 97.2, 98.6]], 'ladderBottom');
  no('사다리 바닥형 — 넷째 봉이 양봉', 'down', [...L3, [95.2, 96.5, 95.1, 95.6], L5], 'ladderBottom');
  no('사다리 바닥형 — 둘째 봉이 첫 시가 위에서 출발', 'down', [L3[0], [100.5, 100.7, 96.8, 97], L3[2], L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 둘째 봉이 첫 종가 위(98.3)에 마감', 'down', [L3[0], [99, 99.2, 98.1, 98.3], L3[2], L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 셋째 봉이 둘째 시가 위에서 출발', 'down', [L3[0], L3[1], [99.5, 99.7, 95.8, 96], L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 셋째 봉이 둘째 종가 위(97.3)에 마감', 'down', [L3[0], L3[1], [98, 98.2, 97.1, 97.3], L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 첫 봉이 양봉', 'down', [[99.5, 100.4, 99.3, 100.2], L3[1], L3[2], L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 둘째 봉이 양봉', 'down', [L3[0], [96.5, 97.9, 96.3, 97.7], [96.4, 96.6, 94.8, 95], [95.5, 96.5, 94.4, 94.5], [96, 97.6, 95.9, 97.5]], 'ladderBottom');
  no('사다리 바닥형 — 셋째 봉이 양봉', 'down', [L3[0], L3[1], [95.9, 97.0, 95.7, 96.8], L4, L5], 'ladderBottom');
  no('사다리 바닥형 — 상승 뒤', 'up', [...L3, L4, L5], 'ladderBottom');

  // 상승 이탈형: 긴 음봉(종가 97), 갭 하락한 음봉(시가 96), 더 내려간 두 봉, 긴 양봉이 갭 안(96 ~ 97)에 마감
  const BK = [[100, 100.25, 96.75, 97], [96, 96.2, 94.8, 95], [95.2, 95.4, 93.8, 94], [94.2, 94.4, 92.8, 93]], BK5 = [93.2, 96.7, 93, 96.5];
  yes('상승 이탈형', 'down', [...BK, BK5], 'breakawayBull');
  no('상승 이탈형 — 마지막 양봉이 갭에 못 미침(95.5)', 'down', [...BK, [93.2, 95.7, 93, 95.5]], 'breakawayBull');
  no('상승 이탈형 — 갭을 다 메우고 첫 봉 몸통 안(97.5)까지 감', 'down', [...BK, [93.2, 97.7, 93, 97.5]], 'breakawayBull');
  no('상승 이탈형 — 마지막 양봉이 길지 않음(몸통 0.9)', 'down', [...BK, [95.6, 96.7, 95.5, 96.5]], 'breakawayBull');
  no('상승 이탈형 — 마지막 봉이 음봉', 'down', [...BK, [98.5, 98.6, 96.3, 96.5]], 'breakawayBull');
  no('상승 이탈형 — 넷째 봉이 셋째 종가 위(94.5)에 마감', 'down', [BK[0], BK[1], BK[2], [95, 95.2, 94.3, 94.5], BK5], 'breakawayBull');
  no('상승 이탈형 — 넷째 봉이 양봉', 'down', [BK[0], BK[1], BK[2], [92.8, 93.4, 92.6, 93.2], BK5], 'breakawayBull');
  no('상승 이탈형 — 셋째 봉이 둘째 종가 위(95.4)에 마감', 'down', [BK[0], BK[1], [95.2, 95.6, 94.9, 95.4], BK[3], BK5], 'breakawayBull');
  no('상승 이탈형 — 둘째 봉이 양봉', 'down', [BK[0], [95, 96.2, 94.8, 96], BK[2], BK[3], BK5], 'breakawayBull');
  no('상승 이탈형 — 첫 음봉이 길지 않음(몸통 1)', 'down', [[100, 100.25, 98.75, 99], [98, 98.2, 96.8, 97], [97.2, 97.4, 95.8, 96], [96.2, 96.4, 94.8, 95], [95.2, 98.7, 95, 98.5]], 'breakawayBull');
  no('상승 이탈형 — 첫 봉이 긴 양봉', 'down', [[97, 100.25, 96.75, 100], [99, 99.2, 97.8, 98], [98.2, 98.4, 96.8, 97], [97.2, 97.4, 95.8, 96], [96.2, 99.7, 96, 99.5]], 'breakawayBull');
  no('상승 이탈형 — 상승 뒤', 'up', [...BK, BK5], 'breakawayBull');
  const BKU = [[100, 103.25, 99.75, 103], [104, 105.2, 103.8, 105], [104.8, 106.2, 104.6, 106], [105.8, 107.2, 105.6, 107]];
  yes('하락 이탈형', 'up', [...BKU, [106.8, 107, 103.3, 103.5]], 'breakawayBear');
  no('하락 이탈형 — 마지막 음봉이 갭에 못 미침(104.5)', 'up', [...BKU, [106.8, 107, 104.3, 104.5]], 'breakawayBear');
}

// ============================================================
section('히카케');
{
  // 어미 봉(고가 103, 저가 99) → 안쪽 봉(고가 102.5, 저가 100) → 고가·저가를 모두 낮춘 속임 이탈 봉 → 안쪽 봉 고가 위로 마감
  const MO = [100, 103, 99, 102], IN = [101.5, 102.5, 100, 101], FB = [100.5, 101.5, 99.2, 99.6], OK = [99.8, 103.2, 99.7, 103];
  yes('상승 히카케(바로 다음 봉에서 확인)', 'up', [MO, IN, FB, OK], 'hikkakeBull');
  yes('상승 히카케(셋째 봉에서 확인)', 'up', [MO, IN, FB, [99.8, 101, 99.5, 100.5], [100.5, 102, 100.2, 101.5], [101.5, 103.5, 101.3, 103.2]], 'hikkakeBull');
  yes('상승 히카케(하락 뒤에도 같음)', 'down', [MO, IN, FB, OK], 'hikkakeBull');
  no('상승 히카케 — 넷째 봉에서야 넘김(늦음)', 'up', [MO, IN, FB, [99.8, 101.8, 99.5, 100.5], [100.5, 102.3, 100.2, 101.5], [101.5, 102.4, 101.0, 102.0], [102, 103.6, 101.8, 103.4]], 'hikkakeBull');
  no('상승 히카케 — 고가만 넘고 종가는 102.4 로 못 넘김', 'up', [MO, IN, FB, [99.8, 102.6, 99.7, 102.4]], 'hikkakeBull');
  no('상승 히카케 — 속임 이탈 봉이 고가도 높임(바깥 봉)', 'up', [MO, IN, [100.5, 102.8, 99.2, 99.6], OK], 'hikkakeBull');
  no('상승 히카케 — 속임 이탈 봉이 저가를 낮추지 못함(다시 안쪽 봉)', 'up', [MO, IN, [100.5, 101.5, 100.2, 100.8], OK], 'hikkakeBull');
  no('상승 히카케 — 안쪽 봉이 아님(어미 봉 고가를 넘음)', 'up', [MO, [101.5, 103.2, 100, 101], FB, [99.8, 103.5, 99.7, 103.4]], 'hikkakeBull');
  no('상승 히카케 — 안쪽 봉이 아님(어미 봉 저가를 깸)', 'up', [MO, [101.5, 102.5, 98.8, 101], [100.5, 101.5, 98.5, 99.6], OK], 'hikkakeBull');
  no('상승 히카케 — 확인된 다음 봉에는 다시 안 나옴', 'up', [MO, IN, FB, OK, [103, 104.2, 102.8, 104]], 'hikkakeBull');
  {
    // 안쪽 봉 짜임이 겹쳐 두 번 확인돼도 한 봉에는 한 번만 표시한다:
    // 어미(104~98) → 안쪽 봉 ① → 속임 이탈(= 다음 짜임의 어미) → 안쪽 봉 ② → 속임 이탈 → 두 고가를 모두 넘는 마감
    const two = [[100, 104, 98, 102], [102, 103, 99.5, 100.5], [100.4, 102.4, 97, 98], [98.2, 101, 97.6, 100], [99.8, 100.6, 97.2, 97.5], [97.8, 103.6, 97.7, 103.4]];
    for (const [trend, bars, id] of [['up', two, 'hikkakeBull'], ['down', flipBars(two), 'hikkakeBear']]) {
      const es = run(trend, bars);
      check(`겹친 짜임에서도 ${id} 는 한 번만`, es.filter((x) => x.id === id).length === 1, show(es));
    }
  }
  const MOB = [100, 103, 99, 101], INB = [101, 102.5, 100, 101.5], FBB = [102, 103.4, 101, 103.2];
  yes('하락 히카케', 'up', [MOB, INB, FBB, [103, 103.1, 99.4, 99.6]], 'hikkakeBear');
  no('하락 히카케 — 종가가 안쪽 봉 저가(100) 위(100.2)', 'up', [MOB, INB, FBB, [103, 103.1, 100.0, 100.2]], 'hikkakeBear');
  no('하락 히카케 — 속임 이탈 봉이 저가를 낮춤', 'up', [MOB, INB, [102, 103.4, 99.5, 103.2], [103, 103.1, 99.4, 99.6]], 'hikkakeBear');

  // 변형: 넓은 봉 → 그 안쪽 봉이 저가 근처에서 마감 → 다시 안쪽 봉 → 속임 이탈 → 확인
  const C0 = [100, 104, 98, 103], C1 = [103, 103.5, 100, 100.5], C2 = [100.8, 102.5, 100.4, 101.5], C3 = [101, 101.8, 99.6, 100], C4 = [100.2, 103.2, 100.1, 103];
  yesVar('상승 변형 히카케', 'up', [C0, C1, C2, C3, C4], 'hikkakeBull', 'hikkakeModBull');
  noVar('상승 변형 히카케 — 첫 안쪽 봉이 범위 한가운데(102)에서 마감', 'up', [C0, [103, 103.5, 100, 102], C2, C3, C4], 'hikkakeModBull', 'hikkakeBull');
  noVar('상승 변형 히카케 — 안쪽 봉이 한 번뿐', 'up', [MO, IN, FB, OK], 'hikkakeModBull', 'hikkakeBull');
  noVar('상승 변형 히카케 — 첫 안쪽 봉이 앞 봉의 고가를 넘음', 'up', [C0, [103, 104.2, 100, 100.5], C2, C3, C4], 'hikkakeModBull', 'hikkakeBull');
  noVar('상승 변형 히카케 — 첫 안쪽 봉이 앞 봉의 저가를 깸', 'up', [C0, [103, 103.5, 97.8, 98.5], [99, 102.5, 98.4, 101.5], [101, 101.8, 98.2, 100], C4], 'hikkakeModBull', 'hikkakeBull');
  const D0 = [100, 104, 98, 99], D1 = [99.5, 102.5, 99, 102.2], D2 = [101.8, 102.2, 100, 101], D3 = [101.5, 103, 100.6, 102.6], D4 = [102.4, 102.5, 99.3, 99.5];
  yesVar('하락 변형 히카케', 'up', [D0, D1, D2, D3, D4], 'hikkakeBear', 'hikkakeModBear');
  noVar('하락 변형 히카케 — 첫 안쪽 봉이 범위 한가운데(100.8)에서 마감', 'up', [D0, [99.5, 102.5, 99, 100.8], D2, D3, D4], 'hikkakeModBear', 'hikkakeBear');
}

// ============================================================
section('기존 모양의 세부 이름');
{
  // 도지: 위아래 꼬리가 모두 길면 긴 다리 도지, 길이까지 비슷하면 인력거꾼 도지
  yesVar('긴 다리 도지(위 1.15, 아래 0.6)', 'up', [[100, 101.2, 99.4, 100.05]], 'doji', 'longLeggedDoji');
  noVar('긴 다리 도지 — 아래꼬리가 짧음(0.2)', 'up', [[100, 101.2, 99.8, 100.05]], 'longLeggedDoji', 'doji');
  noVar('긴 다리 도지 — 위꼬리가 짧음(0.25)', 'up', [[100, 100.3, 99.2, 100.05]], 'longLeggedDoji', 'doji');
  yesVar('인력거꾼 도지(위 0.75, 아래 0.75)', 'up', [[100, 100.8, 99.25, 100.05]], 'doji', 'rickshawMan');
  noVar('인력거꾼 도지 — 꼬리 길이가 많이 다르면 긴 다리 도지', 'up', [[100, 101.2, 99.4, 100.05]], 'rickshawMan', 'doji');
  {
    const es = run('up', [[100, 101.2, 99.8, 100.05]]), e = es.find((x) => x.id === 'doji');
    check('세부 꼴이 아닌 도지는 이름이 그대로 도지', !!e && e.name === '도지' && e.variant === undefined, show(es));
  }
  // 타쿠리: 하락 뒤, 아래꼬리가 범위의 3/4 을 넘고 위꼬리가 거의 없는 잠자리 도지나 망치형
  yesVar('타쿠리형(잠자리 도지)', 'down', [[99, 99.02, 96, 99]], 'dragonfly', 'takuri');
  yesVar('타쿠리형(망치형)', 'down', [[99, 99.55, 96.5, 99.5]], 'hammer', 'takuri');
  noVar('타쿠리형 — 아래꼬리가 범위의 2/3', 'down', [[99, 99.55, 97.9, 99.5]], 'takuri', 'hammer');
  noVar('타쿠리형 — 위꼬리가 범위의 8%', 'down', [[99.0, 99.3, 96.3, 99.06]], 'takuri', 'dragonfly');
  noVar('타쿠리형 — 하락 뒤가 아님', 'up', [[101, 101.02, 98, 101]], 'takuri', 'dragonfly');
  // 잉태형: 둘째 봉이 도지면 십자 잉태형, 작은 음봉이면 집비둘기형
  yesVar('상승 십자 잉태형', 'down', [LONG_BLACK, [98, 98.5, 97.5, 98.05]], 'haramiBull', 'haramiCrossBull');
  noVar('상승 십자 잉태형 — 둘째 봉이 도지가 아닌 작은 양봉', 'down', [LONG_BLACK, [97.5, 98.7, 97.3, 98.5]], 'haramiCrossBull', 'haramiBull');
  yesVar('하락 십자 잉태형', 'up', [LONG_WHITE, [102, 102.5, 101.5, 101.95]], 'haramiBear', 'haramiCrossBear');
  noVar('하락 십자 잉태형 — 둘째 봉이 도지가 아닌 작은 음봉', 'up', [LONG_WHITE, [102.5, 102.7, 101.3, 101.5]], 'haramiCrossBear', 'haramiBear');
  yesVar('집비둘기형', 'down', [LONG_BLACK, [98.5, 98.7, 96.8, 97]], 'haramiBull', 'homingPigeon');
  noVar('집비둘기형 — 둘째 봉이 양봉', 'down', [LONG_BLACK, [97.5, 98.7, 97.3, 98.5]], 'homingPigeon', 'haramiBull');
  noVar('집비둘기형 — 둘째 봉이 도지면 십자 잉태형', 'down', [LONG_BLACK, [98.05, 98.5, 97.5, 98]], 'homingPigeon', 'haramiBull');
  // 샛별형: 가운데가 도지면 도지 샛별형, 그 도지가 양옆과 꼬리까지 떨어지면 버려진 아기형
  const MS3 = [95.5, 99.2, 95.3, 99];
  yesVar('도지 샛별형', 'down', [LONG_BLACK, [95, 96.0, 94.5, 95.05], MS3], 'morningStar', 'morningDojiStar');
  noVar('도지 샛별형 — 가운데가 작은 음봉', 'down', [LONG_BLACK, [95.4, 95.6, 94.8, 95], MS3], 'morningDojiStar', 'morningStar');
  noVar('도지 샛별형 — 가운데 봉이 고가 = 저가(값이 한 점)', 'down', [LONG_BLACK, [95, 95, 95, 95], MS3], 'morningDojiStar', 'morningStar');
  yesVar('상승 버려진 아기형', 'down', [LONG_BLACK, [94.5, 95.0, 94.0, 94.55], [96, 99.2, 95.5, 99]], 'morningStar', 'abandonedBabyBull');
  noVar('상승 버려진 아기형 — 도지의 위꼬리가 첫 봉 저가에 걸침', 'down', [LONG_BLACK, [95, 96.0, 94.5, 95.05], MS3], 'abandonedBabyBull', 'morningStar');
  noVar('상승 버려진 아기형 — 셋째 봉 저가가 도지 고가에 걸침', 'down', [LONG_BLACK, [94.5, 95.0, 94.0, 94.55], [96, 99.2, 94.8, 99]], 'abandonedBabyBull', 'morningStar');
  noVar('상승 버려진 아기형 — 가운데 봉이 고가 = 저가(값이 한 점)', 'down', [LONG_BLACK, [95, 95, 95, 95], MS3], 'abandonedBabyBull', 'morningStar');
  yesVar('도지 석별형', 'up', [LONG_WHITE, [105, 105.5, 104.0, 104.95], [104.5, 104.7, 100.8, 101]], 'eveningStar', 'eveningDojiStar');
  noVar('도지 석별형 — 가운데가 작은 양봉', 'up', [LONG_WHITE, [104.6, 105.2, 104.4, 105], [104.5, 104.7, 100.8, 101]], 'eveningDojiStar', 'eveningStar');
  yesVar('하락 버려진 아기형', 'up', [LONG_WHITE, [105.5, 106, 105, 105.45], [104, 104.5, 100.8, 101]], 'eveningStar', 'abandonedBabyBear');
  noVar('하락 버려진 아기형 — 도지의 아래꼬리가 첫 봉 고가에 걸침', 'up', [LONG_WHITE, [105, 105.5, 104.0, 104.95], [104.5, 104.7, 100.8, 101]], 'abandonedBabyBear', 'eveningStar');
  // 흑삼병: 세 봉이 저마다 앞 봉의 종가 언저리(0.05 위)에서 출발하면 동일 흑삼병
  const I1 = [100, 100.2, 97.3, 97.5];
  yesVar('동일 흑삼병', 'up', [I1, [97.55, 97.75, 94.85, 95.05], [95.1, 95.3, 92.4, 92.6]], 'threeCrows', 'identicalThreeCrows');
  noVar('동일 흑삼병 — 둘 다 앞 봉 몸통 한가운데에서 출발', 'up', [I1, [98.8, 99, 95.3, 95.5], [96.8, 97, 93.3, 93.5]], 'identicalThreeCrows', 'threeCrows');
  noVar('동일 흑삼병 — 셋째 봉만 앞 몸통 한가운데에서 출발', 'up', [I1, [97.55, 97.75, 94.85, 95.05], [96.3, 96.5, 92.8, 93]], 'identicalThreeCrows', 'threeCrows');
  noVar('동일 흑삼병 — 둘째 봉만 앞 몸통 한가운데에서 출발', 'up', [I1, [98.8, 99, 95.3, 95.5], [95.55, 95.75, 92.85, 93.05]], 'identicalThreeCrows', 'threeCrows');
  // 장대 봉: 반대 색 장대 봉 뒤 꼬리까지 벌어진 갭이면 박차형
  yesVar('상승 박차형', 'down', [[100, 100, 97, 97], [101, 104, 101, 104]], 'marubozuBull', 'kickingBull');
  noVar('상승 박차형 — 갭이 없음', 'down', [[100, 100, 97, 97], [99.5, 102.5, 99.5, 102.5]], 'kickingBull', 'marubozuBull');
  noVar('상승 박차형 — 앞 봉에 꼬리가 있음', 'down', [[100, 100.6, 96.4, 97], [101, 104, 101, 104]], 'kickingBull', 'marubozuBull');
  noVar('상승 박차형 — 앞 봉이 꼬리 없는 작은 봉(몸통 0.4)', 'down', [[100, 100, 99.6, 99.6], [101, 104, 101, 104]], 'kickingBull', 'marubozuBull');
  noVar('상승 박차형 — 앞 봉도 장대 양봉', 'down', [[97, 100, 97, 100], [101, 104, 101, 104]], 'kickingBull', 'marubozuBull');
  yesVar('하락 박차형', 'up', [[100, 103, 100, 103], [99, 99, 96, 96]], 'marubozuBear', 'kickingBear');
  noVar('하락 박차형 — 갭이 없음', 'up', [[100, 103, 100, 103], [100.5, 100.5, 97.5, 97.5]], 'kickingBear', 'marubozuBear');
  {
    // 세부 이름이 붙어도 id 와 방향은 그대로, 이름만 달라진다
    const es = run('down', [LONG_BLACK, [98, 98.5, 97.5, 98.05]]), e = es.find((x) => x.id === 'haramiBull');
    check('세부 이름이 붙어도 id·방향은 그대로', !!e && e.dir === 1 && e.name === '상승 십자 잉태형' && es.filter((x) => x.id === 'haramiBull').length === 1, show(es));
  }
}

// ============================================================
section('선택 표시(봉 하나의 생김새)');
{
  yesTrait('팽이형(몸통 0.3, 꼬리 0.45·0.4)', 'up', [[100, 100.75, 99.6, 100.3]], 'spinningTop');
  noTrait('팽이형 — 아래꼬리(0.2)가 몸통보다 짧음', 'up', [[100, 100.75, 99.8, 100.3]], 'spinningTop');
  noTrait('팽이형 — 위꼬리(0.2)가 몸통보다 짧음', 'up', [[100, 100.5, 99.6, 100.3]], 'spinningTop');
  noTrait('팽이형 — 몸통이 작지 않음(1)', 'up', [[100, 102.5, 98.6, 101]], 'spinningTop');
  yesTrait('높은 물결형(몸통 0.3, 꼬리 0.9·1.0)', 'up', [[100, 101.2, 99.0, 100.3]], 'highWave');
  noTrait('높은 물결형 — 아래꼬리가 몸통의 두 배에 못 미치면 팽이형', 'up', [[100, 101.2, 99.6, 100.3]], 'highWave', 'spinningTop');
  noTrait('높은 물결형 — 위꼬리가 몸통의 두 배에 못 미치면 팽이형', 'up', [[100, 100.7, 99.0, 100.3]], 'highWave', 'spinningTop');
  noTrait('높은 물결형 — 몸통이 작지 않음(1)', 'up', [[100, 103.2, 97.8, 101]], 'highWave');
  yesTrait('긴 양봉(몸통 3 / 범위 3.5)', 'up', [[100, 103.3, 99.8, 103]], 'longLineBull');
  noTrait('긴 양봉 — 몸통이 범위의 60%', 'up', [[100, 104, 99, 103]], 'longLineBull');
  noTrait('긴 양봉 — 몸통이 길지 않음(1.1)', 'up', [[100, 101.2, 99.9, 101.1]], 'longLineBull');
  yesTrait('긴 음봉', 'up', [[100, 100.2, 96.7, 97]], 'longLineBear');
  noTrait('긴 음봉 — 몸통이 범위의 60%', 'up', [[100, 101, 96, 97]], 'longLineBear');
  yesTrait('짧은 양봉(몸통 0.3, 꼬리 0.2, 범위 0.7)', 'up', [[100, 100.5, 99.8, 100.3]], 'shortLineBull');
  noTrait('짧은 양봉 — 위꼬리가 몸통보다 김(0.6)', 'up', [[100, 100.9, 99.8, 100.3]], 'shortLineBull');
  noTrait('짧은 양봉 — 아래꼬리가 몸통보다 김(0.6)', 'up', [[100, 100.5, 99.4, 100.3]], 'shortLineBull');
  noTrait('짧은 양봉 — 몸통 0.45 에 꼬리도 0.45 씩이라 범위가 평소만 함', 'up', [[100, 100.9, 99.55, 100.45]], 'shortLineBull');
  noTrait('짧은 양봉 — 몸통이 작지 않음(0.8, 범위 1.0)', 'up', [[100, 100.9, 99.9, 100.8]], 'shortLineBull');
  yesTrait('짧은 음봉', 'up', [[100.3, 100.5, 99.8, 100]], 'shortLineBear');
  noTrait('짧은 음봉 — 몸통이 작지 않음(0.8, 범위 1.0)', 'up', [[100.8, 100.9, 99.9, 100]], 'shortLineBear');
  {
    const es = run('up', [[100, 100.5, 99.5, 100.02]], { traits: true });
    check('도지에는 선택 표시를 붙이지 않음', !es.some((x) => x.trait) && es.some((x) => x.id === 'doji'), show(es));
  }
}

// ============================================================
section('빠진 것 없이 봤는지');
{
  const miss = (list, set) => list.filter((k) => !set.has(k));
  check('더한 40가지 모두 나오는 예가 있음', miss(NEW_IDS, fired).length === 0, miss(NEW_IDS, fired).join(', '));
  check('더한 40가지 모두 안 나오는 예가 있음', miss(NEW_IDS, refused).length === 0, miss(NEW_IDS, refused).join(', '));
  const vs = Object.keys(CANDLE_VARIANTS), ts = Object.keys(CANDLE_TRAITS);
  check('세부 이름 15가지 모두 나오는 예가 있음', miss(vs, fired).length === 0, miss(vs, fired).join(', '));
  check('세부 이름 15가지 모두 안 나오는 예가 있음', miss(vs, refused).length === 0, miss(vs, refused).join(', '));
  check('선택 표시 6가지 모두 나오는 예가 있음', miss(ts, fired).length === 0, miss(ts, fired).join(', '));
  check('선택 표시 6가지 모두 안 나오는 예가 있음', miss(ts, refused).length === 0, miss(ts, refused).join(', '));
}

// ============================================================
section('추세를 뒤집으면 안 나오는가');
{
  // 직전 추세를 조건으로 삼는 모양은, 같은 봉을 반대 추세의 바탕 뒤에 붙이면 나오지 않아야 한다.
  // 추세를 보지 않는 것: 종가 장대(봉 하나의 생김새), 히카케(안쪽 봉과 속임 이탈만 봄)
  const NO_TREND = ['closingMarubozuBull', 'closingMarubozuBear', 'hikkakeBull', 'hikkakeBear'];
  const seenIds = new Set();
  for (const pz of positives) {
    if (NO_TREND.includes(pz.id)) continue;
    seenIds.add(pz.id);
    const es = run(flipTrend(pz.trend), pz.bars);
    check(`${pz.label} — 추세가 반대면 안 나옴`, !es.some((x) => x.id === pz.id), '마지막 봉에 나온 것: ' + show(es));
  }
  check('추세를 보는 36가지를 모두 뒤집어 봄', seenIds.size === 36 && NEW_IDS.every((k) => seenIds.has(k) || NO_TREND.includes(k)), String(seenIds.size));
  for (const pz of positives) {
    if (!NO_TREND.includes(pz.id)) continue;
    const es = run(flipTrend(pz.trend), pz.bars);
    check(`${pz.label} — 추세와 상관없이 나옴`, es.some((x) => x.id === pz.id), '마지막 봉에 나온 것: ' + show(es));
  }
}

// ---- 씨앗으로 만든 봉(정수 난수, 실행할 때마다 같다) ----
function lcg(seed) {
  let x = seed >>> 0;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}
// 무작위 걸음: 가끔 갭, 가끔 큰 몸통, 꼬리가 없는 봉도 섞임
function series(seed, n, step, vol, gapP) {
  const rnd = lcg(seed), o = [], h = [], l = [], c = [];
  let p = 100;
  const q = (v) => Math.round(v / step) * step;
  for (let i = 0; i < n; i++) {
    const gap = rnd() < gapP ? (rnd() - 0.5) * 6 * vol : (rnd() - 0.5) * 0.4 * vol;
    const op = q(p + gap), body = (rnd() - 0.5) * 2 * vol * (rnd() < 0.2 ? 3 : 1) * (rnd() < 0.15 ? 0 : 1);
    const cl = q(op + body), up = rnd() < 0.3 ? 0 : rnd() * vol, dn = rnd() < 0.3 ? 0 : rnd() * vol;
    o.push(op); c.push(cl); h.push(q(Math.max(op, cl) + up)); l.push(q(Math.min(op, cl) - dn));
    p = cl + (rnd() - 0.5) * 0.2;
    if (p < 5) p = 5 + rnd();
  }
  return { o, h, l, c };
}
// 같은 색 봉이 이어지고(앞 몸통 안에서 출발) 갭이 잦은 봉: 여러 봉으로 된 모양이 자주 나온다
function seriesRun(seed, n, step) {
  const rnd = lcg(seed), o = [], h = [], l = [], c = [];
  const q = (v) => Math.round(v / step) * step;
  let dir = 1, po = 100, pc = 101;
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.12) dir = -dir;
    if (pc > 300) dir = -1; else if (pc < 40) dir = 1;
    const v = rnd(), g = rnd();
    const op = q(v < 0.55 ? po + (pc - po) * (0.2 + 0.7 * g) : v < 0.75 ? pc + dir * g * 2 : v < 0.9 ? pc - dir * g * 2 : pc);
    const w = rnd(), z = rnd();
    const size = w < 0.15 ? 0 : w < 0.4 ? 0.3 * z : w < 0.85 ? 1 + 1.5 * z : 3 + 3 * z;
    const cl = q(op + (rnd() < 0.75 ? dir : -dir) * size);
    const a = rnd(), b = rnd(), e = rnd(), f = rnd();
    const up = a < 0.4 ? 0 : b * (a > 0.85 ? 2.5 : 0.6), dn = e < 0.4 ? 0 : f * (e > 0.85 ? 2.5 : 0.6);
    o.push(op); c.push(cl); h.push(q(Math.max(op, cl) + up)); l.push(q(Math.min(op, cl) - dn));
    po = op; pc = cl;
  }
  return { o, h, l, c };
}

// ============================================================
section('처음부터 있던 25가지가 뜻하지 않게 바뀌지 않았는가');
{
  // 아래 숫자는 2026-12-10 의 patterns.js 를 돌려 적어 둔 것이다. 그날 여러 봉으로 된 모양의 추세를 첫 봉 앞까지만 보고, 시가에 허용 폭을 두고,
  // 샛별·석별형의 셋째 봉을 긴 봉으로 좁혀 다시 적었다. 봉 하나짜리 아홉(도지~장대 음봉)의 횟수는 그 전과 똑같았다(n: 나온 횟수, counts: OLD_IDS 순서대로, hash: (봉 번호, id) 순서의 요약값).
  const SNAP = [
    { kind: 'walk', args: [11, 12000, 0.25, 1, 0.3], n: 4650, hash: 4222358028, counts: [1071, 695, 676, 166, 180, 155, 150, 267, 297, 152, 176, 128, 120, 8, 5, 13, 7, 7, 18, 110, 110, 18, 14, 46, 61] },
    { kind: 'walk', args: [12, 12000, 0.01, 2, 0.1], n: 5207, hash: 3527599764, counts: [1297, 530, 565, 151, 142, 160, 149, 268, 237, 292, 284, 207, 185, 12, 14, 23, 10, 8, 12, 211, 178, 24, 32, 95, 121] },
    { kind: 'walk', args: [13, 12000, 0.5, 1.5, 0.6], n: 4675, hash: 2777101989, counts: [1114, 828, 771, 139, 163, 154, 167, 326, 367, 95, 97, 95, 105, 2, 5, 2, 4, 1, 4, 84, 81, 15, 14, 23, 19] },
    { kind: 'walk', args: [14, 12000, 0.25, 0.75, 0.8], n: 4505, hash: 1465036738, counts: [1100, 807, 777, 150, 162, 157, 146, 338, 358, 65, 78, 78, 69, 3, 1, 6, 8, 2, 2, 65, 66, 8, 14, 20, 25] },
    { kind: 'walk', args: [15, 12000, 1, 3, 0.5], n: 4763, hash: 1266424507, counts: [1122, 798, 804, 138, 164, 156, 161, 359, 369, 109, 108, 92, 90, 4, 3, 3, 3, 6, 6, 98, 88, 9, 11, 32, 30] },
    { kind: 'run', args: [41, 12000, 0.25], n: 5537, hash: 2897204065, counts: [814, 839, 750, 114, 96, 113, 95, 649, 628, 90, 116, 332, 282, 3, 5, 15, 9, 127, 117, 103, 81, 57, 51, 22, 29] },
    { kind: 'run', args: [42, 12000, 0.05], n: 5697, hash: 2604683487, counts: [857, 700, 686, 121, 120, 90, 136, 591, 601, 151, 179, 351, 354, 4, 4, 6, 8, 124, 126, 145, 127, 53, 57, 48, 58] },
  ];
  const total = new Array(OLD_IDS.length).fill(0), idx = {};
  OLD_IDS.forEach((k, i) => { idx[k] = i; });
  for (const s of SNAP) {
    const b = s.kind === 'run' ? seriesRun(...s.args) : series(...s.args), r = candlePatterns(b.o, b.h, b.l, b.c).filter((e) => idx[e.id] !== undefined);
    const counts = new Array(OLD_IDS.length).fill(0);
    let hsh = 2166136261;
    for (const e of r) { counts[idx[e.id]]++; hsh = Math.imul(hsh ^ (e.i * 32 + idx[e.id]), 16777619) >>> 0; }
    const tag = `${s.kind === 'run' ? '이어지는 봉' : '무작위 걸음'} 씨앗 ${s.args[0]}`;
    check(`${tag}: 나온 횟수 ${s.n}`, r.length === s.n, String(r.length));
    check(`${tag}: 모양별 횟수`, JSON.stringify(counts) === JSON.stringify(s.counts), JSON.stringify(counts));
    check(`${tag}: 봉 번호와 순서까지 같음`, hsh === s.hash, String(hsh));
    check(`${tag}: 방향이 목록과 같음(잠자리·비석 도지는 빼고)`, r.every((e) => e.dir === CANDLE_PATTERNS[e.id].dir || e.id === 'dragonfly' || e.id === 'gravestone'));
    check(`${tag}: 세부 이름이 안 붙은 것은 이름도 그대로`, r.every((e) => e.variant || e.name === CANDLE_PATTERNS[e.id].name));
    counts.forEach((v, k) => { total[k] += v; });
  }
  check('기준 봉에서 25가지가 모두 20번 넘게 나옴', total.every((v) => v > 20), OLD_IDS.map((k, i) => k + ' ' + total[i]).filter((x, i) => total[i] <= 20).join(', '));
}

// ============================================================
section('돌려주는 값의 모양, 미래 봉을 보지 않는가');
for (const [tag, b] of [['무작위 걸음', series(21, 3000, 0.25, 1, 0.4)], ['이어지는 봉', seriesRun(43, 3000, 0.25)]]) {
  const plain = candlePatterns(b.o, b.h, b.l, b.c), withT = candlePatterns(b.o, b.h, b.l, b.c, { traits: true });
  check(`${tag}: 봉 순서대로 나옴`, plain.every((e, k) => k === 0 || plain[k - 1].i <= e.i));
  check(`${tag}: 15번째 봉부터 나옴`, plain.every((e) => e.i >= 14));
  const seen = new Set();
  let dup = 0;
  for (const e of plain) { const k = e.i + ':' + e.id; if (seen.has(k)) dup++; seen.add(k); }
  check(`${tag}: 한 봉에 같은 모양이 두 번 나오지 않음`, dup === 0, String(dup));
  check(`${tag}: id 는 모두 목록에 있고 방향·이름이 목록과 같음`, plain.every((e) => CANDLE_PATTERNS[e.id] && (e.dir === CANDLE_PATTERNS[e.id].dir || ((e.id === 'dragonfly' || e.id === 'gravestone') && [-1, 0, 1].includes(e.dir))) && (e.variant ? CANDLE_VARIANTS[e.variant] && CANDLE_VARIANTS[e.variant].of.includes(e.id) && e.name === CANDLE_VARIANTS[e.variant].name : e.name === CANDLE_PATTERNS[e.id].name)));
  check(`${tag}: 그냥 부르면 선택 표시가 없음`, !plain.some((e) => e.trait || CANDLE_TRAITS[e.id]));
  check(`${tag}: 선택 표시를 켜도 나머지는 그대로`, JSON.stringify(withT.filter((e) => !e.trait)) === JSON.stringify(plain));
  check(`${tag}: 선택 표시는 목록에 있는 것만, 방향 0, 한 봉에 하나`, withT.filter((e) => e.trait).every((e) => CANDLE_TRAITS[e.id] && e.dir === 0 && e.name === CANDLE_TRAITS[e.id].name) && new Set(withT.filter((e) => e.trait).map((e) => e.i)).size === withT.filter((e) => e.trait).length);
  check(`${tag}: opts 가 null 이어도 됨`, JSON.stringify(candlePatterns(b.o, b.h, b.l, b.c, null)) === JSON.stringify(plain));
  // 같은 봉에서는 2차로 더한 모양이 먼저, 처음부터 있던 모양이 뒤(종합 판단이 끝에서 둘을 집는다)
  let order = true;
  for (let k = 1; k < plain.length; k++) if (plain[k].i === plain[k - 1].i && OLD_IDS.includes(plain[k - 1].id) && !OLD_IDS.includes(plain[k].id)) order = false;
  check(`${tag}: 같은 봉에서는 처음부터 있던 모양이 뒤에 옴`, order);
  // 앞쪽만 잘라 돌린 결과가 전체 결과의 앞쪽과 같아야 한다
  let causal = true, where = '';
  for (const cut of [15, 16, 20, 37, 100, 501, 1234, 2999]) {
    const part = candlePatterns(b.o.slice(0, cut), b.h.slice(0, cut), b.l.slice(0, cut), b.c.slice(0, cut), { traits: true });
    if (JSON.stringify(part) !== JSON.stringify(withT.filter((e) => e.i < cut))) { causal = false; where += cut + ' '; }
  }
  check(`${tag}: 뒤쪽 봉을 잘라 내도 앞쪽 결과가 같음(미래 봉을 보지 않음)`, causal, where);
}
{
  // 값이 모자라거나 이상한 봉
  const b = series(21, 3000, 0.25, 1, 0.4);
  check('봉이 없으면 빈 목록', candlePatterns([], [], [], []).length === 0);
  check('봉이 14개면 빈 목록', candlePatterns(b.o.slice(0, 14), b.h.slice(0, 14), b.l.slice(0, 14), b.c.slice(0, 14)).length === 0);
  const flat = new Array(60).fill(50);
  check('고가 = 저가인 봉만 있으면 빈 목록', candlePatterns(flat, flat, flat, flat, { traits: true }).length === 0);
  const holes = series(22, 400, 0.25, 1, 0.3);
  for (const k of [50, 51, 120, 121, 122, 300]) { holes.o[k] = NaN; holes.h[k] = NaN; holes.l[k] = NaN; holes.c[k] = NaN; }
  let ok = true, res = [];
  try { res = candlePatterns(holes.o, holes.h, holes.l, holes.c, { traits: true }); } catch (e) { ok = false; }
  check('값이 빈 봉이 섞여도 멈추지 않고, 빈 봉에는 표시가 없음', ok && !res.some((e) => [50, 51, 120, 121, 122, 300].includes(e.i)));
  // 자료의 첫머리: 추세를 보는 봉 앞에 14봉이 쌓여 있어야 한다. 샛별형·석별형은 첫 봉 앞의 추세를 보므로, 첫 봉이 15번째(번호 14)가 되는 17번째 봉부터 나올 수 있다.
  const firstAt = (trend, cut, bars, id) => {
    const rows = base(trend).slice(cut).concat(bars), o = rows.map((r) => r[0]), h = rows.map((r) => r[1]), l = rows.map((r) => r[2]), c = rows.map((r) => r[3]);
    return candlePatterns(o, h, l, c).some((e) => e.i === rows.length - 1 && e.id === id);
  };
  const MS = [LONG_BLACK, [95.4, 95.6, 94.8, 95], [95.5, 99.2, 95.3, 99]], ES = [LONG_WHITE, [104.6, 105.2, 104.4, 105], [104.5, 104.7, 100.8, 101]];
  check('샛별형: 16번째 봉에서는 아직 안 나옴(앞 봉 13개)', !firstAt('down', 7, MS, 'morningStar'));
  check('샛별형: 17번째 봉에서는 나옴(앞 봉 14개)', firstAt('down', 6, MS, 'morningStar'));
  check('석별형: 16번째 봉에서는 아직 안 나옴(앞 봉 13개)', !firstAt('up', 7, ES, 'eveningStar'));
  check('석별형: 17번째 봉에서는 나옴(앞 봉 14개)', firstAt('up', 6, ES, 'eveningStar'));
}

// ============================================================
section('시가가 앞 종가와 거의 같은 시장(가상자산): 값의 끝자리가 결과를 정하지 않는가');
{
  // 앞 종가에서 ±0.01 움직인 시가(바탕에서 허용 폭은 0.15 안팎)로 같은 모양이 나와야 한다. 0.01 은 100 의 0.01% 다.
  const has = (trend, bars, id) => run(trend, bars).some((e) => e.id === id), all = (trend, make, id) => [-0.01, 0, 0.01].map((d) => has(trend, make(d), id)).join();
  const bar = (op, cl, w = 0.3) => [op, Math.max(op, cl) + w, Math.min(op, cl) - w, cl], small = [100, 100.2, 98.8, 99];   // 작은 음봉(몸통 1)
  for (const [label, trend, make, id, want] of [
    ['상승 장악형', 'down', (d) => [small, bar(99 + d, 102)], 'engulfingBull', true],
    ['상승 잉태형', 'down', (d) => [LONG_BLACK, bar(96 + d, 96.8)], 'haramiBull', true],
    ['잉태형 — 종가가 앞 몸통 아래', 'down', (d) => [LONG_BLACK, bar(96 + d, 95.9)], 'haramiBull', false],
    ['관통형 — 갭이 없으면 안 됨', 'down', (d) => [LONG_BLACK, bar(96 + d, 99)], 'piercing', false],
    ['샛별형', 'down', (d) => [LONG_BLACK, bar(96 + d, 95.7, 0.2), bar(95.7 + d, 99)], 'morningStar', true],
    ['적삼병', 'down', (d) => [bar(100, 102, 0.2), bar(102 + d, 104, 0.2), bar(104 + d, 106, 0.2)], 'threeSoldiers', true]]) {
    const ok = [want, want, want].join(), flip = (d) => flipBars(make(d));
    check(`${label}: 시가가 ±0.01 달라도 같음`, all(trend, make, id) === ok, all(trend, make, id));
    check(`${label}${FLIPPED}: 시가가 ±0.01 달라도 같음`, all(flipTrend(trend), flip, TWIN[id]) === ok, all(flipTrend(trend), flip, TWIN[id]));
  }
  check('상승 장악형: 시가가 허용 폭보다 높으면(0.5) 안 나옴', !has('down', [small, bar(99.5, 102)], 'engulfingBull'));
  yes('관통형: 갭 0.5 를 두고 출발', 'down', [LONG_BLACK, [95.5, 99.2, 95.3, 99]], 'piercing');
}

section('잠자리·비석 도지의 방향, 샛별형의 셋째 봉, 추세는 첫 봉 앞까지만');
{
  const dragon = [100, 100.02, 97, 100], grave = [100, 103, 99.98, 100], dirs = (bar) => ['down', 'up'].map((t) => run(t, [bar]).filter((e) => e.id === 'dragonfly' || e.id === 'gravestone').map((e) => e.dir).join()).join('/');
  check('잠자리 도지: 내린 뒤 +1, 오른 뒤 -1', dirs(dragon) === '1/-1', dirs(dragon));
  check('비석 도지: 내린 뒤 +1, 오른 뒤 -1', dirs(grave) === '1/-1', dirs(grave));
  const flat = []; for (let k = 0; k < 20; k++) flat.push(k % 2 ? [100, 101.2, 99.8, 101] : [101, 101.2, 99.8, 100]);   // 100 과 101 을 오가는 봉
  const last = (rows) => candlePatterns(rows.map((r) => r[0]), rows.map((r) => r[1]), rows.map((r) => r[2]), rows.map((r) => r[3])).filter((e) => e.i === rows.length - 1);
  check('추세가 없으면 두 도지 모두 0', [dragon, grave].every((b) => { const es = last([...flat, b]); return es.length === 1 && es[0].dir === 0; }));
  // 몸통이 범위의 9% 냐 11% 냐로 방향이 뒤집히면 안 된다: 오른 뒤 긴 아래꼬리(잠자리 도지 / 교수형), 내린 뒤 긴 위꼬리(비석 도지 / 역망치형)
  const way = (trend, bar) => run(trend, [bar]).filter((e) => ['dragonfly', 'gravestone', 'hammer', 'hangingMan', 'invertedHammer', 'shootingStar'].includes(e.id)).map((e) => `${e.id}${e.dir}`).join();
  check('오른 뒤: 몸통 9% 와 11% 의 방향이 같음', way('up', [100, 100.27, 97.27, 100.27]) === 'dragonfly-1' && way('up', [100, 100.33, 97.33, 100.33]) === 'hangingMan-1', `${way('up', [100, 100.27, 97.27, 100.27])} ${way('up', [100, 100.33, 97.33, 100.33])}`);
  check('내린 뒤: 몸통 9% 와 11% 의 방향이 같음', way('down', [100, 103, 100, 100.27]) === 'gravestone1' && way('down', [100, 103, 100, 100.33]) === 'invertedHammer1', `${way('down', [100, 103, 100, 100.27])} ${way('down', [100, 103, 100, 100.33])}`);
  // 샛별형: 셋째 봉이 갭으로 높게 출발해 절반을 넘겼어도 몸통이 0.6(평소의 절반쯤)이면 '긴 양봉'이 아니다
  yes('샛별형', 'down', [LONG_BLACK, [95.4, 95.6, 94.8, 95], [95.5, 99.2, 95.3, 99]], 'morningStar');
  no('샛별형 — 셋째 양봉의 몸통이 0.6', 'down', [LONG_BLACK, [95.4, 95.6, 94.8, 95], [98, 98.8, 97.8, 98.6]], 'morningStar');
  // 열흘 넘게 내린 뒤 큰 양봉 하나가 종가를 평균 위로 끌어올린 자리. 그 다음의 작은 음봉은 '상승 뒤'의 하락 잉태형이 아니다
  const slow = []; for (let k = 0; k < 20; k++) slow.push([102 - k * 0.1, 102.1 - k * 0.1, 101.8 - k * 0.1, 101.9 - k * 0.1]);
  const es = last([...slow, [100, 104.1, 99.9, 104], [103.5, 104.1, 102.9, 103]]);
  check('내린 뒤의 큰 양봉 다음에는 하락 잉태형·집게 천장이 없음', !es.some((e) => e.id === 'haramiBear' || e.id === 'tweezerTop'), show(es));
}

section('따로 쓴 규칙과 견주기');
{
  // 설명에 적힌 뜻만 보고 여기서 다시 쓴 규칙. 평균과 ATR 도 그 자리에서 더해 낸다(ATR 은 와일더 방식이라 앞에서부터 이어 간다).
  let n = 0; const diff = [];
  for (const b of [series(51, 4000, 0.01, 1, 0), series(52, 4000, 0.25, 1, 0.4), seriesRun(53, 4000, 0.25)]) {
    const { o, h, l, c } = b, N = c.length, avg = (f, i) => { let s = 0; for (let k = i - 9; k <= i; k++) s += f(k); return s / 10; }, sz = (k) => Math.abs(c[k] - o[k]), A = [];
    const tr = (i) => (i ? Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])) : h[0] - l[0]);
    const trend = (first) => { const j = first - 1; if (first < 14) return 0; const m = avg((k) => c[k], j), m3 = avg((k) => c[k], j - 3); return c[j] > m && m > m3 ? 1 : c[j] < m && m < m3 ? -1 : 0; };
    let sum = 0, at = NaN; for (let i = 0; i < N; i++) { if (i >= 1 && i <= 14) sum += tr(i); if (i === 14) at = sum / 14; else if (i > 14) at = (at * 13 + tr(i)) / 14; A.push(at); }
    const want = new Set(), put = (i, id) => want.add(`${i}:${id}`);
    for (let i = 14; i < N; i++) {
      const p = i - 1, q = i - 2, e = 0.1 * A[i], ep = 0.1 * (Number.isFinite(A[p]) ? A[p] : 0.01 * c[p]); if (!(h[i] > l[i])) continue;
      for (const s of [1, -1]) {   // 1: 오르는 쪽 모양, -1: 내리는 쪽 모양(값의 부호를 뒤집어 같은 글로 본다)
        const O = (k) => s * o[k], K = (k) => s * c[k], id = (a, z) => (s > 0 ? a : z), long = (k) => sz(k) > 1.2 * avg(sz, k - 1), t = -s * trend(p);
        if (t > 0 && K(p) < O(p)) {
          if (K(i) > O(i) && K(i) >= O(p) && O(i) - K(p) <= e && sz(i) > sz(p)) put(i, id('engulfingBull', 'engulfingBear'));
          if (long(p) && K(i) > K(p) && K(i) < O(p) && O(i) > K(p) - e && O(i) < O(p) + e && sz(i) < 0.6 * sz(p)) put(i, id('haramiBull', 'haramiBear'));
          if (long(p) && K(i) > O(i) && K(p) - O(i) > e && 2 * K(i) > O(p) + K(p) && K(i) < O(p)) put(i, id('piercing', 'darkCloud'));
        }
        if (i >= 16 && -s * trend(q) > 0 && K(q) < O(q) && long(q) && sz(p) < 0.5 * avg(sz, p - 1) && K(p) < K(q) && O(p) < K(q) + ep && K(i) > O(i) && long(i) && 2 * K(i) > O(q) + K(q)) put(i, id('morningStar', 'eveningStar'));
      }
    }
    const ids = ['engulfingBull', 'engulfingBear', 'haramiBull', 'haramiBear', 'piercing', 'darkCloud', 'morningStar', 'eveningStar'], got = new Set(candlePatterns(o, h, l, c).filter((e) => ids.includes(e.id)).map((e) => `${e.i}:${e.id}`));
    n += want.size; diff.push(...[...want].filter((x) => !got.has(x)).map((x) => `빠짐 ${x}`), ...[...got].filter((x) => !want.has(x)).map((x) => `더 나옴 ${x}`));
  }
  check('장악·잉태·관통·흑운·샛별·석별형이 따로 쓴 규칙과 같은 자리에 나옴', n > 400 && !diff.length, `${n}개 가운데 ${diff.length}개 다름: ${diff.slice(0, 5).join(', ')}`);
}

// ============================================================
section('위아래를 뒤집은 봉에서는 짝 모양이 같은 자리에 나오는가');
{
  // 값을 512 - 값으로 뒤집으면 고가와 저가, 양봉과 음봉, 상승과 하락이 서로 바뀐다. 짝이 있는 모양은 뒤집은 봉의 같은 자리에 짝이 나와야 한다.
  // (한쪽 조건의 부등호를 잘못 쓴 실수를 잡으려는 검사다. 0.25 단위 값이라 뒤집어도 계산 오차가 생기지 않는다.)
  let compared = 0, wrong = 0, vcompared = 0, vwrong = 0, first = '';
  const kinds = new Set();
  for (const [kind, args] of [['walk', [31, 6000, 0.25, 1, 0.3]], ['walk', [32, 6000, 0.25, 2, 0.6]], ['walk', [33, 6000, 0.5, 1.5, 0.1]], ['run', [44, 12000, 0.25]], ['run', [45, 12000, 0.5]]]) {
    const b = kind === 'run' ? seriesRun(...args) : series(...args), K = 512;
    const fo = b.o.map((v) => K - v), fh = b.l.map((v) => K - v), fl = b.h.map((v) => K - v), fc = b.c.map((v) => K - v);
    const A = candlePatterns(b.o, b.h, b.l, b.c, { traits: true }), Z = candlePatterns(fo, fh, fl, fc, { traits: true });
    const index = (list) => { const m = new Map(); for (const e of list) m.set(e.i + ':' + e.id, e); return m; };
    const mA = index(A), mZ = index(Z);
    const walk = (list, other) => {
      for (const e of list) {
        if (!TWIN[e.id]) continue;
        // 매트 홀드는 짝이 없고 상승 삼법형보다 먼저 읽는다. 그 자리는 견주지 않는다.
        if (e.id === 'fallingThreeMethods' && other.has(e.i + ':matHold')) continue;
        const m = other.get(e.i + ':' + TWIN[e.id]);
        compared++; kinds.add(e.id);
        if (!m) { wrong++; if (!first) first = `씨앗 ${args[0]} 봉 ${e.i} ${e.id} 의 짝 ${TWIN[e.id]} 이 없음`; continue; }
        if (e.variant && TWIN[e.variant]) { vcompared++; if (m.variant !== TWIN[e.variant]) { vwrong++; if (!first) first = `씨앗 ${args[0]} 봉 ${e.i} ${e.variant} 의 짝이 ${m.variant}`; } }
      }
    };
    walk(A, mZ); walk(Z, mA);
  }
  check('짝 모양이 같은 자리에 나옴', wrong === 0 && compared > 20000, `견준 것 ${compared}, 어긋난 것 ${wrong}. ${first}`);
  check('세부 이름도 짝끼리 맞음', vwrong === 0 && vcompared > 2000, `견준 것 ${vcompared}, 어긋난 것 ${vwrong}. ${first}`);
  const need = Object.keys(TWIN).filter((k) => CANDLE_PATTERNS[k] || CANDLE_TRAITS[k]), none = need.filter((k) => !kinds.has(k));
  check('짝이 있는 모양이 이 봉들에서 모두 한 번 이상 나옴', none.length === 0, none.join(', '));
  print(`    (뒤집어 견준 표시 ${compared}개, 세부 이름 ${vcompared}개)`);
}

print('');
if (fail) { print('실패한 검사:'); for (const f of failed) print('  ✗ ' + f); print(''); }
print(`캔들 모양 검사 결과: 통과 ${pass}건, 실패 ${fail}건 (목록 ${Object.keys(CANDLE_PATTERNS).length}가지 · 세부 이름 ${Object.keys(CANDLE_VARIANTS).length}가지 · 선택 표시 ${Object.keys(CANDLE_TRAITS).length}가지)`);
if (fail) throw new Error('캔들 모양 검사 실패');
