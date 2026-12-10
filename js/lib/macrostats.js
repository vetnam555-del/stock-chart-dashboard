// 경제 발표 통계(월별·분기별·연간 값)를 다루는 순수 계산. 화면도 네트워크도 쓰지 않는다. 검산: tests/macrostats.mjs
// 입력은 서버가 주는 모양 그대로 [['YYYY-MM', 값 또는 null], …] 이다(분기는 'YYYY-Qn', 연간은 'YYYY'). 기간이 아예 없거나 값이 숫자가 아니면 '없는 기간'으로 본다.
// 비율은 모두 퍼센트 단위(3.2 는 3.2%)로 돌려주고, 계산할 수 없는 칸은 null 이다(0 으로 채우거나 앞뒤 값으로 메우지 않는다).
// 시장 시세의 일봉 날짜(localDays)도 여기서 다룬다.
// 달·분기·해는 '기간 번호'만 다르고 계산은 같아서 calendar() 하나로 만든다. 달 이름으로 내보낸 함수들(clean, yoy, align …)은 그 달 판이다.
import { dstNormalize } from '../data/api.js';
import { calendarBack, calendarReturn } from './analysis.js';

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/, QUARTER_RE = /^(\d{4})-Q([1-4])$/, YEAR_RE = /^\d{4}$/;
const p2 = (x) => String(x).padStart(2, '0'), p4 = (x) => String(x).padStart(4, '0');

// ---- 달
// 'YYYY-MM' → 달 번호(연 × 12 + 월 − 1). 형식이 아니면 NaN
export function monthIndex(ym) { const m = MONTH_RE.exec(String(ym)); return m ? +m[1] * 12 + (+m[2] - 1) : NaN; }
// 달 번호 → 'YYYY-MM'
export function indexMonth(k) { if (!Number.isInteger(k) || k < 0) return null; const y = Math.floor(k / 12); return `${p4(y)}-${p2(k - y * 12 + 1)}`; }
// d 달 뒤(음수면 앞)의 달
export function shiftMonth(ym, d) { const k = monthIndex(ym); return Number.isNaN(k) ? null : indexMonth(k + d); }
// 두 달 사이의 달 수(b − a)
export function monthsBetween(a, b) { return monthIndex(b) - monthIndex(a); }
// 그림의 가로축(초 단위 시각)에 놓을 자리: 그 달 1일 0시(UTC)
export function monthToSec(ym) { const m = MONTH_RE.exec(String(ym)); return m ? Date.UTC(+m[1], +m[2] - 1, 1) / 1000 : NaN; }
// 초 단위 시각 → 그 시각이 든 달(UTC)
export function secToMonth(sec) { if (!isNum(sec)) return null; const d = new Date(sec * 1000); return `${p4(d.getUTCFullYear())}-${p2(d.getUTCMonth() + 1)}`; }

// ---- 분기('YYYY-Qn')
// 분기 번호(연 × 4 + 분기 − 1). 형식이 아니면 NaN
export function quarterIndex(q) { const m = QUARTER_RE.exec(String(q)); return m ? +m[1] * 4 + (+m[2] - 1) : NaN; }
export function indexQuarter(k) { if (!Number.isInteger(k) || k < 0) return null; const y = Math.floor(k / 4); return `${p4(y)}-Q${k - y * 4 + 1}`; }
// 그림에 놓을 자리: 그 분기 첫 달 1일 0시(UTC)
export function quarterToSec(q) { const m = QUARTER_RE.exec(String(q)); return m ? Date.UTC(+m[1], (+m[2] - 1) * 3, 1) / 1000 : NaN; }
export function secToQuarter(sec) { if (!isNum(sec)) return null; const d = new Date(sec * 1000); return `${p4(d.getUTCFullYear())}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`; }

