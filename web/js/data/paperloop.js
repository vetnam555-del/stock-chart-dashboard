// 전략 모의 운용의 저장과 주기적 확인. 대시보드가 열려 있으면 어느 보기에서든 돈다(app.js 가 켠다).
// 계산은 lib/paper.js 가 하고, 표시는 views/paperrun.js 가 한다. 이 파일은 그 사이에서 "언제 확인하고 무엇을 적는가"만 맡는다.
//  - 기록은 이 브라우저에만 둔다(localStorage 'sd:paper'). 실제 주문은 어디에도 보내지 않는다.
//  - 탭을 여러 개 열어도 서로 덮어쓰지 않게, 적기 직전에 저장된 목록을 다시 읽어 거기에 덧붙인다.
//  - 저장된 기록 하나가 망가져 있어도 나머지는 계속 확인한다. 망가진 것은 'sd:paper:broken' 에 원래 글 그대로 옮겨 둔다.
//  - 저장 공간이 차서 적지 못하면 최신 기록을 이 창이 들고 있는다(recordBox). 그래야 같은 체결을 확인할 때마다 다시 알리지 않는다.
//  - 탭을 닫으면 확인도 멈춘다. 닫아 둔 사이에 생긴 봉은 다음에 열 때 한꺼번에 반영된다("뒤늦게").
import { store, toast, fmt, josa } from '../ui/dom.js';
import { getBars, mapLimit, isIntraday, DEFAULT_RANGE, INTERVALS } from './api.js';
import { newRun, evaluate, mergeEvents, slimRun, strategyOf, migrateRun, calcStart, lastsUntil, openEntry, eventPrices, watcher, sortRecords, validRun } from '../lib/paper.js';
import { pushNote, inbox } from './notify.js';

export const MAX_RUNS = 12;
export const KIND = { buy: '매수', sell: '매도', short: '공매도 진입', cover: '공매도 청산(되사기)' };
// 받아 올 기간: 지표가 자리 잡을 만큼 길게, 시작 봉이 오래 창 안에 남게.
// 5분봉은 60일까지 받을 수 있지만 매분 받기에는 커서, 계산을 시작한 봉이 20일 넘게 지났을 때만 길게 받는다
export const paperRange = (iv, fromT = null, now = 0) => (iv === '5m' && fromT != null && now - fromT > 20 * 86400 ? '60d' : { '1m': '7d', '5m': '1mo', '15m': '60d', '30m': '60d', '60m': '2y', '1d': '5y' }[iv] || DEFAULT_RANGE[iv] || '5y');
// 기록의 시각(세계시)을 그 거래소의 현지 시각으로. 아직 옮기지 않은 예전 기록은 그때 적은 시차로 읽는다
export const recTime = (x, t, intraday) => (x.v >= 2 && x.tz ? fmt.at(t, x.tz, intraday) : fmt.bar(t, x.gmtoffset, intraday));
export const barTime = (r, t) => recTime(r, t, isIntraday(r.interval));

