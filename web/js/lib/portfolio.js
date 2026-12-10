// 포트폴리오 배분: 평균·공분산, 효율적 투자선(공매도 없음), 최소 분산, 최대 샤프, HRP, 위험 균형, 배분의 과거 시험(표본 안, 걸어가며),
// 환율로 한 통화에 맞추기, 비중을 살 수 있는 수량으로 바꾸기.
// 입력 수익률은 날짜를 맞춘 자산별 배열(cols[i][t])이다.
import { mean } from './stats.js';
import { marketOf } from '../data/api.js';

const zeros = (n, m) => Array.from({ length: n }, () => new Array(m).fill(0));
export const matVec = (A, x) => A.map((row) => { let s = 0; for (let j = 0; j < x.length; j++) s += row[j] * x[j]; return s; });
export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// 표본 평균과 공분산. ppy 를 주면 연 단위로 바꾼다(평균 x ppy, 공분산 x ppy).
export function meanCov(cols, ppy = 1) {
  const n = cols.length, T = cols[0].length, mu = cols.map(mean), cov = zeros(n, n);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    let s = 0; for (let t = 0; t < T; t++) s += (cols[i][t] - mu[i]) * (cols[j][t] - mu[j]);
    cov[i][j] = cov[j][i] = (s / (T - 1)) * ppy;
  }
  return { mu: mu.map((m) => m * ppy), cov };
}

// 최근 값에 더 큰 비중을 주는 평균(반감기 = half 기간)
export function ewmaMean(cols, half = 126, ppy = 1) {
  const k = Math.log(2) / half;
  return cols.map((r) => { let sw = 0, s = 0; const T = r.length; for (let t = 0; t < T; t++) { const w = Math.exp(-k * (T - 1 - t)); sw += w; s += w * r[t]; } return (s / sw) * ppy; });
}

// 공분산 수축: 종목 사이 상관을 이 묶음의 평균 상관 쪽으로 delta(0~1)만큼 당긴다(표본이 적을 때 추정 오차를 줄인다).
// 0 쪽으로 당기면 같이 움직이는 종목이 많은 묶음의 변동성이 실제보다 늘 낮게 나온다. 평균 쪽으로 당기면 그 치우침이 거의 없다.
// 종목이 둘이면 평균 상관이 곧 그 상관이라 바뀌지 않는다.
export function shrinkCov(cov, delta = 0.1) {
  const n = cov.length; if (n < 3 || !(delta > 0)) return cov.map((r) => r.slice());
  const corr = corrFromCov(cov), sd = cov.map((r, i) => Math.sqrt(r[i])); let s = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) s += corr[i][j];
  const avg = s / (n * (n - 1));
  return cov.map((row, i) => row.map((v, j) => (i === j ? v : (1 - delta) * v + delta * avg * sd[i] * sd[j])));
}

export function corrFromCov(cov) {
  const sd = cov.map((r, i) => Math.sqrt(r[i]));
  return cov.map((r, i) => r.map((v, j) => (sd[i] > 0 && sd[j] > 0 ? v / (sd[i] * sd[j]) : i === j ? 1 : 0)));
}

export function portfolioStats(w, mu, cov, rf = 0) {
  const ret = dot(w, mu), vol = Math.sqrt(Math.max(0, dot(w, matVec(cov, w))));
  return { ret, vol, sharpe: vol > 0 ? (ret - rf) / vol : NaN };
}

// 위험 기여도(합 = 1)
export function riskContributions(w, cov) {
  const m = matVec(cov, w), tot = dot(w, m);
  return w.map((x, i) => (tot > 0 ? (x * m[i]) / tot : 0));
}

// {합 = 1, 0 <= w <= cap} 위로의 사영(이분법)
export function projectCapped(v, cap = 1) {
  let lo = Math.min(...v) - 1, hi = Math.max(...v);
  for (let k = 0; k < 64; k++) {
    const tau = (lo + hi) / 2; let s = 0;
    for (const x of v) s += Math.min(cap, Math.max(0, x - tau));
    if (s > 1) lo = tau; else hi = tau;
  }
  const tau = (lo + hi) / 2;
  const w = v.map((x) => Math.min(cap, Math.max(0, x - tau)));
  const s = w.reduce((a, b) => a + b, 0);
  return s > 0 ? w.map((x) => x / s) : w.map(() => 1 / w.length);
}

