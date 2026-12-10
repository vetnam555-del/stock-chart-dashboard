// 수익률·위험 통계. 정의는 널리 쓰이는 방식(QuantStats 등)을 따르고, 다른 점은 주석에 적었다.
//   샤프 = (평균수익률 - 무위험/연간봉수) / 표본표준편차 x sqrt(연간봉수)
//   소르티노 = 같은 분자 / 하방편차 x sqrt(연간봉수), 하방편차 = sqrt(sum(min(r,0)^2)/N)
//   최대낙폭 = min(자산 / 그때까지의 최고 자산 - 1)
//   CAGR = (끝/처음)^(1/햇수) - 1, 햇수 = 지난 날 수 / 365.25
//   연간 봉 수(샤프·변동성의 √ 안): 달력 기간이 아니라 봉 간격과 장의 모양으로 정한다(barsPerYear).
//   summarize 는 표본이 모자라면 연환산 값을 내지 않는다(NaN). 까닭은 annNotes 에 적는다.
//     수익률 20개 미만 → 연 변동성·샤프·소르티노·알파 없음 / 기간 80일 미만 → 연환산 수익률·칼마 없음

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function mean(a) { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : NaN; }
export function std(a, ddof = 1) {
  if (a.length <= ddof) return NaN;
  const m = mean(a); let s = 0;
  for (const v of a) s += (v - m) ** 2;
  return Math.sqrt(s / (a.length - ddof));
}
export function skewness(a) { const m = mean(a), s = std(a, 0); if (!(s > 0)) return NaN; let k = 0; for (const v of a) k += ((v - m) / s) ** 3; return k / a.length; }
export function kurtosis(a) { const m = mean(a), s = std(a, 0); if (!(s > 0)) return NaN; let k = 0; for (const v of a) k += ((v - m) / s) ** 4; return k / a.length - 3; }