// 저장된 목록 읽기. 망가진 항목은 빼고 쓰되, 덮어쓰기 전에 원래 글을 따로 남긴다(sd:<이름>:broken). 조건 알림(alertloop.js)도 쓴다.
// 돌려주는 값: { list, safe }. safe 가 false 면 망가진 글을 남기지 못한 것이라 목록을 덮어쓰면 안 된다.
export function readRecords(key, valid, what) {
  let text = null; try { text = localStorage.getItem(`sd:${key}`); } catch (e) { return { list: [], safe: true }; }
  const { ok, bad } = sortRecords(text, valid); if (!bad.length) return { list: ok, safe: true };
  const old = store.get(`${key}:broken`, []), kept = Array.isArray(old) ? old : [], add = bad.filter((x) => !kept.some((k) => k && k.text === x));
  if (!add.length) return { list: ok, safe: true };
  if (!store.set(`${key}:broken`, [...kept, ...add.map((x) => ({ at: Math.round(Date.now() / 1000), text: x }))])) return { list: ok, safe: false };
  toast(`저장된 ${what} 가운데 ${add.length}건을 읽을 수 없어 따로 옮겨 두었습니다(지우지 않았습니다). 나머지는 그대로 이어집니다.`, { sticky: true });
  return { list: ok, safe: true };
}
// 기록 목록 하나의 읽기와 쓰기. 조건 알림(alertloop.js)도 쓴다.
//  저장하지 못한 동안에는 최신 기록을 이 창이 들고 있다가(hold) 읽을 때 저장된 옛 기록 대신 준다. 다음 쓰기가 성공하면 저절로 풀린다.
//  다른 탭이 그사이에 더 뒤의 것을 적어 두었으면 그쪽을 따른다.
export function recordBox(key, valid, what) {
  const held = new Map(), load = () => readRecords(key, valid, what); let safe = true;
  const read = () => { const x = load(); safe = x.safe; return x.list.map((r) => { const m = held.get(r.id); return m && !(r.checkedAt > m.checkedAt) ? m : r; }); };
  const write = (list) => { const ok = safe && store.set(key, list); if (ok) held.clear(); return ok; };
  return {
    read, write,
    hold(list) { held.clear(); for (const r of list) held.set(r.id, r); },
    // 지우기. 들고 있던 기록까지 함께 적을 자리가 없으면, 저장돼 있던 것에서만 뺀다
    remove(id) { held.delete(id); const keep = (r) => r.id !== id; if (write(read().filter(keep))) return true; const x = load(); return x.safe && store.set(key, x.list.filter(keep)); },
    failing: () => held.size > 0,
  };
}
// 같은 순간에 만든 둘이 같은 이름(id)을 갖지 않게
export const nameApart = (rec, list) => { while (list.some((x) => x.id === rec.id)) rec.id = String(Number(rec.id) + 1); };
// 긴 계산 사이에 화면이 숨 쉴 틈을 준다. 가려진 탭에서는 브라우저가 이 틈을 1초~1분으로 늘리므로 쉬지 않는다
export const breath = () => (document.visibilityState === 'hidden' ? Promise.resolve() : new Promise((r) => setTimeout(r, 0)));

const KEY = 'paper';
const FAST = 55000, SLOW = 290000, QUIET_AFTER = 10;   // 분봉은 1분마다, 새 봉이 10번 내리 없으면(장이 닫힘) 5분마다
const box = recordBox(KEY, validRun, '모의 운용 기록');

let runs = box.read(), busy = false, lastTick = 0, timer = null, quiet = 0;
const evals = new Map(), subs = new Set(), lastBarT = new Map(), watching = watcher();
const emit = () => { for (const fn of [...subs]) { try { fn(); } catch (e) { console.error(e); } } };

// 아직 보지 않은 체결과 멈춤. unread()·markRead() 는 조건 알림(alertloop.js)의 것과 뜻이 같다
const news = inbox({ key: KEY, view: 'backtest', noun: '모의 운용 기록', title: '전략 모의 운용', times: () => runs.flatMap((r) => [...r.events.map((e) => e.seenAt || 0), ...(r.stopped ? [r.stopped.at || 0] : [])]), changed: emit });
export const unread = news.unread, markRead = news.markRead, isNew = news.isNew, takeWant = news.takeWant, dropNotice = news.drop, visit = news.visit;
// 저장하지 못해 이 창만 들고 있는 기록이 있는가
export const notSaved = () => box.failing();

export const getRuns = () => runs;
export const getEval = (id) => evals.get(id) || null;
export const isBusy = () => busy;
export const lastCheck = () => lastTick;
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }

// ---------------------------------------------------------------- 알림(화면 안 알림 글 + 켜 두었으면 브라우저 알림)
// 목록을 바꿔 들면서, 다른 탭이 먼저 적어 둔 체결이 있으면 이 탭에도 알림 글을 띄운다(그 탭은 가려져 있을 수 있다). 브라우저 알림은 적은 탭이 이미 띄웠다
function adopt(list) {
  const had = new Map(runs.map((r) => [r.id, r.events.reduce((m, e) => Math.max(m, e.seenAt || 0), 0)])); runs = list;
  report(list.flatMap((r) => (had.has(r.id) ? r.events.filter((e) => e.seenAt > had.get(r.id)).map((e) => [r, e]) : [])), false);
}
// 닫아 둔 사이에 지나간 것(away)은 수만 알린다. 열려 있었는데 시세가 늦게 채워졌거나(data) 받지 못해(outage) 늦게 적은 것은 내용까지 알린다
function report(list, push = true) { const now = list.filter(([, e]) => e.lateWhy !== 'away'); news.tell(now.map(([r, e]) => fillNews(r, e)), list.length - now.length, push); }
const fillNews = (r, e) => ({ text: `모의 ${KIND[e.kind] || e.kind}: ${r.name} ${fmt.price(eventPrices(r, e).then, r.currency)} (${barTime(r, e.t)}). 모의 기록이며 실제 주문이 아닙니다.`, tag: `sd-paper-${r.id}-${e.key}` });

// 받아 올 수 있는 기간을 넘겨 멈춘 것. 한 번만, 한 글로 알린다
function announceStops(list) {
  if (!list.length) return;
  const one = (r) => { const open = openEntry(r.events); return `${r.name}${open ? `(${barTime(r, open.t)}에 들어간 것을 들고 있는 채로)` : ''}`; };
  const msg = `모의 운용이 멈췄습니다: ${list.slice(0, 3).map(one).join(', ')}${list.length > 3 ? ` 밖 ${list.length - 3}개` : ''}. 이어서 계산할 봉이 시세를 받을 수 있는 기간 밖으로 밀려났습니다. 적어 둔 기록은 그대로 남습니다.`;
  toast(msg, { sticky: true });
  pushNote('전략 모의 운용', msg, `sd-paper-${list[0].id}-stop`);
}

// 같은 종목·같은 봉을 모의 운용이 지금 얼마나 길게 받고 있는가(없으면 null). 조건 알림이 같은 기간으로 물어 한 번 받은 것을 나눠 쓴다
export function rangeInUse(symbol, interval, now) {
  const rs = runs.filter((r) => r.symbol === symbol && r.interval === interval && !r.stopped).map((r) => paperRange(interval, calcStart(r), now));
  return rs.length ? (rs.includes('60d') ? '60d' : rs[0]) : null;
}
// 주기적 확인이 나눠 쓰는 답의 수명(밀리초). 두 확인이 몇 초 사이로 돌므로 같은 주소는 한 번만 받는다
export const SHARE_MS = 20000;