// 가장 큰 고윳값의 위쪽 한계. 거듭제곱법은 시작 벡터가 그 방향과 직각이면 작은 고윳값을 내놓아 풀이가 엉뚱한 구석으로 튄다.
// 줄마다 절댓값을 더한 것의 최댓값과 모든 칸의 제곱합의 제곱근은 어느 쪽도 실제 값보다 작을 수 없어, 그 가운데 작은 쪽을 쓴다.
function eigBound(A) {
  let row = 0, sq = 0;
  for (const r of A) { let s = 0; for (const v of r) { s += Math.abs(v); sq += v * v; } if (s > row) row = s; }
  return Math.min(row, Math.sqrt(sq));
}

// 최소화: 0.5 w'Σw - lambda μ'w, 조건: 합 1, 0 <= w <= cap  (가속 사영 경사법)
export function solveMeanVariance(cov, mu, lambda = 0, { cap = 1, w0 = null, maxIter = 4000, tol = 1e-12 } = {}) {
  const n = cov.length, L = eigBound(cov) || 1e-12;
  const c = Math.max(cap, 1 / n);
  let w = w0 ? w0.slice() : new Array(n).fill(1 / n), y = w.slice(), tk = 1;
  for (let it = 0; it < maxIter; it++) {
    const g = matVec(cov, y);
    const wn = projectCapped(y.map((yi, i) => yi - (g[i] - lambda * mu[i]) / L), c);
    let diff = 0, back = 0;
    for (let i = 0; i < n; i++) { diff += Math.abs(wn[i] - w[i]); back += (y[i] - wn[i]) * (wn[i] - w[i]); }
    const tn = back > 0 ? 1 : (1 + Math.sqrt(1 + 4 * tk * tk)) / 2; // 진동하면 가속을 다시 시작
    const beta = back > 0 ? 0 : (tk - 1) / tn;
    y = wn.map((x, i) => x + beta * (x - w[i]));
    w = wn; tk = tn;
    if (diff < tol) break;
  }
  return w;
}

export const minVariance = (cov, opts = {}) => solveMeanVariance(cov, cov.map(() => 0), 0, opts);

// 효율적 투자선: 위험 허용도 lambda 를 0 에서 크게 늘려 가며 푼다. 수익률 순으로 정리한 점 목록.
export function efficientFrontier(mu, cov, { cap = 1, points = 50, rf = 0 } = {}) {
  const out = []; let w = null;
  const scale = (eigBound(cov) || 1) / (Math.max(...mu.map(Math.abs)) || 1);
  const lambdas = [0];
  for (let k = 0; k < points - 1; k++) lambdas.push(scale * 10 ** (-3 + (6 * k) / (points - 2)));
  for (const lambda of lambdas) {
    w = solveMeanVariance(cov, mu, lambda, { cap, w0: w });
    const s = portfolioStats(w, mu, cov, rf);
    const prev = out[out.length - 1];
    if (!prev || s.ret > prev.ret + 1e-9) out.push({ lambda, w: w.slice(), ...s });
  }
  return out;
}

// 최대 샤프: 투자선 위에서 샤프가 가장 큰 점을 찾고 황금 분할로 다듬는다.
export function maxSharpe(mu, cov, { rf = 0, cap = 1, frontier = null } = {}) {
  const fr = frontier || efficientFrontier(mu, cov, { cap, rf, points: 60 });
  let bi = 0; fr.forEach((p, i) => { if (p.sharpe > fr[bi].sharpe) bi = i; });
  if (!(fr[bi].sharpe > 0)) return { ...fr[0], note: '기대수익률이 무위험 수익률보다 높은 조합이 없어 최소 분산 비중을 대신 보여 줍니다' };
  const lo0 = fr[Math.max(0, bi - 1)].lambda, hi0 = fr[Math.min(fr.length - 1, bi + 1)].lambda;
  if (!(hi0 > lo0)) return fr[bi];
  const f = (lam) => { const w = solveMeanVariance(cov, mu, lam, { cap, w0: fr[bi].w }); return { lambda: lam, w, ...portfolioStats(w, mu, cov, rf) }; };
  const gr = (Math.sqrt(5) - 1) / 2; let a = lo0, b = hi0, c = b - gr * (b - a), d = a + gr * (b - a), fc = f(c), fd = f(d);
  for (let k = 0; k < 28; k++) {
    if (fc.sharpe > fd.sharpe) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = f(c); }
    else { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = f(d); }
  }
  const best = fc.sharpe > fd.sharpe ? fc : fd;
  return best.sharpe >= fr[bi].sharpe ? best : fr[bi];
}

