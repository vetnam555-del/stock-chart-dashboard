// 내 자료의 백업과 되살리기. 이 브라우저에 남긴 것(localStorage 의 'sd:*')을 파일 하나로 묶고, 파일을 검사해 무엇이 어떻게 바뀌는지 셈한다.
// 화면은 views/guide.js 의 '내 자료' 칸이다. 여기 함수들은 화면 없이 검사할 수 있게 저장소를 직접 만지지 않는다(applyAll 만 받은 저장소에 쓴다).
// 원칙: 모양이 맞지 않는 것은 쓰지 않되 몇 개인지 알린다. 쓰다가 실패하면 처음 상태로 되돌린다.
import { cleanEntry, saveDraft } from './journal.js';

export const APP = 'stock-dashboard', VERSION = 1, MAX_BYTES = 4 * 1024 * 1024;
// 파일에 넣지 않는 열쇠: 브라우저 알림은 그 브라우저의 허락이 따로 있어야 하고, 'backup' 은 이 브라우저에서 언제 내려받았는지의 기록이다
// '…Seen' 은 이 브라우저에서 새 알림·새 체결을 어디까지 보았는지다(없으면 앱이 지금까지의 것을 본 것으로 친다)
const LEFT_OUT = ['notify', 'backup', 'alertsSeen', 'paperSeen'];
const KEY_OK = /^[a-z][\w:.^=-]{0,59}$/i, SYM = /^[\^A-Z0-9._=-]{1,24}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), str = (x) => typeof x === 'string' && x !== '', num = (x) => typeof x === 'number' && Number.isFinite(x);
const each = (o, ok) => isObj(o) && Object.entries(o).every(([k, v]) => ok(k, v)), values = (o) => (isObj(o) ? Object.values(o) : []);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- 열쇠마다의 모양
// count: 화면에 보여 줄 개수. clean: 하나하나 검사해 { value, bad: 버린 개수 } 를 준다(value 가 undefined 면 통째로 못 쓴다). merge(지금, 파일) → { value, added, kept }
// 합칠 수 있는 것은 번호(id)나 기호, 날짜로 짝을 지을 수 있는 목록뿐이다. 나머지는 합칠 때 지금 것을 두고, 지금 없는 것만 넣는다.
const only = (ok) => (v) => ({ value: ok(v) ? v : undefined, bad: ok(v) ? 0 : 1 });
const listOf = (clean) => (v) => { if (!Array.isArray(v)) return { value: undefined, bad: 1 }; const value = v.map(clean).filter(Boolean); return { value, bad: v.length - value.length }; };
const len = (v) => (Array.isArray(v) ? v.length : 0);
// 두 목록을 idOf 로 짝지어 합친다. better(파일, 지금)이 참이면 파일 것으로 바꾸고, 아니면 지금 것을 둔다. max 를 넘는 것은 넣지 않고 센다
function mergeList(cur, file, idOf, better = () => false, max = Infinity, alike = same) {
  const out = Array.isArray(cur) ? [...cur] : [], at = new Map(out.map((x, i) => [idOf(x), i]).filter((x) => x[0] != null)); let added = 0, swapped = 0, kept = 0, over = 0;
  for (const x of file) {
    const i = at.get(idOf(x));
    if (i == null) { if (out.length >= max) { over++; continue; } at.set(idOf(x), out.length); out.push(x); added++; }
    else if (!alike(out[i], x)) { if (better(x, out[i])) { out[i] = x; swapped++; } else kept++; }
  }
  return { value: out, added, swapped, kept, over };
}
const mergeMap = (cur, file) => { const out = isObj(cur) ? { ...cur } : {}; let added = 0, kept = 0; for (const [k, v] of Object.entries(file)) { if (!(k in out)) { out[k] = v; added++; } else if (!same(out[k], v)) kept++; } return { value: out, added, swapped: 0, kept, over: 0 }; };

