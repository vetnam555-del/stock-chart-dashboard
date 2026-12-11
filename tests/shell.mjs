// 앱 뼈대의 검산: 주소 읽기, 손상된 저장값, 종목 찾기의 순서, 시세 줄, 새 알림 수, 안내 보기, 색의 대비, AI 내보내기 글, 용어 풀이, 내 자료의 백업과 되살리기. 실행: jsc -m tests/shell.mjs
// app.js 는 불러오는 순간 화면을 그리므로 작은 가짜 문서와 손으로 돌리는 시계를 먼저 놓고 불러온다.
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
  insertBefore(node, before) { if (node.parentNode) node.parentNode.removeChild(node); const i = this.childNodes.indexOf(before); this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, node); node.parentNode = this; }
  get children() { return this.childNodes.filter((x) => x.tagName !== '#TEXT'); }
  get firstChild() { return this.childNodes[0] || null; } removeChild(x) { this.childNodes = this.childNodes.filter((y) => y !== x); } remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') { this.id = v; byId[v] = this; } } getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; } removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); } removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((x) => x !== f); }
  dispatchEvent(e) { for (const f of [...(this.on[e.type] || [])]) f(e); return true; }
  get classList() { const c = this; return { add(x) { c.className += ` ${x}`; }, remove(x) { c.className = c.className.split(' ').filter((y) => y !== x).join(' '); }, contains: (x) => c.className.split(' ').includes(x) }; }
  get textContent() { return this.data != null ? this.data : this.childNodes.map((x) => x.textContent).join(''); } set textContent(v) { this.childNodes = []; this.append(text(v)); }
  focus() { const a = document.activeElement; if (a === this) return; if (a) a.dispatchEvent(new Ev('blur')); document.activeElement = this; this.dispatchEvent(new Ev('focus')); } blur() { if (document.activeElement === this) { document.activeElement = null; this.dispatchEvent(new Ev('blur')); } }
  contains(x) { return x === this || this.childNodes.some((y) => y.contains && y.contains(x)); } getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; }
  all(f, got = []) { for (const x of this.childNodes) { if (f(x)) got.push(x); if (x.all) x.all(f, got); } return got; }
  querySelector(s) { return s.startsWith('#') ? byId[s.slice(1)] || null : this.all((x) => x.tagName === s.split(' ').pop().toUpperCase())[0] || null; } querySelectorAll(s) { return s === 'a[data-go]' ? this.all((x) => x.tagName === 'A' && x.dataset.go) : []; }
}
const text = (d) => { const x = new El('#text'); x.data = String(d); return x; };
globalThis.Node = El; globalThis.Event = Ev;
globalThis.document = Object.assign(new El('document'), { documentElement: new El('html'), body: new El('body'), activeElement: null, visibilityState: 'visible', title: '', createElement: (t) => new El(t), createTextNode: text }); document.append(document.body);
for (const id of ['quote', 'controls', 'q', 'results', 'results-msg', 'results-list', 'nav', 'main', 'foot', 'live']) { const x = new El(id === 'q' ? 'input' : 'div'); x.setAttribute('id', id); (id === 'main' ? (() => { const s = new El('div'); document.body.append(s); return s; })() : document.body).append(x); }
const win = new El('window'); globalThis.window = globalThis; globalThis.addEventListener = win.addEventListener.bind(win); globalThis.removeEventListener = win.removeEventListener.bind(win); globalThis.dispatchEvent = win.dispatchEvent.bind(win); globalThis.scrollY = 0; globalThis.scrollTo = () => {}; globalThis.getSelection = () => '';
// 차트는 그리지 않는다(크기가 0이면 그리지 않고 넘어간다)
globalThis.ResizeObserver = class { observe() {} disconnect() {} }; globalThis.requestAnimationFrame = () => 0; globalThis.cancelAnimationFrame = () => {}; globalThis.performance = globalThis.performance || { now: () => 0 };
globalThis.getComputedStyle = () => ({ overflowY: 'auto', getPropertyValue: () => '#257de0' }); globalThis.history = { state: null, replaceState(s) { this.state = s; } };
const saved = new Map(); globalThis.localStorage = { getItem: (k) => (saved.has(k) ? saved.get(k) : null), setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k), key: (i) => [...saved.keys()][i], get length() { return saved.size; } };
let hash = '#/guide/%E0%A4%A'; globalThis.location = { get hash() { return hash; }, set hash(v) { if (v === hash) return; hash = v; history.state = null; dispatchEvent(new Ev('hashchange')); } };
// 손으로 돌리는 시계: advance(ms) 만큼 지나면 그때까지 잡힌 일을 차례로 한다
let clock = Date.UTC(2026, 11, 10, 3), jobs = [], jobId = 0; const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock); } static now() { return clock; } };
globalThis.setTimeout = (f, ms = 0) => { jobs.push({ id: ++jobId, at: clock + ms, f }); return jobId; }; globalThis.clearTimeout = (id) => { jobs = jobs.filter((j) => j.id !== id); }; const every = []; globalThis.setInterval = (f, ms) => every.push({ f, ms }); globalThis.clearInterval = () => {};
const advance = async (ms) => { const end = clock + ms; for (;;) { const j = jobs.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!j) break; clock = Math.max(clock, j.at); jobs = jobs.filter((x) => x !== j); j.f(); await flush(4); } clock = end; await flush(4); };
// 가짜 서버: 검색은 손으로 답을 보낸다
const calls = [], waiting = [], books = []; let price = 100, dead = new Set(), weak = new Set();   // weak: 잠깐 받지 못하는 종목(502)
const reply = (body, status = 200) => ({ ok: status < 400, status, json: () => Promise.resolve(body) });
globalThis.fetch = (url) => {
  calls.push(url); const p = Object.fromEntries((url.split('?')[1] || '').split('&').filter(Boolean).map((x) => x.split('=').map(decodeURIComponent)));
  if (url.startsWith('/api/search')) return new Promise((res) => waiting.push({ q: p.q, answer: (items) => res(reply({ items })), fail: () => res(reply({ error: { message: '검색 출처가 답하지 않습니다' } }, 502)) }));
  if (url.startsWith('/api/orderbook')) return new Promise((res) => books.push(() => res(reply({ asks: [[101, 1]], bids: [[99, 1]] }))));
  if (url.startsWith('/api/chart')) { if (weak.has(p.symbol)) return Promise.resolve(reply({ error: { message: '출처가 답하지 않습니다' } }, 502)); if (dead.has(p.symbol)) return Promise.resolve(reply({ error: { message: '이 종목 기호를 찾지 못했습니다' } }, 404)); const t = [1, 2, 3].map((i) => clock / 1000 - (4 - i) * 86400); return Promise.resolve(reply({ symbol: p.symbol, interval: p.interval, t, o: [1, 1, 1], h: [1, 1, 1], l: [1, 1, 1], c: [90, 95, price], v: [1, 1, 1], meta: { currency: p.symbol === 'VOD.L' ? 'GBp' : 'USD', longName: `${p.symbol} Inc`, exchangeTimezoneName: 'America/New_York', gmtoffset: -18000, regularMarketTime: clock / 1000, ...(p.symbol === '000270.KS' ? { liveTime: clock / 1000, liveSource: '네이버 금융', delayedTime: clock / 1000 - 1200 } : {}) } })); }
  return Promise.resolve(reply({ upstreamCalls: 1, cacheHits: 2, errors: 0, recent: [], byHost: {} }));
};
const charts = (s) => calls.filter((u) => u.startsWith('/api/chart') && u.includes(`symbol=${encodeURIComponent(s)}&`) && u.includes('range=1mo')).length;
const $ = (id) => byId[id];

