// 수식 해석기(lib/strategies.js)와 전략 15가지가 "미래 봉을 보지 않는지" 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/formula.mjs
//  1) 손으로 구한 값: ref·change·pct 가 n봉 '전' 값을 읽는지
//     시가·고가·저가·종가가 서로 다른 봉으로 함수 전부의 값을 견준다(다른 계열을 읽으면 값이 달라진다)
//  2) 봉 수 자리에 음수·0·소수·빈 값을 넣거나 값이 모자라거나 남으면 한국어 오류로 막는지(음수는 미래 봉을 읽는다)
//     지표가 아직 없는 봉은 not 을 붙여도 참이 되지 않는지
//  3) 일반 검사: 뒤쪽 봉을 잘라 낸 자료로 다시 계산해도 앞쪽 값이 같아야 한다(수식 함수 전부, 전략 15가지의 신호와 백테스트 자산 곡선)
//     이 검사가 미래 참조를 실제로 잡는지도 일부러 다음 봉을 읽는 계열로 확인한다.
import * as ST from '../web/js/lib/strategies.js';
import * as B from '../web/js/lib/backtest.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const same = (a, b) => (Number.isNaN(a) && Number.isNaN(b)) || a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)));

// ---------------------------------------------------------------- 1) 손으로 구한 값
{
  const c = [10, 11, 13, 12, 15];
  const b = { t: c.map((_, i) => 1767225600 + i * 86400), o: c, h: c, l: c, c, v: c.map(() => 1), gmtoffset: 0 };
  const eq = (f, want) => { const got = ST.evalSeries(f, b); check(`${f} = ${JSON.stringify(want)}`, got.length === want.length && got.every((x, i) => same(x, want[i] === null ? NaN : want[i])), `→ ${JSON.stringify(got)}`); };
  eq('ref(close, 1)', [null, 10, 11, 13, 12]);
  eq('ref(close)', [null, 10, 11, 13, 12]);
  eq('ref(close, 2)', [null, null, 10, 11, 13]);
  eq('ref(close, 0)', [10, 11, 13, 12, 15]);
  eq('change(close, 2)', [null, null, 3, 1, 2]);
  eq('pct(close, 1)', [null, 10, 200 / 11, (12 / 13 - 1) * 100, 25]);
  eq('highest(close, 3)', [null, null, 13, 13, 15]);
  eq('lowest(close, 2)', [null, 10, 11, 12, 12]);
  eq('sma(close, 2)', [null, 10.5, 12, 12.5, 13.5]);
  // 점검 보고의 식: 다음 봉보다 낮으면 참 → 이제는 오류로 막힌다
  let msg = ''; try { ST.evalFormula('close < ref(close, -1)', b); } catch (e) { msg = e.message; }
  check('close < ref(close, -1) 은 미래를 읽는다고 막는다', /음수/.test(msg) && /미래/.test(msg), msg);
}

