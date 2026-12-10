// 옵션 계산: 블랙-숄즈(연속 배당 수익률 포함) 가격과 그리스 값, 내재 변동성,
// 만기별 집계(등가 변동성, 예상 변동 폭, 풋/콜 비율, 맥스 페인), 만기 손익.
// 순수 계산만 한다(DOM 없음). 가격 식은 유럽식 옵션 기준이다. 미국 주식 옵션은 미국식(만기 전 행사 가능)이라
// 배당이 크거나 깊은 내가격일 때 여기서 낸 내재 변동성·그리스 값과 실제가 조금 다를 수 있다.
import { isNum } from './stats.js';

export const CONTRACT_SIZE = 100;          // 미국 주식 옵션 1계약 = 100주
const YEAR_SEC = 365 * 86400;
const MIN_T = 3600 / YEAR_SEC;             // 만기까지 남은 시간의 아래 끝: 1시간

// ---------------------------------------------------------------- 정규분포
export const normPdf = (x) => Math.exp(-0.5 * x * x) / 2.5066282746310002;
// 누적분포(Hart 의 식을 West 가 정리한 것, 배정밀도). tests/options.mjs 에서 수치 적분과 견준다.
export function normCdf(x) {
  if (!isNum(x)) return x === Infinity ? 1 : x === -Infinity ? 0 : NaN;
  const a = Math.abs(x); let c;
  if (a > 37) c = 0;
  else {
    const e = Math.exp(-a * a / 2);
    if (a < 7.07106781186547) {
      let n = 3.52624965998911e-2 * a + 0.700383064443688;
      n = n * a + 6.37396220353165; n = n * a + 33.912866078383; n = n * a + 112.079291497871;
      n = n * a + 221.213596169931; n = n * a + 220.206867912376;
      let d = 8.83883476483184e-2 * a + 1.75566716318264;
      d = d * a + 16.064177579207; d = d * a + 86.7807322029461; d = d * a + 296.564248779674;
      d = d * a + 637.333633378831; d = d * a + 793.826512519948; d = d * a + 440.413735824752;
      c = (e * n) / d;
    } else {
      let b = a + 0.65; b = a + 4 / b; b = a + 3 / b; b = a + 2 / b; b = a + 1 / b;
      c = e / b / 2.506628274631;
    }
  }
  return x > 0 ? 1 - c : c;
}

// ---------------------------------------------------------------- 블랙-숄즈
const okIn = (S, K, T) => isNum(S) && isNum(K) && isNum(T) && S > 0 && K > 0;
const d12 = (S, K, T, r, q, sigma) => { const sq = sigma * Math.sqrt(T), d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / sq; return [d1, d1 - sq]; };
const isCall = (type) => type === 'call' || type === 'c';

// 변동성이 0 이거나 만기가 지났을 때의 값(선도 가격 기준 내재가치를 할인한 값)
function floorValue(type, S, K, T, r, q) {
  const t = Math.max(0, T), f = S * Math.exp(-q * t) - K * Math.exp(-r * t);
  return Math.max(0, isCall(type) ? f : -f);
}

// 옵션 가격. type: 'call' | 'put', S 기초자산 가격, K 행사가, T 남은 기간(년), r 무위험 금리, q 배당 수익률, sigma 변동성(모두 소수: 0.2 = 20%)
export function bsPrice(type, S, K, T, r = 0, q = 0, sigma = 0) {
  if (!okIn(S, K, T) || !isNum(sigma)) return NaN;
  if (!(T > 0) || !(sigma > 0)) return floorValue(type, S, K, T, r, q);
  const [d1, d2] = d12(S, K, T, r, q, sigma), dq = Math.exp(-q * T), dr = Math.exp(-r * T);
  return isCall(type) ? S * dq * normCdf(d1) - K * dr * normCdf(d2) : K * dr * normCdf(-d2) - S * dq * normCdf(-d1);
}

// 그리스 값. theta 는 하루치(1년을 365일로), vega 는 변동성 1%p 당, rho 는 금리 1%p 당. 모두 1주 기준.
export function bsGreeks(type, S, K, T, r = 0, q = 0, sigma = 0) {
  const none = { delta: NaN, gamma: NaN, theta: NaN, vega: NaN, rho: NaN };
  if (!okIn(S, K, T) || !(T > 0) || !(sigma > 0)) return none;
  const [d1, d2] = d12(S, K, T, r, q, sigma), dq = Math.exp(-q * T), dr = Math.exp(-r * T), pdf = normPdf(d1), sqT = Math.sqrt(T), call = isCall(type);
  const delta = call ? dq * normCdf(d1) : -dq * normCdf(-d1);
  const gamma = (dq * pdf) / (S * sigma * sqT);
  const vega = (S * dq * pdf * sqT) / 100;
  const decay = -(S * dq * pdf * sigma) / (2 * sqT);
  const thetaYear = call ? decay - r * K * dr * normCdf(d2) + q * S * dq * normCdf(d1) : decay + r * K * dr * normCdf(-d2) - q * S * dq * normCdf(-d1);
  const rho = (call ? K * T * dr * normCdf(d2) : -K * T * dr * normCdf(-d2)) / 100;
  return { delta, gamma, theta: thetaYear / 365, vega, rho };
}

// 가격에서 변동성을 거꾸로 푼다(이분법). 풀 수 없으면 null:
// 값이 없거나, 유럽식 옵션이 가질 수 있는 가장 낮은 값(선도 가격 기준 내재가치) 이하이거나, 가장 높은 값 이상일 때.
export function impliedVol(type, price, S, K, T, r = 0, q = 0) {
  if (!okIn(S, K, T) || !isNum(price) || !(price > 0) || !(T > 0)) return null;
  const lo0 = floorValue(type, S, K, T, r, q), hi0 = isCall(type) ? S * Math.exp(-q * T) : K * Math.exp(-r * T);
  if (!(price > lo0 + 1e-10) || !(price < hi0 - 1e-10)) return null;
  let lo = 1e-4, hi = 10;
  if (bsPrice(type, S, K, T, r, q, lo) > price) return null;      // 변동성 0.01% 로도 값이 더 큼
  if (bsPrice(type, S, K, T, r, q, hi) < price) return null;      // 변동성 1000% 로도 값이 모자람
  for (let i = 0; i < 100 && hi - lo > 1e-9; i++) { const mid = 0.5 * (lo + hi); if (bsPrice(type, S, K, T, r, q, mid) < price) lo = mid; else hi = mid; }
  return 0.5 * (lo + hi);
}

