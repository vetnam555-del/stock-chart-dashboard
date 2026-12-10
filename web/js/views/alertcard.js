// 조건 알림 칸(브리핑·스캐너 보기 안). 저장과 주기적 확인은 data/alertloop.js(어느 보기에서든 돈다), 계산은 lib/alerts.js.
// 가격이나 지표 조건이 "거짓이었다가 참이 될 때" 화면 알림 글(과, 켜 두었으면 브라우저 알림)로 알려 준다.
// 분석용 알림이다. 주문을 내지 않고, 사거나 팔라는 뜻이 아니다.
import { h, mount, fmt, button, note, warn, table, tag, toast, select, field, isNum, josa } from '../ui/dom.js';
import { INTERVALS, normalizeSymbol } from '../data/api.js';
import { ALERT_TEMPLATES, ALERT_INTERVALS, splitNote } from '../lib/alerts.js';
import { ratioText, splitFactor } from '../lib/paper.js';
import * as loop from '../data/alertloop.js';
import { pickSymbol } from './symboladd.js';
import { notifySupported, notifyOn, setNotify, NOTIFY_RESULT_TEXT } from '../data/notify.js';
import { ivName, lateTail, newTag, notSavedWarn, steady, armed, bringIn, onSight } from './paperrun.js';

// 조건 칸 아래에 붙는 글: 분할이 있었으면 적은 가격의 뜻, 오래 닫아 두어 보지 못한 기간, 거래량이 비어 있는 봉
function condNotes(a) {
  const out = [], s = splitNote(a);
  if (s) out.push(`분할 ${ratioText(splitFactor(a))} 반영: ${s.typed != null ? `적은 ${josa(fmt.price(s.typed, a.currency), '은/는')} 지금 값 ${fmt.price(s.now, a.currency)}에 해당` : '조건의 가격은 알림을 건 때의 값으로 봄'}`);
  if (a.gap) out.push(`${loop.barTime(a, a.gap.from)} ~ ${loop.barTime(a, a.gap.to)}에 지나간 봉은 확인하지 못했을 수 있음${a.gap.crossed ? '(그사이에 조건이 참으로 바뀌었습니다)' : ''}`);
  if (a.error) out.push(`확인하지 못한 까닭: ${a.error}`); else if (a.hold && a.holdWhy) out.push(`${a.holdWhy}.`);
  if (a.dups && a.dups.length) out.push(`예전 판이 두 번 적은 울림 ${a.dups.length}건은 뺌`);
  out.push(...loop.volumeOf(a));
  return out.map((x) => h('div', { class: 'muted' }, x));
}
const MODES = [['closed', '끝난 봉 기준(확정된 값)'], ['live', '지금 값 기준(빠르지만 뒤집힐 수 있음)']];

