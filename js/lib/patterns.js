// 캔들 패턴, 지지·저항, 차트 패턴, 기술적 사건(신호) 찾기.
// 패턴 정의는 교과서적 정의를 단순화한 규칙이다(TA-Lib 의 CDL 함수와 수치 기준이 같지는 않다).
// 캔들 모양의 규칙은 널리 알려진 생김새 설명(Steve Nison, "Japanese Candlestick Charting Techniques";
// Gregory Morris, "Candlestick Charting Explained"; 히카케는 Dan Chesler, Active Trader 2004)을 보고 이 파일에서 새로 썼다.
// 만든 봉으로 하는 검사는 tests/patterns.mjs.
// 모든 판정은 그 봉까지의 자료만 쓴다(미래 봉을 보지 않는다). 예외: 스윙 고점·저점은 뒤쪽 봉이
// 있어야 확정되므로, 확정된 봉(i + right)을 '알게 된 시점'으로 따로 돌려준다.
import { sma, ema, rsi, macd, bollinger, atr, highest, lowest, supertrend, isNum, crossUp, crossDown } from './indicators.js';

export const CANDLE_PATTERNS = {
  doji: { name: '도지', dir: 0, desc: '시가와 종가가 거의 같음. 매수·매도 힘이 맞선 상태' },
  dragonfly: { name: '잠자리 도지', dir: 0, desc: '긴 아래꼬리 도지. 저가에서 되돌림. 내린 뒤에는 반등, 오른 뒤에는 되밀림으로 읽음' },
  gravestone: { name: '비석 도지', dir: 0, desc: '긴 위꼬리 도지. 고가에서 밀림. 내린 뒤에는 반등, 오른 뒤에는 되밀림으로 읽음' },
  hammer: { name: '망치형', dir: 1, desc: '하락 뒤 긴 아래꼬리. 반등 시도' },
  hangingMan: { name: '교수형', dir: -1, desc: '상승 뒤 긴 아래꼬리. 매도 압력 출현' },
  invertedHammer: { name: '역망치형', dir: 1, desc: '하락 뒤 긴 위꼬리. 매수 시도' },
  shootingStar: { name: '유성형', dir: -1, desc: '상승 뒤 긴 위꼬리. 고가 저항' },
  marubozuBull: { name: '장대 양봉', dir: 1, desc: '꼬리가 거의 없는 긴 양봉' },
  marubozuBear: { name: '장대 음봉', dir: -1, desc: '꼬리가 거의 없는 긴 음봉' },
  engulfingBull: { name: '상승 장악형', dir: 1, desc: '하락 뒤 양봉이 직전 음봉 몸통을 감쌈' },
  engulfingBear: { name: '하락 장악형', dir: -1, desc: '상승 뒤 음봉이 직전 양봉 몸통을 감쌈' },
  haramiBull: { name: '상승 잉태형', dir: 1, desc: '긴 음봉 몸통 안의 작은 봉' },
  haramiBear: { name: '하락 잉태형', dir: -1, desc: '긴 양봉 몸통 안의 작은 봉' },
  piercing: { name: '관통형', dir: 1, desc: '음봉 뒤 갭 하락 출발, 음봉 몸통 절반 위에서 마감' },
  darkCloud: { name: '흑운형', dir: -1, desc: '양봉 뒤 갭 상승 출발, 양봉 몸통 절반 아래에서 마감' },
  morningStar: { name: '샛별형', dir: 1, desc: '긴 음봉, 작은 봉, 긴 양봉의 3봉 반전' },
  eveningStar: { name: '석별형', dir: -1, desc: '긴 양봉, 작은 봉, 긴 음봉의 3봉 반전' },
  threeSoldiers: { name: '적삼병', dir: 1, desc: '연속 세 개의 긴 양봉' },
  threeCrows: { name: '흑삼병', dir: -1, desc: '연속 세 개의 긴 음봉' },
  tweezerTop: { name: '집게 천장', dir: -1, desc: '상승 뒤 두 봉의 고가가 거의 같음' },
  tweezerBottom: { name: '집게 바닥', dir: 1, desc: '하락 뒤 두 봉의 저가가 거의 같음' },
  threeInsideUp: { name: '상승 잉태 확인형', dir: 1, desc: '상승 잉태형 뒤 더 높은 종가' },
  threeInsideDown: { name: '하락 잉태 확인형', dir: -1, desc: '하락 잉태형 뒤 더 낮은 종가' },
  threeOutsideUp: { name: '상승 장악 확인형', dir: 1, desc: '상승 장악형 뒤 더 높은 종가' },
  threeOutsideDown: { name: '하락 장악 확인형', dir: -1, desc: '하락 장악형 뒤 더 낮은 종가' },
  // ---- 2차로 더한 모양. 설명 끝의 괄호는 영어 이름
  closingMarubozuBull: { name: '종가 장대 양봉', dir: 1, desc: '긴 양봉이 고가에서 마감, 위꼬리 없음 (Closing Marubozu)' },
  closingMarubozuBear: { name: '종가 장대 음봉', dir: -1, desc: '긴 음봉이 저가에서 마감, 아래꼬리 없음 (Closing Marubozu)' },
  beltHoldBull: { name: '상승 샅바형', dir: 1, desc: '하락 뒤 저가에서 출발해 길게 오른 양봉, 아래꼬리 없음 (Belt Hold)' },
  beltHoldBear: { name: '하락 샅바형', dir: -1, desc: '상승 뒤 고가에서 출발해 길게 내린 음봉, 위꼬리 없음 (Belt Hold)' },
  dojiStarBull: { name: '상승 도지 별형', dir: 1, desc: '하락 중 긴 음봉 아래로 갭을 두고 뜬 도지 (Doji Star)' },
  dojiStarBear: { name: '하락 도지 별형', dir: -1, desc: '상승 중 긴 양봉 위로 갭을 두고 뜬 도지 (Doji Star)' },
  matchingLow: { name: '같은 종가 바닥형', dir: 1, desc: '하락 중 긴 음봉 뒤, 그 종가보다 높게 출발한 음봉이 거의 같은 종가에 마감. 바닥 지지 (Matching Low)' },
  onNeck: { name: '걸침형', dir: -1, desc: '긴 음봉 뒤 갭 하락한 양봉이 음봉의 저가 근처에서 마감. 하락 지속 (On-Neck)' },
  inNeck: { name: '진입형', dir: -1, desc: '긴 음봉 뒤 갭 하락한 양봉이 음봉의 종가 언저리에서 마감. 하락 지속 (In-Neck)' },
  thrusting: { name: '공격형', dir: -1, desc: '긴 음봉 뒤 양봉이 음봉 몸통 안으로 들어갔지만 절반을 못 넘김. 하락 지속 (Thrusting)' },
  counterattackBull: { name: '상승 반격형', dir: 1, desc: '긴 음봉 뒤 크게 낮게 출발한 긴 양봉이 같은 종가까지 되돌림 (Counterattack)' },
  counterattackBear: { name: '하락 반격형', dir: -1, desc: '긴 양봉 뒤 크게 높게 출발한 긴 음봉이 같은 종가까지 되돌림 (Counterattack)' },
  separatingLinesBull: { name: '상승 갈림길형', dir: 1, desc: '상승 중 음봉 뒤, 그 종가에서 떨어져 같은 시가로 되돌아가 출발한 긴 양봉. 상승 지속 (Separating Lines)' },
  separatingLinesBear: { name: '하락 갈림길형', dir: -1, desc: '하락 중 양봉 뒤, 그 종가에서 떨어져 같은 시가로 되돌아가 출발한 긴 음봉. 하락 지속 (Separating Lines)' },
  triStarBull: { name: '상승 세 별형', dir: 1, desc: '도지 셋, 가운데 도지가 아래로 떨어져 있음 (Tri-Star)' },
  triStarBear: { name: '하락 세 별형', dir: -1, desc: '도지 셋, 가운데 도지가 위로 떨어져 있음 (Tri-Star)' },
  twoCrows: { name: '까마귀형', dir: -1, desc: '긴 양봉 위로 갭 상승한 음봉, 이어 양봉 몸통 안까지 내려온 음봉 (Two Crows)' },
  upsideGapTwoCrows: { name: '상승 갭 까마귀형', dir: -1, desc: '긴 양봉 위로 갭 상승한 음봉을 더 큰 음봉이 감쌈, 갭은 남음 (Upside Gap Two Crows)' },
  tasukiGapUp: { name: '상승 타스키 갭', dir: 1, desc: '갭 상승한 양봉 뒤 음봉이 갭 안에서 마감, 갭을 메우지 못함. 상승 지속 (Tasuki Gap)' },
  tasukiGapDown: { name: '하락 타스키 갭', dir: -1, desc: '갭 하락한 음봉 뒤 양봉이 갭 안에서 마감, 갭을 메우지 못함. 하락 지속 (Tasuki Gap)' },
  gapThreeMethodsUp: { name: '상승 갭 삼법형', dir: 1, desc: '갭 상승한 두 양봉 뒤 음봉이 갭을 메움. 상승 지속으로 읽음 (Upside Gap Three Methods)' },
  gapThreeMethodsDown: { name: '하락 갭 삼법형', dir: -1, desc: '갭 하락한 두 음봉 뒤 양봉이 갭을 메움. 하락 지속으로 읽음 (Downside Gap Three Methods)' },
  sideBySideWhiteUp: { name: '상승 나란히형', dir: 1, desc: '갭 상승 뒤 시가와 크기가 비슷한 양봉 둘. 상승 지속 (Side-by-Side White Lines)' },
  sideBySideWhiteDown: { name: '하락 나란히형', dir: -1, desc: '갭 하락 뒤 시가와 크기가 비슷한 양봉 둘. 하락 지속 (Side-by-Side White Lines)' },
  stickSandwich: { name: '샌드위치형', dir: 1, desc: '음봉·양봉·음봉, 두 음봉의 종가가 같음. 바닥 지지 (Stick Sandwich)' },
  advanceBlock: { name: '상승 둔화형', dir: -1, desc: '세 양봉의 몸통이 점점 줄고 위꼬리가 길어짐 (Advance Block)' },
  stalledPattern: { name: '상승 주춤형', dir: -1, desc: '긴 양봉 둘 뒤 그 종가 위에 얹힌 작은 양봉 (Stalled Pattern)' },
  threeStarsInSouth: { name: '남쪽 세 별형', dir: 1, desc: '점점 작아지는 세 음봉, 저가가 높아짐. 하락 힘 약화 (Three Stars in the South)' },
  uniqueThreeRiver: { name: '삼천 바닥형', dir: 1, desc: '긴 음봉, 새 저가를 찍고 되돌린 음봉, 작은 양봉 (Unique Three River Bottom)' },
  threeLineStrikeBull: { name: '세 양봉 뒤 삼선 반격', dir: 0, desc: '오르는 세 양봉을 긴 음봉 하나가 모두 되돌림. 해석이 엇갈려 방향을 매기지 않음 (Three-Line Strike)' },
  threeLineStrikeBear: { name: '세 음봉 뒤 삼선 반격', dir: 0, desc: '내리는 세 음봉을 긴 양봉 하나가 모두 되돌림. 해석이 엇갈려 방향을 매기지 않음 (Three-Line Strike)' },
  concealingBabySwallow: { name: '어린 제비 감춤형', dir: 1, desc: '꼬리 없는 음봉 둘, 갭 하락한 음봉, 그것을 통째로 감싼 음봉 (Concealing Baby Swallow)' },
  risingThreeMethods: { name: '상승 삼법형', dir: 1, desc: '긴 양봉, 그 범위 안의 작은 봉 셋, 다시 긴 양봉. 상승 지속 (Rising Three Methods)' },
  fallingThreeMethods: { name: '하락 삼법형', dir: -1, desc: '긴 음봉, 그 범위 안의 작은 봉 셋, 다시 긴 음봉. 하락 지속 (Falling Three Methods)' },
  matHold: { name: '매트 홀드형', dir: 1, desc: '긴 양봉 위로 갭 상승한 작은 봉 셋이 버틴 뒤 새 고가로 마감. 상승 지속 (Mat Hold)' },
  ladderBottom: { name: '사다리 바닥형', dir: 1, desc: '내리는 음봉 넷(넷째는 위꼬리) 뒤 갭 상승한 양봉 (Ladder Bottom)' },
  breakawayBull: { name: '상승 이탈형', dir: 1, desc: '갭 하락으로 이어진 하락 끝에 긴 양봉이 첫 갭 안으로 되돌림 (Breakaway)' },
  breakawayBear: { name: '하락 이탈형', dir: -1, desc: '갭 상승으로 이어진 상승 끝에 긴 음봉이 첫 갭 안으로 되돌림 (Breakaway)' },
  hikkakeBull: { name: '상승 히카케', dir: 1, desc: '안쪽 봉 뒤 아래로 속임 이탈, 3봉 안에 안쪽 봉 고가 위로 마감 (Hikkake)' },
  hikkakeBear: { name: '하락 히카케', dir: -1, desc: '안쪽 봉 뒤 위로 속임 이탈, 3봉 안에 안쪽 봉 저가 아래로 마감 (Hikkake)' },
};