// 분위수(선형 보간, 엑셀 PERCENTILE.INC·numpy 기본과 같은 방식). sorted 는 오름차순.
export function quantileSorted(sorted, q) {
  const n = sorted.length;
  if (!n) return NaN;
  const pos = (n - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function quantile(a, q) { return quantileSorted([...a].sort((x, y) => x - y), q); }
export const median = (a) => quantile(a, 0.5);

export function simpleReturns(prices) { const r = []; for (let i = 1; i < prices.length; i++) r.push(prices[i] / prices[i - 1] - 1); return r; }
export function logReturns(prices) { const r = []; for (let i = 1; i < prices.length; i++) r.push(Math.log(prices[i] / prices[i - 1])); return r; }
export function equityFromReturns(returns, start = 1) { const e = [start]; for (const r of returns) e.push(e[e.length - 1] * (1 + r)); return e; }

export function drawdownSeries(equity) {
  const dd = new Array(equity.length); let peak = -Infinity;
  for (let i = 0; i < equity.length; i++) { if (equity[i] > peak) peak = equity[i]; dd[i] = peak > 0 ? equity[i] / peak - 1 : 0; }
  return dd;
}

export function maxDrawdown(equity) {
  let peak = -Infinity, peakIdx = 0, mdd = 0, mPeak = 0, mTrough = 0;
  for (let i = 0; i < equity.length; i++) {
    if (equity[i] > peak) { peak = equity[i]; peakIdx = i; }
    const dd = peak > 0 ? equity[i] / peak - 1 : 0;
    if (dd < mdd) { mdd = dd; mPeak = peakIdx; mTrough = i; }
  }
  let recovery = -1;
  for (let i = mTrough + 1; i < equity.length; i++) if (equity[i] >= equity[mPeak]) { recovery = i; break; }
  return { mdd, peakIdx: mPeak, troughIdx: mTrough, recoveryIdx: recovery };
}

// 낙폭 구간 목록(깊은 순)
export function drawdownTable(equity, top = 5) {
  const rows = []; let peak = equity[0], peakIdx = 0, inDd = false, trough = 0, troughIdx = 0;
  for (let i = 1; i < equity.length; i++) {
    if (equity[i] >= peak) {
      if (inDd) rows.push({ peakIdx, troughIdx, recoveryIdx: i, depth: trough });
      peak = equity[i]; peakIdx = i; inDd = false; trough = 0;
    } else {
      const dd = equity[i] / peak - 1;
      if (!inDd || dd < trough) { trough = dd; troughIdx = i; }
      inDd = true;
    }
  }
  if (inDd) rows.push({ peakIdx, troughIdx, recoveryIdx: -1, depth: trough });
  return rows.sort((a, b) => a.depth - b.depth).slice(0, top);
}

export function yearsBetween(t0, t1) { return (t1 - t0) / (365.25 * 86400); }

// 타임스탬프(초)로 1년에 봉(수익률)이 몇 개인지 정한다. 봉 수를 달력 기간으로 나누면 분봉에서는 장이 닫힌 시간까지 세어 크게 부풀고
// (미국 주식 1분봉 하루치면 1년 525,960봉으로 셈), 짧은 일봉 표본(월~금 5봉)은 365가 되므로, 봉 간격과 장의 모양으로 정한다.
//   분기봉 4 · 월봉 12 · 주봉 52
//   일봉: 주말을 건너뛰면 252(거래일), 주말에도 봉이 있으면(가상자산) 365
//   분봉: 하루 내내 이어지면(가상자산) 365일 × 하루 봉 수(1분봉 1440 → 525,600), 주말에만 쉬면 252일 × 하루 봉 수,
//         장이 열리고 닫히면 252일 × 한 장의 봉 수(장마다 센 봉 수의 중앙값: 미국 주식 1분봉 390 → 98,280. 점심 휴장이나 거래가 없어 빠진 봉은 세지 않는다).
//         가장 많았던 장으로 세면 하루만 봉이 하나 더 붙어도(지금 값만 담은 줄) 60분봉이 7 → 8봉이 되어 샤프가 7% 부푼다. 첫 장과 마지막 장은 잘려 있거나 덜 끝났을 수 있어 장이 넷 이상이면 뺀다
// sure: 자료만으로 정할 수 있었는지. 분봉이 한 장(하루) 안에서만 있으면 그 장이 끝까지 온 것인지, 하루 내내 열리는 시장인지 알 수 없어 false.
const DAY = 86400;
export function barsPerYear(t) {
  const n = t ? t.length : 0, d = [];
  for (let i = 1; i < n; i++) { const x = t[i] - t[i - 1]; if (x > 0) d.push(x); }
  if (!d.length) return { ppy: 252, kind: 'unknown', sure: false, why: '봉이 2개보다 적어 봉 간격을 알 수 없습니다.' };
  const step = median(d);
  if (step >= 80 * DAY) return { ppy: 4, kind: 'quarter', sure: true, step };
  if (step >= 25 * DAY) return { ppy: 12, kind: 'month', sure: true, step };
  if (step >= 5 * DAY) return { ppy: 52, kind: 'week', sure: true, step };
  if (step >= 0.8 * DAY) {
    const gaps = d.filter((x) => x > 1.5 * DAY).length;
    // 6칸 넘게 이어진 일봉이면 주말이 들어 있다: 건너뛴 칸이 1할 넘으면 주식(252), 거의 없으면 가상자산(365)
    if (d.length >= 6) return gaps / d.length > 0.1 ? { ppy: 252, kind: 'day', sure: true, step } : { ppy: 365, kind: 'day24', sure: true, step };
    // 짧은 표본: 토요일과 일요일 봉이 모두 있으면 가상자산, 아니면 거래일로 본다
    const wd = new Set(t.map((x) => new Date(x * 1000).getUTCDay()));
    return gaps === 0 && wd.has(6) && wd.has(0) ? { ppy: 365, kind: 'day24', sure: true, step } : { ppy: 252, kind: 'day', sure: true, step };
  }
  // 분봉: 2시간과 3칸 가운데 긴 것보다 오래 비면 장이 닫혔다고 본다(점심 휴장은 장 안으로 친다)
  const brk = Math.max(3 * step, 2 * 3600);
  const counts = []; let first = t[0], maxSpan = 0, cnt = 1;
  for (let i = 1; i < n; i++) { if (t[i] - t[i - 1] > brk) { maxSpan = Math.max(maxSpan, t[i - 1] - first); counts.push(cnt); first = t[i]; cnt = 0; } cnt++; }
  maxSpan = Math.max(maxSpan, t[n - 1] - first); counts.push(cnt);
  const perDay = Math.round(DAY / step);
  if (maxSpan >= 20 * 3600) {
    const weekend = d.some((x) => x >= 36 * 3600);
    return weekend ? { ppy: perDay * 252, kind: 'intraday5', sure: true, step } : { ppy: perDay * 365, kind: 'intraday24', sure: true, step };
  }
  // 짝수 개면 큰 쪽을 쓴다: 장이 둘뿐일 때 잘린 장이 아니라 온전한 장으로 세게
  const mid = (counts.length >= 4 ? counts.slice(1, -1) : counts.slice()).sort((x, y) => x - y), perSession = mid[mid.length >> 1];
  if (counts.length < 2) return { ppy: perSession * 252, kind: 'session', sure: false, step, why: '분봉이 장 하나(하루) 안에서만 있어, 그 장이 끝까지 온 것인지·하루 내내 열리는 시장인지 알 수 없습니다.' };
  return { ppy: perSession * 252, kind: 'session', sure: true, step };
}
export function periodsPerYear(t) { return barsPerYear(t).ppy; }

// 연환산하지 않는 기준(표본이 이보다 작으면 NaN)
export const MIN_ANN_RETURNS = 20, MIN_CAGR_DAYS = 80;
const spanText = (sec) => (sec >= 2 * DAY ? `${Math.round(sec / DAY)}일` : sec >= 3600 ? `${Math.round(sec / 360) / 10}시간` : `${Math.round(sec / 60)}분`);

export function cagr(equity, years) {
  const a = equity[0], b = equity[equity.length - 1];
  return a > 0 && years > 0 ? (b / a) ** (1 / years) - 1 : NaN;
}

export function sharpe(returns, rf = 0, ppy = 252) {
  const s = std(returns);
  return s > 0 ? ((mean(returns) - rf / ppy) / s) * Math.sqrt(ppy) : NaN;
}

export function sortino(returns, rf = 0, ppy = 252) {
  let d = 0;
  for (const r of returns) { const x = r - rf / ppy; if (x < 0) d += x * x; }
  const dn = Math.sqrt(d / returns.length);
  return dn > 0 ? ((mean(returns) - rf / ppy) / dn) * Math.sqrt(ppy) : NaN;
}

export const annualVol = (returns, ppy = 252) => std(returns) * Math.sqrt(ppy);

// VaR/CVaR: 하루(한 봉)에 이보다 더 잃을 확률이 alpha 인 손실. 음수로 돌려준다.
export function varHistorical(returns, alpha = 0.05) { return quantile(returns, alpha); }
export function cvarHistorical(returns, alpha = 0.05) {
  const q = quantile(returns, alpha), tail = returns.filter((r) => r <= q);
  return tail.length ? mean(tail) : q;
}
export function varParametric(returns, alpha = 0.05) { return mean(returns) + std(returns) * normInv(alpha); }

// 표준정규분포 누적확률의 역함수 (Acklam 근사, 상대오차 약 1e-9)
export function normInv(p) {
  if (p <= 0) return -Infinity; if (p >= 1) return Infinity;
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const pl = 0.02425;
  let q, r;
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// 표준정규 누적분포 (Abramowitz-Stegun 7.1.26 기반 erf 근사, 절대오차 1.5e-7 이하)
export function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return 0.5 * (1 + (x >= 0 ? y : -y));
}

export function covariance(a, b) {
  const n = Math.min(a.length, b.length), ma = mean(a.slice(0, n)), mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb);
  return n > 1 ? s / (n - 1) : NaN;
}
export function correlation(a, b) { const n = Math.min(a.length, b.length); const sa = std(a.slice(0, n)), sb = std(b.slice(0, n)); return sa > 0 && sb > 0 ? covariance(a, b) / (sa * sb) : NaN; }

// 시장 대비 베타·알파(연율)·결정계수. 두 수익률 배열은 같은 날짜끼리 맞춰져 있어야 한다.
export function betaAlpha(returns, bench, rf = 0, ppy = 252) {
  const n = Math.min(returns.length, bench.length);
  if (n < 10) return { beta: NaN, alpha: NaN, r2: NaN, corr: NaN, n };
  const r = returns.slice(0, n), b = bench.slice(0, n), vb = std(b) ** 2;
  const beta = vb > 0 ? covariance(r, b) / vb : NaN, corr = correlation(r, b);
  const alpha = (mean(r) - rf / ppy - beta * (mean(b) - rf / ppy)) * ppy;
  const diff = r.map((x, i) => x - b[i]);
  const te = std(diff) * Math.sqrt(ppy);
  return { beta, alpha, r2: corr * corr, corr, n, trackingError: te, infoRatio: te > 0 ? (mean(diff) * ppy) / te : NaN };
}

export function omega(returns, threshold = 0) {
  let up = 0, dn = 0;
  for (const r of returns) { if (r > threshold) up += r - threshold; else dn += threshold - r; }
  return dn > 0 ? up / dn : NaN;
}
export function tailRatio(returns) { const hi = quantile(returns, 0.95), lo = quantile(returns, 0.05); return lo < 0 ? Math.abs(hi / lo) : NaN; }
export function ulcerIndex(equity) { const dd = drawdownSeries(equity); let s = 0; for (const d of dd) s += (d * 100) ** 2; return Math.sqrt(s / dd.length); }

// 감마 함수의 로그(Lanczos 근사, g = 7, 항 9개)
const LG = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function lnGamma(x) {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1; let a = LG[0]; const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LG[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
// 정규화한 불완전 베타 함수 I_x(a, b): 연분수를 Lentz 방법으로 셈한다
export function betaInc(x, a, b) {
  if (!(x > 0)) return x === 0 ? 0 : NaN; if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaInc(1 - x, b, a);   // 연분수가 빨리 모이는 쪽으로 뒤집는다
  const tiny = 1e-300, safe = (v) => (Math.abs(v) < tiny ? tiny : v);
  let c = 1, d = 1 / safe(1 - ((a + b) * x) / (a + 1)), f = d;
  for (let m = 1; m <= 500; m++) {
    const up = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), dn = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / safe(1 + up * d); c = safe(1 + up / c); f *= d * c;
    d = 1 / safe(1 + dn * d); c = safe(1 + dn / c); const k = d * c; f *= k;
    if (Math.abs(k - 1) < 1e-14) break;
  }
  return (Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log1p(-x)) * f) / a;
}
// t 분포(자유도 df)에서 |t| 보다 먼 값이 나올 확률(양측 p값)과 누적확률
export function tTail2(t, df) { return df > 0 && !Number.isNaN(t) ? betaInc(df / (df + t * t), df / 2, 0.5) : NaN; }
export function tCdf(t, df) { const p = tTail2(t, df) / 2; return t > 0 ? 1 - p : p; }

// 평균이 0과 다른지 보는 t 통계량과 양측 p값. 표본이 네댓 개뿐인 달별 수익률에도 쓰므로 정규분포가 아니라 t 분포(자유도 n - 1)로 셈한다.
export function tTest(values) {
  const n = values.length, s = std(values), m = mean(values);
  if (n < 3 || !(s > 0)) return { t: NaN, p: NaN, n, mean: m };
  const t = m / (s / Math.sqrt(n));
  return { t, p: tTail2(t, n - 1), n, mean: m };
}

// 달력 기준 월별 수익률 표. dateOf(i) 는 i번째 값의 {y, m(1-12)} 를 돌려준다.
export function monthlyTable(equity, dateOf) {
  const byMonth = new Map(); let prevKey = null, startVal = equity[0];
  for (let i = 1; i < equity.length; i++) {
    const { y, m } = dateOf(i), key = y * 100 + m;
    if (key !== prevKey) { if (prevKey !== null) startVal = equity[i - 1]; prevKey = key; }
    byMonth.set(key, { y, m, ret: equity[i] / startVal - 1 });
  }
  const years = {};
  for (const { y, m, ret } of byMonth.values()) { (years[y] = years[y] || new Array(12).fill(null))[m - 1] = ret; }
  const rows = Object.keys(years).map(Number).sort((a, b) => a - b).map((y) => {
    const months = years[y]; let tot = 1;
    for (const r of months) if (r !== null) tot *= 1 + r;
    return { year: y, months, total: tot - 1 };
  });
  const all = [...byMonth.values()].map((x) => x.ret);
  return { rows, monthly: all, bestMonth: Math.max(...all), worstMonth: Math.min(...all),
    positiveMonths: all.length ? all.filter((r) => r > 0).length / all.length : NaN };
}

export function histogram(values, bins = 30) {
  if (!values.length) return { edges: [], counts: [] };
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi === lo) { hi = lo + 1e-9; }
  const step = (hi - lo) / bins, counts = new Array(bins).fill(0);
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v - lo) / step))]++;
  return { lo, hi, step, counts, edges: counts.map((_, i) => lo + i * step) };
}

