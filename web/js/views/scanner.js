// 브리핑·스캐너: 관심 종목을 한꺼번에 훑어 표로 보여 주고, 시장·경제 발표·뉴스·일지까지 모아 하루 보고서를 만든다(내용은 lib/report.js 의 buildReport).
// 메신저·메일로 보내는 기능은 없다(계정 연결이 필요). 글을 복사하거나 내려받아 직접 보낸다.
// 그 아래에 조건 알림과 미국 실적 발표 달력(앞으로 2주, 나스닥 공개 자료)이 있다.
// 두 번째 갈래 '시장에서 찾기'(screener.js)는 관심 목록에 없는 종목까지 찾는다. 처음 열 때만 시장 목록을 받는다.
import { h, mount, fmt, card, note, table, chg, tag, fill, isNum, button, segmented, select, checkbox, copyText, download, toast, store } from '../ui/dom.js';
import { spark } from '../ui/plots.js';
import { apiGet, getBars, getSpark, getNews, getEarningsCalendar, getEconCalendar, isUsListed, marketName, newsQuery, mapLimit, INDEXES, searchSymbols } from '../data/api.js';
import { watchScan, watchRow, emptyReason, groupOf, GROUP_NAME, ROUNDED_TEXT, REPORT_MACRO, quotesOf, lastQuote, newsTargets, earningsPast, buildReport, reportText, cleanBriefs, addBrief } from '../lib/report.js';
import { tidyNewsQuery } from '../lib/analysis.js';
import { readJournal } from '../lib/journal.js';
import { alertCard } from './alertcard.js';
import { screener } from './screener.js';
import * as OW from '../lib/ownership.js';

const GROUPS = [['all', '전체'], ...Object.entries(GROUP_NAME)];
const FILTERS = [['all', '꼬리표 전체'], ['bull', '강세 꼬리표가 붙은 종목'], ['bear', '약세 꼬리표가 붙은 종목'], ['break', '돌파·신고가'], ['hot', '과열·과매도'], ['squeeze', '변동성 수축'], ['vol', '거래량 평소의 1.5배 이상']];
const SORTS = ['name', 'price', 'chg', 'tags', 'ret5', 'ret20', 'rsi', 'vsMa20', 'pos52', 'volRatio', 'techScore'];   // 정렬할 수 있는 칸. 저장해 둔 정렬이 여기 없으면 처음 정렬로
const CAL_TOP = 8;   // 실적 달력에서 날짜마다 먼저 보여 주는 곳 수(관심 종목은 이와 따로 모두 보여 준다)
const clip = (text) => h('span', { title: text, style: { display: 'inline-block', maxWidth: 'clamp(140px, calc(100vw - 870px), 340px)', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'bottom' } }, text);   // 긴 이름은 화면 너비에 맞춰 자르고, 마우스를 올리면 다 보인다
const hhmm = (ms) => new Date(ms).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
const passes = (r, f) => f === 'all' || (f === 'bull' && r.tags.some((t) => t.dir > 0)) || (f === 'bear' && r.tags.some((t) => t.dir < 0)) || (f === 'break' && r.tags.some((t) => /돌파|신고가/.test(t.text)))
  || (f === 'hot' && r.tags.some((t) => /과열|과매도/.test(t.text))) || (f === 'squeeze' && r.tags.some((t) => /수축/.test(t.text))) || (f === 'vol' && r.volRatio >= 1.5);

