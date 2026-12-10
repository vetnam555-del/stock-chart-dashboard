// 통계적 예측: 가격 범위(확률 띠), 그 띠가 과거에 얼마나 맞았는지(보정 점검), 단순 예측 모형 비교, 계절성.
// 학습형 시계열 모델(TimesFM 등)이 아니라 고전 통계 방법이다.
import { mean, std, normInv, logReturns, quantileSorted, tTest, rng, runAll } from './stats.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const CONE_LEVELS = [0.05, 0.25, 0.5, 0.75, 0.95];

// 로그수익률이 정규분포라고 본 가격 범위. drift=false 면 평균 수익률을 0 으로 둔다(과거 평균을 믿지 않는 보수적 설정).
// nUsed: 실제로 쓴 수익률 개수(받은 봉이 lookback 보다 짧으면 그만큼만 쓴다)
export function gbmCone(closes, horizon = 60, { lookback = 252, levels = CONE_LEVELS, drift = false } = {}) {
  const r = logReturns(closes.slice(-lookback - 1)), s = std(r), m = drift ? mean(r) : -0.5 * s * s, last = closes[closes.length - 1];
  const bands = levels.map(() => [last]);
  for (let h = 1; h <= horizon; h++) levels.forEach((q, k) => bands[k].push(last * Math.exp(m * h + s * Math.sqrt(h) * normInv(q))));
  return { levels, bands, sigma: s, mu: m, last, horizon, nUsed: r.length, method: drift ? '정규 가정(과거 평균 수익률 반영)' : '정규 가정(평균 수익률 0)' };
}

// 과거 수익률을 다시 뽑아 만든 가격 범위(분포 가정 없음)
export function* bootstrapConeSteps(closes, horizon = 60, { lookback = 504, levels = CONE_LEVELS, runs = 4000, seed = 11, block = 5 } = {}) {
  const r = logReturns(closes.slice(-lookback - 1)), last = closes[closes.length - 1], rnd = rng(seed), n = r.length;
  const paths = Array.from({ length: horizon + 1 }, () => new Float64Array(runs));
  const draw = (from, to) => {
    for (let k = from; k < to; k++) {
      let x = 0, h = 1;
      while (h <= horizon) { const st = Math.floor(rnd() * n); for (let b = 0; b < block && h <= horizon; b++, h++) { x += r[(st + b) % n]; paths[h][k] = x; } }
    }
  };
  for (let a = 0; a < runs; a += 500) { draw(a, Math.min(runs, a + 500)); yield (0.5 * Math.min(runs, a + 500)) / runs; }
  const bands = levels.map(() => [last]);
  for (let h = 1; h <= horizon; h++) { const s = paths[h].sort(); levels.forEach((q, i) => bands[i].push(last * Math.exp(quantileSorted(s, q)))); yield 0.5 + (0.5 * h) / horizon; }
  return { levels, bands, last, horizon, nUsed: n, runs, mu: mean(r), method: `과거 수익률 재추출(${block}봉씩 묶어 ${runs.toLocaleString('ko-KR')}번)` };
}
export const bootstrapCone = (closes, horizon, opts) => runAll(bootstrapConeSteps(closes, horizon, opts));

