// 포트폴리오 계산의 검산: 배분, 위험 균형, 과거 시험(비용·걸어가며), 환율 바꾸기, 수량 바꾸기. 실행: jsc -m tests/portfolio.mjs
// 기대값은 손으로 셈했거나, 이 파일 안에서 다른 방법(격자 찾기, 따로 쓴 반복)으로 다시 계산한 것이다.
import * as PF from '../web/js/lib/portfolio.js';
import { alignByDate, rng, runAll } from '../web/js/lib/stats.js';
import { dstNormalize } from '../web/js/data/api.js';
import * as V from '../web/js/views/portfolio.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const near = (name, a, b, tol = 1e-9) => check(name, Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const nears = (name, a, b, tol = 1e-9) => check(name, a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= tol), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const sum = (a) => a.reduce((s, x) => s + x, 0), quad = (c, w) => sum(w.map((x, i) => x * sum(w.map((y, j) => y * c[i][j])))), spread = (c, w) => { const r = PF.riskContributions(w, c); return Math.max(...r) - Math.min(...r); };

// ---- 평균·공분산·상관·위험 기여도
{ const m = PF.meanCov([[1, 2, 3], [2, 4, 7]]); nears('평균', m.mu, [2, 13 / 3]); nears('공분산', m.cov.flat(), [1, 2.5, 2.5, 19 / 3]); nears('연 단위 평균', PF.meanCov([[1, 2, 3]], 252).mu, [504]); nears('상관', PF.corrFromCov([[4, 3], [3, 9]]).flat(), [1, 0.5, 0.5, 1]); near('반감기 1 평균: (4×3 + 2×2 + 1)/7', PF.ewmaMean([[1, 2, 3]], 1)[0], 17 / 7); }
const D2 = [[0.04, 0], [0, 0.01]];
nears('위험 몫', PF.riskContributions([0.5, 0.5], D2), [0.8, 0.2]);
{ // 표준편차 1·2·3, 상관 0.5·0.2·-0.1(평균 0.2). 절반을 당기면 상관 0.35·0.2·0.05
  const c = [[1, 1, 0.6], [1, 4, -0.6], [0.6, -0.6, 9]]; nears('수축: 평균 상관 쪽으로, 분산은 그대로', PF.shrinkCov(c, 0.5).flat(), [1, 0.7, 0.6, 0.7, 4, 0.3, 0.6, 0.3, 9]); eq('수축 0 이면 그대로', PF.shrinkCov(c, 0), c); eq('둘이면 그대로', PF.shrinkCov([[4, 2], [2, 9]], 0.5), [[4, 2], [2, 9]]);
  const same = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => (i === j ? 1 : 0.6))); near('상관이 모두 같으면 같은 비중의 변동성도 그대로(0 쪽으로 당기면 낮아진다)', quad(PF.shrinkCov(same, 0.1), [0.25, 0.25, 0.25, 0.25]), 0.7); }

