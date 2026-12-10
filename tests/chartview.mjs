// 차트 보기의 흐름(불러오기·앞선 봉·새 날·되감기·견주기·계획 선) 검사. 화면 없이 돌리려고 아주 작은 가짜 화면과 가짜 시계를 쓴다.
// 계산 자체는 tests/chart.mjs 가 본다. 여기서는 그 계산이 맞는 자료로 불리는지, 실패한 뒤 다시 받는지 같은 이음새만 본다.
// 실행(stock_dashboard 폴더에서): jsc -m tests/chartview.mjs
const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };

// ---------------------------------------------------------------- 가짜 시계와 화면
let clock = Date.UTC(2026, 11, 10, 0, 0), ids = 0; const jobs = new Map(); Date.now = () => clock; globalThis.performance = { now: () => clock };
globalThis.setTimeout = (fn, ms = 0) => { jobs.set(++ids, { at: clock + ms, fn }); return ids; }; globalThis.setInterval = (fn, ms) => { jobs.set(++ids, { at: clock + ms, fn, every: ms }); return ids; };
globalThis.clearTimeout = globalThis.clearInterval = globalThis.cancelAnimationFrame = (id) => jobs.delete(id); globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 16);
const settle = async () => { for (let i = 0; i < 40; i++) await null; };
const pass_ = async (ms) => { const end = clock + ms; await settle(); for (;;) { let id = 0, first = null; for (const [k, j] of jobs) if (j.at <= end && (!first || j.at < first.at)) { id = k; first = j; } if (!first) break; clock = Math.max(clock, first.at); if (first.every) first.at += first.every; else jobs.delete(id); first.fn(); await settle(); } clock = end; };

class Node { }
class El extends Node {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.kids = []; this.attrs = {}; this.style = { setProperty() {} }; this.dataset = {}; this.on = {}; this.parentNode = null; this.offsetHeight = 15; this.scrollWidth = 0; this.hidden = false; this.drawn = [];
    const set = new Set(); this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, f = !set.has(c)) => (f ? set.add(c) : set.delete(c)) }; this.classes = set; }
  get clientWidth() { return this.classes.has('chart-box') ? El.width : 0; } get clientHeight() { return this.classes.has('chart-box') ? 620 : 0; }
  set className(v) { this.classes.clear(); for (const c of v.split(/\s+/)) if (c) this.classes.add(c); } get className() { return [...this.classes].join(' '); }
  get children() { return this.kids.filter((k) => k instanceof El); } get firstChild() { return this.kids[0] || null; }
  before(...a) { const p = this.parentNode; for (const k of a) { if (k.parentNode) k.parentNode.removeChild(k); k.parentNode = p; p.kids.splice(p.kids.indexOf(this), 0, k); } } after(...a) { const p = this.parentNode; for (const k of a.slice().reverse()) { if (k.parentNode) k.parentNode.removeChild(k); k.parentNode = p; p.kids.splice(p.kids.indexOf(this) + 1, 0, k); } }
  append(...a) { for (const k of a) { if (k.parentNode) k.parentNode.removeChild(k); k.parentNode = this; this.kids.push(k); } } removeChild(k) { this.kids.splice(this.kids.indexOf(k), 1); k.parentNode = null; return k; } remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  set textContent(v) { for (const k of this.kids) k.parentNode = null; this.kids = v === '' ? [] : [document.createTextNode(v)]; } get textContent() { return this.kids.map((k) => k.textContent).join(''); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; } addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); } removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((x) => x !== f); }
  fire(type, e = {}) { for (const f of this.on[type] || []) f({ type, target: this, preventDefault() {}, pointerType: 'mouse', ...e }); } focus() { document.activeElement = this; } contains(x) { for (; x; x = x.parentNode) if (x === this) return true; return false; }
  all(test) { const r = []; const go = (x) => { for (const k of x.children) { if (test(k)) r.push(k); go(k); } }; go(this); return r; } querySelectorAll(s) { return this.all((x) => (s[0] === '.' ? x.classes.has(s.slice(1)) : s[0] === '#' ? x.attrs.id === s.slice(1) : x.tagName === s.toUpperCase())); } querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  getBoundingClientRect() { return { left: 0, top: 0, width: El.width, height: 620 }; } setPointerCapture() {} releasePointerCapture() {}
  getContext() { const el = this; return this.ctx || (this.ctx = new Proxy({}, { get: (o, k) => (k === 'measureText' ? (s) => ({ width: String(s).length * 7 }) : k === 'fillRect' && !el.attrs.over ? () => {} : k === 'fillText' ? (s, x, y) => el.drawn.push({ s: String(s), x, y }) : k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } })); }
}
El.width = 1200; globalThis.Node = Node;
globalThis.document = { activeElement: null, visibilityState: 'visible', documentElement: new El('html'), body: new El('body'), createElement: (t) => new El(t), createTextNode: (s) => Object.assign(new Node(), { textContent: String(s), parentNode: null }), querySelector: (s) => document.body.querySelector(s), addEventListener() {}, removeEventListener() {} };
const turned = new Set(); globalThis.matchMedia = () => ({ get matches() { return El.width <= 560; }, addEventListener: (k, f) => turned.add(f), removeEventListener: (k, f) => turned.delete(f) }); globalThis.window = { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 }; globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#336699' }); globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const saved = new Map(); globalThis.localStorage = { getItem: (k) => (saved.has(k) ? saved.get(k) : null), setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k), key: (i) => [...saved.keys()][i] ?? null, get length() { return saved.size; } };
globalThis.console = globalThis.console || {}; console.error = (...a) => { fails.push(`console.error: ${a.map((x) => (x && x.stack ? `${x} ${x.stack.split('\n')[0]}` : x)).join(' ')}`); fail++; };

