// 차트에 넣을 수 있는 지표 목록. where: 'main' 은 가격 창에 겹쳐 그리고, 'pane' 은 아래에 따로 창을 만든다.
// future: 앞날 쪽으로 더 그리는 칸 수(숫자 또는 매개변수를 받는 함수). warnText: 뒤에 오는 봉에 따라 모습이 바뀌거나 늦게 정해지는 지표에 붙이는 글.
// 계열의 unit: 'price' 는 값이 가격과 같은 단위라는 표시로, 소수 자릿수를 가격 크기에 맞추게 한다(ui/chart.js 의 seriesDigits).
import * as I from '../lib/indicators.js';
import { regressionChannel } from '../lib/patterns.js';
import { barKind, tradeDays } from '../lib/warmup.js';

// 가격 위에 겹치는 선은 캔들의 빨강·파랑·초록과 헷갈리지 않는 색만 쓴다
const OV = ['--s2', '--s3', '--s4', '--s5', '--s7'];
const line = (data, color, label, extra = {}) => ({ type: 'line', data, color, label, ...extra });
const P = (key, label, def, min = 1, max = 500, step = 1) => ({ key, label, def, min, max, step });
const ma = (id, name, fn, def = 20) => ({ id, name, group: '이동평균', where: 'main', params: [P('n', '기간', def)], build: (b, p) => [line(fn(b, p.n), '--s5', `${name.split('(')[0].trim()} ${p.n}`)] });
const multi = (id, name, fn, defs) => ({ id, name, group: '이동평균', where: 'main', params: defs.map((d, k) => P(`p${k + 1}`, `기간 ${k + 1}`, d, 0)),
  build: (b, p) => defs.map((_, k) => p[`p${k + 1}`]).map((n, k) => (n > 0 ? line(fn(b.c, n), OV[k % 5], `${id.toUpperCase()} ${n}`) : null)).filter(Boolean) });
const band = (r, color, label, withMid = true) => [{ type: 'band', upper: r.upper, lower: r.lower, color, alpha: 0.08 }, line(r.upper, color, `${label} 상단`, { width: 1 }), line(r.lower, color, `${label} 하단`, { width: 1 }), withMid ? line(r.mid, color, `${label} 중심`, { width: 1, dash: [4, 3] }) : null].filter(Boolean);
// 거래량이 하나도 없는 자산(지수, 환율)의 거래량 창은 빈 창이나 0 인 선이 된다. 까닭을 창 이름에 적는다
const noVolume = (build) => (b, p) => { const r = build(b, p); return b.v.some((x) => x > 0) ? r : { ...r, title: `${r.title} · 거래량 자료 없음` }; };
const pane = (id, name, group, params, build) => ({ id, name, group, where: 'pane', params, build: group === '거래량' ? noVolume(build) : build });
const ZERO = { value: 0, dash: false };

// ---- 봉 간격·기간 도우미
export { barKind };
const localDay = (b) => { const off = b.gmtoffset || 0; return b.t.map((t) => Math.floor((t + off) / 86400)); };
// 분·시간봉이면 거래일 번호(날이 바뀌면 VWAP 을 다시 쌓는다), 아니면 null
const sessions = (b) => (barKind(b) === 'intra' ? tradeDays(b) : null);
// 1년에 봉이 몇 개인지(연율로 바꿀 때 쓴다). 토·일 모두 봉이 있으면(쉬지 않는 시장) 1년을 365일로, 아니면 252거래일로 본다.
// 분·시간봉은 하루에 든 봉 수의 중앙값을 곱하고, 주봉은 52, 월봉은 12.
export function barsPerYear(b) {
  const kind = barKind(b);
  if (kind === 'month') return 12;
  if (kind === 'week') return 52;
  const counts = new Map(); let sat = false, sun = false;
  for (const d of localDay(b)) { const w = (((d + 4) % 7) + 7) % 7; if (w === 6) sat = true; else if (w === 0) sun = true; counts.set(d, (counts.get(d) || 0) + 1); }   // 1970-01-01 은 목요일
  const year = sat && sun ? 365 : 252;
  if (kind === 'day' || !counts.size) return year;
  const cs = [...counts.values()].sort((x, y) => x - y);
  return year * cs[cs.length >> 1];
}
// 기간 피벗에 쓰는 기간 번호: 분·시간봉은 거래일, 일봉은 달, 주봉·월봉은 해
export function periodKeys(b) {
  const kind = barKind(b), off = b.gmtoffset || 0;
  if (kind === 'intra') return tradeDays(b);
  return b.t.map((t) => { const d = new Date((t + off) * 1000); return kind === 'day' ? d.getUTCFullYear() * 12 + d.getUTCMonth() : d.getUTCFullYear(); });
}
const MA_CODES = ['sma', 'ema', 'wma', 'dema', 'tema', 'trima'], MA_NAMES = ['단순', '지수', '가중', 'DEMA', 'TEMA', '삼각'], PIVOT_KINDS = ['classic', 'fibonacci', 'camarilla'];
const code = (x, max) => Math.max(0, Math.min(max, Math.round(x) || 0));
const macdPane = (title, m) => ({ title, lines: [ZERO], series: [{ type: 'hist', data: m.hist, label: '막대', unit: 'price' }, line(m.macd, '--s2', 'MACD', { unit: 'price' }), line(m.signal, '--s7', '시그널', { unit: 'price' })] });

