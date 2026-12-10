// 포트폴리오: 여러 종목을 묶어 상관, 효율적 투자선, 방법별 비중(최대 샤프·최소 분산·HRP·위험 균형·변동성 역수·같은 비중)과
// 그 비중을 과거에 적용한 결과(같은 기간, 걸어가며), 비중을 살 수 있는 수량으로 바꾼 표를 본다.
// 위쪽에서 종목을 바꿔도 바구니는 그대로 둔다(바구니는 이 보기 안에서 정한다).
import { h, mount, fmt, card, note, warn, table, stat, chip, isNum, select, segmented, field, numInput, checkbox, button, loading, errorBox, store, toast, josa } from '../ui/dom.js';
import { xyPlot, heatGrid, barList, keepPlace } from '../ui/plots.js';
import { getBars, noReturns, mapLimit, marketOf, majorUnit, normalizeSymbol, searchSymbols, RANGE_LABEL } from '../data/api.js';
import { simpleReturns, alignByDate, summarize, maxDrawdown, cagr, runSliced, dividendCloses, startsLate } from '../lib/stats.js';
import { allocate, meanCov, corrFromCov, portfolioStats, portfolioEquity, riskContributions, walkForwardSteps, walkForwardRun, convertCols, keyTime, defaultLot, discreteAllocation, heldUnits, heldAmounts, switchCash, quoteSide, byReason } from '../lib/portfolio.js';
import { readJournal } from '../lib/journal.js';
import { basketAdder } from './symboladd.js';
export { basketAdder };

