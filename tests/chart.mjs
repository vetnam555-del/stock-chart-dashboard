// 캔들 차트의 계산 부분(눈금·자릿수·화소 묶기·그린 선의 자리·새 봉 따라가기·새 시세 반영·예열한 신호) 검사. 캔버스는 쓰지 않는다.
// 기대값은 손으로 따졌거나, 이 파일 안에서 다른 방법으로 다시 계산한 것이다.
// 실행(stock_dashboard 폴더에서): jsc -m tests/chart.mjs
import { niceTicks, sameLevel, logTicks, digitsFor, axisText, typicalSize, seriesDigits, pixelColumns, spanOf, rangeOf, drawingLines, segDistance, followEnd, endFor, pinchView, legendPad, nearReach, stackNames, pickMarkers, busiestBand, FinChart } from '../web/js/ui/chart.js';
import { indexOfTime, zoneOffset, periodLastDay, compareBase, mergeQuote, coarseStep, shiftSignals, splitPre, joinBars, sliceTail, barKind, headBars, asOfAlign, sameHours, commonStart, changeFrom, strengthFrom, tradeDays, yearLevels, emptyVolume } from '../web/js/lib/warmup.js';
import { detectEvents, chartPatterns, candlePatterns } from '../web/js/lib/patterns.js';
import { indicatorById, defaultParams, INDICATORS, periodKeys } from '../web/js/views/chartdefs.js';
import { bollinger, zigzag, periodPivots, sma, volumeProfile } from '../web/js/lib/indicators.js';
import { planMarks, pivotLevels, isExactSymbol } from '../web/js/views/chart.js';
import { planLines } from '../web/js/lib/journal.js';
import { fmt } from '../web/js/ui/dom.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };
const D = 86400, utc = (y, m, d, hh = 0, mm = 0) => Date.UTC(y, m - 1, d, hh, mm) / 1000;
let seed = 4242; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
// 평일만 있는 가짜 일봉(현지 09:30)
const daily = (n, y = 2021, m = 1, d = 4, drift = 0.48) => { const b = { symbol: 'T', interval: '1d', gmtoffset: 0, t: [], o: [], h: [], l: [], c: [], v: [] }; let p = 100; for (let x = utc(y, m, d, 9, 30); b.t.length < n; x += D) { const w = new Date(x * 1000).getUTCDay(); if (w === 0 || w === 6) continue; const o = p, c = p * (1 + (rnd() - drift) * 0.03); b.t.push(x); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) * (1 + rnd() * 0.008)); b.l.push(Math.min(o, c) * (1 - rnd() * 0.008)); b.v.push(1000 + Math.round(rnd() * 900)); p = c; } return b; };
const tail = (b, n) => { const x = { ...b }; for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) x[k] = b[k].slice(-n); return x; };

section('눈금 자릿수', () => {
  same('간격마다 필요한 자릿수', [10, 1, 0.5, 0.25, 0.1, 0.025, 0.001, 2.5, 250, 0.00000025, 2e-7].map(digitsFor), [0, 0, 1, 2, 1, 3, 3, 1, 0, 8, 7]);
  check('0·음수·숫자 아님은 0', digitsFor(0) === 0 && digitsFor(-1) === 0 && digitsFor(NaN) === 0);
  // 어떤 범위에서도 이웃한 눈금의 글자가 같으면 안 된다
  let dup = 0; for (const [lo, hi] of [[3.1e-6, 3.9e-6], [0.0312, 0.0391], [1.0712, 1.0893], [101, 112], [431000, 437400], [111800000, 111900000]]) { const tk = niceTicks(lo, hi), s = tk.map((v) => v.toFixed(digitsFor(tk.step))); if (new Set(s).size !== s.length) dup++; }
  check('보통 축: 눈금 글자가 겹치지 않음', dup === 0, String(dup));
});

section('로그 눈금', () => {
  same('열 배 미만은 보통 눈금', logTicks(110, 350), niceTicks(110, 350));
  same('1·2·5 눈금', logTicks(0.9, 60).map((v) => +v.toPrecision(6)), [1, 2, 5, 10, 20, 50]);
  same('너무 많으면 1·3', logTicks(0.9, 4000).map((v) => +v.toPrecision(6)), [1, 3, 10, 30, 100, 300, 1000, 3000]);
  same('그래도 많으면 1 만', logTicks(0.00009, 1100).map((v) => +v.toPrecision(6)), [0.0001, 0.001, 0.01, 0.1, 1, 10, 100, 1000]);
  check('0 이하 범위에서도 멈추지 않음', logTicks(0, 5).length === 1 && logTicks(-3, 5).length === 1);
});

section('큰 값 축 글자', () => {
  same('50만 간격', [0, 500000, 1000000, 1500000].map((v) => axisText(v, 500000, 1.6e6)), ['0', '50만', '100만', '150만']);
  same('2,500 간격도 겹치지 않음', [100000, 102500, 105000].map((v) => axisText(v, 2500, 106000)), ['10.00만', '10.25만', '10.50만']);
  same('억 단위 창은 작은 눈금도 억으로', [5e7, 1e8].map((v) => axisText(v, 5e7, 1.2e8)), ['0.5억', '1.0억']);
  same('작은 값은 그대로, 십자선은 한 자리 더', [axisText(60, 20, 100), axisText(61.234, 20, 100, 1), axisText(0.08, 0.02, 0.2)], ['60', '61.2', '0.08']);
});

section('지표 값 자릿수', () => {
  check('보통 크기는 최근 값들의 중앙값(0·빈 값 제외)', typicalSize([NaN, 1, -2, 0, 3]) === 2 && typicalSize([NaN, 0]) === 0 && typicalSize([]) === 0);
  const d = (size, pd, o = {}) => seriesDigits(size, { price: true, priceDigits: pd, ...o });
  same('가격 단위: 유로·달러 ATR 0.0066, 도지 0.0037, 시바 1.2e-7, 애플 4.5, 원화 3500, 원화 45.2', [d(0.0066, 4), d(0.0037, 4), d(1.2e-7, 9), d(4.5, 2), d(3500, 0), d(45.2, 0)], [5, 5, 9, 2, 0, 1]);
  same('가격이 아닌 값: RSI 55, CMF 0.08, 정해 둔 자릿수 4', [seriesDigits(55), seriesDigits(0.08), seriesDigits(0.5, { own: 4 }), seriesDigits(0)], [2, 3, 4, 2]);
  const bars = daily(300); bars.currency = 'USD/EUR'; for (const k of ['o', 'h', 'l', 'c']) bars[k] = bars[k].map((v) => v * 0.0108);
  let bad = []; for (const id of ['atr', 'mom', 'stddev', 'elder', 'dpo', 'qstick', 'macd', 'macdext', 'macdfix', 'apo', 'lrslope', 'ao', 'ac', 'squeeze', 'dm', 'wad']) { const def = indicatorById(id); for (const s of def.build(bars, defaultParams(def)).series) if (!s.fmt && s.unit !== 'price') bad.push(id); }
  check('가격 단위 지표에는 모두 표시가 붙어 있음', bad.length === 0, bad.join());
  const chart = Object.assign(Object.create(FinChart.prototype), { bars, n: 300, cfg: { currency: 'USD/EUR' }, sizes: new WeakMap() }), def = indicatorById('atr'), s = def.build(bars, defaultParams(def)).series[0], v = s.data[299];
  check('ATR 글자에 뜻있는 숫자가 세 자리', v < 0.05 && chart.seriesText(s, 299, false).replace(/^0\.0*/, '').length >= 3 && near(+chart.seriesText(s, 299, false), v, 1e-3), chart.seriesText(s, 299, false));
  check('겹친 선은 가격과 같은 자릿수', chart.seriesText({ data: sma(bars.c, 20) }, 299, true).split('.')[1].length === 4);
  check('거래량 같은 큰 값: 범례는 줄이고 표는 다 적음', chart.seriesText({ data: [123456789] }, 0, false) === '1.2억' && chart.seriesText({ data: [123456789] }, 0, false, true) === '123,456,789');
});

