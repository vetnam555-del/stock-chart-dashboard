// 신호 검증: 신호 뒤의 수익률을 아무 날의 수익률과 견주고, 지표 값의 크기에 따라 뒤따른 수익률을 본다.
import { mean, quantile, tTail2, isNum } from './stats.js';
import { lastClosedIndex } from './alerts.js';
import { atr } from './indicators.js';
import { EVENT_DEFS, CANDLE_PATTERNS, CHART_SHAPES, detectEvents, candlePatterns, chartPatterns } from './patterns.js';

// ---------------------------------------------------------------- 긴 계산을 나눠서 돌리기
export const tick = () => new Promise((r) => setTimeout(r, 0));   // 브라우저에 한 번 차례를 넘긴다
// 긴 계산은 생성기로 쓰고(중간중간 yield), 화면은 inChunks 로 돌린다. 한 번에 budget ms 쯤만 일하고 브라우저에 차례를 넘기므로 화면이 멈추지 않는다.
// 창이 가려져 있으면 브라우저가 타이머를 1초에 한 번으로 늦추므로, 그때는 한 번에 더 오래 일한다.
// alive 가 false 를 돌려주면 그 자리에서 멈추고 null 을 돌려준다(멈춤 단추, 다른 보기로 옮김). onProgress 에는 yield 한 값을 넘긴다.
export async function inChunks(gen, { alive = () => true, onProgress = null, budget = 24 } = {}) {
  for (;;) {
    await tick(); if (!alive()) return null;
    const until = Date.now() + (typeof document !== 'undefined' && document.hidden ? 300 : budget); let s;
    do { s = gen.next(); if (s.done) return s.value; } while (Date.now() < until);
    if (onProgress) onProgress(s.value);
  }
}
// 같은 생성기를 끝까지 한 번에(검사, 짧은 계산)
export function runAll(gen) { let s; do s = gen.next(); while (!s.done); return s.value; }

// ---------------------------------------------------------------- 끝난 봉만 쓰기
// 장이 열려 있는 동안의 마지막 일봉은 값도 거래량도 아직 하루치가 아니다. 그대로 쓰면 거래량 지표가 극단값이 되고 확정되지 않은 신호가 섞이므로
// 잘라 낸다. 돌려주는 값: { bars, openT } (openT: 뺀 봉의 시각. 뺀 것이 없으면 null)
const SERIES = ['t', 'tRaw', 'o', 'h', 'l', 'c', 'v', 'adj'];
export function closedDaily(bars, nowSec) {
  const n = bars.t.length, k = lastClosedIndex(bars, '1d', nowSec) + 1;
  if (k >= n || k < 1) return { bars, openT: null };
  const cut = { ...bars };
  for (const key of SERIES) if (Array.isArray(bars[key])) cut[key] = bars[key].slice(0, k);
  return { bars: cut, openT: bars.t[k] };
}

// 종가가 0 이하인 봉이 있으면 '몇 % 변했나'를 잴 수 없다(2020년 4월의 원유 선물, 0 아래로 내려간 단기 금리). 그런 봉 가운데 마지막 것의 번호. 없으면 -1
export function lastNonPositive(closes) { let i = closes.length - 1; while (i >= 0 && !(closes[i] <= 0)) i--; return i; }

const YEAR = 365.25 * 86400, YEARS = { '5y': 5, '10y': 10, max: Infinity };
// 기간을 늘리면 더 오래된 봉이 나올 수 있는가. 고른 기간이 시작할 무렵부터 봉이 있고, 그보다 먼저 상장했어야 한다(상장일을 모르면 앞의 것만 본다)
export function hasOlder(bars, range, nowSec) {
  const t0 = bars.t[0], born = bars.meta && bars.meta.firstTradeDate;
  return Number.isFinite(YEARS[range]) && t0 - (nowSec - YEARS[range] * YEAR) < 15 * 86400 && !(isNum(born) && t0 - born < 7 * 86400);
}
// 종가가 0 이하인 봉을 피할 수 있는 더 짧은 기간 가운데 가장 긴 것. 없으면 null
export function cleanRange(bars, range, nowSec) {
  const t = bars.t[lastNonPositive(bars.c)];
  return Object.keys(YEARS).filter((r) => YEARS[r] < YEARS[range] && t < nowSec - (YEARS[r] * YEAR + 7 * 86400)).pop() || null;
}