// ---- 해('YYYY')
export function yearIndex(y) { const s = String(y); return YEAR_RE.test(s) ? +s : NaN; }
export function indexYear(k) { return Number.isInteger(k) && k >= 0 && k <= 9999 ? p4(k) : null; }
// 그림에 놓을 자리: 그 해 1월 1일 0시(UTC)
export function yearToSec(y) { const k = yearIndex(y); return Number.isNaN(k) ? NaN : Date.UTC(k, 0, 1) / 1000; }
export function secToYear(sec) { return isNum(sec) ? p4(new Date(sec * 1000).getUTCFullYear()) : null; }

const pctChange = (v, b) => (b > 0 ? (v / b - 1) * 100 : null);   // 기준값이 0 이하이면 변화율에 뜻이 없다

// 기간 단위 하나에 대한 계산 묶음. index: 기간 글자 → 번호(형식이 아니면 NaN), name: 번호 → 기간 글자, perYear: 한 해에 든 기간 수
function calendar(index, name, perYear) {
  // 형식이 아닌 줄을 버리고, 기간 순서로 놓고, 같은 기간이 두 번 오면 하나로 합친다(숫자가 있는 쪽, 둘 다 숫자면 뒤에 온 쪽). 셋째 칸(표시)은 버린다.
  const clean = (points) => {
    const m = new Map();
    for (const p of points || []) {
      if (!Array.isArray(p)) continue; const k = index(p[0]); if (Number.isNaN(k)) continue;
      const v = isNum(p[1]) ? p[1] : null; if (v !== null || !m.has(k)) m.set(k, v);
    }
    return [...m.keys()].sort((a, b) => a - b).map((k) => [name(k), m.get(k)]);
  };
  // 첫 기간부터 끝 기간까지 하나도 빠짐없이 늘어놓는다. 원래 없던 기간은 null 로 둔다.
  const fillGaps = (points) => {
    const c = clean(points); if (!c.length) return [];
    const a = index(c[0][0]), b = index(c[c.length - 1][0]), m = new Map(c.map(([p, v]) => [index(p), v])), out = [];
    for (let k = a; k <= b; k++) out.push([name(k), m.has(k) ? m.get(k) : null]);
    return out;
  };
  // 각 기간의 값을 lag 기간 앞의 값과 견준다(줄 번호가 아니라 달력으로 lag 기간 앞). 어느 한쪽이 없으면 null.
  const lagged = (points, lag, fn) => {
    const f = fillGaps(points);
    return f.map(([p, v], i) => { const b = i >= lag ? f[i - lag][1] : null, r = isNum(v) && isNum(b) ? fn(v, b) : null; return [p, isNum(r) ? r : null]; });
  };
  // 숫자가 있는 마지막 기간
  const lastValid = (points) => { const c = clean(points); for (let i = c.length - 1; i >= 0; i--) if (isNum(c[i][1])) return { period: c[i][0], value: c[i][1] }; return null; };
  // 그 앞의 숫자가 있는 기간(바로 앞 기간이 아닐 수 있으니 기간을 함께 돌려준다)
  const prevValid = (points) => { const c = clean(points); let seen = false; for (let i = c.length - 1; i >= 0; i--) if (isNum(c[i][1])) { if (seen) return { period: c[i][0], value: c[i][1] }; seen = true; } return null; };
  // 그 기간의 값(없으면 null)
  const valueAt = (points, period) => { const k = index(period); if (Number.isNaN(k)) return null; for (const p of clean(points)) if (index(p[0]) === k) return p[1]; return null; };
  // 처음 값이 있는 기간과 마지막 값이 있는 기간 사이에서 값이 없는 기간들(선이 끊기는 곳)
  const missing = (points) => {
    const f = fillGaps(points); let a = -1, b = -1;
    f.forEach((p, i) => { if (isNum(p[1])) { if (a < 0) a = i; b = i; } });
    const out = []; for (let i = a + 1; i < b; i++) if (!isNum(f[i][1])) out.push(f[i][0]);
    return out;
  };
  // 앞 기간과 뒤 기간이 모두 없는 값(선으로는 이어지지 않아 점으로 따로 찍어야 보인다)
  const isolated = (points) => {
    const f = fillGaps(points);
    return f.filter((p, i) => isNum(p[1]) && !(i > 0 && isNum(f[i - 1][1])) && !(i < f.length - 1 && isNum(f[i + 1][1])));
  };
  // 마지막 n 기간(빠짐없이, 없는 기간은 null)
  const tail = (points, n) => { const f = fillGaps(points); return f.slice(Math.max(0, f.length - Math.max(0, Math.round(n)))); };
  // 여러 열을 한 기간 축에 맞춘다: 가장 이른 기간부터 가장 늦은 기간까지, 열마다 없는 기간은 null. 그림의 선과 표의 줄을 맞추는 데 쓴다.
  const align = (lists) => {
    const cs = (lists || []).map(clean), ks = cs.flatMap((c) => (c.length ? [index(c[0][0]), index(c[c.length - 1][0])] : []));
    if (!ks.length) return { periods: [], values: cs.map(() => []) };
    const a = Math.min(...ks), b = Math.max(...ks), periods = []; for (let k = a; k <= b; k++) periods.push(name(k));
    return { periods, values: cs.map((c) => { const m = new Map(c.map(([p, v]) => [index(p), v])); return periods.map((_, i) => (m.has(a + i) ? m.get(a + i) : null)); }) };
  };
  return { perYear, index, name, clean, fillGaps, lastValid, prevValid, valueAt, missing, isolated, tail, align,
    shift: (period, d) => { const k = index(period); return Number.isNaN(k) ? null : name(k + d); },   // d 기간 뒤(음수면 앞)
    yoy: (points) => lagged(points, perYear, pctChange),   // 1년 전 같은 기간 대비 %
    prev: (points) => lagged(points, 1, pctChange),        // 바로 앞 기간 대비 %
    diff: (points, lag = 1) => lagged(points, Math.max(1, Math.round(lag)), (v, b) => v - b) };   // lag 기간 앞보다 얼마나 늘었나(값 그대로의 차이)
}