const METHODS = ['maxSharpe', 'minVar', 'hrp', 'riskParity', 'inverseVol', 'equal'];
// 색은 방법을 따라간다(그림마다 같은 색)
const COLOR = { maxSharpe: '--s1', minVar: '--s2', hrp: '--s3', riskParity: '--s4', inverseVol: '--s5', equal: '--s6', my: '--s7' };
const RANGE_YEARS = { '1y': 1, '2y': 2, '5y': 5 }, MAX_ITEMS = 12, REBALANCE = 21, MIN_UNSEEN = 126, DAY = 86400;
const BASES = [['auto', '자동(통화가 섞이면 원)'], ['local', '각자 통화'], ['KRW', '원'], ['USD', '달러']];
const CCY_KO = { KRW: '원', USD: '달러', JPY: '엔', EUR: '유로', GBP: '파운드', HKD: '홍콩달러', CNY: '위안', TWD: '대만달러', CHF: '스위스프랑', CAD: '캐나다달러', AUD: '호주달러', INR: '루피', GBp: '펜스', ZAc: '남아공 센트', ILA: '아고라' };
const ccyName = (c) => CCY_KO[c] || c, money = (v, c) => `${fmt.price(v, c)}${CCY_KO[c] ? '' : ' '}${ccyName(c)}`;
const qty = (v) => (Number.isInteger(v) ? fmt.int(v) : fmt.num(v, 6).replace(/0+$/, ''));
const keyDate = (k) => fmt.date(keyTime(k));
const head = (title, sub = null) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, title), sub ? h('span', { class: 'sub' }, sub) : null);
const cap = (text) => h('div', { class: 'muted' }, text);
const wide = (c) => { c.classList.add('span2'); return c; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

const HELD_WHY = { qty: '수량을 적지 않음', short: '공매도', price: '지금 값이나 환율을 모름' };
const reasons = (items) => byReason(items).map(({ why, names }) => `${names.join(', ')}(${why})`).join(' · ');
// 함께 거래된 날이 모자랄 때 덧붙이는 글. 늦게 시작한 종목이 있거나 이미 가장 긴 기간이면 기간을 늘려도 소용이 없다
export function moreDaysText(late, longest) {
  return late.length ? `${josa(late.join(', '), '이/가')} 늦게 시작돼, 기간을 늘려도 함께 거래된 날은 늘지 않습니다. 그 종목을 빼면 더 긴 기간을 쓸 수 있습니다.` : longest ? '거래하는 날이 크게 다른 종목을 빼 보세요.' : '기간을 늘려 보세요.';
}

export default {
  id: 'portfolio', title: '포트폴리오', uses: [],
  async render(root, ctx) {
    // 기본 바구니: 지금 종목 + 관심 목록에서 같은 시장 종목(모자라면 목록 앞에서 채움), 여섯 개
    const defBasket = () => {
      const sym = ctx.state.symbol, mk = marketOf(sym), rest = ctx.watch.list().filter((x) => x.symbol !== sym), list = [{ symbol: sym, name: ctx.nameOf(sym) }, ...rest.filter((x) => marketOf(x.symbol) === mk)].slice(0, 6);
      for (const x of rest) { if (list.length >= 6) break; if (!list.some((o) => o.symbol === x.symbol)) list.push(x); }
      return list.map((x) => ({ symbol: x.symbol, name: x.name || x.symbol }));
    };
    const st = { range: '2y', rf: 3, cap: 100, shrink: true, mean: 'mean', pick: 'maxSharpe', my: {}, adj: true, base: 'auto', cost: 0.1, test: 'in', cash: 10000000, cashCcy: 'KRW', lots: {}, ...store.get('pf', {}) };
    if (!RANGE_YEARS[st.range]) st.range = '2y'; if (!isNum(st.rf)) st.rf = 3; if (!isNum(st.cap)) st.cap = 100; if (!isObj(st.my)) st.my = {}; if (!isObj(st.lots)) st.lots = {};
    if (!BASES.some(([v]) => v === st.base)) st.base = 'auto'; if (!isNum(st.cost) || st.cost < 0) st.cost = 0.1; if (!(st.cash > 0)) st.cash = 10000000; if (!['KRW', 'USD'].includes(st.cashCcy)) st.cashCcy = 'KRW';
    if (!Array.isArray(st.basket) || !st.basket.length) st.basket = defBasket();
    const save = () => store.set('pf', st);
    let alive = true, token = 0, timer = null, drawTimer = null, R = null;
    // 연결이 끊겨 실패한 요청(서버가 잠깐 응답하지 않을 때)은 한 번만 다시 받는다. 서버가 돌려준 오류(없는 종목 등)는 다시 받지 않는다
    const waits = new Set(), pause = (ms) => new Promise((res) => { const id = setTimeout(() => { waits.delete(id); res(); }, ms); waits.add(id); });
    const fetchBars = async (sym, range) => { try { return await getBars(sym, '1d', range); } catch (e) { if (!e.offline || !alive) throw e; await pause(800); return getBars(sym, '1d', range); } };
    const fetchOne = async (sym, range) => { const b = await fetchBars(sym, range), why = noReturns(b); if (why) throw new Error(why); return b; };
    const basketEl = h('div', { class: 'pill-list' }), found = h('div', { class: 'pill-list', 'aria-live': 'polite' }), out = h('div', { class: 'col', style: { gap: '12px' } });
    const addInp = h('input', { class: 'inp', type: 'search', placeholder: '이름이나 기호 (예: 카카오, AAPL)', 'aria-label': '바구니에 넣을 종목의 이름이나 기호', style: { width: '220px' }, onkeydown: (e) => { if (e.key === 'Enter') lookup(addInp.value.trim()); } });

    // ---- 바구니
    const removeItem = (symbol) => { const i = st.basket.findIndex((x) => x.symbol === symbol); st.basket = st.basket.filter((x) => x.symbol !== symbol); compute(); const b = basketEl.querySelectorAll('button'); if (b.length) b[Math.min(Math.max(i, 0), b.length - 1)].focus(); };
    const drawBasket = () => mount(basketEl, st.basket.map((w) => h('span', { class: 'chip' }, h('b', null, w.name || w.symbol), w.name && w.name !== w.symbol ? w.symbol : null,
      h('button', { class: 'btn xs ghost', type: 'button', title: `${w.name || w.symbol} 빼기`, 'aria-label': `${w.name || w.symbol} 빼기`, onclick: () => removeItem(w.symbol) }, '×'))));
    const say = (text) => mount(found, text ? h('span', { class: 'muted' }, text) : null);
    const canAdd = (s) => { const why = st.basket.some((x) => x.symbol === s) ? '이미 바구니에 있습니다' : st.basket.length >= MAX_ITEMS ? `바구니에는 ${MAX_ITEMS}종목까지 넣을 수 있습니다` : ''; if (why) toast(why); return !why; };
    const { add, lookup } = basketAdder({ alive: () => alive, price: (s) => getBars(s, '1d', st.range), search: searchSymbols, ready: canAdd, say, tell: toast,
      put: (s, name, b) => { const known = ctx.nameOf(s); st.basket.push({ symbol: s, name: name || (known !== s ? known : (b && b.name) || s) }); if (name || normalizeSymbol(addInp.value) === s) addInp.value = ''; compute(); },
      list: (items) => mount(found, items.map((it) => h('button', { class: 'btn xs', type: 'button', title: `${it.exchange || ''} ${it.type || ''}`.trim(), onclick: async () => { if (!(await add(it.symbol, it.name)) && alive) toast(`${josa(it.name, '은/는')} 시세를 주지 않는 종목이라 넣지 못했습니다`); } }, `${it.name} (${it.symbol})`))) });

    // ---- 시세를 받아 통화와 날짜를 맞추고 배분을 계산한다
    const badReason = (x) => (x.b && x.b.error) || (x.b && Array.isArray(x.b.c) && x.b.c.length > 30 ? '기간 내내 값이 그대로' : '봉이 30개 이하');
    const fxRetry = () => button('환율 다시 받기', compute, 'xs');
    const alignOf = (list) => alignByDate(list.map((x) => ({ t: x.b.t, c: x.px, gmtoffset: x.b.gmtoffset })));
    // 고른 기간보다 늦게 시세가 시작되는 종목(늦은 순)과, 그 종목을 뺐을 때 쓸 수 있는 날 수. 하나가 묶음 전체의 기간을 줄이므로 화면에 알린다
    const lateOf = (ok) => { const end = Math.max(...ok.map((x) => keyTime(x.last))); return ok.filter((x) => startsLate([keyTime(x.first), end], RANGE_YEARS[st.range])).sort((a, b) => b.first - a.first); };
    const moreDays = (ok) => moreDaysText(lateOf(ok).map((x) => `${x.name}의 시세`), st.range === '5y');
    function lateNote(ok, days) {
      const late = lateOf(ok);
      if (!late.length) return null;
      const without = (gone) => { const rest = ok.filter((x) => !gone.includes(x)); return rest.length >= 2 ? alignOf(rest).keys.length : 0; }, one = without([late[0]]), all = late.length > 1 ? without(late) : 0, x = late[0];
      return warn(`고른 기간은 ${RANGE_LABEL[st.range]}이지만 ${late.map((l) => `${l.name}의 시세가 ${keyDate(l.first)}부터`).join(', ')}라, 모든 종목이 함께 거래된 날은 ${fmt.int(days)}일뿐입니다. `,
        one > days ? `${josa(x.name, '을/를')} 빼면 ${fmt.int(one)}일을 쓸 수 있습니다. ` : '', all > one ? `${late.length}종목을 모두 빼면 ${fmt.int(all)}일입니다. ` : '',
        one > days ? button(late.length > 1 ? `${x.name} 빼기` : '이 종목 빼기', () => removeItem(x.symbol), 'xs') : null);
    }
    async function compute() {
      const my = ++token, stale = () => !alive || my !== token; clearTimeout(timer); clearTimeout(drawTimer); R = null; save(); drawBasket();
      if (st.basket.length < 2) { mount(out, note('종목을 둘 이상 넣어 주세요. 한 종목만으로는 묶었을 때의 효과를 계산할 수 없습니다.')); return; }
      mount(out, loading(`시세를 받는 중… (${st.basket.length}종목, ${RANGE_LABEL[st.range]})`));
      const range = st.range, got = await mapLimit(st.basket, 4, (w) => fetchOne(w.symbol, range)); if (stale()) return;
      const all = st.basket.map((w, i) => ({ ...w, b: got[i] })), ok = all.filter((x) => x.b && !x.b.error && Array.isArray(x.b.c) && x.b.c.length > 30 && x.b.c.some((v) => v !== x.b.c[0])), bad = all.filter((x) => !ok.includes(x)).map((x) => ({ ...x, why: badReason(x) })), again = bad.some((x) => x.b && x.b.error) ? button('다시 받기', compute, 'xs') : null;
      const badText = bad.length ? ` 계산에 넣지 못한 종목: ${reasons(bad)}. ` : '';
      if (ok.length < 2) { mount(out, note(`시세를 쓸 수 있는 종목이 ${ok.length}개뿐이라 계산할 수 없습니다(둘 이상 필요).${badText}`, again)); return; }
      // 이름을 몰랐던 종목은 시세에 딸려 온 이름으로 채운다
      let renamed = false; for (const x of ok) if (x.name === x.symbol && x.b.name && x.b.name !== x.symbol) { const it = st.basket.find((w) => w.symbol === x.symbol); if (it) { it.name = x.name = x.b.name; renamed = true; } }
      if (renamed) { save(); drawBasket(); }
      for (const x of ok) {
        const u = x.b.currency || '', keys = alignByDate([x.b]).keys;
        x.ccy = u && u !== 'pt' && u !== '%' && !u.includes('/') ? x.b.money : null;   // 지수·금리·환율은 돈으로 매긴 값이 아니라 환율로 바꾸지 않는다
        x.first = keys[0]; x.last = keys[keys.length - 1]; const dv = st.adj !== false ? dividendCloses(x.b) : null; x.adjusted = !!dv; x.rebuilt = !!dv && dv.rebuilt; x.px = dv ? dv.c : x.b.c;
      }
      const ccys = [...new Set(ok.map((x) => x.ccy).filter(Boolean))], want = st.base === 'local' || (st.base === 'auto' && ccys.length < 2) ? null : st.base === 'auto' ? 'KRW' : st.base;
      // 환율: 기준 통화로 바꿀 때와 금액을 수량으로 바꿀 때 쓴다. 야후의 XXX=X 는 1달러에 몇 XXX 인지
      const fxList = [...new Set([...ccys, 'KRW'])].filter((c) => c !== 'USD'), fxGot = await mapLimit(fxList, 3, (c) => fetchOne(`${c}=X`, range)); if (stale()) return;
      const fx = {}; fxList.forEach((c, i) => { const b = fxGot[i]; if (b && !b.error && b.c && b.c.length) { const a = alignByDate([b]); fx[c] = { keys: a.keys, c: a.cols[0] }; } });
      const noFx = want ? [...new Set([...ccys.filter((c) => c !== want), ...(ccys.some((c) => c !== want) ? [want] : [])])].filter((c) => c !== 'USD' && !fx[c]) : [], base = noFx.length ? null : want;
      let al = alignOf(ok), dropped = 0;
      if (base && ccys.some((c) => c !== base)) { const cv = convertCols(al, ok.map((x) => x.ccy), base, fx); dropped = cv.dropped; al = cv; }
      if (al.keys.length < 61) { mount(out, note(`모든 종목이 함께 거래된 날이 ${al.keys.length}일뿐입니다(60일 넘게 필요). ${moreDays(ok)}${badText}`, again), lateNote(ok, al.keys.length)); return; }
      mount(out, loading('배분을 계산하는 중…'));
      timer = setTimeout(() => {
        if (stale()) return;
        try {
          const cols = al.cols.map(simpleReturns), T = cols[0].length, tk = al.keys.map(keyTime), years = (tk[tk.length - 1] - tk[0]) / (365.25 * DAY), ppy = years > 0 ? T / years : 252;
          const opts = { ppy, rf: st.rf / 100, cap: st.cap / 100, shrink: st.shrink ? 0.1 : 0, mean: st.mean };
          R = { ok, bad, again, al, cols, T, tk, years, ppy, opts, rf: opts.rf, res: allocate(cols, opts), rawCorr: corrFromCov(meanCov(cols, ppy).cov), ccys, base, noFx, fx, dropped, wf: null };
          draw();
        } catch (e) { console.error(e); mount(out, errorBox(e, compute)); }
      }, 30);
    }

    // 값을 고치고 Tab 으로 옮겨 간 뒤에 그리도록 한 박자 늦춘다. 초점과 스크롤 자리는 keepPlace 가 지킨다
    const redraw = () => { save(); clearTimeout(drawTimer); drawTimer = setTimeout(() => { if (alive && R) keepPlace(out, draw); }, 0); };
    let rulesOpen = false;   // '방법마다 비중을 정하는 규칙'을 펴 두었는지

    // ---- 계산 결과와 '내 비중'으로 화면을 그린다(비중·비용·금액만 바꿀 때는 시세를 다시 받지 않는다)
    function draw() {
      const { ok, bad, again, al, cols, T, tk, years, ppy, rf, res, rawCorr, ccys, base, noFx, fx, dropped } = R, n = ok.length, names = ok.map((x) => x.name || x.symbol), M = res.methods, cost = st.cost / 100;
      const raw = ok.map((x) => (isNum(st.my[x.symbol]) ? Math.max(0, st.my[x.symbol]) : 100 / n)), sum = raw.reduce((a, b) => a + b, 0), myW = sum > 0 ? raw.map((v) => v / sum) : raw.map(() => 1 / n);
      const all = [...METHODS.map((id) => ({ id, name: M[id].name, w: M[id].w, ret: M[id].ret, vol: M[id].vol, sharpe: M[id].sharpe, rc: M[id].rc })), { id: 'my', name: '내 비중', w: myW, ...portfolioStats(myW, res.mu, res.cov, rf), rc: riskContributions(myW, res.cov) }];
      for (const m of all) { m.eq = portfolioEquity(cols, m.w, REBALANCE, cost); m.bs = summarize(m.eq, tk, { rf, ppy }); }
      const pick = all.find((m) => m.id === st.pick) || all[0], pickSeg = () => field('볼 방법', segmented(all.map((m) => [m.id, m.name]), pick.id, (v) => { st.pick = v; redraw(); }, '볼 방법'));
      const noAdj = ok.filter((x) => st.adj !== false && !x.adjusted), basis = [base ? `${ccyName(base)} 기준` : ccys.length > 1 ? '각자 통화 기준' : null, st.adj !== false ? '배당 포함' : '배당 제외'].filter(Boolean).join(' · ');

      const notices = [], late = lateNote(ok, al.keys.length); if (late) notices.push(late);
      if (noFx.length) notices.push(warn(`환율(${noFx.map(ccyName).join(', ')})을 받지 못해 한 통화로 바꾸지 못했습니다. 환율 변동을 넣지 않고 각자 통화로 본 수익률로 계산합니다. `, fxRetry()));
      else if (ccys.length > 1 && !base) notices.push(warn(`통화가 섞여 있습니다(${ccys.map(ccyName).join(', ')}). 환율 변동은 넣지 않고 각자 통화로 본 수익률로 계산합니다. 한 통화로 투자하면 결과가 달라집니다. '기준 통화'에서 원이나 달러를 고르면 환율까지 넣습니다.`));
      else if (!base && ccys.length === 1 && ccys[0] !== 'KRW') notices.push(note(`${josa(ccyName(ccys[0]), '으로/로')} 본 결과입니다. 원으로 투자하면 환율 변동이 더해집니다. '기준 통화'에서 원을 고르면 넣어 계산합니다.`));
      if (base && ccys.some((c) => c !== base)) {
        const skip = ok.filter((x) => !x.ccy).map((x) => x.name);
        notices.push(note(`${ccys.filter((c) => c !== base).map(ccyName).join('·')} 값을 날마다 그날 환율로 ${josa(ccyName(base), '으로/로')} 바꿔 계산했습니다. ${rateText(ccys.filter((c) => c !== base), base)} 환율은 런던 시각 하루의 마지막 값이라 장이 끝난 때와 몇 시간 차이가 날 수 있고, 쉬는 날에는 바로 앞 날의 값을 씁니다.${dropped ? ` 환율이 없는 ${dropped}일은 뺐습니다.` : ''}${skip.length ? ` ${josa(skip.join(', '), '은/는')} 돈으로 매긴 값이 아니라 바꾸지 않았습니다.` : ''}`));
      }
      if (noAdj.length) notices.push(note(`배당을 넣은 값(수정 종가)이 없어 종가로 계산한 종목: ${noAdj.map((x) => x.name).join(', ')}`));
      const redone = ok.filter((x) => x.rebuilt); if (redone.length) notices.push(note(`시세 출처의 수정 종가에 배당이 제대로 들어 있지 않아, 배당 기록으로 다시 계산한 종목: ${redone.map((x) => x.name).join(', ')}`));
      if (new Set(ok.map((x) => marketOf(x.symbol))).size > 1) notices.push(note('거래 시간이 다른 시장이 섞여 있습니다. 같은 날짜의 수익률이라도 서로 다른 시간대의 움직임이어서 상관이 실제보다 낮게 나올 수 있고, 모든 종목이 함께 거래된 날만 씁니다.'));
      if (bad.length) notices.push(warn(`이번 계산에서 빠진 종목(바구니에는 그대로 있습니다): ${reasons(bad)} `, again));
      for (const id of ['maxSharpe', 'riskParity']) if (M[id].note) notices.push(note(`${M[id].name}: ${M[id].note}.`));
      const enough = Math.floor(100 / st.cap + 1e-9) + 1;
      if (res.capRaised) notices.push(warn(`종목당 최대 비중 ${fmt.num(st.cap, 0)}% × ${n}종목 = ${fmt.num(st.cap * n, 0)}%라 비중의 합을 100%로 맞출 수 없습니다. 그래서 최대 비중을 ${fmt.pct(res.capUsed, 1)}(= 100% ÷ ${n})로 올려 계산했고, 이때는 최대 샤프와 최소 분산도 같은 비중이 됩니다. 차이를 보려면 ${enough <= MAX_ITEMS ? `종목을 ${enough}개 이상 넣거나 ` : ''}최대 비중을 ${fmt.num(Math.ceil(1000 / n) / 10, 1)}%보다 크게 잡아 주세요.`));
      else if (res.capUsed * n <= 1 + 1e-9) notices.push(note(`종목당 최대 비중 ${fmt.num(st.cap, 0)}% × ${n}종목 = 100%라, 최대 샤프와 최소 분산도 같은 비중이 되는 길밖에 없습니다. 차이를 보려면 최대 비중을 더 크게 잡아 주세요.`));
      const calm = ok.filter((x, i) => res.assets[i].vol < 0.02);
      if (calm.length) notices.push(note(`현금처럼 거의 출렁이지 않는 종목이 있습니다(${calm.map((x) => x.name).join(', ')}). 이런 종목은 기대수익률이 무위험 수익률(${fmt.num(st.rf, 1)}%)보다 조금만 높아도 최대 샤프 비중을 거의 다 가져갑니다. 무위험 수익률을 지금 단기 금리에 가깝게 넣어 주세요.`));

      // 종목별 통계
      const aRows = ok.map((x, i) => { const c = al.cols[i], a = res.assets[i]; return { name: names[i], symbol: x.symbol, ccy: x.ccy || '-', ret: a.ret, real: cagr(c, years), vol: a.vol, sharpe: a.vol > 0 ? (a.ret - rf) / a.vol : NaN, total: c[c.length - 1] / c[0] - 1, mdd: maxDrawdown(c).mdd }; }), odd = aRows.filter((r) => r.ret > 0 && r.total < 0);
      const assetCard = wide(card(head('종목별 통계', `${fmt.date(tk[0])} ~ ${fmt.date(tk[tk.length - 1])} · 함께 거래된 ${fmt.int(al.keys.length)}일 · ${basis}`), table({ rows: aRows, columns: [
        { key: 'name', label: '종목', render: (r) => h('span', null, r.name, ' ', r.name !== r.symbol ? h('span', { class: 'muted' }, r.symbol) : null) }, { key: 'ccy', label: '통화' },
        { key: 'ret', label: '연 기대수익률', align: 'r', value: (r) => r.ret, render: (r) => fmt.spct(r.ret, 1), title: st.mean === 'ewma' ? '최근 값에 더 큰 비중을 둔 일간 수익률 평균 × 한 해 거래일 수' : '일간 수익률의 단순 평균 × 한 해 거래일 수' },
        { key: 'real', label: '실제 연환산', align: 'r', value: (r) => r.real, render: (r) => fmt.spct(r.real, 1), title: '처음부터 끝까지 들고 있었다면 한 해에 몇 %씩 번 셈인지(복리)' },
        { key: 'vol', label: '연 변동성', align: 'r', value: (r) => r.vol, render: (r) => fmt.pct(r.vol, 1) }, { key: 'sharpe', label: '샤프', align: 'r', value: (r) => r.sharpe, render: (r) => fmt.num(r.sharpe, 2) },
        { key: 'total', label: '기간 총수익률', align: 'r', value: (r) => r.total, render: (r) => fmt.spct(r.total, 1) }, { key: 'mdd', label: '최대 낙폭', align: 'r', value: (r) => r.mdd, render: (r) => fmt.pct(r.mdd, 1) }] }),
      odd.length ? warn(`${odd.map((r) => `${r.name}(기간 총수익률 ${fmt.spct(r.total, 1)})`).join(', ')}: 기간 동안 내렸는데도 연 기대수익률은 플러스입니다. 까닭은 바로 아래에 적었습니다.`) : null,
      note(st.mean === 'ewma' ? '연 기대수익률은 최근 값에 더 큰 비중을 둔 일간 수익률의 평균을 한 해로 늘린 값입니다. 최근에 덜 내렸거나 크게 출렁인 종목은 실제로 번 수익(실제 연환산)보다 높게 나올 수 있습니다.' : '연 기대수익률은 일간 수익률의 단순 평균을 한 해로 늘린 값입니다. 크게 출렁인 종목일수록 실제로 번 수익(실제 연환산)보다 높게 나오고, 그 차이는 대략 변동성을 제곱한 값의 절반입니다. 비중을 정하는 계산에는 단순 평균을 쓰는 것이 맞아 두 값을 나란히 적었습니다.'),
      note(`한 해를 ${Math.round(ppy)}거래일로 셈했습니다(모든 종목이 함께 거래된 날 기준). ${st.adj !== false ? '배당을 받아 그 종목을 다시 샀다고 본 수정 종가 기준입니다.' : '배당은 넣지 않은 종가 기준입니다.'} 머리글을 누르면 정렬됩니다.`)));

      // 상관
      const lim = n > 8 ? 4 : 6, shorts = ok.map((x, i) => { const nm = names[i], sb = x.symbol.replace(/\.[A-Z]{1,3}$/, ''); return nm.length <= lim ? nm : /^[A-Z-]{1,6}$/.test(sb) ? sb : `${nm.slice(0, lim - 1)}…`; });
      const corrCard = card(head('상관', '일간 수익률끼리'), heatGrid({ rows: names, cols: shorts, values: rawCorr, format: (v) => fmt.num(v, 2), max: 1, title: '상관계수(−1 ~ +1)', cellTitle: (i, j, v) => `${names[i]} · ${names[j]}: ${fmt.num(v, 2)}` }),
        note(`1에 가까울수록 같이 움직이고, 낮거나 음수일수록 묶었을 때 위험이 더 줄어듭니다.${st.shrink && n > 2 ? ' 비중을 정할 때는 이 값을 종목들의 평균 상관 쪽으로 10% 당겨 씁니다. 짧은 기간에 우연히 나온 높고 낮은 상관을 덜 믿으려는 것입니다.' : ''}`));

      // 효율적 투자선
      const frontCard = card(head('효율적 투자선', '같은 위험에서 기대수익률이 가장 높은 조합들'), xyPlot({ height: 310, xType: 'linear', xLabel: '연 변동성', yLabel: '연 기대수익률', xFormat: (v) => fmt.pct(v, 0), yFormat: (v) => fmt.pct(v, 0), table: false, legend: true, title: '효율적 투자선과 방법별 위치',
        series: [{ name: '효율적 투자선', x: res.frontier.map((p) => p.vol), y: res.frontier.map((p) => p.ret), color: '--text-2' },
          { name: '종목', type: 'scatter', color: '--text-3', r: 4, points: ok.map((x, i) => ({ x: res.assets[i].vol, y: res.assets[i].ret, label: names[i] })) },
          ...all.map((m) => ({ name: m.name, type: 'scatter', color: COLOR[m.id], r: 6, labels: false, points: [{ x: m.vol, y: m.ret, label: m.name, tip: `샤프 ${fmt.num(m.sharpe, 2)}` }] }))] }),
        note(`회색 점은 종목 하나씩, 나머지 점은 방법별 배분입니다(점을 가리키면 이름과 값이 뜹니다). 선 위의 점일수록 같은 위험에서 기대수익률이 높습니다. 값은 아래 표에도 있습니다.${res.capUsed < 1 ? ` 종목당 최대 비중을 ${fmt.pct(res.capUsed, res.capRaised ? 1 : 0)}로 묶었기 때문에 선이 종목 점까지 닿지 않을 수 있습니다.` : ''}`));

      // 방법별 비중, 위험 기여도
      const mx = Math.max(0.01, ...pick.w, ...pick.rc.map(Math.abs)), hedge = pick.rc.some((v) => v < -0.005);
      const weightCard = wide(card(head('방법별 비중', '합 100%, 공매도 없음'), table({ rows: ok.map((x, i) => ({ name: names[i], i })), columns: [{ key: 'name', label: '종목' }, ...all.map((m) => ({ key: m.id, label: m.name, align: 'r', value: (r) => m.w[r.i], render: (r) => fmt.pct(m.w[r.i], 1) }))] }),
        h('div', { class: 'toolbar' }, pickSeg()),
        h('div', { class: 'grid g2' }, h('div', { class: 'col' }, cap(`${pick.name}: 비중`), barList(ok.map((x, i) => ({ label: names[i], value: pick.w[i] })), { max: mx, color: COLOR[pick.id], labelWidth: 104 })),
          h('div', { class: 'col' }, cap(`${pick.name}: 위험 기여도(전체 변동성 가운데 이 종목 몫)`), barList(ok.map((x, i) => ({ label: names[i], value: pick.rc[i], text: fmt.pct(pick.rc[i], 1) })), { max: mx, color: COLOR[pick.id], labelWidth: 104 }))),
        note(`비중이 작아도 변동성이 크거나 다른 종목과 같이 움직이면 위험 기여도는 큽니다.${hedge ? ' 기여도가 마이너스인 종목은 나머지와 거꾸로 움직여 전체 변동성을 줄여 주는 종목입니다.' : ''}`),
        h('details', { open: rulesOpen, ontoggle: (e) => { rulesOpen = e.target.open; } }, h('summary', null, '방법마다 비중을 정하는 규칙'), h('ul', { class: 'note' }, [
          '최대 샤프: 과거 기대수익률과 변동성으로 볼 때 위험에 견준 수익이 가장 큰 조합. 과거 수익률에 가장 많이 기대므로 기간을 조금만 바꿔도 크게 달라집니다.',
          '최소 분산: 전체 변동성이 가장 작은 조합. 기대수익률은 보지 않습니다.',
          'HRP(계층적 위험 균형): 비슷하게 움직이는 종목끼리 묶은 뒤 묶음 사이, 묶음 안에서 차례로 위험을 나눕니다.',
          '위험 균형: 위험 기여도가 종목마다 같아지는 비중.',
          '변동성 역수: 많이 출렁이는 종목일수록 적게 담습니다. 종목 사이 상관은 보지 않습니다.',
          '같은 비중: 종목 수로 똑같이 나눕니다.'].map((t) => h('li', null, t))))));

      const calcBox = h('div', { class: 'col' }), btBox = h('div', { class: 'col' });
      const calcCard = wide(card(head('금액을 수량으로 바꾸기', '비중대로 나누면 몇 주인지 · 계산 결과이며 권유가 아닙니다'), h('div', { class: 'toolbar' }, pickSeg()), calcBox));
      const btCard = wide(card(head('방법별 배분의 과거 성과', basis), btBox));

      // 내 비중
      const mine = all[all.length - 1], mineHeld = ownHoldings(), own = mineHeld.total > 0 ? mineHeld.amounts.map((v) => v / mineHeld.total) : null;
      const setMy = (w) => { ok.forEach((x, i) => { st.my[x.symbol] = Math.round(w[i] * 10000) / 100; }); redraw(); };
      const myCard = wide(card(head('내 비중', '직접 넣어 견주기'),
        h('div', { class: 'toolbar' }, ok.map((x, i) => field(`${names[i]} (%)`, numInput(Math.round(raw[i] * 10) / 10, (v) => { st.my[x.symbol] = Math.max(0, v); redraw(); }, { min: 0, max: 100, step: 1, width: 76 })))),
        h('div', { class: 'toolbar' }, h('span', { class: 'muted' }, `넣은 값의 합 ${fmt.num(sum, 1)}%${Math.abs(sum - 100) > 0.1 ? ' → 비율은 그대로 두고 합이 100%가 되게 맞춰 계산합니다' : ''}`),
          button('합 100%로 맞추기', () => setMy(myW), 'sm'), button('같은 비중으로', () => setMy(ok.map(() => 1 / n)), 'sm'),
          pick.id !== 'my' ? button(`'${pick.name}' 비중 가져오기`, () => setMy(pick.w), 'sm') : null, own ? button('일지의 지금 보유대로', () => setMy(own), 'sm') : null),
        h('div', { class: 'stats' }, stat('기대수익률', fmt.spct(mine.ret, 1), '연율'), stat('예상 변동성', fmt.pct(mine.vol, 1), '연율'), stat('예상 샤프', fmt.num(mine.sharpe, 2), `무위험 ${fmt.num(st.rf, 1)}%`), stat('기간 총수익률', fmt.spct(mine.bs.totalReturn, 1), `연환산 ${fmt.spct(mine.bs.cagr, 1)}`), stat('최대 낙폭', fmt.pct(mine.bs.maxDrawdown, 1), '기간 중'),
          stat('위험이 가장 몰린 종목', names[mine.rc.indexOf(Math.max(...mine.rc))], `기여도 ${fmt.pct(Math.max(...mine.rc), 0)}`)),
        note('값을 고치면 투자선 그림(내 비중 점), 비중 표, 과거 성과, 수량 표에 바로 반영됩니다. 값은 이 브라우저에 기억됩니다.')));

      drawCalc(); drawTest();
      // 종목이 다섯 이상이면 상관 격자가 반쪽 칸에 들어가지 않으므로 두 칸 모두 넓게 쓴다
      if (n >= 5) { wide(corrCard); wide(frontCard); }
      mount(out, notices, h('div', { class: 'grid g2' }, assetCard, corrCard, frontCard, weightCard, calcCard, btCard, myCard),
        note(`기대수익률은 ${st.mean === 'ewma' ? '최근 값에 더 큰 비중을 둔 과거 평균(반감기 약 반년)' : '과거 일간 수익률의 평균'}을 연율로 바꾼 값입니다. 과거 평균이 앞으로도 이어진다는 보장은 없고, 이 값이 조금만 달라져도 최대 샤프 비중은 크게 바뀝니다. 종목당 최대 비중(${res.capRaised ? `넣은 값 ${fmt.num(st.cap, 0)}% 대신 ${fmt.pct(res.capUsed, 1)}` : `${fmt.num(st.cap, 0)}%`})은 최대 샤프와 최소 분산에만 적용됩니다. 무위험 수익률의 처음 값 연 3%는 정해 둔 어림값입니다. 이 보기의 모든 값은 정해 둔 규칙을 과거 자료에 적용한 계산 예시이며 특정 비중을 권하는 것이 아닙니다.`));

      // ---- 환율 하나(가장 최근 날). from 1단위가 to 로 얼마인지
      function cross(from, to) {
        if (from === to) return { rate: 1, key: null };
        const a = from === 'USD' ? null : fx[from], b = to === 'USD' ? null : fx[to]; if ((from !== 'USD' && !a) || (to !== 'USD' && !b)) return { rate: NaN, key: null };
        const end = (s) => (s ? s.c[s.c.length - 1] : 1); return { rate: end(b) / end(a), key: Math.min(...[a, b].filter(Boolean).map((s) => s.keys[s.keys.length - 1])) };
      }
      function rateText(list, to) { const t = list.map((c) => { const r = cross(c, to); if (!(r.rate > 0)) return ''; const q = quoteSide(c, to, r.rate); return `1${ccyName(q.one)} = ${fmt.num(q.rate, q.rate >= 100 ? 2 : 4)}${ccyName(q.other)}(${keyDate(r.key)})`; }).filter(Boolean).join(', '); return t ? `가장 최근 환율은 ${t}입니다.` : ''; }
      // 한 주(개)의 값을 금액 통화로. 펜스처럼 잔돈 단위인 값은 큰 단위로 고친다
      function unitPrice(x) { const c = x.b.c[x.b.c.length - 1]; return x.ccy ? (c / majorUnit((x.b.meta || {}).currency).per) * cross(x.ccy, st.cashCcy).rate : NaN; }
      // 일지에 적은 보유 수량의 평가액. 바구니에 든 것만 보되, 시세를 받지 못해 이번 계산에서 빠진 종목(bad)도 들고 있으면 셈하지 못한 것으로 친다. amounts 의 앞쪽은 ok 와 같은 차례다
      function ownHoldings() { const held = heldUnits(readJournal()); return { held, ...heldAmounts([...ok.map((x) => ({ symbol: x.symbol, price: unitPrice(x) })), ...bad.map((x) => ({ symbol: x.symbol, price: NaN }))], held) }; }

      // ---- 금액 → 수량
      function drawCalc() {
        const { held, missing, total: heldValue } = ownHoldings(), px = ok.map(unitPrice), lots = ok.map((x) => (isNum(st.lots[x.symbol]) && st.lots[x.symbol] > 0 && defaultLot(x.symbol) !== undefined ? st.lots[x.symbol] : defaultLot(x.symbol))), d = discreteAllocation(pick.w, px, st.cash, lots), cc = st.cashCcy;
        const hasHeld = ok.some((x) => held.has(x.symbol));
        const rows = ok.map((x, i) => ({ i, name: names[i], x, lot: lots[i], def: defaultLot(x.symbol), units: d.units[i], held: held.get(x.symbol) }));
        const lotCell = (r) => (r.def === undefined ? '-' : h('input', { class: 'inp num', type: 'number', min: 0, step: 'any', value: r.lot > 0 ? r.lot : '', placeholder: r.def === 0 ? '소수' : '넣기', 'aria-label': `${r.name} 거래 단위`, style: { width: '76px' }, onchange: (e) => { const v = parseFloat(e.target.value); if (v > 0) st.lots[r.x.symbol] = v; else delete st.lots[r.x.symbol]; redraw(); } }));
        const diff = (r) => { if (r.units == null || (r.held && r.held.noQty)) return '-'; const q = r.units - (r.held ? r.held.qty : 0); return Math.abs(q) < 1e-8 ? '그대로' : `${q > 0 ? '+' : ''}${qty(q)}`; };
        const columns = [{ key: 'name', label: '종목', render: (r) => h('span', { class: 'pf-name' }, r.name) }, { key: 'w', label: '목표 비중', align: 'r', render: (r) => (r.cash ? '' : fmt.pct(pick.w[r.i], 1)) },
          { key: 'px', label: '한 주 값', align: 'r', render: (r) => (r.cash ? '' : !r.x.ccy ? '-' : h('span', { title: px[r.i] > 0 && r.x.ccy !== cc ? `${cc === 'KRW' ? '원으로' : '달러로'} 바꾸면 ${money(px[r.i], cc)}` : null }, `${money(r.x.b.c[r.x.b.c.length - 1], r.x.b.currency)} `, h('span', { class: 'muted' }, keyDate(r.x.last).slice(5)))) },
          { key: 'lot', label: '거래 단위', align: 'r', title: '한 번에 사고팔 수 있는 가장 작은 수량. 증권사에 따라 다르면 고쳐 주세요.', render: (r) => (r.cash ? '' : lotCell(r)) },
          { key: 'units', label: '수량', align: 'r', render: (r) => (r.cash ? '' : r.units == null ? '-' : h('b', null, qty(r.units))) }, { key: 'value', label: '금액', align: 'r', render: (r) => (r.cash ? money(d.left, cc) : r.units == null ? '-' : money(d.value[r.i], cc)) },
          { key: 'real', label: '실제 비중', align: 'r', render: (r) => fmt.pct(r.cash ? d.left / st.cash : d.real[r.i], 1) }, { key: 'diff', label: '목표와 차이', align: 'r', render: (r) => (r.cash ? '' : `${fmt.spct(d.diff[r.i], 1)}p`) },
          ...(hasHeld ? [{ key: 'held', label: '지금 보유', align: 'r', title: "매매 일지의 '보유 중' 항목을 더한 수량(공매도는 마이너스)", render: (r) => (r.cash ? '' : r.def === undefined ? '-' : !r.held ? '0' : !r.held.noQty ? qty(r.held.qty) : [r.held.qty ? `${qty(r.held.qty)} + ` : '', '수량 모름']) }, { key: 'move', label: '맞추려면', align: 'r', title: '이 표의 수량에서 지금 보유 수량을 뺀 값. 일지에 수량을 적지 않은 항목이 있으면 셈하지 않습니다.', render: (r) => (r.cash ? '' : diff(r)) }] : [])];
        const small = rows.filter((r) => r.lot > 0 && px[r.i] > 0 && pick.w[r.i] > 0.0005 && pick.w[r.i] * st.cash < r.lot * px[r.i]), ask = rows.filter((r) => r.lot === null), no = rows.filter((r) => r.def === undefined), noRate = rows.filter((r) => r.def !== undefined && !(px[r.i] > 0));
        const outside = [...held].filter(([s]) => !st.basket.some((x) => x.symbol === s)).map(([s, e]) => e.name || s), foreign = ccys.filter((c) => c !== cc);
        mount(calcBox, h('div', { class: 'toolbar' }, field('금액', numInput(st.cash, (v) => { if (v > 0) { st.cash = v; redraw(); } }, { min: 0, step: cc === 'KRW' ? 100000 : 100, width: 130 }), cc === 'KRW' ? `${fmt.compact(st.cash, 0)} 원` : `${fmt.compact(st.cash, 0)} 달러`),
          field('금액의 통화', select([['KRW', '원'], ['USD', '달러']], cc, (v) => { const c = switchCash(st.cash, cross(cc, v).rate); if (c) { st.cash = c; st.cashCcy = v; } else toast('환율을 받지 못해 금액의 통화를 바꾸지 못했습니다. 금액과 통화를 그대로 둡니다.'); redraw(); })),
          heldValue > 0 ? button('지금 보유한 만큼의 금액으로', () => { st.cash = Math.round(heldValue); redraw(); }, 'sm') : null),
        table({ rows: [...rows, { cash: true, name: '남는 현금' }], columns }),
        small.length ? warn(`목표 금액이 거래 단위 하나의 값보다 작은 종목이 있습니다(${small.map((r) => r.name).join(', ')}). 비중대로 담으려면 금액이 더 커야 합니다.`) : null,
        ask.length ? warn(`홍콩 주식은 거래 단위가 종목마다 다릅니다(${ask.map((r) => r.name).join(', ')}). 표의 '거래 단위' 칸에 직접 넣어 주세요. 넣기 전에는 그 몫을 현금으로 둡니다.`) : null,
        no.length ? note(`${josa(no.map((r) => r.name).join(', '), '은/는')} 지수·환율·선물이라 주식처럼 살 수 없어 그 몫을 현금으로 두었습니다.`) : null,
        noRate.length ? warn(`환율을 받지 못해 셈하지 못한 종목: ${noRate.map((r) => r.name).join(', ')} `, fxRetry()) : null,
        missing.length ? note(`일지의 보유분을 모두 금액으로 셈할 수 없어, 지금 보유에 맞춘 금액과 비중은 내지 않습니다: ${reasons(missing.map((m) => ({ name: st.basket.find((x) => x.symbol === m.symbol).name || m.symbol, why: HELD_WHY[m.why] })))}.`) : null,
        hasHeld ? note(`'맞추려면'은 위 비중대로일 때의 수량에서 매매 일지에 적은 '보유 중' 수량을 뺀 값입니다. 사거나 팔라는 뜻이 아니라 두 수량의 차이입니다.${outside.length ? ` 바구니에 없는 보유 종목(${outside.join(', ')})은 셈에 넣지 않았습니다.` : ''}`) : note("매매 일지에 '보유 중'으로 적은 종목이 바구니에 있으면, 지금 보유한 수량과 얼마나 다른지도 보여 줍니다."),
        note(`목표 금액을 넘지 않는 수량에서 시작해, 한 단위를 더 사면 목표에 가까워지는 종목을 남은 돈 안에서 고릅니다. ${foreign.length ? `${rateText(foreign, cc)} ` : ''}값은 늦게 들어온 시세일 수 있고 수수료·세금·환전 비용은 넣지 않았습니다. 거래 단위의 처음 값은 한국·미국 1주, 일본·중국 본토 100주, 대만 1,000주이고 가상자산은 소수로 셈합니다.`));
      }

      // ---- 과거 성과: 같은 기간에 시험(표본 안) / 모르는 날에 시험(걸어가며)
      function drawTest() {
        const fit = Math.round(ppy), room = T - fit, can = room >= MIN_UNSEEN, mode = can && st.test === 'wf' ? 'wf' : 'in';
        const bar = h('div', { class: 'toolbar' }, can ? field('시험 방법', segmented([['in', '같은 기간에 시험'], ['wf', '모르는 날에 시험']], mode, (v) => { st.test = v; redraw(); }, '시험 방법')) : null,
          field('거래 비용(%)', numInput(st.cost, (v) => { st.cost = clamp(v, 0, 5); redraw(); }, { min: 0, max: 5, step: 0.05, width: 76 })));
        const lines = (list, t) => xyPlot({ height: 290, xType: 'time', yFormat: (v) => fmt.spct(v - 1, 0), title: '방법별 배분의 자산 곡선', series: list.map((m) => ({ name: m.name, x: t, y: m.eq, color: COLOR[m.id], width: m.id === pick.id ? 2.6 : 1.5 })) });
        const costText = `${REBALANCE}거래일(약 한 달)마다 비중을 다시 맞추고, 처음 살 때와 비중을 맞출 때 사고판 금액의 ${fmt.num(st.cost, 2)}%를 비용으로 뺐습니다(수수료와, 주문한 값과 실제 체결된 값의 차이인 슬리피지를 합한 어림값). 세금은 넣지 않았습니다. 굵은 선은 위에서 고른 방법입니다.`;
        const result = (list, extra) => table({ rows: list, columns: [{ key: 'name', label: '방법', render: (m) => chip(COLOR[m.id], m.name) }, ...extra,
          { key: 'tot', label: '기간 총수익률', align: 'r', value: (m) => m.bs.totalReturn, render: (m) => fmt.spct(m.bs.totalReturn, 1) }, { key: 'cagr', label: '연환산', align: 'r', value: (m) => m.bs.cagr, render: (m) => fmt.spct(m.bs.cagr, 1) },
          { key: 'bvol', label: '실제 변동성', align: 'r', value: (m) => m.bs.vol, render: (m) => fmt.pct(m.bs.vol, 1) }, { key: 'bsh', label: '실제 샤프', align: 'r', value: (m) => m.bs.sharpe, render: (m) => fmt.num(m.bs.sharpe, 2) }, { key: 'mdd', label: '최대 낙폭', align: 'r', value: (m) => m.bs.maxDrawdown, render: (m) => fmt.pct(m.bs.maxDrawdown, 1) }] });
        if (mode === 'in') {
          mount(btBox, bar, lines(all, tk), result(all, [
            { key: 'ret', label: '기대수익률', align: 'r', value: (m) => m.ret, render: (m) => fmt.spct(m.ret, 1), title: '비중 × 종목별 연 기대수익률' }, { key: 'vol', label: '예상 변동성', align: 'r', value: (m) => m.vol, render: (m) => fmt.pct(m.vol, 1) }, { key: 'sharpe', label: '예상 샤프', align: 'r', value: (m) => m.sharpe, render: (m) => fmt.num(m.sharpe, 2) }]),
          warn(`같은 기간의 자료로 비중을 고르고 같은 기간에 시험한 결과입니다. 최대 샤프처럼 과거 수익률에 맞춘 방법일수록 실제보다 좋게 보입니다.${can ? " '모르는 날에 시험'을 고르면 비중을 정할 때 보지 않은 날의 결과를 볼 수 있습니다." : ` 비중을 정할 때 보지 않은 날에 시험하려면 함께 거래된 날이 ${fmt.int(fit + MIN_UNSEEN + 1)}일 넘게 있어야 합니다(지금 ${fmt.int(al.keys.length)}일). ${moreDays(ok)}`}`),
          st.shrink && n > 2 ? note('예상 변동성·예상 샤프·위험 기여도는 상관을 평균 쪽으로 10% 당긴 공분산으로 셈해, 당기지 않은 값과 조금 다릅니다.') : null, note(costText));
          return;
        }
        if (!R.wf) { startWalk(fit, bar); return; }
        const wf = R.wf, t = tk.slice(wf.from), rows = all.map((m) => {
          const fixed = m.id === 'my' || m.id === 'equal', run = fixed ? null : walkForwardRun(cols, wf, m.id, cost), same = portfolioEquity(cols, m.w, REBALANCE, cost, wf.from), eq = run ? run.eq : same;
          return { id: m.id, name: m.name, eq, bs: summarize(eq, t, { rf, ppy }), turnover: run ? run.turnover : NaN, known: same[same.length - 1] - 1 };
        });
        mount(btBox, bar, lines(rows, t), result(rows, [
          { key: 'known', label: '전체를 보고 정한 비중', align: 'r', value: (m) => m.known, render: (m) => fmt.spct(m.known, 1), title: '위 카드의 비중(전체 기간을 다 보고 정한 것)을 같은 날들에 썼을 때의 총수익률. 실제로는 미리 알 수 없는 비중입니다.' },
          { key: 'turn', label: '한 달 교체', align: 'r', value: (m) => m.turnover, render: (m) => fmt.pct(m.turnover, 0), title: '비중을 다시 정할 때마다 바꾼 비율의 평균. 100%면 모두 갈아탄 것입니다.' }]),
        warn(`앞의 ${fmt.int(fit)}거래일(약 1년)만 보고 비중을 정해 다음 ${REBALANCE}거래일에 쓰기를 ${wf.folds.length}번 되풀이했습니다. 시험한 날은 ${fmt.date(t[0])} 뒤의 ${fmt.int(room)}거래일이고, 모두 비중을 정할 때 보지 않은 날입니다.${room < 504 ? ' 2년이 안 되는 기간이라 방법 사이의 차이에는 우연이 많이 섞여 있습니다.' : ''} 종목은 지금 아는 것으로 골랐으므로 그만큼 실제보다 좋게 보일 수 있습니다.`),
        note("'기간 총수익률'이 '전체를 보고 정한 비중'보다 크게 낮은 방법일수록 과거에 맞춘 몫이 컸다는 뜻입니다. 같은 비중과 내 비중은 정해진 비중을 그대로 쓰므로 두 칸이 같습니다. 내 비중을 전체 기간의 결과를 보고 정했다면 그 줄은 모르는 날의 시험이 아닙니다."), note(costText));
      }
      // 비중을 여러 번 새로 정하는 계산이라 나눠서 하고 진행 정도를 보여 준다. 화면을 떠나거나 다시 계산하면 그만둔다
      function startWalk(fit, bar) {
        const mine0 = R, line = h('div', { class: 'loading' }, '지난 날만 보고 비중을 다시 정하는 중… 0%'); mount(btBox, bar, line);
        if (mine0.walking) { mine0.walking.line = line; return; }
        mine0.walking = { line };
        runSliced(walkForwardSteps(cols, { fit, step: REBALANCE, ...mine0.opts }), { alive: () => alive && R === mine0 && st.test === 'wf', onProgress: (p) => { mine0.walking.line.textContent = `지난 날만 보고 비중을 다시 정하는 중… ${Math.round(p * 100)}%`; } })
          .then((wf) => { mine0.walking = null; if (wf && alive && R === mine0) { mine0.wf = wf; keepPlace(out, draw); } })
          .catch((e) => { console.error(e); mine0.walking = null; if (alive && R === mine0) mount(btBox, bar, errorBox(e, redraw)); });
      }
    }

    root.append(
      h('div', { class: 'view-h' }, h('h2', null, '포트폴리오'), h('span', { class: 'sub' }, '여러 종목을 묶었을 때의 위험과 수익, 비중을 정하는 여러 방법을 견줍니다. 위쪽에서 종목을 바꿔도 이 바구니는 그대로입니다.')),
      h('div', { class: 'col', style: { gap: '12px' } }, card(head('바구니', `최대 ${MAX_ITEMS}종목`), basketEl,
        h('div', { class: 'toolbar' }, addInp, button('넣기', () => lookup(addInp.value.trim()), 'sm'), button('지금 보는 종목 넣기', async () => { if (!(await add(ctx.state.symbol)) && alive) toast('시세를 받을 수 없는 종목입니다'); }, 'sm'), button('기본 바구니로', () => { st.basket = defBasket(); compute(); }, 'sm ghost')), found,
        h('div', { class: 'toolbar' }, field('기간', select(Object.keys(RANGE_YEARS).map((r) => [r, RANGE_LABEL[r]]), st.range, (v) => { st.range = v; compute(); })),
          field('기준 통화', select(BASES, st.base, (v) => { st.base = v; compute(); })),
          field('무위험 수익률(연 %)', numInput(st.rf, (v) => { st.rf = clamp(v, 0, 20); compute(); }, { min: 0, max: 20, step: 0.1, width: 76 })),
          field('종목당 최대 비중(%)', numInput(st.cap, (v) => { st.cap = clamp(v, 5, 100); compute(); }, { min: 5, max: 100, step: 5, width: 76 })),
          field('기대수익률', select([['mean', '과거 평균'], ['ewma', '최근에 더 큰 비중']], st.mean, (v) => { st.mean = v; compute(); })),
          checkbox('배당 포함(수정 종가)', st.adj !== false, (v) => { st.adj = v; compute(); }),
          checkbox('상관을 평균 쪽으로 10% 당김', st.shrink, (v) => { st.shrink = v; compute(); }))),
      out));
    compute();
    return () => { alive = false; clearTimeout(timer); clearTimeout(drawTimer); waits.forEach((id) => clearTimeout(id)); waits.clear(); };
  },
};
