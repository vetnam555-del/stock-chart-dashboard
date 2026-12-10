// 호가의 한쪽이 비었을 때(상한가·하한가), 모의 체결을 막는 때, 일지의 적다 만 항목·새 시세·자정, 모든 열쇠의 백업 왕복, 새 용어 풀이의 검산. 실행: jsc -m tests/desk.mjs
const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ---- 가짜 문서
const byId = {}, realTimeout = globalThis.setTimeout, flush = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise((r) => realTimeout(r, 0)); };
class Ev { constructor(type, o = {}) { Object.assign(this, { type, button: 0 }, o); } preventDefault() { this.stopped = true; } }
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.parentNode = null; this.attrs = {}; this.style = { setProperty() {} }; this.dataset = {}; this.on = {}; this.value = ''; this.scrollTop = 0; this.scrollLeft = 0; this.className = ''; this.hidden = false; }
  append(...k) { for (const x of k) { x.parentNode = this; this.childNodes.push(x); } }
  get children() { return this.childNodes.filter((x) => x.tagName !== '#TEXT'); }
  get firstChild() { return this.childNodes[0] || null; } removeChild(x) { this.childNodes = this.childNodes.filter((y) => y !== x); } remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = v; byId[v] = this; } } getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; } removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); } removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((x) => x !== f); }
  dispatchEvent(e) { for (const f of [...(this.on[e.type] || [])]) f(e); return true; }
  get classList() { const c = this; return { add(x) { c.className += ` ${x}`; }, remove(x) { c.className = c.className.split(' ').filter((y) => y !== x).join(' '); }, toggle(x, on) { c.className = c.className.split(' ').filter((y) => y !== x).concat(on ? [x] : []).join(' '); }, contains: (x) => c.className.split(' ').includes(x) }; }
  get textContent() { return this.data != null ? this.data : this.childNodes.map((x) => x.textContent).join(''); } set textContent(v) { this.childNodes = []; this.append(text(v)); }
  focus() { const a = document.activeElement; if (a === this) return; if (a) a.dispatchEvent(new Ev('blur')); document.activeElement = this; this.dispatchEvent(new Ev('focus')); } blur() { if (document.activeElement === this) { document.activeElement = null; this.dispatchEvent(new Ev('blur')); } }
  get isConnected() { return document.contains(this); } scrollIntoView() { El.shown.push(this); }
  contains(x) { return x === this || this.childNodes.some((y) => y.contains && y.contains(x)); } getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
  all(f, got = []) { for (const x of this.childNodes) { if (f(x)) got.push(x); if (x.all) x.all(f, got); } return got; }
  querySelector(s) { return s.startsWith('#') ? byId[s.slice(1)] || null : this.all((x) => x.tagName === s.split(' ').pop().toUpperCase())[0] || null; } querySelectorAll(s) { return s === 'a[data-go]' ? this.all((x) => x.tagName === 'A' && x.dataset.go) : []; }
}
El.shown = [];
const text = (d) => { const x = new El('#text'); x.data = String(d); return x; };
globalThis.Node = El; globalThis.Event = Ev;
globalThis.document = Object.assign(new El('document'), { documentElement: new El('html'), body: new El('body'), activeElement: null, visibilityState: 'visible', title: '', createElement: (t) => new El(t), createElementNS: (n, t) => new El(t), createTextNode: text }); document.append(document.body);
const win = new El('window'); globalThis.window = globalThis; globalThis.addEventListener = win.addEventListener.bind(win); globalThis.removeEventListener = win.removeEventListener.bind(win); globalThis.dispatchEvent = win.dispatchEvent.bind(win); globalThis.scrollY = 0; globalThis.scrollTo = () => {}; globalThis.getSelection = () => '';
// 차트는 그리지 않는다(크기가 0이면 그리지 않고 넘어간다)
globalThis.ResizeObserver = class { observe() {} disconnect() {} }; globalThis.requestAnimationFrame = () => 0; globalThis.cancelAnimationFrame = () => {}; globalThis.performance = globalThis.performance || { now: () => 0 };
globalThis.getComputedStyle = () => ({ overflowY: 'auto', getPropertyValue: () => '#257de0' }); globalThis.history = { state: null, replaceState(s) { this.state = s; } };
const box = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, key: (i) => [...m.keys()][i], get length() { return m.size; } }; };
globalThis.localStorage = box(); globalThis.sessionStorage = box(); globalThis.location = { hash: '#/journal/005930.KS', host: 'localhost' };
if (!globalThis.console || !console.error) globalThis.console = { log() {}, error() {} };
// 손으로 돌리는 시계. 한국 2026-12-10 12:00 에서 시작한다
let clock = Date.UTC(2026, 11, 10, 3), repeats = []; const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } };
globalThis.setTimeout = (f, ms = 0) => (ms > 0 ? 0 : realTimeout(f, 0));   // 기다렸다 하는 일은 하지 않는다
 globalThis.clearTimeout = () => {}; let timerNo = 0; globalThis.setInterval = (f) => { repeats.push({ id: ++timerNo, f }); return timerNo; }; globalThis.clearInterval = (id) => { repeats = repeats.filter((x) => x.id !== id); };