const idOf = (x) => (isObj(x) && x.id != null ? String(x.id) : null), checkedAt = (x) => (num(x.checkedAt) ? x.checkedAt : 0);
const recordHead = (r) => isObj(r) && str(r.id) && SYM.test(r.symbol || '') && str(r.interval);
const okAlert = (a) => (recordHead(a) && str(a.expr) && Array.isArray(a.log) && a.log.every((x) => isObj(x) && num(x.t)) ? a : null);
const okRun = (r) => (recordHead(r) && isObj(r.cfg) && num(r.startT) && Array.isArray(r.events) && r.events.every((e) => isObj(e) && /^(in|out):/.test(e.key || '') && num(e.t) && num(e.price)) ? r : null);
const okBroken = (x) => (isObj(x) && typeof x.text === 'string' ? x : null);
const okWatch = (w) => (isObj(w) && SYM.test(w.symbol || '') ? { symbol: w.symbol, name: str(w.name) ? w.name.slice(0, 80) : w.symbol } : null);
const okDrawing = (d) => (isObj(d) && str(d.type) && isObj(d.a) && values(d.a).every((x) => x == null || num(x) || typeof x === 'string') && (d.b == null || isObj(d.b)) ? d : null);
const isLedger = (v) => isObj(v) && Array.isArray(v.fills) && v.fills.every((f) => isObj(f) && str(f.ex) && str(f.pair) && ['buy', 'sell'].includes(f.side) && num(f.qty) && num(f.avg) && num(f.t));
// 일지의 항목에는 고친 시각이 없다. 같은 항목이 서로 다르면 더 나아간 것(계획 → 보유 → 닫음)을 쓰고, 단계가 같으면 지금 것을 둔다.
// 번호가 없던 옛 항목은 읽을 때마다 새 번호가 붙으므로, 어느 한쪽에 번호가 없었으면 내용이 같은지로 짝을 짓는다(같은 파일을 두 번 불러와도 두 벌이 되지 않게).
// 양쪽 다 번호가 있으면 내용이 똑같아도 다른 항목이다(같은 날 같은 값에 두 번 산 것). 하나는 하나하고만 짝짓는다.
const STAGE = { plan: 0, open: 1, closed: 2 }, content = (e) => { const c = cleanEntry(e); return c && JSON.stringify({ ...c, id: '' }); };
const bare = new WeakSet();   // 파일에 번호 없이 적혀 있던 항목
const readEntry = (e) => { const c = cleanEntry(e); if (c && !e.id) bare.add(c); return c; };
function mergeJournal(cur, file) {
  const list = Array.isArray(cur) ? cur : [], ids = new Set(list.map(idOf)), fileIds = new Set(file.map(idOf)), pool = new Map();
  for (const x of list) if (!fileIds.has(idOf(x))) { const c = content(x); if (!pool.has(c)) pool.set(c, []); pool.get(c).push(x); }
  const known = (e) => { const p = pool.get(content(e)) || [], i = p.findIndex((x) => bare.has(e) || !x.id); if (i >= 0) p.splice(i, 1); return i >= 0; };
  return mergeList(list, file.filter((e) => ids.has(idOf(e)) || !known(e)), idOf, (a, b) => STAGE[a.status] > STAGE[b.status], Infinity, (a, b) => content(a) === content(b));
}
const brokenKind = (key, label) => ({ id: key, label, unit: '건', match: (k) => k === key, clean: listOf(okBroken), count: len, merge: (c, f) => mergeList(c, f, (x) => (isObj(x) ? x.text : null)) });

