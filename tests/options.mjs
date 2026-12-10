// 옵션 계산 검산. 실행: jsc -m tests/options.mjs  (stock_dashboard 폴더에서. 견본 응답 파일을 읽으므로 jsc 로 돌린다)
import * as O from '../web/js/lib/options.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [], infos = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const nearAbs = (a, b, tol) => Math.abs(a - b) <= tol;
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n')[0] : ''}`); } };
const info = (text) => infos.push(text);
const read = (p) => { if (typeof readFile === 'function') return readFile(p); throw new Error('견본 파일을 읽지 못했습니다(jsc 로 실행하세요)'); };
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const f2 = (v, d = 2) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(d));
const pc = (v, d = 2) => (v == null || !Number.isFinite(v) ? '-' : `${(v * 100).toFixed(d)}%`);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

// 이론값으로 만든 옵션 줄(호가 중간값이 이론값과 같게)
function synthRows({ S, T, r = 0, q = 0, vol, strikes, expiry = '2027-01-15', oi = () => [100, 100], volume = () => [10, 10] }) {
  return strikes.map((k, i) => {
    const s = typeof vol === 'function' ? vol(k) : vol, c = O.bsPrice('call', S, k, T, r, q, s), p = O.bsPrice('put', S, k, T, r, q, s), [co, po] = oi(k, i), [cv, pv] = volume(k, i);
    return { e: expiry, k, c: [c, c * 0.99, c * 1.01, cv, co], p: [p, p * 0.99, p * 1.01, pv, po] };
  });
}
const range = (a, b, step) => { const o = []; for (let v = a; v <= b + 1e-9; v += step) o.push(round(v, 6)); return o; };

// ---------------------------------------------------------------- 정규분포
section('정규분포', () => {
  const known = [[0, 0.5], [0.5, 0.6914624612740131], [1, 0.8413447460685429], [1.96, 0.9750021048517795], [2, 0.9772498680518208], [3, 0.9986501019683699],
    [-1, 0.15865525393145707], [-1.96, 0.024997895148220435], [-3, 0.0013498980316300946], [-5, 2.866515718791939e-7]];
  for (const [x, v] of known) check(`누적분포 N(${x})`, nearAbs(O.normCdf(x), v, 1e-13), `${O.normCdf(x)} / ${v}`);
  // 수치 적분(심프슨)과 견주기
  const simpson = (x, n = 40000) => { const a = -12, hh = (x - a) / n; let s = O.normPdf(a) + O.normPdf(x); for (let i = 1; i < n; i++) s += O.normPdf(a + i * hh) * (i % 2 ? 4 : 2); return (s * hh) / 3; };
  let worst = 0;
  for (const x of [-4, -2.5, -1.2, -0.3, 0.1, 0.7693, 1.5, 2.2, 3.7, 6]) worst = Math.max(worst, Math.abs(O.normCdf(x) - simpson(x)));
  check('누적분포를 수치 적분과 견줌', worst < 1e-11, `가장 큰 차이 ${worst}`);
  let sym = 0, mono = true, prev = -1;
  for (let x = -9; x <= 9; x += 0.137) { sym = Math.max(sym, Math.abs(O.normCdf(x) + O.normCdf(-x) - 1)); const v = O.normCdf(x); if (v < prev) mono = false; prev = v; }
  check('N(x) + N(-x) = 1', sym < 1e-14, String(sym)); check('누적분포는 줄어들지 않음', mono);
  check('끝값', O.normCdf(-40) === 0 && O.normCdf(40) === 1 && O.normCdf(Infinity) === 1 && O.normCdf(-Infinity) === 0 && Number.isNaN(O.normCdf(NaN)));
  check('7.07 앞뒤(식이 바뀌는 곳)가 이어짐', Math.abs(O.normCdf(-7.0710678) - O.normCdf(-7.0710679)) < 1e-18 && O.normCdf(-7.2) > 0 && O.normCdf(-7.2) < O.normCdf(-7.0));
  info(`정규분포 누적함수: 알려진 값 ${known.length}개와 1e-13 안에서 같음, 수치 적분과 가장 큰 차이 ${worst.toExponential(2)}`);
});

// ---------------------------------------------------------------- 블랙-숄즈 가격
section('교과서 값', () => {
  // Hull 의 예: S=42, K=40, r=10%, 변동성 20%, 6개월, 배당 없음 → 콜 4.76, 풋 0.81
  const c = O.bsPrice('call', 42, 40, 0.5, 0.10, 0, 0.20), p = O.bsPrice('put', 42, 40, 0.5, 0.10, 0, 0.20), g = O.bsGreeks('call', 42, 40, 0.5, 0.10, 0, 0.20);
  check('콜 4.76', round(c, 2) === 4.76, String(c)); check('풋 0.81', round(p, 2) === 0.81, String(p));
  check('콜 델타 N(d1) = 0.7791', round(g.delta, 4) === 0.7791, String(g.delta));
  const d1 = (Math.log(42 / 40) + (0.10 + 0.02) * 0.5) / (0.2 * Math.sqrt(0.5));
  check('d1 = 0.7693', round(d1, 4) === 0.7693 && near(g.delta, O.normCdf(d1), 1e-12));
  info(`교과서 값(S=42, K=40, r=10%, 변동성 20%, 6개월): 콜 ${c.toFixed(4)} (4.76), 풋 ${p.toFixed(4)} (0.81), 콜 델타 ${g.delta.toFixed(4)} (0.7791)`);
  // 배당 수익률이 있는 예(Hull 의 지수 옵션): S=930, K=900, r=8%, q=3%, 변동성 20%, 2개월 → 콜 51.83
  const ci = O.bsPrice('call', 930, 900, 2 / 12, 0.08, 0.03, 0.20);
  check('배당 수익률이 있는 콜 51.83', round(ci, 2) === 51.83, String(ci));
  info(`배당 수익률이 있는 예(S=930, K=900, r=8%, q=3%, 변동성 20%, 2개월): 콜 ${ci.toFixed(4)} (51.83)`);
  // 통화 옵션의 예(Hull): S=1.6, K=1.6, r=8%, 상대 금리 11%, 변동성 14.1%, 4개월 → 콜 0.0430 (자릿수 확인용)
  const cf = O.bsPrice('call', 1.6, 1.6, 4 / 12, 0.08, 0.11, 0.141);
  check('수익률이 금리보다 큰 경우에도 값이 나옴', cf > 0.04 && cf < 0.046, String(cf));
});

section('풋-콜 패리티', () => {
  let worst0 = 0, worstQ = 0, n = 0;
  for (const S of [20, 100, 349.04, 5000]) for (const m of [0.6, 0.9, 1, 1.1, 1.6]) for (const T of [1 / 365, 0.03, 0.5, 2]) for (const vol of [0.05, 0.25, 0.9]) for (const r of [0, 0.045]) {
    const K = S * m;
    const c0 = O.bsPrice('call', S, K, T, r, 0, vol), p0 = O.bsPrice('put', S, K, T, r, 0, vol);
    worst0 = Math.max(worst0, Math.abs(c0 - p0 - (S - K * Math.exp(-r * T))) / S);
    const q = 0.031, c1 = O.bsPrice('call', S, K, T, r, q, vol), p1 = O.bsPrice('put', S, K, T, r, q, vol);
    worstQ = Math.max(worstQ, Math.abs(c1 - p1 - (S * Math.exp(-q * T) - K * Math.exp(-r * T))) / S); n++;
    if (!(c0 >= 0 && p0 >= 0 && c1 >= 0 && p1 >= 0)) check('가격은 0 이상', false, `${S} ${K} ${T} ${vol}`);
  }
  check('패리티(배당 없음): 콜 - 풋 = S - K·e^(-rT)', worst0 < 1e-12, String(worst0));
  check('패리티(배당 수익률 3.1%): 콜 - 풋 = S·e^(-qT) - K·e^(-rT)', worstQ < 1e-12, String(worstQ));
  info(`풋-콜 패리티: ${n}가지 조합, 가장 큰 어긋남(현재가 대비) 배당 없음 ${worst0.toExponential(2)}, 배당 있음 ${worstQ.toExponential(2)}`);
  // 가장자리
  check('변동성 0: 선도 가격 기준 내재가치', near(O.bsPrice('call', 100, 90, 1, 0.05, 0.02, 0), 100 * Math.exp(-0.02) - 90 * Math.exp(-0.05)) && O.bsPrice('put', 100, 90, 1, 0.05, 0.02, 0) === 0);
  check('만기가 지남: 내재가치', O.bsPrice('call', 100, 90, 0, 0.05, 0, 0.3) === 10 && O.bsPrice('put', 100, 90, 0, 0.05, 0, 0.3) === 0 && O.bsPrice('put', 80, 90, -1, 0.05, 0, 0.3) === 10);
  check('잘못된 입력은 NaN', Number.isNaN(O.bsPrice('call', -1, 90, 1, 0, 0, 0.2)) && Number.isNaN(O.bsPrice('call', 100, 0, 1, 0, 0, 0.2)) && Number.isNaN(O.bsPrice('call', 100, 90, NaN, 0, 0, 0.2)));
  check('변동성이 커지면 값도 커짐', O.bsPrice('call', 100, 100, 0.5, 0.03, 0, 0.3) > O.bsPrice('call', 100, 100, 0.5, 0.03, 0, 0.2) && O.bsPrice('put', 100, 100, 0.5, 0.03, 0, 0.3) > O.bsPrice('put', 100, 100, 0.5, 0.03, 0, 0.2));
});

