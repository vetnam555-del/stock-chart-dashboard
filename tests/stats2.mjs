// 통계표와 예측 범위의 검산: 월별 수익률, 낙폭 표, 칼마, 몬테카를로 띠, t 분포, 부트스트랩, 과거 점검. 실행: jsc -m tests/stats2.mjs
// 기대값은 손으로 셈했거나, 이 파일 안에서 다른 방법으로 다시 계산한 것이다(함수의 결과를 베끼지 않는다).
import * as S from '../web/js/lib/stats.js';
import * as F from '../web/js/lib/forecast.js';
import * as V from '../web/js/views/performance.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const near = (name, a, b, tol = 1e-9) => check(name, Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const T0 = Date.UTC(2025, 11, 1) / 1000, D = 86400;

// ---- 분위수를 따로 셈하는 함수(정렬한 뒤 (n-1)q 자리를 직선으로 잇는다)와 같은 규칙의 난수(mulberry32)
const pct = (a, q) => { const s = a.slice().sort((x, y) => x - y), k = (s.length - 1) * q, i = Math.floor(k); return i + 1 < s.length ? s[i] * (1 - (k - i)) + s[i + 1] * (k - i) : s[i]; };
const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---- 월별 수익률: 달의 수익률 = 그달 마지막 값 ÷ 앞달 마지막 값 − 1
{
  const ds = [[2026, 1], [2026, 2], [2026, 2], [2026, 3], [2027, 1]], m = S.monthlyTable([100, 110, 121, 108.9, 119.79], (i) => ({ y: ds[i][0], m: ds[i][1] })), r = (x) => (x === null ? null : Number(x.toFixed(9)));
  eq('월별 표(없는 달은 빈칸, 연 수익률에도 곱하지 않음)', m.rows.map((x) => [x.year, x.months.slice(0, 3).map(r), r(x.total)]), [[2026, [null, 0.21, -0.1], 0.089], [2027, [0.1, null, null], 0.1]]);
  near('가장 좋은 달', m.bestMonth, 0.21); near('가장 나쁜 달', m.worstMonth, -0.1); near('오른 달 비율', m.positiveMonths, 2 / 3); check('달의 수', m.monthly.length === 3);
}

// ---- 낙폭
{
  const e = [100, 120, 90, 100, 130, 80, 60, 135], m = S.maxDrawdown(e);
  near('최대 낙폭', m.mdd, 60 / 130 - 1); eq('고점·저점·회복 자리', [m.peakIdx, m.troughIdx, m.recoveryIdx], [4, 6, 7]);
  eq('낙폭 표(깊은 순)', S.drawdownTable(e).map((x) => [x.peakIdx, x.troughIdx, x.recoveryIdx, Number(x.depth.toFixed(6))]), [[4, 6, 7, -0.538462], [1, 2, 4, -0.25]]);
  eq('첫 봉부터 빠지고 회복 못 함', S.drawdownTable([100, 90, 95]), [{ peakIdx: 0, troughIdx: 1, recoveryIdx: -1, depth: 90 / 100 - 1 }]);
  eq('몇 개만', S.drawdownTable(e, 1).length, 1); eq('낙폭 줄', S.drawdownSeries([100, 50, 200, 150]), [0, -0.5, 0, -0.25]);
  near('얼서 지수: 낙폭(%)의 제곱평균제곱근', S.ulcerIndex([100, 90, 100, 80]), Math.sqrt((100 + 400) / 4), 1e-9);
}
{ // 366일 동안 10% 낙폭 한 번, 끝에 +10%
  const n = 366, e = Array.from({ length: n }, (_, i) => (i === 50 ? 90 : i === n - 1 ? 110 : 100)), s = S.summarize(e, e.map((_, i) => T0 + i * D)), cg = 1.1 ** (365.25 / 365) - 1;
  near('연환산 수익률', s.cagr, cg, 1e-12); near('칼마 = 연환산 ÷ 최대 낙폭', s.calmar, cg / 0.1, 1e-9); eq('날마다 봉이 있으면 한 해 365봉', s.ppy, 365);
}