// 시가·고가·저가·종가·거래량이 모두 다른 봉 7개. 기대값은 지표 코드를 쓰지 않고 정의대로 따로 짠 분수 계산(파이썬)과 손으로 구했다
const tall = { t: [0, 1, 2, 3, 4, 5, 6].map((i) => Date.UTC(2026, 11, 7) / 1000 + i * 86400), o: [10, 12, 11, 14, 13, 15, 12], h: [13, 15, 14, 18, 16, 17, 15], l: [9, 10, 8, 12, 11, 10, 7], c: [12, 11, 13, 15, 12, 16, 9], v: [10, 20, 30, 10, 40, 20, 50], gmtoffset: 0 };
const HAND = [
  ['open', tall.o], ['high', tall.h], ['low', tall.l], ['close', tall.c], ['volume', tall.v], ['시가', tall.o], ['고가', tall.h], ['저가', tall.l], ['종가', tall.c], ['거래량', tall.v], ['O', tall.o], ['h', tall.h], ['L', tall.l], ['c', tall.c], ['V', tall.v],
  ['sma(close, 3)', [NaN, NaN, 12, 13, 40 / 3, 43 / 3, 37 / 3]], ['이평(고가, 3)', [NaN, NaN, 14, 47 / 3, 16, 17, 16]],
  ['ema(close, 3)', [NaN, NaN, 12, 27 / 2, 51 / 4, 115 / 8, 187 / 16]], ['ema(high, 3)', [NaN, NaN, 14, 16, 16, 33 / 2, 63 / 4]],
  ['wma(close, 3)', [NaN, NaN, 73 / 6, 41 / 3, 79 / 6, 29 / 2, 71 / 6]], ['wma(open, 2)', [NaN, 34 / 3, 34 / 3, 13, 40 / 3, 43 / 3, 13]],
  ['hma(close, 4)', [NaN, NaN, NaN, NaN, 1241 / 90, 646 / 45, 1073 / 90]],
  ['rsi(3)', [NaN, NaN, NaN, 80, 800 / 19, 2600 / 37, 10400 / 337]], ['rsi(low, 3)', [NaN, NaN, NaN, 500 / 7, 1000 / 17, 2000 / 43, 4000 / 167]],
  ['roc(2)', [NaN, NaN, 100 / 12, 400 / 11, -100 / 13, 100 / 15, -25]], ['mom(2)', [NaN, NaN, 1, 4, -1, 1, -3]], ['stdev(2)', [NaN, 0.5, 1, 1, 1.5, 2, 3.5]], ['zscore(2)', [NaN, -1, 1, 1, -1, 1, -1]],
  ['macd(2, 3, 2)', [NaN, NaN, 0, 1 / 2, -1 / 12, 37 / 72, -313 / 432]], ['macdsignal(2, 3, 2)', [NaN, NaN, NaN, 1 / 4, 1 / 36, 19 / 54, -79 / 216]], ['macdhist(2, 3, 2)', [NaN, NaN, NaN, 1 / 4, -1 / 9, 35 / 216, -155 / 432]],
  ['bbupper(2, 2)', [NaN, 12.5, 14, 16, 16.5, 18, 19.5]], ['bbupper(2, 1)', [NaN, 12, 13, 15, 15, 16, 16]], ['bbmid(2)', [NaN, 11.5, 12, 14, 13.5, 14, 12.5]], ['bbmid(2, 3)', [NaN, 11.5, 12, 14, 13.5, 14, 12.5]], ['bblower(2, 2)', [NaN, 10.5, 10, 12, 10.5, 10, 5.5]], ['bblower(2, 1)', [NaN, 11, 11, 13, 12, 12, 9]],
  ['atr(3)', [NaN, NaN, NaN, 17 / 3, 49 / 9, 161 / 27, 565 / 81]], ['pdi(2)', [NaN, NaN, 200 / 17, 1800 / 41, 200 / 9, 1800 / 193, 1800 / 481]], ['mdi(2)', [NaN, NaN, 400 / 17, 400 / 41, 400 / 27, 1200 / 193, 10800 / 481]], ['adx(2)', [NaN, NaN, NaN, 1600 / 33, 1130 / 33, 895 / 33, 22765 / 462]],
  ['stochk(3, 1, 1)', [NaN, NaN, 500 / 7, 70, 40, 75, 20]], ['stochk(3, 2, 2)', [NaN, NaN, NaN, 495 / 7, 55, 115 / 2, 95 / 2]], ['stochd(3, 2, 2)', [NaN, NaN, NaN, NaN, 440 / 7, 225 / 4, 105 / 2]], ['willr(3)', [NaN, NaN, -200 / 7, -30, -60, -25, -80]],
  ['cci(3)', [NaN, NaN, 0, 100, -12.5, 20, -100]], ['mfi(3)', [NaN, NaN, NaN, 1950 / 37, 250 / 17, 13100 / 287, 8600 / 397]], ['obv()', [10, -10, 20, 30, -10, 10, -40]], ['vwap()', [34 / 3, 106 / 9, 211 / 18, 256 / 21, 412 / 33, 166 / 13, 653 / 54]],
  // 파라볼릭 SAR(0.1, 0.2): 9 → 9.6 을 깨서 15 로 뒤집힘 → 15 를 넘어 8 로 → 8 → 9 → 9.9 를 깨서 18 로
  ['sar(0.1, 0.2)', [NaN, 9, 15, 8, 8, 9, 18]], ['supertrend(2, 1)', [NaN, NaN, 1, 1, 1, 1, -1]], ['supertrend(2, 3)', [NaN, NaN, 1, 1, 1, 1, 1]],
  ['highest(high, 3)', [NaN, NaN, 15, 18, 18, 18, 17]], ['highest(2)', [NaN, 12, 13, 15, 15, 16, 16]], ['lowest(low, 3)', [NaN, NaN, 8, 8, 8, 10, 7]], ['이전(저가, 2)', [NaN, NaN, 9, 10, 8, 12, 11]], ['change(volume, 1)', [NaN, 10, 10, -20, 30, -20, 30]], ['pct(open, 2)', [NaN, NaN, 10, 200 / 12, 200 / 11, 100 / 14, -100 / 13]],
  ['cross(close, 12)', [NaN, 0, 1, 0, 0, 1, 0]], ['crossdown(close, 12)', [NaN, 1, 0, 0, 0, 0, 1]], ['하향교차(12, close)', [NaN, 0, 1, 0, 0, 1, 0]],
  ['abs(close - open)', [2, 1, 2, 1, 1, 1, 3]], ['abs(-3)', [3, 3, 3, 3, 3, 3, 3]], ['max(close, 12)', [12, 12, 13, 15, 12, 16, 12]], ['max(1, 2, 3)', [3, 3, 3, 3, 3, 3, 3]], ['max(open, 12, close)', [12, 12, 13, 15, 13, 16, 12]], ['min(close, open, 11, 10)', [10, 10, 10, 10, 10, 10, 9]],
  ['dayofweek()', [1, 2, 3, 4, 5, 6, 0]], ['hour()', [0, 0, 0, 0, 0, 0, 0]],
  ['1 + 2 * 3 - 4 / 2', [5, 5, 5, 5, 5, 5, 5]], ['(1 + 2) * 3', [9, 9, 9, 9, 9, 9, 9]], ['10 - 3 - 2', [5, 5, 5, 5, 5, 5, 5]], ['-close + 20', [8, 9, 7, 5, 8, 4, 11]],
  ['close > 12', [0, 0, 1, 1, 0, 1, 0]], ['close >= 12', [1, 0, 1, 1, 1, 1, 0]], ['close < 12', [0, 1, 0, 0, 0, 0, 1]], ['close <= 12', [1, 1, 0, 0, 1, 0, 1]], ['close == 12', [1, 0, 0, 0, 1, 0, 0]], ['close != 12', [0, 1, 1, 1, 0, 1, 1]],
  ['close > 15 or close < 10', [0, 0, 0, 0, 0, 1, 1]], ['close > 11 && close < 15', [1, 0, 1, 0, 1, 0, 0]], ['not close > 12', [1, 1, 0, 0, 1, 0, 1]], ['!(close > 12)', [1, 1, 0, 0, 1, 0, 1]],
  ['close > 15 or close > 11 and close < 13', [1, 0, 0, 0, 1, 1, 0]],   // and 가 or 보다 먼저
];
for (const [f, want] of HAND) { let got = [], msg = ''; try { got = ST.evalSeries(f, tall); } catch (e) { msg = e.message; } check(`손 계산 ${f}`, got.length === 7 && got.every((x, i) => same(x, want[i])), `→ ${msg || JSON.stringify(got)}`); }
{ const c = [5, 6], k = { t: [0, 1].map((i) => Date.UTC(2026, 11, 6, 23, 30) / 1000 + i * 86400), o: c, h: c, l: c, c, v: c, gmtoffset: 32400 };   // 세계시 일요일 23:30 = 현지 월요일 08:30
  check('요일과 시각은 거래소 현지로 센다', JSON.stringify([ST.evalSeries('dayofweek()', k), ST.evalSeries('hour()', k)]) === '[[1,2],[8,8]]'); }