export const equalWeight = (n) => new Array(n).fill(1 / n);
export function inverseVol(cov) { const iv = cov.map((r, i) => 1 / Math.sqrt(r[i])); const s = iv.reduce((a, b) => a + b, 0); return iv.map((x) => x / s); }
export function inverseVariance(cov) { const iv = cov.map((r, i) => 1 / r[i]); const s = iv.reduce((a, b) => a + b, 0); return iv.map((x) => x / s); }

// 위험 균형(각 자산의 위험 기여도가 같아지는 배분). 한 자산씩 x(Σx) = 1/n 을 풀어 가며 되풀이한다.
// 인버스 ETF 처럼 거꾸로 움직이는 자산이 있어도 풀린다.
export function riskParity(cov, { maxIter = 5000, tol = 1e-12 } = {}) {
  const n = cov.length, x = cov.map((r, i) => 1 / Math.sqrt(r[i]));
  for (let it = 0; it < maxIter; it++) {
    let diff = 0;
    for (let i = 0; i < n; i++) {
      const c = cov[i][i]; let s = 0; for (let j = 0; j < n; j++) if (j !== i) s += cov[i][j] * x[j];
      const q = Math.sqrt(s * s + (4 * c) / n), nx = s > 0 ? 2 / n / (s + q) : (q - s) / (2 * c);   // 두 식은 같은 값. 빼기에서 자릿수를 잃지 않는 쪽을 쓴다
      diff = Math.max(diff, Math.abs(nx - x[i]) / nx); x[i] = nx;
    }
    if (diff < tol) break;
  }
  const sum = x.reduce((a, b) => a + b, 0);
  return x.map((v) => v / sum);
}

// HRP(계층적 위험 균형): 상관 거리로 묶고(단일 연결), 그 순서대로 반씩 나누며 분산 역수로 배분
export function hrp(cov) {
  const n = cov.length; if (n === 1) return { w: [1], order: [0] };
  const corr = corrFromCov(cov);
  const d = corr.map((r) => r.map((v) => Math.sqrt(Math.max(0, 0.5 * (1 - v)))));
  const dd = zeros(n, n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < n; k++) s += (d[k][i] - d[k][j]) ** 2; dd[i][j] = Math.sqrt(s); }
  let clusters = Array.from({ length: n }, (_, i) => [i]);
  while (clusters.length > 1) {
    let bi = 0, bj = 1, best = Infinity;
    for (let i = 0; i < clusters.length; i++) for (let j = i + 1; j < clusters.length; j++) {
      let m = Infinity; for (const a of clusters[i]) for (const b of clusters[j]) if (dd[a][b] < m) m = dd[a][b];
      if (m < best) { best = m; bi = i; bj = j; }
    }
    const merged = clusters[bi].concat(clusters[bj]);
    clusters = clusters.filter((_, k) => k !== bi && k !== bj); clusters.push(merged);
  }
  const order = clusters[0], w = new Array(n).fill(1);
  const clusterVar = (items) => {
    const iv = items.map((i) => 1 / cov[i][i]), s = iv.reduce((a, b) => a + b, 0), ww = iv.map((x) => x / s);
    let v = 0; for (let a = 0; a < items.length; a++) for (let b = 0; b < items.length; b++) v += ww[a] * ww[b] * cov[items[a]][items[b]];
    return v;
  };
  const split = (items) => {
    if (items.length < 2) return;
    const mid = Math.floor(items.length / 2), left = items.slice(0, mid), right = items.slice(mid);
    const vl = clusterVar(left), vr = clusterVar(right), alpha = 1 - vl / (vl + vr);
    for (const i of left) w[i] *= alpha; for (const i of right) w[i] *= 1 - alpha;
    split(left); split(right);
  };
  split(order);
  return { w, order };
}

