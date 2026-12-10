// 가치평가: 현금흐름 할인(DCF), 민감도 표, 역산 DCF, 자본비용, 재무 비율, 재무 건전성 점수, 동종 비교.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const sorted = (arr) => [...(arr || [])].filter((p) => p && isNum(p.value)).sort((a, b) => (a.date < b.date ? -1 : 1));
export const lastPoint = (arr) => { const s = sorted(arr); return s.length ? s[s.length - 1] : null; };
export const lastValue = (arr) => { const p = lastPoint(arr); return p ? p.value : NaN; };
export const nthFromEnd = (arr, k) => { const s = sorted(arr); return s.length > k ? s[s.length - 1 - k].value : NaN; };
// 최근 값까지의 연평균 성장률. years 년 앞의 값이 없으면 한 해씩 줄여 찾는다. 줄 번호가 아니라 날짜로 세므로 빠진 해가 있어도 기간이 어긋나지 않는다.
// { value, years: 실제로 쓴 햇수, from, to }  견줄 해가 없으면 value 는 NaN, years 는 0
export function spanCagr(arr, years) {
  const s = sorted(arr), b = s[s.length - 1];
  for (let n = years; b && n >= 1; n--) {
    const a = s.find((p) => Math.abs(dayGap(p.date, b.date) - 365.25 * n) <= 20);
    if (a) return { value: a.value > 0 && b.value > 0 ? (b.value / a.value) ** (1 / n) - 1 : NaN, years: n, from: a.date, to: b.date };
  }
  return { value: NaN, years: 0, from: null, to: b ? b.date : null };
}

// 연도별 성장률 경로: 첫해 g1 에서 마지막 해 gEnd 까지 고르게 변한다
export function growthPath(g1, gEnd, years) {
  return Array.from({ length: years }, (_, i) => (years === 1 ? g1 : g1 + ((gEnd - g1) * i) / (years - 1)));
}

// 잉여현금흐름 할인. 금액 단위는 입력 그대로. shares 는 주식 수, netDebt 는 순차입금(차입금 - 현금).
export function dcf({ fcf0, growth = 0.1, growthEnd = null, years = 5, terminalGrowth = 0.025, wacc = 0.09, netDebt = 0, shares = 1 }) {
  if (!isNum(wacc)) return { error: '할인율 값이 없습니다. 할인율 칸에 값을 넣으면 계산합니다.' };
  if (!(wacc > terminalGrowth)) return { error: '할인율이 영구 성장률보다 커야 계산할 수 있습니다.' };
  if (!isNum(fcf0)) return { error: '기준 잉여현금흐름 값이 없습니다.' };
  const path = Array.isArray(growth) ? growth : growthPath(growth, growthEnd == null ? growth : growthEnd, years);
  const rows = []; let fcf = fcf0, sumPv = 0;
  path.forEach((g, i) => {
    fcf *= 1 + g; const discount = 1 / (1 + wacc) ** (i + 1), pv = fcf * discount;
    sumPv += pv; rows.push({ year: i + 1, growth: g, fcf, discount, pv });
  });
  const terminalValue = (fcf * (1 + terminalGrowth)) / (wacc - terminalGrowth);
  const pvTerminal = terminalValue / (1 + wacc) ** path.length;
  const enterpriseValue = sumPv + pvTerminal, equityValue = enterpriseValue - (netDebt || 0);
  return { rows, sumPv, terminalValue, pvTerminal, enterpriseValue, equityValue, perShare: shares > 0 ? equityValue / shares : NaN, terminalShare: pvTerminal / enterpriseValue };
}

// 손으로 바꾼 DCF 가정의 기록을 읽고 쓴다. 기록: { 바꾼 값들, unit: 금액(fcf0, netDebt)을 적은 단위 }. unit 이 없는 옛 기록의 금액은 재무제표 통화다.
// 지금 쓰는 단위(unit)는 주가 단위이지만, 환율을 받지 못한 동안에는 재무제표 통화(finUnit)다. 그래서 기록의 단위와 견줘 다르면 환율(k)로 바꾸고,
// 바꿀 수 없으면 쓰지 않고 held 로 따로 들고 있다가 다시 저장할 때 그대로 되돌려 적는다(단위를 잘못 붙이면 다음에 30배쯤 틀린 값이 나온다).
const DCF_MONEY = ['fcf0', 'netDebt'];
export function readDcf(saved, { unit, finUnit, k = 1 }) {
  const { unit: at, ...over } = saved || {}, from = at || finUnit, held = {};
  if (from !== unit) for (const x of DCF_MONEY) if (isNum(over[x])) { if (from === finUnit) over[x] *= k; else { held[x] = over[x]; delete over[x]; } }
  return { over, held: Object.keys(held).length ? { ...held, unit: from } : null };
}
export function writeDcf(over, held, unit) {
  const o = { ...over }; if (held) { DCF_MONEY.forEach((x) => delete o[x]); Object.assign(o, held); }
  return Object.keys(o).length ? { ...o, unit: held ? held.unit : unit } : {};
}

// 할인율 x 영구 성장률 민감도 표(주당 가치)
export function dcfSensitivity(base, waccs, growths) {
  return waccs.map((w) => growths.map((g) => { const r = dcf({ ...base, wacc: w, terminalGrowth: g }); return r.error ? NaN : r.perShare; }));
}

// 지금 주가가 뜻하는 첫해 성장률(나머지 가정은 그대로)
export function reverseDcf(base, price) {
  const f = (g) => { const r = dcf({ ...base, growth: g, growthEnd: base.growthEnd == null ? g : base.growthEnd }); return r.error ? NaN : r.perShare - price; };
  let lo = -0.5, hi = 1.5, flo = f(lo), fhi = f(hi);
  if (!isNum(flo) || !isNum(fhi) || flo * fhi > 0) return NaN;
  for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2, fm = f(mid); if (flo * fm <= 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; } }
  return (lo + hi) / 2;
}

// CAPM 으로 자기자본비용, 가중평균자본비용
export function capmWacc({ rf = 0.04, beta = 1, erp = 0.05, costOfDebt = 0.05, taxRate = 0.21, equity = 1, debt = 0 }) {
  const costOfEquity = rf + beta * erp, afterTaxDebt = costOfDebt * (1 - taxRate), total = equity + debt;
  const we = total > 0 ? equity / total : 1, wd = 1 - we;
  return { costOfEquity, afterTaxDebt, we, wd, wacc: we * costOfEquity + wd * afterTaxDebt };
}

// 시세의 '분할' 목록에는 주식 수가 바뀐 액면분할·병합뿐 아니라, 회사를 떼어 내면서 지난 주가만 고친 비율(GE 1253:1000, 하니웰 1061:1000)도 섞여 있다.
// 뒤의 것은 주식 수를 바꾸지 않으므로 주식 수나 주당순이익에 쓰면 안 된다.
//  split: 주식 수가 num/den 배가 된 일(2:1, 1:8, 1.05:1, 103:100). 1000 이 넘는 수는 1500:1000(= 3:2)처럼 작은 비율로 줄어들 때만.
//  spinoff: 떼어 내기로 고친 주가 비율. mixed: 1보다 작은 어중간한 비율(하니웰 1907:2000 = 떼어 내기와 2:1 병합이 한날에 있었음). 비율만으로는 주식 수를 알 수 없다.
// 2 이상의 정수에서 0.5% 안이면 주식 수가 그 배로 늘어난 것이다: 구글은 2014년에 1주마다 C주 1주를 나눠 줬는데(주식 수 2배) 시세에는 두 주식의 값이 조금 달라 1998:1000 으로 적혀 있다.
// GE 의 2019년 104:100 은 떼어 내기인데 주식 배당 103:100 과 꼴이 같아 split 으로 본다(4% 어긋남).
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
export function splitInfo(s) {
  const pair = s && isNum(s.num) && isNum(s.den) && s.num > 0 && s.den > 0, r = pair ? s.num / s.den : s && isNum(s.ratio) && s.ratio > 0 ? s.ratio : NaN;
  if (!isNum(r)) return { kind: 'none', ratio: NaN, factor: 1 };
  if (!pair || s.num === 1 || s.den === 1 || (s.num < 1000 && s.den < 1000)) return { kind: 'split', ratio: r, factor: r };
  const g = Number.isInteger(s.num) && Number.isInteger(s.den) ? gcd(s.num, s.den) : 1;
  if (s.num / g <= 10 && s.den / g <= 10) return { kind: 'split', ratio: r, factor: r };
  const k = Math.round(r); if (k >= 2 && Math.abs(r / k - 1) <= 0.005) return { kind: 'split', ratio: r, factor: k };
  return { kind: r < 1 ? 'mixed' : 'spinoff', ratio: r, factor: 1 };
}
export const shareFactorOf = (s) => splitInfo(s).factor;