// 분봉 vwap: 하루를 거래소 현지 날짜로 나눈다(현지 09:30~11:30 이 세계시로는 이틀에 걸치는 시차 +10시간도)
for (const off of [-18000, 18000, 32400, 36000]) {
  const t = [0, 1].flatMap((d) => [0, 1, 2].map((k) => Date.UTC(2026, 11, 7, 9, 30) / 1000 + d * 86400 + k * 3600 - off)), c = [10, 20, 30, 40, 50, 60], v = ST.evalSeries('vwap()', { t, o: c, h: c, l: c, c, v: [1, 1, 2, 1, 1, 2], gmtoffset: off });
  check(`분봉 vwap, 시차 ${off / 3600}시간`, [10, 15, 22.5, 40, 45, 52.5].every((x, i) => same(v[i], x)), JSON.stringify(v));
}
{ const b = { ...tall, o: [8, 8, 20, 3, 3], h: [10, 10, 9, 11, 21], l: [6, 6, 2, 7, 10], c: [8, 9, 3, 10, 20], t: tall.t.slice(0, 5), v: [1, 1, 1, 1, 1] }, v = ST.evalSeries('supertrend(1, 1)', b);   // 선 4와 12: 3에서 깨지고 10은 못 넘고 20에서 넘는다
  check('손 계산 supertrend(1, 1)', [NaN, 1, -1, -1, 1].every((x, i) => same(v[i], x)), JSON.stringify(v)); }

// 지표가 아직 없는 봉은 '모름'이다. not 이나 != 를 붙여도 참이 되지 않는다
{
  const on = (f) => ST.evalFormula(f, tall).map((x, i) => (x ? i : -1)).filter((i) => i >= 0).join(',');
  const at = (f, want) => check(`준비 안 된 봉: ${f}`, on(f) === want, `→ ${on(f)} (기대 ${want})`);
  // 3봉 평균 [-, -, 12, 13, 13.3, 14.3, 12.3], 종가 [12, 11, 13, 15, 12, 16, 9]
  at('close > sma(close, 3)', '2,3,5'); at('not (close > sma(close, 3))', '4,6'); at('not not (close > sma(close, 3))', '2,3,5'); at('sma(close, 3) != 13', '2,4,5,6'); at('not (sma(close, 3) == 13)', '2,4,5,6');
  at('not cross(close, 12)', '1,3,4,6'); at('not cross(close, sma(close, 3))', '3,4,6'); at('not crossdown(close, sma(close, 3))', '3,5');
  // and 는 한쪽이 거짓이면 거짓(0번 봉: 종가 12 > 12 는 거짓), or 는 한쪽이 참이면 참
  at('not (close > 12 and close > sma(close, 3))', '0,1,4,6'); at('not (close > 11 and close > sma(close, 3))', '1,4,6'); at('close > 11 or close > sma(close, 3)', '0,2,3,4,5'); at('not (close > 12 or close > sma(close, 3))', '4,6');
  const hole = { ...tall, v: [10, null, 30, 10, undefined, 20, 50] };
  check('거래량이 빈 봉도 모름', ST.evalFormula('not (volume > 25)', hole).map(Number).join('') === '1001010', ST.evalFormula('not (volume > 25)', hole).map(Number).join(''));
  // 넘어가는 봉은 앞뒤 두 봉의 값이 다 있어야 안다: 3번(30→10)과 6번(20→50)만
  for (const [f, want] of [['cross(volume, 25)', [NaN, NaN, NaN, 0, NaN, NaN, 1]], ['crossdown(25, volume)', [NaN, NaN, NaN, 0, NaN, NaN, 1]], ['crossdown(volume, 25)', [NaN, NaN, NaN, 1, NaN, NaN, 0]]]) { const v = ST.evalSeries(f, hole); check(`빈 봉 옆에서는 교차를 모른다: ${f}`, v.every((x, i) => same(x, want[i])), JSON.stringify(v)); }
  // 공매도 식은 적었을 때만, 갚는 식을 비우면 진입식으로 갚는다
  const fs = (...a) => Object.entries(ST.formulaStrategy(...a).signals(tall)).map(([k, v]) => `${k}:${v.map(Number).join('')}`).join(' ');
  check('수식 전략: 공매도 식이 없으면 사고팔기만', fs('close > 12', 'close < 12', ' ') === 'entry:0011010 exit:0100001', fs('close > 12', 'close < 12', ' '));
  check('수식 전략: 공매도와 갚는 식', fs('close > 12', 'close < 12', 'close < 12', 'close >= 13') === 'entry:0011010 exit:0100001 short:0100001 cover:0011010' && fs('close > 13', 'close < 12', 'close < 12', ' ') === 'entry:0001010 exit:0100001 short:0100001 cover:0001010');
}

