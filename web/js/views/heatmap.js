// 히트맵: 종목 묶음의 등락을 색으로 한눈에. 색은 오르내림(가운데는 회색), 같은 값은 아래 표로도 볼 수 있다.
import { h, mount, fmt, card, note, table, chg, tag, isNum, segmented, store, divergingColor, inkOn, onTheme, fill } from '../ui/dom.js';
import { treemap, spark } from '../ui/plots.js';
import { getSpark, getCaps, getKrIndustries, marketName, INDEXES, MACRO, SECTOR_ETFS } from '../data/api.js';
import { capText, industriesIdle } from '../lib/screener.js';
import { freshLine } from './common.js';
import { PERIODS, GROUP_NAME, groupOf, periodReturns, groupStats, capGaps, unitOf, ROUNDED_TEXT } from '../lib/report.js';

const SETS = [['watch', '관심 종목'], ['sector', '미국 업종 ETF'], ['index', '세계 지수'], ['macro', '환율·원자재·가상자산'], ['krind', '한국 업종']];
const IND_TOP = 100;   // 업종을 눌렀을 때 보여 주는 종목 수(시가총액 큰 순)
const CAP_WAIT = 300;   // 시가총액이 이 안(밀리초)에 오면 한 번에 그린다. 늦으면 같은 크기로 먼저 그리고, 온 뒤에 넓이를 맞춘다
const CAP_SETS = ['watch', 'sector'];   // 시가총액을 받을 수 있는 묶음(미국 상장 종목·ETF, 한국 종목)
// 칸 크기: 시가총액에 비례. 너무 작은 칸은 눌러 볼 수 있을 만큼(묶음 합계의 0.6%)만 키운다. 시가총액이 없는 종목은 묶음의 중앙값 크기.
const hasCap = (x) => isNum(x.cap) && x.cap > 0;
function capSizes(list) {
  const caps = list.map((x) => x.cap).filter((v) => isNum(v) && v > 0); if (!caps.length) return null;
  const tot = caps.reduce((a, b) => a + b, 0), floor = tot * 0.006, mid = caps.sort((a, b) => a - b)[caps.length >> 1];
  return new Map(list.map((x) => [x.symbol, Math.max(hasCap(x) ? x.cap : mid, floor)]));   // 값이 없는 종목을 가장 작게 그리면 작은 회사로 읽힌다
}