// ---------------------------------------------------------------- 시각: 만기까지 남은 시간
// 미국 서머타임: 3월 둘째 일요일 02:00(동부 표준시) ~ 11월 첫째 일요일 02:00(동부 서머타임). 2007년부터의 규칙.
const nthSunday = (y, month, nth) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (nth - 1); };
export function isUsDst(tsSec) {
  const y = new Date(tsSec * 1000).getUTCFullYear();
  const start = Date.UTC(y, 2, nthSunday(y, 2, 2), 7) / 1000, end = Date.UTC(y, 10, nthSunday(y, 10, 1), 6) / 1000;
  return tsSec >= start && tsSec < end;
}
// 미국 동부 현지 시각(연, 월(1~12), 일, 시, 분) → 유닉스 초
export function etToTs(y, m, d, hh = 0, mm = 0) {
  const est = Date.UTC(y, m - 1, d, hh + 5, mm) / 1000;
  return isUsDst(est - 3600) ? est - 3600 : est;
}
// 만기일(YYYY-MM-DD) 장이 닫는 때(미국 동부 16:00, 일찍 닫는 날은 13:00)의 유닉스 초
export function expiryTs(expiry) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiry || '');
  return m ? etToTs(+m[1], +m[2], +m[3], 0, 0) + usCloseMinutes(+m[1], +m[2], +m[3]) * 60 : NaN;
}
// 만기까지 남은 시간(년, 365일 기준). 0 이하가 되면 1시간으로 본다.
export function yearsToExpiry(expiry, nowSec) {
  const e = expiryTs(expiry);
  if (!isNum(e) || !isNum(nowSec)) return NaN;
  return Math.max(MIN_T, (e - nowSec) / YEAR_SEC);
}
// 달력 날짜로 센 남은 일수(미국 동부 날짜 기준). 오늘 만기면 0.
export function daysToExpiry(expiry, nowSec) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiry || '');
  if (!m || !isNum(nowSec)) return NaN;
  const local = new Date((nowSec - (isUsDst(nowSec) ? 4 : 5) * 3600) * 1000);
  return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())) / 86400000);
}
// 미국 주식시장이 평일에 쉬는 날(규칙으로 계산): 새해 첫날, 마틴 루서 킹의 날(1월 셋째 월요일), 대통령의 날(2월 셋째 월요일), 성금요일,
// 메모리얼 데이(5월 마지막 월요일), 준틴스(6월 19일), 독립기념일(7월 4일), 노동절(9월 첫째 월요일), 추수감사절(11월 넷째 목요일), 성탄절.
// 날짜가 정해진 휴일이 토요일이면 앞 금요일, 일요일이면 다음 월요일에 쉰다(새해 첫날이 토요일이면 쉬지 않는다). 갑자기 쉬는 날은 모른다.
const weekdayOf = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const nthWeekday = (y, m, weekday, nth) => 1 + ((7 + weekday - weekdayOf(y, m, 1)) % 7) + 7 * (nth - 1);
const lastWeekday = (y, m, weekday) => { const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return last - ((7 + weekdayOf(y, m, last) - weekday) % 7); };
function easter(y) {   // 부활절 [월, 일] (그레고리력 계산법)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7, mm = Math.floor((a + 11 * hh + 22 * l) / 451), n = hh + l - 7 * mm + 114;
  return [Math.floor(n / 31), (n % 31) + 1];
}
export function isUsMarketHoliday(y, m, d) {
  const wd = weekdayOf(y, m, d), same = (date) => date.getUTCMonth() + 1 === m && date.getUTCDate() === d && date.getUTCFullYear() === y;
  if (wd === 0 || wd === 6) return false;
  for (const [fm, fd] of [[1, 1], [6, 19], [7, 4], [12, 25]]) {
    const w = weekdayOf(y, fm, fd);
    if (w >= 1 && w <= 5) { if (m === fm && d === fd) return true; }
    else if (w === 6) { if (!(fm === 1 && fd === 1) && same(new Date(Date.UTC(y, fm - 1, fd - 1)))) return true; }
    else if (same(new Date(Date.UTC(y, fm - 1, fd + 1)))) return true;
  }
  if ((m === 1 && d === nthWeekday(y, 1, 1, 3)) || (m === 2 && d === nthWeekday(y, 2, 1, 3)) || (m === 5 && d === lastWeekday(y, 5, 1)) || (m === 9 && d === nthWeekday(y, 9, 1, 1)) || (m === 11 && d === nthWeekday(y, 11, 4, 4))) return true;
  const [em, ed] = easter(y);
  return same(new Date(Date.UTC(y, em - 1, ed - 2)));
}
// 그날 장이 닫는 때(동부 0시부터 센 분). 일찍 닫는 날은 780(13:00): 추수감사절 다음 날, 12월 24일, 7월 3일(모두 장이 열리는 날일 때만). 나머지는 960(16:00).
export function usCloseMinutes(y, m, d) {
  const wd = weekdayOf(y, m, d);
  if (wd === 0 || wd === 6 || isUsMarketHoliday(y, m, d)) return 960;
  return (m === 11 && d === nthWeekday(y, 11, 4, 4) + 1) || (m === 12 && d === 24) || (m === 7 && d === 3) ? 780 : 960;
}
// 옵션 시세가 찍혔을 시각. 받은 시각에서 지연(15분)을 뺀 때가 장중(평일 9:30~닫는 때, 쉬는 날 빼고)이면 그 시각, 아니면 바로 앞 거래일이 닫은 때.
// 출처가 적어 주는 시각 글은 종목에 따라 하루 늦은 날짜가 오기도 해서(ETF), 남은 기간은 이 시각으로 센다.
export function lastQuoteTs(fetchedSec, delaySec = 900) {
  if (!isNum(fetchedSec)) return NaN;
  let t = fetchedSec - delaySec;
  for (let i = 0; i < 12; i++) {
    const loc = new Date((t - (isUsDst(t) ? 4 : 5) * 3600) * 1000), y = loc.getUTCFullYear(), m = loc.getUTCMonth() + 1, d = loc.getUTCDate(), wd = loc.getUTCDay(), mins = loc.getUTCHours() * 60 + loc.getUTCMinutes();
    if (wd >= 1 && wd <= 5 && !isUsMarketHoliday(y, m, d) && mins >= 570) { const close = usCloseMinutes(y, m, d); return mins < close ? t : etToTs(y, m, d, 0, 0) + close * 60; }
    t = etToTs(y, m, d, 0, 0) - 60;   // 전날 23:59 로 가서 다시 본다
  }
  return t;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// 출처가 적어 준 시각 글('DEC 7, 2026 3:57 PM ET', 'Dec 7, 2026')을 유닉스 초로. 시각이 없으면 그날 장이 닫은 때로 본다. 못 읽으면 null.
const AS_OF = /([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),\s*(\d{4})(?:\s+(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]\.?)?/;
export function parseAsOf(text) {
  const m = AS_OF.exec(text || '');
  if (!m) return null;
  const y = +m[3], mon = MONTHS.indexOf(m[1].toLowerCase()) + 1, d = +m[2]; if (mon < 1) return null;
  const mins = m[4] != null ? ((+m[4] % 12) + (/p/i.test(m[6]) ? 12 : 0)) * 60 + +m[5] : usCloseMinutes(y, mon, d), ts = etToTs(y, mon, d, Math.floor(mins / 60), mins % 60);
  return isNum(ts) ? ts : null;
}
// 시각을 한국어 글로: '12월 9일 오전 10:51'. zone 은 'us'(뉴욕) 또는 'kr'(한국, 1년 내내 UTC+9)
export function koTime(ts, zone = 'kr') {
  if (!isNum(ts)) return '-';
  const d = new Date((ts + (zone === 'us' ? (isUsDst(ts) ? -4 : -5) : 9) * 3600) * 1000), hh = d.getUTCHours();
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${hh < 12 ? '오전' : '오후'} ${hh % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
// 뉴욕과 한국 시각을 나란히 적은 글
export const bothTimes = (ts) => (isNum(ts) ? `뉴욕 ${koTime(ts, 'us')}(한국 ${koTime(ts, 'kr')})` : '-');
// 출처가 적어 준 시각 글을 한국어로. 날짜만 있으면 시각을 지어내지 않는다. 못 읽으면 받은 글 그대로.
export function asOfKo(text) {
  const m = AS_OF.exec(text || ''), ts = parseAsOf(text);
  if (ts == null) return text || '';
  return m[4] != null ? bothTimes(ts) : `뉴욕 날짜 ${MONTHS.indexOf(m[1].toLowerCase()) + 1}월 ${+m[2]}일(시각은 적혀 있지 않음)`;
}

// ---------------------------------------------------------------- 시세 한 쪽(콜 또는 풋) 다루기
// side: [체결가, 매수호가, 매도호가, 거래량, 미결제약정]
// 값으로 쓸 가격: 매수·매도호가가 둘 다 있고 매도호가가 0보다 크면 그 중간, 아니면 마지막 체결가.
// 호가가 한쪽만 있을 때 체결가가 그 호가를 벗어나 있으면 오래된 체결이므로 호가로 자른다(0.01 에 살 수 있는 옵션을 옛 체결가 0.11 로 보지 않게). capped: 자르는 데 쓴 호가.
// 한쪽뿐인 호가를 중간값(src 'mid')으로 치지 않는 까닭: 패리티 기준 가격이 그 줄까지 받아들여 화면의 모든 값이 흔들린다.
export function quoteMid(side) {
  const none = { price: null, src: null, spread: null, capped: null };
  if (!Array.isArray(side)) return none;
  const [last, bid, ask] = side, hasAsk = isNum(ask) && ask > 0;
  if (isNum(bid) && bid >= 0 && hasAsk) return { price: (bid + ask) / 2, src: 'mid', spread: ask - bid, capped: null };
  if (!isNum(last) || !(last > 0)) return none;
  if (hasAsk && last > ask) return { price: ask, src: 'last', spread: null, capped: 'ask' };
  if (isNum(bid) && last < bid) return { price: bid, src: 'last', spread: null, capped: 'bid' };
  return { price: last, src: 'last', spread: null, capped: null };
}

// 시세에서 내재 변동성을 낸다. 값이 내재가치(지금 행사하면 받는 돈)보다 작으면 시세가 어긋난 것으로 보고 null.
export function quoteIv(type, price, S, K, T, r = 0, q = 0) {
  if (!isNum(price) || !okIn(S, K, T)) return null;
  const intrinsic = Math.max(0, isCall(type) ? S - K : K - S);
  if (price < intrinsic - 1e-9) return null;
  return impliedVol(type, price, S, K, T, r, q);
}

function enrichSide(type, side, S, K, T, r, q) {
  const s = Array.isArray(side) ? side : [], m = quoteMid(s);
  const iv = m.price != null ? quoteIv(type, m.price, S, K, T, r, q) : null;
  const g = iv != null ? bsGreeks(type, S, K, T, r, q, iv) : { delta: NaN, gamma: NaN, theta: NaN, vega: NaN, rho: NaN };
  // 세타는 화면의 설명('하루가 지나면 변하는 크기') 그대로 하루 뒤 값과의 차이로 낸다. 지금 속도를 하루치로 늘린 값(bsGreeks)은 만기가 며칠 안 남으면 옵션 값보다 커진다.
  // 남은 시간이 하루보다 짧으면 만기까지 사라질 시간 가치가 된다.
  const theta = iv != null ? bsPrice(type, S, K, Math.max(0, T - 1 / 365), r, q, iv) - bsPrice(type, S, K, T, r, q, iv) : NaN;
  // band: 호가 폭의 절반이 내재 변동성으로 얼마만큼인지(0.02 = ±2%p). 깊은 내가격처럼 베가가 작은 옵션은 호가가 조금만 벌어져도 이 값이 커진다.
  // 장이 끝난 뒤에는 매수호가가 매도호가보다 높게 남은 줄도 있어(폭이 음수) 크기만 본다.
  const band = iv != null && m.src === 'mid' && isNum(g.vega) && g.vega > 1e-12 ? Math.abs(m.spread) / 2 / g.vega / 100 : null;
  return { last: isNum(s[0]) ? s[0] : null, bid: isNum(s[1]) ? s[1] : null, ask: isNum(s[2]) ? s[2] : null, vol: isNum(s[3]) ? s[3] : null, oi: isNum(s[4]) ? s[4] : null,
    mid: m.price, src: m.src, spread: m.spread, capped: m.capped, iv, band, ...g, theta, itm: isCall(type) ? K < S : K > S };
}
// 내재 변동성을 믿을 만한가: 양쪽 호가가 다 있고(매수호가 > 0), 호가 폭에서 오는 불확실성이 3%p(또는 값의 10%) 이하
const bandOk = (band, iv) => band != null && band <= Math.max(0.03, 0.1 * iv);
export const ivReliable = (s) => !!s && s.iv != null && s.src === 'mid' && s.bid > 0 && bandOk(s.band, s.iv);

// 등가 값에 쓸 수 있는 호가: 폭이 중간값의 이 몫을 넘지 않아야 한다. 등가 옵션 값은 변동성에 거의 비례하므로 20% 면 변동성이 위아래로 10% 쯤(30% 라면 ±3%p) 틀릴 수 있다는 뜻이다.
export const ATM_SPREAD_MAX = 0.2;
const tight = (spread, mid) => mid > 0 && Math.abs(spread) <= ATM_SPREAD_MAX * mid + 1e-12;
const median = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : 0.5 * (b[n / 2 - 1] + b[n / 2]); };
const atmUsable = (s) => ivReliable(s) && tight(s.spread, s.mid);

// 풋-콜 패리티로 본 선도 가격. 현재가 가까운 행사가 가운데 콜·풋 모두 양쪽 호가가 있는 줄 몇 개에서
// F = K + e^{rT}(콜 중간값 − 풋 중간값) 을 내어 가운데 값을 쓴다. (변동성 지수 VIX 의 계산법도 선도 가격을 이렇게 낸다.)
// 호가 폭이 넓은 줄의 중간값은 크게 틀릴 수 있으므로, 현재가 가까운 줄(take 의 두 배) 안에 콜·풋 호가가 둘 다 좁은 줄이 있으면 그것만 쓴다.
// err: 호가 폭에서 오는 선도 가격의 불확실성(쓴 줄들의 호가 폭 절반 합의 가운데 값). rows 는 받은 그대로의 줄({k, c:[…], p:[…]}).
export function impliedForward(rows, { spot, T, r = 0, take = 5 } = {}) {
  if (!isNum(spot) || !isNum(T)) return null;
  const cands = [];
  for (const x of rows || []) {
    if (!x || !isNum(x.k) || !(x.k > 0)) continue;
    const a = quoteMid(x.c), b = quoteMid(x.p);
    if (a.src !== 'mid' || b.src !== 'mid' || !(a.price > 0) || !(b.price > 0)) continue;
    cands.push({ k: x.k, f: x.k + Math.exp(r * T) * (a.price - b.price), err: (Math.exp(r * T) * (Math.abs(a.spread) + Math.abs(b.spread))) / 2, d: Math.abs(x.k - spot), good: tight(a.spread, a.price) && tight(b.spread, b.price) });
  }
  if (!cands.length) return null;
  const close = cands.sort((a, b) => a.d - b.d || a.k - b.k).slice(0, 2 * take), good = close.filter((x) => x.good), use = (good.length ? good : close).slice(0, take);
  const forward = median(use.map((x) => x.f));
  return isNum(forward) && forward > 0 ? { forward, n: use.length, err: median(use.map((x) => x.err)) } : null;
}

// 계산에 쓸 기준 가격. basis 'parity': 옵션 호가에서 거꾸로 낸 값(패리티 선도 가격을 지금 값으로 되돌린 것), 'spot': 표시된 현재가.
// 현재가와 옵션 호가는 찍힌 시각이 다를 수 있고 배당도 고르게 나오지 않으므로, 현재가를 그대로 쓰면 콜과 풋의 내재 변동성이 서로 벌어진다.
// 거꾸로 낸 값이 없거나 현재가와 20% 넘게 벌어지면(호가가 이상한 경우) 현재가를 쓴다. err: 거꾸로 낸 값을 썼을 때 그 불확실성(호가 폭에서 옴. 현재가를 쓰면 0).
export function refPrice(rows, { spot, T, r = 0, q = 0, basis = 'parity' } = {}) {
  const f = impliedForward(rows, { spot, T, r });
  const implied = f ? f.forward * Math.exp(-(r - q) * T) : null;
  const ok = implied != null && isNum(spot) && spot > 0 && Math.abs(Math.log(implied / spot)) <= 0.2;
  const use = basis === 'parity' && ok;
  return { price: use ? implied : spot, basis: use ? 'parity' : 'spot', implied: ok ? implied : null, err: use ? f.err * Math.exp(-(r - q) * T) : 0, forward: f ? f.forward : null, gap: ok ? implied / spot - 1 : null, n: f ? f.n : 0 };
}

// 변동성 지수(VIX) 계산법을 만기 하나에 적용한 값: 외가격 옵션의 호가 중간값을 행사가 전체에 걸쳐 모아 낸 변동성(연율).
// 등가 한 점이 아니라 모든 행사가를 쓰므로 변동성 미소(특히 낮은 행사가 풋이 비싼 것)가 반영된다.
// reliable: 모은 호가 폭의 합이 모은 값의 ATM_SPREAD_MAX 를 넘지 않는가(등가 값과 같은 기준).
// 매수호가가 없는 행사가는 빼고, 그런 행사가가 연달아 둘 나오면 그 바깥은 쓰지 않는다(시카고옵션거래소 방식). 모자라면 null.
export function modelFreeVol(rows, { spot, T, r = 0 } = {}) {
  const f = impliedForward(rows, { spot, T, r });
  if (!f || !(T > 0)) return null;
  const F = f.forward, hasBid = (m) => m.src === 'mid' && m.price - m.spread / 2 > 1e-9;
  const xs = (rows || []).filter((x) => x && isNum(x.k) && x.k > 0).map((x) => ({ k: x.k, c: quoteMid(x.c), p: quoteMid(x.p) })).sort((a, b) => a.k - b.k);
  let i0 = -1;
  for (let i = 0; i < xs.length; i++) if (xs[i].k <= F) i0 = i;
  if (i0 < 0 || xs[i0].c.src !== 'mid' || xs[i0].p.src !== 'mid') return null;
  const one = (k, m) => ({ k, v: m.price, w: Math.abs(m.spread) }), sel = [{ k: xs[i0].k, v: (xs[i0].c.price + xs[i0].p.price) / 2, w: (Math.abs(xs[i0].c.spread) + Math.abs(xs[i0].p.spread)) / 2 }];
  for (let i = i0 - 1, miss = 0; i >= 0 && miss < 2; i--) { if (hasBid(xs[i].p)) { sel.push(one(xs[i].k, xs[i].p)); miss = 0; } else miss++; }
  for (let i = i0 + 1, miss = 0; i < xs.length && miss < 2; i++) { if (hasBid(xs[i].c)) { sel.push(one(xs[i].k, xs[i].c)); miss = 0; } else miss++; }
  if (sel.length < 5) return null;
  sel.sort((a, b) => a.k - b.k);
  let sum = 0, wide = 0;
  for (let i = 0; i < sel.length; i++) {
    const dk = i === 0 ? sel[1].k - sel[0].k : i === sel.length - 1 ? sel[i].k - sel[i - 1].k : (sel[i + 1].k - sel[i - 1].k) / 2;
    const weight = (dk / (sel[i].k * sel[i].k)) * Math.exp(r * T); sum += weight * sel[i].v; wide += weight * sel[i].w;
  }
  const variance = (2 / T) * sum - (1 / T) * (F / xs[i0].k - 1) ** 2;
  return variance > 0 ? { vol: Math.sqrt(variance), forward: F, k0: xs[i0].k, strikes: sel.length, low: sel[0].k, high: sel[sel.length - 1].k, reliable: tight(wide, sum) } : null;
}

// 한 만기의 줄들에 내재 변동성과 그리스 값을 붙인다. 행사가 오름차순으로 돌려준다. spot 은 계산에 쓸 기준 가격(refPrice 의 price).
export function enrichChain(rows, { spot, T, r = 0, q = 0 }) {
  return (rows || []).filter((x) => x && isNum(x.k) && x.k > 0).map((x) => ({ e: x.e, k: x.k, c: enrichSide('call', x.c, spot, x.k, T, r, q), p: enrichSide('put', x.p, spot, x.k, T, r, q) }))
    .sort((a, b) => a.k - b.k);
}

// 현재가에 가장 가까운 행사가의 번호. 거리가 같으면 낮은 쪽.
export function nearestIndex(chain, spot) {
  let bi = -1, bd = Infinity;
  for (let i = 0; i < chain.length; i++) { const d = Math.abs(chain[i].k - spot); if (d < bd - 1e-12) { bd = d; bi = i; } }
  return bi;
}

// 등가 줄: 현재가에 가장 가까운 행사가. 그 줄의 호가가 넓으면 바로 옆(표준편차 1/4 안. 이보다 멀면 콜+풋 값이 3% 넘게 커진다)에서 호가가 좁은 줄을 찾는다.
// 그런 줄도 없으면 가까운 순서로 콜·풋 내재 변동성이 둘 다 있는 첫 줄(없으면 하나라도 있는 첫 줄)을 쓰고 믿기 어렵다고 알린다.
//  iv: 쓸 만한 쪽만의 평균(used), reliable: iv 를 믿을 만한가, band: 평균의 불확실성(쓴 쪽들의 평균, 체결가가 섞이면 null), why: 'wide'(호가 폭) | 'last'(체결가로 계산)
//  refErr 는 계산 기준 가격의 불확실성(refPrice 의 err). 콜·풋을 둘 다 쓰면 기준 가격이 틀린 만큼 한쪽은 높고 한쪽은 낮아 평균에서 지워지지만,
//  한쪽만 쓰면 그대로 남으므로(델타 × refErr 만큼 값이 어긋난 것과 같다) band 에 더하고 다시 판정한다. refBand: 한쪽 값이 이것 때문에 틀릴 수 있는 크기.
//  straddle: 콜+풋 값, straddleLow/High: 두 쪽 호가의 낮은 값 합 ~ 높은 값 합, moveReliable / moveWhy: 콜+풋 값을 믿을 만한가('far': 행사가가 현재가에서 반 표준편차 넘게 떨어져 그 차이가 값에 섞임)
export function atmRow(chain, spot, T = NaN, refErr = 0) {
  if (!chain.length || !isNum(spot)) return null;
  const order = chain.map((x, i) => i).sort((a, b) => Math.abs(chain[a].k - spot) - Math.abs(chain[b].k - spot) || chain[a].k - chain[b].k).slice(0, 7);
  const away = (i, iv) => Math.abs(Math.log(chain[i].k / spot)) / (iv * Math.sqrt(T));   // 현재가에서 표준편차 몇 배 떨어졌나(T 를 모르면 NaN)
  const sides = (i, ok) => [chain[i].c, chain[i].p].filter(ok), avg = (a, f) => a.reduce((t, s) => t + f(s), 0) / a.length, hasIv = (s) => s.iv != null;
  const beside = order.filter((i, n) => { const u = sides(i, atmUsable); return u.length && (n === 0 || away(i, avg(u, (s) => s.iv)) <= 0.25); });
  const pick = [beside.find((i) => sides(i, atmUsable).length === 2), beside[0], order.find((i) => sides(i, hasIv).length === 2), order.find((i) => sides(i, hasIv).length)].find((i) => i != null);
  if (pick == null) return null;
  const { k, c, p } = chain[pick], good = sides(pick, atmUsable), used = good.length ? good : sides(pick, hasIv), iv = avg(used, (s) => s.iv);
  const refBand = avg(used, (s) => (s.vega > 1e-12 ? (Math.abs(s.delta) * refErr) / s.vega / 100 : 0)), band = used.every((s) => s.band != null) ? avg(used, (s) => s.band) + (used.length === 1 ? refBand : 0) : null;
  const reliable = good.length === 2 || (good.length === 1 && bandOk(band, iv));
  const whole = c.mid != null && p.mid != null, quoted = c.src === 'mid' && p.src === 'mid', edge = (f) => (quoted ? f(c.bid, c.ask) + f(p.bid, p.ask) : null);   // 장이 끝난 뒤에는 호가가 뒤집힌 줄도 있어 쪽마다 크기로 가른다
  const moveWhy = !whole || !quoted ? 'last' : !(c.bid > 0 && p.bid > 0) || !tight(Math.abs(c.spread) + Math.abs(p.spread), c.mid + p.mid) ? 'wide' : away(pick, iv) > 0.5 ? 'far' : null;
  return { index: pick, k, callIv: c.iv, putIv: p.iv, iv, used: used.map((s) => (s === c ? 'call' : 'put')), reliable, why: reliable ? null : used.some((s) => s.src !== 'mid') ? 'last' : 'wide', band, refBand,
    straddle: whole ? c.mid + p.mid : null, straddleLow: edge(Math.min), straddleHigh: edge(Math.max), moveReliable: !moveWhy, moveWhy, nearest: pick === order[0] };
}

// 맥스 페인: 만기 때 주가가 그 행사가로 끝나면 옵션 매수자 전체가 받는 돈(= 매도자 전체가 내주는 돈)이 가장 적은 행사가.
// 같은 값이 여럿이면 현재가에 가까운 쪽. 미결제약정이 모두 0 이면 null.
export function maxPain(chain, spot = NaN) {
  const xs = (chain || []).map((x) => ({ k: x.k, c: x.c && isNum(x.c.oi) ? x.c.oi : 0, p: x.p && isNum(x.p.oi) ? x.p.oi : 0 }));
  if (!xs.some((x) => x.c > 0 || x.p > 0)) return null;
  let best = null;
  const table = xs.map((s) => {
    let pay = 0;
    for (const x of xs) pay += x.c * Math.max(0, s.k - x.k) + x.p * Math.max(0, x.k - s.k);
    const row = { k: s.k, payout: pay * CONTRACT_SIZE };
    if (!best || row.payout < best.payout - 1e-9 || (Math.abs(row.payout - best.payout) <= 1e-9 && isNum(spot) && Math.abs(s.k - spot) < Math.abs(best.k - spot))) best = row;
    return row;
  });
  return { strike: best.k, payout: best.payout, table };
}

// 한 만기 집계. chain 은 enrichChain 의 결과.
export function summarizeExpiry(chain, { spot, T, refErr = 0 }) {
  const sum = (f) => chain.reduce((a, x) => a + (isNum(f(x)) ? f(x) : 0), 0);
  const callOi = sum((x) => x.c.oi), putOi = sum((x) => x.p.oi), callVol = sum((x) => x.c.vol), putVol = sum((x) => x.p.vol);
  const atm = atmRow(chain, spot, T, refErr), mp = maxPain(chain, spot);
  const sdMove = atm && isNum(T) ? spot * atm.iv * Math.sqrt(T) : null;
  return { atm, callOi, putOi, callVol, putVol,
    pcrVol: callVol > 0 ? putVol / callVol : null, pcrOi: callOi > 0 ? putOi / callOi : null,
    maxPain: mp ? mp.strike : null, maxPainTable: mp ? mp.table : null,
    moveStraddle: atm && atm.straddle != null ? atm.straddle : null, moveStraddlePct: atm && atm.straddle != null && spot > 0 ? atm.straddle / spot : null,
    moveSigma: sdMove, moveSigmaPct: sdMove != null && spot > 0 ? sdMove / spot : null };
}

// 모든 만기의 줄(등가 근처 행사가)에서 만기별 등가 변동성과 예상 변동 폭을 낸다.
// nowSec 은 시세가 찍힌 시각(남은 기간 계산용), todaySec 은 화면에 적을 남은 일수의 기준(없으면 nowSec).
export function termStructure(rows, { spot, nowSec, todaySec = null, r = 0, q = 0, basis = 'spot' }) {
  const by = new Map();
  for (const x of rows || []) { if (!x || !x.e) continue; if (!by.has(x.e)) by.set(x.e, []); by.get(x.e).push(x); }
  const out = [];
  for (const e of [...by.keys()].sort()) {
    const T = yearsToExpiry(e, nowSec), ref = refPrice(by.get(e), { spot, T, r, q, basis });
    const chain = enrichChain(by.get(e), { spot: ref.price, T, r, q }), atm = atmRow(chain, spot, T, ref.err);
    const sd = atm && isNum(T) ? spot * atm.iv * Math.sqrt(T) : null;
    out.push({ expiry: e, days: daysToExpiry(e, todaySec == null ? nowSec : todaySec), T, strikes: chain.length, basis: ref.basis, gap: ref.gap, atmStrike: atm ? atm.k : null, iv: atm ? atm.iv : null, callIv: atm ? atm.callIv : null, putIv: atm ? atm.putIv : null,
      reliable: !!atm && atm.reliable, why: atm ? atm.why : null, band: atm ? atm.band : null, moveReliable: !!atm && atm.moveReliable, moveWhy: atm ? atm.moveWhy : null, straddleLow: atm ? atm.straddleLow : null, straddleHigh: atm ? atm.straddleHigh : null,
      straddle: atm ? atm.straddle : null, straddlePct: atm && atm.straddle != null && spot > 0 ? atm.straddle / spot : null, sigmaMove: sd, sigmaMovePct: sd != null && spot > 0 ? sd / spot : null });
  }
  return out;
}

// 그림에 넣을 행사가 범위: 등가에서 표준편차 width 배 안(적어도 ±minPct).
export function strikeWindow(spot, iv, T, { width = 3, minPct = 0.08 } = {}) {
  const w = Math.max(minPct, isNum(iv) && isNum(T) ? width * iv * Math.sqrt(T) : 0);
  return [spot * Math.exp(-w), spot * Math.exp(w)];
}

// ---------------------------------------------------------------- 만기 손익
// legs: [{ type: 'call'|'put'|'stock', side: 'buy'|'sell', strike, qty(계약 수. 주식은 100주 묶음 수), premium(1주당 값) }]
// 주식은 strike 에 매입가(판 경우 판 값)를 넣고 premium 은 0 으로 둔다.
const legDir = (leg) => (leg.side === 'sell' ? -1 : 1);
const isStock = (leg) => leg.type === 'stock';
const legValue = (g, price) => (isStock(g) ? price - g.strike : Math.max(0, isCall(g.type) ? price - g.strike : g.strike - price));
export function payoffAt(legs, price, size = CONTRACT_SIZE) {
  let v = 0;
  for (const g of legs) v += legDir(g) * g.qty * size * (legValue(g, price) - g.premium);
  return v;
}
// 만기 전(남은 기간 T 년)에 주가가 price 라면 얼마인가: 옵션마다 iv 가 그대로라고 보고 블랙-숄즈로 다시 매긴 손익(근삿값). iv 가 없는 옵션이 있으면 NaN.
// scale: 주가를 계산 기준 가격으로 옮기는 배수(기준 가격 ÷ 현재가). 옵션 호가와 현재가가 찍힌 시각이 달라서 생기는 어긋남을 없앤다.
export function payoffBefore(legs, price, { T, r = 0, q = 0, scale = 1, size = CONTRACT_SIZE } = {}) {
  let v = 0;
  for (const g of legs) v += legDir(g) * g.qty * size * ((isStock(g) ? price - g.strike : isNum(g.iv) ? bsPrice(g.type, price * scale, g.strike, T, r, q, g.iv) : NaN) - g.premium);
  return v;
}
// 만기 손익 곡선, 손익분기점, 최대 이익·최대 손실(끝없이 커지면 Infinity / -Infinity), 처음에 내는 돈(주식 값 포함, 받으면 음수).
export function payoffProfile(legs, { spot = NaN, size = CONTRACT_SIZE, points = 121 } = {}) {
  const L = (legs || []).filter((g) => g && isNum(g.strike) && g.strike > 0 && isNum(g.qty) && g.qty > 0 && isNum(g.premium) && g.premium >= 0);
  if (!L.length) return null;
  const ks = [...new Set(L.map((g) => g.strike))].sort((a, b) => a - b), knots = [0, ...ks], f = (x) => payoffAt(L, x, size);
  const slopeRight = L.reduce((a, g) => a + (isStock(g) || isCall(g.type) ? legDir(g) * g.qty * size : 0), 0);   // 가장 높은 행사가 위쪽의 기울기
  const vals = knots.map(f), be = [];
  for (let i = 0; i + 1 < knots.length; i++) {
    const a = vals[i], b = vals[i + 1];
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) be.push(knots[i] + ((0 - a) * (knots[i + 1] - knots[i])) / (b - a));
    else if (b === 0 && a !== 0) be.push(knots[i + 1]);
  }
  const lastK = knots[knots.length - 1], lastV = vals[vals.length - 1];
  if (slopeRight !== 0 && lastV !== 0 && (lastV < 0) === (slopeRight > 0)) be.push(lastK - lastV / slopeRight);
  const maxProfit = slopeRight > 0 ? Infinity : Math.max(...vals), maxLoss = slopeRight < 0 ? -Infinity : Math.min(...vals);
  const ref = isNum(spot) && spot > 0 ? spot : ks[ks.length - 1];
  const far = Math.max(...be.filter(isNum), ks[ks.length - 1], ref), near = Math.min(ks[0], ref, ...be.filter((x) => x > 0));
  const lo = Math.max(0, near - Math.max(0.15 * ref, 0.6 * (far - near))), hi = far + Math.max(0.15 * ref, 0.6 * (far - near));
  const xs = new Set(ks.filter((k) => k >= lo && k <= hi));
  for (let i = 0; i < points; i++) xs.add(lo + ((hi - lo) * i) / (points - 1));
  const curve = [...xs].sort((a, b) => a - b).map((x) => ({ x, y: f(x) }));
  return { legs: L, curve, breakevens: [...new Set(be.map((x) => Math.round(x * 1e6) / 1e6))].sort((a, b) => a - b), maxProfit, maxLoss, slopeRight,
    netDebit: L.reduce((a, g) => a + legDir(g) * g.qty * size * (g.premium + (isStock(g) ? g.strike : 0)), 0), atSpot: isNum(spot) ? f(spot) : NaN };
}

// 이익이 날 수 없거나 손실이 날 수 없는 조합인가. noLoss: 'gain'(가장 적을 때도 이익) | 'zero'(가장 나쁠 때 0) | null, noProfit: 'loss' | 'zero' | null. 1센트 미만은 0 으로 본다.
export function payoffEnds(P) {
  return { noLoss: P.maxLoss >= 0.005 ? 'gain' : P.maxLoss > -0.005 ? 'zero' : null, noProfit: P.maxProfit <= -0.005 ? 'loss' : P.maxProfit < 0.005 ? 'zero' : null };
}
// 옵션 묶음을 다른 만기로 옮길 때 쓸 행사가: 같은 값이 있으면 그것, 없으면 가장 가까운 것. 서로 다르던 행사가는 되도록 서로 다르게, 차례도 그대로 둔다
// (스프레드의 두 행사가가 한 값으로 겹치면 아무 뜻이 없는 조합이 된다). strikes 는 새 만기의 행사가(오름차순). 옛 행사가 → 새 행사가의 Map 을 돌려준다.
export function moveStrikes(olds, strikes) {
  const ks = [...new Set(olds)].sort((a, b) => a - b), n = strikes.length, at = [];
  if (!n) return new Map();
  for (const k of ks) { let bi = 0; for (let i = 1; i < n; i++) if (Math.abs(strikes[i] - k) < Math.abs(strikes[bi] - k) - 1e-9) bi = i; at.push(bi); }
  for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i], at[i - 1] + 1);
  for (let i = at.length - 1, top = n - 1; i >= 0; i--, top--) at[i] = Math.max(0, Math.min(at[i], top));
  return new Map(ks.map((k, i) => [k, strikes[at[i]]]));
}
// 조합의 줄 이름: 옵션은 옵션끼리 번호를 매기고('옵션 1'), 주식은 '주식'(여럿이면 '주식 1')
export function legNames(legs) {
  const nStock = legs.filter(isStock).length; let o = 0, s = 0;
  return legs.map((g) => (isStock(g) ? `주식${nStock > 1 ? ` ${++s}` : ''}` : `옵션 ${++o}`));
}

