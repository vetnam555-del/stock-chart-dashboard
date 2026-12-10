// 전략 모의 운용(지금부터 앞으로)의 표시. 백테스트 보기 안의 한 칸으로 쓰인다.
// 계산은 lib/paper.js(백테스트 엔진을 그대로 씀), 저장과 주기적 확인은 data/paperloop.js 가 맡는다(어느 보기에서든 돈다).
// 기록은 이 브라우저에만 저장한다(localStorage 'sd:paper'). 실제 주문은 어디에도 보내지 않는다.
import { h, mount, fmt, button, note, warn, table, tag, stat, toast, download, csv, loading, isNum } from '../ui/dom.js';
import { xyPlot } from '../ui/plots.js';
import { INTERVALS } from '../data/api.js';
import { summarizeRun, byTime, openEntry, eventPrices, ratioText, lastsUntil, ledgerEquity, optsOf } from '../lib/paper.js';
import { strategyById, fitsInterval } from '../lib/strategies.js';
import * as loop from '../data/paperloop.js';
import { notifySupported, notifyOn, setNotify, NOTIFY_RESULT_TEXT } from '../data/notify.js';

export { paperRange } from '../data/paperloop.js';
const KIND = loop.KIND;
export const ivName = (iv) => (INTERVALS.find((x) => x[0] === iv) || [iv, iv])[1];

// ---------------------------------------------------------------- 조건 알림 칸(alertcard.js)과 함께 쓰는 것
// 뒤늦게 적은 까닭
export const lateTail = (x) => (!x.late ? '' : x.lateWhy === 'data' ? ' · 뒤늦게(시세 늦음)' : x.lateWhy === 'outage' ? ' · 뒤늦게(시세를 받지 못함)' : x.lateWhy === 'rest' ? ' · 뒤늦게(잇달아 울리지 않게 쉼)' : ' · 뒤늦게');
export const newTag = () => [' ', h('span', { class: 'pp-new' }, '새로')];
export const notSavedWarn = (what) => warn(`저장 공간이 부족하거나 막혀 있어 새 ${what} 이 브라우저에 남기지 못하고 있습니다. 이 창을 닫으면 그사이의 기록은 사라집니다(다시 열면 시세를 받을 수 있는 기간 안에서 다시 계산합니다). 쓰지 않는 모의 운용이나 알림을 지우면 자리가 납니다.`);
// 다시 그려도 보던 자리를 지킨다: 표의 스크롤과 자판 초점. parts 는 따로 그리는 부분들(맨 앞은 늘 있는 단추 줄)이고, 초점은 있던 부분 안에서만 찾는다.
// 그 부분의 줄 수가 달라졌으면 같은 자리로 되돌리지 않고(옆 줄의 지우기 단추로 옮겨 가지 않게) 칸 전체에 둔다(페이지 맨 위로 튀지 않게).
// keep(표): 스크롤을 되돌릴 표인가(다른 것을 골라 내용이 바뀐 표는 맨 위부터)
export function steady(root, parts, draw, keep = () => true) {
  const was = document.activeElement, part = parts.find((p) => p.contains(was)), hot = () => (part ? [...part.querySelectorAll('button, input, select, tr[tabindex]')] : []), wraps = () => [...root.querySelectorAll('.tbl-wrap')];
  const a = hot(), i = a.indexOf(was), tops = wraps().map((x) => [x.scrollTop, x.scrollLeft]);
  draw();
  wraps().forEach((x, k) => { if (tops[k] && keep(x)) [x.scrollTop, x.scrollLeft] = tops[k]; });
  if (i < 0 || was.isConnected) return;
  const b = hot(); if (b[i] && (part === parts[0] || b.length === a.length)) b[i].focus({ preventScroll: true }); else { root.tabIndex = -1; root.focus({ preventScroll: true }); }
}
// 칸이 정말 눈앞에 있는가. 보기를 열기만 해서는 칸이 몇 화면 아래에 있을 수 있어, 표(node)가 화면 안에 들어와 잠시 머물러야 본 것으로 친다
// (위쪽 칸이 채워지기 전에는 잠깐 화면에 걸렸다가 밀려난다). 그때마다 look 을 부른다. on(): 지금 눈앞에 있는가
export function onSight(node, look, dwell = 1500) {
  let on = false, near = false, timer = null;
  const arm = () => { clearTimeout(timer); if (near && !on && document.visibilityState === 'visible') timer = setTimeout(() => { if (document.visibilityState === 'visible') { on = true; look(); } }, dwell); };
  const io = new IntersectionObserver((es) => { near = es[es.length - 1].isIntersecting; if (!near) on = false; arm(); }, { rootMargin: '-60px 0px' });
  io.observe(node); document.addEventListener('visibilitychange', arm);
  return { on: () => on, stop() { clearTimeout(timer); io.disconnect(); document.removeEventListener('visibilitychange', arm); } };
}
// 한 번 누르면 묻고, 4초 안에 한 번 더 눌러야 실행한다(쌓인 기록을 잘못 눌러 잃지 않게)
export function armed(label, ask, run) {
  let at = 0; const b = button(label, (e) => { e.stopPropagation(); if (Date.now() - at < 4000) { run(); return; } at = Date.now(); b.textContent = ask; setTimeout(() => { if (b.isConnected) b.textContent = label; }, 4000); }, 'xs ghost'); return b;
}
// 알림 글의 '보기'로 왔을 때 그 칸까지 화면을 옮긴다. 위쪽 칸이 늦게 채워지며 밀려나므로 잠시 되풀이하고, 사람이 움직이면 그만둔다
export function bringIn(node) {
  const kinds = ['wheel', 'touchstart', 'pointerdown', 'keydown'], end = Date.now() + 2500; let moved = false, placed = false;
  const stop = () => { moved = true; }; for (const k of kinds) window.addEventListener(k, stop, { passive: true });
  const go = () => {
    const el = node.closest('.card') || node;
    if (!moved && node.isConnected) { el.style.scrollMarginTop = '56px'; el.scrollIntoView({ block: 'start' }); if (!placed) { placed = true; el.tabIndex = -1; el.focus({ preventScroll: true }); } }
    if (!moved && Date.now() < end) setTimeout(go, 200); else for (const k of kinds) window.removeEventListener(k, stop);
  };
  setTimeout(go, 0);
}
// 장부와 다시 계산한 결과가 다르면, 시작부터의 수익률은 적어 둔 기록으로 셈한다
const ownEquity = (r, ev) => { const x = r.mismatch ? ledgerEquity(r, ev.lastPrice) : NaN; return isNum(x) ? { eq: x, own: true } : { eq: ev.equity, own: false }; };
const rpct = (v, d = 2) => (isNum(v) && Math.abs(v) >= 10 ? `${v > 0 ? '+' : ''}${fmt.int(v * 100)}%` : fmt.spct(v, d));

