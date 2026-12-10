// 캔들 차트 엔진(캔버스 직접 그리기, 외부 라이브러리 없음).
// 가로축은 봉 번호라서 휴장일 빈칸이 없다. 가격 창 + 거래량 창 + 보조지표 창을 세로로 쌓는다(축을 겹쳐 쓰지 않는다).
import { cssVar, rgba, fmt, isNum, h, mount, onTheme, inkOn } from './dom.js';
import { volumeProfile, heikinAshi } from '../lib/indicators.js';
import { barKind, midGap, indexOfTime, zoneOffset } from '../lib/warmup.js';

const AXIS_W = 68, AXIS_MAX = 118, TIME_H = 22, FONT = '11px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const FIBS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const HIT = 6;                 // 그린 선을 눌렀다고 보는 거리(px)
const NARROW = 560;            // 이보다 좁으면 범례를 한 줄로 접는다(휴대폰 너비)
const MAX_SPACING = 60;

// ---------------------------------------------------------------- 눈금과 자릿수(캔버스 없이 검사할 수 있게 따로 뺀 계산)

// 두 값의 차이가 컴퓨터 셈의 끝자리뿐인가. 거래가 멈춘 종목은 봉이 모두 같은 값이고 이동평균만 끝자리가 다르다. 그 폭으로 눈금을 나누면 값이 더해지지 않아 끝나지 않는다.
export const sameLevel = (lo, hi) => !(hi - lo > 1e-9 * Math.max(Math.abs(lo), Math.abs(hi)));
export function niceTicks(min, max, count = 5) {
  if (!(max > min) || max - min <= 1e-12 * Math.max(Math.abs(min), Math.abs(max))) return [min];
  const raw = (max - min) / Math.max(1, count), mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
  const step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 4 ? 2.5 : n < 7 ? 5 : 10) * mag, out = [];
  const from = Math.ceil(min / step) * step;
  for (let k = 0, v = from; v <= max + step * 1e-9 && k < 4 * Math.max(1, count) + 8; v += step, k++) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  out.step = step; return out;
}
// 그 간격의 눈금을 서로 다르게 적는 데 필요한 소수 자릿수. 0.25 처럼 끝자리가 5인 간격은 한 자리 더 필요하다(0.1 → 1, 0.25 → 2).
export function digitsFor(step) {
  if (!(step > 0)) return 0;
  for (let d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); d < 12; d++) { const k = step * 10 ** d; if (Math.abs(k - Math.round(k)) < 1e-6 * k) return d; }
  return 12;
}
// 로그 축의 눈금. 열 배가 안 되는 구간은 보통 눈금을, 넘으면 1·2·5 × 10ᵏ 을 쓴다(너무 많으면 1·3, 그래도 많으면 1 만).
export function logTicks(min, max, most = 8) {
  if (!(max > min) || !(min > 0)) return [min];
  if (max / min < 10) return niceTicks(min, max);
  let out = [];
  for (const ms of [[1, 2, 5], [1, 3], [1]]) {
    out = []; for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) for (const m of ms) { const v = e < 0 ? m / 10 ** -e : m * 10 ** e; if (v >= min && v <= max) out.push(v); }
    if (out.length <= most) break;
  }
  return out;
}
// 값이 큰 창(거래량, OBV 등)의 축 글자. 창 전체가 같은 단위(만·억·조)를 쓰고, 이웃한 눈금이 같은 글자가 되지 않게 소수 자릿수를 눈금 간격으로 정한다.
export function axisText(v, step, top, extra = 0) {
  const [per, unit] = top >= 1e12 ? [1e12, '조'] : top >= 1e8 ? [1e8, '억'] : top >= 1e5 ? [1e4, '만'] : [1, ''];
  return v === 0 ? '0' : `${fmt.num(v / per, Math.min(12, digitsFor(step / per) + extra))}${unit}`;
}
// 그 계열의 보통 크기(최근 값들의 절댓값의 중앙값). 값이 없거나 모두 0 이면 0
export function typicalSize(a, most = 400) {
  const xs = []; for (let i = a.length - 1; i >= 0 && xs.length < most; i--) if (isNum(a[i]) && a[i] !== 0) xs.push(Math.abs(a[i]));
  return xs.length ? xs.sort((x, y) => x - y)[xs.length >> 1] : 0;
}
// 지표 값을 적을 소수 자릿수. 가격 단위(price)면 값의 크기로 세 자리 숫자가 남게 하되 가격보다 적게 적지 않고, 그 밖에는 적어도 두 자리 숫자가 남게 한다.
export function seriesDigits(size, { price = false, own = null, priceDigits = 2 } = {}) {
  const need = size > 0 ? (price ? 2 : 1) - Math.floor(Math.log10(size)) : 0;
  return Math.max(own != null ? own : price ? priceDigits : 2, Math.min(12, need));
}

// ---------------------------------------------------------------- 봉이 화소보다 많을 때
// 봉 i0..i1 을 가로 화소 한 칸씩 묶는다. 묶음의 첫 봉 번호들과 끝(i1 + 1)을 준다. x0 는 i0 번 봉의 가운데 자리.
export function pixelColumns(i0, i1, x0, spacing) {
  const out = []; let px = null;
  for (let i = i0; i <= i1; i++) { const x = Math.floor(x0 + (i - i0) * spacing); if (x !== px) { out.push(i); px = x; } }
  out.push(i1 + 1); return out;
}
// a[from..to-1] 의 첫 값·마지막 값·최소·최대(숫자가 아닌 것은 건너뛴다). 하나도 없으면 null
export function spanOf(a, from, to) {
  let first = NaN, last = NaN, lo = Infinity, hi = -Infinity;
  for (let i = from; i < to; i++) { const v = a[i]; if (!isNum(v)) continue; if (lo === Infinity) first = v; last = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  return lo === Infinity ? null : { first, last, lo, hi };
}

// a[i0..i1] 의 최소·최대(숫자가 하나도 없으면 null). 넓은 범위는 64개씩 묶어 한 번만 재어 둔 값을 쓴다: 1만 봉에 계열이 스무 개면
// 끌어 옮기는 동안 세로 범위를 재는 데만 매번 20만 개를 훑게 된다. memo 는 배열마다의 묶음 값(배열 내용은 바뀌지 않는다고 본다).
const BLOCK = 64;
export function rangeOf(a, i0, i1, memo) {
  let lo = Infinity, hi = -Infinity; const scan = (from, to) => { for (let i = from; i < to; i++) { const v = a[i]; if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } } };
  i0 = Math.max(0, i0); const end = Math.min(a.length, i1 + 1);
  if (end - i0 < BLOCK * 8) scan(i0, end);
  else {
    let m = memo.get(a); if (!m) { m = []; for (let i = 0; i < a.length; i += BLOCK) { lo = Infinity; hi = -Infinity; scan(i, Math.min(a.length, i + BLOCK)); m.push(lo, hi); } memo.set(a, m); lo = Infinity; hi = -Infinity; }
    const b0 = Math.ceil(i0 / BLOCK), b1 = Math.floor(end / BLOCK); scan(i0, b0 * BLOCK); scan(b1 * BLOCK, end);
    for (let k = b0; k < b1; k++) { if (m[k * 2] < lo) lo = m[k * 2]; if (m[k * 2 + 1] > hi) hi = m[k * 2 + 1]; }
  }
  return lo === Infinity ? null : [lo, hi];
}

// ---------------------------------------------------------------- 그린 선
// 화면에 실제로 그려지는 선분들 [x0, y0, x1, y1]. 추세선은 둘째 점을 지나 끝까지 늘이고, 수평선은 끝에서 끝까지, 피보나치는 앞 점부터 오른쪽 끝까지다.
export function drawingLines(type, a, b, plotW, fibY = []) {
  if (type === 'hline') return [[0, a.y, plotW, a.y]];
  if (type === 'trend') { const dx = b.x - a.x; if (dx === 0) return [[a.x, a.y, b.x, b.y]]; const xe = dx > 0 ? plotW : 0; return [[a.x, a.y, xe, a.y + ((b.y - a.y) / dx) * (xe - a.x)]]; }
  if (type === 'fib') { const x0 = Math.min(a.x, b.x); return fibY.map((y) => [x0, y, plotW, y]); }
  return [];
}
export function segDistance(px, py, [x0, y0, x1, y1]) {
  const dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy, t = L > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
}

// ---------------------------------------------------------------- 자료를 새로 받았을 때의 화면 자리
// 마지막 봉을 보고 있었으면 새 봉을 따라가고, 지난 곳을 보고 있었으면 앞에서 빠진 봉 수만큼만 당겨 같은 봉을 계속 보여 준다.
export function followEnd(end, oldT, newT) {
  if (end >= oldT.length) return end + newT.length - oldT.length;
  let drop = 0; while (drop < oldT.length && oldT[drop] < newT[0]) drop++;
  return end - drop;
}

// ---------------------------------------------------------------- 확대·축소와 범례 자리
// 화면의 x 자리에 봉 위치 at(소수)이 놓이게 하는 오른쪽 끝 값. 확대·축소는 모두 이 셈으로 한 점을 붙잡아 둔다.
export const endFor = (at, x, plotW, spacing) => at + (plotW - x) / spacing;
// 두 손가락: 벌어진 비율만큼 간격을 바꾸고, 처음에 두 손가락 가운데에 있던 봉을 지금의 가운데로 옮긴다. from = { spacing, dist, at }
export function pinchView(from, dist, x, plotW, min, max = MAX_SPACING) {
  const spacing = Math.max(min, Math.min(max, from.spacing * (Math.max(10, dist) / Math.max(10, from.dist))));
  return { spacing, end: endFor(from.at, x, plotW, spacing) };
}
// 창 위쪽에 범례 자리로 비워 둘 높이. 범례가 길어도 창의 35%(두 줄을 쓰는 견주기 창은 절반)를 넘기지 않는다(그림이 뒤집히거나 납작해지지 않게)
export const legendPad = (base, height, paneH, most = 0.35) => Math.max(base, Math.min(height ? height + 5 : 0, paneH * most));


