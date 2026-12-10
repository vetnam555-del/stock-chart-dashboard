// 시장에서 찾기의 셈(화면 없음): 받은 목록을 조건으로 거르고 줄을 세운다. 2단계에서는 1년 종가로 이동평균·RSI·52주 위치를 셈한다.
import { fmt } from '../ui/dom.js';
import { gapBefore } from './report.js';
import * as I from './indicators.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const DAY = 86400, YEAR_MIN = 350 * DAY;   // 받은 1년치가 이보다 짧으면 상장한 지 1년이 안 된 종목이다

export const MARKETS = [['US', '미국'], ['KR', '한국 전체'], ['KOSPI', '코스피'], ['KOSDAQ', '코스닥']];
export const ccyOf = (market) => (market === 'US' ? 'USD' : 'KRW');
export const TOP_TECH = 60, PAGE = 100;

// ---------------------------------------------------------------- 목록 한 벌 → 줄
// 열의 순서는 서버의 columns 로 찾는다. 모르는 값은 NaN(0 이 아니다)
export function listRows(d) {
  const at = Object.fromEntries((d && d.columns ? d.columns : []).map((k, i) => [k, i])), num = (r, k) => (isNum(r[at[k]]) ? r[at[k]] : NaN), text = (r, k) => (r[at[k]] == null ? '' : String(r[at[k]]).trim());
  return ((d && d.rows) || []).map((r) => ({ symbol: r[at.symbol], name: text(r, 'name') || r[at.symbol], price: num(r, 'price'), chg: num(r, 'changePct') / 100, cap: num(r, 'marketCap') > 0 ? num(r, 'marketCap') : NaN,
    volume: num(r, 'volume'), value: num(r, 'value'), sector: text(r, 'sector'), industry: text(r, 'industry'), country: text(r, 'country') }));
}
// 한국 목록은 장이 열리기 전이면 등락과 거래량이 모두 0 으로 온다. 움직이지 않은 것이 아니라 아직 값이 없는 것이라 비워 둔다
export const noTrades = (rows) => rows.length > 0 && rows.every((r) => !(r.volume > 0));
export const blankTrades = (rows) => rows.map((r) => ({ ...r, chg: NaN, volume: NaN, value: NaN }));
// 업종 목록에서 같은 일: 오른·내린·그대로인 종목이 하나도 세어지지 않았다
export const industriesIdle = (rows) => rows.length > 0 && rows.every((r) => !(r.up > 0) && !(r.down > 0) && !(r.flat > 0));

// ---------------------------------------------------------------- 목록이 어느 날의 값인가
// 출처의 목록에는 날짜가 없고, 나스닥 것은 장이 끝난 뒤에도 전날 값일 때가 있다. 목록의 값과 등락률에서 되짚은 '앞 거래일 종가'를
// 큰 종목 여럿의 일봉(날짜가 있다)과 맞춰 보아 날짜를 정한다. 장중에도 앞 거래일 종가는 바뀌지 않으므로 그대로 쓸 수 있다.
// 되짚은 값이 일봉의 마지막 종가와 같으면 목록이 일봉보다 앞선 것이다(Yahoo 는 장이 열리고 15~20분 동안 오늘 봉을 주지 않는다). 그때 날짜는 오늘이다.
//  sample: listRows 의 줄, items: getSpark 의 items, tz: 거래소 시간대, today: 그곳의 오늘 날짜 → { day, latest(일봉의 마지막 날), late, matched, checked } 또는 모르면 day 가 null
const SAME = 3e-4, BACK = 6;
export function listDay(sample, items, tz, today = fmt.at(Date.now() / 1000, tz, false)) {
  const votes = new Map(), lasts = new Map(), add = (m, k) => m.set(k, (m.get(k) || 0) + 1), top = (m) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]; let checked = 0;
  for (const r of sample) {
    const p = closesOf(items && items[r.symbol]), n = p.t.length; if (n < 2 || !(r.price > 0) || !isNum(r.chg) || r.chg <= -1) continue;
    checked++; add(lasts, fmt.at(p.t[n - 1], tz, false));
    const was = r.price / (1 + r.chg); if (Math.abs(was / p.c[n - 1] - 1) < SAME && today > fmt.at(p.t[n - 1], tz, false)) add(votes, today);
    for (let i = n - 1; i >= Math.max(1, n - BACK); i--) if (Math.abs(was / p.c[i - 1] - 1) < SAME) add(votes, fmt.at(p.t[i], tz, false));
  }
  const v = top(votes), l = top(lasts), ok = v && v[1] >= 3 && v[1] > checked / 2;
  return { day: ok ? v[0] : null, latest: l ? l[0] : null, late: !!ok && !!l && v[0] < l[0], matched: v ? v[1] : 0, checked };
}
function closesOf(item) {
  const t = [], c = []; ((item && item.t) || []).forEach((x, i) => { if (isNum(x) && isNum(item.c[i])) { t.push(x); c.push(item.c[i]); } });
  return { t, c };
}

