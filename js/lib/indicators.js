// 기술 지표 계산 모음.
// - 입력: 숫자 배열(시가 o, 고가 h, 저가 l, 종가 c, 거래량 v). 출력: 같은 길이의 배열.
// - 아직 계산할 수 없는 앞부분은 NaN 으로 둔다.
// - 초기값·평활 방식은 TA-Lib(기술 지표 표준 구현)의 기본 동작을 따랐다.
//   tests/ 폴더의 검산이 TA-Lib 공식 회귀 테스트 값과 견준다.

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const nans = (n) => new Array(n).fill(NaN);
const firstValid = (a) => { for (let i = 0; i < a.length; i++) if (isNum(a[i])) return i; return a.length; };

// ---------------------------------------------------------------- 이동평균
export function sma(src, n) {
  const len = src.length, out = nans(len), s = firstValid(src);
  let sum = 0;
  for (let i = s; i < len; i++) {
    sum += src[i];
    if (i >= s + n) sum -= src[i - n];
    if (i >= s + n - 1) out[i] = sum / n;
  }
  return out;
}

// 지수이동평균. 첫 값은 처음 n개의 단순평균(TA-Lib 기본), 그 뒤 k = 2/(n+1).
export function ema(src, n, k = 2 / (n + 1)) {
  const len = src.length, out = nans(len), s = firstValid(src);
  if (len - s < n) return out;
  let prev = 0;
  for (let i = s; i < s + n; i++) prev += src[i];
  prev /= n;
  out[s + n - 1] = prev;
  for (let i = s + n; i < len; i++) { prev = (src[i] - prev) * k + prev; out[i] = prev; }
  return out;
}

// 와일더 평활(RMA): k = 1/n. RSI·ATR·ADX 가 쓰는 방식.
export const rma = (src, n) => ema(src, n, 1 / n);

export function wma(src, n) {
  const len = src.length, out = nans(len), s = firstValid(src), den = (n * (n + 1)) / 2;
  for (let i = s + n - 1; i < len; i++) {
    let acc = 0;
    for (let j = 0; j < n; j++) acc += src[i - j] * (n - j);
    out[i] = acc / den;
  }
  return out;
}

export function dema(src, n) {
  const e1 = ema(src, n), e2 = ema(e1, n);
  return e1.map((v, i) => 2 * v - e2[i]);
}

export function tema(src, n) {
  const e1 = ema(src, n), e2 = ema(e1, n), e3 = ema(e2, n);
  return e1.map((v, i) => 3 * v - 3 * e2[i] + e3[i]);
}

// 삼각 이동평균(TA-Lib 정의): 단순평균을 두 번 건다.
export function trima(src, n) {
  if (n % 2 === 1) { const h = (n + 1) / 2; return sma(sma(src, h), h); }
  return sma(sma(src, n / 2), n / 2 + 1);
}

// 헐 이동평균: WMA(2*WMA(n/2) - WMA(n), sqrt(n))
export function hma(src, n) {
  const half = wma(src, Math.max(1, Math.floor(n / 2))), full = wma(src, n);
  return wma(half.map((v, i) => 2 * v - full[i]), Math.max(1, Math.round(Math.sqrt(n))));
}

// 거래량 가중 이동평균
export function vwma(src, vol, n) {
  const len = src.length, out = nans(len);
  let pv = 0, vv = 0;
  for (let i = 0; i < len; i++) {
    pv += src[i] * vol[i]; vv += vol[i];
    if (i >= n) { pv -= src[i - n] * vol[i - n]; vv -= vol[i - n]; }
    if (i >= n - 1) out[i] = vv > 0 ? pv / vv : NaN;
  }
  return out;
}

// 카우프만 적응 이동평균(KAMA). 첫 값은 n번째 봉, 직전 종가에서 출발(TA-Lib).
export function kama(src, n = 30, fast = 2, slow = 30) {
  const len = src.length, out = nans(len);
  if (len <= n) return out;
  const cMax = 2 / (slow + 1), cDiff = 2 / (fast + 1) - cMax;
  let sumRoc = 0;
  for (let i = 1; i <= n; i++) sumRoc += Math.abs(src[i] - src[i - 1]);
  let prev = src[n - 1];
  for (let i = n; i < len; i++) {
    if (i > n) sumRoc += Math.abs(src[i] - src[i - 1]) - Math.abs(src[i - n] - src[i - n - 1]);
    const change = Math.abs(src[i] - src[i - n]);
    let er = sumRoc <= change || sumRoc === 0 ? 1 : change / sumRoc;
    const sc = (er * cDiff + cMax) ** 2;
    prev = (src[i] - prev) * sc + prev;
    out[i] = prev;
  }
  return out;
}

export const MA_TYPES = { sma, ema, wma, dema, tema, trima, hma, rma, kama };
export function movingAverage(type, src, n) { return (MA_TYPES[type] || sma)(src, n); }

// ---------------------------------------------------------------- 구간 최고·최저, 분산
export function highest(src, n) {
  const len = src.length, out = nans(len);
  for (let i = n - 1; i < len; i++) {
    let m = -Infinity;
    for (let j = i - n + 1; j <= i; j++) if (src[j] > m) m = src[j];
    out[i] = m;
  }
  return out;
}

export function lowest(src, n) {
  const len = src.length, out = nans(len);
  for (let i = n - 1; i < len; i++) {
    let m = Infinity;
    for (let j = i - n + 1; j <= i; j++) if (src[j] < m) m = src[j];
    out[i] = m;
  }
  return out;
}

// 모집단 분산(N으로 나눔). 볼린저 밴드가 쓰는 정의.
export function variance(src, n) {
  const len = src.length, out = nans(len), s = firstValid(src);
  let s1 = 0, s2 = 0;
  for (let i = s; i < len; i++) {
    s1 += src[i]; s2 += src[i] * src[i];
    if (i >= s + n) { s1 -= src[i - n]; s2 -= src[i - n] * src[i - n]; }
    if (i >= s + n - 1) { const m = s1 / n; out[i] = Math.max(0, s2 / n - m * m); }
  }
  return out;
}
export const stddev = (src, n, mult = 1) => variance(src, n).map((v) => Math.sqrt(v) * mult);