// ---------------------------------------------------------------- 그리스 값
section('그리스 값을 수치 미분과 견줌', () => {
  let worst = { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0 }, n = 0;
  for (const type of ['call', 'put']) for (const [S, K, T, r, q, v] of [[100, 100, 0.25, 0.04, 0.01, 0.3], [349.04, 350, 0.03, 0.04, 0.004, 0.26], [42, 40, 0.5, 0.1, 0, 0.2], [100, 130, 1.5, 0.03, 0.02, 0.45], [100, 75, 0.1, 0.05, 0, 0.6]]) {
    const g = O.bsGreeks(type, S, K, T, r, q, v), P = (s = S, t = T, vv = v, rr = r) => O.bsPrice(type, s, K, t, rr, q, vv), hS = S * 1e-4, hT = 1e-6, hV = 1e-5, hR = 1e-6;
    const fd = { delta: (P(S + hS) - P(S - hS)) / (2 * hS), gamma: (P(S + hS) - 2 * P() + P(S - hS)) / (hS * hS), theta: -(P(S, T + hT) - P(S, T - hT)) / (2 * hT) / 365,
      vega: (P(S, T, v + hV) - P(S, T, v - hV)) / (2 * hV) / 100, rho: (P(S, T, v, r + hR) - P(S, T, v, r - hR)) / (2 * hR) / 100 };
    for (const k of Object.keys(fd)) worst[k] = Math.max(worst[k], Math.abs(g[k] - fd[k]) / Math.max(1e-6, Math.abs(fd[k])));
    n++;
    if (type === 'call') check(`콜 델타 0~1 (${S}/${K})`, g.delta > 0 && g.delta < 1); else check(`풋 델타 -1~0 (${S}/${K})`, g.delta < 0 && g.delta > -1);
    check(`감마·베가는 양수 (${type} ${S}/${K})`, g.gamma > 0 && g.vega > 0);
  }
  check('델타', worst.delta < 1e-6, String(worst.delta)); check('감마', worst.gamma < 1e-4, String(worst.gamma)); check('세타(하루치)', worst.theta < 1e-5, String(worst.theta));
  check('베가(1%p 당)', worst.vega < 1e-6, String(worst.vega)); check('로(1%p 당)', worst.rho < 1e-6, String(worst.rho));
  info(`그리스 값: ${n}가지 경우를 수치 미분과 견줌. 가장 큰 상대 차이 델타 ${worst.delta.toExponential(1)}, 감마 ${worst.gamma.toExponential(1)}, 세타 ${worst.theta.toExponential(1)}, 베가 ${worst.vega.toExponential(1)}`);
  const gc = O.bsGreeks('call', 100, 105, 0.4, 0.03, 0.015, 0.28), gp = O.bsGreeks('put', 100, 105, 0.4, 0.03, 0.015, 0.28);
  check('콜 델타 - 풋 델타 = e^(-qT)', near(gc.delta - gp.delta, Math.exp(-0.015 * 0.4), 1e-12));
  check('콜·풋의 감마·베가는 같음', near(gc.gamma, gp.gamma, 1e-12) && near(gc.vega, gp.vega, 1e-12));
  check('등가 옵션의 세타는 음수(시간이 가면 값이 줄어듦)', gc.theta < 0 && O.bsGreeks('put', 100, 100, 0.4, 0.03, 0, 0.28).theta < 0);
  check('만기가 지났거나 변동성이 0 이면 그리스 값 없음', Number.isNaN(O.bsGreeks('call', 100, 100, 0, 0.03, 0, 0.2).delta) && Number.isNaN(O.bsGreeks('call', 100, 100, 1, 0.03, 0, 0).gamma));
});

// ---------------------------------------------------------------- 내재 변동성
section('내재 변동성 왕복', () => {
  let worstVol = 0, worstPx = 0, n = 0, skipped = 0;
  for (const type of ['call', 'put']) for (const S of [50, 349.04]) for (const m of [0.7, 0.9, 0.97, 1, 1.03, 1.1, 1.4]) for (const T of [2 / 365, 0.03, 0.25, 1.5]) for (const vol of [0.08, 0.2, 0.45, 1.2]) for (const [r, q] of [[0.04, 0], [0.045, 0.02]]) {
    const K = S * m, px = O.bsPrice(type, S, K, T, r, q, vol), iv = O.impliedVol(type, px, S, K, T, r, q);
    const vega = O.bsGreeks(type, S, K, T, r, q, vol).vega * 100;
    if (iv == null) { skipped++; if (vega > 1e-6 * S) check('풀 수 있어야 하는 값', false, `${type} S=${S} K=${K} T=${T} vol=${vol}`); continue; }
    worstPx = Math.max(worstPx, Math.abs(O.bsPrice(type, S, K, T, r, q, iv) - px) / S);
    if (vega > 1e-4 * S) { worstVol = Math.max(worstVol, Math.abs(iv - vol)); n++; }
  }
  check('가격 → 변동성 → 가격', worstPx < 1e-9, String(worstPx));
  check('가격 → 변동성: 처음 변동성이 나옴', worstVol < 1e-6, String(worstVol));
  info(`내재 변동성 왕복: ${n}가지(베가가 충분한 경우)에서 변동성 차이 가장 큰 값 ${worstVol.toExponential(2)}, 가격 차이(현재가 대비) ${worstPx.toExponential(2)}, 값이 너무 작아 풀 수 없던 경우 ${skipped}가지`);
  // 풀 수 없는 경우
  const lower = 100 * Math.exp(-0.01 * 0.5) - 90 * Math.exp(-0.05 * 0.5);
  check('선도 내재가치 이하면 null', O.impliedVol('call', lower - 0.01, 100, 90, 0.5, 0.05, 0.01) === null && O.impliedVol('call', lower, 100, 90, 0.5, 0.05, 0.01) === null);
  check('가질 수 있는 가장 큰 값 이상이면 null', O.impliedVol('call', 100, 100, 90, 0.5, 0.05, 0) === null && O.impliedVol('put', 90, 100, 90, 0.5, 0.05, 0) === null);
  check('값이 없거나 0 이면 null', O.impliedVol('call', null, 100, 90, 0.5) === null && O.impliedVol('call', 0, 100, 110, 0.5) === null && O.impliedVol('call', NaN, 100, 110, 0.5) === null && O.impliedVol('put', 3, 100, 110, 0) === null);
  check('내재가치 바로 위 값은 풀림', O.impliedVol('call', lower + 0.05, 100, 90, 0.5, 0.05, 0.01) > 0);
  // 시세용: 내재가치보다 작으면 null
  check('시세가 내재가치보다 작으면 null (풋 K=110, S=100, 값 9.9)', O.quoteIv('put', 9.9, 100, 110, 0.5, 0.05, 0) === null);
  check('시세가 내재가치 이상이면 값이 나옴', O.quoteIv('put', 10.2, 100, 110, 0.5, 0.05, 0) > 0 && O.quoteIv('call', 3, 100, 100, 0.25, 0.04, 0) > 0);
  // 호가 중간값 고르기
  const m1 = O.quoteMid([5.85, 5.75, 5.95, 10, 20]), m2 = O.quoteMid([0.01, null, 0.01, 0, 5]), m3 = O.quoteMid([null, null, null, null, null]), m4 = O.quoteMid([1.2, 1.0, 0, 1, 1]), m5 = O.quoteMid([null, 0, 0.05, 0, 0]);
  check('매수·매도호가가 다 있으면 중간값', near(m1.price, 5.85) && m1.src === 'mid' && near(m1.spread, 0.2));
  check('매수호가가 없으면 체결가', m2.price === 0.01 && m2.src === 'last');
  check('아무 값도 없으면 null', m3.price === null && m3.src === null && O.quoteMid(null).price === null);
  check('매도호가가 0 이면 체결가', m4.price === 1.2 && m4.src === 'last');
  check('매수호가 0, 매도호가 0.05 → 중간 0.025', near(m5.price, 0.025) && m5.src === 'mid');
  // 한쪽 호가만 있을 때: 그 호가를 벗어난 옛 체결가는 쓰지 않는다
  const c1 = O.quoteMid([0.11, null, 0.01]), c2 = O.quoteMid([1.4, null, 1.5]), c3 = O.quoteMid([1.0, 2.0, null]), c4 = O.quoteMid([null, null, 0.4]);
  check('체결가 0.11, 매도호가 0.01 → 0.01(체결가로 침)', c1.price === 0.01 && c1.src === 'last' && c1.capped === 'ask' && c1.spread === null);
  check('체결가가 매도호가보다 낮으면 그대로', c2.price === 1.4 && c2.src === 'last' && c2.capped === null);
  check('매도호가가 없고 체결가가 매수호가보다 낮으면 매수호가', c3.price === 2 && c3.src === 'last' && c3.capped === 'bid');
  check('체결가가 없으면 한쪽 호가만으로 값을 만들지 않음', c4.price === null && c4.src === null);
  check('한쪽 호가뿐인 줄은 패리티 기준 가격에 들어가지 않음', O.impliedForward([{ k: 100, c: [3, 2.9, 3.1, 0, 0], p: [2.9, null, 2.9, 0, 0] }], { spot: 100, T: 0.1 }) === null);
});

// ---------------------------------------------------------------- 시각
section('만기까지 남은 시간', () => {
  check('겨울 만기 16:00 = 21:00 UTC', O.expiryTs('2026-12-18') === Date.UTC(2026, 11, 18, 21, 0) / 1000);
  check('여름 만기 16:00 = 20:00 UTC', O.expiryTs('2026-06-19') === Date.UTC(2026, 5, 19, 20, 0) / 1000);
  check('잘못된 날짜는 NaN', Number.isNaN(O.expiryTs('2026/12/18')) && Number.isNaN(O.expiryTs(null)));
  // 2026년: 3월 8일 ~ 11월 1일, 2027년: 3월 14일 ~ 11월 7일
  check('서머타임 시작(2026-03-08 07:00 UTC)', !O.isUsDst(Date.UTC(2026, 2, 8, 6, 59) / 1000) && O.isUsDst(Date.UTC(2026, 2, 8, 7, 0) / 1000));
  check('서머타임 끝(2026-11-01 06:00 UTC)', O.isUsDst(Date.UTC(2026, 10, 1, 5, 59) / 1000) && !O.isUsDst(Date.UTC(2026, 10, 1, 6, 0) / 1000));
  check('서머타임 2027년(3월 14일, 11월 7일)', !O.isUsDst(Date.UTC(2027, 2, 13, 12) / 1000) && O.isUsDst(Date.UTC(2027, 2, 14, 12) / 1000) && O.isUsDst(Date.UTC(2027, 10, 6, 12) / 1000) && !O.isUsDst(Date.UTC(2027, 10, 7, 12) / 1000));
  check('만기일이 서머타임 바뀌는 주에 있어도 맞음', O.expiryTs('2027-03-12') === Date.UTC(2027, 2, 12, 21, 0) / 1000 && O.expiryTs('2027-03-19') === Date.UTC(2027, 2, 19, 20, 0) / 1000);
  const asOf = O.parseAsOf('DEC 7, 2026 3:57 PM ET');
  check('시세 시각 읽기(겨울)', asOf === Date.UTC(2026, 11, 7, 20, 57) / 1000, String(asOf));
  check('시세 시각 읽기(여름, 오전)', O.parseAsOf('Jun 5, 2026 10:05 AM ET') === Date.UTC(2026, 5, 5, 14, 5) / 1000);
  check('시세 시각 읽기(정오·자정)', O.parseAsOf('Jan 4, 2027 12:30 PM ET') === Date.UTC(2027, 0, 4, 17, 30) / 1000 && O.parseAsOf('Jan 4, 2027 12:30 AM ET') === Date.UTC(2027, 0, 4, 5, 30) / 1000);
  check('시각이 없으면 16:00 으로', O.parseAsOf('Dec 7, 2026') === Date.UTC(2026, 11, 7, 21, 0) / 1000);
  check('못 읽으면 null', O.parseAsOf('') === null && O.parseAsOf(null) === null && O.parseAsOf('어제') === null);
  const T = O.yearsToExpiry('2026-12-18', asOf);
  check('남은 시간(년) = 11일 3분 / 365일', near(T, (11 * 86400 + 180) / (365 * 86400), 1e-12), String(T));
  check('만기가 지나면 1시간으로', near(O.yearsToExpiry('2026-12-04', asOf), 3600 / (365 * 86400), 1e-12) && near(O.yearsToExpiry('2026-12-07', asOf + 600), 3600 / (365 * 86400), 1e-12));
  check('만기 3분 전도 1시간으로', near(O.yearsToExpiry('2026-12-07', asOf), 3600 / (365 * 86400), 1e-12));
  check('남은 일수', O.daysToExpiry('2026-12-18', asOf) === 11 && O.daysToExpiry('2026-12-07', asOf) === 0 && O.daysToExpiry('2027-01-15', asOf) === 39 && O.daysToExpiry('2026-12-06', asOf) === -1);
  check('남은 일수는 미국 동부 날짜 기준(UTC 로는 다음 날 새벽)', O.daysToExpiry('2026-12-18', Date.UTC(2026, 11, 8, 3, 0) / 1000) === 11);
});

