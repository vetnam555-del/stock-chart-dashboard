// 신호 검증: 신호(사건)가 난 뒤의 수익률이 아무 날과 달랐는지 통계로 본다.
// ① 사건 연구 ② 모든 신호 한 번에 훑기 ③ 지표 값 구간별 이후 수익률 ④ 최근 발생 목록 ⑤ 기계학습 팩터 모델(걸어가며 검증)
// ⑥ 관심 종목 전체로 모아 검정(목표와 손절 가운데 어디에 먼저 닿았나). 일봉만 쓴다.
// 오래 걸리는 계산(신호 찾기, 훑기, 모아 검정, 학습)은 inChunks 로 나눠 돌려 화면이 멈추지 않게 한다.
import { h, mount, fmt, store, select, checkbox, numInput, button, field, card, note, warn, table, tag, chip, stat, chg, fill, loading, partialNote, isNum } from '../ui/dom.js';
import { FinChart } from '../ui/chart.js';
import { xyPlot } from '../ui/plots.js';
import { RANGE_LABEL, getBars, marketOf, mapLimit, isPartial } from '../data/api.js';
import { adjustBars } from '../lib/backtest.js';
import { evalFormula } from '../lib/strategies.js';
import { emptyVolume } from '../lib/warmup.js';
import { signalStudy, factorQuantiles, closedDaily, tick, inChunks, signalSteps, signalDefs, SIGNAL_KINDS, touchSteps, poolTouches, onePerCompany, lastNonPositive, hasOlder, pText, passSplit } from '../lib/eventstudy.js';
import { FACTORS } from './chartdefs.js';
import { mlCard, busyRow, swap, noReturns } from './mlcard.js';
import { volumeComparison } from './breakoutvolume.js';
import { symbolTitle } from './common.js';

const RANGE_OPTS = ['5y', '10y', 'max'], HORIZONS = [1, 3, 5, 10, 20];
const FX_EXAMPLES = ['close > sma(close, 200) and rsi(14) < 35', 'volume > 2 * sma(volume, 20) and close > open', 'cross(close, sma(close, 60))', 'close < bblower(20, 2)', '종가 > 최고(고가, 60) * 0.98'];
const DEF = { range: '10y', sel: 'ev:ema20Pullback', formula: FX_EXAMPLES[0], firstOnly: true, minGap: 0, scanH: 5, scanBig: true, factor: 'rsi14', fH: 20, q: 5, poolKind: 'cp', poolStop: 2, poolGoal: 3, poolHold: 20 };
const POOL_OPTS = { poolKind: [...Object.entries(SIGNAL_KINDS).reverse(), ['all', '모두']], poolStop: [1, 1.5, 2, 3].map((x) => [x, `ATR의 ${x}배`]), poolGoal: [1, 2, 3, 4, 6].map((x) => [x, `ATR의 ${x}배`]), poolHold: [10, 20, 40].map((x) => [x, `${x}봉`]) };
const SMALL = 30; // 겹치지 않는 신호가 이보다 적으면 평균을 믿기 어렵다고 본다
const POOL_MAX = 24, POOL_MARKETS = { INDEX: '지수', FX: '환율', FUT: '선물' };   // 값만 있거나 만기가 이어 붙은 시세라 모양을 함께 셀 수 없는 것
const VOLUME_FACTORS = ['volr', 'mfi', 'cmf'], VOLUME_SIGNALS = ['ev:volumeBreakout', 'ev:volumeSelloff'], VOLUME_WORDS = /volume|vwap|vwma|obv|mfi|거래량/i;
// 이 보기는 일봉만 쓴다. 일봉에서도 거래량이 빈 날이 많으면 거래량 신호를 그대로 믿을 수 없다
const volumeNote = (b) => { const x = emptyVolume(b.v); return x > 0.2 && x < 1 ? warn(`일봉의 ${fmt.pct(x, 0)}는 거래량이 0이거나 비어 있습니다. 거래량으로 찾은 신호와 지표는 참고만 해 주세요.`) : null; };
const dirWord = (d) => (d > 0 ? '상승 쪽' : d < 0 ? '하락 쪽' : '중립');
// 0에 가까운 음수가 "-0.00"으로 보이지 않게 한다
const z = (t) => (/^-0(\.0+)?$/.test(t) ? t.slice(1) : t);

// 본페로니 칸. 통과는 '차이가 있다'는 뜻일 뿐이므로 어느 쪽 차이인지 글로 함께 적는다. words: [차이가 +일 때, -일 때], good: +를 좋은 색으로 칠할지
const passCell = (ok, r, words, why = '통과 못 함', good = false) => (!ok ? h('span', { class: 'mark-na', title: why }, '–') : h('span', { class: good && r.diff > 0 ? 'mark-pass' : '', title: `통과: 아무 날보다 ${words[r.diff > 0 ? 0 : 1]}` }, `통과 · ${words[r.diff > 0 ? 0 : 1]}`));
const passRank = (ok, r) => (!ok ? 0 : r.diff > 0 ? 2 : 1);

// 수정주가가 원래 가격과 실제로 다른지(배당 조정이 있었는지) 본다
const adjDiffers = (raw) => !!(raw && raw.adj && raw.adj.some((a, i) => isNum(a) && raw.c[i] > 0 && Math.abs(a / raw.c[i] - 1) > 1e-6));