// 보고일 뒤에 일어난 액면분할을 주식 수에 반영(떼어 내기 비율은 쓰지 않는다)
export function splitAdjustedShares(point, splits) {
  if (!point) return NaN;
  const ts = Date.parse(point.date) / 1000; let f = 1;
  for (const s of splits || []) if (s.t > ts) f *= shareFactorOf(s);
  return point.value * f;
}

// SEC 의 주당순이익(보고 당시 값)을 지금 주식 수 기준으로 맞출 때 나눌 값. filed: 그 값을 적은 보고서의 제출일.
// 비율만으로 알 수 없는 것(mixed)은 그 일 앞뒤의 주식 수(희석 평균 주식 수 → 표지에 적은 발행 주식 수)로 잰다. 재지 못하면 unclear.
export function epsShareFactor(filed, splits, facts) {
  const ft = Date.parse(filed) / 1000, day = (p) => Date.parse(p) / 1000; let factor = 1, unclear = false, spinoffs = 0;
  for (const s of splits || []) {
    if (!(s.t > ft)) continue;
    const i = splitInfo(s); if (i.kind === 'spinoff') spinoffs++;
    if (i.kind !== 'mixed') { factor *= i.factor; continue; }
    const now = facts && facts.sharesOutstanding, old = sorted(facts && facts.series && facts.series.sharesDiluted).filter((p) => day(p.filed || p.date) < s.t).pop();
    const r = now && old && day(now.date) > s.t && old.value > 0 ? now.value / old.value : NaN, x = r >= 1 ? r : 1 / r, k = Math.round(x);
    if (!isNum(r) || Math.abs(x / k - 1) > 0.1) unclear = true; else factor *= r >= 1 ? k : 1 / k;
  }
  return { factor, unclear, spinoffs };
}

// 회계연도 이름표: 끝난 날에서 열흘을 뺀 날의 해. 52·53주로 끊는 회사(존슨앤드존슨)는 1월 첫 주에 끝나기도 해서, 날짜의 해를 그대로 쓰면 같은 해가 두 번 나온다.
export const fiscalYear = (date) => String(new Date(Date.parse(date) - 10 * 86400000).getUTCFullYear());

const pick = (obj, key) => (obj && obj[key]) || [];
const dayGap = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;

// ---------------------------------------------------------------- SEC 장기 자료
// n 년 연평균 성장률. 꼭 n 년 앞(20일 안)의 값이 있고 둘 다 0보다 클 때만 낸다
export function yearsCagr(arr, n) { const g = spanCagr(arr, n); return g.years === n ? g.value : NaN; }
// 분기 값 줄(옛날 것부터): { date, revenue, operatingIncome, netIncome, epsDiluted, made: { 항목: true } }
// 4분기는 따로 보고하지 않는 회사가 많아 연간 값에서 앞 세 분기를 빼 채우고 made 로 알린다. 세 분기가 석 달 간격으로 이어질 때만 한다.
// 주당순이익은 값마다 제출일 뒤의 액면분할을 먼저 맞춘 다음 뺀다(순서를 바꾸면 분할 전후의 값이 섞인다). 분기마다 평균 주식 수가 달라 뺀 값은 어림이다.
// splits 를 모르면(null) 보고된 값 그대로 두고 주당순이익의 4분기는 채우지 않는다. 맞출 수 없는 때(unclear)의 주당순이익은 비운다.
// odd: 분기 매출이 연간 매출과 맞지 않는 회계연도의 끝 날짜. 그 해에는 계산한 4분기를 모두 비우고, 네 분기를 다 보고한 해이면 분기 매출도 비운다.
export const SEC_QUARTER_KEYS = ['revenue', 'operatingIncome', 'netIncome', 'epsDiluted'];
export function secQuarters(facts, splits) {
  const by = new Map(), odd = oddYears(pick(facts && facts.series, 'revenue'), pick(facts && facts.quarterly, 'revenue')), bad = new Set(odd.map((y) => y.date)), drop = new Set(odd.flatMap((y) => y.drop)); let unclear = false;
  const put = (k, date, v, made) => { if (!isNum(v)) return; const r = by.get(date) || { date, made: {} }; r[k] = v; if (made) r.made[k] = true; by.set(date, r); };
  for (const k of SEC_QUARTER_KEYS) {
    const eps = k === 'epsDiluted', fit = (p) => { if (!eps || !splits) return p.value; const f = epsShareFactor(p.filed || p.date, splits, facts); if (f.unclear) { unclear = true; return NaN; } return p.value / f.factor; };
    const q = sorted(pick(facts && facts.quarterly, k)).map((p) => ({ date: p.date, v: fit(p) })); q.forEach((p) => { if (k !== 'revenue' || !drop.has(p.date)) put(k, p.date, p.v); });
    if (!q.length || (eps && !splits)) continue;
    for (const a of sorted(pick(facts.series, k))) {
      if (bad.has(a.date) || q.some((p) => Math.abs(dayGap(p.date, a.date)) <= 20)) continue;
      const w = [...q.filter((p) => { const g = dayGap(p.date, a.date); return g > 20 && g < 300; }), a];
      if (w.length !== 4 || w.some((p, i) => i > 0 && !(dayGap(w[i - 1].date, p.date) >= 80 && dayGap(w[i - 1].date, p.date) <= 100))) continue;
      const v = fit(a) - w[0].v - w[1].v - w[2].v; if (k !== 'revenue' || v > 0) put(k, a.date, v, true);
    }
  }
  return { rows: [...by.values()].sort((x, y) => (x.date < y.date ? -1 : 1)), unclear, odd: odd.map((y) => y.date) };
}
// 분기 매출과 연간 매출이 서로 맞지 않는 해를 찾는다. 두 가지가 있다(모두 SEC 자료에서 본 예).
//  - 분기 값이 다른 항목의 것: GE 2015년은 네 분기를 더해도 연간의 9%다(한 부문의 매출이 섞임).
//  - 연간 값만 나중에 고쳐 적음: 존슨앤드존슨은 자회사를 떼어 낸 뒤 2021년 연간 매출을 938억에서 787억 달러로 고쳤다. 앞 세 분기를 빼면 4분기가 여느 분기의 0.42배가 된다.
// 네 분기를 다 보고했으면 합이 연간과 15% 넘게 다를 때, 4분기를 계산해야 하면 'q4 ÷ 앞 세 분기의 평균'(r)이 이상할 때 고른다. r 은 앞뒤 세 해와 견준다:
// 세금 신고 회사(H&R 블록 9배)나 인튜이트(0.5배)처럼 해마다 한 분기에 몰리는 곳이 있어, 크기만 보고 버리면 안 된다.
function oddYears(annual, quarters) {
  const q = sorted(quarters), mean = (a) => a.reduce((s, p) => s + p.value, 0) / a.length, ys = [];
  for (const a of sorted(annual)) {
    const w = q.filter((p) => { const g = dayGap(p.date, a.date); return g > -20 && g < 300; }), full = w.length === 4 && Math.abs(dayGap(w[3].date, a.date)) <= 20;
    const ends = full ? w : [...w, a]; if (ends.length !== 4 || ends.some((p, i) => i > 0 && !(dayGap(ends[i - 1].date, p.date) >= 80 && dayGap(ends[i - 1].date, p.date) <= 100))) continue;
    const m = mean(w.slice(0, 3)), off = full ? Math.abs((mean(w) * 4) / a.value - 1) : 0;
    ys.push({ date: a.date, r: (full ? w[3].value : a.value - m * 3) / m, off, full, drop: full ? w.map((p) => p.date) : [] });
  }
  const like = (x, y) => x / y >= 0.75 && x / y <= 4 / 3;
  return ys.filter((y) => {
    if (y.off > 0.15) return true; if (y.full && y.off <= 0.02) return false;
    const near = ys.filter((x) => x !== y && x.off <= 0.15 && Math.abs(dayGap(x.date, y.date)) <= 1200).map((x) => x.r), hi = Math.max(...near), lo = Math.min(...near);
    if (near.length >= 4 && lo > 0 && hi / lo <= 1.3) return !like(y.r, med(near));                     // 해마다 고른 회사는 조금만 어긋나도 드러난다(구글 2012년 0.86, 다른 해는 1.13~1.21)
    return !(y.r >= 0.7 && y.r <= 1.5) && near.filter((x) => like(y.r, x)).length < 2;
  });
}

