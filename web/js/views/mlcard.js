// 기계학습 팩터 모델 카드(신호 검증 보기에 넣는다). 계산은 lib/mlfactor.js 에 있고 여기서는 그 결과를 보여 주기만 한다.
// 지표 15가지로 "그 뒤 h 봉의 수익률"을 맞혀 보는 작은 모델을, 시간 순서대로 걸어가며(앞 자료로 배우고 뒤 자료로 확인) 검증한다.
// 관심 종목까지 넣고 나무 모델을 고르면 몇 초가 걸리므로 inChunks 로 나눠 돌리고, 멈춤 단추를 둔다.
import { h, mount, fmt, store, select, button, field, note, warn, table, stat, chg, josa, isNum } from '../ui/dom.js';
import { xyPlot, barList } from '../ui/plots.js';
import { getBars, marketOf, mapLimit, isPartial, MARKET_NAME, RANGE_LABEL } from '../data/api.js';
import { adjustBars, runBacktest } from '../lib/backtest.js';
import { closedDaily, tick, inChunks, pText, lastNonPositive, cleanRange, hasOlder } from '../lib/eventstudy.js';
import { buildFeatures, usableFeatures, makeSamples, walkForwardSteps, signalsFromPreds, chanceIc, featureName } from '../lib/mlfactor.js';

const DEF = { model: 'ridge', h: 5, pool: 'own', reg: 'mid' };
const MODELS = [['ridge', '직선 모델(릿지 회귀)'], ['boost', '나무 모델(그래디언트 부스팅)']];
const REG = [['low', '약하게'], ['mid', '보통'], ['high', '세게']];
const FIT = { ridge: { low: { lambda: 0.01 }, mid: { lambda: 0.1 }, high: { lambda: 1 } }, boost: { low: { rounds: 120, rate: 0.1 }, mid: { rounds: 60, rate: 0.1 }, high: { rounds: 30, rate: 0.05 } } };
const z = (t) => (/^-0(\.0+)?$/.test(t) ? t.slice(1) : t);

// 오래 걸리는 계산의 진행 표시 한 줄(신호 검증 보기도 쓴다). set(글, 0~1 비율), onStop 을 주면 멈춤 단추가 붙는다.
export function busyRow(text, onStop = null) {
  const msg = h('span', { role: 'status' }, text), bar = h('progress', { max: 1, value: 0, 'aria-label': '진행률' }), stop = onStop ? button('멈춤', onStop, 'sm') : null;
  return { node: h('div', { class: 'sig-busy' }, msg, bar, stop), stop, set(t, v) { if (t && msg.textContent !== t) msg.textContent = t; if (isNum(v)) bar.value = v; } };
}
// box 의 내용을 바꾼다. 자판 초점이 사라질 단추(멈춤, 다시 계산)에 있었으면 to(없으면 box)로 옮겨, 다음 Tab 이 긴 화면의 맨 위에서 다시 시작하지 않게 한다
export function swap(box, view, to = null) {
  const had = box.contains(document.activeElement); mount(box, view);
  if (had) { if (!to) box.tabIndex = -1; (to || box).focus({ preventScroll: true }); }
}
// 종가가 0 이하인 날이 있어 수익률을 낼 수 없는 자산에 보이는 글. 그럴 일이 없으면 null
export function noReturns(bars, range) {
  const i = lastNonPositive(bars.c); if (i < 0) return null;
  const short = cleanRange(bars, range, Date.now() / 1000);
  return warn(`종가가 0이거나 그보다 낮은 날이 있어(마지막은 ${fmt.date(bars.t[i], bars.gmtoffset)}, ${fmt.price(bars.c[i], bars.currency)}) 몇 % 올랐는지 계산할 수 없습니다.${short ? ` 위에서 기간을 "${RANGE_LABEL[short] || short}"으로 줄이면 계산할 수 있습니다.` : ''}`);
}
const failed = (what, e) => { console.error(e); return h('div', { class: 'error' }, h('b', null, `${what} `), String(e.message || e)); };