export default {
  id: 'signals', title: '신호 검증', uses: ['symbol'],
  async render(root, ctx) {
    const S = ctx.state, st = { ...DEF, ...store.get('sig', {}) };
    if (!RANGE_OPTS.includes(st.range)) st.range = DEF.range;
    if (!HORIZONS.includes(st.scanH)) st.scanH = DEF.scanH;
    for (const [k, opts] of Object.entries(POOL_OPTS)) if (!opts.some((x) => x[0] === st[k])) st[k] = DEF[k];
    const save = () => store.set('sig', st);
    let bars = null, catalog = [], dataP = null, token = 0, alive = true, chart = null, chartBars = null, scan = null, divAdj = false, older = false, dirty = false;
    let scanToken = 0, poolToken = 0; const broken = new Map();   // 시세를 받지 못해 멈춰 있는 카드: 이름 → 다시 그리는 함수
    const el = Object.fromEntries(['pick', 'study', 'volumeCompare', 'recent', 'chartNote', 'scanCtl', 'scanOut', 'facCtl', 'facOut', 'poolCtl', 'poolOut'].map((k) => [k, h('div', { class: 'col' })]));
    const info = h('span', { class: 'muted' }), chartBox = h('div', { class: 'mini-chart', style: { height: '300px' } });
    const date = (i) => fmt.date(bars.t[i], bars.gmtoffset);
    const failed = (e) => { console.error(e); return h('div', { class: 'error' }, h('b', null, '계산하지 못했습니다. '), String(e.message || e)); };

    // ---------------------------------------------------------------- 자료와 신호 목록
    const data = () => {
      if (!dataP) {
        const my = ++token; mount(info, '시세를 불러오는 중…');
        dataP = ctx.daily(st.range).then(async (raw) => {
          const on = () => alive && my === token; if (!on()) return;
          const { bars: done, openT } = closedDaily(raw, Date.now() / 1000);
          const adj = adjustBars(done), found = await inChunks(signalSteps(adj), { alive: on }); if (!found) return;
          bars = adj; catalog = found; divAdj = !!bars.adjusted && adjDiffers(done);
          if (lastNonPositive(bars.c) >= 0) dirty = true;   // 긴 기간에 0 이하인 날이 있는 자산이면, 짧은 기간에서 다시 길게 보라고 권하지 않는다
          older = !dirty && hasOlder(bars, st.range, Date.now() / 1000);
          const adjNote = !bars.adjusted ? '원래 가격' : divAdj ? '수정주가(배당 반영)' : '수정주가(이 기간에는 배당 조정이 없어 원래 가격과 같음)';
          if (st.sel !== 'fx' && !catalog.some((c) => c.key === st.sel)) st.sel = DEF.sel;
          const n = bars.c.length;
          mount(info, `${date(0)} ~ ${date(n - 1)} · 일봉 ${fmt.int(n)}개 · ${adjNote}${openT ? ` · 아직 끝나지 않은 ${fmt.date(openT, bars.gmtoffset)} 봉은 뺐습니다` : ''}`, bars.rounded ? warn('시세 제공처가 지난 종가를 소수 여섯째 자리까지만 보냅니다. 값이 아주 작은 종목이라 수익률과 신호를 그대로 믿기 어렵습니다.') : null, partialNote(raw));
          drawPick();
          // 한 카드에서 다시 시도해 시세를 받았으면, 같은 까닭으로 멈춰 있던 다른 카드도 다시 그린다
          const wait = [...broken.values()]; broken.clear(); for (const again of wait) again();
        });
        dataP.catch(() => { if (my !== token) return; dataP = null; if (alive) mount(info, '시세를 받지 못했습니다.'); });
      }
      return dataP;
    };
    // 카드가 시세를 쓰는 곳. 받지 못하면 적어 두었다가, 나중에 받았을 때 again 으로 다시 그린다
    const dataFor = async (name, again) => { broken.delete(name); try { await data(); } catch (e) { broken.set(name, again); throw e; } };
    const refreshVolume = () => fill(el.volumeCompare, async () => { await dataFor('volumeCompare', refreshVolume); return alive && bars ? volumeComparison(bars, catalog.find(c => c.key === 'ev:breakout20')?.idxs || []) : null; });
    // 지금 고른 신호와 그 신호가 난 봉 번호
    function current() {
      if (st.sel !== 'fx') return catalog.find((c) => c.key === st.sel) || catalog[0];
      const cond = evalFormula(st.formula, bars), idxs = [];
      for (let i = 1; i < cond.length; i++) if (cond[i] && (!st.firstOnly || !cond[i - 1])) idxs.push(i);
      return { key: 'fx', name: '직접 쓴 조건식', dir: 0, group: '직접 쓰기', idxs };
    }

    // ---------------------------------------------------------------- ① 사건 연구 (+ ④ 최근 발생, 가격 위 표시)
    function drawPick() {
      const groups = [...new Set(catalog.map((c) => c.group))];
      const sel = h('select', { class: 'inp', 'aria-label': '신호 종류', style: { maxWidth: '100%' }, onchange: (e) => { st.sel = e.target.value; save(); drawPick(); refresh(); } },
        groups.map((g) => h('optgroup', { label: g }, catalog.filter((c) => c.group === g).map((c) => h('option', { value: c.key, selected: c.key === st.sel }, `${c.name} (${c.idxs.length}건)`)))),
        h('optgroup', { label: '직접 쓰기' }, h('option', { value: 'fx', selected: st.sel === 'fx' }, '직접 쓴 조건식')));
      const cur = catalog.find((c) => c.key === st.sel);
      const fxPart = () => {
        const f = field('조건식 (참인 봉이 신호)', h('textarea', { class: 'inp', rows: 2, spellcheck: 'false', value: st.formula, onchange: (e) => { st.formula = e.target.value; save(); refresh(); } })); f.style.display = 'flex';
        return [f, h('div', { class: 'row' }, checkbox('참으로 바뀐 첫 봉만 세기', st.firstOnly, (v) => { st.firstOnly = v; save(); refresh(); }), button('계산', () => refresh(), 'primary sm')),
          h('div', { class: 'pill-list' }, FX_EXAMPLES.map((t) => button(t, () => { st.formula = t; save(); drawPick(); refresh(); }, 'xs ghost'))),
          note('식에 쓸 수 있는 이름은 백테스트 보기의 "내 규칙"과 같습니다(close, sma, rsi, macd, cross, highest … 한글 이름도 됩니다). 조건이 여러 봉 이어지는 식은 첫 봉만 세는 편이 표본이 덜 겹칩니다.')];
      };
      mount(el.pick, h('div', { class: 'row', style: { alignItems: 'flex-end' } }, field('신호 종류', sel),
        field('신호 사이 최소 간격(봉)', numInput(st.minGap, (v) => { st.minGap = Math.max(0, Math.round(v)); save(); refresh(); resetScan(); }, { min: 0, max: 250, step: 1, width: 76 }), '0이면 모두 셈')),
      st.sel === 'fx' ? fxPart() : cur && cur.desc ? note(cur.desc) : null);
    }

    function studyNodes() {
      let cur;
      try { cur = current(); } catch (e) { drawChart(null, []); mount(el.recent, note('계산 결과가 없습니다.')); return warn(`조건식 오류: ${e.message}`); }
      if (!cur) { drawChart(null, []); mount(el.recent, note('계산 결과가 없습니다.')); return note('신호 목록이 비어 있습니다.'); }
      const es = signalStudy(bars.c, cur.idxs, { horizons: HORIZONS, pre: 10, post: 20, minGap: st.minGap }), n = es.events.length;
      drawChart(cur, es.events); mount(el.recent, recentNodes(cur, es.events));
      const none = noReturns(bars, st.range);
      const head = h('div', { class: 'row' }, tag(cur.name, cur.dir, `교과서에서 보는 방향: ${dirWord(cur.dir)}`), h('span', { class: 'muted' }, `${cur.group} · 이 기간에 ${n}건`));
      if (!n) return [head, note(`이 기간에는 이 신호가 한 번도 나오지 않았습니다. ${older ? '기간을 늘리거나 ' : ''}다른 신호를 골라 보세요.`)];
      if (none) return [head, none];
      const r5 = es.rows.find((r) => r.horizon === 5), xs = es.path.map((p) => p.k), low = es.rows.reduce((a, r) => (r.nEff < a.nEff ? r : a));
      return [head, VOLUME_SIGNALS.includes(cur.key) || (cur.key === 'fx' && VOLUME_WORDS.test(st.formula)) ? volumeNote(bars) : null,
        low.nEff < SMALL ? warn(`${low.horizon}봉 뒤 줄은 서로 겹치지 않는 신호가 ${low.nEff}건뿐입니다. ${SMALL}건이 안 되면 평균이 한두 번의 큰 움직임에 끌려가므로 숫자를 믿기 어렵습니다.${older ? ' 위에서 기간을 "전체"로 바꾸면 신호가 늘어날 수 있습니다.' : st.range === 'max' || dirty ? '' : ` 이 종목은 자료가 ${date(0)}부터 있어 기간을 늘려도 신호가 늘지 않습니다.`} 차트 모양은 한 종목에서 드물게 나오므로 ⑥에서 여러 종목을 모아 보세요.`) : null,
        r5 && r5.n ? h('div', null, `신호 뒤 5봉 평균 ${fmt.spct(r5.mean, 2)} · 같은 기간 아무 날 평균 ${fmt.spct(r5.baseMean, 2)} · 차이 ${fmt.spct(r5.diff, 2)} (p ${pText(r5.p)})`) : null,
        table({ rows: es.rows, columns: [
          { key: 'horizon', label: '기간', render: (r) => `${r.horizon}봉 뒤` }, { key: 'n', label: '표본 수', align: 'r', title: '평균에 넣은 신호 수(뒤 기간의 값이 이미 나온 것 모두)' }, { key: 'nEff', label: '겹침 빼면', align: 'r', title: '기간이 서로 겹치지 않게 세었을 때의 신호 수. p는 이 수로 계산합니다', render: (r) => (r.nEff < SMALL ? `${r.nEff} (적음)` : r.nEff) },
          { key: 'mean', label: '평균', align: 'r', render: (r) => chg(r.mean, 2) }, { key: 'median', label: '중앙값', align: 'r', render: (r) => fmt.spct(r.median, 2) },
          { key: 'hit', label: '오른 비율', align: 'r', render: (r) => fmt.pct(r.hit, 0) },
          { key: 'baseMean', label: '아무 날 평균', align: 'r', render: (r) => fmt.spct(r.baseMean, 2) }, { key: 'baseHit', label: '아무 날 오른 비율', align: 'r', render: (r) => fmt.pct(r.baseHit, 0) },
          { key: 'diff', label: '차이', align: 'r', title: '신호 뒤 평균 - 아무 날 평균', render: (r) => chg(r.diff, 2) }, { key: 't', label: 't', align: 'r', render: (r) => z(fmt.num(r.t, 2)) }, { key: 'p', label: 'p', align: 'r', render: (r) => pText(r.p) },
          { key: 'best', label: '최고', align: 'r', render: (r) => fmt.spct(r.best, 1) }, { key: 'worst', label: '최저', align: 'r', render: (r) => fmt.spct(r.worst, 1) }] }),
        xyPlot({ height: 220, xType: 'linear', xLabel: '신호 봉 기준 봉 수', yLabel: '신호 봉 종가 대비', xFormat: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`, xTip: (v) => (v === 0 ? '신호 봉' : `신호 ${Math.abs(v)}봉 ${v < 0 ? '전' : '뒤'}`), yFormat: (v) => fmt.spct(v, 1),
          title: '신호 전후 평균 경로', vlines: [{ x: 0, label: '신호' }], hlines: [{ y: 0 }],
          series: [{ name: '신호 전후 평균', x: xs, y: es.path.map((p) => p.mean), color: '--s1' }, { name: '아무 날 평균(기준)', x: xs, y: es.path.map((p) => p.base), color: '--s2', dash: [5, 4] }] }),
        note(`수익률은 신호가 난 봉의 종가에서 n봉 뒤 종가까지입니다(수수료·슬리피지 없음, ${divAdj ? '배당 반영 가격' : '원래 가격'}). "아무 날"은 같은 기간의 모든 날을 같은 방식으로 잰 값입니다. 표와 그래프는 같은 신호를 모두 씁니다.`),
        bars.currency === '%' ? note('금리 자료라서 여기의 "수익률"은 금리 값이 몇 % 바뀌었는지입니다. 금리가 0에 가까운 때에는 조금만 움직여도 크게 나옵니다.') : null,
        note('신호가 몰려 나오면 뒤 기간이 서로 겹쳐, 표본 수만큼 새로운 사실을 아는 것은 아닙니다. 그래서 p는 겹침을 뺀 수로 계산합니다. 큰 움직임이 몰리는 때에는 값이 원래 많이 흔들린다는 점도 넣었습니다.'),
        note('p는 신호가 아무 뜻이 없어도 차이가 우연히 이만큼 벌어질 확률의 어림값입니다. 예측할 것이 없는 무작위 가격에서도 스무 번에 한 번쯤은 0.05보다 작게 나옵니다. p가 작아도 한 종목의 지난 결과일 뿐이며, 사거나 팔라는 뜻이 아닙니다.'),
      ];
    }
    function recentNodes(cur, events) {
      const n = bars.c.length, c = bars.c, rise = (i, j) => (c[i] > 0 && c[j] > 0 ? c[j] / c[i] - 1 : NaN), rows = events.slice(-20).reverse().map((i) => ({ i, now: rise(i, n - 1) }));
      const after = (k) => (r) => (r.i + k < n ? chg(rise(r.i, r.i + k), 1) : h('span', { class: 'muted' }, '아직'));
      return [table({ maxHeight: 330, rows, empty: '이 기간에는 나온 적이 없습니다', onRow: () => ctx.go('chart', S.symbol), columns: [
        { key: 'i', label: '날짜', render: (r) => date(r.i) }, { key: 'px', label: '종가', align: 'r', render: (r) => fmt.price(c[r.i], bars.currency) },
        { key: 'r5', label: '5봉 뒤', align: 'r', render: after(5) }, { key: 'r20', label: '20봉 뒤', align: 'r', render: after(20) }, { key: 'now', label: '마지막 봉까지', align: 'r', render: (r) => chg(r.now, 1) }] }),
      note(`${cur.name}: 최근 20건. 줄을 누르면 차트 보기로 갑니다.${divAdj ? ' 가격은 배당을 반영한 수정주가입니다.' : ''}`)];
    }
    function drawChart(cur, events) {
      if (!bars) return;
      if (!chart) chart = new FinChart(chartBox);
      const up = cur && cur.dir < 0 ? 'above' : 'below', col = cur && cur.dir < 0 ? '--s2' : '--s3';
      chart.setConfig({ label: `${S.name} 일봉 ${RANGE_LABEL[st.range] || ''}`, markers: (events || []).map((i) => ({ i, pos: up, color: col, title: cur.name })), currency: bars.currency });
      if (chartBars !== bars) { chartBars = bars; chart.setData(bars); chart.fit(Math.min(bars.c.length, 320)); }
      mount(el.chartNote, cur ? h('div', { class: 'row' }, chip(col, `${cur.name} (${(events || []).length}건)`), h('span', { class: 'grow' }), button('최근으로', () => chart.fit(Math.min(bars.c.length, 320)), 'xs'), button('전체 기간', () => chart.showAll(), 'xs')) : null,
        note('세모는 신호가 난 봉입니다. 차트를 한 번 누른 뒤 마우스 휠로 넓히고(또는 Ctrl·⌘ 와 함께 휠), 끌어서 옮깁니다.'));
    }
    const refresh = () => fill(el.study, async () => {
      try { await dataFor('study', refresh); } catch (e) { if (!catalog.length) mount(el.pick); mount(el.recent, note('시세를 받지 못했습니다.')); mount(el.chartNote, note('시세를 받지 못했습니다.')); throw e; }
      return alive && bars ? studyNodes() : null;
    });

    // ---------------------------------------------------------------- ② 모든 신호 한 번에 훑기
    const scanHint = () => note('단추를 누르면 모든 신호를 ①과 같은 방법으로 검정해 한 표에 모읍니다. 표의 줄을 누르면 그 신호가 ①에 나옵니다.');
    const showSignal = (key) => { st.sel = key; save(); drawPick(); refresh(); el.pick.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    const resetScan = () => { scan = null; scanToken++; mount(el.scanOut, scanHint()); };
    function drawScanCtl() {
      mount(el.scanCtl, h('div', { class: 'row', style: { alignItems: 'flex-end' } },
        field('신호 뒤 기간', select(HORIZONS.map((x) => [x, `${x}봉 뒤`]), st.scanH, (v) => { st.scanH = Number(v); save(); resetScan(); })),
        button('모든 신호 훑기', runScan, 'primary'),
        checkbox(`겹침을 빼고 ${SMALL}건 이상인 신호만`, st.scanBig, (v) => { st.scanBig = v; save(); if (scan) mount(el.scanOut, scanNodes()); })));
    }
    function* scanSteps(hz) {
      const rows = []; let few = 0, odd = 0, k = 0;
      for (const c of catalog) {
        const r = c.idxs.length >= 2 ? signalStudy(bars.c, c.idxs, { horizons: [hz], pre: 0, post: 0, minGap: st.minGap }).rows[0] : null; yield ++k / catalog.length;
        if (!r || r.nEff < 2) { few++; continue; } if (!isNum(r.p)) { odd++; continue; }
        rows.push({ key: c.key, name: c.name, dir: c.dir, group: c.group, n: r.n, nEff: r.nEff, mean: r.mean, hit: r.hit, diff: r.diff, t: r.t, p: r.p, baseMean: r.baseMean, baseHit: r.baseHit });
      }
      return { hz, rows, few, odd };
    }
    async function runScan() {
      const my = ++scanToken;
      if (!bars) {   // 기간을 막 바꿨다. 옛 기간의 봉으로 훑지 않고 새 봉을 기다린다
        mount(el.scanOut, note('시세를 받는 대로 훑습니다.'));
        try { await data(); } catch (e) { /* 아래에서 알린다 */ }
        if (!alive || my !== scanToken) return;
      }
      const no = bars ? noReturns(bars, st.range) : note('시세를 받지 못해 훑지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); if (no) { mount(el.scanOut, no); return; }
      const on = () => alive && my === scanToken, busy = busyRow('신호를 하나씩 검정하는 중…'); mount(el.scanOut, busy.node);
      try { const got = await inChunks(scanSteps(st.scanH), { alive: on, onProgress: (v) => busy.set(null, v) }); if (got && on()) { scan = got; mount(el.scanOut, scanNodes()); } }
      catch (e) { if (on()) mount(el.scanOut, failed(e)); }
    }
    // 검정 묶음은 표에 보이는 줄과 같게 잡는다(표본 수로 거르는 것은 결과를 보고 고르는 것이 아니므로 괜찮다)
    function scanNodes() {
      const { hz, few, odd } = scan, small = scan.rows.filter((r) => r.nEff < SMALL).length, rows = st.scanBig ? scan.rows.filter((r) => r.nEff >= SMALL) : scan.rows;
      const tests = rows.length, bonf = tests ? 0.05 / tests : NaN, raw05 = rows.filter((r) => r.p < 0.05).length, pass = passSplit(rows, bonf), line = pText(bonf, true), base = scan.rows[0];
      const left = [st.scanBig && small ? `${SMALL}건 미만 ${small}가지는 가림` : null, few ? `겹치지 않는 신호가 2건도 안 되는 ${few}가지는 뺌` : null, odd ? `p를 계산할 수 없는 ${odd}가지는 뺌` : null].filter(Boolean).join(' · ');
      return [
        h('div', { class: 'stats' }, stat('검정한 신호', `${tests}가지`, left || null), stat('p 0.05 미만', `${raw05}가지`, `우연만으로도 약 ${fmt.num(tests * 0.05, 1)}가지 기대`),
          stat('본페로니 기준', line, `0.05 ÷ ${tests}`), stat('본페로니 통과', `${pass.n}가지`, pass.n ? `아무 날보다 높음 ${pass.up} · 낮음 ${pass.down}` : '여러 번 검정을 감안한 기준'),
          base ? stat(`아무 날 ${hz}봉 뒤`, fmt.spct(base.baseMean, 2), `오른 비율 ${fmt.pct(base.baseHit, 0)}`) : null),
        tests ? warn(`신호 ${tests}가지를 한꺼번에 검정했으므로 p 값 몇 개는 우연히 작게 나옵니다. 0.05 대신 본페로니 기준(${line})보다 작은지 보세요.${st.scanBig ? '' : ` 겹침을 빼고 ${SMALL}건이 안 되는 줄(${small}가지, "적음" 표시)은 한두 번의 큰 움직임에 끌려가므로 걸러서 읽어 주세요.`}`) : null,
        table({ maxHeight: 460, rows, sort: { key: 'p', dir: 1 }, empty: st.scanBig ? `겹침을 빼고 ${SMALL}건 이상인 신호가 없습니다. 체크를 풀${older ? '거나 기간을 늘려' : '어'} 보세요.` : '검정할 수 있는 신호가 없습니다', rowClass: (r) => (r.key === st.sel ? 'sel' : ''),
          onRow: (r) => { showSignal(r.key); mount(el.scanOut, scanNodes()); }, columns: [
            { key: 'name', label: '신호', render: (r) => tag(r.name, r.dir, `교과서에서 보는 방향: ${dirWord(r.dir)}`), value: (r) => r.name }, { key: 'group', label: '묶음', value: (r) => r.group },
            { key: 'n', label: '표본 수', align: 'r', title: '평균에 넣은 신호 수', value: (r) => r.n }, { key: 'nEff', label: '겹침 빼면', align: 'r', title: '기간이 서로 겹치지 않게 세었을 때의 신호 수', render: (r) => (r.nEff < SMALL ? `${r.nEff} (적음)` : r.nEff), value: (r) => r.nEff }, { key: 'mean', label: `${hz}봉 뒤 평균`, align: 'r', render: (r) => chg(r.mean, 2), value: (r) => r.mean },
            { key: 'hit', label: '오른 비율', align: 'r', render: (r) => fmt.pct(r.hit, 0), value: (r) => r.hit }, { key: 'diff', label: '기준과의 차이', align: 'r', title: '신호 뒤 평균 - 아무 날 평균', render: (r) => chg(r.diff, 2), value: (r) => r.diff },
            { key: 't', label: 't', align: 'r', render: (r) => z(fmt.num(r.t, 2)), value: (r) => r.t }, { key: 'p', label: 'p', align: 'r', render: (r) => pText(r.p, true), value: (r) => r.p },
            { key: 'bonf', label: '본페로니', align: 'c', title: 'p가 0.05 ÷ 검정 수보다 작은가', render: (r) => passCell(r.p < bonf, r, ['높음', '낮음']), value: (r) => passRank(r.p < bonf, r) }] }),
        note('"통과"는 차이를 우연으로 보기 어렵다는 뜻입니다. 신호 뒤에 아무 날보다 더 올랐으면 "높음", 덜 올랐거나 내렸으면 "낮음"입니다. 상승 쪽 신호가 "낮음"으로 통과했다면 교과서와 반대로 움직인 것입니다.'),
        note('신호 옆 점의 색은 교과서에서 말하는 방향(상승 쪽·하락 쪽)이고, 실제로 그 방향으로 움직였는지는 "평균"과 "차이"가 보여 줍니다. 머리글을 누르면 정렬됩니다. 캔들·차트 모양은 단순화한 규칙으로 찾았습니다.'),
      ];
    }

    // ---------------------------------------------------------------- ③ 지표 값 구간별 이후 수익률
    function drawFacCtl() {
      mount(el.facCtl, h('div', { class: 'row', style: { alignItems: 'flex-end' } },
        field('지표', select(FACTORS.map((f) => [f.id, f.name]), st.factor, (v) => { st.factor = v; save(); refreshFac(); })),
        field('이후 기간', select([5, 10, 20, 60].map((x) => [x, `${x}봉 뒤`]), st.fH, (v) => { st.fH = Number(v); save(); refreshFac(); })),
        field('구간 수', select([[3, '3구간'], [5, '5구간'], [10, '10구간']], st.q, (v) => { st.q = Number(v); save(); refreshFac(); }))));
    }
    function facNodes() {
      const f = FACTORS.find((x) => x.id === st.factor) || FACTORS[0];
      if (VOLUME_FACTORS.includes(f.id) && !bars.v.some((x) => x > 0)) return note('이 자산은 거래량 자료가 없어 이 지표를 쓸 수 없습니다. 다른 지표를 골라 주세요.');
      const none = noReturns(bars, st.range); if (none) return none;
      const fq = factorQuantiles(f.fn(bars), bars.c, st.fH, st.q);
      if (fq.error === 'flat') return note('지표 값이 모두 같아 구간을 나눌 수 없습니다. 다른 지표를 골라 주세요.');
      if (fq.error) return note(`지표 값이 있는 봉이 ${st.q * 10}개보다 적어 구간을 나눌 수 없습니다. ${older ? '기간을 늘리거나 ' : ''}구간 수를 줄여 주세요.`);
      const all = fq.meanAll, dg = (v) => (Math.abs(v) < 0.1 ? 4 : Math.abs(v) < 10 ? 2 : 1), rng = (r) => (!r.n ? '-' : `${fmt.num(r.lo, dg(r.lo))} ~ ${fmt.num(r.hi, dg(r.hi))}`);
      const cats = fq.rows.map((r) => `${r.bucket}구간${r.bucket === 1 ? '(낮음)' : r.bucket === fq.rows.length ? '(높음)' : ''}`);
      return [VOLUME_FACTORS.includes(f.id) ? volumeNote(bars) : null,
        h('div', { class: 'stats' }, stat('IC(순위 상관)', z(fmt.num(fq.ic, 3)), '지표 값과 이후 수익률'), stat('t', z(fmt.num(fq.t, 2)), `p ${pText(fq.p)}`), stat('유효 표본 수', fmt.num(fq.nEff, 0), `전체 ${fmt.int(fq.n)}봉 ÷ ${fq.horizon}`),
          stat('최상 - 최하 구간', fmt.spct(fq.spread, 2), `${fq.horizon}봉 뒤 평균의 차이`), stat('전체 평균', fmt.spct(all, 2), `${fq.horizon}봉 뒤`)),
        xyPlot({ height: 210, xType: 'category', categories: cats, yFormat: (v) => fmt.spct(v, 1), title: `${f.name} 구간별 ${fq.horizon}봉 뒤 평균 수익률`, hlines: [{ y: all, label: '전체 평균' }], tipExtra: (i) => (fq.rows[i] ? `값 범위 ${rng(fq.rows[i])} · ${fq.rows[i].n}봉` : null),
          series: [{ name: `${fq.horizon}봉 뒤 평균 수익률`, type: 'bar', y: fq.rows.map((r) => r.mean), color: '--s1' }] }),
        table({ rows: fq.rows, columns: [{ key: 'bucket', label: '구간', render: (r) => cats[r.bucket - 1] }, { key: 'rng', label: `${f.name} 값 범위`, align: 'r', render: rng }, { key: 'n', label: '표본 수', align: 'r' },
          { key: 'mean', label: `${fq.horizon}봉 뒤 평균`, align: 'r', render: (r) => chg(r.mean, 2) }, { key: 'hit', label: '오른 비율', align: 'r', render: (r) => fmt.pct(r.hit, 0) }] }),
        note('지표 값이 낮은 날부터 높은 날까지 같은 수로 나눠, 그 뒤 수익률의 평균을 구간별로 견줍니다. IC는 지표 값과 이후 수익률의 순위 상관이며, 0에 가까우면 관계가 없다는 뜻입니다. 이후 기간이 서로 겹치므로 표본 수를 "봉 수 ÷ 기간"으로 줄여 t와 p를 계산했습니다.'),
        note('구간을 나누는 값은 고른 기간 전체를 보고 정합니다. 그래서 예측할 것이 없는 무작위 가격에서도, 긴 지표(60·120봉 수익률, 60일선 이격도)와 긴 "이후 기간"을 고르면 IC와 "최상 - 최하"가 0보다 조금 아래로 나오기 쉽습니다. 예를 들어 120봉 수익률과 20~60봉 뒤를 고르면 무작위 가격의 IC가 5년 자료에서는 평균 -0.07~-0.11, 10년 자료에서는 -0.04~-0.05쯤입니다. 자료 기간이 짧을수록 더 심합니다. 막대가 조금 내려간다고 "많이 오른 뒤에는 덜 오른다"고 읽지 말고 p 값을 함께 보세요. 한 종목의 지난 자료에서 본 관계이며 앞으로도 같다는 보장은 없습니다.'),
      ];
    }
    const refreshFac = () => fill(el.facOut, async () => { await dataFor('factor', refreshFac); await tick(); /* ①과 한꺼번에 그리지 않는다 */ return alive && bars ? facNodes() : null; });

    // ⑤ 기계학습 팩터 모델: 같은 일봉(수정주가)으로 작은 모델을 학습하고 걸어가며 검증한다
    const ml = mlCard(ctx, () => dataFor('ml', () => ml.refresh()).then(tick).then(() => (alive ? bars : null)), () => st.range);

    // ---------------------------------------------------------------- ⑥ 관심 종목 전체로 모아 검정
    const poolHint = () => note(`단추를 누르면 관심 종목(많아야 ${POOL_MAX}개)의 일봉을 받아, 신호가 난 다음 봉 시가에 들어갔을 때 목표와 손절 가운데 어디에 먼저 닿았는지 셉니다. 한 종목으로는 모자라던 표본이 여러 종목을 모으면 늘어납니다. 손절과 목표의 폭은 ATR(14봉 동안 하루에 움직인 폭의 평균)의 몇 배로 고릅니다.`);
    const resetPool = () => { poolToken++; mount(el.poolOut, poolHint()); };
    function poolList() {
      const all = ctx.watch.list(), off = all.filter((w) => POOL_MARKETS[marketOf(w.symbol)]), { use, same } = onePerCompany(all.filter((w) => !off.includes(w)));
      return { list: use.slice(0, POOL_MAX), more: use.length - Math.min(use.length, POOL_MAX), off, same };
    }
    const runBtn = button('모아 검정하기', runPool, 'primary');
    function drawPoolCtl() {
      const pick = (label, k) => field(label, select(POOL_OPTS[k], st[k], (v) => { st[k] = k === 'poolKind' ? v : Number(v); save(); resetPool(); }));
      mount(el.poolCtl, h('div', { class: 'row', style: { alignItems: 'flex-end' } }, pick('신호 묶음', 'poolKind'), pick('손절 폭', 'poolStop'), pick('목표 폭', 'poolGoal'), pick('늦어도 나오는 때', 'poolHold'), runBtn));
    }
    // 달력 한 토막은 들고 있는 봉 수의 1.5배 날수로 잡는다(주식 5거래일 = 7일)
    function* poolSteps(parts, defs, maxBars) {
      const rows = []; for (const d of defs) { const r = poolTouches(parts, d.key, d.dir, { blockDays: Math.ceil(maxBars * 1.5) }); if (r) rows.push({ ...d, ...r, ok: r.nEff >= SMALL }); yield; }
      return rows;
    }
    async function runPool() {
      const my = ++poolToken, on = () => alive && my === poolToken, { list, more, off, same } = poolList();
      if (!list.length) { mount(el.poolOut, note('검정할 수 있는 관심 종목이 없습니다. 주식이나 ETF, 가상자산을 관심 종목에 넣어 주세요.')); return; }
      const rule = { stopAtr: st.poolStop, targetAtr: st.poolGoal, maxBars: st.poolHold }, kinds = st.poolKind === 'all' ? Object.keys(SIGNAL_KINDS) : [st.poolKind], bad = [], part = []; let failedN = 0;
      const busy = busyRow(`관심 종목 ${list.length}개의 일봉을 받아 신호를 찾는 중…`, () => { poolToken++; swap(el.poolOut, [note('검정을 멈췄습니다.'), poolHint()], runBtn); }); mount(el.poolOut, busy.node);
      try {
        const got = await mapLimit(list, 4, async (w) => {
          await tick(); if (!on()) return null;   // 받아 둔 시세를 여러 종목 한꺼번에 풀면 화면이 잠깐 멈춘다
          try {
            const raw = await getBars(w.symbol, '1d', st.range); if (!on()) return null; if (isPartial(raw)) part.push(w.name);
            const b = adjustBars(closedDaily(raw, Date.now() / 1000).bars), res = await inChunks(touchSteps(b, { kinds, ...rule }), { alive: on });
            if (res && !res.base[1].length) { bad.push(`${w.name}(기간이 짧음)`); return null; }
            return res;
          } catch (e) { failedN++; bad.push(`${w.name}(받지 못함)`); return null; }
        }, (done, all) => { if (on()) busy.set(null, done / all); });
        if (!on()) return;
        const parts = got.filter(Boolean); if (!parts.length) { mount(el.poolOut, note(`검정에 쓸 수 있는 종목이 없습니다: ${bad.join(', ')}.${failedN ? ' 받지 못한 종목은 잠시 뒤 다시 눌러 주세요.' : ''}`)); return; }
        const defs = signalDefs(kinds), sided = defs.filter((d) => d.dir), rows = await inChunks(poolSteps(parts, sided, rule.maxBars), { alive: on });
        if (rows && on()) swap(el.poolOut, poolNodes({ rows, parts, rule, none: sided.length - rows.length, neutral: defs.length - sided.length, more, off, same, bad, part }));
      } catch (e) { if (on()) mount(el.poolOut, failed(e)); }
    }
    function poolNodes({ rows, parts, rule, none, neutral, more, off, same, bad, part }) {
      const tests = rows.filter((r) => r.ok), bonf = tests.length ? 0.05 / tests.length : NaN, pass = passSplit(tests, bonf), even = rule.stopAtr / (rule.stopAtr + rule.targetAtr), names = (a) => a.map((x) => x.name || x).join(', ');
      const base = (dir) => { const a = parts.flatMap((p) => p.base[dir]); return { win: a.filter((x) => x.out === 'target').length / a.length, time: a.filter((x) => x.out === 'time').length / a.length, r: a.reduce((q, x) => q + x.r, 0) / a.length }; }, B = base(1), D = base(-1);
      const x2 = (v) => z(fmt.num(v, 2)), sign = (v) => chg(v, 2, `${v > 0 ? '+' : ''}${x2(v)}`), baseStat = (label, b) => stat(label, `목표 먼저 ${fmt.pct(b.win, 0)}`, `시간이 다 됨 ${fmt.pct(b.time, 0)} · 평균 손익 ${x2(b.r)}`);
      return [
        h('div', { class: 'stats' }, stat('모은 종목', `${parts.length}개`, [RANGE_LABEL[st.range], bad.length ? `${bad.length}개는 쓰지 못함` : '', part.length ? `${part.length}개는 일부만 받음` : ''].filter(Boolean).join(' · ')), stat('검정한 신호', `${tests.length}가지`, `겹침을 빼고 ${SMALL}건 이상`), baseStat('아무 날에나 샀다면', B), baseStat('아무 날에나 팔았다면', D),
          stat('본페로니 기준', pText(bonf, true), tests.length ? `0.05 ÷ ${tests.length}` : null), tests.length ? stat('본페로니 통과', `${pass.n}가지`, pass.n ? `아무 날보다 나음 ${pass.up} · 못함 ${pass.down}` : '여러 번 검정을 감안한 기준') : null),
        bad.length ? warn(`검정에 쓰지 못한 종목이 있습니다: ${bad.join(', ')}.`) : null,
        warn(`손절 ${rule.stopAtr}배, 목표 ${rule.targetAtr}배면 목표에 먼저 닿는 비율이 ${fmt.pct(even, 0)}일 때 본전입니다(모두 목표나 손절에 닿는다고 할 때). 이 비율만으로는 신호가 좋은지 알 수 없습니다. 같은 종목을 아무 날에나 샀을 때는 ${fmt.pct(B.win, 0)}, 팔았을 때는 ${fmt.pct(D.win, 0)}가 목표에 먼저 닿았습니다. "아무 날" 칸보다 나은지를 보세요.`),
        table({ maxHeight: 460, rows, sort: { key: 'p', dir: 1 }, empty: '모은 종목에서 이 신호가 한 번도 나오지 않았습니다', onRow: (r) => showSignal(r.key), columns: [
          { key: 'name', label: '신호', render: (r) => tag(r.name, r.dir, r.dir > 0 ? '상승 쪽 신호라 사는 것으로 셈' : '하락 쪽 신호라 파는 것으로 셈'), value: (r) => r.name },
          { key: 'symbols', label: '종목 수', align: 'r', title: '이 신호가 한 번이라도 나온 종목', value: (r) => r.symbols }, { key: 'n', label: '거래 수', align: 'r', value: (r) => r.n },
          { key: 'nEff', label: '겹침 빼면', align: 'r', title: '들고 있던 때가 서로 겹치지 않게 세었을 때의 거래 수. 종목이 달라도 같은 때면 하나로 셉니다', render: (r) => (r.ok ? r.nEff : `${r.nEff} (적음)`), value: (r) => r.nEff },
          { key: 'win', label: '목표 먼저', align: 'r', title: '손절보다 목표에 먼저 닿은 비율(승률)', render: (r) => fmt.pct(r.win, 0), value: (r) => r.win }, { key: 'baseWin', label: '아무 날 목표 먼저', align: 'r', title: '같은 종목을 아무 날에 같은 방향, 같은 규칙으로 사고팔았을 때', render: (r) => fmt.pct(r.baseWin, 0), value: (r) => r.baseWin },
          { key: 'time', label: '시간이 다 됨', align: 'r', title: '정한 봉 수 안에 목표에도 손절에도 닿지 않은 비율', render: (r) => fmt.pct(r.time, 0), value: (r) => r.time },
          { key: 'mean', label: '평균 손익', align: 'r', title: '손절 폭을 1로 본 손익의 평균', render: (r) => sign(r.mean), value: (r) => r.mean }, { key: 'baseMean', label: '아무 날 손익', align: 'r', render: (r) => x2(r.baseMean), value: (r) => r.baseMean }, { key: 'diff', label: '차이', align: 'r', title: '평균 손익 - 아무 날 손익', render: (r) => sign(r.diff), value: (r) => r.diff },
          { key: 'p', label: 'p', align: 'r', title: `"차이"가 우연히 이만큼 벌어질 확률의 어림값. 겹침을 빼고 ${SMALL}건이 안 되면 내지 않음`, render: (r) => (r.ok ? pText(r.p, true) : '-'), value: (r) => (r.ok ? r.p : NaN) },
          { key: 'bonf', label: '본페로니', align: 'c', title: 'p가 0.05 ÷ 검정 수보다 작은가', render: (r) => passCell(r.ok && r.p < bonf, r, ['나음', '못함'], r.ok ? '통과 못 함' : '표본이 적어 판정하지 않음', true), value: (r) => passRank(r.ok && r.p < bonf, r) }] }),
        note(h('b', null, '규칙 '), `신호가 난 다음 봉의 시가에 들어갑니다. 상승 쪽 신호는 사고 하락 쪽 신호는 파는 것으로 셉니다. 손절과 목표는 신호 봉까지의 ATR(14봉 동안 하루에 움직인 폭의 평균)로 잡습니다. 갭으로 지나치면 그 봉의 시가에 나오고, 한 봉에서 둘 다 닿으면 손절로 봅니다. ${rule.maxBars}번째 봉까지 닿지 않으면 그 봉 종가에 나옵니다. 앞 거래가 끝나기 전에 또 나온 신호와 아직 ${rule.maxBars}봉이 지나지 않은 신호는 세지 않습니다. 수수료와 슬리피지(주문한 값과 실제 체결된 값의 차이)는 빼지 않았습니다.`),
        note(h('b', null, '읽는 법 '), '손익은 손절 폭을 1로 본 값입니다. 0.10이면 손절 때 잃는 돈의 10%를 벌었다는 뜻입니다. "아무 날"은 같은 종목에서 다섯 봉마다 같은 규칙으로 들어간 결과입니다. 종목이 달라도 같은 때에는 함께 오르내리므로, p는 같은 시기의 거래를 한 덩어리로 묶어 계산합니다. "통과"는 차이를 우연으로 보기 어렵다는 뜻입니다. 아무 날보다 못한 쪽으로 통과할 수도 있으니 "나음"인지 "못함"인지 함께 보세요. p가 작아도 지난 결과일 뿐이며, 사거나 팔라는 뜻이 아닙니다. 지금 관심 종목은 그동안 많이 오른 종목일 수 있어, 아무 날에 산 결과도 실제보다 좋게 나오기 쉽습니다.'),
        note([none ? `한 번도 나오지 않은 신호 ${none}가지는 표에 없습니다. ` : '', neutral ? `방향이 없는 신호 ${neutral}가지는 뺐습니다. ` : '', off.length ? `지수·환율·선물은 뺐습니다(${names(off)}). ` : '', same.length ? `같은 회사가 두 번 들어가지 않게 뺀 종목: ${names(same)}. ` : '', more ? `관심 종목이 많아 ${more}개는 넣지 않았습니다. ` : '', part.length ? `시세를 일부만 받은 종목: ${part.join(', ')}. ` : '', '머리글을 누르면 정렬됩니다. 줄을 누르면 지금 종목에서 그 신호를 ①에 보여 줍니다.'].join('')),
      ];
    }

    // ---------------------------------------------------------------- 화면
    const flexCard = (flex, title, ...body) => { const c = card(title, ...body); c.style.flex = flex; return c; };
    const gap = { marginTop: '12px' }, pair = { display: 'flex', flexWrap: 'wrap', gap: '12px' };
    root.append(
      h('div', { class: 'view-h' }, h('h2', null, '신호 검증'), h('span', { class: 'sub' }, `${symbolTitle(S)} · 신호가 난 뒤의 수익률이 아무 날과 달랐는지 지난 일봉으로 확인합니다.`)),
      h('div', { class: 'toolbar' }, field('기간', select(RANGE_OPTS.map((r) => [r, RANGE_LABEL[r] || r]), st.range, (v) => { st.range = v; save(); dataP = null; bars = null; resetScan(); resetPool(); refresh(); refreshFac(); refreshVolume(); ml.refresh(); }, { 'aria-label': '신호 검증 기간' })), info),
      h('div', { style: pair }, flexCard('3 1 520px', '① 사건 연구: 신호 뒤 수익률', el.pick, el.study), flexCard('1 1 320px', '④ 최근 발생 목록', el.recent)),
      h('div', { class: 'grid', style: gap }, card('고점 돌파와 거래량: 5봉 뒤 비교', el.volumeCompare)),
      h('div', { class: 'grid g2', style: gap }, card('가격 위에 신호 표시', chartBox, el.chartNote), card('③ 지표 값 구간별 이후 수익률', el.facCtl, el.facOut)),
      h('div', { class: 'grid', style: gap }, card('② 모든 신호 한 번에 훑기', el.scanCtl, el.scanOut)),
      h('div', { class: 'grid', style: gap }, card('⑥ 관심 종목 전체로 모아 검정: 목표와 손절, 어디에 먼저 닿았나', el.poolCtl, el.poolOut)),
      h('div', { class: 'grid', style: gap }, card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '⑤ 기계학습 팩터 모델'), h('span', { class: 'sub' }, '지표로 뒤따르는 수익률을 맞혀 보고, 보지 않은 구간에서 확인합니다')), ml.node)));
    mount(el.pick, loading()); mount(el.recent, loading()); mount(el.chartNote, loading()); mount(el.scanOut, scanHint());
    mount(el.poolOut, poolHint());
    drawScanCtl(); drawFacCtl(); drawPoolCtl(); refresh(); refreshFac(); refreshVolume(); ml.refresh();

    return () => { alive = false; ml.destroy(); if (chart) chart.destroy(); };
  },
};