export default {
  id: 'heatmap', title: '히트맵', uses: [],
  async render(root, ctx) {
    const st = { set: 'watch', period: 'd1', size: 'equal', indSize: 'equal', ...store.get('heatmap', {}) };
    const save = () => store.set('heatmap', st), body = h('div', { class: 'col' }), legend = h('div', { class: 'row' });
    const listOf = () => (st.set === 'watch' ? ctx.watch.list() : st.set === 'sector' ? SECTOR_ETFS : st.set === 'index' ? INDEXES : MACRO.filter((m) => !/^\^(TNX|FVX|IRX|TYX)$/.test(m.symbol)));
    const period = () => (st.set === 'krind' ? PERIODS[0] : PERIODS.find((p) => p[0] === st.period) || PERIODS[0]);   // 한국 업종은 하루 등락만 온다

    const drawLegend = () => { const mx = period()[3], steps = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1];
      mount(legend, h('span', { class: 'muted' }, '색 기준'), h('span', { style: { display: 'inline-flex', gap: '2px' }, role: 'img', 'aria-label': `색 눈금: ${fmt.spct(-mx, 0)} 부터 ${fmt.spct(mx, 0)} 까지` },
        steps.map((s) => { const bg = divergingColor(s * mx, mx); return h('span', { style: { background: bg, color: inkOn(bg), padding: '1px 7px', borderRadius: '3px', fontSize: '11px', minWidth: '44px', textAlign: 'center' } }, fmt.spct(s * mx, 0)); })),
        h('span', { class: 'muted' }, '이 범위를 넘는 값은 가장 진한 색으로 그립니다.')); };

    // 머리글의 '언제 받은 값인가' 줄. force: '다시 받기'를 누른 때
    let alive = true, force = false; const fresh = freshLine(async () => { force = true; try { await draw(); } finally { force = false; } });
    const stampAt = (d) => fresh.set(isNum(d.fetchedAt) ? d.fetchedAt * 1000 : Date.now(), []);

    // ---- 한국 업종 79개(네이버 금융). 업종을 누르면 그 업종의 종목을 아래에 편다
    const industries = async () => {
      const d = await getKrIndustries(null, { force }).catch((e) => { if (st.set === 'krind') fresh.fail(); throw e; }); if (st.set === 'krind') stampAt(d);
      if (industriesIdle(d.rows)) return note('한국 시장이 아직 열리지 않아 업종의 오늘 등락이 없습니다. 장이 열린 뒤(평일 오전 9시) 다시 열어 주세요. 출처가 앞 거래일의 업종 등락은 주지 않습니다.');
      const rows = d.rows.map((x) => ({ ...x, v: isNum(x.changePct) ? x.changePct / 100 : NaN })), s = groupStats(rows), mx = period()[3], box = h('div', { class: 'col' });
      const openInd = (x) => { const pick = h('h3', { tabindex: '-1' }, `${x.name} 업종의 종목`); mount(box, card(pick, stocksOf(x))); pick.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' }); };
      const counts = (x) => `오른 종목 ${fmt.int(x.up)} · 내린 종목 ${fmt.int(x.down)} · 그대로 ${fmt.int(x.flat)}`;
      return [card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '한국 업종 · 하루 등락'), h('span', { class: 'sub' }, `오른 업종 ${s.up} · 내린 업종 ${s.down} · 그대로 ${s.flat}${s.none ? ` · 자료 없음 ${s.none}` : ''} · ${d.marketStatus === 'OPEN' ? '장중' : '가장 최근 거래일'}`)),
        treemap({ height: 460, max: mx, items: rows.map((x) => ({ label: x.name, sub: `${fmt.int(x.count)}개`, value: x.v, size: st.indSize === 'count' ? x.count || 1 : 1, title: `${x.name} ${fmt.spct(x.v)} · ${counts(x)}`, onClick: () => openInd(x) })) }),
        note(st.indSize === 'count' ? '칸 넓이는 업종에 든 종목 수에 비례합니다.' : '칸 크기는 모두 같습니다.', ' 칸을 누르면 그 업종의 종목이 아래에 나옵니다. 업종 나눔과 업종 등락률은 네이버 금융이 매긴 것이며, 기간은 하루만 있습니다. ‘기타’는 대부분 ETF와 ETN입니다.')),
      box,
      card('같은 값을 표로', table({ rows, sort: { key: 'v', dir: -1 }, maxHeight: 460, onRow: openInd, columns: [
        { key: 'name', label: '업종', value: (x) => x.name }, { key: 'v', label: '하루', align: 'r', value: (x) => x.v, render: (x) => chg(x.v) }, { key: 'count', label: '종목 수', align: 'r', value: (x) => x.count, render: (x) => fmt.int(x.count) },
        { key: 'up', label: '오른 종목', align: 'r', value: (x) => x.up, render: (x) => fmt.int(x.up) }, { key: 'down', label: '내린 종목', align: 'r', value: (x) => x.down, render: (x) => fmt.int(x.down) }, { key: 'flat', label: '그대로', align: 'r', value: (x) => x.flat, render: (x) => fmt.int(x.flat) }] }),
        note(`출처: ${d.source}. 받은 시각 ${fmt.at(d.fetchedAt)}.`))];
    };
    const stocksOf = (ind) => { const box = h('div');
      fill(box, async () => {
        const d = await getKrIndustries(ind.no), at = (k) => d.columns.indexOf(k), [sy, nm, px, ch, mc, va] = ['symbol', 'name', 'price', 'changePct', 'marketCap', 'value'].map(at);
        const all = d.rows.map((r) => ({ symbol: r[sy], name: r[nm], price: r[px], v: isNum(r[ch]) ? r[ch] / 100 : NaN, cap: r[mc], value: r[va] })), rows = all.slice().sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, IND_TOP);
        return [table({ rows, sort: { key: 'cap', dir: -1 }, maxHeight: 420, onRow: (x) => ctx.go('chart', x.symbol), columns: [
          { key: 'name', label: '종목', value: (x) => x.name, render: (x) => h('span', null, x.name, ' ', h('span', { class: 'muted' }, x.symbol)) }, { key: 'price', label: '현재 값', align: 'r', value: (x) => x.price, render: (x) => fmt.price(x.price, 'KRW') },
          { key: 'v', label: '하루', align: 'r', value: (x) => x.v, render: (x) => chg(x.v) }, { key: 'cap', label: '시가총액', align: 'r', value: (x) => x.cap, render: (x) => capText(x.cap, 'KRW') }, { key: 'value', label: '거래대금', align: 'r', value: (x) => x.value, render: (x) => capText(x.value, 'KRW') }] }),
        note(ind.count > all.length ? `이 업종 ${fmt.int(ind.count)}개 가운데 ${fmt.int(all.length)}개를 받아, 시가총액 큰 순으로 ${rows.length}개를 보여 줍니다.` : all.length > rows.length ? `${fmt.int(all.length)}개 가운데 시가총액 큰 순 ${rows.length}개입니다.` : `모두 ${fmt.int(all.length)}개입니다.`, ' 줄을 누르면 그 종목의 차트로 갑니다.')];
      }); return box; };

    let turn = 0;
    const draw = () => { const my = ++turn; return fill(body, async () => {
      if (st.set === 'krind') return industries();
      const list = listOf(), byCap = st.size === 'cap' && CAP_SETS.includes(st.set);
      if (!list.length) return note('관심 종목이 없습니다. 브리핑·스캐너 보기에서 넣거나, 위쪽의 ☆ 관심 단추를 눌러 주세요.');
      const capsP = byCap ? getCaps(list.map((w) => w.symbol)).catch((e) => ({ items: {}, failed: e.message || String(e) })) : null;
      const r = await getSpark(list.map((w) => w.symbol), '1d', '1y', { force }).catch((e) => { if (my === turn) fresh.fail(); throw e; }); if (my === turn) { if (list.some((w) => { const it = r.items[w.symbol]; return it && !it.error && it.c && it.c.length; })) stampAt(r); else fresh.fail(); }
      const got = byCap ? await Promise.race([capsP, new Promise((ok) => setTimeout(ok, CAP_WAIT, null))]) : null;
      if (byCap && !got) capsP.then((c) => setTimeout(() => { if (alive && my === turn) keepSort(() => mount(body, paint(list, r, c, true))); }, 0));   // 먼저 그린 것이 놓인 다음에 바꾼다
      return paint(list, r, got, byCap);
    }); };
    // 시가총액을 기다리는 사이에 표의 정렬을 바꿨으면 그대로 둔다
    const keepSort = (redraw) => {
      const sorted = () => body.querySelector('th[aria-sort="ascending"], th[aria-sort="descending"]'), was = sorted(), key = was && was.querySelector('.th-btn').dataset.key, dir = was && was.getAttribute('aria-sort');
      redraw(); if (!key) return;
      for (let i = 0; i < 3; i++) { const th = sorted(), b = body.querySelector(`.th-btn[data-key="${key}"]`); if (!b || (th && th.contains(b) && th.getAttribute('aria-sort') === dir)) return; b.click(); }
    };
    // r: 추이선, capRes: 시가총액(없으면 null). wantCap: 칸 크기를 시가총액으로 골랐는가. 아직 오지 않았으면 같은 크기로 그리고 그렇다고 적는다
    const paint = (list, r, capRes, wantCap) => {
      const [, pName, , mx] = period(), byCap = wantCap && !!capRes, caps = (capRes && capRes.items) || {};
      const rows = list.map((w) => { const it = r.items[w.symbol]; if (!it || it.error || !it.c) return null;
        const p = periodReturns(w.symbol, it), cp = caps[w.symbol.toUpperCase()]; if (!p) return null;
        return { ...w, ...p, v: p[period()[0]], cap: cp ? cp.marketCap : NaN, capCcy: cp ? cp.currency : '' }; }).filter(Boolean);
      const missing = list.filter((w) => !rows.some((x) => x.symbol === w.symbol));
      if (!rows.length) return note('시세를 받지 못했습니다. 잠시 뒤 다시 열어 주세요.');
      const oneDay = period()[0] === 'd1', whyNone = (x) => (x.rounded ? '값이 너무 작아 셈하지 않음' : '자료 없음'), price = (x) => fmt.price(x.price, unitOf(x.symbol));
      const groups = st.set === 'watch' ? Object.keys(GROUP_NAME).map((g) => [GROUP_NAME[g], rows.filter((x) => groupOf(x.symbol) === g)]).filter(([, l]) => l.length) : [[SETS.find((s) => s[0] === st.set)[1], rows]];
      const gap = byCap ? capGaps(groups, capRes) : null;
      const tiles = (l) => { const sizes = byCap ? capSizes(l) : null;
        return l.map((x) => ({ label: x.name, sub: !isNum(x.v) ? whyNone(x) : sizes && !hasCap(x) ? '시가총액 없음' : oneDay && x.gap ? '이틀 이상의 변화' : x.symbol, size: sizes ? sizes.get(x.symbol) : st.size === 'move' ? Math.max(Math.abs(x.v) || 0, mx / 20) : 1, value: x.v,
          title: `${x.name} (${x.symbol}) ${pName} ${isNum(x.v) ? fmt.spct(x.v) : whyNone(x)}${oneDay && x.gap && isNum(x.v) ? '(앞 거래일 값이 빠져 이틀 이상의 변화)' : ''} · 현재 ${price(x)}${byCap ? ` · 시가총액 ${isNum(x.cap) ? capText(x.cap, x.capCcy) : sizes ? '받지 못함(칸 크기가 실제와 다름)' : '받지 못함'}` : ''}`, onClick: () => ctx.go('chart', x.symbol) })); };
      let maps;
      if (st.set === 'watch') {
        maps = h('div', { class: 'grid g2' }, groups.map(([g, l]) => { const s = groupStats(l), items = tiles(l);
          return h('div', null, h('div', { class: 'row' }, h('b', null, g), h('span', { class: 'muted' }, `${s.count}개의 단순 평균`), chg(s.avg), byCap && isNum(s.capAvg) ? [h('span', { class: 'muted' }, '· 시가총액 가중'), chg(s.capAvg), s.capCount < s.count ? h('span', { class: 'muted' }, `(${s.count}개 가운데 ${s.capCount}개로 계산)`) : null] : null, s.none ? h('span', { class: 'muted' }, `· 자료 없음 ${s.none}개는 평균에서 뺌`) : null), treemap({ height: Math.max(150, Math.min(340, 90 + l.length * 24)), max: mx, items })); }));
      } else maps = treemap({ height: 420, max: mx, items: tiles(rows) });
      const capNote = st.size !== 'cap' ? null : wantCap && !byCap ? '시가총액을 받는 중입니다. 지금은 칸 크기가 모두 같고, 다 받으면 시가총액에 맞춰 다시 그립니다.' : !CAP_SETS.includes(st.set) ? '이 묶음(지수·환율·원자재)은 시가총액이 없어 같은 크기로 그렸습니다.'
        : `칸 넓이는 시가총액에 비례합니다(미국 상장 종목은 나스닥, 한국 종목은 네이버 금융에서 받은 값. ETF는 펀드의 규모). 아주 작은 종목은 눌러 볼 수 있을 만큼만 키워 그렸습니다.${gap.never.length ? ` 시가총액을 받을 수 없는 묶음(${gap.never.join(', ')})은 같은 크기입니다.` : ''}`;
      const capFail = gap && (gap.missing.length || gap.failed.length) ? note([gap.missing.length ? `시가총액을 받지 못해 묶음의 중간 크기로 그린 종목(점선 테두리): ${gap.missing.map((x) => `${x.name}(${x.why})`).join(', ')}. 시가총액 가중 평균에서는 뺐습니다.` : '', gap.failed.length ? `이번에 시가총액을 받지 못해 같은 크기로 그린 묶음: ${gap.failed.join(', ')}${capRes.failed ? `(${capRes.failed})` : ''}.` : '', '1분쯤 뒤 이 보기를 다시 열면 다시 받습니다.'].filter(Boolean).join(' ')) : null;
      const all = groupStats(rows), short = rows.filter((x) => !isNum(x.v) && !x.rounded), rounded = rows.filter((x) => x.rounded), gaps = oneDay ? rows.filter((x) => x.gap && isNum(x.v)) : [], names = (l) => l.map((x) => x.name).join(', ');
      const col = (key, label) => ({ key, label, align: 'r', value: (x) => x[key], render: (x) => chg(x[key], 1) });
      return [card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, `${SETS.find((s) => s[0] === st.set)[1]} · ${pName} 등락`), h('span', { class: 'sub' }, `오른 것 ${all.up} · 내린 것 ${all.down} · 그대로 ${all.flat}${all.none ? ` · 자료 없음 ${all.none}` : ''}`)), maps,
        short.length ? note(`${pName} 전의 자료가 없는 것(상장한 지 얼마 안 됨): ${names(short)}. 평균에 넣지 않았습니다.`) : null,
        rounded.length ? note(`${names(rounded)}: ${ROUNDED_TEXT}`) : null,
        gaps.length ? note(`앞 거래일 값이 빠져 하루가 아니라 이틀 이상의 변화인 것: ${names(gaps)}`) : null,
        missing.length ? note(`시세를 받지 못해 빠진 것: ${names(missing)}`) : null,
        capFail,
        note(capNote || (st.size === 'move' ? '칸 크기는 등락의 크기(절댓값)입니다.' : '칸 크기는 모두 같습니다.'), ' 칸을 누르면 그 종목의 차트로 갑니다.',
          st.set === 'index' || st.set === 'macro' ? ' 지수·환율·선물은 단위가 서로 달라 등락률만 견줍니다.' : '')),
      card('같은 값을 표로', table({ rows, sort: { key: st.period, dir: -1 }, maxHeight: 460, onRow: (x) => ctx.go('chart', x.symbol), columns: [
        { key: 'name', label: '이름', value: (x) => x.name, render: (x) => h('span', null, x.name, ' ', h('span', { class: 'muted' }, st.set === 'watch' ? `${x.symbol} · ${marketName(x.symbol)}` : x.symbol)) },
        { key: 'sp', label: '1년', render: (x) => spark(x.c, { w: 90, h: 24 }) }, { key: 'price', label: '현재 값', align: 'r', value: (x) => x.price, render: price },
        byCap ? { key: 'cap', label: '시가총액', align: 'r', value: (x) => (isNum(x.cap) ? (x.capCcy === 'USD' ? 1e18 : 0) + x.cap : -1), render: (x) => capText(x.cap, x.capCcy) }   /* 통화가 다르면 견줄 수 없어 달러 종목끼리, 원화 종목끼리 묶어 정렬한다 */ : null,
        { ...col('d1', '하루'), render: (x) => (x.gap && isNum(x.d1) ? h('span', null, tag('이틀 이상', 0, '앞 거래일 값이 빠져 있어 하루가 아니라 이틀 이상의 변화입니다'), ' ', chg(x.d1, 1)) : chg(x.d1, 1)) }, col('w1', '1주'), col('m1', '1개월'), col('m3', '3개월'), col('m6', '6개월'), col('y1', '1년')].filter(Boolean) }),
        note('기간 등락은 일봉 종가 기준입니다. 하루는 마지막 거래일과 그 앞 거래일을 견준 값입니다. 1주·1개월·3개월·6개월은 달력으로 7·30·91·182일 전의 종가와 견줍니다(그날 거래가 없으면 그 앞 마지막 거래일). 1년은 받은 1년 범위의 첫 종가와 견줍니다. 상장한 지 그만큼 되지 않은 종목은 빈칸(-)입니다. 장중에는 마지막 값이 아직 끝나지 않은 봉입니다.'))];
    };

    const show = (el, on) => { el.style.display = on ? '' : 'none'; }, pick = (key) => (v) => { st[key] = v; save(); sync(); drawLegend(); draw(); };
    const periodSeg = segmented(PERIODS.map((p) => [p[0], p[1]]), st.period, pick('period'), '기간'), sizeSeg = segmented([['equal', '같은 크기'], ['move', '등락 크기 순'], ['cap', '시가총액']], st.size, pick('size'), '칸 크기'),
      indSeg = segmented([['equal', '같은 크기'], ['count', '종목 수']], st.indSize, pick('indSize'), '업종 칸 크기');
    const sync = () => { const kr = st.set === 'krind'; show(periodSeg, !kr); show(sizeSeg, !kr); show(indSeg, kr); };
    root.append(h('div', { class: 'view-h' }, h('h2', null, '히트맵'), h('span', { class: 'sub' }, '묶음과 기간을 골라 등락을 색으로 봅니다.'), fresh.el),
      h('div', { class: 'toolbar' }, segmented(SETS, st.set, pick('set'), '묶음'), periodSeg, sizeSeg, indSeg),
      legend, body);
    sync(); drawLegend(); draw();
    const off = onTheme(drawLegend);
    return () => { alive = false; fresh.stop(); off(); };
  },
};