// ---------------------------------------------------------------- 모멘텀 계열
// RSI(와일더). 첫 평균은 처음 n개 변화의 단순평균, 이후 (이전*(n-1)+이번)/n.
export function rsi(src, n = 14) {
  const len = src.length, out = nans(len), s = firstValid(src);
  if (len - s <= n) return out;
  let g = 0, l = 0;
  for (let i = s + 1; i <= s + n; i++) { const d = src[i] - src[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  out[s + n] = g + l === 0 ? 0 : (100 * g) / (g + l);
  for (let i = s + n + 1; i < len; i++) {
    const d = src[i] - src[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
    l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = g + l === 0 ? 0 : (100 * g) / (g + l);
  }
  return out;
}

// 샹드 모멘텀 오실레이터(TA-Lib 방식: RSI와 같은 평활)
export function cmo(src, n = 14) {
  const len = src.length, out = nans(len);
  if (len <= n) return out;
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = src[i] - src[i - 1]; if (d > 0) g += d; else l -= d; }
  g /= n; l /= n;
  out[n] = g + l === 0 ? 0 : (100 * (g - l)) / (g + l);
  for (let i = n + 1; i < len; i++) {
    const d = src[i] - src[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
    l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = g + l === 0 ? 0 : (100 * (g - l)) / (g + l);
  }
  return out;
}

// MACD. 빠른 EMA의 첫 값을 느린 EMA가 시작하는 봉에 맞춘다(TA-Lib 방식).
export function macd(src, fast = 12, slow = 26, signal = 9) {
  if (slow < fast) [fast, slow] = [slow, fast];
  const len = src.length, s = firstValid(src);
  const line = nans(len);
  if (len - s >= slow) {
    const kf = 2 / (fast + 1), ks = 2 / (slow + 1), start = s + slow - 1;
    let es = 0, ef = 0;
    for (let i = s; i <= start; i++) es += src[i];
    es /= slow;
    for (let i = start - fast + 1; i <= start; i++) ef += src[i];
    ef /= fast;
    line[start] = ef - es;
    for (let i = start + 1; i < len; i++) {
      ef = (src[i] - ef) * kf + ef; es = (src[i] - es) * ks + es;
      line[i] = ef - es;
    }
  }
  const sig = ema(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

// 가격 오실레이터(APO: 차이, PPO: 비율 %)
// 빠른 기간이 느린 기간보다 길게 들어오면 둘을 바꿔 계산한다(널리 쓰는 계산 방식과 같게).
export function apo(src, fast = 12, slow = 26, type = 'ema') {
  if (slow < fast) [fast, slow] = [slow, fast];
  const f = movingAverage(type, src, fast), s = movingAverage(type, src, slow);
  return f.map((v, i) => v - s[i]);
}
export function ppo(src, fast = 12, slow = 26, type = 'ema') {
  if (slow < fast) [fast, slow] = [slow, fast];
  const f = movingAverage(type, src, fast), s = movingAverage(type, src, slow);
  return f.map((v, i) => (s[i] === 0 ? 0 : ((v - s[i]) / s[i]) * 100));
}

export function momentum(src, n = 10) { return src.map((v, i) => (i >= n ? v - src[i - n] : NaN)); }
export function roc(src, n = 10) { return src.map((v, i) => (i >= n && src[i - n] !== 0 ? (v / src[i - n] - 1) * 100 : NaN)); }

// 스토캐스틱. fastK = 100*(종가-최저)/(최고-최저), slowK = SMA(fastK), slowD = SMA(slowK)
export function stochastic(h, l, c, kPeriod = 14, kSmooth = 3, dPeriod = 3) {
  const hh = highest(h, kPeriod), ll = lowest(l, kPeriod);
  const fastK = c.map((v, i) => (isNum(hh[i]) ? (hh[i] - ll[i] === 0 ? 0 : (100 * (v - ll[i])) / (hh[i] - ll[i])) : NaN));
  const k = kSmooth > 1 ? sma(fastK, kSmooth) : fastK;
  return { fastK, k, d: sma(k, dPeriod) };
}

// 스토캐스틱 RSI: RSI 값에 스토캐스틱을 건다.
export function stochRsi(src, rsiPeriod = 14, stochPeriod = 14, kSmooth = 3, dSmooth = 3) {
  const r = rsi(src, rsiPeriod), len = src.length, fastK = nans(len), s = firstValid(r);
  for (let i = s + stochPeriod - 1; i < len; i++) {
    let hi = -Infinity, lo = Infinity;
    for (let j = i - stochPeriod + 1; j <= i; j++) { if (r[j] > hi) hi = r[j]; if (r[j] < lo) lo = r[j]; }
    fastK[i] = hi - lo === 0 ? 0 : (100 * (r[i] - lo)) / (hi - lo);
  }
  const k = kSmooth > 1 ? sma(fastK, kSmooth) : fastK;
  return { fastK, k, d: sma(k, dSmooth) };
}

export function williamsR(h, l, c, n = 14) {
  const hh = highest(h, n), ll = lowest(l, n);
  return c.map((v, i) => (isNum(hh[i]) ? (hh[i] - ll[i] === 0 ? 0 : (-100 * (hh[i] - v)) / (hh[i] - ll[i])) : NaN));
}

export function cci(h, l, c, n = 20) {
  const len = c.length, out = nans(len), tp = c.map((v, i) => (h[i] + l[i] + v) / 3);
  for (let i = n - 1; i < len; i++) {
    let mean = 0;
    for (let j = i - n + 1; j <= i; j++) mean += tp[j];
    mean /= n;
    let md = 0;
    for (let j = i - n + 1; j <= i; j++) md += Math.abs(tp[j] - mean);
    md /= n;
    out[i] = md === 0 ? 0 : (tp[i] - mean) / (0.015 * md);
  }
  return out;
}

// TRIX: 세 번 EMA 한 값의 1봉 변화율(%)
export function trix(src, n = 15) {
  const e3 = ema(ema(ema(src, n), n), n);
  return e3.map((v, i) => (i > 0 && isNum(e3[i - 1]) && e3[i - 1] !== 0 ? ((v - e3[i - 1]) / e3[i - 1]) * 100 : NaN));
}

// 얼티밋 오실레이터(7, 14, 28)
export function ultimateOscillator(h, l, c, p1 = 7, p2 = 14, p3 = 28) {
  const len = c.length, out = nans(len), bp = nans(len), tr = nans(len);
  for (let i = 1; i < len; i++) {
    const lo = Math.min(l[i], c[i - 1]), hi = Math.max(h[i], c[i - 1]);
    bp[i] = c[i] - lo; tr[i] = hi - lo;
  }
  const avg = (i, p) => { let a = 0, b = 0; for (let j = i - p + 1; j <= i; j++) { a += bp[j]; b += tr[j]; } return b === 0 ? 0 : a / b; };
  for (let i = Math.max(p1, p2, p3); i < len; i++) out[i] = (100 * (4 * avg(i, p1) + 2 * avg(i, p2) + avg(i, p3))) / 7;
  return out;
}

// 어썸 오실레이터: 중간값의 SMA(5) - SMA(34)
export function awesomeOscillator(h, l, fast = 5, slow = 34) {
  const med = h.map((v, i) => (v + l[i]) / 2), f = sma(med, fast), s = sma(med, slow);
  return f.map((v, i) => v - s[i]);
}

// ---------------------------------------------------------------- 변동성 계열
export function trueRange(h, l, c) {
  const out = nans(c.length);
  for (let i = 1; i < c.length; i++) out[i] = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
  return out;
}
export const atr = (h, l, c, n = 14) => rma(trueRange(h, l, c), n);
export const natr = (h, l, c, n = 14) => atr(h, l, c, n).map((v, i) => (v / c[i]) * 100);

export function bollinger(src, n = 20, mult = 2) {
  const mid = sma(src, n), sd = stddev(src, n);
  const upper = mid.map((m, i) => m + mult * sd[i]), lower = mid.map((m, i) => m - mult * sd[i]);
  return {
    mid, upper, lower,
    percentB: src.map((v, i) => (upper[i] - lower[i] === 0 ? NaN : (v - lower[i]) / (upper[i] - lower[i]))),
    bandwidth: mid.map((m, i) => (m === 0 ? NaN : ((upper[i] - lower[i]) / m) * 100)),
  };
}

export function keltner(h, l, c, n = 20, atrPeriod = 10, mult = 2) {
  const mid = ema(c, n), a = atr(h, l, c, atrPeriod);
  return { mid, upper: mid.map((m, i) => m + mult * a[i]), lower: mid.map((m, i) => m - mult * a[i]) };
}

export function donchian(h, l, n = 20) {
  const upper = highest(h, n), lower = lowest(l, n);
  return { upper, lower, mid: upper.map((u, i) => (u + lower[i]) / 2) };
}

export function envelope(src, n = 20, pct = 5) {
  const mid = sma(src, n);
  return { mid, upper: mid.map((m) => m * (1 + pct / 100)), lower: mid.map((m) => m * (1 - pct / 100)) };
}

// 역사적 변동성: 로그수익률의 표본 표준편차 x sqrt(연간 봉 수) x 100
export function historicalVolatility(src, n = 20, periodsPerYear = 252) {
  const len = src.length, out = nans(len), r = nans(len);
  for (let i = 1; i < len; i++) r[i] = Math.log(src[i] / src[i - 1]);
  for (let i = n; i < len; i++) {
    let m = 0;
    for (let j = i - n + 1; j <= i; j++) m += r[j];
    m /= n;
    let s2 = 0;
    for (let j = i - n + 1; j <= i; j++) s2 += (r[j] - m) ** 2;
    out[i] = Math.sqrt(s2 / (n - 1)) * Math.sqrt(periodsPerYear) * 100;
  }
  return out;
}

export function zscore(src, n = 20) {
  const m = sma(src, n), sd = stddev(src, n);
  return src.map((v, i) => (sd[i] > 0 ? (v - m[i]) / sd[i] : NaN));
}

// 이격도: 종가 / 이동평균 x 100
export function disparity(src, n = 20) { const m = sma(src, n); return src.map((v, i) => (v / m[i]) * 100); }

// ---------------------------------------------------------------- 추세 계열
// DMI/ADX (TA-Lib 방식: 처음 n-1개 합으로 시작, 이후 와일더 평활)
export function dmi(h, l, c, n = 14) {
  const len = c.length, plusDI = nans(len), minusDI = nans(len), dx = nans(len), adx = nans(len);
  if (len <= n) return { plusDI, minusDI, dx, adx };
  let pDM = 0, mDM = 0, tr = 0;
  const step = (i) => {
    const dp = h[i] - h[i - 1], dm = l[i - 1] - l[i];
    const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    return [dp > 0 && dp > dm ? dp : 0, dm > 0 && dp < dm ? dm : 0, t];
  };
  for (let i = 1; i < n; i++) { const [p, m, t] = step(i); pDM += p; mDM += m; tr += t; }
  let sumDX = 0, cnt = 0, prevAdx = NaN;
  for (let i = n; i < len; i++) {
    const [p, m, t] = step(i);
    pDM = pDM - pDM / n + p; mDM = mDM - mDM / n + m; tr = tr - tr / n + t;
    if (tr !== 0) {
      const pdi = (100 * pDM) / tr, mdi = (100 * mDM) / tr;
      plusDI[i] = pdi; minusDI[i] = mdi;
      dx[i] = pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
    } else { plusDI[i] = plusDI[i - 1]; minusDI[i] = minusDI[i - 1]; dx[i] = dx[i - 1]; }
    const d = isNum(dx[i]) ? dx[i] : 0;
    if (cnt < n) { sumDX += d; cnt++; if (cnt === n) { prevAdx = sumDX / n; adx[i] = prevAdx; } }
    else { prevAdx = (prevAdx * (n - 1) + d) / n; adx[i] = prevAdx; }
  }
  return { plusDI, minusDI, dx, adx };
}

// 파라볼릭 SAR (TA-Lib 방식의 시작 규칙)
export function parabolicSar(h, l, accel = 0.02, max = 0.2) {
  const len = h.length, out = nans(len);
  if (len < 2) return out;
  const dp = h[1] - h[0], dm = l[0] - l[1];
  let isLong = !(dm > 0 && dp < dm);
  let af = accel, ep, sar;
  let newHigh = h[0], newLow = l[0];
  if (isLong) { ep = h[1]; sar = newLow; } else { ep = l[1]; sar = newHigh; }
  newLow = l[1]; newHigh = h[1];
  for (let i = 1; i < len; i++) {
    const prevLow = newLow, prevHigh = newHigh;
    newLow = l[i]; newHigh = h[i];
    if (isLong) {
      if (newLow <= sar) {
        isLong = false; sar = ep;
        if (sar < prevHigh) sar = prevHigh;
        if (sar < newHigh) sar = newHigh;
        out[i] = sar;
        af = accel; ep = newLow;
        sar += af * (ep - sar);
        if (sar < prevHigh) sar = prevHigh;
        if (sar < newHigh) sar = newHigh;
      } else {
        out[i] = sar;
        if (newHigh > ep) { ep = newHigh; af = Math.min(max, af + accel); }
        sar += af * (ep - sar);
        if (sar > prevLow) sar = prevLow;
        if (sar > newLow) sar = newLow;
      }
    } else if (newHigh >= sar) {
      isLong = true; sar = ep;
      if (sar > prevLow) sar = prevLow;
      if (sar > newLow) sar = newLow;
      out[i] = sar;
      af = accel; ep = newHigh;
      sar += af * (ep - sar);
      if (sar > prevLow) sar = prevLow;
      if (sar > newLow) sar = newLow;
    } else {
      out[i] = sar;
      if (newLow < ep) { ep = newLow; af = Math.min(max, af + accel); }
      sar += af * (ep - sar);
      if (sar < prevHigh) sar = prevHigh;
      if (sar < newHigh) sar = newHigh;
    }
  }
  return out;
}

// 슈퍼트렌드. dir: 1 = 상승 추세(선이 가격 아래), -1 = 하락 추세
export function supertrend(h, l, c, n = 10, mult = 3) {
  const len = c.length, a = atr(h, l, c, n), line = nans(len), dir = nans(len);
  let fu = NaN, fl = NaN, d = 1;
  for (let i = 0; i < len; i++) {
    if (!isNum(a[i])) continue;
    const mid = (h[i] + l[i]) / 2, bu = mid + mult * a[i], bl = mid - mult * a[i];
    if (!isNum(fu)) { fu = bu; fl = bl; d = c[i] >= mid ? 1 : -1; }
    else {
      fu = bu < fu || c[i - 1] > fu ? bu : fu;
      fl = bl > fl || c[i - 1] < fl ? bl : fl;
      if (d === 1 && c[i] < fl) d = -1; else if (d === -1 && c[i] > fu) d = 1;
    }
    dir[i] = d; line[i] = d === 1 ? fl : fu;
  }
  return { line, dir };
}

// 아룬: 최근 n봉(+오늘) 안에서 최고가·최저가가 나온 뒤 지난 봉 수
export function aroon(h, l, n = 25) {
  const len = h.length, up = nans(len), down = nans(len);
  for (let i = n; i < len; i++) {
    let hi = i - n, lo = i - n;
    for (let j = i - n; j <= i; j++) { if (h[j] >= h[hi]) hi = j; if (l[j] <= l[lo]) lo = j; }
    up[i] = (100 * (n - (i - hi))) / n; down[i] = (100 * (n - (i - lo))) / n;
  }
  return { up, down, osc: up.map((v, i) => v - down[i]) };
}

// 일목균형표. 선행스팬은 shift 봉만큼 앞으로 밀어 배열 길이가 len + shift 가 된다.
export function ichimoku(h, l, c, conv = 9, base = 26, spanB = 52, shift = 26) {
  const len = c.length;
  const mid = (n) => { const hh = highest(h, n), ll = lowest(l, n); return hh.map((v, i) => (v + ll[i]) / 2); };
  const tenkan = mid(conv), kijun = mid(base), sb = mid(spanB);
  const senkouA = nans(len + shift), senkouB = nans(len + shift), chikou = nans(len);
  for (let i = 0; i < len; i++) {
    senkouA[i + shift] = (tenkan[i] + kijun[i]) / 2;
    senkouB[i + shift] = sb[i];
    if (i - shift >= 0) chikou[i - shift] = c[i];
  }
  return { tenkan, kijun, senkouA, senkouB, chikou };
}

// 선형회귀: 최근 n개에 최소제곱 직선을 그었을 때의 끝점 값·기울기·절편
export function linearRegression(src, n = 14) {
  const len = src.length, value = nans(len), slope = nans(len), intercept = nans(len);
  const sx = (n * (n - 1)) / 2, sxx = ((n - 1) * n * (2 * n - 1)) / 6, den = n * sxx - sx * sx;
  for (let i = n - 1; i < len; i++) {
    let sy = 0, sxy = 0;
    for (let j = 0; j < n; j++) { const y = src[i - n + 1 + j]; sy += y; sxy += j * y; }
    const m = (n * sxy - sx * sy) / den, b = (sy - m * sx) / n;
    slope[i] = m; intercept[i] = b; value[i] = b + m * (n - 1);
  }
  return { value, slope, intercept };
}

// ---------------------------------------------------------------- 거래량 계열
// 거래량을 주지 않는 자산(환율·금리 지수 등)은 거래량이 모두 0으로 온다. 그때 0으로 된 선을 그리면 '과매도'나 '자금 유출'로 읽히므로
// 이 묶음의 지표는 값을 비운다(NaN).
const hasVolume = (v) => v.some((x) => x > 0);
export function obv(c, v) {
  const out = nans(c.length);
  if (!c.length || !hasVolume(v)) return out;
  out[0] = v[0];
  for (let i = 1; i < c.length; i++) out[i] = out[i - 1] + (c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0);
  return out;
}

export function mfi(h, l, c, v, n = 14) {
  const len = c.length, out = nans(len), tp = c.map((x, i) => (h[i] + l[i] + x) / 3);
  const pos = new Array(len).fill(0), neg = new Array(len).fill(0);
  for (let i = 1; i < len; i++) { if (tp[i] > tp[i - 1]) pos[i] = tp[i] * v[i]; else if (tp[i] < tp[i - 1]) neg[i] = tp[i] * v[i]; }
  let ps = 0, ns = 0, nv = 0;   // nv: 창 안에서 거래가 있었던 봉 수. 하나도 없으면 값을 비운다
  for (let i = 1; i < len; i++) {
    ps += pos[i]; ns += neg[i]; if (v[i] > 0) nv++;
    if (i > n) { ps -= pos[i - n]; ns -= neg[i - n]; if (v[i - n] > 0) nv--; }
    if (i >= n && nv > 0) out[i] = ps + ns < 1 ? 0 : (100 * ps) / (ps + ns);
  }
  return out;
}

// 누적/분배선(A/D)과 차이킨 오실레이터, 차이킨 자금 흐름(CMF)
export function adLine(h, l, c, v) {
  const out = nans(c.length);
  if (!hasVolume(v)) return out;
  let acc = 0;
  for (let i = 0; i < c.length; i++) { const r = h[i] - l[i]; if (r > 0) acc += (((c[i] - l[i]) - (h[i] - c[i])) / r) * v[i]; out[i] = acc; }
  return out;
}
export function chaikinOscillator(h, l, c, v, fast = 3, slow = 10) {
  const ad = adLine(h, l, c, v), len = c.length, out = nans(len), kf = 2 / (fast + 1), ks = 2 / (slow + 1);
  let f = ad[0], s = ad[0];
  for (let i = 1; i < len; i++) { f = (ad[i] - f) * kf + f; s = (ad[i] - s) * ks + s; if (i >= Math.max(fast, slow) - 1) out[i] = f - s; }
  return out;
}
export function cmf(h, l, c, v, n = 20) {
  const len = c.length, out = nans(len), mfv = c.map((x, i) => (h[i] - l[i] > 0 ? (((x - l[i]) - (h[i] - x)) / (h[i] - l[i])) * v[i] : 0));
  let a = 0, b = 0, nv = 0;
  for (let i = 0; i < len; i++) { a += mfv[i]; b += v[i]; if (v[i] > 0) nv++; if (i >= n) { a -= mfv[i - n]; b -= v[i - n]; if (v[i - n] > 0) nv--; } if (i >= n - 1 && nv > 0) out[i] = a / b; }
  return out;
}

// VWAP. sessionIds 가 있으면 값이 바뀔 때마다(=새 거래일) 다시 누적한다.
export function vwap(h, l, c, v, sessionIds = null) {
  const out = nans(c.length);
  let pv = 0, vv = 0;
  for (let i = 0; i < c.length; i++) {
    if (sessionIds && i > 0 && sessionIds[i] !== sessionIds[i - 1]) { pv = 0; vv = 0; }
    pv += ((h[i] + l[i] + c[i]) / 3) * v[i]; vv += v[i];
    out[i] = vv > 0 ? pv / vv : NaN;
  }
  return out;
}

export function forceIndex(c, v, n = 13) { return !hasVolume(v) ? nans(c.length) : ema(c.map((x, i) => (i > 0 ? (x - c[i - 1]) * v[i] : NaN)), n); }
export function elderRay(h, l, c, n = 13) { const e = ema(c, n); return { bull: h.map((x, i) => x - e[i]), bear: l.map((x, i) => x - e[i]) }; }
export function pvt(c, v) {
  const out = nans(c.length);
  if (!hasVolume(v)) return out;
  let acc = 0;
  for (let i = 0; i < c.length; i++) { if (i > 0 && c[i - 1] !== 0) acc += (v[i] * (c[i] - c[i - 1])) / c[i - 1]; out[i] = acc; }
  return out;
}

// 매물대(가격대별 거래량). 봉의 거래량을 그 봉의 저가~고가 구간에 고르게 나눈다. 칸마다 겹친 길이에 비례해 받는다(끝만 걸친 칸은 조금만).
export function volumeProfile(h, l, c, v, from, to, buckets = 24) {
  let lo = Infinity, hi = -Infinity;
  for (let i = from; i <= to; i++) { if (l[i] < lo) lo = l[i]; if (h[i] > hi) hi = h[i]; }
  if (!(hi > lo)) return { lo, hi, step: 0, vol: [], poc: NaN };
  const step = (hi - lo) / buckets, vol = new Array(buckets).fill(0);
  for (let i = from; i <= to; i++) {
    const a = Math.min(buckets - 1, Math.floor((l[i] - lo) / step)), b = Math.min(buckets - 1, Math.floor((h[i] - lo) / step));
    if (!(h[i] > l[i])) { vol[a] += v[i]; continue; }   // 값 하나에서만 거래된 봉
    for (let k = a; k <= b; k++) vol[k] += (v[i] * Math.max(0, Math.min(h[i], lo + step * (k + 1)) - Math.max(l[i], lo + step * k))) / (h[i] - l[i]);
  }
  let best = 0;
  for (let k = 1; k < buckets; k++) if (vol[k] > vol[best]) best = k;
  if (!(vol[best] > 0)) return { lo, hi, step: 0, vol: [], poc: NaN };   // 거래량이 없으면 '가장 많이 거래된 가격'도 없다
  return { lo, hi, step, vol, poc: lo + (best + 0.5) * step };
}

// ---------------------------------------------------------------- 그 밖
export function heikinAshi(o, h, l, c) {
  const len = c.length, O = nans(len), H = nans(len), L = nans(len), C = nans(len);
  for (let i = 0; i < len; i++) {
    C[i] = (o[i] + h[i] + l[i] + c[i]) / 4;
    O[i] = i === 0 ? (o[0] + c[0]) / 2 : (O[i - 1] + C[i - 1]) / 2;
    H[i] = Math.max(h[i], O[i], C[i]); L[i] = Math.min(l[i], O[i], C[i]);
  }
  return { o: O, h: H, l: L, c: C };
}

// 피벗 포인트: 직전 기간의 고가·저가·종가로 계산
export function pivotPoints(H, L, C, kind = 'classic') {
  const P = (H + L + C) / 3, R = H - L;
  if (kind === 'fibonacci') return { P, R1: P + 0.382 * R, R2: P + 0.618 * R, R3: P + R, S1: P - 0.382 * R, S2: P - 0.618 * R, S3: P - R };
  if (kind === 'camarilla') return { P, R1: C + (R * 1.1) / 12, R2: C + (R * 1.1) / 6, R3: C + (R * 1.1) / 4, S1: C - (R * 1.1) / 12, S2: C - (R * 1.1) / 6, S3: C - (R * 1.1) / 4 };
  return { P, R1: 2 * P - L, R2: P + R, R3: H + 2 * (P - L), S1: 2 * P - H, S2: P - R, S3: L - 2 * (H - P) };
}

export const crossUp = (a, b, i) => i > 0 && isNum(a[i]) && isNum(b[i]) && isNum(a[i - 1]) && isNum(b[i - 1]) && a[i - 1] <= b[i - 1] && a[i] > b[i];
export const crossDown = (a, b, i) => i > 0 && isNum(a[i]) && isNum(b[i]) && isNum(a[i - 1]) && isNum(b[i - 1]) && a[i - 1] >= b[i - 1] && a[i] < b[i];
export const constant = (len, value) => new Array(len).fill(value);
export const lastValid = (a) => { for (let i = a.length - 1; i >= 0; i--) if (isNum(a[i])) return a[i]; return NaN; };

// ================================================================ 2차로 더한 지표
// 정의의 출처를 함수마다 한 줄로 적었다. TA-Lib 회귀 기준값이 있는 것은 tests/talib.mjs 가,
// 없는 것은 tests/indicators2.mjs 의 손계산 예제가 검사한다.

// ---------------------------------------------------------------- TA-Lib 기준값이 있는 것
// 방향 이동 +DM·-DM 의 와일더 누적(J. Welles Wilder, New Concepts in Technical Trading Systems, 1978).
// 첫 값(n-1번째 봉)은 처음 n-1개의 합, 그 뒤는 이전 - 이전/n + 이번. n 이 1 이하면 봉마다의 값 그대로.
export function directionalMovement(h, l, n = 14) {
  const len = h.length, plusDM = nans(len), minusDM = nans(len);
  const raw = (i) => { const up = h[i] - h[i - 1], dn = l[i - 1] - l[i]; return [up > 0 && up > dn ? up : 0, dn > 0 && dn > up ? dn : 0]; };
  if (n <= 1) { for (let i = 1; i < len; i++) [plusDM[i], minusDM[i]] = raw(i); return { plusDM, minusDM }; }
  if (len < n) return { plusDM, minusDM };
  let p = 0, m = 0;
  for (let i = 1; i < n; i++) { const [a, b] = raw(i); p += a; m += b; }
  plusDM[n - 1] = p; minusDM[n - 1] = m;
  for (let i = n; i < len; i++) { const [a, b] = raw(i); p = p - p / n + a; m = m - m / n + b; plusDM[i] = p; minusDM[i] = m; }
  return { plusDM, minusDM };
}

// ADXR(같은 책): 지금 ADX 와 n-1봉 전 ADX 의 평균
export function adxr(h, l, c, n = 14) {
  const a = dmi(h, l, c, n).adx;
  return a.map((v, i) => (i >= n - 1 && isNum(a[i - (n - 1)]) ? (v + a[i - (n - 1)]) / 2 : NaN));
}

// 힘의 균형 BOP(Igor Livshin, "Balance of Power", TASC 2001): (종가 - 시가) / (고가 - 저가). 범위가 0이면 0.
export function bop(o, h, l, c) { return c.map((v, i) => { const r = h[i] - l[i]; return r > 0 ? (v - o[i]) / r : r <= 0 ? 0 : NaN; }); }

// 두 계열의 피어슨 상관계수(최근 n개). 어느 한쪽이 전혀 움직이지 않았으면 0.
export function correl(a, b, n = 30) {
  const len = Math.min(a.length, b.length), out = nans(len);
  for (let i = n - 1; i < len; i++) {
    let ma = 0, mb = 0;
    for (let j = i - n + 1; j <= i; j++) { ma += a[j]; mb += b[j]; }
    ma /= n; mb /= n;
    let sab = 0, saa = 0, sbb = 0;
    for (let j = i - n + 1; j <= i; j++) { const x = a[j] - ma, y = b[j] - mb; sab += x * y; saa += x * x; sbb += y * y; }
    out[i] = !isNum(sab + saa + sbb) ? NaN : saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
  }
  return out;
}

// 베타: y 의 봉마다 수익률을 x 의 수익률에 견준 회귀 기울기 = 공분산(x, y) / 분산(x). 최근 n개 수익률(TA-Lib 의 BETA 와 같은 꼴).
export function beta(x, y, n = 5) {
  const len = Math.min(x.length, y.length), out = nans(len), rx = nans(len), ry = nans(len);
  for (let i = 1; i < len; i++) { rx[i] = x[i - 1] !== 0 ? (x[i] - x[i - 1]) / x[i - 1] : 0; ry[i] = y[i - 1] !== 0 ? (y[i] - y[i - 1]) / y[i - 1] : 0; }
  for (let i = n; i < len; i++) {
    let mx = 0, my = 0;
    for (let j = i - n + 1; j <= i; j++) { mx += rx[j]; my += ry[j]; }
    mx /= n; my /= n;
    let sxy = 0, sxx = 0;
    for (let j = i - n + 1; j <= i; j++) { sxy += (rx[j] - mx) * (ry[j] - my); sxx += (rx[j] - mx) ** 2; }
    out[i] = !isNum(sxy + sxx) ? NaN : sxx > 0 ? sxy / sxx : 0;
  }
  return out;
}

// 변화율의 다른 표기: ROCP = (지금 - n봉 전) / n봉 전, ROCR = 지금 / n봉 전
export function rocp(src, n = 10) { return src.map((v, i) => (i >= n ? (src[i - n] !== 0 ? (v - src[i - n]) / src[i - n] : 0) : NaN)); }
export function rocr(src, n = 10) { return src.map((v, i) => (i >= n ? (src[i - n] !== 0 ? v / src[i - n] : 0) : NaN)); }

// 이동평균 종류를 고르는 MACD(TA-Lib 의 MACDEXT 와 같은 규칙): 빠른 쪽과 느린 쪽 가운데 늦게 시작하는 쪽에 시작 봉을 맞춘다.
const MA_LOOKBACK = { sma: (n) => n - 1, ema: (n) => n - 1, wma: (n) => n - 1, rma: (n) => n - 1, trima: (n) => n - 1, dema: (n) => 2 * (n - 1), tema: (n) => 3 * (n - 1) };
export function macdExt(src, fast = 12, slow = 26, signal = 9, fastType = 'ema', slowType = 'ema', signalType = 'ema') {
  const ok = (t) => (Object.prototype.hasOwnProperty.call(MA_LOOKBACK, t) ? t : 'ema');
  fastType = ok(fastType); slowType = ok(slowType); signalType = ok(signalType);
  if (slow < fast) { [fast, slow] = [slow, fast]; [fastType, slowType] = [slowType, fastType]; }
  const s0 = firstValid(src), lbF = MA_LOOKBACK[fastType](fast), lbS = MA_LOOKBACK[slowType](slow), start = Math.max(lbF, lbS);
  const from = (type, n, lb) => movingAverage(type, src.map((v, i) => (i < s0 + start - lb ? NaN : v)), n);
  const f = from(fastType, fast, lbF), s = from(slowType, slow, lbS), line = f.map((v, i) => v - s[i]), sig = movingAverage(signalType, line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

// 계수를 0.15·0.075 로 고정한 MACD(12·26봉의 옛 근삿값. TA-Lib 의 MACDFIX)
export function macdFix(src, signal = 9) {
  const len = src.length, s = firstValid(src), line = nans(len), start = s + 25;
  if (len - s >= 26) {
    let es = 0, ef = 0;
    for (let i = s; i <= start; i++) es += src[i];
    es /= 26;
    for (let i = start - 11; i <= start; i++) ef += src[i];
    ef /= 12;
    line[start] = ef - es;
    for (let i = start + 1; i < len; i++) { ef = (src[i] - ef) * 0.15 + ef; es = (src[i] - es) * 0.075 + es; line[i] = ef - es; }
  }
  const sig = ema(line, signal);
  return { macd: line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

// ---------------------------------------------------------------- 이동평균 더
// T3(Tim Tillson, "Smoothing Techniques for More Accurate Signals", TASC 1998): EMA 를 여섯 번 건 뒤 부피 계수 v 로 섞는다.
export function t3(src, n = 5, v = 0.7) {
  const es = []; let e = src;
  for (let k = 0; k < 6; k++) { e = ema(e, n); es.push(e); }
  const c1 = -v * v * v, c2 = 3 * v * v + 3 * v * v * v, c3 = -6 * v * v - 3 * v - 3 * v * v * v, c4 = 1 + 3 * v + v * v * v + 3 * v * v;
  return es[5].map((x, i) => c1 * x + c2 * es[4][i] + c3 * es[3][i] + c4 * es[2][i]);
}

// 지연을 줄인 지수이동평균 ZLEMA(John Ehlers·Ric Way, "Zero Lag (Well, Almost)", TASC 2010): 2 x 값 - (n-1)/2봉 전 값에 EMA 를 건다.
export function zlema(src, n = 20) {
  const lag = Math.floor((n - 1) / 2);
  return ema(src.map((v, i) => (i >= lag ? 2 * v - src[i - lag] : NaN)), n);
}

// ALMA(Arnaud Legoux·Dimitrios Kouzis-Loukas, 2009): 종 모양(가우스) 가중치. offset 은 종의 중심(0 = 가장 옛 봉, 1 = 지금 봉), sigma 는 종의 폭.
export function alma(src, n = 9, offset = 0.85, sigma = 6) {
  const len = src.length, out = nans(len), m = offset * (n - 1), s = n / sigma, w = [];
  let ws = 0;
  for (let j = 0; j < n; j++) { w[j] = Math.exp(-((j - m) ** 2) / (2 * s * s)); ws += w[j]; }
  for (let i = n - 1; i < len; i++) { let acc = 0; for (let j = 0; j < n; j++) acc += w[j] * src[i - n + 1 + j]; out[i] = acc / ws; }
  return out;
}

// 맥긴리 다이내믹(John R. McGinley, Journal of Technical Analysis, 1997): 이전 + (값 - 이전) / (k·n·(값/이전)^4). 첫 값은 첫 가격.
export function mcginley(src, n = 14, k = 0.6) {
  const len = src.length, out = nans(len), s = firstValid(src);
  if (s >= len) return out;
  let md = src[s]; out[s] = md;
  for (let i = s + 1; i < len; i++) { const d = k * n * (src[i] / md) ** 4; if (d > 0 && isNum(d)) md += (src[i] - md) / d; out[i] = md; }
  return out;
}

// VIDYA(Tushar Chande, "Adapting Moving Averages to Market Volatility", TASC 1992): EMA 의 계수에 |CMO|/100 을 곱한다.
// CMO 는 m봉 동안의 오름폭 합과 내림폭 합으로 낸다(|오름 - 내림| / (오름 + 내림)). 첫 값은 CMO 가 처음 나오는 봉의 가격.
export function vidya(src, n = 14, m = 9) {
  const len = src.length, out = nans(len), a = 2 / (n + 1);
  if (len <= m) return out;
  let prev = src[m]; out[m] = prev;
  for (let i = m + 1; i < len; i++) {
    let up = 0, dn = 0;
    for (let j = i - m + 1; j <= i; j++) { const d = src[j] - src[j - 1]; if (d > 0) up += d; else dn -= d; }
    const k = up + dn > 0 ? Math.abs(up - dn) / (up + dn) : 0;
    prev = a * k * src[i] + (1 - a * k) * prev; out[i] = prev;
  }
  return out;
}

// ---------------------------------------------------------------- 채널·기준선 더
// 샹들리에 청산선(Chuck LeBeau. Alexander Elder, "Come Into My Trading Room", 2002 에 소개): n봉 최고가 - k x ATR, n봉 최저가 + k x ATR
export function chandelier(h, l, c, n = 22, mult = 3) {
  const a = atr(h, l, c, n), hh = highest(h, n), ll = lowest(l, n);
  return { long: hh.map((v, i) => v - mult * a[i]), short: ll.map((v, i) => v + mult * a[i]) };
}

// 기준 봉부터 누적한 VWAP(앵커 VWAP). start 앞은 비운다.
export function anchoredVwap(h, l, c, v, start = 0) {
  const out = nans(c.length);
  let pv = 0, vv = 0;
  for (let i = Math.max(0, start); i < c.length; i++) { pv += ((h[i] + l[i] + c[i]) / 3) * v[i]; vv += v[i]; out[i] = vv > 0 ? pv / vv : NaN; }
  return out;
}

// VWAP 과 거래량 가중 표준편차 띠: 분산 = 합(거래량 x 대표가^2) / 합(거래량) - VWAP^2. sessionIds 가 바뀌면 다시 누적한다.
export function vwapBands(h, l, c, v, mult = 2, sessionIds = null) {
  const len = c.length, mid = nans(len), upper = nans(len), lower = nans(len);
  let pv = 0, vv = 0, p2v = 0;
  for (let i = 0; i < len; i++) {
    if (sessionIds && i > 0 && sessionIds[i] !== sessionIds[i - 1]) { pv = 0; vv = 0; p2v = 0; }
    const tp = (h[i] + l[i] + c[i]) / 3;
    pv += tp * v[i]; vv += v[i]; p2v += tp * tp * v[i];
    if (vv > 0) { const m = pv / vv, sd = Math.sqrt(Math.max(0, p2v / vv - m * m)); mid[i] = m; upper[i] = m + mult * sd; lower[i] = m - mult * sd; }
  }
  return { mid, upper, lower };
}

// 윌리엄스 프랙털(Bill Williams, "Trading Chaos", 1995): 양옆 k봉보다 높은 고가·낮은 저가. 값은 그 봉에 놓이지만 k봉 뒤에야 확정된다.
export function fractals(h, l, k = 2) {
  const len = h.length, up = nans(len), down = nans(len);
  for (let i = k; i < len - k; i++) {
    let isUp = true, isDn = true;
    for (let j = i - k; j <= i + k; j++) { if (j === i) continue; if (!(h[j] < h[i])) isUp = false; if (!(l[j] > l[i])) isDn = false; }
    if (isUp) up[i] = h[i];
    if (isDn) down[i] = l[i];
  }
  return { up, down };
}

// 윌리엄스 앨리게이터(같은 책): 중간값의 와일더 평균 13·8·5 를 8·5·3봉 앞으로 민다. 돌려주는 배열은 민 만큼 길다.
export function alligator(h, l, jawN = 13, teethN = 8, lipsN = 5, jawShift = 8, teethShift = 5, lipsShift = 3) {
  const len = h.length, med = h.map((v, i) => (v + l[i]) / 2), ext = len + Math.max(jawShift, teethShift, lipsShift);
  const shift = (a, k) => { const out = nans(ext); for (let i = 0; i < len; i++) out[i + k] = a[i]; return out; };
  return { jaw: shift(rma(med, jawN), jawShift), teeth: shift(rma(med, teethN), teethShift), lips: shift(rma(med, lipsN), lipsShift) };
}

// 기간 피벗: keys[i] 는 그 봉이 속한 기간(날·달·해)의 번호. 바로 앞 기간의 고가·저가·종가로 이번 기간 내내 쓸 피벗을 낸다.
// known: 기간 번호 → { H, L, C }. 봉이 기간을 걸쳐(해가 바뀌는 주의 주봉) 봉을 모아서는 정확한 값이 안 나올 때, 따로 구한 값을 먼저 쓴다.
export function periodPivots(h, l, c, keys, kind = 'classic', known = null) {
  const len = c.length, names = ['P', 'R1', 'R2', 'R3', 'S1', 'S2', 'S3'], out = Object.fromEntries(names.map((k) => [k, nans(len)]));
  let prev = null, cur = null, lv = null;
  for (let i = 0; i < len; i++) {
    if (i === 0 || keys[i] !== keys[i - 1]) { prev = (known && known.get(keys[i] - 1)) || cur; cur = { H: h[i], L: l[i], C: c[i] }; lv = prev ? pivotPoints(prev.H, prev.L, prev.C, kind) : null; }
    else { if (h[i] > cur.H) cur.H = h[i]; if (l[i] < cur.L) cur.L = l[i]; cur.C = c[i]; }
    if (lv) for (const k of names) out[k][i] = lv[k];
  }
  return out;
}

// ---------------------------------------------------------------- 추세·순환 더
// 보텍스(Etienne Botes·Douglas Siepman, "The Vortex Indicator", TASC 2010): VI+ = 합|고가 - 전 저가| / 합 TR, VI- = 합|저가 - 전 고가| / 합 TR
export function vortex(h, l, c, n = 14) {
  const len = c.length, plus = nans(len), minus = nans(len), tr = trueRange(h, l, c);
  for (let i = n; i < len; i++) {
    let vp = 0, vm = 0, t = 0;
    for (let j = i - n + 1; j <= i; j++) { vp += Math.abs(h[j] - l[j - 1]); vm += Math.abs(l[j] - h[j - 1]); t += tr[j]; }
    if (t > 0) { plus[i] = vp / t; minus[i] = vm / t; }
  }
  return { plus, minus };
}

// 매스 인덱스(Donald Dorsey, "The Mass Index", TASC 1992): (고가-저가)의 EMA 를 그 EMA 의 EMA 로 나눈 값을 sumN 봉 더한다.
export function massIndex(h, l, emaN = 9, sumN = 25) {
  const r = h.map((v, i) => v - l[i]), e1 = ema(r, emaN), e2 = ema(e1, emaN), ratio = e1.map((v, i) => (e2[i] > 0 ? v / e2[i] : isNum(e2[i]) ? 1 : NaN));
  return sma(ratio, sumN).map((v) => v * sumN);
}

// 초피니스 지수(E. W. Dreiss): 100 x log10(합 TR / (n봉 최고가 - 최저가)) / log10(n). 높으면 옆걸음, 낮으면 한쪽으로 뻗는 흐름.
export function choppiness(h, l, c, n = 14) {
  const len = c.length, out = nans(len), tr = trueRange(h, l, c), hh = highest(h, n), ll = lowest(l, n), ln = Math.log10(n);
  for (let i = n; i < len; i++) {
    let t = 0;
    for (let j = i - n + 1; j <= i; j++) t += tr[j];
    const span = hh[i] - ll[i];
    if (span > 0 && t > 0 && ln > 0) out[i] = (100 * Math.log10(t / span)) / ln;
  }
  return out;
}

// KST(Martin Pring, "Summed Rate of Change (KST)", 1992): 네 가지 변화율을 평균 낸 뒤 1·2·3·4 로 가중해 더한다.
export function kst(src, rocs = [10, 15, 20, 30], smooths = [10, 10, 10, 15], signal = 9) {
  const parts = rocs.map((r, k) => sma(roc(src, r), smooths[k]));
  const line = src.map((_, i) => parts.reduce((acc, p, k) => acc + (k + 1) * p[i], 0));
  return { kst: line, signal: sma(line, signal) };
}

// 코폭 곡선(Edwin Coppock, Barron's 1962): (긴 변화율 + 짧은 변화율)의 가중이동평균
export function coppock(src, longN = 14, shortN = 11, wmaN = 10) { const a = roc(src, longN), b = roc(src, shortN); return wma(a.map((v, i) => v + b[i]), wmaN); }

// 추세 제거 가격 오실레이터 DPO: (n/2 + 1)봉 전 값 - n봉 단순평균. 지금 봉 자리에 그리는 꼴이라 뒤의 봉을 쓰지 않는다.
export function dpo(src, n = 20) { const m = sma(src, n), k = Math.floor(n / 2) + 1; return src.map((_, i) => (i >= k ? src[i - k] - m[i] : NaN)); }

// 큐스틱(Tushar Chande): (종가 - 시가)의 n봉 평균
export function qstick(o, c, n = 14) { return sma(c.map((v, i) => v - o[i]), n); }

// 효율 비율(Perry Kaufman, "Smarter Trading", 1995): |n봉 사이 변화| / 봉마다 변화 크기의 합. 곧게 가면 1, 제자리걸음이면 0.
export function efficiencyRatio(src, n = 10) {
  const len = src.length, out = nans(len);
  for (let i = n; i < len; i++) {
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += Math.abs(src[j] - src[j - 1]);
    out[i] = s > 0 ? Math.abs(src[i] - src[i - n]) / s : isNum(s) ? 0 : NaN;
  }
  return out;
}

// RCI(순위 상관 지수. 날짜 순위와 가격 순위 사이의 스피어먼 순위 상관에 100을 곱한 것으로 일본에서 널리 쓴다).
// 최근일수록 값이 높으면 +100, 낮으면 -100. 같은 값은 순위를 평균하고 순위끼리의 피어슨 상관으로 낸다
// (같은 값이 없으면 1 - 6·합(d^2) / (n(n^2-1)) 과 같다). 값이 모두 같으면 0.
export function rci(src, n = 9) {
  const len = src.length, out = nans(len), mean = (n + 1) / 2, w = new Array(n);
  let sxx = 0;
  for (let j = 0; j < n; j++) sxx += (j + 1 - mean) ** 2;            // 날짜 순위(지금 봉이 1)의 제곱합
  for (let i = n - 1; i < len; i++) {
    let bad = false;
    for (let j = 0; j < n; j++) { const v = src[i - j]; if (!isNum(v)) { bad = true; break; } w[j] = v; }
    if (bad) continue;
    let sxy = 0, syy = 0;
    for (let j = 0; j < n; j++) {
      // 가격 순위(가장 높은 값이 1): 나보다 큰 값의 수 + 1. 같은 값끼리는 순위를 평균한다(봉마다 정렬하지 않고 센다).
      const v = w[j];
      let greater = 0, same = 0;
      for (let k = 0; k < n; k++) { if (w[k] > v) greater++; else if (w[k] === v) same++; }
      const pr = greater + (same - 1) / 2 + 1 - mean;
      sxy += (j + 1 - mean) * pr; syy += pr * pr;
    }
    out[i] = sxx > 0 && syy > 0 ? (100 * sxy) / Math.sqrt(sxx * syy) : 0;
  }
  return out;
}

// 스퀴즈 모멘텀(John Carter 의 TTM 스퀴즈를 LazyBear 가 공개 스크립트로 옮긴 꼴). 볼린저 밴드가 켈트너 채널 안에 들어오면 '조임'(on).
// 막대 값 = 선형회귀 끝값[ 종가 - ((n봉 최고가 + 최저가)/2 + n봉 평균)/2 ]. 켈트너 폭은 실제 범위(TR)의 단순평균 x kcMult.
export function squeezeMomentum(h, l, c, n = 20, bbMult = 2, kcMult = 1.5) {
  const mid = sma(c, n), sd = stddev(c, n), rng = sma(trueRange(h, l, c), n), hh = highest(h, n), ll = lowest(l, n);
  const on = c.map((_, i) => (isNum(rng[i]) && isNum(sd[i]) ? bbMult * sd[i] < kcMult * rng[i] : null));
  return { mom: linearRegression(c.map((v, i) => v - ((hh[i] + ll[i]) / 2 + mid[i]) / 2), n).value, on };
}

// ---------------------------------------------------------------- 모멘텀 더
// TSI(William Blau, "True Strength Index", TASC 1991): 100 x 두 번 EMA 한 변화 / 두 번 EMA 한 변화 크기
export function tsi(src, longN = 25, shortN = 13, signal = 13) {
  const d = src.map((v, i) => (i > 0 ? v - src[i - 1] : NaN)), a = ema(ema(d, longN), shortN), b = ema(ema(d.map((x) => Math.abs(x)), longN), shortN);
  const line = a.map((v, i) => (b[i] > 0 ? (100 * v) / b[i] : isNum(b[i]) ? 0 : NaN));
  return { tsi: line, signal: ema(line, signal) };
}

// 피셔 변환(John Ehlers, "Using the Fisher Transform", TASC 2002): 중간값이 n봉 범위의 어디쯤인지를 -1~1 로 눌러 담은 뒤
// 0.5·ln((1+v)/(1-v)) 로 편다. 글에 실린 식대로 0.99 를 넘으면 0.999 로, -0.99 아래면 -0.999 로 바꿔 넣는다. trigger 는 한 봉 전 값.
export function fisher(h, l, n = 10) {
  const len = h.length, fish = nans(len), trigger = nans(len), med = h.map((v, i) => (v + l[i]) / 2), hh = highest(med, n), ll = lowest(med, n);
  let v = 0, f = 0;
  for (let i = n - 1; i < len; i++) {
    const span = hh[i] - ll[i];
    if (!isNum(span) || !isNum(med[i])) continue;
    v = 0.66 * (span > 0 ? (med[i] - ll[i]) / span - 0.5 : 0) + 0.67 * v;
    if (v > 0.99) v = 0.999; else if (v < -0.99) v = -0.999;
    if (i > n - 1) trigger[i] = f;
    f = 0.5 * Math.log((1 + v) / (1 - v)) + 0.5 * f;
    fish[i] = f;
  }
  return { fisher: fish, trigger };
}

// 연속 오름·내림 봉 수: 오르면 +1씩, 내리면 -1씩, 같으면 0
export function streak(src) {
  const out = nans(src.length);
  let s = 0;
  for (let i = 0; i < src.length; i++) { if (i === 0) s = 0; else if (src[i] > src[i - 1]) s = s > 0 ? s + 1 : 1; else if (src[i] < src[i - 1]) s = s < 0 ? s - 1 : -1; else s = 0; out[i] = s; }
  return out;
}
// 백분위: 바로 앞 n개 가운데 지금 값보다 작은 것의 비율(%)
export function percentRank(src, n = 100) {
  const len = src.length, out = nans(len);
  for (let i = n; i < len; i++) {
    if (!isNum(src[i])) continue;
    let less = 0, ok = true;
    for (let j = i - n; j < i; j++) { if (!isNum(src[j])) { ok = false; break; } if (src[j] < src[i]) less++; }
    if (ok) out[i] = (100 * less) / n;
  }
  return out;
}
// 코너스 RSI(Larry Connors, "An Introduction to ConnorsRSI", 2012): [RSI(3) + 연속 봉 수의 RSI(2) + 한 봉 변화율의 백분위(100)] / 3
export function connorsRsi(src, rsiN = 3, streakN = 2, rankN = 100) {
  const a = rsi(src, rsiN), b = rsi(streak(src), streakN), r = percentRank(roc(src, 1), rankN);
  return a.map((v, i) => (v + b[i] + r[i]) / 3);
}

// 상대 활력 지수 RVI(John Ehlers, "Relative Vigor Index", TASC 2002): (종가-시가)와 (고가-저가)를 1·2·2·1 로 다듬어 n봉 합의 비율을 본다.
export function rvi(o, h, l, c, n = 10) {
  const len = c.length, line = nans(len), signal = nans(len), num = nans(len), den = nans(len);
  const co = c.map((v, i) => v - o[i]), hl = h.map((v, i) => v - l[i]);
  for (let i = 3; i < len; i++) { num[i] = (co[i] + 2 * co[i - 1] + 2 * co[i - 2] + co[i - 3]) / 6; den[i] = (hl[i] + 2 * hl[i - 1] + 2 * hl[i - 2] + hl[i - 3]) / 6; }
  for (let i = n + 2; i < len; i++) {
    let a = 0, b = 0;
    for (let j = i - n + 1; j <= i; j++) { a += num[j]; b += den[j]; }
    line[i] = b > 0 ? a / b : isNum(b) ? 0 : NaN;
  }
  for (let i = n + 5; i < len; i++) signal[i] = (line[i] + 2 * line[i - 1] + 2 * line[i - 2] + line[i - 3]) / 6;
  return { rvi: line, signal };
}

// KDJ(스토캐스틱을 1/3 씩 지수 평활한 꼴. 동아시아 차트에서 널리 쓴다): K = 앞 K + (RSV - 앞 K)/kN, D = 앞 D + (K - 앞 D)/dN, J = 3K - 2D. 시작값 50.
export function kdj(h, l, c, n = 9, kN = 3, dN = 3) {
  const len = c.length, K = nans(len), D = nans(len), J = nans(len), hh = highest(h, n), ll = lowest(l, n);
  let k = 50, d = 50;
  for (let i = n - 1; i < len; i++) {
    const span = hh[i] - ll[i], rsv = span > 0 ? (100 * (c[i] - ll[i])) / span : 50;
    if (!isNum(rsv)) continue;
    k += (rsv - k) / kN; d += (k - d) / dN;
    K[i] = k; D[i] = d; J[i] = 3 * k - 2 * d;
  }
  return { k: K, d: D, j: J };
}

// 심리도(투자심리선): 최근 n봉 가운데 종가가 오른 봉의 비율(%). 75 위는 과열, 25 아래는 침체로 읽는다.
export function psychological(src, n = 12) {
  const len = src.length, out = nans(len);
  let up = 0;
  for (let i = 1; i < len; i++) { if (src[i] > src[i - 1]) up++; if (i > n && src[i - n] > src[i - n - 1]) up--; if (i >= n) out[i] = (100 * up) / n; }
  return out;
}

// 장중 모멘텀 지수 IMI(Tushar Chande, "The New Technical Trader", 1994): 양봉 몸통 합 / (양봉 몸통 합 + 음봉 몸통 합) x 100
export function imi(o, c, n = 14) {
  const len = c.length, out = nans(len);
  for (let i = n - 1; i < len; i++) {
    let g = 0, ls = 0;
    for (let j = i - n + 1; j <= i; j++) { const d = c[j] - o[j]; if (d > 0) g += d; else ls -= d; }
    out[i] = g + ls > 0 ? (100 * g) / (g + ls) : isNum(g + ls) ? 50 : NaN;
  }
  return out;
}

// 가속 오실레이터(Bill Williams, "New Trading Dimensions", 1998): 어썸 오실레이터 - 그 5봉 평균
export function acceleratorOscillator(h, l, fast = 5, slow = 34, n = 5) { const ao = awesomeOscillator(h, l, fast, slow), m = sma(ao, n); return ao.map((v, i) => v - m[i]); }

// 스토캐스틱 모멘텀 지수 SMI(William Blau, "Stochastic Momentum", TASC 1993): 종가가 n봉 범위 한가운데에서 떨어진 거리를
// 두 번 EMA 해 범위 절반(도 두 번 EMA)으로 나눈다. -100~100.
export function smi(h, l, c, n = 10, s1 = 3, s2 = 3, signal = 3) {
  const hh = highest(h, n), ll = lowest(l, n);
  const a = ema(ema(c.map((v, i) => v - (hh[i] + ll[i]) / 2), s1), s2), b = ema(ema(hh.map((v, i) => v - ll[i]), s1), s2);
  const line = a.map((v, i) => (b[i] > 0 ? (100 * v) / (0.5 * b[i]) : isNum(b[i]) ? 0 : NaN));
  return { smi: line, signal: ema(line, signal) };
}

// ---------------------------------------------------------------- 변동성 더
// 차이킨 변동성(Marc Chaikin): (고가-저가)의 EMA 가 m봉 전보다 몇 % 달라졌나
export function chaikinVolatility(h, l, n = 10, m = 10) {
  const e = ema(h.map((v, i) => v - l[i]), n);
  return e.map((v, i) => (i >= m && e[i - m] > 0 ? (100 * (v - e[i - m])) / e[i - m] : NaN));
}

// 얼서 지수(Peter Martin, 1987): n봉 최고 종가에서 내려온 비율(%)의 제곱평균제곱근. 내리는 쪽 흔들림만 잰다.
export function ulcerIndex(src, n = 14) {
  const mx = highest(src, n), dd = src.map((v, i) => (mx[i] > 0 ? (100 * (v - mx[i])) / mx[i] : NaN));
  return sma(dd.map((x) => x * x), n).map((x) => Math.sqrt(x));
}

// 고가·저가로 재는 변동성(연 %). 파킨슨(Michael Parkinson, 1980): ln(고/저)^2 의 평균 / (4 ln2).
// 가먼-클라스(Mark Garman·Michael Klass, 1980): 0.5·ln(고/저)^2 - (2 ln2 - 1)·ln(종/시)^2 의 평균.
export function rangeVolatility(o, h, l, c, n = 20, periodsPerYear = 252) {
  const pk = h.map((v, i) => Math.log(v / l[i]) ** 2 / (4 * Math.LN2));
  const gk = h.map((v, i) => 0.5 * Math.log(v / l[i]) ** 2 - (2 * Math.LN2 - 1) * Math.log(c[i] / o[i]) ** 2);
  const ann = (a) => sma(a, n).map((x) => Math.sqrt(Math.max(0, x) * periodsPerYear) * 100);
  return { parkinson: ann(pk), garmanKlass: ann(gk) };
}

// ---------------------------------------------------------------- 거래량 더
// 거래량 비율 VR(일본에서 온 지표): 100 x (오른 날 거래량 + 보합 날 거래량/2) / (내린 날 거래량 + 보합 날 거래량/2)
export function volumeRatio(c, v, n = 20) {
  const len = c.length, out = nans(len);
  for (let i = n; i < len; i++) {
    let u = 0, d = 0, s = 0;
    for (let j = i - n + 1; j <= i; j++) { if (c[j] > c[j - 1]) u += v[j]; else if (c[j] < c[j - 1]) d += v[j]; else s += v[j]; }
    if (d + s / 2 > 0) out[i] = (100 * (u + s / 2)) / (d + s / 2);
  }
  return out;
}

// 이즈 오브 무브먼트 EMV(Richard Arms): 중간값이 움직인 거리 / ((거래량/scale) / (고가-저가)) 의 n봉 평균
export function easeOfMovement(h, l, v, n = 14, scale = 1e8) {
  if (!hasVolume(v)) return nans(h.length);
  return sma(h.map((x, i) => { if (i === 0) return NaN; const r = x - l[i]; return r > 0 && v[i] > 0 ? ((x + l[i]) / 2 - (h[i - 1] + l[i - 1]) / 2) / (v[i] / scale / r) : 0; }), n);
}

// 음·양의 거래량 지수 NVI·PVI(Paul Dysart. Norman Fosback, "Stock Market Logic", 1976): 거래량이 줄어든(늘어난) 날의 등락률만 곱해 쌓는다. 시작 1000.
export function volumeIndexes(c, v) {
  const len = c.length, nvi = nans(len), pvi = nans(len);
  if (!hasVolume(v)) return { nvi, pvi };
  let a = 1000, b = 1000;
  for (let i = 0; i < len; i++) {
    if (i > 0 && c[i - 1] > 0) { const r = (c[i] - c[i - 1]) / c[i - 1]; if (isNum(r)) { if (v[i] < v[i - 1]) a *= 1 + r; else if (v[i] > v[i - 1]) b *= 1 + r; } }
    nvi[i] = a; pvi[i] = b;
  }
  return { nvi, pvi };
}

// 거래량 오실레이터 PVO: 거래량의 빠른 EMA 가 느린 EMA 보다 몇 % 큰가, 그 시그널과 막대
export function pvo(v, fast = 12, slow = 26, signal = 9) {
  if (slow < fast) [fast, slow] = [slow, fast];
  const f = ema(v, fast), s = ema(v, slow), line = f.map((x, i) => (s[i] > 0 ? (100 * (x - s[i])) / s[i] : NaN)), sig = ema(line, signal);
  return { pvo: line, signal: sig, hist: line.map((x, i) => x - sig[i]) };
}

// 클링거 거래량 오실레이터(Stephen Klinger, "Identifying Trends with Volume Analysis", TASC 1997).
// 방향 T = (고+저+종)이 전 봉보다 크면 +1 아니면 -1, dm = 고가-저가, cm = 방향이 그대로면 앞 cm + dm, 바뀌면 앞 dm + dm.
// 거래량 힘 VF = 거래량 x |2·dm/cm - 1| x T x 100. KVO = EMA(VF, 34) - EMA(VF, 55), 시그널 = EMA(KVO, 13).
export function klinger(h, l, c, v, fast = 34, slow = 55, signal = 13) {
  const len = c.length, vf = nans(len);
  if (!hasVolume(v)) return { kvo: nans(len), signal: nans(len), vf };
  let prevT = 0, cm = 0;
  for (let i = 1; i < len; i++) {
    const t = h[i] + l[i] + c[i] > h[i - 1] + l[i - 1] + c[i - 1] ? 1 : -1, dm = h[i] - l[i];
    cm = t === prevT ? cm + dm : h[i - 1] - l[i - 1] + dm;
    vf[i] = cm > 0 ? v[i] * Math.abs(2 * (dm / cm) - 1) * t * 100 : 0;
    prevT = t;
  }
  const f = ema(vf, fast), s = ema(vf, slow), line = f.map((x, i) => x - s[i]);
  return { kvo: line, signal: ema(line, signal), vf };
}

// 윌리엄스 매집·분산(Larry Williams): 오른 날은 종가 - min(저가, 전 종가), 내린 날은 종가 - max(고가, 전 종가)를 쌓는다.
export function williamsAD(h, l, c) {
  const out = nans(c.length);
  let acc = 0;
  for (let i = 0; i < c.length; i++) {
    if (i > 0) { if (c[i] > c[i - 1]) acc += c[i] - Math.min(l[i], c[i - 1]); else if (c[i] < c[i - 1]) acc += c[i] - Math.max(h[i], c[i - 1]); }
    out[i] = acc;
  }
  return out;
}

// ---------------------------------------------------------------- 그 밖에 더한 것
// 앞쪽이 비어 있는(NaN) 배열에 구간 최고·최저를 걸 때: 창이 다 차기 전에는 비운다.
const rollFrom = (fn, src, n) => { const s = firstValid(src), out = fn(src, n); for (let i = 0; i < Math.min(src.length, s + n - 1); i++) out[i] = NaN; return out; };

// 시계열 예측 TSF(TA-Lib): 선형회귀선을 한 봉 앞으로 뻗은 값 = 끝값 + 기울기
export function tsf(src, n = 14) { const r = linearRegression(src, n); return r.value.map((v, i) => v + r.slope[i]); }
// 중간점 MIDPOINT(TA-Lib): (n봉 최고값 + 최저값) / 2
export function midpoint(src, n = 14) { const a = highest(src, n), b = lowest(src, n); return a.map((v, i) => (v + b[i]) / 2); }

// 지그재그(되돌림 비율 기준. 널리 쓰는 꼴): 마지막 전환점에서 pct% 넘게 되돌리면 그 사이의 가장 높은 고가(가장 낮은 저가)를 새 전환점으로 친다.
// pivots = [{ i, price, kind: 'H'|'L', open? }], line = 전환점 사이를 곧게 이은 값. 마지막 전환점(open)은 뒤 봉에 따라 바뀔 수 있다.
// 한 봉에서 새 고가와 되돌림이 같이 나오면 새 고가(새 저가)를 먼저 친다.
export function zigzag(h, l, pct = 5) {
  const len = h.length, line = nans(len), pivots = [], k = pct / 100;
  if (len < 2 || !(k > 0)) return { pivots, line };
  let dir = 0, hiI = 0, loI = 0;                                       // dir 1: 오르는 구간(고점을 찾는 중), -1: 내리는 구간
  for (let i = 1; i < len; i++) {
    if (dir === 0) {
      if (h[i] > h[hiI]) hiI = i;
      if (l[i] < l[loI]) loI = i;
      if (loI < i && h[i] >= l[loI] * (1 + k)) { pivots.push({ i: loI, price: l[loI], kind: 'L' }); dir = 1; hiI = i; }
      else if (hiI < i && l[i] <= h[hiI] * (1 - k)) { pivots.push({ i: hiI, price: h[hiI], kind: 'H' }); dir = -1; loI = i; }
    } else if (dir === 1) {
      if (h[i] > h[hiI]) hiI = i;
      else if (l[i] <= h[hiI] * (1 - k)) { pivots.push({ i: hiI, price: h[hiI], kind: 'H' }); dir = -1; loI = i; }
    } else if (l[i] < l[loI]) loI = i;
    else if (h[i] >= l[loI] * (1 + k)) { pivots.push({ i: loI, price: l[loI], kind: 'L' }); dir = 1; hiI = i; }
  }
  if (dir === 1) pivots.push({ i: hiI, price: h[hiI], kind: 'H', open: true });
  else if (dir === -1) pivots.push({ i: loI, price: l[loI], kind: 'L', open: true });
  for (let q = 0; q + 1 < pivots.length; q++) {
    const a = pivots[q], b = pivots[q + 1];
    for (let i = a.i; i <= b.i; i++) line[i] = b.i > a.i ? a.price + ((b.price - a.price) * (i - a.i)) / (b.i - a.i) : b.price;
  }
  return { pivots, line };
}

// 상대 변동성 지수(Donald Dorsey, "The Relative Volatility Index", TASC 1993): RSI 와 같은 꼴이되 오름·내림 폭 대신
// 종가의 sdN 봉 표준편차를 오른 날과 내린 날로 갈라 와일더 평균한다. 100 x 오른 날 쪽 / (오른 날 쪽 + 내린 날 쪽).
export function relativeVolatility(src, sdN = 10, n = 14) {
  const sd = stddev(src, sdN);
  const up = src.map((v, i) => (i > 0 && isNum(sd[i]) ? (v > src[i - 1] ? sd[i] : 0) : NaN)), dn = src.map((v, i) => (i > 0 && isNum(sd[i]) ? (v < src[i - 1] ? sd[i] : 0) : NaN));
  const u = rma(up, n), d = rma(dn, n);
  return u.map((x, i) => (x + d[i] > 0 ? (100 * x) / (x + d[i]) : isNum(x + d[i]) ? 50 : NaN));
}

// 샹드 크롤 스톱(Tushar Chande·Stanley Kroll, "The New Technical Trader", 1994): 먼저 p봉 최고가 - x·ATR(p), p봉 최저가 + x·ATR(p) 를 내고
// 그것의 q봉 최고(매도 쪽 스톱)·최저(매수 쪽 스톱)를 쓴다.
export function chandeKrollStop(h, l, c, p = 10, x = 1, q = 9) {
  const a = atr(h, l, c, p), hh = highest(h, p), ll = lowest(l, p);
  return { short: rollFrom(highest, hh.map((v, i) => v - x * a[i]), q), long: rollFrom(lowest, ll.map((v, i) => v + x * a[i]), q) };
}

// 윌리엄스 VIX 픽스(Larry Williams, "The VIX Fix", Active Trader 2007): (n봉 최고 종가 - 저가) / n봉 최고 종가 x 100. 급락한 바닥 근처에서 솟는다.
export function vixFix(c, l, n = 22) { const hc = highest(c, n); return hc.map((v, i) => (v > 0 ? (100 * (v - l[i])) / v : NaN)); }
