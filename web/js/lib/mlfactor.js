// 기계학습 팩터 모델(작은 것). 지표로 만든 특성으로 "그 뒤 h 봉의 수익률"을 맞혀 보는 모델 두 가지와, 걸어가며 하는 검증.
//  - 릿지 회귀: 특성을 표준화한 뒤 벌점을 준 선형 회귀를 정규방정식으로 푼다.
//  - 그래디언트 부스팅: 깊이 1 나무(한 번만 가르는 그루터기)를 차례로 더해 남은 오차를 조금씩 줄인다.
// 원칙
//  - 특성은 그 봉의 종가까지의 자료로만 만든다. 목표는 종가에서 h 봉 뒤 종가까지의 수익률.
//  - 검증은 시간 순서대로만 한다. 학습에 쓰는 표본은 "목표 수익률이 검증 구간이 시작되기 전에 이미 확정된 것"뿐이다.
//  - 표준화에 쓰는 평균·표준편차, 구간을 가르는 경계값은 학습 표본에서만 구한다.
// 학습은 길면 몇 초가 걸린다. 화면이 멈추지 않도록 …Steps 는 생성기로 써 두었고, 화면은 eventstudy.js 의 inChunks 로 조금씩 돌린다.
// 숫자를 많이 도는 안쪽 반복은 따로 보통 함수로 뺀다. 생성기 안의 긴 반복은 브라우저가 빠른 코드로 바꿔 주지 않아 몇 배 느리다.
// yield 하는 값은 0~1 사이의 진행률. 같은 이름의 보통 함수(fitRidge·fitBoost·walkForward)는 끝까지 한 번에 돌린 것이다.
import { sma, rsi, macd, bollinger, atr, highest, lowest } from './indicators.js';
import { mean, tTail2, isNum } from './stats.js';
import { runAll } from './eventstudy.js';

export const FEATURES = [
  ['r1', '1봉 수익률'], ['r5', '5봉 수익률'], ['r20', '20봉 수익률'], ['r60', '60봉 수익률'],
  ['ma20', '20봉 평균과의 거리'], ['ma60', '60봉 평균과의 거리'], ['ma200', '200봉 평균과의 거리'],
  ['rsi', 'RSI(14)'], ['vol20', '20봉 변동성'], ['volr', '변동성 비율(5봉/60봉)'], ['vr', '거래량 비율(20봉 평균 대비)'],
  ['pos252', '252봉 범위 안 자리'], ['macdh', 'MACD 막대/가격'], ['bbp', '볼린저 %b'], ['atrp', 'ATR/가격'],
];
const WARMUP = 252;

// 굴리는 표준편차(표본 n 개, 모집단 기준)
function rollStd(a, n) {
  const out = new Array(a.length).fill(NaN);
  for (let i = n - 1; i < a.length; i++) { let s = 0, s2 = 0, ok = true; for (let j = i - n + 1; j <= i; j++) { const v = a[j]; if (!isNum(v)) { ok = false; break; } s += v; s2 += v * v; } if (ok) out[i] = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)); }
  return out;
}