section('봉이 화소보다 많을 때', () => {
  const n = 11591, plotW = 1147, sp = (plotW - 8) / n, cs = pixelColumns(0, n - 1, sp / 2, sp);
  check('칸 수는 화소 수를 넘지 않고 모든 봉이 한 번씩 든다', cs.length - 1 <= plotW && cs[0] === 0 && cs[cs.length - 1] === n && cs.every((x, k) => !k || x > cs[k - 1]), String(cs.length));
  check('한 칸에 든 봉은 모두 같은 화소', cs.slice(0, -1).every((a, k) => Math.floor(sp / 2 + a * sp) === Math.floor(sp / 2 + (cs[k + 1] - 1) * sp)));
  same('첫 값·끝 값·최소·최대', spanOf([9, 3, NaN, 7, 1, 5], 1, 5), { first: 3, last: 1, lo: 1, hi: 7 });
  const memo = new WeakMap(), z = Array.from({ length: 5000 }, (_, i) => (i % 97 === 0 ? NaN : Math.sin(i * 1.7) * i)), slow = (i, j) => { const x = z.slice(i, j + 1).filter((v) => !Number.isNaN(v)); return x.length ? [Math.min(...x), Math.max(...x)] : null; }; let off = 0;
  for (let k = 0; k < 400; k++) { const i = Math.floor(rnd() * 5000), j = Math.min(5200, i + Math.floor(rnd() * 5000)); if (JSON.stringify(rangeOf(z, i, j, memo)) !== JSON.stringify(slow(i, j))) off++; }
  check('묶어서 잰 최소·최대 = 하나씩 본 값(무작위 400구간)', off === 0 && rangeOf(z, 0, 0, memo) === null && rangeOf([], 0, 5, memo) === null, String(off));
  check('숫자가 없으면 null', spanOf([NaN, null, 2], 0, 2) === null);
  // 묶어도 가장 높은 봉과 가장 낮은 봉이 사라지지 않는다
  const b = daily(3000), k = pixelColumns(0, 2999, 0.15, 0.3); let hi = -Infinity; for (let j = 0; j + 1 < k.length; j++) hi = Math.max(hi, spanOf(b.h, k[j], k[j + 1]).hi); check('묶은 뒤의 최고가 = 전체 최고가', hi === Math.max(...b.h));
});

// 화면 크기만 있는 빈 껍데기로 맞춤·보이는 범위 계산을 본다
const shell = (n, plotW, future = 0) => Object.assign(Object.create(FinChart.prototype), { n, plotW, intraday: false, cfg: { future }, draw() {} });
section('전체 보기와 축소 한계', () => {
  for (const [n, w] of [[11591, 1147], [11591, 300], [2513, 1147], [252, 1147], [12, 1147]]) { const c = shell(n, w); c.showAll(); const [a, b] = c.visibleRange(); check(`전체: ${n}봉 / ${w}px 이 모두 보임`, a === 0 && b === n - 1 && c.xc(0) >= 0 && c.xc(n - 1) < w, JSON.stringify([a, b, c.xc(0), c.xc(n - 1)])); }
  const c = shell(11591, 1147); c.fit(); check('최근으로: 200봉', c.visibleRange()[1] === 11590 && c.visibleRange()[0] >= 11385 && c.spacing > 5);
  check('손으로 줄여도 전체까지 갈 수 있음', c.minSpacing() * c.total() <= 1147 && shell(200, 1147).minSpacing() === 0.6);
  const f = shell(1000, 1147, 500); f.fit(); check('앞날 칸이 500개여도 봉이 화면의 4분의 3쯤', f.visibleRange()[0] <= 801 && (f.n - f.visibleRange()[0]) * f.spacing > 1147 * 0.75);
  const g = shell(300, 1147); g.fit(); check('맞춘 뒤 손대지 않았는지 알아봄', g.isFitted()); g.center(100); check('옮기면 맞춤이 풀림', !g.isFitted() && Math.abs(g.xc(100) - 1147 / 2) < g.spacing);
});

section('새 봉이 왔을 때의 자리', () => {
  const T = (a, n) => Array.from({ length: n }, (_, i) => a + i * 60);
  check('끝을 보고 있으면 따라감', followEnd(103, T(0, 100), T(0, 110)) === 113);
  check('끝 + 앞에서 10개 빠지고 10개 더해짐: 두 번 세지 않음', followEnd(103, T(0, 100), T(600, 100)) === 103);
  check('끝 + 앞에서 300개 빠지고 5개 더해짐', followEnd(1003, T(0, 1000), T(300 * 60, 705)) === 708);
  check('지난 곳을 보고 있으면 같은 봉에 머무름', followEnd(50, T(0, 100), T(0, 110)) === 50 && followEnd(50, T(0, 100), T(600, 100)) === 40);
});

section('그린 선: 시각 → 봉 번호', () => {
  const b = daily(300), T = b.t;
  same('그 봉의 시각이면 그 봉', [indexOfTime(T, T[0], 'day'), indexOfTime(T, T[137], 'day'), indexOfTime(T, T[299], 'day')], [0, 137, 299].map((i) => ({ i, est: false })));
  // 앞선 100봉을 붙이면 화면 밖의 점도 정확한 봉 수로 센다
  const all = T, shown = T.slice(100), p = T[20];
  check('앞선 봉이 있으면 정확히', indexOfTime(all, p, 'day').i - 100 === -80);
  const g = indexOfTime(shown, p, 'day'); check('없으면 평균 간격으로 어림(중앙값이면 -112)', g.est && Math.abs(g.i + 80) <= 2, JSON.stringify(g));
  check('끝보다 뒤도 어림', indexOfTime(T.slice(0, 200), T[220], 'day').est && Math.abs(indexOfTime(T.slice(0, 200), T[220], 'day').i - 220) <= 2);
  // 주봉은 월요일 0시로 찍힌다. 2021-01-18(월)은 휴장일이라고 하고 일봉에서 뺀다
  const hol = utc(2021, 1, 18, 9, 30), days = T.filter((x) => x !== hol), wk = (k) => utc(2021, 1, 4) + k * 7 * D, at = (x) => new Date(x * 1000).toISOString().slice(0, 10);
  check('주봉의 점을 일봉에서: 그 주 첫 거래일', at(days[indexOfTime(days, wk(1), 'day').i]) === '2021-01-11' && at(days[indexOfTime(days, wk(2), 'day').i]) === '2021-01-19');
  const weeks = Array.from({ length: 50 }, (_, k) => wk(k));
  check('일봉의 점을 주봉에서: 그날이 든 주(다음 주가 아님)', indexOfTime(weeks, utc(2021, 1, 14, 9, 30), 'week').i === 1 && indexOfTime(weeks, utc(2021, 1, 11, 9, 30), 'week').i === 1 && indexOfTime(weeks, utc(2021, 1, 17, 12), 'week').i === 1);
  const months = [1, 2, 3, 4, 5].map((m) => utc(2021, m, 1)); check('일봉의 점을 월봉에서', indexOfTime(months, utc(2021, 3, 31, 9, 30), 'month').i === 2 && indexOfTime(months, utc(2021, 4, 1, 9, 30), 'month').i === 3);
  const m5 = []; for (const d of [4, 5]) for (let k = 0; k < 78; k++) m5.push(utc(2021, 1, d, 9, 30) + k * 300);
  same('5분봉에서: 봉 가운데의 시각, 장 마친 뒤, 일봉의 점', [indexOfTime(m5, utc(2021, 1, 4, 10, 33), 'intra', 300).i, indexOfTime(m5, utc(2021, 1, 4, 20), 'intra', 300).i, indexOfTime(m5, utc(2021, 1, 5, 9, 30), 'intra', 300).i], [12, 78, 78]);
  check('빈 자료·이상한 시각에도 멈추지 않음', indexOfTime([], 5, 'day').est && Number.isNaN(indexOfTime(T, NaN, 'day').i));
});