// ---------------------------------------------------------------- 신호 목록
export const SIGNAL_KINDS = { ev: '기술적 신호', cd: '캔들 모양', cp: '차트 모양' };
const KIND_DEFS = { ev: EVENT_DEFS, cd: CANDLE_PATTERNS, cp: CHART_SHAPES };
const FIND = { ev: (b) => detectEvents(b.o, b.h, b.l, b.c, b.v, b.t), cd: (b) => candlePatterns(b.o, b.h, b.l, b.c), cp: (b) => chartPatterns(b.h, b.l, b.c) };
// 신호의 이름·방향·묶음·설명. key 는 '묶음:이름' 꼴
export const signalDefs = (kinds = Object.keys(SIGNAL_KINDS)) => kinds.flatMap((k) => Object.entries(KIND_DEFS[k]).map(([id, d]) => ({ key: `${k}:${id}`, name: d.name, dir: d.dir, group: d.group || SIGNAL_KINDS[k], desc: d.desc })));
// 시킨 묶음의 신호를 모두 찾는다. signalDefs 의 목록에 idxs(신호가 난 봉 번호)를 붙여 돌려준다
export function* signalSteps(b, kinds = Object.keys(SIGNAL_KINDS)) {
  const by = new Map(signalDefs(kinds).map((d) => [d.key, { ...d, idxs: [] }]));
  for (const k of kinds) { for (const e of FIND[k](b)) by.get(`${k}:${e.id}`).idxs.push(e.i); yield; }
  return [...by.values()];
}

// ---------------------------------------------------------------- t 분포
// 불완전 베타 함수의 연분수(Numerical Recipes 의 betacf 와 같은 식, Lentz 방법)
function betaFrac(a, b, x) {
  const tiny = 1e-300, fix = (v) => (Math.abs(v) < tiny ? tiny : v);
  let c = 1, d = 1 / fix(1 - ((a + b) * x) / (a + 1)), f = d;
  for (let m = 1; m <= 300; m++) {
    const e = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), g = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 / fix(1 + e * d); c = fix(1 + e / c); f *= d * c;
    d = 1 / fix(1 + g * d); c = fix(1 + g / c); f *= d * c;
    if (Math.abs(d * c - 1) < 1e-13) break;
  }
  return f;
}
// ln Γ(x) (란초스 근사, x > 0)
function lnGamma(x) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
  let s = 1.000000000190015; for (let k = 0; k < 6; k++) s += g[k] / (x + 1 + k);
  return (x + 0.5) * Math.log(x + 5.5) - (x + 5.5) + Math.log((2.5066282746310005 * s) / x);
}
// 자유도 df 인 t 분포의 양쪽 꼬리 확률
export function tTwoSided(t, df) {
  if (!isNum(t) || !(df > 0)) return NaN;
  const x = df / (df + t * t), a = df / 2, b = 0.5; if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaFrac(a, b, x)) / a : 1 - (front * betaFrac(b, a, 1 - x)) / b;
}

// p 값을 글로. fine 은 여러 신호를 한꺼번에 검정한 표에 쓴다: 본페로니 기준이 0.001 보다 작을 수 있어, 자릿수가 모자라면 왜 통과하지 못했는지 보이지 않는다
export const pText = (p, fine = false) => (!isNum(p) ? '-' : fine ? (p < 0.00001 ? '0.00001 미만' : p.toFixed(p < 0.001 ? 5 : 4)) : p < 0.001 ? '0.001 미만' : p.toFixed(3));
// 기준(line)보다 p 가 작은 줄을 차이의 방향으로 나눈다. 통과는 '차이가 있다'는 뜻일 뿐이라, 아무 날보다 못한 신호도 통과한다
export function passSplit(rows, line) { const ok = rows.filter((r) => r.p < line), up = ok.filter((r) => r.diff > 0).length; return { n: ok.length, up, down: ok.length - up }; }