// 봉마다 특성 값을 만든다. cols[k][i] = k번째 특성의 i번째 봉 값(만들 수 없으면 NaN).
export function buildFeatures(bars) {
  const { h, l, c, v } = bars, n = c.length;
  const ret = c.map((x, i) => (i > 0 && c[i - 1] > 0 ? x / c[i - 1] - 1 : NaN));
  const back = (k) => c.map((x, i) => (i >= k && c[i - k] > 0 ? x / c[i - k] - 1 : NaN));
  const dist = (k) => { const m = sma(c, k); return c.map((x, i) => (m[i] > 0 ? x / m[i] - 1 : NaN)); };
  const r14 = rsi(c, 14), s5 = rollStd(ret, 5), s20 = rollStd(ret, 20), s60 = rollStd(ret, 60), vm = sma(v || [], 20);
  const hi = highest(h, 252), lo = lowest(l, 252), mh = macd(c).hist, bb = bollinger(c, 20, 2), a14 = atr(h, l, c, 14);
  const cols = {
    r1: ret, r5: back(5), r20: back(20), r60: back(60), ma20: dist(20), ma60: dist(60), ma200: dist(200),
    rsi: r14.map((x) => (isNum(x) ? (x - 50) / 50 : NaN)), vol20: s20,
    volr: s5.map((x, i) => (x > 0 && s60[i] > 0 ? Math.log(x / s60[i]) : NaN)),
    vr: c.map((_, i) => (v && v[i] > 0 && vm[i] > 0 ? Math.log(v[i] / vm[i]) : NaN)),
    pos252: c.map((x, i) => (hi[i] > lo[i] ? (x - lo[i]) / (hi[i] - lo[i]) : NaN)),
    macdh: mh.map((x, i) => (isNum(x) && c[i] > 0 ? x / c[i] : NaN)),
    bbp: c.map((x, i) => (bb.upper[i] > bb.lower[i] ? (x - bb.lower[i]) / (bb.upper[i] - bb.lower[i]) : NaN)),
    atrp: a14.map((x, i) => (isNum(x) && c[i] > 0 ? x / c[i] : NaN)),
  };
  for (const k of Object.keys(cols)) for (let i = 0; i < Math.min(WARMUP, n); i++) cols[k][i] = NaN;   // 모든 특성이 같은 길이의 과거를 본 뒤부터 쓴다
  return cols;
}

// 표본 만들기. keys: 쓸 특성. 값이 빈 봉은 뺀다. y 는 h 봉 뒤 수익률(아직 모르면 NaN), tEnd 는 그 수익률이 확정되는 봉의 시각.
export function makeSamples(bars, horizon, keys, cols = buildFeatures(bars)) {
  const { c, t } = bars, n = c.length, out = { X: [], y: [], t: [], tEnd: [], idx: [] };
  for (let i = WARMUP; i < n; i++) {
    const x = new Float64Array(keys.length); let ok = true;
    for (let k = 0; k < keys.length; k++) { const v = cols[keys[k]][i]; if (!isNum(v)) { ok = false; break; } x[k] = v; }
    if (!ok) continue;
    const j = i + horizon;
    out.X.push(x); out.t.push(t[i]); out.idx.push(i); out.y.push(j < n && c[i] > 0 ? c[j] / c[i] - 1 : NaN); out.tEnd.push(j < n ? t[j] : Infinity);
  }
  return out;
}

// 값이 거의 없는 특성(예: 거래량이 없는 지수·환율의 거래량 비율)은 빼고 쓸 특성을 고른다.
export function usableFeatures(bars, cols = buildFeatures(bars)) {
  const n = bars.c.length, span = Math.max(1, n - WARMUP), used = [], dropped = [];
  for (const [k] of FEATURES) { let ok = 0; for (let i = WARMUP; i < n; i++) if (isNum(cols[k][i])) ok++; (ok / span >= 0.8 ? used : dropped).push(k); }
  return { used, dropped };
}

// ---------------------------------------------------------------- 릿지 회귀
function solve(A, b) {   // 가우스 소거(부분 피벗). A 는 정사각 배열의 배열
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) continue; [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = Math.abs(M[r][r]) < 1e-12 ? 0 : s / M[r][r]; }
  return x;
}

// lambda: 벌점의 세기. 표본 수에 견준 비율로 준다(0.1 이면 대각선에 표본 수의 10% 를 더한다).
function standardize(X, n, F, mu, sd) {   // 특성마다 평균(mu)과 표준편차(sd)를 채운다
  for (const x of X) for (let k = 0; k < F; k++) mu[k] += x[k] / n;
  for (const x of X) for (let k = 0; k < F; k++) sd[k] += (x[k] - mu[k]) ** 2 / n;
  for (let k = 0; k < F; k++) sd[k] = Math.sqrt(sd[k]) || 1;
}
function* ridgeSteps(X, y, { lambda = 0.1 } = {}) {
  const n = X.length, F = n ? X[0].length : 0, mu = new Array(F).fill(0), sd = new Array(F).fill(0);
  standardize(X, n, F, mu, sd); yield 0;
  const b = mean(y), A = Array.from({ length: F }, () => new Array(F).fill(0)), g = new Array(F).fill(0), z = new Float64Array(F);
  const addRows = (from, to) => {
    for (let i = from; i < to; i++) {
      for (let k = 0; k < F; k++) z[k] = (X[i][k] - mu[k]) / sd[k];
      const yy = y[i] - b;
      for (let k = 0; k < F; k++) { g[k] += z[k] * yy; const row = A[k], zk = z[k]; for (let m = k; m < F; m++) row[m] += zk * z[m]; }
    }
  };
  for (let i = 0; i < n; i += 4096) { addRows(i, Math.min(n, i + 4096)); yield i / n; }
  for (let k = 0; k < F; k++) { for (let m = 0; m < k; m++) A[k][m] = A[m][k]; A[k][k] += lambda * n; }
  const w = solve(A, g);
  const predict = (x) => { let s = b; for (let k = 0; k < F; k++) s += w[k] * ((x[k] - mu[k]) / sd[k]); return s; };
  return { kind: 'ridge', w, b, mu, sd, predict, importance: w.map((v) => Math.abs(v)) };
}
export const fitRidge = (X, y, opts) => runAll(ridgeSteps(X, y, opts));