const app = async () => {
  // 손상된 저장값으로 시작한다: 어느 것도 앱을 멈추면 안 된다
  saved.set('sd:state', 'null'); saved.set('sd:names', '"깨짐"'); saved.set('sd:watch', '{"a":1}'); saved.set('sd:updown', '"이상함"');
  const errs = []; if (!globalThis.console || !console.error) globalThis.console = { log() {} }; const realErr = console.error; console.error = (...a) => errs.push(a.map(String).join(' '));
  const A = await import('../web/js/app.js'); await flush(60); await advance(100);
  // ---- 주소
  eq('주소 읽기', ['#/chart/NVDA', '#/chart/brk.b', '#/chart/%5EGSPC', '#/chart', '', '#/none/AAPL', '#/constructor/AAPL'].map((x) => { const r = A.parseRoute(x); return [r.view, r.symbol, r.bad]; }),
    [['chart', 'NVDA', false], ['chart', 'BRK-B', false], ['chart', '^GSPC', false], ['chart', null, false], ['overview', null, false], ['overview', 'AAPL', false], ['overview', 'AAPL', false]]);
  eq('깨진 주소와 종목이 될 수 없는 글자는 오류 대신 bad', ['#/chart/%', '#/chart/%E0%A4%A', '#/chart/%3Cb%3E', `#/chart/${'A'.repeat(25)}`].map((x) => { const r = A.parseRoute(x); return [r.symbol, r.bad]; }), [[null, true], [null, true], [null, true], [null, true]]);
  check('깨진 주소와 손상된 저장값으로 열어도 기본 종목과 그 보기가 나옴', document.title === '엔비디아 100.00 · 안내 · 주식 차트 분석 대시보드' && $('main').textContent.includes('처음 쓸 때') && $('nav').textContent.includes('백테스트'), [document.title, errs]);
  check('주소를 읽지 못했다고 알림', /읽지 못했습니다\. .*: 엔비디아/.test(byId.toasts ? byId.toasts.textContent : ''), byId.toasts && byId.toasts.textContent);
  check('처음 열 때 머리글 시세를 한 번만 받음', charts('NVDA') === 1, charts('NVDA'));
  eq('지금 보기만 aria-current', $('nav').all((x) => x.getAttribute && x.getAttribute('aria-current') === 'page').map((x) => x.textContent), ['안내']);

  // ---- 시세 줄의 새로 받기
  const t0 = $('nav').childNodes[0]; price = 101; await advance(60500); const c1 = charts('NVDA'); await advance(1000);
  eq('답을 받은 지 61초 뒤에 새로 묻고(60초 저장본이 지난 뒤) 탭 제목을 고침', [c1, charts('NVDA'), document.title.slice(0, 11)], [1, 2, '엔비디아 101.00'.slice(0, 11)]);
  check('메뉴를 새로 만들지 않아 자판 초점이 남음', $('nav').childNodes[0] === t0);
  document.visibilityState = 'hidden'; await advance(300000); const c2 = charts('NVDA'); document.visibilityState = 'visible'; document.dispatchEvent(new Ev('visibilitychange')); await flush();
  eq('가려져 있는 동안은 쉬고 다시 보이면 바로 받음', [c2, charts('NVDA')], [2, 3]);
  dead.add('NVDA'); await advance(61500); check('새로 받지 못하면 앞 값을 지우지 않고 그렇다고 적음', /101\.00/.test($('quote').textContent) && /앞서 받은 값/.test($('quote').textContent), $('quote').textContent); dead.clear();
  // 잠에서 깬 뒤: 그사이 타이머가 돌지 않았어도 5초마다 시계를 보고 'N일 전'을 고치고 새로 묻는다
  await advance(61500); const eye = every.find((x) => x.ms === 5000), ago = () => (/· (방금|\d+\S+ 전)/.exec($('quote').textContent) || [])[1] || $('quote').textContent, a0 = ago(), c3 = charts('NVDA'); jobs = []; clock += 3 * 86400000; eye.f(); const a1 = ago(), c4 = charts('NVDA'); eye.f(); await flush(); eq('잠에서 깨면 글자를 바로 고치고 한 번만 물음', [a0, a1, c4 - c3, charts('NVDA') - c3], ['방금', '3일 전', 1, 1]);
  weak.add('NVDA'); await advance(61500); const c5 = charts('NVDA'); weak.clear(); price = 102; await advance(15500); eq('잠깐 받지 못했으면 15초 뒤에 다시 물음', [charts('NVDA') - c5, /102\.00/.test($('quote').textContent), /앞서 받은 값/.test($('quote').textContent)], [1, true, false]); price = 101;

  // ---- 종목 찾기
  const q = $('q'), type = (v) => { q.value = v; q.dispatchEvent(new Ev('input')); }, key = (k, o = {}) => q.dispatchEvent(new Ev('keydown', { key: k, ...o })), opts = () => $('results-list').childNodes.map((x) => x.childNodes[0].textContent), I = (s, name = s) => ({ symbol: s, name, exchange: 'X', type: 'EQUITY' });
  q.focus(); type('apple'); await advance(300); waiting.pop().answer([I('AAPL', '애플'), I('APLE')]); await flush();
  eq('결과와 목록 표시', [opts(), q.getAttribute('aria-expanded'), q.getAttribute('aria-activedescendant'), /주식/.test($('results-list').textContent)], [['AAPL', 'APLE'], 'true', 'opt-0', true]);
  key('ArrowDown'); eq('화살표로 고르면 화면 읽기 프로그램에도 알림', [q.getAttribute('aria-activedescendant'), $('results-list').childNodes[1].getAttribute('aria-selected')], ['opt-1', 'true']);
  type('005930'); eq('글자가 바뀌면 앞 결과를 바로 지움', [opts(), q.getAttribute('aria-activedescendant')], [[], null]);
  key('Enter'); await flush(); eq('결과를 기다리는 동안의 Enter 는 아무 종목도 열지 않음', [hash, waiting.length], ['#/guide/%E0%A4%A', 1]);
  waiting.pop().answer([I('005930.KS', '삼성전자')]); await flush();
  eq('답이 오면 첫 결과를 엶', [hash, $('results').hidden, q.value], ['#/guide/005930.KS', true, '']);
  q.focus(); type('tesla'); await advance(300); const late = waiting.pop(); type('toyota'); await advance(300); const now = waiting.pop(); late.answer([I('TSLA')]); await flush(); eq('늦게 온 앞 검색의 답은 버림', opts(), []);
  now.answer([I('7203.T')]); await flush(); eq('지금 말의 답만 보임', opts(), ['7203.T']);
  type('sony'); await advance(300); const gone = waiting.pop(); key('Escape'); gone.answer([I('6758.T')]); await flush(); eq('닫은 뒤에 온 답이 목록을 다시 열지 않음', [$('results').hidden, opts()], [true, ['7203.T'].slice(1)]);
  q.focus(); type('000000'); key('Enter'); waiting.pop().answer([]); await flush(); check('찾지 못한 여섯 자리 숫자는 열지 않음(시장을 알 수 없다)', hash === '#/guide/005930.KS' && /찾지 못했습니다/.test($('results-msg').textContent), hash);
  type('brk.b'); key('Enter'); waiting.pop().answer([]); await flush(); eq('찾지 못한 기호는 야후 표기로 바꿔 엶', hash, '#/guide/BRK-B');
  q.focus(); type('삼성'); await advance(300); waiting.pop().answer([I('005930.KS', '삼성전자'), I('006400.KS')]); await flush(); key('Enter', { isComposing: true }); check('한글을 조합하는 중의 Enter 는 고르기가 아님', hash === '#/guide/BRK-B'); q.dispatchEvent(new Ev('input')); eq('조합을 마치며 같은 글자가 한 번 더 와도 결과가 남음', opts().length, 2); key('Escape');
  q.focus(); type('gspc'); await advance(300); waiting.pop().answer([I('SPY'), I('GSPC')]); await flush(); eq('적은 말과 똑같은 기호가 있으면 그것부터 고름', q.getAttribute('aria-activedescendant'), 'opt-1'); key('Escape');

  // 점으로 적은 주식 종류, 옵션 계약, 검색 출처가 쉬는 때
  q.focus(); type('brk.a'); key('Enter'); const cls = waiting.pop(); cls.answer([I('BRKU'), I('BRK-A', '버크셔')]); await flush(); eq("'brk.a'는 BRK-A 로 바꿔 찾고 그 주식을 엶", [cls.q, hash], ['BRK-A', '#/guide/BRK-A']);
  q.focus(); type('bf.b'); key('Enter'); waiting.pop().answer([I('BFB'), { ...I('BFB280121P00020000'), type: 'OPTION' }]); await flush(); eq('목록에 그 주식이 없으면 엉뚱한 것 대신 적은 기호를 엶', hash, '#/guide/BF-B');
  q.focus(); type('amd put'); await advance(300); waiting.pop().answer([{ ...I('AMD270115P00100000'), type: 'OPTION' }, { ...I('AMD270115P00110000'), type: 'OPTION' }]); await flush(); key('Enter'); eq('옵션 계약은 스스로 고르지 않음', [hash, q.getAttribute('aria-activedescendant')], ['#/guide/BF-B', null]);
  key('ArrowUp'); const up = q.getAttribute('aria-activedescendant'); key('ArrowDown'); eq('고른 것이 없을 때의 화살표: 위는 끝, 아래는 처음', [up, q.getAttribute('aria-activedescendant')], ['opt-1', 'opt-0']); key('Escape');
  q.focus(); type('amd'); key('Enter'); waiting.pop().fail(); await flush(); eq('검색이 실패해도 기호 + Enter 는 그 기호를 엶', [hash, $('results').hidden], ['#/guide/AMD', true]);
  q.focus(); type('000660'); key('Enter'); waiting.pop().fail(); await flush(); check('검색이 실패했을 때도 여섯 자리 숫자는 열지 않음', hash === '#/guide/AMD' && /검색하지 못했습니다/.test($('results-msg').textContent) && !/그대로 엽니다/.test($('results-msg').textContent), $('results-msg').textContent);
  type('tsla'); await advance(300); waiting.pop().fail(); await flush(); check('Enter 를 누르지 않았으면 열 수 있다고 알림', hash === '#/guide/AMD' && /그대로 엽니다: TSLA/.test($('results-msg').textContent), $('results-msg').textContent); key('Enter'); eq('그때 Enter', hash, '#/guide/TSLA');

  // 종목 + 화면: 검색에는 종목만 보내고, 선택은 종목·화면이 든 주소 하나로 이동한다.
  q.focus(); type('비트코인   차트'); await advance(300); const btc = waiting.pop(); eq('화면명과 구분 공백을 빼고 찾음', btc.q, '비트코인'); btc.answer([I('BTC-USD', '비트코인'), I('BTC-KRW', '비트코인(원화)')]); await flush();
  check('검색 결과에 여는 화면 표시', /차트 열기/.test($('results-list').textContent)); key('ArrowDown'); key('Enter'); eq('고른 거래쌍의 차트로 이동', hash, '#/chart/BTC-KRW'); await flush(60);
  q.focus(); type('ETH 백테스트'); key('Enter'); const eth = waiting.pop(); eth.answer([I('ETH-USD', '이더리움')]); await flush(); eq('응답 전 Enter도 올바른 종목·화면으로 이동', [eth.q, hash], ['ETH', '#/backtest/ETH-USD']);
  q.focus(); type('NOTREAL Chart'); key('Enter'); waiting.pop().answer([]); await flush(); check('없는 대상은 이동하지 않고 알림', hash === '#/backtest/ETH-USD' && /일치하는 종목이 없습니다/.test($('results-msg').textContent)); key('Escape');
  q.focus(); type('Example Bank'); await advance(300); const bank = waiting.pop(); eq('일반 복합 이름은 그대로 검색', bank.q, 'Example Bank'); bank.answer([]); key('Escape');

  // ---- 없는 종목, 단위
  dead.add('ZZZZQ'); location.hash = '#/guide/ZZZZQ'; check('종목을 바꾸면 앞 종목의 값이 바로 사라짐', !/\d/.test(document.title) && !/100|101/.test($('quote').textContent), document.title); await flush();
  check('없는 기호: 탭 제목과 안내', /^ZZZZQ 시세 없음/.test(document.title) && /이름으로 찾아/.test($('quote').textContent) && /돌아가기/.test($('quote').textContent), [document.title, $('quote').textContent]);
  const said = $('quote').childNodes.slice(), asked = calls.filter((u) => u.includes('ZZZZQ')).length; for (let i = 0; i < 5; i++) await advance(61500);
  eq('없는 기호는 되풀이해 묻지 않고, 안내와 단추를 새로 만들지 않음', [calls.filter((u) => u.includes('ZZZZQ')).length - asked, $('quote').childNodes.length === said.length && $('quote').childNodes.every((x, i) => x === said[i]), $('quote').all((x) => x.attrs && x.attrs.role === 'alert').length], [0, true, 0]);
  location.hash = '#/guide/000270.KS'; await flush(); const tip = () => $('q-age').title || $('q-age').getAttribute('title'), tips = [tip()]; location.hash = '#/guide/AAPL'; await flush(); tips.push(tip()); eq('체결 시각의 풀이는 실제로 받은 곳을 말함', tips.map((x) => [/네이버 금융에서 받습니다/.test(x), /시세 제공처가 알려 준/.test(x)]), [[true, false], [false, true]]);
  location.hash = '#/guide/VOD.L'; await flush(); const unit = $('quote').all((x) => x.textContent === 'GBp' && x.getAttribute('title'))[0]; check('펜스라고 풀어 줌, 시장은 나라 이름', unit && /파운드/.test(unit.getAttribute('title')) && /영국/.test($('quote').textContent), $('quote').textContent);

  // ---- 관심 종목. 보기가 받는 ctx 로 확인한다
  const ctx = await new Promise((res) => { import('../web/js/views/guide.js').then((m) => { const r = m.default.render; m.default.render = (root, c) => { m.default.render = r; res(c); return r(root, c); }; location.hash = '#/guide/AAPL'; }); });
  const first = ctx.watch.list(); eq('손상된 관심 종목 대신 기본 목록', [first.length, first[0].symbol], [24, 'NVDA']);
  ctx.watch.add('VOD.L', '보다폰'); check('넣기와 알맞은 조사', ctx.watch.list().length === 25 && /관심 종목에 넣었습니다: 보다폰/.test(byId.toasts.textContent), byId.toasts.textContent);
  eq('넣은 이름을 다른 보기도 씀', ctx.nameOf('VOD.L'), 'VOD.L Inc'); ctx.watch.add('ZZZ9.T', '소니'); eq('아직 모르는 종목이면 넣은 이름을 기억함', [ctx.nameOf('ZZZ9.T'), JSON.parse(saved.get('sd:names'))['ZZZ9.T']], ['소니', '소니']); ctx.watch.remove('ZZZ9.T');
  ctx.watch.reset(); check("'기본 목록으로'는 직접 넣은 종목을 지움", ctx.watch.list().length === 24 && !ctx.watch.has('VOD.L')); saved.delete('sd:watch'); ctx.watch.list()[0].name = '바꿈'; ctx.watch.list().push({ symbol: 'X' }); eq('목록을 받아 고쳐도 원본은 그대로', [ctx.watch.list().length, ctx.watch.list()[0].name], [24, '엔비디아']);
  saved.set('sd:watch', JSON.stringify([null, { symbol: 'AAPL' }, { name: 'x' }])); eq('망가진 줄만 빼고 읽음', ctx.watch.list(), [{ symbol: 'AAPL', name: '애플' }]);

  // ---- 새 보기는 맨 위부터, 뒤로 가면 보던 자리
  await flush(); const main = $('main'); main.scrollTop = 900; const sGuide = history.state, hGuide = hash; location.hash = '#/heatmap/AAPL'; await flush(60); eq('다른 보기는 맨 위부터', main.scrollTop, 0);
  check('초점은 새 보기의 제목으로', document.activeElement && (document.activeElement.tagName === 'H2' || document.activeElement === main), document.activeElement && document.activeElement.tagName); await advance(100); check('무엇을 열었는지 들려줌', /애플 히트맵/.test($('live').textContent), $('live').textContent);
  hash = hGuide; history.state = sGuide; dispatchEvent(new Ev('hashchange')); await flush(60); eq('뒤로 가면 보던 자리로', main.scrollTop, 900);
  main.scrollTop = 400; location.hash = '#/guide/MSFT'; await flush(60); eq('종목만 바뀌면 자리를 그대로 둠', main.scrollTop, 400);
  // ---- 안내: 칸으로 바로 가는 주소, 낡은 글, 내 자료
  saved.delete('sd:backup'); saved.set('sd:journal', JSON.stringify([{ id: 'j', date: '2026-10-01', symbol: 'NVDA', side: 'long', status: 'plan', entry: 1 }]));
  location.hash = '#/guide/NVDA/mydata'; await flush(60); await advance(10); const guide = main.textContent;
  eq('네 번째 칸이 있어도 보기와 종목은 그대로 읽음', [A.parseRoute('#/guide/NVDA/mydata').view, A.parseRoute('#/guide/NVDA/mydata').symbol, A.parseRoute('#/guide/NVDA/mydata').bad], ['guide', 'NVDA', false]);
  eq('그 칸의 제목으로 초점이 감', main.all((e) => e === document.activeElement).map((e) => e.textContent), ['내 자료']);
  eq('있는 칸', ['처음 쓸 때', '용어 풀이', '내 자료', '기능별 상태', '자료 출처와 지연', '값이 다를 때', '지금 서버 상태'].filter((x) => !main.all((e) => e.tagName === 'H3' && e.textContent === x).length), []);
  check('내 자료의 개수와 단추', guide.includes('매매 일지 1건') && ['모두 내려받기', '불러오기', '자료 모두 지우기'].every((t) => main.all((e) => e.tagName === 'BUTTON' && e.textContent === t).length === 1));
  const { INDICATORS } = await import('../web/js/views/chartdefs.js'), { STRATEGIES } = await import('../web/js/lib/strategies.js'); check('지표와 전략의 개수는 코드에서 센 값', guide.includes(`지표 ${INDICATORS.length}가지`) && guide.includes(`전략 ${STRATEGIES.length}가지`));
  eq('틀린 것으로 드러난 글이 남아 있지 않음', ['최근 200봉으로 돌아', '5,230건', 'tests/', 'web/js', '왼쪽 메뉴에서', '매개변수 차이)', '다음 해 같은 달', '예측한 값'].filter((x) => guide.includes(x)), []);
  eq('붙여 쓰는 조사: 로마자 뒤에 조사를 띄어 쓰지 않음', (guide.match(/[A-Za-z0-9] (은|는|이|가|을|를|만|에는|에서|으로|로|와|과|만|도)[ (]/g) || []), []);
  check('TA-Lib과 미국 소비자물가의 글', /1,117건 가운데 830건\(56개 함수\)/.test(guide) && /나머지 287건/.test(guide) && /2025년 10월과 2026년 10월의 전년 대비/.test(guide) && /\.cache/.test(guide));
  // 종목이 든 주소는 종목이 바뀌면 따라 바뀐다(안내 보기와 아래쪽 줄은 다시 그려지지 않는다)
  dispatchEvent(new Ev('sd:backup')); await flush(60); ctx.setSymbol('AAPL', '애플'); await flush(60);
  eq('아래쪽 줄과 안내 표의 주소가 지금 종목을 따라감', [$('foot').all((e) => e.tagName === 'A').map((e) => e.attrs.href), main.all((e) => e.tagName === 'A' && e.textContent === '차트').map((e) => e.attrs.href)[0]], [['#/guide/AAPL/mydata', '#/guide/AAPL/sources'], '#/chart/AAPL']);
  const src = $('foot').all((e) => e.tagName === 'A')[1]; location.hash = '#/guide/AAPL/sources'; await flush(60); await advance(10); $('q').focus(); src.dispatchEvent(new Ev('click', { currentTarget: src })); await advance(10); eq('같은 주소를 다시 눌러도 그 칸으로 감', document.activeElement && document.activeElement.textContent, '자료 출처와 지연');
  // 점선 밑줄이 있는 이름표: 정렬되는 머리글은 손가락으로 눌렀을 때만 풀이를 보여 준다
  const th = new El('th'); th.className = 'sortable'; th.title = '풀이 글'; th.append(text('꼬리표 ↓')); const tap = (pointerType) => { byId.toasts.childNodes = []; document.dispatchEvent(new Ev('pointerdown', { pointerType })); document.dispatchEvent(new Ev('click', { target: { closest: (s) => (/\.tbl th\[title\](,|$)/.test(s) ? th : null) } })); return byId.toasts.textContent; };
  eq('정렬되는 머리글의 풀이', [tap('mouse'), tap('touch')], ['', '꼬리표: 풀이 글']);
  // 한 벌의 링크를 화면 크기에 따라 기본 세 보기와 전체 메뉴로 쓴다.
  const nav = $('nav'), menuButton = nav.all((x) => x.tagName === 'BUTTON')[0], extra = byId['other-views'];
  eq('기본 세 보기와 나머지 열네 보기', [nav.children.filter((x) => x.tagName === 'A').map((x) => x.textContent), extra.all((x) => x.tagName === 'A').length], [['한눈에', '차트', '종합 판단'], 14]);
  menuButton.dispatchEvent(new Ev('click')); eq('전체 보기 펼침 상태를 읽을 수 있음', [menuButton.getAttribute('aria-expanded'), nav.dataset.expanded, menuButton.getAttribute('aria-controls')], ['true', 'true', extra.id]);
  nav.dispatchEvent(new Ev('keydown', { key: 'Escape' })); eq('Esc로 접으면 전체 보기로 초점 복귀', [nav.dataset.expanded, document.activeElement === menuButton], ['false', true]);
  menuButton.dispatchEvent(new Ev('click')); location.hash = '#/export/AAPL'; await flush(60); eq('다른 보기로 가면 메뉴를 닫고 현재 보기 이름을 알림', [nav.dataset.expanded, menuButton.getAttribute('aria-label')], ['false', '전체 보기, 현재 AI 내보내기']);
  await advance(10); check('봉 간격의 이름은 붙여 씀', /일봉/.test(main.textContent) && !/[일주월분] 봉/.test(main.textContent), main.textContent.slice(0, 300));
  check('내보낼 글에 조사를 잘못 붙이지 않음', main.textContent.includes('제가 보는 종목은 애플(AAPL)이고,'));
  // 한눈에의 눈에 보이는 순서와 DOM 순서가 함께 바뀌고 새 차트를 만들지 않는다.
  const media = new El('media'); media.matches = true; globalThis.matchMedia = () => media;
  every.length = 0; location.hash = '#/overview/AAPL'; await flush(120);
  const leadHeading = () => main.all((x) => x.tagName === 'H3')[0]; const mobileLead = leadHeading();
  eq('모바일 한눈에에서 가격을 맨 먼저 읽음', mobileLead.textContent, '가격');
  media.matches = false; media.dispatchEvent(new Ev('change')); eq('넓은 한눈에의 첫 카드는 근거', leadHeading().textContent, '강세·약세 근거');
  media.matches = true; media.dispatchEvent(new Ev('change')); check('화면 폭을 되돌려도 같은 가격 카드', leadHeading() === mobileLead);
  const poll = every.find((x) => x.ms === 3000); poll.f(); poll.f(); await flush(); const held = books.length; books[0](); await flush(); poll.f(); await flush(); eq('답을 기다리는 동안 호가를 또 묻지 않고, 답이 오면 다시 물음', [held, books.length], [1, 2]);
  location.hash = '#/guide/NVDA/mydata'; await flush(60); await advance(10);
  // 한 달 넘게 내려받지 않았으면 아래쪽 줄에 한 마디. 내려받으면 사라진다
  saved.set('sd:backup', JSON.stringify({ since: clock - 40 * 86400000 })); dispatchEvent(new Ev('sd:backup')); await flush(60);
  const link = () => $('foot').all((e) => e.tagName === 'A' && /mydata$/.test(e.attrs.href || e.href || '')).length; eq('오래 내려받지 않았으면 알림', [link(), /아직 파일로 내려받아 두지 않았습니다/.test($('foot').textContent)], [1, true]);
  saved.set('sd:backup', JSON.stringify({ savedAt: clock })); dispatchEvent(new Ev('sd:backup')); await flush(60); eq('내려받은 뒤에는 없음', link(), 0);
  console.error = realErr;
};

// ---- 용어 풀이
const glossary = async () => {
  const { GLOSSARY, TERMS, findTerms } = await import('../web/js/lib/glossary.js'), names = GLOSSARY.flatMap((g) => [g.name, ...g.also]), twice = names.filter((x, i) => names.indexOf(x) !== i);
  eq('같은 이름이 두 번 나오지 않음', twice, []); eq('풀이는 합니다체 문장', GLOSSARY.filter((g) => !/(니다|세요)(\([^)]*\))?\.$/.test(g.text)).map((g) => [g.name, g.text.slice(-20)]), []);
  eq('한눈에 보기에 나오는 말은 모두 풀이가 있음', ['총수익률', '샤프', '최대 낙폭', 'PER', 'PBR', 'ROE', '영업이익률', '연 변동성', '하루 VaR 95%', '베타', 'HRP 비중', '최대 샤프 비중', 'DCF 주당 가치', 'EMA 눌림목', '몬테카를로', '슬리피지', '중앙값', '얼티밋 오실레이터', '얼서 지수(Ulcer)', '사서 보유', '인증키', '무작위 뽑기 번호', '공매도 청산(되사기)'].filter((x) => !TERMS[x]), []);
  check('이름에 맞는 것이 먼저', findTerms('샤프')[0].name === '샤프' && findTerms('샤프').length > 1); eq('대소문자와 띄어쓰기를 가리지 않음', findTerms('var95').map((g) => g.name).slice(0, 1), findTerms('VaR 95').map((g) => g.name).slice(0, 1)); eq('없는 말', findTerms('없는낱말').length, 0); eq('빈 칸이면 모두', findTerms(' ').length, GLOSSARY.length);
};