// 공시 목록 둘을 합친다(최근 것부터). 같은 서류가 두 목록에 있으면 한 번만: 주소 끝의 접수 번호 18자리로 가린다
const filingId = (f) => { const m = /\/(\d{10})-?(\d{2})-?(\d{6})(?=[/.])/.exec(f.url || ''); return m ? m.slice(1).join('') : `${f.form}|${f.filed}|${f.url || ''}`; };
export function mergeFilings(...lists) {
  const seen = new Set(), out = []; for (const f of lists.flat()) { const id = filingId(f); if (!seen.has(id)) { seen.add(id); out.push(f); } }
  return out.sort((a, b) => (a.filed < b.filed ? 1 : a.filed > b.filed ? -1 : 0));
}

// ---------------------------------------------------------------- 기간 값(매출·이익·현금흐름)을 날짜에 맞춰 고르기
// 출처는 어떤 항목의 '최근 12개월' 값을 몇 해 전에서 멈춘 채 그대로 보낸다(에이비엘바이오의 잉여현금흐름은 2022-06-30, 애플의 이자비용은 2023-09-30 이 끝).
// 그래서 값마다 기간이 끝난 날을 보고, 너무 오래된 값은 쓰지 않고, 두 값의 비율은 같은 날에 끝난 값끼리만 낸다.
//  at(key, end): 그날에 끝난 1년 치. 최근 12개월 값 → 이어진 네 분기의 합 → 연간 값 순서로 찾는다
//  flow(key): 쓸 수 있는 가장 최근 값   pair(a, b): 두 항목 모두 쓸 수 있는 가장 최근 날의 값 둘
const FLOW_CORE = ['NetIncome', 'EBIT', 'OperatingCashFlow', 'TotalRevenue'];
export function periodFlows(fund) {
  const A = (fund && fund.annual) || {}, Q = (fund && fund.quarterly) || {}, T = (fund && fund.trailing) || {}, none = { v: NaN, date: null, basis: '', derived: false };
  const on = (arr, d) => sorted(arr).find((p) => p.date === d);
  const four = (k, end) => {
    const s = sorted(pick(Q, k)), i = s.findIndex((p) => p.date === end); if (i < 3) return null;
    const w = s.slice(i - 3, i + 1);
    for (let j = 1; j < 4; j++) { const g = dayGap(w[j - 1].date, w[j].date); if (g < 80 || g > 100) return null; }   // 반년마다 내는 회사의 값 넷은 2년 치라서 더하면 안 된다
    return { value: w.reduce((a, p) => a + p.value, 0), derived: w.some((p) => p.derived) };
  };
  const at = (k, end) => {
    const t = on(pick(T, k), end); if (t) return { v: t.value, date: end, kind: 'ttm', basis: `최근 12개월(${end}까지)`, derived: !!t.derived };
    const q = four(k, end); if (q) return { v: q.value, date: end, kind: 'ttm', basis: `최근 네 분기 합(${end}까지)`, derived: q.derived };
    const a = on(pick(A, k), end); return a ? { v: a.value, date: end, kind: 'annual', basis: `연간(${end})`, derived: !!a.derived } : null;
  };
  const ends = (k) => [...new Set([T, Q, A].flatMap((o) => sorted(pick(o, k)).map((p) => p.date)))].filter((d) => at(k, d)).sort().reverse();
  const top = (list) => list.filter(Boolean).sort().pop() || null;
  const ref = top(FLOW_CORE.map((k) => ends(k)[0])), lastA = top(FLOW_CORE.map((k) => (lastPoint(pick(A, k)) || {}).date));
  const fresh = (p) => {
    if (!p || !ref) return !!p;
    if (p.kind === 'annual' && lastA && dayGap(p.date, lastA) <= 20) return true;      // 회사의 가장 최근 회계연도 값
    return dayGap(p.date, ref) <= 200;
  };
  const stopped = (k) => { const e = ends(k)[0]; return e ? `이 항목의 자료가 ${e}에서 멈춰 쓰지 않음` : ''; };
  const flow = (k) => { for (const d of ends(k)) { const p = at(k, d); if (fresh(p)) return p; } return { ...none, basis: stopped(k) }; };
  const pair = (a, b) => {
    const eb = new Set(ends(b)); for (const d of ends(a)) if (eb.has(d)) { const p = at(a, d), q = at(b, d); if (fresh(p) && fresh(q)) return [p, q]; }
    const why = !isNum(flow(a).v) ? stopped(a) : !isNum(flow(b).v) ? stopped(b) : ''; return [{ ...none, basis: why }, { ...none, basis: why }];
  };
  return { at, flow, pair, ends };
}