// 가짜 서버: 종목마다의 마지막 값. null 이면 실패
const price = { '005930.KS': 188000, '239340.KQ': 2500 }, DAY = 86400, asked = [];
const chartOf = (symbol, n) => {
  const last = Date.UTC(2026, 11, 10) / 1000, ts = [], q = { open: [], high: [], low: [], close: [], volume: [] };
  for (let t = last - (Math.ceil(n * 1.4) + 4) * DAY; t <= last; t += DAY) { const d = new RealDate(t * 1000).getUTCDay(); if (d === 0 || d === 6) continue; const c = t === last ? price[symbol] : Math.round(price[symbol] * (0.95 + 0.04 * Math.sin(t / DAY / 5))); ts.push(t); q.open.push(c); q.high.push(c * 1.01); q.low.push(c * 0.99); q.close.push(c); q.volume.push(1000); }
  return { ts, q };
};
const bars = (symbol, n) => { const { ts, q } = chartOf(symbol, n); return { t: ts.map((t) => t + 32400), tRaw: ts, o: q.open, h: q.high, l: q.low, c: q.close, v: q.volume, currency: 'KRW', gmtoffset: 32400, tz: 'Asia/Seoul', lastTime: clock / 1000 - 1200, symbol }; };

// ---------------------------------------------------------------- 호가: 한쪽만 있을 때
const orderbook = async () => {
  const O = await import('../web/js/views/orderbook.js');
  // 2026-12-10 오전 상한가이던 239340 의 실제 호가
  const up = { asks: [], bids: [[2500, 130467], [2475, 1], [2450, 11], [2445, 314], [2440, 1]] }, down = { asks: up.bids.map(([p, s]) => [5000 - p, s]), bids: [] }, two = { asks: [[101, 5], [102, 5]], bids: [[99, 5], [98, 5]] };
  eq('값 하나: 둘 다 있으면 중간값, 한쪽이면 그쪽의 맨 앞, 없으면 null', [O.markOf(two), O.markOf(up), O.markOf(down), O.markOf({ asks: [], bids: [] })], [{ v: 100, side: '' }, { v: 2500, side: 'bid' }, { v: 2500, side: 'ask' }, null]);
  for (const [name, f] of [['단주 없음', O.simulateShares], ['소수 수량', O.simulate]]) {
    const s = f(up, 'sell', 'qty', 40); eq(`상한가에서 팔기(${name}): 체결되고 중간값 대비는 비움`, [s.qty, s.avg, s.cost, s.mid, s.slipBp, s.impactBp], [40, 2500, 100000, null, null, 0]);
    eq(`상한가에서 사기·하한가에서 팔기(${name})는 체결되지 않음`, [f(up, 'buy', 'qty', 40), f(down, 'sell', 'qty', 40), f(up, 'buy', 'quote', 1e6)], [null, null, null]);
    const t = f(two, 'buy', 'qty', 10); check(`둘 다 있을 때의 슬리피지는 그대로(${name})`, t.avg === 101.5 && Math.abs(t.slipBp - 150) < 1e-6 && Math.abs(t.impactBp - (101.5 / 101 - 1) * 1e4) < 1e-6, t);
  }
  const b = (o) => O.fillBlock({ err: false, paused: false, at: 0, every: 3000, now: 1000, ...o });
  eq('적을 수 있는 때와 없는 때', [b({}), b({ now: 30000 }), !!b({ now: 30001 }), b({ every: 15000, now: 44000 }), !!b({ every: 15000, now: 46000 }), b({ paused: true, now: 9e6 }), !!b({ err: true }), !!b({ err: true, paused: true })], [null, null, true, null, true, null, true, true]);
  // quoteAt 이 없고 중간값이 있는 옛 체결과, 새 체결(한쪽 호가라 slipBp 가 null)이 한 장부에서 셈해진다
  const old = { id: 'a', t: 1, ex: 'krx', pair: '239340', side: 'buy', qty: 100, avg: 2000, cost: 200000, fee: 30, slipBp: 1, mid: 2000 }, now = { id: 'b', t: 2, ex: 'krx', pair: '239340', side: 'sell', qty: 40, avg: 2500, cost: 100000, fee: 15, slipBp: null, mid: null, quoteAt: 2 };
  const p = O.positions([old, now])[0]; eq('옛 체결과 새 체결의 잔고', [p.qty, p.avg, p.realized, p.fees, p.n], [60, 2000, 20000, 45, 2]);
  const cut = O.trimPaper({ fills: [old, now], carry: {} }, 1); eq('접어 둔 뒤에도 잔고가 같음', O.positions(cut.fills, cut.carry).map((x) => [x.qty, x.avg, x.realized]), [[60, 2000, 20000]]);
};