// ---------------------------------------------------------------- 2) 막아야 할 입력
function synth(n, { seed = 7, intraday = false } = {}) {
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const b = { t: [], o: [], h: [], l: [], c: [], v: [], gmtoffset: 0 }; let p = 100, ts = 1767225600 + 14.5 * 3600, k = 0;
  for (let i = 0; i < n; i++) {
    const o = p * (1 + (rnd() - 0.5) * 0.004), c = Math.max(5, o * (1 + (rnd() - 0.49) * 0.03)), h = Math.max(o, c) * (1 + rnd() * 0.01), l = Math.min(o, c) * (1 - rnd() * 0.01);
    b.t.push(ts); b.o.push(o); b.h.push(h); b.l.push(l); b.c.push(c); b.v.push(1000 + Math.round(rnd() * 5000)); p = c;
    if (intraday) { k++; if (k === 7) { k = 0; ts += 86400 - 6 * 3600; } else ts += 3600; }   // 하루 7봉(첫 봉 뒤 0~6시간), 날마다
    else { ts += 86400; while ([0, 6].includes(new Date(ts * 1000).getUTCDay())) ts += 86400; }
  }
  return b;
}
const bars = synth(420);
const BAD = [
  ['ref(close, -1)', /미래/], ['change(close, -2)', /미래/], ['pct(close, -1)', /미래/], ['ref(close, 1.5)', /정수/], ['change(close, 0)', /1 이상/], ['pct(close, 0)', /1 이상/],
  ['sma(close, -3)', /음수/], ['sma(close, 0)', /1 이상/], ['sma(close, 20.5)', /정수/], ['sma(close)', /기간/], ['ema(close, 0)', /1 이상/], ['wma(close, -2)', /음수/], ['hma(close, 2.5)', /정수/],
  ['rsi(0)', /1 이상/], ['rsi(-2)', /음수/], ['rsi(14.5)', /정수/], ['roc(-1)', /음수/], ['mom(0)', /1 이상/], ['stdev(1)', /2 이상/], ['zscore(-2)', /음수/],
  ['macd(-1)', /음수/], ['macd(0, 0, 0)', /1 이상/], ['macdsignal(12, 26.5)', /정수/], ['macdhist(12, 26, -9)', /음수/],
  ['bbupper(-5)', /음수/], ['bbupper(20, -2)', /0보다 큰 수/], ['bblower(2.5, 2)', /정수/], ['bbmid(0)', /1 이상/],
  ['atr(-3)', /음수/], ['atr(0)', /1 이상/], ['adx(2.5)', /정수/], ['pdi(-1)', /음수/], ['mdi(0)', /1 이상/], ['stochk(-1)', /음수/], ['stochd(14, 0)', /1 이상/],
  ['cci(1)', /2 이상/], ['willr(-2)', /음수/], ['mfi(-1)', /음수/], ['sar(-1)', /0보다 크고/], ['sar(0.3, 0.2)', /최대값/], ['supertrend(-1)', /음수/], ['supertrend(10, 0)', /0보다 큰 수/],
  // 값이 모자라거나 남을 때: 말없이 넘기지 않는다
  ['cross(close)', /2개 필요합니다\(지금 1개\)/], ['cross', /2개 필요/], ['교차(종가)', /2개 필요/], ['crossdown(close, 1, 2)', /2개까지만/], ['cross(20, 60)', /숫자만 두 개/], ['max(1)', /적어도 2개/], ['min', /적어도 2개/], ['abs()', /1개 필요/], ['abs(1, 2)', /1개까지만/],
  ['ref', /적어도 1개/], ['pct()', /적어도 1개/], ['pct(20)', /첫 자리.*pct\(close, 20\)/], ['ref(5, 1)', /첫 자리/], ['change(3)', /첫 자리/], ['ref(close, 1, 2)', /2개까지만/],
  ['sma(close, 20, 60)', /2개까지만/], ['sma(20, 60)', /첫 자리/], ['rsi(14, 70)', /첫 자리/], ['highest(20, 5)', /첫 자리/], ['sma()', /기간/], ['macd(12, 26, 9, 1)', /3개까지만/], ['stochk(14, 3, 3, 3)', /3개까지만/], ['bbupper(20, 2, 1)', /2개까지만/], ['bbmid(20, -1)', /0보다 큰 수/], ['supertrend(10, 3, 1)', /2개까지만/], ['sar(0.02, 0.2, 1)', /2개까지만/],
  ['atr(14, 2)', /1개까지만/], ['adx(close, 14)', /1개까지만/], ['cci(20, 100)', /1개까지만/], ['obv(5)', /아무것도 적지 않습니다/], ['vwap(close)', /아무것도 적지 않습니다/], ['dayofweek(1)', /아무것도 적지 않습니다/],
  ['sma(close, 5001)', /5000봉까지/], ['zscore(1)', /2 이상/], ['bbupper(1)', /2 이상/], ['bblower(1, 2)', /2 이상/], ['sar(0.1, 1.5)', /1 이하/], ['sar(1.5)', /1 이하/],
  // 이름: 자바스크립트 내장 이름도 그냥 모르는 이름이다
  ['constructor', /^모르는 이름: constructor$/], ['__proto__ > 1', /^모르는 이름: __proto__$/], ['toString()', /^모르는 함수: tostring$/], ['hasOwnProperty(close)', /^모르는 함수: hasownproperty$/], ['valueOf > 1', /^모르는 이름: valueof$/], ['foo(3)', /^모르는 함수: foo$/], ['close(5)', /괄호를 쓰지 않습니다/],
  // 꼴이 어긋난 식, 끝없이 긴 식
  ['', /비어 있습니다/], ['close >', /중간에 끝났습니다/], ['(close > 1', /기호가 빠졌습니다/], ['close > 1,000', /쉼표 없이 1000/], ['close 5', /남는 부분/], ['close $ 5', /읽을 수 없는 곳/], ['close > )', /예상하지 못한 기호/],
  ['('.repeat(900) + 'close' + ')'.repeat(900), /60겹까지/], ['not '.repeat(900) + 'close', /60겹까지/], [`1 ${'- '.repeat(900)}1`, /60겹까지/], ['abs('.repeat(600) + 'close' + ')'.repeat(600), /60겹까지/], [`close${' + 1'.repeat(50000)}`, /2,000개까지/],
  ['highest(high, -2)', /음수/], ['highest(high, 0)', /1 이상/], ['highest(high)', /기간/], ['lowest(low, 2.5)', /정수/], ['sma(close, close)', /숫자/], ['sma(close, 100000)', /너무 깁니다/],
];
for (const [f, re] of BAD) {
  let msg = null; try { ST.evalSeries(f, bars); } catch (e) { msg = e.message; }
  check(`막는 입력: ${f.slice(0, 40)}`, msg !== null && re.test(msg) && /[가-힣]/.test(msg), `→ ${msg === null ? '오류 없이 계산됨' : msg}`);
}
// 받는 값의 수: 꼭 그만큼은 받고 하나라도 더 적으면 막는다(수는 화면의 설명과 지표 정의를 보고 적었다)
for (const [list, hi, first] of [['sma ema wma hma rsi roc mom stdev zscore highest lowest ref change pct', 2, 'close, 5'], ['macd macdsignal macdhist stochk stochd', 3, '5, 8, 3'], ['bbupper bbmid bblower supertrend', 2, '5, 2'], ['sar', 2, '0.02, 0.2'], ['atr adx pdi mdi cci willr mfi', 1, '5'], ['cross crossdown', 2, 'close, 100'], ['abs', 1, 'close'], ['obv vwap dayofweek hour', 0, '']]) {
  for (const nm of list.split(' ')) { let ok = false, over = ''; try { ok = ST.evalSeries(`${nm}(${first})`, bars).length === 420; } catch (e) { ok = false; } try { ST.evalSeries(`${nm}(${first}${hi ? ', ' : ''}1)`, bars); } catch (e) { over = e.message; } check(`${nm}: 값 ${hi}개까지`, ok && /까지만|아무것도/.test(over), over); }
}
// 괄호를 비우면 정해 둔 기본값. 이름만 적어도 같다
for (const [a, b] of [['rsi()', 'rsi(close, 14)'], ['roc()', 'roc(10)'], ['mom()', 'mom(10)'], ['stdev()', 'stdev(20)'], ['zscore()', 'zscore(20)'], ['macd()', 'macd(12, 26, 9)'], ['macdsignal()', 'macdsignal(12, 26, 9)'], ['macdhist()', 'macd(12, 26, 9) - macdsignal(12, 26, 9)'], ['bbupper()', 'bbupper(20, 2)'], ['bbmid()', 'sma(close, 20)'], ['bblower()', 'bblower(20, 2)'], ['atr()', 'atr(14)'],
  ['adx()', 'adx(14)'], ['pdi()', 'pdi(14)'], ['mdi()', 'mdi(14)'], ['stochk()', 'stochk(14, 3, 3)'], ['stochd()', 'stochd(14, 3, 3)'], ['cci()', 'cci(20)'], ['willr()', 'willr(14)'], ['mfi()', 'mfi(14)'], ['sar()', 'sar(0.02, 0.2)'], ['supertrend()', 'supertrend(10, 3)'], ['ref(close)', 'ref(close, 1)'], ['change(close)', 'close - ref(close, 1)'], ['pct(close)', '(close / ref(close, 1) - 1) * 100'], ['sma(20)', 'sma(close, 20)'],
  ['rsi', 'rsi(14)'], ['macd', 'macd()'], ['vwap', 'vwap()'], ['hour', 'hour()']]) { const x = ST.evalSeries(a, bars), y = ST.evalSeries(b, bars); check(`${a} = ${b}`, x.some((v) => Number.isFinite(v)) && x.every((v, i) => same(v, y[i]))); }