// 재무 비율. fund 는 /api/fundamentals 응답(값의 단위는 주가와 같아야 한다. 다르면 scaleFund 로 먼저 바꾼다), price 는 현재가, splits 는 차트의 분할 목록.
// 주가와 재무제표의 통화를 맞추지 못했으면(sameCurrency=false) 시가총액이 드는 배수는 계산하지 않는다.
// capPrice: 회사 전체의 시가총액에 쓸 주가. 우선주를 보고 있을 때 보통주의 주가를 준다(주식 수에는 보통주가 훨씬 많이 들어 있어, 우선주 주가를 곱하면 회사 값이 크게 작아진다).
//  PER·PBR·PSR 은 '이 종목의 주가 ÷ 한 주 몫'이라 그대로 두고, 빚까지 견주는 것(EV, P/FCF, FCF 수익률)만 회사 전체의 값으로 낸다. 모르면(NaN) 그것들만 비운다. 주지 않으면 price 와 같다.
// shareFactor: 주가 1주가 재무제표의 보통주 몇 주인지(예탁증서 비율 등, shareBasisCheck 로 잰 값). 1 이 아니면 주식 수를 그만큼 나눠 주가 1주 기준으로 맞춘다.
export function buildRatios(fund, price, { splits = [], sameCurrency = true, dividendsPerShareTtm = NaN, dividendCount = 0, shareFactor = 1, capPrice = price } = {}) {
  const A = fund.annual || {}, Q = fund.quarterly || {}, P = periodFlows(fund), { flow, pair } = P;
  // 잔액(자기자본·차입금 …): 분기와 연간 가운데 최근 것. 다른 잔액보다 400일 넘게 묵은 값은 쓰지 않는다
  const points = (k) => { const m = new Map(); for (const p of sorted(pick(A, k))) m.set(p.date, p); for (const p of sorted(pick(Q, k))) m.set(p.date, p); return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1)); };
  const balRef = ['TotalAssets', 'StockholdersEquity'].map((k) => (points(k).pop() || {}).date).filter(Boolean).sort().pop();
  const stock = (k) => { const p = points(k).pop(); return p ? { v: balRef && dayGap(p.date, balRef) > 400 ? NaN : p.value, date: p.date, stale: !!balRef && dayGap(p.date, balRef) > 400 } : { v: NaN, date: '' }; };
  const stockPair = (a, b, f = (x, y) => y) => { const mb = new Map(points(b).map((p) => [p.date, p.value])), p = points(a).filter((x) => mb.has(x.date)).pop(); return p && !(balRef && dayGap(p.date, balRef) > 400) ? [p.value, f(p.value, mb.get(p.date)), p.date] : [NaN, NaN, '']; };
  const rev = flow('TotalRevenue'), ni = flow('NetIncome'), ebitda = flow('EBITDA'), fcf = flow('FreeCashFlow');
  // 주주 몫: 우선주 배당을 뺀 순이익과 우선주 자본을 뺀 자기자본. 같은 기간·같은 날의 값이 있을 때만 쓴다(은행처럼 우선주가 많은 곳은 몇 % 다르다)
  const nc = ni.date ? P.at('NetIncomeCommonStockholders', ni.date) : null, niC = nc ? { ...nc, own: nc.v !== ni.v } : { ...ni, own: false };
  const eq = stock('StockholdersEquity'), ce = points('CommonStockEquity').find((p) => p.date === eq.date), eqC = ce && isNum(eq.v) ? { v: ce.value, date: ce.date, own: ce.value !== eq.v } : { ...eq, own: false };
  const assets = stock('TotalAssets'), debt = stock('TotalDebt');
  const c1 = stock('CashCashEquivalentsAndShortTermInvestments'), c2 = stock('CashAndCashEquivalents'), cash = !isNum(c1.v) || (isNum(c2.v) && dayGap(c1.date, c2.date) > 200) ? c2 : c1;
  const sharePoint = points('OrdinarySharesNumber').pop() || points('ShareIssued').pop() || null;
  const sf = isNum(shareFactor) && shareFactor > 0 ? shareFactor : 1, shares = splitAdjustedShares(sharePoint, splits) / sf, splitLater = sharePoint && ni.date ? splitAdjustedShares({ date: ni.date, value: 1 }, splits) !== 1 : false;
  const mcap = sameCurrency && isNum(shares) && isNum(price) ? shares * price : NaN, whole = sameCurrency && isNum(shares) && isNum(capPrice) ? shares * capPrice : NaN;
  // 차입금·현금 줄이 아예 없으면 0 으로 보고(netDebtNote 로 알린다), 있는데 오래돼 못 쓰는 것이면 계산하지 않는다
  const netDebt = debt.stale || cash.stale || (!isNum(debt.v) && !isNum(cash.v)) ? NaN : (isNum(debt.v) ? debt.v : 0) - (isNum(cash.v) ? cash.v : 0);
  const netDebtNote = !isNum(netDebt) ? '차입금과 현금 자료가 없거나 오래돼 순차입금을 계산하지 않았습니다' : !isNum(debt.v) ? '차입금 항목이 없어 0으로 보았습니다' : !isNum(cash.v) ? '현금 항목이 없어 0으로 보았습니다' : '';
  const ev = isNum(whole) ? whole + netDebt : NaN;
  const div = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? a / b : NaN), pos = (a, b) => (isNum(a) && isNum(b) && b > 0 ? a / b : NaN);
  // 같은 기간끼리 나눈 비율: [값, 기준, 다시 계산한 값이 들었는가]
  const ratio = (a, b, f) => { const [x, y] = pair(a, b); return [f(x.v, y.v), x.basis, x.derived || y.derived]; };
  // 한 해 성장률: 꼭 1년 떨어진 연간 값 둘로만 낸다
  const yoy = (k, f) => { const s = sorted(pick(A, k)), b = s[s.length - 1], a = s[s.length - 2], ok = a && b && Math.abs(dayGap(a.date, b.date) - 365) <= 20; return [ok ? f(b.value, a.value) : NaN, ok ? `연간(${b.date})` : '', ok && !!(a.derived || b.derived)]; };
  const rs = pick(A, 'TotalRevenue'), g3 = spanCagr(rs, 3);
  // 주당순이익: 보고된 희석 EPS(없으면 기본 EPS). 주식 수를 주가 1주 기준으로 맞췄거나 보고 뒤에 액면분할이 있었으면 보고된 값은 기준이 달라, 보통주 몫 순이익 ÷ 주식 수로 낸다.
  let eps = flow('DilutedEPS'), epsBasis = `보고된 희석 주당순이익, ${eps.basis}`;
  if (!isNum(eps.v)) { eps = flow('BasicEPS'); epsBasis = `보고된 기본 주당순이익, ${eps.basis}`; }
  if (sf !== 1 || splitLater || !isNum(eps.v)) { eps = { v: isNum(niC.v) && shares > 0 ? niC.v / shares : NaN }; epsBasis = `${niC.own ? '보통주 몫 ' : ''}순이익(${niC.basis}) ÷ 주식 수${sf !== 1 ? '(주가 1주 기준으로 맞춘 값)' : ''}`; }
  if (!isNum(eps.v)) epsBasis = '';
  // 부채비율의 분모는 자본총계(자산총계 − 부채총계)다. 자회사의 다른 주주 몫까지 든 값이라야 네이버 금융의 부채비율과 같아진다(현대차 2026-06-30: 191.33%. 지배주주 몫 자기자본으로 나누면 211.8%)
  const own = ' · 우선주 배당을 뺀 순이익', [de, deq, dDate] = stockPair('TotalDebt', 'StockholdersEquity'), [li, leq, lDate] = stockPair('TotalLiabilitiesNetMinorityInterest', 'TotalAssets', (l, a) => a - l), [ca, cl, cDate] = stockPair('CurrentAssets', 'CurrentLiabilities');
  const both = niC.own && eqC.own, abs = (f) => (a, b) => f(a, Math.abs(b));
  const items = [
    ['per', 'PER(주가수익비율)', pos(mcap, niC.v), 'x', `${niC.basis}${niC.own ? own : ''}`], ['pbr', 'PBR(주가순자산비율)', pos(mcap, eqC.v), 'x', `${eqC.date}${eqC.own ? ' · 우선주 몫을 뺀 자기자본' : ''}`],
    ['psr', 'PSR(주가매출비율)', pos(mcap, rev.v), 'x', rev.basis, rev.derived], ['evEbitda', 'EV/EBITDA', pos(ev, ebitda.v), 'x', ebitda.basis, ebitda.derived],
    ['evSales', 'EV/매출', pos(ev, rev.v), 'x', rev.basis, rev.derived], ['pfcf', 'P/FCF', pos(whole, fcf.v), 'x', fcf.basis],
    ['fcfYield', 'FCF 수익률', div(fcf.v, whole), '%', fcf.basis], ['divYield', '배당수익률', isNum(dividendsPerShareTtm) && price > 0 ? dividendsPerShareTtm / price : NaN, '%', dividendCount > 0 ? `최근 12개월 배당 ${dividendCount}회` : '최근 12개월 배당'],
    ['grossMargin', '매출총이익률', '%', ratio('GrossProfit', 'TotalRevenue', div)], ['opMargin', '영업이익률', '%', ratio('OperatingIncome', 'TotalRevenue', div)],
    ['netMargin', '순이익률', '%', ratio('NetIncome', 'TotalRevenue', div)], ['fcfMargin', 'FCF 마진', '%', ratio('FreeCashFlow', 'TotalRevenue', div)],
    ['roe', 'ROE(자기자본이익률)', both ? pos(niC.v, eqC.v) : pos(ni.v, eq.v), '%', `${ni.basis}${both ? ' · 보통주 몫' : ''}`], ['roa', 'ROA(총자산이익률)', pos(ni.v, assets.v), '%', ni.basis],
    ['liabEquity', '부채비율(부채총계 ÷ 자본총계)', pos(li, leq), '%', lDate], ['debtEquity', '차입금비율(차입금 ÷ 자기자본)', pos(de, deq), '%', dDate], ['currentRatio', '유동비율', pos(ca, cl), 'x', cDate],
    ['interestCover', '이자보상배율', 'x', ratio('EBIT', 'InterestExpense', abs(pos))], ['revGrowth', '매출 성장률(전년 대비)', '%', yoy('TotalRevenue', (b, a) => (a > 0 ? b / a - 1 : NaN))],
    ['revCagr3', '매출 3년 연평균 성장', g3.value, '%', isNum(g3.value) ? `연간(${g3.from} → ${g3.to}${g3.years < 3 ? `, ${g3.years}년치뿐` : ''})` : '', rs.some((p) => p.derived)], ['niGrowth', '순이익 성장률(전년 대비)', '%', yoy('NetIncome', (b, a) => (a > 0 && b > 0 ? b / a - 1 : NaN))],
    ['capexSales', '설비투자/매출', '%', ratio('CapitalExpenditure', 'TotalRevenue', (a, b) => div(Math.abs(a), b))], ['cashConv', '영업현금흐름/순이익', 'x', ratio('OperatingCashFlow', 'NetIncome', pos)],
  ].map((r) => (Array.isArray(r[3]) ? [r[0], r[1], r[3][0], r[2], r[3][1], r[3][2]] : r)).map(([key, label, value, fmt, basis, derived]) => ({ key, label, value, fmt, basis: basis || '', derived: !!derived && isNum(value) }));
  const byKey = Object.fromEntries(items.map((i) => [i.key, i.value]));
  return { items, byKey, shares, sharesDate: sharePoint ? sharePoint.date : null, marketCap: mcap, companyCap: whole, enterpriseValue: ev, netDebt, netDebtNote, eps: eps.v, epsBasis, bvps: isNum(shares) && shares > 0 ? eqC.v / shares : NaN,
    fcf: fcf.v, fcfDate: fcf.date, fcfBasis: fcf.basis, revenue: rev.v, netIncome: ni.v, netIncomeCommon: niC.v, ebitda: ebitda.v, equity: eq.v, equityCommon: eqC.v, debt: debt.v, cash: cash.v, sameCurrency, shareFactor: sf };
}