// ---- 최적화: 손으로 푼 답과 촘촘한 격자
nears('최소 분산', PF.minVariance(D2), [0.2, 0.8], 1e-6); nears('최소 분산: 상한 60%', PF.minVariance(D2, { cap: 0.6 }), [0.4, 0.6], 1e-6);
nears('최대 샤프', PF.maxSharpe([0.1, 0.05], D2).w, [1 / 3, 2 / 3], 1e-3); nears('최대 샤프: 무위험 2%', PF.maxSharpe([0.1, 0.05], D2, { rf: 0.02 }).w, [0.4, 0.6], 1e-3);
check('초과 수익이 없으면 최소 분산과 까닭', (() => { const m = PF.maxSharpe([0.01, 0.02], D2, { rf: 0.05 }); return !!m.note && Math.abs(m.w[0] - 0.2) < 1e-6; })());
{ const f = PF.efficientFrontier([0.1, 0.05], D2); nears('투자선 양끝', [...f[0].w, ...f[f.length - 1].w], [0.2, 0.8, 1, 0], 1e-3); check('투자선은 수익률 순', f.every((x, i) => !i || x.ret > f[i - 1].ret)); }
// 분산이 똑같고 거꾸로 움직이는 둘: w1 = 1/2 + λ(μ1-μ2) / (2(분산-공분산)). 예전에는 걸음이 너무 커서 한쪽 끝으로 튀었다
for (const [c, g, w1] of [[[[1, -0.9], [-0.9, 1]], 0.19, 0.55], [[[0.04, -0.01], [-0.01, 0.04]], 0.02, 0.7]]) nears(`분산이 같고 상관이 음수인 둘(${c[0][1]})`, PF.solveMeanVariance(c, [g, 0], 1), [w1, 1 - w1], 1e-6);
{ const c = [[0.09, 0.03, -0.02], [0.03, 0.04, 0.005], [-0.02, 0.005, 0.0625]], mu = [0.14, 0.07, 0.05], rf = 0.02;
  for (const cap of [1, 0.45]) {
    let mv = Infinity, ms = -Infinity, w1 = null, w2 = null;
    for (let a = 0; a <= 400; a++) for (let b = 0; a + b <= 400; b++) { const w = [a / 400, b / 400, (400 - a - b) / 400]; if (Math.max(...w) > cap + 1e-12) continue; const v = quad(c, w), s = (w[0] * mu[0] + w[1] * mu[1] + w[2] * mu[2] - rf) / Math.sqrt(v); if (v < mv) { mv = v; w1 = w; } if (s > ms) { ms = s; w2 = w; } }
    const a = PF.minVariance(c, { cap }), b = PF.maxSharpe(mu, c, { rf, cap });
    check(`세 종목 최소 분산 = 격자(상한 ${cap})`, quad(c, a) <= mv + 1e-12 && a.every((x, i) => Math.abs(x - w1[i]) < 0.005), [a, w1]); check(`세 종목 최대 샤프 = 격자(상한 ${cap})`, b.sharpe >= ms - 1e-7 && b.w.every((x, i) => Math.abs(x - w2[i]) < 0.006 && x <= cap + 1e-9) && Math.abs(sum(b.w) - 1) < 1e-9, [b.w, w2, b.sharpe, ms]);
  } }

// ---- 위험 균형
nears('위험 균형: 상관 없으면 변동성 역수', PF.riskParity(D2), [1 / 3, 2 / 3], 1e-9);
{ // 주식 둘(변동성 30%·40%, 상관 0.7)과 거꾸로 움직이는 ETF(변동성 30%, 상관 -0.95·-0.6)
  const sd = [0.3, 0.4, 0.3], r = [[1, 0.7, -0.95], [0.7, 1, -0.6], [-0.95, -0.6, 1]], c = r.map((row, i) => row.map((v, j) => v * sd[i] * sd[j])), w = PF.riskParity(c);
  nears('인버스가 있어도 기여도가 같음', PF.riskContributions(w, c), [1 / 3, 1 / 3, 1 / 3], 1e-8); check('비중은 모두 양수, 합 1', w.every((x) => x > 0) && Math.abs(sum(w) - 1) < 1e-12);
  let best = null, g = Infinity; for (let a = 1; a < 200; a++) for (let b = 1; a + b < 200; b++) { const x = [a / 200, b / 200, (200 - a - b) / 200], s = spread(c, x); if (s < g) { g = s; best = x; } } check('격자에서 찾은 답과 같음', w.every((x, i) => Math.abs(x - best[i]) < 0.01), [w, best]); }
{ const R = rng(11); let worst = 0; for (let k = 0; k < 40; k++) { const n = 2 + (k % 11), f = Array.from({ length: n }, () => [R.normal(), R.normal(), 0.2 + R()]), c = f.map((a, i) => f.map((b, j) => a[0] * b[0] + a[1] * b[1] + (i === j ? a[2] : 0))); worst = Math.max(worst, spread(c, PF.riskParity(c))); } check('아무렇게나 만든 40묶음에서도 기여도가 같음', worst < 1e-8, String(worst)); }
{ // 완전히 상쇄되는 둘: 위험이 0 이라 나눌 것이 없다 → 변동성 역수와 까닭
  const a = [0.01, -0.02, 0.015, -0.005, 0.02, -0.01], r = PF.allocate([a, a.map((x) => -2 * x)]).methods; nears('상쇄되는 둘은 변동성 역수', r.riskParity.w, [2 / 3, 1 / 3], 1e-9); check('까닭을 알림', !!r.riskParity.note); }