// ---------------------------------------------------------------- 관심 종목 훑기: 2년치를 받아도 '52주'는 1년만 본다
const scan = async () => {
  const { watchRow } = await import('../web/js/lib/report.js'), n = 520, end = Date.UTC(2026, 11, 9) / 1000, t = Array.from({ length: n }, (_, i) => end - (n - 1 - i) * DAY * 1.4), c = t.map((x, i) => (i < 150 ? 300 : 100 + 5 * Math.sin(i / 7) + (i === n - 1 ? 20 : 0)));
  const b = { t, tRaw: t, o: c, h: c.map((x) => x + 1), l: c.map((x) => x - 1), c, v: c.map(() => 1000), gmtoffset: 0, tz: 'America/New_York', currency: 'USD', lastTime: end }, cut = (k) => ({ ...b, ...Object.fromEntries(['t', 'tRaw', 'o', 'h', 'l', 'c', 'v'].map((x) => [x, b[x].slice(-k)])) });
  const two = watchRow('NVDA', b, end + 3 * DAY), one = watchRow('NVDA', cut(262), end + 3 * DAY), ids = (r) => r.events.map((e) => e.id).filter((x) => /52/.test(x));
  check('1년 반 전의 높은 값은 52주 위치에 들어가지 않음', two.pos52 > 0.95 && Math.abs(two.pos52 - one.pos52) < 1e-9, [two.pos52, one.pos52]); check('2년치에서는 52주 신고가 신호가 남', ids(two).length === 1, two.events.map((e) => e.id));
};

// ---------------------------------------------------------------- 일지: 새로 받은 일봉 잇기
const tail = async () => {
  const { freshTail } = await import('../web/js/lib/journal.js'), year = bars('005930.KS', 250), n = year.c.length; price['005930.KS'] = 190000; const month = bars('005930.KS', 21);
  const a = freshTail(year, month); eq('같은 날의 마지막 봉만 새 값으로', [a.c.length, a.c[n - 1], a.t[n - 1] === year.t[n - 1], a.c[n - 2] === year.c[n - 2], year.c[n - 1]], [n, 190000, true, true, 188000]);
  const minus = (b, k) => ({ ...b, ...Object.fromEntries(['t', 'tRaw', 'o', 'h', 'l', 'c', 'v'].map((x) => [x, b[x].slice(0, -k)])) }), c = freshTail(minus(year, 2), month); eq('하루이틀 지난 것은 빠진 날을 채움', [c.c.length, c.c[n - 1], c.t.every((t, i) => !i || t > c.t[i - 1])], [n, 190000, true]);
  const later = { ...year, t: year.t.map((t, i) => (i === n - 1 ? t + 7200 : t)) }; eq('장중에는 시각이 달라도 같은 날이면 한 봉', freshTail(later, month).c.length, n);
  eq('이어지지 않거나 단위·시간대가 다르면 null', [freshTail(minus(year, 40), month), freshTail({ ...year, currency: 'USD' }, month), freshTail({ ...year, gmtoffset: 0 }, month)], [null, null, null]); price['005930.KS'] = 188000;
};

// ---------------------------------------------------------------- 코인으로 값을 매기는 쌍: 달러나 원으로 보이지 않게
const coins = async () => {
  const J = await import('../web/js/lib/journal.js'), { fmt } = await import('../web/js/ui/dom.js');
  eq('단위: 달러에 맞춘 코인은 달러, 비트코인·이더리움은 그대로', ['ETH-USDT', 'ETH-USDC', 'ETH-BTC', 'SOL-ETH', 'BTC-KRW'].map(J.guessCcy), ['USD', 'USD', 'BTC', 'ETH', 'KRW']);
  eq('달러로 적은 시세와 일지를 견줄 수 있고, 비트코인과 달러는 섞지 않음', [J.unitFactor(J.guessCcy('ETH-USDC'), 'USD'), J.unitFactor('BTC', 'USD'), J.unitFactor('KRW', 'ETH')], [1, null, null]);
  eq('처음 자금: 1만 비트코인이 되지 않게. 적어 둔 것이 있으면 그것', [J.savedCapital({ KRW: 5e6, USD: 3000 }, 'BTC'), J.savedCapital({}, 'ETH'), J.savedCapital({ BTC: 1.5 }, 'BTC'), J.savedCapital({}, 'USD')], [0.2, 5, 1.5, 10000]);
  const c = J.planCalc({ side: 'long', entry: 0.03, stop: 0.028, target: 0.033, capital: 0.2, riskPct: 1, lot: 0.001, per: J.moneyOf('BTC').per }); check('0.2 BTC 의 1%를 걸면 1 ETH', Math.abs(c.qty - 1) < 1e-9 && Math.abs(c.loss - 0.002) < 1e-12 && J.moneyOf('BTC').ccy === 'BTC' && Number(fmt.price(c.loss, 'BTC')) === 0.002, c);
};