// 재무제표의 돈 값을 모두 k 배 한 사본(주식 수는 그대로). 재무제표 통화와 주가 단위가 다를 때 주가 쪽 단위로 맞추는 데 쓴다.
// 모든 해에 같은 환율 하나를 곱하므로 이익률·성장률은 바뀌지 않는다.
const SHARE_KEYS = new Set(['OrdinarySharesNumber', 'ShareIssued', 'DilutedAverageShares', 'BasicAverageShares', 'PreferredSharesNumber', 'TreasurySharesNumber']);
export function scaleFund(fund, k) {
  const part = (o) => Object.fromEntries(Object.entries(o || {}).map(([key, rows]) => [key, SHARE_KEYS.has(key) ? rows : (rows || []).map((p) => (p && isNum(p.value) ? { ...p, value: p.value * k } : p))]));
  return { ...fund, annual: part(fund.annual), quarterly: part(fund.quarterly), trailing: part(fund.trailing) };
}

// 최근 12개월 배당. 배당락일은 해마다 며칠씩 옮겨 다녀, 365일로 딱 자르면 분기 배당이 다섯 번이나 세 번으로 세어지는 때가 있다.
// 그래서 380일 안의 배당을 모으고, 그 안에 350일 넘게 뒤의 배당이 있는 것(1년 뒤의 짝이 이미 나온 것)은 뺀다. { sum, n }
export function ttmDividends(divs, now) {
  const w = (divs || []).filter((d) => d && isNum(d.amount) && d.t >= now - 380 * 86400 && d.t <= now), keep = w.filter((p) => !w.some((q) => q.t - p.t >= 350 * 86400));
  return { sum: keep.length ? keep.reduce((s, d) => s + d.amount, 0) : NaN, n: keep.length };
}

// 이자를 내기 전의 잉여현금흐름. 출처의 잉여현금흐름은 이자를 내고 난 값이라, 그대로 할인율(차입 비용이 이미 들어 있음)로 할인하고 순차입금을 또 빼면 이자를 두 번 빼게 된다.
// 되돌리는 값 = (이자비용 − 이자수익) × (1 − 세율), 모두 같은 기간. 현금에서 생긴 이자수익도 빼야 순현금을 두 번 세지 않는다.
// 이자수익 줄이 없으면 빚이 현금보다 많을 때만 이자비용을 되돌린다. 이자비용 줄이 없으면 그대로 둔다(adj 는 NaN).
export function unleveredFcf(flows, end, { taxRate = 0.21, netDebt = 0 } = {}) {
  const f = end ? flows.at('FreeCashFlow', end) : null; if (!f) return { raw: NaN, adj: NaN, value: NaN, why: 'none' };
  const ie = flows.at('InterestExpense', end), ii = flows.at('InterestIncome', end), cost = ie ? Math.abs(ie.v) : NaN;
  if (!ie || (!ii && !(netDebt > 0))) return { raw: f.v, adj: NaN, value: f.v, expense: cost, income: ii ? ii.v : NaN, why: !ie ? 'noExpense' : 'noIncome' };
  const adj = (cost - (ii ? ii.v : 0)) * (1 - taxRate); return { raw: f.v, adj, value: f.v + adj, expense: cost, income: ii ? ii.v : NaN, why: ii ? 'net' : 'expenseOnly' };
}

// 출처가 희석 주당순이익을 비워 보내면 보통주 몫 순이익 ÷ 그때의 주식 수로 채운 사본을 준다(추이 표와 이익 증가율 점검에 쓴다).
// 한국 종목은 주식 수에 우선주가 들었다 빠졌다 해서(아래 shareBasisSwitch), 이어진 두 값이 5% 넘게 다르면 그 기간 종류(연간·분기)는 채우지 않고 fund.epsHeld 에 적는다.
// LG전자는 연간 값은 고른데 분기 값만 1.626억 → 1.794억 주로 뛴다. 그대로 나누면 순이익이 72% 늘어난 때에 주당순이익은 56% 늘어난 것으로 나온다.
export function fillEps(fund) {
  const out = { ...fund }, held = []; let made = false;
  for (const part of ['annual', 'quarterly']) {
    const o = fund[part] || {}; if (pick(o, 'DilutedEPS').length) continue;
    const ni = new Map(sorted(pick(o, 'NetIncome')).map((p) => [p.date, p])), nc = new Map(sorted(pick(o, 'NetIncomeCommonStockholders')).map((p) => [p.date, p]));
    const sh = sorted(pick(o, 'OrdinarySharesNumber')).filter((p) => p.value > 0 && ni.has(p.date)); if (!sh.length) continue;
    if (isKr(fund) && sh.some((p, i) => i > 0 && Math.abs(p.value / sh[i - 1].value - 1) > 0.05)) { held.push(part); continue; }
    out[part] = { ...o, DilutedEPS: sh.map((p) => ({ date: p.date, value: (nc.get(p.date) || ni.get(p.date)).value / p.value, derived: true })) }; made = true;
  }
  if (held.length) out.epsHeld = held;
  return { fund: out, made };
}