// ---- HRP
{ nears('HRP 둘', PF.hrp(D2).w, [0.2, 0.8]); const h = PF.hrp([[1, 0, 0.9, 0], [0, 1, 0, 0.8], [0.9, 0, 1, 0], [0, 0.8, 0, 1]]), a = 0.9 / 1.85 / 2, b = 0.95 / 1.85 / 2; eq('HRP 묶는 순서: 많이 닮은 것끼리', h.order, [0, 2, 1, 3]); nears('HRP 넷', h.w, [a, b, a, b]); }

// ---- 비중을 과거에 적용: 재조정과 비용
const U = [[0.1, 0.1, 0.1], [0, 0, 0]], H = [0.5, 0.5];
nears('날마다 되돌림', PF.portfolioEquity(U, H, 1), [1, 1.05, 1.1025, 1.157625]); nears('되돌리지 않음', PF.portfolioEquity(U, H, 0), [1, 1.05, 1.105, 1.1655]); nears('두 번마다', PF.portfolioEquity(U, H, 2), [1, 1.05, 1.105, 1.16025]);
{ // 비용 1%: 처음에 전액을 사며 1%, 두 봉 뒤 0.605 : 0.5 를 반반으로 되돌리며 |차이| 합 × 1%
  const d = 2 * (0.605 / 1.105 - 0.5), e2 = 0.99 * 1.105, want = [1, 0.99 * 1.05, e2, e2 * (1 - 0.01 * d) * 1.05]; nears('비용은 실제로 옮긴 만큼만', PF.portfolioEquity(U, H, 2, 0.01), want, 1e-12); nears('마지막 봉 뒤에는 되돌리지 않음', PF.portfolioEquity(U.map((c) => c.slice(0, 2)), H, 2, 0.01), want.slice(0, 3), 1e-12);
  const r = PF.runWeights(U, (t) => (t === 0 ? [1, 0] : t === 1 ? [0, 1] : null), { cost: 0.001 }); near('모두 갈아타면 교체 100%', r.turnover, 1); nears('갈아타기 비용은 판 것과 산 것 모두', r.eq, [1, 0.999 * 1.1, 0.999 * 1.1 * 0.998, 0.999 * 1.1 * 0.998], 1e-12); }

// ---- 한꺼번에 계산
const rand = rng(21), make = (n, T) => { const c = Array.from({ length: n }, () => []); for (let t = 0; t < T; t++) { const m = rand.normal() * 0.01; for (let i = 0; i < n; i++) c[i].push(0.0003 * (i + 1) + m * (i === n - 1 ? -0.8 : 1) + rand.normal() * 0.004 * (i + 2)); } return c; };
{ const c = [[0.01, -0.01, 0.02, 0.03], [0.02, 0.01, -0.01, 0]], a = PF.allocate(c), b = PF.allocate(c, { mean: 'ewma', ppy: 4 }); nears('기대수익률: 평균', a.mu, [0.0125 * 252, 0.005 * 252]); nears('기대수익률: 최근에 무게(반감기 반년)', b.mu, PF.ewmaMean(c, 2, 4)); near('샤프', a.methods.equal.sharpe, a.methods.equal.ret / a.methods.equal.vol, 1e-12);
  const k = PF.allocate([...c, [0.01, 0.02, 0, 0.01]], { cap: 0.2 }); eq('채울 수 없는 상한은 1/n 로 올림', [k.capRaised, k.capUsed], [true, 1 / 3]); const z = PF.allocate([...c, [0, 0, 0, 0]]); check('값이 변하지 않는 종목이 있어도 숫자가 나옴', Object.values(z.methods).every((m) => m.w.every(Number.isFinite)), z.methods.inverseVol.w); }