// 비중을 실제 수익률에 적용한 자산 곡선. targetAt(t) 가 비중을 주면 그날 수익률이 나기 전에 그 비중으로 맞추고, null 이면 그대로 둔다.
// cost: 사고판 금액에 대한 비용(0.001 = 0.1%). 처음 살 때와 비중을 고칠 때마다, 실제로 들고 있던 비중과 새 비중의 차이에만 물린다.
// turnover: 처음 산 것을 빼고 한 번 고칠 때 바꾼 비율의 평균(전부 갈아타면 1)
export function runWeights(cols, targetAt, { from = 0, cost = 0 } = {}) {
  const T = cols[0].length, n = cols.length, eq = [1]; let hold = new Array(n).fill(0), v = 1, moved = 0, times = 0;
  for (let t = from; t < T; t++) {
    const w = targetAt(t);
    if (w && v > 0) {
      let d = 0; for (let i = 0; i < n; i++) d += Math.abs(w[i] - hold[i] / v);
      if (t > from) { moved += d / 2; times++; }
      v *= 1 - cost * d; hold = w.map((x) => x * v);
    }
    let s = 0; for (let i = 0; i < n; i++) { hold[i] *= 1 + cols[i][t]; s += hold[i]; }
    v = s; eq.push(v);
  }
  return { eq, turnover: times ? moved / times : 0, times };
}
// 정해 둔 비중 하나를 every 기간마다 되돌리며 들고 간 자산 곡선(0 = 되돌리지 않음)
export const portfolioEquity = (cols, w, every = 21, cost = 0, from = 0) => runWeights(cols, (t) => (t === from || (every && (t - from) % every === 0) ? w : null), { from, cost }).eq;

// 한 번에 모든 배분 방식을 계산
export function allocate(cols, { ppy = 252, rf = 0, cap = 1, shrink = 0.1, mean: meanMethod = 'mean' } = {}) {
  const raw = meanCov(cols, ppy), cov = shrinkCov(raw.cov, shrink);
  cov.forEach((r, i) => { r[i] = Math.max(r[i], 1e-10); });   // 값이 한 번도 변하지 않은 종목(거래 정지)이 있어도 0 으로 나누지 않게
  const mu = meanMethod === 'ewma' ? ewmaMean(cols, Math.round(ppy / 2), ppy) : raw.mu;
  const n = cols.length, c = Math.max(cap, 1 / n);
  const frontier = efficientFrontier(mu, cov, { cap: c, rf, points: 60 });
  const ms = maxSharpe(mu, cov, { rf, cap: c, frontier });
  const methods = {
    maxSharpe: { name: '최대 샤프', w: ms.w, note: ms.note },
    minVar: { name: '최소 분산', w: frontier[0].w },
    hrp: { name: 'HRP', w: hrp(cov).w },
    riskParity: { name: '위험 균형', w: riskParity(cov) },
    inverseVol: { name: '변동성 역수', w: inverseVol(cov) },
    equal: { name: '같은 비중', w: equalWeight(n) },
  };
  for (const m of Object.values(methods)) { Object.assign(m, portfolioStats(m.w, mu, cov, rf)); m.rc = riskContributions(m.w, cov); }
  const rp = methods.riskParity, gap = (r) => Math.max(...r.map((x) => Math.abs(x - 1 / n)));
  if (!(gap(rp.rc) <= 0.01)) Object.assign(rp, { w: methods.inverseVol.w, ...portfolioStats(methods.inverseVol.w, mu, cov, rf), rc: methods.inverseVol.rc, note: '서로 거의 완전히 상쇄되는 종목이 있어 위험을 똑같이 나눌 수 없습니다. 변동성 역수 비중을 대신 보여 줍니다' });
  // 종목당 최대 비중 × 종목 수가 100% 에 못 미치면 비중의 합을 1 로 맞출 수 없어 1/n 으로 올려 쓴다(capRaised 로 알린다)
  return { mu, cov, corr: corrFromCov(cov), frontier, methods, assets: mu.map((m, i) => ({ ret: m, vol: Math.sqrt(cov[i][i]) })), capRequested: cap, capUsed: c, capRaised: c > cap + 1e-12 };
}