// 주식 수의 기준이 주가와 같은지 본다. calc = 재무제표 주식 수 × 주가, ref = 다른 출처(나스닥 요약)의 시가총액.
// 예탁증서(ADR) 1주가 보통주 여러 주이면 calc 가 그 배수만큼 커진다. 비율은 두 값에서 잰 것만 쓴다(회사 정관에 적힌 known 은 예외).
// 10% 안쪽 차이는 기준일·주가 시각 차이로 보고 그대로 둔다.
//  4.5배 아래: 2 이상의 정수(또는 1/정수)에서 10% 안이면 그 정수로 맞추고, 아니면(1.3배, 3.5배) 고치지 않고 알리기만 한다(status 'gap', far: true).
//  4.5배 위: 단위가 다른 것이 분명하므로 꼭 맞춘다. 정수에서 0.25 안이면 그 정수로, 아니면 잰 비율 그대로 쓰고 어림값이라고 알린다(approx).
//    이 크기에서는 어떤 수든 정수의 10% 안에 들어, 가까운 정수로 맞추면 근거 없는 수가 된다(버크셔 B주는 1,555 로 재지만 실제는 1,500).
// 2026-12-09 에 본 실제 예:
//   리오 틴토(RIO) 1.29배는 Yahoo 주식 수가 영국·호주 두 법인을 합친 것이고 나스닥 시가총액은 영국 법인 몫이라 생긴 차이다.
//     이익도 두 법인 합계이므로 주식 수를 줄이면 PER 이 29% 낮게 나온다(전에는 잰 비율로 줄였다).
//   디아지오(DEO) 3.66배는 1 ADR = 보통주 4주인데 나스닥 쪽 주식 수가 달라 생긴 차이다(전에는 3.66 으로 맞춰 9% 어긋났다).
// 회사 정관에 바꾸는 비율이 적힌 주식 종류: 버크셔 해서웨이 A주 1주 = B주 1,500주. Yahoo 의 주식 수는 A주로 바꾼 수라서 B주에 그대로 쓰면 1,500배 어긋난다.
export const KNOWN_CLASS = { 'BRK-B': { factor: 1 / 1500, k: 1500 } };
export function shareBasisCheck(calc, ref, known = null) {
  if (!isNum(calc) || !(calc > 0) || !isNum(ref) || !(ref > 0)) return { status: 'unknown', factor: 1, ratio: NaN, rounded: false };
  const ratio = calc / ref;
  if (known && Math.abs(ratio / known.factor - 1) <= 0.1) return { status: 'adjusted', factor: known.factor, ratio, rounded: false, k: known.k, official: true };
  if (ratio >= 0.9 && ratio <= 1.1) return { status: 'ok', factor: 1, ratio, rounded: false };
  const big = ratio >= 1, x = big ? ratio : 1 / ratio, k = Math.round(x);
  if (x > 4.5 && (x > 20 || Math.abs(x - k) > 0.25)) return { status: 'adjusted', factor: ratio, ratio, rounded: false, approx: true };
  if (!(k >= 2 && Math.abs(x / k - 1) <= 0.1)) return { status: 'gap', factor: 1, ratio, rounded: false, far: !(ratio >= 0.8 && ratio <= 1.25) };
  return { status: 'adjusted', factor: big ? k : 1 / k, ratio, rounded: true, k };
}

// 잉여현금흐름으로 값을 재는 방법(DCF, FCF 수익률 등)이 맞는 업종인지. summary 는 나스닥 종목 요약(sector, industry).
// 은행·보험·증권은 예금·대출·투자 자산의 움직임이 영업현금흐름에 섞여 잉여현금흐름이 회사의 벌이를 나타내지 못한다.
// 업종 자료가 없을 때(미국 밖 종목): 최근 연간 손익계산서의 모양으로 가린다. 매출원가·매출총이익이 없고,
// 이자수익이 영업수익의 절반 이상이거나 순이자이익이 30% 이상이거나 보험료 수익이 20% 이상이면 은행·증권·보험으로 본다.
// 2026-12-09 에 Yahoo 자료로 본 값: KB금융·신한지주·미래에셋증권·삼성화재·미쓰비시UFJ·HSBC·JP모건은 금융, 삼성전자·네이버·카카오·한국전력·SK텔레콤·소프트뱅크·텐센트·비자·애플은 아님.
export function statementFinancial(fund) {
  const A = (fund && fund.annual) || {}, last = (k) => lastValue(A[k]);
  const rev = isNum(last('OperatingRevenue')) && last('OperatingRevenue') > 0 ? last('OperatingRevenue') : last('TotalRevenue');
  if (isNum(last('GrossProfit')) || isNum(last('CostOfRevenue')) || !(rev > 0)) return null;
  const ii = last('InterestIncome'), nii = last('NetInterestIncome'), prem = last('TotalPremiumsEarned');
  const why = isNum(ii) && ii >= 0.5 * rev ? `이자수익이 영업수익의 ${Math.round((ii / rev) * 100)}%`
    : isNum(nii) && Math.abs(nii) >= 0.3 * rev ? `순이자이익이 영업수익의 ${Math.round((Math.abs(nii) / rev) * 100)}%`
    : isNum(prem) && Math.abs(prem) >= 0.2 * rev ? `보험료 수익이 영업수익의 ${Math.round((Math.abs(prem) / rev) * 100)}%` : '';
  return why ? `매출원가가 없고 ${why}` : null;
}
export function cashFlowFit(summary, fund = null) {
  const sec = summary && typeof summary.sector === 'string' ? summary.sector.trim() : '', ind = summary && typeof summary.industry === 'string' ? summary.industry.trim() : '';
  if (!sec) {
    const why = statementFinancial(fund);
    if (why) return { financial: true, known: true, guessed: true, sector: '', industry: '', reason: `금융업으로 보이는 종목(업종 자료가 없어 손익계산서로 추정: ${why})은 예금·대출·투자 자산의 움직임이 영업현금흐름에 섞여, 잉여현금흐름으로 값을 재는 방법(DCF·FCF 수익률)이 맞지 않습니다` };
    return { financial: false, known: false, reason: '' };
  }
  const financial = /^finance$|^financials?$/i.test(sec);
  return { financial, known: true, sector: sec, industry: ind,
    reason: financial ? `금융업(나스닥 업종: ${sec}${ind ? ` · ${ind}` : ''})은 예금·대출·투자 자산의 움직임이 영업현금흐름에 섞여, 잉여현금흐름으로 값을 재는 방법(DCF·FCF 수익률)이 맞지 않습니다` : '' };
}

// 미국 단기 국채 지수(^IRX 등)는 할인율로 적힌다. 채권 수익률(^TNX 등)과 견주려면 채권 환산 수익률로 바꾼다.
// d: 할인율(%), days: 남은 날수(3개월 국채 91일). 수익률 = 365 × d ÷ (360 − d × days)  (d 는 소수)
export function billDiscountToBey(dPct, days = 91) {
  if (!isNum(dPct)) return NaN; const d = dPct / 100, den = 360 - d * days;
  return den > 0 ? ((365 * d) / den) * 100 : NaN;
}

