// 조건 알림의 저장과 주기적 확인. 대시보드가 열려 있으면 어느 보기에서든 돈다(app.js 가 켠다).
// 계산은 lib/alerts.js, 표시는 views/alertcard.js. 기록은 이 브라우저에만 둔다(localStorage 'sd:alerts').
// 탭을 여러 개 열어도 같은 알림이 두 번 울리지 않게, 적기 직전에 저장된 목록을 다시 읽어 거기에 반영한다.
import { toast, fmt } from '../ui/dom.js';
import { getBars, mapLimit, isIntraday } from './api.js';
import { newAlert, checkAlert, applyCheck, firedAt, migrateAlert, alertRange, longerRange, validAlert, ALERT_RANGE } from '../lib/alerts.js';
import { watcher } from '../lib/paper.js';
import { volumeNotes } from '../lib/volumenotes.js';
import { recordBox, nameApart, recTime, breath, rangeInUse, SHARE_MS, NOT_SAVED } from './paperloop.js';
import { inbox } from './notify.js';

export const MAX_ALERTS = 20;
const KEY = 'alerts', FAST = 55000, SLOW = 290000;
const box = recordBox(KEY, validAlert, '조건 알림');   // 저장하지 못한 동안에는 최신 기록을 이 창이 들고 있는다(같은 알림을 확인할 때마다 다시 울리지 않게)
// "뒤늦게"로 보지 않는 여유(초): 지금 확인 간격 + 3분(가려진 탭은 브라우저가 시계를 늦춘다)
const lateAllow = () => Math.round(cadence() / 1000) + 180;

let alerts = box.read(), busy = false, lastTick = 0, timer = null;
const subs = new Set(), watching = watcher();
const emit = () => { for (const fn of [...subs]) { try { fn(); } catch (e) { console.error(e); } } };

// 아직 보지 않은 울림. unread() 는 수(메뉴의 표시가 쓴다), markRead() 는 모두 본 것으로 친다. 수가 달라지면 subscribe 한 곳에 알린다
const news = inbox({ key: KEY, view: 'scanner', noun: '조건 알림', title: '조건 알림', times: () => alerts.flatMap((a) => (a.log || []).map((f) => f.at || 0)), changed: emit });
export const unread = news.unread, markRead = news.markRead, isNew = news.isNew, takeWant = news.takeWant, dropNotice = news.drop, visit = news.visit;
// 저장하지 못해 이 창만 들고 있는 기록이 있는가
export const notSaved = () => box.failing();

export const getAlerts = () => alerts;
// 거래량을 보는 조건에 붙일 글(시세를 받을 때마다 다시 셈하므로 저장하지 않는다)
const volume = new Map();
export const volumeOf = (a) => volume.get(a.id) || [];
export const isBusy = () => busy;
export const lastCheck = () => lastTick;
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export const barTime = (a, t) => recTime(a, t, a.mode === 'live' || isIntraday(a.interval));

export const fireTime = (a, f) => barTime(a, firedAt(a, f));

const fireNews = (a, f) => ({ text: `조건 알림: ${a.name} (${a.symbol}) · ${a.expr} · ${fireTime(a, f)} · ${fmt.price(f.price, a.currency)}${f.lateWhy === 'rest' ? ' (15분 안에 또 참이 되어 미뤄 알림)' : ''}. 분석용 알림이며 매매 권유가 아닙니다.`, tag: `sd-alert-${a.id}-${firedAt(a, f)}` });
// 닫아 둔 사이에 지나간 것(away)은 수만 알린다. 열려 있었는데 시세가 늦게 채워졌거나(data) 받지 못해(outage) 늦은 것은 내용까지 알린다
function report(list, push = true) { const now = list.filter(([, f]) => f.lateWhy !== 'away'); news.tell(now.map(([a, f]) => fireNews(a, f)), list.length - now.length, push); }
// 목록을 바꿔 들면서, 다른 탭이 먼저 적어 둔 울림이 있으면 이 탭에도 알림 글을 띄운다(그 탭은 가려져 있을 수 있다). 브라우저 알림은 적은 탭이 이미 띄웠다
function adopt(list) {
  const had = new Map(alerts.map((a) => [a.id, a.log.reduce((m, f) => Math.max(m, f.at || 0), 0)])); alerts = list;
  report(list.flatMap((a) => (had.has(a.id) ? a.log.filter((f) => f.at > had.get(a.id)).map((f) => [a, f]) : [])), false);
}