// ---- 달 판(이름에 달이 들어간 예전 함수들. 돌려주는 모양도 그대로 month / months 를 쓴다)
const MON = calendar(monthIndex, indexMonth, 12);
const asMonth = (r) => (r ? { month: r.period, value: r.value } : null);
// 달 형식이 아닌 줄을 버리고, 달 순서로 놓고, 같은 달이 두 번 오면 하나로 합친다(숫자가 있는 쪽, 둘 다 숫자면 뒤에 온 쪽).
export const clean = MON.clean;
// 첫 달부터 끝 달까지 한 달도 빠짐없이 늘어놓는다. 원래 없던 달은 null 로 둔다.
export const fillGaps = MON.fillGaps;
// 전년 같은 달 대비 %(1년 전 같은 달이 없으면 null)
export const yoy = MON.yoy;
// 전달 대비 %(바로 앞 달이 없으면 null)
export const mom = MON.prev;
// lag 달 앞보다 얼마나 늘었나(값 그대로의 차이). 기본은 전달 대비 증감
export const diff = MON.diff;
// 숫자가 있는 마지막 달
export const lastValid = (points) => asMonth(MON.lastValid(points));
// 그 앞의 숫자가 있는 달(바로 앞 달이 아닐 수 있으니 달을 함께 돌려준다)
export const prevValid = (points) => asMonth(MON.prevValid(points));
// 그 달의 값(없으면 null)
export const valueAt = MON.valueAt;

// 마지막 값이 1년 전 같은 달보다 얼마나 달라졌나(값 그대로의 차이. 금리·물가 상승률이면 %p). 1년 전 같은 달이 없으면 change 는 null.
export function changeFromYearAgo(points) {
  const last = lastValid(points); if (!last) return null;
  const baseMonth = shiftMonth(last.month, -12), base = valueAt(points, baseMonth);
  return { month: last.month, value: last.value, baseMonth, base, change: isNum(base) ? last.value - base : null };
}