// 주식 수를 세는 기준이 바뀌었는가. Yahoo 의 한국 종목 주식 수는 우선주가 들었다 빠졌다 해서(삼성전자 59.4억 → 66.3억 → 57.9억 주) 주식을 더 찍은 것처럼 보인다.
// 마지막 연간 값이 한 해 앞과 5% 넘게 다르고, 그 값에서 벗어났던 주식 수가 1년 안에 다시 한 해 앞 값으로(3% 안) 돌아왔으면 기준이 바뀐 것으로 본다.
// 돌아온 것만 센다: 늘어난 채로 있거나(슈퍼마이크로 5.94억 → 6.57억 → 6.59억 주) 조금씩 줄어드는 것(보다폰의 자사주 소각)은 정말로 바뀐 것이다.
// 우선주 수가 함께 오면, 늘거나 준 발행 주식 수가 우선주 수와 비슷한지로도(20% 안) 본다.
// 한국 종목에만 쓴다. 다른 나라 종목에서는 이런 일을 보지 못했고, 회사를 사며 늘린 주식을 되사들여 줄이는 곳(엑슨모빌)이 비슷한 모양이 된다.
const isKr = (fund) => /\.K[SQ]$/i.test((fund && fund.symbol) || '');
export function shareBasisSwitch(fund) {
  if (!isKr(fund)) return false;
  const A = (fund && fund.annual) || {}, Q = (fund && fund.quarterly) || {}, s = sorted(pick(A, 'OrdinarySharesNumber')), b = s[s.length - 1], a = s[s.length - 2];
  if (!a || !b || !(a.value > 0) || Math.abs(b.value / a.value - 1) <= 0.05) return false;
  const off = (p) => Math.abs(p.value / a.value - 1), path = sorted([...pick(Q, 'OrdinarySharesNumber').filter((p) => p.date !== b.date), b]).filter((p) => p.date > a.date && dayGap(b.date, p.date) <= 370), left = path.findIndex((p) => off(p) > 0.05);
  if (path.slice(left + 1).some((p) => off(p) <= 0.03)) return true;
  const pref = lastValue(pick(Q, 'PreferredSharesNumber')) || lastValue(pick(A, 'PreferredSharesNumber')), i = sorted(pick(A, 'ShareIssued')), d = i.length >= 2 ? Math.abs(i[i.length - 1].value - i[i.length - 2].value) : NaN;
  return pref > 0 && isNum(d) && Math.abs(d / pref - 1) <= 0.2;
}

// 금융업(financial)은 예금과 대출이 영업현금흐름에 섞여 뜻이 없으므로 현금흐름 두 항목을 판정하지 않는다.
// 피오트로스키 F 점수(9 항목). 꼭 1년 떨어진 연간 자료 2개 연도가 있어야 한다. 항목마다 그 두 날짜의 값만 쓴다.
export function piotroski(fund, { financial = false } = {}) {
  const A = fund.annual || {}, ni = sorted(pick(A, 'NetIncome')), d0 = (ni[ni.length - 1] || {}).date, d1 = (ni.find((p) => Math.abs(dayGap(p.date, d0) - 365) <= 20) || {}).date;
  const v = (k, i) => { const p = sorted(pick(A, k)).find((x) => x.date === (i ? d1 : d0)); return p ? p.value : NaN; };
  const need = ['NetIncome', 'TotalAssets', ...(financial ? [] : ['OperatingCashFlow'])], BANK = '금융업이라 보지 않음';
  if (!d0 || !d1 || need.some((k) => !isNum(v(k, 0)) || !isNum(v(k, 1)))) return null;
  const roa0 = v('NetIncome', 0) / v('TotalAssets', 0), roa1 = v('NetIncome', 1) / v('TotalAssets', 1);
  const lev = (i) => v('TotalDebt', i) / v('TotalAssets', i), cr = (i) => v('CurrentAssets', i) / v('CurrentLiabilities', i);
  const gm = (i) => v('GrossProfit', i) / v('TotalRevenue', i), at = (i) => v('TotalRevenue', i) / v('TotalAssets', i);
  const sh = (i) => { const a = v('OrdinarySharesNumber', i); return isNum(a) ? a : v('DilutedAverageShares', i); }, sw = shareBasisSwitch(fund);
  const tests = [
    ['순이익이 흑자', v('NetIncome', 0) > 0], ['영업현금흐름이 흑자', financial ? null : v('OperatingCashFlow', 0) > 0, financial ? BANK : ''], ['총자산이익률이 전년보다 높음', roa0 > roa1],
    ['영업현금흐름이 순이익보다 큼', financial ? null : v('OperatingCashFlow', 0) > v('NetIncome', 0), financial ? BANK : ''], ['차입금 비중이 전년보다 낮음', isNum(lev(0)) && isNum(lev(1)) ? lev(0) <= lev(1) : null],
    ['유동비율이 전년보다 높음', isNum(cr(0)) && isNum(cr(1)) ? cr(0) > cr(1) : null], ['주식 수가 늘지 않음', sw ? null : isNum(sh(0)) && isNum(sh(1)) ? sh(0) <= sh(1) * 1.001 : null, sw ? '출처의 주식 수 기준이 바뀌어 판정하지 않음' : ''],
    ['매출총이익률이 전년보다 높음', isNum(gm(0)) && isNum(gm(1)) ? gm(0) > gm(1) : null], ['자산회전율이 전년보다 높음', isNum(at(0)) && isNum(at(1)) ? at(0) > at(1) : null],
  ].map(([label, pass, why]) => ({ label, pass, why: pass === null ? why || '자료 없음' : '' }));
  return { score: tests.filter((t) => t.pass === true).length, known: tests.filter((t) => t.pass !== null).length, items: tests, date: d0, prevDate: d1 };
}

// 알트만 Z 점수(제조업 상장사 식). 금융업에는 맞지 않는다.
// 재무상태표의 네 값은 모두 있는 가장 최근 날(분기 포함) 하루의 것으로, 영업이익(이자·세금 전)과 매출은 같은 날에 끝난 최근 12개월(없으면 연간)의 것으로 낸다. 시가총액은 지금 값이다.
// 항목마다 따로 최근 값을 고르면 날짜가 섞이고, 연간만 쓰면 길게는 열 달 전 재무제표에 오늘 시가총액을 견주게 된다. date: 재무상태표의 날, flowDate·flowBasis: 이익과 매출의 기간
export function altmanZ(fund, marketCap) {
  const A = fund.annual || {}, Q = fund.quarterly || {}, KEYS = ['TotalAssets', 'TotalLiabilitiesNetMinorityInterest', 'WorkingCapital', 'RetainedEarnings'], at = (k, d) => (sorted(pick(Q, k)).find((p) => p.date === d) || sorted(pick(A, k)).find((p) => p.date === d) || {}).value;
  const d = [...new Set([...pick(Q, 'TotalAssets'), ...pick(A, 'TotalAssets')].filter(Boolean).map((p) => p.date))].sort().reverse().find((x) => KEYS.every((k) => isNum(at(k, x)))); if (!d) return null;
  const [ta, tl, wc, re] = KEYS.map((k) => at(k, d)), [ebit, rev] = periodFlows(fund).pair('EBIT', 'TotalRevenue');
  if (![ebit.v, rev.v, marketCap].every(isNum) || Math.abs(dayGap(ebit.date, d)) > 200 || !(ta > 0) || !(tl > 0)) return null;
  const z = 1.2 * (wc / ta) + 1.4 * (re / ta) + 3.3 * (ebit.v / ta) + 0.6 * (marketCap / tl) + 1.0 * (rev.v / ta);
  return { z, zone: z > 2.99 ? '안전 구간' : z >= 1.81 ? '회색 구간' : '주의 구간', date: d, flowDate: ebit.date, flowBasis: ebit.basis };
}