// 보정 점검: 과거 각 시점에서 같은 방법으로 띠를 만들었다면 실제 가격이 띠 안에 든 비율.
// 90% 띠라면 90% 근처가 나와야 믿을 만하다.
//  method 'normal': 정규 가정. lookback 봉을 채운 시점부터 센다.
//  method 'boot': 재추출. 화면의 띠와 같은 창(lookback)을 쓰고, 받은 봉이 모자라면 minLook 봉을 채운 시점부터 있는 만큼 쓴다.
//    시점마다 horizon 봉 뒤의 누적 수익률만 draws 번 만들어 분위수와 견준다(가는 길의 띠는 여기서 쓰지 않는다).
// 돌려주는 값: step(몇 봉마다 셌나), separate(서로 겹치지 않는 구간의 수), from(첫 시점이 쓴 봉 수), window(마지막 시점이 쓴 봉 수)
const CONE_CHECK = [{ name: '50% 띠', lo: 0.25, hi: 0.75, nominal: 0.5 }, { name: '80% 띠', lo: 0.1, hi: 0.9, nominal: 0.8 }, { name: '90% 띠', lo: 0.05, hi: 0.95, nominal: 0.9 }];
export function* coneCalibrationSteps(closes, horizon = 20, { method = 'normal', lookback = method === 'boot' ? 504 : 252, step = null, drift = false, draws = 1000, seed = 11, block = 5, minLook = 252, maxOrigins = 300 } = {}) {
  const boot = method === 'boot', all = logReturns(closes), N = closes.length, hits = CONE_CHECK.map(() => 0); let n = 0, below = 0, above = 0;
  const first = !boot || N >= lookback + horizon + 40 ? lookback : Math.min(minLook, lookback), every = step || (boot ? Math.max(5, Math.ceil((N - first - horizon) / maxOrigins)) : 5);
  const sums = new Float64Array(draws), simulate = (from, to, i) => {
    const rnd = rng(seed + i), len = to - from;   // 시점마다 다른 번호로 뽑아, 뽑기에서 생긴 치우침이 모든 시점에 똑같이 들어가지 않게 한다
    for (let k = 0; k < draws; k++) { let x = 0, h = 0; while (h < horizon) { const st = Math.floor(rnd() * len); for (let b = 0; b < block && h < horizon; b++, h++) x += all[from + ((st + b) % len)]; } sums[k] = x; }
    sums.sort();
  };
  for (let i = first; i + horizon < N; i += every) {
    const from = Math.max(0, i - lookback), y = Math.log(closes[i + horizon] / closes[i]); let q;
    if (boot) { simulate(from, i, i); q = (p) => quantileSorted(sums, p); yield (i - first) / (N - first - horizon); }
    else { const r = all.slice(from, i), s = std(r), m = drift ? mean(r) : -0.5 * s * s; if (!(s > 0)) continue; q = (p) => m * horizon + s * Math.sqrt(horizon) * normInv(p); }
    CONE_CHECK.forEach((iv, k) => { if (y >= q(iv.lo) && y <= q(iv.hi)) hits[k]++; });
    if (y < q(0.05)) below++; if (y > q(0.95)) above++; n++;
  }
  return { n, horizon, step: every, separate: n ? Math.min(n, Math.floor(((n - 1) * every) / horizon) + 1) : 0, from: Math.min(first, lookback), window: lookback, draws: boot ? draws : null,
    rows: CONE_CHECK.map((iv, k) => ({ ...iv, coverage: n ? hits[k] / n : NaN })), belowP05: n ? below / n : NaN, aboveP95: n ? above / n : NaN };
}
export const coneCalibration = (closes, horizon, opts) => runAll(coneCalibrationSteps(closes, horizon, opts));

// 단순 예측 모형들을 과거에 차례로 적용해 h 봉 뒤 가격 예측 오차를 비교한다. 기준은 "지금 가격 그대로".
export function compareForecasters(closes, horizon = 5, { start = 300, step = 1 } = {}) {
  const models = {
    naive: { name: '지금 가격 그대로(기준)', f: (c) => c[c.length - 1] },
    drift: { name: '장기 평균 상승률 연장', f: (c, h) => { const n = Math.min(c.length - 1, 252); return c[c.length - 1] * Math.exp((Math.log(c[c.length - 1] / c[c.length - 1 - n]) / n) * h); } },
    mom: { name: '최근 20봉 추세 연장', f: (c, h) => c[c.length - 1] * Math.exp((Math.log(c[c.length - 1] / c[c.length - 21]) / 20) * h) },
    meanRev: { name: '20봉 평균으로 절반 회귀', f: (c) => { let s = 0; for (let i = c.length - 20; i < c.length; i++) s += c[i]; return (c[c.length - 1] + s / 20) / 2; } },
    holt: { name: '최근 값에 무게를 둔 추세(홀트)', f: (c, h) => holt(c.slice(-120), 0.3, 0.1, h) },
    ar1: { name: '어제 수익률이 이어지는 정도로(AR1)', f: (c, h) => ar1Forecast(c.slice(-253), h) },
  };
  const acc = Object.fromEntries(Object.keys(models).map((k) => [k, { ae: 0, se: 0, dir: 0, dirN: 0, n: 0 }]));
  for (let i = start; i + horizon < closes.length; i += step) {
    const hist = closes.slice(0, i + 1), actual = closes[i + horizon], last = closes[i];
    for (const [k, m] of Object.entries(models)) {
      const p = m.f(hist, horizon); if (!isNum(p)) continue;
      const a = acc[k], e = (p - actual) / last; a.ae += Math.abs(e); a.se += e * e; a.n++;
      if (p !== last && actual !== last) { a.dirN++; if (Math.sign(p - last) === Math.sign(actual - last)) a.dir++; }
    }
  }
  const base = acc.naive.n ? acc.naive.ae / acc.naive.n : NaN;
  return Object.entries(models).map(([k, m]) => {
    const a = acc[k], mae = a.n ? a.ae / a.n : NaN;
    return { id: k, name: m.name, n: a.n, mae, rmse: a.n ? Math.sqrt(a.se / a.n) : NaN, relMae: mae / base, dirAcc: a.dirN ? a.dir / a.dirN : NaN, dirN: a.dirN };
  });
}