// ---------------------------------------------------------------- 1단계 조건
// 화면에 적는 단위: 시가총액은 억, 거래대금은 미국 만 달러·한국 억 원. 저장하는 조건도 이 단위다
export const UNITS = { USD: { cap: 1e8, capName: '억 달러', value: 1e4, valueName: '만 달러', price: '달러' }, KRW: { cap: 1e8, capName: '억 원', value: 1e8, valueName: '억 원', price: '원' } };
export const BANDS = {
  USD: [[10000, null, '1조 달러 이상'], [1000, null, '1,000억 달러 이상'], [100, null, '100억 달러 이상'], [20, null, '20억 달러 이상'], [20, 100, '20억~100억 달러'], [3, 20, '3억~20억 달러'], [null, 3, '3억 달러 아래'], [null, null, '모두']],
  KRW: [[100000, null, '10조 원 이상'], [10000, null, '1조 원 이상'], [1000, null, '1,000억 원 이상'], [1000, 10000, '1,000억~1조 원'], [null, 1000, '1,000억 원 아래'], [null, null, '모두']],
};
export const PRESETS = [['up', '많이 오른 순'], ['down', '많이 내린 순'], ['value', '거래대금 큰 순'], ['cap', '시가총액 큰 순']];
const PRESET_SORT = { up: { key: 'chg', dir: -1 }, down: { key: 'chg', dir: 1 }, value: { key: 'value', dir: -1 }, cap: { key: 'cap', dir: -1 } };
export const presetSort = (id) => ({ ...(PRESET_SORT[id] || PRESET_SORT.cap) });
const NUMS = ['minCap', 'maxCap', 'minValue', 'minChg', 'maxChg', 'minPrice', 'maxPrice'];
// 아주 작거나 거의 거래되지 않는 종목은 몇 주만 사고팔려도 크게 움직여 등락 순위를 다 채운다. 그래서 처음에는 빼 둔다
export const defaultFilter = (ccy) => ({ minCap: ccy === 'KRW' ? 1000 : 20, maxCap: null, minValue: ccy === 'KRW' ? 10 : 1000, minChg: null, maxChg: null, minPrice: null, maxPrice: null, sector: '', group: '', kind: ccy === 'KRW' ? '주식' : '', industry: '', q: '' });
export function cleanFilter(raw, ccy) {
  const d = defaultFilter(ccy), f = raw && typeof raw === 'object' ? raw : {}, out = { ...d };
  for (const k of NUMS) if (k in f && (f[k] === null || isNum(f[k]))) out[k] = f[k];
  for (const k of ['sector', 'group', 'kind', 'industry']) if (typeof f[k] === 'string') out[k] = f[k];
  return out;   // 이름으로 거르는 글(q)은 다음에 열 때 남아 있으면 헷갈려서 되살리지 않는다
}
// 조건에 맞는 줄. 조건에 쓰는 값이 비어 있는 종목은 맞는지 알 수 없어 빼고, 그 수를 따로 센다
//  f.also: 이름이 맞는 것으로 칠 기호들(목록에 영어 이름만 있는 미국 종목을 한글로 찾을 때). 경계와 같은 값은 넣는다. 4.02 ÷ 100 과 4.02 × 0.01 은 마지막 자리가 달라서 아주 작은 차이는 같은 것으로 본다
const below = (v, lim) => v < lim - Math.abs(lim) * 1e-9, above = (v, lim) => v > lim + Math.abs(lim) * 1e-9;
export function filterRows(rows, f, ccy) {
  const u = UNITS[ccy], q = String(f.q || '').trim().toLowerCase(), range = [['cap', f.minCap, f.maxCap, u.cap], ['value', f.minValue, null, u.value], ['chg', f.minChg, f.maxChg, 0.01], ['price', f.minPrice, f.maxPrice, 1]].filter(([, lo, hi]) => lo != null || hi != null);
  let unknown = 0;
  const out = rows.filter((r) => {
    if (f.sector && r.sector !== (f.sector === NO_SECTOR ? '' : f.sector)) return false; if (f.group && groupOfIndustry(r.industry) !== f.group) return false; if (f.kind && r.sector !== f.kind) return false;
    if (q && !r.name.toLowerCase().includes(q) && !r.symbol.toLowerCase().includes(q) && !(f.also || []).includes(r.symbol)) return false;
    let blank = false;
    for (const [k, lo, hi, per] of range) { if (!isNum(r[k])) { blank = true; continue; } if ((lo != null && below(r[k], lo * per)) || (hi != null && above(r[k], hi * per))) return false; }
    if (blank) unknown++; return !blank;
  });
  return { rows: out, unknown };
}
// 하나도 맞지 않을 때의 까닭: 이름이나 기호가 목록에 없는 것과, 이름은 맞지만 다른 조건에 걸린 것은 고치는 법이 다르다
export function emptyWhy(rows, f, ccy) {
  if (!String(f.q || '').trim()) return '조건에 맞는 종목이 없습니다. 시가총액이나 거래대금의 최소를 낮추거나 ‘조건 처음으로’를 눌러 보세요.';
  const none = { ...defaultFilter(ccy), ...Object.fromEntries(NUMS.map((k) => [k, null])), kind: '' }, n = filterRows(rows, { ...none, q: f.q, also: f.also }, ccy).rows.length;
  return n ? `이름이나 기호가 맞는 종목은 ${fmt.int(n)}개 있지만 다른 조건에 걸러졌습니다. 시가총액, 거래대금, 업종 같은 조건을 풀어 보세요.`
    : `이 이름이나 기호의 종목이 목록에 없습니다.${ccy === 'USD' ? ' 미국 목록에는 영어 이름만 있습니다. 영어 이름이나 기호(예: NVDA)로 찾아 보세요.' : ''}`;
}
// 모르는 값은 방향과 상관없이 맨 뒤로, 같은 값은 시가총액 큰 것부터
export function sortRows(rows, { key, dir }, get = (r) => r[key]) {
  const cap = (r) => (isNum(r.cap) ? r.cap : -1), blank = (v) => v == null || Number.isNaN(v);
  return rows.map((r) => [r, get(r)]).sort(([a, x], [b, y]) => (blank(x) || blank(y) ? blank(x) - blank(y) : x > y ? dir : x < y ? -dir : 0) || cap(b) - cap(a) || (a.symbol < b.symbol ? -1 : 1)).map(([r]) => r);
}
export function pageOf(total, page, size = PAGE) {
  const last = Math.max(0, Math.ceil(total / size) - 1), at = Math.min(Math.max(0, page), last);
  return { page: at, last, from: total ? at * size + 1 : 0, to: Math.min(total, (at + 1) * size) };
}
export const capText = (v, ccy) => (!isNum(v) ? '-' : ccy === 'KRW' ? `${fmt.compact(v)}원` : v >= 1e12 ? `${fmt.num(v / 1e12, 2)}조 달러` : v >= 1e9 ? `${fmt.num(v / 1e8, 0)}억 달러` : `${fmt.compact(v)} 달러`);

