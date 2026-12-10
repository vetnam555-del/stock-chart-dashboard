// TA-Lib 이 자기 계산을 검사할 때 쓰는 회귀 시험표의 기대값과, 이 대시보드의 지표 계산을 견준다.
// 기대값은 tests/fixtures/talib_vectors.json (출처·추출 방법은 그 파일의 provenance 와 talib_vectors.md).
// 돌리는 법(이 폴더에서):  jsc -m tests/talib.mjs      자세히 보려면 뒤에  -- -v
import * as I from '../web/js/lib/indicators.js';

const J = JSON.parse(readFile('tests/fixtures/talib_vectors.json'));
const verbose = typeof scriptArgs !== 'undefined' && scriptArgs.includes('-v');
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const eq = (a, b) => Math.abs(a - b) < 1e-9;
const maOk = (t) => typeof t === 'string' && Object.prototype.hasOwnProperty.call(I.MA_TYPES, t.toLowerCase());
const pick = (obj, key) => (obj && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : null);
const MACD_OUT = { outMACD: 'macd', outMACDSignal: 'signal', outMACDHist: 'hist' }, maExtOk = (t) => ['SMA', 'EMA', 'WMA', 'DEMA', 'TEMA', 'TRIMA'].includes(t);

// 함수마다: (매개변수, 입력 열, 출력 이름) → 값 배열. 이 대시보드에 없는 조합이면 null(건너뜀).
const MAP = {
  SMA: (p, s) => I.sma(s.inReal, p.optInTimePeriod), EMA: (p, s) => I.ema(s.inReal, p.optInTimePeriod), WMA: (p, s) => I.wma(s.inReal, p.optInTimePeriod),
  DEMA: (p, s) => I.dema(s.inReal, p.optInTimePeriod), TEMA: (p, s) => I.tema(s.inReal, p.optInTimePeriod), TRIMA: (p, s) => I.trima(s.inReal, p.optInTimePeriod),
  KAMA: (p, s) => I.kama(s.inReal, p.optInTimePeriod),
  RSI: (p, s) => I.rsi(s.inReal, p.optInTimePeriod), CMO: (p, s) => I.cmo(s.inReal, p.optInTimePeriod),
  MACD: (p, s, out) => pick(I.macd(s.inReal, p.optInFastPeriod, p.optInSlowPeriod, p.optInSignalPeriod), { outMACD: 'macd', outMACDSignal: 'signal', outMACDHist: 'hist' }[out]),
  BBANDS: (p, s, out) => (p.optInMAType === 'SMA' && eq(p.optInNbDevUp, p.optInNbDevDn) ? pick(I.bollinger(s.inReal, p.optInTimePeriod, p.optInNbDevUp), { outRealUpperBand: 'upper', outRealMiddleBand: 'mid', outRealLowerBand: 'lower' }[out]) : null),
  STOCH: (p, s, out) => (p.optInSlowK_MAType === 'SMA' && p.optInSlowD_MAType === 'SMA' ? pick(I.stochastic(s.inHigh, s.inLow, s.inClose, p.optInFastK_Period, p.optInSlowK_Period, p.optInSlowD_Period), { outSlowK: 'k', outSlowD: 'd' }[out]) : null),
  STOCHF: (p, s, out) => (p.optInFastD_MAType === 'SMA' ? pick(I.stochastic(s.inHigh, s.inLow, s.inClose, p.optInFastK_Period, 1, p.optInFastD_Period), { outFastK: 'k', outFastD: 'd' }[out]) : null),
  STOCHRSI: (p, s, out) => (p.optInFastD_MAType === 'SMA' ? pick(I.stochRsi(s.inReal, p.optInTimePeriod, p.optInFastK_Period, 1, p.optInFastD_Period), { outFastK: 'k', outFastD: 'd' }[out]) : null),
  TRANGE: (p, s) => I.trueRange(s.inHigh, s.inLow, s.inClose), ATR: (p, s) => I.atr(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod), NATR: (p, s) => I.natr(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod),
  ADX: (p, s) => I.dmi(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod).adx, DX: (p, s) => I.dmi(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod).dx,
  PLUS_DI: (p, s) => I.dmi(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod).plusDI, MINUS_DI: (p, s) => I.dmi(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod).minusDI,
  CCI: (p, s) => I.cci(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod), WILLR: (p, s) => I.williamsR(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod),
  MOM: (p, s) => I.momentum(s.inReal, p.optInTimePeriod), ROC: (p, s) => I.roc(s.inReal, p.optInTimePeriod),
  OBV: (p, s) => I.obv(s.inReal, s.inVolume), MFI: (p, s) => I.mfi(s.inHigh, s.inLow, s.inClose, s.inVolume, p.optInTimePeriod),
  AD: (p, s) => I.adLine(s.inHigh, s.inLow, s.inClose, s.inVolume), ADOSC: (p, s) => I.chaikinOscillator(s.inHigh, s.inLow, s.inClose, s.inVolume, p.optInFastPeriod, p.optInSlowPeriod),
  SAR: (p, s) => I.parabolicSar(s.inHigh, s.inLow, p.optInAcceleration, p.optInMaximum),
  AROON: (p, s, out) => pick(I.aroon(s.inHigh, s.inLow, p.optInTimePeriod), { outAroonUp: 'up', outAroonDown: 'down' }[out]), AROONOSC: (p, s) => I.aroon(s.inHigh, s.inLow, p.optInTimePeriod).osc,
  TRIX: (p, s) => I.trix(s.inReal, p.optInTimePeriod), ULTOSC: (p, s) => I.ultimateOscillator(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod1, p.optInTimePeriod2, p.optInTimePeriod3),
  PPO: (p, s) => (maOk(p.optInMAType) ? I.ppo(s.inReal, p.optInFastPeriod, p.optInSlowPeriod, p.optInMAType.toLowerCase()) : null),
  APO: (p, s) => (maOk(p.optInMAType) ? I.apo(s.inReal, p.optInFastPeriod, p.optInSlowPeriod, p.optInMAType.toLowerCase()) : null),
  STDDEV: (p, s) => I.stddev(s.inReal, p.optInTimePeriod, p.optInNbDev), VAR: (p, s) => I.variance(s.inReal, p.optInTimePeriod),  // TA-Lib 의 VAR 는 편차 배수를 쓰지 않는다
  LINEARREG: (p, s) => I.linearRegression(s.inReal, p.optInTimePeriod).value, LINEARREG_SLOPE: (p, s) => I.linearRegression(s.inReal, p.optInTimePeriod).slope,
  LINEARREG_INTERCEPT: (p, s) => I.linearRegression(s.inReal, p.optInTimePeriod).intercept,
  TSF: (p, s) => I.tsf(s.inReal, p.optInTimePeriod),
  MIN: (p, s) => I.lowest(s.inReal, p.optInTimePeriod), MAX: (p, s) => I.highest(s.inReal, p.optInTimePeriod),
  MIDPOINT: (p, s) => I.midpoint(s.inReal, p.optInTimePeriod),
  MIDPRICE: (p, s) => I.donchian(s.inHigh, s.inLow, p.optInTimePeriod).mid,
  // 2차로 더한 함수
  ADXR: (p, s) => I.adxr(s.inHigh, s.inLow, s.inClose, p.optInTimePeriod),
  PLUS_DM: (p, s) => I.directionalMovement(s.inHigh, s.inLow, p.optInTimePeriod).plusDM, MINUS_DM: (p, s) => I.directionalMovement(s.inHigh, s.inLow, p.optInTimePeriod).minusDM,
  BOP: (p, s) => I.bop(s.inOpen, s.inHigh, s.inLow, s.inClose),
  CORREL: (p, s) => I.correl(s.inReal0, s.inReal1, p.optInTimePeriod), BETA: (p, s) => I.beta(s.inReal0, s.inReal1, p.optInTimePeriod),
  ROCP: (p, s) => I.rocp(s.inReal, p.optInTimePeriod), ROCR: (p, s) => I.rocr(s.inReal, p.optInTimePeriod),
  MACDEXT: (p, s, out) => ([p.optInFastMAType, p.optInSlowMAType, p.optInSignalMAType].every(maExtOk)
    ? pick(I.macdExt(s.inReal, p.optInFastPeriod, p.optInSlowPeriod, p.optInSignalPeriod, p.optInFastMAType.toLowerCase(), p.optInSlowMAType.toLowerCase(), p.optInSignalMAType.toLowerCase()), MACD_OUT[out]) : null),
  MACDFIX: (p, s, out) => pick(I.macdFix(s.inReal, p.optInSignalPeriod), MACD_OUT[out]),
};