section('그린 선: 기간을 줄여도 같은 선', () => {
  const b = daily(300), mk = (bars, past) => Object.assign(Object.create(FinChart.prototype), { bars, n: bars.t.length, off: 0, shifts: new Map(), past, kind: 'day', gap: D, plotW: 1000, spacing: 5, end: bars.t.length + 3, cfg: { adjusted: null }, layout: [{ y: (v) => v, inv: (y) => y, top: 0, h: 1000 }], draw() {} });
  const full = mk(b, null), part = mk(tail(b, 60), { t: b.t.slice(0, 240) }), bare = mk(tail(b, 60), null); for (const c of [full, part, bare]) c.local = c.localTimes();
  const d = { type: 'trend', a: { t: b.t[100], p: 120 }, b: { t: b.t[250], p: 150 } }, valueAt = (c, i) => { const [[x0, y0, x1, y1]] = c.geometry(d).lines; return y0 + ((y1 - y0) * (c.xc(i) - x0)) / (x1 - x0); };
  // 손으로: 150봉에 30 오르므로 봉마다 0.2. 290번째 봉에서는 120 + 190 × 0.2 = 158
  check('전체 자료에서 158', near(valueAt(full, 290), 158, 1e-9)); check('줄인 기간 + 앞선 봉에서도 158', near(valueAt(part, 50), 158, 1e-9), String(valueAt(part, 50)));
  check('앞선 봉이 없으면 어림값(0.3% 안)이고 어림이라고 표시', near(valueAt(bare, 50), 158, 0.003) && bare.geometry(d).a.est && !part.geometry(d).a.est, String(valueAt(bare, 50)));
  // 수정주가 눈금: 조정 비율 0.5 인 봉에 원래 가격 120 으로 그은 점은 수정주가 화면에서 60
  const c = mk({ ...tail(b, 60), f: Array(60).fill(0.5) }, null); c.local = c.localTimes(); c.cfg = { adjusted: true }; const pt = { t: b.t[250], p: 120 };
  check('수정주가로 바꾸면 그 봉의 비율로 옮김', c.anchor({ type: 'trend', adj: false }, pt).p === 60 && c.anchor({ type: 'trend', adj: true }, pt).p === 120 && c.anchor({ type: 'trend' }, pt).p === 120 && c.anchor({ type: 'hline', adj: false }, pt).p === 120);
  c.cfg = { adjusted: false }; check('거꾸로도', c.anchor({ type: 'trend', adj: true }, pt).p === 240);
  check('모양이 깨진 기록은 그리지 않고 넘어감', c.geometry(null) === null && c.geometry({ type: 'trend' }) === null && c.geometry({ type: 'fib', a: pt }) === null);
});

section('그린 선: 눌러서 고르기', () => {
  same('추세선은 둘째 점을 지나 오른쪽 끝까지', drawingLines('trend', { x: 100, y: 100 }, { x: 200, y: 50 }, 1000), [[100, 100, 1000, -350]]);
  same('거꾸로 그으면 왼쪽 끝까지', drawingLines('trend', { x: 200, y: 50 }, { x: 100, y: 100 }, 1000), [[200, 50, 0, 150]]);
  same('수평선과 피보나치', [drawingLines('hline', { x: 5, y: 70 }, null, 1000), drawingLines('fib', { x: 300, y: 1 }, { x: 250, y: 2 }, 1000, [1, 2])], [[[0, 70, 1000, 70]], [[250, 1, 1000, 1], [250, 2, 1000, 2]]]);
  check('점과 선분의 거리', segDistance(5, 3, [0, 0, 10, 0]) === 3 && segDistance(13, 4, [0, 0, 10, 0]) === 5 && segDistance(3, 4, [0, 0, 0, 0]) === 5);
});

section('그린 선: 되돌리기', () => {
  const saved = []; const c = Object.assign(Object.create(FinChart.prototype), { drawings: [], undoStack: [], picked: null, over: { style: {} }, draw() {}, onDrawings: (l) => saved.push(l.length) });
  const A = { type: 'hline', a: { t: 1, p: 1 } }, B = { type: 'hline', a: { t: 2, p: 2 } };
  c.setDrawings([A, B]); c.clearDrawings(); check('모두 지우기', c.drawings.length === 0); c.undoDrawing(); check('되돌리면 둘 다 돌아옴', c.drawings.length === 2 && c.drawings[0] === A);
  c.undoDrawing(); check('쌓인 것이 없으면 마지막 것을 지움(저장된 선을 막 열었을 때)', c.drawings.length === 1 && c.drawings[0] === A);
  c.clearDrawings(); c.setDrawings([B]); c.undoDrawing(); check('다시 불러온 뒤에는 옛 목록이 돌아오지 않음', c.drawings.length === 0);
  const k = saved.length; c.clearDrawings(); c.undoDrawing(); check('빈 목록에서는 저장을 건드리지 않음', saved.length === k);
  c.setDrawings([A, B]); c.pick(A); c.removePicked(); check('고른 것만 지우고 되돌릴 수 있음', c.drawings.length === 1 && c.drawings[0] === B && (c.undoDrawing(), c.drawings.length === 2));
});

section('예열한 신호 = 긴 자료의 신호 뒷부분', () => {
  const long = daily(1250, 2021, 1, 4, 0.42), bars = tail(long, 250), pre = splitPre(long, bars), calc = joinBars(pre, bars), off = calc.c.length - 250, ev = (b) => detectEvents(b.o, b.h, b.l, b.c, b.v, b.t);
  const want = ev(long).filter((e) => e.i >= 1000).map((e) => `${e.id}@${long.t[e.i]}`), got = shiftSignals(ev(calc), off).map((e) => `${e.id}@${bars.t[e.i]}`), cold = ev(bars).map((e) => `${e.id}@${bars.t[e.i]}`);
  check('신호가 모두 같음', got.length > 100 && got.join() === want.join(), `${got.length}/${want.length}`);
  const n52 = (a) => a.filter((x) => x.startsWith('high52w')).length; check('52주 신고가: 예열하면 여러 번, 안 하면 거의 없음', n52(got) >= 5 && n52(cold) < n52(got) / 3, `${n52(got)} / ${n52(cold)}`);
  const mon = got.filter((x) => x.startsWith('high52w') && new Date(+x.split('@')[1] * 1000).getUTCDay() === 1); check('월요일에 난 52주 신고가도 잡힘', mon.length > 0, String(mon.length));
  // 월요일 하루만 콕 집은 예: 2년 내내 100, 마지막 월요일에 120
  const f = daily(520, 2022, 1, 3); for (const k of ['o', 'h', 'l', 'c']) f[k] = f[k].map((_, i) => (k === 'h' ? 100.5 : k === 'l' ? 99.5 : 100) - i * 0.001); f.c[515] = 120; f.h[515] = 121;
  const fb = tail(f, 250), fp = splitPre(f, fb), fj = joinBars(fp, fb), hit = shiftSignals(ev(fj), 270).filter((e) => e.id === 'high52w');
  check('그 월요일에만 신고가', new Date(f.t[515] * 1000).getUTCDay() === 1 && hit.length === 1 && hit[0].i === 245, JSON.stringify(hit));
  const cp = (b) => candlePatterns(b.o, b.h, b.l, b.c); check('캔들 모양도 같음', shiftSignals(cp(calc), off).map((x) => x.id + x.i).join() === cp(long).filter((x) => x.i >= 1000).map((x) => x.id + (x.i - 1000)).join());
  const q = shiftSignals([{ i: 5, at: 5, points: [1, 3] }, { i: 12, at: 11, points: [8, 11] }], 10); same('화면 앞에서 난 것은 버리고, 안에서 확인된 모양의 앞쪽 점은 음수로 남김', q, [{ i: 2, at: 1, points: [-2, 1] }]);
  check('앞선 봉이 없으면 그대로', shiftSignals(q, 0) === q && shiftSignals(chartPatterns(long.h, long.l, long.c), 1000).every((x) => x.i >= 0 && x.i < 250));
});

section('예열: 조정 비율도 함께', () => {
  const long = daily(50); long.f = long.t.map((_, i) => i / 100); const bars = { ...tail(long, 20), f: long.f.slice(-20) }, pre = splitPre(long, bars), j = joinBars(pre, bars);
  check('앞쪽 봉의 비율도 떼고 붙임', pre.f.length === 30 && j.f.length === 50 && j.f[30] === 0.3); check('한쪽에만 있으면 길이가 어긋나므로 버림', !('f' in joinBars({ ...pre, f: undefined }, bars)));
});