// 최근 n 거래일의 실현 변동성(종가 로그 수익률의 표준편차를 1년 252거래일로 늘린 값)
export function realizedVol(closes, n = 20) {
  const c = (closes || []).filter(isNum);
  if (c.length < n + 1) return NaN;
  const r = []; for (let i = c.length - n; i < c.length; i++) r.push(Math.log(c[i] / c[i - 1]));
  const m = r.reduce((a, b) => a + b, 0) / r.length, v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v * 252);
}

// 배당 수익률(연)을 배당 기록에서 낸다: 최근 한 해 치 배당 ÷ 가격. dividends: [{ t(초), amount }], nowSec 은 세는 기준 시각.
// 오늘부터 365일을 세면 배당락일이 며칠만 당겨져도 한 번을 더 세거나 빠뜨린다(분기 배당이 3번이나 5번). 그래서 마지막 지급에서 거꾸로 한 해를 세되,
// 작년 같은 때의 지급이 걸리지 않게 지급 간격(중앙값)의 1/6 만큼 짧게 센다(분기 15일, 다달이 5일). 횟수로 세지 않는 까닭: 연말에 작은 추가 지급이 붙는 종목(EWZ)에서 큰 지급이 밀려난다.
// 마지막 지급이 간격의 1.5배보다 오래됐거나(거르거나 끊김) 지급이 한 번뿐이면 오늘부터 365일 안의 합을 쓴다.
// 특별 배당(special 에 개수)은 뺀다: 보통 금액(중앙값)의 3배가 넘고, 간격의 절반 안에 보통 크기의 지급이 따로 있을 때만. 제때 나온 큰 지급은 배당이 늘어난 것(NVDA)이거나 원래 들쭉날쭉한 것(XBI)이라 그대로 센다.
// uneven: 센 지급 가운데 가장 큰 것이 가장 작은 것의 3배를 넘는가(앞으로의 배당을 어림하기 어려움).
export function trailingYield(dividends, price, nowSec) {
  const YEAR = 365 * 86400, gapOf = (a) => (a.length > 1 ? median(a.slice(1).map((d, i) => d.t - a[i].t)) : NaN);
  if (!isNum(price) || !(price > 0) || !isNum(nowSec)) return null;
  const all = (dividends || []).filter((d) => d && isNum(d.t) && isNum(d.amount) && d.amount > 0 && d.t <= nowSec).sort((a, b) => a.t - b.t);
  if (!all.length) return { yield: 0, sum: 0, n: 0, special: 0, uneven: false };
  const usual = median(all.map((d) => d.amount)), half = gapOf(all) / 2;
  const beside = (d, o) => !!o && Math.abs(d.t - o.t) < half && o.amount >= usual / 3 && d.amount > 3 * o.amount;
  const extra = all.map((d, i) => d.amount > 3 * usual && (beside(d, all[i - 1]) || beside(d, all[i + 1]))), list = all.filter((d, i) => !extra[i]);
  const gap = gapOf(list), last = list[list.length - 1], regular = gap > 0 && nowSec - last.t <= 1.5 * gap;
  const end = regular ? last.t : nowSec, from = end - YEAR + (regular ? Math.min(gap / 6, 60 * 86400) : 0), take = list.filter((d) => d.t > from), sum = take.reduce((a, d) => a + d.amount, 0);
  return { yield: sum / price, sum, n: take.length, special: all.filter((d, i) => extra[i] && nowSec - d.t <= YEAR).length, uneven: take.length > 1 && Math.max(...take.map((d) => d.amount)) > 3 * Math.min(...take.map((d) => d.amount)) };
}