// ---- 비율과 꼬리
near('오메가: 오른 폭 0.025 ÷ (0.015)', S.omega([0.03, -0.01, 0.01], 0.005), 0.03 / 0.015); near('오메가(기준 0)', S.omega([0.02, -0.01, 0.01]), 3);
{ const r = [-0.1, -0.06, ...new Array(19).fill(0.01)]; near('VaR', S.varHistorical(r), -0.06); near('CVaR', S.cvarHistorical(r), -0.08); near('분위 보간', S.quantile([4, 1, 3, 2], 0.4), 2.2); }
{ const b = [0.01, -0.01, 0.02, -0.02, 0.01, 0, 0.01, -0.01, 0.02, -0.02], r = b.map((x, i) => x + (i % 2 ? 0 : 0.02)), g = S.betaAlpha(r, b), sd = 0.01 * Math.sqrt(10 / 9);   // 차이는 0.02 와 0 이 번갈아: 평균 0.01
  near('추적 오차', g.trackingError, sd * Math.sqrt(252)); near('정보 비율', g.infoRatio, (0.01 / sd) * Math.sqrt(252)); }
eq('이동 창', S.rolling([1, 2, 3, 4], 2, (a) => a[0] + a[1]), [null, 3, 5, 7]);
for (const [q, z] of [[0.005, -2.5758293035], [0.01, -2.326347874], [0.025, -1.9599639845], [0.05, -1.644853627], [0.5, 0], [0.8, 0.8416212336], [0.99, 2.326347874], [0.999, 3.0902323062]]) near(`정규 역함수 ${q}`, S.normInv(q), z, 1e-7);
{ const v = Array.from({ length: 100 }, (_, i) => i), c = S.bootstrapCI(v), se = Math.sqrt(833.25) / 10; near('부트스트랩 구간 아래', c.lo, 49.5 - 1.96 * se, 0.5); near('부트스트랩 구간 위', c.hi, 49.5 + 1.96 * se, 0.5); }
{ const U = (y, m, d, hh) => Date.UTC(y, m - 1, d, hh) / 1000, r = S.alignByDate([{ t: [U(2025, 12, 31, 15), U(2026, 1, 1, 15), U(2026, 1, 2, 15)], c: [1, 2, 3] }, { t: [U(2025, 12, 31, 0), U(2025, 12, 31, 23), U(2026, 1, 2, 0)], c: [7, 8, 9], gmtoffset: 32400 }]);
  eq('날짜 맞추기(거래소 시차 반영)', [r.keys, r.cols], [[20251231, 20260101, 20260102], [[1, 2, 3], [7, 8, 9]]]); }