section('쉬는 날과 시세 시각', () => {
  // 뉴욕증권거래소가 알린 쉬는 날(2026, 2027)과 규칙으로 낸 2028
  const closed = ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
    '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
    '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19', '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25'];
  const is = (s) => { const [y, m, d] = s.split('-').map(Number); return O.isUsMarketHoliday(y, m, d); };
  check('쉬는 날 29일을 모두 맞힘', closed.every(is), closed.filter((s) => !is(s)).join(' '));
  let n = 0; for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2029, 0, 1); t += 86400000) { const d = new Date(t); if (O.isUsMarketHoliday(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())) n++; }
  check('2026~2028년에 그 29일 말고는 쉬는 날이 없음', n === closed.length, String(n));
  check('새해 첫날이 토요일이면 앞 금요일은 연다(2027-12-31), 주말은 따로 본다', !is('2027-12-31') && !is('2026-07-04') && !is('2026-12-24') && !is('2026-07-06'));
  const u = (y, mo, d, hh, mi = 0, ss = 0) => Date.UTC(y, mo - 1, d, hh, mi, ss) / 1000;
  check('장중: 받은 시각에서 15분 앞', O.lastQuoteTs(u(2026, 12, 7, 20, 57, 16)) === u(2026, 12, 7, 20, 42, 16) && O.lastQuoteTs(u(2026, 7, 6, 14, 0)) === u(2026, 7, 6, 13, 45));
  check('장이 끝난 뒤: 그날 16:00', O.lastQuoteTs(u(2026, 12, 7, 21, 25)) === u(2026, 12, 7, 21, 0) && O.lastQuoteTs(u(2026, 12, 8, 3, 0)) === u(2026, 12, 7, 21, 0));
  check('장이 열리기 전: 앞 거래일 16:00', O.lastQuoteTs(u(2026, 12, 8, 13, 0)) === u(2026, 12, 7, 21, 0) && O.lastQuoteTs(u(2026, 12, 8, 14, 40)) === u(2026, 12, 7, 21, 0));
  check('주말: 금요일 16:00', O.lastQuoteTs(u(2026, 12, 12, 15, 0)) === u(2026, 12, 11, 21, 0) && O.lastQuoteTs(u(2026, 12, 14, 2, 0)) === u(2026, 12, 11, 21, 0));
  check('쉬는 날(성탄절 금요일): 일찍 닫은 목요일 13:00', O.lastQuoteTs(u(2026, 12, 25, 16, 0)) === u(2026, 12, 24, 18, 0) && O.lastQuoteTs(u(2026, 12, 28, 13, 0)) === u(2026, 12, 24, 18, 0));
  check('쉬는 날 다음 월요일 장 열리기 전(7월 6일 9:40): 7월 2일 16:00(서머타임)', O.lastQuoteTs(u(2026, 7, 6, 13, 40)) === u(2026, 7, 2, 20, 0));
  check('값이 없으면 NaN', Number.isNaN(O.lastQuoteTs(null)));
});

section('일찍 닫는 날(13:00)', () => {
  const u = (y, mo, d, hh, mi = 0) => Date.UTC(y, mo - 1, d, hh, mi) / 1000;
  // 뉴욕증권거래소가 알린 일찍 닫는 날(2024~2027)과 달력으로 확인한 2028
  const early = ['2024-07-03', '2024-11-29', '2024-12-24', '2025-07-03', '2025-11-28', '2025-12-24', '2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03', '2028-11-24'], found = [];
  for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2029, 0, 1); t += 86400000) { const d = new Date(t); if (O.usCloseMinutes(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) !== 960) found.push(d.toISOString().slice(0, 10)); }
  check('2024~2028년의 일찍 닫는 날이 이 11일뿐(쉬는 날인 2026-07-03, 2027-12-24 는 아님)', found.join() === early.join(), found.join(' '));
  check('만기: 2026-12-24 는 18:00 UTC, 2026-11-27 도 18:00 UTC, 여름 2028-07-03 은 17:00 UTC', O.expiryTs('2026-12-24') === u(2026, 12, 24, 18) && O.expiryTs('2026-11-27') === u(2026, 11, 27, 18) && O.expiryTs('2028-07-03') === u(2028, 7, 3, 17));
  const noon = u(2026, 12, 24, 16, 45);   // 뉴욕 11:45 → 만기까지 1시간 15분
  check('그날 만기 옵션의 남은 시간은 1시간 15분', near(O.yearsToExpiry('2026-12-24', noon), 4500 / (365 * 86400), 1e-12));
  check('변동성 25%로 만든 값에서 25%가 되나옴', nearAbs(O.impliedVol('call', O.bsPrice('call', 350, 350, 4500 / (365 * 86400), 0.04, 0, 0.25), 350, 350, O.yearsToExpiry('2026-12-24', noon), 0.04, 0), 0.25, 1e-6));
  check('13:15 뒤에 받으면 호가는 13:00 것', O.lastQuoteTs(u(2026, 12, 24, 18, 14)) === u(2026, 12, 24, 17, 59) && O.lastQuoteTs(u(2026, 12, 24, 18, 30)) === u(2026, 12, 24, 18) && O.lastQuoteTs(u(2026, 11, 27, 20)) === u(2026, 11, 27, 18));
  check('날짜만 적힌 시각은 그날 닫은 때로', O.parseAsOf('Dec 24, 2026') === u(2026, 12, 24, 18));
});

section('시각을 한국어로', () => {
  const ts = Date.UTC(2026, 11, 9, 15, 51) / 1000;   // 뉴욕 10:51, 한국은 다음 날 0:51
  check('겨울: 뉴욕 오전 10:51 = 한국 다음 날 오전 12:51', O.asOfKo('DEC 9, 2026 10:51 AM ET') === '뉴욕 12월 9일 오전 10:51(한국 12월 10일 오전 12:51)' && O.koTime(ts, 'us') === '12월 9일 오전 10:51', O.asOfKo('DEC 9, 2026 10:51 AM ET'));
  check('여름: 시차 13시간, 낮 12시는 오후 12:00', O.asOfKo('Jun 5, 2026 12:00 PM ET') === '뉴욕 6월 5일 오후 12:00(한국 6월 6일 오전 1:00)', O.asOfKo('Jun 5, 2026 12:00 PM ET'));
  check('날짜만 있으면 시각을 지어내지 않음', O.asOfKo('DEC 9, 2026') === '뉴욕 날짜 12월 9일(시각은 적혀 있지 않음)');
  check('못 읽으면 받은 글 그대로, 없으면 빈 글', O.asOfKo('어제') === '어제' && O.asOfKo('') === '' && O.asOfKo(null) === '' && O.koTime(NaN) === '-');
});

// ---------------------------------------------------------------- 맥스 페인과 만기 집계
section('맥스 페인', () => {
  // 손으로 계산: 행사가 90/100/110, 콜 미결제 10/20/30, 풋 미결제 30/20/10
  //  90 에서 끝나면: 콜 0, 풋 (100-90)x20 + (110-90)x10 = 400  → 400 x 100주 = 40,000
  // 100 에서 끝나면: 콜 (100-90)x10 = 100, 풋 (110-100)x10 = 100 → 20,000
  // 110 에서 끝나면: 콜 (110-90)x10 + (110-100)x20 = 400, 풋 0 → 40,000
  const chain = [{ k: 90, c: { oi: 10 }, p: { oi: 30 } }, { k: 100, c: { oi: 20 }, p: { oi: 20 } }, { k: 110, c: { oi: 30 }, p: { oi: 10 } }];
  const mp = O.maxPain(chain, 101);
  check('작은 예: 100', mp.strike === 100 && mp.payout === 20000, JSON.stringify(mp));
  check('작은 예: 행사가별 지급액 40,000 / 20,000 / 40,000', mp.table.map((x) => x.payout).join() === '40000,20000,40000');
  // 치우친 예: 콜 미결제 50/0/0, 풋 0/0/5 → 90: 풋 (110-90)x5 = 100, 100: 콜 500 + 풋 50 = 550, 110: 콜 1000
  const mp2 = O.maxPain([{ k: 90, c: { oi: 50 }, p: { oi: 0 } }, { k: 100, c: { oi: 0 }, p: { oi: 0 } }, { k: 110, c: { oi: 0 }, p: { oi: 5 } }], 100);
  check('치우친 예: 90', mp2.strike === 90 && mp2.payout === 10000, JSON.stringify(mp2 && mp2.table));
  check('미결제약정이 없으면 null', O.maxPain([{ k: 90, c: { oi: 0 }, p: { oi: null } }], 90) === null && O.maxPain([], 90) === null);
  // 값이 같으면 현재가에 가까운 쪽: 콜 미결제 0/0/0, 풋 0/0/0 과 달리 한쪽만 있을 때 90·100 이 같은 값
  const tie = O.maxPain([{ k: 90, c: { oi: 0 }, p: { oi: 0 } }, { k: 100, c: { oi: 0 }, p: { oi: 0 } }, { k: 110, c: { oi: 7 }, p: { oi: 0 } }], 104);
  check('값이 같으면 현재가에 가까운 행사가', tie.strike === 100 && tie.payout === 0, JSON.stringify(tie));
});