export function rolling(values, window, fn) {
  const out = new Array(values.length).fill(NaN);
  for (let i = window - 1; i < values.length; i++) out[i] = fn(values.slice(i - window + 1, i + 1));
  return out;
}

// 재현할 수 있는 난수(mulberry32)와 정규난수(Box-Muller)
export function rng(seed = 12345) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  next.normal = () => { let u = 0; while (u === 0) u = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next()); };
  return next;
}

// 부트스트랩 신뢰구간: 값을 복원추출해 통계량의 분포를 만든다.
export function bootstrapCI(values, statFn = mean, B = 2000, alpha = 0.05, seed = 7) {
  const n = values.length, r = rng(seed), stats = [];
  if (n < 3) return { lo: NaN, hi: NaN };
  for (let b = 0; b < B; b++) { const s = new Array(n); for (let i = 0; i < n; i++) s[i] = values[Math.floor(r() * n)]; stats.push(statFn(s)); }
  stats.sort((x, y) => x - y);
  return { lo: quantileSorted(stats, alpha / 2), hi: quantileSorted(stats, 1 - alpha / 2) };
}

// 오래 걸리는 계산은 조금씩 나아가는 함수(제너레이터)로 쓴다. 한 조각이 끝날 때마다 0~1 의 진행 정도를 내고, 다 되면 결과를 돌려준다.
//   runAll: 한 번에 끝까지(검산, 짧은 계산)
//   runSliced: 화면이 멈추지 않게 ms 만큼씩 나눠서. 화면을 떠나면(alive 가 false) 그만두고 undefined 를 준다.
export function runAll(gen) { let r; do r = gen.next(); while (!r.done); return r.value; }
//   pause: 한 번 쉬어 화면이 그려지고 눌림이 처리되게 한다. setTimeout 은 가려진 탭에서 1초~1분으로 늘어나므로, 있으면 늘어나지 않는 쪽지 통로(MessageChannel)를 쓴다
export const pause = () => new Promise((go) => { if (typeof MessageChannel !== 'function') { setTimeout(go, 0); return; } const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); });
export async function runSliced(gen, { alive = () => true, onProgress = null, ms = 12 } = {}) {
  while (alive()) {
    const end = Date.now() + ms; let r;
    do r = gen.next(); while (!r.done && Date.now() < end);
    if (r.done) return r.value;
    if (onProgress) onProgress(r.value);
    await pause();
  }
  return undefined;
}