// 기존 모양의 세부 꼴. 따로 세지 않고, 그 모양이 나온 봉의 이름만 세부 이름으로 바꾼다(id 는 of 에 적힌 것 그대로, variant 에 세부 id).
// 같은 봉에 '잉태형'과 '십자 잉태형'이 겹쳐 나와 두 번 세는 일을 막으려는 것이다.
export const CANDLE_VARIANTS = {
  longLeggedDoji: { name: '긴 다리 도지', of: ['doji'], desc: '위아래 꼬리가 모두 긴 도지 (Long-Legged Doji)' },
  rickshawMan: { name: '인력거꾼 도지', of: ['doji'], desc: '위아래 꼬리가 길고 길이가 비슷한 도지 (Rickshaw Man)' },
  takuri: { name: '타쿠리형', of: ['hammer', 'dragonfly'], desc: '하락 뒤 아래꼬리가 범위의 3/4 을 넘는 봉 (Takuri)' },
  haramiCrossBull: { name: '상승 십자 잉태형', of: ['haramiBull'], desc: '긴 음봉 몸통 안의 도지 (Harami Cross)' },
  haramiCrossBear: { name: '하락 십자 잉태형', of: ['haramiBear'], desc: '긴 양봉 몸통 안의 도지 (Harami Cross)' },
  homingPigeon: { name: '집비둘기형', of: ['haramiBull'], desc: '긴 음봉 몸통 안의 작은 음봉 (Homing Pigeon)' },
  morningDojiStar: { name: '도지 샛별형', of: ['morningStar'], desc: '가운데 봉이 도지인 샛별형 (Morning Doji Star)' },
  eveningDojiStar: { name: '도지 석별형', of: ['eveningStar'], desc: '가운데 봉이 도지인 석별형 (Evening Doji Star)' },
  abandonedBabyBull: { name: '상승 버려진 아기형', of: ['morningStar'], desc: '가운데 도지가 양옆 봉과 꼬리까지 떨어져 있는 샛별형 (Abandoned Baby)' },
  abandonedBabyBear: { name: '하락 버려진 아기형', of: ['eveningStar'], desc: '가운데 도지가 양옆 봉과 꼬리까지 떨어져 있는 석별형 (Abandoned Baby)' },
  identicalThreeCrows: { name: '동일 흑삼병', of: ['threeCrows'], desc: '세 음봉이 저마다 앞 봉의 종가 언저리에서 출발 (Identical Three Crows)' },
  kickingBull: { name: '상승 박차형', of: ['marubozuBull'], desc: '장대 음봉 뒤 갭 상승한 장대 양봉 (Kicking)' },
  kickingBear: { name: '하락 박차형', of: ['marubozuBear'], desc: '장대 양봉 뒤 갭 하락한 장대 음봉 (Kicking)' },
  hikkakeModBull: { name: '상승 변형 히카케', of: ['hikkakeBull'], desc: '안쪽 봉이 두 번 이어지고 첫 안쪽 봉이 저가 근처에서 마감한 히카케 (Modified Hikkake)' },
  hikkakeModBear: { name: '하락 변형 히카케', of: ['hikkakeBear'], desc: '안쪽 봉이 두 번 이어지고 첫 안쪽 봉이 고가 근처에서 마감한 히카케 (Modified Hikkake)' },
};

// 봉 하나의 생김새. 자주 나와서 candlePatterns(…, { traits: true }) 로 부를 때만 돌려준다(방향 없음).
export const CANDLE_TRAITS = {
  spinningTop: { name: '팽이형', desc: '작은 몸통, 위아래 꼬리가 몸통보다 김 (Spinning Top)' },
  highWave: { name: '높은 물결형', desc: '작은 몸통, 위아래 꼬리가 몸통의 두 배를 넘음 (High Wave)' },
  longLineBull: { name: '긴 양봉', desc: '몸통이 평소보다 길고 범위의 70% 를 넘는 양봉 (Long Line)' },
  longLineBear: { name: '긴 음봉', desc: '몸통이 평소보다 길고 범위의 70% 를 넘는 음봉 (Long Line)' },
  shortLineBull: { name: '짧은 양봉', desc: '몸통도 꼬리도 짧은 양봉 (Short Line)' },
  shortLineBear: { name: '짧은 음봉', desc: '몸통도 꼬리도 짧은 음봉 (Short Line)' },
};

