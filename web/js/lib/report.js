// 브리핑·스캐너와 히트맵이 같이 쓰는 셈(화면 없음): 관심 종목을 훑는 일의 순서, 표에 넣을 한 줄, 기간 등락, 묶음 평균, 하루 보고서.
import { marketOf, marketName, priceUnit, majorUnit, mapLimit, sourceRounded, INDEXES, MACRO } from '../data/api.js';
import { fmt } from '../ui/dom.js';
import { quickScan, calendarReturn } from './analysis.js';
import { localDays } from './macrostats.js';
import { dailyClosed } from './alerts.js';
import { openResult } from './journal.js';
import * as EC from './econcal.js';
import * as OW from './ownership.js';

export { sourceRounded, ROUNDED_TEXT } from '../data/api.js';   // 반올림된 종가를 가리는 일은 자료를 받는 곳(getBars)과 같이 쓴다
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const DAY = 86400;

export const GROUP_NAME = { US: '미국', KR: '한국', ASIA: '일본·중화권', CRYPTO: '가상자산', ETC: '그 밖' };
export const groupOf = (s) => { const m = marketOf(s); return m === 'US' || m === 'KR' || m === 'CRYPTO' ? m : ['JP', 'HK', 'CN', 'TW'].includes(m) ? 'ASIA' : 'ETC'; };
// 추이선 자료(getSpark)에는 통화가 없다. 값의 자릿수를 정할 만큼만 기호로 가린다
export function unitOf(symbol) {
  const s = String(symbol || '').toUpperCase(), m = marketOf(s), pair = /-([A-Z]{3,4})$/.exec(s);
  return priceUnit(s, { currency: m === 'KR' ? 'KRW' : m === 'JP' ? 'JPY' : m === 'CRYPTO' && pair ? pair[1] : /\.JK$/.test(s) ? 'IDR' : '' });
}

// ---------------------------------------------------------------- 봉의 거래일
// 추이선 자료에는 시간대가 없어, 날짜를 적으려면 거래소의 시간대를 기호로 안다. 모르는 곳은 화면에 날짜를 적지 않는다
const NY = 'America/New_York';
const ZONE = { KR: 'Asia/Seoul', JP: 'Asia/Tokyo', HK: 'Asia/Hong_Kong', CN: 'Asia/Shanghai', TW: 'Asia/Taipei', CRYPTO: 'UTC', FX: 'Europe/London', US: NY, FUT: NY, '^KS11': 'Asia/Seoul', '^KQ11': 'Asia/Seoul', '^N225': 'Asia/Tokyo', '^HSI': 'Asia/Hong_Kong', '^TWII': 'Asia/Taipei', INDEX: NY };
const zoneOf = (s) => ZONE[s] || ZONE[marketOf(s)] || null;
const evening = (s) => marketOf(s) === 'FUT' || /\.NYB$/.test(s);   // 뉴욕 저녁에 다음 날의 장을 여는 것: 선물과 달러 지수
// 봉 하나가 어느 거래일의 것인가. 선물과 달러 지수는 뉴욕 저녁 6시부터 다음 날의 장이므로 여섯 시간을 더해 본다(화요일 봉은 화요일 0시로, 움직이는 봉은 지금 시각으로 온다).
//  off: 거래소 시간과 세계시의 차이(봉 자료에만 있다). 시간대를 모르는 거래소는 네 시간을 더한다: 유럽·미주의 낮은 그대로, 세계시로 전날 밤에 여는 호주는 제 날짜가 된다
export function tradeDay(symbol, t, off = null) {
  const at = t + (evening(symbol) ? 6 * 3600 : 0), tz = zoneOf(symbol);
  return isNum(off) ? fmt.date(at, off) : tz ? fmt.at(at, tz, false) : fmt.date(at + 4 * 3600);
}
// 미국 시장이 쉬는 평일(뉴욕 증권거래소의 규칙. 선물의 일봉도 이날은 없다). 해마다 정해지는 임시 휴장은 모른다
export function usHoliday(day) {
  const d = new Date(`${day}T00:00:00Z`), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, n = d.getUTCDate(), w = d.getUTCDay(), nth = Math.ceil(n / 7);
  if (w === 1 && (((m === 1 || m === 2) && nth === 3) || (m === 5 && n > 24) || (m === 9 && nth === 1))) return true;   // 마틴 루서 킹의 날, 대통령의 날, 현충일, 노동절
  if (m === 11 && w === 4 && nth === 4) return true;   // 추수감사절
  // 날짜가 정해진 날: 일요일이면 월요일에, 토요일이면 금요일에 쉰다(새해 첫날이 토요일이면 쉬지 않는다)
  const fixed = (a, b) => a === 1 && b === 1 || a === 6 && b === 19 || a === 7 && b === 4 || a === 12 && b === 25, near = (k) => { const x = new Date(d.getTime() + k * DAY * 1000); return fixed(x.getUTCMonth() + 1, x.getUTCDate()); };
  if (near(0) || (w === 1 && near(-1)) || (w === 5 && near(1) && m !== 12) || (w === 5 && m === 12 && n === 24)) return true;
  // 성금요일: 부활절(그레고리력 셈법) 이틀 전
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, k = Math.floor((a + 11 * h + 22 * l) / 451), e = h + l - 7 * k + 114;
  return d.getTime() === Date.UTC(y, Math.floor(e / 31) - 1, (e % 31) + 1) - 2 * DAY * 1000;
}
// 두 거래일 사이에 낀 평일의 수. 뉴욕의 휴장일은 세지 않는다
function missedDays(a, b, ny) {
  let n = 0; for (let t = Date.parse(a) / 1000 + DAY, end = Date.parse(b) / 1000; t < end; t += DAY) { const w = new Date(t * 1000).getUTCDay(); if (w > 0 && w < 6 && !(ny && usHoliday(fmt.date(t)))) n++; }
  return n;
}
// 마지막 값 바로 앞 거래일이 빠져 있는가. 그러면 '하루' 등락이 이틀 이상의 변화다.
//  가상자산은 쉬는 날이 없어 날짜만으로 안다. 선물과 달러 지수도 날짜로 안다: 장이 새로 열린 저녁에는 서버가 지금 봉을 어제 것으로 보아 빠진 날을 놓친다.
//  그 밖에는 서버의 표시를 쓰되, 장이 막 열려 오늘 줄이 빈 채로 온 것도 빠진 날로 적으므로 평일이 정말 마지막 두 봉 사이에 있을 때만 믿는다
export function gapBefore(symbol, item) {
  if (!item) return false;
  const t = item.t || [], n = t.length, m = marketOf(symbol); if (n < 2) return !!item.gapBeforeLast;
  if (m === 'CRYPTO') return Math.floor(t[n - 1] / DAY) - Math.floor(t[n - 2] / DAY) > 1;
  return (evening(symbol) || !!item.gapBeforeLast) && missedDays(...[t[n - 2], t[n - 1]].map((x) => tradeDay(symbol, x, item.gmtoffset)), zoneOf(symbol) === NY) > 0;
}