// 수익률을 복원추출해 미래 경로를 만드는 몬테카를로. 각 시점의 분위수 띠와 끝값 분포를 돌려준다.
export function* monteCarloSteps(returns, { runs = 10000, horizon = 252, seed = 42, points = 64, block = 1 } = {}) {
  const n = returns.length, r = rng(seed);
  if (n < 20) return null;
  const stepIdx = []; for (let k = 0; k <= points; k++) stepIdx.push(Math.round((k * horizon) / points));
  const cols = stepIdx.map(() => new Float64Array(runs)), finals = new Float64Array(runs), mdds = new Float64Array(runs);
  const simulate = (from, to) => {
    for (let run = from; run < to; run++) {
      let eq = 1, peak = 1, mdd = 0, next = 1, j = 0;
      cols[0][run] = 1;
      for (let s = 1; s <= horizon; s++) {
        if (block <= 1 || (s - 1) % block === 0) j = Math.floor(r() * n); else j = (j + 1) % n;
        eq *= 1 + returns[j];
        if (eq > peak) peak = eq; else { const dd = eq / peak - 1; if (dd < mdd) mdd = dd; }
        while (next < stepIdx.length && stepIdx[next] === s) { cols[next][run] = eq; next++; }
      }
      finals[run] = eq - 1; mdds[run] = mdd;
    }
  };
  const part = Math.max(1, Math.floor(1e5 / horizon));   // 한 조각은 봉 10만 개쯤(몇 밀리초)
  for (let a = 0; a < runs; a += part) { simulate(a, Math.min(runs, a + part)); yield (0.6 * Math.min(runs, a + part)) / runs; }
  const qs = [0.05, 0.25, 0.5, 0.75, 0.95], bands = qs.map(() => []);
  for (let k = 0; k < cols.length; k++) { const sorted = cols[k].sort(); qs.forEach((q, b) => bands[b].push(quantileSorted(sorted, q))); yield 0.6 + (0.4 * (k + 1)) / cols.length; }   // 숫자 배열(Float64Array)의 sort 는 비교 함수 없이 크기순이고 훨씬 빠르다
  const fs = Array.from(finals.sort()), ms = mdds.sort();
  return { steps: stepIdx, p05: bands[0], p25: bands[1], p50: bands[2], p75: bands[3], p95: bands[4], runs, horizon,
    finalP05: quantileSorted(fs, 0.05), finalP50: quantileSorted(fs, 0.5), finalP95: quantileSorted(fs, 0.95),
    probLoss: fs.filter((x) => x < 0).length / runs, mddP50: quantileSorted(ms, 0.5), mddP05: quantileSorted(ms, 0.05), finals: fs };
}
export const monteCarlo = (returns, opts) => runAll(monteCarloSteps(returns, opts));