// 실질금리 = 정책금리 − 물가 상승률. 저마다의 마지막 값을 쓰며, 두 값의 기준 달이 다르면 sameMonth 가 false 이고 gapMonths 에 몇 달 차이인지 담는다.
export function realRate(policyPoints, inflationPoints) {
  const r = lastValid(policyPoints), p = lastValid(inflationPoints); if (!r || !p) return null;
  const gap = monthsBetween(p.month, r.month);
  return { real: r.value - p.value, rate: r.value, rateMonth: r.month, inflation: p.value, inflationMonth: p.month, sameMonth: gap === 0, gapMonths: gap };
}

// 처음 값이 있는 달과 마지막 값이 있는 달 사이에서 값이 없는 달들(선이 끊기는 곳)
export const missingMonths = MON.missing;
// 앞 달과 뒤 달이 모두 없는 값(선으로는 이어지지 않아 점으로 따로 찍어야 보인다)
export const isolated = MON.isolated;
// 마지막 n 달(달은 빠짐없이, 없는 달은 null)
export const tail = MON.tail;
// 여러 열을 한 달 축에 맞춘다: 가장 이른 달부터 가장 늦은 달까지, 열마다 없는 달은 null. 그림의 선과 표의 줄을 맞추는 데 쓴다.
export const align = (lists) => { const r = MON.align(lists); return { months: r.periods, values: r.values }; };

// ---- 기간 단위별 묶음. 통계마다 CAL.month / CAL.quarter / CAL.year 를 골라 같은 이름의 함수를 쓴다.
// 돌려주는 모양은 기간 단위에 매이지 않게 period / periods 를 쓴다(lastValid → { period, value }, align → { periods, values }).
// toSec 은 그림의 가로축에 놓을 자리(그 기간이 시작하는 날 0시, UTC), fromSec 은 그 시각이 든 기간이다.
export const CAL = {
  month: { ...MON, toSec: monthToSec, fromSec: secToMonth },
  quarter: { ...calendar(quarterIndex, indexQuarter, 4), toSec: quarterToSec, fromSec: secToQuarter },
  year: { ...calendar(yearIndex, indexYear, 1), toSec: yearToSec, fromSec: secToYear },
};

// 기간 글자의 종류: 'month' | 'quarter' | 'year'. 어느 것도 아니면 null
export function periodKind(p) { const s = String(p); return MONTH_RE.test(s) ? 'month' : QUARTER_RE.test(s) ? 'quarter' : YEAR_RE.test(s) ? 'year' : null; }
// 그 기간이 끝나는 달: 달은 그대로, 분기는 마지막 달, 해는 12월
export function periodEndMonth(p) {
  const s = String(p), k = periodKind(s);
  if (k === 'month') return s; if (k === 'quarter') { const q = QUARTER_RE.exec(s); return `${q[1]}-${p2(+q[2] * 3)}`; }
  return k === 'year' ? `${s}-12` : null;
}
// 화면에 적는 이름: 달은 'YYYY-MM' 그대로, '2026-Q3' → '2026년 3분기', '2025' → '2025년'
export function periodLabel(p) {
  const s = String(p), k = periodKind(s);
  if (k === 'quarter') { const q = QUARTER_RE.exec(s); return `${q[1]}년 ${q[2]}분기`; }
  return k === 'year' ? `${s}년` : k === 'month' ? s : '-';
}
// 그 기간이 끝난 달부터 지금(nowMonth, 'YYYY-MM')까지 몇 달인가. 지난달 값이면 1, 아직 끝나지 않은 기간이면 0 이하. 형식이 아니면 null
export function monthsLate(p, nowMonth) { const e = periodEndMonth(p), d = e === null ? NaN : monthsBetween(e, nowMonth); return Number.isNaN(d) ? null : d; }
// 서버가 셋째 칸에 붙여 준 관측 표시(OECD: E = 추정, P = 잠정). 그 기간의 줄에 표시가 없거나 줄이 없으면 null
export function flagAt(points, period) {
  for (const p of points || []) if (Array.isArray(p) && p[0] === period) return typeof p[2] === 'string' && p[2] ? p[2] : null;
  return null;
}
// 그 해 네 분기 값의 평균(네 분기가 모두 있어야 하고, 하나라도 없으면 null).
// 분기 성장률(전년 같은 분기 대비)의 한 해 평균은 그 해의 연간 성장률과 거의 같은 값이라, 분기 출처와 연간 출처를 서로 견주는 데 쓴다.
export function yearMeanOfQuarters(points, year) {
  const k = yearIndex(year); if (Number.isNaN(k)) return null;
  const c = new Map(CAL.quarter.clean(points)), vs = [1, 2, 3, 4].map((q) => c.get(`${p4(k)}-Q${q}`));
  return vs.every(isNum) ? (vs[0] + vs[1] + vs[2] + vs[3]) / 4 : null;
}