section('만기 집계', () => {
  const S = 100, T = 30 / 365, r = 0.04, q = 0.01, vol = 0.25, strikes = range(70, 130, 2.5);
  const rows = synthRows({ S, T, r, q, vol, strikes, oi: (k) => [k >= 100 ? 300 : 50, k <= 100 ? 200 : 40], volume: (k) => [20, 30] });
  const chain = O.enrichChain(rows, { spot: S, T, r, q }), sum = O.summarizeExpiry(chain, { spot: S, T });
  check('행사가 오름차순, 줄 수 유지', chain.length === strikes.length && chain.every((x, i) => !i || x.k > chain[i - 1].k));
  check('모든 줄의 내재 변동성이 넣은 변동성과 같음', chain.every((x) => (x.c.iv == null || nearAbs(x.c.iv, vol, 2e-4)) && (x.p.iv == null || nearAbs(x.p.iv, vol, 2e-4))));
  check('등가 줄 = 100, 변동성 = 25%', sum.atm.k === 100 && nearAbs(sum.atm.iv, vol, 1e-6) && sum.atm.nearest === true);
  const nCall = strikes.filter((k) => k >= 100).length, nPut = strikes.filter((k) => k <= 100).length;
  check('미결제약정 합', sum.callOi === nCall * 300 + (strikes.length - nCall) * 50 && sum.putOi === nPut * 200 + (strikes.length - nPut) * 40);
  check('거래량 합과 풋/콜 비율', sum.callVol === strikes.length * 20 && sum.putVol === strikes.length * 30 && near(sum.pcrVol, 1.5) && near(sum.pcrOi, sum.putOi / sum.callOi));
  check('변동성으로 본 예상 변동 폭 = S·σ·√T', near(sum.moveSigma, S * vol * Math.sqrt(T), 1e-6) && near(sum.moveSigmaPct, vol * Math.sqrt(T), 1e-6));
  check('스트래들 값 = 등가 콜 + 풋', near(sum.moveStraddle, O.bsPrice('call', S, 100, T, r, q, vol) + O.bsPrice('put', S, 100, T, r, q, vol), 1e-9));
  check('스트래들 값은 S·σ·√T 의 약 0.8배', sum.moveStraddle / sum.moveSigma > 0.75 && sum.moveStraddle / sum.moveSigma < 0.85, String(sum.moveStraddle / sum.moveSigma));
  check('맥스 페인은 행사가 가운데 하나', strikes.includes(sum.maxPain) && sum.maxPain === 100, String(sum.maxPain));
  check('내가격 표시', chain.find((x) => x.k === 90).c.itm && !chain.find((x) => x.k === 90).p.itm && chain.find((x) => x.k === 110).p.itm && !chain.find((x) => x.k === 110).c.itm);
  check('가장 가까운 행사가', O.nearestIndex(chain, 101.2) === strikes.indexOf(100) && O.nearestIndex(chain, 101.3) === strikes.indexOf(102.5) && O.nearestIndex([], 5) === -1);
  // 등가 줄에 호가가 없으면 옆 줄을 쓴다
  const holed = rows.map((x) => (x.k === 100 ? { ...x, c: [null, null, null, 0, 0], p: [null, null, null, 0, 0] } : x));
  const a2 = O.atmRow(O.enrichChain(holed, { spot: S, T, r, q }), S);
  check('등가 줄이 비면 가장 가까운 다음 줄', a2 && (a2.k === 97.5 || a2.k === 102.5) && a2.nearest === false && nearAbs(a2.iv, vol, 2e-4));
  check('아무 값도 없으면 null', O.atmRow(O.enrichChain([{ e: 'x', k: 100, c: [], p: [] }], { spot: S, T, r, q }), S) === null && O.summarizeExpiry([], { spot: S, T }).atm === null);
  const w = O.strikeWindow(100, 0.25, T);
  check('그림 범위: 표준편차 3배(적어도 ±8%)', near(w[0], 100 * Math.exp(-3 * 0.25 * Math.sqrt(T)), 1e-9) && near(w[1], 100 * Math.exp(3 * 0.25 * Math.sqrt(T)), 1e-9) && near(O.strikeWindow(100, null, T)[1], 100 * Math.exp(0.08), 1e-9));
});

// ---------------------------------------------------------------- 호가 폭으로 본 믿을 만한 정도
section('내재 변동성을 믿을 만한가(호가 폭)', () => {
  const S = 100, T = 30 / 365, r = 0.04, q = 0.01;
  // 호가 폭의 절반을 변동성 단위로 half 만큼 되게 만든 한 줄(중간값은 이론값 그대로)
  const rowWith = (k, vol, half, type = 'call') => {
    const p = O.bsPrice(type, S, k, T, r, q, vol), v = O.bsGreeks(type, S, k, T, r, q, vol).vega, d = half * v * 100, side = [p, p - d, p + d, 10, 100], empty = [null, null, null, null, null];
    return { e: 'x', k, c: type === 'call' ? side : empty, p: type === 'call' ? empty : side };
  };
  const one = (row, type = 'call') => { const x = O.enrichChain([row], { spot: S, T, r, q })[0]; return type === 'call' ? x.c : x.p; };
  const a = one(rowWith(100, 0.25, 0.01));
  check('호가 폭 절반이 ±1%p 가 되게 만들면 band = 0.01', a.iv != null && nearAbs(a.iv, 0.25, 1e-6) && nearAbs(a.band, 0.01, 2e-5) && O.ivReliable(a), JSON.stringify([a.iv, a.band]));
  // band 는 "매도호가로 푼 변동성 − 매수호가로 푼 변동성"의 절반과 거의 같아야 한다
  const lo = O.impliedVol('call', a.bid, S, 100, T, r, q), hi = O.impliedVol('call', a.ask, S, 100, T, r, q);
  check('band ≈ (매도호가 변동성 − 매수호가 변동성) / 2', near((hi - lo) / 2, a.band, 0.01), `${(hi - lo) / 2} / ${a.band}`);
  check('3%p 바로 아래는 믿을 만함, 바로 위는 아님(변동성 25%)', O.ivReliable(one(rowWith(100, 0.25, 0.029))) && !O.ivReliable(one(rowWith(100, 0.25, 0.031))));
  check('변동성이 높으면 그 10% 까지(80% → 8%p)', O.ivReliable(one(rowWith(100, 0.8, 0.07))) && !O.ivReliable(one(rowWith(100, 0.8, 0.09))));
  check('풋도 같은 기준', O.ivReliable(one(rowWith(95, 0.3, 0.02, 'put'), 'put')) && !O.ivReliable(one(rowWith(95, 0.3, 0.05, 'put'), 'put')));
  // 깊은 내가격: 값은 거의 내재가치라 호가가 조금만 벌어져도 변동성으로는 아주 넓다
  const deepP = O.bsPrice('call', S, 70, T, r, q, 0.25), deep = one({ e: 'x', k: 70, c: [deepP, deepP - 0.4, deepP + 0.4, 1, 10], p: [null, null, null, null, null] });
  check('깊은 내가격에 호가 폭 0.8 이면 믿기 어려움', !O.ivReliable(deep) && (deep.iv == null || deep.band > 1), JSON.stringify([deep.iv, deep.band]));
  const zeroBid = one({ e: 'x', k: 120, c: [0.05, 0, 0.1, 1, 10], p: [null, null, null, null, null] }), viaLast = one({ e: 'x', k: 100, c: [3, null, null, 1, 10], p: [null, null, null, null, null] });
  check('매수호가가 0 이면 값은 내도 믿을 만하다고 하지 않음', zeroBid.src === 'mid' && zeroBid.iv != null && !O.ivReliable(zeroBid));
  check('체결가로 계산한 값은 band 가 없고 믿을 만하다고 하지 않음', viaLast.src === 'last' && viaLast.iv != null && viaLast.band === null && !O.ivReliable(viaLast));
  check('값이 없으면 false', O.ivReliable(null) === false && O.ivReliable(one({ e: 'x', k: 100, c: [], p: [] })) === false);
  // 장이 끝난 뒤 매수호가가 매도호가보다 높게 남은 줄: 중간값을 쓰고, 폭은 크기만 본다
  const p0 = O.bsPrice('call', S, 100, T, r, q, 0.25), crossed = one({ e: 'x', k: 100, c: [p0, p0 + 0.05, p0 - 0.05, 1, 10], p: [null, null, null, null, null] }), normal = one({ e: 'x', k: 100, c: [p0, p0 - 0.05, p0 + 0.05, 1, 10], p: [null, null, null, null, null] });
  check('호가가 뒤집혀 있어도 중간값으로 계산', crossed.src === 'mid' && near(crossed.mid, p0, 1e-12) && crossed.spread < 0 && nearAbs(crossed.iv, 0.25, 1e-6));
  check('뒤집힌 호가의 band 는 같은 폭의 보통 호가와 같고 음수가 아님', crossed.band > 0 && near(crossed.band, normal.band, 1e-9) && O.ivReliable(crossed) && O.ivReliable(normal), JSON.stringify([crossed.band, normal.band]));
});