// ---- 걸어가며 시험
{ const T = 130, c = make(4, T), o = { fit: 60, step: 21, ppy: 250, rf: 0.02, cap: 0.6, shrink: 0.1 }, wf = runAll(PF.walkForwardSteps(c, o)); eq('다시 정한 때', wf.folds.map((f) => f.t), [60, 81, 102, 123]);
  eq('앞의 60봉만 보고 정함', wf.folds[1].w.maxSharpe, PF.allocate(c.map((x) => x.slice(21, 81)), o).methods.maxSharpe.w);
  const c2 = c.map((x) => x.map((v, t) => (t >= 102 ? -v : v))), w2 = runAll(PF.walkForwardSteps(c2, o)); eq('뒤의 값을 바꿔도 앞의 비중은 그대로', w2.folds.slice(0, 3).map((f) => f.w), wf.folds.slice(0, 3).map((f) => f.w)); check('바뀐 값을 본 뒤에는 달라짐', JSON.stringify(w2.folds[3].w.minVar) !== JSON.stringify(wf.folds[3].w.minVar));
  // 주식 수로 따로 셈한다(함수는 비중으로 셈한다): 값 1에서 시작해 들고 있는 금액을 하루씩 굴리고, 바꿀 때 옮긴 금액의 0.3%를 뺀다
  const cost = 0.003, got = PF.walkForwardRun(c, wf, 'minVar', cost); let cash = 1, amt = [0, 0, 0, 0], eqs = [1], turn = [];
  for (let t = 60; t < T; t++) { const k = [60, 81, 102, 123].indexOf(t); if (k >= 0) { const total = t === 60 ? cash : sum(amt), w = wf.folds[k].w.minVar, moved = sum(w.map((x, i) => Math.abs(x * total - amt[i]))), left = total - cost * moved; if (k) turn.push(moved / total / 2); amt = w.map((x) => x * left); } amt = amt.map((x, i) => x * (1 + c[i][t])); eqs.push(sum(amt)); }
  nears('걸어가며 자산 곡선', got.eq, eqs, 1e-12); near('한 번에 바꾼 비율의 평균', got.turnover, sum(turn) / 3, 1e-12); check('자산 곡선 길이 = 시험한 날 + 1', got.eq.length === T - 60 + 1); }

