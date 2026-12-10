// 예상 가격 모아 보기의 계산. 여러 보기에 흩어진 값을 한 줄씩의 같은 모양으로 바꾼다. 화면과 떼어 두어 따로 검사한다.
// 줄: { key, group, lo, hi, q1, q3, mid, marks: [{ label, v, n }], info } 또는 값을 내지 않았으면 { key, group, why }
//  lo~hi 는 띠, q1~q3 는 안쪽 띠, mid 는 하나의 값, marks 는 하나로 모으지 않고 따로 찍는 값들이다.
// 방식끼리 평균을 내지 않는다: 묻는 것이 서로 달라(언제의 가격인가, 지금 값어치인가) 평균은 아무 뜻이 없다.
import { gbmCone, coneCalibration } from './forecast.js';
import { simpleReturns } from './stats.js';
import { dcfSensitivity } from './valuation.js';
import { calendarBack } from './analysis.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const ROWS = [['cone', 'move'], ['year', 'move'], ['dcf', 'worth'], ['peers', 'worth'], ['target', 'view']];
export const MIN_BARS = 22, MIN_PEERS = 3;
const shortWhy = (n) => `일봉이 ${n}개뿐이라 범위를 내지 않았습니다(${MIN_BARS}개부터).`;

// 앞으로 H 봉 뒤의 범위(성과·위험의 '통계적 전망 범위' 기본값과 같은 계산)와, 같은 방법이 지난날 맞은 비율
export function coneRow(closes, t, H) {
  const n = closes.length, base = { key: 'cone', group: 'move' }; if (n < MIN_BARS) return { ...base, why: shortWhy(n) };
  const c = gbmCone(closes, H), at = (k) => c.bands[k][H]; if (!(c.sigma > 0)) return { ...base, why: '값이 움직이지 않아 범위를 낼 수 없습니다.' };
  const cal = n >= 252 + H + 40 ? coneCalibration(closes, H) : null, hit = cal && cal.n ? cal.rows.find((r) => r.nominal === 0.9) : null;
  return { ...base, lo: at(0), q1: at(1), mid: at(2), q3: at(3), hi: at(4), info: { H, months: n > H ? (t[n - 1] - t[n - 1 - H]) / 86400 / 30.44 : NaN, nUsed: c.nUsed, hit: hit ? hit.coverage : NaN, n: cal ? cal.n : 0, separate: cal ? cal.separate : 0 } };
}
// 1년 모의 범위에 넣을 값(성과·위험의 '몬테카를로' 기본값과 같다): 최근 3년 수익률을 다시 뽑아 달력으로 1년 뒤까지
export function yearInput(closes, t) {
  const n = closes.length; if (n < MIN_BARS) return { why: shortWhy(n) };
  const ret = simpleReturns(closes), iS = calendarBack(t, { years: 3 }), iH = calendarBack(t, { days: Math.round(365.25) }), span = (t[n - 1] - t[0]) / 86400;
  const horizon = iH >= 0 ? n - 1 - iH : Math.max(1, Math.round(((n - 1) / span) * 365.25));
  return { ret: iS >= 0 ? ret.slice(iS) : ret, all: iS < 0, horizon, opt: { runs: 10000, horizon, seed: 42, points: Math.min(63, horizon) } };
}
export function yearRow(last, input, r) {
  const base = { key: 'year', group: 'move' }; if (input.why || !r) return { ...base, why: input.why || '표본이 모자라 범위를 내지 않았습니다.' };
  const e = r.p05.length - 1, at = (a) => a[e] * last;
  return { ...base, lo: at(r.p05), q1: at(r.p25), mid: at(r.p50), q3: at(r.p75), hi: at(r.p95), info: { runs: r.runs, n: input.ret.length, all: input.all, horizon: input.horizon, loss: r.probLoss } };
}
// DCF: 지금 넣은 가정의 주당 가치와, 할인율 ±1%포인트·영구 성장률 ±0.5%포인트로 바꿨을 때의 가장 낮은 값과 높은 값
export function dcfRow(now) {
  const base = { key: 'dcf', group: 'worth' }; if (now.why) return { ...base, why: now.why };
  const { inp, result } = now, all = dcfSensitivity(inp, [-0.01, 0, 0.01].map((x) => inp.wacc + x), [-0.005, 0, 0.005].map((x) => inp.terminalGrowth + x)).flat().filter(isNum);
  return { ...base, lo: Math.min(...all, result.perShare), hi: Math.max(...all, result.perShare), mid: result.perShare, info: { changed: now.changed, wacc: inp.wacc, growth: inp.growth, terminalGrowth: inp.terminalGrowth, terminalShare: result.terminalShare, date: now.date || '', jump: now.jump || null } };
}
// 비슷한 회사: 배수마다 따로 찍는다. 값이 있는 회사가 세 곳이 안 되는 배수는 그 한두 회사의 값 그대로라서 뺀다
export function peersRow(pc) {
  const base = { key: 'peers', group: 'worth' }; if (pc.why) return { ...base, why: pc.why };
  if (pc.ok < MIN_PEERS) return { ...base, why: pc.ok ? `견줄 회사가 ${pc.ok}곳뿐입니다. 가치평가 보기에서 사업이 비슷한 회사를 ${MIN_PEERS}곳 이상 넣으면 나옵니다.` : '견줄 회사의 재무 자료를 받지 못했거나 비교군이 비어 있습니다.' };
  if (pc.thin) return { ...base, why: '저절로 고른 비교군에 크기가 비슷한 회사가 둘도 없습니다. 가치평가 보기에서 비슷한 회사를 직접 넣으면 나옵니다.' };
  const marks = pc.implied.filter((r) => r.n >= MIN_PEERS && r.perShare > 0).map((r) => ({ label: r.name, v: r.perShare, n: r.n, multiple: r.multiple })).sort((a, b) => a.v - b.v);
  const big = (pc.extreme || []).map((x) => ({ name: x.name, multiple: x.multiple, max: x.max }));
  if (!marks.length) return { ...base, why: big.length ? `${big.map((x) => `${x.name} 중앙값이 ${Math.round(x.multiple)}배`).join(', ')}로 너무 커서 뺐고, 나머지 배수로는 계산할 수 있는 값이 없습니다.` : '비교군 배수로 계산할 수 있는 값이 없습니다(이 회사가 적자이거나, 값이 있는 회사가 세 곳이 안 됨).' };
  return { ...base, lo: marks[0].v, hi: marks[marks.length - 1].v, marks, info: { ok: pc.ok, far: pc.far, left: pc.implied.length - marks.length, big } };
}
export const targetRow = ({ value, why = '', ...info }) => ({ key: 'target', group: 'view', ...(isNum(value) && value > 0 ? { mid: value, info } : { why: why || '집계된 목표가가 없습니다.' }) });