export function holt(y, alpha = 0.3, beta = 0.1, h = 1) {
  if (y.length < 3) return NaN;
  let level = y[0], trend = y[1] - y[0];
  for (let i = 1; i < y.length; i++) { const pl = level; level = alpha * y[i] + (1 - alpha) * (level + trend); trend = beta * (level - pl) + (1 - beta) * trend; }
  return level + h * trend;
}

export function ar1Forecast(closes, h = 1) {
  const r = logReturns(closes); if (r.length < 30) return NaN;
  const m = mean(r); let num = 0, den = 0;
  for (let i = 1; i < r.length; i++) { num += (r[i] - m) * (r[i - 1] - m); den += (r[i - 1] - m) ** 2; }
  const phi = den > 0 ? Math.max(-0.95, Math.min(0.95, num / den)) : 0;
  let x = r[r.length - 1] - m, sum = 0;
  for (let k = 0; k < h; k++) { x *= phi; sum += m + x; }
  return closes[closes.length - 1] * Math.exp(sum);
}

// 지수가중 변동성(RiskMetrics 방식, 연 단위로 환산)
export function ewmaVolatility(closes, lambda = 0.94, ppy = 252) {
  const r = logReturns(closes), out = [NaN]; let v = NaN;
  for (let i = 0; i < r.length; i++) { v = isNum(v) ? lambda * v + (1 - lambda) * r[i] * r[i] : r[i] * r[i]; out.push(i >= 20 ? Math.sqrt(v * ppy) : NaN); }
  return out;
}

// 계절성: 월별·요일별 평균 수익률과 t 값. t 는 초 단위 시각, off 는 거래소 시차(초).
export function seasonality(t, closes, off = 0) {
  const byMonth = Array.from({ length: 12 }, () => []), byDow = Array.from({ length: 7 }, () => []);
  let pm = null, monthStart = closes[0];
  for (let i = 1; i < closes.length; i++) {
    const d = new Date((t[i] + off) * 1000), key = d.getUTCFullYear() * 12 + d.getUTCMonth();
    byDow[d.getUTCDay()].push(closes[i] / closes[i - 1] - 1);
    const dp = new Date((t[i - 1] + off) * 1000), pk = dp.getUTCFullYear() * 12 + dp.getUTCMonth();
    if (key !== pk) { if (pm !== null) byMonth[pk % 12].push(closes[i - 1] / monthStart - 1); monthStart = closes[i - 1]; pm = pk; }
  }
  const row = (vals, label) => { const tt = vals.length > 2 ? tTest(vals) : { t: NaN, p: NaN }; return { label, n: vals.length, mean: vals.length ? mean(vals) : NaN, win: vals.length ? vals.filter((x) => x > 0).length / vals.length : NaN, t: tt.t, p: tt.p }; };
  return { months: byMonth.map((v, i) => row(v, `${i + 1}월`)), weekdays: ['일', '월', '화', '수', '목', '금', '토'].map((n, i) => row(byDow[i], n)).filter((x) => x.n > 0) };
}