section('피벗: 분봉은 앞 거래일', () => {
  // 이틀치 1분봉. 첫날의 고가 110, 저가 90, 종가 100 → P 100, R1 110, S1 90
  const b = { interval: '1m', gmtoffset: 0, symbol: 'T', t: [], o: [], h: [], l: [], c: [], v: [] }, put = (t, h, l, c) => { b.t.push(t); b.o.push(c); b.h.push(h); b.l.push(l); b.c.push(c); b.v.push(1); };
  put(utc(2026, 3, 2, 9), 110, 100, 105); put(utc(2026, 3, 2, 9, 1), 104, 90, 100); for (let k = 0; k < 40; k++) put(utc(2026, 3, 3, 9, k), 103, 101, 102);
  const day2 = tail(b, 40), calc = joinBars(splitPre(b, day2), day2), lv = (x) => periodPivots(x.h, x.l, x.c, periodKeys(x)), last = (a) => a[a.length - 1];
  same('하루만 보는 차트도 앞선 봉으로 낸다', ['P', 'R1', 'S1'].map((k) => last(lv(calc)[k])), [100, 110, 90]);
  const opening = tail(b, 3), oj = joinBars(splitPre(b, opening), opening); check('장이 막 열려 봉이 셋뿐이어도 앞 거래일로 낸다', last(lv(oj).P) === 100 && sliceTail(sma(oj.c, 20), oj.c.length, oj.c.length - 3).length === 3 && near(sliceTail(sma(oj.c, 20), oj.c.length, oj.c.length - 3)[2], 102));
  check('앞선 봉이 없으면 값이 없음(바로 앞 봉으로 대신하지 않음)', Number.isNaN(last(lv(day2).P)));
});

section('새 시세를 마지막 봉에', () => {
  const day = { symbol: 'T', interval: '1d', gmtoffset: 0, lastTime: 1000, t: [utc(2026, 3, 2, 9, 30), utc(2026, 3, 3, 9, 30), utc(2026, 3, 4, 9, 30)], o: [10, 11, 12], h: [11, 12, 13], l: [9, 10, 11], c: [11, 12, 12.5], v: [100, 110, 50], adj: [10.45, 11.4, 12.5] };
  const q = { ...day, lastTime: 2000, h: [11, 12, 14], l: [9, 10, 10.5], c: [11, 12, 13.5], v: [100, 110, 90] }, r = mergeQuote(day, q);
  same('일봉: 고가·저가·종가·거래량·수정종가', [r.h[2], r.l[2], r.c[2], r.v[2], r.adj[2], r.o[2], r.lastTime], [14, 10.5, 13.5, 90, 13.5, 12, 2000]); check('원본은 그대로', day.c[2] === 12.5 && day.h[2] === 13);
  check('같은 값이면 할 일 없음', mergeQuote(r, q) === null); check('더 오래된 시세는 쓰지 않음', mergeQuote({ ...day, lastTime: 3000 }, q) === null);
  check('새 날이면 다시 받으라고 알림', mergeQuote(day, { ...q, t: [...q.t.slice(0, 2), utc(2026, 3, 5, 9, 30)] }) === 'new'); check('다른 종목·분봉은 건드리지 않음', mergeQuote(day, { ...q, symbol: 'X' }) === null && mergeQuote({ ...day, interval: '5m' }, q) === null);
  // 주봉: 2026-03-02(월) 주. 앞 주 금요일(2/27) 값은 섞이지 않아야 한다
  const wk = { symbol: 'T', interval: '1wk', gmtoffset: 0, t: [utc(2026, 2, 23), utc(2026, 3, 2)], o: [9, 10], h: [10, 12], l: [8, 9], c: [10, 12], v: [500, 210] }, q2 = { ...q, t: [utc(2026, 2, 27, 9, 30), ...q.t], o: [9, ...q.o], h: [99, ...q.h], l: [1, ...q.l], c: [10, ...q.c], v: [1000, ...q.v] }, w = mergeQuote(wk, q2);
  same('주봉: 그 주의 일봉만 모음', [w.h[1], w.l[1], w.c[1], w.v[1], w.o[1]], [14, 9, 13.5, 300, 10]); check('종류 가르기', barKind(wk) === 'week' && barKind({ t: [0, 60, 120, 180] }) === 'intra' && barKind({ t: [0] }) === 'day');
});

section('거칠게 반올림된 코인 값', () => {
  const shib = Array.from({ length: 60 }, (_, i) => +(3e-6 + (i % 3) * 1e-6).toFixed(6)), r = coarseStep(shib); check('0.000001 단위, 지금 값의 20%', r && near(r.step, 1e-6) && near(r.share, 1e-6 / shib[59]), JSON.stringify(r));
  check('자세히 오는 코인은 해당 없음', coarseStep(Array.from({ length: 60 }, (_, i) => 3.4123e-6 + i * 1.37e-8)) === null && coarseStep(Array.from({ length: 60 }, (_, i) => 61234.56 + i)) === null);
  check('봉이 모자라면 판단하지 않음', coarseStep([1e-6, 2e-6]) === null);
});

section('지표 정의', () => {
  const b = daily(400), bbw = indicatorById('bbw'), wid = indicatorById('bbwidth'), p = bbw.build(b, { n: 20 }), w = wid.build(b, { n: 20 }), ref = bollinger(b.c, 20, 2);
  check('%B 와 밴드폭은 따로, 저장된 bbw 는 %B 로', p.series.length === 1 && near(p.series[0].data[399], ref.percentB[399]) && w.series.length === 1 && near(w.series[0].data[399], ref.bandwidth[399]) && p.lines.map((x) => x.value).join() === '1,0.5,0');
  const ich = indicatorById('ichimoku'), N = 1400, long = daily(N), ahead = ich.future({ a: 9, b: 450, c: 52 }), cut = sliceTail(ich.build(long, { a: 9, b: 450, c: 52 }), N, 1000, Math.max(400, ahead));
  const mid = (k, i) => { let h = -Infinity, l = Infinity; for (let j = i - k + 1; j <= i; j++) { h = Math.max(h, long.h[j]); l = Math.min(l, long.l[j]); } return (h + l) / 2; };
  check('기준선 450: 앞날 칸 450, 구름이 제자리', ahead === 450 && cut[0].a.length === 850 && near(cut[0].a[849], (mid(9, 1399) + mid(450, 1399)) / 2), `${cut[0].a.length}`);
  const zz = indicatorById('zigzag').build(b, { k: 5 }), z = zigzag(b.h, b.l, 5), fixed = z.pivots.filter((x) => !x.open).pop().i, open = z.pivots[z.pivots.length - 1].i;
  check('지그재그: 정해진 곳까지 실선, 그 뒤는 점선이고 한 점에서 만남', zz.length === 2 && zz[1].dash && !zz[0].dash && Number.isFinite(zz[0].data[fixed]) && zz[0].data[fixed] === zz[1].data[fixed] && Number.isNaN(zz[0].data[fixed + 1]) && Number.isFinite(zz[1].data[open]) && zz[1].label === '' && zz[0].full.join() === z.line.join());
  check('뒤 봉에 따라 바뀌는 지표에는 알리는 글이 있음', ['zigzag', 'fractals', 'regch', 'avwap', 'ichimoku'].every((id) => /[가-힣]/.test(indicatorById(id).warnText || ''))); check('지표 111가지', INDICATORS.length === 111);
});

section('분봉 시간축 글자', () => {
  // 1분봉 390개를 크게 확대하면 어느 자리를 보아도 글자가 둘 이상 있어야 한다
  const t = Array.from({ length: 390 }, (_, i) => utc(2026, 3, 2, 9, 30) + i * 60), c = Object.assign(shell(390, 1147), { bars: { t }, off: 0, intraday: true, kind: 'intra', gap: 60 }); c.cal = c.calendar();
  let least = 99, close = 0; for (const sp of [60, 57, 40, 30, 15]) { c.spacing = sp; for (let e = 60; e <= 390; e += 7) { c.end = e; const [a, b] = c.visibleRange(), tk = c.timeTicks(a, b), xs = tk.map((k) => c.xc(k.i)).sort((x, y) => x - y); if ((b - a + 1) * sp > 1000) least = Math.min(least, tk.length); if (xs.some((x, k) => k && x - xs[k - 1] < 68)) close++; } }
  check('어디서나 글자가 둘 이상, 68px 이상 떨어짐', least >= 2 && close === 0, `${least}, ${close}`);
  c.spacing = 20; c.end = 120; check('글자는 그 봉의 시각', c.timeTicks(60, 119).every((k) => k.label === fmt.time(t[k.i])));
});