// 캔들 패턴 찾기. 돌려주는 값: [{ i, id, name, dir }] (봉 순서대로. 같은 봉에서는 2차로 더한 모양이 먼저, 처음부터 있던 25가지가 뒤)
// - 기존 모양의 세부 꼴(CANDLE_VARIANTS)이면 id 는 그대로 두고 name 만 세부 이름으로 바꾸며 variant 에 세부 id 를 적는다.
// - opts.traits 가 참이면 봉 하나의 생김새(CANDLE_TRAITS)도 { trait: true } 를 붙여 함께 돌려준다.
// - 여러 봉으로 된 모양은 마지막 봉에 표시한다. 직전 추세는 모양의 첫 봉 바로 앞까지만 보고 정한다. 첫 봉까지 넣으면 큰 봉 하나가 종가를
//   10봉 평균 너머로 끌고 가, 열흘을 내린 뒤에도 '상승 뒤'의 모양이 나온다.
// - 시가를 앞 봉의 종가와 견주는 조건에는 허용 폭(ATR 의 0.1배)을 둔다. 쉬지 않는 시장(가상자산)은 시가가 앞 종가와 거의 같아, 그냥 견주면 값의 끝자리가 결과를 정한다.
//   '앞 종가 안쪽에서 출발'은 그만큼 넘어도 되고, '갭을 두고 출발'은 그만큼 넘게 떨어져야 한다.
// - 방향(dir)은 목록의 것과 같다. 잠자리·비석 도지만 앞선 추세로 정한다: 내린 뒤면 1, 오른 뒤면 -1, 추세가 없으면 0.
export function candlePatterns(o, h, l, c, opts = {}) {
  const len = c.length, out = [], marks = new Array(len), traits = !!(opts && opts.traits);
  const body = c.map((v, i) => Math.abs(v - o[i])), range = h.map((v, i) => v - l[i]);
  const upper = h.map((v, i) => v - Math.max(o[i], c[i])), lower = l.map((v, i) => Math.min(o[i], c[i]) - v);
  const avgBody = sma(body, 10), avgRange = sma(range, 10), ma = sma(c, 10), a = atr(h, l, c, 14);
  const bull = (i) => c[i] > o[i], bear = (i) => c[i] < o[i];
  const longBody = (i) => isNum(avgBody[i - 1]) && body[i] > 1.2 * avgBody[i - 1];
  const smallBody = (i) => isNum(avgBody[i - 1]) && body[i] < 0.5 * avgBody[i - 1];
  // 직전 추세: 직전 종가가 10일 평균 위/아래이고 평균 자체도 같은 방향으로 움직였는가
  const upTrend = (i) => i >= 14 && c[i - 1] > ma[i - 1] && ma[i - 1] > ma[i - 4];
  const downTrend = (i) => i >= 14 && c[i - 1] < ma[i - 1] && ma[i - 1] < ma[i - 4];
  const top = (k) => Math.max(o[k], c[k]), bot = (k) => Math.min(o[k], c[k]), half = (k) => (o[k] + c[k]) / 2;
  const dojiAt = (k) => range[k] > 0 && body[k] <= 0.1 * range[k];
  const tolAt = (k) => (isNum(a[k]) ? 0.1 * a[k] : 0.001 * c[k]);            // '거의 같다'의 허용 폭
  const solid = (k) => body[k] >= 0.6 * range[k] && isNum(avgBody[k - 1]) && body[k] > 0.8 * avgBody[k - 1];
  const maru = (k) => range[k] > 0 && body[k] >= 0.95 * range[k] && longBody(k);
  const blackMaru = (k) => bear(k) && range[k] > 0 && body[k] >= 0.9 * range[k];   // 꼬리가 거의 없는 음봉
  let cur = [], fresh = [];                                                  // 이번 봉에서 나온 것: 처음부터 있던 모양, 2차로 더한 모양
  const put = (list, i, id, variant, dir) => {
    if (!id) return;
    const d = CANDLE_PATTERNS[id], v = variant ? CANDLE_VARIANTS[variant] : null; if (dir == null) dir = d.dir;
    list.push(v ? { i, id, name: v.name, dir, variant } : { i, id, name: d.name, dir });
    (marks[i] || (marks[i] = new Set())).add(id);
  };
  const add = (i, id, variant = null, dir = null) => put(cur, i, id, variant, dir), addNew = (i, id, variant = null) => put(fresh, i, id, variant);
  const had = (k, id) => marks[k] !== undefined && marks[k].has(id);

  for (let i = 14; i < len; i++) {
    if (!(range[i] > 0)) continue;
    cur = []; fresh = [];
    const b = body[i], r = range[i], up = upper[i], lo = lower[i], dT = downTrend(i), uT = upTrend(i);
    const isDoji = b <= 0.1 * r;
    const dragon = isDoji && lo >= 0.6 * r && up <= 0.1 * r, grave = isDoji && !dragon && up >= 0.6 * r && lo <= 0.1 * r;
    const takuri = dT && lo >= 0.75 * r && up <= 0.05 * r ? 'takuri' : null;
    if (isDoji) {
      const turn = dT ? 1 : uT ? -1 : 0;                                        // 같은 생김새의 망치형·교수형, 역망치형·유성형과 방향이 같아야 한다
      if (dragon) add(i, 'dragonfly', takuri, turn);
      else if (grave) add(i, 'gravestone', null, turn);
      else add(i, 'doji', up >= 0.3 * r && lo >= 0.3 * r ? (Math.abs(up - lo) <= 0.1 * r ? 'rickshawMan' : 'longLeggedDoji') : null);
    } else {
      if (lo >= 2 * b && up <= 0.3 * b) add(i, dT ? 'hammer' : uT ? 'hangingMan' : null, dT ? takuri : null);
      if (up >= 2 * b && lo <= 0.3 * b) add(i, dT ? 'invertedHammer' : uT ? 'shootingStar' : null);
      if (b >= 0.95 * r && longBody(i)) {
        // 박차형: 반대 색 장대 봉 뒤 꼬리까지 벌어진 갭
        const kick = maru(i - 1) && (bull(i) ? bear(i - 1) && l[i] > h[i - 1] : bull(i - 1) && h[i] < l[i - 1]);
        add(i, bull(i) ? 'marubozuBull' : 'marubozuBear', kick ? (bull(i) ? 'kickingBull' : 'kickingBear') : null);
      } else if (longBody(i) && b >= 0.7 * r) {
        // 한쪽 꼬리만 없는 긴 봉: 종가 쪽이 없으면 종가 장대, 시가 쪽이 없으면(추세를 거스를 때) 샅바형
        const openSide = bull(i) ? lo : up, closeSide = bull(i) ? up : lo;
        if (closeSide <= 0.05 * r && openSide > 0.05 * r) addNew(i, bull(i) ? 'closingMarubozuBull' : 'closingMarubozuBear');
        else if (openSide <= 0.05 * r && closeSide > 0.05 * r) addNew(i, bull(i) ? (dT ? 'beltHoldBull' : null) : uT ? 'beltHoldBear' : null);
      }
    }
    const p = i - 1, tol = tolAt(i), dTp = downTrend(p), uTp = upTrend(p);
    // 2봉 패턴
    const engBull = dTp && bear(p) && bull(i) && o[i] - c[p] <= tol && c[i] >= o[p] && b > body[p];
    const engBear = uTp && bull(p) && bear(i) && c[p] - o[i] <= tol && c[i] <= o[p] && b > body[p];
    if (engBull) add(i, 'engulfingBull');
    if (engBear) add(i, 'engulfingBear');
    const inside = c[i] < top(p) && c[i] > bot(p) && o[i] - top(p) < tol && bot(p) - o[i] < tol;   // 종가는 앞 몸통 안, 시가는 끝에서 허용 폭까지
    const harBull = dTp && bear(p) && longBody(p) && inside && b < 0.6 * body[p];
    const harBear = uTp && bull(p) && longBody(p) && inside && b < 0.6 * body[p];
    if (harBull) add(i, 'haramiBull', isDoji ? 'haramiCrossBull' : bear(i) ? 'homingPigeon' : null);
    if (harBear) add(i, 'haramiBear', isDoji ? 'haramiCrossBear' : null);
    if (dTp && bear(p) && longBody(p) && bull(i) && c[p] - o[i] > tol && c[i] > (o[p] + c[p]) / 2 && c[i] < o[p]) add(i, 'piercing');
    if (uTp && bull(p) && longBody(p) && bear(i) && o[i] - c[p] > tol && c[i] < (o[p] + c[p]) / 2 && c[i] > o[p]) add(i, 'darkCloud');
    if (uTp && bull(p) && bear(i) && Math.abs(h[i] - h[p]) <= tol) add(i, 'tweezerTop');
    if (dTp && bear(p) && bull(i) && Math.abs(l[i] - l[p]) <= tol) add(i, 'tweezerBottom');
    // 2봉 패턴(2차)
    if (dTp && bear(p) && longBody(p)) {
      if (isDoji && c[p] - top(i) > tol) addNew(i, 'dojiStarBull');
      if (bear(i) && !isDoji && o[i] < o[p] && o[i] - c[p] > tol && c[i] <= c[p] && c[p] - c[i] <= tol) addNew(i, 'matchingLow');
      if (bull(i) && !isDoji) {
        // 긴 음봉 뒤 양봉이 어디서 마감했나: 같은 종가까지 온 긴 양봉(반격) / 음봉의 저가 근처(걸침) / 종가 언저리(진입) / 몸통 절반 아래(공격). 절반을 넘으면 관통형.
        // 걸침·진입·공격형은 음봉의 저가보다 뚜렷이(허용 폭보다 더) 낮게 출발해야 한다.
        const pen = (c[i] - c[p]) / body[p], gapDown = o[i] < l[p] - tol;
        if (longBody(i) && Math.abs(c[i] - c[p]) <= tol) addNew(i, 'counterattackBull');
        else if (gapDown && Math.abs(c[i] - l[p]) <= tol) addNew(i, 'onNeck');
        else if (gapDown && c[i] >= c[p] - tol && pen <= 0.1) addNew(i, 'inNeck');
        else if (gapDown && pen > 0.1 && c[i] <= half(p)) addNew(i, 'thrusting');
      }
    }
    if (uTp && bull(p) && longBody(p)) {
      if (isDoji && bot(i) - c[p] > tol) addNew(i, 'dojiStarBear');
      if (bear(i) && !isDoji && longBody(i) && Math.abs(c[i] - c[p]) <= tol) addNew(i, 'counterattackBear');
    }
    // 갈림길형: 앞 봉의 시가로 되돌아가 출발한다. 앞 봉의 종가와는 허용 폭보다 더 떨어져 있어야 한다
    // (갭이 없는 24시간 시장에서, 몸통이 거의 없는 봉 뒤에 온 긴 봉을 갈림길형으로 잡지 않으려는 것). 같은 종가 바닥형의 둘째 봉 시가도 같은 까닭이다.
    if (uTp && bear(p) && bull(i) && longBody(i) && Math.abs(o[i] - o[p]) <= tol && o[i] - c[p] > tol) addNew(i, 'separatingLinesBull');
    if (dTp && bull(p) && bear(i) && longBody(i) && Math.abs(o[i] - o[p]) <= tol && c[p] - o[i] > tol) addNew(i, 'separatingLinesBear');
    // 3봉 패턴
    const q = i - 2, dTq = downTrend(q), uTq = upTrend(q), tp = tolAt(p);
    const mStar = dTq && bear(q) && longBody(q) && smallBody(p) && c[p] < c[q] && o[p] - c[q] < tp && bull(i) && longBody(i) && c[i] > (o[q] + c[q]) / 2;
    const eStar = uTq && bull(q) && longBody(q) && smallBody(p) && c[p] > c[q] && c[q] - o[p] < tp && bear(i) && longBody(i) && c[i] < (o[q] + c[q]) / 2;
    if (mStar) add(i, 'morningStar', dojiAt(p) ? (h[p] < l[q] && l[i] > h[p] ? 'abandonedBabyBull' : 'morningDojiStar') : null);
    if (eStar) add(i, 'eveningStar', dojiAt(p) ? (l[p] > h[q] && h[i] < l[p] ? 'abandonedBabyBear' : 'eveningDojiStar') : null);
    if (bull(q) && bull(p) && bull(i) && solid(q) && solid(p) && solid(i) && c[p] > c[q] && c[i] > c[p] &&
        o[p] > o[q] && o[p] - c[q] < tp && o[i] > o[p] && o[i] - c[p] < tol) add(i, 'threeSoldiers');
    if (bear(q) && bear(p) && bear(i) && solid(q) && solid(p) && solid(i) && c[p] < c[q] && c[i] < c[p] &&
        o[p] < o[q] && c[q] - o[p] < tp && o[i] < o[p] && c[p] - o[i] < tol) add(i, 'threeCrows', o[p] - c[q] <= tp && o[i] - c[p] <= tol ? 'identicalThreeCrows' : null);
    // 확인형: 직전 봉에서 잉태/장악이 났고 이번 봉이 그 방향으로 더 나아감
    if (bull(i) && c[i] > c[p] && had(p, 'haramiBull') && c[i] > o[q]) add(i, 'threeInsideUp');
    if (bear(i) && c[i] < c[p] && had(p, 'haramiBear') && c[i] < o[q]) add(i, 'threeInsideDown');
    if (bull(i) && c[i] > c[p] && had(p, 'engulfingBull')) add(i, 'threeOutsideUp');
    if (bear(i) && c[i] < c[p] && had(p, 'engulfingBear')) add(i, 'threeOutsideDown');
    // 3봉 패턴(2차)
    if (isDoji && dojiAt(p) && dojiAt(q)) {
      if (dTq && bot(q) - top(p) > tp && bot(i) - top(p) > tol) addNew(i, 'triStarBull');
      else if (uTq && bot(p) - top(q) > tp && bot(p) - top(i) > tol) addNew(i, 'triStarBear');
    }
    if (uTq && bull(q) && longBody(q) && bear(p) && c[p] > c[q] && bear(i)) {
      // 긴 양봉 위로 떠서 마감한 음봉 뒤의 음봉: 양봉 몸통 안까지 내려오면 까마귀형, 앞 음봉을 감싸되 갭이 남으면 상승 갭 까마귀형
      if (o[i] < o[p] && c[p] - o[i] < tol && c[i] < c[q] && c[i] > o[q] && !eStar) addNew(i, 'twoCrows');
      else if (o[i] > o[p] && c[i] < c[p] && c[i] > c[q]) addNew(i, 'upsideGapTwoCrows');
    }
    const alike = Math.abs(o[i] - o[p]) <= tol && Math.abs(b - body[p]) <= 0.25 * Math.max(b, body[p]);   // 시가와 몸통 크기가 비슷한 두 봉
    if (uTq && bull(q) && bull(p) && l[p] > h[q]) {                          // 꼬리까지 벌어진 갭 상승
      if (bear(i) && o[i] < c[p] && o[i] > o[p]) {
        if (c[i] < o[p] && c[i] > h[q]) addNew(i, 'tasukiGapUp');
        else if (c[i] < c[q] && c[i] > o[q]) addNew(i, 'gapThreeMethodsUp');
      } else if (bull(i) && l[i] > h[q] && alike) addNew(i, 'sideBySideWhiteUp');
    }
    if (dTq && bear(q) && bear(p) && h[p] < l[q] && bull(i) && o[i] > c[p] && o[i] < o[p]) {   // 꼬리까지 벌어진 갭 하락
      if (c[i] > o[p] && c[i] < l[q]) addNew(i, 'tasukiGapDown');
      else if (c[i] > c[q] && c[i] < o[q]) addNew(i, 'gapThreeMethodsDown');
    }
    if (dTq && bear(q) && bull(p) && bull(i) && h[p] < l[q] && h[i] < l[q] && alike) addNew(i, 'sideBySideWhiteDown');
    if (dTq && bear(q) && bull(p) && bear(i) && c[q] - l[p] < tp && c[p] - o[i] < tol && Math.abs(c[i] - c[q]) <= tol) addNew(i, 'stickSandwich');
    if (uTq && bull(q) && bull(p) && bull(i) && longBody(q) && c[p] > c[q] && c[i] > c[p] && o[p] > o[q] && o[i] > o[p]) {
      // 긴 양봉 둘 뒤 그 종가 위에 얹힌 작은 양봉이면 주춤형, 몸통이 줄고 위꼬리가 길어지면 둔화형
      if (longBody(p) && o[p] - c[q] <= tp && smallBody(i) && c[p] - o[i] <= tol) addNew(i, 'stalledPattern');
      else if (o[p] - c[q] <= tp && o[i] - c[p] <= tol && body[p] < body[q] && b < body[p] && upper[p] > upper[q] && up > upper[p] && !solid(i)) addNew(i, 'advanceBlock');
    }
    if (dTq && bear(q) && bear(p) && bear(i) && longBody(q) && lower[q] >= 0.3 * range[q] && body[p] < body[q] && l[p] > l[q] && h[p] <= h[q] && lower[p] > 0 &&
        b < body[p] && up <= 0.05 * r && lo <= 0.05 * r && h[i] <= h[p] && l[i] >= l[p] && !had(i, 'threeCrows')) addNew(i, 'threeStarsInSouth');
    if (dTq && bear(q) && longBody(q) && bear(p) && o[p] <= o[q] && c[p] >= c[q] && l[p] < l[q] && lower[p] >= body[p] &&
        bull(i) && smallBody(i) && c[i] < c[p] && o[i] >= l[p]) addNew(i, 'uniqueThreeRiver');
    // 4봉 패턴(2차)
    const r3 = i - 3;
    if (upTrend(r3) && bull(r3) && bull(q) && bull(p) && c[q] > c[r3] && c[p] > c[q] && o[q] > o[r3] && o[p] > o[q] && bear(i) && c[p] - o[i] <= tol && c[i] < o[r3]) addNew(i, 'threeLineStrikeBull');
    if (downTrend(r3) && bear(r3) && bear(q) && bear(p) && c[q] < c[r3] && c[p] < c[q] && o[q] < o[r3] && o[p] < o[q] && bull(i) && o[i] - c[p] <= tol && c[i] > o[r3]) addNew(i, 'threeLineStrikeBear');
    if (downTrend(r3) && blackMaru(r3) && blackMaru(q) && c[q] < c[r3] && bear(p) && c[q] - o[p] > tp && h[p] > c[q] && bear(i) && o[i] > h[p] && c[i] < l[p]) addNew(i, 'concealingBabySwallow');
    // 5봉 패턴(2차): 첫 봉 f, 가운데 세 봉 m1·q·p, 마지막 봉 i
    const f = i - 4, m1 = i - 3, dTf = downTrend(f), uTf = upTrend(f), tm = tolAt(m1), hi3 = Math.max(h[m1], h[q], h[p]), lo3 = Math.min(l[m1], l[q], l[p]);
    const smallMid = body[m1] < 0.5 * body[f] && body[q] < 0.5 * body[f] && body[p] < 0.5 * body[f];
    if (uTf && bull(f) && longBody(f) && smallMid && c[p] < c[m1] && bull(i) && c[p] - o[i] < tol) {
      // 작은 봉 셋이 첫 양봉의 종가 위에 떠서 버티다 새 고가로 마감하면 매트 홀드, 첫 양봉의 범위 안에서 쉬다 그 종가를 넘기면 상승 삼법
      if (bot(m1) - c[f] > tm && lo3 > o[f] && c[i] > hi3) addNew(i, 'matHold');
      else if (hi3 <= h[f] && lo3 >= l[f] && longBody(i) && c[i] > c[f]) addNew(i, 'risingThreeMethods');
    }
    if (dTf && bear(f) && longBody(f) && smallMid && c[p] > c[m1] && bear(i) && hi3 <= h[f] && lo3 >= l[f] && longBody(i) && c[i] < c[f] && o[i] - c[p] < tol) addNew(i, 'fallingThreeMethods');
    if (dTf && bear(f) && bear(m1) && bear(q) && o[m1] < o[f] && c[m1] < c[f] && o[q] < o[m1] && c[q] < c[m1] &&
        bear(p) && c[p] < c[q] && upper[p] >= 0.25 * range[p] && bull(i) && o[i] > o[p] && c[i] > h[p]) addNew(i, 'ladderBottom');
    if (dTf && bear(f) && longBody(f) && bear(m1) && c[f] - o[m1] > tm && c[q] < c[m1] && bear(p) && c[p] < c[q] && bull(i) && longBody(i) && c[i] > o[m1] && c[i] < c[f]) addNew(i, 'breakawayBull');
    if (uTf && bull(f) && longBody(f) && bull(m1) && o[m1] - c[f] > tm && c[q] > c[m1] && bull(p) && c[p] > c[q] && bear(i) && longBody(i) && c[i] < o[m1] && c[i] > c[f]) addNew(i, 'breakawayBear');
    // 히카케: 안쪽 봉(k) → 속임 이탈 봉(k+1) → 그 뒤 3봉 안에 안쪽 봉의 고가(저가)를 넘는 마감. 확인된 봉에 한 번만 표시한다.
    for (let m = 1; m <= 3; m++) {
      const fb = i - m, k = fb - 1, mo = k - 1;                              // 속임 이탈 봉, 안쪽 봉, 어미 봉
      if (!(h[k] < h[mo] && l[k] > l[mo])) continue;
      const dn = h[fb] < h[k] && l[fb] < l[k], upB = h[fb] > h[k] && l[fb] > l[k];
      if (!dn && !upB) continue;
      let early = false;
      for (let j = fb + 1; j < i; j++) if (dn ? c[j] > h[k] : c[j] < l[k]) early = true;
      if (early) continue;
      // 변형: 어미 봉도 그 앞 봉의 안쪽 봉이고, 범위의 아래(위) 1/4 에서 마감
      const dbl = h[mo] < h[mo - 1] && l[mo] > l[mo - 1];
      if (dn && c[i] > h[k] && !had(i, 'hikkakeBull')) addNew(i, 'hikkakeBull', dbl && c[mo] <= l[mo] + 0.25 * range[mo] ? 'hikkakeModBull' : null);
      else if (upB && c[i] < l[k] && !had(i, 'hikkakeBear')) addNew(i, 'hikkakeBear', dbl && c[mo] >= h[mo] - 0.25 * range[mo] ? 'hikkakeModBear' : null);
    }
    if (traits && !isDoji) {
      const t = smallBody(i) && up >= 2 * b && lo >= 2 * b ? 'highWave' : smallBody(i) && up > b && lo > b ? 'spinningTop'
        : longBody(i) && b >= 0.7 * r ? (bull(i) ? 'longLineBull' : 'longLineBear')
        : smallBody(i) && up <= b && lo <= b && isNum(avgRange[i - 1]) && r < 0.75 * avgRange[i - 1] ? (bull(i) ? 'shortLineBull' : 'shortLineBear') : null;
      if (t) out.push({ i, id: t, name: CANDLE_TRAITS[t].name, dir: 0, trait: true });
    }
    for (const e of fresh) out.push(e);
    for (const e of cur) out.push(e);
  }
  return out;
}