// ---------------------------------------------------------------- 관심 종목 훑기
// 한 종목의 봉 → 표의 한 줄. 봉이 모자라면 null
//  day: 마지막 봉의 거래소 날짜, open: 그 봉이 아직 끝나지 않았나, gap: 앞 거래일이 빠져 '하루' 등락이 이틀 이상의 변화인가
//  done·before: 마지막으로 끝난 봉과 그 앞 봉의 { d: 날짜, c: 종가, tags }. 보고서가 꼬리표를 견줄 때 쓴다(끝나지 않은 봉의 꼬리표는 장이 끝나기 전에 바뀐다)
const NO_CALC = { chg: NaN, rsi: NaN, vsMa20: NaN, vsMa60: NaN, vsMa200: NaN, pos52: NaN, ret5: NaN, ret20: NaN, ret60: NaN, techScore: NaN, tags: [], events: [] };
const cutBars = (b, n) => ({ ...b, gapBeforeLast: n >= b.c.length && b.gapBeforeLast, ...Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, b[k].slice(0, n)])) });
export function watchRow(symbol, b, nowSec = Date.now() / 1000) {
  const open = !!(b && b.c) && !dailyClosed(b, nowSec), q = b && b.c ? quickScan(b, { closed: !open }) : null; if (!q) return null;
  const n = b.c.length, rounded = sourceRounded(symbol, b.c), dayOf = (i) => tradeDay(symbol, b.t[i], b.gmtoffset || 0), end = open ? n - 1 : n;
  const mark = (m) => { const s = rounded ? null : m === n ? q : quickScan(cutBars(b, m)); return s && { d: dayOf(m - 1), c: s.price, tags: s.tags }; };
  const young = b.t[n - 1] - b.t[0] < YEAR_MIN;   // 상장한 지 1년이 안 됐으면 '52주 위치'를 비운다(반년치로 잰 자리를 1년이라고 하지 않는다)
  return { ...q, ...(young ? { pos52: NaN } : null), ...(rounded ? NO_CALC : null), rounded, c: b.c, currency: b.currency, last: b.lastTime, tz: b.tz || '', day: dayOf(n - 1), open, gap: gapBefore(symbol, b), done: mark(end), before: mark(end - 1) };
}
// 관심 종목을 훑는 일. 받은 것은 종목마다 따로 두고, 표에 낼 줄은 늘 '지금의 관심 목록'에서 만든다.
// 그래서 훑는 동안 넣은 종목은 바로 따로 받아 나타나고, 뺀 종목은 다시 나오지 않는다.
//  list(): 지금의 관심 목록 [{symbol, name}], get(w, force): 한 종목을 받아 줄을 준다(실패하면 던진다)
//  onChange('row' 한 줄이 왔다 | 'count' 새로 받는 중 | 'done' 다 받았다)
export function watchScan({ list, get, onChange = () => {}, limit = 6, now = () => Date.now() }) {
  const got = new Map(), asking = new Set(); let busy = false, off = false, done = 0, total = 0, at = 0;
  const ask = async (w, force) => { try { return { row: await get(w, force), error: null, at: now() }; } catch (e) { return { row: null, error: e.message || String(e), at: 0 }; } };
  // 새로 받지 못한 종목은 전에 받은 줄을 두되, 언제 받은 값인지 함께 남긴다
  const put = (symbol, r) => { const old = got.get(symbol); got.set(symbol, r.row || !old ? r : { ...old, error: r.error }); asking.delete(symbol); };
  const tell = (what) => { if (!off) onChange(what); };
  async function sync() {
    const l = list(), here = new Set(l.map((w) => w.symbol));
    for (const k of [...got.keys()]) if (!here.has(k)) got.delete(k);
    const miss = l.filter((w) => !got.has(w.symbol) && !asking.has(w.symbol)); if (!miss.length || off) return;
    for (const w of miss) asking.add(w.symbol);
    await mapLimit(miss, limit, async (w) => { if (off) return; put(w.symbol, await ask(w, false)); tell('row'); });
  }
  async function load(force = false) {
    if (busy || off) return; busy = true;
    // 처음에는 온 것부터 보이고, 새로 받을 때는 이전 표를 두었다가 한 번에 바꾼다
    const all = list(), first = !at, held = []; done = 0; total = all.length; if (first) for (const w of all) asking.add(w.symbol);
    tell('count');
    await mapLimit(all, limit, async (w) => { if (off) return; const r = await ask(w, force); done++; if (first) put(w.symbol, r); else held.push([w.symbol, r]); tell(first ? 'row' : 'count'); });
    if (off) return;
    for (const [s, r] of held) put(s, r);
    at = now(); busy = false; tell('done');
    await sync();
  }
  const entries = () => list().map((w) => ({ w, e: got.get(w.symbol) }));
  return {
    load, sync, stop() { off = true; },
    at: () => at, busy: () => busy, progress: () => ({ done, total }),
    waiting: () => list().filter((w) => asking.has(w.symbol)).length,
    rows: () => entries().filter(({ e }) => e && e.row).map(({ w, e }) => ({ ...e.row, ...w, old: e.error ? e.at : 0 })),
    failed: () => entries().filter(({ e }) => e && e.error).map(({ w, e }) => ({ ...w, error: e.error, kept: !!e.row })),
  };
}
// 표가 비었을 때 까닭을 적는다. 아직 받는 중인지, 목록이 비었는지, 받지 못했는지, 조건에 걸러졌는지는 서로 다른 일이다
export function emptyReason({ listed, rows, failed, waiting, loadedAt, busy = false }) {
  if (!listed) return { kind: 'none', text: "관심 종목이 없습니다. 아래 칸에서 이름이나 기호로 찾아 넣거나, 위쪽 '기본 목록으로'를 눌러 주세요." };
  if (rows) return { kind: 'filtered', text: '조건에 맞는 종목이 없습니다.' };
  if (!loadedAt || waiting || busy) return { kind: 'loading', text: '불러오는 중…' };
  if (failed.length) return { kind: 'failed', text: `시세를 하나도 받지 못했습니다. ${failed[0].error}` };
  return { kind: 'loading', text: '불러오는 중…' };
}