// ---- 배당을 넣은 종가: 100원에서 배당 10원을 빼고 시작한 날이면 그 앞의 값에 0.9 를 곱한다
{
  const b = { t: [1, 2, 3, 4], c: [100, 100, 90, 99], dividends: [{ t: 3, amount: 10 }] }, ok = { ...b, adj: [90, 90, 90, 99] }, bad = { ...b, adj: [99.9, 99.9, 90, 99] };
  eq('맞는 수정 종가는 그대로', S.dividendCloses(ok), { c: ok.adj, rebuilt: false, paid: true }); const r = S.dividendCloses(bad); check('배당이 100분의 1만 든 수정 종가는 다시 만듦', r.rebuilt && r.c.every((x, i) => Math.abs(x - ok.adj[i]) < 1e-12), r);
  eq('배당이 없으면 그대로', S.dividendCloses({ ...b, adj: b.c, dividends: [] }), { c: b.c, rebuilt: false, paid: false }); eq('첫 봉의 배당은 셈하지 않음', S.dividendCloses({ ...b, adj: b.c, dividends: [{ t: 1, amount: 5 }] }).rebuilt, false); check('수정 종가가 없으면 없음', S.dividendCloses(b) === null && S.dividendCloses({ ...b, adj: [1] }) === null);
  check('다시 만든 값에도 배당이 들어감', r.paid === true); eq('아주 작은 배당(1,000원에 0.1원)도 배당', S.dividendCloses({ ...b, c: [1000, 1000], t: [1, 2], adj: [999.9, 1000], dividends: [] }).paid, true);
  const end = Date.UTC(2026, 11, 9) / 1000, days = (n) => [end - n * D, end]; eq('늦게 시작한 시세: 5년을 골랐는데 134봉뿐 / 연휴로 며칠 모자람 / 다 있음 / 전체 기간', [S.startsLate(days(196), 5), S.startsLate(days(5 * 365.25 - 9), 5), S.startsLate(days(5 * 365.25), 5), S.startsLate(days(9000))], [true, false, false, true]);
  // 화면의 글: 배당이 없던 자산에 '배당만큼 높다'고 적지 않고, 시세가 더 없는 종목에 기간을 늘리라고 하지 않는다
  const high = (o) => /높게/.test(V.basisText(o)), low = (o) => /낮게/.test(V.basisText(o)), all = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ adj: !!(k & 1), paid: !!(k & 2), benchTotal: !!(k & 4) }));
  eq("'높게'는 배당을 넣었고 실제로 있었고 지수에는 없을 때만", all.filter(high), [{ adj: true, paid: true, benchTotal: false }]); eq("'낮게'는 배당이 있었는데 넣지 않았고 지수에는 있을 때만", all.filter(low), [{ adj: false, paid: true, benchTotal: true }]); check('늘려도 소용없으면 늘리라고 하지 않음', !/늘리면/.test(V.moreText(true, '2026-05-27')) && /2026-05-27/.test(V.moreText(true, '2026-05-27')) && /늘리면/.test(V.moreText(false, '')));
  const two = S.dividendCloses({ t: [1, 2, 3], c: [200, 100, 50], adj: [199.9, 100, 50], dividends: [{ t: 2, amount: 20 }, { t: 3, amount: 10 }] }); check('배당 두 번', [200 * 0.9 * 0.9, 90, 50].every((x, i) => Math.abs(x - two.c[i]) < 1e-12), two);
}