// ---------------------------------------------------------------- 확인
// force: 방금 받은 것이 있어도 새로 받는다('지금 확인' 단추). 주기적 확인은 켜지 않는다.
export async function tick(force = false) {
  if (busy) return;
  const list = box.read();
  adopt(list); if (!list.length) { evals.clear(); emit(); return; }
  busy = true; lastTick = Date.now(); emit();
  const got = new Map(), t0 = lastTick / 1000, watch = watching(t0, lateAllow()), bad = (e, why) => ({ status: 'error', message: `${why}: ${(e && e.message) || e}` }); let moved = false;
  try {
    // 같은 종목·같은 봉은 한 번만 받아 온다. 멈춘 운용은 받지 않는다
    const groups = new Map();
    for (const r of list) {
      if (r.stopped) continue;
      const k = `${r.symbol}|${r.interval}`, range = paperRange(r.interval, calcStart(r), t0), g = groups.get(k);
      if (!g) groups.set(k, { range, runs: [r] }); else { g.runs.push(r); if (range === '60d') g.range = range; }
    }
    await mapLimit([...groups.entries()], 3, async ([k, g]) => {
      const { symbol, interval } = g.runs[0]; let b;
      try { b = await getBars(symbol, interval, g.range, { force, ttl: SHARE_MS }); } catch (e) { for (const r of g.runs) got.set(r.id, { ev: bad(e, '시세를 받지 못했습니다'), bars: null, now: 0 }); return; }
      const now = Date.now() / 1000, tEnd = b.t[b.t.length - 1];
      if (lastBarT.get(k) !== tEnd) { if (lastBarT.has(k)) moved = true; lastBarT.set(k, tEnd); }
      for (const r of g.runs) {
        await breath();
        try { migrateRun(r, b); got.set(r.id, { ev: evaluate(r, b, now), bars: b, now }); } catch (e) { console.error('모의 운용을 계산하지 못했습니다', r.id, e); got.set(r.id, { ev: bad(e, '이 기록을 계산하지 못했습니다'), bars: null, now: 0 }); }
      }
    });
    // 여기부터는 한 번에 한다: 저장된 목록을 다시 읽고 → 새 체결을 덧붙이고 → 저장.
    // 그사이 이 탭이나 다른 탭에서 지운 기록은 되살리지 않고, 다른 탭이 먼저 적은 체결은 다시 알리지 않는다.
    const cur = box.read(), fresh = [], stops = []; adopt(cur);
    cur.forEach((old, i) => {
      const g = got.get(old.id); if (!g) return;
      if (!g.bars) { evals.set(old.id, { ev: g.ev }); return; }
      // 하나가 망가져 있어도 나머지는 계속한다. 사본에 적고, 끝까지 잘 됐을 때만 바꿔 넣는다
      try {
        const r = JSON.parse(JSON.stringify(old)); migrateRun(r, g.bars);
        const add = g.ev.status === 'ok' ? mergeEvents(r, g.ev, g.now, { gap: lateAllow(), watch }) : []; r.checkedAt = Math.round(g.now);
        if (g.ev.status === 'truncated' && g.ev.final && !r.stopped) { r.stopped = { at: r.checkedAt, why: 'window' }; stops.push(r); }
        slimRun(r); cur[i] = r; evals.set(r.id, { ev: g.ev }); for (const e of add) fresh.push([r, e]);
      } catch (e) { console.error('모의 운용 기록에 적지 못했습니다', old.id, e); evals.set(old.id, { ev: bad(e, '이 기록에 적지 못했습니다') }); }
    });
    for (const id of [...evals.keys()]) if (!cur.some((r) => r.id === id)) evals.delete(id);
    runs = cur; if (!box.write(cur)) box.hold(cur);
    quiet = moved || fresh.length ? 0 : quiet + 1;
    report(fresh); announceStops(stops);
  } finally { busy = false; emit(); }
}