// ---- 내 자료의 백업과 되살리기
const backup = async () => {
  const B = await import('../web/js/lib/backup.js'), T = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)])), now = RealDate.UTC(2026, 11, 10);
  const entry = (id, status = 'plan', symbol = 'NVDA') => ({ id, date: '2026-10-01', symbol, name: symbol, side: 'long', status, entry: 100, stop: 90, qty: 3 }), alert = (id, checkedAt = 1) => ({ id, symbol: 'NVDA', interval: '1d', expr: 'close > 1', log: [], checkedAt, createdAt: 1790000000 });
  const run = (id, n = 0) => ({ id, symbol: 'NVDA', interval: '1d', cfg: {}, startT: 1, events: Array.from({ length: n }, (_, i) => ({ key: `in:${i}`, t: i, price: 1 })), createdAt: 1790000000 }), fill = (q) => ({ ex: 'binance', pair: 'BTCUSDT', side: 'buy', qty: q, avg: 1, t: 1 });
  const mine = { watch: [{ symbol: 'NVDA', name: '엔비디아' }], journal: [entry('a')], alerts: [alert('1')], paper: [run('r')], 'ob:paper': { fills: [fill(1)] }, checks: { '2026-10-01': { x: true } }, 'draw:NVDA': [{ type: 'hline', a: { t: 1, p: 2 } }], 'draw:005930.KS': [{ type: 'hline', a: { t: 1, p: 2 } }], 'dcf:NVDA': { growth: 0.1 }, 'peers:NVDA': ['AMD'], names: { NVDA: '엔비디아' }, theme: 'dark', 'export:n': 60, 'plan:risk': 1, future: { v: 9 } };
  const pack = (o, extra = {}) => JSON.stringify({ app: 'stock-dashboard', version: 1, savedAt: '2026-12-01T00:00:00Z', data: o, ...extra });
  const store = (texts, limit = Infinity) => { const m = new Map(Object.entries(texts).map(([k, v]) => [`sd:${k}`, v])); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), removeItem: (k) => m.delete(k), setItem: (k, v) => { const used = [...m].reduce((a, [x, y]) => a + (x === k ? 0 : y.length), 0); if (used + v.length > limit) throw new Error('꽉 참'); m.set(k, v); } }; };
  const back = (s) => Object.fromEntries([...s.m].map(([k, v]) => [k.slice(3), JSON.parse(v)])), sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  // 다 내보내고 빈 브라우저에 되살리면 같다
  const file = B.readBackup(B.makeBackup({ ...T(mine), notify: 'true', alertsSeen: '5', paperSeen: '5', backup: '{"savedAt":1}', heatmap: '{깨진 글' }, now)), empty = store({}), r = B.applyAll(empty, B.planRestore({}, file, 'merge').changes), got = back(empty);
  eq('빈 브라우저에 되살리면 그대로', [file.bad, r.ok, file.savedAt, file.unreadable, file.other], [[], true, now, 1, ['future']]);
  eq('묶음의 열쇠: 알림 허락과 백업한 때는 넣지 않음', Object.keys(got).sort(), Object.keys(mine).sort());
  eq('일지 말고는 글자까지 같음', sorted({ ...got, journal: 0 }), sorted({ ...mine, journal: 0 })); eq('일지의 내용', [got.journal.length, got.journal[0].id, got.journal[0].entry, got.journal[0].stop, got.journal[0].qty], [1, 'a', 100, 90, 3]);
  eq('같은 파일을 한 번 더 불러와도 바뀌는 것이 없음', ['merge', 'replace'].map((m) => B.planRestore(got, file, m).changes.size), [0, 0]);
  eq('개수를 종류로 묶어 셈', B.tally(mine).filter((x) => ['draw', 'journal', 'dcf', 'other'].includes(x.kind.id)).map((x) => [x.kind.label, x.n]), [['매매 일지', 1], ['차트에 그린 선', 2], ['가치평가 가정과 비교군', 2], ['이 판이 모르는 항목', 1]]);
  // 쓸 수 없는 파일
  eq('쓸 수 없는 파일은 까닭을 말함', ['', '{"잘', '[]', 'null', '{"app":"다른 것","version":1,"data":{}}', pack(null), pack({}, { version: 2 }), pack({}, { version: '1' })].map((x) => !!B.readBackup(x).error), Array(8).fill(true));
  const part = B.readBackup(pack({ watch: [{ symbol: 'NVDA' }, { symbol: '<b>' }, 7], journal: [entry('a'), { symbol: 3 }], alerts: { a: 1 }, 'ob:paper': { fills: [fill(1), { ex: 'x' }] }, theme: 'purple', state: { symbol: '../x' }, paper: [{ id: 'x' }], notify: true, '1나쁜 열쇠': 1 }));
  eq('일부만 망가졌으면 나머지는 쓰고 버린 개수를 셈', [Object.keys(part.data).sort(), part.bad.map((b) => [b.key, b.n]), part.skipped], [['journal', 'paper', 'watch'], [['watch', 2], ['journal', 1], ['alerts', 1], ['ob:paper', 1], ['theme', 1], ['state', 1], ['paper', 1], ['1나쁜 열쇠', 1]], ['notify']]);
  // 합치기
  const merge = (cur, f) => { const p = B.planRestore(cur, B.readBackup(pack(f)), 'merge'), s = store(T(cur)); B.applyAll(s, p.changes); return { got: back(s), row: (l) => p.rows.find((x) => x.label === l) }; };
  let m = merge({ journal: [entry('a', 'open'), entry('b', 'closed')] }, { journal: [entry('a', 'closed'), entry('b', 'open'), entry('c')] });
  eq('일지: 더 나아간 쪽을 쓰고 없는 것을 더함', [m.got.journal.map((e) => [e.id, e.status]), [m.row('매매 일지').added, m.row('매매 일지').swapped, m.row('매매 일지').kept]], [[['a', 'closed'], ['b', 'closed'], ['c', 'plan']], [1, 1, 1]]);
  const old = entry(); delete old.id; m = merge(merge({}, { journal: [old] }).got, { journal: [old] }); eq('번호가 없던 옛 일지를 두 번 불러와도 한 벌', m.got.journal.length, 1);
  m = merge({ journal: [entry('a')] }, { journal: [entry('a'), entry('b')] }); eq('내용이 똑같아도 번호가 다르면 다른 항목(같은 날 같은 값에 두 번 삼)', [m.got.journal.map((e) => e.id), m.row('매매 일지').added], [['a', 'b'], 1]);
  m = merge({ journal: [entry('c')] }, { journal: [entry('b')] }); eq('번호가 서로 다른 것은 빠뜨리지 않고 더했다고 셈', [m.got.journal.length, m.row('매매 일지').added], [2, 1]);
  m = merge({ journal: [entry('a')] }, { journal: [old, old] }); eq('번호 없는 같은 항목 둘과 지금 것 하나: 하나만 더함', m.got.journal.length, 2);
  m = merge({ journal: [old] }, { journal: [entry('a')] }); eq('지금 것에 번호가 없어도 내용으로 짝지음', m.got.journal.length, 1);
  // 되살린 뒤의 '마지막으로 내려받은 때'
  const sv = (cur, f, mode = 'merge') => { const x = B.readBackup(pack(f)); return B.savedAfter(cur, x, B.planRestore(cur, x, mode).changes); }, at = RealDate.UTC(2026, 11, 1);
  eq('기록이 모두 파일에 있으면 파일을 만든 때, 파일에 없는 기록이 남으면 없음', [sv({}, { journal: [entry('a')] }), sv({ theme: 'light' }, { journal: [entry('a')], theme: 'dark' }), sv({ journal: [entry('z')] }, { journal: [entry('a')] }), sv({ journal: [entry('z')] }, { journal: [entry('a')] }, 'replace'), sv({ journal: [entry('b')] }, { journal: [entry('a'), entry('b')] }), sv({ 'draw:AMD': [{ type: 'hline', a: { t: 1, p: 2 } }] }, { journal: [entry('a')] })], [at, at, null, at, at, null]);
  m = merge({ alerts: Array.from({ length: 19 }, (_, i) => alert(`c${i}`, 5)), paper: [run('r', 3)], watch: [{ symbol: 'AAPL', name: '애플' }], 'ob:paper': { fills: [fill(1)] }, theme: 'light' }, { alerts: [alert('c0', 9), alert('c1', 1), alert('n1'), alert('n2')], paper: [run('r', 2), run('q', 1)], watch: [{ symbol: 'AAPL', name: 'Apple' }, { symbol: 'AMD', name: 'AMD' }], 'ob:paper': { fills: [fill(2), fill(3)] }, theme: 'dark', 'draw:AMD': [{ type: 'hline', a: { t: 1, p: 2 } }] });
  eq('알림: 나중에 살핀 쪽, 한도 20개', [m.got.alerts.length, m.got.alerts[0].checkedAt, m.got.alerts[1].checkedAt, m.row('조건 알림').over], [20, 9, 5, 1]);
  eq('모의 운용: 체결이 더 많은 쪽', m.got.paper.map((x) => [x.id, x.events.length]), [['r', 3], ['q', 1]]); eq('관심 종목은 지금 이름을 두고 더함', m.got.watch.map((w) => w.name), ['애플', 'AMD']);
  eq('장부와 설정은 지금 것, 없던 그림은 들어옴', [m.got['ob:paper'].fills.length, m.got.theme, m.got['draw:AMD'].length], [1, 'light', 1]);
  // 바꾸기
  const cur = { journal: [entry('z')], 'draw:TSLA': [{ type: 'hline', a: { t: 1, p: 2 } }], theme: 'light' }, rep = B.planRestore(cur, B.readBackup(pack({ journal: [entry('a')], theme: 'purple' })), 'replace'), rs = store(T(cur)); B.applyAll(rs, rep.changes);
  eq('바꾸기: 파일에 없는 것은 지우고, 파일에서 망가진 것은 지금 것을 둠', [Object.keys(back(rs)).sort(), back(rs).journal[0].id, back(rs).theme], [['journal', 'theme'], 'a', 'light']);
  // 저장 공간이 모자라면 처음 상태 그대로
  const full = store(T({ journal: [entry('z')], theme: 'light' }), 260), was = [...full.m].sort(), bad = B.applyAll(full, new Map([['theme', null], ['a', 'x'], ['journal', Array.from({ length: 20 }, (_, i) => entry(`n${i}`))]]));
  eq('쓰다가 실패하면 처음 상태로 되돌림', [bad.ok, bad.lost, JSON.stringify([...full.m].sort()) === JSON.stringify(was)], [false, [], true]);
  // 예전 판의 모의 장부
  eq('예전 이름의 장부는 제 이름으로 담음', JSON.parse(B.makeBackup(T({ paper: { fills: [fill(1)] } }), now)).data, { 'ob:paper': { fills: [fill(1)] } });
  // 알림 글
  const D = 86400000, say = (meta, d = mine) => B.remindText(meta, d, now);
  eq('30일이 지나야 알리고, 남긴 것이 없으면 알리지 않음', [say({ savedAt: now - 29 * D }), say({ savedAt: now - 31 * D }), say({ since: now - 31 * D }), say(null), say({ since: 1 }, { theme: 'dark' }), say({ savedAt: now + D, since: now })], [null, '내 자료를 파일로 내려받은 지 31일 지났습니다', '내 자료를 아직 파일로 내려받아 두지 않았습니다', null, null, null]);
  eq('접어 둔 체결도 건수에 넣음', B.tally({ 'ob:paper': { fills: [fill(1)], carry: { 'binance:BTCUSDT': { qty: 1, avg: 1, realized: 0, fees: 0, n: 40 } } } })[0].n, 41);
  eq('가장 오래된 기록', [B.oldestRecord({ journal: [entry('a')], alerts: [alert('1')] }), B.oldestRecord({ theme: 'dark' })], [Math.min(RealDate.UTC(2026, 9, 1), 1790000000000), null]);
};