section('확대·축소와 두 손가락', () => {
  // 폭 1000, 간격 5, 오른쪽 끝 300 → x=400 에는 300 - 600/5 = 180 번째 자리가 있다. 간격을 10 으로 바꿔도 그대로여야 한다: 180 + 600/10 = 240
  check('한 점을 붙잡고 확대', endFor(180, 400, 1000, 10) === 240);
  same('두 손가락을 두 배로 벌리면 간격도 두 배, 가운데 봉은 제자리', pinchView({ spacing: 5, dist: 100, at: 180 }, 200, 400, 1000, 0.1), { spacing: 10, end: 240 });
  same('가운데가 100px 오른쪽으로 가면 화면도 따라감', pinchView({ spacing: 5, dist: 100, at: 180 }, 100, 500, 1000, 0.1), { spacing: 5, end: 280 });
  check('간격의 위아래 한계', pinchView({ spacing: 50, dist: 50, at: 0 }, 500, 0, 1000, 0.1).spacing === 60 && pinchView({ spacing: 1, dist: 500, at: 0 }, 5, 0, 1000, 0.1).spacing === 0.1);
});

section('범례 자리', () => {
  same('한 줄이면 예전 그대로, 두 줄이면 그만큼, 좁은 창은 35%까지', [legendPad(22, 15, 300), legendPad(22, 34, 300), legendPad(16, 34, 47), legendPad(16, 200, 100), legendPad(22, undefined, 300), legendPad(16, 32, 70, 0.5)], [22, 39, 16.45, 35, 22, 35]);
  // 창 다섯 개로 47px 만 남아도 그림의 위아래가 뒤집히지 않는다
  const c = Object.assign(Object.create(FinChart.prototype), { bars: { c: [1, 2, 3], v: [1, 1, 1] }, n: 3, cfg: { priceLines: [], currency: 'USD' }, legendH: new Map([['x', 34]]), ranges: new WeakMap() }), p = c.scalePane({ id: 'x', top: 100, h: 47, series: [{ type: 'line', data: [1, 5, 3] }] }, 0, 2);
  check('눌린 창에서도 큰 값이 위', p.y(5) < p.y(1) && p.y(1) <= 147 && p.y(5) >= 116, `${p.y(5)} ${p.y(1)}`);
});

section('방향키로 한 봉씩', () => {
  const b = daily(300), c = Object.assign(shell(300, 1000), { bars: b, off: 0, markAt: new Map([[298, ['갭 상승']]]), live: {}, hover: null, showCursor() {} }); c.fit();
  c.step(-1); check('처음에는 보이는 마지막 봉', c.hover.i === 299 && c.hover.pin); c.step(-1); check('한 봉 왼쪽, 값과 신호를 글로', c.hover.i === 298 && c.live.textContent.includes(fmt.price(b.c[298])) && c.live.textContent.endsWith('갭 상승'), c.live.textContent);
  for (let k = 0; k < 250; k++) c.step(-1); check('화면 밖으로 나가면 따라감', c.hover.i === 48 && c.xLeft(48) >= -1e-6 && c.xLeft(48) < c.spacing, `${c.hover.i} ${c.xLeft(48)}`);
  for (let k = 0; k < 400; k++) c.step(1); check('끝에서 멈추고 그 봉이 화면 안에 있음', c.hover.i === 299 && c.xLeft(300) <= c.plotW + 1e-6);
});

section('되감기: 앞부분만', () => {
  const full = { ...daily(400), currency: 'USD' }; full.tRaw = full.t.slice(); full.adj = full.c.slice(); full.f = full.c.map(() => 1); const b = headBars(full, 250);
  check('봉마다의 배열은 모두 250개, 나머지는 그대로', ['t', 'o', 'h', 'l', 'c', 'v', 'tRaw', 'adj', 'f'].every((k) => b[k].length === 250 && b[k][249] === full[k][249]) && b.currency === 'USD' && full.c.length === 400);
  // 뒤의 값을 엉터리로 바꿔도 되감은 화면의 신호·모양은 같아야 한다
  const bad = { ...full }; for (const k of ['o', 'h', 'l', 'c', 'v']) bad[k] = full[k].map((v, i) => (i < 250 ? v : v * 5)); const run = (x) => JSON.stringify([detectEvents(x.o, x.h, x.l, x.c, x.v, x.t), candlePatterns(x.o, x.h, x.l, x.c), chartPatterns(x.h, x.l, x.c)]);
  check('뒤의 봉이 새어 들지 않음', run(headBars(bad, 250)) === run(b) && JSON.parse(run(b))[0].length > 5);
  const c = Object.assign(Object.create(FinChart.prototype), { bars: b, n: 250, off: 0, shifts: new Map(), past: null, kind: 'day', gap: D, plotW: 1000, spacing: 5, end: 260, cfg: { adjusted: null, replay: true }, layout: [{ y: (v) => v, inv: (y) => y, top: 0, h: 1000 }], drawings: [] }); c.local = c.localTimes();
  const at = (i) => ({ t: full.t[i], p: 100 }); check('뒤에 찍은 점이 있는 그림만 감춤', c.geometry({ type: 'trend', a: at(100), b: at(300) }) === null && c.geometry({ type: 'trend', a: at(100), b: at(249) }) !== null && c.geometry({ type: 'hline', a: at(390) }) === null);
  c.cfg.replay = false; check('되감기가 끝나면 다시 나옴', c.geometry({ type: 'trend', a: at(100), b: at(300) }) !== null);
});

section('견주기: 날짜 맞추기', () => {
  const mk = (off, days, c, extra = {}) => ({ interval: '1d', gmtoffset: off, t: days.map((d) => utc(2026, 3, d, 9, 0) - off), c, ...extra });
  // 서울(+9시간)과 뉴욕(-5시간). 3/3 은 서울만, 3/5 는 뉴욕만 쉰다. 둘째 종목은 3/2 부터
  const kr = mk(9 * 3600, [1, 2, 4, 5, 6], [10, 11, 12, 13, 14]), us = mk(-5 * 3600, [2, 3, 4, 6], [100, 101, 102, 103]);
  same('서울 기준: 쉬는 날은 앞 값, 상장 전은 빈칸', asOfAlign(kr, us).map((v) => (Number.isNaN(v) ? null : v)), [null, 100, 102, 102, 103]);
  same('뉴욕 기준', asOfAlign(us, kr), [11, 11, 12, 14]);
  check('뒤의 값을 당겨 쓰지 않음', asOfAlign(mk(0, [2], [1]), mk(0, [3, 4], [5, 6])).every(Number.isNaN));
  // 주봉: 한쪽은 월요일(3/2), 다른 쪽은 휴일이라 화요일(3/3)로 찍혀도 같은 주
  const w = (d, c) => ({ interval: '1wk', gmtoffset: 0, t: d.map((x) => utc(2026, 3, x)), c }); same('주봉은 같은 주끼리', asOfAlign(w([2, 9], [1, 2]), w([3, 9], [7, 8])), [7, 8]);
  const m = (t, c, raw = t) => ({ interval: '5m', gmtoffset: 0, t, tRaw: raw, c }); same('분봉은 세계시로', asOfAlign(m([0, 300, 600, 900], [1, 1, 1, 1], [5000, 5300, 5600, 5900]), m([0, 600], [8, 9], [5000, 5600])), [8, 8, 9, 9]);
  const ny = { tz: 'America/New_York', market: 'US' }; check('분봉은 여는 시간이 같은 곳끼리만', sameHours(ny, { ...ny, market: 'INDEX' }) && !sameHours(ny, { tz: 'Asia/Seoul', market: 'KR' }) && !sameHours(ny, { tz: 'UTC', market: 'CRYPTO' }) && !sameHours(ny, { ...ny, market: 'FUT' }) && !sameHours({ tz: '', market: 'US' }, { tz: '', market: 'US' }));
});