const { default: view } = await import('../web/js/views/chart.js'), { FinChart } = await import('../web/js/ui/chart.js'), { store, fmt } = await import('../web/js/ui/dom.js'), { detectEvents } = await import('../web/js/lib/patterns.js');

// ---------------------------------------------------------------- 가짜 자료
const D = 86400, utc = (y, m, d, hh = 0, mm = 0) => Date.UTC(y, m - 1, d, hh, mm) / 1000; let seed = 77; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const cut = (b, from, to = undefined) => { const x = { ...b }; for (const k of ['t', 'o', 'h', 'l', 'c', 'v', 'tRaw']) x[k] = b[k].slice(from, to); return x; };
const base = (symbol, interval) => ({ symbol, interval, name: symbol, gmtoffset: 0, tz: 'UTC', currency: 'USD', money: 'USD', t: [], o: [], h: [], l: [], c: [], v: [], splits: [] });
const daily = (symbol, n, start = 100, end = utc(2026, 12, 8, 9, 30)) => { const ts = []; for (let x = end; ts.length < n; x -= D) { const w = new Date(x * 1000).getUTCDay(); if (w && w !== 6) ts.unshift(x); } const b = base(symbol, '1d'); let p = start; for (const t of ts) { const c = p * (1 + (rnd() - 0.44) * 0.02); b.t.push(t); b.o.push(p); b.c.push(c); b.h.push(Math.max(p, c) * 1.004); b.l.push(Math.min(p, c) * 0.996); b.v.push(1000); p = c; } b.tRaw = b.t; return b; };
const LONG = daily('NVDA', 1250), YEAR = cut(LONG, -252);