// 그레이엄 수: sqrt(22.5 x 주당순이익 x 주당순자산)
export const grahamNumber = (eps, bvps) => (eps > 0 && bvps > 0 ? Math.sqrt(22.5 * eps * bvps) : NaN);

const med = (a) => { const s = a.filter(isNum).sort((x, y) => x - y); if (!s.length) return NaN; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// 같은 회사의 다른 주식(알파벳 A주와 C주, 우선주)을 가리기 위한 이름 앞부분. '(', class, series 뒤는 주식 종류를 적은 글이라 버린다
const NAME_DROP = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'plc', 'the', 'of', 'and', 'holdings', 'holding', 'group', 'sa', 'nv', 'ag', 'se', 'common', 'stock', 'com']);
export const companyKey = (name) => String(name || '').toLowerCase().replace(/\bclass [a-z]\b.*|\bseries [a-z]\b.*|\(.*/g, '').replace(/[^a-z0-9가-힣 ]/g, ' ').split(/\s+/).filter((w) => w && !NAME_DROP.has(w)).slice(0, 3).join(' ');
// 비교할 회사 고르기. rows 는 나스닥 종목 목록의 줄 [기호, 이름, …, 5: 시가총액, …, 8: 나라], cap 은 견줄 회사의 시가총액, not 은 뺄 회사 이름.
// 시가총액이 1/10~10배인 곳을 먼저, 그 안에서는 미국 회사를 먼저(외국 예탁증서는 재무제표 통화와 예탁 비율 때문에 배수가 덜 정확하다), 그다음 크기가 가까운 순서로 n 곳.
// 크기가 맞는 곳이 least 곳이 안 되면 크기가 다른 곳으로 least 곳까지만 채운다(애플에는 같은 산업에 비슷한 크기가 없다).
export function pickPeers(rows, cap, { not = [], n = 5, least = 4 } = {}) {
  const seen = new Set(not.map(companyKey).filter(Boolean)), gap = (r) => Math.abs(Math.log(r[5] / cap)), far = (r) => gap(r) > Math.log(10), us = (r) => (r[8] === 'United States' ? 0 : 1), out = [];
  for (const r of (rows || []).filter((x) => x && x[5] > 0 && cap > 0).sort((a, b) => far(a) - far(b) || us(a) - us(b) || gap(a) - gap(b))) {
    const key = companyKey(r[1]) || r[0]; if (seen.has(key) || out.length >= (far(r) ? Math.min(least, n) : n)) continue;
    seen.add(key); out.push(r[0]);
  }
  return out;
}

// 중앙값이 이보다 크면 주당 가치를 내지 않는다. 이익이나 현금흐름이 0에 가까운 회사들의 배수라, 곱해 봐야 뜻이 없다(삼성전자의 처음 비교군은 P/FCF 262배였다)
const COMPS_MAX = { per: 100, psr: 50, pbr: 50, evEbitda: 100, pfcf: 100 };
// counts: 배수마다 실제로 쓴 회사 수. 적자인 회사는 PER 이 비어 빠지므로, 다섯 곳을 넣었어도 한 회사의 배수가 그대로 중앙값이 되기도 한다.
// 동종 비교: peers = [{symbol, ratios(buildRatios 결과)}], target 도 같은 모양. 동종 중앙값 배수로 본 주당 가치.
export function comps(target, peers) {
  const keys = ['per', 'pbr', 'psr', 'evEbitda', 'evSales', 'pfcf', 'grossMargin', 'opMargin', 'netMargin', 'roe', 'revGrowth', 'debtEquity', 'liabEquity'];
  const median = Object.fromEntries(keys.map((k) => [k, med(peers.map((p) => p.ratios.byKey[k]))])), counts = Object.fromEntries(keys.map((k) => [k, peers.filter((p) => isNum(p.ratios.byKey[k])).length]));
  const t = target.ratios, sh = t.shares, implied = [];
  const extreme = [], add = (k, name, value) => {
    const m = median[k], equityValue = value(m); if (!isNum(equityValue) || !(equityValue > 0) || !(sh > 0)) return;
    if (m > COMPS_MAX[k]) extreme.push({ key: k, name, multiple: m, max: COMPS_MAX[k] }); else implied.push({ label: `동종 ${name} 중앙값 적용`, perShare: equityValue / sh, basis: `${name} ${fmtX(m)}${counts[k] < peers.length ? ` (${peers.length}곳 가운데 ${counts[k]}곳)` : ''}`, key: k, n: counts[k], name, multiple: m });
  };
  if (t.sameCurrency) {
    add('per', 'PER', (m) => m * (isNum(t.netIncomeCommon) ? t.netIncomeCommon : t.netIncome));
    add('psr', 'PSR', (m) => m * t.revenue);
    add('pbr', 'PBR', (m) => m * (isNum(t.equityCommon) ? t.equityCommon : t.equity));
    add('evEbitda', 'EV/EBITDA', (m) => m * t.ebitda - t.netDebt);
    add('pfcf', 'P/FCF', (m) => m * t.fcf);
  }
  return { keys, median, counts, implied, extreme };
}
const fmtX = (v) => (isNum(v) ? `${v.toFixed(1)}배` : '-');

// SEC 8-K 항목 번호 풀이. 점이 없는 번호는 2004년 8월까지 쓰던 옛 번호다
export const SEC_8K_ITEMS = { '1.01': '중요 계약 체결', '1.02': '중요 계약 종료', '1.03': '파산·법정관리', '2.01': '자산 인수·처분 완료', '2.02': '실적 발표', '2.03': '채무 발생', '2.04': '채무 조기 상환 사유',
  '2.05': '구조조정 비용', '2.06': '자산 손상', '3.01': '상장 유지 요건 미달 통지', '3.02': '미등록 주식 발행', '3.03': '주주 권리 변경', '4.01': '감사인 변경', '4.02': '과거 재무제표 신뢰 불가',
  '5.01': '지배권 변동', '5.02': '임원·이사 선임·퇴임', '5.03': '정관 변경', '5.07': '주주총회 표결 결과', '7.01': '공정공시(Reg FD)', '8.01': '기타 사건', '9.01': '재무제표·첨부 자료', '1.05': '사이버 보안 사고', '5.05': '윤리 강령 변경', '5.08': '주주의 이사 후보 추천',
  '1': '지배권 변동', '2': '자산 인수·처분', '3': '파산·법정관리', '4': '감사인 변경', '5': '기타 사건', '6': '이사 사임', '7': '재무제표·첨부 자료', '8': '결산월 변경', '9': '공정공시(Reg FD)', '10': '윤리 강령 변경', '11': '연금 계좌 거래 정지', '12': '실적 발표' };
export const SEC_FORM_NAMES = { '10-K': '연차 보고서', '10-K405': '연차 보고서(옛 서식)', '10-KT': '연차 보고서(결산월을 바꾼 해)', '40-F': '캐나다 기업 연차 보고서', '10-Q': '분기 보고서', '8-K': '수시 공시', '4': '내부자 거래(Form 4)', '3': '내부자 최초 보유 신고', '5': '내부자 연간 신고', 'DEF 14A': '주주총회 소집 통지',
  '13F-HR': '기관 보유 내역(13F)', 'SC 13G': '5% 이상 보유(13G)', 'SC 13G/A': '5% 이상 보유 정정', 'SC 13D': '5% 이상 보유(13D)', '144': '내부자 매도 예정 신고', 'S-8': '임직원 주식 보상 등록', '20-F': '외국 기업 연차 보고서', '6-K': '외국 기업 수시 공시', '424B2': '증권 발행 설명서' };