// ---- t 분포
for (const [t, df, p] of [[12.706, 1, 0.05], [4.303, 2, 0.05], [2.776, 4, 0.05], [4.604, 4, 0.01], [2.228, 10, 0.05], [2.042, 30, 0.05]]) near(`t 분포표: t=${t}, 자유도 ${df}`, S.tTail2(t, df), p, 5e-5);
{ // x = √df·tanθ 로 바꾸면 밀도가 cos^(df-1)θ 에 비례한다. 심프슨 적분으로 따로 셈해 견준다
  const tail = (t, df) => { const f = (a, b) => { const n = 4000, w = (b - a) / n; let s = 0; for (let i = 0; i <= n; i++) s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * Math.max(0, Math.cos(a + i * w)) ** (df - 1); return (s * w) / 3; }; return f(Math.atan(t / Math.sqrt(df)), Math.PI / 2) / f(0, Math.PI / 2); };
  let worst = 0; for (const df of [1, 2, 3, 4, 5, 9, 24, 60, 249]) for (const t of [0.1, 0.7, 1.5, 2.07, 3, 6]) worst = Math.max(worst, Math.abs(S.tTail2(t, df) - tail(t, df)));
  check('t 분포의 양측 확률이 적분값과 같음', worst < 1e-9, String(worst));
  near('애플 7월(표본 5개, t 2.07): 정규 0.038 이 아니라 0.107', S.tTail2(2.07, 4), 0.107, 5e-4);
}
check('누적확률의 대칭', Math.abs(S.tCdf(1.3, 7) + S.tCdf(-1.3, 7) - 1) < 1e-14 && S.tCdf(0, 5) === 0.5 && S.tCdf(50, 5) > 0.9999999);
{ const r = S.tTest([1, 2, 3, 4, 5]); near('t 통계량', r.t, 3 / Math.sqrt(0.5), 1e-12); near('p값(자유도 4)', r.p, 0.013236, 2e-6);   // 자유도 4 의 닫힌 식: 1 - sinθ(1 + cos²θ/2), sinθ = t/√(t²+4) → 1 - 0.904534 × 1.090909
  const z = S.tTest([1, -1, 1, -1, 1, -1, 1.5, -0.5]); check('p값은 0~1', z.p > 0.5 && z.p <= 1, String(z.p)); check('표본 셋보다 적거나 다 같은 값이면 비움', Number.isNaN(S.tTest([1, 2]).p) && Number.isNaN(S.tTest([2, 2, 2]).p)); }
{ // 계절성: 다섯 해의 1월만 +2, +4, +6, +8, +10%, 나머지 달은 0%
  const t = [], c = []; let px = 100; for (let y = 2020; y <= 2025; y++) for (let m = 0; m < 12; m++) { if (m === 0 && y > 2020) px *= 1 + 0.02 * (y - 2020); t.push(Date.UTC(y, m, 1) / 1000, Date.UTC(y, m, 28) / 1000); c.push(px, px); }
  const s = F.seasonality(t, c, 0), tt = 0.06 / (Math.sqrt(0.001) / Math.sqrt(5)); eq('1월 표본 수는 해의 수', s.months[0].n, 5); near('1월 평균', s.months[0].mean, 0.06, 1e-12); near('1월 t', s.months[0].t, tt, 1e-9); near('1월 p값은 자유도 4의 t 분포', s.months[0].p, 0.013236, 2e-6);
}