// 스윙 고점·저점: 앞뒤 left/right 개 봉보다 높은(낮은) 봉. knownAt = 확정을 알 수 있는 봉.
// 같은 값이 창 안에 여러 번 나오면 맨 앞(왼쪽) 봉 하나만 남긴다. 호가 단위가 큰 한국 주식에서는 같은 고가를 며칠 새 두 번 찍는 일이 흔해서,
// 둘 다 버리면 뚜렷한 고점이 통째로 빠진다.
export function swingPoints(h, l, left = 5, right = 5) {
  const highs = [], lows = [];
  for (let i = left; i < h.length - right; i++) {
    let isH = true, isL = true;
    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (j < i ? h[j] >= h[i] : h[j] > h[i]) isH = false;
      if (j < i ? l[j] <= l[i] : l[j] < l[i]) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) highs.push({ i, price: h[i], knownAt: i + right });
    if (isL) lows.push({ i, price: l[i], knownAt: i + right });
  }
  return { highs, lows };
}

// 지지·저항: 스윙 고점·저점을 가격이 가까운 것끼리 묶어, 둘 이상 모인 가격대를 찾는다. 돌려주는 순서는 높은 가격부터.
// touches 는 그 가격대에 모인 스윙 고점·저점의 수다. 가격이 그 선에 닿거나 지나간 횟수가 아니다(그것은 훨씬 많다).
// 자리(maxLevels)가 모자라도 지금 값 바로 위의 저항과 바로 아래의 지지는 늘 남긴다. 많이 모인 것부터만 고르면 먼 지지대 여섯이 자리를 다 차지해 가까운 저항이 빠진다.
export function supportResistance(h, l, c, { left = 5, right = 5, lookback = 250, maxLevels = 6 } = {}) {
  const len = c.length, from = Math.max(0, len - lookback);
  const sp = swingPoints(h, l, left, right);
  const pts = [...sp.highs.map((p) => ({ ...p, kind: 'H' })), ...sp.lows.map((p) => ({ ...p, kind: 'L' }))].filter((p) => p.i >= from);
  const a = atr(h, l, c, 14), tol = isNum(a[len - 1]) ? a[len - 1] * 0.8 : c[len - 1] * 0.015;
  pts.sort((x, y) => x.price - y.price);
  const groups = [];
  for (const p of pts) {
    const g = groups[groups.length - 1];
    if (g && p.price - g.sum / g.n <= tol) { g.sum += p.price; g.n++; g.last = Math.max(g.last, p.i); g.pts.push(p); }
    else groups.push({ sum: p.price, n: 1, last: p.i, pts: [p] });
  }
  const last = c[len - 1], all = groups.filter((g) => g.n >= 2)
    .map((g) => ({ price: g.sum / g.n, touches: g.n, lastTouch: g.last, kind: g.sum / g.n >= last ? '저항' : '지지',
      strength: g.n + (g.last - from) / Math.max(1, len - from) }));
  const near = [all.find((g) => g.price >= last), all.filter((g) => g.price < last).pop()].filter(Boolean);   // all 은 낮은 가격부터
  return [...near, ...all.filter((g) => !near.includes(g)).sort((x, y) => y.strength - x.strength)]
    .slice(0, maxLevels)
    .sort((x, y) => y.price - x.price);
}