// ---------------------------------------------------------------- 일지 보기
const journalView = async () => {
  globalThis.fetch = (url) => {
    asked.push(url); const p = Object.fromEntries((url.split('?')[1] || '').split('&').map((x) => x.split('=').map(decodeURIComponent))), reply = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
    if (!url.startsWith('/api/chart') || price[p.symbol] == null) return reply({ error: { message: '시험 실패' } }, 502);
    const { ts, q } = chartOf(p.symbol, p.range === '1mo' ? 21 : 250); return reply({ symbol: p.symbol, interval: '1d', t: ts, o: q.open, h: q.high, l: q.low, c: q.close, v: q.volume, meta: { currency: 'KRW', gmtoffset: 32400, exchangeTimezoneName: 'Asia/Seoul', regularMarketTime: clock / 1000 - 1200, regularMarketPrice: price[p.symbol] } });
  };
  const V = (await import('../web/js/views/journal.js')).default, subs = new Set(), ls = localStorage.m, ss = sessionStorage.m;
  ls.set('sd:journal', JSON.stringify([{ id: 'j1', date: '2026-12-01', symbol: '239340.KQ', name: '시험', side: 'long', entry: 2000, stop: 1800, target: 2600, exit: null, qty: 100, note: '', tags: [], status: 'open', source: 'manual', currency: 'KRW' }]));
  const ctx = { state: { symbol: '005930.KS', name: '삼성전자', interval: '1d', range: '1y' }, shared: {}, nameOf: (s) => s, daily: () => Promise.resolve(bars('005930.KS', 250)), onQuote: (f) => { subs.add(f); return () => subs.delete(f); }, watch: { list: () => [], has: () => false }, go() {} };
  let root, off; const open = async () => { root = new El('main'); document.body.childNodes = [root]; off = await V.render(root, ctx); await flush(); };
  const btn = (t) => root.all((x) => x.tagName === 'BUTTON' && x.textContent.trim() === t)[0], click = (x) => x.dispatchEvent(new Ev('click', { currentTarget: x, target: x })), byK = (k) => root.all((x) => x.attrs && x.attrs['data-k'] === k)[0];
  const type = (x, v) => { x.value = v; for (const t of ['input', 'change']) for (let e = x; e; e = e.parentNode) e.dispatchEvent(new Ev(t, { target: x, currentTarget: e })); };
  const quote = async () => { const b = bars('005930.KS', 21); for (const f of [...subs]) f({ symbol: '005930.KS', price: b.c[b.c.length - 1], prev: 1, bars: b }); await flush(); };
  const says = (t) => root.textContent.includes(t), draft = () => JSON.parse(ss.get('sd:journal:draft') || 'null');
  await open();

  // 닫기: 화면을 연 뒤에 값이 바뀌었어도 그때의 값을 새로 받는다
  price['239340.KQ'] = 2400; clock += 120000; click(btn('닫기')); check('칸은 기다리지 않고 바로 열림', !!byK('exit') && byK('exit').value === '' && says('지금 값을 받는 중'), root.textContent.slice(0, 80)); await flush();
  eq('청산가는 누른 때 새로 받은 값', +byK('exit').value, 2400); check('체결된 때를 적음', /마지막 체결\(현지 12-10 11:42\)/.test(root.textContent)); eq('손대지 않은 칸은 적다 만 것으로 남기지 않음', draft(), null);
  click(btn('그만두기')); price['239340.KQ'] = 2300; clock += 120000; click(btn('닫기')); type(byK('exit'), '2222'); await flush(); eq('받는 동안 직접 적은 값은 덮어쓰지 않음', byK('exit').value, '2222');

  // 적다 만 항목: 다른 보기에 다녀와도 남고, 저장하거나 그만두면 지워진다
  eq('적다 만 것을 이 탭에 남김', [draft().id, draft().cur.exit, draft().typed, JSON.parse(ls.get('sd:journal'))[0].status], ['j1', 2222, ['exit'], 'open']);
  click(btn('새 항목')); eq('적던 것이 있으면 다른 항목으로 덮지 않음', byK('exit') && byK('exit').value, '2222');
  off(); await open(); eq('돌아오면 적던 값 그대로', String(byK('exit').value), '2222'); check('저장 전이라고 알림', says('적다 만 내용을 다시 열었습니다. 아직 일지에 저장되지 않았습니다'));
  click(btn('그만두기')); eq('그만두면 지움', [draft(), byK('exit')], [null, undefined]);
  click(btn('닫기')); await flush(); type(byK('exit'), '2350'); ls.set('sd:journal', '[]'); off(); await open(); check('고치던 항목이 지워졌으면 새 항목으로 다시 엶(적은 것을 버리지 않음)', byK('entry') && +byK('entry').value === 2000 && draft().id === 'j1', draft()); click(btn('그만두기'));
  ss.set('sd:journal:draft', '{"cur":3}'); off(); await open(); check('망가진 것은 없는 것으로 봄', !byK('entry')); ss.delete('sd:journal:draft');

  // 계획: 손대지 않았으면 새 시세를 따라가고, 손댔으면 새 값과 단추만 보인다
  const P = () => ['진입가 (KRW)', '손절가', '목표가'].map((l) => root.all((x) => x.tagName === 'INPUT' && x.attrs['data-k'] == null && [x.parentNode, x.parentNode.parentNode].some((y) => y && y.textContent.startsWith(l)))[0]), v = () => P().map((x) => +x.value);
  const [e0, s0, t0] = v(); eq('처음 진입가', e0, 188000); price['005930.KS'] = 189000; await quote(); const [e1, s1, t1] = v(); check('새 시세로 진입·손절·목표가 함께 바뀜', e1 === 189000 && s1 > s0 && t1 > t0 && s1 < e1 && t1 > e1, [e1, s1, t1]);
  type(P()[1], '170000'); price['005930.KS'] = 191000; await quote(); eq('직접 고친 뒤에는 그대로', v(), [189000, 170000, t1]); check('새 값과 단추를 보임', says('새 시세 191,000') && !!btn('이 값으로 다시 채우기'));
  click(btn('이 값으로 다시 채우기')); await flush(); const [e2, s2] = v(); check('누르면 함께 다시 채움', e2 === 191000 && s2 !== 170000, [e2, s2]);

  // 자정: 점검표를 저절로 바꾸지 않고 알린 뒤 고르게 한다
  const date = () => root.all((x) => x.tagName === 'INPUT' && x.attrs.type === 'date').map((x) => x.value)[0], tick = () => { for (const r of repeats) r.f(); };
  tick(); const day0 = date(); check('같은 날에는 아무 말이 없음', !says('로 바뀌었습니다')); clock += DAY * 1000; tick();
  check('날짜가 바뀐 것을 알리고 보던 날짜를 둠', /날짜가 12-11로 바뀌었습니다\. 지금 보이는 것은 12-10 점검표/.test(root.textContent) && date() === day0 && !!btn('이 날짜 것 지우기'), date()); click(btn('오늘 점검표 열기')); eq('누르면 오늘 것', [date(), says('로 바뀌었습니다')], ['2026-12-11', false]);
  off(); eq('떠나면 듣던 것을 모두 거둠', [subs.size, repeats.length, (document.on.visibilitychange || []).length], [0, 0, 0]);
};