// ---- 한눈에: 포트폴리오 칸이 묶을 종목과 함께 적을 글
const overview = async () => {
  const { pfSet, pfCheck } = await import('../web/js/views/overview.js'), w = (symbol, name = symbol) => ({ symbol, name }), DAY = 86400, t0 = RealDate.UTC(2026, 0, 5) / 1000;
  const bars = (n, currency = 'USD', money = currency, from = 0) => ({ t: Array.from({ length: n }, (_, i) => t0 + (from + i) * DAY), c: Array.from({ length: n }, (_, i) => 100 + i), gmtoffset: 0, currency, money }), chk = (mixed, ...l) => pfCheck(l.map(([s, b]) => ({ ...w(s), b })), mixed);
  eq('같은 시장에 둘이 안 되면 목록 앞쪽에서 넷', [pfSet(w('NVDA'), ['NVDA', 'AAPL', '7203.T', 'AMD', 'MSFT', 'META', 'TSLA'].map((s) => w(s))), pfSet(w('7203.T'), ['NVDA', 'AAPL', '7203.T', '6758.T', 'AMD', 'MSFT'].map((s) => w(s)))].map((r) => [r.mixed, r.set.map((x) => x.symbol)]), [[false, ['NVDA', 'AAPL', 'AMD', 'MSFT', 'META']], [true, ['7203.T', 'NVDA', 'AAPL', '6758.T', 'AMD']]]);
  const jp = chk(true, ['7203.T', bars(200, 'JPY')], ['NVDA', bars(200)], ['6758.T', bars(200, 'JPY')]); check('섞은 까닭: 지금 종목을 빼고 센 것이라고 적음', /^지금 종목 말고는 같은 시장\(일본\)의 관심 종목이 둘이 안 돼/.test(jp.warns[0]) && jp.warns.some((x) => /통화가 섞여 있습니다\(JPY, USD\)/.test(x)) && jp.warns.some((x) => /거래 시간이 다른/.test(x)), jp.warns);
  eq('한 시장, 한 통화면 적을 것이 없음', chk(false, ['NVDA', bars(61)], ['AAPL', bars(61)]).warns, []);
  const y = chk(true, ['^TNX', bars(200, '%', 'USD')], ['NVDA', bars(200)]).warns; check('금리·지수·환율의 단위를 통화라고 하지 않음', !y.some((x) => /통화가 섞여/.test(x)) && y.some((x) => /그대로 사고팔 수 있는 것이 아니라서.*\^TNX/.test(x)), y);
  eq('펜스와 파운드는 같은 통화', chk(false, ['VOD.L', bars(99, 'GBp', 'GBP')], ['BP.L', bars(99, 'GBP')]).warns, []);
  const s = chk(false, ['NVDA', bars(200)], ['AAPL', bars(200)], ['NEW', bars(60)], ['GONE', { error: '없음' }]); eq('짧은 종목과 실패한 종목은 빼고 이름을 적음', [s.ok.map((x) => x.symbol), s.al.keys.length, s.warns], [['NVDA', 'AAPL'], 200, ['시세를 받지 못해 뺀 종목: GONE.', '거래 기간이 61일이 안 돼 뺀 종목: NEW.']]);
  check('지금 종목이 짧으면 빼지 않고 계산하지 않음', /함께 거래된 날이 60일뿐이라 계산하지 않았습니다\(61일부터 계산\)/.test(chk(false, ['NEW', bars(60)], ['AAPL', bars(200)]).stop)); check('함께 거래된 날이 모자람', /30일뿐/.test(chk(false, ['NVDA', bars(100)], ['AAPL', bars(100, 'USD', 'USD', 70)]).stop));
  eq('받지 못한 탓이면 다시 시도할 수 있게 함', [chk(false, ['NVDA', null], ['AAPL', bars(99)]), chk(false, ['NVDA', bars(99)], ['AAPL', null]), chk(false, ['NVDA', bars(99)]), chk(false, ['NEW', bars(60)], ['AAPL', bars(200)])].map((x) => !!x.lost), [true, true, false, false]);
  // 배당락으로 100 → 90 이 된 종목(배당 10): 수정 종가로는 움직이지 않았다
  const paid = { ...bars(70), c: Array.from({ length: 70 }, (_, i) => (i < 35 ? 100 : 90)), adj: Array(70).fill(90), dividends: [{ t: t0 + 35 * DAY, amount: 10 }] }, dv = chk(false, ['NVDA', paid], ['AAPL', bars(70)]); eq('배당을 넣은 수정 종가로 셈하고, 수정 종가가 없는 종목을 알림', [[...new Set(dv.al.cols[0])], dv.al.cols[1][0], dv.plain], [[90], 100, ['AAPL']]);
  check('지금 종목을 못 받음, 묶을 것이 없음', /NVDA의 시세를 받지 못해/.test(chk(false, ['NVDA', null], ['AAPL', bars(99)]).stop) && /모자라 계산하지 않았습니다\. 시세를 받지 못해 뺀 종목: AAPL/.test(chk(false, ['NVDA', bars(99)], ['AAPL', null]).stop));
};