// ---------------------------------------------------------------- 2단계: 1년 종가로 셈하는 기술 조건
export function techOf(symbol, item, tz) {
  const { t, c } = closesOf(item), n = c.length; if (n < 2) return null;
  const last = (p) => (n >= p ? I.sma(c, p)[n - 1] : NaN), px = c[n - 1], ma = [20, 60, 120, 200].map(last), year = t[n - 1] - t[0] >= YEAR_MIN, hi = Math.max(...c), lo = Math.min(...c);
  return { price: px, tchg: px / c[n - 2] - 1, day: fmt.at(t[n - 1], tz, false), gap: gapBefore(symbol, { ...item, t }), ret20: n > 20 ? px / c[n - 21] - 1 : NaN, rsi: n >= 30 ? I.rsi(c, 14)[n - 1] : NaN,
    vs20: px / ma[0] - 1, vs200: px / ma[3] - 1, order: !ma.slice(0, 3).every(isNum) ? null : ma[0] > ma[1] && ma[1] > ma[2] ? 1 : ma[0] < ma[1] && ma[1] < ma[2] ? -1 : 0, pos52: year && hi > lo ? (px - lo) / (hi - lo) : NaN };
}
// [열쇠, 이름, 쓰는 값, 맞는지]
const any = ['', '상관없음', null, () => true];
export const CONDS = {
  ma: [any, ['above20', '20일선 위', 'vs20', (v) => v > 0], ['below20', '20일선 아래', 'vs20', (v) => v < 0], ['above200', '200일선 위', 'vs200', (v) => v > 0], ['below200', '200일선 아래', 'vs200', (v) => v < 0], ['up', '정배열(20 > 60 > 120일선)', 'order', (v) => v === 1], ['down', '역배열(20 < 60 < 120일선)', 'order', (v) => v === -1]],
  rsi: [any, ['low', '30 이하', 'rsi', (v) => v <= 30], ['mid', '30~70', 'rsi', (v) => v > 30 && v < 70], ['high', '70 이상', 'rsi', (v) => v >= 70]],
  pos: [any, ['top', '위쪽 10% 안(고점 근처)', 'pos52', (v) => v >= 0.9], ['half', '절반 위', 'pos52', (v) => v >= 0.5], ['bottom', '아래쪽 10% 안(저점 근처)', 'pos52', (v) => v <= 0.1]],
};
// true 맞음, false 아님, null 자료가 모자라 알 수 없음
export function techPasses(x, cond) {
  let unknown = false;
  for (const [k, list] of Object.entries(CONDS)) { const c = list.find((o) => o[0] === (cond && cond[k])) || any; if (!c[2]) continue; const v = x ? x[c[2]] : null; if (!isNum(v)) { unknown = true; continue; } if (!c[3](v)) return false; }
  return unknown ? null : true;
}