// ---- 날짜와 환율
{ // 뉴욕 0시로 찍혀 오는 선물 일봉(여름에는 세계시 4시, 겨울에는 5시)과 9시 30분의 주식. 지금 시차는 겨울 것 하나뿐이다
  const S0 = (y, m, d, hh, mm = 0) => Date.UTC(y, m - 1, d, hh, mm) / 1000, meta = { exchangeTimezoneName: 'America/New_York' }, gold = { t: [S0(2026, 10, 29, 4), S0(2026, 10, 30, 4), S0(2026, 11, 2, 5), S0(2026, 11, 3, 5)], c: [1, 2, 3, 4], gmtoffset: -18000, meta }, stock = { t: [S0(2026, 10, 29, 13, 30), S0(2026, 10, 30, 13, 30), S0(2026, 11, 2, 14, 30), S0(2026, 11, 3, 14, 30)], c: [10, 20, 30, 40], gmtoffset: -18000, meta };
  dstNormalize(gold); dstNormalize(stock); const al = alignByDate([stock, gold]); eq('서머타임이 바뀌는 때에도 같은 날끼리', [al.keys, al.cols], [[20261029, 20261030, 20261102, 20261103], [[10, 20, 30, 40], [1, 2, 3, 4]]]); }
{ const s = { keys: [20251231, 20260102, 20260112], c: [1, 2, 3] }; eq('그날 또는 바로 앞 날의 값', [20251230, 20251231, 20260101, 20260102, 20260107, 20260108, 20260112, 20260117, 20260118].map((k) => { const v = PF.valueOn(s, k); return Number.isNaN(v) ? null : v; }), [null, 1, 1, 2, 2, null, 3, 3, null]); check('빈 자료', Number.isNaN(PF.valueOn({ keys: [], c: [] }, 20260101))); }
{ const al = { keys: [20260105, 20260106, 20260110, 20260120], cols: [[70000, 71000, 72000, 73000], [100, 110, 120, 130], [3000, 3300, 3600, 3900], [5000, 5100, 5200, 5300]] }, cc = ['KRW', 'USD', 'JPY', null], fx = { KRW: { keys: [20260105, 20260106], c: [1400, 1500] }, JPY: { keys: [20260105, 20260106], c: [150, 160] } };
  const w = PF.convertCols(al, cc, 'KRW', fx); eq('원 기준: 달러를 거쳐 바꾸고 환율이 없는 날은 뺌', [w.keys, w.dropped], [[20260105, 20260106, 20260110], 1]); nears('원 기준 값', w.cols.flat(), [70000, 71000, 72000, 140000, 165000, 180000, 28000, 30937.5, 33750, 5000, 5100, 5200], 1e-6);
  const d = PF.convertCols(al, cc, 'USD', fx); nears('달러 기준 값', d.cols.map((c) => c[0]), [50, 100, 20, 5000], 1e-9); eq('환율이 없으면 섞지 않고 모두 뺌', PF.convertCols(al, cc, 'KRW', { KRW: fx.KRW }).keys, []); eq('모두 달러면 환율이 필요 없음', PF.convertCols({ keys: al.keys, cols: [al.cols[1]] }, ['USD'], 'USD', {}).keys.length, 4); }