// 회귀 추세 채널: 최근 n봉의 최소제곱 직선과 ±k 표준편차
export function regressionChannel(c, n = 100, k = 2) {
  const len = c.length;
  if (len < n) n = len;
  if (n < 10) return null;
  const from = len - n;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let j = 0; j < n; j++) { const y = c[from + j]; sx += j; sy += y; sxx += j * j; sxy += j * y; }
  const m = (n * sxy - sx * sy) / (n * sxx - sx * sx), b = (sy - m * sx) / n;
  let ss = 0, st = 0;
  const mean = sy / n;
  for (let j = 0; j < n; j++) { const y = c[from + j]; ss += (y - (b + m * j)) ** 2; st += (y - mean) ** 2; }
  const sd = Math.sqrt(ss / n);
  return { from, to: len - 1, slope: m, startValue: b, endValue: b + m * (n - 1), sd, k, r2: st > 0 ? 1 - ss / st : 0,
    slopePctPerBar: (m / (b + m * (n - 1))) * 100 };
}

const SWING_SHAPE = '모양이 확정된 뒤(마지막 고점·저점에서 5봉 뒤부터) 목선 밖에서 마감한 첫 봉에 표시합니다.';
const BOX = { bars: 40, maxAtr: 5, near: 0.2 }, FLAG = { pole: 15, poleAtr: 5, min: 5, max: 20, keep: 0.5 }, TRI = { minSpan: 15, maxSpan: 120, shrink: 0.75, minWidth: 0.03, wait: 40 };
const BOX_DESC = `앞 ${BOX.bars}봉이 평소 한 봉의 움직임(ATR)의 ${BOX.maxAtr}배 안에 머물고 위아래 끝에 두 번 이상씩 닿은 뒤, 그 밖에서 마감한 첫 봉입니다.`;
const FLAG_DESC = `${FLAG.pole}봉 안에 평소 한 봉의 움직임(ATR)의 ${FLAG.poleAtr}배 넘게 움직이고, ${FLAG.min}~${FLAG.max}봉을 쉬면서 그 절반 넘게 되돌리지 않은 뒤, 쉬던 폭 밖에서 처음 같은 방향으로 마감한 봉입니다.`;
const TRI_DESC = '고점 둘은 낮아지고 저점 둘은 높아지며 폭이 좁아지다가, 두 선 밖에서 처음 마감한 봉입니다.';
// 차트 모양 정의. 신호 검증의 목록이 함께 쓴다.
export const CHART_SHAPES = {
  doubleTop: { name: '이중 천장', dir: -1, desc: SWING_SHAPE }, doubleBottom: { name: '이중 바닥', dir: 1, desc: SWING_SHAPE },
  headShoulders: { name: '머리어깨형', dir: -1, desc: SWING_SHAPE }, invHeadShoulders: { name: '역머리어깨형', dir: 1, desc: SWING_SHAPE },
  triangleUp: { name: '수렴 삼각형 위쪽 돌파', dir: 1, desc: TRI_DESC }, triangleDown: { name: '수렴 삼각형 아래쪽 이탈', dir: -1, desc: TRI_DESC },
  flagUp: { name: '상승 깃발형', dir: 1, desc: FLAG_DESC }, flagDown: { name: '하락 깃발형', dir: -1, desc: FLAG_DESC },
  boxUp: { name: '박스권 위쪽 돌파', dir: 1, desc: BOX_DESC }, boxDown: { name: '박스권 아래쪽 이탈', dir: -1, desc: BOX_DESC },
};