// ---------------------------------------------------------------- 신호 검증(사건 뒤 수익률)
// idxs: 신호가 난 봉 번호. 신호 봉 종가에서 h 봉 뒤 종가까지의 수익률을 같은 기간 모든 날의 평균과 견준다.
//  - 평균·중앙값·오른 비율은 신호를 빠짐없이 다 쓴다. 평균 경로(path)도 같은 신호, 같은 기준선이라 표와 그래프의 값이 같다.
//  - 표준오차: 두 평균의 차이는 일간 로그수익률의 가중합 Σ w_j·d_j 로 쓸 수 있다(w = 신호 창에 든 몫 − 아무 날 창에 든 몫).
//    창이 겹치는 몫은 w 에 들어간다. 날마다 변동성이 다르므로 하나의 σ² 대신 그날의 편차 제곱을 쓴다(White): se² = Σ w_j²·(d_j − 평균)².
//    급등락·거래량·신저가 신호는 변동성이 큰 때에 몰려서, 하나의 σ² 를 쓰면 예측할 것이 없는 가격에서도 p < 0.05 가 20%까지 나왔다.
//  - nEff: 창이 서로 겹치지 않게 세었을 때의 신호 수. 실제로 아는 만큼은 이 수에 가까우므로 p 는 자유도 nEff − 1 인 t 분포로 낸다.
// minGap: 앞 신호에서 이만큼 봉이 지나야 다음 신호를 센다(0 이면 모두).
// 종가가 0 이하인 봉이 있으면 수익률을 낼 수 없으므로 rows·path 를 비우고 error: 'nonpositive' 를 붙인다.
export function signalStudy(closes, idxs, { horizons = [1, 5, 10, 20, 60], pre = 10, post = 60, minGap = 0 } = {}) {
  const n = closes.length, ev = [], gap = Math.max(1, minGap); let lastI = -Infinity;   // 1: 같은 봉을 두 번 세지 않는다
  for (const i of [...idxs].sort((a, b) => a - b)) if (i - lastI >= gap) { ev.push(i); lastI = i; }
  if (lastNonPositive(closes) >= 0) return { events: ev, rows: [], path: [], error: 'nonpositive' };
  const dl = []; for (let j = 0; j + 1 < n; j++) dl.push(Math.log(closes[j + 1] / closes[j]));
  const md = mean(dl), dev2 = dl.map((d) => (d - md) ** 2);
  const rows = horizons.map((hz) => {
    const sel = ev.filter((i) => i + hz < n), x = sel.map((i) => closes[i + hz] / closes[i] - 1), base = [];
    let nEff = 0, prev = -Infinity; for (const i of sel) if (i - prev >= hz) { nEff++; prev = i; }
    for (let i = 0; i + hz < n; i++) base.push(closes[i + hz] / closes[i] - 1);
    const mx = mean(x), mb = mean(base), m = sel.length, B = base.length; let se = NaN;
    if (nEff > 1) {
      const step = new Float64Array(n + 1); for (const i of sel) { step[i]++; step[i + hz]--; }
      let run = 0, s2 = 0;
      for (let j = 0; j < dl.length; j++) { run += step[j]; const bc = Math.max(0, Math.min(j, B - 1) - Math.max(0, j - hz + 1) + 1), w = run / m - bc / B; s2 += w * w * dev2[j]; }
      se = Math.sqrt(s2);
    }
    const t = se > 0 ? (mx - mb) / se : NaN, some = m > 0;
    return { horizon: hz, n: m, nEff, mean: mx, median: some ? quantile(x, 0.5) : NaN, hit: some ? x.filter((r) => r > 0).length / m : NaN, baseMean: mb, baseHit: base.filter((r) => r > 0).length / B,
      diff: mx - mb, t, p: tTwoSided(t, nEff - 1), best: some ? Math.max(...x) : NaN, worst: some ? Math.min(...x) : NaN, values: x };
  });
  const path = [];
  for (let k = -pre; k <= post; k++) {
    const vals = ev.filter((i) => i + k >= 0 && i + k < n).map((i) => closes[i + k] / closes[i] - 1);
    let s = 0, m = 0; for (let i = Math.max(0, -k); i < n && i + k < n; i++) { s += closes[i + k] / closes[i] - 1; m++; }
    path.push({ k, mean: mean(vals), n: vals.length, base: m ? s / m : NaN });
  }
  return { events: ev, rows, path };
}