// ---------------------------------------------------------------- 가격선과 이름, 표시
// 'near' 인 가격선을 축에 넣어 줄 범위 [아래, 위]: 보이는 가격의 폭을 위아래로 절반씩 늘린 데까지(로그 축이면 비율로).
//  이 안의 선이 모두 들어와도 캔들이 창의 절반은 차지한다. 지금 값에서 몇 % 안인지로 정하면 하루치 1분봉에서 캔들이 실처럼 눌린다.
export function nearReach(lo, hi, log = false) {
  if (log) { const w = 0.5 * Math.max(0.01, Math.log(hi / lo)); return [lo * Math.exp(-w), hi * Math.exp(w)]; }
  const w = 0.5 * Math.max(Math.abs(hi) * 0.01, hi - lo); return [lo - w, hi + w];
}
// 가격선 이름들의 세로 자리. 가까운 것끼리는 순서를 지키며 gap 만큼 벌린다. items: [{ y 적고 싶은 자리, rank 클수록 중요 }], lo~hi 는 쓸 수 있는 범위.
//  제자리에서 most 보다 멀어지거나 자리가 모자라면 그 무리에서 덜 중요한 것부터 뺀다(null). 뺀 개수는 화면에 적는다.
export function stackNames(items, gap, lo, hi, most = 42) {
  let on = items.map((_, k) => k).sort((a, b) => items[a].y - items[b].y || a - b);
  for (;;) {
    const groups = [];   // sum: 무리의 첫째 자리로 환산한 값들의 합
    for (const k of on) {
      groups.push({ sum: items[k].y, ks: [k], top: 0 });
      for (;;) {
        const g = groups[groups.length - 1], p = groups[groups.length - 2], n = g.ks.length; g.top = Math.max(lo, Math.min(hi - (n - 1) * gap, g.sum / n));
        if (!p || p.top + p.ks.length * gap <= g.top + 1e-9) break;
        p.sum += g.sum - n * p.ks.length * gap; p.ks.push(...g.ks); groups.pop();
      }
    }
    const at = items.map(() => null); let drop = null;
    for (const g of groups) {
      g.ks.forEach((k, j) => { at[k] = g.top + j * gap; });
      if (drop == null && g.ks.some((k) => Math.abs(at[k] - items[k].y) > most || at[k] > hi + 1e-9)) drop = g.ks.reduce((a, b) => ((items[b].rank || 0) < (items[a].rank || 0) || ((items[b].rank || 0) === (items[a].rank || 0) && Math.abs(at[b] - items[b].y) > Math.abs(at[a] - items[a].y)) ? b : a));
    }
    if (drop == null) return at;
    on = on.filter((k) => k !== drop);
  }
}
// 그릴 표시 고르기. 너무 촘촘하면 가격을 덮으므로 most 개까지만 그리는데, 종류(of)마다 따로 보아 적은 종류부터 넣는다.
//  그래서 신호가 수백 개여도 몇 개뿐인 계획 날짜와 차트 모양은 남는다.
export function pickMarkers(list, most) {
  const kinds = new Map(); for (const m of list) { const k = m.of || ''; if (kinds.has(k)) kinds.get(k).push(m); else kinds.set(k, [m]); }
  let n = 0; const out = new Set(); for (const [k, a] of [...kinds].sort((x, y) => x[1].length - y[1].length)) { if (n + a.length > most) break; n += a.length; out.add(k); }
  return { show: n === list.length ? list : list.filter((m) => out.has(m.of || '')), hidden: list.length - n };
}
// 매물대에서 거래가 가장 많이 몰린 칸의 번호(volumeProfile 의 poc 는 칸 번호가 아니라 가격이다)
export const busiestBand = (vol) => vol.indexOf(Math.max(...vol));

export class FinChart {
  // wheelZoom: 'always' 는 휠이 늘 확대·축소, 'focus'(기본)는 차트를 한 번 누른 뒤나 Ctrl·⌘ 와 함께일 때만(긴 화면이 스크롤되다 멈추지 않게)
  // onView: 보이는 봉이 바뀌었을 때, onSelect: 그린 선을 고르거나 놓았을 때(고른 선 또는 null)
  // onNotes({ outside, hints, folded }): 축 밖으로 나간 'near' 가격선, 감춘 표시 같은 알림이 바뀌었을 때. folded 면 범례가 접혀 알림이 차트 안에 보이지 않는다
  constructor(el, { onHover = null, onDrawings = null, onView = null, onSelect = null, onNotes = null, wheelZoom = 'focus' } = {}) {
    this.el = el; el.classList.add('fc'); el.tabIndex = 0; el.setAttribute('role', 'group');
    this.canvas = h('canvas', { class: 'fc-main', 'aria-hidden': 'true' });
    this.over = h('canvas', { class: 'fc-over', 'aria-hidden': 'true' });
    this.legends = h('div', { class: 'fc-legends' });
    this.more = h('button', { class: 'btn xs fc-more', type: 'button', hidden: true, onclick: () => { this.legendOpen = !this.legendOpen; this.updateLegends(); } });
    this.live = h('div', { class: 'fc-live', 'aria-live': 'polite' });   // 방향키로 옮긴 봉의 값을 화면 읽기 프로그램에 들려준다
    el.append(this.canvas, this.over, this.legends, this.more, this.live);
    this.bars = null; this.view = null; this.n = 0;
    // label: 화면 읽기 프로그램에 들려줄 이름(종목·간격·기간). zones: 두 가격 사이를 옅게 칠하는 띠 { from, to, i0, color }
    // replay: 되감기 중이면 true(마지막 봉보다 뒤에 찍힌 그림을 감춘다). panes 의 onRange(i0, i1): 그리기 직전에 보이는 봉을 알려 준다. panes 의 wrap: 좁은 화면에서 범례를 두 줄까지 쓴다
    // priceLines 의 scale: true 는 늘 축에 넣고, 'near' 는 보이는 값에 가까울 때만 넣는다(nearReach). rank: 이름을 적을 자리가 모자랄 때 남길 순서. markers 의 of: 종류(pickMarkers)
    this.cfg = { type: 'candle', log: false, overlays: [], panes: [], markers: [], priceLines: [], zones: [], volume: true, profile: false, future: 0, currency: '', adjusted: null, label: '', replay: false, emptyText: '표시할 자료가 없습니다' };
    this.legendOpen = false; this.legendH = new Map(); this.legendDirty = true; this.touches = new Map(); this.pinch = null; this.setLabel();
    this.spacing = 8; this.end = 0; this.hover = null; this.tool = null; this.draft = null; this.drawings = []; this.pan = null;
    this.axisW = AXIS_W; this.past = null; this.undoStack = []; this.picked = null; this.drag = null; this.fitted = null; this.markAt = new Map(); this.sizes = new WeakMap(); this.ranges = new WeakMap(); this.hues = new Map(); this.shifts = new Map(); this.outside = []; this.unnamed = 0;
    this.onNotes = onNotes; this.onHover = onHover; this.onDrawings = onDrawings; this.onView = onView; this.onSelect = onSelect; this.wheelZoom = wheelZoom;
    this.ro = new ResizeObserver(() => { this.resize(); }); this.ro.observe(el);
    this.offTheme = onTheme(() => this.draw());
    const o = this.over;
    o.addEventListener('pointerdown', (e) => { if (document.activeElement !== el) el.focus({ preventScroll: true }); this.down(e); }); o.addEventListener('pointermove', (e) => this.move(e));
    o.addEventListener('pointerup', (e) => this.up(e)); o.addEventListener('pointercancel', (e) => this.cancel(e));
    // 손가락을 떼면 pointerleave 도 함께 온다. 그때 값을 지우면 눌러 본 봉의 값이 번쩍하고 사라지므로 마우스일 때만 지운다.
    // 방향키로 고른 봉(pin)은 마우스가 차트를 벗어나도 남긴다. 마우스를 차트 위에서 움직이거나, 초점이 떠나거나, Esc 를 누르면 풀린다.
    o.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') return; if (!(this.hover && this.hover.pin)) this.hover = null; this.pan = null; this.endDrag(); this.showCursor(); });
    el.addEventListener('blur', () => { if (this.hover && this.hover.pin) { this.hover = null; this.showCursor(); } });
    o.addEventListener('wheel', (e) => this.wheel(e), { passive: false }); o.addEventListener('dblclick', () => this.fit());
    el.addEventListener('keydown', (e) => this.key(e));
    this.resize();
  }

  destroy() { this.ro.disconnect(); this.offTheme(); cancelAnimationFrame(this.raf); mount(this.el); this.el.classList.remove('fc'); }