for (const f of ['sma(close, 5000)', 'sar(0.2, 0.2)', 'sar(1, 1)', 'cross(50, rsi(14))', 'bbmid(20, 2)', 'close > 1000.5 ']) { let msg = ''; try { ST.evalSeries(f, bars); } catch (e) { msg = e.message; } check(`받는 식: ${f}`, msg === '', msg); }
// 길지만 받는 식: 60겹 괄호, 항 900개
check('60겹 괄호는 받는다', ST.evalSeries('('.repeat(60) + 'close' + ')'.repeat(60), tall)[0] === 12); check('항이 900개인 식도 계산한다', ST.evalSeries(`close${' + 1'.repeat(900)}`, tall)[0] === 912);
// 백테스트로도 같은 오류가 올라온다(조용히 계산되지 않는다)
{ let threw = false; try { B.runStrategy(bars, ST.formulaStrategy('close < ref(close, -1)', 'close > ref(close, -1)'), {}, {}); } catch (e) { threw = /미래/.test(e.message); }
  check('미래를 읽는 수식은 백테스트에서도 오류', threw); }
// 기본값을 쓰는 꼴은 그대로 된다
for (const f of ['rsi()', 'roc()', 'mom()', 'stdev()', 'zscore()', 'macd()', 'macdsignal()', 'macdhist()', 'bbupper()', 'bbmid()', 'bblower()', 'atr()', 'adx()', 'stochk()', 'stochd()', 'cci()', 'willr()', 'mfi()', 'sar()', 'supertrend()', 'ref(close)', 'change(close)', 'pct(close)']) {
  let ok = true; try { const v = ST.evalSeries(f, bars); ok = v.length === bars.c.length && v.some((x) => Number.isFinite(x)); } catch (e) { ok = false; }
  check(`기본값으로 계산: ${f}`, ok);
}

// ---------------------------------------------------------------- 3) 뒤쪽을 잘라도 앞쪽 값이 같은가
const cut = (b, k) => ({ ...b, t: b.t.slice(0, k), o: b.o.slice(0, k), h: b.h.slice(0, k), l: b.l.slice(0, k), c: b.c.slice(0, k), v: b.v.slice(0, k) });
const CUTS = [2, 3, 30, 61, 200, 333, 419];
// 앞쪽이 같은지: 처음 다른 자리를 돌려준다(없으면 -1)
const firstDiff = (full, part) => { for (let i = 0; i < part.length; i++) if (!same(full[i], part[i])) return i; return -1; };
const causal = (fn, b = bars) => { const full = fn(b); for (const k of CUTS) { if (k > b.c.length) continue; const d = firstDiff(full, fn(cut(b, k))); if (d >= 0) return `잘라 낸 길이 ${k}에서 ${d}번째 값이 다름`; } return ''; };