section('견주기: 등락과 상대 강도', () => {
  const a = [10, 20, 30], b = [NaN, 50, 60]; check('모두 값이 있는 첫 봉', commonStart([a, b]) === 1 && commonStart([a, b], 2) === 2 && commonStart([a, [NaN, NaN, NaN]]) === -1 && commonStart([a, b], 3) === -1);
  same('20 → 30 은 +50%', changeFrom(a, 1).slice(1), [0, 50]); check('기준보다 앞은 빈칸', Number.isNaN(changeFrom(a, 1)[0]) && Number.isNaN(strengthFrom(a, b, 1)[0]));
  check('상대 강도: 1.5배 ÷ 1.2배 = 125', strengthFrom(a, b, 1)[1] === 100 && near(strengthFrom(a, b, 1)[2], 125));
});

section('내 계획 선', () => {
  const E = (x) => ({ id: 'x', symbol: 'NVDA', side: 'long', status: 'open', stop: null, target: null, currency: 'USD', ...x }), all = [E({ date: '2026-03-02', entry: 100, stop: 90, target: 120 }), E({ date: '2026-01-05', status: 'plan', side: 'short', entry: 300, stop: 330 }), E({ date: '2026-02-01', status: 'closed', entry: 95 }), E({ date: '2026-03-03', symbol: 'AMD', entry: 100 }), E({ date: '2026-03-01', currency: 'KRW', entry: 101 })];
  const lines = planLines(all, 'nvda'), p = planMarks(lines, { currency: 'USD', money: 'USD' });
  same('닫은 것·다른 종목·다른 통화는 빼고, 빈 값은 건너뜀', p.lines.map((l) => l.price), [100, 90, 120, 300, 330]); check('축에는 가까울 때만, 이름은 먼저 남김', p.lines.every((l) => l.scale === 'near' && l.rank === 3));
  check('이름에 상태·날짜·방향', p.lines[0].label === '보유 중 3/2 매수 · 진입' && p.lines[4].label === '계획 1/5 공매도 · 손절', p.lines.map((l) => l.label).join());
  check('통화가 다른 항목은 글로', p.says.length === 1 && p.says[0].includes('통화') && p.says[0].includes('1개'));
  same('칠하는 띠는 최근 항목의 손절·목표 쪽', p.zones.map((z) => [z.from, z.to]), [[100, 90], [100, 120]]); check('날짜 표시', p.days[0].date === '2026-03-02' && p.days[0].text === '진입' && p.days[1].text === '계획' && p.days[1].below === false);
  check('되감은 날보다 뒤에 적은 것은 없음', planMarks(lines, { currency: 'USD', money: 'USD', upto: '2026-02-28' }).lines.every((l) => l.label.startsWith('계획 1/5')));
  const many = Array.from({ length: 5 }, (_, i) => E({ date: `2026-03-0${i + 1}`, entry: 100 + i })), q = planMarks(many, { currency: 'USD', money: 'USD' }); check('최근 셋만 그리고 그렇게 적음', q.lines.length === 3 && q.lines[0].price === 104 && q.says.some((s) => s.includes('5개') && s.includes('3개')));
  const split = [{ t: utc(2026, 3, 10, 14, 30), ratio: '10:1' }]; check('적은 뒤에 분할이 있었으면 알림', planMarks([many[0]], { currency: 'USD', splits: split }).says.some((s) => s.includes('2026-03-10') && s.includes('10:1')) && !planMarks([{ ...many[0], date: '2026-03-11' }], { currency: 'USD', splits: split }).says.length);
  // 시드니의 2026-03-10 아침 10시는 세계시로 3/9 23시다
  const syd = { currency: 'AUD', splits: [{ t: utc(2026, 3, 9, 23), num: 2, den: 1 }], off: 11 * 3600 }, au = (date) => planMarks([E({ date, currency: 'AUD', entry: 40 })], syd).says; check('분할 날짜는 거래소의 날짜로', au('2026-03-09').length === 1 && au('2026-03-09')[0].startsWith('2026-03-10에') && au('2026-03-09')[0].includes('2:1') && !au('2026-03-10').length, au('2026-03-09').join());
  check('펜스로 매기는 종목과 지수', planMarks([E({ date: '2026-03-02', currency: 'GBp', entry: 80 })], { currency: 'GBp', money: 'GBP' }).lines.length === 1 && planMarks([E({ date: '2026-03-02', currency: 'USD', entry: 6000 })], { currency: 'pt', money: 'USD' }).lines.length === 1 && planMarks([], {}).lines.length === 0);
});

// 예전 판이 남긴 그림: 일·주·월봉은 받은 그대로의 세계시(t)만 있다. 지금이 겨울이어도 여름 봉의 점이 제 봉에 놓여야 한다
section('예전 그림: 서머타임 건너기', () => {
  same('시차: 뉴욕 여름·겨울, 시드니, 모르는 이름', [zoneOffset(utc(2026, 7, 6, 4), 'America/New_York'), zoneOffset(utc(2026, 12, 7, 5), 'America/New_York'), zoneOffset(utc(2026, 1, 5), 'Australia/Sydney'), zoneOffset(0, 'No/Where'), zoneOffset(NaN, 'Asia/Seoul'), zoneOffset(0, '')], [-14400, -18000, 39600, null, null, null]);
  const us = (y, m, d) => { const t = utc(y, m, d); return t >= utc(2026, 3, 8) && t < utc(2026, 11, 1) ? 4 * 3600 : 5 * 3600; };   // 2026년 뉴욕의 서머타임: 3/8 ~ 11/1
  const make = (interval, raw, tz, off, trueOff) => { const bars = { interval, tz, gmtoffset: off, tRaw: raw, t: raw.map((x, i) => x + trueOff[i] - off), c: raw.map(() => 1) }; const c = Object.assign(Object.create(FinChart.prototype), { bars, n: raw.length, off, shifts: new Map(), past: null, kind: barKind(bars), gap: 0 }); c.local = c.localTimes(); return c; };
  const mon = Array.from({ length: 49 }, (_, k) => new Date(utc(2026, 1, 5 + 7 * k) * 1000)).map((d) => [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]), months = Array.from({ length: 12 }, (_, k) => [2026, k + 1, 1]);
  for (const [name, iv, days] of [['주봉', '1wk', mon], ['월봉', '1mo', months]]) {
    const raw = days.map((d) => utc(...d) + us(...d)), c = make(iv, raw, 'America/New_York', -18000, days.map((d) => -us(...d))), wrong = raw.filter((t, i) => c.iOfTime({ t, p: 1 }).i !== i).length;
    check(`뉴욕 ${name}: 옛 점이 모두 제 봉에`, wrong === 0, `${wrong}/${raw.length}`); check(`뉴욕 ${name}: 새 점(lt)도`, raw.every((t, i) => c.iOfTime({ ...c.stamp(i), p: 1 }).i === i && c.stamp(i).t === t));
  }
  // 일봉(09:30 여는 때)의 옛 점도, 분봉에서 찍은 옛 점(이미 겨울 시차로 옮겨 저장)도 그대로다
  const m5 = make('5m', [utc(2026, 10, 30, 13, 30), utc(2026, 10, 30, 13, 35), utc(2026, 11, 2, 14, 30)], 'America/New_York', -18000, [-14400, -14400, -18000]); m5.gap = 300; same('분봉의 옛 점', m5.bars.t.map((t) => m5.iOfTime({ t, p: 1 }).i), [0, 1, 2]);
});