// 걸어가며 시험: 앞의 fit 봉만 보고 비중을 정해 다음 step 봉에 쓰고, 그만큼 나아가 다시 정한다. 비중을 정할 때 뒤의 값은 보지 않는다.
// 화면이 멈추지 않게 한 번 정할 때마다 쉰다(stats.js 의 runSliced 로 돌린다). 결과: { from, step, folds: [{ t, w: { 방법: 비중 } }] }
export function* walkForwardSteps(cols, { fit = 252, step = 21, ...opts } = {}) {
  const T = cols[0].length, folds = [], total = Math.ceil((T - fit) / step);
  for (let t = fit; t < T; t += step) {
    const r = allocate(cols.map((c) => c.slice(t - fit, t)), opts);
    folds.push({ t, w: Object.fromEntries(Object.entries(r.methods).map(([id, m]) => [id, m.w])) });
    yield folds.length / total;
  }
  return { from: fit, step, folds };
}
export const walkForwardRun = (cols, wf, id, cost = 0) => runWeights(cols, (t) => { const k = (t - wf.from) / wf.step; return Number.isInteger(k) ? wf.folds[k].w[id] : null; }, { from: wf.from, cost });

// ---- 날짜와 환율. 날짜 열쇠는 20261210 꼴의 정수(stats.js 의 alignByDate)
export const keyTime = (k) => Date.UTC(Math.floor(k / 10000), (Math.floor(k / 100) % 100) - 1, k % 100) / 1000;
// 그날의 값. 그날 값이 없으면 maxGap 일 안의 가장 가까운 앞날 값(환율은 주말과 휴일에 쉰다). 없으면 NaN. s: { keys, c } 날짜순
export function valueOn(s, key, maxGap = 5) {
  let lo = 0, hi = s.keys.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s.keys[m] <= key) lo = m; else hi = m - 1; }
  return s.keys.length && s.keys[lo] <= key && keyTime(key) - keyTime(s.keys[lo]) <= maxGap * 86400 ? s.c[lo] : NaN;
}
// 날짜를 맞춘 종가를 한 통화로 바꾼다. 야후의 'XXX=X' 는 1달러에 몇 XXX 인지이므로 달러를 거쳐 바꾼다: 값 ÷ (1달러의 그 통화) × (1달러의 기준 통화).
// ccys[i] 가 null 이면 돈으로 매긴 값이 아니어서(지수·환율) 그대로 둔다. fx: { KRW: { keys, c }, … }(USD 는 필요 없다)
// 환율이 없는 날은 바꾼 값과 바꾸지 않은 값이 섞이지 않게 통째로 빼고 몇 날인지 알린다(dropped)
export function convertCols(al, ccys, base, fx) {
  const need = [...new Set([...ccys.filter((c) => c && c !== base), base])].filter((c) => c !== 'USD'), keys = [], cols = al.cols.map(() => []);
  al.keys.forEach((k, t) => {
    const r = { USD: 1 }; for (const c of need) r[c] = fx[c] ? valueOn(fx[c], k) : NaN;
    if (need.some((c) => !(r[c] > 0))) return;
    keys.push(k); cols.forEach((col, i) => col.push(ccys[i] && ccys[i] !== base ? (al.cols[i][t] / r[ccys[i]]) * r[base] : al.cols[i][t]));
  });
  return { keys, cols, dropped: al.keys.length - keys.length };
}