// ---------------------------------------------------------------- 그래디언트 부스팅(그루터기)
// 특성 k 의 분위 경계를 구하고, 표본마다 몇 번째 구간인지 B 에 적는다
function cutBins(X, k, F, bins, B) {
  const n = X.length, col = new Float64Array(n); for (let i = 0; i < n; i++) col[i] = X[i][k];
  const s = Float64Array.from(col).sort(), e = [];
  for (let q = 1; q < bins; q++) { const v = s[Math.min(n - 1, Math.floor((q * n) / bins))]; if (!e.length || v > e[e.length - 1]) e.push(v); }
  for (let i = 0; i < n; i++) { let b = 0; while (b < e.length && col[i] >= e[b]) b++; B[i * F + k] = b; }
  return e;
}
// 남은 오차(res)를 가장 많이 줄이는 가르기 하나
function bestSplit(B, res, edges, leafMin) {
  const n = res.length, F = edges.length; let best = null, tot = 0; for (let i = 0; i < n; i++) tot += res[i];
  for (let k = 0; k < F; k++) {
    const nb = edges[k].length + 1; if (nb < 2) continue;
    const sum = new Float64Array(nb), cnt = new Int32Array(nb);
    for (let i = 0; i < n; i++) { const b = B[i * F + k]; sum[b] += res[i]; cnt[b]++; }
    let sl = 0, nl = 0;
    for (let b = 0; b < nb - 1; b++) {   // 구간 b 까지를 왼쪽으로
      sl += sum[b]; nl += cnt[b]; const nr = n - nl; if (nl < leafMin || nr < leafMin) continue;
      const sr = tot - sl, g = (sl * sl) / nl + (sr * sr) / nr - (tot * tot) / n;
      if (!best || g > best.g) best = { g, k, b, left: sl / nl, right: sr / nr };
    }
  }
  return best;
}
// 그루터기의 값을 남은 오차에서 빼고 평균 제곱 오차를 돌려준다
function takeOff(B, res, F, st) {
  const n = res.length; let se = 0;
  for (let i = 0; i < n; i++) { res[i] -= B[i * F + st.k] <= st.bin ? st.left : st.right; se += res[i] * res[i]; }
  return se / n;
}
function* boostSteps(X, y, { rounds = 60, rate = 0.1, bins = 16, minLeaf = 30 } = {}) {
  const n = X.length, F = n ? X[0].length : 0, edges = [], B = new Uint8Array(n * F);
  for (let k = 0; k < F; k++) { edges.push(cutBins(X, k, F, bins, B)); yield 0; }
  const base = mean(y), res = Float64Array.from(y, (v) => v - base), stumps = [], gain = new Array(F).fill(0), mse = [];
  const leafMin = Math.max(1, Math.min(minLeaf, Math.floor(n / 4)));
  for (let r = 0; r < rounds; r++) {
    const best = bestSplit(B, res, edges, leafMin); if (!best || !(best.g > 1e-18)) break;
    const st = { k: best.k, thr: edges[best.k][best.b], left: rate * best.left, right: rate * best.right, bin: best.b };
    stumps.push(st); gain[best.k] += best.g; mse.push(takeOff(B, res, F, st)); yield (r + 1) / rounds;
  }
  const predict = (x) => { let s = base; for (const st of stumps) s += x[st.k] < st.thr ? st.left : st.right; return s; };
  return { kind: 'boost', base, stumps, predict, importance: gain, mse };
}
export const fitBoost = (X, y, opts) => runAll(boostSteps(X, y, opts));