// ---------------------------------------------------------------- 목표와 손절 가운데 어디에 먼저 닿았나
// 신호 다음 봉의 시가에 들어가(dir 1 은 사기, -1 은 팔기), 손절(들어간 값에서 ATR 의 stopAtr 배)과 목표(targetAtr 배) 가운데 먼저 닿은 쪽에서 나온다.
// maxBars 번째 봉까지 어느 쪽에도 닿지 않으면 그 봉 종가에 나온다(들어간 봉이 첫 봉). ATR 은 신호 봉까지로 잰 값이다.
//  - 갭으로 지나치면 그 봉 시가에 나온다. 한 봉 안에서 둘 다 닿으면 순서를 알 수 없으므로 손절로 본다.
//  - 앞 거래가 아직 끝나지 않았을 때 나온 신호는 건너뛴다(overlap: true 면 모두 센다).
//  - 끝까지 볼 봉이 남지 않은 최근 신호는 뺀다. 이미 결론이 난 것만 넣으면 빨리 끝난 거래만 남아 치우친다.
// 돌려주는 값: [{ i: 신호 봉, exit: 나온 봉, out: 'target'|'stop'|'time', r: 손익 ÷ 손절 폭 }] (비용은 빼지 않음)
export function firstTouch(bars, idxs, dir, { stopAtr = 2, targetAtr = 3, maxBars = 20, overlap = false, atr14 = atr(bars.h, bars.l, bars.c, 14) } = {}) {
  const { o, h, l, c } = bars, n = c.length, res = []; let free = -1;
  for (const i of [...idxs].sort((a, b) => a - b)) {
    if (i < free || i + maxBars >= n) continue;
    const px = o[i + 1], risk = stopAtr * atr14[i]; if (!(px > 0) || !(risk > 0)) continue;
    const stop = px - dir * risk, goal = px + dir * targetAtr * atr14[i], beyond = (x, lvl, side) => side * dir * (x - lvl) >= 0;   // side 1: 이로운 쪽으로 넘음
    let out = 'time', exit = i + maxBars, at = c[exit];
    for (let j = i + 1; j <= i + maxBars; j++) {
      const bad = dir > 0 ? l[j] : h[j], good = dir > 0 ? h[j] : l[j]; let hit = null;
      if (j > i + 1 && beyond(o[j], stop, -1)) hit = ['stop', o[j]]; else if (j > i + 1 && beyond(o[j], goal, 1)) hit = ['target', o[j]];
      else if (beyond(bad, stop, -1)) hit = ['stop', stop]; else if (beyond(good, goal, 1)) hit = ['target', goal];
      if (hit) { [out, at] = hit; exit = j; break; }
    }
    res.push({ i, exit, out, r: (dir * (at - px)) / risk }); if (!overlap) free = exit;
  }
  return res;
}