export const INDICATORS = [
  multi('sma', '단순 이동평균(SMA)', I.sma, [20, 60, 120, 0]),
  multi('ema', '지수 이동평균(EMA)', I.ema, [12, 26, 0]),
  ma('wma', '가중 이동평균(WMA)', (b, n) => I.wma(b.c, n)), ma('hma', '헐 이동평균(HMA)', (b, n) => I.hma(b.c, n)), ma('dema', '이중 지수 이동평균(DEMA)', (b, n) => I.dema(b.c, n)),
  ma('tema', '삼중 지수 이동평균(TEMA)', (b, n) => I.tema(b.c, n)), ma('trima', '삼각 이동평균(TRIMA)', (b, n) => I.trima(b.c, n)), ma('kama', '적응형 이동평균(KAMA)', (b, n) => I.kama(b.c, n), 30),
  ma('vwma', '거래량 가중 이동평균(VWMA)', (b, n) => I.vwma(b.c, b.v, n)),
  { id: 'bb', name: '볼린저 밴드', group: '밴드·채널', where: 'main', params: [P('n', '기간', 20), P('k', '표준편차 배수', 2, 0.5, 5, 0.1)], build: (b, p) => band(I.bollinger(b.c, p.n, p.k), '--s7', '볼린저') },
  { id: 'keltner', name: '켈트너 채널', group: '밴드·채널', where: 'main', params: [P('n', '기간', 20), P('a', 'ATR 기간', 10), P('k', 'ATR 배수', 2, 0.5, 6, 0.1)], build: (b, p) => band(I.keltner(b.h, b.l, b.c, p.n, p.a, p.k), '--s3', '켈트너') },
  { id: 'donchian', name: '돈치안 채널', group: '밴드·채널', where: 'main', params: [P('n', '기간', 20)], build: (b, p) => band(I.donchian(b.h, b.l, p.n), '--s4', '돈치안') },
  { id: 'envelope', name: '엔벨로프(이동평균 ±%)', group: '밴드·채널', where: 'main', params: [P('n', '기간', 20), P('pct', '폭(%)', 5, 0.5, 30, 0.5)], build: (b, p) => band(I.envelope(b.c, p.n, p.pct), '--s2', '엔벨로프') },
  { id: 'regch', name: '선형회귀 채널', group: '밴드·채널', where: 'main', warnText: '늘 마지막 n봉에 맞춰 다시 긋습니다. 새 봉이 오면 지난 구간까지 채널 전체가 움직입니다.', params: [P('n', '기간', 100, 20, 1000), P('k', '표준편차 배수', 2, 0.5, 4, 0.5)], build: (b, p) => {
    const r = regressionChannel(b.c, p.n, p.k); if (!r) return [];
    const mk = (shift) => b.c.map((_, i) => (i >= r.from ? r.startValue + r.slope * (i - r.from) + shift : NaN));
    return [{ type: 'band', upper: mk(r.sd * r.k), lower: mk(-r.sd * r.k), color: '--s3', alpha: 0.08 }, line(mk(0), '--s3', `회귀선 ${p.n} (R² ${r.r2.toFixed(2)})`, { width: 1.5 }), line(mk(r.sd * r.k), '--s3', '', { width: 1 }), line(mk(-r.sd * r.k), '--s3', '', { width: 1 })];
  } },
  { id: 'ichimoku', name: '일목균형표', group: '추세', where: 'main', future: (p) => p.b, warnText: '후행스팬은 지금 종가를 기준선 기간만큼 앞선 봉에 옮겨 그린 선입니다. 그 봉 당시에는 알 수 없던 값입니다.', params: [P('a', '전환선', 9), P('b', '기준선', 26), P('c', '선행스팬B', 52)], build: (b, p) => {
    const k = I.ichimoku(b.h, b.l, b.c, p.a, p.b, p.c, p.b);
    return [{ type: 'cloud', a: k.senkouA, b: k.senkouB, colorUp: '--s3', colorDown: '--s5', alpha: 0.14, label: '구름' }, line(k.tenkan, '--s2', '전환선', { width: 1.5 }), line(k.kijun, '--s7', '기준선', { width: 1.5 }), line(k.chikou, '--s4', '후행스팬', { width: 1, dash: [3, 3] })];
  } },
  { id: 'psar', name: '파라볼릭 SAR', group: '추세', where: 'main', params: [P('a', '가속', 0.02, 0.005, 0.2, 0.005), P('m', '최대', 0.2, 0.05, 1, 0.05)], build: (b, p) => [{ type: 'dots', data: I.parabolicSar(b.h, b.l, p.a, p.m), color: '--s4', label: 'SAR' }] },
  { id: 'supertrend', name: '슈퍼트렌드', group: '추세', where: 'main', params: [P('n', 'ATR 기간', 10), P('m', '배수', 3, 0.5, 8, 0.5)], build: (b, p) => [line(I.supertrend(b.h, b.l, b.c, p.n, p.m).line, '--s2', `슈퍼트렌드 ${p.n}/${p.m}`)] },
  // warm: false … 보이는 기간에 기준점을 두는 지표라 앞선 봉을 더 넣어 계산하지 않는다(views/chart.js 의 지표 예열)
  { id: 'vwap', name: 'VWAP(거래량 가중 평균가)', group: '거래량', where: 'main', warm: false, params: [], build: (b) => {
    const ses = sessions(b);
    return [line(I.vwap(b.h, b.l, b.c, b.v, ses), '--s5', ses ? 'VWAP(당일)' : 'VWAP(자료 처음부터 누적)')];
  } },
  pane('rsi', 'RSI', '모멘텀', [P('n', '기간', 14)], (b, p) => ({ title: `RSI(${p.n})`, range: [0, 100], lines: [{ value: 70 }, { value: 30 }], series: [line(I.rsi(b.c, p.n), '--s7', 'RSI')] })),
  pane('macd', 'MACD', '모멘텀', [P('f', '빠른 기간', 12), P('s', '느린 기간', 26), P('g', '시그널', 9)], (b, p) => macdPane(`MACD(${p.f},${p.s},${p.g})`, I.macd(b.c, p.f, p.s, p.g))),
  pane('stoch', '스토캐스틱', '모멘텀', [P('k', '%K 기간', 14), P('s', '%K 평활', 3), P('d', '%D 기간', 3)], (b, p) => { const s = I.stochastic(b.h, b.l, b.c, p.k, p.s, p.d); return { title: `스토캐스틱(${p.k},${p.s},${p.d})`, range: [0, 100], lines: [{ value: 80 }, { value: 20 }], series: [line(s.k, '--s2', '%K'), line(s.d, '--s7', '%D')] }; }),
  pane('stochrsi', '스토캐스틱 RSI', '모멘텀', [P('r', 'RSI 기간', 14), P('k', '스토캐스틱 기간', 14)], (b, p) => { const s = I.stochRsi(b.c, p.r, p.k, 3, 3); return { title: `스토캐스틱 RSI(${p.r},${p.k})`, range: [0, 100], lines: [{ value: 80 }, { value: 20 }], series: [line(s.k, '--s2', '%K'), line(s.d, '--s7', '%D')] }; }),
  pane('cci', 'CCI', '모멘텀', [P('n', '기간', 20)], (b, p) => ({ title: `CCI(${p.n})`, lines: [{ value: 100 }, { value: -100 }], series: [line(I.cci(b.h, b.l, b.c, p.n), '--s3', 'CCI')] })),
  pane('willr', '윌리엄스 %R', '모멘텀', [P('n', '기간', 14)], (b, p) => ({ title: `윌리엄스 %R(${p.n})`, range: [-100, 0], lines: [{ value: -20 }, { value: -80 }], series: [line(I.williamsR(b.h, b.l, b.c, p.n), '--s5', '%R')] })),
  pane('roc', 'ROC(변화율)', '모멘텀', [P('n', '기간', 10)], (b, p) => ({ title: `ROC(${p.n}) %`, lines: [{ value: 0, dash: false }], series: [line(I.roc(b.c, p.n), '--s2', 'ROC')] })),
  pane('mom', '모멘텀', '모멘텀', [P('n', '기간', 10)], (b, p) => ({ title: `모멘텀(${p.n})`, lines: [{ value: 0, dash: false }], series: [line(I.momentum(b.c, p.n), '--s3', '모멘텀', { unit: 'price' })] })),
  pane('cmo', 'CMO', '모멘텀', [P('n', '기간', 14)], (b, p) => ({ title: `CMO(${p.n})`, range: [-100, 100], lines: [{ value: 50 }, { value: -50 }], series: [line(I.cmo(b.c, p.n), '--s7', 'CMO')] })),
  pane('ppo', 'PPO', '모멘텀', [P('f', '빠른 기간', 12), P('s', '느린 기간', 26)], (b, p) => ({ title: `PPO(${p.f},${p.s}) %`, lines: [{ value: 0, dash: false }], series: [line(I.ppo(b.c, p.f, p.s), '--s2', 'PPO', { digits: 3 })] })),
  pane('trix', 'TRIX', '모멘텀', [P('n', '기간', 15)], (b, p) => ({ title: `TRIX(${p.n})`, lines: [{ value: 0, dash: false }], series: [line(I.trix(b.c, p.n), '--s4', 'TRIX', { digits: 4 })] })),
  pane('uo', '얼티밋 오실레이터', '모멘텀', [], (b) => ({ title: '얼티밋 오실레이터(7,14,28)', range: [0, 100], lines: [{ value: 70 }, { value: 30 }], series: [line(I.ultimateOscillator(b.h, b.l, b.c), '--s5', 'UO')] })),
  pane('ao', '어썸 오실레이터', '모멘텀', [], (b) => ({ title: '어썸 오실레이터(5,34)', lines: [{ value: 0, dash: false }], series: [{ type: 'hist', data: I.awesomeOscillator(b.h, b.l), label: 'AO', unit: 'price' }] })),
  pane('adx', 'ADX·방향지수(DMI)', '추세', [P('n', '기간', 14)], (b, p) => { const d = I.dmi(b.h, b.l, b.c, p.n); return { title: `ADX(${p.n})`, lines: [{ value: 25 }], series: [line(d.adx, '--s4', 'ADX'), line(d.plusDI, '--s3', '+DI', { width: 1.5 }), line(d.minusDI, '--s5', '-DI', { width: 1.5 })] }; }),
  pane('aroon', '아룬', '추세', [P('n', '기간', 25)], (b, p) => { const a = I.aroon(b.h, b.l, p.n); return { title: `아룬(${p.n})`, range: [0, 100], series: [line(a.up, '--s3', '상승'), line(a.down, '--s5', '하락')] }; }),
  pane('disparity', '이격도', '추세', [P('n', '기간', 20)], (b, p) => ({ title: `이격도(${p.n}) %`, lines: [{ value: 100, dash: false }], series: [line(I.disparity(b.c, p.n), '--s2', '이격도')] })),
  pane('lrslope', '선형회귀 기울기', '추세', [P('n', '기간', 20)], (b, p) => ({ title: `선형회귀 기울기(${p.n})`, lines: [{ value: 0, dash: false }], series: [line(I.linearRegression(b.c, p.n).slope, '--s3', '기울기', { unit: 'price' })] })),
  pane('elder', '엘더 레이', '추세', [P('n', '기간', 13)], (b, p) => { const e = I.elderRay(b.h, b.l, b.c, p.n); return { title: `엘더 레이(${p.n})`, lines: [{ value: 0, dash: false }], series: [line(e.bull, '--s3', '황소 힘', { unit: 'price' }), line(e.bear, '--s5', '곰 힘', { unit: 'price' })] }; }),
  pane('atr', 'ATR(평균 실제 범위)', '변동성', [P('n', '기간', 14)], (b, p) => ({ title: `ATR(${p.n})`, series: [line(I.atr(b.h, b.l, b.c, p.n), '--s2', 'ATR', { unit: 'price' })] })),
  pane('natr', 'ATR 비율(%)', '변동성', [P('n', '기간', 14)], (b, p) => ({ title: `ATR/종가(${p.n}) %`, series: [line(I.natr(b.h, b.l, b.c, p.n), '--s2', 'NATR')] })),
  pane('hv', '역사적 변동성', '변동성', [P('n', '기간', 20)], (b, p) => ({ title: `역사적 변동성(${p.n}) 연 %`, series: [line(I.historicalVolatility(b.c, p.n, barsPerYear(b)), '--s7', '변동성')] })),
  // 'bbw' 는 예전에 %B 와 밴드폭을 한 축에 그리던 지표의 이름이다. 저장된 설정이 그대로 열리도록 %B 가 이어받고 밴드폭은 따로 뺐다(0~1 과 4~60 을 한 축에 그리면 %B 가 평평해진다).
  pane('bbw', '볼린저 %B', '변동성', [P('n', '기간', 20)], (b, p) => ({ title: `볼린저 %B(${p.n})`, lines: [{ value: 1 }, { value: 0.5 }, { value: 0 }], series: [line(I.bollinger(b.c, p.n, 2).percentB, '--s7', '%B')] })),
  pane('bbwidth', '볼린저 밴드폭(%)', '변동성', [P('n', '기간', 20)], (b, p) => ({ title: `볼린저 밴드폭(${p.n}) %`, series: [line(I.bollinger(b.c, p.n, 2).bandwidth, '--s4', '밴드폭')] })),
  pane('zscore', 'Z 점수', '변동성', [P('n', '기간', 20)], (b, p) => ({ title: `Z 점수(${p.n})`, lines: [{ value: 2 }, { value: -2 }, { value: 0, dash: false }], series: [line(I.zscore(b.c, p.n), '--s3', 'Z')] })),
  pane('obv', 'OBV', '거래량', [], (b) => ({ title: 'OBV', series: [line(I.obv(b.c, b.v), '--s3', 'OBV')] })),
  pane('mfi', 'MFI(자금 흐름 지수)', '거래량', [P('n', '기간', 14)], (b, p) => ({ title: `MFI(${p.n})`, range: [0, 100], lines: [{ value: 80 }, { value: 20 }], series: [line(I.mfi(b.h, b.l, b.c, b.v, p.n), '--s5', 'MFI')] })),
  pane('cmf', 'CMF(차이킨 자금 흐름)', '거래량', [P('n', '기간', 20)], (b, p) => ({ title: `CMF(${p.n})`, lines: [{ value: 0, dash: false }], series: [line(I.cmf(b.h, b.l, b.c, b.v, p.n), '--s3', 'CMF', { digits: 3 })] })),
  pane('adl', '매집·분산선(A/D)', '거래량', [], (b) => ({ title: '매집·분산선', series: [line(I.adLine(b.h, b.l, b.c, b.v), '--s2', 'A/D')] })),
  pane('chaikin', '차이킨 오실레이터', '거래량', [], (b) => ({ title: '차이킨 오실레이터(3,10)', lines: [{ value: 0, dash: false }], series: [line(I.chaikinOscillator(b.h, b.l, b.c, b.v), '--s4', '차이킨')] })),
  pane('force', '포스 인덱스', '거래량', [P('n', '기간', 13)], (b, p) => ({ title: `포스 인덱스(${p.n})`, lines: [{ value: 0, dash: false }], series: [line(I.forceIndex(b.c, b.v, p.n), '--s7', '포스')] })),
  pane('pvt', 'PVT(가격·거래량 추세)', '거래량', [], (b) => ({ title: 'PVT', series: [line(I.pvt(b.c, b.v), '--s5', 'PVT')] })),
  // ================= 2차로 더한 지표. 계산은 lib/indicators.js, 검산은 tests/talib.mjs(TA-Lib 기준값)와 tests/indicators2.mjs(손계산 예제)
  // ---- 이동평균
  ma('rma', '와일더 이동평균(RMA·SMMA)', (b, n) => I.rma(b.c, n), 14), ma('zlema', '제로랙 지수 이동평균(ZLEMA)', (b, n) => I.zlema(b.c, n)),
  { id: 't3', name: 'T3 이동평균', group: '이동평균', where: 'main', params: [P('n', '기간', 5), P('v', '부피 계수', 0.7, 0, 1, 0.05)], build: (b, p) => [line(I.t3(b.c, p.n, p.v), '--s5', `T3 ${p.n}`)] },
  { id: 'alma', name: '아르노 르구 이동평균(ALMA)', group: '이동평균', where: 'main', params: [P('n', '기간', 9), P('o', '중심(0 옛 봉 ~ 1 지금 봉)', 0.85, 0, 1, 0.05), P('s', '종 모양의 폭(시그마)', 6, 1, 20, 0.5)], build: (b, p) => [line(I.alma(b.c, p.n, p.o, p.s), '--s5', `ALMA ${p.n}`)] },
  ma('mcginley', '맥긴리 다이내믹', (b, n) => I.mcginley(b.c, n), 14),
  { id: 'vidya', name: '변동성 적응 이동평균(VIDYA)', group: '이동평균', where: 'main', params: [P('n', '기간', 14), P('m', 'CMO 기간', 9)], build: (b, p) => [line(I.vidya(b.c, p.n, p.m), '--s5', `VIDYA ${p.n}`)] },
  ma('linreg', '선형회귀선(LSMA)', (b, n) => I.linearRegression(b.c, n).value, 25), ma('tsf', '시계열 예측선(TSF)', (b, n) => I.tsf(b.c, n), 14),
  { id: 'gmma', name: '구피 다중 이동평균(GMMA)', group: '이동평균', where: 'main', params: [], build: (b) => [[3, 5, 8, 10, 12, 15], [30, 35, 40, 45, 50, 60]].flatMap((g, k) => g.map((n, j) => line(I.ema(b.c, n), k ? '--s5' : '--s3', j === 0 || j === 5 ? `GMMA ${n}` : '', { width: 1 }))) },
  // ---- 밴드·채널·기준선
  { id: 'closech', name: '종가 채널(n봉 최고·최저 종가)', group: '밴드·채널', where: 'main', params: [P('n', '기간', 20)], build: (b, p) => band({ upper: I.highest(b.c, p.n), lower: I.lowest(b.c, p.n), mid: I.midpoint(b.c, p.n) }, '--s2', '종가 채널') },
  { id: 'chandelier', name: '샹들리에 청산선', group: '밴드·채널', where: 'main', params: [P('n', '기간', 22), P('k', 'ATR 배수', 3, 0.5, 8, 0.5)], build: (b, p) => { const r = I.chandelier(b.h, b.l, b.c, p.n, p.k); return [line(r.long, '--s3', `샹들리에 매수 쪽 ${p.n}/${p.k}`, { width: 1.5 }), line(r.short, '--s5', '샹들리에 매도 쪽', { width: 1.5 })]; } },
  { id: 'cks', name: '샹드 크롤 스톱', group: '밴드·채널', where: 'main', params: [P('p', 'ATR 기간', 10), P('x', 'ATR 배수', 1, 0.5, 5, 0.5), P('q', '스톱 기간', 9)], build: (b, p) => { const r = I.chandeKrollStop(b.h, b.l, b.c, p.p, p.x, p.q); return [line(r.long, '--s3', `크롤 스톱 매수 쪽 ${p.p}/${p.x}/${p.q}`, { width: 1.5 }), line(r.short, '--s5', '크롤 스톱 매도 쪽', { width: 1.5 })]; } },
  { id: 'pivots', name: '기간 피벗(앞 기간의 고·저·종)', group: '밴드·채널', where: 'main', params: [P('k', '종류(0 표준 · 1 피보나치 · 2 카마릴라)', 0, 0, 2)], build: (b, p) => {
    const pv = I.periodPivots(b.h, b.l, b.c, periodKeys(b), PIVOT_KINDS[code(p.k, 2)], b.years);   // years: 주봉일 때 월봉에서 낸 해마다의 값(views/chart.js)
    return [['P', '--s7'], ['R1', '--s5'], ['S1', '--s3'], ['R2', '--s5'], ['S2', '--s3']].map(([k, c]) => ({ type: 'dots', data: pv[k], color: c, label: `피벗 ${k}` }));
  } },
  // ---- 추세
  { id: 'fractals', name: '윌리엄스 프랙털', group: '추세', where: 'main', warnText: '표시는 고점·저점이 난 봉에 찍히지만, 그 뒤로 양옆 봉 수만큼 봉이 더 지나야 정해집니다. 그 봉 당시에는 알 수 없습니다.', params: [P('k', '양옆 봉 수', 2, 1, 10)], build: (b, p) => { const f = I.fractals(b.h, b.l, code(p.k, 10) || 1); return [{ type: 'dots', data: f.up, color: '--s5', label: '프랙털 위' }, { type: 'dots', data: f.down, color: '--s3', label: '프랙털 아래' }]; } },
  { id: 'alligator', name: '윌리엄스 앨리게이터', group: '추세', where: 'main', future: 8, params: [], build: (b) => { const a = I.alligator(b.h, b.l); return [line(a.jaw, '--s7', '턱(13봉, 8봉 앞)', { width: 1.5 }), line(a.teeth, '--s5', '이빨(8봉, 5봉 앞)', { width: 1.5 }), line(a.lips, '--s3', '입술(5봉, 3봉 앞)', { width: 1.5 })]; } },
  { id: 'zigzag', name: '지그재그', group: '추세', where: 'main', warnText: '점선으로 그린 마지막 구간은 새 봉이 오면 바뀝니다. 앞선 전환점도 정한 비율만큼 되돌린 뒤에야 정해진 것이라 그 봉 당시에는 알 수 없습니다.', params: [P('k', '되돌림(%)', 5, 0.5, 50, 0.5)], build: (b, p) => {
    const z = I.zigzag(b.h, b.l, p.k), fixed = z.pivots.filter((x) => !x.open), from = fixed.length ? fixed[fixed.length - 1].i : 0;
    // 아직 정해지지 않은 마지막 구간은 점선으로 따로 그린다. 범례와 표의 값은 앞쪽 선이 두 구간을 모두 맡는다(full)
    return [line(z.line.map((v, i) => (i <= from ? v : NaN)), '--s4', `지그재그 ${p.k}%`, { width: 1.5, full: z.line }), line(z.line.map((v, i) => (i >= from ? v : NaN)), '--s4', '', { width: 1.5, dash: [4, 4] })];
  } },
  pane('adxr', 'ADXR', '추세', [P('n', '기간', 14)], (b, p) => ({ title: `ADXR(${p.n})`, lines: [{ value: 25 }], series: [line(I.adxr(b.h, b.l, b.c, p.n), '--s4', 'ADXR'), line(I.dmi(b.h, b.l, b.c, p.n).adx, '--s7', 'ADX', { width: 1 })] })),
  pane('dm', '방향 이동(+DM·-DM)', '추세', [P('n', '기간', 14)], (b, p) => { const d = I.directionalMovement(b.h, b.l, p.n); return { title: `방향 이동(${p.n})`, series: [line(d.plusDM, '--s3', '+DM', { unit: 'price' }), line(d.minusDM, '--s5', '-DM', { unit: 'price' })] }; }),
  pane('aroonosc', '아룬 오실레이터', '추세', [P('n', '기간', 25)], (b, p) => ({ title: `아룬 오실레이터(${p.n})`, range: [-100, 100], lines: [ZERO], series: [line(I.aroon(b.h, b.l, p.n).osc, '--s2', '아룬 오실레이터')] })),
  pane('vortex', '보텍스', '추세', [P('n', '기간', 14)], (b, p) => { const v = I.vortex(b.h, b.l, b.c, p.n); return { title: `보텍스(${p.n})`, lines: [{ value: 1 }], series: [line(v.plus, '--s3', 'VI+', { digits: 3 }), line(v.minus, '--s5', 'VI-', { digits: 3 })] }; }),
  pane('mass', '매스 인덱스', '추세', [P('e', 'EMA 기간', 9), P('s', '합 기간', 25)], (b, p) => ({ title: `매스 인덱스(${p.e},${p.s})`, lines: [{ value: 27 }, { value: 26.5 }], series: [line(I.massIndex(b.h, b.l, p.e, p.s), '--s2', '매스')] })),
  pane('chop', '초피니스 지수', '추세', [P('n', '기간', 14, 2)], (b, p) => ({ title: `초피니스(${p.n})`, lines: [{ value: 61.8 }, { value: 38.2 }], series: [line(I.choppiness(b.h, b.l, b.c, p.n), '--s7', '초피니스')] })),
  pane('kst', 'KST', '추세', [P('g', '시그널', 9)], (b, p) => { const k = I.kst(b.c, [10, 15, 20, 30], [10, 10, 10, 15], p.g); return { title: `KST(10,15,20,30 · ${p.g})`, lines: [ZERO], series: [line(k.kst, '--s2', 'KST'), line(k.signal, '--s7', '시그널')] }; }),
  pane('qstick', '큐스틱', '추세', [P('n', '기간', 14)], (b, p) => ({ title: `큐스틱(${p.n})`, lines: [ZERO], series: [line(I.qstick(b.o, b.c, p.n), '--s3', '큐스틱', { unit: 'price' })] })),
  pane('er', '효율 비율(카우프만)', '추세', [P('n', '기간', 10)], (b, p) => ({ title: `효율 비율(${p.n})`, range: [0, 1], series: [line(I.efficiencyRatio(b.c, p.n), '--s4', '효율 비율', { digits: 3 })] })),
  // ---- 모멘텀
  pane('rocp', '변화율(비율, ROCP)', '모멘텀', [P('n', '기간', 10)], (b, p) => ({ title: `ROCP(${p.n})`, lines: [ZERO], series: [line(I.rocp(b.c, p.n), '--s2', 'ROCP', { digits: 4 })] })),
  pane('rocr', '변화율(배수, ROCR)', '모멘텀', [P('n', '기간', 10)], (b, p) => ({ title: `ROCR(${p.n})`, lines: [{ value: 1, dash: false }], series: [line(I.rocr(b.c, p.n), '--s2', 'ROCR', { digits: 4 })] })),
  pane('apo', 'APO(가격 오실레이터, 차이)', '모멘텀', [P('f', '빠른 기간', 12), P('s', '느린 기간', 26)], (b, p) => ({ title: `APO(${p.f},${p.s})`, lines: [ZERO], series: [line(I.apo(b.c, p.f, p.s), '--s2', 'APO', { unit: 'price' })] })),
  pane('macdext', 'MACD(이동평균 종류 선택)', '모멘텀', [P('f', '빠른 기간', 12), P('s', '느린 기간', 26), P('g', '시그널', 9), P('t', 'MACD 선의 평균 종류(0 단순 · 1 지수 · 2 가중 · 3 DEMA · 4 TEMA · 5 삼각)', 1, 0, 5), P('u', '시그널의 평균 종류(0~5, 같은 번호)', 1, 0, 5)], (b, p) => {
    const t = code(p.t, 5), u = code(p.u, 5);
    return macdPane(`MACD(${p.f},${p.s},${p.g} · ${MA_NAMES[t]}/${MA_NAMES[u]})`, I.macdExt(b.c, p.f, p.s, p.g, MA_CODES[t], MA_CODES[t], MA_CODES[u]));
  }),
  pane('macdfix', 'MACD(계수 고정 0.15·0.075)', '모멘텀', [P('g', '시그널', 9)], (b, p) => macdPane(`MACD 고정 계수(${p.g})`, I.macdFix(b.c, p.g))),
  pane('coppock', '코폭 곡선', '모멘텀', [P('l', '긴 변화율', 14), P('s', '짧은 변화율', 11), P('w', '가중평균', 10)], (b, p) => ({ title: `코폭(${p.l},${p.s},${p.w})`, lines: [ZERO], series: [line(I.coppock(b.c, p.l, p.s, p.w), '--s3', '코폭')] })),
  pane('dpo', 'DPO(추세 제거 오실레이터)', '모멘텀', [P('n', '기간', 20)], (b, p) => ({ title: `DPO(${p.n})`, lines: [ZERO], series: [line(I.dpo(b.c, p.n), '--s4', 'DPO', { unit: 'price' })] })),
  pane('rci', 'RCI(순위 상관 지수)', '모멘텀', [P('a', '기간 1', 9, 2, 200), P('b', '기간 2(0이면 안 그림)', 26, 0, 200), P('c', '기간 3(0이면 안 그림)', 52, 0, 200)], (b, p) => {
    const ns = [p.a, p.b, p.c].map((n) => Math.round(n) || 0);
    return { title: `RCI(${ns.filter((n) => n >= 2).join(',')})`, range: [-100, 100], lines: [{ value: 80 }, { value: -80 }], series: ns.map((n, k) => (n >= 2 ? line(I.rci(b.c, n), ['--s2', '--s7', '--s3'][k], `RCI ${n}`, { width: k ? 1.5 : 2 }) : null)).filter(Boolean) };
  }),
  pane('tsi', 'TSI(참 강도 지수)', '모멘텀', [P('l', '긴 기간', 25), P('s', '짧은 기간', 13), P('g', '시그널', 13)], (b, p) => { const t = I.tsi(b.c, p.l, p.s, p.g); return { title: `TSI(${p.l},${p.s},${p.g})`, lines: [{ value: 25 }, { value: -25 }, ZERO], series: [line(t.tsi, '--s2', 'TSI'), line(t.signal, '--s7', '시그널')] }; }),
  pane('fisher', '피셔 변환', '모멘텀', [P('n', '기간', 10, 2)], (b, p) => { const f = I.fisher(b.h, b.l, p.n); return { title: `피셔 변환(${p.n})`, lines: [ZERO], series: [line(f.fisher, '--s2', '피셔', { digits: 3 }), line(f.trigger, '--s7', '한 봉 전', { digits: 3, width: 1.5 })] }; }),
  pane('connors', '코너스 RSI', '모멘텀', [P('r', 'RSI 기간', 3), P('s', '연속 봉 수의 RSI 기간', 2), P('k', '백분위 기간', 100, 2)], (b, p) => ({ title: `코너스 RSI(${p.r},${p.s},${p.k})`, range: [0, 100], lines: [{ value: 90 }, { value: 10 }], series: [line(I.connorsRsi(b.c, p.r, p.s, p.k), '--s7', '코너스 RSI')] })),
  pane('rvi', 'RVI(상대 활력 지수)', '모멘텀', [P('n', '기간', 10)], (b, p) => { const r = I.rvi(b.o, b.h, b.l, b.c, p.n); return { title: `RVI(${p.n})`, lines: [ZERO], series: [line(r.rvi, '--s3', 'RVI', { digits: 3 }), line(r.signal, '--s5', '시그널', { digits: 3 })] }; }),
  pane('kdj', 'KDJ', '모멘텀', [P('n', '기간', 9), P('k', 'K 평활', 3), P('d', 'D 평활', 3)], (b, p) => { const k = I.kdj(b.h, b.l, b.c, p.n, p.k, p.d); return { title: `KDJ(${p.n},${p.k},${p.d})`, lines: [{ value: 80 }, { value: 20 }], series: [line(k.k, '--s2', 'K'), line(k.d, '--s7', 'D'), line(k.j, '--s4', 'J', { width: 1 })] }; }),
  pane('psy', '심리도(투자심리선)', '모멘텀', [P('n', '기간', 12)], (b, p) => ({ title: `심리도(${p.n}) %`, range: [0, 100], lines: [{ value: 75 }, { value: 25 }], series: [line(I.psychological(b.c, p.n), '--s5', '심리도')] })),
  pane('imi', 'IMI(장중 모멘텀 지수)', '모멘텀', [P('n', '기간', 14)], (b, p) => ({ title: `IMI(${p.n})`, range: [0, 100], lines: [{ value: 70 }, { value: 30 }], series: [line(I.imi(b.o, b.c, p.n), '--s3', 'IMI')] })),
  pane('ac', '가속 오실레이터(AC)', '모멘텀', [], (b) => ({ title: '가속 오실레이터(5,34,5)', lines: [ZERO], series: [{ type: 'hist', data: I.acceleratorOscillator(b.h, b.l), label: 'AC', unit: 'price' }] })),
  pane('smi', 'SMI(스토캐스틱 모멘텀 지수)', '모멘텀', [P('n', '기간', 10), P('a', '평활 1', 3), P('b', '평활 2', 3), P('g', '시그널', 3)], (b, p) => { const s = I.smi(b.h, b.l, b.c, p.n, p.a, p.b, p.g); return { title: `SMI(${p.n},${p.a},${p.b},${p.g})`, range: [-100, 100], lines: [{ value: 40 }, { value: -40 }], series: [line(s.smi, '--s2', 'SMI'), line(s.signal, '--s7', '시그널')] }; }),
  pane('bop', '힘의 균형(BOP)', '모멘텀', [P('n', '평균 기간', 14)], (b, p) => { const r = I.bop(b.o, b.h, b.l, b.c); return { title: `힘의 균형(평균 ${p.n})`, range: [-1, 1], lines: [ZERO], series: [{ type: 'hist', data: r, label: 'BOP', digits: 3, alpha: 0.45 }, line(I.sma(r, p.n), '--s7', '평균', { digits: 3 })] }; }),
  pane('wad', '윌리엄스 매집·분산', '모멘텀', [], (b) => ({ title: '윌리엄스 매집·분산(가격만으로 냄)', series: [line(I.williamsAD(b.h, b.l, b.c), '--s4', '윌리엄스 A/D', { unit: 'price' })] })),
  // ---- 변동성
  pane('stddev', '표준편차', '변동성', [P('n', '기간', 20)], (b, p) => ({ title: `표준편차(${p.n})`, series: [line(I.stddev(b.c, p.n), '--s3', '표준편차', { unit: 'price' })] })),
  pane('rangevol', '고가·저가 변동성(파킨슨·가먼-클라스)', '변동성', [P('n', '기간', 20)], (b, p) => { const r = I.rangeVolatility(b.o, b.h, b.l, b.c, p.n, barsPerYear(b)); return { title: `고가·저가 변동성(${p.n}) 연 %`, series: [line(r.parkinson, '--s2', '파킨슨'), line(r.garmanKlass, '--s7', '가먼-클라스')] }; }),
  pane('chvol', '차이킨 변동성', '변동성', [P('n', 'EMA 기간', 10), P('m', '견주는 봉 수', 10)], (b, p) => ({ title: `차이킨 변동성(${p.n},${p.m}) %`, lines: [ZERO], series: [line(I.chaikinVolatility(b.h, b.l, p.n, p.m), '--s4', '차이킨 변동성')] })),
  pane('ulcer', '얼서 지수(Ulcer)', '변동성', [P('n', '기간', 14)], (b, p) => ({ title: `얼서 지수(${p.n}) %`, series: [line(I.ulcerIndex(b.c, p.n), '--s5', '얼서')] })),
  pane('relvol', '상대 변동성 지수(RVI, 도시)', '변동성', [P('s', '표준편차 기간', 10, 2), P('n', '평균 기간', 14)], (b, p) => ({ title: `상대 변동성 지수(${p.s},${p.n})`, range: [0, 100], lines: [{ value: 50 }], series: [line(I.relativeVolatility(b.c, p.s, p.n), '--s7', '상대 변동성')] })),
  pane('vixfix', '윌리엄스 VIX 픽스', '변동성', [P('n', '기간', 22)], (b, p) => ({ title: `VIX 픽스(${p.n}) %`, series: [{ type: 'hist', data: I.vixFix(b.c, b.l, p.n), color: '--s4', label: 'VIX 픽스' }] })),
  pane('squeeze', '스퀴즈 모멘텀', '변동성', [P('n', '기간', 20), P('b', '볼린저 배수', 2, 0.5, 5, 0.1), P('k', '켈트너 배수', 1.5, 0.5, 5, 0.1)], (b, p) => {
    const s = I.squeezeMomentum(b.h, b.l, b.c, p.n, p.b, p.k), dot = () => '●';
    return { title: `스퀴즈 모멘텀(${p.n},${p.b},${p.k})`, series: [{ type: 'hist', data: s.mom, label: '모멘텀', unit: 'price' },
      { type: 'dots', data: s.on.map((x) => (x === true ? 0 : NaN)), color: '--s5', label: '조임(볼린저가 켈트너 안)', fmt: dot }, { type: 'dots', data: s.on.map((x) => (x === false ? 0 : NaN)), color: '--s3', label: '풀림', fmt: dot }] };
  }),
  // ---- 거래량
  { id: 'vwapb', name: 'VWAP 표준편차 띠', group: '거래량', where: 'main', warm: false, params: [P('k', '표준편차 배수', 2, 0.5, 4, 0.5)], build: (b, p) => band(I.vwapBands(b.h, b.l, b.c, b.v, p.k, sessions(b)), '--s5', `VWAP ±${p.k}σ`) },
  { id: 'avwap', name: '앵커 VWAP(최근 고점·저점부터)', group: '거래량', where: 'main', warnText: '정한 범위 안의 고점·저점이 바뀌면 시작점이 옮겨 가 선 전체를 다시 그립니다.', params: [P('n', '고점·저점을 찾는 범위(봉)', 120, 5, 5000)], build: (b, p) => {
    const len = b.c.length, from = Math.max(0, len - (Math.round(p.n) || 0)); let hi = from, lo = from;
    for (let i = from; i < len; i++) { if (b.h[i] > b.h[hi]) hi = i; if (b.l[i] < b.l[lo]) lo = i; }
    return [line(I.anchoredVwap(b.h, b.l, b.c, b.v, hi), '--s5', '고점부터 VWAP'), line(I.anchoredVwap(b.h, b.l, b.c, b.v, lo), '--s3', '저점부터 VWAP')];
  } },
  pane('vr', '거래량 비율(VR)', '거래량', [P('n', '기간', 20)], (b, p) => ({ title: `거래량 비율 VR(${p.n})`, lines: [{ value: 100, dash: false }], series: [line(I.volumeRatio(b.c, b.v, p.n), '--s2', 'VR')] })),
  pane('emv', '이즈 오브 무브먼트(EMV)', '거래량', [P('n', '기간', 14)], (b, p) => ({ title: `EMV(${p.n})`, lines: [ZERO], series: [line(I.easeOfMovement(b.h, b.l, b.v, p.n), '--s3', 'EMV', { digits: 3 })] })),
  pane('nvipvi', 'NVI·PVI(음·양의 거래량 지수)', '거래량', [], (b) => { const r = I.volumeIndexes(b.c, b.v); return { title: 'NVI·PVI(시작 1000)', series: [line(r.nvi, '--s3', 'NVI'), line(r.pvi, '--s5', 'PVI')] }; }),
  pane('pvo', 'PVO(거래량 오실레이터)', '거래량', [P('f', '빠른 기간', 12), P('s', '느린 기간', 26), P('g', '시그널', 9)], (b, p) => { const r = I.pvo(b.v, p.f, p.s, p.g); return { title: `PVO(${p.f},${p.s},${p.g}) %`, lines: [ZERO], series: [{ type: 'hist', data: r.hist, label: '막대' }, line(r.pvo, '--s2', 'PVO'), line(r.signal, '--s7', '시그널')] }; }),
  pane('vroc', '거래량 변화율', '거래량', [P('n', '기간', 14)], (b, p) => ({ title: `거래량 변화율(${p.n}) %`, lines: [ZERO], series: [line(I.roc(b.v, p.n), '--s4', '거래량 변화율')] })),
  pane('rvol', '상대 거래량(평균의 몇 배)', '거래량', [P('n', '기간', 20)], (b, p) => { const m = I.sma(b.v, p.n); return { title: `상대 거래량(${p.n})`, lines: [{ value: 1, dash: false }], series: [{ type: 'hist', data: b.v.map((x, i) => (m[i] > 0 ? x / m[i] : NaN)), color: '--s4', label: '평균의 배수' }] }; }),
  pane('volma', '거래량과 이동평균', '거래량', [P('a', '기간 1', 5, 0), P('b', '기간 2', 20, 0), P('c', '기간 3', 60, 0)], (b, p) => ({ title: '거래량과 이동평균', series: [{ type: 'hist', data: b.v, color: '--s7', alpha: 0.4, label: '거래량' },
    ...[p.a, p.b, p.c].map((n) => Math.round(n) || 0).map((n, k) => (n >= 1 ? line(I.sma(b.v, n), ['--s2', '--s3', '--s5'][k], `평균 ${n}`, { width: 1.5 }) : null)).filter(Boolean)] })),
  pane('klinger', '클링거 거래량 오실레이터', '거래량', [P('f', '빠른 기간', 34), P('s', '느린 기간', 55), P('g', '시그널', 13)], (b, p) => { const k = I.klinger(b.h, b.l, b.c, b.v, p.f, p.s, p.g); return { title: `클링거(${p.f},${p.s},${p.g})`, lines: [ZERO], series: [line(k.kvo, '--s2', 'KVO'), line(k.signal, '--s7', '시그널')] }; }),
  pane('pvcorr', '가격·거래량 상관', '거래량', [P('n', '기간', 20, 2)], (b, p) => ({ title: `가격·거래량 상관(${p.n})`, range: [-1, 1], lines: [ZERO], series: [line(I.correl(b.c, b.v, p.n), '--s7', '상관계수', { digits: 3 })] })),
];
export const INDICATOR_GROUPS = ['이동평균', '밴드·채널', '추세', '모멘텀', '변동성', '거래량'];
export const indicatorById = (id) => INDICATORS.find((d) => d.id === id);
export const defaultParams = (def) => Object.fromEntries(def.params.map((p) => [p.key, p.def]));
// 입력한 값을 그 매개변수가 받을 수 있는 값으로 맞춘다: 범위(min~max) 안으로, 눈금(step) 단위로. 숫자가 아니면 기본값.
// (봉 수에 20.5 나 −3, 1000000 을 넣으면 빈 결과가 나오거나 화면이 멈췄다)
export function fitParam(p, v) {
  let x = typeof v === 'number' ? v : parseFloat(v);
  if (!Number.isFinite(x)) return p.def;
  x = Math.min(p.max, Math.max(p.min, x));
  const step = p.step > 0 ? p.step : 1, k = Math.round((x - p.min) / step), dec = (String(step).split('.')[1] || '').length;
  x = Math.min(p.max, p.min + k * step);
  return dec ? Number(x.toFixed(dec)) : Math.round(x);
}
export const fitParams = (def, saved) => Object.fromEntries(def.params.map((p) => [p.key, fitParam(p, saved && saved[p.key] != null ? saved[p.key] : p.def)]));

