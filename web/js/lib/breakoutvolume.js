// 입력은 마감된 일봉과 기존 ev:breakout20 발생 위치다. 같은 사건을 재정의하지 않는다.
const positive = (x) => Number.isFinite(x) && x > 0;
const quantile = (a, p) => { const k = (a.length - 1) * p, l = Math.floor(k); return a[l] + (a[Math.ceil(k)] - a[l]) * (k - l); };
function summary(a) {
  a.sort((x, y) => x - y);
  return { n: a.length, median: a.length ? quantile(a, .5) : null, tail: a.length >= 10 ? quantile(a, .1) : null };
}
export function breakoutVolume({ c, v }, events) {
  const cut = Math.floor(c.length * .7);
  function period(start, end) {
    const low = [], high = []; let missing = 0, overlap = 0, immature = 0, next = start;
    for (const i of events) {
      if (i < start || i >= end) continue;
      if (i + 5 >= end) { immature++; continue; }
      const window = v?.slice(Math.max(0, i - 20), i);
      if (!positive(c[i]) || !positive(c[i + 5]) || !positive(v?.[i]) || !window || window.length !== 20 || !window.every(positive)) { missing++; continue; }
      if (i < next) { overlap++; continue; }
      next = i + 5;
      const twice = 2 * (window.reduce((a, b) => a + b, 0) / 20);
      (v[i] >= twice ? high : low).push(c[i + 5] / c[i] - 1);
    }
    return { start, end, low: summary(low), high: summary(high), missing, overlap, immature };
  }
  return { early: period(0, cut), recent: period(cut, c.length) };
}
