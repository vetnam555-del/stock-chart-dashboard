// 기관 보유·내부자 거래·실적 예상치·실적 발표 달력에 쓰는 순수 계산과 정리. 화면(DOM)도 통신도 모른다.
// 출처(나스닥 공개 자료)가 주는 값의 단위와 여기서 돌려주는 단위:
//   - 기관 보유 비율, 변동 %, 예상 대비 차이 % 는 '퍼센트 수'(1.5 = 1.5%)로 온다. 여기서는 모두 비율(0.015)로 돌려준다.
//   - 발행 주식 수와 보유 가치 합계는 백만 단위, 기관별 가치는 천 달러 단위로 온다. 여기서는 주·달러로 돌려준다.
// 계산할 수 없는 값은 NaN 이다(화면은 '-' 로 적는다).
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : NaN);
const p2 = (x) => String(x).padStart(2, '0');

// ---------------------------------------------------------------- 날짜와 종목 기호
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// 'Sep 2026', 'Oct/2026', '2026-09', '2026-09-30' → 연×12 + (월-1). 읽지 못하면 NaN
export function monthIndex(s) {
  const t = String(s == null ? '' : s).trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(t);
  if (m) { const mo = +m[2]; return mo >= 1 && mo <= 12 ? +m[1] * 12 + mo - 1 : NaN; }
  m = /^([A-Za-z]{3})[A-Za-z]*[\s/.-]+(\d{4})$/.exec(t);
  if (m) { const k = MONTHS.indexOf(m[1].toLowerCase()); return k >= 0 ? +m[2] * 12 + k : NaN; }
  return NaN;
}
export const monthLabel = (idx) => (isNum(idx) ? `${Math.floor(idx / 12)}-${p2((idx % 12) + 1)}` : '-');

const parseIso = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso == null ? '' : iso)); return m ? [+m[1], +m[2], +m[3]] : null; };
const isoOf = (y, m, d) => `${y}-${p2(m)}-${p2(d)}`;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
// 날짜에 달을 더한다(빼려면 음수). 그 달에 없는 날이면 말일로 맞춘다. 날짜를 읽지 못하면 null
export function addMonths(iso, n) {
  const p = parseIso(iso); if (!p) return null;
  const k = p[0] * 12 + (p[1] - 1) + n, y = Math.floor(k / 12), m = k - y * 12 + 1;
  return isoOf(y, m, Math.min(p[2], daysIn(y, m)));
}
// b 가 a 보다 며칠 뒤인지
export function dayDiff(a, b) {
  const x = parseIso(a), y = parseIso(b); if (!x || !y) return NaN;
  return Math.round((Date.UTC(y[0], y[1] - 1, y[2]) - Date.UTC(x[0], x[1] - 1, x[2])) / 86400000);
}
export const weekdayKo = (iso) => { const p = parseIso(iso); return p ? '일월화수목금토'[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] : ''; };
// 이 컴퓨터 시각으로 본 날짜
export const localIso = (d = new Date()) => isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
// 미국 동부 시각으로 본 날짜(실적 달력과 발표일이 이 기준이다). 시간대 자료를 쓸 수 없으면 null
export function easternIso(d = new Date()) {
  try {
    const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)) p[x.type] = x.value;
    return /^\d{4}$/.test(p.year || '') && /^\d{2}$/.test(p.month || '') && /^\d{2}$/.test(p.day || '') ? `${p.year}-${p.month}-${p.day}` : null;
  } catch (e) { return null; }
}

// 나스닥은 BRK.B, 야후는 BRK-B 로 적는다. 견줄 때는 한쪽으로 맞춘다
export const normSym = (s) => String(s == null ? '' : s).trim().toUpperCase().replace(/-/g, '.');
export const yahooSym = (s) => String(s == null ? '' : s).trim().toUpperCase().replace(/\./g, '-');

// ---------------------------------------------------------------- 실적과 예상치
export const pctUnit = (v) => (isNum(v) ? v / 100 : NaN);   // 퍼센트 수 → 비율
// 발표 값이 예상치보다 얼마나 컸는지(예상치의 크기에 대한 비율). 예상치가 0 이면 계산하지 않는다
export const surpriseRatio = (eps, consensus) => (isNum(eps) && isNum(consensus) && consensus !== 0 ? (eps - consensus) / Math.abs(consensus) : NaN);
// 선행 주가수익비율 = 지금 주가 ÷ 예상 주당순이익. 예상 이익이 0 이하면 뜻이 없어 계산하지 않는다
export const forwardPE = (price, eps) => (isNum(price) && price > 0 && isNum(eps) && eps > 0 ? price / eps : NaN);
// 성장률 = 뒤 값 ÷ 앞 값 − 1. 앞 값이 0 이하(적자)면 계산하지 않는다
export const growthRate = (from, to) => (isNum(from) && from > 0 && isNum(to) ? to / from - 1 : NaN);
// 목표가가 지금 주가보다 몇 % 위(+)·아래(−)인지
export const targetGap = (target, price) => (isNum(target) && target > 0 && isNum(price) && price > 0 ? target / price - 1 : NaN);

