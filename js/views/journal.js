// 일지·점검표: 매매 계획(참고선과 수량 계산), 날짜별 점검표, 매매 일지와 통계.
// 모두 이 브라우저에만 저장된다. 참고선과 수량은 계산 규칙의 결과일 뿐 권유가 아니다. 셈과 저장 규칙은 lib/journal.js 에 있다.
import { h, mount, fmt, card, note, warn, table, chg, fill, stat, kv, isNum, select, field, button, segmented, store, toast, download, csv, tag, partialNote, josa } from '../ui/dom.js';
import { FinChart } from '../ui/chart.js';
import { quoteStamp } from '../ui/quote.js';
import { xyPlot } from '../ui/plots.js';
import { riskLevels, tradeStop } from '../lib/analysis.js';
import { getBars, getSpark, mapLimit, normalizeSymbol, marketOf, searchSymbols, isKrCode, yahooToKrCode, UNIT_NAME } from '../data/api.js';
import { NOTE_MAX, uid, guessCcy, fixedUnit, pickKr, moneyOf, unitFactor, cleanCcy, needsUnit, cleanEntry, newChanges, applyChanges, commitJournal, entryResult, openRow, openTotals, lastDay, journalStats, closeDay, checkForm, keptNotes, lotOf, planCalc, savedCapital, alertRules, placeAlerts, readDraft, saveDraft, freshTail, JOURNAL_KEY } from '../lib/journal.js';
import { symbolTitle, loadCore, stopPrice } from './common.js';

const p2 = (x) => String(x).padStart(2, '0');
// 칸에 넣을 값의 자릿수. 비트코인·이더리움으로 값을 매기는 쌍(ETH-BTC 0.030036)은 네 자리로 줄이면 진입가와 손절가의 차이가 몇 %씩 틀어진다
const digitsOf = (v, unit) => Math.max(fmt.priceDigits(v, unit), unit === 'BTC' || unit === 'ETH' ? 6 : 0);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const head = (t, sub) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, t), sub ? h('span', { class: 'sub' }, sub) : null);
const group = (label, control) => h('div', { class: 'field' }, h('span', { class: 'field-l' }, label), control);
// 긴 문장도 줄이 바뀌는 체크 항목(공용 checkbox 는 한 줄로만 그려서 긴 글이 칸 밖으로 나간다)
const checkLine = (text, checked, onChange) => h('label', { style: { display: 'flex', gap: '7px', alignItems: 'flex-start', cursor: 'pointer', lineHeight: '1.45', minWidth: '0' } },
  h('input', { type: 'checkbox', checked, style: { flex: '0 0 auto', marginTop: '3px' }, onchange: (e) => onChange(e.target.checked) }), h('span', { style: { minWidth: '0', overflowWrap: 'anywhere' } }, text));
const SIDE = { long: '오를 때 이익(롱)', short: '내릴 때 이익(숏)' }, STATUS = { plan: '계획', open: '보유 중', closed: '닫음' }, SOURCE = { manual: '직접 적음', plan: '매매 계획', backtest: '백테스트' };
const unitName = (u) => UNIT_NAME[u] || u || '통화 미상';
// 종목 칸: 긴 이름은 줄이고 기호는 늘 보이게
const nameCell = (e) => (e.name && e.name !== e.symbol ? h('span', { class: 'jr-name', title: e.name }, h('span', null, e.name), h('span', { class: 'muted' }, e.symbol)) : e.symbol);
const numOrNull = (x) => (x.trim() !== '' && Number.isFinite(+x) ? +x : null);
const ROWS = 200, QUOTES = 30;   // 표에 처음 그리는 줄 수, 하루 범위까지 받아 보는 종목 수
const NOT_SAVED = "저장하지 못했습니다. 창을 닫거나 새로고침하기 전에 'JSON 내려받기'로 파일에 남겨 두세요";
// 저장하지 못해 이 창에만 남은 것. 종목이나 보기를 옮기면 이 화면은 새로 그려지므로, 사라지지 않게 화면 밖에 둔다
const changes = newChanges();
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const LOOK_WAIT = 6000;   // 저장을 눌렀을 때 종목을 찾는 답을 기다리는 시간(ms)
// 여섯 자리 코드의 시장을 찾는다 { symbol: '005930.KS', name }. 없으면 null. 시세 주소는 코스닥 종목에 .KS 를 붙여도 답을 주므로 꼬리를 바꿔 가며 시험하지 않고 검색으로 찾는다
const findKr = async (code) => pickKr((await searchSymbols(code)).items, code);
const clock = (ms) => new Date(ms).toLocaleTimeString('ko-KR');
const BAD_FILE = "이 파일은 일지 파일이 아닙니다. 이 화면의 'JSON 내려받기'로 만든 파일을 골라 주세요";