// own: 직접 남긴 기록(오래 백업하지 않으면 알려 줄 것). 나머지는 화면 설정이다
export const KINDS = [
  { id: 'watch', label: '관심 종목', unit: '개', own: true, match: (k) => k === 'watch', clean: listOf(okWatch), count: len, merge: (c, f) => mergeList(c, f, (w) => (isObj(w) ? w.symbol : null)) },
  { id: 'journal', label: '매매 일지', unit: '건', own: true, match: (k) => k === 'journal', clean: listOf(readEntry), count: len, merge: mergeJournal },
  { id: 'checks', label: '점검표', unit: '일', own: true, match: (k) => k === 'checks', count: (v) => values(v).filter((d) => values(d).some(Boolean)).length,
    clean: (v) => { if (!isObj(v)) return { value: undefined, bad: 1 }; const all = Object.entries(v), ok = all.filter(([d, x]) => DAY.test(d) && isObj(x)); return { value: Object.fromEntries(ok), bad: all.length - ok.length }; }, merge: mergeMap },
  { id: 'alerts', label: '조건 알림', unit: '개', own: true, match: (k) => k === 'alerts', clean: listOf(okAlert), count: len, merge: (c, f) => mergeList(c, f, idOf, (a, b) => checkedAt(a) > checkedAt(b), 20) },
  { id: 'paper', label: '전략 모의 운용', unit: '개', own: true, match: (k) => k === 'paper', clean: listOf(okRun), count: len,
    merge: (c, f) => mergeList(c, f, idOf, (a, b) => a.events.length > len(b.events) || (a.events.length === len(b.events) && checkedAt(a) > checkedAt(b)), 12) },
  // 장부는 체결이 한 줄만 빠져도 잔고가 달라진다. 통째로 받거나 받지 않고, 두 장부를 섞지 않는다. carry: 오래된 체결을 종목마다 접어 둔 합계(n 건)
  { id: 'ob:paper', label: '모의 장부(호가)', unit: '건', own: true, match: (k) => k === 'ob:paper', clean: only(isLedger), count: (v) => (isObj(v) ? len(v.fills) + values(v.carry).reduce((a, c) => a + (isObj(c) && num(c.n) ? c.n : 0), 0) : 0) },
  { id: 'draw', label: '차트에 그린 선', unit: '개', own: true, match: (k) => /^draw:/.test(k), clean: listOf(okDrawing), count: len },
  { id: 'dcf', label: '가치평가 가정과 비교군', unit: '건', own: true, match: (k) => /^(dcf|peers):/.test(k), count: (v) => (v && Object.keys(v).length ? 1 : 0),
    clean: only((v) => v === null || (Array.isArray(v) ? v.length <= 50 && v.every((s) => SYM.test(s || '')) : each(v, (k, x) => x == null || num(x) || typeof x === 'string' || typeof x === 'boolean'))) },
  brokenKind('paper:broken', '읽지 못해 따로 둔 모의 운용'), brokenKind('alerts:broken', '읽지 못해 따로 둔 조건 알림'),
  { id: 'names', label: '종목 이름', unit: '개', match: (k) => k === 'names', count: (v) => values(v).length, merge: mergeMap,
    clean: (v) => { if (!isObj(v)) return { value: undefined, bad: 1 }; const all = Object.entries(v), ok = all.filter(([s, n]) => SYM.test(s) && str(n)); return { value: Object.fromEntries(ok), bad: all.length - ok.length }; } },
  { id: 'settings', label: '화면 설정', unit: '가지', count: (v) => (v == null ? 0 : 1), match: (k) => Object.prototype.hasOwnProperty.call(SETTINGS, k), clean: (v, k) => only(SETTINGS[k])(v) },
];
const OTHER = { id: 'other', label: '이 판이 모르는 항목', unit: '가지', count: (v) => (v == null ? 0 : 1), match: () => true, clean: (v) => ({ value: v, bad: 0 }) };
const amounts = (v) => each(v, (k, x) => num(x));
const SETTINGS = {
  state: (v) => isObj(v) && SYM.test(v.symbol || ''), theme: (v) => v === 'dark' || v === 'light', updown: (v) => v === 'kr' || v === 'us',
  chart: (v) => isObj(v) && isObj(v.marks) && Array.isArray(v.active) && v.active.every((a) => isObj(a) && str(a.id)),
  bt: (v) => isObj(v) && (v.params == null || isObj(v.params)) && (v.ranges == null || isObj(v.ranges)), pf: (v) => isObj(v) && (v.my == null || isObj(v.my)),
  perf: isObj, sig: isObj, ml: isObj, opt: isObj, scanner: isObj, screener: isObj, heatmap: isObj, 'ob:state': isObj, 'macro:stats': isObj, 'macro:growth': isObj, 'macro:calendar': isObj, briefs: (v) => isObj(v) && (v.days == null || isObj(v.days)),
  'macro:futures': str, 'val:period': (v) => v === 'annual' || v === 'quarterly', 'export:form': str, 'export:n': num, 'plan:capital': amounts, 'plan:lot': amounts, 'plan:risk': (v) => num(v) && v > 0 && v <= 100,
};
export const kindOf = (key) => KINDS.find((k) => k.match(key)) || OTHER;