const stat = {}, fails = [], memo = new Map(), skipWhy = {};
const bump = (f, k) => { stat[f] = stat[f] || { pass: 0, fail: 0, skip: 0, worst: 0 }; stat[f][k]++; };
const skip = (c, why) => { bump(c.func, 'skip'); skipWhy[why] = (skipWhy[why] || 0) + 1; };

for (const c of J.cases) {
  if (c.seriesId !== 'ref252') { skip(c, '다른 시계열(38봉 예제)'); continue; }
  if (c.compatibility !== 'DEFAULT') { skip(c, '메타스톡 호환 방식(첫 값을 단순 평균이 아닌 첫 봉으로 시작)'); continue; }
  if (c.unstablePeriod) { skip(c, '불안정 구간을 따로 준 사례'); continue; }
  if (c.startIdx !== 0 && c.fullRangeEquivalent !== true) { skip(c, '중간에서 시작해서 값이 달라지는 사례(앞 자료를 일부러 쓰지 않음)'); continue; }
  if (c.expectedRetCode !== 'TA_SUCCESS' || !isNum(c.expected) || !Number.isInteger(c.barIndex)) { skip(c, '값 비교가 아닌 사례(오류 처리 등)'); continue; }
  if ((c.func === 'PLUS_DI' || c.func === 'MINUS_DI') && c.params.optInTimePeriod === 1) { skip(c, '기간 1의 특수 처리(기준 쪽은 100을 곱하지 않음)'); continue; }
  const fn = MAP[c.func]; if (!fn) { skip(c, '이 대시보드에 없는 함수'); continue; }
  const key = JSON.stringify([c.func, c.params, c.inputs, c.output]);
  if (!memo.has(key)) { const s = Object.fromEntries(Object.entries(c.inputs).map(([k, col]) => [k, J.series[col]])); let arr = null; try { arr = fn(c.params, s, c.output); } catch (e) { arr = { error: String(e) }; } memo.set(key, arr); }
  const arr = memo.get(key);
  if (arr === null || arr === undefined) { skip(c, '이 대시보드에 없는 매개변수 조합(이동평균 종류 등)'); continue; }
  // 허용 오차: 기준 쪽이 정한 값(손으로 쓴 시험표 0.01, 고정값 표 0~1e-13). 다만 고정값 표는 더하는 순서에 따라
  // 끝자리(1e-13 안팎)가 달라지므로 값 크기의 10억분의 1까지는 같다고 본다.
  const tol = Math.max(isNum(c.tolerance) ? c.tolerance : 0.01, 1e-9 * Math.max(1, Math.abs(c.expected))), actual = Array.isArray(arr) ? arr[c.barIndex] : NaN, diff = isNum(actual) ? Math.abs(actual - c.expected) : Infinity;
  if (diff <= tol) { bump(c.func, 'pass'); stat[c.func].worst = Math.max(stat[c.func].worst, diff); }
  else { bump(c.func, 'fail'); fails.push({ id: c.id, func: c.func, output: c.output, params: c.params, bar: c.barIndex, expected: c.expected, actual, diff, tol, suite: c.suite, err: arr && arr.error }); }
}

