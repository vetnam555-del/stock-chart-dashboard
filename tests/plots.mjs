// 그림 부품(ui/plots.js)의 검산: 시간축 눈금, 가리킨 자리의 값, 표로 보기, 트리맵의 자리와 자판 이동, 색 격자의 자판, 버린 그림 치우기. 실행: jsc -m tests/plots.mjs
// 화면이 없는 곳에서 도므로 간단한 가짜 문서와, 그린 글자를 적어 두는 가짜 캔버스를 쓴다.
const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ---------------------------------------------------------------- 가짜 문서
class FakeNode {
  constructor(tag) { this.tagName = tag; this.kids = []; this.parent = null; this.attrs = {}; this.dataset = {}; this.on = {}; this.clientWidth = 600; this.clientHeight = 240; this.offsetWidth = 80; this.offsetHeight = 40; this.style = { setProperty() {} }; this.hidden = false; this.classList = { contains: () => false, add() {}, remove() {}, toggle() {} }; }
  append(...k) { for (const x of k) { x.parent = this; this.kids.push(x); } }
  get firstChild() { return this.kids[0] || null; } removeChild(x) { x.parent = null; this.kids = this.kids.filter((y) => y !== x); }
  get isConnected() { let p = this; while (p.parent) p = p.parent; return p === body; }
  contains(x) { for (let p = x; p; p = p.parent) if (p === this) return true; return false; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'hidden') this.hidden = true; } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(k, f) { (this.on[k] = this.on[k] || []).push(f); }
  fire(k, e = {}) { const ev = { type: k, target: this, currentTarget: this, stopped: false, preventDefault() { this.stopped = true; }, ...e }; for (const f of this.on[k] || []) f(ev); return ev; }
  focus() { document.activeElement = this; this.fire('focus'); }
  all(tag) { return this.kids.flatMap((x) => [...(x.tagName === tag ? [x] : []), ...x.all(tag)]); } querySelector(t) { return this.all(t)[0] || null; } querySelectorAll() { return []; }
  set textContent(v) { this.kids = [Object.assign(new FakeNode('#text'), { data: v })]; } get textContent() { return this.data !== undefined ? this.data : this.kids.map((x) => x.textContent).join(''); }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
  getContext() { const c = (this.ctx = { texts: [], fillText: (t, x) => c.texts.push([t, x]), measureText: (t) => ({ width: String(t).length * 6 }) }); for (const m of ['setTransform', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'save', 'restore', 'rect', 'clip', 'closePath', 'setLineDash', 'arc', 'roundRect']) c[m] = () => {}; return c; }
}
const body = new FakeNode('body'), win = {}, frames = [], watchers = new Set();
Object.assign(globalThis, { Node: FakeNode, clearTimeout() {}, document: { createElement: (t) => new FakeNode(t), createTextNode: (d) => Object.assign(new FakeNode('#text'), { data: d }), documentElement: new FakeNode('html'), body, activeElement: null },
  window: { devicePixelRatio: 1, addEventListener: (k, f) => { (win[k] = win[k] || []).push(f); }, removeEventListener: (k, f) => { win[k] = (win[k] || []).filter((x) => x !== f); } },
  getComputedStyle: () => ({ getPropertyValue: () => '#808080' }), requestAnimationFrame: (f) => frames.push(f), ResizeObserver: class { constructor(f) { this.f = f; } observe(x) { this.x = x; watchers.add(this); } disconnect() { watchers.delete(this); } } });
const paint = () => { while (frames.length) frames.shift()(); }, put = (x) => { body.append(x); paint(); return x; };