// ---- 시장 시세의 일봉 날짜. 추이선 주소(getSpark)는 봉의 시각을 세계시로만 준다. 환율 일봉은 런던 0시라 여름에는 전날 23시로 찍혀 오고,
// 서머타임이 바뀌면 같은 시각에 여는 장도 한 시간 어긋난다. 그래서 그 시장의 날짜로 바꿔 하루 단위로만 견준다.
const ZONES = { '^KS11': 'Asia/Seoul', '^KQ11': 'Asia/Seoul', '^N225': 'Asia/Tokyo', '^HSI': 'Asia/Hong_Kong', '^TWII': 'Asia/Taipei', '^STOXX50E': 'Europe/Berlin' };
export function zoneOf(symbol) {
  const s = String(symbol || '').toUpperCase();
  return ZONES[s] || (/=X$/.test(s) ? 'Europe/London' : /\.(SS|SZ)$/.test(s) ? 'Asia/Shanghai' : /\.(KS|KQ)$/.test(s) ? 'Asia/Seoul' : /-KRW$/.test(s) ? 'Asia/Seoul' : /-(USD|USDT)$/.test(s) ? 'UTC' : 'America/New_York');
}
// 일봉 시각들(세계시 초) → 그 시장 날짜의 0시(세계시처럼 읽는 초). fmt.date 나 그림의 시간축에 시차 없이 그대로 넣는다.
export function localDays(symbol, t) {
  const o = { t, gmtoffset: 0, meta: { exchangeTimezoneName: zoneOf(symbol) } }; dstNormalize(o);
  return o.t.map((x) => Math.floor(x / 86400) * 86400);
}
// 일봉 하나의 묶음 { t, c } 에서 지금 값, 기간별 등락, 1년 범위에서의 자리. 1주·1개월·3개월은 그 시장의 달력 날짜로 7·30·91일 거슬러 간다. 값이 두 개가 안 되면 null.
//  pos: 1년 종가의 가장 낮은 값(0)과 높은 값(1) 사이에서 지금의 자리. below: 그 1년 가운데 종가가 지금보다 낮았던 날의 비율. 둘은 다른 값이라 화면에서도 다른 이름으로 적는다.
export function priceStats(symbol, it) {
  if (!it || it.error || !Array.isArray(it.c) || it.c.length < 2) return null;
  const t = localDays(symbol, it.t), c = it.c, n = c.length, last = c[n - 1], ago = (days) => calendarReturn(t, c, { days });
  let lo = Infinity, hi = -Infinity, under = 0; for (const v of c) { if (v < lo) lo = v; if (v > hi) hi = v; if (v < last) under++; }
  return { t, c, n, last, lastT: t[n - 1], d1: last / c[n - 2] - 1, w1: ago(7), m1: ago(30), m3: ago(91), y1: last / c[0] - 1, lo, hi, pos: hi > lo ? (last - lo) / (hi - lo) : NaN, below: under / n };
}
// 금리처럼 값 그대로 견주는 일봉: 지금, 한 달 전, 1년 전의 값. 거슬러 간 날의 봉이 없으면 NaN. conv 는 받은 값을 다른 잣대로 바꾸는 함수
export function levelStats(symbol, it, conv = (x) => x) {
  const t = localDays(symbol, it.t), c = it.c.map(conv), n = c.length, at = (spec) => { const i = calendarBack(t, spec); return i < 0 ? NaN : c[i]; };
  return { t, c, now: c[n - 1], rawNow: it.c[n - 1], m1: at({ days: 30 }), y1: at({ years: 1 }), lastT: t[n - 1] };
}
// 늘어난 값 앞에 + 를 붙인다. text 는 이미 반올림한 글이고, 반올림해서 0 이 된 값에는 붙이지 않는다
export const signed = (v, text) => (v > 0 && /[1-9]/.test(text) ? `+${text}` : text);

