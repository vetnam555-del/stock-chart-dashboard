// 일반 그림: 선·면·띠·막대·점 그림(xyPlot), 색 격자(heatGrid), 트리맵, 작은 추이선, 가로 막대 목록.
// 모든 그림에 가리키면 값이 뜨고, 표로 바꿔 볼 수 있다. 축은 하나만 쓴다.
import { h, mount, cssVar, color as col, rgba, fmt, isNum, divergingColor, sequentialColor, inkOn, table } from './dom.js';
import { niceTicks, digitsFor, sameLevel } from './chart.js';

const FONT = '11px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const SLOTS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'];

// ---------------------------------------------------------------- 다시 그리기 연결
// 크기나 테마가 바뀌면 다시 그린다. 화면에 있는 그림의 명단 하나와 테마 알림 하나만 두고, 한 번 화면에 붙었다가 떨어진 그림은 명단에서 지운다
// (그러지 않으면 보기를 옮길 때마다 버린 그림과 그 자료가 남는다). 크기 알림(ResizeObserver)은 가려진 탭이나 접어 둔 칸에서는 오지 않으므로
// 새 그림을 만들 때, 보기를 옮길 때(주소가 바뀔 때)와 만든 뒤 잠깐 있다가도 훑는다.
const LIVE = new Set(), NEVER_SHOWN = 120000; let sweepTimer = 0, wired = false;
export const livePlots = () => LIVE.size;
export function sweepPlots() {
  for (const e of LIVE) {
    if (e.root.isConnected) e.seen = true;
    else if (e.seen || Date.now() - e.born > NEVER_SHOWN) { e.ro.disconnect(); LIVE.delete(e); }   // 만들기만 하고 끝내 붙이지 않은 그림도 치운다
  }
}
const sweepSoon = (ms) => { if (!sweepTimer) sweepTimer = setTimeout(() => { sweepTimer = 0; sweepPlots(); }, ms); };
function live(root, redraw, resized = redraw) {
  if (!wired) {
    wired = true;
    window.addEventListener('sd:theme', () => { sweepPlots(); for (const e of [...LIVE]) if (e.root.isConnected) e.redraw(); });
    window.addEventListener('hashchange', () => setTimeout(sweepPlots, 0));   // 앞 보기를 치운 다음에 훑는다
  }
  sweepPlots();
  const e = { root, redraw, seen: false, born: Date.now(), ro: new ResizeObserver(() => { if (root.isConnected) { e.seen = true; resized(); } else sweepPlots(); }) };
  // 떼었다가 다시 붙여 쓰는 그림은 update 할 때 이 함수로 다시 명단에 오른다
  const join = () => { if (!LIVE.has(e)) { e.seen = root.isConnected; e.born = Date.now(); LIVE.add(e); e.ro.observe(root); sweepSoon(500); } };
  join(); return join;
}

// 처음 그리기와 크기가 바뀐 뒤의 그리기는 줄을 세워 한 화면 주기에 조금씩만 한다. 그림이 열 개 넘는 보기에서 한꺼번에 그리면 그동안 화면이 멈춘다
const QUEUE = new Set(), pump = () => { const end = Date.now() + 10; for (const f of QUEUE) { QUEUE.delete(f); try { f(); } catch (e) { console.error(e); } if (Date.now() >= end) break; } if (QUEUE.size) requestAnimationFrame(pump); };
const drawSoon = (f) => { if (!QUEUE.size) requestAnimationFrame(pump); QUEUE.add(f); };

// ---------------------------------------------------------------- 새로 그려도 보던 자리 지키기
// 표와 단추를 통째로 새로 만드는 화면이 쓴다. fn 이 root 안을 새로 그린 뒤에도 자판 초점, 초점이 있던 칸의 화면 위 자리, 펴 둔 '표로 보기'를 그대로 둔다.
// 자리를 다시 맞추는 까닭: 크롬은 내용이 바뀌는 사이에 스크롤을 스스로 옮긴다(스크롤 앵커링). 그대로 두면 누른 단추가 마우스 밑에서 달아난다.
const nameOf = (el) => { const l = el.closest('label'); return `${el.tagName}|${el.getAttribute('aria-label') || ((l && l.querySelector('.field-l')) || l || el).textContent}`; };   // 칸 옆의 덧글은 값에 따라 달라지므로 이름표만 본다
export function keepPlace(root, fn) {
  const a = document.activeElement, inside = !!a && a !== root && root.contains(a), key = inside ? nameOf(a) : '', same = () => [...root.querySelectorAll('button, input, select, summary')].filter((x) => nameOf(x) === key);
  const at = inside ? same().indexOf(a) : -1, topOf = (el) => el.getBoundingClientRect().top, y = at >= 0 ? topOf(a) : 0, y0 = topOf(root), tables = () => [...root.querySelectorAll('button[data-plot]')], open = tables().filter((b) => b.getAttribute('aria-expanded') === 'true').map((b) => b.dataset.plot);
  fn();
  for (const b of tables()) if (open.includes(b.dataset.plot) && b.getAttribute('aria-expanded') !== 'true') b.click();
  const b = at >= 0 ? same()[at] : null, el = b || root, want = b ? y : y0; if (b) b.focus({ preventScroll: true });
  for (const box of [root.closest('main'), document.scrollingElement]) { const d = topOf(el) - want; if (box && Math.abs(d) > 0.5) box.scrollTop += d; }   // 넓은 화면은 main, 좁은 화면은 문서가 스크롤된다
}