// ---------------------------------------------------------------- 히트맵
// [열쇠, 이름, 달력으로 며칠 전과 견주나, 가장 진한 색이 되는 등락]. 하루는 바로 앞 봉, 1년은 받은 1년 범위의 첫 봉과 견준다
export const PERIODS = [['d1', '하루', 1, 0.04], ['w1', '1주', 7, 0.08], ['m1', '1개월', 30, 0.15], ['m3', '3개월', 91, 0.25], ['m6', '6개월', 182, 0.4], ['y1', '1년', 0, 0.6]];
const YEAR_MIN = 350 * DAY;   // 1년치를 물었는데 첫 봉이 이보다 가까우면 상장한 지 1년이 안 된 종목이다
// 추이선 자료 하나 → 기간마다의 등락. 그 기간의 자료가 없으면 NaN(0 이 아니다)
export function periodReturns(symbol, item) {
  const p = (item.t || []).map((t, i) => [t, item.c[i]]).filter(([t, x]) => isNum(t) && isNum(x)), t = p.map((x) => x[0]), c = p.map((x) => x[1]), n = c.length;
  if (n < 2) return null;
  const days0 = localDays(symbol, t);   // 일찍 끝난 날의 선물 봉은 시각이 몇 시간 어긋나 온다. 그 시장의 날짜로 바꿔 센다
  const rounded = sourceRounded(symbol, c), of = (id, days) => (id === 'd1' ? c[n - 1] / c[n - 2] - 1 : id === 'y1' ? (t[n - 1] - t[0] >= YEAR_MIN ? c[n - 1] / c[0] - 1 : NaN) : calendarReturn(days0, c, { days }));
  return { c, price: c[n - 1], rounded, gap: gapBefore(symbol, { ...item, t }), ...Object.fromEntries(PERIODS.map(([id, , days]) => [id, rounded ? NaN : of(id, days)])) };
}
// 묶음의 평균과 오르내린 수. 값이 없는 종목은 평균에도, '그대로'에도 넣지 않고 따로 센다
export function groupStats(list) {
  const ok = list.filter((x) => isNum(x.v)), caps = ok.filter((x) => isNum(x.cap) && x.cap > 0), sum = (a, f) => a.reduce((s, x) => s + f(x), 0), capSum = sum(caps, (x) => x.cap);
  return { count: ok.length, none: list.length - ok.length, up: ok.filter((x) => x.v > 0).length, down: ok.filter((x) => x.v < 0).length, flat: ok.filter((x) => x.v === 0).length,
    avg: ok.length ? sum(ok, (x) => x.v) / ok.length : NaN, capAvg: capSum > 0 ? sum(caps, (x) => x.cap * x.v) / capSum : NaN, capCount: caps.length };
}

// 시가총액으로 그릴 때 값이 없는 것을 가린다. groups: [[묶음 이름, 줄들(symbol, name, cap)]…], res: getCaps 의 답(요청이 통째로 실패했으면 { failed: 까닭 })
//  missing: 같은 묶음의 다른 종목은 받았는데 이 종목만 없다(칸이 실제보다 작다) [{ symbol, name, why }]
//  failed: 하나도 받지 못했는데 까닭이 이번의 실패인 묶음, never: 원래 시가총액을 받지 않는 묶음(일본·가상자산 등)
export function capGaps(groups, res) {
  const errs = (res && res.errors) || {}, has = (x) => isNum(x.cap) && x.cap > 0, why = (x) => errs[x.symbol] || errs[String(x.symbol).toUpperCase()], out = { missing: [], failed: [], never: [] };
  for (const [name, list] of groups) {
    if (list.some(has)) out.missing.push(...list.filter((x) => !has(x)).map((x) => ({ symbol: x.symbol, name: x.name, why: why(x) || '출처에 값이 없음' })));
    else (list.some(why) || (res && res.failed && list.some((x) => ['US', 'KR'].includes(marketOf(x.symbol)))) ? out.failed : out.never).push(name);
  }
  return out;
}