// 지난 분기 실적 줄. 최근 분기부터. 차이는 출처 값이 있으면 그것을, 없으면 직접 계산한 값을 쓴다
export function surpriseRows(surprise) {
  const key = (r) => (isNum(r.month) ? r.month : -1);
  return (surprise || []).filter(Boolean).map((r) => {
    const month = monthIndex(r.quarter), own = surpriseRatio(r.eps, r.consensus), src = pctUnit(r.surprisePct);
    return { quarter: r.quarter == null ? '' : String(r.quarter), month, label: isNum(month) ? monthLabel(month) : String(r.quarter || '-'), reported: r.reported || null,
      eps: num(r.eps), consensus: num(r.consensus), surprise: isNum(src) ? src : own, surpriseOwn: own, fromSource: isNum(src) };
  }).sort((a, b) => key(b) - key(a));
}
// 최근 4분기 발표 주당순이익의 합. 분기가 석 달 간격으로 이어진 4개가 모두 있을 때만 계산한다
export function trailingEps(surprise) {
  const rows = surpriseRows(surprise).filter((r) => isNum(r.month)).slice(0, 4), none = { eps: NaN, from: null, to: null, lastMonth: NaN };
  if (rows.length < 4 || rows.some((r) => !isNum(r.eps))) return none;
  for (let i = 1; i < 4; i++) if (rows[i - 1].month - rows[i].month !== 3) return none;
  return { eps: rows.reduce((s, r) => s + r.eps, 0), from: rows[3].label, to: rows[0].label, lastMonth: rows[0].month };
}
// 앞으로의 예상치 줄(분기 또는 연간). 출처가 준 순서 그대로
export function forecastRows(list) {
  return (list || []).filter(Boolean).map((r) => { const month = monthIndex(r.end);
    return { end: r.end == null ? '' : String(r.end), month, label: isNum(month) ? monthLabel(month) : String(r.end || '-'), consensus: num(r.consensus), high: num(r.high), low: num(r.low), n: num(r.n), up: num(r.up), down: num(r.down) }; });
}
// 연간 예상치 줄마다 선행 주가수익비율과 한 해 앞 대비 성장률을 붙인다.
// 성장률의 기준: 바로 앞 줄이 꼭 12달 앞이면 그 예상치. 첫 줄은 최근 4분기 발표 값의 합이 꼭 12달 앞에서 끝날 때(= 바로 앞 회계연도)만 그 합.
export function yearlyOutlook(yearly, price, trailing = null) {
  const rows = forecastRows(yearly);
  return rows.map((r, i) => {
    const prev = i > 0 ? rows[i - 1] : null; let base = NaN, baseKind = null, baseLabel = null;
    if (prev && r.month - prev.month === 12) { base = prev.consensus; baseKind = 'forecast'; baseLabel = prev.label; }
    else if (!prev && trailing && isNum(trailing.eps) && r.month - trailing.lastMonth === 12) { base = trailing.eps; baseKind = 'reported'; baseLabel = trailing.to; }
    return { ...r, pe: forwardPE(price, r.consensus), base, baseKind, baseLabel, growth: growthRate(base, r.consensus) };
  });
}

// ---------------------------------------------------------------- 기관 보유
export const sharesOutstanding = (sharesOutMil) => (isNum(sharesOutMil) && sharesOutMil > 0 ? sharesOutMil * 1e6 : NaN);
// 발행 주식 가운데 몇 % 인지(비율)
export const shareOfOutstanding = (shares, sharesOutMil) => { const so = sharesOutstanding(sharesOutMil); return isNum(shares) && isNum(so) ? shares / so : NaN; };