section('등가 줄: 넓은 호가는 표시하고 뺀다', () => {
  const S = 229.11, T = 9 / 365, r = 0.0424, q = 0.0178, none = [null, null, null, null, null];
  // WD-40 의 2026-12-18 만기에서 실제로 받은 줄(장이 끝난 뒤의 넓은 호가)
  const wd = O.enrichChain([{ k: 220, c: [11.92, 7.2, 14.2, 0, 4], p: [1.25, 0.6, 2.65, 0, 11] }, { k: 230, c: [9.1, 2.75, 6.1, 0, 18], p: [2.55, 3.3, 6.8, 0, 10] }, { k: 240, c: [1.09, 0.4, 1.2, 2, 20], p: [20.65, 8.2, 14.6, 0, 3] }], { spot: S, T, r, q });
  const a = O.atmRow(wd, S, T), iv = (type, px) => O.impliedVol(type, px, S, 230, T, r, q);
  check('값은 내되 믿기 어렵다고 알림(호가 폭)', a.k === 230 && a.iv > 0.2 && a.reliable === false && a.why === 'wide' && a.moveReliable === false && a.moveWhy === 'wide', JSON.stringify(a));
  const half = ((iv('call', 6.1) - iv('call', 2.75)) / 2 + (iv('put', 6.8) - iv('put', 3.3)) / 2) / 2;
  check('band 는 콜·풋 불확실성의 평균(매수호가·매도호가로 직접 푼 값과 견줌)', near(a.band, half, 0.02), `${a.band} / ${half}`);
  // 두 쪽의 폭이 뚜렷이 다를 때 band 는 큰 쪽이 아니라 평균이다(콜 5%, 풋 15% → 큰 쪽이면 평균의 1.5배). 기대값은 호가로 직접 푼 변동성
  const iv0 = (type, px) => O.impliedVol(type, px, 100, 100, T, 0, 0), m0 = O.bsPrice('call', 100, 100, T, 0, 0, 0.25), sideOf = (w) => [m0, m0 * (1 - w / 2), m0 * (1 + w / 2), 1, 1], un = O.atmRow(O.enrichChain([{ k: 100, c: sideOf(0.05), p: sideOf(0.15) }], { spot: 100, T, r: 0, q: 0 }), 100, T);
  const halfOf = (type, w) => (iv0(type, m0 * (1 + w / 2)) - iv0(type, m0 * (1 - w / 2))) / 2;
  check('폭이 5%와 15%로 다르면 band 는 둘의 평균', un.reliable && un.used.length === 2 && near(un.band, (halfOf('call', 0.05) + halfOf('put', 0.15)) / 2, 1e-4) && un.band < 0.7 * halfOf('put', 0.15), `${un.band} / ${halfOf('call', 0.05)} ${halfOf('put', 0.15)}`);
  check('콜+풋 값의 범위 = 매수호가 합 ~ 매도호가 합(6.05 ~ 12.90)', near(a.straddleLow, 6.05) && near(a.straddleHigh, 12.9) && near(a.straddle, 9.475));
  // 애플의 2026-12-09 만기에서 장이 끝난 뒤 실제로 받은 줄: 콜 호가는 뒤집히고(0.23/0.08) 풋은 넓다(0.29/0.51). 두 폭이 서로 지워져 좁아 보이면 안 된다
  const cross = O.atmRow(O.enrichChain([{ k: 352.5, c: [0.47, 0.23, 0.08, 1, 1], p: [0.5, 0.29, 0.51, 1, 1] }], { spot: 352.4, T: 1 / 8760, r, q: 0 }), 352.4, 1 / 8760);
  check('뒤집힌 호가와 넓은 호가가 서로 지워지지 않음', cross.moveReliable === false && cross.moveWhy === 'wide' && near(cross.straddleLow, 0.37) && near(cross.straddleHigh, 0.74), JSON.stringify(cross));
  // 이론값으로 만든 줄. share: 호가 폭 ÷ 중간값
  const row = (k, sc, sp, vol = 0.25) => { const c = O.bsPrice('call', 100, k, T, 0, 0, vol), p = O.bsPrice('put', 100, k, T, 0, 0, vol), side = (v, s) => (s == null ? none : [v, v * (1 - s / 2), v * (1 + s / 2), 1, 1]); return { k, c: side(c, sc), p: side(p, sp) }; };
  const atm = (rows, TT = T) => O.atmRow(O.enrichChain(rows, { spot: 100, T: TT, r: 0, q: 0 }), 100, TT);
  const in19 = atm([row(100, 0.19, 0.19)]), in21 = atm([row(100, 0.21, 0.21)]);
  check('호가 폭이 중간값의 19%면 쓰고 21%면 뺌', in19.reliable && in19.moveReliable && !in21.reliable && !in21.moveReliable);
  const oneSide = atm([row(100, 0.05, 0.6)]);
  check('한쪽만 좁으면 좁은 쪽만 쓰고, 콜+풋 값은 믿지 않음', oneSide.reliable && oneSide.used.join() === 'call' && nearAbs(oneSide.iv, 0.25, 1e-6) && !oneSide.moveReliable);
  // 100·√T·25% = 3.93 이 1표준편차. 바로 옆 100.5 는 그 1/4 안, 102.5 는 밖
  const beside = atm([row(100, 0.5, 0.5), row(100.5, 0.05, 0.05), row(102.5, 0.02, 0.02)]), far = atm([row(100, 0.5, 0.5), row(102.5, 0.02, 0.02)]);
  check('가장 가까운 줄이 넓으면 바로 옆의 좁은 줄을 씀', beside.k === 100.5 && beside.nearest === false && beside.reliable && beside.moveReliable);
  check('좁은 줄이 멀면 옮기지 않고 믿기 어렵다고 알림', far.k === 100 && !far.reliable);
  const off = atm([row(105, 0.02, 0.02)]);
  check('행사가가 현재가에서 반 표준편차 넘게 멀면 콜+풋 값을 믿지 않음', !off.moveReliable && off.moveWhy === 'far');
  const lastOnly = atm([{ k: 100, c: [1.6, null, null, 0, 0], p: [1.5, null, null, 0, 0] }]);
  check('체결가뿐이면 까닭은 last, 불확실성 크기는 모름', !lastOnly.reliable && lastOnly.why === 'last' && lastOnly.band === null && lastOnly.moveWhy === 'last');
  const term = O.termStructure([{ ...row(100, 0.5, 0.5), e: '2026-12-18' }, { ...row(100, 0.05, 0.05), e: '2027-01-15' }], { spot: 100, nowSec: Date.UTC(2026, 11, 9, 21) / 1000 });
  check('만기 구조에도 만기마다 넘겨줌', term.length === 2 && term[0].reliable === false && term[0].why === 'wide' && term[0].band > 0 && term[1].reliable === true && term[1].why === null && term[1].moveReliable === true);
});

// 콜만 좁고 풋이 모두 넓으면 콜의 변동성은 넓은 풋에서 나온 기준 가격에 딸려 틀어진다. 화면과 같은 차례(refPrice → enrichChain → summarizeExpiry)로 확인한다
section('한쪽만 쓸 때 기준 가격의 불확실성', () => {
  const S = 100, T = 30 / 365, r = 0.04, vol = 0.25, strikes = range(90, 110, 1);
  // 콜: 이론값 ±1%. 풋: 가운데가 이론값의 shift 배이고 매수호가는 그 절반, 매도호가는 1.5배
  const rows = (shift, tightAt = []) => strikes.map((k) => { const c = O.bsPrice('call', S, k, T, r, 0, vol), p = O.bsPrice('put', S, k, T, r, 0, vol), w = tightAt.includes(k) ? [p, p * 0.99, p * 1.01, 1, 1] : [p * shift, p * shift * 0.5, p * shift * 1.5, 1, 1]; return { e: '2027-01-15', k, c: [c, c * 0.99, c * 1.01, 1, 1], p: w }; });
  const run = (x) => { const ref = O.refPrice(x, { spot: S, T, r, q: 0 }), chain = O.enrichChain(x, { spot: ref.price, T, r, q: 0 }); return { ref, a: O.summarizeExpiry(chain, { spot: S, T, refErr: ref.err }).atm }; };
  for (const [shift, name] of [[0.7, '30% 낮으면'], [1.3, '30% 높으면']]) {
    const { ref, a } = run(rows(shift));
    check(`풋 가운데 값이 ${name}: 콜 변동성이 2%p 넘게 틀리고, 그 값을 믿을 만하다고 하지 않음`, a.used.join() === 'call' && Math.abs(a.iv - vol) > 0.02 && a.reliable === false && a.why === 'wide', JSON.stringify([ref.price, a.iv, a.band]));
    check(`풋 가운데 값이 ${name}: 실제로 틀린 크기가 ± 안에 듦`, Math.abs(a.iv - vol) <= a.band && Math.abs(ref.price - S) <= ref.err, `${Math.abs(a.iv - vol)} / ${a.band}, ${ref.price} ±${ref.err}`);
  }
  // 좁은 줄이 가까이에 셋 있으면 기준 가격은 그 줄들로만 낸다
  const some = run(rows(0.7, [97, 98, 104]));
  check('가까이에 콜·풋이 다 좁은 줄이 있으면 그것만으로 기준 가격을 냄', some.ref.n === 3 && near(some.ref.price, S, 1e-9) && some.ref.err < 0.1, JSON.stringify(some.ref));
  check('그때는 콜만 써도 25%가 나오고 믿을 만함', some.a.k === 100 && some.a.used.join() === 'call' && nearAbs(some.a.iv, vol, 1e-6) && some.a.reliable === true, JSON.stringify(some.a));
  // 불확실성은 쓴 줄의 호가 폭 절반 합: 100 한 줄이면 (콜 폭 + 풋 폭)/2
  const lone = [{ k: 100, c: [null, 2.9, 3.1, 1, 1], p: [null, 2.5, 3.1, 1, 1] }], f = O.impliedForward(lone, { spot: 100, T, r });
  check('선도 가격의 불확실성 = e^(rT)·(0.2 + 0.6)/2', near(f.err, Math.exp(r * T) * 0.4, 1e-9) && near(f.forward, 100 + Math.exp(r * T) * 0.2, 1e-9));
  check('현재가를 기준으로 쓰면 불확실성을 더하지 않음', O.refPrice(rows(0.7), { spot: S, T, r, q: 0, basis: 'spot' }).err === 0);
  // 만기 구조도 같은 길을 지난다
  const now = O.expiryTs('2027-01-15') - 30 * 86400, term = (x) => O.termStructure(x, { spot: S, nowSec: now, r, q: 0, basis: 'parity' })[0];
  check('만기 구조에서도 같은 판정', term(rows(0.7)).reliable === false && term(rows(0.7, [97, 98, 104])).reliable === true);
  // 두 쪽을 다 쓰면 기준 가격이 틀려도 평균에서 거의 지워지므로 더하지 않는다
  const both = O.enrichChain(synthRows({ S, T, r, vol, strikes }), { spot: S + 0.5, T, r, q: 0 }), b0 = O.atmRow(both, S, T), b1 = O.atmRow(both, S, T, 0.5);
  check('두 쪽을 다 쓰면 평균은 25% 근처이고 판정도 그대로', nearAbs(b1.iv, vol, 0.003) && b1.callIv < vol - 0.02 && b1.reliable && b0.band === b1.band && b1.refBand > 0.02, JSON.stringify([b0, b1]));
});

section('세타: 하루 뒤 값과의 차이', () => {
  const day = 1 / 365, one = (type, S, k, T, vol, r = 0, q = 0) => { const p = O.bsPrice(type, S, k, T, r, q, vol), side = [p, p, p, 1, 1], x = O.enrichChain([{ k, c: side, p: side }], { spot: S, T, r, q })[0]; return type === 'call' ? x.c : x.p; };
  let worst = 0, n = 0;
  for (const T of [1 / 8760, 0.3 * day, 0.9 * day, 1.25 * day, 3 * day, 20 * day]) for (const k of [340, 350, 352, 355, 365]) for (const type of ['call', 'put']) {
    const s = one(type, 352, k, T, 0.3); if (s.iv == null) continue;
    const timeValue = s.mid - Math.max(0, type === 'call' ? 352 - k : k - 352); worst = Math.max(worst, -s.theta - timeValue); n++;
    if (T <= day) check(`하루 안 남음(${k} ${type}): 남은 시간 가치가 모두 사라짐`, near(-s.theta, timeValue, 1e-6), `${s.theta} / ${timeValue}`);
  }
  check('세타는 남은 시간 가치를 넘지 않음(금리·배당 0)', n > 40 && worst < 1e-6, `${n} ${worst}`);
  const long = one('call', 352, 352, 200 * day, 0.3, 0.04, 0.004);
  check('만기가 길면 순간 세타와 거의 같음(1% 안)', near(long.theta, O.bsGreeks('call', 352, 352, 200 * day, 0.04, 0.004, 0.3).theta, 0.01));
});