  setData(bars, { keepView = false } = {}) {
    const oldT = this.bars && this.n ? this.bars.t : null, kept = this.isFitted(), all = kept && this.fitted.all;
    const pinned = this.hover && this.hover.pin && oldT ? oldT[this.hover.i] : null;
    this.bars = bars; this.n = bars ? bars.c.length : 0; this.legendDirty = true;
    if (pinned != null) { const i = this.n ? bars.t.indexOf(pinned) : -1; this.hover = i < 0 ? null : { i, pin: true }; }   // 봉이 앞에서 빠져도 같은 봉을 가리키게
    this.off = (bars && bars.gmtoffset) || 0; this.shifts.clear();
    this.intraday = this.n > 2 && bars.t[1] - bars.t[0] < 20 * 3600;
    this.kind = this.n ? barKind(bars) : 'day'; this.gap = this.n ? midGap(bars.t) : 0;
    this.cal = this.n ? this.calendar() : null; this.local = this.n ? this.localTimes() : [];
    this.prepare();
    if (!keepView || !oldT || !this.n) { this.axisW = AXIS_W; this.plotW = this.W ? Math.max(50, this.W - AXIS_W) : this.plotW; this.fit(); if (!this.n) this.draw(); return; }
    if (all) { this.showAll(); return; }
    const end = this.clampEnd(followEnd(this.end, oldT, bars.t));
    if (this.pan) this.pan.end += end - this.end;
    if (kept) this.fitted.end = end;
    this.end = end; this.draw();
  }
  // 화면 자료보다 앞선 봉들({ t, f }). 그린 선의 점이 화면 밖에 있을 때 정확한 봉 수를 세는 데만 쓴다.
  setPast(past) { this.past = past && past.t && past.t.length ? past : null; this.local = this.n ? this.localTimes() : []; this.draw(); }
  localTimes() { const t = this.past ? this.past.t.concat(this.bars.t) : this.bars.t; return t.map((x) => x + this.off); }
  // 봉마다의 현지 날짜 조각. 축 눈금을 그릴 때마다 Date 를 수만 개 만들지 않게 자료가 바뀔 때 한 번만 낸다.
  calendar() {
    const { t } = this.bars, n = this.n, day = new Int32Array(n), min = new Int32Array(n), ym = new Int32Array(n), date = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const x = t[i] + this.off; day[i] = Math.floor(x / 86400); min[i] = Math.floor((x - day[i] * 86400) / 60);
      if (i && day[i] === day[i - 1]) { ym[i] = ym[i - 1]; date[i] = date[i - 1]; } else { const d = new Date(x * 1000); ym[i] = d.getUTCFullYear() * 12 + d.getUTCMonth(); date[i] = d.getUTCDate(); }
    }
    return { day, min, ym, date };
  }

  setConfig(part) {
    const ahead = this.cfg.future; Object.assign(this.cfg, part); this.legendDirty = true; if ('label' in part) this.setLabel();
    if (part.markers) { this.markAt = new Map(); for (const m of part.markers) if (m.title) { const a = this.markAt.get(m.i); if (a) a.push(m.title); else this.markAt.set(m.i, [m.title]); } }
    this.prepare(); if (this.cfg.future !== ahead && this.isFitted()) this.refit(); else this.draw();   // 앞날 쪽 구름이 생기면 보이게 자리를 낸다
  }
  setLabel() { this.el.setAttribute('aria-label', `${this.cfg.label ? `${this.cfg.label} ` : ''}가격 차트. 왼쪽·오른쪽 방향키로 봉의 값을 읽고, Shift와 함께 누르면 화면을 옮깁니다. +와 -는 확대와 축소입니다.`); }
  total() { return this.n + (this.cfg.future || 0); }

  prepare() {
    const b = this.bars; if (!b) return;
    this.view = this.cfg.type === 'heikin' ? heikinAshi(b.o, b.h, b.l, b.c) : { o: b.o, h: b.h, l: b.l, c: b.c };
  }

  resize() {
    const w = this.el.clientWidth, hh = this.el.clientHeight, dpr = window.devicePixelRatio || 1;
    if (!w || !hh) return;
    for (const cv of [this.canvas, this.over]) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); cv.style.width = `${w}px`; cv.style.height = `${hh}px`; cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); }
    const kept = this.isFitted(); this.legendDirty = true; this.el.classList.toggle('narrow', w < NARROW);
    this.W = w; this.H = hh; this.plotW = Math.max(50, w - this.axisW); if (kept) this.refit(); else if (!this.fitted && this.n) this.fit(this.want); else this.draw();
  }

  // 모든 봉이 들어가는 간격까지 좁힐 수 있다. 봉이 화소보다 많으면 화소 한 칸에 여러 봉을 묶어 그린다.
  minSpacing() { return Math.min(0.6, (this.plotW - 8) / Math.max(1, this.total())); }
  fit(count = null) {
    this.want = count; if (!this.n || !this.plotW) return;   // 아직 크기가 없으면(숨은 칸) 크기가 정해질 때 맞춘다
    const show = Math.max(10, Math.min(this.n, count || (this.intraday ? 160 : 200)));
    const ahead = Math.min(this.cfg.future || 0, Math.max(26, Math.round(show * 0.25)));   // 앞날 칸이 아주 길어도 봉이 화면의 대부분을 차지하게
    let sp = this.plotW / (show + 3 + ahead), pad = 3 + ahead;
    if (sp < 1) { sp = Math.max(this.minSpacing(), (this.plotW - 8) / (show + ahead)); pad = ahead + 8 / sp; }   // 봉 세 개의 여백은 이때 1px 도 안 되므로 화소로 준다
    this.spacing = Math.min(40, sp); this.end = this.n + pad; this.fitted = { count: show, end: this.end, spacing: this.spacing }; this.draw();
  }
  // 맞춤(최근 구간·전체)을 한 뒤로 손대지 않았는가. 그렇다면 창 크기가 바뀌거나 새 봉이 와도 다시 맞춘다
  isFitted() { const f = this.fitted; return !!f && f.end === this.end && f.spacing === this.spacing; }
  refit() { const f = this.fitted; this.fit(f.all ? this.n : f.count); this.fitted.all = f.all; }
  showAll() { this.fit(this.n); if (this.fitted) this.fitted.all = true; }
  // 마지막 봉을 화면 너비의 share 자리에 놓는다(되감기를 시작할 때)
  putLast(share) { if (!this.plotW || !this.n) return; this.end = this.clampEnd(this.n + (1 - share) * (this.plotW / this.spacing)); this.draw(); }
  center(i) { if (!this.plotW) return; this.end = Math.min(this.total() + 3, i + this.plotW / this.spacing / 2); this.draw(); }

  xLeft(i) { return this.plotW - (this.end - i) * this.spacing; }
  xc(i) { return this.xLeft(i) + this.spacing / 2; }
  indexAt(x) { return Math.floor(this.end - (this.plotW - x) / this.spacing); }
  range() { const i0 = Math.max(0, this.indexAt(0)), i1 = Math.min(this.total() - 1, Math.ceil(this.end) - 1); return [i0, Math.max(i0, i1)]; }
  visibleRange() { const [a, b] = this.range(); return [a, Math.min(b, this.n - 1)]; }

  panes() {
    const list = [{ id: 'main', weight: 3.4, series: this.cfg.overlays, main: true }];
    if (this.cfg.volume && this.bars && this.bars.v.some((x) => x > 0)) list.push({ id: 'volume', title: '거래량', weight: 0.8, volume: true, series: [] });
    for (const p of this.cfg.panes) list.push({ weight: p.height || 1, ...p });
    const totalW = list.reduce((s, p) => s + p.weight, 0), avail = this.H - TIME_H; let y = 0;
    for (const p of list) { p.top = y; p.h = Math.round((avail * p.weight) / totalW); y += p.h; }
    return list;
  }

  scalePane(p, i0, i1) {
    let lo = Infinity, hi = -Infinity, see = (v) => { if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }; const n1 = Math.min(i1, this.n - 1);
    const span = (a, to) => { const r = rangeOf(a, i0, to, this.ranges); if (r) { see(r[0]); see(r[1]); } };
    if (p.main) { const v = this.view; if (this.cfg.type === 'line' || this.cfg.type === 'area') span(v.c, n1); else { span(v.h, n1); span(v.l, n1); } }
    const near = p.main && hi >= lo ? nearReach(lo, hi, this.cfg.log && lo > 0) : null;
    if (p.volume) { lo = 0; span(this.bars.v, n1); }
    // 로그 축은 가격만 보고 정한다. 볼린저 하단처럼 0 아래로 내려가는 선이 하나 있다고 보통 축으로 돌아가지 않는다.
    // 겹친 선은 가격 범위의 절반까지만 축을 넓히고, 그 밖과 0 이하는 축 아래로 흘려보낸다(그러지 않으면 캔들이 한쪽으로 눌린다).
    const log = !!(p.main && this.cfg.log && lo > 0 && isNum(lo)), floor = log ? lo * Math.exp(-0.5 * Math.max(0.1, Math.log(hi / lo))) : 0;
    if (p.main) this.logOff = this.cfg.log && isNum(lo) && !log;
    const raw = see; if (log) { const ceil = hi * Math.exp(0.5 * Math.max(0.1, Math.log(hi / lo))); see = (v) => { if (isNum(v)) raw(Math.max(floor, Math.min(ceil, v))); }; }
    for (const s of p.series || []) {
      if (s.scale === false) continue;
      const arrs = s.type === 'band' ? [s.upper, s.lower] : s.type === 'cloud' ? [s.a, s.b] : [s.data];
      for (const a of arrs) if (a) span(a, i1);
      if (s.type === 'hist' || s.type === 'bars') see(0);
    }
    if (p.main) for (const pl of this.cfg.priceLines) if (pl.scale === 'near' ? near && pl.price >= near[0] && pl.price <= near[1] : pl.scale) (pl.price > 0 ? raw : see)(pl.price);
    for (const ln of p.lines || []) see(ln.value);
    if (p.range) { [lo, hi] = p.range; }
    if (sameLevel(lo, hi)) { if (!isNum(lo)) { lo = 0; hi = 1; } else { hi = lo + Math.abs(lo) * 0.01 + 1e-9; lo -= Math.abs(lo) * 0.01 + 1e-9; } }
    const f = log ? (v) => Math.log(Math.max(v, floor * 1e-3)) : (v) => v, g = log ? Math.exp : (v) => v;
    let a = f(lo), b2 = f(hi); const padT = p.volume ? 0.12 : p.range ? 0 : 0.08, padB = p.volume ? 0 : p.range ? 0 : 0.08, tall = b2 - a; a -= tall * padB; b2 += tall * padT;
    const top = p.top + legendPad(p.main ? 22 : 16, this.legendH.get(p.id), p.h, p.wrap ? 0.5 : 0.35), bot = p.top + p.h - 4;
    p.min = g(a); p.max = g(b2); p.log = log;
    p.y = (v) => bot - ((f(v) - a) / (b2 - a)) * (bot - top);
    p.inv = (y) => g(a + ((bot - y) / (bot - top)) * (b2 - a));
    // 눈금과 자릿수
    const tk = log ? logTicks(p.min, p.max) : niceTicks(p.min, p.max, Math.max(2, Math.round(p.h / 56)));
    p.ticks = tk; p.step = tk.step || tk[0] || 1; p.peak = Math.max(Math.abs(p.min), Math.abs(p.max));
    p.digits = p.main ? Math.max(fmt.priceDigits(this.bars.c[this.n - 1], this.cfg.currency), tk.step ? digitsFor(tk.step) : 0) : digitsFor(p.step);
    return p;
  }

  draw() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }

  render() {
    const ctx = this.canvas.getContext('2d'), W = this.W, H = this.H; if (!W) return;
    this.hues.clear();
    const C = { bg: cssVar('--surface'), grid: cssVar('--grid'), axis: cssVar('--axis'), text: cssVar('--text'), text2: cssVar('--text-2'), up: cssVar('--up'), down: cssVar('--down') };
    this.C = C; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H); ctx.font = FONT; ctx.textBaseline = 'middle';
    if (!this.n) { ctx.fillStyle = C.text2; ctx.textAlign = 'center'; ctx.fillText(this.cfg.emptyText, W / 2, H / 2); this.layout = null; this.updateLegends(); this.drawOver(); return; }
    const [i0, i1] = this.range(), b = this.bars, sp = this.spacing, n1 = Math.min(i1, this.n - 1), lastC = b.c[this.n - 1]; this.edge = n1;
    for (const p of this.cfg.panes) if (p.onRange) p.onRange(i0, n1);
    const panes = this.panes().map((p) => this.scalePane(p, i0, i1)); this.layout = panes;
    // 축 글자가 길면(작은 코인, 원화 코인) 축을 넓힌다. 오르내리며 떨리지 않게 이 자료를 보는 동안은 넓히기만 한다.
    const need = Math.min(AXIS_MAX, Math.ceil(Math.max(...panes.flatMap((p) => p.ticks.map((t) => ctx.measureText(this.fmtY(p, t)).width)), ...[lastC, ...this.cfg.priceLines.map((x) => x.price)].map((x) => ctx.measureText(this.fmtY(panes[0], x)).width))) + 8);
    if (need > this.axisW) { this.axisW = need; const kept = this.isFitted(); this.plotW = Math.max(50, W - need); if (kept) { this.refit(); cancelAnimationFrame(this.raf); this.raf = 0; } this.render(); return; }
    if (this.legendDirty) { this.legendDirty = false; if (this.measureLegends()) { this.render(); return; } }
    const pw = this.plotW; this.cols = sp < 1 ? pixelColumns(i0, i1, this.xc(i0), sp) : null;
    if (this.onView) { const key = `${i0},${n1},${this.n}`; if (key !== this.viewKey) { this.viewKey = key; this.onView(i0, n1); } }
    // 세로 눈금(시간)
    const ticks = this.timeTicks(i0, n1); ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath();
    for (const t of ticks) { const x = Math.round(this.xc(t.i)) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, H - TIME_H); } ctx.stroke();
    ctx.fillStyle = C.text2; ctx.textAlign = 'center';
    for (const t of ticks) ctx.fillText(t.label, Math.min(pw - 14, Math.max(14, this.xc(t.i))), H - TIME_H / 2);
    for (const p of panes) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, p.top, pw, p.h); ctx.clip();
      // 가로 눈금
      const tk = p.ticks;
      ctx.strokeStyle = C.grid; ctx.beginPath(); for (const t of tk) { const y = Math.round(p.y(t)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(pw, y); } ctx.stroke();
      for (const ln of p.lines || []) { const y = Math.round(p.y(ln.value)) + 0.5; ctx.strokeStyle = this.hue(ln.color) || C.axis; ctx.setLineDash(ln.dash === false ? [] : [4, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]); }
      if (p.main && this.cfg.profile) this.drawProfile(ctx, p, i0, n1, C);
      // 띠는 두 끝 가운데 하나라도 보일 때만 칠한다(둘 다 밖이면 까닭 모를 바탕색이 된다)
      if (p.main) for (const z of this.cfg.zones) { const x = Math.max(0, this.xLeft(z.i0 || 0)), ya = p.y(z.from), yb = p.y(z.to); if (x < pw && [z.from, z.to].some((v) => v >= p.min && v <= p.max)) { ctx.fillStyle = rgba(this.hue(z.color), 0.1); ctx.fillRect(x, Math.min(ya, yb), pw - x, Math.abs(yb - ya)); } }
      for (const s of p.series || []) if (s.type === 'band' || s.type === 'cloud') this.drawSeries(ctx, p, s, i0, i1, C);
      if (p.main) this.drawPrice(ctx, p, i0, n1, C);
      if (p.volume) {
        const bw = Math.max(1, Math.floor(sp * 0.72)), y0 = p.y(0), up = rgba(C.up, 0.55), dn = rgba(C.down, 0.55);
        this.eachSlot(i0, n1, (i, to, x) => { const s = to - i > 1 ? spanOf(b.v, i, to) : null, vol = s ? s.hi : b.v[i]; if (!isNum(vol)) return; const y = p.y(vol); ctx.fillStyle = b.c[to - 1] >= b.o[i] ? up : dn; ctx.fillRect(Math.round(x - bw / 2), y, bw, Math.max(0, y0 - y)); });
      }
      for (const s of p.series || []) if (s.type !== 'band' && s.type !== 'cloud') this.drawSeries(ctx, p, s, i0, i1, C);
      if (p.main) { this.drawMarkers(ctx, p, i0, n1, C); this.drawDrawings(ctx, p, C, this.drawings); }
      ctx.restore();
      // 오른쪽 축
      ctx.fillStyle = C.text2; ctx.textAlign = 'left';
      for (const t of tk) { const y = p.y(t); if (y > p.top + 8 && y < p.top + p.h - 4) ctx.fillText(this.fmtY(p, t), pw + 6, y); }
      ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(0, Math.round(p.top + p.h) + 0.5); ctx.lineTo(W, Math.round(p.top + p.h) + 0.5); ctx.stroke();
    }
    ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(pw + 0.5, 0); ctx.lineTo(pw + 0.5, H - TIME_H); ctx.stroke();
    // 가격선과 마지막 가격 꼬리표
    const main = panes[0], tags = [], tagAt = (price, bg, label, keep = false) => {
      const y = main.y(price); if (!(y >= main.top && y <= main.top + main.h)) return;
      tags.push({ y, at: y, bg, label, keep });
    };
    const named = [], roof = main.top + legendPad(22, this.legendH.get('main'), main.h);
    for (const pl of this.cfg.priceLines) {
      const y = Math.round(main.y(pl.price)) + 0.5; if (!(y >= main.top && y <= main.top + main.h)) continue;
      const c = this.hue(pl.color || '--s4'); ctx.strokeStyle = c; ctx.setLineDash(pl.dash === false ? [] : [6, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(pw, y); ctx.stroke(); ctx.setLineDash([]);
      if (pl.label) named.push({ line: y, y: y - 17 < roof ? y + 9 : y - 9, rank: pl.rank, label: pl.label, c });   // 이름은 선 위에 적되, 범례와 겹치는 맨 위쪽에서는 선 아래에 적는다
      tagAt(pl.price, c, this.fmtY(main, pl.price));
    }
    // 선들이 붙어 있으면 이름을 벌려 적고 선과 잇는다. 이름을 빼면 어느 것이 손절선인지 색으로만 가려야 한다.
    const at = stackNames(named, 15, roof + 8, main.top + main.h - 9); this.unnamed = at.filter((y) => y == null).length; ctx.textAlign = 'left';
    named.forEach((q, k) => {
      const y = at[k]; if (y == null) return; const moved = Math.abs(y - q.y) > 2, x = moved ? 18 : 6, tw = ctx.measureText(q.label).width;
      if (moved) { ctx.strokeStyle = q.c; ctx.beginPath(); ctx.moveTo(5, q.line); ctx.lineTo(x, y); ctx.stroke(); }
      ctx.fillStyle = rgba(C.bg, 0.85); ctx.fillRect(x, y - 7, tw + 12, 14); ctx.fillStyle = q.c; ctx.fillRect(x, y - 7, 3, 14); ctx.fillStyle = C.text; ctx.fillText(q.label, x + 7, y);
    });
    this.outside = this.cfg.priceLines.filter((x) => x.scale === 'near' && !(x.price >= main.min && x.price <= main.max)).map((x) => `${x.label} ${fmt.price(x.price, this.cfg.currency)}`);
    const lastUp = lastC >= (this.n > 1 ? b.c[this.n - 2] : b.o[this.n - 1]), ly = Math.round(main.y(lastC)) + 0.5;
    if (ly > main.top && ly < main.top + main.h) { ctx.strokeStyle = lastUp ? C.up : C.down; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(pw, ly); ctx.stroke(); ctx.setLineDash([]); }
    tagAt(lastC, lastUp ? C.up : C.down, this.fmtY(main, lastC), true);
    // 꼬리표끼리 겹치면 위아래로 밀어 그린다. 현재가 꼬리표는 제자리에 둔다.
    tags.sort((a, z) => a.y - z.y);
    const GAP = 19, k = Math.max(0, tags.findIndex((t) => t.keep));
    for (let i = k + 1; i < tags.length; i++) tags[i].at = Math.max(tags[i].at, tags[i - 1].at + GAP);
    for (let i = k - 1; i >= 0; i--) tags[i].at = Math.min(tags[i].at, tags[i + 1].at - GAP);
    for (const t of [...tags.filter((x) => !x.keep), ...tags.filter((x) => x.keep)]) {
      if (t.at < main.top - GAP || t.at > main.top + main.h + GAP) continue;
      if (Math.abs(t.at - t.y) > 1) { ctx.strokeStyle = t.bg; ctx.beginPath(); ctx.moveTo(pw - 5, t.y); ctx.lineTo(pw + 1, t.at); ctx.stroke(); }
      ctx.fillStyle = t.bg; ctx.fillRect(pw + 1, t.at - 9, this.axisW - 1, 18); ctx.fillStyle = inkOn(t.bg); ctx.textAlign = 'left'; ctx.fillText(t.label, pw + 6, t.at);
    }
    this.updateLegends(); this.drawOver();
  }

  // 이름 붙은 색('--s1')을 지금 테마의 값으로. 한 번 그리는 동안은 기억해 둔다(표시가 수천 개면 물어보는 값만으로도 느려진다)
  hue(name) { if (!name || !name.startsWith('--')) return name; let v = this.hues.get(name); if (v == null) { v = cssVar(name); this.hues.set(name, v); } return v; }
  // 축·꼬리표·십자선의 글자. 가격은 줄이지 않고 다 적고(11만 원을 '11.2만'으로 적으면 이웃한 눈금이 같아진다), 큰 수를 줄여 적는 것은 다른 창에서만 한다
  fmtY(p, v, extra = 0) {
    if (p.fmt) return p.fmt(v);
    if (p.main) return fmt.num(v, p.log ? Math.max(p.digits, fmt.priceDigits(v, this.cfg.currency)) : p.digits);
    return axisText(v, p.step, p.peak, extra);
  }
  // 계열 값을 적을 소수 자릿수와 글자(범례와 '표로 보기'가 같이 쓴다). 가격 창에 겹친 선은 가격과 같은 자릿수
  digitsOf(s, main) {
    const pd = fmt.priceDigits(this.n ? this.bars.c[this.n - 1] : 1, this.cfg.currency); if (main) return pd;
    if (!this.sizes.has(s.data)) this.sizes.set(s.data, typicalSize(s.data));
    return seriesDigits(this.sizes.get(s.data), { price: s.unit === 'price', own: s.digits, priceDigits: pd });
  }
  seriesText(s, i, main, full = false) {
    const v = (s.full || s.data || [])[i]; if (!isNum(v)) return '';
    return s.fmt ? s.fmt(v) : !main && s.unit !== 'price' && Math.abs(v) >= 1e5 ? (full ? fmt.int(v) : fmt.compact(v)) : fmt.num(v, main ? Math.max(this.digitsOf(s, true), fmt.priceDigits(v, this.cfg.currency)) : this.digitsOf(s, false));
  }

  timeTicks(i0, i1) {
    const { day, min, ym, date } = this.cal, cand = [], year = this.kind === 'day' ? 252 : this.kind === 'week' ? 52 : this.kind === 'month' ? 12 : 0, least = !year || year * this.spacing >= 1600 ? 0 : year * this.spacing >= 136 ? 4 : 5, pad = (x) => String(x).padStart(2, '0');
    // least: 한 해·한 달이 좁아 낮은 순위의 글자(달, 주)가 들어갈 틈이 없으면 후보에서 뺀다(전체를 볼 때 후보 수천 개를 줄 세우지 않게).
    // 분봉을 크게 확대하면 시(時)가 바뀌는 자리가 드물어 축이 빈다. 글자가 68px 넘게 벌어지는 가장 촘촘한 분 간격을 골라 채운다.
    const barMin = this.intraday ? Math.max(1, this.gap / 60) : 0, every = barMin ? [1, 2, 3, 5, 10, 15, 30].find((m) => m >= barMin && (m / barMin) * this.spacing >= 68) : 0;
    for (let i = Math.max(1, i0); i <= i1; i++) {
      let rank = 0, label = '';
      if (ym[i] !== ym[i - 1]) { const y = Math.floor(ym[i] / 12), yearly = y !== Math.floor(ym[i - 1] / 12); rank = yearly ? 5 : 4; label = yearly ? `${y}` : `${(ym[i] % 12) + 1}월`; }
      else if (this.intraday && day[i] !== day[i - 1]) { rank = 3; label = `${(ym[i] % 12) + 1}/${date[i]}`; }
      else if (this.intraday) {
        const a = Math.floor(min[i - 1] / 60), b = Math.floor(min[i] / 60);
        if (a !== b) rank = b % 3 === 0 ? 2 : 1; else if (!every || Math.floor(min[i - 1] / every) === Math.floor(min[i] / every)) continue;
        label = `${pad(b)}:${pad(min[i] % 60)}`;
      } else if (Math.floor((day[i] + 3) / 7) !== Math.floor((day[i - 1] + 3) / 7) && this.kind === 'day') { rank = 1; label = `${date[i]}일`; }
      if (label && rank >= least) cand.push({ i, rank, label });
    }
    cand.sort((x, y) => y.rank - x.rank || x.i - y.i); const out = [];
    for (const c of cand) { const x = this.xc(c.i); if (x < 20 || x > this.plotW - 20) continue; if (out.every((o) => Math.abs(this.xc(o.i) - x) >= 68)) out.push(c); }
    return out;
  }

  // 그릴 칸마다 fn(첫 봉, 끝 봉 + 1, 가운데 x). 봉이 화소보다 많으면 화소 한 칸에 든 봉들이 한 칸이다.
  eachSlot(i0, i1, fn) {
    if (!this.cols) { for (let i = i0; i <= i1; i++) fn(i, i + 1, this.xc(i)); return; }
    const cs = this.cols; for (let k = 0; k + 1 < cs.length && cs[k] <= i1; k++) fn(cs[k], Math.min(cs[k + 1], i1 + 1), Math.floor(this.xc(cs[k])) + 0.5);
  }

  drawPrice(ctx, p, i0, i1, C) {
    const v = this.view, sp = this.spacing, type = this.cfg.type;
    if (type === 'line' || type === 'area') {
      const s1 = this.hue('--s1');
      ctx.beginPath(); this.tracePath(ctx, p, v.c, i0, i1);
      ctx.strokeStyle = s1; ctx.lineWidth = 2; ctx.stroke(); ctx.lineWidth = 1;
      if (type === 'area') { ctx.lineTo(this.xc(i1), p.top + p.h); ctx.lineTo(this.xc(i0), p.top + p.h); ctx.closePath(); ctx.fillStyle = rgba(s1, 0.12); ctx.fill(); }
      return;
    }
    if (this.cols) {   // 화소 한 칸에 든 봉들의 최고가~최저가를 한 줄로, 색은 첫 시가와 마지막 종가로
      this.eachSlot(i0, i1, (i, to, x) => { const H = spanOf(v.h, i, to), L = spanOf(v.l, i, to); if (!H || !L) return; const yh = p.y(H.hi), yl = p.y(L.lo); ctx.fillStyle = v.c[to - 1] >= v.o[i] ? C.up : C.down; ctx.fillRect(x - 0.5, yh, 1, Math.max(1, yl - yh)); });
      return;
    }
    const bw = Math.max(1, Math.floor(sp * 0.72));
    for (let i = i0; i <= i1; i++) {
      const o = v.o[i], c = v.c[i], x = Math.round(this.xc(i)), yh = p.y(v.h[i]), yl = p.y(v.l[i]);
      ctx.fillStyle = c >= o ? C.up : C.down;
      ctx.fillRect(x, yh, 1, Math.max(1, yl - yh)); if (sp < 2.5) continue;
      if (type === 'ohlc') { const k = Math.max(1, Math.floor(bw / 2)); ctx.fillRect(x - k, Math.round(p.y(o)), k, 1); ctx.fillRect(x, Math.round(p.y(c)), k + 1, 1); continue; }
      const yo = p.y(o), yc = p.y(c); ctx.fillRect(Math.round(x - bw / 2) + (bw > 1 ? 0.5 : 0), Math.min(yo, yc), bw, Math.max(1, Math.abs(yc - yo)));
    }
  }

  // 값을 이은 길. 묶어 그릴 때는 칸마다 첫 값·최소·최대·마지막 값을 지나 뾰족한 곳이 사라지지 않게 한다.
  tracePath(ctx, p, a, i0, i1) {
    let pen = false; const go = (x, v) => { const y = p.y(v); if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; } };
    this.eachSlot(i0, i1, (i, to, x) => {
      if (to - i === 1) { if (isNum(a[i])) go(x, a[i]); else pen = false; return; }
      const s = spanOf(a, i, to); if (!s) { pen = false; return; }
      if (Math.abs(p.y(s.lo) - p.y(s.hi)) < 1) { go(x, s.last); return; }   // 한 화소도 안 되는 움직임은 점 하나로(완만한 이동평균은 길이 4분의 1로 준다)
      go(x, s.first); if (s.hi > s.lo) { go(x, s.lo); go(x, s.hi); go(x, s.last); }
    });
  }

  drawSeries(ctx, p, s, i0, i1, C) {
    const sp = this.spacing, clr = this.hue(s.color || '--s2'), lim = (a) => Math.min(i1, a.length - 1), from = this.cols ? i0 : Math.max(0, i0 - 1);
    if (s.type === 'line') {
      ctx.strokeStyle = clr; ctx.lineWidth = s.width || 2; ctx.setLineDash(s.dash || []); ctx.lineJoin = 'round'; ctx.beginPath();
      this.tracePath(ctx, p, s.data, from, lim(s.data)); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
    } else if (s.type === 'band' || s.type === 'cloud') {
      // 색이 같은 이웃 칸을 한 덩어리로 칠한다
      const A = s.type === 'band' ? s.upper : s.a, B = s.type === 'band' ? s.lower : s.b, up = rgba(s.type === 'cloud' ? this.hue(s.colorUp || '--s3') : clr, s.alpha || 0.12), dn = s.type === 'cloud' ? rgba(this.hue(s.colorDown || '--s5'), s.alpha || 0.12) : up;
      let run = [], tone = null;
      const flush = () => { if (run.length > 1) { ctx.fillStyle = tone; ctx.beginPath(); run.forEach(([x, a], k) => { if (k) ctx.lineTo(x, a); else ctx.moveTo(x, a); }); for (let k = run.length - 1; k >= 0; k--) ctx.lineTo(run[k][0], run[k][2]); ctx.closePath(); ctx.fill(); } run = []; };
      this.eachSlot(from, Math.min(lim(A), lim(B)), (i, to, x) => {
        const j = to - 1; if (!isNum(A[j]) || !isNum(B[j])) { flush(); return; }
        const t = A[j] >= B[j] ? up : dn, pt = [x, p.y(A[j]), p.y(B[j])];
        if (run.length && t !== tone) { run.push(pt); flush(); }
        tone = t; run.push(pt);
      });
      flush();
    } else if (s.type === 'hist' || s.type === 'bars') {
      const bw = Math.max(1, Math.floor(sp * 0.72)), y0 = p.y(0), pos = rgba(this.hue(s.colorPos || s.color || '--up'), s.alpha || 0.8), neg = rgba(this.hue(s.colorNeg || s.color || '--down'), s.alpha || 0.8);
      const bar = (x, v) => { const y = p.y(v); ctx.fillStyle = v >= 0 ? pos : neg; ctx.fillRect(Math.round(x - bw / 2), Math.min(y, y0), bw, Math.max(1, Math.abs(y0 - y))); };
      this.eachSlot(i0, lim(s.data), (i, to, x) => { const e = spanOf(s.data, i, to); if (!e) return; if (e.hi >= 0) bar(x, e.hi); if (e.lo < 0) bar(x, e.lo); });
    } else if (s.type === 'dots') {
      ctx.fillStyle = clr; const r = Math.max(1.2, Math.min(2.5, sp * 0.22)); ctx.beginPath();
      this.eachSlot(i0, lim(s.data), (i, to, x) => { const e = spanOf(s.data, i, to); if (!e) return; const y = p.y(e.last); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 7); });
      ctx.fill();
    }
  }

  drawProfile(ctx, p, i0, i1, C) {
    const b = this.bars, vp = volumeProfile(b.h, b.l, b.c, b.v, i0, i1, 32); if (!vp || !vp.vol) return;
    const most = busiestBand(vp.vol), mx = vp.vol[most], w = this.plotW * 0.22; if (!(mx > 0)) return;
    vp.vol.forEach((vol, k) => { const y1 = p.y(vp.lo + vp.step * k), y0 = p.y(vp.lo + vp.step * (k + 1)), len = (vol / mx) * w; ctx.fillStyle = rgba(this.hue(k === most ? '--s4' : '--s7'), k === most ? 0.45 : 0.2); ctx.fillRect(this.plotW - len, y0 + 1, len, Math.max(1, y1 - y0 - 1)); });
    ctx.fillStyle = C.text; ctx.textAlign = 'right'; ctx.fillText(`거래 최다 ${this.fmtY(p, vp.poc)}`, this.plotW - 4, p.y(vp.poc));
  }

  drawMarkers(ctx, p, i0, i1, C) {
    const v = this.view, sp = this.spacing, sz = Math.max(4, Math.min(8, sp * 0.6)), stack = new Map();
    // 표시가 화소보다 촘촘하면 가격을 덮어 버린다. 많은 종류부터 감추고 몇 개를 감췄는지 알린다.
    const { show: seen, hidden } = pickMarkers(this.cfg.markers.filter((m) => m.i >= i0 && m.i <= i1), this.plotW / 2); this.crowded = hidden;
    ctx.textAlign = 'center';
    for (const m of seen) {
      const above = m.pos === 'above', key = `${m.i}${above}`, k = stack.get(key) || 0; stack.set(key, k + 1);
      const x = this.xc(m.i), base = above ? p.y(v.h[m.i]) - 6 - k * (sz * 2 + 2) : p.y(v.l[m.i]) + 6 + k * (sz * 2 + 2), c = this.hue(m.color || (above ? '--s2' : '--s3'));
      ctx.fillStyle = c; ctx.beginPath();
      if (m.shape === 'dot') ctx.arc(x, base + (above ? -sz / 2 : sz / 2), sz / 2, 0, 7);
      else if (above) { ctx.moveTo(x, base); ctx.lineTo(x - sz, base - sz * 1.4); ctx.lineTo(x + sz, base - sz * 1.4); }
      else { ctx.moveTo(x, base); ctx.lineTo(x - sz, base + sz * 1.4); ctx.lineTo(x + sz, base + sz * 1.4); }
      ctx.closePath(); ctx.fill(); ctx.strokeStyle = C.bg; ctx.lineWidth = 1; ctx.stroke();
      if (m.text && sp >= 9) { ctx.fillStyle = C.text; ctx.fillText(m.text, x, above ? base - sz * 1.4 - 8 : base + sz * 1.4 + 8); }
    }
  }

  // 그리기 도구 ------------------------------------------------------------
  // 그림의 점 { t: 세계시, lt: 현지 시각, p: 값 }. 봉 번호가 아니라 시각으로 남기므로 간격·기간을 바꿔도 제자리를 지킨다.
  // 예전 그림에는 lt 가 없다. 일·주·월봉의 점은 그때의 시차로 되돌린다: 여름 주봉(현지 월요일 0시)을 지금의 겨울 시차로 읽으면 일요일 23시가 되어 앞 주로 밀린다.
  // 분봉에서 찍은 점은 예전에 이미 지금 시차에 맞춰 옮긴 시각으로 저장했으므로 분봉에서는 그대로 읽는다.
  localOf(pt) {
    if (isNum(pt.lt)) return pt.lt;
    if (this.kind === 'intra') return pt.t + this.off;
    if (!this.shifts.has(pt.t)) { const z = zoneOffset(pt.t, this.bars.tz); this.shifts.set(pt.t, z == null ? this.off : z); }
    return pt.t + this.shifts.get(pt.t);
  }
  iOfTime(pt) { const q = indexOfTime(this.local, this.localOf(pt), this.kind, this.gap), k = this.past ? this.past.t.length : 0; return { i: q.i - k, est: q.est }; }
  // 수정주가를 켜고 끈 뒤에도 같은 자리에 있도록, 그릴 때와 지금의 눈금이 다르면 그 봉의 조정 비율로 옮긴다(수평선은 지금 가격 기준이라 그대로 둔다)
  priceOf(d, pt, i) {
    if (d.adj == null || this.cfg.adjusted == null || d.adj === this.cfg.adjusted || d.type === 'hline') return pt.p;
    const k = this.past ? this.past.t.length : 0, f = i < 0 ? ((this.past && this.past.f) || this.bars.f || [])[this.past && this.past.f ? Math.max(0, i + k) : 0] : (this.bars.f || [])[Math.min(i, this.n - 1)];
    return f > 0 ? (this.cfg.adjusted ? pt.p * f : pt.p / f) : pt.p;
  }
  anchor(d, pt) { const q = this.iOfTime(pt), price = this.priceOf(d, pt, q.i); return { i: q.i, est: q.est, p: price, x: this.xc(q.i), y: this.layout[0].y(price) }; }
  // 그림 하나의 자리와 실제로 그려지는 선분들. 그리기와 눌러 고르기가 같은 것을 쓴다
  geometry(d) {
    if (!d || !d.a || !(d.type === 'hline' || d.b)) return null;
    const a = this.anchor(d, d.a), b = d.b ? this.anchor(d, d.b) : null; if (this.cfg.replay && [a, b].some((q) => q && q.est && q.i >= this.n)) return null;   // 되감은 때보다 뒤에 찍은 점은 그 뒤의 값을 알려 준다
    const p = this.layout[0], levels = d.type === 'fib' ? FIBS.map((f) => b.p + (a.p - b.p) * f) : [];
    return { a, b, levels, lines: drawingLines(d.type, a, b, this.plotW, levels.map(p.y)) };
  }
  drawDrawings(ctx, p, C, list, preview = false) {
    ctx.textAlign = 'left'; if (!preview) this.guessed = 0;
    for (const d of list) {
      const g = this.geometry(d); if (!g) continue; const { a, b } = g, c = this.hue(d.color || '--s4'), on = d === this.picked;
      if (!preview && d.type !== 'hline' && (a.est || b.est)) this.guessed++;
      ctx.strokeStyle = c; ctx.lineWidth = on ? 3 : 1.5; ctx.setLineDash(preview ? [4, 3] : []);
      g.lines.forEach(([x0, y0, x1, y1], k) => { ctx.globalAlpha = d.type === 'fib' && k > 0 && k < FIBS.length - 1 ? 0.75 : 1; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }); ctx.globalAlpha = 1;
      ctx.fillStyle = C.text;
      if (d.type === 'hline') ctx.fillText(this.fmtY(p, a.p), 6, a.y - 8);
      else if (d.type === 'fib') g.levels.forEach((v, k) => ctx.fillText(`${(FIBS[k] * 100).toFixed(1)}%  ${this.fmtY(p, v)}`, Math.max(0, Math.min(a.x, b.x)) + 4, g.lines[k][1] - 7));
      else if (d.type === 'measure') {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), t = Math.abs(b.y - a.y);
        ctx.fillStyle = rgba(c, 0.12); ctx.fillRect(x, y, w, t); ctx.strokeRect(x, y, w, t);
        ctx.fillStyle = C.text; ctx.fillText(`${fmt.spct(b.p / a.p - 1)} · ${fmt.num(b.p - a.p, p.digits)} · ${Math.abs(b.i - a.i)}봉`, x + 4, y - 8);
      }
      if (on) for (const q of d.type === 'hline' ? [{ x: this.plotW / 2, y: a.y }] : [a, b]) { ctx.setLineDash([]); ctx.fillStyle = C.bg; ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 7); ctx.fill(); ctx.lineWidth = 2; ctx.stroke(); }
    }
    ctx.setLineDash([]); ctx.lineWidth = 1;
  }
  setTool(name) { const ask = name === 'bar' ? null : this.onBar; if (ask) { this.onBar = null; ask(null); } this.tool = name; this.draft = null; if (name) this.pick(null); this.over.style.cursor = name ? 'crosshair' : ''; this.holdTouch(); this.drawOver(); }
  // 봉 하나를 고르게 한다(되감기의 시작 봉). 누르거나, 방향키로 옮긴 뒤 Enter. fn(null) 은 그만두었다는 뜻
  askBar(fn) { this.setTool('bar'); this.onBar = fn; }
  answerBar(i) { const fn = this.onBar; this.onBar = null; this.setTool(null); if (fn) fn(i); }
  // 보통은 위아래로 쓸면 화면이 스크롤되게 두고, 선을 긋거나 고른 선을 끌 때만 손가락 움직임을 모두 차트가 받는다
  holdTouch() { this.over.style.touchAction = this.tool || this.picked ? 'none' : ''; }
  // 그림 목록은 늘 새 배열로 바꾼다. 되돌리기는 바꾸기 전 목록을 쌓아 두었다가 꺼내고, 쌓인 것이 없으면(저장된 그림을 막 열었을 때) 마지막 것을 지운다.
  setDrawings(list) { this.drawings = Array.isArray(list) ? list : []; this.undoStack = []; this.pick(null); this.draw(); }
  replaceDrawings(list) { this.undoStack.push(this.drawings); if (this.undoStack.length > 50) this.undoStack.shift(); this.drawings = list; this.changed(); }
  undoDrawing() { if (!this.undoStack.length && !this.drawings.length) return; this.drawings = this.undoStack.length ? this.undoStack.pop() : this.drawings.slice(0, -1); this.pick(null); this.changed(); }
  clearDrawings() { if (!this.drawings.length) return; this.pick(null); this.replaceDrawings([]); }
  removePicked() { if (!this.picked) return; const d = this.picked; this.pick(null); this.replaceDrawings(this.drawings.filter((x) => x !== d)); }
  pick(d) { if (d === this.picked) return; this.picked = d; this.holdTouch(); this.draw(); if (this.onSelect) this.onSelect(d); }
  hitDrawing(x, y) {
    const m = this.layout && this.layout[0]; if (!m || !this.drawings.length || x > this.plotW || y < m.top || y > m.top + m.h) return null;
    let best = null, near = HIT; for (const d of this.drawings) { const g = this.geometry(d); if (g) for (const s of g.lines) { const k = segDistance(x, y, s); if (k <= near) { near = k; best = d; } } }
    return best;
  }
  // 고른 선을 끈 만큼 옮긴다. 점이 받은 봉들 밖으로 나가지 않는 데까지만 옆으로 간다(밖에는 붙일 시각이 없다).
  dragTo(x, y) {
    const { d, g, x0, y0 } = this.drag, p = this.layout[0], back = this.past ? this.past.t.length : 0, pts = g.b ? [g.a, g.b] : [g.a];
    let k = d.type === 'hline' || pts.some((q) => q.est) ? 0 : Math.round((x - x0) / this.spacing);
    if (k) k = Math.max(-back - Math.min(...pts.map((q) => q.i)), Math.min(this.n - 1 - Math.max(...pts.map((q) => q.i)), k));
    const put = (q, pt) => ({ ...(k ? this.stamp(q.i + k) : { t: pt.t, ...(isNum(pt.lt) ? { lt: pt.lt } : {}) }), p: p.inv(q.y + y - y0) });
    const next = { ...d, a: put(g.a, d.a) }; if (g.b) next.b = put(g.b, d.b); if (d.type !== 'hline' && this.cfg.adjusted != null) next.adj = this.cfg.adjusted;
    this.drawings = this.drawings.map((q) => (q === this.picked ? next : q)); this.picked = next; this.draw();
  }
  endDrag() { const g = this.drag; if (!g) return; this.drag = null; if (g.moved) { this.undoStack.push(g.before); this.changed(); if (this.onSelect) this.onSelect(this.picked); } }
  changed() { this.draw(); if (this.onDrawings) this.onDrawings(this.drawings); }
  // 봉 번호 → 그림에 남길 시각. 화면 앞의 봉(음수)은 예열로 받은 봉에서 찾는다
  stamp(i) { const k = this.past ? this.past.t.length : 0, lt = this.local[i + k], raw = i >= 0 && this.bars.tRaw ? this.bars.tRaw[i] : lt - this.off; return { t: raw, lt }; }

  // 입력 ------------------------------------------------------------------
  locate(e) {
    const r = this.over.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const pane = (this.layout || []).find((p) => y >= p.top && y < p.top + p.h) || null;
    return { x, y, i: this.indexAt(x), pane, price: pane ? pane.inv(y) : NaN };
  }
  point(pos) { const i = Math.max(0, Math.min(this.n - 1, pos.i)); return { ...this.stamp(i), p: this.layout[0].inv(pos.y) }; }
  down(e) {
    if (!this.n) return; const pos = this.locate(e), touch = e.pointerType === 'touch'; this.el.focus({ preventScroll: true });
    if (touch) {
      this.touches.set(e.pointerId, pos);
      if (this.touches.size === 2 && !this.tool) { const p = this.fingers(); this.pan = null; this.dropDrag(); this.pinch = { spacing: this.spacing, dist: p.dist, at: this.end - (this.plotW - p.x) / this.spacing }; return; }
      if (this.touches.size > 1) return;
    }
    if (this.tool === 'bar') { if (pos.x <= this.plotW) this.answerBar(Math.max(0, Math.min(this.n - 1, pos.i))); return; }
    if (this.tool) {
      if (pos.x > this.plotW || !pos.pane || !pos.pane.main) return;
      const pt = this.point(pos), scale = this.cfg.adjusted == null ? {} : { adj: this.cfg.adjusted };
      if (this.tool === 'hline') { this.replaceDrawings([...this.drawings, { type: 'hline', a: pt, ...scale }]); this.finishTool(); }
      else if (!this.draft) this.draft = { type: this.tool, a: pt, b: pt, ...scale };
      else { this.draft.b = pt; if (this.tool !== 'measure') this.replaceDrawings([...this.drawings, this.draft]); this.draft = null; this.finishTool(); }
      this.drawOver(); return;
    }
    if (this.picked && this.hitDrawing(pos.x, pos.y) === this.picked) this.drag = { d: this.picked, g: this.geometry(this.picked), x0: pos.x, y0: pos.y, before: this.drawings, moved: false };
    else this.pan = { x: e.clientX, end: this.end, moved: false };
    this.over.setPointerCapture(e.pointerId);
  }
  finishTool() { if (this.onTool) this.onTool(null); this.setTool(null); }
  // 닿아 있는 두 손가락의 가운데와 사이 거리
  fingers() { const [a, b] = [...this.touches.values()]; return { x: Math.min(this.plotW, (a.x + b.x) / 2), dist: Math.hypot(a.x - b.x, a.y - b.y) }; }
  move(e) {
    const pos = this.locate(e), touch = e.pointerType === 'touch';
    if (touch && this.touches.has(e.pointerId)) this.touches.set(e.pointerId, pos);
    if (this.pinch) { if (this.touches.size === 2) { const f = this.fingers(), v = pinchView(this.pinch, f.dist, f.x, this.plotW, this.minSpacing()); this.spacing = v.spacing; this.end = this.clampEnd(v.end); this.draw(); } return; }
    if (this.drag) { if (this.drag.moved || Math.hypot(pos.x - this.drag.x0, pos.y - this.drag.y0) > 2) { this.drag.moved = true; this.hover = pos; this.dragTo(pos.x, pos.y); } return; }
    if (this.pan) { const dx = e.clientX - this.pan.x; if (Math.abs(dx) > (touch ? 6 : 2)) this.pan.moved = true; if (touch && !this.pan.moved) return; this.end = this.clampEnd(this.pan.end - dx / this.spacing); if (!touch) this.hover = pos; this.draw(); return; }
    if (touch && !this.draft) return;
    this.hover = pos; if (this.draft) this.draft.b = this.point(pos);
    if (!this.tool && this.drawings.length) this.over.style.cursor = this.hitDrawing(pos.x, pos.y) ? 'pointer' : '';
    this.drawOver(); this.updateLegends(); if (this.onHover) this.onHover(Math.max(0, Math.min(this.n - 1, pos.i)));
  }
  up(e) {
    this.touches.delete(e.pointerId); if (this.pinch) { if (!this.touches.size) this.pinch = null; return; }   // 손가락 하나만 남았을 때 화면이 튀지 않게, 둘 다 뗄 때까지 기다린다
    if (!this.pan && !this.drag) return;
    const tap = this.pan && !this.pan.moved, pos = this.locate(e); this.pan = null; this.endDrag();
    try { this.over.releasePointerCapture(e.pointerId); } catch (err) { /* 이미 풀림 */ }
    if (!tap || !this.n) return;
    const hit = this.hitDrawing(pos.x, pos.y); this.pick(hit);
    // 손가락으로 누르면 그 봉의 값을 떼고 나서도 남겨 둔다. 같은 봉을 다시 누르면 지운다.
    if (e.pointerType === 'touch' && !hit) { const i = Math.max(0, Math.min(this.n - 1, pos.i)); this.hover = pos.x > this.plotW || (this.hover && this.hover.pin && this.hover.i === i) ? null : { i, pin: true }; this.showCursor(); }
  }
  // 위아래로 쓸어 화면 스크롤로 넘어가면 브라우저가 손가락을 거둬 간다(pointercancel). 하던 일은 없던 것으로 한다.
  cancel(e) { this.touches.delete(e.pointerId); if (!this.touches.size) this.pinch = null; this.pan = null; this.dropDrag(); }
  dropDrag() { const g = this.drag; if (!g) return; this.drag = null; if (g.moved) { this.drawings = g.before; this.pick(null); this.draw(); } }
  clampEnd(v) { const vis = this.plotW / this.spacing; return Math.max(Math.min(8, this.n), Math.min(this.total() + vis * 0.6, v)); }
  wheel(e) {
    if (!this.n) return;
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
    if (!sideways && this.wheelZoom !== 'always' && !(e.ctrlKey || e.metaKey) && document.activeElement !== this.el) return;   // 화면 스크롤에 맡긴다
    e.preventDefault();
    if (sideways) { this.end = this.clampEnd(this.end + ((e.deltaX || e.deltaY) / this.spacing) * 0.6); this.draw(); return; }
    const r = this.over.getBoundingClientRect(), x = Math.min(this.plotW, e.clientX - r.left), k = Math.exp(-e.deltaY * 0.0016);
    this.zoomAt(k, x);
  }
  // x 자리의 봉을 붙잡고 k 배로 확대한다
  zoomAt(k, x) { const at = this.end - (this.plotW - x) / this.spacing; this.spacing = Math.max(this.minSpacing(), Math.min(MAX_SPACING, this.spacing * k)); this.end = this.clampEnd(endFor(at, x, this.plotW, this.spacing)); this.draw(); }
  // 단추와 +/- 키: 가리키고 있는 봉이 있으면 그 봉을, 없으면 오른쪽 끝을 붙잡는다
  zoom(k) { if (!this.n) return; const c = this.cursor(); this.zoomAt(k, c && c.x >= 0 && c.x <= this.plotW ? c.x : this.plotW); }
  key(e) {
    if (!this.n || e.ctrlKey || e.metaKey || e.altKey) return;   // 브라우저의 단축키(⌘+ 확대 등)는 건드리지 않는다
    const vis = this.plotW / this.spacing, k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') { const d = k === 'ArrowLeft' ? -1 : 1; if (e.shiftKey) this.end = this.clampEnd(this.end + d * Math.max(1, vis * 0.1)); else this.step(d); }
    else if (k === '+' || k === '=') this.zoom(1.2); else if (k === '-' || k === '_') this.zoom(1 / 1.2);
    else if (k === 'Enter' && this.tool === 'bar' && this.hover) this.answerBar(Math.max(0, Math.min(this.n - 1, this.hover.i)));
    else if (k === 'Home') this.end = this.clampEnd(vis); else if (k === 'End') this.end = this.total() + 3; else if (k === 'Escape') { this.draft = null; this.hover = null; this.pick(null); if (this.tool === 'bar') this.answerBar(null); else this.finishTool(); this.showCursor(); } else if ((k === 'Delete' || k === 'Backspace') && this.picked) this.removePicked(); else return;
    e.preventDefault(); this.draw();
  }

  // 십자선을 한 봉씩 옮긴다. 처음 누르면 화면에 보이는 마지막 봉에서 시작하고, 화면 밖으로 나가면 화면이 따라간다.
  step(d) {
    const [i0, i1] = this.visibleRange(), hv = this.hover, i = hv ? Math.max(0, Math.min(this.n - 1, Math.min(this.n - 1, hv.i) + d)) : i1, vis = this.plotW / this.spacing; this.hover = { i, pin: true };
    if (i < i0 || this.xLeft(i) < 0) this.end = this.clampEnd(i + vis); else if (this.xLeft(i + 1) > this.plotW) this.end = this.clampEnd(i + 1);
    const b = this.bars, px = (v) => fmt.price(v, this.cfg.currency), marks = this.markAt.get(i) || [];
    this.live.textContent = `${fmt.bar(b.t[i], this.off, this.intraday)} 시가 ${px(b.o[i])} 고가 ${px(b.h[i])} 저가 ${px(b.l[i])} 종가 ${px(b.c[i])}${i ? ` 앞 봉보다 ${fmt.spct(b.c[i] / b.c[i - 1] - 1)}` : ''}${marks.length ? ` ${marks.join(', ')}` : ''}`;
    this.showCursor();
  }
  showCursor() { this.drawOver(); this.updateLegends(); }
  // 지금 가리키는 자리. 방향키나 손가락으로 붙잡아 둔 봉(pin)은 화면을 옮겨도 그 봉의 종가에 남는다.
  cursor() {
    const hv = this.hover; if (!hv || !hv.pin) return hv;
    const m = this.layout && this.layout[0], i = Math.min(hv.i, this.n - 1); return m && i >= 0 ? { i, pin: true, x: this.xc(i), y: m.y(this.bars.c[i]), pane: m, price: this.bars.c[i] } : null;
  }

  drawOver() {
    const ctx = this.over.getContext('2d'); ctx.clearRect(0, 0, this.W, this.H); if (!this.layout || !this.n) return;
    const C = this.C, hv = this.cursor(); ctx.font = FONT; ctx.textBaseline = 'middle';
    if (this.draft) { ctx.save(); ctx.beginPath(); ctx.rect(0, this.layout[0].top, this.plotW, this.layout[0].h); ctx.clip(); this.drawDrawings(ctx, this.layout[0], C, [this.draft], true); ctx.restore(); }
    if (!hv || hv.x < 0 || hv.x > this.plotW || hv.y > this.H - TIME_H) return;
    const i = Math.max(0, Math.min(this.total() - 1, hv.i)), x = Math.round(this.xc(i)) + 0.5;
    ctx.strokeStyle = C.text2; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.H - TIME_H); ctx.moveTo(0, Math.round(hv.y) + 0.5); ctx.lineTo(this.plotW, Math.round(hv.y) + 0.5); ctx.stroke(); ctx.setLineDash([]);
    const box = (text, bx, by, align) => { const w = ctx.measureText(text).width + 10; const left = align === 'c' ? Math.max(0, Math.min(this.plotW - w, bx - w / 2)) : bx; ctx.fillStyle = C.text; ctx.fillRect(left, by - 9, w, 18); ctx.fillStyle = C.bg; ctx.textAlign = 'left'; ctx.fillText(text, left + 5, by); };
    if (i < this.n) box(fmt.bar(this.bars.t[i], this.off, this.intraday), x, this.H - TIME_H / 2, 'c');
    if (hv.pane) box(this.fmtY(hv.pane, hv.price, 1), this.plotW + 1, hv.y, 'l');
  }

  // 범례가 차지하는 높이를 재어 그림이 그 아래에서 시작하게 한다. 가리키는 봉에 따라 글자 수가 달라지므로, 늘 가리키지 않을 때의 범례로 잰다
  // (안 그러면 마우스를 움직일 때마다 가격 축이 흔들린다). 높이가 달라졌으면 true.
  measureLegends() {
    const hv = this.hover, open = this.legendOpen; let moved = false; this.hover = null; this.legendOpen = false; this.updateLegends();   // 좁은 화면에서 펴 놓은 범례는 그림 위에 덮이는 것이라 자리를 따로 내지 않는다
    this.layout.forEach((p, k) => { const row = this.legends.children[k] && this.legends.children[k].firstChild, tall = row ? row.offsetHeight : 0; if (this.legendH.get(p.id) !== tall) { this.legendH.set(p.id, tall); moved = true; } });
    this.hover = hv; this.legendOpen = open; if (hv || open) this.updateLegends(); return moved;
  }
  tell(outside, hints, folded) { if (!this.onNotes) return; const key = JSON.stringify([outside, hints, folded]); if (key !== this.noteKey) { this.noteKey = key; this.onNotes({ outside, hints, folded }); } }
  updateLegends() {
    const L = this.layout; if (!L || !this.n) { mount(this.legends); this.more.hidden = true; this.tell([], [], false); return; }
    const b = this.bars, hv = this.cursor(), over = hv && hv.x <= this.plotW, i = over ? Math.max(0, Math.min(this.n - 1, hv.i)) : this.n - 1, d = Math.max(L[0].digits, fmt.priceDigits(b.c[i], this.cfg.currency)), narrow = this.W < NARROW;
    const item = (s, main, at) => h('span', { class: 'fc-it' }, h('i', { class: 'sw', style: { background: this.hue(s.color || (s.type === 'cloud' ? s.colorUp : s.type === 'hist' ? '--up' : null) || '--s2') } }), s.label, ' ', h('b', null, s.data ? this.seriesText(s, at, main) : ''));
    const items = (list, main, at = i) => list.filter((s) => s.label).map((s) => item(s, main, at));
    const prev = i > 0 ? b.c[i - 1] : b.o[i], ch = b.c[i] / prev - 1, marks = this.markAt.get(i) || [], own = items(L[0].series, true), px = (name, v) => [name, h('b', null, fmt.num(v, d)), ' '];
    const hints = [this.unnamed && `선 ${this.unnamed}개는 이름을 적을 자리가 없음(값은 오른쪽에 있음)`, this.logOff && '0 이하 가격이 있어 로그 축을 쓸 수 없음', this.crowded && `표시 ${this.crowded.toLocaleString()}개는 너무 촘촘해 감춤(확대하면 나옴)`, this.guessed && `그린 선 ${this.guessed}개는 점이 받은 자료 밖이라 자리가 어림값`].filter(Boolean);
    // 좁은 화면: 접으면 종가와 등락 한 줄, 펴면 모두(불투명한 바탕 위에). 접어 둔 동안 알림은 단추에 개수로만 알린다
    const folded = narrow && !this.legendOpen; this.more.hidden = !narrow;
    this.tell(this.outside, hints, folded);
    this.more.textContent = this.legendOpen ? '값 접기' : `값 펴기${own.length || hints.length ? ` (${[own.length && `지표 ${own.length}`, hints.length && `알림 ${hints.length}`].filter(Boolean).join(' · ')})` : ''}`; this.more.setAttribute('aria-expanded', String(this.legendOpen)); this.more.style.right = `${this.axisW + 4}px`;
    const bar = h('span', { class: 'fc-it' }, folded ? null : [px('시 ', b.o[i]), px('고 ', b.h[i]), px('저 ', b.l[i])], px('종 ', b.c[i]), h('span', { class: `chg ${ch > 0 ? 'up' : ch < 0 ? 'down' : 'flat'}` }, h('i', { class: 'tri' }, ch > 0 ? '▲' : ch < 0 ? '▼' : '–'), fmt.spct(ch)));
    // 첫째 줄(fc-row)만 자리를 재는 데 쓴다. 가리킨 봉의 신호 이름과 알림은 그 아래에 겹쳐 적는다.
    mount(this.legends, L.map((p) => h('div', { class: `fc-legend${p.main && narrow && this.legendOpen ? ' open' : ''}${p.wrap ? ' wrap' : ''}`, style: { top: `${p.top + 3}px`, right: `${this.axisW + 8}px` } },
      h('div', { class: 'fc-row' }, p.main ? [bar, folded ? null : own]
        : p.volume ? h('span', { class: 'fc-it' }, '거래량 ', h('b', null, fmt.compact(b.v[i])))
          // 보이는 기간의 값을 적는 창(restEdge)은 가리키지 않을 때 화면에 보이는 마지막 봉의 값을 적는다
          : [p.title ? h('span', { class: 'fc-it ttl' }, p.title) : null, items(p.series, false, p.restEdge && !over ? this.edge : i)]),
      p.main && (marks.length || (hints.length && !folded)) ? h('div', { class: 'fc-row' }, marks.length ? h('span', { class: 'fc-it' }, marks.join(' · ')) : null, folded ? null : hints.map((x) => h('span', { class: 'fc-it hint' }, x))) : null)));
    // 아래 창은 한 줄뿐이다(wrap 이면 두 줄). 넘치면 창 이름부터 빼고(계열 이름과 값이 더 쓸모 있다), 그래도 넘치면 오른쪽 축 위까지 쓴다
    if (narrow) L.forEach((p, k) => {
      const row = this.legends.children[k].firstChild, over = () => (p.wrap ? row.offsetHeight > 38 : row.scrollWidth > row.clientWidth); if (p.main || p.volume || !over()) return;
      if (p.title && row.children.length > 1) row.firstChild.remove(); if (over()) row.parentNode.style.right = '2px';
    });
  }
}