// 보고서의 한 조각을 화면에 놓는다. 글로 만들 때는 같은 조각을 lib/report.js 의 reportText 가 쓴다
const piece = (x) => (typeof x === 'string' ? x : x.sym ? h('a', { class: 'rep-sym', href: `#/chart/${encodeURIComponent(x.sym)}`, title: `${x.sym} 차트 보기` }, x.name || x.sym, x.name && x.name !== x.sym ? h('span', { class: 'muted' }, ` ${x.sym}`) : null)
  : x.tag ? tag(x.tag, x.dir) : 'v' in x ? chg(x.v, x.d == null ? 2 : x.d) : /^https?:\/\//.test(x.href || '') ? h('a', { href: x.href, target: '_blank', rel: 'noopener noreferrer' }, x.text) : x.text);
const section = (s, lost) => h('section', { class: s.own ? 'own' : '' }, h('h4', null, s.title),
  s.lines.length ? h('ul', null, s.lines.map((l) => h('li', { class: l.sub ? 'sub' : '' }, l.parts.map(piece)))) : s.wait ? null : h('div', { class: 'muted' }, s.empty),
  s.wait ? h('div', { class: 'muted' }, '받는 중…') : null, lost && lost.length ? note(`지금 값과 견주지 못한 종목: ${lost.join(', ')}`) : null, note(s.note));
const TABS = [['watch', '관심 종목'], ['market', '시장에서 찾기']], TAB_SUB = { watch: '관심 종목을 일봉으로 한꺼번에 훑습니다. 행을 누르면 그 종목의 차트로 갑니다.', market: '미국과 한국의 상장 종목을 조건으로 거르고 줄을 세웁니다.' };
let tabNow = 'watch';   // 차트에 다녀와도 보던 갈래로 돌아온다(창을 새로 열면 관심 종목부터)
let lastReport = null;   // 만든 보고서. 다른 보기에 다녀와도 다시 만들지 않는다

export default {
  id: 'scanner', title: '브리핑·스캐너', uses: [],
  async render(root, ctx) {
    const st = store.get('scanner', { group: 'all', filter: 'all', auto: true });
    let alive = true, timer = null, drawTimer = null, seen = '';
    const save = () => store.set('scanner', st);
    const alertsUi = alertCard(ctx);
    const status = h('span', { class: 'muted' }), addBox = h('div', { class: 'row' }), found = h('div', { class: 'pill-list' });

    const scan = watchScan({ list: () => ctx.watch.list(),
      // 2년치를 받는다: 52주 신고가·신저가 신호는 앞선 1년이 다 있어야 나므로 1년치만 받으면 거의 빠진다. '52주 위치'는 quickScan 이 마지막 1년만 본다
      get: async (w, force) => { const r = watchRow(w.symbol, await getBars(w.symbol, '1d', '2y', { force })); if (!r) throw new Error('일봉이 30개가 안 돼 셈할 수 없습니다(상장한 지 얼마 안 됨)'); return r; },
      onChange: (what) => { drawStatus(); if (what === 'done') { redraw(); autoReport(); } else if (what === 'count' && !scan.rows().length) redraw(); else if (what === 'row' && !drawTimer) drawTimer = setTimeout(redraw, 400); } });   // 온 것부터 채우되 한 종목마다 다시 그리지는 않는다
    function redraw() { clearTimeout(drawTimer); drawTimer = null; if (!alive) return; drawTable(); drawReport(); }

    // 표는 한 번만 만들고 줄만 바꾼다. 그래야 고른 정렬과 스크롤 위치가 5분마다 새로 받을 때나 종목을 뺄 때 그대로 남는다
    const emptyEl = h('span'), remove = (e, r) => {
      e.stopPropagation(); const at = [...tbl.querySelectorAll('tbody button')].indexOf(e.currentTarget);
      ctx.watch.remove(r.symbol); listChanged();
      const left = tbl.querySelectorAll('tbody button'), next = left[Math.min(at, left.length - 1)]; if (next) next.focus({ preventScroll: true });   // 자판으로 이어서 뺄 수 있게
    };
    const tbl = table({
      rows: [], sort: st.sort && SORTS.includes(st.sort.key) && Math.abs(st.sort.dir) === 1 ? st.sort : { key: 'chg', dir: -1 }, maxHeight: 620, empty: emptyEl, onRow: (r) => ctx.go('chart', r.symbol),
      columns: [
        { key: 'name', label: '종목', value: (r) => r.name, render: (r) => h('span', null, r.name, ' ', h('span', { class: 'muted' }, `${r.symbol} · ${marketName(r.symbol)}`), r.rounded ? [' ', tag('값이 너무 작음', 0, ROUNDED_TEXT)] : null, r.gap && isNum(r.chg) ? [' ', tag('이틀 이상의 변화', 0, '앞 거래일의 값이 빠져, 하루 등락이 이틀 이상의 변화입니다')] : null, r.old ? [' ', tag(`${hhmm(r.old)}에 받은 값`, 0, '이번에는 새로 받지 못해 전에 받은 값을 보여 줍니다')] : null) },
        { key: 'sp', label: '3개월', render: (r) => spark(r.c.slice(-63), { w: 70, h: 24 }) },
        { key: 'price', label: '현재가', align: 'r', value: (r) => r.price, render: (r) => fmt.price(r.price, r.currency) },
        { key: 'chg', label: '하루', align: 'r', value: (r) => r.chg, render: (r) => chg(r.chg), title: '마지막 거래일의 값을 그 앞 거래일의 종가와 견준 등락' },
        { key: 'tags', label: '꼬리표', value: (r) => r.tags.reduce((a, t) => a + t.dir, 0), title: '누르면 강세 꼬리표가 많은 순으로 정렬', render: (r) => h('span', { class: 'pill-list', style: { minWidth: r.tags.length ? '190px' : null, maxWidth: '250px' } }, r.tags.length ? r.tags.slice(0, 4).map((t) => tag(t.text, t.dir)) : h('span', { class: 'muted' }, '-')) },
        { key: 'ret5', label: '5일', align: 'r', value: (r) => r.ret5, render: (r) => chg(r.ret5, 1) },
        { key: 'ret20', label: '20일', align: 'r', value: (r) => r.ret20, render: (r) => chg(r.ret20, 1) },
        { key: 'rsi', label: 'RSI', align: 'r', value: (r) => r.rsi, render: (r) => fmt.num(r.rsi, 0), title: 'RSI(14). 흔히 70 이상을 과열, 30 이하를 과매도로 읽습니다' },
        { key: 'vsMa20', label: '20일선 대비', align: 'r', value: (r) => r.vsMa20, render: (r) => fmt.spct(r.vsMa20, 1) },
        { key: 'pos52', label: '52주 위치', align: 'r', value: (r) => r.pos52, render: (r) => fmt.pct(r.pos52, 0), title: '최근 1년 최저가를 0%, 최고가를 100%로 본 현재 위치. 상장한 지 1년이 안 된 종목은 비워 둡니다' },
        { key: 'volRatio', label: '거래량 배수', align: 'r', value: (r) => r.volRatio, render: (r) => (isNum(r.volRatio) ? `${fmt.num(r.volRatio, 1)}배` : '-'), title: '마지막 거래일 거래량 ÷ 20일 평균. 장중에는 하루가 다 차지 않아 작게 나옵니다' },
        { key: 'techScore', label: '기술 점수', align: 'r', value: (r) => r.techScore, render: (r) => (isNum(r.techScore) ? `${r.techScore > 0 ? '+' : ''}${r.techScore.toFixed(2)}` : '-'), title: '기술 지표 근거의 가중 평균. -1(모두 약세) ~ +1(모두 강세)' },
        { key: 'x', label: '', render: (r) => h('button', { class: 'btn xs ghost', type: 'button', title: '관심 종목에서 빼기', 'aria-label': `${r.name} 관심 종목에서 빼기`, onclick: (e) => remove(e, r) }, '빼기') },
      ],
    });
    // 고른 정렬은 차트에 다녀와도 남긴다. 표가 정렬을 알려 주지 않아, 머리글을 누른 뒤 표에 적힌 것을 읽는다
    tbl.addEventListener('click', (e) => { if (!e.target.closest('.th-btn')) return;
      const th = tbl.querySelector('th[aria-sort="ascending"],th[aria-sort="descending"]'); if (th) { st.sort = { key: th.querySelector('.th-btn').dataset.key, dir: th.getAttribute('aria-sort') === 'ascending' ? 1 : -1 }; save(); } });
    const whyEmpty = () => emptyReason({ listed: ctx.watch.list().length, rows: scan.rows().length, failed: scan.failed(), waiting: scan.waiting(), loadedAt: scan.at(), busy: scan.busy() });
    const drawTable = () => {
      const why = whyEmpty(), top = tbl.scrollTop, left = tbl.scrollLeft;
      mount(emptyEl, why.text, why.kind === 'failed' ? [' ', button('다시 받기', () => load(true), 'sm')] : null);
      tbl.update(scan.rows().filter((r) => (st.group === 'all' || groupOf(r.symbol) === st.group) && passes(r, st.filter)));
      tbl.scrollTop = top; tbl.scrollLeft = left;
    };
    function drawStatus() {
      if (!alive) return;
      if (scan.busy()) { const p = scan.progress(); mount(status, `${p.done} / ${p.total} 받는 중…`); return; }
      const rows = scan.rows(), bad = scan.failed(), newest = Math.max(...rows.map((r) => r.last || 0));
      const got = rows.some((r) => !r.old) ? `받은 시각 ${hhmm(scan.at())}` : bad.length ? `${hhmm(scan.at())}에 새로 받지 못했습니다${rows.length ? '. 표는 전에 받은 값입니다' : ''}` : '';
      mount(status, [`${rows.length}개 종목`, got, newest > 0 && isNum(newest) ? `가장 최근 시세 시각 ${fmt.ago(newest)}` : ''].filter(Boolean).join(' · '),
        bad.length ? h('span', { title: bad.map((f) => `${f.symbol}: ${f.error}`).join('\n') }, ` · 받지 못함 ${bad.length}개(${bad.slice(0, 5).map((f) => f.name || f.symbol).join(', ')}${bad.length > 5 ? ` 밖 ${bad.length - 5}개` : ''})`) : null);
    }
    // 관심 목록이 바뀌었다: 표에서 바로 빼고, 새로 들어온 종목만 따로 받는다
    const listKey = () => ctx.watch.list().map((w) => w.symbol).join(',');
    function listChanged() { seen = listKey(); drawStatus(); redraw(); scan.sync(); syncCal(); }

    // ---- 하루 보고서. 그날 처음 이 보기를 열면 표가 다 채워진 뒤 저절로 만들고, 그 뒤로는 '새로 만들기'를 누를 때만 다시 만든다(읽는 동안 내용이 바뀌지 않게)
    const repBox = h('div'), repStatus = h('span', { class: 'muted', role: 'status' }); let making = false, withOwn = false;
    const today = () => OW.localIso(), usWatch = () => ctx.watch.list().filter((w) => isUsListed(w.symbol));
    const repNew = button('새로 만들기', () => { if (scan.rows().length) makeReport(true); else load(true); }, 'sm primary'), repOut = [
      button('글 복사', () => copyText(reportText(lastReport, { own: withOwn, md: false })), 'sm'),
      button('파일로 내려받기(.txt)', () => download(`하루보고서_${lastReport.day}.txt`, reportText(lastReport, { own: withOwn, md: false })), 'sm'),
      button('파일로 내려받기(.md)', () => download(`하루보고서_${lastReport.day}.md`, reportText(lastReport, { own: withOwn }), 'text/markdown;charset=utf-8'), 'sm'),
      button('인쇄·PDF', () => printReport(), 'sm')];
    const repCard = card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '하루 보고서'), h('span', { class: 'sub' }, '시장, 경제 발표, 관심 종목, 뉴스, 내 보유·계획을 한 장에 모읍니다')),
      h('div', { class: 'row rep-tools' }, repNew, repOut, checkbox('글·파일·인쇄에 내 보유와 계획도 넣기', false, (v) => { withOwn = v; repCard.classList.toggle('with-own', v); }), repStatus), repBox,
      h('div', { class: 'rep-tools' }, note('내 보유와 계획은 화면에만 보이고, 위의 칸을 켜야 복사·내려받기·인쇄에 들어갑니다. 메신저나 메일로 저절로 보내는 기능은 없습니다. 이 브라우저에는 날짜별 종가와 꼬리표만 30일치 남기고, 다음 보고서와 견주는 데 씁니다.')));
    repCard.classList.add('report');
    // 인쇄할 때 이 카드만 남긴다(style.css 의 scanner 묶음). 인쇄 창이 닫히면 되돌린다
    const offPrint = () => document.body.classList.remove('print-report');
    function printReport() { document.body.classList.add('print-report'); window.addEventListener('afterprint', offPrint, { once: true }); window.print(); }
    function drawReport(rep = lastReport) {
      for (const b of repOut) b.disabled = !lastReport || making;
      repNew.disabled = making || scan.busy();
      if (!rep) { const why = scan.rows().length ? null : whyEmpty(); mount(repBox, note(why && why.kind !== 'loading' ? '표에 종목이 없어 보고서를 만들지 못했습니다.' : '표가 다 채워지면 보고서를 만듭니다.')); return; }
      mount(repBox, h('div', { class: 'rep-h' }, h('b', null, rep.title), ' ', h('span', { class: 'muted' }, rep.stamp)),
        h('div', { class: 'rep' }, rep.sections.map((s) => section(s, s.own ? rep.ownMissing : null))),
        rep.missing.length ? note(h('b', null, '빠진 것 '), rep.missing.join(' · ')) : null, rep.foot.map((t) => note(t)));
    }
    // 그날 처음이면 뉴스까지 받는다. 같은 날 다시 열었으면 뉴스를 뺀 나머지로 만든다(뉴스 검색을 되풀이하지 않으려고)
    function autoReport() { if (scan.rows().length && !making && (!lastReport || lastReport.day !== today())) makeReport(cleanBriefs(store.get('briefs', null)).made !== today()); }
    async function makeReport(withNews) {
      if (making || !alive) return; making = true;
      const now = Date.now(), rows = scan.rows(), watch = usWatch(), journal = readJournal(), here = new Set(rows.map((r) => r.symbol)), away = [...new Set(journal.filter((e) => e.status !== 'closed').map((e) => e.symbol))].filter((s) => !here.has(s));
      const src = { now, rows, failed: scan.failed(), watch, journal, prev: store.get('briefs', null), news: withNews ? undefined : 'skip' };
      const show = () => { if (alive) drawReport(buildReport(src)); }, or = (p) => p.catch(() => null), say = (t) => { if (alive) mount(repStatus, t); };
      say('보고서를 만드는 중…'); show();
      try {
        await Promise.all([
          or(getSpark([...INDEXES, ...REPORT_MACRO].map((x) => x.symbol), '1d', '1mo')).then((r) => { src.idx = r && quotesOf(INDEXES, r.items); src.macro = r && quotesOf(REPORT_MACRO, r.items); show(); }),
          or(getEconCalendar()).then((r) => { src.cal = r; show(); }),
          (watch.length ? or(getEarningsCalendar(10, watch.map((w) => w.symbol))) : Promise.resolve({ days: [] })).then((r) => { src.earnings = r; show(); }),
          mapLimit(away, 3, async (s) => lastQuote(s, await getBars(s, '1d', '1mo'))).then((r) => { src.quotes = r.filter((q) => !q.error); if (away.length) show(); }),
        ]);
        if (withNews && alive) {
          const want = newsTargets(rows), got = [];
          await mapLimit(want, 2, async (r) => { if (!alive) return; const q = tidyNewsQuery(newsQuery(r.symbol, r.name)), x = { symbol: r.symbol, name: r.name, chg: r.chg };
            try { got.push({ ...x, items: (await getNews(q.q, q.lang)).items }); } catch (e) { got.push({ ...x, error: e.message }); } say(`뉴스 ${got.length} / ${want.length} 받는 중…`); });
          src.news = want.map((r) => got.find((x) => x.symbol === r.symbol));
        }
        if (!alive) return;   // 도중에 떠났으면 남기지 않는다. 다음에 열 때 다시 만든다
        lastReport = buildReport(src); say('');
        const was = store.get('briefs', null), noNews = Array.isArray(src.news) && src.news.length > 0 && src.news.every((x) => x.error);   // 뉴스를 하나도 못 받았으면 그날 만든 것으로 치지 않는다(다음에 열 때 다시 받게)
        store.set('briefs', addBrief(was, rows, noNews ? cleanBriefs(was).made : lastReport.day));
      } catch (e) { console.error(e); say(`보고서를 만들지 못했습니다: ${e.message}`); } finally { making = false; if (alive) drawReport(); }
    }

    // ---- 미국 실적 발표 달력(앞으로 2주). 관심 종목 훑기와 따로 받는다: 늦거나 실패해도 위 표는 그대로다.
    const calBox = h('div', { class: 'col' }), calOpen = new Set(); let calKey = null;
    const calTime = (t) => (t === 'pre' || t === 'after' ? OW.calTimeKo(t) : '시간 미정');
    const dayName = (d) => `${d.slice(5)} (${OW.weekdayKo(d)})`;
    const calBody = (c) => {
      const watch = usWatch(), by = new Map(watch.map((w) => [OW.normSym(w.symbol), w])), days = OW.calendarDays(c), rg = OW.calendarRange(c), ev = OW.watchEvents(c, watch.map((w) => w.symbol));
      const total = days.reduce((s, d) => s + (d.count || 0), 0), mine = (r) => by.get(OW.normSym(r.symbol));
      // 날짜마다: 관심 종목 → 시가총액 큰 순 CAL_TOP 곳 → (펼쳤으면) 나머지 → 펼치기·접기 줄
      const build = () => { const list = [];
        for (const d of days) {
          const sp = OW.splitDay(d.rows, by.keys(), CAL_TOP), open = calOpen.has(d.date), shown = [...sp.watch.map((r) => ({ ...r, watch: true })), ...sp.top, ...(open ? sp.rest : [])];
          if (!shown.length) list.push({ kind: 'info', date: d.date, count: d.count, first: true, text: d.count === null ? '이 날짜는 받지 못했습니다' : '발표 예정 없음' });
          shown.forEach((r, i) => list.push({ kind: 'row', date: d.date, count: d.count, first: i === 0, ...r }));
          if (sp.rest.length) list.push({ kind: 'more', date: d.date, hidden: sp.rest.length, open });
        }
        return list; };
      const only = (r, f) => (r.kind === 'row' ? f(r) : '');
      const tbl = table({ rows: build(), maxHeight: 560, empty: '달력이 비어 있습니다', rowClass: (r) => (r.watch ? 'sel' : ''),
        onRow: (r) => { if (r.kind === 'more') { if (calOpen.has(r.date)) calOpen.delete(r.date); else calOpen.add(r.date); tbl.update(build()); } else if (r.kind === 'row') ctx.go('valuation', r.watch && mine(r) ? mine(r).symbol : OW.yahooSym(r.symbol)); },
        columns: [
          { key: 'date', label: '날짜', render: (r) => (r.first ? h('span', null, h('b', null, dayName(r.date)), isNum(r.count) ? h('span', { class: 'muted' }, ` ${fmt.int(r.count)}곳`) : null) : '') },
          { key: 'time', label: '시간', render: (r) => only(r, (x) => OW.calTimeKo(x.time)), title: '장 전: 정규장이 열리기 전 · 장 뒤: 정규장이 끝난 뒤 · 미정: 출처에 시간이 없음' },
          { key: 'symbol', label: '종목', render: (r) => only(r, (x) => (x.watch ? h('span', null, h('b', null, x.symbol), ' ', tag('관심', 0)) : x.symbol)) },
          { key: 'name', label: '이름', render: (r) => (r.kind === 'more' ? h('span', { class: 'muted' }, r.open ? `시가총액 큰 순 ${CAL_TOP}곳만 보기 ▴` : `나머지 ${fmt.int(r.hidden)}곳 더 보기 ▾`) : r.kind === 'info' ? h('span', { class: 'muted' }, r.text) : clip(r.watch && mine(r) && mine(r).name && mine(r).name !== r.name ? `${mine(r).name} · ${r.name}` : r.name)) },
          { key: 'marketCap', label: '시가총액 (USD)', align: 'r', render: (r) => only(r, (x) => fmt.compact(x.marketCap)) },
          { key: 'epsForecast', label: '예상 주당순이익', align: 'r', render: (r) => only(r, (x) => h('span', { title: x.fiscalQuarter ? `발표할 분기(끝나는 달): ${OW.monthLabel(OW.monthIndex(x.fiscalQuarter))}` : null }, fmt.num(x.epsForecast, 2))), title: '이번에 발표할 분기의 예상치(나스닥 표기). 마우스를 올리면 어느 분기인지' },
          { key: 'estimates', label: '예상치 수', align: 'r', render: (r) => only(r, (x) => (isNum(x.estimates) ? `${fmt.int(x.estimates)}개` : '-')) },
          { key: 'lastYearEps', label: '작년 같은 분기', align: 'r', title: '작년 같은 분기에 발표한 주당순이익(마우스를 올리면 그때의 발표일)', render: (r) => only(r, (x) => h('span', { title: x.lastYearDate ? `작년 발표일 ${x.lastYearDate}` : null }, fmt.num(x.lastYearEps, 2))) },
        ] });
      return [
        ev.length ? h('div', { class: 'pill-list', style: { alignItems: 'center' } }, h('span', { class: 'b' }, '관심 종목의 발표 예정'), ev.map((e) => { const w = by.get(OW.normSym(e.symbol)) || { symbol: OW.yahooSym(e.symbol), name: e.name };
          return h('button', { class: 'btn xs', type: 'button', title: '이 종목의 가치평가 보기로 가기', onclick: () => ctx.go('valuation', w.symbol) }, `${dayName(e.date)} ${calTime(e.time)}${earningsPast(e, Date.now() / 1000) ? '(지남)' : ''} · ${w.name} (${w.symbol})`); }))
          : h('div', { class: 'muted' }, watch.length ? `관심 종목 가운데 미국 상장 ${watch.length}개는 앞으로 2주 달력(${rg.from} ~ ${rg.to})에 없습니다.` : '관심 종목에 미국 상장 종목이 없어 시가총액 큰 순으로만 보여 줍니다.'),
        rg.missing.length ? h('div', { class: 'row' }, note(`달력 ${rg.days}일 가운데 ${rg.missing.length}일치(${rg.missing.map((d) => d.slice(5)).join(', ')})는 받지 못했습니다.`), button('다시 받기', () => loadCal(true), 'sm')) : null,
        tbl,
        note(`${rg.from} ~ ${rg.to} (미국 동부 기준 평일 ${rg.days}일) 동안 발표 예정 ${fmt.int(total)}곳. 날짜마다 관심 종목을 먼저, 그다음 시가총액 큰 순 ${CAL_TOP}곳을 보여 주고 ‘더 보기’ 줄을 누르면 그 날의 나머지를 폅니다. 종목 줄을 누르면 그 종목의 가치평가 보기로 갑니다.`),
        note(`출처: ${c.source || '나스닥 공개 실적 달력 (비공식)'}. 하루에 시가총액 큰 순 120곳까지만 받고(관심 종목은 그 밖이어도 받습니다), 발표일과 시간은 회사가 바꿀 수 있습니다. 빈칸(-)은 출처에 값이 없는 것입니다.`)];
    };
    function loadCal(force = false) {
      const syms = usWatch().map((w) => w.symbol); calKey = syms.join(',');
      return fill(calBox, async () => {
        const c = await (force ? apiGet('us/calendar', { days: 10, symbols: syms.join(',') }, { ttl: 1800000, force: true }) : getEarningsCalendar(10, syms));
        return calBody(c);
      });
    }
    // 관심 종목 가운데 미국 상장 종목이 바뀌었을 때만 달력을 다시 받는다(5분마다 새로 받을 때 표의 스크롤 위치를 건드리지 않으려고)
    const syncCal = () => { if (usWatch().map((w) => w.symbol).join(',') !== calKey) loadCal(); };

    const load = (force = false) => { if (!scan.busy()) scan.load(force); };

    // 종목 추가: 이름이나 기호로 찾아서 고른다
    const q = h('input', { class: 'inp', type: 'search', placeholder: '종목 추가: 이름 또는 기호', style: { width: '210px' }, 'aria-label': '관심 종목에 추가할 종목 찾기' });
    let searchNo = 0;
    const doSearch = async () => {
      const text = q.value.trim(), my = ++searchNo; if (!text) { mount(found); return; }
      mount(found, h('span', { class: 'muted' }, '찾는 중…'));
      try { const r = await searchSymbols(text); if (my !== searchNo) return; mount(found, r.items.length ? r.items.slice(0, 8).map((it) => h('button', { class: 'btn xs', type: 'button', title: `${it.exchange || ''} ${it.type || ''}`, onclick: () => { if (ctx.watch.has(it.symbol)) { toast('이미 관심 종목에 있습니다'); return; } ctx.watch.add(it.symbol, it.name); mount(found); q.value = ''; q.focus(); listChanged(); } }, `${it.name} (${it.symbol})`)) : h('span', { class: 'muted' }, '찾지 못했습니다')); }
      catch (e) { if (my === searchNo) mount(found, h('span', { class: 'muted' }, `찾지 못했습니다: ${e.message}`)); }
    };
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) doSearch(); });
    mount(addBox, q, button('찾기', doSearch, 'sm'), found);

    // 두 갈래: 관심 종목(아래 묶음)과 시장에서 찾기. 보고 있지 않은 갈래의 자료는 처음 열 때 받는다
    const market = screener(ctx), sub = h('span', { class: 'sub' }), watchNodes = [
      h('div', { class: 'toolbar' }, segmented(GROUPS, st.group, (v) => { st.group = v; save(); drawTable(); }, '시장으로 거르기'), select(FILTERS, st.filter, (v) => { st.filter = v; save(); drawTable(); }, { 'aria-label': '꼬리표로 거르기' }),
        button('새로 받기', () => load(true), 'sm'), checkbox('5분마다 새로 받기', st.auto, (v) => { st.auto = v; save(); }), button('기본 목록으로', () => { if (window.confirm('관심 종목을 처음 목록 24개로 되돌릴까요? 직접 넣은 종목은 목록에서 빠집니다.')) { ctx.watch.reset(); listChanged(); } }, 'sm ghost'), status),
      card('관심 종목 훑기', tbl, addBox,
        note('꼬리표 규칙: 이평 정배열(20>60>120일선), 20일 고가 돌파, 거래 실린 돌파(거래량 1.5배 이상), 과열 주의(RSI 75 이상 또는 20일선보다 12% 이상 위), 과매도(RSI 30 이하), 변동성 수축(볼린저 폭이 최근 120일 최저 근처), 눌림 뒤 안정(오르는 20일선 2% 안쪽에서 거래량이 20일 평균의 0.9배 미만. 장중에는 앞 거래일까지의 값으로 판단) 등. 표의 머리글을 누르면 정렬됩니다.')),
      repCard,
      card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '조건 알림'), h('span', { class: 'sub' }, '가격·지표 조건이 참이 되면 알려 줍니다 · 대시보드를 열어 둔 동안 어느 보기에서든 확인')), alertsUi.node),
      card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '미국 실적 발표 달력 (앞으로 2주)'), h('span', { class: 'sub' }, '관심 종목 먼저, 그다음 시가총액 큰 순 · 미국 상장 종목')), calBox)];
    let started = false;
    const showTab = (v) => {
      tabNow = v; mount(sub, TAB_SUB[v]); for (const n of watchNodes) n.style.display = v === 'watch' ? '' : 'none'; market.node.style.display = v === 'market' ? '' : 'none';
      if (v === 'market') market.show(); else if (!started) { started = true; seen = listKey(); redraw(); load(); syncCal(); } else if (listKey() !== seen) listChanged();   // 달력은 관심 종목 요청을 먼저 내보낸 뒤에 시작한다
    };
    root.append(h('div', { class: 'view-h' }, h('h2', null, '브리핑·스캐너'), sub), h('div', { class: 'toolbar' }, segmented(TABS, tabNow, showTab, '갈래')), ...watchNodes, market.node);
    showTab(tabNow);
    timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || tabNow !== 'watch') return;
      if (listKey() !== seen) listChanged();   // 위쪽 ☆ 단추나 다른 창에서 관심 종목을 바꿨을 때
      if (st.auto && Date.now() - scan.at() > 5 * 60000) load(true);
    }, 3000);
    return () => { alive = false; scan.stop(); market.destroy(); clearInterval(timer); clearTimeout(drawTimer); offPrint(); window.removeEventListener('afterprint', offPrint); alertsUi.destroy(); };
  },
};