const FILLS = 100, FILLS_MORE = 200;   // 체결 표에 처음 보이는 줄 수와 '더 보기'로 늘리는 줄 수(수천 줄을 그리면 화면이 1초 넘게 멈춘다)
// 아직 보지 않았던 기록 가운데 가장 나중에 적은 때(없으면 0)
const newestAt = (r) => [...r.events.map((e) => e.seenAt), r.stopped ? r.stopped.at : 0].reduce((m, t) => (loop.isNew(t) && t > m ? t : m), 0);

// getConfig(): 지금 백테스트 설정을 { cfg, label } 로 돌려준다(설정이 잘못됐으면 예외).
export function paperCard(ctx, getConfig) {
  const S = ctx.state, box = h('div', { class: 'col' }), listEl = h('div', { class: 'col' }), detailEl = h('div', { class: 'col' }), headEl = h('div', { class: 'row' });
  let alive = true, starting = false, openId = loop.getRuns().length ? loop.getRuns()[0].id : null, drawnId = null, shown = FILLS, came = false;   // came: 알림 글의 '보기'로 왔고 아직 본 것으로 치지 않음(화면이 가려져 있었으면 다시 보일 때 친다)
  const when = loop.barTime, evals = { get: loop.getEval };

  async function start() {
    if (starting) return;
    starting = true; draw();
    try {
      const r = await loop.start({ symbol: S.symbol, name: S.name, interval: S.interval }, getConfig());
      openId = r.id; const life = loop.lifeText(r); toast(`모의 운용을 시작했습니다. 새 봉이 생기면 규칙을 적용합니다.${life ? ` ${life}` : ''}`);
    } catch (e) { if (e.runId) openId = e.runId; toast(`시작하지 못했습니다: ${e.message || e}`); } finally { starting = false; draw(); }
  }
  // 브라우저 알림: 사용자가 이 단추를 눌렀을 때만 브라우저에 허락을 묻는다
  async function toggleNotify() { toast(NOTIFY_RESULT_TEXT[await setNotify(!notifyOn())]); draw(); }

  // 상태는 적어 둔 기록(장부)을 따른다. 다시 계산한 결과와 다르면(불일치 경고가 함께 뜸) '기록 기준'이라고 붙인다.
  const ledgerPos = (r) => { const e = r ? openEntry(r.events || []) : null; return e ? (e.kind === 'short' ? -1 : 1) : 0; };
  const stateTag = (ev, r) => { if (r && r.stopped) return tag(ledgerPos(r) ? '멈춤(들고 있는 채로)' : '멈춤(기간 초과)', 0);
    if (ev && ev.status === 'ok' && r) { const lp = ledgerPos(r), sfx = lp !== ev.pos ? '(기록 기준)' : '';
      return lp > 0 ? tag(`보유 중${sfx}`, 1) : lp < 0 ? tag(`공매도 보유 중${sfx}`, -1) : tag(`대기(현금)${sfx}`, 0); }
    return stateTagRaw(ev); };
  const stateTagRaw = (ev) => (!ev ? tag('확인 중', 0) : ev.status === 'ok' ? (ev.pos > 0 ? tag('보유 중', 1) : ev.pos < 0 ? tag('공매도 보유 중', -1) : tag('대기(현금)', 0))
    : ev.status === 'waiting' ? tag(ev.hold ? '시세가 고쳐지기를 기다리는 중' : '새 봉 기다리는 중', 0) : tag('확인 못 함', 0));

  // 마지막 봉(t)에서 정해진 다음 주문, 또는 아직 끝나지 않은 봉의 지금 값으로 본 조건
  function ahead(r, ev, t) {
    // 다시 계산한 결과가 장부와 달라, 적지 않을 체결(들고 있는데 또 진입, 안 들고 있는데 청산)이면 안내하지 않는다
    const lp = ledgerPos(r), enter = ev.pending === 'buy' || ev.pending === 'short', what = enter ? '진입' : '청산';
    if (ev.pending && enter !== (lp === 0)) return note(`마지막으로 끝난 봉에서 ${what} 조건이 참이 됐지만, 적어 둔 기록은 ${lp === 0 ? '들고 있는 것이 없어' : '이미 들고 있어'} 이 체결은 적지 않습니다(적어 둔 기록이 기준).`);
    if (ev.pending) return note(`마지막으로 끝난 봉(${when(r, t)})에서 ${what} 조건이 참이 됐습니다. 다음 봉이 생기면 ${optsOf(r.cfg).execution === 'close' ? '이 봉 종가' : '그 봉 시가'}로 모의 주문(${KIND[ev.pending]})을 적습니다.`);
    return ev.live && ev.live.length ? h('div', { class: 'muted' }, `아직 끝나지 않은 봉의 지금 값 기준: ${ev.live.map((x) => `${x.label} 조건 ${x.on ? '참' : '거짓'}`).join(' · ')} (봉이 끝나야 확정됩니다)`) : null;
  }

  function detail(r) {
    const got = evals.get(r.id), ev = got && got.ev, sm = summarizeRun(r), ccy = r.currency;
    const head = [h('div', { class: 'row' }, h('b', null, `${r.name} (${r.symbol}) · ${ivName(r.interval)}봉`), stateTag(ev, r), h('span', { class: 'muted' }, r.label || ''))];
    if (!ev && !r.stopped) return [...head, loading('시세를 확인하는 중…')];
    const body = [], open = openEntry(r.events), life = loop.lifeText(r), o = r.cfg.opts || {}, s = r.cfg.mode === 'formula' ? null : strategyById(r.cfg.strat), bp = (v) => `${fmt.num((v || 0) / 100, 2)}%`;
    body.push(h('div', { class: 'muted' }, `비용: 수수료 ${bp(o.feeBps)} · 슬리피지 ${bp(o.slipBps)} · 매도 세금 ${bp(o.taxBps)}(시작할 때의 설정)`));
    if (s && !fitsInterval(s, r.interval)) body.push(note(`'${s.name}' 전략은 이제 ${s.where}에서만 시작할 수 있습니다. 전에 시작한 이 모의 운용은 그대로 이어집니다.`));
    if (r.stopped) body.push(warn(`${fmt.at(r.stopped.at, r.tz || '', false)}에 멈췄습니다. 이어서 계산할 봉이 시세를 받을 수 있는 기간 밖으로 밀려났기 때문입니다(1분봉 7일, 5·15·30분봉 60일).${open ? ` ${when(r, open.t)}에 ${fmt.price(eventPrices(r, open).then, ccy)}에 들어간 것은 청산을 확인하지 못한 채로 남아 있습니다.` : ''} 적어 둔 기록은 그대로이고, 더는 시세를 받지 않습니다.`));
    else if (ev.status === 'error') body.push(warn(ev.message));
    else if (ev.status === 'truncated') body.push(note(`${ev.message}. 적어 둔 체결 기록은 그대로 남아 있습니다.`));
    if (ev && ev.status === 'waiting' && ev.hold) body.push(note(`${ev.message}. 그동안에는 체결을 적지 않습니다.`));
    else if (ev && ev.status === 'waiting') body.push(note(`${ev.message}. ${ev.startIdx < 0 ? '시작한 봉은 아직 시세에 없습니다(다음에 들어오는 봉입니다). 그 봉이 끝나며 확정되는 신호부터 쓰고,' : ev.done ? `시작한 봉(${when(r, ev.startT)})은 이미 끝났습니다. 그 봉에서 확정된 신호부터 쓰고,` : `시작한 봉: ${when(r, ev.startT)} · 그 봉이 끝나며 확정되는 신호부터 쓰고,`} 체결은 그다음 봉부터 생깁니다.`), ahead(r, ev, ev.startT));
    if (ev && ev.status === 'ok') {
      const o = ev.open, me = ownEquity(r, ev);
      const nowPx = isNum(ev.nowPrice) ? ev.nowPrice : ev.lastPrice;
      body.push(h('div', { class: 'muted' }, o ? `진입 ${when(r, o.entryT)} · 진입가 ${fmt.price(o.entryPrice, ccy)} · 지금 ${fmt.price(nowPx, ccy)} · 평가 수익률 ${rpct(o.ret)}(${ev.lastDone ? '마지막으로 끝난 봉' : '아직 끝나지 않은 봉'} ${when(r, ev.lastT)} ${ev.lastDone ? '종가' : '지금 값'} 기준, 진입 비용 포함)` : `지금 ${fmt.price(nowPx, ccy)} · 들고 있는 것 없음 · ${ev.lastDone ? '마지막으로 끝난 봉' : '계산에 쓴 마지막 봉(아직 끝나지 않음)'} ${when(r, ev.lastT)}`));
      body.push(ahead(r, ev, ev.lastT));
      body.push(h('div', { class: 'stats' },
        stat('시작부터 수익률', rpct(me.eq - 1), `사서 보유 ${rpct(ev.bench - 1)}${me.own ? ' · 적어 둔 기록으로 셈' : ''}`), stat('끝난 거래', `${sm.closed}회`, sm.closed ? `이긴 거래 ${sm.wins}회 · 승률 ${fmt.pct(sm.winRate, 0)}` : '아직 없음'),
        stat('끝난 거래만 합친 수익률', sm.closed ? rpct(sm.realized) : '-', '수수료·슬리피지 포함'), stat('지나간 봉', `${fmt.int(ev.barsSince)}개`, `시작 ${when(r, ev.fromT ? r.startT : ev.startT)}`)));
      if (life) body.push(note(life));
      const R = ev.curve;
      if (R.equity.length >= 3) body.push(xyPlot({ height: 190, xType: 'time', off: ev.gmtoffset, yFormat: (v) => rpct(v - 1, 1), title: `시작한 뒤의 자산 곡선: 모의 운용과 사서 보유${me.own ? '(지금 시세로 다시 계산한 값)' : ''}`, hlines: [{ y: 1 }],
        series: [{ name: '모의 운용', x: R.t, y: R.equity, color: '--s1' }, { name: '사서 보유', x: R.t, y: R.bench, color: '--s2' }] }));
    }
    if (r.mismatch) body.push(warn(`적어 둔 기록과 지금 시세로 다시 계산한 결과가 다릅니다(적어 둔 체결 가운데 봉이나 값이 다른 것 ${r.mismatch.count || 0}건${r.mismatch.skipped ? `, 다시 계산에만 있어 적지 않은 체결 ${r.mismatch.skipped}건` : ''}). 시세 제공처가 봉을 뒤에 고쳤거나, 하루 안에 익절가와 손절가에 모두 닿은 일봉에서 이렇게 됩니다. 적어 둔 기록은 고치지 않았습니다. 시작부터 수익률은 적어 둔 기록으로 셈했고, 자산 곡선은 다시 계산한 값이라 서로 다를 수 있습니다.`));
    if (r.dups && r.dups.length) body.push(note(`서머타임이 바뀐 뒤에 예전 판이 같은 체결을 두 번 적은 것이 ${r.dups.length}건 있어, 먼저 적은 것만 남기고 셈에서 뺐습니다.`));
    const cuts = (r.splits || []).filter((s) => s.use);
    if (cuts.length) body.push(note(`시작한 뒤에 액면분할이 있었습니다(${cuts.map((s) => `${fmt.at(s.t, r.tz || '', false)} ${ratioText(s.r)}`).join(', ')}). 체결가는 그때의 값이고, 괄호 안은 지금 시세와 견줄 수 있게 고친 값입니다. 수익률은 분할을 반영해 셈했습니다. 수식에 적은 가격은 시작할 때의 값으로 봅니다.`));
    const px = (e) => { const p = eventPrices(r, e), a = fmt.price(p.then, ccy), b = fmt.price(p.now, ccy); return a === b ? a : `${a} (${b})`; };
    const rows = r.events.slice().sort((a, b) => byTime(b, a)), rest = rows.length - shown;
    body.push(table({ maxHeight: 260, empty: '아직 체결이 없습니다. 조건이 참이 되는 봉이 끝나면 여기에 적힙니다.', rows: rest > 0 ? rows.slice(0, shown) : rows,
      columns: [{ key: 't', label: '봉 시각', render: (e) => when(r, e.t) }, { key: 'kind', label: '모의 주문', render: (e) => KIND[e.kind] || e.kind },
        { key: 'price', label: '체결가', align: 'r', render: px }, { key: 'reason', label: '사유', render: (e) => (e.key.startsWith('in:') ? '진입 신호' : e.reason || '') },
        { key: 'ret', label: '거래 수익률', align: 'r', render: (e) => (isNum(e.ret) ? rpct(e.ret) : '') },
        { key: 'seen', label: '적은 때', render: (e) => [`${fmt.ago(e.seenAt)}${lateTail(e)}${e.rekeyed ? ' · 진입 봉 다름' : ''}`, loop.isNew(e.seenAt) ? newTag() : null],
          title: '뒤늦게: 그 체결을 알 수 있게 된 때보다 몇 분 넘게 지나서 적은 것. 화면을 닫아 둔 사이에 생긴 봉을 나중에 한꺼번에 반영한 것입니다. 시세 늦음은 시세 제공처가 봉을 늦게 채워 보낸 경우, 시세를 받지 못함은 대시보드는 열려 있었지만 한동안 시세가 오지 않은 경우입니다. 진입 봉 다름: 다시 계산한 결과는 다른 봉에서 들어간 것으로 나왔지만, 적어 둔 진입을 이 청산으로 닫고 수익률을 적어 둔 진입가로 셈한 것입니다.' }] }));
    if (rest > 0) body.push(h('div', { class: 'row' }, h('span', { class: 'muted' }, `체결 ${fmt.int(rows.length)}건 가운데 최근 ${fmt.int(shown)}건을 보이고 있습니다. CSV에는 모두 들어갑니다.`), button('더 보기', () => { shown += FILLS_MORE; draw(); }, 'xs')));
    body.push(h('div', { class: 'row' }, h('span', { class: 'muted' }, `마지막 확인 ${fmt.ago(r.checkedAt)}`), h('span', { class: 'grow' }),
      button('CSV 내려받기', () => download(`paper_${r.symbol}_${r.interval}.csv`, csv([['봉 시각', '모의 주문', '체결가', '사유', '거래 수익률', '적은 때(초)', '뒤늦게'], ...rows.map((e) => [when(r, e.t), KIND[e.kind] || e.kind, eventPrices(r, e).then, e.key.startsWith('in:') ? '진입 신호' : e.reason || '', isNum(e.ret) ? e.ret : '', e.seenAt, e.late ? 'Y' : ''])]), 'text/csv;charset=utf-8'), 'xs'),
      armed('이 모의 운용 지우기', '한 번 더 누르면 지웁니다', () => loop.remove(r.id))));
    return [...head, ...body];
  }

  function draw() {
    if (!alive) return;
    // 알림 글의 '보기'로 왔으면 새 기록이 있는 운용을 펼친다
    const want = loop.takeWant(); if (want) { const top = loop.getRuns().reduce((m, r) => (newestAt(r) > (m ? newestAt(m) : 0) ? r : m), null); if (top) openId = top.id; came = true; }
    // 칸이 눈앞에 있으면 본 것으로 친다(markRead 가 다시 그리게 한다)
    const seen = document.visibilityState === 'visible' && (came || sight.on()); if (seen) came = false;
    if (seen && loop.unread()) loop.markRead();
    else steady(box, [headEl, listEl, detailEl], paint, (x) => listEl.contains(x) || openId === drawnId);
    drawnId = openId;
    if (want) bringIn(box);
  }
  function paint() {
    const runs = loop.getRuns();
    if (!runs.some((r) => r.id === openId)) openId = runs.length ? runs[0].id : null;
    if (openId !== drawnId) shown = FILLS;
    mount(headEl, h('button', { class: 'btn primary sm', type: 'button', onclick: start, 'aria-disabled': starting ? 'true' : null }, starting ? '시작하는 중…' : '지금 설정으로 모의 운용 시작'), button(loop.isBusy() ? '확인하는 중…' : '지금 확인', () => loop.tick(true), 'sm'),
      notifySupported() ? button(notifyOn() ? '브라우저 알림 끄기' : '브라우저 알림 켜기', toggleNotify, 'sm ghost') : null,
      h('span', { class: 'muted' }, `지금 종목 ${S.name} · ${ivName(S.interval)}봉 · ①의 전략·비용·손절 설정을 그대로 씁니다`));
    mount(listEl, loop.notSaved() ? notSavedWarn('체결을') : null, runs.length ? table({ maxHeight: 240, rows: runs, onRow: (r) => { openId = r.id; draw(); }, rowClass: (r) => (r.id === openId ? 'sel' : ''),
      columns: [{ key: 'name', label: '종목', render: (r) => [`${r.name} (${r.symbol})`, newestAt(r) ? newTag() : null] }, { key: 'iv', label: '봉', render: (r) => ivName(r.interval) }, { key: 'label', label: '규칙', render: (r) => h('div', { class: 'pp-rule' }, r.label || '') },
        { key: 'start', label: '시작한 봉', render: (r) => { const ev = (evals.get(r.id) || {}).ev; return ev && ev.status === 'waiting' && !ev.hold && ev.startIdx < 0 ? '다음 봉부터' : when(r, ev && !ev.fromT && ev.startT ? ev.startT : r.startT); } }, { key: 'state', label: '상태', render: (r) => stateTag((evals.get(r.id) || {}).ev, r) },
        { key: 'n', label: '체결', align: 'r', render: (r) => `${fmt.int(r.events.length)}건` },
        { key: 'until', label: '이어지는 기한', render: (r) => { const t = lastsUntil(r); return r.stopped ? '멈춤' : t ? `${fmt.at(t, r.tz || '', false)}까지` : '2년 넘게'; }, title: '분봉은 시세 제공처가 최근 며칠치만 줍니다(1분봉 7일, 5·15·30분봉 60일). 들고 있는 것이 없는 때마다 이 날짜는 뒤로 밀립니다. 이 날짜까지 계속 들고 있거나 대시보드를 그보다 오래 닫아 두면 운용이 멈춥니다' },
        { key: 'eq', label: '시작부터', align: 'r', render: (r) => { const ev = (evals.get(r.id) || {}).ev; return ev && ev.status === 'ok' ? rpct(ownEquity(r, ev).eq - 1) : '-'; } },
        { key: 'bh', label: '사서 보유', align: 'r', render: (r) => { const ev = (evals.get(r.id) || {}).ev; return ev && ev.status === 'ok' ? rpct(ev.bench - 1) : '-'; } }] })
      : note('아직 시작한 모의 운용이 없습니다. ①에서 전략과 가정을 정한 뒤 위 단추를 누르면, 그때부터 생기는 봉에만 규칙을 적용합니다.'));
    const r = runs.find((x) => x.id === openId);
    mount(detailEl, r ? detail(r) : null);
  }

  mount(box, headEl, listEl, detailEl,
    note('분봉 운용에는 기한이 있습니다. 시세 제공처가 1분봉은 최근 7일, 5·15·30분봉은 60일치만 주기 때문입니다. 들고 있는 것이 없을 때마다 이어 계산할 자리를 앞으로 옮겨 계속하지만, 기한을 넘겨 계속 들고 있거나 그보다 오래 닫아 두면 멈추고 알려 드립니다.'),
    note('백테스트는 지난 자료에 규칙을 맞춰 본 것이고, 모의 운용은 시작한 뒤에 새로 생기는 봉에만 같은 규칙을 적용합니다. 신호는 봉이 끝나야 확정되고, 체결은 설정대로(기본은 다음 봉 시가) 수수료·슬리피지를 넣어 적습니다. 분봉은 체결이 일어난 봉이 끝난 뒤에 그 봉의 시가로 적으므로 최대 한 봉 늦게 보입니다. 일봉은 장이 끝나고 종가가 들어올 때까지 기다렸다가(미국은 20분, 한국은 16:00까지, 유럽·일본 등은 45분쯤) 그날 봉을 끝난 것으로 보고, 다음 날 시가 체결을 미리 알려 줍니다. 배당을 반영하지 않은 원래 가격을 씁니다.'),
    note('대시보드 탭을 열어 둔 동안에는 어느 보기를 보고 있든 1분마다 새 봉을 확인합니다(일봉만 있거나 장이 닫혀 새 봉이 없으면 5분마다). 모의 주문이 적히면 화면 아래에 알림 글이 뜨고, 닫거나 이 칸까지 내려와 볼 때까지 남습니다. 메뉴의 백테스트 옆 숫자가 돌아가는 모의 운용 개수입니다. 탭을 닫으면 확인도 멈추며, 닫아 둔 사이에 생긴 봉은 다음에 열 때 한꺼번에 반영합니다. 그때도 각 봉의 시가로만 체결합니다("뒤늦게"로 표시). 시세가 15~20분 늦는 시장에서는 봉이 다 채워질 때까지 기다리므로 그만큼 늦게 알게 됩니다.'),
    note('브라우저 알림을 켜면 이 탭을 보고 있지 않을 때(다른 탭이나 다른 앱을 쓸 때) 모의 주문이 적히는 순간 알려 줍니다. 켤 때 브라우저가 허락을 한 번 묻습니다. 탭이 오래 가려져 있으면 브라우저가 확인 주기를 늦출 수 있습니다. 이 설정은 브리핑·스캐너의 조건 알림과 함께 씁니다.'),
    warn('모의 기록일 뿐 실제 주문은 어디에도 보내지 않습니다. 실제로는 그 값에 체결되지 않을 수 있고, 사거나 팔라는 조언이 아닙니다.'));
  loop.visit();
  const sight = onSight(listEl, () => { loop.dropNotice(); draw(); });   // 새 기록 표시가 있는 목록이 눈앞에 왔으니 화면 아래의 알림 글은 거둔다
  const unsub = loop.subscribe(draw);
  draw();
  // 이 칸을 열 때 한 번 확인한다(앱이 돌리는 주기적 확인과 별개로, 방금 것을 바로 보여 주려고)
  if (loop.getRuns().length && Date.now() - loop.lastCheck() > 5000) loop.tick();

  return { node: box, destroy() { alive = false; unsub(); sight.stop(); } };
}