// ---------------------------------------------------------------- 묶기
// texts: { 열쇠: 저장된 글 }('sd:' 는 뺀 이름). 읽을 수 없는 글은 버리지 않고 unreadable 에 그대로 담는다
export function parseAll(texts) {
  const data = {}, unreadable = {};
  for (const [k, t] of Object.entries(texts)) { if (LEFT_OUT.includes(k)) continue; try { data[k] = JSON.parse(t); } catch (e) { unreadable[k] = t; } }
  // 아주 예전 판은 모의 장부를 'paper' 에 두었다(호가 보기가 처음 열릴 때 옮긴다). 옮기기 전에 묶더라도 제 이름으로 담는다
  if (isLedger(data.paper)) { if (data['ob:paper'] == null) data['ob:paper'] = { fills: data.paper.fills }; delete data.paper; }
  return { data, unreadable };
}
// 저장소에서 글 그대로 읽는다. keys: 'sd:' 를 뺀 이름들
export const readTexts = (storage, keys) => Object.fromEntries(keys.map((k) => [k, storage.getItem(`sd:${k}`)]).filter((x) => x[1] != null));
export function makeBackup(texts, nowMs) {
  const { data, unreadable } = parseAll(texts);
  return JSON.stringify({ app: APP, version: VERSION, savedAt: new Date(nowMs).toISOString(), data, ...(Object.keys(unreadable).length ? { unreadable } : {}) });
}
// 종류마다의 개수: [{ kind, n }]. 하나도 없는 종류는 뺀다
export function tally(data) {
  const n = new Map(); for (const [k, v] of Object.entries(data)) { const kind = kindOf(k); n.set(kind, (n.get(kind) || 0) + kind.count(v)); }
  return [...KINDS, OTHER].filter((k) => n.get(k) > 0).map((kind) => ({ kind, n: n.get(kind) }));
}

// ---------------------------------------------------------------- 파일 검사
// 돌려주는 값: { error } 또는 { savedAt(밀리초 또는 null), data: 쓸 수 있는 것, bad: [{ label, key, n }], other: [모르는 열쇠], skipped: [일부러 넣지 않는 열쇠], unreadable: 개수 }
export function readBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return { error: '빈 파일입니다' };
  let f; try { f = JSON.parse(text); } catch (e) { return { error: '백업 파일로 읽을 수 없습니다. 내려받다가 잘렸거나 다른 파일일 수 있습니다' }; }
  if (!isObj(f) || f.app !== APP || !isObj(f.data)) return { error: '이 대시보드에서 내려받은 백업 파일이 아닙니다' };
  if (!num(f.version) || f.version > VERSION) return { error: '더 새로운 판의 대시보드가 만든 파일이라 읽을 수 없습니다' };
  const data = {}, bad = [], other = [], skipped = [];
  for (const [key, v] of Object.entries(f.data)) {
    if (LEFT_OUT.includes(key)) { skipped.push(key); continue; }
    if (!KEY_OK.test(key)) { bad.push({ label: OTHER.label, key, n: 1 }); continue; }
    const kind = kindOf(key), r = kind.clean(v, key);
    if (r.bad) bad.push({ label: kind.label, key, n: r.bad });
    if (r.value !== undefined) { data[key] = r.value; if (kind === OTHER) other.push(key); }
  }
  const at = Date.parse(f.savedAt);
  return { savedAt: Number.isFinite(at) ? at : null, data, bad, other, skipped, unreadable: isObj(f.unreadable) ? Object.keys(f.unreadable).length : 0 };
}

// ---------------------------------------------------------------- 무엇이 바뀌는가
// cur: 지금 자료(parseAll 의 data). file: readBackup 의 결과. mode: 'merge' | 'replace'
// 돌려주는 값: { changes: Map(열쇠 → 새 값, null 이면 지움), rows: [{ label, unit, now, file, after, added, swapped, kept, over, changed }] }
export function planRestore(cur, file, mode) {
  const changes = new Map(), by = new Map(), row = (kind) => { if (!by.has(kind)) by.set(kind, { label: kind.label, unit: kind.unit, now: 0, file: 0, after: 0, added: 0, swapped: 0, kept: 0, over: 0, changed: false }); return by.get(kind); };
  const badKeys = new Set(file.bad.map((b) => b.key));
  for (const key of new Set([...Object.keys(cur), ...Object.keys(file.data)])) {
    const kind = kindOf(key), r = row(kind), has = key in cur && cur[key] != null, a = cur[key], b = file.data[key], nNow = has ? kind.count(a) : 0, nFile = b === undefined ? 0 : kind.count(b); let next = a;
    r.now += nNow; r.file += nFile;
    if (mode === 'replace') {
      if (b !== undefined) next = b; else if (!badKeys.has(key)) next = null;   // 파일에 있지만 망가져서 못 쓰는 것은 지우지 않고 지금 것을 둔다
    } else if (b !== undefined) {
      if (!has || (!nNow && nFile)) { next = b; r.added += nFile; }
      else if (kind.merge) { const m = kind.merge(a, b); next = m.value; r.added += m.added; r.swapped += m.swapped; r.kept += m.kept; r.over += m.over; }
      else if (!same(a, b)) r.kept += 1;
    }
    r.after += next == null ? 0 : kind.count(next);
    if (next === null ? key in cur : next !== undefined && !same(next, a)) { changes.set(key, next); r.changed = true; }
  }
  return { changes, rows: [...KINDS, OTHER].filter((k) => by.has(k)).map((k) => by.get(k)).filter((r) => r.now || r.file) };
}