// 신호 검증·분위 분석에 쓰는 "지표 값 하나" 목록
export const FACTORS = [
  { id: 'rsi14', name: 'RSI(14)', fn: (b) => I.rsi(b.c, 14) }, { id: 'roc20', name: '20봉 수익률', fn: (b) => I.roc(b.c, 20) }, { id: 'roc60', name: '60봉 수익률', fn: (b) => I.roc(b.c, 60) }, { id: 'roc120', name: '120봉 수익률', fn: (b) => I.roc(b.c, 120) },
  { id: 'dis20', name: '20일선 이격도', fn: (b) => I.disparity(b.c, 20) }, { id: 'dis60', name: '60일선 이격도', fn: (b) => I.disparity(b.c, 60) }, { id: 'pctb', name: '볼린저 %B', fn: (b) => I.bollinger(b.c, 20, 2).percentB },
  { id: 'macdh', name: 'MACD 막대/종가', fn: (b) => I.macd(b.c).hist.map((x, i) => x / b.c[i]) }, { id: 'adx', name: 'ADX(14)', fn: (b) => I.dmi(b.h, b.l, b.c, 14).adx }, { id: 'natr', name: 'ATR 비율', fn: (b) => I.natr(b.h, b.l, b.c, 14) },
  { id: 'volr', name: '거래량/20일 평균', fn: (b) => { const m = I.sma(b.v, 20); return b.v.map((x, i) => x / m[i]); } }, { id: 'mfi', name: 'MFI(14)', fn: (b) => I.mfi(b.h, b.l, b.c, b.v, 14) }, { id: 'z20', name: 'Z 점수(20)', fn: (b) => I.zscore(b.c, 20) },
  { id: 'stoch', name: '스토캐스틱 %K', fn: (b) => I.stochastic(b.h, b.l, b.c).k }, { id: 'willr', name: '윌리엄스 %R', fn: (b) => I.williamsR(b.h, b.l, b.c, 14) }, { id: 'cmf', name: 'CMF(20)', fn: (b) => I.cmf(b.h, b.l, b.c, b.v, 20) },
];