// ---------------------------------------------------------------- 나스닥의 업종 이름을 우리말로
export const NO_SECTOR = '-';
export const SECTOR_NAME = { Technology: '기술', 'Health Care': '의료·제약', Finance: '금융', 'Consumer Discretionary': '경기소비재', 'Consumer Staples': '필수소비재', Industrials: '산업재', 'Real Estate': '부동산', Energy: '에너지', Utilities: '유틸리티(전기·가스·수도)', 'Basic Materials': '소재', Telecommunications: '통신', Miscellaneous: '그 밖' };
export const sectorKo = (s) => SECTOR_NAME[s] || (s ? s : '업종 정보 없음');
// 산업은 150여 가지인데 뜻이 겹치는 것이 많아(은행이 세 가지) 묶어서 옮긴다. 묶음에 없는 새 이름은 '그 밖의 산업'이 된다
const INDUSTRY = {
  반도체: ['Semiconductors'],
  소프트웨어: ['Computer Software: Prepackaged Software', 'Computer Software: Programming Data Processing', 'EDP Services'],
  '컴퓨터·전자기기': ['Computer Manufacturing', 'Computer peripheral equipment', 'Computer Communications Equipment', 'Electronic Components', 'Consumer Electronics/Appliances', 'Radio And Television Broadcasting And Communications Equipment', 'Telecommunications Equipment', 'Precision Instruments', 'Office Equipment/Supplies/Services', 'Retail: Computer Software & Peripheral Equipment', 'Electronics Distribution', 'Consumer Electronics/Video Chains'],
  '전기 장비': ['Electrical Products'],
  '바이오·제약': ['Biotechnology: Pharmaceutical Preparations', 'Biotechnology: Biological Products (No Diagnostic Substances)', 'Medicinal Chemicals and Botanical Products', 'Other Pharmaceuticals', 'Pharmaceuticals and Biotechnology', 'Biotechnology: Commercial Physical & Biological Resarch', 'Biotechnology: In Vitro & In Vivo Diagnostic Substances'],
  '의료 기기': ['Medical/Dental Instruments', 'Biotechnology: Electromedical & Electrotherapeutic Apparatus', 'Biotechnology: Laboratory Analytical Instruments', 'Medical Electronics', 'Medical Specialities', 'Ophthalmic Goods'],
  '병원·의료 서비스': ['Medical/Nursing Services', 'Hospital/Nursing Management', 'Misc Health and Biotechnology Services', 'Managed Health Care', 'Retail-Drug Stores and Proprietary Stores'],
  은행: ['Major Banks', 'Banks', 'Commercial Banks', 'Savings Institutions'],
  보험: ['Property-Casualty Insurers', 'Specialty Insurers', 'Life Insurance', 'Accident &Health Insurance'],
  '증권·자산운용': ['Investment Managers', 'Investment Bankers/Brokers/Service', 'Finance/Investors Services', 'Trusts Except Educational Religious and Charitable', 'Diversified Financial Services'],
  '카드·대출·금융 서비스': ['Finance: Consumer Services', 'Finance Companies'],
  '인수 목적 회사(SPAC)': ['Blank Checks'],
  '부동산 투자회사(리츠)': ['Real Estate Investment Trusts'],
  '부동산 개발·관리': ['Real Estate', 'Building operators'],
  자동차: ['Auto Manufacturing', 'Motor Vehicles', 'Auto Parts:O.E.M.', 'Automotive Aftermarket', 'Auto & Home Supply Stores', 'Retail-Auto Dealers and Gas Stations'],
  '항공우주·방위': ['Aerospace', 'Military/Government/Technical', 'Ordnance And Accessories'],
  '기계·산업 장비': ['Industrial Machinery/Components', 'Construction/Ag Equipment/Trucks', 'Fluid Controls', 'Metal Fabrications', 'Industrial Specialties', 'Tools/Hardware', 'Pollution Control Equipment', 'Professional and commerical equipment'],
  '건설·건축 자재': ['Engineering & Construction', 'Homebuilding', 'Building Products', 'Building Materials', 'RETAIL: Building Materials', 'General Bldg Contractors - Nonresidential Bldgs', 'Water Sewer Pipeline Comm & Power Line Construction'],
  '항공·물류·철도': ['Air Freight/Delivery Services', 'Integrated Freight & Logistics', 'Trucking Freight/Courier Services', 'Railroads', 'Transportation Services', 'Other Transportation'],
  해운: ['Marine Transportation'],
  '석유·가스': ['Oil & Gas Production', 'Integrated oil Companies', 'Oil Refining/Marketing', 'Oil/Gas Transmission', 'Oilfield Services/Equipment', 'Oil and Gas Field Machinery'],
  석탄: ['Coal Mining'],
  '전기·가스·수도': ['Electric Utilities: Central', 'Power Generation', 'Natural Gas Distribution', 'Water Supply'],
  '금·은·귀금속': ['Precious Metals'],
  '광업·금속·철강': ['Metal Mining', 'Steel/Iron Ore', 'Aluminum', 'Other Metals and Minerals', 'Mining & Quarrying of Nonmetallic Minerals (No Fuels)'],
  화학: ['Major Chemicals', 'Specialty Chemicals', 'Agricultural Chemicals', 'Paints/Coatings', 'Plastic Products'],
  '포장·종이·목재': ['Containers/Packaging', 'Paper', 'Forest Products'],
  '식품·음료·담배': ['Packaged Foods', 'Specialty Foods', 'Meat/Poultry/Fish', 'Beverages (Production/Distribution)', 'Farming/Seeds/Milling', 'Food Distributors', 'Tobacco'],
  '생활용품·화장품': ['Package Goods/Cosmetics', 'Home Furnishings', 'Consumer Specialties', 'Durable Goods'],
  '의류·신발': ['Apparel', 'Clothing/Shoe/Accessory Stores', 'Shoe Manufacturing', 'Garments and Clothing', 'Textiles'],
  '유통·소매': ['Catalog/Specialty Distribution', 'Department/Specialty Retail Stores', 'Other Specialty Stores', 'Food Chains', 'Wholesale Distributors'],
  '식당·호텔·여가': ['Restaurants', 'Hotels/Resorts', 'Services-Misc. Amusement & Recreation', 'Recreational Games/Products/Toys'],
  '방송·영화·출판': ['Broadcasting', 'Cable & Other Pay Television Services', 'Movies/Entertainment', 'Publishing', 'Newspapers/Magazines', 'Books', 'Advertising'],
  '기업 서비스': ['Business Services', 'Professional Services', 'Diversified Commercial Services', 'Rental/Leasing Companies', 'Misc Corporate Leasing Services', 'Environmental Services', 'Other Consumer Services'],
};
const BY_INDUSTRY = new Map(Object.entries(INDUSTRY).flatMap(([ko, l]) => l.map((x) => [x, ko])));
export const OTHER_GROUP = '그 밖의 산업';
export const groupOfIndustry = (s) => BY_INDUSTRY.get(String(s || '').trim()) || OTHER_GROUP;
// 고른 부문에 실제로 있는 묶음과 종목 수, 많은 순
export function groupsIn(rows, sector = '') {
  const m = new Map(); for (const r of rows) if (!sector || r.sector === (sector === NO_SECTOR ? '' : sector)) { const g = groupOfIndustry(r.industry); m.set(g, (m.get(g) || 0) + 1); }
  return [...m].sort((a, b) => (a[0] === OTHER_GROUP) - (b[0] === OTHER_GROUP) || b[1] - a[1]);
}