// ---- 보기에 적는 '언제 받은 값인가'와, 글로 종목 고르기
const age = async () => {
  const { viewAge, OLD_MS } = await import('../web/js/lib/fresh.js'), { pickSymbol } = await import('../web/js/views/symboladd.js'), at = RealDate.UTC(2026, 11, 10, 14, 0), M = 60000, per = (from, to) => ({ meta: { currentTradingPeriod: { regular: { start: RealDate.UTC(2026, 11, 10, 0, 0) / 1000 + from * 3600, end: RealDate.UTC(2026, 11, 10, 0, 0) / 1000 + to * 3600 } } } }), us = per(14.5, 21), kr = per(0, 6.5), coin = per(0, 23.99);
  const say = (min, b, from = at) => { const x = viewAge(from, from + min * M, b); return [x.old, x.why]; };
  eq('막 받은 값, 10분 지난 값', [say(0, [us]), say(9.9, [us]), say(OLD_MS / M, [us])], [[false, ''], [false, ''], [true, '10분 넘게 지났습니다']]);
  eq('장이 열리거나 끝나면 10분이 안 돼도 다시 계산하라고 함', [say(5, [us], at + 26 * M), say(5, [us], at + 418 * M), say(5, [kr]), say(5, [us, kr], RealDate.UTC(2026, 11, 10, 6, 28))], [[true, '그 뒤로 장이 열렸습니다'], [true, '그 뒤로 장이 끝났습니다'], [false, ''], [true, '그 뒤로 장이 끝났습니다']]);
  eq('하루 종일 거래되는 것은 날이 바뀔 때만', [say(3, [coin], RealDate.UTC(2026, 11, 9, 23, 59)), say(3, [coin], RealDate.UTC(2026, 11, 10, 23, 58))], [[false, ''], [true, '그 뒤로 날짜가 바뀌어 새 봉이 생겼습니다']]); eq('시세에 장 시간이 없어도 됨', [say(1, [null, {}]), say(1)], [[false, ''], [false, '']]);
  const no = (status) => async () => { throw Object.assign(new Error('까닭'), { status }); }, found = async () => ({ items: Array.from({ length: 12 }, (_, i) => ({ symbol: `S${i}`, name: `이름${i}` })) }), none = async () => ({ items: [] });
  eq('기호가 맞으면 그 종목', await pickSymbol(' brk.b ', { price: async (s) => ({ name: `${s}!` }), search: no() }), { symbol: 'BRK-B', name: 'BRK-B!' }); eq('이름이면 찾아서 여덟까지', [(await pickSymbol('카카오', { price: no(404), search: found })).choices.length, (await pickSymbol('KAKAO', { price: no(404), search: found })).choices[0].symbol], [8, 'S0']);
  const bad = [await pickSymbol('', {}), await pickSymbol('없는이름', { search: none }), await pickSymbol('NVDA', { price: no(502), search: found }), await pickSymbol('카카오', { search: no(502) })].map((x) => x.error); check('못 찾은 까닭', /넣어 주세요/.test(bad[0]) && /찾지 못했습니다/.test(bad[1]) && /NVDA의 시세를 받지 못했습니다: 까닭/.test(bad[2]) && /찾지 못했습니다: 까닭/.test(bad[3]), bad);
};