section('배당 기록에서 낸 배당 수익률', () => {
  const d = (s, amount) => ({ t: Date.parse(`${s}T14:30:00Z`) / 1000, amount }), at = (s) => Date.parse(`${s}T21:00:00Z`) / 1000;
  const spy = [d('2024-12-20', 1.966), d('2025-03-21', 1.696), d('2025-06-20', 1.761), d('2025-09-19', 1.831), d('2025-12-19', 1.993), d('2026-03-20', 1.797), d('2026-06-18', 1.904), d('2026-09-18', 1.889)];
  const a = O.trailingYield(spy, 724.63, at('2026-12-09'));
  check('SPY: 마지막 4번 1.993+1.797+1.904+1.889 = 7.583', a.n === 4 && near(a.sum, 7.583, 1e-9) && near(a.yield, 7.583 / 724.63, 1e-9), JSON.stringify(a));
  // 2026-12-18 배당락 직후: 365일 안에는 다섯 번이 들지만 네 번만 세야 한다
  const b = O.trailingYield([...spy, d('2026-12-18', 2)], 724.63, at('2026-12-18'));
  check('배당락일이 하루 당겨져도 다섯 번 세지 않음', b.n === 4 && near(b.sum, 1.797 + 1.904 + 1.889 + 2, 1e-9), JSON.stringify(b));
  const cost = O.trailingYield([d('2025-02-07', 1.16), d('2025-05-02', 1.3), d('2025-08-01', 1.3), d('2025-10-31', 1.3), d('2026-01-12', 15), d('2026-02-06', 1.3), d('2026-05-01', 1.47), d('2026-07-31', 1.47), d('2026-10-30', 1.47)], 900, at('2026-12-09'));
  check('한 번뿐인 특별 배당(15)은 빼고 알림', cost.n === 4 && near(cost.sum, 1.3 + 1.47 * 3, 1e-9) && cost.special === 1, JSON.stringify(cost));
  // 같은 자료를 특별 배당 뒤 넉 달 반이 지난 6월 1일에 보면, 특별 배당이 한 해 안에 들어 있다
  const june = O.trailingYield([d('2025-02-07', 1.16), d('2025-05-02', 1.3), d('2025-08-01', 1.3), d('2025-10-31', 1.3), d('2026-01-12', 15), d('2026-02-06', 1.3), d('2026-05-01', 1.47)], 900, at('2026-06-01'));
  check('특별 배당이 한 해 안에 있어도 합에 넣지 않음(1.3×3 + 1.47 = 5.37)', june.n === 4 && near(june.sum, 5.37, 1e-9) && june.special === 1 && !june.uneven, JSON.stringify(june));
  // 아래는 실제로 받은 배당 기록(2026-12-09)
  const real = O.trailingYield([d('2025-02-07', 1.16), d('2025-05-02', 1.3), d('2025-08-01', 1.3), d('2025-10-31', 1.3), d('2026-01-30', 1.3), d('2026-05-01', 1.47), d('2026-07-24', 1.47), d('2026-10-30', 1.47), d('2026-11-24', 30)], 900, at('2026-12-09'));
  check('COST: 마지막 지급이 특별 배당 30이어도 정기 배당 5.71만', real.n === 4 && near(real.sum, 5.71, 1e-9) && real.special === 1, JSON.stringify(real));
  const xbi = O.trailingYield([d('2024-12-23', 0.003), d('2025-03-24', 0.005), d('2025-06-23', 0.007), d('2025-09-22', 0.027), d('2025-12-22', 0.407), d('2026-06-22', 0.138)], 160.52, at('2026-12-09'));
  check('XBI: 크게 늘었어도 제때 나온 배당이면 셈(0.407 + 0.138 = 0.545)', xbi.n === 2 && near(xbi.sum, 0.545, 1e-9) && xbi.special === 0 && near(xbi.yield, 0.545 / 160.52, 1e-9), JSON.stringify(xbi));
  const ewz = O.trailingYield([d('2024-12-17', 1.092), d('2025-06-16', 0.515), d('2025-12-16', 1.027), d('2025-12-30', 0.106), d('2026-06-15', 0.331)], 31.18, at('2026-12-09'));
  check('EWZ: 연말의 작은 추가 지급이 큰 지급을 밀어내지 않음(1.027 + 0.106 + 0.331 = 1.464)', ewz.n === 3 && near(ewz.sum, 1.464, 1e-9) && ewz.special === 0 && ewz.uneven, JSON.stringify(ewz));
  const nvda = O.trailingYield([d('2025-03-12', 0.01), d('2025-06-11', 0.01), d('2025-09-11', 0.01), d('2025-12-04', 0.01), d('2026-03-11', 0.01), d('2026-06-04', 0.25), d('2026-09-10', 0.25), d('2026-12-02', 0.25)], 132.82, at('2026-12-09'));
  check('NVDA: 배당이 25배로 는 것은 특별 배당이 아님(0.01 + 0.25×3 = 0.76)', nvda.n === 4 && near(nvda.sum, 0.76, 1e-9) && nvda.special === 0 && nvda.uneven, JSON.stringify(nvda));
  const vx = O.trailingYield([d('2024-12-20', 1.005), d('2025-03-21', 0.191), d('2025-06-20', 0.485), d('2025-09-19', 0.36), d('2025-12-19', 1.363), d('2026-03-20', 0.08), d('2026-06-18', 0.386), d('2026-09-18', 0.156)], 80.69, at('2026-12-09'));
  check('VXUS: 해마다 12월에 큰 정기 배당도 셈(1.985)', vx.n === 4 && near(vx.sum, 1.985, 1e-9) && vx.special === 0, JSON.stringify(vx));
  const tlt = ['2025-11-03', '2025-12-01', '2025-12-19', '2026-02-02', '2026-03-02', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-03', '2026-09-01', '2026-10-01', '2026-11-02'].map((x) => d(x, 0.32));
  check('TLT: 12월 것이 앞당겨 나와도 열두 번', O.trailingYield(tlt, 88, at('2026-11-20')).n === 12 && !O.trailingYield(tlt, 88, at('2026-11-20')).uneven);
  const weekly = Array.from({ length: 100 }, (_, i) => ({ t: at('2026-12-04') - (99 - i) * 7 * 86400, amount: 0.1 })), yearly = ['2024-12-18', '2025-12-17', '2026-12-04'].map((x) => d(x, 2));
  check('주마다 주면 52번, 한 해에 한 번이면 한 번(두 주 당겨져도)', O.trailingYield(weekly, 20, at('2026-12-09')).n === 52 && O.trailingYield(yearly, 50, at('2026-12-09')).n === 1);
  const monthly = Array.from({ length: 24 }, (_, i) => ({ t: at('2026-12-01') - (23 - i) * 30.4 * 86400, amount: 0.1 + i / 1000 }));
  check('다달이 주면 12번', O.trailingYield(monthly, 20, at('2026-12-09')).n === 12);
  check('한 번뿐이면 그 한 번', O.trailingYield([d('2026-06-01', 0.5)], 50, at('2026-12-09')).sum === 0.5);
  check('배당이 끊기면 365일 안의 것만', O.trailingYield([d('2025-03-01', 1), d('2025-06-01', 1), d('2025-09-01', 1), d('2025-12-01', 1)], 50, at('2026-11-15')).n === 1 && O.trailingYield([d('2025-03-01', 1), d('2025-06-01', 1)], 50, at('2026-12-09')).yield === 0);
  check('배당이 없으면 0, 값이 없으면 null', O.trailingYield([], 50, at('2026-12-09')).yield === 0 && O.trailingYield(spy, NaN, at('2026-12-09')) === null);
});

// ---------------------------------------------------------------- 기준 가격(패리티)과 변동성 지수 방식
section('옵션 호가에서 거꾸로 낸 기준 가격', () => {
  const S = 349.04, T = 11 / 365, r = 0.04, q = 0.004, vol = 0.26, strikes = range(300, 400, 2.5), rows = synthRows({ S, T, r, q, vol, strikes });
  const f = O.impliedForward(rows, { spot: S, T, r });
  check('선도 가격 = S·e^((r-q)T)', f && near(f.forward, S * Math.exp((r - q) * T), 1e-9) && f.n === 5, JSON.stringify(f));
  const rp = O.refPrice(rows, { spot: S, T, r, q, basis: 'parity' });
  check('기준 가격 = 현재가(시각이 같을 때)', rp.basis === 'parity' && near(rp.price, S, 1e-9) && Math.abs(rp.gap) < 1e-9);
  // 화면의 현재가가 옵션 호가보다 0.52 높게 찍힌 경우(시각 차이): 현재가를 그대로 쓰면 콜은 낮게, 풋은 높게 나온다
  const shown = S + 0.52, bySpot = O.enrichChain(rows, { spot: shown, T, r, q }), ref = O.refPrice(rows, { spot: shown, T, r, q, basis: 'parity' }), byPar = O.enrichChain(rows, { spot: ref.price, T, r, q });
  const a = bySpot.find((x) => x.k === 350), b = byPar.find((x) => x.k === 350);
  check('현재가 기준: 콜 < 넣은 변동성 < 풋', a.c.iv < vol - 0.005 && a.p.iv > vol + 0.005, `${a.c.iv} ${a.p.iv}`);
  check('현재가 기준이어도 콜·풋 평균은 넣은 변동성에 가까움', nearAbs((a.c.iv + a.p.iv) / 2, vol, 0.002), String((a.c.iv + a.p.iv) / 2));
  check('패리티 기준: 콜 = 풋 = 넣은 변동성', nearAbs(b.c.iv, vol, 1e-6) && nearAbs(b.p.iv, vol, 1e-6) && near(ref.price, S, 1e-9) && near(ref.gap, S / shown - 1, 1e-9));
  info(`현재가가 0.52 어긋난 경우(만기 11일, 넣은 변동성 26%): 현재가 기준 콜 ${pc(a.c.iv)} · 풋 ${pc(a.p.iv)} · 평균 ${pc((a.c.iv + a.p.iv) / 2)}, 패리티 기준 콜 ${pc(b.c.iv)} · 풋 ${pc(b.p.iv)}`);
  check("basis 'spot' 이면 현재가 그대로", O.refPrice(rows, { spot: shown, T, r, q, basis: 'spot' }).price === shown && O.refPrice(rows, { spot: shown, T, r, q, basis: 'spot' }).basis === 'spot');
  check('호가가 없으면 현재가로 돌아감', O.refPrice([{ k: 350, c: [1, null, null, 0, 0], p: [1, null, null, 0, 0] }], { spot: S, T, r, q }).basis === 'spot' && O.impliedForward([], { spot: S, T, r }) === null);
  const bad = O.refPrice([{ k: 350, c: [90, 89, 91, 0, 0], p: [1, 0.9, 1.1, 0, 0] }], { spot: S, T, r, q });
  check('현재가와 20% 넘게 벌어지면 현재가로 돌아감', bad.basis === 'spot' && bad.price === S && bad.implied === null);
});

section('변동성 지수(VIX) 방식', () => {
  const S = 100, T = 30 / 365, r = 0.03;
  const flat = O.modelFreeVol(synthRows({ S, T, r, vol: 0.2, strikes: range(40, 250, 1) }), { spot: S, T, r });
  check('변동성이 어디서나 20% 이면 20%', flat && nearAbs(flat.vol, 0.2, 0.001), JSON.stringify(flat));
  const coarse = O.modelFreeVol(synthRows({ S, T, r, vol: 0.35, strikes: range(50, 200, 5) }), { spot: S, T, r });
  check('행사가 간격이 넓어도(5) 35% 근처', coarse && nearAbs(coarse.vol, 0.35, 0.01), JSON.stringify(coarse));
  // 낮은 행사가일수록 변동성이 높은 경우(실제 지수 옵션의 모양): 등가 변동성보다 크게 나온다
  const skew = O.modelFreeVol(synthRows({ S, T, r, vol: (k) => 0.2 + 0.5 * Math.max(0, 1 - k / 100), strikes: range(40, 250, 1) }), { spot: S, T, r });
  check('낮은 행사가가 비싸면 등가 변동성(20%)보다 큼', skew && skew.vol > 0.205 && skew.vol < 0.3, JSON.stringify(skew));
  const wide = synthRows({ S, T, r, vol: 0.2, strikes: range(80, 120, 1) }).map((x) => ({ ...x, c: [x.c[0], x.c[0] * 0.8, x.c[0] * 1.2, 1, 1], p: [x.p[0], x.p[0] * 0.8, x.p[0] * 1.2, 1, 1] })), w = O.modelFreeVol(wide, { spot: S, T, r });
  check('호가 폭이 중간값의 2%면 믿을 만하고 40%면 아님(값은 같은 20%)', flat.reliable === true && w.reliable === false && nearAbs(w.vol, 0.2, 0.002), JSON.stringify(w));
  check('행사가가 모자라면 null', O.modelFreeVol(synthRows({ S, T, r, vol: 0.2, strikes: [95, 100, 105] }), { spot: S, T, r }) === null && O.modelFreeVol([], { spot: S, T, r }) === null);
  info(`변동성 지수 방식: 변동성이 고르게 20% 인 가짜 자료 → ${pc(flat.vol)}, 간격 5·35% → ${pc(coarse.vol)}, 낮은 행사가가 비싼 자료(등가 20%) → ${pc(skew.vol)}`);
});

// ---------------------------------------------------------------- 손익 계산
section('만기 손익', () => {
  const leg = (side, type, strike, premium, qty = 1) => ({ side, type, strike, premium, qty });
  const eq = (a, b) => a.length === b.length && a.every((v, i) => nearAbs(v, b[i], 1e-6));
  const lc = O.payoffProfile([leg('buy', 'call', 100, 5)], { spot: 100 });
  check('콜 매수: 손익분기점 = 행사가 + 프리미엄 = 105', eq(lc.breakevens, [105]), String(lc.breakevens));
  check('콜 매수: 최대 손실 = 프리미엄 x 100주, 최대 이익 제한 없음', lc.maxLoss === -500 && lc.maxProfit === Infinity && lc.netDebit === 500 && lc.atSpot === -500);
  check('콜 매수: 110 에서 +500', O.payoffAt(lc.legs, 110) === 500 && O.payoffAt(lc.legs, 90) === -500);
  const lp = O.payoffProfile([leg('buy', 'put', 100, 4)], { spot: 100 });
  check('풋 매수: 손익분기점 96, 최대 손실 -400, 최대 이익 9,600(주가 0)', eq(lp.breakevens, [96]) && lp.maxLoss === -400 && lp.maxProfit === 9600);
  const sc = O.payoffProfile([leg('sell', 'call', 100, 5)], { spot: 100 });
  check('콜 매도: 손익분기점 105, 최대 이익 500, 최대 손실 제한 없음', eq(sc.breakevens, [105]) && sc.maxProfit === 500 && sc.maxLoss === -Infinity && sc.netDebit === -500);
  const sp = O.payoffProfile([leg('sell', 'put', 100, 4)], { spot: 100 });
  check('풋 매도: 손익분기점 96, 최대 이익 400, 최대 손실 -9,600', eq(sp.breakevens, [96]) && sp.maxProfit === 400 && sp.maxLoss === -9600);
  const st = O.payoffProfile([leg('buy', 'call', 100, 5), leg('buy', 'put', 100, 4)], { spot: 100 });
  check('스트래들 매수: 손익분기점 91·109, 최대 손실 -900', eq(st.breakevens, [91, 109]) && st.maxLoss === -900 && st.maxProfit === Infinity && st.netDebit === 900);
  const cs = O.payoffProfile([leg('buy', 'call', 100, 5), leg('sell', 'call', 110, 2)], { spot: 100 });
  check('콜 스프레드: 손익분기점 103, 최대 손실 -300, 최대 이익 700', eq(cs.breakevens, [103]) && cs.maxLoss === -300 && cs.maxProfit === 700 && cs.netDebit === 300 && cs.slopeRight === 0);
  const ic = O.payoffProfile([leg('buy', 'put', 90, 1), leg('sell', 'put', 95, 2), leg('sell', 'call', 105, 2), leg('buy', 'call', 110, 1)], { spot: 100 });
  check('아이언 콘도르: 손익분기점 93·107, 최대 이익 200, 최대 손실 -300', eq(ic.breakevens, [93, 107]) && ic.maxProfit === 200 && ic.maxLoss === -300 && ic.netDebit === -200, JSON.stringify([ic.breakevens, ic.maxProfit, ic.maxLoss]));
  const ra = O.payoffProfile([leg('buy', 'call', 100, 5), leg('sell', 'call', 110, 2, 2)], { spot: 100 });
  check('비율 스프레드(콜 1 매수, 2 매도): 손익분기점 101·119, 최대 이익 900, 최대 손실 제한 없음', eq(ra.breakevens, [101, 119]) && ra.maxProfit === 900 && ra.maxLoss === -Infinity, JSON.stringify([ra.breakevens, ra.maxProfit, ra.maxLoss]));
  const two = O.payoffProfile([leg('buy', 'call', 100, 5, 3)], { spot: 100 });
  check('수량 3: 손익이 3배', two.maxLoss === -1500 && eq(two.breakevens, [105]) && O.payoffAt(two.legs, 120) === 4500);
  check('곡선: 가로값 오름차순, 행사가를 지남, 값이 payoffAt 과 같음', cs.curve.every((p, i) => (!i || p.x > cs.curve[i - 1].x) && near(p.y, O.payoffAt(cs.legs, p.x), 1e-9)) && cs.curve.some((p) => p.x === 100) && cs.curve.some((p) => p.x === 110));
  check('곡선 범위가 현재가·행사가·손익분기점을 덮음', lc.curve[0].x < 100 && lc.curve[lc.curve.length - 1].x > 105 && st.curve[0].x < 91 && st.curve[st.curve.length - 1].x > 109);
  check('곡선의 가장 큰/작은 값이 최대 이익·손실과 맞음', near(Math.max(...cs.curve.map((p) => p.y)), 700) && near(Math.min(...cs.curve.map((p) => p.y)), -300));
  check('옵션이 없거나 값이 틀리면 null', O.payoffProfile([]) === null && O.payoffProfile([leg('buy', 'call', NaN, 5)]) === null && O.payoffProfile([leg('buy', 'call', 100, 5, 0)]) === null);
  check('프리미엄 0: 손익분기점 없음(0 에 닿아 있을 뿐)', O.payoffProfile([leg('buy', 'call', 100, 0)], { spot: 100 }).breakevens.length === 0);
  info('손익 계산: 콜 매수(행사가 100, 프리미엄 5) 손익분기점 105 · 최대 손실 -500, 스트래들 91·109, 콜 스프레드 103(최대 +700/-300), 아이언 콘도르 93·107(최대 +200/-300)');
});

section('주식을 함께 넣은 만기 손익', () => {
  const leg = (side, type, strike, premium, qty = 1) => ({ side, type, strike, premium, qty }), eq = (a, b) => a.length === b.length && a.every((v, i) => nearAbs(v, b[i], 1e-6));
  const show = (p) => JSON.stringify([p.breakevens, p.maxProfit, p.maxLoss, p.netDebit]);
  const cc = O.payoffProfile([leg('buy', 'stock', 100, 0), leg('sell', 'call', 110, 3)], { spot: 100 });
  check('커버드 콜(100 매입, 콜 110 을 3 에 매도): 최대 이익 1,300, 최대 손실 -9,700, 손익분기점 97, 처음에 내는 돈 9,700', cc.maxProfit === 1300 && cc.maxLoss === -9700 && eq(cc.breakevens, [97]) && cc.netDebit === 9700 && cc.slopeRight === 0, show(cc));
  const pp = O.payoffProfile([leg('buy', 'stock', 100, 0), leg('buy', 'put', 95, 2)], { spot: 100 });
  check('보호 풋(100 매입, 풋 95 를 2 에 매수): 최대 이익 제한 없음, 최대 손실 -700, 손익분기점 102, 처음에 내는 돈 10,200', pp.maxProfit === Infinity && pp.maxLoss === -700 && eq(pp.breakevens, [102]) && pp.netDebit === 10200, show(pp));
  const co = O.payoffProfile([leg('buy', 'stock', 100, 0), leg('buy', 'put', 95, 2), leg('sell', 'call', 110, 3)], { spot: 100 });
  check('칼라: 최대 이익 1,100, 최대 손실 -400, 손익분기점 99, 처음에 내는 돈 9,900', co.maxProfit === 1100 && co.maxLoss === -400 && eq(co.breakevens, [99]) && co.netDebit === 9900, show(co));
  const only = O.payoffProfile([leg('buy', 'stock', 96.085, 0, 2)], { spot: 100 }), sh = O.payoffProfile([leg('sell', 'stock', 100, 0)], { spot: 100 });
  check('주식만: 손익분기점 = 매입가, 최대 손실 = 낸 돈', eq(only.breakevens, [96.085]) && near(only.maxLoss, -19217) && only.maxProfit === Infinity && only.curve.length > 100);
  check('주식을 판 경우: 최대 이익 10,000, 최대 손실 제한 없음, 받는 돈 10,000', sh.maxProfit === 10000 && sh.maxLoss === -Infinity && sh.netDebit === -10000);
  // 만기의 풋-콜 패리티: 주식 + 풋 매수 − 콜 매도(같은 행사가) = 주가와 관계없이 일정
  const conv = O.payoffProfile([leg('buy', 'stock', 100, 0), leg('buy', 'put', 105, 7), leg('sell', 'call', 105, 2.5)], { spot: 100 });
  check('주식 + 풋 매수 + 콜 매도(같은 행사가 105): 어디서 끝나도 (105 − 100 − 7 + 2.5)×100 = 50', conv.curve.every((p) => nearAbs(p.y, 50, 1e-9)) && conv.breakevens.length === 0 && nearAbs(conv.maxProfit, 50, 1e-9) && nearAbs(conv.maxLoss, 50, 1e-9), show(conv));
});

section('이익만 나거나 손실만 나는 조합', () => {
  const leg = (side, type, strike, premium, qty = 1) => ({ side, type, strike, premium, qty }), ends = (legs) => { const P = O.payoffProfile(legs, { spot: 229 }); return [P.maxLoss, P.maxProfit, O.payoffEnds(P)]; };
  // 180 에 산 주식 + 풋 210 을 1.45 에 매수 + 콜 250 을 0.4 에 매도: 가장 나쁠 때 (210 − 180 − 1.45 + 0.4)×100 = 2,895, 가장 좋을 때 6,895
  const [lo, hi, a] = ends([leg('buy', 'stock', 180, 0), leg('buy', 'put', 210, 1.45), leg('sell', 'call', 250, 0.4)]);
  check('싸게 산 주식의 칼라: 가장 적을 때도 이익 2,895 → 손실 없음', nearAbs(lo, 2895, 1e-6) && nearAbs(hi, 6895, 1e-6) && a.noLoss === 'gain' && a.noProfit === null, JSON.stringify([lo, hi, a]));
  const b = ends([leg('buy', 'call', 100, 6), leg('sell', 'call', 105, 0.5)]);   // 낸 돈 5.5 > 폭 5
  check('폭보다 비싸게 산 스프레드: 가장 나을 때도 손실 50 → 이익 없음', nearAbs(b[1], -50, 1e-6) && b[2].noProfit === 'loss' && b[2].noLoss === null);
  check('손실이 딱 0 에서 멈추는 조합(프리미엄 0 인 콜 매수)', ends([leg('buy', 'call', 100, 0)])[2].noLoss === 'zero');
  check('이익이 딱 0 에서 멈추는 조합(프리미엄 0 인 콜 매도)', ends([leg('sell', 'call', 100, 0)])[2].noProfit === 'zero');
  const n = ends([leg('buy', 'call', 100, 5)])[2];
  check('보통의 조합은 둘 다 아님', n.noLoss === null && n.noProfit === null);
});

section('만기를 바꿀 때 행사가 옮기기와 줄 이름', () => {
  const move = (olds, ks) => { const m = O.moveStrikes(olds, ks); return olds.map((k) => m.get(k)).join(); };
  check('같은 행사가가 있으면 그대로', move([210, 250], [200, 210, 220, 250]) === '210,250');
  check('없으면 가장 가까운 것, 거리가 같으면 낮은 쪽', move([232, 235], [220, 230, 240]) === '230,240' && move([235], [230, 240]) === '230');
  check('스프레드의 두 행사가가 한 값으로 겹치지 않음', move([230, 232.5], [220, 230, 240]) === '230,240' && move([250, 260], [220, 230, 240]) === '230,240');
  check('차례가 뒤섞여 들어와도 높고 낮음은 그대로', move([260, 240, 250], [220, 230, 240]) === '240,220,230');
  check('행사가가 모자라면 겹치는 것을 받아들임, 없으면 빈 것', move([90, 100, 110], [100, 105]) === '100,100,105' && O.moveStrikes([100], []).size === 0);
  check('같은 행사가를 쓰는 두 옵션(스트래들)은 함께 옮겨짐', move([232, 232], [220, 230, 240]) === '230,230');
  const names = (...t) => O.legNames(t.map((type) => ({ type }))).join();
  check('줄 이름: 주식은 옵션으로 세지 않음', names('stock', 'put', 'call') === '주식,옵션 1,옵션 2' && names('call', 'stock', 'put', 'stock') === '옵션 1,주식 1,옵션 2,주식 2');
});

// 여기서 따로 짠 셈과 견준다: 한 줄씩 현금 흐름을 더하고(처음에 낸 돈, 만기에 받는 돈), 최대·최소와 손익분기점은 촘촘한 칸으로 훑어 찾는다.
section('만기 손익을 따로 짠 셈과 견줌(무작위 조합)', () => {
  let seed = 20261210; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }, pickOf = (a) => a[Math.floor(rnd() * a.length)];
  const cash = (legs, x) => {
    let start = 0, end = 0;
    for (const g of legs) {
      const n = g.qty * 100, got = g.type === 'stock' ? x : g.type === 'call' ? (x > g.strike ? x - g.strike : 0) : x < g.strike ? g.strike - x : 0, paid = g.type === 'stock' ? g.strike : g.premium;
      if (g.side === 'buy') { start -= paid * n; end += got * n; } else { start += paid * n; end -= got * n; }
    }
    return [start, start + end];
  };
  let worst = 0, wrong = 0, n = 0, crosses = 0; const bad = [];
  for (let t = 0; t < 300; t++) {
    const legs = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => { const type = pickOf(['call', 'put', 'stock']); return { type, side: pickOf(['buy', 'sell']), strike: 80 + 5 * Math.floor(rnd() * 9), qty: 1 + Math.floor(rnd() * 3), premium: type === 'stock' ? 0 : 0.37 + Math.floor(rnd() * 800) / 100 }; });
    const P = O.payoffProfile(legs, { spot: 100 }), ys = [];
    for (let i = 0; i <= 4000; i++) ys.push(cash(legs, i / 10)[1]);   // 0 ~ 400, 0.1 간격
    for (let i = 0; i <= 4000; i += 37) worst = Math.max(worst, Math.abs(O.payoffAt(legs, i / 10) - ys[i]));
    worst = Math.max(worst, Math.abs(P.netDebit + cash(legs, 100)[0]));
    const slope = ys[4000] - ys[3999], hi = slope > 1e-6 ? Infinity : Math.max(...ys), lo = slope < -1e-6 ? -Infinity : Math.min(...ys);
    const same = (a, b) => a === b || Math.abs(a - b) < 1e-6; let ok = same(P.maxProfit, hi) && same(P.maxLoss, lo);
    // 칸 사이에서 부호가 바뀐 곳마다 손익분기점이 하나 있어야 하고, 400 안의 손익분기점은 모두 그런 곳이어야 한다
    const cross = []; for (let i = 1; i <= 4000; i++) if ((ys[i - 1] < -1e-7 && ys[i] > 1e-7) || (ys[i - 1] > 1e-7 && ys[i] < -1e-7)) cross.push(i / 10 - 0.05);
    crosses += cross.length;
    if (!cross.every((c) => P.breakevens.some((b) => Math.abs(b - c) <= 0.0501)) || !P.breakevens.every((b) => Math.abs(cash(legs, b)[1]) < 0.01)) ok = false;
    if (!ok) { wrong++; if (bad.length < 2) bad.push(JSON.stringify([legs, P.breakevens, cross, P.maxProfit, hi, P.maxLoss, lo])); }
    n++;
  }
  check('손익과 처음에 내는 돈이 현금 흐름 셈과 같음', worst < 1e-6, String(worst));
  check('최대 이익·최대 손실·손익분기점이 훑어 찾은 것과 같음', wrong === 0, bad.join(' '));
  info(`만기 손익: 무작위 조합 ${n}개(콜·풋·주식 1~4개)를 따로 짠 현금 흐름 셈과 견줌. 가장 큰 차이 ${worst.toExponential(1)}달러, 손익분기점 ${crosses}곳 확인`);
});