// 이 검사가 미래 참조를 잡는지: 다음 봉 종가를 읽는 계열은 걸려야 한다
check('검사가 미래 참조를 잡는다(다음 봉 값을 읽는 계열)', causal((b) => b.c.map((_, i) => (i + 1 < b.c.length ? b.c[i + 1] : NaN))) !== '');

const FORMULAS = [
  'close', 'open + high - low', 'volume', 'sma(close, 20)', 'sma(20)', 'ema(close, 12)', 'wma(close, 10)', 'hma(close, 16)', 'rsi(14)', 'rsi(close, 2)', 'roc(10)', 'mom(10)', 'stdev(20)', 'zscore(20)',
  'macd()', 'macdsignal(8, 21, 5)', 'macdhist()', 'bbupper(20, 2)', 'bbmid(20)', 'bblower(20, 2.5)', 'atr(14)', 'adx(14)', 'pdi(14)', 'mdi(14)', 'stochk(14, 3, 3)', 'stochd()',
  'cci(20)', 'willr(14)', 'mfi(14)', 'obv()', 'vwap()', 'sar(0.02, 0.2)', 'supertrend(10, 3)', 'highest(high, 20)', 'lowest(low, 20)', 'ref(close, 3)', 'ref(close, 0)', 'change(close, 5)', 'pct(close, 5)',
  'cross(sma(close, 5), sma(close, 20))', 'crossdown(close, sma(close, 20))', 'abs(change(close))', 'max(open, close)', 'min(open, close)', 'dayofweek()', 'hour()',
  'close > ref(highest(high, 20), 1) and volume > 1.5 * sma(volume, 20)', 'not (rsi(14) < 30) or close < bblower(20, 2)',
];
// not (a > b) 는 모든 봉에서 a <= b 와 같고, not (A and B) 는 (not A) or (not B) 와 같다
const mask = (f) => ST.evalFormula(f, bars).map(Number).join('');
for (const [x, y] of [['close', 'sma(close, 200)'], ['rsi(14)', '50'], ['macd()', 'macdsignal()'], ['volume', 'sma(volume, 20)'], ['close', 'ref(close, 5)']]) {
  for (const [op, opp] of [['>', '<='], ['<', '>='], ['==', '!=']]) check(`not (${x} ${op} ${y}) = ${opp}`, mask(`not (${x} ${op} ${y})`) === mask(`${x} ${opp} ${y}`) && mask(`not (${x} ${opp} ${y})`) === mask(`${x} ${op} ${y}`));
  const A = `${x} > ${y}`, B2 = 'close > sma(close, 60)', C = `cross(${x}, ${y})`;
  for (const [l, r] of [[A, B2], [C, B2], [A, C]]) { check(`not (A and B): ${l} / ${r}`, mask(`not (${l} and ${r})`) === mask(`not (${l}) or not (${r})`)); check(`not (A or B): ${l} / ${r}`, mask(`not (${l} or ${r})`) === mask(`not (${l}) and not (${r})`)); }
}
check('not cross(close, 200일 평균)은 평균이 두 봉 이어 있어야 참', mask('not cross(close, sma(close, 200))').indexOf('1') >= 200 && mask('not cross(close, sma(close, 200))').split('1').length > 200);
for (const f of FORMULAS) { const why = causal((b) => ST.evalSeries(f, b)); check(`수식이 미래를 보지 않음: ${f}`, why === '', why); }
for (const ex of ST.FORMULA_EXAMPLES) for (const f of [ex.entry, ex.exit]) { const why = causal((b) => ST.evalFormula(f, b)); check(`예시 식이 미래를 보지 않음: ${f}`, why === '', why); }
// 수식 함수를 하나도 빠뜨리지 않았는지(소스의 함수 목록과 견줌. jsc 에서만)
if (typeof readFile === 'function') {
  let src = ''; try { src = readFile('web/js/lib/strategies.js'); } catch (e) { src = ''; }
  const blk = src.slice(src.indexOf('fns: {'), src.indexOf('dayofweek: ()') + 200), names = [...blk.matchAll(/^\s{6}(?:([a-z]+): \(|.*?, ([a-z]+): \()/gm)].map((m) => m[1] || m[2]);
  const more = [...blk.matchAll(/,\s*([a-z]+):\s*\(a\)/g)].map((m) => m[1]), all = [...new Set([...names, ...more])], used = FORMULAS.join(' ');
  check('수식 함수 목록을 소스에서 읽음', all.length >= 40, `${all.length}개`);
  check('함수마다 받는 값의 수와 예가 적혀 있다', JSON.stringify([...all].sort()) === JSON.stringify(Object.keys(ST.FORMULA_SIG).sort()), all.filter((x) => !ST.FORMULA_SIG[x]).join());
  for (const nm of all) check(`손 계산에 함수가 들어 있음: ${nm}`, new RegExp(`\\b${nm}\\(`).test(HAND.map((x) => x[0]).join(' ').replace(/이평\(/g, 'sma(').replace(/이전\(/g, 'ref(')));
  for (const nm of all) check(`미래 검사에 함수가 들어 있음: ${nm}`, new RegExp(`\\b${nm}\\(`).test(used));
}

// 전략 15가지: 신호, 그리고 백테스트 자산 곡선(마지막 봉 하나는 체결 처리 때문에 빼고 견줌)
const ibars = synth(7 * 60, { seed: 11, intraday: true });   // 분봉(1시간봉) 60일
check('전략은 15가지', ST.STRATEGIES.length === 15, `${ST.STRATEGIES.length}`);
for (const s of ST.STRATEGIES) {
  for (const [label, b] of [['일봉', bars], ['분봉', ibars]]) {
    if (!s.custom) {
      for (const key of ['entry', 'exit', 'short', 'cover']) {
        const full = s.signals(b, s.defaults)[key]; if (!full) continue;
        const why = causal((x) => s.signals(x, s.defaults)[key], b);
        check(`전략 신호가 미래를 보지 않음: ${s.name} ${key} (${label})`, why === '', why);
      }
    }
    for (const execution of ['nextOpen', 'close']) {
      const fullR = B.runStrategy(b, s, s.defaults, { execution });
      let why = '';
      for (const k of CUTS) { if (k < 4) continue; const r = B.runStrategy(cut(b, k), s, s.defaults, { execution }); if (!r) continue; const d = firstDiff(fullR.equity, r.equity.slice(0, r.equity.length - 1)); if (d >= 0) { why = `길이 ${k}에서 ${d}번째 자산 값이 다름`; break; } }
      check(`백테스트가 미래를 보지 않음: ${s.name} (${label}, ${execution})`, why === '', why);
    }
  }
}

// 정해진 시간 창(분봉): "그날 마지막 봉"을 다음 봉을 보지 않고 정한다. 손으로 적은 기대값.
{
  // 사흘, 날마다 첫 봉 뒤 0·1·2·3·4·5·6시간에 봉 하나씩(21봉)
  const t = []; for (let d = 0; d < 3; d++) for (let hh = 0; hh < 7; hh++) t.push(1767225600 + d * 86400 + 14.5 * 3600 + hh * 3600);
  const c = t.map((_, i) => 100 + i), b = { t, o: c, h: c, l: c, c, v: c.map(() => 1), gmtoffset: 0 };
  const sg = ST.strategyById('timeWindow').signals(b, { enter: 1, exit: 3 });
  // 첫날은 장 중간부터 받았을 수 있어 사고팔지 않는다. 진입: 둘째 날부터 첫 봉 뒤 1시간 봉(8, 15번째).
  // 청산: 첫 봉 뒤 3시간 봉(10, 17) + 앞선 날로 알아본 그날 마지막 봉(13, 20). 다음 봉을 보고 정하지 않는다(그것은 미래를 보는 것이다).
  const on = (arr) => arr.map((x, i) => (x ? i : -1)).filter((i) => i >= 0).join(',');
  check('시간 창 진입 봉', on(sg.entry) === '8,15', on(sg.entry));
  check('시간 창 청산 봉(마지막 봉은 앞선 날로 알아봄)', on(sg.exit) === '10,13,17,20', on(sg.exit));
  // 자료가 그날 중간에서 끝나도(실시간) 마지막 봉을 "그날 마지막"으로 보지 않는다
  const sub = ST.strategyById('timeWindow').signals(cut(b, 9), { enter: 1, exit: 3 });
  check('자료 끝 봉을 그날 마지막으로 착각하지 않음', on(sub.exit) === '', on(sub.exit));
  const sub2 = ST.strategyById('timeWindow').signals(cut(b, 12), { enter: 1, exit: 3 });
  check('자료 끝 봉(둘째 날 다섯째 봉)을 그날 마지막으로 착각하지 않음', on(sub2.exit) === '10', on(sub2.exit));
}
// 시간 창(분봉): 장 중간에서 시작한 자료, 하루만 늦게 끝난 날(독립 재점검 지적)
{
  const K = 9 * 3600, D = 86400, d0 = Date.UTC(2026, 11, 1) / 1000 - K, t = [];
  for (let h = 13; h <= 15; h++) t.push(d0 + h * 3600);                                              // 첫날: 13시부터(장 중간)
  for (let dd = 1; dd < 5; dd++) { for (let h = 9; h <= 15; h++) t.push(d0 + dd * D + h * 3600); if (dd === 2) t.push(d0 + dd * D + 15.5 * 3600); }   // 셋째 날(03)만 15:30 봉 하나 더
  const c = t.map(() => 100), b = { t, o: c, h: c, l: c, c, v: c.map(() => 1), gmtoffset: K };
  const hh = (i) => new Date((t[i] + K) * 1000).toISOString().slice(8, 16).replace('T', ' ');
  const sg = ST.strategyById('timeWindow').signals(b, { enter: 1, exit: 5 }), on2 = (arr) => arr.map((x, i) => (x ? hh(i) : null)).filter(Boolean).join(',');
  check('장 중간에서 시작한 첫날은 사고팔지 않고, 둘째 날부터 10시 진입', on2(sg.entry) === '02 10:00,03 10:00,04 10:00,05 10:00', on2(sg.entry));
  check('둘째 날은 14시에 청산(첫날 짧은 하루로 일찍 팔지 않음), 하루 늦게 끝난 뒤에도 마지막 봉을 알아봄', on2(sg.exit) === '02 14:00,03 14:00,03 15:00,03 15:30,04 14:00,04 15:00,05 14:00,05 15:00', on2(sg.exit));
}

// 시간 창: 밤새 들고 가는 설정, 요일마다 끝나는 시각이 다른 시장, 일찍 끝난 날, 종가 봉만 있는 한국 분봉
{
  const tw = ST.strategyById('timeWindow'), D = 86400, H = 3600, MON = Date.UTC(2026, 0, 5) / 1000, Z = { feeBps: 0, slipBps: 0, taxBps: 0 };
  const mk = (t, c = t.map((_, i) => 100 + i), v = t.map(() => 1)) => ({ t, o: c, h: c, l: c, c, v, gmtoffset: 0 }), weeks = (n, f) => { const t = []; for (let w = 0; w < n; w++) f(MON + w * 7 * D, t); return t; };
  const run = (b, enter, exit) => B.runStrategy(b, tw, { enter, exit }, Z).trades, hold = (b, r) => r.map((x) => (b.t[x.exitIdx] - b.t[x.entryIdx]) / H);
  // 하루 7봉인 60분봉: 마지막 봉(첫 봉 뒤 6시간)에 사서 다음 날 첫 봉에 판다. 청산이 진입보다 이르므로 마지막 봉에서도 사야 한다
  const us = mk(weeks(2, (m, t) => { for (let d = 0; d < 5; d++) for (let k = 0; k < 7; k++) t.push(m + d * D + (14.5 + k) * H); })), night = run(us, 6, 0);
  check('마지막 봉에 사서 다음 날 첫 봉에 판다(첫날 뺀 9일 가운데 마지막 날은 기간 끝이라 8번)', night.length === 8 && night.every((x) => x.exitIdx === x.entryIdx + 1 && x.entryIdx % 7 === 6), JSON.stringify(night.map((x) => [x.entryIdx, x.exitIdx])));
  // 월~목은 23시 봉까지, 금요일은 16시 봉까지 열리는 시장(금 선물의 모양). 8시간 뒤에 사서 20시간 뒤에 판다
  const gold = mk(weeks(10, (m, t) => { for (let d = 0; d < 5; d++) for (let k = 0; k < (d === 4 ? 17 : 24); k++) t.push(m + d * D + k * H); })), g = run(gold, 8, 20), over = g.filter((x, i) => hold(gold, [x])[0] > 24);
  // 금요일이 세 번 쌓이기 전의 세 번만 주말을 넘기고, 그때도 다음에 열린 날 첫 봉에서 나온다(전에는 월요일 20시까지 들고 갔다)
  check('금요일에 일찍 닫는 시장: 주말을 넘긴 거래는 앞의 세 번뿐', over.length === 3 && over.every((x) => new Date(gold.t[x.exitIdx] * 1000).getUTCHours() === 0), JSON.stringify(over.map((x) => [x.entryIdx, x.exitIdx])));
  check('금요일에 산 것은 금요일 마지막 봉에서 판다', g.filter((x) => new Date(gold.t[x.entryIdx] * 1000).getUTCDay() === 5).slice(3).every((x) => hold(gold, [x])[0] === 8));
  check('주말을 넘긴 거래 세기', B.heldOverBreak(g, gold.t) === 3 && B.heldOverBreak(night, us.t) === 1, `${B.heldOverBreak(g, gold.t)} ${B.heldOverBreak(night, us.t)}`);
  // 한국 60분봉과 30분봉. 오래된 날은 장 끝에 종가 봉 하나(거래량 0)만 있고, 최근 사흘은 15시 뒤 봉이 모두 있다
  const kr = []; for (let d = 0; d < 12; d++) { const m = MON + (d + 2 * Math.floor(d / 5)) * D; for (let k = 0; k < 12; k++) kr.push([m + 9 * H + k * 1800, 1]); if (d >= 9) kr.push([m + 15 * H, 1]); kr.push([m + 15.5 * H, d >= 9 ? 1 : 0]); }
  const kb = mk(kr.map((x) => x[0]), undefined, kr.map((x) => x[1])), kt = run(kb, 1, 22), ends = new Set(kr.map((x, i) => (i === kr.length - 1 || kr[i + 1][0] - x[0] > 5 * H ? i : -1)));
  check('종가 봉만 있는 날도 그날 마지막 봉(15:30)의 종가에 판다', kt.length === 11 && kt.every((x) => ends.has(x.exitIdx) && x.exitPrice === kb.c[x.exitIdx]), JSON.stringify(kt.map((x) => x.exitIdx)));
  check('체결 자리: 시간 창은 사고파는 값이 모두 봉의 종가', kt.slice(0, -1).every((x) => x.entryAt === 'close' && x.exitAt === 'close'));
}
// 봉 간격을 가리는 전략
check('변동성 돌파는 일봉만, 시간 창은 주봉·월봉만 빼고, 나머지와 수식은 어디서나', ['1m', '60m', '1d', '1wk', '1mo'].map((iv) => ST.STRATEGIES.filter((s) => !ST.fitsInterval(s, iv)).map((s) => s.id).join()).join('|') === 'volBreakout|volBreakout||volBreakout,timeWindow|volBreakout,timeWindow' && ST.fitsInterval(ST.formulaStrategy('close > 1', '0'), '1mo'));

check('거래량을 보는 식 가려내기(한글 이름, 거래량 지표 포함)', ['volume > 2 * sma(volume, 20)', '거래량 > 1', 'close > vwap()', 'mfi(14) < 20', 'obv() > 0', 'V > 1'].every(ST.usesVolume) && !['close > sma(20)', 'rsi(14) < 30', '', '가나다 ((', 'volumes'].some(ST.usesVolume));

// 오류 글에 적는 예는 모두 그대로 돌아야 한다
for (const [nm, [, , ex]] of Object.entries(ST.FORMULA_SIG)) { let ok = true; try { ok = ex.startsWith(`${nm}(`) && ST.evalSeries(ex, bars).length === bars.c.length; } catch (e) { ok = false; } check(`예가 돌아감: ${ex}`, ok); }

const near = (a, b) => Math.abs(a - b) < 1e-9;
// vwap(): 분봉은 날마다 다시 쌓는다(차트와 같음), 앞쪽 자료를 잘라도 같은 봉의 값이 같다(독립 재점검 지적)
{
  const t = [], K = 0; for (let d = 0; d < 2; d++) for (let k = 0; k < 3; k++) t.push(1767225600 + d * 86400 + 14.5 * 3600 + k * 3600);
  const c = [10, 20, 30, 40, 50, 60], b = { t, o: c, h: c, l: c, c, v: [1, 1, 2, 1, 1, 2], gmtoffset: K };
  const v = ST.evalSeries('vwap()', b);
  // 첫날: 10, (10+20)/2=15, (10+20+60)/4=22.5. 둘째 날 새로: 40, 45, (40+50+120)/4=52.5
  check('vwap() 분봉: 날마다 다시 쌓음', [10, 15, 22.5, 40, 45, 52.5].every((x, i) => near(v[i], x)), JSON.stringify(v));
  const v2 = ST.evalSeries('vwap()', { ...b, t: t.slice(1), o: c.slice(1), h: c.slice(1), l: c.slice(1), c: c.slice(1), v: b.v.slice(1) });
  check('vwap() 분봉: 앞쪽 자료를 잘라도 둘째 날 값은 같음', near(v2[2], 40) && near(v2[4], 52.5), JSON.stringify(v2));
}

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