// ---------------------------------------------------------------- 하루 보고서
// 화면과 글(복사·내려받기·인쇄)이 같은 내용을 쓰도록, 보고서를 대목과 줄로 된 한 가지 자료로 만든다.
//  대목: { id, title, note, lines, empty, wait(아직 받는 중), own(내 보유·계획이라 남에게 보낼 글에는 빼는 것) }
//  줄: { parts, sub(위 줄에 딸린 줄) }. 조각: 글자 | { sym, name } 종목 | { v, d } 등락률 | { tag, dir } 꼬리표 | { text, href } 기사 제목
export const BRIEF_DAYS = 30;
export const REPORT_MACRO = ['^VIX', '^TNX', 'KRW=X', 'DX-Y.NYB', 'CL=F', 'GC=F'].map((s) => MACRO.find((m) => m.symbol === s));
export const ECON_COUNTRIES = ['United States', 'South Korea', 'Euro Zone', 'China', 'Japan', 'United Kingdom'];
const ECON_TOP = 12, NEWS_DAYS = 3, NEWS_EACH = 2, PLAN_NEAR = 0.03;
// 그날의 종가가 자료에 들어와 있을 때(장이 끝나고 시세가 늦는 만큼 지난 현지 시각)
const SETTLED = { 'Asia/Seoul': '16:00', 'Asia/Tokyo': '15:50', 'Asia/Hong_Kong': '16:30', 'Asia/Shanghai': '15:20', 'Asia/Taipei': '13:50', [NY]: '16:20' };
const md = (day) => String(day || '').slice(5), DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// ---- 꼬리표 기록: { made: 마지막으로 만든 날(이 컴퓨터 날짜), days: { 끝난 봉의 날짜: { 기호: [종가, [꼬리표]] } } }
// 보고서를 연 날이 아니라 봉의 날짜로 남긴다. 그래야 주말·휴일이나 한국과 미국의 날짜 차이 때문에 바뀌지 않은 것이 바뀐 것으로 나오지 않는다.
export function cleanBriefs(raw) {
  const out = { made: raw && DATE_KEY.test(raw.made) ? raw.made : null, days: {} };
  for (const [d, m] of Object.entries((raw && raw.days) || {})) {
    if (!DATE_KEY.test(d) || !m || typeof m !== 'object') continue;
    const ok = Object.entries(m).filter(([, x]) => Array.isArray(x) && isNum(x[0]) && Array.isArray(x[1])); if (ok.length) out.days[d] = Object.fromEntries(ok);
  }
  return out;
}
// 이번에 본 꼬리표를 더한 새 기록. 같은 날짜의 봉은 덮어쓰고, 최근 30개 날짜만 남긴다
export function addBrief(raw, rows, made) {
  const { days } = cleanBriefs(raw);
  for (const r of rows) if (r.done && !r.old) days[r.done.d] = { ...days[r.done.d], [r.symbol]: [r.done.c, r.done.tags.map((t) => t.text)] };
  return { made, days: Object.fromEntries(Object.keys(days).sort().slice(-BRIEF_DAYS).map((d) => [d, days[d]])) };
}
// 종목마다 '더 앞선 날짜의 봉' 가운데 가장 가까운 기록과 견준다. 기록이 없으면 바로 앞 거래일의 봉으로 셈한 꼬리표와 견준다.
// 하루짜리 꼬리표는 다음 날이면 으레 없어지므로 '사라짐'에 넣지 않는다
const ONE_DAY = /^(갭 (상승|하락)|거래 실린 하락)$/;
export function tagChanges(rows, raw) {
  const { days } = cleanBriefs(raw), keys = Object.keys(days).sort().reverse(), out = [];
  for (const r of rows) {
    if (!r.done) continue;
    const d = keys.find((k) => k < r.done.d && days[k][r.symbol]), was = d ? { d, tags: days[d][r.symbol][1] } : r.before ? { d: r.before.d, tags: r.before.tags.map((t) => t.text) } : null; if (!was) continue;
    const now = r.done.tags.map((t) => t.text), added = r.done.tags.filter((t) => !was.tags.includes(t.text)), gone = was.tags.filter((t) => !now.includes(t) && !ONE_DAY.test(t));
    if (added.length || gone.length) out.push({ symbol: r.symbol, name: r.name, from: was.d, to: r.done.d, added, gone });
  }
  return out;
}

// ---- 지수·금리·환율
export function sparkQuote(symbol, item) {
  const p = ((item && item.t) || []).map((t, i) => [t, item.c[i]]).filter(([t, x]) => isNum(t) && isNum(x)), n = p.length, tz = zoneOf(symbol); if (n < 2) return null;
  const price = p[n - 1][1], was = p[n - 2][1];
  return { symbol, price, chg: price / was - 1, diff: price - was, day: tz ? tradeDay(symbol, p[n - 1][0]) : null, tz, gap: gapBefore(symbol, { ...item, t: p.map((x) => x[0]) }) };
}
// 관심 목록에 없는 일지 종목의 지금 값. 손절·목표와 견주려면 통화의 단위(런던은 펜스)를 알아야 해서 추이선이 아니라 봉 자료로 만든다
export const lastQuote = (symbol, b, nowSec = Date.now() / 1000) => ({ symbol, price: b.c[b.c.length - 1], currency: b.currency, day: tradeDay(symbol, b.t[b.t.length - 1], b.gmtoffset || 0), open: !dailyClosed(b, nowSec) });
// [{ symbol, name … }] 가운데 값이 온 것만 sparkQuote 를 붙여 준다
export const quotesOf = (list, items) => list.map((x) => { const q = sparkQuote(x.symbol, items && items[x.symbol]); return q && { ...x, ...q }; }).filter(Boolean);

// ---- 뉴스: 크게 움직인 종목부터 n 개. 제목은 최근 3일치만, 종목마다 새것부터 두 개. 같은 제목은 한 번만 싣는다(seen 을 같이 쓰면 여러 종목에 걸쳐서도)
export const newsTargets = (rows, n = 8) => rows.filter((r) => isNum(r.chg) && r.chg !== 0).sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg)).slice(0, n);
export function pickNews(items, nowSec, seen = new Set()) {
  let picked = 0; const key = (s) => String(s).toLowerCase().replace(/[^0-9a-z가-힣ぁ-んァ-ヶ一-龥]/g, '');
  return (items || []).filter((x) => x && x.title && isNum(x.t) && nowSec - x.t <= NEWS_DAYS * DAY && x.t <= nowSec + 3600).sort((a, b) => b.t - a.t).filter((x) => { const k = key(x.title); return !seen.has(k) && NEWS_EACH > picked && (seen.add(k), ++picked); });
}