// ---------------------------------------------------------------- 시간축 눈금
// 눈금을 달력의 경계(해·달·월요일·자정·정각)에 놓는다. 똑같은 간격으로 자르면 '2022' 가 2022년 10월 자리에 서거나 같은 해가 두세 번 나온다.
// x0·x1 과 돌려주는 v 는 초, off 를 더하면 거래소 현지 시각. pw 는 축의 너비(px). 이름표가 겹치지 않는 가장 촘촘한 간격을 고른다.
const DAY = 86400, STEPS = [...[60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200].map((x) => ['t', x, x]), ['d', 1, DAY], ['d', 2, 2 * DAY], ['w', 1, 7 * DAY], ['w', 2, 14 * DAY], ...[1, 2, 3, 6].map((k) => ['m', k, k * 30.4 * DAY]), ...[1, 2, 5, 10, 20, 50].map((k) => ['y', k, k * 365.25 * DAY])];
const p2 = (x) => String(x).padStart(2, '0');
export function timeTicks(x0, x1, off = 0, pw = 600) {
  const a = x0 + off, b = x1 + off, out = []; if (!(b > a) || !(pw > 0)) return out;
  const [unit, k] = STEPS.find(([u, , sec]) => (sec * pw) / (b - a) >= (u === 'y' ? 44 : 60)) || STEPS[STEPS.length - 1], put = (v, label) => out.push({ v: v - off, label });
  if (unit === 'y') { for (let y = Math.floor(new Date(a * 1000).getUTCFullYear() / k) * k; ; y += k) { const v = Date.UTC(y, 0, 1) / 1000; if (v > b) break; if (v >= a) put(v, String(y)); } return out; }
  if (unit === 'm') {
    const d = new Date(a * 1000);
    for (let m = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / k) * k; ; m += k) { const v = Date.UTC(Math.floor(m / 12), m % 12, 1) / 1000; if (v > b) break; if (v >= a) put(v, m % 12 === 0 ? String(m / 12) : out.length ? `${(m % 12) + 1}월` : `${String(Math.floor(m / 12)).slice(2)}년 ${(m % 12) + 1}월`); }
    return out;
  }
  const step = unit === 't' ? k : unit === 'd' ? k * DAY : 7 * k * DAY, base = unit === 'w' ? 4 * DAY : 0;   // 1970-01-05 이 월요일이다
  let py = new Date(a * 1000).getUTCFullYear();
  for (let v = Math.ceil((a - base) / step) * step + base; v <= b; v += step) {
    const d = new Date(v * 1000), y = d.getUTCFullYear(), md = `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
    put(v, v % DAY ? `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` : y !== py ? `${y}/${md}` : md); if (!(v % DAY)) py = y;
  }
  return out;
}

// ---------------------------------------------------------------- 가리킨 자리의 값 고르기
// X 에서 v 에 가장 가까운 자리(없으면 -1)
export function nearestIndex(X, v) { let k = -1, bd = Infinity; for (let i = 0; i < X.length; i++) { const d = Math.abs(X[i] - v); if (d < bd) { bd = d; k = i; } } return k; }
// 여러 선의 가로 값 목록(Xs)에서 가리킨 값 v 에 가장 가까운 점 하나를 고르고, 다른 선은 그 점이 제 범위 안에 있을 때만 값을 낸다(-1 이면 빈칸).
// 매수 호가와 매도 호가처럼 가로 범위가 서로 다른 선이 있으면, 한쪽 값을 다른 쪽 가격 옆에 적지 않기 위해서다.
export function pickAt(Xs, v) {
  let ref = -1, at = -1, bd = Infinity;
  Xs.forEach((X, k) => { const i = nearestIndex(X, v), d = i < 0 ? Infinity : Math.abs(X[i] - v); if (d < bd) { bd = d; ref = k; at = i; } });
  if (ref < 0) return null;
  const x = Xs[ref][at];
  return { x, ref, at, idx: Xs.map((X) => { if (X === Xs[ref]) return at; let lo = Infinity, hi = -Infinity; for (const q of X) { if (q < lo) lo = q; if (q > hi) hi = q; } return x >= lo && x <= hi ? nearestIndex(X, x) : -1; }) };
}
// 표로 볼 때의 줄: 가로 값을 모두 모아 늘어놓고, 선마다 그 값에 해당하는 자리를 찾는다(없으면 -1)
export function unionX(Xs) {
  if (Xs.every((X) => X === Xs[0])) return Xs[0].map((x, i) => ({ x, idx: Xs.map(() => i) }));
  const maps = Xs.map((X) => { const m = new Map(); X.forEach((x, i) => m.set(x, i)); return m; });
  return [...new Set(Xs.flat())].sort((a, b) => a - b).map((x) => ({ x, idx: maps.map((m) => (m.has(x) ? m.get(x) : -1)) }));
}

/* xyPlot({ series:[{name,type:'line'|'area'|'band'|'bar'|'scatter',color,x,y,y0,width,dash,alpha,points,labels,colors}],
   xType:'time'|'linear'|'category'|'index', categories, xFormat, yFormat, off, yZero, yMin, yMax, logY, hlines, vlines, height, legend, table, title, xLabel, yLabel }) */
export function xyPlot(cfg) {
  const root = h('div', { class: 'plot' }), legendEl = h('div', { class: 'plot-legend' }), box = h('div', { class: 'plot-box', style: { height: `${cfg.height || 240}px` } });
  const canvas = h('canvas', { role: 'img', 'aria-label': cfg.title || '그림' }), tip = h('div', { class: 'plot-tip', hidden: true }), tableEl = h('div', { class: 'plot-table', hidden: true });
  box.append(canvas, tip);
  let geo = null, state = cfg, tipTimer = 0, drawn = '';
  const series = () => state.series.filter((s) => s && (s.y || s.points)).map((s, k) => ({ ...s, color: s.color || SLOTS[k % 8] }));
  const xs = (s) => (s.points ? s.points.map((p) => p.x) : s.x || s.y.map((_, i) => i));

  const sizeKey = () => `${box.clientWidth}x${box.clientHeight}x${window.devicePixelRatio || 1}`;
  function draw() {
    const W = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1; if (!W || !H) return; drawn = sizeKey();
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = FONT; ctx.textBaseline = 'middle';
    const C = { bg: cssVar('--surface'), grid: cssVar('--grid'), axis: cssVar('--axis'), text: cssVar('--text'), text2: cssVar('--text-2') };
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    const S = series(), cat = state.xType === 'category';
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of S) {
      const X = xs(s), Y = s.points ? s.points.map((p) => p.y) : s.y;
      for (let i = 0; i < Y.length; i++) { if (!isNum(Y[i])) continue; const xv = cat ? i : X[i]; if (xv < x0) x0 = xv; if (xv > x1) x1 = xv; if (Y[i] < y0) y0 = Y[i]; if (Y[i] > y1) y1 = Y[i]; if (s.y0 && isNum(s.y0[i])) { if (s.y0[i] < y0) y0 = s.y0[i]; if (s.y0[i] > y1) y1 = s.y0[i]; } }
      if (s.type === 'bar' || state.yZero) { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0); }
    }
    for (const l of state.hlines || []) if (isNum(l.y) && l.scale !== false) { y0 = Math.min(y0, l.y); y1 = Math.max(y1, l.y); }
    if (!isNum(x0) || !isNum(y0)) { ctx.fillStyle = C.text2; ctx.textAlign = 'center'; ctx.fillText('표시할 자료가 없습니다', W / 2, H / 2); geo = null; return; }
    if (cat) { x0 = -0.5; x1 = (state.categories || []).length - 0.5; }
    if (x1 === x0) { x0 -= 1; x1 += 1; }
    const log = state.logY && y0 > 0, fy = log ? Math.log : (v) => v;
    if (sameLevel(y0, y1)) { y1 += Math.abs(y1) * 0.05 + 1e-9; y0 -= Math.abs(y0) * 0.05 + 1e-9; }
    if (!log) { const pad = (y1 - y0) * 0.06; if (!(y0 === 0 && !state.padZero)) y0 -= pad; if (!(y1 === 0)) y1 += pad; }
    if (isNum(state.yMin)) y0 = state.yMin; if (isNum(state.yMax)) y1 = state.yMax;
    const ticks = log ? niceTicks(Math.log10(y0), Math.log10(y1), 5).map((v) => 10 ** v) : niceTicks(y0, y1, Math.max(2, Math.round(H / 52)));
    const yFmt = state.yFormat || ((v) => (Math.abs(v) >= 1e5 ? fmt.compact(v) : fmt.num(v, digitsFor(ticks.step || 1))));
    const left = Math.max(...ticks.map((t) => ctx.measureText(yFmt(t)).width), 20) + 12, right = 14, top = 10, bottom = state.xLabel ? 38 : 24;
    const pw = W - left - right, ph = H - top - bottom;
    const px = (v) => left + ((v - x0) / (x1 - x0)) * pw, py = (v) => top + ph - ((fy(v) - fy(y0)) / (fy(y1) - fy(y0))) * ph;
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); for (const t of ticks) { const y = Math.round(py(t)) + 0.5; if (y < top - 1 || y > top + ph + 1) continue; ctx.moveTo(left, y); ctx.lineTo(left + pw, y); } ctx.stroke();
    ctx.fillStyle = C.text2; ctx.textAlign = 'right'; for (const t of ticks) { const y = py(t); if (y >= top - 1 && y <= top + ph + 1) ctx.fillText(yFmt(t), left - 6, y); }
    // 가로축 눈금
    const xFmt = state.xFormat || (state.xType === 'time' ? (v) => fmt.bar(v, state.off || 0, x1 - x0 < DAY * 5) : cat ? (i) => (state.categories || [])[i] : (v) => fmt.num(v, digitsFor((x1 - x0) / 6)));
    ctx.textAlign = 'center';
    if (cat) { const n = (state.categories || []).length, every = Math.max(1, Math.ceil((n * 46) / pw)); for (let i = 0; i < n; i += every) ctx.fillText(String(state.categories[i]), px(i), top + ph + 12); }
    else {
      // 이름표는 눈금 자리에 가운데로 놓되 그림 밖으로 나가지 않게만 민다. 시간축은 달력의 경계에 눈금을 놓고 그 자리를 짧은 금으로 짚어 준다
      const put = (v, text) => { const hw = ctx.measureText(text).width / 2 + 2; ctx.fillText(text, Math.max(hw, Math.min(W - hw, px(v))), top + ph + 12); };
      if (state.xType === 'time') {
        let prev = null; const tt = timeTicks(x0, x1, state.off || 0, pw), marks = [];
        for (const t of tt) { const text = state.xFormat ? String(xFmt(t.v)) : t.label; if (text === prev) continue; prev = text; put(t.v, text); marks.push(t.v); }
        if (!tt.length) put((x0 + x1) / 2, xFmt((x0 + x1) / 2));
        ctx.strokeStyle = C.axis; ctx.beginPath(); for (const v of marks) { const x = Math.round(px(v)) + 0.5; ctx.moveTo(x, top + ph); ctx.lineTo(x, top + ph + 4); } ctx.stroke();
      } else for (const t of niceTicks(x0, x1, Math.max(2, Math.floor(pw / 80)))) put(t, xFmt(t));
    }
    if (state.xLabel) ctx.fillText(state.xLabel, left + pw / 2, H - 8);
    ctx.strokeStyle = C.axis; ctx.beginPath(); ctx.moveTo(left, Math.round(top + ph) + 0.5); ctx.lineTo(left + pw, Math.round(top + ph) + 0.5); ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.rect(left, top - 4, pw, ph + 8); ctx.clip();
    const zeroY = py(Math.max(y0, Math.min(y1, 0)));
    const barN = S.filter((s) => s.type === 'bar').length; let barK = 0;
    for (const s of S) {
      const c = col(s.color), X = xs(s);
      if (s.type === 'band') {
        ctx.beginPath(); let st = false;
        for (let i = 0; i < s.y.length; i++) { if (!isNum(s.y[i]) || !isNum(s.y0[i])) continue; const x = px(cat ? i : X[i]); if (!st) { ctx.moveTo(x, py(s.y[i])); st = true; } else ctx.lineTo(x, py(s.y[i])); }
        for (let i = s.y.length - 1; i >= 0; i--) { if (!isNum(s.y[i]) || !isNum(s.y0[i])) continue; ctx.lineTo(px(cat ? i : X[i]), py(s.y0[i])); }
        ctx.closePath(); ctx.fillStyle = rgba(c, s.alpha || 0.14); ctx.fill();
      } else if (s.type === 'bar') {
        const step = cat ? pw / Math.max(1, (state.categories || []).length) : X.length > 1 ? Math.abs(px(X[1]) - px(X[0])) : pw / 4, bw = Math.max(1, (step * (s.barWidth || 0.72)) / Math.max(1, cat ? barN : 1));
        s.y.forEach((v, i) => {
          if (!isNum(v)) return; const cx = px(cat ? i : X[i]) + (cat ? (barK - (barN - 1) / 2) * bw : 0), y = py(v), yy = Math.min(y, zeroY), hh = Math.max(1, Math.abs(zeroY - y));
          ctx.fillStyle = s.colors ? col(s.colors(v, i)) : c; const r = Math.min(4, bw / 2, hh);
          ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(cx - bw / 2 + 1, yy, Math.max(1, bw - 2), hh, v >= 0 ? [r, r, 0, 0] : [0, 0, r, r]); else ctx.rect(cx - bw / 2 + 1, yy, Math.max(1, bw - 2), hh); ctx.fill();
        }); barK++;
      } else if (s.type === 'scatter') {
        for (const p of s.points) { if (!isNum(p.y)) continue; const r = p.r || s.r || 5; ctx.beginPath(); ctx.arc(px(p.x), py(p.y), r, 0, 7); ctx.fillStyle = col(p.color || s.color); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.bg; ctx.stroke(); ctx.lineWidth = 1; }
      } else {
        ctx.beginPath(); let pen = false, firstX = null, lastX = null;
        for (let i = 0; i < s.y.length; i++) { if (!isNum(s.y[i])) { pen = false; continue; } const x = px(cat ? i : X[i]), y = py(s.y[i]); if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; if (firstX === null) firstX = x; } lastX = x; }
        ctx.strokeStyle = c; ctx.lineWidth = s.width || 2; ctx.lineJoin = 'round'; ctx.setLineDash(s.dash || []); ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1;
        if (s.type === 'area' && firstX !== null) { ctx.lineTo(lastX, zeroY); ctx.lineTo(firstX, zeroY); ctx.closePath(); ctx.fillStyle = rgba(c, s.alpha || 0.12); ctx.fill(); }
      }
    }
    for (const l of state.hlines || []) { if (!isNum(l.y)) continue; const y = Math.round(py(l.y)) + 0.5; ctx.strokeStyle = col(l.color) || C.axis; ctx.setLineDash(l.dash === false ? [] : [4, 4]); ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + pw, y); ctx.stroke(); ctx.setLineDash([]); if (l.label) { const tw = ctx.measureText(l.label).width, up = y - 16 >= top ? -8 : 9; ctx.fillStyle = rgba(C.bg, 0.88); ctx.fillRect(left + pw - tw - 8, y + up - 7, tw + 8, 14); ctx.fillStyle = C.text; ctx.textAlign = 'right'; ctx.fillText(l.label, left + pw - 4, y + up); } }   // 막대 위에 겹쳐도 읽히게 바탕을 깐다
    for (const l of state.vlines || []) { const x = Math.round(px(l.x)) + 0.5; ctx.strokeStyle = col(l.color) || C.axis; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + ph); ctx.stroke(); ctx.setLineDash([]); if (l.label) { ctx.fillStyle = C.text2; ctx.textAlign = x > left + pw / 2 ? 'right' : 'left'; ctx.fillText(l.label, x + (x > left + pw / 2 ? -5 : 5), top + 8); } }
    // 점 이름표(겹치지 않게 간단히 위아래로)
    ctx.fillStyle = C.text; ctx.textAlign = 'left';
    for (const s of S) if (s.type === 'scatter' && s.labels !== false) for (const p of s.points) if (p.label && isNum(p.y)) { const x = px(p.x), right2 = x > left + pw - 70; ctx.textAlign = right2 ? 'right' : 'left'; ctx.fillText(p.label, x + (right2 ? -9 : 9), py(p.y) + (p.dy || 0)); }
    ctx.restore();
    geo = { left, top, pw, ph, px, py, x0, x1, S, xFmt, yFmt, cat };
  }

  function hover(e) {
    if (!geo) return; const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, { S, px, py, xFmt, yFmt, cat } = geo;
    clearTimeout(tipTimer);
    let best = null;
    for (const s of S) if (s.type === 'scatter') for (const p of s.points) { const d = Math.hypot(px(p.x) - mx, py(p.y) - my); if (d < 16 && (!best || d < best.d)) best = { d, p, s }; }
    const rows = []; let head = '';
    if (best) { head = best.p.label || best.s.name || ''; rows.push([null, state.xLabel || 'x', xFmt(best.p.x)], [null, state.yLabel || 'y', yFmt(best.p.y)]); if (best.p.tip) rows.push([null, '', best.p.tip]); }
    else {
      const L = S.filter((s) => s.type !== 'scatter'), v = geo.x0 + ((mx - geo.left) / geo.pw) * (geo.x1 - geo.x0), n = cat ? state.categories.length : 0;
      const p = cat ? (n ? { at: Math.max(0, Math.min(n - 1, Math.round(v))) } : null) : pickAt(L.map(xs), v); if (!p) { tip.hidden = true; return; }
      const xv = cat ? p.at : p.x, xName = (x) => (state.xTip ? state.xTip(x) : state.xType === 'time' ? fmt.bar(x, state.off || 0, geo.x1 - geo.x0 < DAY * 5) : xFmt(x));
      head = cat ? String(state.categories[p.at]) : xName(xv);
      L.forEach((s, j) => {
        const k = cat ? p.at : p.idx[j]; if (k < 0 || !isNum(s.y[k])) return;
        const sx = cat ? null : xs(s)[k], away = !cat && state.xType === 'time' && xName(sx) !== head ? ` (${xName(sx)})` : '';   // 자료의 날짜가 서로 다르면(월별과 분기별 등) 그 값의 날짜를 붙인다
        rows.push([s.color, s.name || '', (s.type === 'band' ? `${yFmt(s.y0[k])} ~ ${yFmt(s.y[k])}` : yFmt(s.y[k])) + away]);
      });
      if (state.tipExtra) { const ex = state.tipExtra(p.at, xv); if (ex) rows.push([null, '', ex]); }
    }
    if (!rows.length) { tip.hidden = true; return; }
    mount(tip, h('div', { class: 'tip-h' }, head), rows.map(([c, n, v]) => h('div', { class: 'tip-r' }, c ? h('i', { class: 'sw', style: { background: col(c) } }) : null, h('span', null, n), h('b', null, v))));
    tip.hidden = false; const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.max(4, Math.min(r.width - tw - 4, mx + 14 + tw > r.width ? mx - tw - 14 : mx + 14))}px`; tip.style.top = `${Math.max(4, Math.min(r.height - th - 4, my - th - 10 < 0 ? my + 14 : my - th - 10))}px`;
  }

  function buildTable() {
    const S = series().filter((s) => s.type !== 'scatter'), sc = series().filter((s) => s.type === 'scatter');
    if (sc.length && !S.length) return table({ columns: [{ key: 'label', label: '이름' }, { key: 'x', label: state.xLabel || 'x', align: 'r' }, { key: 'y', label: state.yLabel || 'y', align: 'r' }], rows: sc.flatMap((s) => s.points.map((p) => ({ label: p.label || s.name || '', x: geo ? geo.xFmt(p.x) : p.x, y: geo ? geo.yFmt(p.y) : p.y }))), maxHeight: 260 });
    if (!S.length || !geo) return h('div', null);
    const all = geo.cat ? state.categories.map((c, i) => ({ x: i, idx: S.map(() => i) })) : unionX(S.map(xs)), n = all.length, rows = all.slice(-500).reverse(), time = state.xType === 'time';
    const xl = (r) => (geo.cat ? String(state.categories[r.x]) : time ? fmt.bar(r.x, state.off || 0, geo.x1 - geo.x0 < DAY * 5) : geo.xFmt(r.x));
    const yl = (s, i) => (i < 0 || !isNum(s.y[i]) ? '-' : s.type === 'band' ? `${geo.yFmt(s.y0[i])} ~ ${geo.yFmt(s.y[i])}` : geo.yFmt(s.y[i]));
    return h('div', null, n > 500 ? h('p', { class: 'note' }, `${time ? '최근' : '뒤쪽'} 500행만 보여 줍니다(전체 ${n}행).`) : null,
      table({ columns: [{ key: 'x', label: state.xLabel || (time ? '시각' : '항목'), render: xl }, ...S.map((s, j) => ({ key: `s${j}`, label: s.name || '값', align: 'r', render: (r) => yl(s, r.idx[j]) }))], rows, maxHeight: 260 }));
  }

  const tblText = () => (tableEl.hidden ? '표로 보기' : '표 닫기'), tblName = () => `${tblText()}${state.title ? `: ${state.title}` : ''}`;
  function legend() {
    const S = series().filter((s) => s.name && !s.noLegend), show = state.legend === true || (state.legend !== false && S.length >= 2);
    const btn = state.table === false ? null : h('button', { class: 'btn xs ghost', type: 'button', dataset: { plot: state.title || '' }, 'aria-expanded': String(!tableEl.hidden), 'aria-label': tblName(), onclick: () => { tableEl.hidden = !tableEl.hidden; btn.setAttribute('aria-expanded', String(!tableEl.hidden)); btn.setAttribute('aria-label', tblName()); btn.textContent = tblText(); if (!geo) draw(); if (!tableEl.hidden) mount(tableEl, buildTable()); } }, tblText());
    mount(legendEl, show ? S.map((s) => h('span', { class: 'chip' }, h('i', { class: `sw ${s.type === 'band' ? 'band' : ''}`, style: { background: col(s.color) } }), s.name)) : null, h('span', { class: 'grow' }), btn);
  }
  canvas.addEventListener('pointermove', hover); canvas.addEventListener('pointerdown', hover);
  // 손가락으로 눌렀을 때는 떼자마자 사라지지 않게 잠깐 남겨 둔다
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'touch') { clearTimeout(tipTimer); tipTimer = setTimeout(() => { tip.hidden = true; }, 4000); } else tip.hidden = true; });
  root.append(legendEl, box, tableEl); legend(); const join = live(root, draw, () => { if (drawn !== sizeKey()) drawSoon(draw); });   // 크기가 그대로면 다시 그리지 않는다(만든 직후에도 알림이 한 번 온다)
  root.update = (next) => { const had = legendEl.contains(document.activeElement); state = { ...state, ...next }; if (next.title) canvas.setAttribute('aria-label', next.title); join(); legend(); if (had) { const b = legendEl.querySelector('button'); if (b) b.focus(); } draw(); if (!tableEl.hidden) mount(tableEl, buildTable()); };
  drawSoon(draw);
  return root;
}