// 깃발형: 짧고 큰 움직임(깃대) 뒤에 잠깐 쉬다가(깃발) 같은 방향으로 다시 나가는 모양. 오르는 쪽만 찾는다(내리는 쪽은 부호를 뒤집어 부른다).
//  깃대: 꼭대기 b 는 [b-15, b] 의 최고 고가, 바닥 a 는 그 안의 최저 저가이고 높이가 a 봉 ATR(14) 의 5배 이상.
//  깃발: b 다음부터 5~20봉. 꼭대기를 넘지 않고, 깃대의 절반 아래로 내려가지 않고, 종가의 기울기가 0 이하. 확인: 깃발의 최고 고가 위에서 처음 마감한 봉.
function flags(h, l, c, a) {
  const out = [], n = c.length;
  for (let b = FLAG.pole; b < n - FLAG.min; b++) {
    let from = b - FLAG.pole, top = true;
    for (let j = b - FLAG.pole; j < b; j++) { if (h[j] > h[b]) { top = false; break; } if (l[j] <= l[from]) from = j; }
    const pole = h[b] - l[from]; if (!top || !(pole >= FLAG.poleAtr * a[from])) continue;
    let hi = -Infinity, sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let i = b + 1; i < n && i <= b + FLAG.max + 1; i++) {
      const m = i - b - 1;   // 지금까지 쉰 봉 수
      if (m >= FLAG.min && c[i] > hi) { if (m * sxy - sx * sy <= 0 && m * sxx - sx * sx > 0) out.push({ i, level: hi, points: [from, b] }); break; }
      if (h[i] > h[b] || l[i] < h[b] - FLAG.keep * pole) break;
      hi = Math.max(hi, h[i]); sx += m; sy += c[i]; sxy += m * c[i]; sxx += m * m;
    }
  }
  return out;
}

// 박스권: 앞 40봉(i-40 ~ i-1)의 고가·저가 폭이 ATR(14) 의 5배를 넘지 않고, 그 안의 스윙 고점 둘 이상이 위쪽 끝에, 스윙 저점 둘 이상이 아래쪽 끝에
// 폭의 20% 안으로 다가간 상태. 그 폭 밖에서 마감한 봉이 사건이다. 한 번 벗어나면 그 뒤의 봉만으로 된 새 박스라야 다시 센다.
function boxes(h, l, c, a, sp) {
  const out = [], hh = highest(h, BOX.bars), ll = lowest(l, BOX.bars); let last = -1;
  for (let i = BOX.bars; i < c.length; i++) {
    const hi = hh[i - 1], lo = ll[i - 1], from = i - BOX.bars, dir = c[i] > hi ? 1 : c[i] < lo ? -1 : 0;
    if (!dir || from <= last || !(hi - lo <= BOX.maxAtr * a[i - 1])) continue;
    const near = BOX.near * (hi - lo), touch = (list, ok) => list.filter((s) => s.i >= from && s.knownAt < i && ok(s.price)).length;
    if (touch(sp.highs, (x) => x >= hi - near) < 2 || touch(sp.lows, (x) => x <= lo + near) < 2) continue;
    out.push({ i, dir, level: dir > 0 ? hi : lo, points: [from, i - 1] }); last = i;
  }
  return out;
}

// 수렴 삼각형: 번갈아 나온 스윙 네 개(고점 둘은 낮아지고 저점 둘은 높아짐). 첫 점에서 마지막 점까지 15~120봉, 첫 점에서 잰 폭이 가격의 3% 이상이고
// 마지막 점에서는 그 75% 이하. 그동안의 종가가 모두 두 선 안에 있어야 한다. 사건은 두 선이 만나기 전(늦어도 마지막 점에서 40봉 안)에 선 밖에서 처음 마감한 봉인데,
// 마지막 점이 확정되기(knownAt) 전에 벗어났으면 그때는 모양을 알 수 없었으므로 버린다.
function triangles(h, l, c, sp) {
  const out = [], all = [...sp.highs.map((s) => ({ ...s, top: true })), ...sp.lows.map((s) => ({ ...s, top: false }))].sort((x, y) => x.i - y.i);
  for (let k = 3; k < all.length; k++) {
    const q = all.slice(k - 3, k + 1), [A, B] = q.filter((s) => s.top), [C, D] = q.filter((s) => !s.top), first = q[0].i, end = q[3].i;
    if (!D || !B || q[0].top !== q[2].top || q[0].top === q[1].top || !(B.price < A.price && D.price > C.price)) continue;
    if (end - first < TRI.minSpan || end - first > TRI.maxSpan) continue;
    const up = (i) => A.price + ((B.price - A.price) * (i - A.i)) / (B.i - A.i), dn = (i) => C.price + ((D.price - C.price) * (i - C.i)) / (D.i - C.i), w0 = up(first) - dn(first), w1 = up(end) - dn(end);
    if (!(w0 >= TRI.minWidth * dn(first)) || !(w1 > 0) || w1 > TRI.shrink * w0) continue;
    for (let i = first; i < c.length && i <= end + TRI.wait; i++) {
      const hi = up(i), lo = dn(i); if (hi <= lo) break;
      const dir = c[i] > hi ? 1 : c[i] < lo ? -1 : 0; if (!dir) continue;
      if (i >= q[3].knownAt) out.push({ i, dir, level: dir > 0 ? hi : lo, points: q.map((s) => s.i) });
      break;
    }
  }
  return out;
}