// ---- 비중 → 수량
// 한 번에 사고팔 수 있는 최소 수량의 기본값. 0 = 소수로 살 수 있음, null = 종목마다 달라 직접 넣어야 함, undefined = 주식처럼 살 수 없는 것
export function defaultLot(symbol) {
  const m = marketOf(symbol);
  if (m === 'CRYPTO') return 0; if (m === 'HK') return null; if (['INDEX', 'FX', 'FUT'].includes(m)) return undefined;
  return m === 'TW' ? 1000 : m === 'JP' || m === 'CN' || /\.(SI|KL|JK|BK|VN)$/i.test(symbol) ? 100 : 1;
}
// 비중을 실제로 살 수 있는 수량으로 바꾼다. prices 는 cash 와 같은 통화의 한 주(개) 값, lots 는 거래 단위(0 = 소수, null·undefined = 살 수 없음 → 그 몫은 현금).
// 먼저 목표 금액을 넘지 않게 내린 뒤, 한 단위를 더 사서 목표에 더 가까워지는 종목들 가운데 남은 돈 안에서 차이를 가장 많이 줄이는 묶음을 고른다.
export function discreteAllocation(weights, prices, cash, lots) {
  const n = weights.length, want = weights.map((w) => w * cash), can = weights.map((_, i) => lots[i] != null && lots[i] >= 0 && prices[i] > 0), lot = lots.map((x) => (x > 0 ? x : 1e-8));
  const k = want.map((v, i) => (can[i] ? Math.floor(v / (prices[i] * lot[i]) + 1e-9) : 0)), held = () => k.map((q, i) => (can[i] ? q * lot[i] * prices[i] : 0));
  const now = held(), room = cash - now.reduce((a, b) => a + b, 0);
  const up = k.map((_, i) => ({ i, cost: can[i] ? lot[i] * prices[i] : Infinity, gain: can[i] ? want[i] - now[i] - Math.abs(want[i] - now[i] - lot[i] * prices[i]) : 0 })).filter((x) => lots[x.i] > 0 && x.gain > cash * 1e-12 && x.cost <= room).sort((a, b) => b.gain - a.gain);
  const rest = up.map((_, j) => up.slice(j).reduce((s, x) => s + x.gain, 0)); let best = { gain: 0, set: [] };
  const walk = (j, left, gain, set) => {   // 고를 수 있는 종목이 12개면 많아야 4,096가지
    if (gain > best.gain + cash * 1e-12) best = { gain, set };
    if (j >= up.length || gain + rest[j] <= best.gain) return;
    if (up[j].cost <= left) walk(j + 1, left - up[j].cost, gain + up[j].gain, [...set, up[j].i]);
    walk(j + 1, left, gain, set);
  };
  walk(0, room, 0, []); for (const i of best.set) k[i]++;
  const value = held(), spent = value.reduce((a, b) => a + b, 0);
  return { units: k.map((q, i) => (can[i] ? Number((q * lot[i]).toFixed(8)) : null)), value, real: value.map((v) => v / cash), diff: value.map((v, i) => v / cash - weights[i]), left: cash - spent };
}
// 일지의 '보유 중' 항목을 종목별 수량으로 모은다(산 것은 +, 공매도는 -). noQty: 수량을 적지 않은 항목이 있음
export function heldUnits(entries) {
  const m = new Map();
  for (const e of entries) if (e.status === 'open') { const x = m.get(e.symbol) || { qty: 0, noQty: false, name: e.name || e.symbol }; if (typeof e.qty === 'number' && Number.isFinite(e.qty)) x.qty += e.side === 'short' ? -e.qty : e.qty; else x.noQty = true; m.set(e.symbol, x); }
  return m;
}
// 보유 수량을 금액으로 바꾼다. list: [{ symbol, price }](price 는 모두 같은 통화, 모르면 NaN).
// 하나라도 금액을 알 수 없으면(수량을 적지 않음 qty, 공매도 short, 값이나 환율을 모름 price) 그 금액과 total 을 NaN 으로 두고 missing 에 알린다. 그것을 0 으로 치면 나머지의 비중이 부풀기 때문이다
export function heldAmounts(list, held) {
  const missing = [], amounts = list.map(({ symbol, price }) => {
    const e = held.get(symbol); if (!e) return 0;
    const why = e.noQty ? 'qty' : e.qty < 0 ? 'short' : e.qty > 0 && !(price > 0) ? 'price' : ''; if (why) { missing.push({ symbol, why }); return NaN; }
    return e.qty > 0 ? e.qty * price : 0;
  });
  return { amounts, missing, total: amounts.reduce((a, b) => a + b, 0) };
}
// 금액을 다른 통화로 옮긴다. 환율을 모르면 null(통화 이름만 바꾸면 547만 원이 547만 달러가 된다)
export const switchCash = (cash, rate) => (rate > 0 && cash * rate > 0 ? Math.max(1, Math.round(cash * rate)) : null);
// 환율을 적는 쪽. 1원 = 0.0008달러처럼 뜻있는 숫자가 한둘만 남는 값은 거꾸로 적는다(1달러 = 1,317.78원)
export const quoteSide = (from, to, rate) => (rate < 0.1 ? { one: to, other: from, rate: 1 / rate } : { one: from, other: to, rate });
// 까닭이 같은 것끼리 묶는다. [{ name, why }] → [{ why, names: [...] }]
export function byReason(items) { const m = new Map(); for (const { name, why } of items) { if (!m.has(why)) m.set(why, []); m.get(why).push(name); } return [...m].map(([why, names]) => ({ why, names })); }
