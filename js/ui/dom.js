// 화면 조립 도우미. 바깥에서 온 글자(종목 이름, 기사 제목 등)는 늘 텍스트 노드로만 넣는다(innerHTML 을 쓰지 않는다).
import { TERMS } from '../lib/glossary.js';

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const $ = (sel, root = document) => root.querySelector(sel);

function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k); else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
// h('div', {class:'a', onclick: fn, style:{width:'10px'}}, '글자', 노드, [배열])
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [p, x] of Object.entries(v)) { if (p.startsWith('--')) el.style.setProperty(p, x); else el.style[p] = x; } }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (['value', 'checked', 'disabled', 'selected', 'open', 'readOnly'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const mount = (el, ...kids) => { clear(el); append(el, kids); return el; };

export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// '--s1' 같은 이름이면 현재 테마의 색 값으로, 아니면 그대로
export const color = (c) => (c && c.startsWith('--') ? cssVar(c) : c);
export function rgba(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
  const n = parseInt(m[1], 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
export function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16), ch = (s) => Math.round(((pa >> s) & 255) + (((pb >> s) & 255) - ((pa >> s) & 255)) * t);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}
export function luminance(hex) { const n = parseInt(hex.slice(1), 16), f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); }
// 바탕색 위에 얹을 글자색: 검정과 흰색 가운데 대비가 큰 쪽
const INK_L = luminance('#191919');
export const inkOn = (hex) => { const L = luminance(hex); return (L + 0.05) / (INK_L + 0.05) >= 1.05 / (L + 0.05) ? '#191919' : '#ffffff'; };
// 오르내림 양방향 색: v/max 가 +면 상승색, -면 하락색, 0 은 회색 중간값
export function divergingColor(v, max) {
  if (!isNum(v) || !(max > 0)) return cssVar('--div-mid');
  const t = Math.max(-1, Math.min(1, v / max));
  return mixHex(cssVar('--div-mid'), cssVar(t >= 0 ? '--up' : '--down'), Math.abs(t) ** 0.75);
}
export function sequentialColor(v, min, max) {
  if (!isNum(v) || !(max > min)) return cssVar('--div-mid');
  const t = Math.max(0, Math.min(1, (v - min) / (max - min)));
  return mixHex(cssVar('--seq-lo'), cssVar('--seq-hi'), t);
}

const nfCache = new Map(), zfCache = new Map();
const nf = (d) => { if (!nfCache.has(d)) nfCache.set(d, new Intl.NumberFormat('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d })); return nfCache.get(d); };
const p2 = (x) => String(x).padStart(2, '0');
const NO_MINOR = ['KRW', 'IDR', 'VND', 'CLP'];                         // 잔돈 단위를 쓰지 않는 통화
const tiny = (a) => Math.min(12, 3 - Math.floor(Math.log10(a)));      // 아주 작은 값은 뜻있는 숫자가 네 자리 남게(0.0000034 → 0.000003400)
const nz = (v, d) => (Math.abs(v) < 0.5 / 10 ** d ? 0 : v);   // 반올림하면 0 이 되는 음수를 '-0.00' 으로 찍지 않게
export const fmt = {
  num: (v, d = 2) => (isNum(v) ? nf(d).format(nz(v, d)) : '-'),
  int: (v) => (isNum(v) ? nf(0).format(nz(v, 0)) : '-'),
  pct: (v, d = 2) => (isNum(v) ? `${nf(d).format(nz(v * 100, d))}%` : '-'),
  spct: (v, d = 2) => { if (!isNum(v)) return '-'; const x = nz(v * 100, d); return `${x > 0 ? '+' : ''}${nf(d).format(x)}%`; },
  x: (v, d = 1) => (isNum(v) ? `${nf(d).format(v)}배` : '-'),
  // 값의 소수 자릿수. unit 은 통화 코드이거나 값의 단위(api.js 의 priceUnit: 지수 pt, 금리 %, 환율 'KRW/USD')
  priceDigits: (v, unit = '') => {
    const a = Math.abs(v), u = String(unit || '');
    if (!(a > 0)) return NO_MINOR.includes(u) || u === 'JPY' ? 0 : 2;
    if (NO_MINOR.includes(u) && a >= 100) return 0;
    if (u === 'JPY' && a >= 100) return a >= 3000 ? 0 : 1;          // 도쿄 거래소의 호가 단위: 3,000엔까지 0.1엔·0.5엔이 있다
    if (u === '%') return 3;
    if (u.includes('/')) return a >= 20 ? 2 : a >= 0.01 ? 4 : tiny(a);
    if (u === 'BTC' || u === 'ETH') return a >= 1 ? 4 : Math.max(6, tiny(a));   // ETH-BTC 0.030036: 넷째 자리까지만 적으면 0.3%가 뭉개진다
    return a >= 1 ? 2 : a >= 0.01 ? 4 : tiny(a);
  },
  price: (v, ccy) => (isNum(v) ? nf(fmt.priceDigits(v, ccy)).format(v) : '-'),
  // 큰 수: 조·억·만 단위. 반올림해서 다음 단위가 되는 값은 다음 단위로 적는다(9,999.96만 → 1.0억)
  compact: (v, d = 1) => {
    if (!isNum(v)) return '-';
    const a = Math.abs(v), over = (x) => Math.round(x * 10 ** d) / 10 ** d >= 1e4;
    return a >= 1e12 || over(a / 1e8) ? `${nf(d + 1).format(v / 1e12)}조` : a >= 1e8 || over(a / 1e4) ? `${nf(d).format(v / 1e8)}억` : a >= 1e4 ? `${nf(d).format(v / 1e4)}만` : nf(a >= 100 ? 0 : 2).format(nz(v, a >= 100 ? 0 : 2));
  },
  date: (ts, off = 0) => { const d = new Date((ts + off) * 1000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; },
  time: (ts, off = 0) => { const d = new Date((ts + off) * 1000); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; },
  dt: (ts, off = 0) => `${fmt.date(ts, off).slice(5)} ${fmt.time(ts, off)}`,
  // 봉 간격에 맞춘 시각 표시
  bar: (ts, off = 0, intraday = false) => (intraday ? `${fmt.date(ts, off)} ${fmt.time(ts, off)}` : fmt.date(ts, off)),
  ago: (ts) => { const s = Date.now() / 1000 - ts, m = Math.round(s / 60), hh = Math.round(s / 3600); return s < 90 ? '방금' : m < 60 ? `${m}분 전` : hh < 24 ? `${hh}시간 전` : `${Math.round(s / 86400)}일 전`; },
  // 세계시(초)를 그 시간대의 날짜·시각으로. 나중에 서머타임이 바뀌어도 그때의 현지 시각이 그대로 나온다(기록을 보여 줄 때 쓴다). 시간대를 모르면 이 컴퓨터의 시각
  at: (ts, tz = '', withTime = true) => {
    if (!isNum(ts)) return '-';
    const k = tz || 'local'; if (!zfCache.has(k)) { const o = { hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }; let f; try { f = new Intl.DateTimeFormat('en-US', tz ? { ...o, timeZone: tz } : o); } catch (e) { f = new Intl.DateTimeFormat('en-US', o); } zfCache.set(k, f); }
    const p = {}; for (const x of zfCache.get(k).formatToParts(new Date(ts * 1000))) p[x.type] = x.value;
    return `${p.year}-${p.month}-${p.day}${withTime ? ` ${p.hour}:${p.minute}` : ''}`;
  },
};

// 낱말 뒤에 받침에 맞는 조사를 붙인다: josa('애플', '을/를') → '애플을', josa('삼성전자', '으로/로') → '삼성전자로'. 끝에 괄호가 붙으면 그 앞의 낱말로 가린다: josa('비트코인 (BTC-USD)', '과/와') → '비트코인 (BTC-USD)과'.
// 영문과 숫자는 한국어로 읽는 소리로 가린다(L 엘, M 엠, N 엔, R 알 은 받침이 있고 0·1·3·6·7·8 도 있다).
export function josa(word, pair) {
  const w = String(word == null ? '' : word), [a, b] = pair.split('/'), ch = ((w.trim().replace(/\s*\([^()]*\)$/, '') || w).replace(/[\s)\]'"”’.,]+$/, '').slice(-1) || '').toUpperCase(), c = ch.charCodeAt(0); let jong = 0;
  if (c >= 0xac00 && c <= 0xd7a3) jong = (c - 0xac00) % 28; else if ('LR1780'.includes(ch) && ch) jong = ch === '0' ? 21 : 8; else if ('MN36'.includes(ch) && ch) jong = 1;
  return w + (a === '으로' ? (jong && jong !== 8 ? a : b) : jong ? a : b);   // '로'는 받침이 없거나 ㄹ 받침일 때
}
// 용어 풀이(lib/glossary.js)에 있는 이름표면 그 풀이를 준다
export const termOf = (label) => (typeof label === 'string' && Object.prototype.hasOwnProperty.call(TERMS, label.trim()) ? TERMS[label.trim()] : null);

// 등락 표시: 색은 세모에만 입히고 숫자는 글자색 그대로 둔다
export function chg(v, d = 2, text = null) {
  const x = isNum(v) ? (text == null ? nz(v * 100, d) : v) : 0, dir = !x ? 'flat' : x > 0 ? 'up' : 'down';   // 0.00% 로 적히는 움직임에는 세모를 붙이지 않는다
  return h('span', { class: `chg ${dir}` }, h('i', { class: 'tri', 'aria-hidden': 'true' }, dir === 'up' ? '▲' : dir === 'down' ? '▼' : '–'), text == null ? fmt.spct(v, d) : text);
}
export const tag = (text, dir = 0, title = '') => h('span', { class: `tag ${dir > 0 ? 'bull' : dir < 0 ? 'bear' : 'neutral'}`, title }, h('i', { class: 'dot', 'aria-hidden': 'true' }), text);
export const chip = (c, label) => h('span', { class: 'chip' }, h('i', { class: 'sw', style: { background: color(c) } }), label);

export function card(title, ...body) {
  const head = typeof title === 'string' ? h('h3', null, title) : title;
  return h('section', { class: 'card' }, head ? h('header', { class: 'card-h' }, head) : null, h('div', { class: 'card-b' }, body));
}
export const note = (...kids) => h('p', { class: 'note' }, kids);
export const warn = (...kids) => h('p', { class: 'note warn' }, h('b', null, '주의 '), kids);
// 일부만 받은 답을 쓰는 화면이 붙이는 글. j 는 서버의 답(errors·partial·stale), names 는 { 열쇠: 우리말 이름 }. 알릴 것이 없으면 null.
export function partialNote(j, names = {}) {
  if (!j) return null;
  const e = j.errors, miss = Array.isArray(e) ? e.map((x) => (typeof x === 'string' ? names[x] || x : names[x && x.part] || (x && x.message) || '')) : e && typeof e === 'object' ? Object.keys(e).map((k) => names[k] || k) : [], list = [...new Set(miss.filter(Boolean))];
  if (!list.length && !j.partial && !j.stale) return null;
  return warn(list.length ? `받지 못한 것이 있어 일부가 비어 있습니다: ${list.slice(0, 8).join(', ')}${list.length > 8 ? ` 밖 ${list.length - 8}개` : ''}. ` : j.partial ? '받지 못한 것이 있어 일부가 비어 있습니다. ' : '', j.stale ? '출처가 답하지 않아 전에 받아 둔 값을 보여 줍니다. ' : '', '잠시 뒤 다시 열면 다시 받습니다.');
}
export const loading = (text = '불러오는 중…') => h('div', { class: 'loading' }, text);
export const errorBox = (err, retry) => /웹 체험판에 넣지 않았습니다/.test(String((err && err.message) || err)) ? note(String((err && err.message) || err)) : h('div', { class: 'error' }, h('b', null, '불러오지 못했습니다. '), String((err && err.message) || err), retry ? h('button', { class: 'btn sm', onclick: retry }, '다시 시도') : null);

// 비동기 내용을 넣는다. 처음엔 "불러오는 중", 다시 불러올 때는 이전 내용을 흐리게만 한다.
export async function fill(el, producer) {
  const token = (el._fillToken = (el._fillToken || 0) + 1);
  if (!el.firstChild) el.append(loading()); else el.classList.add('stale');
  try { const out = await producer(); if (el._fillToken !== token) return; el.classList.remove('stale'); mount(el, out); }
  catch (e) { if (el._fillToken !== token) return; el.classList.remove('stale'); mount(el, errorBox(e, () => fill(el, producer))); console.error(e); }
}

// 정렬되는 표. columns: [{key,label,align:'r',render(row,i),value(row),title,width}]
export function table({ columns, rows, onRow = null, sort = null, maxHeight = null, empty = '자료 없음', rowClass = null, caption = null }) {
  let state = sort ? { ...sort } : null;
  const wrap = h('div', { class: 'tbl-wrap', style: maxHeight ? { maxHeight: `${maxHeight}px` } : null }), tb = h('table', { class: 'tbl' });
  const draw = () => {
    let data = rows;
    if (state) { const col = columns.find((c) => c.key === state.key), get = col && (col.value || ((r) => r[col.key])); if (get) data = [...rows].sort((a, b) => { const x = get(a), y = get(b); const nx = x == null || Number.isNaN(x), ny = y == null || Number.isNaN(y); if (nx || ny) return nx - ny; return (x > y ? 1 : x < y ? -1 : 0) * state.dir; }); }
    const had = tb.contains(document.activeElement) && document.activeElement.classList.contains('th-btn') ? document.activeElement.dataset.key : null;
    mount(tb, caption ? h('caption', null, caption) : null,
      h('thead', null, h('tr', null, columns.map((c) => {
        const can = !!(c.value || c.sortable), on = !!(state && state.key === c.key), text = [c.label, on ? (state.dir > 0 ? ' ↑' : ' ↓') : ''];
        const flip = () => { state = state && state.key === c.key ? { key: c.key, dir: -state.dir } : { key: c.key, dir: -1 }; draw(); };
        return h('th', { class: `${c.align === 'r' ? 'r' : c.align === 'c' ? 'c' : ''}${can ? ' sortable' : ''}`, scope: 'col', title: c.title || termOf(c.label), style: c.width ? { width: c.width } : null, 'aria-sort': can ? (on ? (state.dir > 0 ? 'ascending' : 'descending') : 'none') : null },
          can ? h('button', { type: 'button', class: 'th-btn', dataset: { key: c.key }, onclick: flip }, text) : text);
      }))),
      h('tbody', null, data.length ? data.map((r, i) => h('tr', { class: `${onRow ? 'click ' : ''}${rowClass ? rowClass(r) || '' : ''}`, onclick: onRow ? () => onRow(r) : null, tabindex: onRow ? 0 : null, onkeydown: onRow ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRow(r); } } : null },
        columns.map((c) => h('td', { class: c.align === 'r' ? 'r' : c.align === 'c' ? 'c' : '' }, c.render ? c.render(r, i) : r[c.key])))) : h('tr', null, h('td', { colspan: columns.length, class: 'empty' }, empty))));
    if (had != null) { const b = [...tb.querySelectorAll('.th-btn')].find((x) => x.dataset.key === had); if (b) b.focus(); }
  };
  draw(); wrap.append(tb); wrap.update = (newRows) => { rows = newRows; draw(); };
  return wrap;
}

// 이름표와 값을 두 칸으로 늘어놓는 목록
export const kv = (pairs) => h('dl', { class: 'kv' }, pairs.filter(Boolean).map(([k, v, t]) => [h('dt', { title: t || termOf(k) }, k), h('dd', null, v)]));
export const stat = (label, value, sub = null, title = null) => h('div', { class: 'stat' }, h('div', { class: 'stat-l', title: title || termOf(label) }, label), h('div', { class: 'stat-v' }, value), sub ? h('div', { class: 'stat-s' }, sub) : null);

export function select(options, value, onChange, attrs = {}) {
  const el = h('select', { class: 'inp', ...attrs, onchange: (e) => onChange(e.target.value) }, options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, selected: String(v) === String(value) }, l); }));
  return el;
}
export function field(label, input, hint = null) { return h('label', { class: 'field' }, h('span', { class: 'field-l' }, label), input, hint ? h('span', { class: 'field-h' }, hint) : null); }
export function numInput(value, onChange, { min = null, max = null, step = 'any', width = 84 } = {}) {
  return h('input', { class: 'inp num', type: 'number', value, min, max, step, style: { width: `${width}px` }, onchange: (e) => { const v = parseFloat(e.target.value); if (isNum(v)) onChange(v); } });
}
export const button = (label, onClick, cls = '') => h('button', { class: `btn ${cls}`, type: 'button', onclick: onClick }, label);
// 여러 개 중 하나 고르기(누름단추 묶음). 고를 때 단추를 새로 만들지 않아 자판 초점이 그대로 남는다. label 은 화면 읽기 프로그램에 들려줄 묶음 이름
export function segmented(options, value, onChange, label = null) {
  const list = options.map((o) => (Array.isArray(o) ? o : [o, o]));
  const btns = list.map(([v, l]) => h('button', { type: 'button', onclick: () => { draw(v); onChange(v); } }, l)), el = h('div', { class: 'seg', role: 'group', 'aria-label': label }, btns);
  function draw(cur) { list.forEach(([v], i) => { const on = String(v) === String(cur); btns[i].className = on ? 'on' : ''; btns[i].setAttribute('aria-pressed', String(on)); }); }
  draw(value); el.set = draw; return el;
}
export function checkbox(label, checked, onChange) { return h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }), label); }