// 한 줄 요약 통계. equity: 자산 곡선, t: 같은 길이의 시각(초)
// annNotes: 연환산 값을 내지 않았으면 그 까닭(화면에 그대로 적을 수 있는 문장)
// ppy 를 주면 그 값으로 연환산한다(여러 종목을 같은 날짜로 맞춘 자료처럼 1년 봉 수를 따로 센 경우).
export function summarize(equity, t, { rf = 0, bench = null, ppy: ppyGiven = null } = {}) {
  const ret = simpleReturns(equity), py = ppyGiven > 0 ? { ppy: ppyGiven, kind: 'given', sure: true } : barsPerYear(t), ppy = py.ppy, yrs = yearsBetween(t[0], t[t.length - 1]);
  const md = maxDrawdown(equity), annNotes = [];
  let volOk = true, cagrOk = true;
  if (ret.length < MIN_ANN_RETURNS) { volOk = false; annNotes.push(`봉이 ${equity.length}개뿐이라(수익률 ${MIN_ANN_RETURNS}개 미만) 연 변동성·샤프·소르티노는 계산하지 않았습니다.`); }
  else if (!py.sure) { volOk = false; annNotes.push(`${py.why} 그래서 1년의 봉 수를 정할 수 없어 연 변동성·샤프·소르티노는 계산하지 않았습니다. 기간을 늘리면 계산합니다.`); }
  const sec = (t[t.length - 1] - t[0]) || 0;
  if (!(sec >= MIN_CAGR_DAYS * DAY)) { cagrOk = false; annNotes.push(`기간이 ${spanText(sec)}뿐이라(${MIN_CAGR_DAYS}일 미만) 연환산 수익률·칼마는 계산하지 않았습니다(짧은 기간의 수익률을 1년으로 늘리면 크게 부풀거나 줄어듭니다).`); }
  const c = cagrOk ? cagr(equity, yrs) : NaN;
  const out = {
    totalReturn: equity[equity.length - 1] / equity[0] - 1, cagr: c, vol: volOk ? annualVol(ret, ppy) : NaN, sharpe: volOk ? sharpe(ret, rf, ppy) : NaN,
    sortino: volOk ? sortino(ret, rf, ppy) : NaN, maxDrawdown: md.mdd, mddPeakIdx: md.peakIdx, mddTroughIdx: md.troughIdx, mddRecoveryIdx: md.recoveryIdx,
    calmar: md.mdd < 0 ? c / Math.abs(md.mdd) : NaN, var95: varHistorical(ret, 0.05), cvar95: cvarHistorical(ret, 0.05),
    skew: skewness(ret), kurt: kurtosis(ret), best: Math.max(...ret), worst: Math.min(...ret),
    winRate: ret.filter((r) => r !== 0).length ? ret.filter((r) => r > 0).length / ret.filter((r) => r !== 0).length : NaN,
    omega: omega(ret), tail: tailRatio(ret), ulcer: ulcerIndex(equity), ppy, ppyKind: py.kind, ppySure: py.sure, years: yrs, n: ret.length, annNotes,
    // 연환산하지 않은 봉 하나 기준 값(같은 기간끼리 줄 세울 때만 씀. 연환산 값이 없을 때 순위용)
    perBar: { sharpe: ret.length >= 2 ? sharpe(ret, 0, 1) : NaN, sortino: ret.length >= 2 ? sortino(ret, 0, 1) : NaN },
  };
  if (bench && bench.length === equity.length) {
    Object.assign(out, betaAlpha(ret, simpleReturns(bench), rf, ppy));
    if (!volOk) { out.alpha = NaN; out.trackingError = NaN; out.infoRatio = NaN; }
  }
  return out;
}