// ---------------------------------------------------------------- 일지 계획: 거래가 멈춘 종목의 주의 글
const halted = async () => {
  const V = (await import('../web/js/views/journal.js')).default, b = bars('005930.KS', 250), { tradeStop } = await import('../web/js/lib/analysis.js'), cutAt = clock / 1000 - 60 * DAY, says = async (x) => {
    const ctx = { state: { symbol: '001570.KS', name: '금양', interval: '1d', range: '1y' }, shared: {}, nameOf: (s) => s, daily: () => Promise.resolve(x), onQuote: () => () => {}, watch: { list: () => [], has: () => false }, go() {} }, root = new El('main'); document.body.childNodes = [root];
    const off = await V.render(root, ctx); await flush(); const t = root.textContent; off(); return t; };
  check('멈춘 종목은 마지막 거래 날짜를 적음', /마지막 거래가 2026-10-\d\d입니다\(6\d일 전\)\. 거래가 멈췄거나/.test(await says({ ...b, v: b.v.map((v, i) => (b.tRaw[i] < cutAt ? v : 0)) })));
  check('거래되는 종목에는 없음', !(await says(b)).includes('거래가 멈췄거나'));
  // 멈춘 지 20일이 안 됐어도 비교 지수가 그 뒤로 5봉 넘게 움직였으면 종합 판단의 점검표처럼 알린다
  const cut2 = clock / 1000 - 14 * DAY, half = { ...b, v: b.v.map((v, i) => (b.tRaw[i] < cut2 ? v : 0)) }, old = globalThis.fetch, asked2 = []; check('지수를 보기 전에는 모름', tradeStop(half, null, clock / 1000) === null);
  globalThis.fetch = (url) => { asked2.push(url); const p = Object.fromEntries((url.split('?')[1] || '').split('&').map((x) => x.split('=').map(decodeURIComponent))), reply = (x) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(x) });
    if (url.startsWith('/api/kr/daily')) return reply({ rows: [{ date: '20261209', c: 5000, v: 0 }] });
    const src = p.symbol === '001570.KS' ? half : b; return reply({ symbol: p.symbol, interval: '1d', t: src.tRaw, o: src.o, h: src.h, l: src.l, c: src.c, v: src.v, meta: { currency: 'KRW', gmtoffset: 32400, exchangeTimezoneName: 'Asia/Seoul', regularMarketTime: src.tRaw[src.tRaw.length - 1] } }); };
  const t = await says(half); check('14일째 멈춘 종목도 점검표와 같이 알림', t.includes('거래가 멈췄거나'), [t.slice(0, 200), asked2]); check('출처끼리 마지막 값이 다르면 함께 알림', t.includes('마지막 값도 출처마다 다릅니다') && t.includes('네이버 금융은 5,000입니다'), (t.match(/마지막 값도.{0,160}/) || ['없음'])[0]); globalThis.fetch = old;
};