// ---- 색: style.css 의 값으로 대비를 다시 잰다
const palette = async () => {
  const { luminance } = await import('../web/js/ui/dom.js'), css = readFile('web/css/style.css'), read = (from) => Object.fromEntries([...css.slice(css.indexOf(from), css.indexOf('}', css.indexOf(from))).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const ratio = (a, b) => { const x = luminance(a) + 0.05, y = luminance(b) + 0.05; return Math.max(x, y) / Math.min(x, y); }, dark = read(':root {'), light = { ...dark, ...read(':root[data-theme="light"] {') };
  for (const [name, c] of [['어두운 화면', dark], ['밝은 화면', light]]) {
    const low = (keys, on, min) => keys.filter((k) => on.some((o) => ratio(c[k], c[o]) < min)).map((k) => `${k} ${ratio(c[k], c.surface).toFixed(2)}`);
    eq(`${name}: 선과 표식의 색은 바탕과 3:1 이상`, low(['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'good', 'warning', 'serious', 'critical'], ['surface'], 3), []);
    eq(`${name}: 글자색은 4.5:1 이상`, low(['text', 'text-2', 'text-3'], ['surface', 'surface-2', 'bg'], 4.5), []);
    check(`${name}: 파란 단추 위 흰 글자 4.5:1 이상`, ratio(c.accent, '#ffffff') >= 4.5);
  }
};

// ---- AI 내보내기
const exporting = async () => {
  const X = await import('../web/js/lib/aiexport.js'), W = await import('../web/js/lib/warmup.js'), DAY = 86400, utc = (...a) => RealDate.UTC(a[0], a[1] - 1, ...a.slice(2)) / 1000;
  const N = 700, tEnd = utc(2026, 12, 9, 14, 30), t = []; for (let x = tEnd; t.length < N; x -= DAY) if (new RealDate(x * 1000).getUTCDay() % 6) t.unshift(x);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, c = []; let p = 100; for (let i = 0; i < N; i++) { p *= 1 + (rnd() - 0.5) * (i < 400 ? 0.12 : 0.02); c.push(p); }   // 앞쪽 400봉은 크게, 뒤 300봉은 작게 출렁인다
  const full = { t, o: c.map((x) => x), h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: c.map(() => 1000), gmtoffset: -18000, tz: 'America/New_York', meta: { currentTradingPeriod: { regular: { start: tEnd, end: utc(2026, 12, 9, 21) } } } };
  const cut = (k) => ({ ...full, ...Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((x) => [x, full[x].slice(-k)])) }), b = cut(252), pre = W.splitPre(full, b), now = utc(2026, 12, 9, 18), opt = { bars: 120, symbol: 'TEST', name: '시험', now };
  const bare = X.agentSnapshot(b, opt), warm = X.agentSnapshot(b, { ...opt, pre });
  eq('200일 평균의 빈칸: 앞선 봉이 없으면 67줄, 있으면 없음', [bare.rows.filter((r) => r.sma200 === null).length, bare.summary.blankRows, warm.rows.filter((r) => r.sma200 === null).length, warm.summary.blankRows], [67, 67, 0, 0]);
  check('빈칸이 왜 비었는지 적음', /봉이 모자라 앞쪽이 빈칸인 지표가 있습니다: sma200 67줄\./.test(bare.text) && !/봉이 모자라/.test(warm.text));
  const i = N - 120, mean = c.slice(i - 199, i + 1).reduce((a, x) => a + x, 0) / 200; check('첫 줄의 200일 평균 = 그 앞 200봉의 평균', Math.abs(warm.rows[0].sma200 - mean) < 0.01, [warm.rows[0].sma200, mean]);
  eq('담은 봉은 그대로', warm.rows.map((r) => [r.time, r.close]), bare.rows.map((r) => [r.time, r.close]));
  // 변동성과 낙폭: 마지막 한 해를 손으로 잰다
  const yr = warm.summary.riskPeriod.bars, w = c.slice(-yr - 1), r = w.slice(1).map((x, k) => x / w[k] - 1), m = r.reduce((a, x) => a + x, 0) / r.length, sd = Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1)); let hi = 0, dd = 0; for (const x of w) { hi = Math.max(hi, x); dd = Math.min(dd, x / hi - 1); }
  check('변동성·낙폭은 적어 둔 기간으로 잰 값', yr >= 250 && yr <= 262 && Math.abs(warm.summary.annualVolPct - sd * Math.sqrt(yr) * 100) < 0.2 && Math.abs(warm.summary.maxDrawdownPct - dd * 100) < 0.01, [yr, warm.summary.annualVolPct, sd * Math.sqrt(yr) * 100, warm.summary.maxDrawdownPct, dd * 100]);
  eq('그 기간의 첫날을 적음', [warm.summary.riskPeriod.from, warm.summary.riskPeriod.to], [new RealDate((t[N - yr - 1] - 18000) * 1000).toISOString().slice(0, 10), '2026-12-09']); check('글에도 기간이 있음', warm.text.includes(`${warm.summary.riskPeriod.from} ~ 2026-12-09의 ${yr}봉으로 잰 값`));
  check('시간대와 가격 기준, 아직 끝나지 않은 봉', /America\/New_York/.test(warm.text) && /배당은 반영하지 않았/.test(warm.text) && /아직 끝나지 않음/.test(warm.text) && warm.summary.lastBarInProgress === true && warm.summary.timezone === 'America/New_York');
  const after = X.agentSnapshot(b, { ...opt, now: utc(2026, 12, 9, 22), notes: ['덧붙인 글.'] }); check('장이 끝나면 그 글이 없음, 덧붙인 글은 실림', !/끝나지 않/.test(after.text) && after.summary.lastBarInProgress === false && after.text.includes('덧붙인 글.'));
  const short = X.agentSnapshot(cut(120), opt); eq('지표마다 빈칸의 수를 따로 적음', [['sma20', 19], ['sma60', 59], ['sma200', 120]].map(([k]) => [k, short.summary.blankByColumn[k], short.rows.filter((r) => r[k] === null).length]), [['sma20', 19, 19], ['sma60', 59, 59], ['sma200', 120, 120]]); check('글에도 지표마다', /sma200 120줄, sma60 59줄/.test(short.text) && /sma20 19줄/.test(short.text), short.summary.about);
  // 분봉: 미국 60분봉의 끝 줄은 16:00 값만 담은 줄이다(2026-12-09 AAPL 에서 본 모양)
  const hours = (rows, reg, extra = {}) => ({ t: rows, o: rows.map(() => 1), h: rows.map(() => 1), l: rows.map(() => 1), c: rows.map((x, i) => 10 + i), v: rows.map(() => 5), gmtoffset: -18000, snapLast: true, meta: { currentTradingPeriod: { regular: reg } }, ...extra }), day = (d) => ({ start: utc(2026, 12, d, 14, 30), end: utc(2026, 12, d, 21) });
  const us = [utc(2026, 12, 9, 18, 30), utc(2026, 12, 9, 19, 30), utc(2026, 12, 9, 20, 30), utc(2026, 12, 9, 21)], mid = [...us.slice(0, 2), utc(2026, 12, 9, 20, 5)], is = (bars, iv, ...n) => X.lastBarOpen(bars, iv, utc(...n));
  eq('미국 60분봉: 장중, 장 끝난 직후(늦은 값을 기다림), 끝난 뒤, 머리 정보가 다음 장 것일 때, 주말', [is(hours(mid, day(9)), '60m', 2026, 12, 9, 20, 5), is(hours(us, day(9)), '60m', 2026, 12, 9, 21, 10), is(hours(us, day(9)), '60m', 2026, 12, 9, 23, 58), is(hours(us, day(10)), '60m', 2026, 12, 10, 12), is(hours(us, day(9)), '60m', 2026, 12, 12, 12)], [true, true, false, false, false]);
  eq('한국 5분봉은 알려 온 장 끝(15:00)보다 한 시간 뒤에 끝난 것으로 봄', [[6, 45], [7, 5]].map((x) => is(hours([utc(2026, 12, 9, 5, 55), utc(2026, 12, 9, 6, 2)], { start: utc(2026, 12, 9, 0), end: utc(2026, 12, 9, 6) }, { gmtoffset: 32400, meta: { exchangeTimezoneName: 'Asia/Seoul', currentTradingPeriod: { regular: { start: utc(2026, 12, 9, 0), end: utc(2026, 12, 9, 6) } } } }), '5m', 2026, 12, 9, ...x)), [true, false]);
  eq('가상자산 60분봉은 늘 열려 있고, 자정을 넘겨 여는 장은 다음 날 끝남', [is(hours([utc(2026, 12, 9, 19), utc(2026, 12, 9, 20, 12)], { start: utc(2026, 12, 9), end: utc(2026, 12, 9, 23, 59) }, { gmtoffset: 0 }), '60m', 2026, 12, 9, 20, 12), is(hours([utc(2026, 12, 10, 0), utc(2026, 12, 10, 1, 5)], { start: utc(2026, 12, 9, 23), end: utc(2026, 12, 10, 22) }), '60m', 2026, 12, 10, 1, 5), is(hours([utc(2026, 12, 10, 0), utc(2026, 12, 10, 1, 5)], { start: utc(2026, 12, 9, 23), end: utc(2026, 12, 10, 22) }), '60m', 2026, 12, 10, 23)], [true, true, false]);
  const say = (bars, ...n) => X.agentSnapshot(bars, { ...opt, interval: '60m', bars: 3, now: utc(...n) }), closed = say(hours(us, day(9)), 2026, 12, 9, 23, 58), live = say(hours(mid, day(9)), 2026, 12, 9, 20, 5);
  check('장이 끝난 분봉의 글: 값만 담은 줄을 앞 봉에 합침', closed.summary.lastBarInProgress === false && closed.rows.length === 3 && closed.rows[2].close === 13 && /2026-12-09 15:30 종가 13/.test(closed.text) && /장이 끝난 값을 넣었/.test(closed.text) && !/더 바뀝니다|끝나지 않/.test(closed.text), closed.summary.about); check('장중 분봉의 글: 값만 담은 줄을 끝나지 않은 앞 봉에 합침', live.summary.lastBarInProgress === true && live.rows.length === 2 && live.rows[1].close === 12 && live.rows[1].high === 12 && /마지막 봉\(아직 끝나지 않음\) 2026-12-09 14:30 종가 12/.test(live.text), [live.rows, live.text.slice(0, 900)]);
  // 주봉·월봉
  const reg = (d, h1 = 21) => ({ currentTradingPeriod: { regular: { start: utc(2026, 12, d, 14, 30), end: utc(2026, 12, d, h1) } } }), one = (y, mo, d, meta) => ({ t: [utc(y, mo, d, 5)], gmtoffset: -18000, meta }), open = (bar, iv, ...n) => X.lastBarOpen(bar, iv, utc(...n));
  eq('주봉: 수요일 장중, 금요일 장중, 금요일 장 끝난 뒤, 토요일, 다음 월요일', [open(one(2026, 12, 7, reg(9)), '1wk', 2026, 12, 9, 18), open(one(2026, 12, 7, reg(11)), '1wk', 2026, 12, 11, 18), open(one(2026, 12, 7, reg(11)), '1wk', 2026, 12, 11, 22), open(one(2026, 12, 7, reg(11)), '1wk', 2026, 12, 12, 18), open(one(2026, 12, 7, reg(14)), '1wk', 2026, 12, 14, 18)], [true, true, false, false, false]);
  eq('월봉: 12월 중순, 12월 31일 장 끝난 뒤, 5월 30일(토)', [open(one(2026, 12, 1, reg(9)), '1mo', 2026, 12, 9, 18), open(one(2026, 12, 1, reg(31)), '1mo', 2026, 12, 31, 22), open(one(2026, 5, 1, reg(9)), '1mo', 2026, 5, 30, 18)], [true, false, false]);
  eq('가상자산 주봉은 토요일에도 끝나지 않음', open(one(2026, 12, 7, { instrumentType: 'CRYPTOCURRENCY' }), '1wk', 2026, 12, 12, 18), true);
};

await app().then(age).then(overview).then(palette).then(exporting).then(glossary).then(backup).catch((e) => { fail++; fails.push(`예외 ${e && e.message} ${e && e.stack}`); }).then(() => {
  fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
});
if (fail) throw new Error(`실패 ${fail}건`);   // 맨 바깥에서 던져야 끝내는 값이 0 이 아니다(약속 안에서 던지거나 quit(1) 을 부르면 jsc 는 0 으로 끝낸다)