// 칸 하나와 그 아래의 알림 자리. say(글) 로 고칠 점을 적고 say('') 로 지운다
let errNo = 0;
function cell(label, input, hint = null) {
  const id = `jr-e${++errNo}`, err = h('span', { class: 'jr-err', id, hidden: true, role: 'alert' }), hintEl = h('span', { class: 'jr-hint', hidden: !hint }, hint || '');
  const el = h('div', { class: 'field jr-cell' }, h('label', { class: 'field' }, h('span', { class: 'field-l' }, label), input), hintEl, err);
  el.say = (text) => { err.hidden = !text; mount(err, text || ''); if (text) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', id); } else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); } };
  el.hint = (text) => { hintEl.hidden = !text; mount(hintEl, text || ''); };
  el.input = input; return el;
}

const CHECKS = [
  ['pre', '장 시작 전', ['밤사이 주요 지수·환율·금리가 어떻게 움직였는지 확인했다', '오늘 예정된 경제 지표와 실적 발표 시각을 적어 두었다', '관심 종목의 전날 종가·거래량·주요 가격대를 다시 봤다', '보유 종목마다 생각이 틀렸다고 볼 조건(손절 기준)을 다시 확인했다', '오늘 하루 감수할 최대 손실 금액을 정했다', '몸 상태와 집중력이 매매할 만한지 스스로 점검했다']],
  ['entry', '진입 전', ['들어가는 근거를 한 문장으로 적을 수 있다', '반대 근거(틀릴 수 있는 이유)를 하나 이상 적었다', '진입가·손절가·목표가를 숫자로 정했다', '손익비가 내가 정한 최소 기준 이상이다', "수량을 '잃어도 되는 금액 ÷ 주당 위험'으로 계산했다", '거래량과 호가가 내 수량을 받아 줄 만한지 봤다', '놓칠까 봐, 또는 만회하려는 마음이 아니라 계획에 따른 진입이다']],
  ['risk', '위험 관리', ['한 종목 비중이 정해 둔 한도를 넘지 않는다', '같은 방향·같은 업종에 쏠려 있지 않은지 봤다', '오늘 누적 손실이 한도에 닿으면 멈춘다는 규칙을 지키고 있다', '손절가를 불리한 쪽으로 옮기지 않았다', '손실 중인 종목을 계획 없이 더 사지 않았다', '실적 발표·휴장 같은 일정 위험을 확인했다']],
  ['review', '장 마감 복기', ['오늘 매매를 일지에 빠짐없이 적었다', '계획대로 한 것과 계획에서 벗어난 것을 나눠 적었다', '손익이 아니라 과정(규칙을 지켰는가)으로 오늘을 평가했다', '가장 잘한 판단과 가장 아쉬운 판단을 하나씩 적었다', '내일 다시 볼 종목과 가격대를 적어 두었다', '되풀이하는 실수가 있는지 최근 일지와 견줘 봤다']],
];

export default {
  id: 'journal', title: '일지·점검표', uses: ['symbol'],
  async render(root, ctx) {
    const S = ctx.state, sym = S.symbol; let alive = true, chart = null, bars = null, dirty = false;   // dirty: 열린 칸에 아직 저장하지 않은 것을 적었다
    const el = Object.fromEntries(['planIn', 'planOut', 'checks', 'unsaved', 'unsure', 'jstats', 'jopen', 'jform', 'jtable'].map((k) => [k, h('div', { class: 'col' })])), chartBox = h('div', { class: 'mini-chart' });

    // ---------------------------------------------------------------- ③ 일지 (다른 칸에서 쓰므로 먼저 둔다)
    const waiting = () => changes.put.size + changes.del.size, hadUnsaved = waiting() > 0; let { raw, entries } = commitJournal(changes), editing = null, showAll = false;
    if (hadUnsaved && !waiting()) toast('앞서 저장하지 못했던 일지 내용을 저장했습니다');
    const commit = () => { const r = commitJournal(changes); raw = r.raw; entries = r.entries; return r.ok; };
    // 항목을 적고 저장이 됐을 때만 됐다고 알린다
    const put = (list, done) => { for (const e of list) { changes.del.delete(e.id); changes.put.set(e.id, e); } const ok = commit(); drawList(); loadQuotes(); toast(ok ? done : NOT_SAVED, ok ? {} : { ms: 12000 }); return ok; };
    const jump = () => el.jform.scrollIntoView({ block: 'nearest' });

    const drawUnsaved = () => mount(el.unsaved, waiting() ? warn(`아직 저장하지 못한 내용이 ${waiting()}건 있습니다. 다른 종목이나 보기로 옮겨도 남아 있고 다음에 저장될 때 함께 저장됩니다. 창을 닫거나 새로고침하면 사라지니 그 전에 'JSON 내려받기'로 남겨 두세요.`) : null);
    // 런던 종목의 옛 기록: 펜스인지 파운드인지 사용자가 한 번 골라 준다
    const drawUnsure = () => {
      const list = entries.filter(needsUnit); if (!list.length) { mount(el.unsure); return; }
      const answer = (some, pence) => put(some.map((e) => ({ ...e, currency: pence ? 'GBp' : 'GBP', unitOk: true })), pence ? '펜스로 적어 두었습니다' : '파운드로 적어 두었습니다');
      const px = (v) => (isNum(v) ? fmt.num(v, 2) : '-');
      mount(el.unsure, h('div', { class: 'jr-ask', role: 'group', 'aria-label': '런던 종목 값의 단위 확인' }, h('b', null, '이 값은 펜스입니까, 파운드입니까?'),
        note('런던 거래소의 값은 대개 펜스(100분의 1 파운드)로 나옵니다. 예전 판은 펜스로 적은 값에도 파운드(GBP)라고 이름을 붙였습니다. 골라 주시기 전에는 아래 항목의 손익 금액을 비워 둡니다.'),
        list.slice(0, 20).map((e) => h('div', { class: 'row' }, h('span', null, `${e.date} ${e.symbol} · 진입 ${px(e.entry)}${isNum(e.exit) ? ` · 청산 ${px(e.exit)}` : ''}`), button('펜스', () => answer([e], true), 'xs'), button('파운드', () => answer([e], false), 'xs'))),
        list.length > 1 ? h('div', { class: 'row' }, button(`${list.length}건 모두 펜스`, () => answer(list, true), 'sm'), list.length > 20 ? h('span', { class: 'muted' }, `앞의 20건만 보입니다(모두 ${list.length}건)`) : null) : null));
    };

    const amount = (v, c) => (v === 0 ? '0' : fmt.price(v, c)), money = (v, c) => `${amount(v, c)} ${c}`;
    const drawStats = () => {
      const t = journalStats(entries), hidden = raw.length - entries.length, bare = entries.filter((e) => isKrCode(e.symbol)).length;
      mount(el.jstats, h('div', { class: 'stats' }, stat('적은 항목', `${t.total}건`, `계획 ${t.plan} · 보유 중 ${t.open}`), stat('닫은 거래', `${t.n}건`, t.n ? `이익 ${t.wins} · 손실 ${t.losses}${t.even ? ` · 본전 ${t.even}` : ''}` : '청산가를 넣은 것만 셉니다'),
        stat('승률', fmt.pct(t.winRate, 0), t.even ? `본전 ${t.even}건은 빼고 셈함` : ''), stat('평균 R', fmt.num(t.avgR, 2), t.nR ? `손절가로 위험을 셈한 ${t.nR}건` : '손절가가 있어야 계산'), stat('거래당 평균 수익률', fmt.spct(t.avgRet, 2), '수량과 무관한 단순 평균'),
        stat('이익일 때 평균 R', fmt.num(t.winR, 2), ''), stat('손실일 때 평균 R', fmt.num(t.lossR, 2), ''), t.byCcy.map((g) => stat(`손익 합계 (${g.ccy})`, chg(g.total, 0, amount(g.total, g.ccy)), `${g.list.length}건`))),
      t.byCcy.length ? h('div', { class: 'grid g-auto' }, t.byCcy.slice(0, 4).map(({ ccy, list, curve }) => xyPlot({ height: 150, xType: 'category', categories: ['시작', ...list.map((o) => closeDay(o.e).slice(5))], yFormat: (v) => (Math.abs(v) >= 10000 ? fmt.compact(v, 0) : fmt.num(v, Math.abs(v) >= 100 || v === 0 ? 0 : 1)), yZero: true, legend: true, title: `누적 손익 (${ccy})`,
        series: [{ name: `누적 손익 (${ccy}) · ${list.some((o) => !o.e.exitDate) ? '닫은 날짜 순(없으면 적은 날짜)' : '닫은 날짜 순'}`, color: '--s1', y: [0, ...curve] }], tipExtra: (i) => (i > 0 && list[i - 1] ? `${closeDay(list[i - 1].e)} ${list[i - 1].e.symbol} ${fmt.price(list[i - 1].x.pnl, ccy)}` : '') }))) : null,
      t.n ? note('R은 손익을 처음 정한 위험(진입가와 손절가의 차이)으로 나눈 값입니다. 평균 R은 거래 한 번의 기대값을 R 단위로 본 것입니다. 통화가 다른 손익은 따로 더합니다. 수수료와 세금은 넣지 않았습니다.') : note('청산가를 넣어 닫은 거래가 생기면 승률·평균 R·누적 손익이 여기에 나옵니다.'),
      t.noRisk ? note(`닫은 거래 ${t.noRisk}건은 손절가가 진입가와 같거나 반대쪽에 있어 처음 위험을 알 수 없습니다. R에서 빠졌습니다.`) : null,
      bare ? note(`종목 기호가 여섯 자리 코드뿐인 항목이 ${bare}건 있어 시세를 찾지 못합니다. '고치기'를 눌러 저장하면 시장(.KS, .KQ)을 찾아 붙입니다.`) : null,
      t.noExitDate ? note(`닫은 거래 ${t.noExitDate}건은 닫은 날짜가 없어 처음 적은 날짜로 줄을 세웠습니다. '고치기'에서 닫은 날짜를 넣으면 순서가 바로잡힙니다.`) : null,
      t.noQty || t.unsure || t.noExit ? note([t.noQty ? `수량이 비어 손익 금액을 셈하지 못한 거래 ${t.noQty}건` : '', t.unsure ? `펜스인지 파운드인지 정해지지 않은 거래 ${t.unsure}건` : '', t.noExit ? `청산가가 없는 닫은 거래 ${t.noExit}건` : ''].filter(Boolean).join(', '), '은 손익 합계와 그림에서 빠졌습니다.') : null,
      t.byCcy.length > 4 ? note(`그림은 통화 네 가지까지만 그립니다(통화 ${t.byCcy.length}가지).`) : null,
      hidden > 0 ? warn(`읽을 수 없는 모양의 기록 ${hidden}건이 있어 표에는 보이지 않습니다. 지우지 않고 그대로 두었으며 'JSON 내려받기'에는 들어갑니다.`) : null);
    };

    // ---- 보유 중인 항목: 지금 값으로 본 손익과 손절·목표까지의 거리
    // 기호 → { price, at(받은 시각, ms), unit(모르면 빈 글자), bar(마지막 날의 고가·저가), barOld(앞서 받은 것을 그대로 쓰는 중) }
    const quotes = new Map(); let quoteNote = null, quoteBusy = false;
    async function loadQuotes(force = false) {
      const want = [...new Set(entries.filter((e) => e.status === 'open').map((e) => e.symbol))], list = force ? want : want.filter((s) => !quotes.has(s));
      if (!list.length || quoteBusy) { drawOpen(); return; }
      quoteBusy = true; drawOpen(); let got = null, why = '';
      try { got = await getSpark(list, '1d', '5d'); } catch (e) { why = e.message; }
      if (!alive) return;
      const at = (j) => (j && isNum(j.fetchedAt) ? j.fetchedAt * 1000 : Date.now());
      // 새 값을 받지 못한 종목은 앞의 값을 그 시각과 함께 그대로 둔다
      for (const s of list) { const c = ((got && got.items[s] && got.items[s].c) || []).filter(isNum), old = quotes.get(s) || { price: NaN, at: 0, unit: fixedUnit(s), bar: null }; quotes.set(s, { ...old, barOld: !!old.bar, ...(c.length ? { price: c[c.length - 1], at: at(got) } : {}) }); }
      quoteNote = why ? warn(`지금 값을 받지 못했습니다: ${why}`, list.some((s) => isNum(quotes.get(s).price)) ? '. 앞서 받은 값을 그대로 보여 줍니다.' : '') : partialNote(got, Object.fromEntries(list.map((s) => [s, s]))); drawOpen();
      // 그날의 고가·저가와 값의 정확한 단위는 봉 자료에만 있다. 단위를 모르는 종목부터 받는다
      await mapLimit([...list].sort((x, y) => !!quotes.get(x).unit - !!quotes.get(y).unit).slice(0, QUOTES), 3, async (s) => { const b = await getBars(s, '1d', '1mo'), bar = lastDay(b), q = quotes.get(s), t = at(b); if (bar) quotes.set(s, { ...(t >= q.at || !isNum(q.price) ? { price: bar.c, at: t } : q), unit: b.currency, bar, barOld: false }); });
      quoteBusy = false; if (alive) { drawOpen(); if (entries.some((e) => e.status === 'open' && !quotes.has(e.symbol))) loadQuotes(); }
    }
    const ODD = { ask: ['단위 확인 필요', '펜스인지 파운드인지 아직 고르지 않았습니다'], ccy: ['통화 확인 필요', '일지에 적은 통화와 시세의 통화가 다릅니다'] };
    const drawOpen = () => {
      const rows = entries.filter((e) => e.status === 'open').map((e) => { const q = quotes.get(e.symbol); return { ...e, e, q, ...openRow(e, q) }; });
      if (!rows.length) { mount(el.jopen); return; }
      const px = (e, v) => fmt.price(v, e.currency || guessCcy(e.symbol)), totals = openTotals(rows), far = rows.some((o) => o.touch && o.touch.sameDay && (o.touch.stop || o.touch.target)), lostQuote = rows.filter((o) => o.why === 'none').length, noUnit = rows.filter((o) => o.why === 'unit').length, lostRange = rows.filter((o) => o.x && !o.touch && (isNum(o.stop) || isNum(o.target))).length, oldRange = rows.filter((o) => o.touch && o.q.barOld).length;
      const times = rows.filter((o) => o.x).map((o) => o.q.at), t0 = Math.min(...times), t1 = Math.max(...times);
      const marks = (o) => { if (!o.x) { const w = o.why === 'unit' ? [quoteBusy ? '단위 확인 중' : '단위를 확인하지 못함', '시세가 어떤 단위(파운드, 센트 등)로 나오는지 아직 모릅니다'] : ODD[o.why]; return w ? h('span', { class: 'muted', title: w[1] }, w[0]) : '-'; } const t = o.touch || {}, at = t.date ? ` (${t.date.slice(5)})` : '', out = [];
        if (o.x.stopHit) out.push(tag('지금 손절가를 넘어섬', -1)); else if (t.stop) out.push(tag(`손절가에 닿음${at}`, -1)); if (o.x.targetHit) out.push(tag('지금 목표가를 넘어섬', 1)); else if (t.target) out.push(tag(`목표가에 닿음${at}`, 1)); return out.length ? out : '-'; };
      mount(el.jopen, h('div', { class: 'row' }, h('b', null, '보유 중인 항목'), h('span', { class: 'muted' }, quoteBusy ? '지금 값을 받는 중…' : times.length ? `${t1 - t0 > 90000 ? `${clock(t0)}~${clock(t1)}` : clock(t1)}에 받은 값(시세는 15~20분 늦을 수 있음)` : ''), h('span', { class: 'grow' }), button('값 새로 받기', () => loadQuotes(true), 'sm')), quoteNote,
        table({ maxHeight: 300, rows, columns: [{ key: 'symbol', label: '종목', value: (o) => o.symbol, render: (o) => nameCell(o) }, { key: 'side', label: '방향', render: (o) => tag(o.side === 'long' ? '롱' : '숏', o.side === 'long' ? 1 : -1, SIDE[o.side]) },
          { key: 'marks', label: '표시', title: '손절가나 목표가에 닿았는지(지금 값과 마지막 거래일의 고가·저가로 봄)', render: marks }, { key: 'ccy', label: '단위', render: (o) => h('span', { title: unitName(o.currency) }, o.currency || '-') }, { key: 'entry', label: '진입', align: 'r', render: (o) => px(o, o.entry) }, { key: 'now', label: '지금 값', align: 'r', render: (o) => (o.x ? px(o, o.x.price) : '-') },
          { key: 'ret', label: '수익률', align: 'r', value: (o) => (o.x ? o.x.ret : NaN), render: (o) => (o.x ? chg(o.x.ret, 2) : '-') }, { key: 'pnl', label: '평가 손익', align: 'r', value: (o) => (o.x && o.x.pnl != null ? o.x.pnl : NaN), render: (o) => (o.x && o.x.pnl != null ? chg(o.x.pnl, 0, money(o.x.pnl, o.x.ccy)) : '-') },
          { key: 'r', label: 'R', align: 'r', value: (o) => (o.x && o.x.r != null ? o.x.r : NaN), render: (o) => (o.x && o.x.r != null ? fmt.num(o.x.r, 2) : '-') },
          { key: 'toStop', label: '손절까지', title: '지금 값에서 손절가까지의 거리', align: 'r', value: (o) => (o.x && o.x.toStop != null ? Math.abs(o.x.toStop) : NaN), render: (o) => (o.x && o.x.toStop != null ? fmt.spct(o.x.toStop, 1) : '-') }, { key: 'toTarget', label: '목표까지', title: '지금 값에서 목표가까지의 거리', align: 'r', value: (o) => (o.x && o.x.toTarget != null ? Math.abs(o.x.toTarget) : NaN), render: (o) => (o.x && o.x.toTarget != null ? fmt.spct(o.x.toTarget, 1) : '-') },
          { key: 'atStop', label: '손절 때 손익', align: 'r', render: (o) => (!o.x || o.x.ifStopped == null ? '-' : o.x.stopHit ? h('span', { title: '이미 손절가를 넘어서, 지금 값에서 닫을 때의 손익을 적었습니다' }, h('span', { class: 'muted' }, '지금 값으로 '), money(o.x.ifStopped, o.x.ccy)) : money(o.x.ifStopped, o.x.ccy)) }] }),
        totals.length ? h('div', { class: 'stats' }, totals.map((g) => [stat(`평가 손익 합계 (${g.ccy})`, chg(g.pnl, 0, amount(g.pnl, g.ccy)), `${g.n}건`), stat(`모두 손절되면 (${g.ccy})`, g.atStop == null ? '-' : chg(g.atStop, 0, amount(g.atStop, g.ccy)), [!g.nStop ? '손절가와 수량을 적은 항목이 없음' : g.noStop ? `손절가가 있는 ${g.nStop}건의 합 · 손절가가 없는 ${g.noStop}건은 빠짐` : `${g.nStop}건의 합`, g.nPast ? `이미 넘어선 ${g.nPast}건은 지금 값으로 셈함` : ''].filter(Boolean).join(' · '))])) : null,
        note("'모두 손절되면'은 보유 중인 항목이 모두 손절가 그대로 닫힐 때의 손익입니다. 이미 손절가를 넘어선 항목은 지금 값에서 닫는 것으로 셈합니다. 값이 손절가를 건너뛰어 열리면 손실이 더 커질 수 있습니다. 수수료와 세금은 넣지 않았습니다."),
        lostQuote && !quoteBusy ? note(`지금 값이 없는 ${lostQuote}건은 손익과 합계에서 빠졌습니다.`) : null, rows.some((o) => o.x && o.qty == null) ? note('수량을 적지 않은 항목은 금액을 셈하지 않습니다.') : null,
        noUnit && !quoteBusy ? note(`${noUnit}건은 시세가 어떤 단위(파운드, 센트 등)로 나오는지 확인하지 못해 손익과 합계에서 빠졌습니다. '값 새로 받기'를 누르면 다시 확인합니다(한 번에 ${QUOTES}종목까지).`) : null, oldRange && !quoteBusy ? note(`${oldRange}건은 하루의 고가·저가를 새로 받지 못해 앞서 받은 값으로 봅니다.`) : null,
        lostRange && !quoteBusy ? note(`${lostRange}건은 하루의 고가·저가를 받지 못했거나 들어간 날의 시세가 아직 없어, 닿았는지를 지금 값으로만 봅니다.`) : null, far ? note('들어간 날의 고가·저가에는 들어가기 전의 값도 들어 있습니다. 들어간 뒤에 닿았는지는 차트에서 확인하세요.') : null);
    };

    // ---- 손절·목표 알림. 값은 일지의 단위로 적혀 있으므로 시세의 단위로 바꿔서 건다
    const setAlerts = async (e) => {
      try {
        const loop = await import('../data/alertloop.js'), b = await getBars(e.symbol, '1d', '1mo'), k = unitFactor(e.currency, b.currency), day = lastDay(b);
        if (k == null) throw new Error(`일지의 통화(${e.currency})와 시세의 단위(${b.currency})가 다릅니다`); if (needsUnit(e)) throw new Error('값이 펜스인지 파운드인지 먼저 골라 주세요');
        const up = (v) => (isNum(v) ? +(v / k).toFixed(10) : null), rules = alertRules({ side: e.side, stop: up(e.stop), target: up(e.target) }, day ? day.c : NaN);
        if (!rules.length) throw new Error('손절가나 목표가가 있어야 합니다');
        const { said, on } = await placeAlerts(rules, { day, show: (v) => fmt.price(v, b.currency), has: (expr) => loop.getAlerts().some((a) => a.symbol === e.symbol && a.expr === expr),
          add: (r, interval) => loop.add({ symbol: e.symbol, name: e.name || e.symbol, interval, expr: r.expr, mode: 'live' }) });
        toast(`${said.join(' · ')}.${on ? ' 알림은 대시보드가 열려 있는 동안에만 확인합니다. 목록은 브리핑·스캐너의 조건 알림 칸에 있습니다' : ''}`);
      } catch (err) { toast(`알림을 걸지 못했습니다: ${err.message}`); }
    };

    // ---- 항목을 적는 칸
    // 시세에서 확인한 그 종목의 단위. 위쪽 시세 칸의 통화(S.currency)는 종목을 바꾼 직후에는 앞 종목의 것이라 쓰지 않는다
    const knownUnit = (s) => (bars && s === sym && bars.currency) || (quotes.get(s) || {}).unit || '';
    let formNo = 0;
    // draft: 앞서 적다 만 것(readDraft). 그때 칸에 적힌 그대로 다시 연다
    const drawForm = (draft = null) => {
      const myForm = ++formNo; dirty = !!draft; if (editing == null) { saveDraft(null); mount(el.jform); return; }
      const isNew = editing === 'new', cur = draft ? { ...draft.cur, tags: [...draft.cur.tags] } : isNew ? { id: uid(), date: today(), symbol: sym, name: S.name, side: 'long', entry: null, stop: null, target: null, exit: null, qty: null, note: '', tags: [], status: 'open', source: 'manual', currency: knownUnit(sym) || guessCcy(sym), exitDate: null } : { ...editing, tags: [...editing.tags] };
      const C = {}, typed = new Set(draft ? draft.typed : []), hold = () => { dirty = true; saveDraft({ cur, id: isNew ? null : editing.id, typed: [...typed] }); }; let quoteUnit = knownUnit(cur.symbol), look = 0, looking = null, sure = '';
      const was = isNew ? null : entries.find((e) => e.id === editing.id) || editing, kept = () => { const t = keptNotes(cur, was); C.stop.hint(t.stop); C.target.hint(t.target); };
      const txt = (k, label, width, on, ph = '') => (C[k] = cell(label, h('input', { class: 'inp', type: 'text', value: k === 'tags' ? cur.tags.join(', ') : cur[k] || '', placeholder: ph, style: { width: `${width}px` }, 'data-k': k, oninput: (e) => { typed.add(k); C[k].say(''); if (k === 'tags') cur.tags = e.target.value.split(',').map((s) => s.trim()).filter(Boolean); else cur[k] = e.target.value; if (on) on(); } })));
      const nm = (k, label, hint = null) => (C[k] = cell(label, h('input', { class: 'inp num', type: 'number', step: 'any', min: 0, value: cur[k] == null ? '' : cur[k], style: { width: '104px' }, 'data-k': k, oninput: (e) => { typed.add(k); cur[k] = numOrNull(e.target.value); C[k].say(''); kept(); } }), hint));
      const dt = (k, label) => (C[k] = cell(label, h('input', { class: 'inp', type: 'date', value: cur[k] || '', max: k === 'exitDate' ? today() : null, 'data-k': k, oninput: (e) => { cur[k] = e.target.value || null; C[k].say(''); } })));
      const ccyHint = () => { const c = cleanCcy(cur.currency); C.currency.hint(UNIT_NAME[c] || (/\.L$/i.test(cur.symbol) ? '펜스는 GBp, 파운드는 GBP' : '')); };
      const setAuto = (k, v) => { if (typed.has(k) || !v) return; cur[k] = v; C[k].input.value = v; };
      // 정확한 이름과 값의 단위를 시세에서 받는다. 여섯 자리 코드만 적었으면 시장(.KS·.KQ)부터 찾아 붙인다
      const learn = async (s) => {
        const my = ++look, late = () => !alive || my !== look || normalizeSymbol(cur.symbol) !== s;
        try {
          if (isKrCode(s)) { const hit = await findKr(s); if (late()) return; if (!hit) { C.symbol.hint('이 코드를 한국 시장에서 찾지 못했습니다. 기호를 확인해 주세요'); return; } s = hit.symbol; cur.symbol = cur._sym = s; C.symbol.input.value = s; C.symbol.say(''); if (!cur.name || cur.name === yahooToKrCode(s)) setAuto('name', hit.name); }
          const b = await getBars(s, '1d', '1mo'); if (late()) return; quoteUnit = b.currency; if (!cur.name || cur.name === s) setAuto('name', ctx.nameOf(s) !== s ? ctx.nameOf(s) : b.name || s); setAuto('currency', b.currency); ccyHint(); C.symbol.hint(`${cur.name || b.name || s} · ${fmt.price(b.c[b.c.length - 1], b.currency)} ${b.currency}`);
        } catch (e) { if (!late()) C.symbol.hint('이 기호의 시세를 받지 못했습니다. 기호가 맞는지 확인해 주세요'); }
      };
      const startLook = () => { const p = learn(normalizeSymbol(cur.symbol)).finally(() => { if (looking === p) looking = null; }); looking = p; };
      // 종목을 바꾸면 이름과 통화도 그 종목의 것으로 바꾼다(사용자가 직접 고친 칸은 건드리지 않는다)
      const onSymbol = () => {
        const s = normalizeSymbol(cur.symbol); if (s === cur._sym) return; cur._sym = s; cur.symbol = s; C.symbol.input.value = s; C.symbol.hint(''); quoteUnit = ''; look++; if (!s) return;
        const known = ctx.nameOf(s); if (!typed.has('name')) { cur.name = known !== s ? known : ''; C.name.input.value = cur.name; } if (!typed.has('currency')) { cur.currency = guessCcy(s); C.currency.input.value = cur.currency; } ccyHint(); startLook();
      };
      const save = async () => {
        hold();   // 종목을 확인하는 사이 다른 화면으로 옮겨도 남게
        // 시장을 모르는 코드와 기호만으로 단위를 알 수 없는 새 종목은, 찾고 있는 답을 잠깐 기다린다(짐작한 단위로 저장하지 않게)
        const typedSym = normalizeSymbol(cur.symbol), code = isKrCode(typedSym); if (code && !looking) startLook();
        if (looking && (code || !fixedUnit(typedSym))) { saveBtn.disabled = true; saveBtn.textContent = '종목 확인 중…'; await Promise.race([looking, pause(LOOK_WAIT)]); saveBtn.disabled = false; saveBtn.textContent = '저장'; }
        if (!alive || myForm !== formNo) { if (!alive) toast('저장하기 전에 다른 화면으로 옮겨 일지에 적지 않았습니다. 일지를 다시 열면 적던 내용이 그대로 있습니다'); return; }
        cur.symbol = normalizeSymbol(cur.symbol); const bad = checkForm(cur, today(), { noExitDate: !isNew && editing.status === 'closed' && !editing.exitDate, was }), c = cleanEntry(cur); for (const k of Object.keys(C)) C[k].say(bad[k] || '');
        const first = Object.keys(C).find((k) => bad[k]); if (first || !c) { if (first) C[first].input.focus(); toast('고칠 칸이 있어 저장하지 않았습니다'); return; }
        // 시세의 단위와 다른 통화이거나 단위를 확인하지 못한 새 종목: 한 번 알리고, 그대로 다시 누르면 저장한다
        const want = quoteUnit || fixedUnit(c.symbol), k = want ? unitFactor(c.currency, want) : 1, key = `${c.symbol}|${c.currency}`, blind = !want && (isNew || was.symbol !== c.symbol || was.currency !== c.currency);
        if ((k !== 1 || blind) && sure !== key && !(c.unitOk && !typed.has('currency'))) {
          sure = key; C.currency.say(blind ? `시세를 받지 못해 값의 단위를 확인하지 못했습니다. 가격 칸의 숫자가 ${unitName(c.currency)} 값이 맞으면 저장을 한 번 더 눌러 주세요` : k == null ? `${josa(c.symbol, '은/는')} ${unitName(want)} 값으로 나옵니다. 통화를 ${want}로 고치거나, 이대로가 맞으면 저장을 한 번 더 눌러 주세요` : `시세는 ${unitName(want)} 값으로 나옵니다. 가격 칸의 숫자도 ${unitName(want)}이면 통화를 ${want}로 고치고, 이대로가 맞으면 저장을 한 번 더 눌러 주세요`);
          C.currency.input.focus(); return;
        }
        if (c.currency === 'GBP' && /\.L$/.test(c.symbol)) c.unitOk = true; else delete c.unitOk;
        editing = null; put([c], '일지에 저장했습니다'); drawForm();
      };
      const saveBtn = button('저장', save, 'primary');
      const exitBox = h('div', { class: 'row' }, nm('exit', '청산가'), dt('exitDate', '닫은 날짜'));
      const onStatus = (v) => { cur.status = v; if (v === 'closed') { if (!cur.exitDate && (isNew || editing.status !== 'closed')) { cur.exitDate = today(); C.exitDate.input.value = cur.exitDate; } } else { cur.exit = null; cur.exitDate = null; C.exit.input.value = ''; C.exitDate.input.value = ''; C.exit.say(''); C.exitDate.say(''); } exitBox.hidden = v !== 'closed'; };
      const count = h('span', { class: 'jr-hint' }), drawCount = () => { const n = (cur.note || '').length; mount(count, `${fmt.int(n)} / ${fmt.int(NOTE_MAX)}자${n > NOTE_MAX ? ` · ${fmt.int(n - NOTE_MAX)}자를 줄여야 저장됩니다` : ''}`); };
      const closing = !!cur._close, closeNote = h('p', { class: 'note', role: 'status' }), memo = h('textarea', { class: 'inp', rows: 2, cols: 64, style: { maxWidth: '100%' }, placeholder: '들어간 근거, 틀릴 수 있는 이유, 끝난 뒤 느낀 점', oninput: (e) => { cur.note = e.target.value; C.note.say(''); drawCount(); } }, cur.note || '');
      C.note = cell('메모', memo); C.note.classList.add('jr-wide'); cur._sym = cur.symbol;
      mount(el.jform, h('div', { class: 'card', style: { background: 'var(--surface-2)' } }, h('div', { class: 'card-b' }, h('b', null, isNew ? '새 항목' : `${closing ? '닫기' : '고치기'}: ${cur.symbol} ${cur.date}`),
        draft ? note(`적다 만 내용을 다시 열었습니다. 아직 일지에 저장되지 않았습니다. 필요 없으면 '그만두기'를 누르세요.`) : null, closing ? closeNote : null,
        h('div', { class: 'row jr-top' }, dt('date', '들어간(적은) 날짜'), txt('symbol', '종목 기호', 110), txt('name', '이름', 130), field('방향', select([['long', SIDE.long], ['short', SIDE.short]], cur.side, (v) => { cur.side = v; C.stop.say(''); C.target.say(''); kept(); })), field('상태', select(Object.entries(STATUS), cur.status, onStatus)), txt('currency', '통화', 76, () => { sure = ''; ccyHint(); }, 'USD')),
        h('div', { class: 'row jr-top' }, nm('entry', '진입가'), nm('stop', '처음 손절가'), nm('target', '목표가'), nm('qty', '수량'), exitBox, txt('tags', '꼬리표 (쉼표로 나눔)', 190, null, '돌파, 실적')),
        C.note, count, h('div', { class: 'row' }, saveBtn, button('그만두기', () => { editing = null; drawForm(); })))));
      for (const t of ['input', 'change']) el.jform.firstChild.addEventListener(t, hold);   // 칸마다의 처리가 cur 를 고친 다음에 온다
      if (closing) { if (cur.exit != null || draft) mount(closeNote, '청산가와 닫은 날짜를 확인한 뒤 저장을 누르세요.'); else fillExit(cur, C, closeNote, () => alive && myForm === formNo && !typed.has('exit') && cur.status === 'closed'); }
      C.symbol.input.addEventListener('change', onSymbol); exitBox.hidden = cur.status !== 'closed' && cur.exit == null; drawCount(); ccyHint(); kept(); if (isNew && !quoteUnit) startLook();
      if (draft) return; if (closing) C.exit.input.focus(); else if (isNew) C.entry.input.focus();   // 다시 연 칸으로는 초점을 옮기지 않는다(화면이 저절로 내려가지 않게)
    };
    // 닫기: 칸을 먼저 열고, 그때의 값을 새로 받아 청산가에 넣는다. 그사이 직접 적었으면 건드리지 않는다. 받지 못하면 앞서 받은 값을 그 시각과 함께, 그것도 없으면 비워 둔다
    const fillExit = async (o, C, closeNote, still) => {
      const tail = ' 실제로 닫은 값과 날짜로 고친 뒤 저장을 누르세요.', unit = o.currency || guessCcy(o.symbol); mount(closeNote, '지금 값을 받는 중입니다. 기다리지 않고 직접 적어도 됩니다.');
      let b = null; try { b = await getBars(o.symbol, '1d', '1mo', { ttl: 10000 }); } catch (e) { /* 아래에서 앞서 받은 값을 본다 */ } if (!still()) { if (alive && closeNote.isConnected) mount(closeNote, '청산가와 닫은 날짜를 확인한 뒤 저장을 누르세요.'); return; }
      const old = quotes.get(o.symbol), x = b && openRow(o, { price: b.c[b.c.length - 1], unit: b.currency }).x, y = x || openRow(o, old).x; if (!y) { mount(closeNote, '지금 값을 넣지 못했습니다. 닫은 값을 직접 넣어 주세요.'); return; }
      o.exit = +y.price.toFixed(digitsOf(y.price, unit)); C.exit.input.value = o.exit;
      const trade = x && !b.live && b.meta && b.meta.regularMarketTime > 0 && !b.meta.quoteTimeKind;
      const basis = trade ? `마지막 체결(현지 ${fmt.at(b.meta.regularMarketTime, b.tz).slice(5)})` : x ? quoteStamp(b).text : '';
      mount(closeNote, x ? `청산가에 ${basis} 기준 가격을 넣었습니다.${trade ? ' 시세는 15~20분 늦을 수 있습니다.' : ''}` : `새 값을 받지 못해 ${clock(old.at)}에 받아 둔 값을 넣었습니다.`, tail);
    };
    // 적던 것이 있으면 다른 항목을 열기 전에 먼저 저장하거나 그만두게 한다
    const busyForm = () => { if (editing == null || !dirty) return false; toast("적던 항목이 있습니다. 먼저 '저장'이나 '그만두기'를 눌러 주세요"); jump(); return true; };
    const edit = (id, closing) => {
      if (busyForm()) return; const o = entries.find((e) => e.id === id); if (!o) { toast('다른 창에서 지운 항목입니다'); drawList(); return; }
      if (!closing) editing = o; else editing = { ...o, status: 'closed', exitDate: today(), _close: true };
      drawForm(); jump();
    };
    // 지우기: 같은 단추를 4초 안에 한 번 더 눌러야 지운다
    const delButton = (id) => { let at = 0; const b = button('지우기', () => { if (Date.now() - at < 4000) { changes.put.delete(id); changes.del.add(id); if (editing && editing.id === id) { editing = null; drawForm(); } const ok = commit(); drawList(); drawOpen(); toast(ok ? '지웠습니다' : NOT_SAVED); return; } at = Date.now(); b.textContent = '정말 지우기'; setTimeout(() => { at = 0; b.textContent = '지우기'; }, 4000); }, 'xs'); return b; };
    const price = (e, v) => (isNum(v) ? fmt.price(v, e.currency || guessCcy(e.symbol)) : '-');
    const jTable = table({ maxHeight: 460, empty: "아직 적은 것이 없습니다. 위의 '새 항목'이나 매매 계획의 '일지에 계획으로 적기'로 시작해 보세요.", sort: { key: 'date', dir: -1 }, rows: [], columns: [
      { key: 'date', label: '날짜', title: '들어간(적은) 날짜', value: (e) => e.date }, { key: 'exitDate', label: '닫은 날짜', value: (e) => e.exitDate, render: (e) => e.exitDate || '-' }, { key: 'symbol', label: '종목', value: (e) => e.symbol, render: (e) => nameCell(e) },
      { key: 'side', label: '방향', render: (e) => tag(e.side === 'long' ? '롱' : '숏', e.side === 'long' ? 1 : -1, SIDE[e.side]) }, { key: 'status', label: '상태', value: (e) => e.status, render: (e) => STATUS[e.status] },
      { key: 'act', label: '고치기·닫기·지우기', render: (e) => h('span', { class: 'nowrap' }, button('고치기', () => edit(e.id, false), 'xs'), ' ', e.status !== 'closed' ? [button('닫기', () => edit(e.id, true), 'xs'), ' ', isNum(e.stop) || isNum(e.target) ? [button('알림', () => setAlerts(e), 'xs'), ' '] : null] : null, delButton(e.id)) },
      { key: 'ccy', label: '단위', render: (e) => h('span', { title: unitName(e.currency) }, e.currency || '-') }, { key: 'entry', label: '진입', align: 'r', render: (e) => price(e, e.entry) }, { key: 'stop', label: '손절', align: 'r', render: (e) => price(e, e.stop) }, { key: 'target', label: '목표', align: 'r', render: (e) => price(e, e.target) }, { key: 'exit', label: '청산', align: 'r', render: (e) => price(e, e.exit) },
      { key: 'qty', label: '수량', align: 'r', render: (e) => (isNum(e.qty) ? fmt.num(e.qty, e.qty % 1 ? 4 : 0) : '-') },
      { key: 'pnl', label: '손익', align: 'r', value: (e) => (e.x.pnl == null ? NaN : e.x.pnl), render: (e) => (e.x.unsure && e.x.per != null ? h('span', { class: 'muted' }, '단위 확인 필요') : e.x.pnl != null ? chg(e.x.pnl, 0, money(e.x.pnl, e.x.ccy)) : e.x.ret != null ? chg(e.x.ret, 2) : '-') },
      { key: 'r', label: 'R', title: '손익 ÷ 처음 정한 위험(진입가와 손절가의 차이)', align: 'r', value: (e) => (e.x.r == null ? NaN : e.x.r), render: (e) => (e.x.r != null ? fmt.num(e.x.r, 2) : e.x.per != null && isNum(e.stop) ? h('span', { title: '손절가가 진입가와 같거나 반대쪽에 있어 처음 위험을 알 수 없습니다' }, '-') : '-') },
      { key: 'note', label: '메모', render: (e) => h('span', { title: e.note || null }, e.tags.map((t) => h('span', { class: 'tag', style: { marginRight: '4px' } }, t)), e.note.length > 34 ? `${e.note.slice(0, 34)}…` : e.note) }] });
    const more = h('div', { class: 'row' }); el.jtable.append(jTable, more);
    const drawTable = () => {
      const byDay = entries.map((e) => ({ ...e, x: entryResult(e) })).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)), cut = !showAll && byDay.length > ROWS;
      jTable.update(cut ? byDay.slice(0, ROWS) : byDay); mount(more, cut ? [h('span', { class: 'muted' }, `날짜가 늦은 ${ROWS}건만 보입니다(모두 ${fmt.int(byDay.length)}건).`), button('모두 보기', () => { showAll = true; drawTable(); }, 'sm')] : null);
    };
    const drawList = () => { drawUnsaved(); drawUnsure(); drawStats(); drawTable(); };

    // 파일로 내려받기·불러오기
    const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
      const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; if (f.size > 6e6) { toast('파일이 너무 큽니다(6MB까지)'); return; }
      let j = null; try { j = JSON.parse(await f.text()); } catch (err) { toast(BAD_FILE); return; }
      const arr = Array.isArray(j) ? j : j && Array.isArray(j.entries) ? j.entries : null, good = arr ? arr.map(cleanEntry).filter(Boolean) : [];
      if (!arr || (arr.length && !good.length)) { toast(BAD_FILE); return; }
      const have = new Set(entries.map((x) => x.id)), same = good.filter((x) => have.has(x.id)).length, bad = arr.length - good.length, long = arr.filter((x) => x && typeof x.note === 'string' && x.note.length > NOTE_MAX).length;
      put(good.reverse(), `불러왔습니다: 새로 ${good.length - same}건, 덮어쓴 것 ${same}건${bad ? `, 모양이 맞지 않아 건너뛴 것 ${bad}건` : ''}${long ? `, 메모가 길어 ${fmt.int(NOTE_MAX)}자까지만 담은 것 ${long}건` : ''}`); } });
    const stamp = () => today().replace(/-/g, '');
    const saveCsv = () => { if (!entries.length) { toast('내려받을 항목이 없습니다'); return; }
      const rows = entries.map((e) => { const x = entryResult(e); return [e.date, e.exitDate || '', e.symbol, e.name, SIDE[e.side], STATUS[e.status], e.currency, e.entry, e.stop, e.target, e.exit, e.qty, x.pnl, x.pnl == null ? '' : x.ccy, x.r == null ? '' : x.r.toFixed(3), e.tags.join(' '), e.note, SOURCE[e.source] || e.source]; });
      download(`매매일지_${stamp()}.csv`, `\ufeff${csv([['날짜', '닫은 날짜', '종목', '이름', '방향', '상태', '값의 단위', '진입가', '손절가', '목표가', '청산가', '수량', '손익', '손익 통화', 'R', '꼬리표', '메모', '적은 곳'], ...rows])}`, 'text/csv;charset=utf-8'); };
    const jButtons = h('div', { class: 'row' }, button('새 항목', () => { if (busyForm()) return; editing = 'new'; drawForm(); }, 'primary'), h('span', { class: 'grow' }), button('CSV 내려받기', saveCsv, 'sm'),
      button('JSON 내려받기', () => { const all = applyChanges(raw, changes); if (!all.length) { toast('내려받을 항목이 없습니다'); return; } download(`매매일지_${stamp()}.json`, JSON.stringify(all, null, 1), 'application/json'); }, 'sm'), button('JSON 불러오기', () => fileIn.click(), 'sm'), fileIn);
    // 다른 창에서 일지를 고치면 목록을 다시 읽는다(적고 있는 칸은 그대로 둔다)
    const onStore = (e) => { if (e.key === `sd:${JOURNAL_KEY}` || e.key === null) { commit(); drawList(); loadQuotes(); } };

    // ---------------------------------------------------------------- ① 매매 계획
    const savedRisk = +store.get('plan:risk', 1), lots = store.get('plan:lot', {}) || {}, lotInfo = lotOf(sym);
    const P = { side: 'long', stopAtr: 2, targetAtr: 3, entry: NaN, stop: NaN, target: NaN, capital: NaN, riskPct: savedRisk > 0 && savedRisk <= 100 ? savedRisk : 1, lot: lots[sym] > 0 ? +lots[sym] : lotInfo.lot }, inp = {};
    let lv = null, unit = '', M = { ccy: '', per: 1 };   // unit: 가격의 단위(펜스, 환율 등). M: 자금·손익의 통화와 그 비율
    const touched = new Set(), fresh = h('div', { class: 'row', hidden: true });   // touched: 직접 고친 가격 칸. fresh: 새 값이 나왔다는 줄
    const rd = (v) => (isNum(v) ? +v.toFixed(digitsOf(v, unit)) : NaN), dirNow = () => (P.side === 'long' ? 1 : -1);
    const fillStop = () => { touched.delete('stop'); P.stop = rd(P.entry - dirNow() * P.stopAtr * lv.atr); }, fillTarget = () => { touched.delete('target'); P.target = rd(P.entry + dirNow() * P.targetAtr * lv.atr); };
    const sync = () => { for (const k of Object.keys(inp)) { inp[k].input.value = isNum(P[k]) ? P[k] : ''; inp[k].say(''); } drawPlan(); };
    const up2 = (v, d) => Math.ceil(+(v * 10 ** d).toFixed(5)) / 10 ** d, down2 = (v, d) => Math.floor(+(v * 10 ** d).toFixed(5)) / 10 ** d;
    // 수량이 0 인 까닭과, 거래 단위 하나가 되려면 무엇이 얼마여야 하는지(셈일 뿐 권유가 아니다)
    const whyZero = (c) => {
      const z = c.zero, d = fmt.priceDigits(c.lotCost, M.ccy), one = `${fmt.num(P.lot, P.lot % 1 ? 4 : 0)}${['CRYPTO', 'FX', 'FUT', 'INDEX'].includes(marketOf(sym)) ? ' 단위' : '주'}`, pd = fmt.priceDigits(z.distance, unit), dist = down2(z.distance, pd);
      return warn(`수량이 0입니다. ${z.byRisk ? `거래 단위 하나(${one})로 들어가 손절하면 ${money(c.lotLoss, M.ccy)}를 잃는데, 한 번에 감수할 금액은 ${money(c.riskAmount, M.ccy)}입니다. ` : ''}${z.byCash ? `거래 단위 하나(${one})의 금액은 ${josa(money(c.lotCost, M.ccy), '으로/로')} 자금보다 큽니다. ` : ''}`,
        `한 단위가 나오는 값은 이렇습니다: 자금 ${money(up2(z.capital, d), M.ccy)} 이상${!z.byCash && z.riskPct != null ? `, 또는 감수할 위험 ${fmt.num(up2(z.riskPct, 2), 2)}% 이상` : ''}${!z.byCash && dist > 0 ? `, 또는 진입가와 손절가의 차이 ${fmt.price(dist, unit)} 이하` : ''}. 셈한 결과일 뿐 그렇게 하라는 뜻이 아닙니다.`);
    };
    const drawPlan = () => {
      if (chart) chart.setConfig({ priceLines: [[P.entry, '--s1', '진입'], [P.stop, '--s2', '손절'], [P.target, '--s3', '목표']].filter((x) => isNum(x[0])).map(([price, color, label]) => ({ price, color, label, scale: true })) });
      const c = planCalc({ ...P, per: M.per }); if (!c) { mount(el.planOut, note(`진입가·손절가·목표가와 자금·감수할 위험·거래 단위를 0보다 큰 값으로 넣어 주세요. 손절가는 진입가와 달라야 합니다.${lv && !isNum(lv.atr) ? ' 이 종목은 봉이 모자라 ATR 참고선을 만들지 못했습니다.' : ''}`)); return; }
      const cash = (v) => money(v, M.ccy), qd = P.lot % 1 ? Math.min(8, (String(P.lot).split('.')[1] || '0000').length) : 0, canSave = c.valid && c.qty > 0;
      const entry = () => cleanEntry({ id: uid(), date: today(), symbol: sym, name: S.name, side: P.side, entry: P.entry, stop: P.stop, target: P.target, exit: null, qty: c.qty, note: `매매 계획: 감수 위험 ${fmt.num(P.riskPct, 2)}%, 손익비 ${fmt.num(c.r, 2)}R`, tags: ['계획'], status: 'plan', source: 'plan', currency: unit, unitOk: unit === 'GBP' });
      const write = button('일지에 계획으로 적기', () => put([entry()], '일지에 계획으로 적었습니다'), 'primary'), bell = button('손절·목표 알림 걸기', async () => { bell.disabled = true; await setAlerts(entry()); bell.disabled = false; }); write.disabled = !canSave; bell.disabled = !c.valid;
      mount(el.planOut, !c.valid ? warn(P.side === 'long' ? '오를 때 이익을 보는 계획이면 손절가 < 진입가 < 목표가 순서여야 합니다.' : '내릴 때 이익을 보는 계획이면 목표가 < 진입가 < 손절가 순서여야 합니다.') : c.zero ? whyZero(c) : null,
        c.capped && !c.zero ? warn('위험 금액으로 계산한 수량을 사려면 자금보다 큰 금액이 필요해, 자금으로 살 수 있는 수량까지로 줄였습니다.') : null,
        h('div', { class: 'stats' }, stat('수량', fmt.num(c.qty, qd), `거래 단위 ${P.lot}`), stat('손익비', `${fmt.num(c.r, 2)} R`, '목표까지 거리 ÷ 손절까지 거리'), stat('손절 때 손실', cash(c.loss), `자금의 ${fmt.pct(c.loss / P.capital, 2)}`), stat('필요 금액', cash(c.value), `자금의 ${fmt.pct(c.value / P.capital, 0)}`)),
        kv([['주당 위험 (진입가와 손절가의 차이)', `${fmt.price(c.risk, unit)} (${fmt.pct(c.risk / P.entry, 2)})`], [`한 번에 감수할 금액 (자금 × ${fmt.num(P.riskPct, 2)}%)`, cash(c.riskAmount)], ['목표가에 닿았을 때 이익', cash(c.gain)], ['손익이 0이 되는 승률 (수수료 제외)', fmt.pct(1 / (1 + c.r), 0), '이 손익비로 같은 거래를 되풀이할 때 본전이 되는 승률 = 1 ÷ (1 + 손익비)']]),
        h('div', { class: 'row' }, write, bell, canSave ? null : h('span', { class: 'muted' }, c.valid ? '수량이 0이라 적을 수 없습니다' : '가격 순서를 먼저 맞춰 주세요')));
    };
    // 오래 거래되지 않은 종목. 종합 판단의 점검표와 같은 기준(비교 지수가 그 뒤로 움직인 날 수까지)으로 본다. 그 자료가 오기 전이나 못 받은 때는 이 종목의 시세만 본다
    const haltBox = h('div', { hidden: true }); let core = null;
    const drawHalt = () => { const halt = (core && core.stop) || tradeStop(bars); haltBox.hidden = !halt;
      mount(haltBox, halt ? warn(`마지막 거래가 ${fmt.date(halt.t, bars.gmtoffset)}입니다(${fmt.int(halt.days)}일 전). 거래가 멈췄거나 상장 폐지 절차에 든 종목일 수 있습니다. 아래 값은 모두 그때의 것이라 지금 이 값에 사고팔 수 있다는 뜻이 아닙니다.${core ? stopPrice(core) : ''}`) : null); };
    const drawPlanIn = () => {
      drawHalt();
      // 0 이하이거나 범위를 벗어난 값은 받지 않고 앞의 값으로 되돌린 뒤, 그 칸 아래에 까닭을 적는다
      const n = (k, label, { width = 104, step = 'any', max = Infinity, hint = null, after = null } = {}) => { const box = cell(label, h('input', { class: 'inp num', type: 'number', min: 0, step, value: isNum(P[k]) ? P[k] : '', style: { width: `${width}px` }, onchange: (e) => { const v = parseFloat(e.target.value);
        if (!(v > 0 && v <= max)) { e.target.value = isNum(P[k]) ? P[k] : ''; box.say(`${max < Infinity ? `0보다 크고 ${max} 이하인` : '0보다 큰'} 숫자를 넣어 주세요. 앞의 값으로 되돌렸습니다`); return; } box.say(''); P[k] = v; if (['entry', 'stop', 'target'].includes(k)) touched.add(k); if (after) after(v); drawPlan(); } }), hint); inp[k] = box; return box; };
      const level = (kind) => (s) => tag(`${kind} ${fmt.price(s.price, unit)} · ${s.touches}번`, 0, '최근 250봉에서 고점·저점이 여러 번 모인 가격대');
      const remember = (key, name) => (v) => { const all = store.get(key, {}) || {}; all[name] = v; store.set(key, all); };
      mount(el.planIn, unit === 'pt' || unit === '%' ? warn('지수와 금리는 그대로 사고팔 수 없습니다. 아래 계산은 1포인트를 돈 1단위로 본 것이니 참고만 하세요.') : /=F$/.test(sym) ? warn('선물 계약 한 건은 상품 여러 단위를 묶은 것입니다. 아래 수량은 계약 수가 아니라 상품의 단위 수입니다.') : M.per > 1 ? note(`가격은 ${unitName(unit)}, 자금과 손익은 ${M.ccy}입니다.`) : null,
        haltBox,
        h('div', { class: 'row jr-top' }, group('방향', segmented([['long', SIDE.long], ['short', SIDE.short]], P.side, (v) => { P.side = v; fillStop(); fillTarget(); sync(); }, '방향')), n('entry', `진입가 (${unit})`), n('stop', '손절가'), n('target', '목표가')), fresh,
        h('div', { class: 'row jr-top' }, n('capital', `자금 (${M.ccy})`, { width: 130, after: remember('plan:capital', M.ccy) }), n('riskPct', '한 번에 감수할 위험 (%)', { max: 100, step: 0.25, width: 90, after: (v) => store.set('plan:risk', v) }), n('lot', '거래 단위', { width: 80, hint: lotInfo.hint, after: remember('plan:lot', sym) }),
          n('stopAtr', '손절 ATR 배수', { step: 0.5, width: 80, after: () => { fillStop(); sync(); } }), n('targetAtr', '목표 ATR 배수', { step: 0.5, width: 80, after: () => { fillTarget(); sync(); } }), button('ATR 참고선으로 채우기', () => { fillStop(); fillTarget(); sync(); }, 'sm')),
        h('div', { class: 'pill-list' }, h('span', { class: 'muted' }, `ATR(14) ${fmt.price(lv.atr, unit)} (${fmt.pct(lv.atr / lv.price, 2)}) · 가까운 가격대`), lv.resistances.slice(0, 3).map(level('저항')), lv.supports.slice(0, 3).map(level('지지')), !lv.resistances.length && !lv.supports.length ? h('span', { class: 'muted' }, '찾지 못함') : null),
        note('ATR(14)는 최근 14봉의 하루 평균 변동 폭입니다.'));
    };
    // 새 시세가 오면(위쪽 시세 줄과 같은 때) 계획도 그 값으로 맞춘다. 가격 칸을 직접 고쳤거나 칸에 적는 중이면 그대로 두고, 새 값과 단추만 보여 준다.
    // 진입가만 바꾸면 손절·목표와 수량이 옛 값에 남으므로 늘 함께 다시 채운다
    const refill = async (b1) => {
      let b = freshTail(bars, b1); if (!b) { try { b = await ctx.daily('1y'); } catch (e) { return; } if (!alive) return; }
      bars = b; lv = riskLevels(bars, { stopAtr: P.stopAtr, targetAtr: P.targetAtr }); touched.clear(); P.entry = rd(lv.price); fillStop(); fillTarget(); fresh.hidden = true; chart.setData(bars, { keepView: true }); drawPlanIn(); drawPlan();
    };
    const onQuote = (q) => {
      if (!alive || !lv || !chart || q.symbol !== sym || !q.bars || q.bars.currency !== bars.currency) return; const px = rd(q.price); if (!isNum(px) || (px === rd(lv.price) && q.bars.lastTime === bars.lastTime)) return;
      if (!touched.size && !el.planIn.contains(document.activeElement)) { refill(q.bars); return; }
      if (px === P.entry) { fresh.hidden = true; return; }
      mount(fresh, h('span', { class: 'muted' }, `새 시세 ${fmt.price(px, unit)} (${quoteStamp(q.bars).text})`), button('이 값으로 다시 채우기', () => { refill(q.bars); if (inp.entry) inp.entry.input.focus(); }, 'xs')); fresh.hidden = false;
    };
    const offQuote = ctx.onQuote(onQuote);
    fill(el.planIn, async () => {
      bars = await ctx.daily('1y'); if (!alive) return null;
      unit = bars.currency || guessCcy(sym); M = { ccy: bars.money || moneyOf(unit).ccy, per: moneyOf(unit).per }; lv = riskLevels(bars, { stopAtr: P.stopAtr, targetAtr: P.targetAtr });
      P.capital = savedCapital(store.get('plan:capital', {}), unit === 'pt' || unit === '%' ? M.ccy : unit); P.entry = rd(lv.price); fillStop(); fillTarget();
      chart = new FinChart(chartBox); chart.setConfig({ currency: unit, label: `${S.name} 일봉 1년` }); chart.setData(bars); chart.fit(120);
      setTimeout(() => { if (alive) { drawPlanIn(); drawPlan(); } }, 0);
      loadCore(ctx).then((a) => { if (alive && a.symbol === sym) { core = a; drawHalt(); } }).catch(() => {});
      return null;
    });

    // ---------------------------------------------------------------- ② 점검표
    let day = today(), dayRow = null;   // dayRow: 날짜가 바뀌었을 때 고칠 것들
    const drawChecks = () => {
      const read = () => store.get('checks', {}) || {}, cur = { ...(read()[day] || {}) }, total = CHECKS.reduce((s, g) => s + g[2].length, 0), sumEl = h('span', { class: 'muted' }), part = {};
      // 체크할 때 목록을 새로 만들지 않고 셈만 고쳐 적는다(자판 초점이 그대로 남는다)
      const count = () => { mount(sumEl, `${Object.values(cur).filter(Boolean).length} / ${total} 확인${day === today() ? ' · 오늘' : ''}`); for (const [id, , items] of CHECKS) mount(part[id], `${items.filter((_, i) => cur[`${id}:${i}`]).length}/${items.length}`); };
      const setCheck = (k, v) => { watchDay(); if (v) cur[k] = true; else delete cur[k]; const a = read(); a[day] = { ...(a[day] || {}), [k]: v }; if (!v) delete a[day][k]; const keys = Object.keys(a).sort(); while (keys.length > 120) delete a[keys.shift()]; if (!store.set('checks', a)) toast('점검표를 저장하지 못했습니다'); count(); };
      const line = (id, t, i) => { const el1 = checkLine(t, !!cur[`${id}:${i}`], (v) => setCheck(`${id}:${i}`, v)); return id === 'pre' && i === 1 ? h('div', null, el1, h('a', { class: 'jr-link', href: `#/macro/${encodeURIComponent(sym)}`, onclick: () => { ctx.shared.macroFocus = 'calendar'; } }, '거시 지표에서 발표 일정 보기')) : el1; };
      const seen = today(), dateIn = h('input', { class: 'inp', type: 'date', value: day, max: today(), onchange: (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { day = e.target.value; drawChecks(); } } }), msg = h('div', { class: 'row', role: 'status' }), wipe = button(seen === day ? '오늘 것 지우기' : '이 날짜 것 지우기', () => { const a = read(); delete a[day]; const ok = store.set('checks', a); drawChecks(); toast(ok ? '점검표를 비웠습니다' : '점검표를 저장하지 못했습니다'); }, 'sm');
      dayRow = { seen, count, msg, dateIn, wipe };
      mount(el.checks, h('div', { class: 'row' }, field('날짜', dateIn), sumEl, h('span', { class: 'grow' }), wipe), msg,
        h('div', { class: 'grid g-auto' }, CHECKS.map(([id, title, items]) => h('div', { class: 'col' }, h('b', null, `${title} `, (part[id] = h('span', { class: 'muted' }))), items.map((t, i) => line(id, t, i))))),
        note('체크한 내용은 날짜별로 이 브라우저에 남습니다(최근 120일). 항목은 스스로 점검하기 위한 질문이며 무엇을 사거나 팔라는 뜻이 아닙니다.'));
      count();
    };
    // 켜 둔 채 자정을 넘겼을 때. 점검표를 저절로 바꾸지는 않는다: 미국 장은 한국의 밤 사이에 열려 있어, 같은 장의 점검이 두 날짜로 갈린다. 날짜가 바뀐 것을 알리고 고르게 한다
    const watchDay = () => {
      const now = today(); if (!alive || !dayRow || now === dayRow.seen) return; dayRow.seen = now; dayRow.dateIn.max = now; dayRow.count(); if (day === now) { mount(dayRow.msg); return; } dayRow.wipe.textContent = '이 날짜 것 지우기';
      mount(dayRow.msg, h('span', null, h('b', null, `날짜가 ${now.slice(5)}로 바뀌었습니다. `), `지금 보이는 것은 ${day.slice(5)} 점검표이고, 체크하면 ${day.slice(5)}에 적힙니다.`), button('오늘 점검표 열기', () => { day = today(); drawChecks(); }, 'sm'));
    };
    const dayTimer = setInterval(watchDay, 30000); document.addEventListener('visibilitychange', watchDay);

    root.append(h('div', { class: 'view-h' }, h('h2', null, '일지·점검표'), h('span', { class: 'sub' }, `${symbolTitle(S)} 매매 계획과, 모든 종목의 점검표·일지`)),
      note('이 브라우저에만 저장됩니다. 브라우저 자료를 지우면 사라지니 내려받아 두세요. 다른 컴퓨터나 다른 브라우저와는 저절로 맞춰지지 않습니다.'),
      h('div', { class: 'grid g2', style: { marginTop: '8px' } },
        card(head('매매 계획', `${S.name} · 일봉 1년 기준`), el.planIn, el.planOut, chartBox, note('참고선(ATR 배수, 지지·저항)은 정해진 계산 규칙의 결과이지 권유가 아닙니다. 수량 = (자금 × 감수할 위험 %) ÷ (진입가와 손절가의 차이). 수수료·세금·슬리피지(주문한 값과 실제 체결된 값의 차이)는 넣지 않았습니다.')),
        card(head('점검표', '날짜별로 기억'), el.checks)),
      h('div', { style: { marginTop: '12px' } }, card(head('매매 일지', '계획 · 보유 중 · 닫음'), el.unsaved, el.unsure, el.jstats, el.jopen, jButtons, el.jform, el.jtable)));
    drawChecks(); drawList(); loadQuotes(); window.addEventListener('storage', onStore);
    // 적다 만 항목이 있으면 그대로 다시 연다. 고치던 항목이 그사이 지워졌으면 새 항목으로 연다
    const draft = readDraft(); if (draft) { const o = draft.id && entries.find((e) => e.id === draft.id); if (draft.id && !o) { draft.cur.id = uid(); draft.id = null; } editing = o || 'new'; drawForm(draft); }
    return () => { alive = false; offQuote(); clearInterval(dayTimer); document.removeEventListener('visibilitychange', watchDay); window.removeEventListener('storage', onStore); if (chart) chart.destroy(); };
  },
};