// ---- 몬테카를로: 날마다 같은 수익률이면 손으로 셈한 값 그대로
{
  const d = S.monteCarlo(new Array(30).fill(-0.01), { runs: 200, horizon: 10, points: 5 }), u = S.monteCarlo(new Array(30).fill(0.01), { runs: 200, horizon: 10, points: 5 });
  near('날마다 -1%: 끝값', d.finalP50, 0.99 ** 10 - 1, 1e-12); near('날마다 -1%: 낙폭', d.mddP50, 0.99 ** 10 - 1, 1e-12); eq('손실 확률', [d.probLoss, u.probLoss], [1, 0]); near('날마다 +1%: 낙폭 없음', u.mddP05, 0); eq('단계', u.steps, [0, 2, 4, 6, 8, 10]);
  near('띠의 가운데 단계', u.p95[2], 1.01 ** 4, 1e-12); check('표본이 모자라면 없음', S.monteCarlo(new Array(19).fill(0.01)) === null);
}
{ // 고정한 번호로 경로를 따로 만들어 띠·끝값·낙폭을 견준다(하루씩 뽑기와 5봉 묶음 뽑기)
  const g = mulberry(99), ret = Array.from({ length: 60 }, () => (g() - 0.48) * 0.06);
  for (const block of [1, 5]) {
    const o = { runs: 700, horizon: 23, seed: 42, points: 4, block }, r = S.monteCarlo(ret, o), steps = [0, 6, 12, 17, 23], rnd = mulberry(42), at = steps.map(() => []), dd = [];
    for (let k = 0; k < 700; k++) { let eq1 = 1, top = 1, low = 0, j = 0; at[0].push(1); for (let s = 1; s <= 23; s++) { j = block === 1 || s % block === 1 ? Math.floor(rnd() * 60) : (j + 1) % 60; eq1 *= 1 + ret[j]; top = Math.max(top, eq1); low = Math.min(low, eq1 / top - 1); const q = steps.indexOf(s); if (q > 0) at[q].push(eq1); } dd.push(low); }
    eq(`${block}봉 묶음: 단계`, r.steps, steps);
    let w = 0; steps.forEach((_, k) => [['p05', 0.05], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p95', 0.95]].forEach(([key, q]) => { w = Math.max(w, Math.abs(r[key][k] - pct(at[k], q))); })); check(`${block}봉 묶음: 분위수 띠`, w < 1e-12, String(w));
    near(`${block}봉 묶음: 끝값 5%`, r.finalP05, pct(at[4], 0.05) - 1, 1e-12); near(`${block}봉 묶음: 끝값 95%`, r.finalP95, pct(at[4], 0.95) - 1, 1e-12); near(`${block}봉 묶음: 손실 확률`, r.probLoss, at[4].filter((x) => x < 1).length / 700, 1e-12); near(`${block}봉 묶음: 나쁜 5% 낙폭`, r.mddP05, pct(dd, 0.05), 1e-12);
  }
}

// ---- 통계적 전망 범위: 실제로 쓴 봉 수
const gen = mulberry(5), norm = () => Math.sqrt(-2 * Math.log(1 - gen())) * Math.cos(2 * Math.PI * gen()), walk = (n, s = 0.012) => { const c = [100]; for (let i = 1; i < n; i++) c.push(c[i - 1] * Math.exp(s * norm())); return c; };
{
  const short = walk(200), long = walk(1300);
  // 재추출한 띠의 중앙값에는 쓴 봉들의 평균 수익률이 들어 있다. 그 평균을 따로 계산해 견준다
  { const c = Array.from({ length: 700 }, (_, i) => 100 * Math.exp(0.002 * i + 0.01 * Math.sin(i * 1.7))), r = F.bootstrapCone(c, 60, { runs: 2000 }), mu = Math.log(c[699] / c[195]) / 504;
    near('재추출이 쓴 봉들의 평균 수익률', r.mu, mu, 1e-12); near('중앙값은 그 평균만큼 올라간다', Math.log(r.bands[r.levels.indexOf(0.5)][60] / c[699]) / 60, mu, 3e-4); }
  check('다시 뽑기의 글에 봉 수와 하루 평균이 적힌다', /최근 504봉의 평균\(하루 \+0\.20%\)/.test(V.driftText(Math.log(1.002), 504)) && /하루 -0\.10%/.test(V.driftText(Math.log(0.999), 20)), V.driftText(Math.log(1.002), 504));
  eq('쓴 수익률 개수', [F.gbmCone(short, 5).nUsed, F.gbmCone(long, 5).nUsed, F.bootstrapCone(short, 5, { runs: 50 }).nUsed, F.bootstrapCone(long, 5, { runs: 50 }).nUsed], [199, 252, 199, 504]);
  // 정규 가정(평균 0)의 손 계산: ln(2)/0 으로 번갈아 오르내리는 자료
  const z = [1, 2, 1, 2, 1], c = F.gbmCone(z, 4), sd = Math.log(2) * Math.sqrt(4 / 3); near('95% 선', c.bands[4][4], Math.exp(-0.5 * sd * sd * 4 + sd * 2 * 1.644853627), 1e-6);
}

// ---- 과거 점검
{ // 정규 가정: 시점마다 따로 셈해 센다
  const c = walk(420), H = 10, z = { 0.05: -1.6448536, 0.25: -0.6744898, 0.75: 0.6744898, 0.95: 1.6448536, 0.1: -1.2815516, 0.9: 1.2815516 }, hit = [0, 0, 0]; let n = 0, lo = 0, hi = 0;
  for (let i = 252; i + H < 420; i += 5) { const r = []; for (let k = i - 251; k <= i; k++) r.push(Math.log(c[k] / c[k - 1])); const m = r.reduce((a, b) => a + b) / 252, s = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / 251), y = (Math.log(c[i + H] / c[i]) + 0.5 * s * s * H) / (s * Math.sqrt(H)); n++; [[0.25, 0.75], [0.1, 0.9], [0.05, 0.95]].forEach(([a, b], k) => { if (y >= z[a] && y <= z[b]) hit[k]++; }); if (y < z[0.05]) lo++; if (y > z[0.95]) hi++; }
  const k = F.coneCalibration(c, H); eq('정규 가정 점검', [k.n, k.step, k.rows.map((x) => x.coverage), k.belowP05, k.aboveP95], [n, 5, hit.map((x) => x / n), lo / n, hi / n]); eq('겹치지 않는 구간 수: (32-1)×5÷10+1', [n, k.separate], [32, 16]);
}
{ // 재추출: 시점마다 번호를 달리해 뽑고, 그때까지의 봉이 모자라면 있는 만큼만 쓴다
  const c = walk(130), H = 7, o = { method: 'boot', lookback: 100, minLook: 40, draws: 60, seed: 3, block: 5 }, hit = [0, 0, 0]; let n = 0, lo = 0, hi = 0;
  for (let i = 40; i + H < 130; i += 5) { const r = []; for (let k = Math.max(1, i - 99); k <= i; k++) r.push(Math.log(c[k] / c[k - 1])); const rnd = mulberry(3 + i), s = []; for (let d = 0; d < 60; d++) { const a = Math.floor(rnd() * r.length), b = Math.floor(rnd() * r.length); let x = 0; for (let k = 0; k < 5; k++) x += r[(a + k) % r.length]; for (let k = 0; k < 2; k++) x += r[(b + k) % r.length]; s.push(x); }
    const y = Math.log(c[i + H] / c[i]); n++; [[0.25, 0.75], [0.1, 0.9], [0.05, 0.95]].forEach(([a, b], k) => { if (y >= pct(s, a) && y <= pct(s, b)) hit[k]++; }); if (y < pct(s, 0.05)) lo++; if (y > pct(s, 0.95)) hi++; }
  const k = F.coneCalibration(c, H, o); eq('재추출 점검', [k.n, k.from, k.window, k.draws, k.rows.map((x) => x.coverage), k.belowP05, k.aboveP95], [n, 40, 100, 60, hit.map((x) => x / n), lo / n, hi / n]);
}
{ const c = walk(4000), k = F.coneCalibration(c, 20, { method: 'boot', draws: 300 }); check('긴 자료: 화면과 같은 504봉 창에서 시작하고 시점은 300개쯤', k.from === 504 && k.n > 280 && k.n <= 300 && k.step === Math.ceil((4000 - 504 - 20) / 300), [k.from, k.n, k.step]); check('긴 자료: 서로 독립인 수익률이면 90% 띠가 90% 근처', Math.abs(k.rows[2].coverage - 0.9) < 0.06, String(k.rows[2].coverage)); eq('간격이 범위보다 넓으면 겹치지 않음', F.coneCalibration(c, 5, { method: 'boot', draws: 50 }).separate, F.coneCalibration(c, 5, { method: 'boot', draws: 50 }).n); }

// ---- 단순 예측 모형: 날마다 1%씩 오르는 자료면 답을 손으로 낼 수 있다
{
  near('홀트 1봉 앞', F.holt([1, 2, 4], 0.3, 0.1, 1), 4.33); near('홀트 2봉 앞', F.holt([1, 2, 4], 0.3, 0.1, 2), 5.36);   // 수준 2, 추세 1 → 수준 0.3×4 + 0.7×3 = 3.3, 추세 0.1×1.3 + 0.9×1 = 1.03
  const a = 0.01, c = [100]; for (let i = 0; i < 40; i++) c.push(c[i] * Math.exp(i % 2 ? -a : a));   // 번갈아 오르내림: 이어지는 정도는 -1 이고 -0.95 로 묶는다
  near('AR1 한 봉', F.ar1Forecast(c, 1), 100 * Math.exp(0.95 * a)); near('AR1 두 봉', F.ar1Forecast(c, 2), 100 * Math.exp(0.95 * a - 0.9025 * a)); const v = F.ewmaVolatility(c); near('지수가중 변동성', v[40], a * Math.sqrt(252)); near('두 배로 움직인 날은 6%만큼 섞임', F.ewmaVolatility([...c, c[40] * Math.exp(2 * a)])[41], a * Math.sqrt((0.94 + 0.06 * 4) * 252)); eq('처음 20봉은 비움', [Number.isNaN(v[20]), Number.isNaN(v[21])], [true, false]);
  const g = Array.from({ length: 330 }, (_, i) => 100 * 1.01 ** i), r = Object.fromEntries(F.compareForecasters(g, 5).map((x) => [x.id, x])), u = 1.01 ** 5; let m20 = 0; for (let k = 0; k < 20; k++) m20 += 1.01 ** -k / 20;
  near('그대로 두면 오차 = 5봉 상승률', r.naive.mae, u - 1); near('제곱 평균 오차도 같음', r.naive.rmse, u - 1); eq('시험 횟수', [r.naive.n, r.drift.dirN, r.naive.dirN], [25, 25, 0]); check('꾸준히 오르면 추세 모형의 오차 0', Math.max(r.drift.mae, r.mom.mae, r.ar1.mae) < 1e-9, [r.drift.mae, r.mom.mae, r.ar1.mae]);
  near('평균으로 절반 회귀', r.meanRev.mae, u - (1 + m20) / 2); near('상대 오차', r.meanRev.relMae, (u - (1 + m20) / 2) / (u - 1)); eq('방향 맞힘', [r.drift.dirAcc, r.meanRev.dirAcc], [1, 0]); near('홀트 모형은 최근 120봉으로', r.holt.mae, Math.abs(F.holt(g.slice(205, 325), 0.3, 0.1, 5) - g[329]) / g[324], 1e-6);
}
{ // 앞뒤로 잘린 달은 빼고 온전한 2월(+21%)과 3월(-50%)만. 요일은 봉마다
  const U = (m, d) => Date.UTC(2026, m - 1, d) / 1000, s = F.seasonality([U(1, 30), U(2, 2), U(2, 27), U(3, 2), U(4, 1)], [100, 110, 121, 60.5, 121]), r = (x) => Number(x.toFixed(9));
  eq('월별', s.months.filter((x) => x.n).map((x) => [x.label, x.n, r(x.mean)]), [['2월', 1, 0.21], ['3월', 1, -0.5]]); eq('요일별', s.weekdays.map((x) => [x.label, x.n, r(x.mean)]), [['월', 2, -0.2], ['수', 1, 1], ['금', 1, 0.1]]);
}

// ---- 나눠서 계산하기: 한 번에 한 것과 같고, 떠나면 멈춘다
const run = async () => {
  const ret = S.simpleReturns(walk(400)), o = { runs: 3000, horizon: 120, seed: 8, points: 12 }, seen = [];
  const r = await S.runSliced(S.monteCarloSteps(ret, o), { ms: 0, onProgress: (p) => seen.push(p) });
  eq('나눠서 해도 결과가 같음', r, S.monteCarlo(ret, o)); check('진행 정도가 0~1 로 늘어남', seen.length > 5 && seen.every((x, i) => x > 0 && x <= 1 && (!i || x >= seen[i - 1])), seen.slice(0, 5));
  let left = 3, steps = 0; const g = (function* () { for (;;) { steps++; yield 0; } })(), stopped = await S.runSliced(g, { ms: 0, alive: () => left-- > 0 }); check('화면을 떠나면 그만둠', stopped === undefined && steps === 3, steps);
};
try { await run(); } catch (e) { fail++; fails.push(`예외 ${e && e.message} ${e && e.stack}`); }
fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
if (fail) throw new Error(`실패 ${fail}건`);   // 이 실행기의 quit(1) 은 0 으로 끝나므로 던져서 알린다