section('로그 축: 0 이하인 선과 값', () => {
  const pane = (over, cfg = {}) => { const b = { o: [10, 20, 30, 40], h: [11, 21, 31, 41], l: [9, 19, 29, 39], c: [10, 20, 30, 40], v: [1, 1, 1, 1], ...over.bars }; const c = Object.assign(Object.create(FinChart.prototype), { bars: b, view: b, n: 4, cfg: { type: 'candle', log: true, priceLines: [], currency: 'USD', ...cfg }, legendH: new Map(), ranges: new WeakMap() }); return [c, c.scalePane({ id: 'main', main: true, top: 0, h: 400, series: over.series || [] }, 0, 3)]; };
  const [, plain] = pane({}), [c, p] = pane({ series: [{ type: 'band', upper: [12, 22, 32, 1e6], lower: [-0.5, 18, 28, 38] }] }, { priceLines: [{ price: -5, scale: true }] }), ys = [9, 41, -0.5, 0, -5, 1e6].map(p.y);
  check('밴드 -0.5, 가격선 -5 가 있어도 로그 축', p.log === true && !c.logOff && p.min > 0 && ys.every(Number.isFinite), JSON.stringify([p.log, p.min, ys]));
  const tall = (q) => q.y(9) - q.y(41); check('그런 선이 있어도 캔들이 창의 절반 가까이', tall(p) > 400 * 0.4 && tall(p) < tall(plain), `${tall(p)} / ${tall(plain)}`);
  check('비율이 같으면 높이도 같음', near(plain.y(10) - plain.y(20), plain.y(20) - plain.y(40), 1e-9));
  const [z, q] = pane({ bars: { l: [-1, 19, 29, 39] } }); check('가격 자체가 0 이하면 보통 축으로 두고 알림', q.log === false && z.logOff === true && near(q.y(10) - q.y(20), q.y(20) - q.y(30), 1e-9));
  const [, r] = pane({}, { priceLines: [{ price: 2, scale: true }] }); check('늘 넣는 선은 로그 축에서도 화면 안', r.min < 2);
});

section('가까운 선만 축에 넣기', () => {
  same('보이는 폭의 절반까지', nearReach(100, 120), [90, 130]); check('로그는 비율로', nearReach(100, 400, true).every((v, k) => near(v, [50, 800][k])));
  // 리뷰에서 나온 예: 애플 1분봉 348.14~353.84 에 진입 340, 손절 320, 목표 400
  const run = (log, prices) => { const n = 50, h = [], l = []; for (let i = 0; i < n; i++) { const m = 351 + 2.6 * Math.sin(i / 5); h.push(i === 20 ? 353.84 : Math.min(353.84, m + 0.2)); l.push(i === 30 ? 348.14 : Math.max(348.14, m - 0.2)); } const b = { o: h, h, l, c: h, v: h }; const c = Object.assign(Object.create(FinChart.prototype), { bars: b, view: b, n, cfg: { type: 'candle', log, currency: 'USD', priceLines: prices.map((price) => ({ price, scale: 'near' })) }, legendH: new Map(), ranges: new WeakMap() }), p = c.scalePane({ id: 'main', main: true, top: 0, h: 400, series: [] }, 0, n - 1); return { share: (p.y(348.14) - p.y(353.84)) / 400, seen: prices.filter((v) => v >= p.min && v <= p.max) }; };
  for (const log of [false, true]) { const far = run(log, [340, 320, 400]), bare = run(log, []), nearBy = run(log, [346, 356]); check(`${log ? '로그' : '보통'} 축: 먼 계획 선이 캔들을 누르지 않음`, far.share === bare.share && far.share > 0.7 && far.seen.length === 0, JSON.stringify(far)); check(`${log ? '로그' : '보통'} 축: 가까운 선은 들어오고 캔들은 절반 가까이`, nearBy.seen.length === 2 && nearBy.share > 0.4, JSON.stringify(nearBy)); }
});

section('가격선 이름 벌려 적기', () => {
  same('떨어져 있으면 제자리', stackNames([{ y: 50 }, { y: 100 }], 15, 20, 300), [50, 100]);
  // SK스퀘어 일봉: 진입·손절·목표 선이 176 / 179 / 170. 가운데(175)를 지키며 15씩, 순서는 목표·진입·손절
  same('세 이름이 모두 남고 선의 순서대로', stackNames([{ y: 176 }, { y: 179 }, { y: 170 }], 15, 20, 300), [175, 190, 160]);
  same('맨 위에서는 아래로', stackNames([{ y: 22 }, { y: 24 }], 15, 30, 300), [30, 45]); same('맨 아래에서는 위로', stackNames([{ y: 299 }, { y: 298 }], 15, 30, 300), [300, 285]);
  const many = [...Array.from({ length: 12 }, (_, k) => ({ y: 150 + k * 0.1, rank: 1 })), { y: 150.35, rank: 3 }, { y: 150.65, rank: 3 }], at = stackNames(many, 15, 20, 300), ys = at.filter((y) => y != null).sort((a, b) => a - b);
  check('자리가 모자라면 덜 중요한 것부터 빠지고, 남은 것은 겹치지 않음', at[12] != null && at[13] != null && at.some((y) => y == null) && ys.every((y, k) => !k || y - ys[k - 1] >= 15 - 1e-9) && at.every((y, k) => y == null || Math.abs(y - many[k].y) <= 42), JSON.stringify(at));
  let bad = 0; for (let k = 0; k < 300; k++) { const a = Array.from({ length: 1 + Math.floor(rnd() * 25) }, () => ({ y: 20 + rnd() * 280, rank: Math.floor(rnd() * 4) })), r = stackNames(a, 15, 30, 290), on = a.map((x, i) => ({ y: x.y, at: r[i] })).filter((x) => x.at != null).sort((x, z) => x.y - z.y); if (!on.length || on.some((x, i) => x.at < 30 - 1e-6 || x.at > 290 + 1e-6 || Math.abs(x.at - x.y) > 42 + 1e-6 || (i && x.at - on[i - 1].at < 15 - 1e-6))) bad++; }
  check('무작위 300번: 범위 안, 안 겹침, 순서 유지', bad === 0, String(bad));
});

section('촘촘한 표시', () => {
  // 휴대폰 너비 261px: 신호 190개와 모양 7개, 계획 날짜 2개
  const list = [...Array.from({ length: 190 }, (_, i) => ({ i, of: 'events' })), ...Array.from({ length: 7 }, (_, i) => ({ i: i * 9, of: 'patterns' })), { i: 205, of: 'plan' }, { i: 233, of: 'plan' }], r = pickMarkers(list, 261 / 2);
  check('신호만 감추고 계획 날짜와 모양은 남김', r.hidden === 190 && r.show.length === 9 && r.show.every((m) => m.of !== 'events')); check('넉넉하면 모두, 종류가 없는 표시도 예전처럼', pickMarkers(list, 500).hidden === 0 && pickMarkers([{ i: 1 }, { i: 2 }], 1).hidden === 2 && pickMarkers([{ i: 1 }], 1).show.length === 1);
});

section('가격 창의 글자와 보이는 범위', () => {
  const c = Object.assign(shell(300, 1147), { bars: { c: [737907] } }); c.cfg.currency = 'KRW'; const main = { main: true, digits: 0, step: 50000, peak: 1e6 };
  same('가격 창은 줄이지 않고 다 적음', [c.fmtY(main, 737907), c.fmtY(main, 111850000)], ['737,907', '111,850,000']); check('다른 창만 만·억으로', c.fmtY({ digits: 0, step: 500000, peak: 1.6e6 }, 1500000) === '150만');
  // 오른쪽 끝이 봉의 경계에 딱 맞으면 그 다음 봉은 화면 밖이다
  Object.assign(c, { n: 300, spacing: 10, end: 200 }); check('오른쪽 끝에 걸친 봉까지만', c.range()[1] === 199 && (c.end = 200.5, c.range()[1] === 200) && c.xLeft(200) < c.plotW);
  const s = { data: [NaN, 5], full: [7, 5] }; check('점선과 실선으로 나눈 계열은 한 줄의 값을 읽음', c.seriesText.call(Object.assign(c, { sizes: new WeakMap(), bars: { c: Array(300).fill(10) } }), s, 0, false) === '7.00');
  const n = 60, h = Array.from({ length: n }, (_, i) => (i < 50 ? 101 : 121)), l = h.map((v) => v - 2), cl = h.map((v) => v - 1), vp = volumeProfile(h, l, cl, Array(n).fill(10), 0, n - 1, 32), k = busiestBand(vp.vol); check('거래 최다 칸은 봉이 몰린 값에 있음', vp.lo + vp.step * k <= 101 && vp.lo + vp.step * (k + 1) >= 99 && vp.poc >= vp.lo + vp.step * k && vp.poc <= vp.lo + vp.step * (k + 1), `${k} ${vp.poc}`);
});