// ---- 비중 → 수량
eq('거래 단위', ['AAPL', '005930.KS', '0193W0.KS', '7203.T', '600519.SS', '2330.TW', '0700.HK', 'BTC-USD', 'VOD.L', 'D05.SI'].map(PF.defaultLot), [1, 1, 1, 100, 100, 1000, null, 0, 1, 100]); check('주식처럼 살 수 없는 것', ['^GSPC', 'KRW=X', 'GC=F'].every((s) => PF.defaultLot(s) === undefined));
{ const a = PF.discreteAllocation([0.5, 0.5], [30, 30], 100, [1, 1]); eq('둘 다 올릴 돈이 없으면 하나만', [sum(a.units), a.left], [3, 10]); nears('실제 비중은 전체 금액 기준', a.real.slice().sort(), [0.3, 0.6]);
  const b = PF.discreteAllocation([0.6, 0.4], [100, 7], 100, [1, 1]); eq('올리면 남은 돈을 넘는 종목은 두고, 5주(35)에서 6주(42)로만', [b.units, b.left], [[0, 6], 58]); const t = PF.discreteAllocation([0.3, 0.7], [100, 7], 100, [1, 1]); eq('목표의 두 배가 넘는 한 주는 사지 않음(차이가 커진다)', [t.units, t.left], [[0, 10], 30]);
  const c = PF.discreteAllocation([0.5, 0.5], [3000, 50000], 1000000, [100, 0]); eq('100주 단위(30만 원)와 소수', [c.units, c.left], [[100, 10], 200000]);
  const n = PF.discreteAllocation([0.25, 0.25, 0.25, 0.25], [10, 20, NaN, 5], 400, [1, null, 1, undefined]); eq('거래 단위나 값을 모르면 사지 않고 현금으로', [n.units, n.left, n.value], [[10, null, null, null], 300, [100, 0, 0, 0]]); eq('금액이 한 주보다 작으면 모두 현금', PF.discreteAllocation([0.5, 0.5], [500, 900], 100, [1, 1]).left, 100); near('소수로 살 때 8자리까지', PF.discreteAllocation([1], [66270000], 1000000, [0]).units[0], 0.01508978, 1e-12); }
{ // 작은 금액 여러 가지: 목표 아래위 한 단위씩의 모든 조합을 다 적어 보고 견준다
  const R = rng(5); let bad = 0, over = 0, up = 0;
  for (let k = 0; k < 200; k++) {
    const n = 2 + (k % 4), w0 = Array.from({ length: n }, () => R()), w = w0.map((x) => x / sum(w0)), p = w.map(() => 1 + Math.floor(R() * 60)), lot = w.map(() => 1 + Math.floor(R() * 3)), cash = 50 + Math.floor(R() * 400), d = PF.discreteAllocation(w, p, cash, lot), gap = (v) => sum(v.map((x, i) => Math.abs(x - w[i] * cash)));
    let best = Infinity; for (let m = 0; m < 2 ** n; m++) { const v = w.map((x, i) => (Math.floor((x * cash) / (p[i] * lot[i])) + ((m >> i) & 1)) * p[i] * lot[i]); if (sum(v) <= cash) best = Math.min(best, gap(v)); }
    if (Math.abs(gap(d.value) - best) > 1e-6) bad++; if (d.left < -1e-9 || Math.abs(d.left + sum(d.value) - cash) > 1e-9 || d.units.some((u, i) => u % lot[i])) over++; if (gap(d.value) < gap(w.map((x, i) => Math.floor((x * cash) / (p[i] * lot[i])) * p[i] * lot[i])) - 1e-9) up++;
  }
  eq('차이가 가장 작은 조합과 같고 돈을 넘지 않음', [bad, over], [0, 0]); check('올려서 나아진 때가 실제로 있음', up > 50, String(up)); }
{ const h = PF.heldUnits([{ symbol: 'A', status: 'open', side: 'long', qty: 10, name: '가' }, { symbol: 'A', status: 'open', side: 'short', qty: 4 }, { symbol: 'A', status: 'closed', side: 'long', qty: 99 }, { symbol: 'B', status: 'plan', side: 'long', qty: 5 }, { symbol: 'C', status: 'open', side: 'long', qty: null }]);
  eq('일지의 보유 수량: 닫은 것과 계획은 빼고, 공매도는 마이너스', [...h], [['A', { qty: 6, noQty: false, name: '가' }], ['C', { qty: 0, noQty: true, name: 'C' }]]); }

// ---- 보유 수량 → 금액: 하나라도 모르면 비중을 내지 않는다
{ const held = PF.heldUnits([['A', 'long', 10], ['B', 'long', 30], ['C', 'long', null], ['D', 'short', 5], ['E', 'long', 4], ['E', 'short', 4]].map(([symbol, side, q]) => ({ symbol, side, qty: q, status: 'open' }))), L = (...a) => a.map(([symbol, price]) => ({ symbol, price }));
  eq('모두 알면 금액과 합계, 없거나 서로 지워진 것은 0', PF.heldAmounts(L(['A', 100], ['B', 20], ['E', NaN], ['F', NaN]), held), { amounts: [1000, 600, 0, 0], missing: [], total: 1600 });
  const m = PF.heldAmounts(L(['A', NaN], ['B', 20], ['C', 7], ['D', 9]), held); eq('환율을 모르거나 수량이 없거나 공매도면 까닭을 알림', m.missing, [{ symbol: 'A', why: 'price' }, { symbol: 'C', why: 'qty' }, { symbol: 'D', why: 'short' }]); check('그때는 합계를 내지 않음', Number.isNaN(m.total)); }