let chart = null; const setConfig = FinChart.prototype.setConfig; FinChart.prototype.setConfig = function (x) { chart = this; return setConfig.call(this, x); };
const label = (c) => (c.cfg.emptyText || '');
// 보기를 열고 { root, asked(받은 요청), quote(시세 보내기), close } 를 준다. answer(range, symbol, 몇 번째) 는 봉을 주거나 오류를 던진다
async function open(answer, { symbol = 'NVDA', interval = '1d', range = '1y', chartSet = null, journal = [], wait = 300 } = {}) {
  saved.clear(); if (chartSet) store.set('chart', { type: 'candle', log: false, profile: false, adjust: false, marks: { candles: false, patterns: true, events: true, sr: false, pivot: false, risk: false }, active: [], ...chartSet }); store.set('journal', journal);
  const asked = [], subs = new Set(), root = new El('div'), names = { NVDA: '엔비디아', AAPL: '애플' };
  const ctx = { state: { symbol, interval, range, name: names[symbol] || symbol }, nameOf: (s) => names[s] || s, watch: { list: () => [{ symbol: 'TSLA', name: '테슬라' }] }, onQuote: (f) => { subs.add(f); return () => subs.delete(f); },
    bars: async (iv = interval, r = range, s = symbol) => { asked.push(`${s} ${r}`); return answer(r, s, asked.filter((x) => x === `${s} ${r}`).length); } };
  const close = await view.render(root, ctx); if (wait) await pass_(wait);
  return { root, asked, close, count: (k) => asked.filter((x) => x === k).length, quote: (bars) => { for (const f of subs) f({ symbol, bars }); }, btn: (text) => root.all((x) => x.tagName === 'BUTTON' && x.textContent === text)[0], text: () => root.textContent };
}
const part = async (name, fn) => { try { await fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? e.stack.split('\n').slice(0, 2).join(' < ') : ''}`); } };
const normal = (r, s) => (s !== 'NVDA' ? daily(s, 252, 50) : r === '1y' ? YEAR : LONG);

await part('신호는 앞선 봉까지 넣어 찾는다', async () => {
  const v = await open(normal, { chartSet: {} }), want = detectEvents(LONG.o, LONG.h, LONG.l, LONG.c, LONG.v, LONG.t).filter((e) => e.i >= 998 && e.dir).map((e) => `${e.i - 998} ${e.name}`), got = chart.cfg.markers.filter((m) => m.of === 'events').map((m) => `${m.i} ${m.title}`);
  check('차트의 신호 = 긴 자료의 신호 뒷부분', want.some((x) => /52주/.test(x)) && got.sort().join() === want.sort().join(), `${got.length}/${want.length}`); check('그렇게 적음', v.text().includes('앞선 998봉을 더 받아 계산')); v.close();
});

await part('앞선 봉을 한 번 못 받아도 다시 받는다', async () => {
  const v = await open((r, s, k) => { if (r === '5y' && k === 1) throw new Error('끊김'); return normal(r, s); }, { chartSet: {} });
  check('못 받은 동안 알리고 단추를 둠', v.text().includes('앞선 봉을 받지 못했습니다') && !!v.btn('다시 받기') && v.count('NVDA 5y') === 1);
  await pass_(31000); check('30초 뒤 다시 받아 알림이 사라짐', v.count('NVDA 5y') === 2 && !v.text().includes('앞선 봉을 받지 못했습니다') && v.text().includes('앞선 998봉'), String(v.count('NVDA 5y'))); await pass_(90000); check('받은 뒤에는 더 묻지 않음', v.count('NVDA 5y') === 2); v.close();
  const w = await open((r, s) => { if (r === '5y') throw new Error('끊김'); return normal(r, s); }, { chartSet: {} }); await pass_(400000); check('계속 안 되면 다섯 번에서 멈춤', w.count('NVDA 5y') === 5, String(w.count('NVDA 5y')));
  w.btn('다시 받기').fire('click'); await pass_(100); check('단추를 누르면 또 받아 봄', w.count('NVDA 5y') === 6); w.close();
});

await part('비어 있는 차트', async () => {
  const v = await open(async (r, s, k) => { if (r === '1y' && k === 1) { await new Promise((ok) => setTimeout(ok, 4000)); throw new Error('끊김'); } return normal(r, s); }, { chartSet: {} });
  check('받는 동안에는 불러오는 중이라고 적음', !chart.n && label(chart) === '불러오는 중…'); await pass_(5000); check('실패하면 자료가 없다고 적고 단추를 둠', label(chart) === '표시할 자료가 없습니다' && !!v.btn('다시 시도') && v.text().includes('끊김'));
  await pass_(30000); check('일봉도 스스로 다시 불러옴', chart.n === 252 && v.count('NVDA 1y') === 2 && !v.btn('다시 시도')); v.close();
});

await part('불러오지 못했을 때의 아래 카드와 그린 선', async () => {
  let ok = false; const mine = [{ type: 'hline', price: 100 }], opened = open(async (r, s) => { await new Promise((go) => setTimeout(go, 2000)); if (!ok) throw new Error('끊김'); return normal(r, s); }, { chartSet: {}, wait: 0 });
  const v = await opened; store.set('draw:NVDA', mine); const undo = v.btn('되돌리기'), wipe = v.btn('모두 지우기'), kept = () => JSON.stringify(store.get('draw:NVDA', [])) === JSON.stringify(mine);
  check('받는 동안에는 되돌리기·모두 지우기가 잠김', undo.disabled === true && wipe.disabled === true); chart.undoDrawing(); chart.clearDrawings(); check('받는 동안 불려도 저장된 선은 그대로', kept());
  await pass_(2500); check('실패하면 신호 목록 카드에 까닭과 단추', v.text().includes('불러오지 못했습니다. 끊김') && v.text().includes('봉을 받은 뒤에 찾습니다') && v.root.all((x) => x.tagName === 'BUTTON' && x.textContent === '다시 시도').length === 2 && undo.disabled === true && kept());
  ok = true; v.root.all((x) => x.classes.has('error'))[0].querySelector('button').fire('click'); await pass_(2500); check('다시 시도하면 채워지고 단추가 풀림', chart.n === 252 && !v.text().includes('끊김') && undo.disabled === false && wipe.disabled === false && chart.drawings.length === 1, `${chart.n} ${chart.drawings.length}`); v.close();
});

await part('표시와 그리기 도구를 접는 휴대폰 너비', async () => {
  const boxes = (v) => v.root.all((x) => x.classes.has('ct-fold')), inside = (v) => boxes(v)[0].all((x) => x.tagName === 'BUTTON' || x.tagName === 'INPUT').length;
  let v = await open(normal, { chartSet: {} }); const tool = v.root.all((x) => x.classes.has('toolbar'))[0]; check('넓은 화면에는 접는 칸이 없고 단추가 그대로', boxes(v).length === 0 && ['로그 축', '내 계획', '추세선', '되돌리기', '최근으로'].every((t) => tool.textContent.includes(t)) && tool.textContent.indexOf('내 계획') < tool.textContent.indexOf('추세선')); v.close();
  El.width = 375; v = await open(normal, { chartSet: {} }); check('휴대폰 너비에서는 닫힌 칸 안에', boxes(v).length === 1 && !boxes(v)[0].open && inside(v) >= 17 && !boxes(v)[0].textContent.includes('최근으로') && !!v.btn('추세선'), String(inside(v)));
  El.width = 1200; for (const f of turned) f(); check('화면을 돌려 넓어지면 밖으로 나오고 순서도 같음', boxes(v).length === 0 && v.root.all((x) => x.classes.has('toolbar'))[0].textContent === tool.textContent); v.close(); check('보기를 닫으면 너비를 그만 지켜봄', turned.size === 0);
});

await part('주봉의 기간 피벗은 월봉에서 낸 앞 해의 값으로', async () => {
  const wk = base('NVDA', '1wk'), mo = base('NVDA', '1mo'); for (let k = 0; k < 60; k++) { wk.t.push(utc(2025, 10, 20) + k * 7 * D); for (const key of ['o', 'h', 'l', 'c', 'v']) wk[key].push(100 + k); } wk.tRaw = wk.t;
  for (let m = 1; m <= 23; m++) { mo.t.push(utc(2025, m, 1)); mo.o.push(50); mo.h.push(m === 3 ? 90 : 60); mo.l.push(m === 5 ? 30 : 40); mo.c.push(m === 12 ? 45 : 50); mo.v.push(1); } mo.tRaw = mo.t;
  let down = false; const set = { active: [{ id: 'pivots', p: { k: 0 } }], marks: { events: false, patterns: false, sr: false } }, answer = (r, s, k) => { if (r !== 'max') return wk; if (down) throw new Error('끊김'); return mo; }, P = () => chart.cfg.overlays.find((x) => x.label === '피벗 P').data[59];
  let v = await open(answer, { interval: '1wk', range: '2y', chartSet: set }); check('2025년 고가 90, 저가 30, 종가 45 → P 55', Math.abs(P() - 55) < 1e-9 && v.count('NVDA max') === 1, `${P()} ${v.count('NVDA max')}`); await pass_(60000); check('더 묻지 않음', v.count('NVDA max') === 1); v.close();
  down = true; v = await open(answer, { interval: '1wk', range: '2y', chartSet: set }); check('못 받으면 주봉으로 내고 그렇게 적음', P() > 100 && v.text().includes('월봉에서 받지 못해')); down = false; await pass_(31000); check('다시 받으면 바로잡음', Math.abs(P() - 55) < 1e-9 && !v.text().includes('월봉에서 받지 못해')); v.close();
  v = await open(normal, { chartSet: set }); check('일봉에서는 묻지 않음', v.count('NVDA max') === 0); v.close();
});

await part('거래량이 자주 비는 자료와 거칠게 반올림한 값', async () => {
  const b = { ...cut(LONG, -252), interval: '5m', v: YEAR.v.map((x, i) => (i % 3 ? x || 1 : 0)) }, NOTE = '가상자산의 분봉·시간봉 거래량은', opt = (id) => ({ symbol: 'BTC-USD', interval: '5m', range: '1mo', chartSet: { active: [{ id, p: {} }] } });
  for (const [label, id, bars, symbol, want] of [['거래량 지표', 'obv', b, 'BTC-USD', true], ['거래량과 상관없는 지표', 'rsi', b, 'BTC-USD', false], ['거래량이 다 있음', 'obv', { ...b, v: YEAR.v.map(() => 5) }, 'BTC-USD', false], ['주식', 'obv', b, 'NVDA', false]]) { const v = await open(() => bars, { ...opt(id), symbol }); check(`거래량 알림: ${label}`, v.text().includes(NOTE) === want); v.close(); }
  const r = await open((x, s) => ({ ...normal(x, s), rounded: true }), { chartSet: {} }); check('반올림된 값이라고 알림', r.text().includes('소수 여섯째 자리(0.000001)까지만')); r.close();
});

await part('새 날이 시작되면 봉을 다시 받는다', async () => {
  const next = daily('NVDA', 253, 100, utc(2026, 12, 9, 9, 30)); let now = YEAR; const v = await open((r, s) => (r === '1y' ? now : LONG), { chartSet: {} }), q = cut(YEAR, -20); q.lastTime = 5;
  const c = q.c.slice(); c[19] *= 1.01; v.quote({ ...q, c }); await pass_(100); check('같은 날의 시세는 마지막 봉에(더 묻지 않음)', chart.bars.c[251] === c[19] && v.count('NVDA 1y') === 1);
  now = next; v.quote(cut(next, -20)); await pass_(100); check('새 날의 시세가 오면 다시 받음', v.count('NVDA 1y') === 2 && chart.n === 253, `${v.count('NVDA 1y')} ${chart.n}`); v.close();
});

await part('분봉 피벗은 앞선 봉의 앞 거래일로', async () => {
  const two = base('NVDA', '1m'); for (const d of [7, 8]) for (let k = 0; k < 60; k++) { two.t.push(utc(2026, 12, d, 14, 30) + k * 60); const c = d === 7 ? 100 + (k % 10) : 120; two.o.push(c); two.c.push(d === 7 && k === 59 ? 100 : c); two.h.push(c + 1); two.l.push(c - 1); two.v.push(5); } two.tRaw = two.t;
  const v = await open((r) => (r === '1d' ? cut(two, 60) : two), { interval: '1m', range: '1d', chartSet: { marks: { pivot: true, events: false, patterns: false, sr: false } } }), p = chart.cfg.priceLines.find((x) => x.label.startsWith('피벗 P '));
  check('하루만 보는 차트: 고가 110, 저가 99, 종가 100 → P 103', !!p && Math.abs(p.price - (110 + 99 + 100) / 3) < 1e-9 && p.label.includes('앞 거래일'), p && String(p.price)); v.close();
});

await part('되감기 막대', async () => {
  const v = await open(normal, { chartSet: {} }), slide = v.root.all((x) => x.attrs.type === 'range')[0]; v.btn('되감기').fire('click'); document.activeElement = null;
  slide.value = 100; slide.fire('input'); await pass_(100); check('고르는 중에 막대를 움직이면 거기서 시작', chart.n === 100 && Number(slide.value) === 100, `${chart.n}`);
  v.btn('재생').fire('click'); await pass_(1200); check('재생하면 한 봉씩', chart.n > 100 && chart.n <= 104, String(chart.n));
  slide.value = 200; slide.fire('input'); check('움직이는 순간 멈추고 막대는 제자리로 돌아가지 않음', !!v.btn('재생') && Number(slide.value) === 200); await pass_(700); check('재생 중에 옮긴 자리로 간다(막대에 초점이 없어도)', chart.n === 200 && Number(slide.value) === 200, `${chart.n} ${slide.value}`);
  const b = chart.cfg.markers.every((m) => m.i < 200); check('뒤의 표시는 없음', b); v.btn('되감기 끝내기').fire('click'); await pass_(100); check('끝내면 모두 돌아옴', chart.n === 252 && chart.cfg.replay === false); v.close();
});

await part('견주기: 바뀐 것만 받는다', async () => {
  const late = cut(daily('LATE.DE', 252, 50), 180), v = await open((r, s) => (s === 'LATE.DE' ? late : normal(r, s)), { chartSet: { compare: { NVDA: [{ symbol: 'AAPL', name: '애플' }, { symbol: 'LATE.DE', name: '늦은상장' }] } } });
  check('둘을 받아 창 둘을 그림', v.count('AAPL 1y') === 1 && v.count('LATE.DE 1y') === 1 && chart.cfg.panes.filter((p) => ['peer', 'strength'].includes(p.id)).every((p) => p.wrap) && chart.cfg.panes.length === 2);
  const first = fmt.date(YEAR.t[chart.range()[0]], 0), listed = fmt.date(late.t[0], 0); check('늦게 상장한 종목 때문에 기준이 밀렸다고 적음', v.text().includes(`기준은 ${listed} 종가입니다. 늦은상장의 자료가 그때부터 있어, 화면의 첫 봉(${first}) 대신`), v.text().slice(v.text().indexOf('견주기: '), v.text().indexOf('견주기: ') + 120));
  v.root.all((x) => x.attrs['aria-label'] === '견주기에서 늦은상장 빼기')[0].fire('click'); await pass_(200); check('하나를 빼도 남은 것은 다시 받지 않음', v.count('AAPL 1y') === 1 && v.count('LATE.DE 1y') === 1); check('기준이 첫 봉으로 돌아옴', v.text().includes(`기준은 화면에 보이는 첫 봉(${first})의 종가입니다`));
  // 이름으로 더하기: 찾는 동안 알리고 단추를 막는다. 기호로 적으면 찾지 않는다
  let searched = 0; globalThis.fetch = async (u) => { searched++; await new Promise((ok) => setTimeout(ok, 8000)); return { ok: true, status: 200, json: async () => ({ items: [{ symbol: '005930.KS', name: '삼성전자' }] }) }; };
  const input = v.root.all((x) => x.attrs['aria-label'] === '견줄 종목의 이름이나 기호')[0], add = v.btn('더하기'); input.value = '삼성전자'; add.fire('click'); await pass_(1000); check('찾는 동안', v.text().includes('찾는 중…') && add.disabled === true);
  await pass_(9000); check('찾은 뒤', !v.text().includes('찾는 중…') && add.disabled === false && v.count('005930.KS 1y') === 1 && v.count('AAPL 1y') === 1, v.asked.join()); const was = searched; input.value = 'btc-usd'; add.fire('click'); await pass_(100); check('기호로 적으면 바로 더함', searched === was && v.count('BTC-USD 1y') === 1); v.close();
});

await part('계획 선의 이름', async () => {
  const px = YEAR.c[251], J = (e) => [{ id: 'a', date: '2026-12-08', symbol: 'NVDA', side: 'long', status: 'open', currency: 'USD', ...e }], words = () => chart.canvas.drawn.map((x) => x.s);
  let v = await open(normal, { chartSet: { marks: { events: false, patterns: false, sr: false } }, journal: J({ entry: px, stop: px * 0.997, target: px * 1.003 }) }); chart.canvas.drawn.length = 0; chart.render(); const nm = chart.canvas.drawn.filter((x) => x.s.startsWith('보유 중 12/8'));
  check('선이 붙어 있어도 진입·손절·목표 이름이 모두 있음', ['진입', '손절', '목표'].every((w) => nm.some((x) => x.s.endsWith(w))), words().join('|')); check('이름끼리 겹치지 않고 위에서부터 목표·진입·손절', nm.slice().sort((a, b) => a.y - b.y).map((x) => x.s.slice(-2)).join() === '목표,진입,손절' && nm.every((a) => nm.every((b) => a === b || Math.abs(a.y - b.y) >= 14)), JSON.stringify(nm)); v.close();
  v = await open(normal, { chartSet: { marks: { events: false, patterns: false, sr: false } }, journal: J({ entry: px, stop: px * 0.9, target: px * 9 }) }); await pass_(100); check('축 밖의 선은 값을 글로', v.text().includes(`보유 중 12/8 매수 · 목표 ${fmt.price(px * 9, 'USD')}`) && v.text().includes('범위 밖에 있는 선'), v.text().slice(-500)); check('넣은 선은 글에 없음', !v.text().includes(`손절 ${fmt.price(px * 0.9, 'USD')}`)); v.close();
  const long = cut(LONG, -252), wk = { ...base('NVDA', '1wk') }; for (let k = 0; k < 60; k++) { wk.t.push(utc(2025, 10, 20) + k * 7 * D); for (const key of ['o', 'h', 'l', 'c', 'v']) wk[key].push(long[key][k]); } wk.tRaw = wk.t; const lastMon = wk.t[59], wed = fmt.date(lastMon + 2 * D, 0);
  v = await open(() => wk, { interval: '1wk', range: '2y', chartSet: { marks: { events: false, patterns: false, sr: false } }, journal: J({ entry: wk.c[58], date: wed }) }); v.btn('되감기').fire('click'); const slide = v.root.all((x) => x.attrs.type === 'range')[0];
  slide.value = 60; slide.fire('input'); await pass_(200); check('주봉 되감기: 그 주 수요일에 적은 계획은 그 주의 봉에서 보임', chart.cfg.priceLines.length === 1, String(chart.cfg.priceLines.length)); slide.value = 59; slide.fire('input'); await pass_(200); check('앞 주에서는 안 보임', chart.cfg.priceLines.length === 0); v.close();
});

await part('방향키로 고른 봉과 좁은 화면', async () => {
  let v = await open(normal, { chartSet: {} }); for (let k = 0; k < 4; k++) chart.el.fire('keydown', { key: 'ArrowLeft' }); const at = chart.hover.i; chart.over.fire('pointerleave'); check('마우스가 차트를 벗어나도 고른 봉이 남음', chart.hover && chart.hover.i === at && at === 248); chart.el.fire('keydown', { key: 'ArrowLeft' }); check('이어서 한 봉 왼쪽', chart.hover.i === 247);
  chart.over.fire('pointermove', { clientX: 300, clientY: 100 }); chart.over.fire('pointerleave'); check('마우스로 가리킨 값은 벗어나면 지움', chart.hover === null); v.close();
  El.width = 345; v = await open(normal, { chartSet: { marks: { candles: true, events: true, patterns: true, sr: false } }, journal: [{ id: 'a', date: fmt.date(YEAR.t[220], 0), symbol: 'NVDA', side: 'long', status: 'open', currency: 'USD', entry: YEAR.c[220] }] }); await pass_(100); const shown = chart.canvas.drawn.length; El.width = 1200;
  check('휴대폰 너비: 신호가 많으면 감추고, 접힌 범례 밖에 그렇게 적음', shown > 0 && chart.crowded > 0 && v.text().includes(`표시 ${chart.crowded.toLocaleString()}개는 너무 촘촘해 감춤`), `${chart.crowded} ${chart.cfg.markers.length}`); const [i0] = chart.visibleRange(), many = (k) => chart.cfg.markers.filter((m) => m.i >= i0 && m.of === k).length; check('감춘 것은 촘촘한 종류뿐이고 계획 날짜는 그려짐', many('plan') === 1 && [many('events'), many('candles'), many('events') + many('candles')].includes(chart.crowded), `${chart.crowded} ${many('events')} ${many('candles')}`); v.close();
});


out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