section('값이 거의 같은 자료의 눈금', () => {
  // 0.1+0.2 와 0.3 은 끝자리만 다르다. 이 폭으로 눈금을 나누면 더해도 값이 그대로라 끝나지 않았다
  same('끝자리만 다르면 눈금 하나', [niceTicks(0.3, 0.1 + 0.2, 5).length, niceTicks(5, 5).length, niceTicks(1e9, 1e9 + 1e-6).length], [1, 1, 1]);
  check('끝자리 차이는 같은 값, 0.01% 차이는 다른 값', sameLevel(0.3, 0.1 + 0.2) && sameLevel(0, 0) && !sameLevel(100, 100.01) && !sameLevel(0, 1e-9) && !sameLevel(-1, 1));
  check('눈금 수는 늘 얼마 안 됨', [[0, 1], [99.999999, 100], [1e-9, 2e-9], [-5, 1e6]].every(([a, z]) => { const n = niceTicks(a, z).length; return n >= 2 && n <= 12; }));
});

section('거래일과 해마다의 값', () => {
  // 뉴욕(시차 -5시간) 12/7(월) 17시와 18시, 12/8(화) 9시
  const at = (symbol) => tradeDays({ symbol, gmtoffset: -18000, t: [17, 18, 33].map((x) => utc(2026, 12, 7, x) + 18000) }), d = Date.UTC(2026, 11, 7) / 864e5;
  same('선물과 달러 지수는 저녁 6시부터 다음 날', ['GC=F', 'DX-Y.NYB', 'ES=F'].map((s) => at(s).map((x) => x - d)), Array(3).fill([0, 1, 1])); same('주식·환율·가상자산·지수는 날짜 그대로', ['AAPL', 'KRW=X', 'BTC-USD', '^GSPC', undefined].map((s) => at(s).map((x) => x - d)), Array(5).fill([0, 0, 1]));
  // 12/4(금) 16시, 12/6(일) 17시와 18시, 12/7(월) 9시: 일요일에 연 봉은 모두 월요일의 것이다(앞 거래일은 금요일)
  same('일요일 17시 봉도 월요일로', tradeDays({ symbol: 'DX-Y.NYB', gmtoffset: -18000, t: [[4, 16], [6, 17], [6, 18], [7, 9]].map(([a, x]) => utc(2026, 12, a, x) + 18000) }).map((x) => x - d), [-3, 0, 0, 0]);
  // 달러 지수의 당일 VWAP 은 18시에 다시 시작한다
  const dx = { symbol: 'DX-Y.NYB', interval: '60m', gmtoffset: -18000, t: [16, 17, 18, 19].map((x) => utc(2026, 12, 7, x) + 18000), h: [10, 20, 30, 40], l: [10, 20, 30, 40], c: [10, 20, 30, 40], o: [10, 20, 30, 40], v: [1, 1, 1, 1] }; same('VWAP 이 저녁에 다시 시작', indicatorById('vwap').build(dx, {})[0].data, [10, 15, 30, 35]);
  const m = yearLevels({ gmtoffset: 0, t: [utc(2024, 11, 1), utc(2024, 12, 1), utc(2025, 1, 1), utc(2025, 2, 1)], h: [12, 15, 9, 20], l: [8, 10, 3, 7], c: [11, 13, 8, 18] }); same('해마다의 고가·저가·종가', [...m], [[2024, { H: 15, L: 8, C: 13 }], [2025, { H: 20, L: 3, C: 18 }]]);
  // 주봉: 12/30(2024)에 시작한 주의 고가 99 는 2025년 1월에 난 것이다. 주봉만 모으면 2024년의 고가가 99 가 되지만, 월봉에서 낸 값을 주면 15 다
  const wk = { interval: '1wk', gmtoffset: 0, symbol: 'T', t: [utc(2024, 12, 23), utc(2024, 12, 30), utc(2025, 1, 6)], o: [12, 12, 12], h: [14, 99, 13], l: [10, 11, 12], c: [12, 14, 12], v: [1, 1, 1] }, P = (b) => indicatorById('pivots').build(b, { k: 0 })[0].data;
  check('해마다의 값을 주면 그것으로', near(P({ ...wk, years: m })[2], (15 + 8 + 13) / 3) && near(P(wk)[2], (99 + 10 + 14) / 3), P({ ...wk, years: m }).join());
  same('거래량이 빈 봉의 비율', [emptyVolume([1, 0, 2, null]), emptyVolume([1, 2]), emptyVolume([])], [0.5, 0, 1]);
  const flat = { ...dx, v: [0, 0, 0, 0] }, title = (id, b) => indicatorById(id).build(b, defaultParams(indicatorById(id))).title; check('거래량이 없으면 창 이름에 적음', ['obv', 'mfi', 'volma'].every((id) => title(id, flat).endsWith(' · 거래량 자료 없음') && !title(id, dx).includes('자료 없음')) && !title('rsi', flat).includes('자료 없음'));
});

section('선물의 앞 거래일', () => {
  // 뉴욕 선물: 12/4(금) 00~16시, 12/6(일) 18~23시, 12/7(월) 00~09시. 월요일의 앞 거래일은 금요일이지 일요일 저녁 6시간이 아니다
  const b = { symbol: 'GC=F', interval: '60m', gmtoffset: -18000, t: [], o: [], h: [], l: [], c: [], v: [] }, put = (d, hh, h, l, c) => { b.t.push(utc(2026, 12, d, hh) + 18000); b.o.push(c); b.h.push(h); b.l.push(l); b.c.push(c); b.v.push(1); };
  for (let x = 18; x < 24; x++) put(3, x, 112, 95, 100); for (let x = 0; x < 17; x++) put(4, x, 110, 90, 100); for (let x = 18; x < 24; x++) put(6, x, 201, 199, 200); for (let x = 0; x < 10; x++) put(7, x, 205, 198, 203);
  const pv = pivotLevels(b, b); check('금요일 하루(목요일 저녁부터)의 고가·저가·종가', near(pv.P, (112 + 90 + 100) / 3) && near(pv.R1, 2 * (302 / 3) - 90), JSON.stringify(pv));
  check('주식은 그대로 날짜로', periodKeys({ ...b, symbol: 'AAPL' })[b.t.length - 1] - periodKeys({ ...b, symbol: 'AAPL' })[b.t.length - 11] === 1);
  const d = { interval: '1d', h: [10, 12, 99], l: [8, 9, 1], c: [9, 12, 50] }; check('일봉은 바로 앞 봉', pivotLevels(d, d).P === 11 && Object.keys(pivotLevels({ interval: '1d', h: [1], l: [1], c: [1] }, null)).length === 0);
});

section('기간의 마지막 날', () => {
  same('일·주·월', [periodLastDay(utc(2026, 12, 7, 9, 30), 'day'), periodLastDay(utc(2026, 12, 7), 'week'), periodLastDay(utc(2026, 12, 13, 5), 'week'), periodLastDay(utc(2026, 12, 8), 'week'), periodLastDay(utc(2028, 2, 1), 'month'), periodLastDay(utc(2026, 12, 1), 'month'), periodLastDay(utc(2026, 12, 7, 23, 59), 'intra')], ['2026-12-07', '2026-12-13', '2026-12-13', '2026-12-13', '2028-02-29', '2026-12-31', '2026-12-07']);
});

section('견주기: 기준이 밀린 까닭', () => {
  const A = [1, 2, 3, 4, 5, 6], B = [NaN, 2, 3, 4, 5, 6], C = [NaN, NaN, NaN, 4, 5, 6];
  same('늦게 상장한 종목만 까닭으로', [compareBase([A, B], 1), compareBase([A, B, C], 1), compareBase([A, B, C], 4), compareBase([A, B, C], 0), compareBase([A, [NaN, NaN]], 0)], [{ base: 1, late: [] }, { base: 3, late: [2] }, { base: 4, late: [] }, { base: 3, late: [2] }, { base: -1, late: [] }]);
  same('기호라고 알 수 있는 글자', ['^GSPC', 'KRW=X', 'GC=F', '005930.KS', 'BTC-USD', 'BRK-B', 'DX-Y.NYB'].map(isExactSymbol), Array(7).fill(true)); same('이름일 수 있는 글자는 찾아본다', ['AAPL', 'COCA-COLA', '삼성전자', 'S&P 500', 'NVIDIA CORP.'].map(isExactSymbol), Array(5).fill(false));
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