// ---------------------------------------------------------------- 검증에 쓰는 통계
function ranks(a) {
  const idx = Array.from(a, (_, i) => i).sort((x, y) => a[x] - a[y]), r = new Array(a.length);
  for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k]] = avg; i = j + 1; }
  return r;
}
// 순위 상관(스피어먼)
export function rankCorr(a, b) {
  const n = Math.min(a.length, b.length); if (n < 3) return NaN;
  const ra = ranks(a.slice(0, n)), rb = ranks(b.slice(0, n)), ma = mean(ra), mb = mean(rb); let s = 0, d1 = 0, d2 = 0;
  for (let i = 0; i < n; i++) { s += (ra[i] - ma) * (rb[i] - mb); d1 += (ra[i] - ma) ** 2; d2 += (rb[i] - mb) ** 2; }
  return d1 > 0 && d2 > 0 ? s / Math.sqrt(d1 * d2) : NaN;
}
// 순위 상관의 t 값과 p 값. 목표 수익률이 h 봉씩 겹치므로 독립인 표본 수를 n/h 로 줄여 본다.
export function icTest(ic, n, horizon) {
  const nEff = n / Math.max(1, horizon), t = isNum(ic) && nEff > 3 && Math.abs(ic) < 1 ? ic * Math.sqrt((nEff - 2) / (1 - ic * ic)) : NaN;
  return { nEff, t, p: isNum(t) ? tTail2(t, nEff - 2) : NaN };
}

// 예측할 것이 없을 때 순위 상관이 우연히 흔들리는 폭(표준편차). 고른 기간과 기간 길이(h)에 따라 크게 달라진다.
// 변동성이 뭉치는 무작위 가격으로 잰 표준편차와 견주면 0.8~1.1배로 맞는다(tests/signals.mjs).
export const chanceIc = (nEff) => (nEff > 1 ? 1 / Math.sqrt(nEff - 1) : NaN);