let pass = 0, fail = 0, skipped = 0; const names = Object.keys(stat).sort();
for (const f of names) { pass += stat[f].pass; fail += stat[f].fail; skipped += stat[f].skip; }
print(`TA-Lib 기준값 대조 (기준 저장소 ${J.provenance.repo}, 커밋 ${String(J.provenance.commit).slice(0, 10)}, 252봉 기준 시계열)`);
print('함수'.padEnd(22) + '통과'.padStart(6) + '실패'.padStart(6) + '건너뜀'.padStart(7) + '   가장 큰 차이');
for (const f of names) { const s = stat[f]; if (s.pass + s.fail === 0 && !verbose) continue; print(f.padEnd(22) + String(s.pass).padStart(8) + String(s.fail).padStart(8) + String(s.skip).padStart(8) + '   ' + (s.pass ? s.worst.toExponential(2) : '-')); }
const compared = names.filter((f) => stat[f].pass + stat[f].fail > 0), notCompared = names.filter((f) => stat[f].pass + stat[f].fail === 0);
print(`\n견준 함수 ${compared.length}가지, 견주지 못한 함수 ${notCompared.length}가지(${notCompared.join(', ') || '없음'})`);
print('건너뛴 까닭: ' + Object.entries(skipWhy).map(([k, v]) => `${k} ${v}건`).join(' / '));
if (fails.length) { print(`\n실패 ${fails.length}건 가운데 앞 ${Math.min(fails.length, verbose ? 200 : 25)}건:`);
  for (const f of fails.slice(0, verbose ? 200 : 25)) print(`  ${f.func}${f.output ? '.' + f.output : ''} ${JSON.stringify(f.params)} 봉 ${f.bar}: 기대 ${f.expected}, 계산 ${f.actual}, 차이 ${isNum(f.diff) ? f.diff.toExponential(2) : f.diff} (허용 ${f.tol}, ${f.suite}, ${f.id})${f.err ? ' 오류 ' + f.err : ''}`); }
print(`\nTA-Lib 대조 결과: 통과 ${pass}건, 실패 ${fail}건, 건너뜀 ${skipped}건`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