// 한 종목의 시험 결과. sig: 신호마다의 거래, base: 같은 종목의 아무 날(baseStep 봉마다)에 같은 규칙으로 사고판 거래(방향별).
// 종목을 합칠 때 필요한 것만 남긴다: day·end 는 들어간 날과 나온 날(거래소 날짜를 1970년부터 센 날수).
export function* touchSteps(bars, { kinds, baseStep = 5, ...rule } = {}) {
  const opt = { ...rule, atr14: atr(bars.h, bars.l, bars.c, 14) }, day = (i) => Math.floor((bars.t[i] + (bars.gmtoffset || 0)) / 86400), slim = (a) => a.map((x) => ({ day: day(x.i + 1), end: day(x.exit), out: x.out, r: x.r }));
  const list = yield* signalSteps(bars, kinds), every = [], sig = {};
  for (let i = 14; i < bars.c.length; i += baseStep) every.push(i);
  const base = { 1: slim(firstTouch(bars, every, 1, { ...opt, overlap: true })), [-1]: slim(firstTouch(bars, every, -1, { ...opt, overlap: true })) }; yield;
  for (const s of list) if (s.dir) { const got = firstTouch(bars, s.idxs, s.dir, opt); if (got.length) sig[s.key] = slim(got); yield; }
  return { base, sig };
}

// 여러 종목의 같은 신호를 모은 결과. parts: [{ base, sig }].
//  - 견줄 값(base…): 같은 종목의 아무 날을 같은 방향으로 사고판 결과. 신호 수만큼 무게를 주어, 신호가 많이 나온 종목의 성격이 그대로 들어가게 한다.
//  - 표준오차: 같은 때의 거래는 종목이 달라도 함께 움직인다. 달력을 blockDays 일씩 끊어, 한 토막 안의 거래(신호와 아무 날 모두)를 통째로 하나의 관측으로 본다.
//  - nEff: 들고 있던 때가 서로 겹치지 않게 세었을 때의 거래 수(종목이 달라도 같은 때면 하나). p 는 자유도 min(nEff, 토막 수) - 1 인 t 분포로 낸다.
export function poolTouches(parts, key, dir, { blockDays = 30 } = {}) {
  const used = parts.filter((p) => p.sig[key] && p.sig[key].length && p.base[dir].length), all = used.flatMap((p) => p.sig[key]), n = all.length;
  if (!n) return null;
  const share = (a, out) => a.filter((x) => x.out === out).length / a.length, avgR = (a) => mean(a.map((x) => x.r));
  const row = { n, symbols: used.length, win: share(all, 'target'), stop: share(all, 'stop'), time: share(all, 'time'), mean: avgR(all), baseWin: 0, baseTime: 0, baseMean: 0 };
  const own = used.map((p) => avgR(p.base[dir]));
  used.forEach((p, k) => { const w = p.sig[key].length / n, b = p.base[dir]; row.baseWin += w * share(b, 'target'); row.baseTime += w * share(b, 'time'); row.baseMean += w * own[k]; });
  row.diff = row.mean - row.baseMean;
  const blocks = new Map(), put = (d, v) => { const b = Math.floor(d / blockDays); blocks.set(b, (blocks.get(b) || 0) + v); };
  used.forEach((p, k) => {
    const m = p.sig[key].length, b = p.base[dir];
    for (const x of p.sig[key]) put(x.day, (x.r - own[k] - row.diff) / n);
    for (const x of b) put(x.day, (-m * (x.r - own[k])) / (n * b.length));
  });
  let nEff = 0, until = -Infinity; for (const x of all.sort((a, b) => a.day - b.day || a.end - b.end)) if (x.day > until) { nEff++; until = x.end; }
  const nb = new Set(all.map((x) => Math.floor(x.day / blockDays))).size, df = Math.min(nEff, nb) - 1;
  let s2 = 0; for (const v of blocks.values()) s2 += v * v;
  const t = df > 0 && s2 > 0 ? row.diff / Math.sqrt((s2 * nb) / (nb - 1)) : NaN;
  return { ...row, nEff, blocks: nb, t, p: tTwoSided(t, df) };
}