export const POSITION_ORDER = ['increased', 'decreased', 'held', 'total', 'new', 'soldOut'];
export const POSITION_KO = { increased: '늘린 곳', decreased: '줄인 곳', held: '그대로 둔 곳', total: '합계', new: '새로 산 곳', soldOut: '모두 판 곳' };
// 주식 수 칸이 줄마다 다른 것을 뜻한다. 늘린 곳·줄인 곳은 보유량이 아니라 바뀐 양이다(기관 목록을 끝까지 받아 변동을 더해 보면 맞는다: AAPL, RIVN, MXC).
// '그대로 둔 곳' 줄에는 출처가 '합계 − 늘린 양 − 줄인 양'을 적는다. 그 기관들의 보유량이 아니므로 뜻을 적지 않고, 화면은 그 칸을 비운다.
const POSITION_MEANS = { increased: '늘린 주식', decreased: '줄인 주식', total: '보유 주식', new: '늘린 주식', soldOut: '줄인 주식' };
export function positionRows(positions) {
  const rank = (k) => { const i = POSITION_ORDER.indexOf(k); return i < 0 ? POSITION_ORDER.length : i; };
  return (positions || []).filter(Boolean).map((p, i) => ({ key: p.key, label: POSITION_KO[p.key] || String(p.key == null ? '-' : p.key), holders: num(p.holders), shares: num(p.shares), means: POSITION_MEANS[p.key] || '', i }))
    .sort((a, b) => rank(a.key) - rank(b.key) || a.i - b.i);
}
// 늘린 곳 + 줄인 곳 + 그대로 둔 곳이 합계와 같은지. 견줄 값이 하나라도 없으면 null
export function positionsAddUp(positions) {
  const by = Object.fromEntries((positions || []).filter(Boolean).map((p) => [p.key, p]));
  const one = (f) => { const v = ['increased', 'decreased', 'held', 'total'].map((k) => (by[k] ? by[k][f] : NaN)); return v.every(isNum) ? v[0] + v[1] + v[2] === v[3] : null; };
  return { holders: one('holders'), shares: one('shares') };
}
// 기관 줄. 가치는 달러, 변동 % 와 발행 주식 대비는 비율
export function holderRows(holders, sharesOutMil) {
  return (holders || []).filter(Boolean).map((r) => ({ name: r.name || '-', date: r.date || null, shares: num(r.shares), change: num(r.change), changeRatio: pctUnit(r.changePct),
    value: isNum(r.valueK) ? r.valueK * 1000 : NaN, pctOut: shareOfOutstanding(r.shares, sharesOutMil) }));
}
// 보고가 멈춘 줄: 가장 최근 기준일보다 100일 넘게 늦은 것(한 분기 늦은 곳은 92일이라 남는다). 날짜가 없는 줄은 가리지 않는다.
// 출처는 이름이나 법인이 바뀐 기관의 옛 줄을 그대로 둔다. 뱅가드는 2026년부터 여러 법인이 따로 보고하는데 2025-12-31 에 멈춘 'Vanguard Group Inc' 줄도 남아 있어, 다 더하면 같은 주식을 두 번 센다.
export function staleHolders(rows) {
  const latest = reportDates(rows).latest; return latest ? (rows || []).filter((r) => r.date && dayDiff(r.date, latest) > 100) : [];
}
// 멈춘 줄 가운데, 같은 주식을 새 법인들이 다시 보고하고 있는 것(뱅가드). 나머지 멈춘 줄은 대신하는 줄이 있는지 알 수 없다
export function supersededHolders(rows) {
  const stale = staleHolders(rows), vg = (r) => /^vanguard\b/i.test(r.name); return (rows || []).some((r) => vg(r) && !stale.includes(r)) ? stale.filter(vg) : [];
}
// 주식 수가 많은 순으로 n 곳과 그 합. 보고가 멈춘 줄은 빼고 stale 로 돌려준다
export function topHolders(rows, n = 10) {
  const stale = staleHolders(rows), top = (rows || []).filter((r) => isNum(r.shares) && !stale.includes(r)).sort((a, b) => b.shares - a.shares).slice(0, n);
  return { rows: top, stale, shares: top.reduce((s, r) => s + r.shares, 0), pctOut: top.length && top.every((r) => isNum(r.pctOut)) ? top.reduce((s, r) => s + r.pctOut, 0) : NaN };
}
// 가치 ÷ 주식 수 = 그 줄에 쓰인 주가. 기관마다 같은 값이면 same (가치가 100만 달러 넘는 줄만 본다: 천 달러 단위 반올림 때문)
export function holderPrice(rows) {
  const ps = (rows || []).filter((r) => isNum(r.value) && r.value >= 1e6 && r.shares > 0).map((r) => r.value / r.shares).sort((a, b) => a - b), n = ps.length;
  if (!n) return { price: NaN, same: false, n: 0 };
  return { price: n % 2 ? ps[(n - 1) / 2] : (ps[n / 2 - 1] + ps[n / 2]) / 2, same: n >= 2 && ps[n - 1] / ps[0] - 1 < 0.002, n };
}
// 보고 기준일별 기관 수. 최근 날짜부터
export function reportDates(rows) {
  const by = new Map(); for (const r of rows || []) if (r && r.date) by.set(r.date, (by.get(r.date) || 0) + 1);
  const groups = [...by.entries()].map(([date, n]) => ({ date, n })).sort((a, b) => (a.date < b.date ? 1 : -1));
  return { groups, latest: groups.length ? groups[0].date : null, oldest: groups.length ? groups[groups.length - 1].date : null };
}