const run = async () => {
  const P = await import('../web/js/ui/plots.js'), U = (...a) => Date.UTC(a[0], a[1] - 1, a[2] || 1, a[3] || 0, a[4] || 0) / 1000, DAY = 86400;
  const iso = (v, off = 0) => new Date((v + off) * 1000).toISOString().slice(0, 16);

  // ---- 시간축 눈금
  const y5 = P.timeTicks(U(2021, 12, 10), U(2026, 12, 9), 0, 480); eq('다섯 해: 해마다 한 번, 1월 1일 자리에', y5.map((t) => [t.label, iso(t.v)]), [2022, 2023, 2024, 2025, 2026].map((y) => [String(y), `${y}-01-01T00:00`]));
  const wide = P.timeTicks(U(2021, 12, 10), U(2026, 12, 9), 0, 1240), labels = wide.map((t) => t.label);
  check('넓은 그림에서도 같은 해가 두 번 나오지 않고 사이는 달 이름', [2022, 2023, 2024, 2025, 2026].every((y) => labels.filter((l) => l === String(y)).length === 1) && labels.includes('7월'), labels);
  eq('한 해: 첫 눈금에 해를 붙이고 해가 바뀌면 연도', P.timeTicks(U(2025, 10, 15), U(2026, 10, 14), 0, 340).map((t) => t.label), ['26년 1월', '4월', '7월', '10월'].map((x, i) => (i ? x : '2026')));
  eq('한 해(10월에서 시작)', P.timeTicks(U(2025, 9, 15), U(2026, 9, 14), 0, 340).map((t) => [t.label, iso(t.v).slice(0, 10)]), [['25년 10월', '2025-10-01'], ['2026', '2026-01-01'], ['4월', '2026-04-01'], ['7월', '2026-07-01']]);
  const wk = P.timeTicks(U(2025, 12, 3), U(2026, 1, 20), 0, 500); check('한 달 남짓: 월요일마다, 해가 바뀐 첫 눈금에는 연도', wk.every((t) => new Date(t.v * 1000).getUTCDay() === 1) && wk.map((t) => t.label).join() === '12/8,12/15,12/22,12/29,2026/1/5,1/12,1/19', wk.map((t) => t.label));
  const NY = -18000, d2 = P.timeTicks(U(2026, 11, 12, 14, 30), U(2026, 11, 13, 21), NY, 500); check('이틀 치 분봉: 날이 바뀌는 자정(현지)에는 날짜', d2.some((t) => t.label === '11/13' && iso(t.v, NY) === '2026-11-13T00:00') && d2.every((t) => /^(\d\d:\d\d|11\/13)$/.test(t.label)), d2);
  let bad = []; const spans = [3600, 6 * 3600, DAY, 3 * DAY, 9 * DAY, 40 * DAY, 100 * DAY, 200 * DAY, 400 * DAY, 900 * DAY, 2000 * DAY, 5000 * DAY, 20000 * DAY];
  for (const span of spans) for (const pw of [240, 380, 700, 1300]) for (const off of [0, 32400, -18000]) { const a = U(2003, 5, 17, 7, 13), t = P.timeTicks(a, a + span, off, pw), gap = Math.min(...t.slice(1).map((x, i) => ((x.v - t[i].v) * pw) / span)); if (!(t.length >= 1 && t.every((x) => x.v >= a && x.v <= a + span) && (t.length < 2 || gap >= 40) && t.slice(1).every((x, i) => x.label !== t[i].label))) bad.push([span / DAY, pw, off, t.length, gap]); }
  eq('어느 기간·너비에서도 눈금이 범위 안에 있고, 이름표가 겹치지 않고, 이어서 되풀이되지 않음', bad, []);
  eq('길이가 없는 범위', P.timeTicks(5, 5), []);

  // ---- 가리킨 자리의 값: 매수·매도처럼 가로 범위가 다른 두 선
  const bid = [98, 99, 100], ask = [100.01, 101, 102];
  eq('매도 쪽을 가리키면 매도만', P.pickAt([bid, ask], 101.2), { x: 101, ref: 1, at: 1, idx: [-1, 1] }); eq('가운데에서도 한쪽만', [P.pickAt([bid, ask], 100.004).idx, P.pickAt([bid, ask], 100.007).idx], [[2, -1], [-1, 0]]);
  eq('범위가 같으면 다른 배열이어도 함께', P.pickAt([[1, 2, 3], [1, 2, 3]], 2.2).idx, [1, 1]); eq('자료가 없으면 없음', P.pickAt([[], []], 1), null);
  eq('표의 줄: 가로 값을 모두 모으고 없는 쪽은 빈칸', P.unionX([[1, 2], [2, 3]]), [{ x: 1, idx: [0, -1] }, { x: 2, idx: [1, 0] }, { x: 3, idx: [-1, 1] }]);

  // ---- 진짜 그림으로: 호가 깊이
  const depth = put(P.xyPlot({ xType: 'linear', yZero: true, title: '깊이', xLabel: '가격', xFormat: (v) => v.toFixed(2), yFormat: (v) => v.toFixed(1), series: [{ name: '매수 누적', type: 'area', x: bid, y: [6, 3, 1] }, { name: '매도 누적', type: 'area', x: ask, y: [2, 4, 8] }] }));
  const cv = depth.all('canvas')[0], tip = cv.parent.kids[1], move = (f, type) => { cv.fire('pointermove', { clientX: 600 * f, clientY: 50 }); return tip.textContent; };
  check('오른쪽 끝: 매도 호가와 매도 누적만', /102\.00/.test(move(0.97)) && /매도 누적8\.0/.test(tip.textContent) && !/매수/.test(tip.textContent), tip.textContent); check('왼쪽: 매수만', /매수 누적6\.0/.test(move(0.08)) && !/매도/.test(tip.textContent), tip.textContent);
  const btn = depth.all('button')[0]; btn.fire('click'); const rows = depth.all('tr').slice(1).map((r) => r.all('td').map((x) => x.textContent));
  eq('표로 보기: 가격마다 제 쪽 누적만', rows, [['102.00', '-', '8.0'], ['101.00', '-', '4.0'], ['100.01', '-', '2.0'], ['100.00', '1.0', '-'], ['99.00', '3.0', '-'], ['98.00', '6.0', '-']]); check('표 단추의 이름에 그림 이름', btn.getAttribute('aria-label') === '표 닫기: 깊이' && btn.getAttribute('aria-expanded') === 'true');
  cv.fire('pointerleave', { pointerType: 'mouse' }); check('마우스가 나가면 값 상자를 감춤', tip.hidden === true);
  // ---- 가로선의 이름(전체 평균 등): 막대를 그린 뒤 바탕 상자를 깔고 그 안에 적는다
  const ops = [], plainCtx = FakeNode.prototype.getContext; FakeNode.prototype.getContext = function () { const c = plainCtx.call(this); c.fillRect = (...r) => ops.push(['box', ...r]); c.fill = () => ops.push(['bar']); const t = c.fillText; c.fillText = (w, x, y) => { ops.push([w, x, y]); t(w, x, y); }; return c; };
  for (const [label, y, mean] of [['막대에 가린 선', [1, 2, 3], 2.5], ['맨 위에 붙은 선', [1, 2, 3], 3]]) {
    ops.length = 0; put(P.xyPlot({ xType: 'category', categories: ['가', '나', '다'], title: label, hlines: [{ y: mean, label: '전체 평균' }], series: [{ name: '값', type: 'bar', y }] }));
    const k = ops.findIndex((x) => x[0] === '전체 평균'), [, x, ty] = ops[k], box = ops[k - 1]; check(`${label}: 이름 바로 앞에 바탕 상자, 막대는 그보다 먼저`, box[0] === 'box' && box[1] <= x - 30 && box[1] + box[3] >= x && box[2] <= ty - 6 && box[2] + box[4] >= ty + 6 && box[2] >= 0 && ops.slice(k).every((o) => o[0] !== 'bar') && ops.slice(0, k).some((o) => o[0] === 'bar'), ops.slice(k - 2, k + 1));
  }
  FakeNode.prototype.getContext = plainCtx;
  // ---- 날짜가 다른 두 선: 값의 날짜를 붙인다
  const mix = put(P.xyPlot({ xType: 'time', yFormat: (v) => String(v), series: [{ name: '달', x: [U(2026, 1), U(2026, 2), U(2026, 3), U(2026, 4)], y: [1, 2, 3, 4] }, { name: '분기', x: [U(2026, 1), U(2026, 4)], y: [10, 40] }] })), mc = mix.all('canvas')[0]; mc.fire('pointermove', { clientX: 32 + (568 * 59) / 90, clientY: 50 });
  check('다른 달의 값에는 그 달의 날짜를 붙임', /2026-03-01/.test(mc.parent.kids[1].textContent) && /40 \(2026-04-01\)/.test(mc.parent.kids[1].textContent), mc.parent.kids[1].textContent);
  // ---- 그린 글자: 다섯 해 그림의 가로축
  const ts = []; for (let t = U(2021, 12, 10); t <= U(2026, 12, 9); t += 7 * DAY) ts.push(t);
  const eqp = put(P.xyPlot({ xType: 'time', yFormat: () => '0', series: [{ x: ts, y: ts.map((_, i) => i % 7) }] })), drawn = eqp.all('canvas')[0].ctx.texts.filter((x) => /^20\d\d$/.test(x[0])), left = 32, pw = 600 - left - 14;
  check('연도 글자가 그해 1월 1일 자리에', drawn.length === 5 && drawn.every(([y, x]) => Math.abs(x - (left + ((U(Number(y), 1) - ts[0]) / (ts[ts.length - 1] - ts[0])) * pw)) < 0.01), drawn);
  // ---- 항목 축
  const cat = put(P.xyPlot({ xType: 'category', categories: ['가', '나'], yFormat: (v) => String(v), series: [{ name: '값', type: 'bar', y: [1, null] }], tipExtra: (i) => `${i}번` })), cc = cat.all('canvas')[0]; cc.fire('pointermove', { clientX: 200, clientY: 50 }); check('항목 그림: 가리킨 항목의 값', cc.parent.kids[1].textContent === '가값10번', cc.parent.kids[1].textContent);

  // ---- 색 격자의 자판
  eq('격자 이동', [['ArrowUp', 0, 1], ['ArrowDown', 0, 1], ['ArrowLeft', 1, 0], ['ArrowRight', 1, 2], ['Home', 1, 2], ['End', 0, 0]].map(([k, i, j]) => P.gridMove(k, i, j, 2, 3)), [[0, 1], [1, 1], [1, 0], [1, 2], [1, 0], [0, 2]]);
  eq('Ctrl 과 함께면 표의 처음과 끝, 다른 글쇠는 그대로', [P.gridMove('Home', 1, 2, 2, 3, true), P.gridMove('End', 0, 0, 2, 3, true), P.gridMove('a', 0, 0, 2, 3)], [[0, 0], [1, 2], null]);
  const hit = [], grid = put(P.heatGrid({ rows: ['5', '10'], cols: ['20', '60'], values: [[0.1, 0.2], [NaN, -0.1]], format: (v) => v.toFixed(1), title: '지도', mark: [0, 1], onCell: (i, j, v) => hit.push([i, j, v]) })), cells = () => grid.all('td'), stops = () => cells().map((c) => c.getAttribute('tabindex'));
  eq('Tab 으로 멈추는 칸은 하나(테두리 친 칸)', stops(), ['-1', '0', '-1', '-1']); eq('칸의 글', cells().map((c) => c.getAttribute('aria-label')), ['5 / 20: 0.1 · 누르면 적용', '5 / 60: 0.2 · 누르면 적용', '10 / 20: 값 없음', '10 / 60: -0.1 · 누르면 적용']); check('표가 격자로 읽힘', grid.all('table')[0].getAttribute('role') === 'grid' && grid.all('th').filter((x) => x.getAttribute('scope') === 'row').length === 2);
  cells()[1].focus(); const ev = cells()[1].fire('keydown', { key: 'ArrowDown' }); check('아래 화살표로 옮기고 화면은 구르지 않음', document.activeElement === cells()[3] && ev.stopped && stops().join() === '-1,-1,-1,0', stops()); cells()[3].fire('keydown', { key: 'Enter' }); cells()[3].fire('keydown', { key: 'ArrowLeft' }); document.activeElement.fire('keydown', { key: ' ' }); cells()[0].fire('click'); eq('Enter·누르기는 값이 있는 칸에서만', hit, [[1, 1, -0.1], [0, 0, 0.1]]);
  cells()[0].focus(); (win['sd:theme'] || []).forEach((f) => f()); check('테마가 바뀌어 다시 그려도 초점이 같은 칸에 남음', document.activeElement === cells()[0] && grid.contains(document.activeElement));
  check('누를 수 없는 격자도 화살표로 읽을 수 있음', (() => { const g = put(P.heatGrid({ rows: ['a'], cols: ['b', 'c'], values: [[1, 2]] })), c = g.all('td'); c[0].focus(); c[0].fire('keydown', { key: 'ArrowRight' }); return document.activeElement === c[1] && !/누르면/.test(c[1].getAttribute('aria-label')); })());

  // ---- 트리맵
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  let lost = [], area = 0; for (let k = 0; k < 30; k++) {
    const n = 2 + Math.floor(rnd() * 40), items = Array.from({ length: n }, (_, i) => ({ id: i, size: k % 2 ? 1 : 0.05 + rnd() ** 3 * 10 })), W = 300 + rnd() * 900, H = 200 + rnd() * 300, R = P.squarify(items, W, H), tot = items.reduce((s, x) => s + x.size, 0);
    for (const r of R) area = Math.max(area, Math.abs((r.w * r.h) / (W * H) - r.d.size / tot)); if (R.some((r) => r.x < -1e-6 || r.y < -1e-6 || r.x + r.w > W + 1e-6 || r.y + r.h > H + 1e-6)) lost.push(['밖', k]);
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (Math.min(R[a].x + R[a].w, R[b].x + R[b].w) - Math.max(R[a].x, R[b].x) > 1e-6 && Math.min(R[a].y + R[a].h, R[b].y + R[b].h) - Math.max(R[a].y, R[b].y) > 1e-6) lost.push(['겹침', k]);
    const seen = new Set([0]), q = [0]; while (q.length) { const i = q.pop(); for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) { const j = P.tileMove(key, R, i); if (j >= 0 && !seen.has(j)) { seen.add(j); q.push(j); } } } if (seen.size !== n) lost.push(['못 감', k, n, seen.size]);
  }
  check('칸의 넓이는 크기에 비례', area < 1e-9, String(area)); eq('칸이 밖으로 나가거나 겹치지 않고, 화살표만으로 모든 칸에 갈 수 있음', lost, []);
  const sq = [{ x: 0, y: 0, w: 10, h: 20 }, { x: 10, y: 0, w: 10, h: 10 }, { x: 10, y: 10, w: 10, h: 10 }]; eq('옆 칸', [P.tileMove('ArrowRight', sq, 0), P.tileMove('ArrowLeft', sq, 2), P.tileMove('ArrowUp', sq, 2), P.tileMove('ArrowDown', sq, 0), P.tileMove('x', sq, 0)], [1, 0, 1, -1, -1]);
  const went = [], tm = put(P.treemap({ items: [{ label: '작은', size: 1, value: 0.01, onClick: () => went.push('작은') }, { label: '큰', size: 3, value: -0.02, onClick: () => went.push('큰') }] })), tb = tm.all('button');
  eq('트리맵의 Tab 자리와 이름', tb.map((b) => [b.getAttribute('tabindex'), b.getAttribute('aria-label')]), [['0', '큰 -2.00%'], ['-1', '작은 +1.00%']]); tb[0].focus(); tb[0].fire('keydown', { key: 'End' }); check('End 로 가장 작은 칸', document.activeElement === tb[1]);

  // ---- 크기가 그대로면 다시 그리지 않는다(만든 직후에도 크기 알림이 한 번 온다)
  { const p = put(P.xyPlot({ series: [{ y: [1, 2] }] })), c = p.all('canvas')[0], first = c.ctx, ring = () => { for (const w of [...watchers]) if (w.x === p) w.f(); paint(); }; ring(); check('크기가 그대로면 그대로 둠', c.ctx === first); c.parent.clientWidth = 700; ring(); check('크기가 바뀌면 다시 그림', c.ctx !== first && c.width === 700);
    const g = put(P.heatGrid({ rows: ['a'], cols: ['b'], values: [[1]] })), cell = g.all('td')[0]; for (const w of [...watchers]) if (w.x === g) w.f(); check('색 격자는 크기가 바뀌어도 칸을 새로 만들지 않음', g.all('td')[0] === cell); body.removeChild(p); body.removeChild(g); }
  { // 그림 하나가 잘못돼도 줄에 선 다음 그림은 그려진다. 한 주기에 다 못 그리면 다음 주기에 이어 그린다
    const now = Date.now, was = globalThis.console; let clock = 0; Date.now = () => (clock += 6); globalThis.console = { error() {} }; const bad = P.xyPlot({ series: [{ y: [1, 2] }], yFormat: () => { throw new Error('x'); } }), more = [1, 2, 3, 4].map(() => P.xyPlot({ series: [{ y: [1, 2] }] })); body.append(bad, ...more);
    const n = () => more.filter((p) => p.all('canvas')[0].ctx).length; frames.shift()(); const a = n(); paint(); check('나눠 그리기', a < 4 && n() === 4, [a, n()]); Date.now = now; globalThis.console = was; for (const p of [bad, ...more]) body.removeChild(p); }

  // ---- 새로 그려도 보던 자리 지키기. 크롬이 새로 그리는 사이에 스크롤을 108px 옮기는 일을 흉내 낸다(실제로 잰 값)
  { const doc = globalThis.document, was = doc.scrollingElement, setting = (wide) => {
      const main = { top: wide ? 999 : 0, get scrollTop() { return this.top; }, set scrollTop(v) { if (wide) this.top = v; } }, page = { scrollTop: wide ? 0 : 999 }; doc.scrollingElement = page; const at = (y) => ({ getBoundingClientRect: () => ({ top: y() - main.scrollTop - page.scrollTop }) });
      const ctl = (o) => ({ tagName: 'INPUT', dataset: {}, getAttribute: (k) => (o.attrs || {})[k] || null, closest: () => (o.label ? { textContent: o.label + (o.hint || ''), querySelector: () => ({ textContent: o.label }) } : null), textContent: o.text || '', focus() { doc.activeElement = this; }, click() { this.clicked = true; }, ...at(() => o.y) });
      const root = { list: [], closest: () => main, contains: (x) => root.list.includes(x), querySelectorAll: (sel) => root.list.filter((x) => (/data-plot/.test(sel) ? 'plot' in x.dataset : true)), ...at(() => 300) }, box = wide ? main : page; return { ctl, root, box };
    };
    for (const wide of [true, false]) {
      const { ctl, root, box } = setting(wide), make = (y, hint) => [ctl({ label: '금액', hint, y: 900 }), ctl({ label: '금액', hint, y })]; root.list = make(1442, '100만'); doc.activeElement = root.list[1]; const before = root.list[1].getBoundingClientRect().top;
      P.keepPlace(root, () => { root.list = make(1482, '200만'); box.scrollTop -= 108; }); const el = root.list[1]; check(`${wide ? 'main' : '문서'} 스크롤: 값과 덧글이 바뀌어도 초점이 같은 칸에, 칸은 화면의 같은 자리에`, doc.activeElement === el && el.getBoundingClientRect().top === before, [before, el.getBoundingClientRect().top]);
      doc.activeElement = { tagName: 'BODY' }; const t = box.scrollTop; P.keepPlace(root, () => { box.scrollTop -= 108; }); eq('초점이 밖에 있으면 화면만 그대로', [box.scrollTop, doc.activeElement.tagName], [t, 'BODY']);
    }
    const { ctl, root } = setting(true), tab = (open) => Object.assign(ctl({ y: 400, attrs: { 'aria-expanded': String(open) } }), { dataset: { plot: '곡선' } }); root.list = [tab(true)]; P.keepPlace(root, () => { root.list = [tab(false)]; }); check("펴 둔 '표로 보기'를 다시 펴 줌", root.list[0].clicked === true); root.list = [tab(false)]; P.keepPlace(root, () => { root.list = [tab(false)]; }); check('접어 둔 것은 그대로', !root.list[0].clicked); doc.scrollingElement = was; doc.activeElement = null; }

  // ---- 버린 그림 치우기
  P.sweepPlots(); const n0 = P.livePlots(), l0 = win['sd:theme'].length; check('보이는 그림만 남아 있음', n0 === body.kids.length, [n0, body.kids.length]);
  for (let i = 0; i < 50; i++) { const p = put(P.xyPlot({ series: [{ y: [1, 2] }] })); P.sweepPlots(); body.removeChild(p); } P.sweepPlots();
  eq('쉰 번 그리고 버려도 명단·크기 알림·테마 알림이 늘지 않음', [P.livePlots(), watchers.size, win['sd:theme'].length], [n0, n0, l0]);
  for (let i = 0; i < 20; i++) { const g = P.heatGrid({ rows: ['a'], cols: ['b'], values: [[1]] }); body.append(g); P.heatGrid({ rows: ['a'], cols: ['b'], values: [[1]] }); body.removeChild(g); } const now = Date.now; Date.now = () => now() + 200000; P.sweepPlots(); Date.now = now;
  check('크기 알림이 오지 않는 가려진 탭에서도, 끝내 붙이지 않은 그림도 치움', P.livePlots() === n0 && watchers.size === n0, [P.livePlots(), watchers.size]);
  body.removeChild(depth); P.sweepPlots(); const gone = P.livePlots(); body.append(depth); depth.update({}); eq('떼었다 다시 붙여 쓰면 다시 명단에', [gone, P.livePlots(), watchers.size], [n0 - 1, n0, n0]);
  while (body.kids.length) body.removeChild(body.kids[0]); win.hashchange.forEach((f) => f()); await new Promise((go) => setTimeout(go, 0)); eq('보기를 옮기면 모두 풀림', [P.livePlots(), watchers.size], [0, 0]);
};

try { await run(); } catch (e) { fail++; fails.push(`예외 ${e && e.message} ${e && e.stack}`); }
fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
if (fail) throw new Error(`실패 ${fail}건`);   // 이 실행기의 quit(1) 은 0 으로 끝나므로 던져서 알린다