// ---------------------------------------------------------------- 걸어가며 검증
// 목표 수익률이 before 전에 확정된 표본을 X, y 에 보탠다. 보탠 것 가운데 가장 늦게 확정된 시각을 돌려준다
function gather(s, before, X, y) {
  let end = -Infinity;
  for (let i = 0; i < s.y.length; i++) if (isNum(s.y[i]) && s.tEnd[i] < before) { X.push(s.X[i]); y.push(s.y[i]); if (s.tEnd[i] > end) end = s.tEnd[i]; }
  return end;
}
// own: 검증할 종목의 표본(makeSamples 의 결과). extra: 학습에만 보태는 다른 종목의 표본들(없어도 됨).
// 처음 startFrac 만큼은 학습에만 쓰고, 나머지를 folds 토막으로 나눠 토막마다 "그 앞까지의 자료"로 다시 학습해 맞혀 본다.
export function* walkForwardSteps(own, { model = 'ridge', horizon = 5, folds = 6, startFrac = 0.5, minTrain = 300, extra = [], fit = {} } = {}) {
  const known = []; for (let i = 0; i < own.y.length; i++) if (isNum(own.y[i])) known.push(i);
  const N = known.length; if (N < minTrain + folds * 20) return { ok: false, reason: `표본이 모자랍니다(쓸 수 있는 표본 ${N}개).` };
  const first = Math.max(minTrain, Math.floor(N * startFrac)), per = Math.ceil((N - first) / folds);
  const pool = [own, ...extra], preds = [], reals = [], at = [], foldRows = [];
  // 학습 한 번. part: 몇 번째 학습인지(토막 수 + 마지막 모델 하나)
  const fitPart = function* (X, y, part) { const it = model === 'boost' ? boostSteps(X, y, fit) : ridgeSteps(X, y, fit); for (;;) { const s = it.next(); if (s.done) return s.value; yield (part + s.value) / (folds + 1); } };
  for (let f = 0; f < folds; f++) {
    const a = first + f * per, b = Math.min(N, a + per); if (a >= b) break;
    const tStart = own.t[known[a]], X = [], y = []; let maxEnd = -Infinity;
    for (const s of pool) { maxEnd = Math.max(maxEnd, gather(s, tStart, X, y)); yield f / (folds + 1); }
    if (X.length < minTrain) continue;
    const m = yield* fitPart(X, y, f), p = [], r = [];
    for (let q = a; q < b; q++) { const i = known[q], v = m.predict(own.X[i]); p.push(v); r.push(own.y[i]); preds.push(v); reals.push(own.y[i]); at.push(own.idx[i]); }
    foldRows.push({ from: tStart, to: own.t[known[b - 1]], nTrain: X.length, nTest: p.length, ic: rankCorr(p, r), maxTrainEnd: maxEnd, testStart: tStart });
  }
  const n = preds.length; if (n < 60) return { ok: false, reason: '검증에 쓸 예측이 너무 적습니다.' };
  // 마지막 모델: 지금까지 확정된 모든 표본으로 학습. 가장 최근 봉의 값을 계산하고, 특성의 무게를 본다.
  const Xa = [], ya = []; for (const s of pool) { gather(s, Infinity, Xa, ya); yield folds / (folds + 1); }
  const last = yield* fitPart(Xa, ya, folds), inP = [], inR = [];
  for (const i of known) { inP.push(last.predict(own.X[i])); inR.push(own.y[i]); }
  yield 1;
  const ic = rankCorr(preds, reals), test = icTest(ic, n, horizon), icIn = rankCorr(inP, inR);
  yield 1;
  let upHit = 0, upN = 0, dnHit = 0, dnN = 0, baseUp = 0;
  for (let i = 0; i < n; i++) { if (reals[i] > 0) baseUp++; if (preds[i] > 0) { upN++; if (reals[i] > 0) upHit++; } else { dnN++; if (reals[i] <= 0) dnHit++; } }
  const order = Array.from(preds, (_, i) => i).sort((x, y) => preds[x] - preds[y]), Q = 5, quint = [];
  for (let q = 0; q < Q; q++) { const part = order.slice(Math.floor((q * n) / Q), Math.floor(((q + 1) * n) / Q)), rr = part.map((i) => reals[i]);
    quint.push({ bucket: q + 1, n: part.length, predLo: preds[part[0]], predHi: preds[part[part.length - 1]], mean: mean(rr), hit: rr.filter((x) => x > 0).length / Math.max(1, rr.length) }); }
  const li = own.y.length - 1, latestValue = li >= 0 ? last.predict(own.X[li]) : NaN, below = preds.filter((v) => v <= latestValue).length;
  const impSum = last.importance.reduce((s, v) => s + v, 0) || 1;
  return { ok: true, model, horizon, n, ic, ...test, icIn, nIn: inP.length,
    upHit: upN ? upHit / upN : NaN, upN, dnHit: dnN ? dnHit / dnN : NaN, dnN, baseUp: baseUp / n, quint, folds: foldRows,
    preds, reals, at, firstIdx: at[0], lastIdx: at[n - 1], nTrainLast: Xa.length,
    latest: li >= 0 ? { idx: own.idx[li], t: own.t[li], value: latestValue, pct: n ? below / n : NaN, known: isNum(own.y[li]) } : null,
    importance: last.importance.map((v) => v / impSum), weights: last.kind === 'ridge' ? last.w : null, rounds: last.kind === 'boost' ? last.stumps.length : null };
}
export const walkForward = (own, opts) => runAll(walkForwardSteps(own, opts));

// 검증 구간의 예측을 봉 번호에 맞춘 신호로 바꾼다: 예측이 threshold 보다 크면 들어가고, 0 이하이면 나온다.
export function signalsFromPreds(nBars, res, threshold = 0) {
  const entry = new Array(nBars).fill(false), exit = new Array(nBars).fill(false);
  for (let i = 0; i < res.at.length; i++) { const k = res.at[i]; if (res.preds[i] > threshold) entry[k] = true; else if (res.preds[i] <= 0) exit[k] = true; }
  return { entry, exit };
}

export const featureName = (key) => (FEATURES.find((f) => f[0] === key) || [key, key])[1];
