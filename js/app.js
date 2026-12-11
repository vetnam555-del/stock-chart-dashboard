// 앱 뼈대: 종목 찾기, 봉 간격·기간, 테마, 보기 전환. 주소는 #/보기/종목 꼴이다(예: #/chart/NVDA).
import { h, $, mount, fmt, chg, store, select, segmented, errorBox, loading, toast } from './ui/dom.js';
import { stockEntryHref, readLocalFind } from './lib/stockentry.js';
import { buildViewNav } from './ui/viewnav.js';
import { createQuoteFeed, quoteFreshness } from './ui/quote.js';
import { getBars, searchSymbols, getStatus, normalizeSymbol, isKrCode, isPartial, marketOf, marketName, benchmarkFor, UNIT_NAME, INTERVALS, RANGES, DEFAULT_RANGE, RANGE_LABEL, DEFAULT_WATCH } from './data/api.js';

export const VIEWS = [
  ['overview', '한눈에'], ['chart', '차트'], ['verdict', '종합 판단'], ['scanner', '브리핑·스캐너'], ['heatmap', '히트맵'], null,
  ['backtest', '백테스트'], ['signals', '신호 검증'], ['performance', '성과·위험'], ['valuation', '가치평가'], ['targets', '예상 가격'], ['portfolio', '포트폴리오'], ['options', '옵션'], null,
  ['orderbook', '호가·모의매매'], ['journal', '일지·점검표'], ['macro', '거시 지표'], ['export', 'AI 내보내기'], null, ['guide', '안내'],
];
const VIEW_NAME = Object.fromEntries(VIEWS.filter(Boolean)), VIEW_IDS = Object.keys(VIEW_NAME);
// 서버가 받는 기호 모양(server.py 의 SYMBOL_RE 와 같다)
const SYMBOL_OK = /^[A-Z0-9.\-=^_]{1,24}$/;
// 주소(#/보기/종목)를 읽는다. 깨진 주소('#/chart/%')로도 앱이 멈추지 않게, 읽지 못한 종목은 symbol: null, bad: true 로 알린다.
export function parseRoute(hash) {
  const [, v, s = ''] = String(hash || '').split('/'); let symbol = null;
  try { symbol = normalizeSymbol(decodeURIComponent(s)); } catch (e) { /* 깨진 주소 */ }
  if (!SYMBOL_OK.test(symbol || '')) symbol = null;
  return { view: VIEW_IDS.includes(v) ? v : 'overview', symbol, bad: !!s && !symbol };
}

// 저장된 값은 손상됐을 수 있다(다른 판이 남긴 것, 손으로 고친 것). 모양이 맞는 것만 쓰고 나머지는 기본값으로 시작한다.
const plainObj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}), str = (v) => (typeof v === 'string' && v ? v : null);
const saved = plainObj(store.get('state', {})); saved.symbol = normalizeSymbol(str(saved.symbol) || ''); const okSaved = SYMBOL_OK.test(saved.symbol);
// 관심 종목에 적힌 이름을 시세가 알려 준 이름보다 앞세운다: 찾기에서 넣은 우리말 이름이 관심 목록에만 있던 종목은 다른 보기에서 영어 이름으로 나왔다
const watched = store.get('watch', null), names = { ...Object.fromEntries(DEFAULT_WATCH.map((w) => [w.symbol, w.name])), ...Object.fromEntries(Object.entries(plainObj(store.get('names', {}))).filter(([, v]) => str(v))), ...Object.fromEntries((Array.isArray(watched) ? watched : []).filter((w) => w && str(w.symbol) && str(w.name) && w.name !== w.symbol).map((w) => [w.symbol, w.name])) };
const state = { symbol: okSaved ? saved.symbol : 'BTC-USD', name: (okSaved && str(saved.name)) || (okSaved && names[saved.symbol]) || (okSaved ? saved.symbol : '비트코인'), interval: saved.interval, range: saved.range, view: 'overview' };
// 저장된 간격·기간이 서로 맞지 않으면(예: 1분봉 + 최대) 기간을 그 간격의 기본값으로 맞춘다.
if (!INTERVALS.some((x) => x[0] === state.interval)) state.interval = '1d';
if (!RANGES[state.interval].includes(state.range)) state.range = DEFAULT_RANGE[state.interval];
const listeners = new Set();
let cleanup = null, current = null, shown = null, renderToken = 0, paperLoop = null, alertLoop = null;

const persist = () => store.set('state', { symbol: state.symbol, name: state.name, interval: state.interval, range: state.range });
const nameOf = (symbol) => names[symbol] || symbol;
// 기본 목록은 늘 새로 베껴서 준다(그대로 주면 add 가 원본을 바꿔 '기본 목록으로'가 처음 목록으로 돌아가지 않는다)
const defaultWatch = () => DEFAULT_WATCH.map((w) => ({ ...w }));
const KIND = { EQUITY: '주식', ETF: 'ETF', INDEX: '지수', CURRENCY: '환율', CRYPTOCURRENCY: '가상자산', FUTURE: '선물', MUTUALFUND: '펀드', OPTION: '옵션' };   // 찾기 결과에 적는 종류
const setCurrent = (symbol) => { state.symbol = symbol; state.name = nameOf(symbol); state.lastPrice = NaN; state.currency = ''; state.gmtoffset = undefined; state.exchange = ''; persist(); };