// 불러온 뒤의 기록이 모두 그 파일에 들어 있으면 파일을 만든 때를 준다(이 브라우저의 '마지막으로 내려받은 때'로 쓴다). 파일에 없는 기록이 남으면 null
// 저장된 글과 파일의 글은 빈 칸을 적는 법이나 순서가 다를 수 있어, 같은 검사를 거친 뒤 순서를 가리지 않고 견준다
const flat = (v) => (Array.isArray(v) ? v.map((x) => JSON.stringify(x)).sort().join('\n') : JSON.stringify(v));
export function savedAfter(cur, file, changes) {
  for (const key of new Set([...Object.keys(cur), ...changes.keys()])) {
    const kind = kindOf(key), v = changes.has(key) ? changes.get(key) : cur[key];
    if (kind.own && v != null && kind.count(v) && flat(kind.clean(v, key).value) !== flat(file.data[key])) return null;
  }
  return file.savedAt;
}

// ---------------------------------------------------------------- 쓰기
// 한 번에 모두 쓴다. 하나라도 못 쓰면(저장 공간 부족 등) 처음 상태로 되돌리고 { ok: false, error, lost: [되돌리지 못한 열쇠] } 를 준다.
export function applyAll(storage, changes) {
  const was = new Map();
  try {
    for (const k of changes.keys()) was.set(k, storage.getItem(`sd:${k}`));
    for (const [k, v] of changes) if (v === null) storage.removeItem(`sd:${k}`);   // 지우는 것부터 해서 자리를 만든다
    for (const [k, v] of changes) if (v !== null) storage.setItem(`sd:${k}`, JSON.stringify(v));
    if (changes.size && [...changes.values()].every((v) => v === null)) saveDraft(null);   // 모두 지울 때는 이 탭에 남은 적다 만 일지 항목도 지운다
    return { ok: true, error: null, lost: [] };
  } catch (error) {
    const lost = [];
    for (const k of was.keys()) { try { storage.removeItem(`sd:${k}`); } catch (e) { /* 아래에서 다시 쓴다 */ } }
    for (const [k, t] of was) if (t != null) { try { storage.setItem(`sd:${k}`, t); } catch (e) { lost.push(k); } }
    return { ok: false, error, lost };
  }
}

// ---------------------------------------------------------------- 오래 내려받지 않았을 때의 한 줄
const REMIND_DAYS = 30, MONTH_MS = REMIND_DAYS * 86400000;
// 직접 남긴 기록이 있는가
export const hasOwn = (data) => tally(data).some((x) => x.kind.own);
// 가장 오래된 기록의 시각(밀리초). 백업을 한 번도 하지 않았으면 여기서부터 센다
export function oldestRecord(data) {
  const at = [...(Array.isArray(data.journal) ? data.journal : []).map((e) => Date.parse(`${isObj(e) ? e.date : ''}T00:00:00Z`)), ...['alerts', 'paper'].flatMap((k) => (Array.isArray(data[k]) ? data[k] : []).map((r) => (isObj(r) ? r.createdAt * 1000 : NaN)))].filter(Number.isFinite);
  return at.length ? at.reduce((a, b) => Math.min(a, b)) : null;
}
// meta: 'backup' 열쇠의 값 { savedAt, since }(밀리초). 알릴 것이 없으면 null
export function remindText(meta, data, nowMs) {
  if (!hasOwn(data)) return null;
  const m = isObj(meta) ? meta : {}, last = num(m.savedAt) && m.savedAt <= nowMs ? m.savedAt : null, from = last != null ? last : num(m.since) ? m.since : nowMs;
  if (nowMs - from < MONTH_MS) return null;
  return last != null ? `내 자료를 파일로 내려받은 지 ${Math.floor((nowMs - last) / 86400000)}일 지났습니다` : '내 자료를 아직 파일로 내려받아 두지 않았습니다';
}
