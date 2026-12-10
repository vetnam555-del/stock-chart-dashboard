// 시장에서 찾기(브리핑·스캐너의 두 번째 갈래): 관심 종목이 아닌 종목까지 조건으로 찾는다. 셈은 lib/screener.js 에 있다.
//  1단계는 한 번 받은 시장 목록만으로 거르고 줄을 세운다(추가 요청 없음). 2단계는 위 60개의 1년 종가를 받아 이동평균·RSI·52주 위치를 붙인다.
import { h, mount, fmt, card, note, warn, table, chg, tag, isNum, button, segmented, select, field, store, loading, errorBox, partialNote, debounce, toast } from '../ui/dom.js';
import { apiGet, getUsList, getKrList, getKrIndustries, getSpark, plainName, searchSymbols } from '../data/api.js';
import { MARKETS, ccyOf, UNITS, BANDS, PRESETS, presetSort, cleanFilter, defaultFilter, emptyWhy, listRows, noTrades, blankTrades, listDay, filterRows, sortRows, pageOf, capText, techOf, techPasses, CONDS, TOP_TECH, PAGE, SECTOR_NAME, NO_SECTOR, sectorKo, groupsIn } from '../lib/screener.js';

const ZONE = { USD: 'America/New_York', KRW: 'Asia/Seoul' }, CLOSE = { USD: '16:00', KRW: '15:30' }, SAMPLE = 12;
const KR_NAME = { KOSPI: '코스피', KOSDAQ: '코스닥' }, boardOf = (s) => (/\.KQ$/.test(s) ? '코스닥' : /\.KS$/.test(s) ? '코스피' : '미국');
// 한국 목록은 쪽마다 따로 받는다. 받지 못한 쪽의 이름(서버의 errors 열쇠 → 우리말)
const PAGE_NAMES = Object.fromEntries([['up', '많이 오른 100개'], ['down', '많이 내린 100개'], ...Array.from({ length: 10 }, (_, i) => [String(i + 1), `시가총액 ${i * 100 + 1}~${(i + 1) * 100}위`])]);
const EVERY = { USD: 15, KRW: 10 };   // 대시보드 서버가 목록을 새로 받는 간격(분). 그 안에 다시 물으면 같은 목록을 준다
const COND_NAME = { ma: '이동평균', rsi: 'RSI', pos: '52주 위치' };
const hhmm = (sec) => new Date(sec * 1000).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }), md = (d) => String(d || '').slice(5);
// 차트에 다녀와도 보던 자리로 돌아오게 남겨 둔다(창을 새로 열면 처음부터)
let mem = null;