const ctx = {
  state, nameOf, marketOf, benchmarkFor,
  // 지금 종목의 봉 자료. 간격·기간을 주지 않으면 위쪽 선택값을 쓴다.
  bars: (interval = state.interval, range = state.range, symbol = state.symbol) => getBars(symbol, interval, range),
  daily: (range = '2y', symbol = state.symbol) => getBars(symbol, '1d', range),
  setSymbol(symbol, name = null) {
    symbol = normalizeSymbol(symbol); if (!symbol) return;
    if (!SYMBOL_OK.test(symbol)) { toast(`종목 기호로 쓸 수 없는 글자입니다: ${symbol}. 위쪽 찾기 칸에서 이름으로 찾아 보세요.`); return; }
    if (name) { names[symbol] = name; store.set('names', names); }
    setCurrent(symbol); location.hash = `#/${state.view}/${encodeURIComponent(symbol)}`; refresh(['symbol']); announce(`종목을 바꿨습니다: ${state.name}`);
  },
  setInterval(interval) { state.interval = interval; if (!RANGES[interval].includes(state.range)) state.range = DEFAULT_RANGE[interval]; persist(); drawControls(); refresh(['interval']); },
  setRange(range) { state.range = range; persist(); drawControls(); refresh(['interval']); },
  // name: 아직 이름을 모르는 종목이면 이 이름을 기억해 둔다(우리말 이름이 시세의 영어 이름에 밀리지 않게)
  go(view, symbol = null, name = null) { const sym = normalizeSymbol(symbol || state.symbol); if (name && !names[sym]) { names[sym] = name; store.set('names', names); } location.hash = `#/${view}/${encodeURIComponent(sym)}`; },
  watch: {
    list() { const l = store.get('watch', null); return Array.isArray(l) ? l.filter((w) => w && str(w.symbol)).map((w) => (str(w.name) ? w : { ...w, name: nameOf(w.symbol) })) : defaultWatch(); },
    add(symbol, name) { const l = ctx.watch.list(); if (l.some((w) => w.symbol === symbol)) return; if (name && name !== symbol && !names[symbol]) { names[symbol] = name; store.set('names', names); } l.push({ symbol, name: name || nameOf(symbol) }); if (store.set('watch', l)) toast(`관심 종목에 넣었습니다: ${name || nameOf(symbol)}`); },
    remove(symbol) { store.set('watch', ctx.watch.list().filter((w) => w.symbol !== symbol)); },
    reset() { store.set('watch', defaultWatch()); },
    has: (symbol) => ctx.watch.list().some((w) => w.symbol === symbol),
  },
  // 보기끼리 주고받는 값(예: 백테스트 결과를 성과 보기에서 열기)
  shared: {},
  onQuote(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

// 눈에 보이지 않는 알림 줄(index.html 의 #live): 화면 읽기 프로그램에 바뀐 것을 한 번 들려준다. 1분마다 바뀌는 시세는 넣지 않는다
let sayTimer = null;
const announce = (text) => { const el = $('#live'); clearTimeout(sayTimer); mount(el); sayTimer = setTimeout(() => mount(el, text), 60); };

// ---------------------------------------------------------------- 위쪽: 시세 한 줄
// 서버는 같은 일봉을 60초 동안 저장해 둔다. 답을 받은 때부터 61초 뒤에 다시 물으면 저장해 둔 값이 이미 지나 늘 새 값이 온다
// (60초마다 물으면 한 번씩 헛물어 값이 2분 넘게 늦었다).
const QUOTE_MS = 61000;
// 새 값을 받지 못했을 때는 15초 뒤에 다시 묻는다(잠에서 깬 직후에는 연결이 아직 살아나지 않은 때가 있다)
const RETRY_MS = 15000;
const feed = createQuoteFeed();
let quoteTimer = null, quoteDue = Infinity, lastGood = null, quoteText = '', missing = null;   // missing: 시세를 한 번도 받지 못한 지금 종목 { symbol, status, text }

// 아직 보지 않은 것의 수: 조건 알림(unread)과 전략 모의 운용의 체결(unreadPaper)
const unreadOf = (loop) => (loop && typeof loop.unread === 'function' ? Math.max(0, Math.round(Number(loop.unread())) || 0) : 0), unread = () => unreadOf(alertLoop), unreadPaper = () => unreadOf(paperLoop);
const drawTitle = () => { const n = unread() + unreadPaper(); document.title = `${n ? `(${n}) ` : ''}${quoteText || state.name} · ${VIEW_NAME[state.view]} · 주식 차트 분석 대시보드`; };

const starButton = (sym) => h('button', { class: 'btn xs ghost', type: 'button', id: 'star', title: '관심 종목에 넣기/빼기', 'aria-pressed': String(ctx.watch.has(sym)), onclick: () => {
  if (ctx.watch.has(sym)) { ctx.watch.remove(sym); toast('관심 종목에서 뺐습니다'); } else ctx.watch.add(sym, nameOf(sym));
  const on = ctx.watch.has(sym), b = $('#star'); if (b) { mount(b, on ? '★ 관심' : '☆ 관심'); b.setAttribute('aria-pressed', String(on)); }
} }, ctx.watch.has(sym) ? '★ 관심' : '☆ 관심');

// 오래 거래되지 않은 종목은 해까지 적는다('03-21 15:30'만 적으면 올해로 읽힌다)
// 장중 한국 종목의 지금 값에 붙은 때는 네이버가 값을 새로 찍은 때다. 거래가 드문 종목은 마지막 체결이 그보다 한참 앞일 수 있어 '체결'이라고 하지 않는다
const ageText = (stamp) => stamp.at ? `${stamp.text} · ${fmt.ago(stamp.at)}` : stamp.text;
// 마지막 성공값과 이번 갱신 실패는 별개다. 5초 시계에서도 같은 판정으로 갱신하며 관심 단추의 초점은 그대로 둔다.
function paintQuoteStatus() {
  const quote = feed.quote; if (!quote || quote.symbol !== state.symbol) return;
  const { stamp, text, title, warning } = quoteFreshness(quote.bars, { failed: feed.failure });
  const age = $('#q-age'), flag = $('#q-state');
  const ageLabel = ageText(stamp); if (age.textContent !== ageLabel) mount(age, ageLabel);
  age.title = stamp.title;
  if (flag.textContent !== text) mount(flag, text);
  flag.title = title; flag.className = warning ? 'q-time q-warn' : 'q-time'; flag.hidden = !text;
  const next = `${state.name} ${fmt.price(quote.price, quote.bars.currency)}${warning ? ' · 확인 필요' : ''}`;
  if (next !== quoteText) { quoteText = next; drawTitle(); }
}
function paintQuote() {
  const { bars: b, symbol: sym, price: px, prev } = feed.quote, hadStar = document.activeElement && document.activeElement.id === 'star';
  const pair = (b.meta || {}).marketPair;
  mount($('#quote'), h('span', { class: 'q-name', title: b.name }, state.name), h('span', { class: 'q-sym', title: pair ? `대시보드 기호: ${sym}` : null }, pair ? `${state.exchange} ${pair} · ${marketName(sym)}` : `${sym} · ${marketName(sym)}${state.exchange ? ` · ${state.exchange}` : ''}`),
    h('span', { class: 'q-px' }, fmt.price(px, b.currency), ' ', h('span', { class: 'q-sym', title: UNIT_NAME[b.currency] || null }, b.currency)), chg(px / prev - 1),
    b.gapBeforeLast ? h('span', { class: 'q-time', title: '직전 거래일의 값이 아직 오지 않아 그 전 거래일 종가와 견줬습니다' }, '이틀 치 등락') : null,
    h('span', { class: 'q-time', id: 'q-age' }), h('span', { class: 'q-time', id: 'q-state' }), starButton(sym));
  paintQuoteStatus();
  if (hadStar) $('#star').focus();
  drawTitle();
}
function paintMissing(e) {
  const sym = state.symbol, back = lastGood && lastGood.symbol !== sym ? lastGood : null;
  quoteText = `${state.name} 시세 없음`; const text = e.status === 404 ? '시세가 없는 기호입니다. 이름으로 찾아 보세요.' : `시세를 받지 못했습니다: ${e.message}`;
  missing = { symbol: sym, status: e.status, text: e.message }; announce(`${sym}: ${text}`);
  mount($('#quote'), h('span', { class: 'q-name' }, state.name), state.name !== sym ? h('span', { class: 'q-sym' }, sym) : null,
    h('span', { class: 'q-time', title: e.message }, text),
    e.status === 404 ? h('button', { class: 'btn xs', type: 'button', onclick: () => findAgain(sym.replace(/[.=-].*$/, '') || sym) }, '이 기호로 찾기') : h('button', { class: 'btn xs', type: 'button', onclick: async () => { await loadQuote(); const b = $('#quote button'); if (b) b.focus(); } }, '다시 시도'),
    marketOf(sym) === 'CRYPTO' ? null : $('#stock-start') ? (e.status === 404 ? stockHelp(sym, state.view) : null) : h('a', { class: 'btn xs', href: 'csv.html' }, '내 일봉 CSV 분석'),
    back ? h('button', { class: 'btn xs ghost', type: 'button', onclick: () => ctx.setSymbol(back.symbol, back.name) }, `돌아가기: ${back.name}`) : null);
  drawTitle();
}
const stockHelp = (term, view) => $('#stock-start') ? h('a', { class: 'stock-help', href: stockEntryHref(term, view) }, '실제 주식 분석 열기') : null;
function findAgain(text) { const q = $('#q'); q.value = text; q.focus(); q.dispatchEvent(new Event('input')); }

// auto: 시간이 돼서 스스로 다시 받는 것. 못 받던 종목이면 안내와 단추를 그대로 둔 채 묻고, 까닭이 달라졌을 때만 고쳐 그린다(초점과 화면 읽기를 끊지 않게)
async function loadQuote(auto = false) {
  const sym = state.symbol, request = feed.begin(sym); let bad = false; clearTimeout(quoteTimer); quoteDue = Infinity;
  if (missing && (missing.symbol !== sym || !auto)) missing = null;
  if (!feed.quote && !missing) { quoteText = ''; mount($('#quote'), h('span', { class: 'q-name' }, state.name), h('span', { class: 'q-sym' }, sym), h('span', { class: 'q-time' }, '시세 불러오는 중…')); drawTitle(); }   // 앞 종목의 값이 남아 있지 않게
  try {
    const b = await getBars(sym, '1d', '1mo', { ttl: 45000 }); if (!feed.current(request) || sym !== state.symbol) return;
    const { price: px, prev } = feed.accept(request, b), m = b.meta || {};
    if (!names[sym] && b.name) { names[sym] = b.name; store.set('names', names); }
    state.name = nameOf(sym); state.currency = b.currency; state.gmtoffset = b.gmtoffset; state.exchange = m.fullExchangeName || m.exchangeName || ''; state.lastPrice = px;
    missing = null; lastGood = { symbol: sym, name: state.name }; paintQuote();
    for (const fn of listeners) { try { fn({ symbol: sym, price: px, prev, bars: b }); } catch (e) { console.error(e); } }
  } catch (e) {
    if (!feed.current(request) || sym !== state.symbol) return;
    bad = e.status !== 404;
    feed.fail(request, e);
    if (feed.quote) paintQuoteStatus();
    else if (!missing || missing.status !== e.status || missing.text !== e.message) paintMissing(e);
  }
  if (feed.current(request)) nextQuote(bad ? RETRY_MS : QUOTE_MS);
}
const nextQuote = (ms = QUOTE_MS) => { quoteDue = Date.now() + ms; clearTimeout(quoteTimer); quoteTimer = setTimeout(tick, ms); };
// 화면이 가려져 있으면 쉬고, 다시 보일 때 바로 받는다
// 없는 기호로 드러난 것은 스스로 다시 묻지 않는다
function tick() { if (document.visibilityState !== 'visible') return; if (missing && missing.status === 404 && missing.symbol === state.symbol) nextQuote(); else loadQuote(true); drawFoot(); }

// 'N분 전'은 그린 때 굳은 글이라 5초마다 글자만 고친다(요청은 보내지 않는다). 잠들었던 컴퓨터에서는 타이머가 그만큼 늦어지므로, 물을 때가 지났는지도 시계로 함께 본다
function ageTick() {
  if (document.visibilityState !== 'visible') return;
  paintQuoteStatus();
  if (Date.now() >= quoteDue) tick();
}

// 한 번 만든 단추는 그대로 두고 글자만 바꾼다(새로 만들면 자판 초점이 사라진다)
let ctl = null;
function drawControls() {
  const root = document.documentElement, us = root.dataset.updown === 'us', light = root.dataset.theme === 'light', flip = (key, v) => { root.dataset[key] = v; store.set(key, v); drawControls(); window.dispatchEvent(new Event('sd:theme')); };
  if (!ctl) {
    ctl = { seg: segmented(INTERVALS, state.interval, (v) => ctx.setInterval(v), '봉 간격'), range: h('span'), of: null,
      color: h('button', { class: 'btn sm', type: 'button', onclick: () => flip('updown', root.dataset.updown === 'us' ? 'kr' : 'us') }), theme: h('button', { class: 'btn sm', type: 'button', onclick: () => flip('theme', root.dataset.theme === 'light' ? 'dark' : 'light') }) };
    mount($('#controls'), ctl.seg, ctl.range, ctl.color, ctl.theme);
  }
  ctl.seg.set(state.interval);
  if (ctl.of !== state.interval) { ctl.of = state.interval; ctl.sel = select(RANGES[state.interval].map((r) => [r, RANGE_LABEL[r]]), state.range, (v) => ctx.setRange(v), { 'aria-label': '기간', title: '기간' }); mount(ctl.range, ctl.sel); }
  ctl.sel.value = state.range;
  mount(ctl.color, h('i', { class: 'tri up', 'aria-hidden': 'true' }, '▲'), h('i', { class: 'tri down', 'aria-hidden': 'true' }, '▼'), us ? ' 미국식 색' : ' 한국식 색');
  ctl.color.title = us ? '지금은 상승 초록·하락 빨강입니다. 누르면 한국식(상승 빨강·하락 파랑)으로 바꿉니다' : '지금은 상승 빨강·하락 파랑입니다. 누르면 미국식(상승 초록·하락 빨강)으로 바꿉니다';
  mount(ctl.theme, light ? '어두운 화면' : '밝은 화면'); ctl.theme.title = light ? '어두운 화면으로 바꾸기' : '밝은 화면으로 바꾸기';
}

// ---------------------------------------------------------------- 종목 찾기
// 보이는 결과는 늘 지금 칸에 적힌 말의 것이다. 글자가 바뀌면 앞 결과를 바로 지우고, 늦게 온 답은 버린다.
// 공백으로 구분된 화면 이름만 명령으로 읽는다. 회사 이름의 공백과 일반 기호 검색은 그대로 둔다.
const searchViews = { '차트': 'chart', chart: 'chart', '백테스트': 'backtest', backtest: 'backtest', '한눈에': 'overview', overview: 'overview' };
function splitSearch(text) {
  const m = /^(.+?)\s+(차트|chart|백테스트|backtest|한눈에|overview)$/i.exec(text);
  return m ? { term: m[1], view: searchViews[m[2].toLowerCase()] } : { term: text, view: null };
}
function setupSearch() {
  const q = $('#q'), box = $('#results'), list = $('#results-list'), msg = $('#results-msg');
  let items = [], sel = -1, token = 0, query = '', target = null, timer = null, pending = false, enter = false, stockMissing = false, exampleTicker = false;
  const draw = (text = '') => {
    box.hidden = false; list.hidden = !items.length;
    const help = (stockMissing || exampleTicker) && stockHelp(splitSearch(query).term, target || 'chart');
    const reason = help ? (stockMissing ? '가상자산·예시 화면에는 이 종목의 실제 시세가 없습니다.' : '이 기호는 웹 체험판에서 예시 값으로 표시합니다.') : text;
    mount(msg, reason, help ? [' ', help] : null); msg.hidden = !reason;
    mount(list, items.map((it, i) => h('div', { class: i === sel ? 'opt on' : 'opt', role: 'option', id: `opt-${i}`, 'aria-selected': String(i === sel), onmousedown: (e) => { e.preventDefault(); if (!e.button) pick(it); } },
      h('span', { class: 'sym' }, it.symbol), h('span', { class: 'nm' }, it.name || ''), h('span', { class: 'ex' }, target ? `${VIEW_NAME[target]} 열기` : [it.exchange, KIND[it.type] || it.type].filter(Boolean).join(' · ')))));
    q.setAttribute('aria-expanded', String(items.length > 0)); if (sel >= 0) q.setAttribute('aria-activedescendant', `opt-${sel}`); else q.removeAttribute('aria-activedescendant');
    const on = sel >= 0 ? list.children[sel] : null; if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
  };
  // 기다리던 것까지 모두 그만두고 닫는다
  const stop = () => { token++; clearTimeout(timer); items = []; sel = -1; query = ''; target = null; pending = false; enter = false; stockMissing = false; exampleTicker = false; box.hidden = true; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); };
  const pick = (it) => { if (it.desk) { location.assign(stockEntryHref(it.symbol, target || 'chart')); return; } const view = target; stop(); q.value = ''; q.blur(); if (view) ctx.go(view, it.symbol, it.name); else ctx.setSymbol(it.symbol, it.name); };
  const rawOf = (text) => { const raw = normalizeSymbol(text); return SYMBOL_OK.test(raw) && !isKrCode(raw) ? raw : null; };
  // 고른 결과를 연다. 고른 것이 없으면 적은 말을 기호로 보고 연다(여섯 자리 숫자만으로는 시장을 알 수 없어 열지 않는다)
  const open = () => { if (items[sel]) { pick(items[sel]); return; } if (target || stockMissing) return; const raw = rawOf(query); if (raw) pick({ symbol: raw }); };
  const run = async () => {
    const { term: text } = splitSearch(query), my = ++token; clearTimeout(timer);
    // 'brk.b'처럼 점으로 적은 주식 종류는 야후 표기(BRK-B)로 바꿔 찾는다. 적은 그대로 찾으면 그 주식은 없고 이름이 비슷한 펀드와 옵션만 온다
    const raw = normalizeSymbol(text), share = raw !== text.toUpperCase();
    try {
      const r = await searchSymbols(share ? raw : text); if (my !== token) return;
      items = Array.isArray(r.items) ? r.items : []; pending = false; stockMissing = r.stockMissing === true; exampleTicker = r.exampleTicker === true;
      // 똑같은 기호가 있으면 그것을, 없으면 첫 결과를 고른다. 옵션 계약은 스스로 고르지 않는다
      sel = items.findIndex((it) => it.symbol === raw); if (sel < 0 && !share) sel = items.findIndex((it) => it.type !== 'OPTION');
      if (enter) { enter = false; open(); if (my !== token) return; }
      draw(!items.length && target ? '일치하는 종목이 없습니다. 종목명이나 기호를 확인해 주세요.' : !items.length ? '웹 체험판에 없는 종목입니다. 여기는 가상자산·예시 작업 공간입니다. 실제 주식은 주식 검색 화면에서 엽니다.' : isPartial(r) ? '일부 출처가 답하지 않아 빠진 종목이 있을 수 있습니다.' : '');
      if (items.length) announce(`찾은 종목 ${items.length}개. 위아래 화살표로 고르고 Enter로 엽니다`);
    } catch (e) {
      if (my !== token) return; pending = false;
      if (enter) { enter = false; open(); if (my !== token) return; }   // 검색 출처가 쉬어도 기호를 알면 열 수 있다
      draw(`검색하지 못했습니다: ${e.message}${!target && rawOf(text) ? `. Enter를 누르면 적은 기호를 그대로 엽니다: ${rawOf(text)}` : ''}`);
    }
  };
  const changed = () => {
    const text = q.value.trim(); if (text === query) return;   // 한글 입력을 마칠 때 같은 글자로 한 번 더 오는 일이 있다
    stop(); if (!text) return;
    query = text; target = splitSearch(text).view; pending = true; draw('찾는 중…'); timer = setTimeout(run, 280);
  };
  q.addEventListener('input', changed); q.addEventListener('focus', changed);
  q.addEventListener('keydown', (e) => {
    if (e.isComposing) return;   // 한글을 조합하는 중의 Enter 는 글자를 마치는 것이다
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) { sel = sel < 0 ? (e.key === 'ArrowDown' ? 0 : items.length - 1) : (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { changed(); if (!query) return; if (!pending) open(); else if (!enter) { enter = true; draw('찾는 중… 결과가 오면 바로 엽니다'); run(); } }
    else if (e.key === 'Escape') { stop(); q.blur(); }
  });
  q.addEventListener('blur', (e) => { if (!e.relatedTarget || !box.contains(e.relatedTarget)) stop(); });
  box.addEventListener('focusout', (e) => { if (e.relatedTarget !== q && (!e.relatedTarget || !box.contains(e.relatedTarget))) stop(); });
  document.addEventListener('keydown', (e) => { const a = document.activeElement; if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !(a && (/INPUT|TEXTAREA|SELECT/.test(a.tagName) || a.isContentEditable))) { e.preventDefault(); q.focus(); } });
}

// ---------------------------------------------------------------- 보기 전환
const links = new Map(); let navMenu;
const badge = (n, text, cls = '') => h('span', { class: `nav-badge ${cls}`, title: text }, h('span', { class: 'sr' }, ` ${text} `), String(n));
function drawNav() {
  const nav = $('#nav');
  if (!navMenu) navMenu = buildViewNav(nav, VIEWS, links);
  navMenu.select(state.view, VIEW_NAME[state.view]);
  // 전략 모의 운용이 돌고 있으면 백테스트 옆에, 걸어 둔 조건 알림과 아직 보지 않은 알림은 브리핑·스캐너 옆에 개수를 붙인다(어느 보기에서든 보이게)
  aimLinks();
  const nPaper = paperLoop ? paperLoop.getRuns().length : 0, nAlert = alertLoop ? alertLoop.getAlerts().length : 0, nNew = unread(), nFill = unreadPaper();
  for (const [id, { a, b }] of links) {
    const on = id === state.view; a.setAttribute('href', `#/${id}/${encodeURIComponent(state.symbol)}`); a.className = on ? 'on' : ''; if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    if (id === 'backtest') mount(b, nFill ? badge(`새 기록 ${nFill}`, `아직 보지 않은 모의 운용 기록 ${nFill}건`, 'new') : nPaper ? badge(nPaper, `전략 모의 운용 ${nPaper}개가 돌아가는 중입니다(대시보드를 열어 둔 동안 어느 보기에서든 새 봉을 확인합니다)`) : null);
    if (id === 'scanner') mount(b, nNew ? badge(`새 알림 ${nNew}`, `아직 보지 않은 조건 알림 ${nNew}건`, 'new') : nAlert ? badge(nAlert, `조건 알림 ${nAlert}개를 걸어 두었습니다(대시보드를 열어 둔 동안 어느 보기에서든 확인합니다)`) : null);
  }
}
// 메뉴 밖에서 종목이 든 주소(아래쪽 줄, 안내 보기의 표)는 종목이 바뀔 때마다 고친다. 그대로 두면 누르는 순간 앞 종목으로 돌아간다
const goHref = (where) => { const [view, part] = where.split(':'); return `#/${view}/${encodeURIComponent(state.symbol)}${part ? `/${part}` : ''}`; };
const aimLinks = () => { for (const a of document.querySelectorAll('a[data-go]')) a.setAttribute('href', goHref(a.dataset.go)); };
// 스크롤되는 메뉴 안에서 현재 링크를 보이게 한다. 접혀서 보이지 않는 링크로는 움직이지 않는다.
function showCurrentLink() {
  const nav = $('#nav'), a = links.get(state.view).a, n = nav.getBoundingClientRect(), r = a.getBoundingClientRect();
  if (!r.width || !r.height) return;
  if (nav.scrollWidth > nav.clientWidth && (r.left < n.left || r.right > n.right)) nav.scrollLeft += r.left - n.left - (n.width - r.width) / 2;
  if (nav.scrollHeight > nav.clientHeight && (r.top < n.top || r.bottom > n.bottom)) nav.scrollTop += r.top - n.top - (n.height - r.height) / 2;
}
// 스크롤하는 것은 넓은 화면에서는 main, 좁은 화면(860px 이하)에서는 페이지 전체다(style.css)
const pageScrolls = () => getComputedStyle($('#main')).overflowY === 'visible';
const getScroll = () => (pageScrolls() ? window.scrollY : $('#main').scrollTop);
const setScroll = (y) => { if (pageScrolls()) window.scrollTo(0, y); else $('#main').scrollTop = y; };
// 새 보기는 맨 위부터 보인다. 좁은 화면에서 이미 지나친 위쪽 줄까지 되돌리지는 않는다
const toTop = () => { const top = pageScrolls() ? $('#main').parentNode.getBoundingClientRect().top + window.scrollY : 0; if (getScroll() > top) setScroll(top); };
// 브라우저의 뒤로 단추로 돌아왔을 때만 보던 자리를 되찾는다. 칸마다 늦게 채워지므로 길이가 찰 때까지 3초쯤 다시 해 보고, 그사이 직접 움직이면 그만둔다
const spots = new Map(); let spot = 0, spotNext = Date.now();
function moveSpot() {
  spots.set(spot, getScroll()); const st = history.state;
  if (st && Number.isFinite(st.sd)) { spot = st.sd; return spots.has(spot) ? spots.get(spot) : null; }
  spot = ++spotNext; try { history.replaceState({ sd: spot }, ''); } catch (e) { /* 너무 자주 바꾸면 막는 브라우저가 있다: 자리만 못 되찾는다 */ }
  return null;
}
function returnTo(y, my) {
  const end = Date.now() + 3000; let moved = false; const stop = () => { moved = true; }, kinds = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  for (const k of kinds) window.addEventListener(k, stop, { once: true, passive: true });
  const go = () => { if (!moved && my === renderToken) { setScroll(y); if (Math.abs(getScroll() - y) > 2 && Date.now() < end) { setTimeout(go, 120); return; } } for (const k of kinds) window.removeEventListener(k, stop); };
  go();
}

// moved: 다른 보기로 옮겨 온 것(종목이나 봉 간격만 바뀐 것이 아님), back: 되찾을 스크롤 자리, first: 처음 열 때
async function render({ moved = false, back = null, first = false } = {}) {
  const main = $('#main'), my = ++renderToken, id = state.view; shown = id;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  mount(main, loading('보기를 여는 중…')); main.dataset.view = id; drawNav(); drawTitle();
  if (moved) { toTop(); showCurrentLink(); }
  try {
    const mod = await import(`./views/${id}.js`); if (my !== renderToken) return;
    current = mod.default; mount(main);
    const job = current.render(main, ctx);   // 보기는 제목과 빈 칸을 바로 그리고 자료를 기다린다
    if (moved) {
      if (back != null) returnTo(back, my);
      if (!first) { const t = $('.view-h h2', main) || main; t.tabIndex = -1; t.focus({ preventScroll: true }); announce(`${state.name} ${VIEW_NAME[id]}`); }
    }
    const out = await job; if (my !== renderToken) { if (typeof out === 'function') out(); return; }
    cleanup = typeof out === 'function' ? out : null;
  } catch (e) { if (my !== renderToken) return; console.error(e); mount(main, errorBox(e, () => render())); announce('보기를 열지 못했습니다'); }
}

// 종목이나 봉 간격이 바뀌면, 그 값을 쓰는 보기만 다시 그린다
function refresh(changed) {
  drawNav(); if (changed.includes('symbol')) loadQuote();
  const uses = (current && current.uses) || ['symbol'];
  if (changed.some((c) => uses.includes(c))) render();
}

function route(first = false) {
  const r = parseRoute(location.hash), back = moveSpot(), symChanged = !!r.symbol && r.symbol !== state.symbol, moved = r.view !== shown;
  if (symChanged) setCurrent(r.symbol);
  if (r.bad) toast(`주소에 적힌 종목을 읽지 못했습니다. 지금 종목을 그대로 보여 줍니다: ${state.name}`);
  state.view = r.view;
  if (symChanged || first) loadQuote();
  if (moved || symChanged) render({ moved, back, first }); else drawNav();
  const find = !$('#stock-start') && readLocalFind(location.hash); if (find) findAgain(find);
  drawTitle();
}

// 내 자료를 파일로 내려받은 지 오래됐으면 아래쪽 줄에 한 마디만 적는다(안내 보기의 '내 자료'). 자주 바뀌는 일이 아니므로 한 시간에 한 번만 본다
let remind = null, remindAt = 0;
async function checkBackup() {
  if (Date.now() - remindAt < 3600000) return; remindAt = Date.now();
  try {
    const B = await import('./lib/backup.js'), { data } = B.parseAll(B.readTexts(localStorage, store.keys())), meta = plainObj(store.get('backup', {})), now = Date.now();
    if (!(meta.savedAt > 0) && !(meta.since > 0) && B.hasOwn(data)) { meta.since = Math.min(now, B.oldestRecord(data) || now); store.set('backup', meta); }
    remind = B.remindText(meta, data, now);
  } catch (e) { console.error('백업한 때를 보지 못했습니다', e); }
}

async function drawFoot() {
  await checkBackup();
  const el = $('#foot'), link = (go, text) => h('a', { href: goHref(go), dataset: { go }, onclick: (e) => { if (e.currentTarget.getAttribute('href') === location.hash) window.dispatchEvent(new Event('hashchange')); } }, text);   // 이미 그 주소여도 그 칸으로 다시 간다
  const base = [remind ? h('span', { class: 'foot-remind' }, `${remind}. `, link('guide:mydata', '내려받기')) : null,
    h('span', null, '가상자산은 실제 시세, 예시 종목은 지어낸 값입니다. ', link('guide:sources', '자료 출처와 지연')), h('span', null, '분석용 화면입니다. 특정 종목을 사거나 팔라는 조언이 아니며 실제 주문은 보내지 않습니다.')];
  try { const s = await getStatus(); mount(el, base, h('span', { title: (s.allowedHosts || []).join(', ') }, `${s.mode === 'browser' ? '이 탭의 자료 연결' : '로컬 서버 연결됨'} · 바깥 요청 ${fmt.int(s.upstreamCalls)}회 · 저장해 둔 값 사용 ${fmt.int(s.cacheHits)}회 · 누적 실패 ${fmt.int(s.errors)}회`)); }
  catch (e) { mount(el, base, h('span', null, `서버에 닿지 않습니다: ${e.message}`)); }
  aimLinks();   // 답을 기다리는 사이에 종목이 바뀌었을 수 있다
}

// 걸어 둔 개수나 새 알림 수가 달라졌을 때만 메뉴와 탭 제목을 고친다. 문제가 생겨도 나머지 화면은 그대로 쓴다
function follow(loop, count) {
  let last = null; const draw = () => { const k = `${count()}|${unread()}|${unreadPaper()}`; if (k !== last) { last = k; drawNav(); drawTitle(); } };
  loop.subscribe(draw); loop.startLoop(); draw();
}

window.addEventListener('hashchange', () => route());
window.addEventListener('sd:backup', () => { remindAt = 0; drawFoot(); });
// 손가락으로 누르면 풍선말이 뜨지 않는다: 점선 밑줄이 있는 이름표를 누르면 풀이를 알림 글로 보여 준다(모양은 style.css).
// 누르면 정렬되는 머리글은 손가락으로 눌렀을 때만 보여 준다(마우스는 올리면 풍선말이 뜬다). 정렬하면 머리글이 새로 그려지므로 그보다 먼저 듣는다(capture)
let byTouch = false;
document.addEventListener('pointerdown', (e) => { byTouch = e.pointerType === 'touch'; }, true);
document.addEventListener('click', (e) => {
  const el = e.target && e.target.closest ? e.target.closest('.stat-l[title], .kv dt[title], .term[title], .tbl th[title]') : null;
  if (!el || (el.classList.contains('sortable') && !byTouch) || String(window.getSelection() || '')) return;
  toast(`${el.textContent.replace(/ [↑↓]$/, '').trim()}: ${el.title}`);
}, true);
document.addEventListener('visibilitychange', ageTick); setInterval(ageTick, 5000);
try { history.scrollRestoration = 'manual'; } catch (e) { /* 자리는 returnTo 가 맡는다 */ }
setupSearch(); drawControls(); route(true); drawFoot();
// 나머지 보기의 파일도 지금 받아 둔다. 브라우저는 한 서버에 한꺼번에 여섯 개까지만 물어, 늦는 시세 요청이 밀려 있으면 새 보기의 파일이 그 뒤에서 몇 초씩 기다린다
for (const id of Object.keys(VIEW_NAME)) import(`./views/${id}.js`).catch(() => { /* 열 때 다시 받는다 */ });
// 내 자료를 불러오거나 지운 뒤 새로 열렸으면 그 결과를 알린다
try { const done = sessionStorage.getItem('sd:done'); if (done) { sessionStorage.removeItem('sd:done'); toast(done, { ms: 8000 }); } } catch (e) { /* 알림 글만 없다 */ }
// 전략 모의 운용과 조건 알림의 주기적 확인을 켠다. 첫 화면을 늦추지 않게 따로 불러온다
import('./data/paperloop.js').then((m) => { paperLoop = m; follow(m, () => m.getRuns().length); }).catch((e) => console.error('모의 운용 확인을 켜지 못했습니다', e));
import('./data/alertloop.js').then((m) => { alertLoop = m; follow(m, () => m.getAlerts().length); }).catch((e) => console.error('조건 알림 확인을 켜지 못했습니다', e));