// 자판으로 격자를 다닐 때 다음 칸: 화살표는 한 칸, Home·End 는 줄의 처음·끝, Ctrl(⌘)과 함께면 표의 처음·끝. 움직이는 글쇠가 아니면 null
export function gridMove(key, i, j, R, C, ctrl = false) {
  const go = (a, b) => [Math.max(0, Math.min(R - 1, a)), Math.max(0, Math.min(C - 1, b))];
  return key === 'ArrowUp' ? go(i - 1, j) : key === 'ArrowDown' ? go(i + 1, j) : key === 'ArrowLeft' ? go(i, j - 1) : key === 'ArrowRight' ? go(i, j + 1) : key === 'Home' ? go(ctrl ? 0 : i, 0) : key === 'End' ? go(ctrl ? R - 1 : i, C - 1) : null;
}

// 색 격자(표로 만든 히트맵). scale: 'diverging'(0 기준 오르내림) | 'sequential'
// 자판: Tab 으로 격자에 한 번 들어와 화살표로 칸을 옮기고, 누를 수 있는 격자(onCell)면 Enter 나 빈칸으로 누른다. 칸의 글은 화면 읽기 프로그램이 읽는다.
export function heatGrid({ rows, cols, values, format = (v) => fmt.num(v, 2), scale = 'diverging', max = null, min = null, mid = 0, corner = '', title = null, mark = null, onCell = null, cellTitle = null }) {
  const flat = values.flat().filter(isNum), mx = max != null ? max : Math.max(1e-12, ...flat.map((v) => Math.abs(v - mid))), lo = min != null ? min : Math.min(...flat), hi = max != null ? max : Math.max(...flat);
  const el = h('div', { class: 'tbl-wrap' }), marked = (i, j) => !!mark && mark[0] === i && mark[1] === j; let cells = [], cur = [0, 0];
  if (mark && values[mark[0]] && isNum(values[mark[0]][mark[1]])) cur = [mark[0], mark[1]];
  const text = (i, j, v) => `${!isNum(v) ? `${rows[i]} / ${cols[j]}: 값 없음` : cellTitle ? cellTitle(i, j, v) : `${rows[i]} / ${cols[j]}: ${format(v)}`}${onCell && isNum(v) ? ' · 누르면 적용' : ''}`;
  const move = (i, j, focus) => { const a = cells[cur[0]] && cells[cur[0]][cur[1]], b = cells[i] && cells[i][j]; if (!b) return; if (a) a.setAttribute('tabindex', '-1'); b.setAttribute('tabindex', '0'); cur = [i, j]; if (focus) b.focus(); };
  const keys = (e, i, j, v) => {
    const to = gridMove(e.key, i, j, rows.length, cols.length, e.ctrlKey || e.metaKey);
    if (to) { e.preventDefault(); move(to[0], to[1], true); } else if ((e.key === 'Enter' || e.key === ' ') && onCell && isNum(v)) { e.preventDefault(); onCell(i, j, v); }
  };
  const draw = () => {
    const had = el.contains(document.activeElement);
    cells = values.map((r, i) => cols.map((c, j) => {
      const v = r[j], on = isNum(v), t = text(i, j, v), bg = !on ? null : scale === 'diverging' ? divergingColor(v - mid, mx) : sequentialColor(v, lo, hi);
      return h('td', { style: on ? { background: bg, color: inkOn(bg) } : null, class: on ? `${marked(i, j) ? 'mark' : ''}${onCell ? ' click' : ''}` : 'na', title: on ? t : null, 'aria-label': t, 'aria-selected': marked(i, j) ? 'true' : null, tabindex: i === cur[0] && j === cur[1] ? '0' : '-1',
        onclick: onCell && on ? () => { move(i, j, false); onCell(i, j, v); } : null, onfocus: () => move(i, j, false), onkeydown: (e) => keys(e, i, j, v) }, on ? format(v) : '');
    }));
    mount(el, h('table', { class: 'heat', role: 'grid', 'aria-label': title, 'aria-readonly': 'true' }, title ? h('caption', null, title) : null,
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, corner), cols.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', null, rows.map((r, i) => h('tr', null, h('th', { scope: 'row' }, r), cells[i])))));
    if (had) move(cur[0], cur[1], true);
  };
  draw(); live(el, draw, () => {}); return el;   // 격자는 크기가 바뀌어도 새로 만들 것이 없다
}

// 트리맵의 자리 나누기: 넓이는 size 에 비례하고 칸은 되도록 정사각형에 가깝게(squarified). [{ d, x, y, w, h }] 를 큰 것부터 돌려준다
export function squarify(items, W, H) {
  const data = items.filter((d) => d.size > 0).sort((a, b) => b.size - a.size), tot = data.reduce((s, d) => s + d.size, 0), k = (W * H) / tot, out = [];
  let rect = { x: 0, y: 0, w: W, h: H }, row = [];
  const worst = (r, side) => { const s = r.reduce((a, d) => a + d.a, 0), mx = Math.max(...r.map((d) => d.a)), mn = Math.min(...r.map((d) => d.a)); return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  const flush = () => {
    const s = row.reduce((a, d) => a + d.a, 0);
    if (rect.w >= rect.h) { const cw = s / rect.h; let y = rect.y; for (const d of row) { const hh = d.a / cw; out.push({ d: d.d, x: rect.x, y, w: cw, h: hh }); y += hh; } rect = { x: rect.x + cw, y: rect.y, w: rect.w - cw, h: rect.h }; }
    else { const rh = s / rect.w; let x = rect.x; for (const d of row) { const ww = d.a / rh; out.push({ d: d.d, x, y: rect.y, w: ww, h: rh }); x += ww; } rect = { x: rect.x, y: rect.y + rh, w: rect.w, h: rect.h - rh }; }
    row = [];
  };
  for (const d of data) { const it = { d, a: d.size * k }, side = Math.min(rect.w, rect.h); if (row.length && worst([...row, it], side) > worst(row, side)) flush(); row.push(it); }
  if (row.length) flush();
  return out;
}
// 화살표 쪽에 있는 칸 가운데 가장 가까운 칸의 번호(없으면 -1). 옆으로 벗어난 만큼은 두 배로 멀게 친다
export function tileMove(key, rects, i) {
  const c = rects[i], hz = key === 'ArrowLeft' || key === 'ArrowRight', back = key === 'ArrowLeft' || key === 'ArrowUp'; let best = -1, bs = Infinity;
  if (!c || !(hz || key === 'ArrowUp' || key === 'ArrowDown')) return -1;
  rects.forEach((r, k) => {
    const gap = hz ? (back ? c.x - (r.x + r.w) : r.x - (c.x + c.w)) : back ? c.y - (r.y + r.h) : r.y - (c.y + c.h); if (k === i || gap < -0.5) return;
    const side = hz ? Math.max(0, r.y - (c.y + c.h), c.y - (r.y + r.h)) : Math.max(0, r.x - (c.x + c.w), c.x - (r.x + r.w)), mid = hz ? Math.abs(r.y + r.h / 2 - c.y - c.h / 2) : Math.abs(r.x + r.w / 2 - c.x - c.w / 2);
    const score = gap + 2 * side + mid * 0.01 + (side > 0 || (hz ? Math.min(r.y + r.h, c.y + c.h) - Math.max(r.y, c.y) : Math.min(r.x + r.w, c.x + c.w) - Math.max(r.x, c.x)) < 0.5 ? 1000 : 0); if (score < bs) { bs = score; best = k; }   // 나란히 닿아 있는 칸을 먼저
  });
  return best;
}

// 트리맵. items: [{label, sub, size, value, title, onClick}]  색은 value 의 오르내림(max 기준)
// 자판: Tab 으로 한 번 들어와 화살표로 옆 칸, Home·End 로 가장 큰·작은 칸, 누를 수 있는 칸이면 Enter 로 누른다.
export function treemap({ items, height = 380, max = 0.05, format = (v) => fmt.spct(v), title = null }) {
  const el = h('div', { class: 'treemap', role: 'group', 'aria-label': title || '색 칸 지도(화살표로 칸을 옮깁니다)', style: { height: `${height}px` } }); let cur = null, drawn = '';
  const draw = () => {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return; drawn = `${W}x${H}`;
    const had = el.contains(document.activeElement), tiles = squarify(items, W, H); if (!tiles.length) { mount(el); return; }
    if (!tiles.some((t) => t.d === cur)) cur = tiles[0].d;
    const nodes = tiles.map(({ d, x, y, w, h: hh }, i) => {
      const bg = divergingColor(d.value, max), big = w > 64 && hh > 38, mid = w > 40 && hh > 20, t = d.title || `${d.label} ${isNum(d.value) ? format(d.value) : '값 없음'}`;
      return h(d.onClick ? 'button' : 'div', { class: 'tile', type: d.onClick ? 'button' : null, role: d.onClick ? null : 'img', title: t, 'aria-label': t, tabindex: d === cur ? '0' : '-1', onclick: d.onClick || null, onfocus: () => move(i, false), onkeydown: (e) => keys(e, i),
        style: { left: `${x + 1}px`, top: `${y + 1}px`, width: `${Math.max(0, w - 2)}px`, height: `${Math.max(0, hh - 2)}px`, background: bg, color: inkOn(bg) } },
      mid ? h('span', { class: 'tile-l', style: { fontSize: `${Math.max(10, Math.min(20, w / 7))}px` } }, d.label) : null, mid ? h('span', { class: 'tile-v' }, isNum(d.value) ? format(d.value) : '-') : null, big && d.sub ? h('span', { class: 'tile-s' }, d.sub) : null);
    });
    const move = (i, focus) => { const a = tiles.findIndex((t) => t.d === cur); if (a >= 0) nodes[a].setAttribute('tabindex', '-1'); nodes[i].setAttribute('tabindex', '0'); cur = tiles[i].d; if (focus) nodes[i].focus(); };
    const keys = (e, i) => { const k = e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : tileMove(e.key, tiles, i); if (/^Arrow|^Home$|^End$/.test(e.key)) e.preventDefault(); if (k >= 0) move(k, true); };
    mount(el, nodes); if (had) move(tiles.findIndex((t) => t.d === cur), true);
  };
  live(el, draw, () => { if (drawn !== `${el.clientWidth}x${el.clientHeight}`) drawSoon(draw); }); drawSoon(draw); return el;
}

// 작은 추이선(색은 방향을 따른다. 숫자는 옆에 따로 적는다)
export function spark(values, { w = 96, h: hh = 28, flat = false } = {}) {
  const v = (values || []).filter(isNum), ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', w); svg.setAttribute('height', hh); svg.setAttribute('viewBox', `0 0 ${w} ${hh}`); svg.setAttribute('class', 'spark'); svg.setAttribute('aria-hidden', 'true');
  if (v.length < 2) return svg;
  const lo = Math.min(...v), hi = Math.max(...v), sx = (w - 2) / (v.length - 1), sy = hi > lo ? (hh - 4) / (hi - lo) : 0;
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', v.map((x, i) => `${i ? 'L' : 'M'}${(1 + i * sx).toFixed(1)},${(hh - 2 - (x - lo) * sy).toFixed(1)}`).join(''));
  path.setAttribute('fill', 'none'); path.setAttribute('stroke-width', '1.6'); path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('stroke', flat ? 'var(--s1)' : v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)'); svg.append(path); return svg;
}

// 가로 막대 목록. items: [{label, value, text, color}]  (비중·기여도 표시에)
export function barList(items, { max = null, color: c = '--s1', format = (v) => fmt.pct(v, 1), labelWidth = 110 } = {}) {
  const mx = max != null ? max : Math.max(1e-12, ...items.map((i) => Math.abs(i.value) || 0));
  return h('div', { class: 'barlist' }, items.map((it) => h('div', { class: 'bl-row' }, h('span', { class: 'bl-l', style: { width: `${labelWidth}px` }, title: it.label }, it.label),
    h('span', { class: 'bl-track' }, h('i', { class: 'bl-bar', style: { width: `${Math.max(0, Math.min(100, (Math.abs(it.value) / mx) * 100))}%`, background: col(it.color || c) } })), h('span', { class: 'bl-v' }, it.text != null ? it.text : format(it.value)))));
}

// 두 쪽 비중 막대(강세 근거 대 약세 근거)
export function splitBar(leftShare, { left = '강세', right = '약세' } = {}) {
  const p = isNum(leftShare) ? Math.max(0, Math.min(1, leftShare)) : 0.5;
  return h('div', { class: 'split' }, h('div', { class: 'split-l' }, h('i', { class: 'tri up' }, '▲'), `${left} ${isNum(leftShare) ? fmt.pct(p, 0) : '-'}`),
    h('div', { class: 'split-track', role: 'img', 'aria-label': isNum(leftShare) ? `${left} ${fmt.pct(p, 0)}, ${right} ${fmt.pct(1 - p, 0)}` : '셀 근거가 없음' }, h('i', { class: 'split-a', style: { width: `calc(${p * 100}% - 1px)` } }), h('i', { class: 'split-b', style: { width: `calc(${(1 - p) * 100}% - 1px)` } })),
    h('div', { class: 'split-r' }, `${right} ${isNum(leftShare) ? fmt.pct(1 - p, 0) : '-'}`, h('i', { class: 'tri down' }, '▼')));
}

// 눈금 막대(값이 범위 어디쯤인지)
export function meter(value, min, max, { label = '', text = null, zones = null } = {}) {
  const p = isNum(value) ? Math.max(0, Math.min(1, (value - min) / (max - min))) : null;
  return h('div', { class: 'meter', title: label }, h('div', { class: 'meter-track' }, zones ? zones.map((z) => h('i', { class: 'meter-zone', style: { left: `${((z.from - min) / (max - min)) * 100}%`, width: `${((z.to - z.from) / (max - min)) * 100}%`, background: col(z.color) } })) : null,
    p == null ? null : h('i', { class: 'meter-dot', style: { left: `${p * 100}%` } })), h('div', { class: 'meter-t' }, text != null ? text : fmt.num(value, 1)));
}