section('만기 전 손익(근삿값)', () => {
  const T = 30 / 365, r = 0.04, q = 0.01, S = 100, px = (type, k, vol) => O.bsPrice(type, S, k, T, r, q, vol);
  const legs = [{ type: 'stock', side: 'buy', strike: 100, qty: 1, premium: 0 }, { type: 'put', side: 'buy', strike: 95, qty: 1, premium: px('put', 95, 0.3), iv: 0.3 }, { type: 'call', side: 'sell', strike: 110, qty: 1, premium: px('call', 110, 0.24), iv: 0.24 }];
  check('지금 주가에서는 0(산 값 = 지금 값)', nearAbs(O.payoffBefore(legs, 100, { T, r, q }), 0, 1e-9));
  check('기준 가격이 현재가와 달라도 현재가에서 0', nearAbs(O.payoffBefore(legs, 99.5, { T, r, q, scale: 100 / 99.5 }) - (99.5 - 100) * 100, 0, 1e-9));
  check('남은 시간이 0 이면 만기 손익과 같음', [80, 95, 103, 110, 130].every((x) => nearAbs(O.payoffBefore(legs, x, { T: 0, r, q }), O.payoffAt(legs, x), 1e-9)));
  // 주식 + 풋 매수 − 콜 매도(같은 행사가·변동성) = 주가와 관계없이 K·e^(−rT) (배당 0 일 때의 풋-콜 패리티)
  const K = 105, p = 7, c = 2.5, conv = [{ type: 'stock', side: 'buy', strike: 100, qty: 1, premium: 0 }, { type: 'put', side: 'buy', strike: K, qty: 1, premium: p, iv: 0.3 }, { type: 'call', side: 'sell', strike: K, qty: 1, premium: c, iv: 0.3 }], want = (K * Math.exp(-r * T) - 100 - p + c) * 100;
  check('풋-콜 패리티: 어느 주가에서나 같은 값', [60, 90, 105, 140].every((x) => nearAbs(O.payoffBefore(conv, x, { T, r, q: 0 }), want, 1e-8)));
  check('변동성을 모르는 옵션이 있으면 NaN', Number.isNaN(O.payoffBefore([{ type: 'call', side: 'buy', strike: 100, qty: 1, premium: 2, iv: null }], 100, { T })));
});

section('실현 변동성', () => {
  const c = [100]; for (let i = 1; i <= 60; i++) c.push(c[i - 1] * Math.exp(i % 2 ? 0.01 : -0.01));
  const rv = O.realizedVol(c, 20);
  // 로그 수익률이 +1%, -1% 를 번갈아: 표본 표준편차 = 0.01·√(20/19), 연율 = x √252
  check('번갈아 ±1%: 0.01·√(20/19)·√252', near(rv, 0.01 * Math.sqrt(20 / 19) * Math.sqrt(252), 1e-9), String(rv));
  check('자료가 모자라면 NaN', Number.isNaN(O.realizedVol([1, 2, 3], 20)));
});

// ---------------------------------------------------------------- 견본 응답(실제로 받은 것)
out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
for (const t of infos) out(`  참고: ${t}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