// 같은 회사가 두 번 들어가지 않게 고른다(우선주, 의결권이 다른 주식, 해외 예탁증서). 먼저 나온 것을 쓴다.
const SAME_CO = { GOOG: 'GOOGL', 'BRK-A': 'BRK-B', FOXA: 'FOX', NWSA: 'NWS', TSM: '2330.TW', UMC: '2303.TW', PKX: '005490.KS', KB: '105560.KS', SHG: '055550.KS', WF: '316140.KS', KEP: '015760.KS', LPL: '034220.KS', SKM: '017670.KS', KT: '030200.KS', TM: '7203.T', SONY: '6758.T', HMC: '7267.T', MUFG: '8306.T',
  BABA: '9988.HK', JD: '9618.HK', BIDU: '9888.HK', NTES: '9999.HK', NIO: '9866.HK', LI: '2015.HK', XPEV: '9868.HK', ASML: 'ASML.AS', SAP: 'SAP.DE', NVO: 'NOVO-B.CO', NVS: 'NOVN.SW', AZN: 'AZN.L', SHEL: 'SHEL.L', HSBC: 'HSBA.L', BP: 'BP.L', VOD: 'VOD.L' };
export function companyKey(symbol) { const kr = /^(\d{5})[0-9A-Z]\.K[SQ]$/.exec(symbol); return kr ? `${kr[1]}0` : SAME_CO[symbol] ? companyKey(SAME_CO[symbol]) : symbol; }
export function onePerCompany(list) {
  const seen = new Set(), use = [], same = [];
  for (const w of list) { const k = companyKey(w.symbol); (seen.has(k) ? same : use).push(w); seen.add(k); }
  return { use, same };
}

function ranks(a) {
  const idx = a.map((v, i) => i).sort((x, y) => a[x] - a[y]), r = new Array(a.length);
  for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++; const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k]] = avg; i = j + 1; }
  return r;
}

// 지표 값의 크기 순으로 묶어(분위) 뒤따른 수익률을 본다. IC 는 지표와 뒤 수익률의 순위 상관.
// 구간을 나눌 수 없으면 { error } 를 돌려준다: 'few' 값이 있는 봉이 모자람, 'flat' 지표 값이 모두 같음, 'nonpositive' 종가가 0 이하인 봉이 있음.
// 같은 값이 많으면 빈 구간이 생길 수 있다. 그래도 IC 는 맞으므로 그 구간의 값만 비운다(NaN).
export function factorQuantiles(factor, closes, horizon = 20, q = 5) {
  if (lastNonPositive(closes) >= 0) return { error: 'nonpositive' };
  const f = [], fw = [];
  for (let i = 0; i + horizon < closes.length; i++) if (isNum(factor[i])) { f.push(factor[i]); fw.push(closes[i + horizon] / closes[i] - 1); }
  if (f.length < q * 10) return { error: 'few' };
  if (f.every((x) => x === f[0])) return { error: 'flat' };
  const rf = ranks(f), rw = ranks(fw), mf = mean(rf), mw = mean(rw); let num2 = 0, d1 = 0, d2 = 0;
  for (let i = 0; i < f.length; i++) { num2 += (rf[i] - mf) * (rw[i] - mw); d1 += (rf[i] - mf) ** 2; d2 += (rw[i] - mw) ** 2; }
  const ic = num2 / Math.sqrt(d1 * d2), nEff = f.length / horizon, t = nEff > 3 ? ic * Math.sqrt((nEff - 2) / Math.max(1e-9, 1 - ic * ic)) : NaN;
  const buckets = Array.from({ length: q }, () => []);
  for (let i = 0; i < f.length; i++) buckets[Math.min(q - 1, Math.floor(((rf[i] - 1) / f.length) * q))].push({ f: f[i], r: fw[i] });
  const rows = buckets.map((bk, i) => (!bk.length ? { bucket: i + 1, n: 0, lo: NaN, hi: NaN, mean: NaN, hit: NaN }
    : { bucket: i + 1, n: bk.length, lo: Math.min(...bk.map((x) => x.f)), hi: Math.max(...bk.map((x) => x.f)), mean: mean(bk.map((x) => x.r)), hit: bk.filter((x) => x.r > 0).length / bk.length }));
  return { rows, meanAll: mean(fw), ic, t, p: isNum(t) ? tTail2(t, nEff - 2) : NaN, n: f.length, nEff, spread: rows[q - 1].mean - rows[0].mean, horizon };
}