// 이 브라우저에 남기기. set 은 남겼으면 true, 못 남겼으면 false 를 주고(저장 공간이 가득 찼거나 막혀 있을 때) 그 사실을 한 번 알린다.
let storeWarned = false;
export const store = {
  get(key, def) { try { const v = localStorage.getItem(`sd:${key}`); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(key, val) {
    try { localStorage.setItem(`sd:${key}`, JSON.stringify(val)); return true; } catch (e) {
      console.error('저장하지 못했습니다', key, e);
      if (!storeWarned) { storeWarned = true; toast("이 브라우저에 저장하지 못했습니다(저장 공간이 가득 찼거나 막혀 있음). 지금 바꾼 내용은 창을 닫으면 사라집니다. 안내 보기의 '내 자료'에서 파일로 내려받아 둘 수 있습니다.", { sticky: true }); }
      return false;
    }
  },
  remove(key) { try { localStorage.removeItem(`sd:${key}`); return true; } catch (e) { return false; } },
  // 이 대시보드가 남긴 열쇠 이름(앞의 sd: 는 뺀다)
  keys() { const a = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('sd:')) a.push(k.slice(3)); } } catch (e) { /* 막혀 있으면 빈 목록 */ } return a.sort(); },
};

export function download(filename, text, mime = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type: mime })), a = h('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('복사했습니다'); }
  catch (e) { const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, text); document.body.append(ta); ta.select(); try { document.execCommand('copy'); toast('복사했습니다'); } catch (e2) { toast('복사하지 못했습니다. 직접 선택해 복사해 주세요'); } ta.remove(); }
}
// 잠깐 뜨는 알림. 글이 길면 그만큼 오래 둔다. 화면이 가려져 있으면 다시 보일 때부터 시간을 센다.
//  sticky: 닫을 때까지 둔다. action: { label, onClick } 단추를 하나 붙인다. 닫는 함수를 돌려준다.
export function toast(text, { sticky = false, ms = null, action = null } = {}) {
  let box = $('#toasts'); if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const close = () => t.remove(), full = String(text);
  const t = h('div', { class: `toast${sticky ? ' sticky' : ''}`, role: sticky ? 'alert' : null }, h('span', null, full),
    action ? h('button', { type: 'button', class: 'btn xs', onclick: () => { close(); action.onClick(); } }, action.label) : null,
    sticky ? h('button', { type: 'button', class: 'toast-x', 'aria-label': '알림 닫기', onclick: close }, '×') : null);
  box.append(t); while (box.children.length > 6) ([...box.children].find((x) => x !== t && !x.classList.contains('sticky')) || box.firstChild).remove();   // 닫지 않은 알림은 보통 글에 밀려나지 않는다
  if (!sticky) {
    const wait = ms || Math.min(12000, Math.max(2600, full.length * 90)), run = () => setTimeout(close, wait);
    if (document.visibilityState === 'hidden') { const on = () => { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', on); run(); } }; document.addEventListener('visibilitychange', on); } else run();
  }
  return close;
}
export function debounce(fn, ms = 250) { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; }
// 테마나 오르내림 색이 바뀌면 다시 그리도록 알림을 받는다. 돌려주는 함수는 해제용.
export function onTheme(fn) { window.addEventListener('sd:theme', fn); return () => window.removeEventListener('sd:theme', fn); }
// 글자 칸이 = @ 로 시작하거나, + - 로 시작하는데 숫자 모양이 아니면 앞에 ' 를 붙인다(표 계산 프로그램이 수식으로 읽지 않게).
const CSV_NUMLIKE = /^[+-]?[\d.,]+(?:e[+-]?\d+)?\s*(?:%p?|x|배)?$/i;
export const csvCell = (x) => {
  let s = x == null ? '' : String(x);
  if (typeof x === 'string' && (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !CSV_NUMLIKE.test(s)))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\n');