// ---- 나라마다 잣대가 다른 값(심리지수)
// 값 자체는 나라끼리 견줄 수 없으므로, 그 나라의 마지막 months 달에서 가장 낮은 달을 0, 가장 높은 달을 100 으로 놓은 자리로 바꾼다.
// 돌려주는 값: { points: 자리의 열, lo, hi, last: { month, value, pos }, change: lagMonths 달 전보다 달라진 폭(그 나라의 눈금. 그달 값이 없으면 null) }. 값이 24달이 안 되거나 모두 같으면 null
export function ownRange(points, months = 120, lagMonths = 3) {
  const end = lastValid(points); if (!end) return null;
  const a = monthIndex(end.month) - months, win = clean(points).filter((p) => monthIndex(p[0]) > a && monthIndex(p[0]) <= monthIndex(end.month)), vs = win.map((p) => p[1]).filter(isNum);
  if (vs.length < 24) return null;
  const lo = Math.min(...vs), hi = Math.max(...vs); if (!(hi > lo)) return null;
  const pos = (v) => (isNum(v) ? ((v - lo) / (hi - lo)) * 100 : null), before = valueAt(points, shiftMonth(end.month, -lagMonths));
  return { points: win.map(([m, v]) => [m, pos(v)]), lo, hi, last: { ...end, pos: pos(end.value) }, change: isNum(before) ? end.value - before : null };
}
// 두 열의 차이(a − b). 어느 한쪽이 없는 달은 null
export function gap(a, b) { const al = align([a, b]); return al.months.map((m, i) => [m, isNum(al.values[0][i]) && isNum(al.values[1][i]) ? al.values[0][i] - al.values[1][i] : null]); }