// ---------------------------------------------------------------- 히트맵: 시가총액을 기다리지 않고 먼저 그림, 받은 시각, 다시 받기
const heatmap = async () => {
  const V = (await import('../web/js/views/heatmap.js')).default, oldTimer = globalThis.setTimeout, oldFetch = globalThis.fetch, t = Array.from({ length: 250 }, (_, i) => clock / 1000 - (249 - i) * DAY), item = (k) => ({ t, c: t.map((x, i) => 100 + k + (i === 249 ? k : 0)), gmtoffset: 0 });
  let freeCaps, sparks = 0, capAsk = 0; globalThis.setTimeout = (f, ms = 0) => realTimeout(f, 0); localStorage.m.set('sd:heatmap', JSON.stringify({ set: 'watch', period: 'd1', size: 'cap' }));
  globalThis.fetch = (url) => { const reply = (body) => ({ ok: true, status: 200, json: () => Promise.resolve(body) });
    if (url.startsWith('/api/spark')) { sparks++; return Promise.resolve(reply({ items: { AAPL: item(1), NVDA: item(2) }, fetchedAt: clock / 1000 })); }
    capAsk++; return new Promise((ok) => { freeCaps = () => ok(reply({ items: { AAPL: { marketCap: 3e12, currency: 'USD' }, NVDA: { marketCap: 4e12, currency: 'USD' } } })); }); };
  const ctx = { state: { symbol: 'AAPL' }, shared: {}, watch: { list: () => [{ symbol: 'AAPL', name: '애플' }, { symbol: 'NVDA', name: '엔비디아' }] }, go() {} }, root = new El('main'); document.body.childNodes = [root]; const off = await V.render(root, ctx); await flush();
  const says = (x) => root.textContent.includes(x), click = (x) => x.dispatchEvent(new Ev('click', { currentTarget: x, target: x })), again = () => root.all((x) => x.tagName === 'BUTTON' && x.textContent.trim() === '다시 받기')[0];
  check('시가총액이 늦어도 등락은 먼저 보임', says('관심 종목 · 하루 등락') && says('시가총액을 받는 중입니다') && !says('칸 넓이는 시가총액에 비례합니다'), root.textContent.slice(0, 200)); check('받은 시각을 적음', /12:\d\d에 받은 값/.test(root.textContent) && !!again(), root.textContent.slice(0, 200));
  freeCaps(); await flush(); check('시가총액이 오면 넓이를 맞춤', says('칸 넓이는 시가총액에 비례합니다') && !says('시가총액을 받는 중입니다'));
  click(again()); await flush(); eq('다시 받기는 시세만 새로 묻고, 시가총액은 받아 둔 것을 씀', [sparks, capAsk, says('칸 넓이는 시가총액에 비례합니다')], [2, 1, true]);
  const good = globalThis.fetch; globalThis.fetch = (url) => (url.startsWith('/api/spark') ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ items: { AAPL: { error: '실패' }, NVDA: { error: '실패' } }, fetchedAt: clock / 1000 }) }) : good(url));
  click(again()); await flush(); check('모두 실패하면 받은 시각을 적지 않고 다시 받을 단추를 둠', says('값을 받지 못함') && !/에 받은 값/.test(root.textContent) && !!again(), root.textContent.slice(0, 200));
  globalThis.fetch = good; click(again()); await flush(); check('다시 받으면 시각이 돌아옴', /12:\d\d에 받은 값/.test(root.textContent) && !says('값을 받지 못함'), root.textContent.slice(0, 200));
  off(); eq('떠나면 듣던 것을 거둠', repeats.length, 0); globalThis.setTimeout = oldTimer; globalThis.fetch = oldFetch;
};