// 이중 천장·바닥, 머리어깨형(단순 규칙). 모양이 확정된 뒤(마지막 고점·저점의 knownAt 부터) 목선 밖에서 마감한 첫 봉을 사건으로 돌려준다.
// 머리어깨형의 목선은 머리 양옆 두 골(역머리어깨형은 두 봉우리)을 이은 선을 오른쪽으로 늘린 것이다. 기울기가 크면 늘린 선이 마지막 골보다
// 안쪽으로 들어와 골이 깨지지 않았는데도 이탈로 보이므로, 마지막 골 밖에서 마감했는지도 함께 본다. 그 전에 머리를 다시 넘어선 모양은 버린다.
export function chartPatterns(h, l, c, { left = 5, right = 5 } = {}) {
  const out = [], sp = swingPoints(h, l, left, right), len = c.length, a14 = atr(h, l, c, 14);
  const add = (id, i, level, points) => out.push({ i, id, name: CHART_SHAPES[id].name, dir: CHART_SHAPES[id].dir, level, points });
  const minBetween = (a, b, arr) => { let m = Infinity; for (let i = a; i <= b; i++) if (arr[i] < m) m = arr[i]; return m; };
  const maxBetween = (a, b, arr) => { let m = -Infinity; for (let i = a; i <= b; i++) if (arr[i] > m) m = arr[i]; return m; };
  const idxOf = (a, b, arr, dir) => { let m = a; for (let i = a + 1; i <= b; i++) if (dir > 0 ? arr[i] > arr[m] : arr[i] < arr[m]) m = i; return m; };
  // 두 점 (a, arr[a])·(z, arr[z]) 을 이은 목선. dir -1 은 아래로 이탈(더 낮은 쪽), 1 은 위로 돌파(더 높은 쪽)를 기준으로 삼는다
  const neckline = (arr, a, z, dir) => (i) => { const y = arr[a] + ((arr[z] - arr[a]) * (i - a)) / (z - a); return dir < 0 ? Math.min(y, arr[z]) : Math.max(y, arr[z]); };
  const confirm = (start, test) => { for (let i = start; i < Math.min(len, start + 40); i++) if (test(i)) return i; return -1; };
  for (let k = 1; k < sp.highs.length; k++) {
    const A = sp.highs[k - 1], B = sp.highs[k], gap = B.i - A.i;
    if (gap < 10 || gap > 80 || Math.abs(A.price - B.price) / A.price > 0.02) continue;
    const neck = minBetween(A.i, B.i, l);
    if ((Math.min(A.price, B.price) - neck) / neck < 0.03) continue;
    const at = confirm(B.knownAt, (i) => c[i] < neck);
    if (at > 0 && maxBetween(B.i + 1, at, h) <= Math.max(A.price, B.price) * 1.01) add('doubleTop', at, neck, [A.i, B.i]);
  }
  for (let k = 1; k < sp.lows.length; k++) {
    const A = sp.lows[k - 1], B = sp.lows[k], gap = B.i - A.i;
    if (gap < 10 || gap > 80 || Math.abs(A.price - B.price) / A.price > 0.02) continue;
    const neck = maxBetween(A.i, B.i, h);
    if ((neck - Math.max(A.price, B.price)) / neck < 0.03) continue;
    const at = confirm(B.knownAt, (i) => c[i] > neck);
    if (at > 0 && minBetween(B.i + 1, at, l) >= Math.min(A.price, B.price) * 0.99) add('doubleBottom', at, neck, [A.i, B.i]);
  }
  for (let k = 2; k < sp.highs.length; k++) {
    const L = sp.highs[k - 2], H = sp.highs[k - 1], R = sp.highs[k];
    if (!(H.price > L.price * 1.02 && H.price > R.price * 1.02) || Math.abs(L.price - R.price) / L.price > 0.04 || R.i - L.i > 150) continue;
    const neck = neckline(l, idxOf(L.i, H.i, l, -1), idxOf(H.i + 1, R.i, l, -1), -1);
    const at = confirm(R.knownAt, (i) => c[i] < neck(i));
    if (at > 0 && maxBetween(R.i + 1, at, h) <= H.price) add('headShoulders', at, neck(at), [L.i, H.i, R.i]);
  }
  for (let k = 2; k < sp.lows.length; k++) {
    const L = sp.lows[k - 2], H = sp.lows[k - 1], R = sp.lows[k];
    if (!(H.price < L.price * 0.98 && H.price < R.price * 0.98) || Math.abs(L.price - R.price) / L.price > 0.04 || R.i - L.i > 150) continue;
    const neck = neckline(h, idxOf(L.i, H.i, h, 1), idxOf(H.i + 1, R.i, h, 1), 1);
    const at = confirm(R.knownAt, (i) => c[i] > neck(i));
    if (at > 0 && minBetween(R.i + 1, at, l) >= H.price) add('invHeadShoulders', at, neck(at), [L.i, H.i, R.i]);
  }
  for (const e of triangles(h, l, c, sp)) add(e.dir > 0 ? 'triangleUp' : 'triangleDown', e.i, e.level, e.points);
  for (const e of boxes(h, l, c, a14, sp)) add(e.dir > 0 ? 'boxUp' : 'boxDown', e.i, e.level, e.points);
  const neg = (x) => x.map((v) => -v);
  for (const e of flags(h, l, c, a14)) add('flagUp', e.i, e.level, e.points);
  for (const e of flags(neg(l), neg(h), neg(c), a14)) add('flagDown', e.i, -e.level, e.points);
  const seen = new Set();
  return out.filter((e) => { const k = e.id + ':' + e.i; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.i - b.i);
}

// 기술적 사건 정의. 신호 검증(사건 뒤 수익률 통계)과 차트 표시, 일일 브리핑이 함께 쓴다.
// 여기 적힌 이름은 일봉일 때의 이름이다. 모든 사건은 봉 수로 재므로 다른 간격에서는 eventName 이 '20일'을 '20봉'으로 바꿔 부른다.
export const EVENT_DEFS = {
  goldenCross: { name: '골든크로스(50/200)', dir: 1, group: '이동평균' },
  deadCross: { name: '데드크로스(50/200)', dir: -1, group: '이동평균' },
  maCross20_60Up: { name: '20일선이 60일선 상향 돌파', dir: 1, group: '이동평균' },
  maCross20_60Down: { name: '20일선이 60일선 하향 이탈', dir: -1, group: '이동평균' },
  priceAboveMa20: { name: '종가가 20일선 상향 돌파', dir: 1, group: '이동평균' },
  priceBelowMa20: { name: '종가가 20일선 하향 이탈', dir: -1, group: '이동평균' },
  ema20Pullback: { name: '상승 추세 중 EMA20 눌림 뒤 반등', dir: 1, group: '이동평균' },
  macdCrossUp: { name: 'MACD가 시그널 상향 돌파', dir: 1, group: 'MACD' },
  macdCrossDown: { name: 'MACD가 시그널 하향 이탈', dir: -1, group: 'MACD' },
  rsiOversoldExit: { name: 'RSI 30 아래에서 위로 복귀', dir: 1, group: 'RSI' },
  rsiOverboughtExit: { name: 'RSI 70 위에서 아래로 복귀', dir: -1, group: 'RSI' },
  rsiBullDiv: { name: 'RSI 상승 다이버전스', dir: 1, group: 'RSI' },
  rsiBearDiv: { name: 'RSI 하락 다이버전스', dir: -1, group: 'RSI' },
  bbUpperBreak: { name: '볼린저 상단 돌파 마감', dir: 1, group: '볼린저' },
  bbLowerBreak: { name: '볼린저 하단 이탈 마감', dir: -1, group: '볼린저' },
  bbLowerReentry: { name: '볼린저 하단 이탈 뒤 밴드 안 복귀', dir: 1, group: '볼린저' },
  bbSqueeze: { name: '볼린저 밴드 폭 수축(126봉 최저)', dir: 0, group: '볼린저' },
  high52w: { name: '52주 신고가 마감', dir: 1, group: '돌파' },
  low52w: { name: '52주 신저가 마감', dir: -1, group: '돌파' },
  breakout20: { name: '20일 고가 돌파 마감', dir: 1, group: '돌파' },
  breakdown20: { name: '20일 저가 이탈 마감', dir: -1, group: '돌파' },
  volumeBreakout: { name: '거래량 2배 이상 + 상승 마감(2% 이상)', dir: 1, group: '거래량' },
  volumeSelloff: { name: '거래량 2배 이상 + 하락 마감(2% 이상)', dir: -1, group: '거래량' },
  gapUp: { name: '갭 상승(시가가 앞 봉 고가 위)', dir: 1, group: '갭' },
  gapDown: { name: '갭 하락(시가가 앞 봉 저가 아래)', dir: -1, group: '갭' },
  supertrendUp: { name: '슈퍼트렌드 상승 전환', dir: 1, group: '추세' },
  supertrendDown: { name: '슈퍼트렌드 하락 전환', dir: -1, group: '추세' },
};

// 봉 간격에 맞는 사건 이름. 일봉이 아니면 '20일선'은 '20봉선', '20일 고가'는 '20봉 고가'다(5분봉의 20봉은 100분이다).
export const eventName = (id, daily = true) => (daily ? EVENT_DEFS[id].name : EVENT_DEFS[id].name.replace(/(\d+)일/g, '$1봉'));
// 봉 시각만 보고 일봉인지 가린다: 이웃한 봉 사이의 중앙값이 20시간~3일. 시각을 모르면 일봉으로 본다.
export function isDailyBars(t) {
  if (!Array.isArray(t) || t.length < 2) return true;
  const d = []; for (let i = Math.max(1, t.length - 41); i < t.length; i++) d.push(t[i] - t[i - 1]);
  const m = d.sort((a, b) => a - b)[d.length >> 1];
  return m >= 20 * 3600 && m <= 3 * 86400;
}

// 시각(t, 초)으로 잰 창의 최고·최저 종가: i 봉에서 t[i] − span 초보다 뒤인 봉들(자기 포함). 창이 처음 자료보다 앞까지 닿지 못하면 NaN.
// 봉 개수가 아니라 달력으로 재므로 주식(1년에 약 252봉)과 가상자산(365봉)이 모두 "52주"가 된다.
export function windowExtremeByTime(c, t, span, max = true) {
  const n = c.length, out = new Array(n).fill(NaN), dq = [];
  let lo = 0;
  for (let i = 0; i < n; i++) {
    while (dq.length && (max ? c[dq[dq.length - 1]] <= c[i] : c[dq[dq.length - 1]] >= c[i])) dq.pop();
    dq.push(i);
    while (t[lo] <= t[i] - span) lo++;
    while (dq[0] < lo) dq.shift();
    if (t[i] - t[0] >= span) out[i] = c[dq[0]];
  }
  return out;
}
export const WEEKS52 = 364 * 86400;

// 최근 n봉의 평균 거래량. 값은 움직였는데 거래량이 0 인 봉은 거래가 없던 것이 아니라 출처가 거래량을 빠뜨린 것이다(분봉의 하루 첫 봉, 가상자산의 시간봉에 흔하다).
// 그런 봉을 0 으로 넣으면 평균이 낮아져 보통 거래량이 '평균의 2배'로 잡힌다. 빼고 평균하되, 남은 봉이 절반이 안 되면 비운다.
function knownVolume(h, l, v, n) {
  const lost = (i) => !(v[i] > 0) && h[i] > l[i], out = new Array(v.length).fill(NaN); let sum = 0, k = 0;
  for (let i = 0; i < v.length; i++) { if (!lost(i)) { sum += v[i] || 0; k++; } if (i >= n && !lost(i - n)) { sum -= v[i - n] || 0; k--; } if (i >= n - 1 && k >= n / 2) out[i] = sum / k; }
  return out;
}
// 사건 찾기. 돌려주는 값: [{ i, id, name, dir }] (i 오름차순)
// t(봉 시각, 초)를 주면 52주 신고가·신저가를 달력 52주로 재고, 봉 간격에 맞는 이름을 붙인다. 주지 않으면 주식 일봉으로 보고 252봉으로 잰다.
export function detectEvents(o, h, l, c, v, t = null) {
  const len = c.length, ev = [], daily = isDailyBars(t), names = Object.fromEntries(Object.keys(EVENT_DEFS).map((id) => [id, eventName(id, daily)]));
  const add = (i, id, extra) => ev.push({ i, id, name: names[id], dir: EVENT_DEFS[id].dir, ...extra });
  const ma20 = sma(c, 20), ma50 = sma(c, 50), ma60 = sma(c, 60), ma200 = sma(c, 200), e20 = ema(c, 20);
  const r = rsi(c, 14), m = macd(c), bb = bollinger(c, 20, 2), st = supertrend(h, l, c, 10, 3);
  const byTime = Array.isArray(t) && t.length === len;
  const hh252 = byTime ? windowExtremeByTime(c, t, WEEKS52, true) : highest(c, 252), ll252 = byTime ? windowExtremeByTime(c, t, WEEKS52, false) : lowest(c, 252), hh20 = highest(h, 20), ll20 = lowest(l, 20);
  const vma = knownVolume(h, l, v, 20), bwLow = lowest(bb.bandwidth.map((x) => (isNum(x) ? x : Infinity)), 126);
  let squeezeOn = false;
  for (let i = 1; i < len; i++) {
    if (crossUp(ma50, ma200, i)) add(i, 'goldenCross');
    if (crossDown(ma50, ma200, i)) add(i, 'deadCross');
    if (crossUp(ma20, ma60, i)) add(i, 'maCross20_60Up');
    if (crossDown(ma20, ma60, i)) add(i, 'maCross20_60Down');
    if (crossUp(c, ma20, i)) add(i, 'priceAboveMa20');
    if (crossDown(c, ma20, i)) add(i, 'priceBelowMa20');
    // EMA20 눌림: EMA20 이 EMA20(10봉 전)보다 높고(상승 추세), 저가가 EMA20 을 건드린 뒤 EMA20 위에서 양봉 마감
    if (i >= 30 && isNum(e20[i - 10]) && e20[i] > e20[i - 10] && l[i] <= e20[i] && c[i] > e20[i] && c[i] > o[i] && c[i - 1] > e20[i - 1] * 0.97)
      add(i, 'ema20Pullback');
    if (crossUp(m.macd, m.signal, i)) add(i, 'macdCrossUp');
    if (crossDown(m.macd, m.signal, i)) add(i, 'macdCrossDown');
    if (isNum(r[i - 1]) && r[i - 1] < 30 && r[i] >= 30) add(i, 'rsiOversoldExit');
    if (isNum(r[i - 1]) && r[i - 1] > 70 && r[i] <= 70) add(i, 'rsiOverboughtExit');
    if (isNum(bb.upper[i])) {
      if (c[i] > bb.upper[i] && !(c[i - 1] > bb.upper[i - 1])) add(i, 'bbUpperBreak');
      if (c[i] < bb.lower[i] && !(c[i - 1] < bb.lower[i - 1])) add(i, 'bbLowerBreak');
      if (isNum(bb.lower[i - 1]) && c[i - 1] < bb.lower[i - 1] && c[i] >= bb.lower[i]) add(i, 'bbLowerReentry');
      const sq = i >= 146 && bb.bandwidth[i] <= bwLow[i] * 1.0001;
      if (sq && !squeezeOn) add(i, 'bbSqueeze');
      squeezeOn = sq;
    }
    if ((byTime || i >= 252) && isNum(hh252[i]) && isNum(hh252[i - 1]) && c[i] >= hh252[i] && c[i - 1] < hh252[i - 1]) add(i, 'high52w');
    if ((byTime || i >= 252) && isNum(ll252[i]) && isNum(ll252[i - 1]) && c[i] <= ll252[i] && c[i - 1] > ll252[i - 1]) add(i, 'low52w');
    if (isNum(hh20[i - 1]) && c[i] > hh20[i - 1] && !(c[i - 1] > hh20[i - 2])) add(i, 'breakout20');
    if (isNum(ll20[i - 1]) && c[i] < ll20[i - 1] && !(c[i - 1] < ll20[i - 2])) add(i, 'breakdown20');
    if (isNum(vma[i - 1]) && vma[i - 1] > 0 && v[i] >= 2 * vma[i - 1]) {
      const chg = c[i] / c[i - 1] - 1;
      if (chg >= 0.02) add(i, 'volumeBreakout');
      if (chg <= -0.02) add(i, 'volumeSelloff');
    }
    if (o[i] > h[i - 1]) add(i, 'gapUp');
    if (o[i] < l[i - 1]) add(i, 'gapDown');
    if (isNum(st.dir[i - 1]) && st.dir[i - 1] === -1 && st.dir[i] === 1) add(i, 'supertrendUp');
    if (isNum(st.dir[i - 1]) && st.dir[i - 1] === 1 && st.dir[i] === -1) add(i, 'supertrendDown');
  }
  // RSI 다이버전스: 확정된 스윙 저점 두 개에서 가격은 더 낮고 RSI 는 더 높음(상승), 고점은 반대
  const sp = swingPoints(h, l, 5, 5);
  for (let k = 1; k < sp.lows.length; k++) {
    const A = sp.lows[k - 1], B = sp.lows[k];
    if (B.i - A.i <= 60 && B.price < A.price && isNum(r[A.i]) && r[B.i] > r[A.i] + 2 && r[A.i] < 45) add(B.knownAt, 'rsiBullDiv', { at: B.i });
  }
  for (let k = 1; k < sp.highs.length; k++) {
    const A = sp.highs[k - 1], B = sp.highs[k];
    if (B.i - A.i <= 60 && B.price > A.price && isNum(r[A.i]) && r[B.i] < r[A.i] - 2 && r[A.i] > 55) add(B.knownAt, 'rsiBearDiv', { at: B.i });
  }
  return ev.filter((e) => e.i < len).sort((a, b) => a.i - b.i);
}

// 피보나치 되돌림: 구간 안 최고·최저 사이의 비율 가격
export function fibLevels(hi, lo) {
  return [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r) => ({ ratio: r, price: hi - (hi - lo) * r }));
}