// 지금 설정으로 새 모의 운용을 시작한다. 잘못된 설정이거나 저장하지 못하면 예외를 던진다.
//  시세를 받는 동안 한 번 더 부르면(두 번 누름, 보기를 떠났다 돌아와 다시 누름) 새로 만들지 않고 진행 중인 것의 결과를 같이 준다.
const starting = new Map();
export function start(target, conf) {
  const k = `${target.symbol}|${target.interval}|${JSON.stringify(conf.cfg)}`;
  if (!starting.has(k)) starting.set(k, begin(target, conf).finally(() => starting.delete(k)));
  return starting.get(k);
}
async function begin({ symbol, name, interval }, conf) {
  if (box.read().length >= MAX_RUNS) throw new Error(`모의 운용은 ${MAX_RUNS}개까지 둘 수 있습니다. 쓰지 않는 것을 지운 뒤 다시 눌러 주세요`);
  const b = await getBars(symbol, interval, paperRange(interval), { force: true });
  const strat = strategyOf(conf.cfg); if (!strat) throw new Error('전략을 찾지 못했습니다');
  if (!strat.custom) strat.signals(b, { ...strat.defaults, ...(conf.cfg.params || {}) });   // 식이 잘못됐으면 여기서 걸린다
  const r = newRun({ symbol, name, interval, currency: b.currency || '', gmtoffset: b.gmtoffset || 0, cfg: conf.cfg, label: conf.label }, b, Date.now() / 1000);
  const cur = box.read(); if (cur.length >= MAX_RUNS) throw new Error(`모의 운용은 ${MAX_RUNS}개까지 둘 수 있습니다`);
  // 같은 봉에서 시작한 같은 규칙은 결과가 똑같다. 며칠 뒤 새 봉에서 다시 시작하는 것은 막지 않는다
  const twin = cur.find((x) => x.symbol === symbol && x.interval === interval && x.startT === r.startT && JSON.stringify(x.cfg) === JSON.stringify(r.cfg));
  if (twin) { const e = new Error('같은 봉에서 시작한 같은 모의 운용이 이미 있습니다'); e.runId = twin.id; throw e; }
  nameApart(r, cur); cur.unshift(r); if (!box.write(cur)) throw new Error(NOT_SAVED);
  runs = cur; quiet = 0; emit(); tick();
  return r;
}
export const NOT_SAVED = '이 브라우저에 저장하지 못했습니다(저장 공간이 가득 찼거나 막혀 있음)';

// 이 운용이 언제까지 이어질 수 있는지 알려 주는 글(분봉만. 긴 봉은 빈 글)
export function lifeText(r) {
  const until = lastsUntil(r); if (!until || r.stopped) return '';
  return `${INTERVALS.find((x) => x[0] === r.interval)[1]}봉 시세는 최근 ${r.interval === '1m' ? 7 : 60}일치만 받을 수 있습니다. 들고 있는 것이 없는 때마다 이어 계산할 자리를 앞으로 옮겨 계속하지만, ${josa(fmt.at(until, r.tz || '', false), '을/를')} 넘겨서까지 계속 들고 있거나 대시보드를 그보다 오래 닫아 두면 멈춥니다.`;
}

export function remove(id) {
  if (!box.remove(id)) toast(`지우지 못했습니다. ${NOT_SAVED}`);
  runs = box.read(); if (!runs.some((r) => r.id === id)) evals.delete(id); emit();
}

// 확인 간격(밀리초): 분봉 운용이 있으면 1분, 새 봉이 한동안 없거나 일봉 이상뿐이면 5분
export const cadence = () => (runs.some((r) => isIntraday(r.interval) && !r.stopped) && quiet < QUIET_AFTER ? FAST : SLOW);
// "뒤늦게"로 보지 않는 여유(초): 지금 확인 간격 + 3분(가려진 탭은 브라우저가 시계를 늦춘다)
export const LATE_SLACK = 180;
const lateAllow = () => Math.round(cadence() / 1000) + LATE_SLACK;

// 앱이 켤 때 한 번 부른다. 탭이 가려져 있어도 확인한다(브라우저가 가려진 탭의 시계를 늦추면 그만큼 늦어진다).
export function startLoop() {
  if (timer) return;
  timer = setInterval(() => { if (runs.length && !busy && Date.now() - lastTick >= cadence()) tick(); }, 15000);
  // 다른 탭이 기록을 바꾸면 따라간다
  window.addEventListener('storage', (e) => { news.onStorage(e); if (e.key === `sd:${KEY}` || e.key === null) { adopt(box.read()); for (const id of [...evals.keys()]) if (!runs.some((r) => r.id === id)) evals.delete(id); emit(); } });
  // 다시 볼 때 오래됐으면 바로 한 번
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; if (unread()) emit(); if (runs.length && !busy && Date.now() - lastTick >= FAST) tick(); });
  news.hello(); if (runs.length) setTimeout(() => tick(), 1200);
}