// ---------------------------------------------------------------- 내 자료: 코드가 쓰는 모든 열쇠
const backup = async () => {
  const B = await import('../web/js/lib/backup.js'), entry = { id: 'a', date: '2026-10-01', symbol: 'NVDA', name: '엔비디아', side: 'long', status: 'plan', entry: 100, stop: 90, qty: 3 };
  const DATA = { state: { symbol: 'NVDA', name: '엔비디아', interval: '1d', range: '1y' }, names: { NVDA: '엔비디아' }, watch: [{ symbol: 'NVDA', name: '엔비디아' }], theme: 'dark', updown: 'kr', briefs: { days: { '2026-12-09': { at: 1, rows: [] } } }, bt: { v: 2, strat: 'sma', params: { sma: { fast: 5 } }, ranges: { '1d': '5y' }, multi: {}, capital: 1e7, capitals: { KRW: 2e7, USD: 1.5e4 }, taxes: { KR: 0.2 } }, chart: { marks: {}, active: [{ id: 'sma' }] },
    checks: { '2026-12-10': { plan: true } }, 'export:form': 'text', 'export:n': 120, heatmap: { group: 'sector' }, 'macro:calendar': { big: 1 }, 'macro:futures': 'CL', 'macro:growth': { tab: 'gdp' }, 'macro:stats': { span: 5 }, ml: { h: 5 }, opt: { base: 'parity' }, perf: { range: '1y' }, pf: { my: { NVDA: 1 } }, 'ob:state': { ex: 'upbit' },
    'ob:paper': { fills: [{ id: 'f1', t: 1, ex: 'krx', pair: '239340', side: 'buy', qty: 1, avg: 2000, cost: 2000, fee: 0, slipBp: 1, mid: 2000, partial: false }, { id: 'f2', t: 2, quoteAt: 2, ex: 'krx', pair: '239340', side: 'sell', qty: 1, avg: 2500, cost: 2500, fee: 0, slipBp: null, mid: null, partial: false }], carry: { 'upbit|KRW-BTC': { key: 'upbit|KRW-BTC', ex: 'upbit', pair: 'KRW-BTC', qty: 1, avg: 1, realized: 0, fees: 0, n: 4 } } },
    paper: [{ id: 'r', symbol: 'NVDA', interval: '1d', cfg: {}, startT: 1, events: [{ key: 'in:1', t: 1, price: 1 }] }], alerts: [{ id: 'q', symbol: 'NVDA', interval: '1d', expr: 'close > 1', log: [{ t: 1 }] }], 'paper:broken': [{ text: '{깨짐' }], 'alerts:broken': [{ text: '[깨짐' }], 'plan:capital': { KRW: 1e7 }, 'plan:lot': { KRW: 1 }, 'plan:risk': 1, scanner: { group: 'all' }, screener: { m: 'kr' }, sig: { h: 5 }, 'val:period': 'annual', journal: [entry],
    'draw:^GSPC': [{ type: 'hline', a: { t: 1, p: 2 } }], 'dcf:BRK-B': { wacc: 0.09 }, 'peers:005930.KS': ['000660.KS'] };
  const LEFT = ['notify', 'backup', 'alertsSeen', 'paperSeen'];
  // 화면 코드가 이름을 적어 저장하는 열쇠를 글에서 직접 찾아, 위의 자료에 빠진 것이 없는지 본다
  if (typeof readFile === 'function') {
    const at = (d, l) => l.split(' ').map((f) => `web/js/${d}/${f}.js`), files = ['web/js/app.js', ...at('views', 'backtest chart export guide heatmap journal macro mlcard options orderbook performance portfolio scanner screener signals valuation alertcard paperrun overview verdict'), ...at('data', 'notify paperloop alertloop'), ...at('lib', 'journal')];
    const found = new Set(); for (const f of files) { const s = readFile(f); for (const m of s.matchAll(/store\.set\(\s*[`'"]([^`'"$]+)/g)) found.add(m[1]); for (const m of s.matchAll(/(?:KEY|Key|key) = [`'"]([a-z]+(?::[a-z]+)?:?)(?:\$\{[a-zA-Z.]+\})?[`'"][,;]/g)) if (m[1] !== 'sd:') found.add(m[1]); }
    check('열쇠를 찾아냄', found.size > 25 && ['journal', 'draw:', 'dcf:', 'peers:', 'alerts', 'paper'].every((k) => found.has(k)), [...found]);
    eq('코드가 쓰는 열쇠는 모두 내 자료가 앎', [...found].filter((k) => !LEFT.includes(k) && !Object.keys(DATA).some((d) => d === k || (k.endsWith(':') && d.startsWith(k)))), []);
  }
  eq('모르는 항목으로 떨어지는 열쇠가 없음', Object.keys(DATA).filter((k) => B.kindOf(k).id === 'other'), []);
  const s = box(); for (const [k, v] of Object.entries(DATA)) s.setItem(`sd:${k}`, JSON.stringify(v)); for (const k of LEFT) s.setItem(`sd:${k}`, '1');
  const keys = () => [...s.m.keys()].map((k) => k.slice(3)), file = B.readBackup(B.makeBackup(B.readTexts(s, keys()), clock)), to = box(); eq('버리는 것 없이 읽음', [file.bad, file.other, file.unreadable], [[], [], 0]);
  for (const mode of ['merge', 'replace']) {
    to.m.clear(); const done = B.applyAll(to, B.planRestore({}, file, mode).changes), got = Object.fromEntries([...to.m].map(([k, v]) => [k.slice(3), JSON.parse(v)]));
    eq(`빈 브라우저로 왕복(${mode}): 열쇠가 모두 있음`, [done.ok, Object.keys(got).sort()], [true, Object.keys(DATA).sort()]); eq(`값이 같음(${mode})`, Object.keys(DATA).filter((k) => k !== 'journal' && JSON.stringify(got[k]) !== JSON.stringify(DATA[k])), []); eq(`일지의 내용(${mode})`, [got.journal[0].id, got.journal[0].entry, got.journal[0].stop, got.journal[0].qty, got.journal[0].status], ['a', 100, 90, 3, 'plan']);
  }
  // 백테스트 설정의 예전 모양(세금과 자금이 하나뿐이던 때)도 그대로 왕복하고, 되살린 뒤 읽을 때 옮겨진다
  const BT = await import('../web/js/lib/btsettings.js'), old = { strat: 'sma', tax: 0.2, capital: 1e7, params: {}, ranges: { '1d': '2y' } }, f2 = B.readBackup(B.makeBackup({ bt: JSON.stringify(old) }, clock)), rd = BT.readSettings(f2.data.bt, {});
  eq('예전 백테스트 설정', [f2.bad, f2.data.bt, rd.taxes, rd.capital, rd.ranges], [[], old, { KR: 0.2 }, 1e7, { '1d': '2y' }]); const v2 = BT.readSettings(file.data.bt, {}); eq('지금 모양의 자금과 세금', [BT.capitalOf(v2, 'KRW'), BT.capitalOf(v2, 'USD'), BT.taxOf(v2, 'KR')], [2e7, 1.5e4, 0.2]);
  // 모두 지우기: 열쇠가 하나도 남지 않고, 이 탭에 남은 적다 만 일지 항목도 지워진다. 합치기는 건드리지 않는다
  const D = { cur: { symbol: 'NVDA', tags: [] }, id: null, typed: [] }, J = await import('../web/js/lib/journal.js'); J.saveDraft(D); B.applyAll(to, new Map([['theme', 'light']])); eq('불러오기는 적다 만 항목을 두어 둠', J.readDraft(), D);
  B.applyAll(s, new Map(keys().map((k) => [k, null]))); eq('모두 지우기', [s.length, J.readDraft()], [0, null]);
};

// ---------------------------------------------------------------- 용어 풀이
const glossary = async () => {
  const { TERMS } = await import('../web/js/lib/glossary.js');
  eq('이 화면들의 이름표에 풀이가 있음', ['호가 중간값', '호가 받은 시각', '평균 단가', '평가 손익', '실현 손익', '가장 좋은 호가 대비', '테더에 붙은 웃돈', '차이 (환율 기준)', '매수호가', '매도호가', '콜 스프레드', '아이언 콘도르', '칼라(주식+풋 매수+콜 매도)', '이동평균 배열', '칼마', '오메가', '꼬리 비율', '첨도(초과)', '연환산 수익률(CAGR)', '1년 고점 대비', 'EPS', 'BPS'].filter((x) => !TERMS[x]), []);
  if (typeof readFile === 'function') { const s = readFile('web/js/views/options.js'); eq('예시 조합의 이름이 화면과 같음', Object.keys(TERMS).filter((k) => /스트래들|스프레드|콘도르|커버드|보호 풋|칼라/.test(k) && !s.includes(`'${k}'`)), []); }
};

for (const f of [orderbook, scan, tail, coins, journalView, halted, heatmap, backup, glossary]) { try { await f(); } catch (e) { fail++; fails.push(`${f.name}: 예외 ${e && e.message} ${e && e.stack}`); } }
out(fails.length ? `✗ ${fails.join('\n✗ ')}` : '모두 맞음'); out(`결과: 통과 ${pass}건, 실패 ${fail}건`); if (fail) throw new Error('검사 실패');