// 값 하나하나가 얼마나 벌어져 있나. 과거의 움직임으로 만든 범위의 가운데 값은 지금 가격 근처일 수밖에 없어 넣지 않는다
export function spread(rows) {
  const pts = rows.filter((r) => r.group !== 'move' && !r.why).flatMap((r) => (r.marks ? r.marks.map((m) => ({ key: r.key, label: m.label, v: m.v })) : isNum(r.mid) ? [{ key: r.key, label: '', v: r.mid }] : [])).filter((p) => p.v > 0).sort((a, b) => a.v - b.v);
  return pts.length < 2 ? null : { low: pts[0], high: pts[pts.length - 1], ratio: pts[pts.length - 1].v / pts[0].v, n: pts.length };
}

// 그림의 가로축. 값 하나가 터무니없이 크면 나머지가 한 점으로 뭉치므로 지금 가격의 3배에서 자르고, 잘린 값은 화살표로 알린다
export const AXIS_MAX = 3;
export function axis(rows, price, want = 6) {
  const vals = rows.filter((r) => !r.why).flatMap((r) => [r.lo, r.hi, r.mid, ...(r.marks || []).map((m) => m.v)]).filter(isNum), cap = price * AXIS_MAX;
  let lo = Math.max(0, Math.min(price, ...vals)), hi = Math.min(cap, Math.max(price, ...vals)); const pad = Math.max((hi - lo) * 0.04, price * 0.02); lo = Math.max(0, lo - pad); hi = Math.min(cap, hi + pad);
  const raw = (hi - lo) / want, p10 = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * p10).find((s) => s >= raw * 0.999), ticks = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi * (1 + 1e-9); k++) ticks.push(k * step);
  return { lo, hi, ticks, at: (v) => Math.max(0, Math.min(1, (v - lo) / (hi - lo))), out: (v) => (v > hi * (1 + 1e-9) ? 1 : v < lo * (1 - 1e-9) - 1e-12 ? -1 : 0) };
}