// ---- 경제 발표: 한국 날짜로 nowSec 이 든 날의 것. econcal.js 에 todaysEvents(그날 것 고르기)와 econText(값을 우리말 단위로)가 있으면 그것을 쓴다
const KST = 9 * 3600, kstDay = (t) => fmt.date(t, KST);
const eventsOf = (cal, nowSec) => { const o = { nowSec, countries: ECON_COUNTRIES, minLevel: 2 };
  return EC.todaysEvents ? EC.todaysEvents(cal, o) : EC.econRows(cal, o).filter((r) => (isNum(r.t) ? kstDay(r.t) : r.date) === kstDay(nowSec)).sort((a, b) => (isNum(a.t) ? a.t : Infinity) - (isNum(b.t) ? b.t : Infinity) || 0); };
// 한국의 하루는 출처의 이틀(미국 날짜로 전날과 그날)에 걸친다. 그 가운데 받지 못한 날. 이것이 있으면 '발표 없음'이라고 말할 수 없다
const econLost = (cal, nowSec) => { const ok = new Set(((cal && cal.days) || []).filter((d) => !d.failed).map((d) => d.date)); return [kstDay(nowSec - DAY), kstDay(nowSec)].filter((d) => !ok.has(d)); };
// 같은 때 같은 이름이 여러 줄일 때 가리는 말: econcal.js 의 twinBasis 가 확인해 준 기준, 또는 출처의 이름이 서로 다르면 그 이름. 가리지 못한 줄이 남으면 same 이 참
function econLabels(all, list) {
  const basis = EC.twinBasis ? EC.twinBasis(all) : new Map(), groups = new Map(), label = new Map(); let same = false;
  for (const e of list) { const k = `${e.t}|${e.country}|${e.ko}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const short = g.map((e) => String(e.event)).sort((a, b) => a.length - b.length)[0].toLowerCase();
    for (const e of g) { const s = basis.get(e) || (String(e.event).toLowerCase() === short ? '' : `출처의 이름 ${e.event}`); if (s) label.set(e, s); }
    if (g.filter((e) => !label.has(e)).length > 1) same = true;
  }
  return { label, same };
}
function econLines(cal, nowSec, name) {
  const all = eventsOf(cal, nowSec), keep = new Set([...all].sort((a, b) => b.level - a.level).slice(0, ECON_TOP)), list = all.filter((e) => keep.has(e)), head = `${name} ${md(kstDay(nowSec))} (${OW.weekdayKo(kstDay(nowSec))})`;
  const say = EC.econShown || EC.econText ? (e, x) => (EC.econShown ? EC.econShown(e, x) : EC.econText(x)) : (e, x) => x, val = (e) => [['결과', e.actual], ['예상', e.consensus], ['이전', e.previous]].filter(([, x]) => x != null).map(([k, x]) => `${k} ${say(e, x)}`).join(', ');
  const lost = econLost(cal, nowSec), lostText = `일정을 받지 못한 날(미국 날짜 ${lost.map(md).join(', ')})이 있어`, { label, same } = econLabels(all, list);
  return { lost, same, lines: [{ parts: [all.length ? `${head}${all.length > list.length ? ` · ${all.length}건 가운데 ${list.length}건` : ''}` : lost.length ? `${head} · ${lostText} 발표가 있는지 알 수 없습니다` : `${head} · 큰 발표 없음`] },
    ...list.map((e) => ({ sub: true, parts: [`${isNum(e.t) ? fmt.time(e.t, KST) : '시각 없음'} ${e.countryKo} ${e.ko}${label.has(e) ? ` [${label.get(e)}]` : ''}${val(e) ? ` · ${val(e)}${e.ask ? ` (${e.ask})` : ''}` : ''}`] })),
    ...(all.length && lost.length ? [{ sub: true, parts: [`${lostText} 빠진 발표가 있을 수 있습니다`] }] : [])] };
}

// ---- 내 보유·계획: 지금 값과 손절·목표·진입가의 거리. 일지에 적은 통화의 단위(펜스와 파운드)가 시세와 다르면 맞추고, 통화가 다르면 견주지 않는다
function inEntryUnit(e, q) {
  const a = majorUnit(e.currency), b = majorUnit(q.currency), money = (x) => /^[A-Z]{3}$/.test(x.ccy); if (!money(a) || !money(b)) return q.price;
  const p = a.ccy === b.ccy ? (q.price / b.per) * a.per : null;
  return p != null && a.per !== b.per && !(p / e.entry > 0.05 && p / e.entry < 20) ? null : p;   // 펜스로 적고 파운드로 남은 옛 항목: 100배 어긋난 거리를 보여 주지 않는다
}
function ownSection(journal, quotes) {
  const live = journal.filter((e) => e.status !== 'closed'), open = [], plan = [], lost = []; let far = 0, noEntry = 0;
  for (const e of live) {
    const who = { sym: e.symbol, name: e.name || e.symbol }, q = quotes.get(e.symbol), p = q ? inEntryUnit(e, q) : null, f = (x) => fmt.price(x, e.currency || (q && q.currency)), when = q && q.day ? ` (${md(q.day)} ${q.open ? '장중' : '값'})` : '';
    if (!(e.entry > 0)) { noEntry++; continue; }
    if (p == null) { lost.push(`${e.name || e.symbol}${q ? '(일지의 통화가 시세와 다름)' : ''}`); continue; }
    if (e.status === 'plan') { const gap = e.entry / p - 1; if (Math.abs(gap) > PLAN_NEAR) { far++; continue; } plan.push({ k: Math.abs(gap), parts: [who, ` 계획(${e.side === 'long' ? '롱' : '숏'}) · 진입가 ${f(e.entry)}까지 `, { v: gap }, ` · 지금 ${f(p)}${when}`] }); continue; }
    const r = openResult(e, p), to = (hit, x, gap, name) => (gap == null ? [` · ${name} 없음`] : hit ? [' · ', { tag: `${name} ${f(x)}에 닿음`, dir: 0 }] : [` · ${name} ${f(x)}까지 `, { v: gap }]);
    open.push({ k: r.stopHit ? -1 : r.toStop == null ? Infinity : Math.abs(r.toStop), parts: [who, ` 보유(${e.side === 'long' ? '롱' : '숏'}) · 진입 ${f(e.entry)} → 지금 ${f(p)}${when} 손익 `, { v: r.ret }, ...to(r.stopHit, e.stop, r.toStop, '손절가'), ...to(r.targetHit, e.target, r.toTarget, '목표가')] });
  }
  const by = (a, b) => (a.k === b.k ? 0 : a.k - b.k), more = [far && `진입가에서 3% 넘게 떨어진 계획 ${far}개는 뺐습니다.`, noEntry && `진입가를 적지 않은 항목 ${noEntry}개는 견주지 못했습니다.`].filter(Boolean);
  return { lost, sec: { id: 'own', own: true, title: '내 보유와 진입가에 가까운 계획', lines: [...open.sort(by), ...plan.sort(by), ...more.map((x) => ({ parts: [x] }))].map(({ parts }) => ({ parts })), empty: '일지에 보유 중인 항목이나 계획이 없습니다.',
    note: '일지에 적어 둔 값과 지금 값의 거리입니다. 롱은 오를 때, 숏은 내릴 때 이익입니다. 장중에 잠깐 스친 것은 보지 않습니다.' } };
}

// ---- 미국 실적 발표 일정(관심 종목, 앞으로 2주)
// 발표할 때가 이미 지났나. 한국 아침에 보면 그날 새벽에 끝난 미국의 발표가 달력에는 아직 '오늘'로 있다. 장 전 발표는 개장(09:30), 장 뒤 발표는 18:00(뉴욕)이 지나면 끝난 것으로 본다
export const earningsPast = (e, nowSec) => { const now = fmt.at(nowSec, NY), day = now.slice(0, 10), hm = now.slice(11); return e.date < day || (e.date === day && ((e.time === 'pre' && hm >= '09:30') || (e.time === 'after' && hm >= '18:00'))); };
function earningLines(cal, rows, nowSec) {
  const by = new Map(rows.map((w) => [OW.normSym(w.symbol), w])), rg = OW.calendarRange(cal);
  const lines = OW.watchEvents(cal, rows.map((w) => w.symbol)).map((e) => { const w = by.get(OW.normSym(e.symbol));
    return { parts: [`${md(e.date)} (${OW.weekdayKo(e.date)}) ${e.time === 'pre' || e.time === 'after' ? OW.calTimeKo(e.time) : '시간 미정'} · `, { sym: w.symbol, name: w.name }, `${isNum(e.epsForecast) ? ` · 예상 주당순이익 ${fmt.num(e.epsForecast, 2)}${isNum(e.estimates) ? ` (예상치 ${fmt.int(e.estimates)}개)` : ''}` : ''}${isNum(e.lastYearEps) ? ` · 작년 같은 분기 ${fmt.num(e.lastYearEps, 2)}` : ''}${earningsPast(e, nowSec) ? ' · 발표할 때가 지남(위 예상은 발표 전의 것)' : ''}`] }; });
  return { lines, rg };
}

// 보고서 하나. 자료마다 undefined 는 아직 받는 중, null 은 받지 못함이다(받지 못한 것이 있어도 나머지는 그대로 만든다).
//  now(밀리초), rows·failed: 훑은 결과(watchScan), idx·macro: sparkQuote 의 목록, cal: getEconCalendar, earnings: getEarningsCalendar, watch: 지금의 관심 목록(미국 상장),
//  news: [{ symbol, name, chg, items | error }] 또는 'skip'(이번에는 받지 않음), journal: readJournal(), quotes: 관심 목록에 없는 일지 종목의 [{ symbol, price, currency, day, open }](lastQuote), prev: 꼬리표 기록
export function buildReport({ now = Date.now(), rows = [], failed = [], idx, macro, news, journal = [], quotes = [], cal, earnings, watch = [], prev = null }) {
  const nowSec = now / 1000, d = new Date(now), day = OW.localIso(d), missing = [], S = [], who = (r) => ({ sym: r.symbol, name: r.name }), names = (a) => `${a.slice(0, 8).join(', ')}${a.length > 8 ? ` 밖 ${a.length - 8}개` : ''}`;
  const fresh = rows.filter((r) => !r.old);
  // 지수 값이 장중의 것인가. 관심 목록에 같은 거래소의 종목이 있으면 그 종목의 봉으로(일찍 닫는 날도 맞는다), 없으면 그곳의 시각으로 안다. 하루 종일 거래되는 것에는 적지 않는다
  const allDay = (s) => ['CRYPTO', 'FX'].includes(marketOf(s)) || evening(s), session = new Map(); for (const r of fresh) if (r.tz && !allDay(r.symbol)) session.set(`${r.tz}|${r.day}`, r.open || session.get(`${r.tz}|${r.day}`) || false);
  const inSession = (q) => { if (!q.tz || allDay(q.symbol)) return false; const seen = session.get(`${q.tz}|${q.day}`); return seen !== undefined ? seen : fmt.at(nowSec, q.tz, false) === q.day && fmt.at(nowSec, q.tz).slice(11) < (SETTLED[q.tz] || '00:00'); };
  const when = (q) => (q.day ? ` · ${md(q.day)}${inSession(q) ? ' 장중' : ''}` : ''), gapText = (q) => (q.gap ? ' (앞 거래일 값이 빠져 이틀 이상의 변화)' : '');

  // 시장
  const mk = []; if (idx) for (const q of idx) mk.push({ parts: [`${q.name} ${fmt.price(q.price, unitOf(q.symbol))} `, { v: q.chg }, gapText(q), when(q)] });
  if (macro) for (const q of macro) { const u = unitOf(q.symbol), pp = `${q.diff > 0 ? '+' : ''}${fmt.num(q.diff, 3)}%p`; mk.push({ parts: u === '%' ? [`${q.name} ${fmt.price(q.price, u)}% · 앞 거래일보다 ${pp}`, gapText(q), when(q)] : [`${q.name} ${fmt.price(q.price, u)}${q.unit && q.unit !== '%' ? (q.unit === '$' ? '달러' : q.unit) : ''} `, { v: q.chg }, gapText(q), when(q)] }); }
  const lostOf = (list, all, name) => { if (list === null) missing.push(name); else if (list) { const got = new Set(list.map((q) => q.symbol)), no = all.filter((x) => !got.has(x.symbol)); if (no.length) missing.push(no.map((x) => x.name).join(', ')); } };
  lostOf(idx, INDEXES, '시장 지수'); lostOf(macro, REPORT_MACRO, '금리·환율·원자재');
  S.push({ id: 'market', title: '시장', lines: mk, wait: idx === undefined || macro === undefined, empty: '지수와 금리·환율을 받지 못했습니다.', note: '날짜는 그 시장의 거래일입니다. 환율·원자재는 하루 종일 거래되어 지금까지의 값입니다.' });

  // 경제 발표
  const econ = cal ? [econLines(cal, nowSec, '오늘'), econLines(cal, nowSec + DAY, '내일')] : [], badDays = [...new Set(econ.flatMap((x) => x.lost))].sort();
  if (cal === null) missing.push('경제 발표 일정'); else if (badDays.length) missing.push(`경제 발표 일정(미국 날짜 ${badDays.map(md).join(', ')})`);
  S.push({ id: 'econ', title: '오늘과 내일의 경제 발표', lines: [...econ.flatMap((x) => x.lines), ...(econ.some((x) => x.same) ? [{ parts: ['같은 이름이 여러 번 나오면 재는 방법이 서로 다른 값입니다(전월 대비와 전년 대비, 값 자체와 변화율 등). 어느 것인지는 출처에 없습니다.'] }] : [])], wait: cal === undefined, empty: '경제 발표 일정을 받지 못했습니다.', note: '한국 날짜와 시각입니다. 미국·한국·유로 지역·중국·일본·영국의 발표 가운데 큰 것만 적습니다. 무엇이 큰지는 이 도구가 정한 것입니다.' });

  // 관심 종목의 움직임. 시장마다 마지막 거래일이 달라 기준 날짜를 먼저 적고, 그와 다른 종목은 제 날짜를 적는다
  const mkts = new Map(); for (const r of fresh) { const m = marketName(r.symbol), k = `${md(r.day)} ${r.open ? (allDay(r.symbol) ? '진행 중' : '장중') : '마감'}`; if (!mkts.has(m)) mkts.set(m, new Map()); mkts.get(m).set(k, (mkts.get(m).get(k) || 0) + 1); }
  const base = new Map([...mkts].map(([m, c]) => [m, [...c].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0][0]]));
  const st = groupStats(rows.map((r) => ({ v: r.chg }))), moved = rows.filter((r) => isNum(r.chg)), up = moved.filter((r) => r.chg > 0).sort((a, b) => b.chg - a.chg).slice(0, 5), down = moved.filter((r) => r.chg < 0).sort((a, b) => a.chg - b.chg).slice(0, 5);
  const line = (r) => ({ sub: true, parts: [who(r), ` ${fmt.price(r.price, r.currency)} `, { v: r.chg }, gapText(r), ...r.tags.slice(0, 4).flatMap((t) => [' ', { tag: t.text, dir: t.dir }]),
    r.old ? ` · 새로 받지 못해 전에 받은 값(${md(r.day)})` : (base.get(marketName(r.symbol)) || '').startsWith(md(r.day)) ? '' : ` · ${md(r.day)} 값`] });
  S.push({ id: 'moves', title: '관심 종목의 움직임', empty: '훑은 종목이 없습니다.', note: '하루 등락은 마지막 거래일의 값을 그 앞 거래일의 종가와 견준 것입니다.', lines: rows.length ? [
    { parts: [`${rows.length}개 가운데 오름 ${st.up} · 내림 ${st.down} · 그대로 ${st.flat}${st.none ? ` · 등락 없음 ${st.none}` : ''}`, ...(st.count ? [' · 단순 평균 ', { v: st.avg }] : [])] },
    ...(base.size ? [{ parts: [`기준: ${[...base].map(([m, k]) => `${m} ${k}`).join(' · ')}`] }] : []),
    ...(up.length ? [{ parts: ['오른 종목(많이 오른 순서로 5개까지)'] }, ...up.map(line)] : []), ...(down.length ? [{ parts: ['내린 종목(많이 내린 순서로 5개까지)'] }, ...down.map(line)] : [])] : [] });
  if (failed.some((f) => !f.kept)) missing.push(`종목 ${names(failed.filter((f) => !f.kept).map((f) => f.name || f.symbol))}`);
  const tiny = rows.filter((r) => r.rounded); if (tiny.length) missing.push(`값이 너무 작아 등락을 셈하지 않은 종목 ${names(tiny.map((r) => r.name))}`);

  // 달라진 꼬리표
  const ch = tagChanges(rows, prev);
  S.push({ id: 'changes', title: '달라진 꼬리표', empty: '새로 붙거나 사라진 꼬리표가 없습니다.', note: '끝난 봉만 견줍니다. 앞선 보고서의 기록과 견주고, 기록이 없는 종목은 바로 앞 거래일과 견줍니다. 하루짜리 꼬리표(갭, 거래 실린 하락)가 사라진 것은 적지 않습니다.',
    lines: ch.map((c) => ({ parts: [{ sym: c.symbol, name: c.name }, ` ${md(c.from)} → ${md(c.to)}`, ...(c.added.length ? [' · 새로 ', ...c.added.flatMap((t, i) => [i ? ' ' : '', { tag: t.text, dir: t.dir }])] : []), c.gone.length ? ` · 사라짐 ${c.gone.join(', ')}` : ''] })) });

  // 뉴스
  const nl = []; if (Array.isArray(news)) { const bad = news.filter((x) => x.error); if (bad.length) missing.push(`뉴스 ${names(bad.map((x) => x.name))}`);
    const seen = new Set(); for (const x of news) { if (x.error) continue; const got = pickNews(x.items, nowSec, seen); nl.push({ parts: [{ sym: x.symbol, name: x.name }, ' ', { v: x.chg }, got.length ? '' : ' · 최근 3일에 새로 실을 기사 없음'] }, ...got.map((n) => ({ sub: true, parts: [{ text: String(n.title).replace(/\s+/g, ' ').trim(), href: n.link }, ` · ${n.source || '매체 모름'}, ${fmt.at(n.t, '', true).slice(5)}`] }))); } }
  S.push({ id: 'news', title: '뉴스 제목(관심 종목 가운데 많이 움직인 순서로)', lines: nl, wait: news === undefined, empty: news === 'skip' ? "뉴스는 하루에 한 번만 저절로 받습니다. 뉴스까지 넣으려면 '새로 만들기'를 눌러 주세요." : '보여 줄 기사가 없습니다.', note: '구글 뉴스 검색에서 최근 3일의 제목만 모았습니다. 본문은 읽지 않았고, 기사가 등락의 까닭이라는 뜻은 아닙니다.' });

  // 내 보유·계획
  const qs = new Map([...quotes, ...rows].map((r) => [r.symbol, r])), own = ownSection(journal, qs); S.push(own.sec);

  // 실적 발표 일정
  const er = earnings ? earningLines(earnings, watch, nowSec) : { lines: [], rg: null };
  if (earnings === null) missing.push('미국 실적 발표 일정'); else if (er.rg && er.rg.missing.length) missing.push(`미국 실적 발표 일정(${er.rg.missing.map(md).join(', ')})`);
  S.push({ id: 'earnings', title: '관심 종목의 실적 발표(앞으로 2주)', lines: er.lines, wait: earnings === undefined, empty: !er.rg ? '실적 발표 일정을 받지 못했습니다.' : watch.length ? `${er.rg.from} ~ ${er.rg.to} 달력에 관심 종목(미국 상장 ${watch.length}개)이 없습니다.` : '관심 종목에 미국 상장 종목이 없습니다.', note: '미국 상장 종목만 있습니다. 미국 동부 날짜이고 회사가 바꿀 수 있습니다.' });

  // 지금 붙어 있는 꼬리표: 꼬리표마다 한 줄
  const tags = new Map(); for (const r of rows) for (const t of r.tags) { if (!tags.has(t.text)) tags.set(t.text, { ...t, list: [] }); tags.get(t.text).list.push(r.name); }
  const rsi = (f, name) => { const l = rows.filter((r) => f(r.rsi)).sort((a, b) => b.rsi - a.rsi); return l.length ? [{ parts: [`${name}: ${l.map((r) => `${r.name} ${fmt.num(r.rsi, 0)}`).join(', ')}`] }] : []; };
  S.push({ id: 'tags', title: '지금 붙어 있는 꼬리표', empty: '꼬리표가 붙은 종목이 없습니다.', note: '꼬리표는 정해진 규칙으로 붙인 것이며 사거나 팔라는 뜻이 아닙니다.', lines: [...[...tags.values()].sort((a, b) => Math.abs(b.dir) - Math.abs(a.dir) || b.dir - a.dir || b.list.length - a.list.length).map((t) => ({ parts: [{ tag: t.text, dir: t.dir }, ` ${t.list.length}개: ${t.list.join(', ')}`] })), ...rsi((x) => x >= 70, 'RSI 70 이상'), ...rsi((x) => x <= 30, 'RSI 30 이하')] });

  const p = (x) => String(x).padStart(2, '0');
  return { at: now, day, title: `하루 보고서 · ${day} (${OW.weekdayKo(day)})`, stamp: `${p(d.getHours())}:${p(d.getMinutes())}에 만듦(이 컴퓨터 시각) · 관심 종목 ${rows.length}개 · 일봉 기준`, sections: S, waiting: S.some((x) => x.wait), missing, ownMissing: own.lost,
    foot: ['자료: Yahoo Finance, 나스닥, 구글 뉴스(모두 비공식 공개 자료). 시세는 거래소에 따라 15~20분 늦을 수 있고, 장중의 값은 장이 끝나기 전에 바뀝니다.', '정해진 규칙으로 정리한 분석 자료이며 투자 권유가 아닙니다.'] };
}
const partText = (x) => (typeof x === 'string' ? x : x.sym ? (x.name && x.name !== x.sym ? `${x.name} (${x.sym})` : x.sym) : x.tag ? `[${x.tag}]` : 'v' in x ? fmt.spct(x.v, x.d == null ? 2 : x.d) : x.text || '');
export const lineText = (l) => l.parts.map(partText).join('').replace(/\s+/g, ' ').trim();
// 보고서 → 글. 메신저에 붙이는 글(md: false)에는 마크다운 기호를 넣지 않는다. own: 내 보유·계획 대목도 넣을지
export function reportText(rep, { own = false, md: mark = true } = {}) {
  const out = [mark ? `# ${rep.title}` : rep.title, rep.stamp];
  for (const s of rep.sections) {
    if (s.own && !own) continue;
    out.push('', mark ? `## ${s.title}` : `■ ${s.title}`, ...(s.lines.length ? s.lines.map((l) => `${l.sub ? '  ' : ''}- ${lineText(l)}`) : [s.wait ? '받는 중' : s.empty]));
  }
  const miss = [...rep.missing, ...(own && rep.ownMissing.length ? [`지금 값과 견주지 못한 일지 종목 ${rep.ownMissing.join(', ')}`] : [])];
  if (miss.length) out.push('', mark ? '## 빠진 것' : '■ 빠진 것', ...miss.map((x) => `- ${x}`));
  return [...out, '', '---', ...rep.foot].join('\n');
}