// ---------------------------------------------------------------- 내부자 거래
export const TRADE_KO = { Sell: '매도', 'Automatic Sell': '자동 매도', Buy: '매수', 'Automatic Buy': '자동 매수', 'Option Execute': '옵션 행사',
  'Disposition (Non Open Market)': '장외 처분', 'Acquisition (Non Open Market)': '장외 취득', Gift: '증여' };
export const RELATION_KO = { Officer: '임원', Director: '이사' };
export const OWN_KO = { Direct: '직접', Indirect: '간접' };
// 아는 값은 한국어로, 모르는 값은 원문 그대로, 빈 값은 '-'
const ko = (map, v) => (v == null || v === '' ? '-' : Object.prototype.hasOwnProperty.call(map, v) ? map[v] : String(v));
export const tradeTypeKo = (t) => ko(TRADE_KO, t);
export const relationKo = (r) => ko(RELATION_KO, r);
export const ownKo = (o) => ko(OWN_KO, o);

const OPEN_BUY = ['Buy', 'Automatic Buy'], OPEN_SELL = ['Sell', 'Automatic Sell'], OFF_BUY = ['Acquisition (Non Open Market)'], OFF_SELL = ['Disposition (Non Open Market)'];
// 장내 매수 +1, 장내 매도 −1, 그 밖(옵션 행사, 장외 취득·처분, 증여 등) 0
export const tradeDir = (t) => (OPEN_BUY.includes(t) ? 1 : OPEN_SELL.includes(t) ? -1 : 0);
// 금액 = 주식 수 × 단가. 단가가 없거나 0 이면 계산하지 않는다
export const tradeValue = (shares, price) => (isNum(shares) && isNum(price) && price > 0 ? shares * price : NaN);
export function insiderRows(rows) {
  return (rows || []).filter(Boolean).map((r) => ({ date: r.date || null, insider: r.insider || '-', relation: relationKo(r.relation), type: r.type == null ? '' : String(r.type), typeKo: tradeTypeKo(r.type), own: ownKo(r.own),
    dir: tradeDir(r.type), shares: num(r.shares), price: isNum(r.price) && r.price > 0 ? r.price : NaN, value: tradeValue(r.shares, r.price), held: num(r.held) }));
}
// since(그 날 포함) 뒤의 거래를 종류별로 센다. since 가 없으면 받은 줄 모두.
// buysAll 은 장내 매수 + 장외 취득, sellsAll 은 장내 매도 + 장외 처분이다. 나스닥의 기간별 '매수'·'매도' 집계가 이렇게 센 값과 맞는다
// (애플의 매도, 엔비디아의 매수로 확인. 옵션 행사와 증여는 어느 쪽에도 들어가지 않는다). netOpen 은 장내 거래만, netAll 은 buysAll − sellsAll.
export function insiderTally(rows, since = null) {
  const sel = (rows || []).filter((r) => r && r.date && (!since || r.date >= since)), by = new Map();
  for (const r of sel) {
    const k = r.type == null || r.type === '' ? '-' : String(r.type), g = by.get(k) || { type: k, typeKo: tradeTypeKo(r.type), dir: tradeDir(r.type), n: 0, shares: 0 };
    g.n += 1; g.shares += isNum(r.shares) ? r.shares : 0; by.set(k, g);
  }
  const pick = (types) => types.reduce((a, t) => { const g = by.get(t); return g ? { n: a.n + g.n, shares: a.shares + g.shares } : a; }, { n: 0, shares: 0 });
  const buys = pick(OPEN_BUY), sells = pick(OPEN_SELL), offBuys = pick(OFF_BUY), offSells = pick(OFF_SELL);
  const buysAll = { n: buys.n + offBuys.n, shares: buys.shares + offBuys.shares }, sellsAll = { n: sells.n + offSells.n, shares: sells.shares + offSells.shares };
  return { since: since || null, n: sel.length, byType: [...by.values()].sort((a, b) => b.n - a.n || (a.type < b.type ? -1 : 1)), buys, sells, offBuys, offSells, buysAll, sellsAll,
    netOpen: buys.shares - sells.shares, netAll: buysAll.shares - sellsAll.shares };
}
// 오늘에서 3달 전·12달 전부터의 집계. covered: 받은 줄이 그 기간을 다 덮는지(전체를 다 받았거나, 가장 오래된 줄이 기간 시작보다 앞)
export function insiderWindows(rows, today, total = null) {
  const list = (rows || []).filter((r) => r && r.date), oldest = list.reduce((m, r) => (m === null || r.date < m ? r.date : m), null);
  const all = isNum(total) && list.length >= total, one = (months) => { const since = addMonths(today, -months); return { ...insiderTally(rows, since), covered: all || (oldest !== null && since !== null && oldest < since) }; };
  return { m3: one(3), m12: one(12), oldest, received: list.length };
}