// getOwnBars: 지금 종목의 일봉(수정주가 반영, 끝난 봉만)을 돌려주는 함수. getRange: 신호 검증 보기에서 고른 기간.
export function mlCard(ctx, getOwnBars, getRange) {
  const st = { ...DEF, ...store.get('ml', {}) }, save = () => store.set('ml', st);
  if (!MODELS.some((m) => m[0] === st.model)) st.model = DEF.model; if (![1, 5, 20].includes(st.h)) st.h = DEF.h; if (!REG.some((r) => r[0] === st.reg)) st.reg = DEF.reg; if (!['own', 'pool'].includes(st.pool)) st.pool = DEF.pool;
  const ctl = h('div', { class: 'row', style: { alignItems: 'flex-end' } }), out = h('div', { class: 'col' }), node = h('div', { class: 'col' }, ctl, out);
  let alive = true, token = 0;
  const sym = ctx.state.symbol, mk = marketOf(sym);
  const mates = () => ctx.watch.list().filter((w) => w.symbol !== sym && marketOf(w.symbol) === mk).slice(0, 8);

  function drawCtl() {
    mount(ctl, field('모델', select(MODELS, st.model, (v) => { st.model = v; save(); refresh(); })),
      field('맞힐 것', select([[1, '1봉 뒤 수익률'], [5, '5봉 뒤 수익률'], [20, '20봉 뒤 수익률']], st.h, (v) => { st.h = Number(v); save(); refresh(); })),
      field('학습 자료', select([['own', '이 종목만'], ['pool', `같은 시장 관심 종목도 함께(${mates().length}개)`]], st.pool, (v) => { st.pool = v; save(); refresh(); })),
      field('규제(덜 외우게 누르는 세기)', select(REG, st.reg, (v) => { st.reg = v; save(); refresh(); })));
  }

  function nodes(res, bars, info) {
    const off = bars.gmtoffset || 0, date = (i) => fmt.date(bars.t[i], off), hh = res.horizon, sig = res.p < 0.05 && res.ic > 0;
    const sgn = signalsFromPreds(bars.c.length, res), bt = runBacktest(bars, sgn, { startIdx: res.firstIdx, endIdx: res.lastIdx, feeBps: 5, slipBps: 5 });
    const cats = res.quint.map((q) => `${q.bucket}묶음${q.bucket === 1 ? '(예측 낮음)' : q.bucket === 5 ? '(예측 높음)' : ''}`), allMean = res.reals.reduce((a, b) => a + b, 0) / res.n;
    const imp = info.keys.map((k, i) => ({ label: featureName(k), value: res.importance[i], w: res.weights ? res.weights[i] : null })).sort((a, b) => b.value - a.value);
    const luck = chanceIc(res.nEff), pm = (v) => `±${fmt.num(v, 2)}`;
    const head = sig
      ? note(h('b', null, '검증 구간에서 예측값이 높았던 날에 실제 수익률도 높은 편이었습니다. '), `순위 상관 ${z(fmt.num(res.ic, 3))}, p ${pText(res.p)}. 다만 한 종목의 지난 자료에서 본 것입니다. 설정을 여러 번 바꿔 보다가 나온 결과라면 우연일 가능성이 큽니다.`)
      : warn(`검증 구간에서 예측력이 확인되지 않았습니다(순위 상관 ${z(fmt.num(res.ic, 3))}, p ${pText(res.p)}). 아래 "가장 최근 값"과 수익 곡선을 믿을 근거가 없습니다.`);
    return [head,
      h('div', { class: 'stats' }, stat('검증 구간 순위 상관(IC)', z(fmt.num(res.ic, 3)), `t ${z(fmt.num(res.t, 2))} · p ${pText(res.p)}`), stat('우연히 흔들리는 폭', pm(luck), '예측할 것이 없어도 이쯤은 흔함'), stat('학습에 쓴 구간 안에서는', z(fmt.num(res.icIn, 3)), '이쪽만 높으면 외운 것'),
        stat('검증한 예측 수', fmt.int(res.n), `겹침을 빼면 약 ${fmt.num(res.nEff, 0)}개`), stat('예측이 +일 때 오른 비율', fmt.pct(res.upHit, 1), `${fmt.int(res.upN)}번 · 전체로는 ${fmt.pct(res.baseUp, 1)}가 올랐음`),
        stat('검증 기간', `${date(res.firstIdx)} ~ ${date(res.lastIdx)}`, `${res.folds.length}토막으로 나눠 토막마다 다시 학습`)),
      xyPlot({ height: 200, xType: 'category', categories: cats, yFormat: (v) => fmt.spct(v, 2), title: `예측값 크기로 나눈 다섯 묶음의 실제 ${hh}봉 뒤 평균 수익률(검증 구간)`, hlines: [{ y: allMean, label: '전체 평균' }],
        tipExtra: (i) => (res.quint[i] ? `${res.quint[i].n}번 · 오른 비율 ${fmt.pct(res.quint[i].hit, 0)} · 예측값 ${fmt.spct(res.quint[i].predLo, 2)} ~ ${fmt.spct(res.quint[i].predHi, 2)}` : null),
        series: [{ name: `실제 ${hh}봉 뒤 평균 수익률`, type: 'bar', color: '--s1', y: res.quint.map((q) => q.mean) }] }),
      bt ? [xyPlot({ height: 210, xType: 'time', off, title: '검증 구간에서 예측이 0보다 클 때만 들고 있었다면', legend: true, yFormat: (v) => fmt.num(v, 2),
        series: [{ name: '모델을 따른 경우', color: '--s1', x: bt.t, y: bt.equity }, { name: '사서 보유', color: '--s2', x: bt.t, y: bt.bench }] }),
      h('div', { class: 'stats' }, stat('모델을 따른 경우', fmt.spct(bt.stats.totalReturn, 1), `샤프 ${z(fmt.num(bt.stats.sharpe, 2))} · 최대 낙폭 ${fmt.pct(bt.stats.maxDrawdown, 1)}`), stat('사서 보유', fmt.spct(bt.benchStats.totalReturn, 1), `샤프 ${z(fmt.num(bt.benchStats.sharpe, 2))} · 최대 낙폭 ${fmt.pct(bt.benchStats.maxDrawdown, 1)}`),
        stat('거래 수', fmt.int(bt.stats.trades), `시장에 있던 비율 ${fmt.pct(bt.stats.exposure, 0)}`), stat('비용 가정', '수수료 0.05% · 슬리피지 0.05%', '사고팔 때마다 · 다음 봉 시가 체결', '슬리피지: 주문한 값과 실제 체결된 값의 차이'))] : null,
      h('div', { class: 'muted', style: { marginTop: '4px' } }, res.model === 'ridge' ? '모델이 지표에 준 무게(전체에서 차지하는 몫 · 괄호는 방향)' : '모델이 지표에 준 무게(오차를 줄인 몫)'),
      barList(imp.slice(0, 8).map((x) => ({ label: x.label, value: x.value, text: `${fmt.pct(x.value, 0)}${isNum(x.w) ? ` (${x.w > 0 ? '+' : '−'})` : ''}` })), { labelWidth: 190 }),
      res.latest ? note(h('b', null, '가장 최근 값 '), `${date(res.latest.idx)} 봉까지의 자료로 계산한 ${hh}봉 뒤 수익률의 모델 값은 `, chg(res.latest.value, 2), `입니다. 검증 구간의 예측값들 가운데 아래에서 ${fmt.pct(res.latest.pct, 0)} 자리입니다. 모델이 계산한 숫자일 뿐이며 사거나 팔라는 뜻이 아닙니다.`) : null,
      table({ caption: '토막별 검증', rows: res.folds, columns: [{ key: 'span', label: '검증 기간', render: (f) => `${fmt.date(f.from, off)} ~ ${fmt.date(f.to, off)}` }, { key: 'nTrain', label: '학습 표본', align: 'r', render: (f) => fmt.int(f.nTrain) },
        { key: 'nTest', label: '검증 표본', align: 'r', render: (f) => fmt.int(f.nTest) }, { key: 'ic', label: '순위 상관', align: 'r', value: (f) => f.ic, render: (f) => z(fmt.num(f.ic, 3)) }] }),
      note(h('b', null, '하는 일 '), `일봉 ${fmt.int(bars.c.length)}개에서 지표 ${info.keys.length}가지를 만들고, 이것으로 ${hh}봉 뒤 수익률을 맞히도록 학습합니다. 처음 절반은 학습에만 씁니다. 나머지는 ${res.folds.length}토막으로 나눠, 토막마다 그 앞에서 이미 결과가 나온 자료로 다시 학습해 맞혀 봅니다.`,
        ` 쓴 지표: ${info.keys.map(featureName).join(', ')}.`, info.dropped.length ? ` 값이 없어 뺀 지표: ${info.dropped.map(featureName).join(', ')}.` : ''),
      info.pool ? note(h('b', null, '함께 쓴 종목 '), info.pool.length ? `학습에는 ${josa(info.pool.join(', '), '을/를')} 함께 썼습니다. 검증은 이 종목으로만 합니다.` : '같은 시장의 다른 관심 종목이 없어 이 종목만 썼습니다.', info.poolBad.length ? ` 쓰지 못한 종목(시세를 받지 못했거나, 기간이 짧거나, 값이 0 이하인 날이 있음): ${info.poolBad.join(', ')}.` : '', info.poolPart.length ? ` 시세를 일부만 받은 종목: ${info.poolPart.join(', ')}.` : '') : null,
      note(h('b', null, '읽는 법 '), `순위 상관이 0에 가까우면 예측값과 실제 수익률이 관계없다는 뜻입니다. 예측할 것이 없는 무작위 가격으로 재도 딱 0이 되지는 않습니다. 지금 고른 기간과 ${hh}봉 뒤라면 우연만으로도 ${pm(luck)}쯤은 흔히 나오고, ${josa(pm(2 * luck), '을/를')} 넘는 일은 스무 번에 한 번쯤입니다. 평균은 0보다 조금 아래로 나오기 쉽습니다. 이 폭은 자료 기간이 짧을수록, 맞힐 기간이 길수록 커집니다.`),
      note(h('b', null, '주의할 점 '), '모델·기간·규제를 바꿔 가며 가장 좋아 보이는 것을 고르면 그만큼 우연을 고르게 됩니다. 이것은 한 종목(또는 같은 시장의 관심 종목 몇 개)의 일봉으로 배우는 작은 모델입니다. 수백 종목을 한꺼번에 견주는 모델과는 다릅니다. 재무·수급·뉴스는 넣지 않았습니다.')];
  }

  // 특성과 표본 만들기. keys 를 주면 그 특성만 쓴다(다른 종목은 지금 종목과 같은 특성이라야 함께 배울 수 있다)
  function* sampleSteps(b, keys = null) {
    const cols = buildFeatures(b); yield;
    const pick = keys ? { used: keys, dropped: [] } : usableFeatures(b, cols);
    return { ...pick, samples: makeSamples(b, st.h, pick.used, cols) };
  }
  async function run(on, busy) {
    const bars = await getOwnBars(); if (!on()) return null; if (!bars) return note('시세를 받지 못했습니다.');
    const none = noReturns(bars, getRange()); if (none) return none;
    const own = await inChunks(sampleSteps(bars), { alive: on }); if (!own) return null;
    const info = { keys: own.used, dropped: own.dropped, pool: null, poolBad: [], poolPart: [] }; let extra = [];
    if (st.pool === 'pool') {
      const list = mates(); busy.set(`같은 시장(${MARKET_NAME[mk] || mk}) 관심 종목 ${list.length}개의 일봉을 받는 중…`);
      const got = await mapLimit(list, 2, async (w) => {
        await tick(); if (!on()) return null;
        const raw = await getBars(w.symbol, '1d', getRange()); if (isPartial(raw)) info.poolPart.push(w.name);
        const b = adjustBars(closedDaily(raw, Date.now() / 1000).bars); return lastNonPositive(b.c) >= 0 ? null : inChunks(sampleSteps(b, own.used), { alive: on });
      }, (done, all) => { if (on()) busy.set(null, done / all); });
      if (!on()) return null;
      const ok = got.map((g) => !!(g && g.samples && g.samples.y.length)); extra = got.filter((_, i) => ok[i]).map((g) => g.samples);
      info.pool = list.filter((_, i) => ok[i]).map((w) => w.name); info.poolBad = list.filter((_, i) => !ok[i]).map((w) => w.name);
    }
    busy.set('학습하고 검증하는 중…', 0);
    const res = await inChunks(walkForwardSteps(own.samples, { model: st.model, horizon: st.h, folds: 6, extra, fit: FIT[st.model][st.reg] }), { alive: on, onProgress: (v) => busy.set(null, v) });
    return !res ? null : res.ok ? nodes(res, bars, info) : note(res.reason, hasOlder(bars, getRange(), Date.now() / 1000) ? ' 위에서 기간을 늘려 보세요.' : '');
  }
  function refresh() {
    const my = ++token, on = () => alive && my === token;
    const again = (msg) => { const b = button('다시 계산', refresh, 'sm'); swap(out, h('div', { class: 'row' }, msg, b), b); };
    const busy = busyRow('자료를 준비하는 중…', () => { token++; again(note('계산을 멈췄습니다.')); });
    swap(out, busy.node, busy.stop);
    run(on, busy).then((view) => { if (view && on()) swap(out, view); }, (e) => { if (on()) again(failed('계산하지 못했습니다.', e)); });
  }

  drawCtl();
  return { node, refresh, destroy() { alive = false; } };
}
