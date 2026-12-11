// 실제 백테스트 보기와 엔진을 실행한다. 화면 그리기 대신 DOM 텍스트를 읽고, 시세 응답과 계산의 다음 조각만 수동으로 보낸다.
const log = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const errors = [];
function ok(name, value) { if (value) pass++; else { fail++; log('실패: ' + name); } }
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b)); }
const flush = async () => { for (let i = 0; i < 24; i++) await null; };
let tick = 0, now = Date.UTC(2026, 11, 10), timer = 0; const turns = new Map();
Date.now = () => (now += tick);
globalThis.setTimeout = (f, ms = 0) => { const id = ++timer; if (ms === 0) turns.set(id, f); return id; };
globalThis.clearTimeout = (id) => turns.delete(id);
globalThis.requestAnimationFrame = () => ++timer; globalThis.cancelAnimationFrame = () => {};
async function drain() { await flush(); for (let i = 0; turns.size; i++) { if (i > 5000) throw Error('계산이 끝나지 않음'); const [id, f] = turns.entries().next().value; turns.delete(id); f(); await flush(); } }
class Node {}
class El extends Node {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.kids = []; this.attrs = {}; this.on = {}; this.className = ''; this.dataset = {}; this.style = { setProperty() {} }; this.starts = 0;
    this.classList = { contains: c => this.className.split(/\s+/).includes(c), add: c => { this.className += ' ' + c; }, remove: c => { this.className = this.className.split(/\s+/).filter(s => s !== c).join(' '); } }; }
  get children() { return this.kids.filter(x => x instanceof El); } get firstChild() { return this.kids[0] || null; }
  append(...nodes) { for (const n of nodes) { if (n.parentNode) n.parentNode.removeChild(n); this.kids.push(n); n.parentNode = this; if (n.classList?.contains('bt-job')) this.starts++; } }
  removeChild(n) { this.kids.splice(this.kids.indexOf(n), 1); n.parentNode = null; } remove() { this.parentNode?.removeChild(this); }
  get textContent() { return this.kids.map(n => n.textContent).join(''); } set textContent(s) { while (this.firstChild) this.removeChild(this.firstChild); if (s) this.append(document.createTextNode(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(k, f) { (this.on[k] ||= []).push(f); } fire(k) { if (!this.disabled) for (const f of this.on[k] || []) f({ target: this, currentTarget: this }); }
  all(test) { return this.children.flatMap(n => [...(test(n) ? [n] : []), ...n.all(test)]); }
  querySelectorAll(s) { return this.all(n => s.startsWith('.') ? n.classList.contains(s.slice(1)) : n.tagName === s.toUpperCase()); } querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
}
globalThis.Node = Node; globalThis.document = { activeElement: null, visibilityState: 'visible', documentElement: new El('html'), body: new El('body'), createElement: tag => new El(tag), createTextNode: s => Object.assign(new Node(), { textContent: String(s) }), addEventListener() {}, removeEventListener() {} };
globalThis.window = { addEventListener() {}, removeEventListener() {} }; globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#336699' });
globalThis.IntersectionObserver = globalThis.ResizeObserver = class { observe() {} disconnect() {} };
const storage = new Map(); globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
globalThis.console ||= {}; console.error = e => errors.push(String(e?.message || e));
const { default: view } = await import('../web/js/views/backtest.js');
const { store } = await import('../web/js/ui/dom.js');
const symbol = '069500.KS', names = ['탐색 실행', '워크포워드 실행', '전체 전략 돌리기'];
const marks = ['전체 기간에서 조합', '시험 구간 총수익률', '줄을 누르면 그 전략이 기본 매개변수로'];
const btn = (root, label) => root.all(n => n.tagName === 'BUTTON' && n.textContent === label)[0];
const field = (root, name) => root.all(n => n.tagName === 'LABEL' && n.children[0]?.textContent === name)[0].children[1];
function change(node, v) { node.value = String(v); node.fire('change'); }
function bars(n, extra = {}) { const t = Array.from({ length: n }, (_, i) => 1577836800 + i * 86400), c = t.map((_, i) => 110 + .15 * i + 19 * Math.sin(i / 6));
  return { symbol, interval: '1d', gmtoffset: 0, money: 'KRW', currency: 'KRW', meta: { instrumentType: 'ETF' }, t, c, o: c.map(v => v * .996), l: c.map(v => v * .99), h: c.map(v => v * 1.01), v: t.map(() => 1000), ...extra }; }
function gate() { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; }
async function open(settings = {}) {
  storage.clear(); store.set('bt', { strat: 'smaCross', train: 60, test: 21, fee: .32, slip: .18, taxes: { KR: .9 }, execution: 'close', maxHold: 8, metric: 'totalReturn', minTrades: 1, ...settings });
  const root = new El('main'), calls = [], state = { view: 'backtest', symbol, name: '시험 ETF', interval: '1d' }, shared = {};
  const close = await view.render(root, { state, shared, watch: { list: () => [] }, bars: (iv, range, sym = state.symbol) => { const g = gate(); calls.push({ ...g, iv, range, sym }); return g.p; } });
  const start = i => btn(root, names[i]).fire('click'), startAll = () => names.forEach((_, i) => start(i));
  const panels = names.map(name => { let x = btn(root, name); while (x.tagName !== 'SECTION') x = x.parentNode; return x.children[1].children[1]; });
  const texts = () => panels.map(n => n.textContent), done = () => texts().map((s, i) => s.includes(marks[i]));
  const deliver = (from, data = bars(165)) => { calls[from].resolve(data); calls[from + 1]?.resolve(null); };
  const range = value => change(root.all(n => n.attrs['aria-label'] === '백테스트 기간')[0], value);
  return { root, state, shared, close, calls, panels, start, startAll, texts, done, deliver, range };
}
try {
  // 세 계산은 한 쌍의 요청을 함께 기다리며 같은 단추를 여러 번 눌러도 하나씩만 시작한다.
  const one = await open(); one.startAll(); one.startAll();
  eq('각 칸은 대기 작업 하나와 멈추기 단추 하나만 표시', one.panels.map(p => [p.starts, !!btn(p, '멈추기')]), [[1, true], [1, true], [1, true]]);
  ok('각 칸에 후속 클릭 없이 자동 계산한다는 안내', one.texts().every(s => /받으면 바로 계산/.test(s) && !s.includes('다시 눌러')));
  eq('세 칸이 본 기간과 예열 자료 요청을 공유', one.calls.map(c => [c.iv, c.sym]), [['1d', symbol], ['1d', symbol]]);
  one.calls[0].resolve(bars(165)); await flush(); ok('본 자료가 먼저 와도 예열 전에는 실행하지 않음', one.texts().every(s => /기다리는 중/.test(s)));
  tick = 20; one.calls[1].resolve(null); await flush();
  ok('자료를 받고 실제 계산이 다음 조각에서 대기', turns.size > 0 && one.texts().every(s => !s.includes('시세를 기다리는')));
  one.startAll(); eq('계산 도중 반복 클릭으로도 새 작업을 시작하지 않음', one.panels.map(p => p.starts), [1, 1, 1]);
  tick = 0; await drain(); eq('한 번 누른 세 요청 모두 실제 결과 표시', one.done(), [true, true, true]);
  const expected = one.texts(); one.close();
  const immediate = await open({ taxes: { KR: 0 } }); immediate.deliver(0); await drain(); immediate.startAll(); await drain();
  eq('자료를 먼저 받은 실행과 대기 실행의 전략·비용·위험 조건·표가 동일(ETF 세금 0)', immediate.texts(), expected); immediate.close();
  const cheap = await open({ fee: 0, slip: 0, maxHold: 0 }); cheap.deliver(0); await drain(); cheap.startAll(); await drain();
  ok('비용·보유 조건을 바꾸면 실제 표의 수치가 달라짐', cheap.texts().every((s, i) => s !== expected[i])); cheap.close();

  const cancel = await open(); cancel.startAll(); btn(cancel.panels[0], '멈추기').fire('click'); await flush();
  ok('시세가 안 와도 한 칸의 취소는 즉시 끝남', cancel.texts()[0].includes('계산을 멈췄습니다') && !btn(cancel.panels[0], '멈추기'));
  cancel.calls[0].resolve(bars(165)); cancel.calls[1].reject(Error('앞 자료만 실패')); await drain();
  eq('예열만 실패하면 다른 두 칸은 실행, 취소한 칸은 유지', cancel.done(), [false, true, true]);
  cancel.start(0); await drain(); ok('명시적으로 다시 누르면 계산할 수 있음', cancel.done()[0]); cancel.close();

  const changed = await open(); changed.startAll(); const metric = field(changed.root, '고를 기준'); change(metric, 'sharpe'); change(metric, 'totalReturn');
  changed.deliver(0); await drain(); eq('설정을 바꿨다가 되돌려도 이전 대기 요청은 되살아나지 않음', changed.done(), [false, false, false]);
  changed.start(2); await drain(); ok('다른 설정 변경 뒤에도 새 요청은 실행 가능', changed.done()[2]); changed.close();

  // A → B → A: 이름이 같아도 요청 세대는 다르다. 이전 성공과 실패가 새 결과까지 바꾸지 못해야 한다.
  const race = await open(); race.startAll(); race.range('1y'); race.startAll(); race.range('5y'); race.start(1);
  eq('기간별 본 요청을 별도로 냄', race.calls.filter((_, i) => !(i % 2)).map(c => c.range), ['5y', '1y', '5y']);
  race.deliver(0, bars(165)); await drain(); ok('같은 기간의 오래된 성공으로 새 칸이 실행되지 않음', race.texts()[1].includes('시세를 기다리는') && !race.shared.backtest);
  race.deliver(4, bars(45)); await drain(); const after = race.root.textContent;
  ok('새 짧은 기간으로 눌렀던 워크포워드만 부족 안내', race.texts()[1].includes('지금 45개') && !race.done().some(Boolean));
  race.calls[2].reject(Error('기간이 지난 요청')); race.calls[3].resolve(null); await drain();
  eq('뒤늦은 옛 실패는 최신 결과·거래·가격 차트까지 그대로 둠', race.root.textContent, after); race.close();

  const prev = await open(); prev.deliver(0); await drain(); prev.start(1); await drain(); ok('이전 기간은 충분한 자료로 워크포워드 완료', prev.done()[1]);
  prev.range('max'); prev.start(1); await drain(); ok('이전 기간의 봉이 남아 있어도 새 기간 자료 대기', !prev.done()[1] && prev.texts()[1].includes('시세를 기다리는'));
  prev.deliver(2, bars(37)); await drain(); ok('예열이 없는 새 기간은 37봉만 사용', prev.calls.length === 3 && prev.texts()[1].includes('지금 37개')); prev.close();

  const again = await open(); again.start(0); btn(again.panels[0], '멈추기').fire('click'); again.start(0); again.deliver(0); await drain();
  ok('취소 직후 새 클릭을 이전 취소 완료가 덮지 않음', again.panels[0].starts === 2 && again.done()[0]); again.close();

  const bad = await open(); bad.startAll(); bad.calls[0].reject(Error('의도한 시세 실패')); bad.calls[1].resolve(null); await drain();
  ok('본 자료 실패 시 모든 대기 해제 및 복구 경로 표시', bad.texts().every(s => s.includes('받지 못해 계산할 수 없습니다')) && !!btn(bad.root, '다시 시도'));
  bad.start(1); await drain(); eq('실패 후 분석 단추만으로 자료를 몰래 다시 요청하지 않음', bad.calls.length, 2);
  btn(bad.root, '다시 시도').fire('click'); bad.start(0); bad.deliver(2); await drain();
  eq('재시도 성공은 실패한 세 요청을 되살리지 않고 새 클릭만 처리', bad.done(), [true, false, false]); bad.close();

  for (const [key, value] of [['symbol', 'AAPL'], ['interval', '1wk'], ['view', 'chart']]) {
    const moved = await open(); moved.startAll(); moved.state[key] = value; moved.deliver(0); await drain();
    ok(key + '가 바뀐 뒤 응답하면 계산과 공유 결과 모두 폐기', !moved.shared.backtest && !moved.done().some(Boolean)); moved.close();
  }
  const gone = await open(); gone.startAll(); gone.close(); gone.deliver(0); await drain(); ok('같은 자산이라도 화면 이탈 후 결과 폐기', !gone.shared.backtest && !gone.done().some(Boolean));

  const running = await open(); running.startAll(); tick = 20; running.deliver(0); await flush();
  btn(running.panels[2], '멈추기').fire('click'); tick = 0; await drain();
  ok('계산 도중 순위표를 멈추면 완성 표를 쓰지 않음', running.texts()[2].includes('계산을 멈췄습니다') && !running.done()[2]);
  const filter = running.root.all(n => n.tagName === 'LABEL' && n.textContent.includes('뒤 30% 구간에서도 이어진 것만 보기'))[0].children[0]; filter.checked = true; filter.fire('change');
  ok('멈춘 순위표는 표시 필터를 바꿔도 되살아나지 않음', running.texts()[2].includes('계산을 멈췄습니다'));
  tick = 20; running.startAll(); await flush(); change(field(running.root, '수수료(%)'), '.7'); tick = 0; await drain();
  eq('계산 도중 비용을 바꾸면 옛 작업 전부 폐기', running.done(), [false, false, false]); running.close();

  for (const [data, why] of [[bars(0), '받은 봉이 없어'], [bars(65, { rounded: true }), '소수 여섯째 자리']]) {
    const poor = await open(); poor.startAll(); poor.deliver(0, data); await drain();
    ok(why + ': 로딩 뒤 가짜 결과 대신 원래 제한 표시', poor.texts().every(s => s.includes(why)) && !poor.done().some(Boolean)); poor.close();
  }
  const noGrid = await open({ strat: 'buyHold' }); noGrid.startAll(); noGrid.deliver(0); await drain();
  ok('격자가 없는 전략은 탐색·워크포워드 거절, 순위표는 가능', noGrid.texts().slice(0, 2).every(s => s.includes('바꿔 볼 매개변수가 없습니다')) && noGrid.done()[2]); noGrid.close();
  eq('예상한 서버 오류 이외의 뷰 오류 없음', errors, ['의도한 시세 실패']); if (errors.some(s => s !== '의도한 시세 실패')) log(errors.join('\n'));
} catch (e) { fail++; log('오류: ' + e + '\n' + e.stack); }
log(`통과 ${pass}건, 실패 ${fail}건`); if (fail) throw Error('백테스트 대기 검사 실패');