export function screener(ctx) {
  const st = { market: 'US', preset: 'up', us: null, kr: null, ...store.get('screener', {}) };
  if (!MARKETS.some((m) => m[0] === st.market)) st.market = 'US'; if (!PRESETS.some((p) => p[0] === st.preset)) st.preset = 'up';
  st.us = cleanFilter(st.us, 'USD'); st.kr = cleanFilter(st.kr, 'KRW');
  if (mem) { st.us.q = mem.q.us; st.kr.q = mem.q.kr; }
  let alive = true, token = 0, pack = null, page = 0, sort = presetSort(st.preset), tech = null, techToken = 0, techBusy = false, industries = null;
  const ccy = () => ccyOf(st.market), slot = () => (st.market === 'US' ? 'us' : 'kr'), f = () => st[slot()], unit = () => UNITS[ccy()];
  const save = () => store.set('screener', { market: st.market, preset: st.preset, us: { ...st.us, q: '' }, kr: { ...st.kr, q: '' } });

  // ---- 자료: { rows, idle, info: [받은 목록], day: listDay 의 답(아직이면 undefined, 일봉을 못 받았으면 null), lost: [못 받은 시장], at: 받은 때, industry: 고른 한국 업종의 이름 }
  async function fetchPack(force) {
    const get = (path, params, plain, ttl) => (force ? apiGet(path, params, { ttl, force: true }) : plain());
    if (st.market === 'US') { const d = await get('us/list', {}, getUsList, 900000); return { rows: listRows(d), info: [d], lost: [] }; }
    const boards = st.market === 'KR' ? ['KOSPI', 'KOSDAQ'] : [st.market];
    if (!(industries && industries.length)) getKrIndustries().then((r) => { industries = r.rows; }, () => { industries = []; }).then(() => { if (alive && st.market !== 'US') drawFilters(); });   // 업종 이름표는 늦어도 표를 막지 않는다
    if (st.kr.industry) { const d = await get('kr/industries', { no: st.kr.industry }, () => getKrIndustries(st.kr.industry), 600000); return { rows: listRows(d).filter((r) => boards.some((b) => KR_NAME[b] === boardOf(r.symbol))), info: [d], lost: [], industry: d.name }; }
    const got = await Promise.allSettled(boards.map((b) => get('kr/list', { market: b }, () => getKrList(b), 600000))), ok = got.filter((x) => x.status === 'fulfilled').map((x) => x.value);
    if (!ok.length) throw got[0].reason;
    return { rows: ok.flatMap(listRows), info: ok, lost: boards.filter((b, i) => got[i].status === 'rejected').map((b) => KR_NAME[b]) };
  }
  const listAt = (p) => Math.min(...p.info.map((d) => d.fetchedAt || Infinity));   // 여러 목록 가운데 가장 오래된 것의 시각
  async function load(force = false) {
    const my = ++token; dropTech(); say('목록을 받는 중…'); reload.disabled = true;
    if (!pack) mount(body, loading('시장 목록을 받는 중…')); else body.classList.add('stale');
    try {
      const was = force && pack && pack.market === st.market ? listAt(pack) : null, p = await fetchPack(force); if (my !== token || !alive) return;
      if (was !== null && listAt(p) === was) toast(`아직 같은 목록입니다. ${st.market === 'US' ? '미국' : '한국'} 목록은 ${EVERY[ccy()]}분에 한 번만 새로 받습니다.`);
      p.at = Date.now(); p.market = st.market; p.day = p.rows.length ? undefined : null; p.idle = st.market !== 'US' && noTrades(p.rows); if (p.idle) p.rows = blankTrades(p.rows);
      if (!pack || pack.idle !== p.idle) sort = presetSort(p.idle ? 'cap' : st.preset);
      pack = p; body.classList.remove('stale'); reload.disabled = false; drawFilters(); draw(); findDay(p);
    } catch (e) { if (my !== token || !alive) return; body.classList.remove('stale'); reload.disabled = false; pack = null; say(''); mount(body, errorBox(e, () => load(true))); }
  }
  // 목록에는 날짜가 없다. 큰 종목 12개의 일봉과 맞춰 어느 거래일의 값인지 알아낸다
  async function findDay(p) {
    if (p.idle || p.day !== undefined) return;
    const sample = sortRows(p.rows.filter((r) => (p.market === 'US' ? true : r.sector === '주식') && isNum(r.chg) && r.chg !== 0), { key: 'cap', dir: -1 }).slice(0, SAMPLE);
    let d = null; try { d = listDay(sample, (await getSpark(sample.map((r) => r.symbol), '1d', '1mo')).items, ZONE[ccyOf(p.market)]); } catch (e) { /* 날짜를 모르는 것으로 둔다 */ }
    p.day = d; if (alive && pack === p) draw(true);
  }
  const dayName = () => (pack && pack.day && pack.day.day ? md(pack.day.day) : ''), inSession = () => {
    const d = pack.day; if (!d || !d.day || d.late) return false;
    const c = ccyOf(pack.market), now = fmt.at(Date.now() / 1000, ZONE[c]); return now.slice(0, 10) === d.day && now.slice(11) < CLOSE[c]; };

  // ---- 조건 칸
  const bar = h('div', { class: 'scr-f' }), status = h('span', { class: 'muted', role: 'status' }), body = h('div', { class: 'col' }), say = (t) => mount(status, t), boxes = {};
  const changed = () => { page = 0; dropTech(); save(); if (pack) draw(); };
  const changedSoon = debounce(() => { if (alive) changed(); }, 250);
  const num = (key, label, off = false) => boxes[key] = h('input', { class: 'inp num', type: 'number', step: 'any', value: f()[key] == null ? '' : f()[key], disabled: off, 'aria-label': label, placeholder: '없음',
    oninput: (e) => { const v = e.target.value === '' ? null : parseFloat(e.target.value); if (v !== null && !isNum(v)) return; f()[key] = v; if (/Cap$/.test(key)) syncBand(); changedSoon(); } });
  const pair = (label, a, b, off) => h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'field-l' }, label), h('span', { class: 'scr-r' }, num(a, `${label} 최소`, off), '~', num(b, `${label} 최대`, off)));
  // 미국 목록에는 영어 이름만 있다. 한글을 적으면 위쪽 찾기 칸과 같은 검색으로 기호를 알아내 함께 거른다
  let korean = { q: '', symbols: [] };
  const findKorean = debounce(async () => {
    const q = st.us.q.trim(); if (!alive || st.market !== 'US' || !/[가-힣]{2}/.test(q) || (korean.q === q && !korean.error)) return;
    korean = { q, symbols: [], wait: true }; const mine = korean; if (pack) draw(true);
    try { mine.symbols = (await searchSymbols(q)).items.map((x) => x.symbol); } catch (e) { mine.error = e.message; }
    mine.wait = false; if (alive && korean === mine && st.us.q.trim() === q && pack) { dropTech(); page = 0; draw(); }
  }, 400);
  const koreanNow = () => (st.market === 'US' && korean.q && korean.q === st.us.q.trim() ? korean : null);
  let bandSel = null; const bandNow = () => { const i = BANDS[ccy()].findIndex(([lo, hi]) => lo === f().minCap && hi === f().maxCap); return i < 0 ? 'x' : String(i); }, syncBand = () => { if (bandSel) bandSel.value = bandNow(); };
  function drawFilters() {
    const off = !!(pack && pack.idle), u = unit(), us = st.market === 'US', had = document.activeElement && bar.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.dataset.k : null;
    bandSel = select([...BANDS[ccy()].map((b, i) => [String(i), b[2]]), ['x', '직접 적음']], bandNow(), (v) => { const b = BANDS[ccy()][+v]; if (!b) { boxes.minCap.focus(); boxes.minCap.select(); return; } [f().minCap, f().maxCap] = b; boxes.minCap.value = b[0] == null ? '' : b[0]; boxes.maxCap.value = b[1] == null ? '' : b[1]; changed(); }, { 'data-k': 'band' });
    const groups = us && pack && pack.market === 'US' ? groupsIn(pack.rows, f().sector) : [], sectors = us && pack && pack.market === 'US' ? [...new Set(pack.rows.map((r) => r.sector))].filter((s) => s && !SECTOR_NAME[s]) : [];
    mount(bar,
      us ? [field('업종', select([['', '모든 업종'], ...Object.entries(SECTOR_NAME), ...sectors.map((s) => [s, s]), [NO_SECTOR, sectorKo('')]], f().sector, (v) => { f().sector = v; f().group = ''; changed(); drawFilters(); }, { 'data-k': 'sector' })),
        field('세부 업종', select([['', '모두'], ...groups.map(([g, n]) => [g, `${g} (${fmt.int(n)})`])], f().group, (v) => { f().group = v; changed(); }, { 'data-k': 'group' }))]
        : [field('업종', select([['', industries ? industries.length ? '모든 업종' : '업종을 받지 못함' : '받는 중…'], ...(industries || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'ko')).map((x) => [String(x.no), x.name]), ...(f().industry && !(industries || []).some((x) => String(x.no) === f().industry) ? [[f().industry, (pack && pack.industry) || '고른 업종']] : [])], f().industry, (v) => { f().industry = v; page = 0; save(); load(); }, { 'data-k': 'industry' })),
          field('종류', select([['주식', '주식만'], ['ETF', 'ETF만'], ['ETN', 'ETN만'], ['', '모두']], f().kind, (v) => { f().kind = v; changed(); }, { 'data-k': 'kind' }))],
      field('시가총액 구간', bandSel), pair(`시가총액(${u.capName})`, 'minCap', 'maxCap'),
      field(`거래대금 최소(${u.valueName})`, num('minValue', '거래대금 최소', off)), pair('등락(%)', 'minChg', 'maxChg', off), pair(`값(${u.price})`, 'minPrice', 'maxPrice'),
      field('이름·기호', h('input', { class: 'inp', type: 'search', value: f().q, 'aria-label': '이름이나 기호로 거르기', placeholder: us ? '예: NVDA, 엔비디아' : '예: 삼성전자', style: { width: '150px' }, oninput: (e) => { f().q = e.target.value; changedSoon(); findKorean(); } })),
      h('button', { type: 'button', class: 'btn sm ghost', dataset: { k: 'reset' }, onclick: () => { const was = f().industry; st[slot()] = defaultFilter(ccy()); save(); page = 0; if (was) load(); else { drawFilters(); changed(); } } }, '조건 처음으로'));
    if (had) { const el = [...bar.querySelectorAll('input,select,button')].find((x) => (x.getAttribute('aria-label') || x.dataset.k) === had); if (el) el.focus(); }
  }

  // ---- 줄 세우기: 표가 100줄만 그리므로, 정렬은 표가 아니라 여기서 전체에 대해 한다
  const heads = new Map();
  const head = (key, label) => { let b = heads.get(key); if (!b) { b = h('button', { type: 'button', class: 'th-btn', dataset: { key }, onclick: () => { sort = sort.key === key ? { key, dir: -sort.dir } : { key, dir: -1 }; page = 0; if (techBusy) dropTech(); draw(); } }); heads.set(key, b); }
    b.textContent = `${label}${sort.key === key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}`; return b; };
  const nameCell = (r) => h('span', null, r.name, ' ', h('span', { class: 'muted' }, `${r.symbol}${pack.market === 'US' ? '' : ` · ${boardOf(r.symbol)}${r.sector && r.sector !== '주식' ? ` · ${r.sector}` : ''}`}`));
  const actions = (r) => { const label = () => (ctx.watch.has(r.symbol) ? '관심에 있음' : '관심에 넣기'), add = h('button', { type: 'button', class: 'btn xs', disabled: ctx.watch.has(r.symbol), 'aria-label': `${r.name} ${label()}`, onclick: () => { ctx.watch.add(r.symbol, plainName(r.name) || r.name); add.textContent = label(); add.disabled = true; } }, label());
    return h('span', { class: 'scr-a' }, h('button', { type: 'button', class: 'btn xs', 'aria-label': `${r.name} 차트 보기`, onclick: () => ctx.go('chart', r.symbol, r.name) }, '차트 보기'), add); };
  // 기술 조건을 붙인 표에서 시가총액만 목록의 것이다. 날짜가 다르면 머리글에 적는다
  const capCol = () => ({ key: 'cap', label: head('cap', tech && pack.day && pack.day.day !== tech.day ? `시가총액 (${dayName() || '날짜 모름'})` : '시가총액'), align: 'r', title: tech ? '시장 목록에 적힌 값' : null, render: (r) => capText(r.cap, ccy()) });
  const listCols = () => { const d = dayName(); return [
    { key: 'name', label: '종목', render: nameCell }, { key: 'price', label: head('price', '값'), align: 'r', render: (r) => fmt.price(r.price, ccy()) },
    { key: 'chg', label: head('chg', d ? `등락 (${d})` : '등락'), align: 'r', title: '목록에 적힌 거래일의 등락률', render: (r) => chg(r.chg) }, capCol(),
    { key: 'value', label: head('value', '거래대금'), align: 'r', title: pack.market === 'US' ? '값 × 거래량으로 어림한 것' : '체험판 자료가 준 거래대금', render: (r) => capText(r.value, ccy()) },
    pack.market === 'US' ? { key: 'sector', label: '업종', render: (r) => sectorKo(r.sector) } : null, { key: 'x', label: '', render: actions }].filter(Boolean); };
  const listAhead = () => !!(tech && pack.day && pack.day.day && pack.day.day > tech.day);   // 장이 막 열려 목록이 일봉보다 앞서 있다. 그때는 목록의 등락도 함께 둔다
  const techCols = () => { const t = (r) => tech.map.get(r.symbol); return [
    { key: 'name', label: '종목', render: (r) => [nameCell(r), t(r) && t(r).gap ? [' ', tag('이틀 이상의 변화', 0, '앞 거래일의 값이 빠져, 하루 등락이 이틀 이상의 변화입니다')] : null] },
    { key: 'sp', label: '값', align: 'r', title: '체험판 자료의 마지막 봉', render: (r) => (t(r) ? h('span', null, t(r).day === tech.day ? null : h('span', { class: 'muted' }, `${md(t(r).day)} `), fmt.price(t(r).price, ccy())) : '-') },
    listAhead() ? { key: 'chg', label: head('chg', `목록의 등락 (${dayName()})`), align: 'r', render: (r) => chg(r.chg) } : null,
    { key: 'tchg', label: head('tchg', `하루 (${md(tech.day)})`), align: 'r', render: (r) => chg(t(r) ? t(r).tchg : NaN) }, { key: 'ret20', label: head('ret20', '20일'), align: 'r', render: (r) => chg(t(r) ? t(r).ret20 : NaN, 1) },
    { key: 'rsi', label: head('rsi', 'RSI'), align: 'r', title: 'RSI(14). 흔히 70 이상을 과열, 30 이하를 과매도로 읽습니다', render: (r) => fmt.num(t(r) ? t(r).rsi : NaN, 0) }, { key: 'vs20', label: head('vs20', '20일선 대비'), align: 'r', render: (r) => fmt.spct(t(r) ? t(r).vs20 : NaN, 1) }, { key: 'vs200', label: head('vs200', '200일선 대비'), align: 'r', render: (r) => fmt.spct(t(r) ? t(r).vs200 : NaN, 1) },
    { key: 'order', label: '이동평균 배열', render: (r) => (!t(r) || t(r).order == null ? '-' : t(r).order > 0 ? tag('정배열', 1) : t(r).order < 0 ? tag('역배열', -1) : '섞임') },
    { key: 'pos52', label: head('pos52', '52주 위치'), align: 'r', title: '최근 1년 종가의 최저를 0%, 최고를 100%로 본 현재 위치', render: (r) => fmt.pct(t(r) ? t(r).pos52 : NaN, 0) }, capCol(), { key: 'x', label: '', render: actions }].filter(Boolean); };
  const TECH_KEYS = ['tchg', 'ret20', 'rsi', 'vs20', 'vs200', 'pos52'];

  // ---- 2단계
  const techBox = h('div', { class: 'row scr-t' }), techBtn = (label, fn, cls = '') => h('button', { type: 'button', class: `btn sm ${cls}`, dataset: { k: 'tech' }, onclick: fn }, label);   // 같은 자리의 단추라 바뀌어도 자판 초점을 이어 준다
  function dropTech() { techToken++; techBusy = false; tech = null; if (TECH_KEYS.includes(sort.key)) sort = presetSort(preset()); }
  async function addTech(rows) {
    const my = ++techToken, pick = rows.slice(0, TOP_TECH), p = pack, stop = techBtn('그만두기', () => { dropTech(); draw(true); }), had = techBox.contains(document.activeElement);
    techBusy = true; mount(techBox, h('span', { class: 'muted', role: 'status' }, `${pick.length}개의 1년치 종가를 받는 중…`), stop); if (had) stop.focus();
    try {
      const r = await getSpark(pick.map((x) => x.symbol), '1d', '1y'); if (my !== techToken || !alive || pack !== p) return;
      const map = new Map(), days = new Map(), tz = ZONE[ccyOf(p.market)]; for (const x of pick) { const t = techOf(x.symbol, r.items[x.symbol], tz); if (t) { map.set(x.symbol, t); days.set(t.day, (days.get(t.day) || 0) + 1); } }
      if (!map.size) throw new Error('1년치 종가를 하나도 받지 못했습니다');
      techBusy = false; tech = { pick, map, by: sort.key, cond: { ma: '', rsi: '', pos: '' }, day: [...days].sort((a, b) => b[1] - a[1])[0][0], lost: pick.filter((x) => !map.has(x.symbol)) };
      if (sort.key === 'chg' && !listAhead()) sort = { key: 'tchg', dir: sort.dir };   // 목록의 등락은 이 표에 없으므로 새로 받은 하루 등락으로 다시 세운다
      page = 0; draw();
    } catch (e) { if (my === techToken && alive) mount(techBox, h('span', { role: 'status' }, `기술 조건을 붙이지 못했습니다: ${e.message}`), techBtn('다시 하기', () => addTech(rows))); }
  }

  // 장이 열리기 전의 한국 목록에는 등락과 거래대금이 없다. 그때는 그 조건을 쓰지 않고 시가총액 순으로 보여 준다
  const preset = () => (pack && pack.idle ? 'cap' : st.preset);
  const usable = () => ({ ...f(), also: (koreanNow() || {}).symbols, ...(pack.idle ? { minValue: null, minChg: null, maxChg: null } : null) });
  const whyNone = () => { const k = koreanNow(); return k && k.wait ? '한글 이름으로 찾는 중…' : k && k.error ? `한글 이름으로 찾지 못했습니다: ${k.error}` : emptyWhy(pack.rows, usable(), ccy()); };
  function draw(stay = false) {
    if (!pack || !alive) return;
    const focus = document.activeElement && body.contains(document.activeElement) ? document.activeElement.dataset.key || document.activeElement.dataset.k : null;   // 머리글 단추는 새 표로 옮겨지면서 초점을 잃으므로 먼저 적어 둔다
    if (pack.idle && ['chg', 'value'].includes(sort.key)) sort = presetSort('cap');
    presetSeg.querySelectorAll('button').forEach((b, i) => { b.disabled = pack.idle && PRESETS[i][0] !== 'cap'; });
    const same = PRESETS.find(([id]) => { const s = presetSort(id); return s.key === sort.key && s.dir === sort.dir; }); presetSeg.set(same ? same[0] : null);   // 머리글로 다르게 정렬했으면 아무 단추도 눌린 것으로 두지 않는다
    const { rows: hit, unknown } = filterRows(pack.rows, usable(), ccy()), all = sortRows(hit, TECH_KEYS.includes(sort.key) ? presetSort(preset()) : sort), old = body.querySelector('.tbl-wrap'), keep = stay && old ? old.scrollTop : 0;   // 조건이나 정렬이 바뀌면 맨 위부터, 날짜만 알아냈을 때는 보던 자리 그대로
    let shown = all, maybe = 0;
    if (tech) { const inCond = tech.pick.filter((r) => { const ok = techPasses(tech.map.get(r.symbol), tech.cond); if (ok === null) maybe++; return ok === true; }); shown = sortRows(inCond, sort, TECH_KEYS.includes(sort.key) ? (r) => (tech.map.get(r.symbol) || {})[sort.key] : undefined); }
    const pg = pageOf(shown.length, page); page = pg.page;
    const tbl = table({ rows: shown.slice(pg.page * PAGE, pg.page * PAGE + PAGE), columns: tech ? techCols() : listCols(), maxHeight: 620, empty: tech ? '붙인 조건에 맞는 종목이 없습니다.' : all.length ? '' : whyNone() });
    for (const b of tbl.querySelectorAll('th .th-btn')) { const th = b.closest('th'); th.classList.add('sortable'); th.setAttribute('aria-sort', b.dataset.key === sort.key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'); }
    const go = (d) => { page += d; draw(); }, pager = pg.last ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', disabled: !page, dataset: { k: 'prev' }, onclick: () => go(-1) }, `이전 ${PAGE}개`), h('span', null, `${fmt.int(pg.from)}~${fmt.int(pg.to)}번째`), h('button', { type: 'button', class: 'btn sm', disabled: page >= pg.last, dataset: { k: 'next' }, onclick: () => go(1) }, `다음 ${PAGE}개`)) : null;
    const name = MARKETS.find((m) => m[0] === pack.market)[1];
    if (!techBusy) mount(techBox, tech ? [h('b', null, '기술 조건'), Object.entries(CONDS).map(([k, list]) => field(COND_NAME[k], select(list.map((c) => [c[0], c[1]]), tech.cond[k], (v) => { tech.cond[k] = v; page = 0; draw(); }, { 'data-k': `cond-${k}` }))), techBtn('기술 조건 풀기', () => { dropTech(); page = 0; draw(); })]
      : all.length ? [techBtn(`위 ${Math.min(TOP_TECH, all.length)}개에 기술 조건 붙이기`, () => addTech(all), 'primary'), h('span', { class: 'muted' }, '1년치 종가를 받아 이동평균, RSI, 52주 위치와 마지막 거래일의 등락을 붙입니다.')] : null);
    mount(body, dayNote(), pack.lost.length ? warn(`${pack.lost.join(', ')} 목록은 받지 못했습니다.`) : null, pack.info.map((d) => partialNote(d, PAGE_NAMES)), techBox,
      h('div', { class: 'row' }, h('b', null, tech ? `위 ${tech.pick.length}개 가운데 ${fmt.int(shown.length)}개가 조건에 맞습니다` : `${name}${pack.industry ? ` · ${pack.industry}` : ''} ${fmt.int(pack.rows.length)}개 가운데 ${fmt.int(all.length)}개가 조건에 맞습니다`), pager), tbl,
      tech && tech.lost.length ? note(`1년치 종가를 받지 못한 종목: ${tech.lost.map((r) => r.name).join(', ')}`) : null,
      tech && maybe ? note(`상장한 지 얼마 안 되었거나 자료가 없어 조건에 맞는지 알 수 없는 ${maybe}개는 뺐습니다.`) : null,
      !tech && unknown ? note(`조건에 쓰는 값이 비어 있어 뺀 종목: ${fmt.int(unknown)}개`) : null, tech ? techNotes() : listNotes());
    if (keep) tbl.scrollTop = keep;   // 새 표는 이미 맨 위에 있다. 0 을 적으면 배치 셈이 이 자리에서 한 번 더 일어난다
    if (focus) { const el = [...body.querySelectorAll('button,select')].find((x) => (x.dataset.key || x.dataset.k) === focus && !x.disabled); if (el) el.focus({ preventScroll: true }); }
    const at = listAt(pack); say(isNum(at) ? `목록을 받은 시각 ${hhmm(at)} (${fmt.ago(at)}) · ${EVERY[ccyOf(pack.market)]}분에 한 번만 새로 받습니다` : '');
  }
  // 이 목록이 어느 날의 값인지. 날짜를 알아내지 못하면 그렇게 적는다
  function dayNote() {
    if (pack.idle) return warn('한국 시장이 아직 열리지 않아 목록에 오늘의 등락과 거래대금이 없습니다(값은 마지막 거래일의 종가). 지금은 시가총액, 값, 업종으로만 찾을 수 있습니다. 앞 거래일의 등락은 아래에서 기술 조건을 붙이면 나옵니다. 장이 열리고 10분쯤 지난 뒤 ‘목록 다시 받기’를 누르면 오늘 값이 들어옵니다.');
    const d = pack.day; if (d === undefined) return note('목록이 어느 날의 값인지 확인하는 중…');
    if (!d || !d.checked) return warn('이 목록에는 날짜가 없는데, 날짜를 알아낼 큰 종목의 일봉을 받지 못했습니다. 등락과 거래대금이 하루 늦을 수 있습니다.');
    if (!d.day) return warn('이 목록에는 날짜가 없고, 큰 종목의 일봉과 맞춰 보아도 어느 날의 값인지 알아내지 못했습니다. 등락과 거래대금이 하루 늦을 수 있습니다.');
    if (d.late) return warn(`목록의 값, 등락, 거래대금은 ${d.day} 것입니다. 마지막 거래일(${d.latest})의 값은 아직 목록에 올라오지 않았습니다. 최신 등락은 아래에서 기술 조건을 붙이면 나옵니다.`);
    return note(`목록의 값, 등락, 거래대금은 ${d.day} 것입니다${inSession() ? '. 장중이라 계속 바뀌고, 15~20분 늦을 수 있습니다' : ''}.`);
  }
  const listNotes = () => [
    note('순서는 고른 값으로 줄을 세운 것일 뿐 추천이 아닙니다. 머리글을 누르면 정렬됩니다(보이는 100개가 아니라 조건에 맞는 전체를 정렬).'),
    pack.market === 'US' ? note('아주 작거나 거의 거래되지 않는 종목은 조금만 사고팔려도 크게 움직입니다. 그래서 처음에는 시가총액 20억 달러, 거래대금 1,000만 달러보다 작은 종목을 빼 둡니다. 거래대금은 값 × 거래량으로 어림한 것입니다. 업종은 체험판 자료가 매긴 것을 우리말로 옮기고 비슷한 것끼리 묶었습니다.')
      : note('아주 작거나 거의 거래되지 않는 종목은 조금만 사고팔려도 크게 움직입니다. 그래서 처음에는 시가총액 1,000억 원, 거래대금 10억 원보다 작은 종목을 빼 둡니다. ',
        pack.industry ? '업종은 체험판 자료가 매긴 것입니다.' : `시장의 모든 종목이 아니라 시장마다 시가총액 큰 순 1,000개와 많이 오르내린 100개씩입니다(전체: ${pack.info.map((d) => `${KR_NAME[d.market] || ''} ${fmt.int(d.total)}개`).join(', ')}, ETF·ETN 포함).`),
    note(`출처: ${[...new Set(pack.info.map((d) => String(d.source || '').replace(/\.?\s*$/, '')))].join(' · ')}.`)];
  const techNotes = () => [
    tech.by === 'chg' && pack.day && pack.day.day && pack.day.day < tech.day ? warn(`이 ${tech.pick.length}개는 목록에 적힌 ${dayName()} 등락 순으로 고른 것입니다. ${md(tech.day)}에 많이 움직인 종목이 빠져 있을 수 있습니다.`) : null,
    note(`기술 조건은 체험판 자료의 1년치 일봉 종가로 셈했고, 표의 값과 하루 등락은 ${tech.day} 것입니다(날짜가 다른 종목은 값 앞에 날짜를 적음). 시가총액은 새로 셈하지 않고 시장 목록에 적힌 ${dayName() ? `${dayName()} 값` : '값'}을 그대로 둡니다. 장중이면 마지막 봉은 아직 끝나지 않은 봉입니다. 52주 위치는 장중의 고가와 저가가 아니라 종가로 잽니다.`),
    note('시장 전체가 아니라 1단계에서 위에 온 종목만 살핀 결과입니다. 순서와 조건은 규칙일 뿐 추천이 아닙니다. 머리글을 누르면 정렬됩니다.')];

  const marketSeg = segmented(MARKETS, st.market, (v) => { const was = ccy(); st.market = v; save(); page = 0; if (was !== ccy()) pack = null; sort = presetSort(st.preset); drawFilters(); load(); }, '시장');
  const presetSeg = segmented(PRESETS, st.preset, (v) => { st.preset = v; sort = presetSort(v); changed(); }, '줄 세우기');
  const reload = button('목록 다시 받기', () => load(true), 'sm');
  const node = card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '시장에서 찾기'), h('span', { class: 'sub' }, '관심 목록에 없는 종목까지 조건으로 거르고 줄을 세웁니다')), h('div', { class: 'toolbar' }, marketSeg, presetSeg, reload, status), bar, body);
  drawFilters();
  return {
    node,
    // 이 갈래를 처음 열 때만 목록을 받는다
    show() { if (token) { if (pack) draw(true); return; } findKorean();
      if (mem && mem.pack && mem.pack.market === st.market && Date.now() - mem.pack.at < 900000) { token++; ({ pack, page, sort, tech, industries } = mem); drawFilters(); draw(); const t = body.querySelector('.tbl-wrap'); if (t) t.scrollTop = mem.top; findDay(pack); } else load(); },
    destroy() { alive = false; token++; techToken++; const t = body.querySelector('.tbl-wrap'); mem = { q: { us: st.us.q, kr: st.kr.q }, ...(pack ? { pack, page, sort, tech, industries, top: t ? t.scrollTop : 0 } : null) }; },
  };
}