eq('금액의 통화 바꾸기: 환율이 없으면 바꾸지 않음', [PF.switchCash(5472000, 1 / 1317.78), PF.switchCash(5472000, NaN), PF.switchCash(100, 1 / 1400), PF.switchCash(4152, 1317.78)], [4152, null, 1, 5471423]); check('환율이 없으면 NaN 이 아니라 null', PF.switchCash(100, NaN) === null && PF.switchCash(100, 0) === null);
{ let worst = 0; for (const r of [1 / 1317.78, 0.0067, 0.03117, 0.0999, 0.1285, 0.95, 1.2743, 8.7963, 1317.78]) { const q = PF.quoteSide('가', '나', r), shown = Number(q.rate.toFixed(q.rate >= 100 ? 2 : 4)), back = q.one === '가' ? shown : 1 / shown; worst = Math.max(worst, Math.abs(back / r - 1)); } check('적힌 환율로 셈해도 0.1% 안에서 맞음(1원 = 0.0008달러는 5% 틀림)', worst < 1e-3, String(worst)); eq('작은 값은 거꾸로', [PF.quoteSide('원', '달러', 0.00076).one, PF.quoteSide('엔', '원', 8.8).one], ['달러', '엔']); }
eq('같은 까닭은 한 번만', PF.byReason([{ name: 'A', why: '끊김' }, { name: 'B', why: '없음' }, { name: 'C', why: '끊김' }]), [{ why: '끊김', names: ['A', 'C'] }, { why: '없음', names: ['B'] }]);
check('늦게 시작한 종목이 있거나 가장 긴 기간이면 기간을 늘리라고 하지 않음', /그 종목을 빼면/.test(V.moreDaysText(['가의 시세'], false)) && !/늘려 보세요/.test(V.moreDaysText(['가의 시세'], false) + V.moreDaysText([], true)) && /늘려 보세요/.test(V.moreDaysText([], false)));

// ---- 바구니에 넣기: 답이 늦게 오는 동안 다른 것을 또 넣어도 어느 것도 말없이 사라지지 않는다
const adding = async (plan, acts) => {
  const log = { basket: [], said: [], told: [], listed: [] }, wait = {}; let live = true;
  const { add, lookup } = V.basketAdder({ alive: () => live, price: (s) => new Promise((ok, no) => { (wait[s] = wait[s] || []).push(() => (plan[s] === undefined ? ok({ name: s }) : no(Object.assign(new Error('x'), { status: plan[s] })))); }), search: async (q) => ({ items: plan.found && plan.found[q] ? plan.found[q] : [] }), ready: (s) => !log.basket.includes(s), put: (s) => log.basket.push(s), say: (t) => log.said.push(t), list: (x) => log.listed.push(x.length), tell: (t) => log.told.push(t) });
  const settle = async () => { for (let i = 0; i < 20; i++) await null; }; for (const a of acts) { if (a === 'leave') live = false; else if (a[0] === '+') lookup(a.slice(1)); else wait[a].forEach((f) => f()); await settle(); } return log;
};
const addRun = async () => {
  const race = await adding({ ZZQQ8: 404 }, ['+ZZQQ8', '+TSLA', 'ZZQQ8', 'TSLA']); eq('없는 기호를 확인하는 사이에 넣은 종목이 들어감', [race.basket, race.told.length, /ZZQQ8/.test(race.told[0])], [['TSLA'], 1, true]);
  eq('잇달아 넣은 둘 다 들어감', (await adding({}, ['+AAPL', '+TSLA', 'TSLA', 'AAPL'])).basket, ['TSLA', 'AAPL']); eq('같은 것을 두 번 넣으면 한 번만', (await adding({}, ['+AAPL', '+AAPL', 'AAPL'])).basket, ['AAPL']);
  eq('잠깐 받지 못한 것(404 가 아님)은 넣음', (await adding({ AAPL: 502 }, ['+AAPL', 'AAPL'])).basket, ['AAPL']); const n = await adding({ APPLE: 404, found: { apple: [1, 2] } }, ['+apple', 'APPLE']); eq('기호가 없으면 이름으로 찾아 고르게 함', [n.basket, n.listed], [[], [2]]);
  eq('화면을 떠난 뒤에는 넣지 않음', (await adding({}, ['+AAPL', 'leave', 'AAPL'])).basket, []);
};
await addRun();

fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
if (fail) throw new Error(`실패 ${fail}건`);