// force: 방금 받은 것이 있어도 새로 받는다('지금 확인' 단추). 주기적 확인은 켜지 않는다.
export async function tick(force = false) {
  if (busy) return;
  const list = box.read();
  adopt(list); if (!list.length) { emit(); return; }
  busy = true; lastTick = Date.now(); emit();
  const t0 = lastTick / 1000, watch = watching(t0, lateAllow());
  try {
    // 같은 종목·같은 봉은 한 번만 받아 온다. 오래 닫아 두어 짧은 기간으로는 빠지는 봉이 생기면 이번만 길게 받는다
    const groups = new Map(), rangeOf = (a) => alertRange(a.interval, a.mode === 'live' ? 0 : a.seenT, t0);
    for (const a of list) { const k = `${a.symbol}|${a.interval}`, range = rangeOf(a), g = groups.get(k); if (!g) groups.set(k, { symbol: a.symbol, interval: a.interval, range: longerRange(range, rangeInUse(a.symbol, a.interval, t0)) }); else g.range = longerRange(g.range, range); }
    const got = new Map();
    await mapLimit([...groups.entries()], 3, async ([k, g]) => {
      try { got.set(k, { bars: await getBars(g.symbol, g.interval, g.range, { force, ttl: SHARE_MS }), now: Date.now() / 1000 }); }
      catch (e) { got.set(k, { error: `시세를 받지 못했습니다: ${e.message || e}`, now: Date.now() / 1000 }); }
      await breath();
    });
    // 여기부터는 한 번에: 저장된 목록을 다시 읽고 → 반영하고 → 저장. 다른 탭이 먼저 울린 것은 다시 울리지 않는다.
    const cur = box.read(), fresh = [], gaps = []; adopt(cur);
    cur.forEach((old, i) => {
      const g = got.get(`${old.symbol}|${old.interval}`); if (!g) return;
      // 하나가 망가져 있어도 나머지는 계속한다. 사본에 적고, 끝까지 잘 됐을 때만 바꿔 넣는다
      try {
        const a = JSON.parse(JSON.stringify(old)); if (g.bars) { migrateAlert(a, g.bars); volume.set(a.id, volumeNotes(g.bars, a.expr)); }
        const res = g.error ? { ok: false, error: g.error } : checkAlert(a, g.bars, g.now, { gap: lateAllow(), watch }), add = applyCheck(a, res, g.now);
        cur[i] = a; for (const f of add) fresh.push([a, f]); if (res.gap) gaps.push(a);
      } catch (e) { console.error('조건 알림을 확인하지 못했습니다', old.id, e); old.error = `이 알림을 확인하지 못했습니다: ${(e && e.message) || e}`; old.triedAt = Math.round(g.now); }
    });
    alerts = cur; if (!box.write(cur)) box.hold(cur);
    report(fresh);
    if (gaps.length) toast(`대시보드를 오래 닫아 두어, 조건 알림 ${gaps.length}개에 확인하지 못한 기간이 있습니다. 브리핑·스캐너의 조건 알림 칸에 그 기간을 적어 두었습니다.`, { sticky: true });
  } finally { busy = false; emit(); }
}

// 새 알림. 식이 잘못됐거나, 시세를 못 받거나, 저장하지 못하거나, 똑같은 것이 이미 있으면 예외를 던진다.
const adding = new Map();
export function add(spec) {
  const k = keyOf(spec); if (!adding.has(k)) adding.set(k, begin(spec).finally(() => adding.delete(k)));   // 시세를 받는 동안 또 부르면 진행 중인 것의 결과를 같이 준다
  return adding.get(k);
}
const keyOf = (a) => [a.symbol, a.interval, String(a.expr || '').trim(), a.mode === 'live' ? 'live' : 'closed'].join('|');
async function begin({ symbol, name, interval, expr, mode }) {
  if (box.read().some((x) => keyOf(x) === keyOf({ symbol, interval, expr, mode }))) throw new Error('같은 종목·봉·조건·기준의 알림이 이미 걸려 있습니다');
  if (box.read().length >= MAX_ALERTS) throw new Error(`조건 알림은 ${MAX_ALERTS}개까지 둘 수 있습니다. 쓰지 않는 것을 지운 뒤 다시 눌러 주세요`);
  const b = await getBars(symbol, interval, ALERT_RANGE[interval] || '2y', { force: true });
  const a = newAlert({ symbol, name: name || b.name || symbol, interval, expr, mode, currency: b.currency || '', gmtoffset: b.gmtoffset || 0 }, b, Date.now() / 1000);
  const cur = box.read(); if (cur.length >= MAX_ALERTS) throw new Error(`조건 알림은 ${MAX_ALERTS}개까지 둘 수 있습니다`);
  nameApart(a, cur); cur.unshift(a); if (!box.write(cur)) throw new Error(NOT_SAVED);
  volume.set(a.id, volumeNotes(b, a.expr)); alerts = cur; emit();
  return a;
}

export function remove(id) { if (!box.remove(id)) toast(`지우지 못했습니다. ${NOT_SAVED}`); alerts = box.read(); emit(); }

export const cadence = () => (alerts.some((a) => isIntraday(a.interval) || a.mode === 'live') ? FAST : SLOW);

export function startLoop() {
  if (timer) return;
  timer = setInterval(() => { if (alerts.length && !busy && Date.now() - lastTick >= cadence()) tick(); }, 15000);
  window.addEventListener('storage', (e) => { news.onStorage(e); if (e.key === `sd:${KEY}` || e.key === null) { adopt(box.read()); emit(); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; if (unread()) emit(); if (alerts.length && !busy && Date.now() - lastTick >= FAST) tick(); });
  news.hello(); if (alerts.length) setTimeout(() => tick(), 2500);
}