// 켈리 비율: 승률 p, 손익비 b(평균이익/평균손실) 일 때 f = p - (1-p)/b
export function kelly(winRate, payoff) { return payoff > 0 ? winRate - (1 - winRate) / payoff : NaN; }

// 배당을 다시 넣은 종가(수정 종가). 받은 값(adj)을 그대로 쓰되, 배당 기록과 크게 어긋나면 기록으로 다시 만든다: 배당 앞의 값마다 (1 - 배당 ÷ 배당 앞날 종가)를 곱한다.
// 런던·요하네스버그·텔아비브처럼 펜스·센트로 값을 매기는 종목은 출처의 수정 종가에 배당이 100분의 1만 들어 있다(2026-12-10 에 VOD.L·SHEL.L·NPN.JO·LUMI.TA 로 확인).
// 돌려주는 값: { c, rebuilt, paid }. paid: 이 기간에 배당이 실제로 들어갔는가(지수·가상자산·배당이 없던 종목은 종가와 똑같은 수정 종가가 온다). 수정 종가를 받지 못했으면 null
export function dividendCloses({ t, c, adj, dividends, adjRebuilt }) {
  if (!Array.isArray(adj) || adj.length !== c.length) return null;
  if (adjRebuilt) return { c: adj, rebuilt: true, paid: true };   // 봉을 받을 때 이미 다시 만든 것(api.js 의 getBars)
  const cut = new Map(); let all = 1;
  for (const d of dividends || []) { const i = t.findIndex((x) => x >= d.t), r = i > 0 ? d.amount / c[i - 1] : NaN; if (r > 0 && r < 1) { cut.set(i, (cut.get(i) || 1) * (1 - r)); all *= 1 - r; } }
  if (all === 1 || Math.log(adj[0] / c[0]) <= 0.2 * Math.log(all)) return { c: adj, rebuilt: false, paid: adj.some((v, i) => Math.abs(v / c[i] - 1) > 1e-6) };
  const own = new Array(c.length); let f = 1; for (let i = c.length - 1; i >= 0; i--) { own[i] = c[i] * f; f *= cut.get(i) || 1; }
  return { c: own, rebuilt: true, paid: true };
}

// 고른 기간(years 해)이 시작된 뒤에야 시세가 시작되는가. 그렇다면 기간을 늘려도 봉이 늘지 않는다. years 가 없으면 이미 전체 기간이라 늘릴 것이 없다
export const startsLate = (t, years = null) => !years || t[0] > t[t.length - 1] - years * 365.25 * DAY + 10 * DAY;

// 여러 종목의 종가를 같은 날짜끼리 맞춘다. series: [{ t:[], c:[] , gmtoffset }] → { keys, cols }
export function alignByDate(series) {
  const keyOf = (t, off) => { const d = new Date((t + (off || 0)) * 1000); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
  const maps = series.map((s) => { const m = new Map(); s.t.forEach((t, i) => m.set(keyOf(t, s.gmtoffset), s.c[i])); return m; });
  let keys = [...maps[0].keys()];
  for (let k = 1; k < maps.length; k++) keys = keys.filter((d) => maps[k].has(d));
  keys.sort((a, b) => a - b);
  return { keys, cols: maps.map((m) => keys.map((d) => m.get(d))) };
}