// ---- 선물 만기 곡선. 만기 기호 = 상품 + 달 글자 + 연도 두 자리 + 거래소 꼬리(2027년 1월 원유 = CLF27.NYM)
const MONTH_CODE = 'FGHJKMNQUVXZ';   // 1월 ~ 12월
// 만기마다 마지막으로 거래되는 날(그 시장 날짜의 0시). 상품마다 정해진 규칙대로 세되 주말만 쉬는 날로 친다.
// 그 사이에 거래소 휴일이 끼면 실제로 끝나는 날은 이보다 앞선다(뒤로 가는 일은 없다). 규칙:
//  oil: 앞 달 25일(쉬는 날이면 그 앞 거래일)의 3거래일 전 · gas: 앞 달의 끝에서 셋째 거래일 · metal: 그달의 끝에서 셋째 거래일 · corn: 그달 15일의 앞 거래일 · index: 그달 셋째 금요일
export function lastTradeDay(rule, month) {
  const D = 86400, wd = (x) => new Date(x * 1000).getUTCDay(), open = (x) => { while (wd(x) % 6 === 0) x -= D; return x; }, back = (x, k) => { for (; k > 0; k--) x = open(x - D); return x; };
  const first = monthToSec(month); if (!Number.isFinite(first)) return NaN;
  if (rule === 'oil') return back(open(monthToSec(shiftMonth(month, -1)) + 24 * D), 3);
  if (rule === 'gas') return back(first, 3);
  if (rule === 'metal') return back(monthToSec(shiftMonth(month, 1)), 3);
  if (rule === 'corn') return back(first + 14 * D, 1);
  return rule === 'index' ? first + ((5 - wd(first) + 7) % 7 + 14) * D : NaN;
}
// nowSec 이 든 달부터 ahead 달 뒤까지, 그 상품이 거래되는 달(codes)의 만기만. last 는 마지막으로 거래되는 날(규칙 ends 로 셈)
export function futuresMonths({ root, tail: suffix, codes, ends = '' }, nowSec, ahead = 12) {
  const k0 = monthIndex(secToMonth(nowSec)), out = [];
  for (let k = k0; k <= k0 + ahead; k++) { const month = indexMonth(k), code = MONTH_CODE[k % 12]; if (codes.includes(code)) out.push({ symbol: `${root}${code}${month.slice(2, 4)}${suffix}`, month, last: lastTradeDay(ends, month) }); }
  return out;
}
// list: [{ symbol, month, last: 마지막으로 거래되는 날, t: 그 시장 날짜의 0시들(localDays), c: 종가들 }] 가까운 만기부터. 값을 받지 못한 만기는 t 없이 넣는다.
// today: 오늘(그 시장 날짜의 0시). 모든 만기를 같은 하루의 값으로 견준다.
// 가장 새 날은 쓰지 않는다: 그날 값은 만기마다 마지막에 체결된 때가 달라 곡선에 없는 굴곡이 생기고, 하루가 지나야 모든 만기가 정산값으로 채워진다.
//  (2026-12-09 구리: 마지막 체결이 이른 2월물만 5.557, 앞뒤 만기는 5.633·5.666. 12-08 값은 5.526·5.554·5.580 으로 고르다)
// 그날 살아 있던 만기의 cover 이상(가장 가까운 만기는 반드시)에 값이 있어야 그날로 정한다. 한 달 전 곡선도 같은 만기들로 같은 방법을 쓴다.
// 곡선에서 빠진 만기는 까닭별로 돌려준다(달 이름). over: 거래가 끝났거나 며칠 안에 끝나는 만기, lost: 아직 거래되는데 값을 받지 못한 만기, blank: 받았지만 견주는 날에 값이 없는 만기
//  휴일이 끼면 실제 마지막 날이 last 보다 앞서므로, last 까지 나흘이 안 남았는데 다른 만기에만 새 값이 있으면 끝난 것으로 본다.
// quiet: 가장 새 날에 아직 값이 없는 만기(그날 체결이 없던 것)
export function futuresCurve(list, { cover = 0.8, back = 30, today = null } = {}) {
  const all = list || [], newDay = Math.max(...all.flatMap((x) => x.t || [])), now = today ?? newDay;
  const ended = (x) => isNum(x.last) && (x.last < now || (!!(x.t && x.t.length) && x.t[x.t.length - 1] < newDay && x.last - 4 * 86400 <= newDay));
  const src = all.filter((x) => x.t && x.t.length && !ended(x)).map((x) => ({ ...x, end: x.t[x.t.length - 1], at: new Map(x.t.map((t, i) => [t, x.c[i]])) })), has = (x, d) => isNum(x.at.get(d));
  const days = [...new Set(src.flatMap((x) => x.t))].sort((a, b) => b - a), full = (xs, d) => xs.length > 1 && has(xs[0], d) && xs.filter((x) => has(x, d)).length >= cover * xs.length;
  const day = days.slice(1).find((d) => full(src.filter((x) => x.end >= d), d)); if (day === undefined) return null;
  const on = src.filter((x) => has(x, day)), agoDay = days.find((d) => d <= day - back * 86400 && full(on, d)) ?? null, near = on[0].at.get(day), nearAgo = agoDay === null ? NaN : on[0].at.get(agoDay);
  const left = all.filter((x) => !on.some((y) => y.symbol === x.symbol)), names = (f) => left.filter(f).map((x) => x.month), got = (x) => !!(x.t && x.t.length);
  return { day, agoDay, newest: days[0], over: names(ended), lost: names((x) => !ended(x) && !got(x)), blank: names((x) => !ended(x) && got(x)), rows: on.map((x) => {
    const price = x.at.get(day), before = agoDay !== null && has(x, agoDay) ? x.at.get(agoDay) : null;
    return { symbol: x.symbol, month: x.month, price, before, vsNear: near > 0 ? price / near - 1 : null, beforeVsNear: before !== null && nearAgo > 0 ? before / nearAgo - 1 : null, quiet: x.end < days[0] };
  }) };
}