// ---------------------------------------------------------------- 실적 발표 달력
export const CAL_COLUMNS = ['symbol', 'name', 'time', 'marketCap', 'epsForecast', 'estimates', 'fiscalQuarter', 'lastYearEps', 'lastYearDate'];
export const calTimeKo = (t) => (t === 'pre' ? '장 전' : t === 'after' ? '장 뒤' : '미정');
// 배열로 온 한 줄을 이름 붙은 값으로
export function calRow(arr, columns = CAL_COLUMNS) {
  const o = {}; (columns && columns.length ? columns : CAL_COLUMNS).forEach((k, i) => { o[k] = Array.isArray(arr) ? arr[i] : undefined; });
  return { symbol: o.symbol == null ? '' : String(o.symbol), name: o.name == null ? '' : String(o.name), time: o.time === 'pre' || o.time === 'after' ? o.time : '', marketCap: num(o.marketCap), epsForecast: num(o.epsForecast), estimates: num(o.estimates),
    fiscalQuarter: o.fiscalQuarter == null ? '' : String(o.fiscalQuarter), lastYearEps: num(o.lastYearEps), lastYearDate: o.lastYearDate || null };
}
// 날짜별 줄. count 는 그 날 발표 예정인 곳의 수(그 날짜를 받지 못했으면 null)
export function calendarDays(cal) {
  const cols = cal && cal.columns;
  return ((cal && cal.days) || []).filter((d) => d && d.date).map((d) => ({ date: d.date, count: isNum(d.count) ? d.count : null, rows: (d.rows || []).map((r) => calRow(r, cols)) }));
}
export function calendarRange(cal) {
  const days = calendarDays(cal);
  return { from: days.length ? days[0].date : null, to: days.length ? days[days.length - 1].date : null, days: days.length, missing: days.filter((d) => d.count === null).map((d) => d.date) };
}
// 달력에서 한 종목을 찾는다(가장 이른 날). 없으면 null
export function findInCalendar(cal, symbol) {
  const want = normSym(symbol); if (!want) return null;
  for (const d of calendarDays(cal)) { const r = d.rows.find((x) => normSym(x.symbol) === want); if (r) return { date: d.date, ...r }; }
  return null;
}
// 하루치 줄을 관심 종목(watch), 그 밖의 시가총액 큰 순 topN 곳(top), 나머지(rest)로 나눈다. 시가총액이 없는 곳은 맨 뒤
export function splitDay(rows, watchSymbols, topN = 8) {
  const want = new Set([...(watchSymbols || [])].map(normSym)), cap = (r) => (isNum(r.marketCap) ? r.marketCap : -1);
  const sorted = (rows || []).map((r, i) => ({ r, i })).sort((a, b) => cap(b.r) - cap(a.r) || a.i - b.i).map((x) => x.r);
  const watch = sorted.filter((r) => want.has(normSym(r.symbol))), others = sorted.filter((r) => !want.has(normSym(r.symbol)));
  return { watch, top: others.slice(0, topN), rest: others.slice(topN) };
}
// 관심 종목의 발표 일정. 날짜 순, 같은 날은 시가총액 큰 순
export function watchEvents(cal, watchSymbols) {
  const out = [];
  for (const d of calendarDays(cal)) for (const r of splitDay(d.rows, watchSymbols, 0).watch) out.push({ date: d.date, ...r });
  return out;
}