export function alertCard(ctx) {
  const S = ctx.state, box = h('div', { class: 'col' }), headEl = h('div', { class: 'row' }), listEl = h('div'), logEl = h('div'), pickEl = h('div');
  let alive = true, adding = false, came = false;   // came: 알림 글의 '보기'로 왔고 아직 본 것으로 치지 않음(화면이 가려져 있었으면 다시 보일 때 친다)
  const form = { symbol: S.symbol, interval: ALERT_INTERVALS.includes(S.interval) ? S.interval : '1d', expr: '', mode: 'closed' };
  const symIn = h('input', { class: 'inp', type: 'text', value: form.symbol, style: { width: '110px' }, 'aria-label': '알림을 걸 종목(이름이나 기호)', spellcheck: 'false',
    oninput: (e) => { form.symbol = normalizeSymbol(e.target.value); } });
  const exprIn = h('input', { class: 'inp', type: 'text', value: '', placeholder: '예: close > 150   또는   rsi(14) < 30', style: { width: '100%' }, 'aria-label': '조건식', spellcheck: 'false',
    oninput: (e) => { form.expr = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') add(); } });
  const setExpr = (text, selectNumber = false) => {
    form.expr = text; exprIn.value = text; exprIn.focus();
    if (selectNumber) { const m = /[\d.]+$/.exec(text); if (m) exprIn.setSelectionRange(m.index, text.length); }
  };

  async function add() {
    if (adding) return;
    if (!form.expr.trim()) { toast('조건식을 적어 주세요. 아래 틀을 누르면 채워집니다.'); return; }
    adding = true; mount(pickEl); draw();
    try {
      // 이름으로 적어도 찾는다. 비슷한 종목이 여럿이면 짐작하지 않고 고르게 한다
      const hit = form.symbol === S.symbol ? { symbol: S.symbol } : await pickSymbol(symIn.value);
      if (hit.choices) mount(pickEl, note('어느 종목인지 고른 뒤 "알림 걸기"를 다시 눌러 주세요.'), h('div', { class: 'pill-list' }, hit.choices.map((c) => button(`${c.name} (${c.symbol})`, () => { symIn.value = form.symbol = c.symbol; mount(pickEl); symIn.focus(); }, 'xs'))));
      else if (hit.error) toast(hit.error);
      else {
        const symbol = hit.symbol, name = ctx.nameOf(symbol) === symbol ? hit.name || null : ctx.nameOf(symbol);
        const a = await loop.add({ symbol, name, interval: form.interval, expr: form.expr, mode: form.mode });
        symIn.value = form.symbol = symbol;
        toast(`조건 알림을 걸었습니다. ${a.mode === 'live' ? '지금 값으로는' : '마지막으로 끝난 봉에서는'} ${a.state ? '이미 참입니다(거짓이 됐다가 다시 참이 될 때 울립니다)' : `거짓입니다(${a.mode === 'live' ? '참이 되면' : '끝난 봉에서 참이 되면'} 울립니다)`}.`);
        setExpr('');
      }
    } catch (e) { toast(`걸지 못했습니다: ${e.message || e}`); }
    adding = false; draw();
  }
  async function toggleNotify() { toast(NOTIFY_RESULT_TEXT[await setNotify(!notifyOn())]); draw(); }

  function draw() {
    if (!alive) return;
    // 칸이 눈앞에 있거나 알림 글의 '보기'로 왔으면 본 것으로 친다(markRead 가 다시 그리게 한다)
    const want = loop.takeWant(); if (want) came = true;
    const seen = document.visibilityState === 'visible' && (came || sight.on()); if (seen) came = false;
    if (seen && loop.unread()) loop.markRead(); else steady(box, [headEl, listEl, logEl], paint);
    if (want) bringIn(box);
  }
  function paint() {
    const list = loop.getAlerts();
    mount(headEl, h('button', { class: 'btn primary sm', type: 'button', onclick: add, 'aria-disabled': adding ? 'true' : null }, adding ? '거는 중…' : '알림 걸기'), button(loop.isBusy() ? '확인하는 중…' : '지금 확인', () => loop.tick(true), 'sm'),
      notifySupported() ? button(notifyOn() ? '브라우저 알림 끄기' : '브라우저 알림 켜기', toggleNotify, 'sm ghost') : null,
      h('span', { class: 'muted' }, list.length ? `걸어 둔 알림 ${list.length}개 · 마지막 확인 ${loop.lastCheck() ? fmt.ago(loop.lastCheck() / 1000) : '아직'}` : ''));
    mount(listEl, loop.notSaved() ? notSavedWarn('울림을') : null, list.length && notifySupported() && !notifyOn() ? note('지금은 브라우저 알림이 꺼져 있어, 다른 일을 하는 동안 울린 것은 이 창으로 돌아와야 알 수 있습니다. 바로 알고 싶으면 위의 "브라우저 알림 켜기"를 눌러 주세요.') : null, list.length ? table({ maxHeight: 300, rows: list,
      columns: [{ key: 'name', label: '종목', render: (a) => h('span', null, a.name, ' ', h('span', { class: 'muted' }, a.symbol), a.lastFire && loop.isNew(a.lastFire.at) ? newTag() : null) }, { key: 'iv', label: '봉', render: (a) => ivName(a.interval) },
        { key: 'expr', label: '조건', render: (a) => h('div', null, h('code', null, a.expr), condNotes(a)) }, { key: 'mode', label: '기준', render: (a) => (a.mode === 'live' ? '지금 값' : '끝난 봉') },
        { key: 'state', label: '지금', render: (a) => (a.error ? tag('확인 못 함', 0) : a.hold ? tag('시세 기다림', 0) : a.state ? tag('참', 1) : tag('거짓', 0)), title: '"기준" 칸에 적힌 값으로 본 참·거짓입니다("끝난 봉"이면 마지막으로 끝난 봉, "지금 값"이면 현재가). 참인 동안에는 다시 울리지 않고, 거짓이 됐다가 다시 참이 될 때 울립니다("지금 값" 기준은 한 번 울린 뒤 15분 동안은 쉽니다)' },
        { key: 'price', label: '현재가', align: 'r', render: (a) => (isNum(a.price) ? fmt.price(a.price, a.currency) : '-') },
        { key: 'fires', label: '울림', align: 'r', render: (a) => `${a.fires || 0}회` },
        { key: 'last', label: '마지막 울림', render: (a) => (a.lastFire ? `${loop.fireTime(a, a.lastFire)} · ${fmt.price(a.lastFire.price, a.currency)}` : '-') },
        { key: 'chk', label: '확인', render: (a) => (a.error && a.triedAt ? h('span', { title: `마지막 시도 ${fmt.ago(a.triedAt)}` }, `${fmt.ago(a.checkedAt)}(그 뒤로 확인하지 못함)`) : fmt.ago(a.checkedAt)), title: '시세를 받아 실제로 따져 본 마지막 때' },
        { key: 'del', label: '', render: (a) => armed('지우기', '한 번 더 누르면 지움', () => loop.remove(a.id)) }] })
      : note('아직 걸어 둔 알림이 없습니다. 위에서 종목·봉·조건을 정하고 "알림 걸기"를 누르면, 그 조건이 거짓이었다가 참이 되는 때에 알려 줍니다.'));
    const log = [];
    for (const a of list) for (const f of a.log || []) log.push({ a, f });
    log.sort((x, y) => y.f.at - x.f.at || y.f.t - x.f.t);
    mount(logEl, log.length ? table({ maxHeight: 220, rows: log.slice(0, 40), caption: '울린 기록(최근 것부터, 알림마다 30건까지 보관)',
      columns: [{ key: 't', label: '참이 된 때', render: (r) => [loop.fireTime(r.a, r.f), loop.isNew(r.f.at) ? newTag() : null] }, { key: 'name', label: '종목', render: (r) => `${r.a.name} (${r.a.symbol})` }, { key: 'iv', label: '봉', render: (r) => ivName(r.a.interval) },
        { key: 'expr', label: '조건', render: (r) => h('code', null, r.a.expr) }, { key: 'price', label: '그때 값', align: 'r', render: (r) => fmt.price(r.f.price, r.a.currency) },
        { key: 'at', label: '알린 때', render: (r) => `${fmt.ago(r.f.at)}${lateTail(r.f)}`, title: '뒤늦게: 조건이 참이 된 봉이 끝난 때보다 몇 분 넘게 지나서 알린 것. 대시보드를 닫아 둔 사이에 지나간 것입니다. 시세 늦음은 시세 제공처가 봉을 늦게 채워 보낸 경우, 시세를 받지 못함은 대시보드는 열려 있었지만 한동안 시세가 오지 않은 경우, 잇달아 울리지 않게 쉼은 바로 앞에 울린 지 15분이 지나지 않아 미룬 경우입니다. 미룬 알림에는 조건이 참이 된 때와 그때 값을 적습니다' }] }) : null);
  }

  mount(box,
    h('div', { class: 'row', style: { alignItems: 'flex-end' } },
      field('종목', symIn, '이름이나 기호'), field('봉', select(INTERVALS.filter((x) => ALERT_INTERVALS.includes(x[0])), form.interval, (v) => { form.interval = v; }, { 'aria-label': '봉 간격' })),
      field('기준', select(MODES, form.mode, (v) => { form.mode = v; }, { 'aria-label': '무엇을 기준으로 볼지' })),
      h('label', { class: 'field', style: { flex: '1 1 240px', minWidth: '0' } }, h('span', { class: 'field-l' }, '조건식'), exprIn)),
    h('div', { class: 'pill-list' }, h('span', { class: 'muted' }, '틀:'), ALERT_TEMPLATES.map((t) => h('button', { class: 'btn xs', type: 'button', title: t.make('○'),
      onclick: () => { const p = t.ask ? (S.symbol === form.symbol && isNum(S.lastPrice) ? S.lastPrice : '') : null; if (t.ask) setExpr(t.make(p === '' ? '' : String(Number(p.toPrecision(6)))), true); else setExpr(t.make()); } }, t.label))),
    pickEl, headEl, listEl, logEl,
    note('조건식은 백테스트의 "내 규칙(수식)"과 같은 문법입니다: close, open, high, low, volume, sma, ema, rsi, macd, bbupper, bblower, atr, adx, highest, lowest, ref, cross, crossdown, pct 등과 and, or, not, 비교와 사칙연산. 한글 이름(종가, 이평, 교차 …)도 됩니다.'),
    note('"끝난 봉 기준"은 봉이 끝나 값이 확정된 뒤에 봅니다. 일봉은 장이 끝나고 종가가 들어올 때까지 기다린 뒤에(미국은 20분, 한국은 16:00까지, 유럽·일본 등은 45분쯤), 분봉은 그 봉이 끝나고 값이 다 들어온 뒤에 알립니다. 닫아 둔 사이에 지나간 봉도 다음에 열 때 따져 "뒤늦게"로 적습니다. 다만 시세를 받을 수 있는 기간까지만입니다(1분봉 7일, 5·15·30분봉 60일, 60분봉 2년). 그보다 오래 닫아 두면 보지 못한 기간을 목록에 적습니다. "지금 값 기준"은 아직 끝나지 않은 봉으로 보므로 더 빨리 알리지만 봉이 끝나기 전에 뒤집힐 수 있습니다. 거짓이 됐다가 다시 참이 되면 같은 날에도 또 울리되, 기준 근처에서 오르내릴 때 잇달아 울리지 않게 한 번 울린 뒤 15분 동안은 쉽니다. 닫아 둔 사이의 일은 알 수 없습니다.'),
    note('대시보드 탭을 열어 둔 동안에만 확인합니다(분봉이나 "지금 값 기준" 알림이 있으면 1분마다, 일봉의 "끝난 봉 기준"뿐이면 5분마다). 시세가 15~20분 늦는 시장에서는 그만큼 늦게 압니다. 울리면 화면 아래에 알림 글이 뜨고, 닫거나 이 칸까지 내려와 볼 때까지 남습니다. 메신저나 메일로 보내는 기능은 없고, 브라우저 알림은 이 탭이 열려 있을 때만 옵니다.'),
    warn('분석용 알림입니다. 주문을 내지 않으며, 사거나 팔라는 조언이 아닙니다.'));
  loop.visit();
  const sight = onSight(listEl, () => { loop.dropNotice(); draw(); });   // '새로' 표시가 있는 목록이 눈앞에 왔으니 화면 아래의 알림 글은 거둔다
  const unsub = loop.subscribe(draw);
  draw();
  if (loop.getAlerts().length && Date.now() - loop.lastCheck() > 5000) loop.tick();
  return { node: box, destroy() { alive = false; unsub(); sight.stop(); } };
}
