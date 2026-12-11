// 백테스트: 지난 자료에 규칙을 적용해 본다.
// ① 전략 실행(전략 모음 또는 '내 규칙' 수식) ② 매개변수 탐색(보지 않은 구간으로 확인) ③ 워크포워드 ④ 전략 순위표 ⑤ 모의 운용(지금부터 앞으로, views/paperrun.js) ⑥ 여러 종목으로 시험.
// 계산은 모두 lib/backtest.js 와 lib/multibt.js 가 한다. 이 파일은 입력과 표시만 맡는다. 실제 주문은 어디에도 보내지 않는다.
import { h, mount, fmt, store, select, segmented, checkbox, numInput, button, field, card, note, warn, table, tag, chip, stat, chg, fill, toast, download, csv, loading, isNum, josa } from '../ui/dom.js';
import { FinChart } from '../ui/chart.js';
import { xyPlot, heatGrid } from '../ui/plots.js';
import { RANGES, RANGE_LABEL, INTERVALS, isIntraday, marketOf, marketName, MARKET_NAME, tailNote, noReturns } from '../data/api.js';
import { runStrategy, gridSearchSteps, optimizeWithHoldoutSteps, walkForwardSteps, leaderboardSteps, runSteps, newJob, cacheSignals, rankValue, metricZero, holdoutVerdict, holdOpts, deadSpan, sideConditions, quickReentries, keptVerdict, heldOverBreak } from '../lib/backtest.js';
import { prepareBars, loadItems, crossSteps, summarizeCross, MULTI_RANGE, MAX_SYMBOLS, MIN_FRONT, MIN_BACK, MIN_LAST } from '../lib/multibt.js';
import { STRATEGIES, strategyById, formulaStrategy, evalFormula, trueCount, fitsInterval, FORMULA_EXAMPLES } from '../lib/strategies.js';
import { readSettings, mergeSettings, firstRange, taxOf, taxFree, capitalOf } from '../lib/btsettings.js';
import { volumeNotes } from '../lib/volumenotes.js';
import { parseSentence, sentenceHints, SENTENCE_EXAMPLES } from '../lib/sentence.js';
import { drawdownSeries } from '../lib/stats.js';
import * as I from '../lib/indicators.js';
import { warmRange, sliceTail } from '../lib/warmup.js';
import { foldSnap } from '../lib/paper.js';
import { JOURNAL_KEY, uid, cleanEntry } from '../lib/journal.js';
import { paperCard } from './paperrun.js';

const METRICS = [['sharpe', '샤프'], ['sortino', '소르티노'], ['calmar', '칼마(연수익/최대 낙폭)'], ['cagr', '연환산 수익률'], ['totalReturn', '총수익률'], ['profitFactor', '이익 합/손실 합']];
const metricName = (m) => (METRICS.find((x) => x[0] === m) || METRICS[0])[1];
// 무한대: 손실 거래가 없어 이익 합을 나눌 수 없는 경우. -무한대: 자금이 모두 없어진 경우(lib/backtest.js 의 rankValue)
const metricFmt = (m, v) => (v === Infinity ? '손실 거래 없음' : v === -Infinity ? '자금 소진' : m === 'cagr' || m === 'totalReturn' ? rpct(v, 1) : n2(v));
const metricCell = (m, st) => metricFmt(m, st && st.ruined ? -Infinity : st ? st[m] : NaN);
// 문장 안에서 쓸 기준 이름 + 조사
const metricSubj = (m) => josa(metricName(m).split('(')[0].trim(), '이/가');
const SENTENCES = SENTENCE_EXAMPLES;
const RISK_KEYS = [['stop', '손절', '%'], ['take', '익절', '%'], ['trail', '추적 손절', '%'], ['maxHold', '최대 보유', '봉']];
const NAMES = [
  ['가격', 'close(종가), open(시가), high(고가), low(저가), volume(거래량)'],
  ['평균', 'sma(x, n), ema(x, n), wma(x, n), hma(x, n) — x 를 빼면 종가'],
  ['지표', 'rsi(n), roc(n), mom(n), stdev(n), zscore(n), macd(), macdsignal(), macdhist(), bbupper(n, k), bbmid(n), bblower(n, k), atr(n), adx(n), pdi(n), mdi(n), stochk(), stochd(), cci(n), willr(n), mfi(n), obv(), vwap(), sar(), supertrend()'],
  ['도구', 'highest(x, n), lowest(x, n), ref(x, n)(n봉 전 값, n은 0 이상의 정수. 봉 수 자리는 모두 1 이상의 정수만 받음), change(x, n), pct(x, n), cross(a, b)(a가 b를 위로 넘음), crossdown(a, b), abs(x), max(a, b, …), min(a, b, …), dayofweek()(1=월), hour()'],
  ['연산', '+ - * / > < >= <= == != and or not 괄호'],
  ['한글', '종가 시가 고가 저가 거래량 이평 지수이평 교차 하향교차 최고 최저 이전 그리고 또는 아니다'],
];
const DEF = { mode: 'preset', strat: 'emaPullback', params: {}, ranges: {}, capitals: {}, taxes: {}, fee: 0.05, slip: 0.05, execution: 'nextOpen', stop: 0, take: 0, trail: 0, maxHold: 0, short: false, capital: null, adjusted: true,
  metric: 'sharpe', minTrades: 3, split: 70, train: 504, test: 126, onlyKept: false, entry: FORMULA_EXAMPLES[0].entry, exit: FORMULA_EXAMPLES[0].exit, sentence: '', multi: {} };

const FILL_AT = { open: '시가', close: '종가', inside: '봉 안' };
const lab = (d) => d.label.split('(')[0].trim();
const paramText = (s, p) => (s.params.length ? s.params.map((d) => `${lab(d)} ${p[d.key]}`).join(' · ') : '매개변수 없음');
const defaultCapital = (ccy) => (ccy === 'KRW' ? 1e7 : ccy === 'JPY' ? 1e6 : 1e4);
const money = (v) => (!isNum(v) ? '-' : Math.abs(v) >= 1e8 ? fmt.compact(v, 2) : fmt.int(v));
// 수익률 적기: 1000% 이상은 천 단위로 끊어 적는다(+399,445%)
const rpct = (v, d = 1) => (isNum(v) && Math.abs(v) >= 10 ? `${v > 0 ? '+' : ''}${fmt.int(v * 100)}%` : fmt.spct(v, d));
// 0에 가까운 음수가 "-0.00"으로 보이지 않게 한다
const n2 = (v) => { const t = fmt.num(v, 2); return t === '-0.00' ? '0.00' : t; };
// 입력값 고치기: 정수 칸은 반올림, 범위 밖이면 끝값으로. 고친 값은 입력 칸에도 보이고 무엇을 고쳤는지 잠깐 알린다.
const fixNum = (v, { min = -Infinity, max = Infinity, int = false } = {}) => Math.min(max, Math.max(min, int ? Math.round(v) : v));
function numFix(value, set, { min = -Infinity, max = Infinity, int = false, label = '', disabled = false, ...rest } = {}) {
  const inp = numInput(value, (v) => {
    const x = fixNum(v, { min, max, int });
    if (x !== v) {
      const why = [];
      if (int && Math.round(v) !== v) why.push('정수로 반올림');
      if (v < min || v > max) why.push(isFinite(max) ? `${min}~${max} 사이만 받음` : `${min} 이상만 받음`);
      inp.value = String(x); toast(`${label ? `${label}: ` : ''}${v} → ${josa(x, '으로/로')} 고쳐 계산합니다(${why.join(', ')}).`);
    }
    set(x);
  }, { min: isFinite(min) ? min : null, max: isFinite(max) ? max : null, ...rest });
  inp.disabled = disabled; return inp;
}
// 일지에 넘길 값: 시세 자료에 붙은 꼬리 소수(129.38499…)를 다듬는다
const tidy = (v) => (!isNum(v) ? null : Math.abs(v) >= 1000 ? Math.round(v * 100) / 100 : Math.abs(v) >= 1 ? Math.round(v * 1e4) / 1e4 : Number(v.toPrecision(6)));
// 고른 기준과 겹치는 열은 한 번만 보여 준다
const sideCols = (m, get) => [
  m === 'totalReturn' ? null : { key: 'ret', label: '총수익률', align: 'r', render: (r) => rpct(get(r).totalReturn, 1) },
  m === 'sharpe' ? null : { key: 'sh', label: '샤프', align: 'r', render: (r) => metricCell('sharpe', get(r)) },
  { key: 'mdd', label: '최대 낙폭', align: 'r', render: (r) => fmt.pct(get(r).maxDrawdown, 1) }].filter(Boolean);

// 수정주가가 원래 가격과 실제로 다른지(배당 조정이 있었는지) 본다
const adjDiffers = (raw) => !!(raw && raw.adj && raw.adj.some((a, i) => isNum(a) && raw.c[i] > 0 && Math.abs(a / raw.c[i] - 1) > 1e-6));
// ⑥의 결과. 칸을 누르면 종목이 바뀌면서 화면을 새로 그리므로, 다시 계산하지 않게 이 파일에 들고 있는다(브라우저를 새로 고치면 사라진다).
let multiKept = null, goTop = false;

// 전략이 쓰는 선을 가격 차트에 겹쳐 그린다(있는 것만)
function overlaysFor(s, p, b) {
  const L = (data, color, label) => ({ type: 'line', data, color, label, width: 1.5 });
  switch (s.id) {
    case 'smaCross': return [L(I.sma(b.c, p.fast), '--s4', `SMA ${p.fast}`), L(I.sma(b.c, p.slow), '--s5', `SMA ${p.slow}`)];
    case 'emaCross': return [L(I.ema(b.c, p.fast), '--s4', `EMA ${p.fast}`), L(I.ema(b.c, p.slow), '--s5', `EMA ${p.slow}`)];
    case 'emaPullback': return [L(I.ema(b.c, p.n), '--s4', `EMA ${p.n}`), L(I.ema(b.c, p.slow), '--s5', `EMA ${p.slow}`)];
    case 'rsi2': return [L(I.sma(b.c, p.trend), '--s4', `SMA ${p.trend}`), L(I.sma(b.c, p.exitMa), '--s5', `SMA ${p.exitMa}`)];
    case 'bbReversion': case 'bbBreakout': { const bb = I.bollinger(b.c, p.n, p.k); return [{ type: 'band', upper: bb.upper, lower: bb.lower, color: '--s7', alpha: 0.1, label: `볼린저 ${p.n}, ${p.k}` }, L(bb.mid, '--s7', '중심선')]; }
    case 'donchian': return [L(I.highest(b.h, p.entryN), '--s4', `${p.entryN}봉 최고가`), L(I.lowest(b.l, p.exitN), '--s5', `${p.exitN}봉 최저가`)];
    case 'supertrend': return [L(I.supertrend(b.h, b.l, b.c, p.n, p.m).line, '--s4', `슈퍼트렌드 ${p.n}, ${p.m}`)];
    default: return [];
  }
}

export default {
  id: 'backtest', title: '백테스트', uses: ['symbol', 'interval'],
  async render(root, ctx) {
    const S = ctx.state, intraday = isIntraday(S.interval), ranges = RANGES[S.interval] || ['1y'];
    const st = readSettings(store.get('bt', {}), DEF);
    if (!strategyById(st.strat)) st.strat = DEF.strat;
    if (!ranges.includes(st.ranges[S.interval])) st.ranges[S.interval] = firstRange(S.interval, ranges);
    // 이 화면이 바꾼 것만 얹어 저장한다. 다른 창에서 그사이에 바꾼 설정을 예전 값으로 되돌리지 않게 하려는 것이다
    const copy = (x) => JSON.parse(JSON.stringify(x)); let base = copy(st);
    // ④의 표시 필터와 ⑥의 종목 선택은 단일 종목 계산의 입력이 아니다.
    const settingsKey = ({ onlyKept, multi, ...inputs }) => JSON.stringify(inputs);
    const save = () => {
      if (jobs.size && settingsKey(st) !== settingsKey(base)) {
        for (const target of [el.gridOut, el.wfOut, el.lbOut]) if (jobs.has(target)) {
          cancel(target); mount(target, note('설정이 바뀌어 이전 요청을 취소했습니다. 현재 설정으로 실행하려면 버튼을 눌러 주세요.'));
        }
      }
      const ok = store.set('bt', mergeSettings(store.get('bt', {}), base, st)); base = copy(st); return ok;
    };
    const market = marketOf(S.symbol), usable = STRATEGIES.filter((s) => fitsInterval(s, S.interval)), unusable = STRATEGIES.filter((s) => !fitsInterval(s, S.interval)), ivText = ((x) => (/봉$/.test(x) ? x : `${x}봉`))((INTERVALS.find(([iv]) => iv === S.interval) || [0, S.interval])[1]);
    // raw: 받은 그대로의 고른 기간. vis: 그것을 수정주가로 바꾼 것(차트에 그림). bars: 앞쪽에 지표 준비용 봉 off 개를 붙인 것(계산용, 봉 번호는 모두 이것 기준).
    // closed: 끝난 마지막 봉, endIdx: 계산에 쓰는 마지막 봉(끝나지 않은 봉은 하나까지만. 그 봉의 시가는 이미 정해져 있어 체결에 쓴다)
    let raw = null, wide = null, wideLost = false, vis = null, bars = null, off = 0, closed = -1, endIdx = -1, dataP = null, token = 0, loaded = -1, alive = true, chart = null, chartBars = null, last = null, lbRows = null, sentenceMsg = null, multiShown = null;
    const jobs = new Map(), { symbol, interval, view } = S;
    const current = () => alive && S.symbol === symbol && S.interval === interval && S.view === view;
    const el = Object.fromEntries(['ctl', 'res', 'chartNote', 'trades', 'gridCtl', 'gridOut', 'wfCtl', 'wfOut', 'lbCtl', 'lbOut', 'mCtl', 'mOut'].map((k) => [k, h('div', { class: 'col' })]));
    const info = h('span', { class: 'muted' }), chartBox = h('div', { class: 'mini-chart', style: { height: '340px' } });

    const date = (i) => fmt.bar(bars.t[i], bars.gmtoffset, intraday), when2 = (i, at) => `${date(i)}${intraday ? ` ${FILL_AT[at]}` : ''}`;
    // 처음 자금은 통화마다, 매도 세금은 시장마다 따로 기억한다(원으로 적은 자금이 달러가 되거나, 한국 거래세가 미국 주식에 붙지 않게)
    const ccyOf = () => (bars ? bars.money || bars.currency || '' : ''), cap = () => capitalOf(st, ccyOf()) || defaultCapital(ccyOf()), kind = () => (bars && bars.meta ? bars.meta.instrumentType : ''), tax = () => taxOf(st, market, kind());
    const unfit = (s) => (fitsInterval(s, S.interval) ? null : `'${s.name}' 전략은 ${s.where}에서만 씁니다. 지금은 ${ivText}이라 계산하지 않았습니다. 화면 위쪽에서 봉 간격을 바꾸거나 다른 전략을 골라 주세요.`);
    // 청산식을 비우면 "식으로는 나오지 않음"(항상 거짓)으로 보고 손절·익절·최대 보유로만 나온다
    const noExit = () => !String(st.exit || '').trim();
    const curStrat = () => (st.mode === 'formula' ? formulaStrategy(st.entry, noExit() ? '0' : st.exit) : strategyById(st.strat));
    const curParams = (s) => ({ ...s.defaults, ...(st.params[s.id] || {}) });
    const opts = () => ({ feeBps: st.fee * 100, slipBps: st.slip * 100, taxBps: tax() * 100, execution: st.execution, stopLossPct: st.stop, takeProfitPct: st.take, trailingPct: st.trail, maxHoldBars: st.maxHold, allowShort: st.short });
    // 계산할 구간. 모의 운용에 넘기는 설정(opts)에는 넣지 않는다: 봉 번호는 지금 받은 자료에서만 뜻이 있다
    const span = () => ({ startIdx: off, endIdx, openIdx: endIdx > closed ? endIdx : undefined });
    const count = () => Math.max(0, endIdx - off + 1), hitBox = h('div', { class: 'col', role: 'status' });
    // 지표가 준비되지 않아 사고팔 수 없는 앞쪽 봉의 수. 직접 쓴 식이면 null(알 수 없음)
    const deadBars = (s, p) => { const x = deadSpan(s, p, off); return x && x.n; };
    const ruleText = (s, p) => (s.id === 'formula' ? `진입 [${st.entry}] 청산 [${noExit() ? '식 없음' : st.exit}]` : paramText(s, p));
    // 무거운 계산: 조금씩 나눠 돌리며 진행과 멈추기 단추를 보여 준다. 같은 칸에서 새로 시작하거나 설정이 바뀌거나 보기를 떠나면 버린다.
    // body 는 step(나눠서 할 계산, 하는 일, 세는 말)을 불러 계산하고 화면에 넣을 것을 돌려준다.
    const cancel = (target) => { const j = jobs.get(target); if (j) { j.stop(); jobs.delete(target); } };
    async function heavy(target, body, finish = null) {
      cancel(target); const j = newJob(), bar = h('progress', { max: 1, value: 0, 'aria-label': '계산 진행' }), text = h('span', { class: 'muted' }, '계산 중…');
      const show = (label, part) => { if (j.off) return; text.textContent = label; bar.value = part; };
      const halt = button('멈추기', () => { j.stop(true); halt.disabled = true; text.textContent = '멈추는 중…'; }, 'sm'), step = (gen, label) => runSteps(gen, { stopped: () => j.off || !current(), onStep: (x) => show(`${label} ${Math.floor((x.done / x.total) * 100)}%`, x.done / x.total) });
      jobs.set(target, j); mount(target, h('div', { class: 'row bt-job' }, bar, text, halt));
      let out;
      try {
        out = await body({ step, show, j });
        if (j.off && !j.user) return;
        if (finish && jobs.get(target) === j && current()) { j.check(); out = finish(out); }
      } catch (e) {
        if (j.off && !j.user) return;
        if (e.stopped) out = note('계산을 멈췄습니다. 하던 계산은 버렸습니다.');
        else { console.error(e); out = h('div', { class: 'error' }, h('b', null, '계산하지 못했습니다. '), String(e.message || e)); }
      }
      if (jobs.get(target) === j) { jobs.delete(target); if (current()) mount(target, out); }
    }
    // ②③④는 기다릴 때부터 계산이 끝날 때까지 한 작업이다. 공유 시세 요청은 멈추지 않고 이 칸의 대기만 취소한다.
    const NO_DATA = "시세를 받지 못해 계산할 수 없습니다. 위 '결과' 칸에서 다시 시도를 눌러 주세요.";
    function single(target, body) {
      if (!current() || (jobs.has(target) && !jobs.get(target).off)) return;
      const my = token, request = dataP;
      heavy(target, async (work) => {
        const { j, show } = work;
        if (request && loaded !== my) {
          show('시세를 기다리는 중입니다. 받으면 바로 계산합니다.', 0);
          try { await j.wait(request); } catch (e) { j.check(); return note(NO_DATA); }
        }
        j.check();
        if (!current() || my !== token) return null;
        if (!bars || !request || loaded !== my) return note(NO_DATA);
        const why = !bars.c.length ? '이 기간에는 받은 봉이 없어 계산할 수 없습니다. 기간이나 봉 간격을 바꿔 주세요.' : noReturns(bars, off);
        if (why) return note(why);
        return body(work);
      }, (out) => typeof out === 'function' ? out() : out);   // 순위표의 필터용 행도 이 작업이 살아 있을 때만 반영
    }
    const jump = (i) => { if (!chart || !chart.plotW) return; const shown = chart.plotW / chart.spacing; chart.end = Math.min(chart.total() + 3, i - off + shown / 2); chart.draw(); };

    // ---------------------------------------------------------------- 자료
    const prep = () => {
      const n = raw.c.length; ({ vis, bars, off, closed, endIdx } = prepareBars(raw, wide, { symbol: S.symbol, interval: S.interval, adjusted: st.adjusted }));
      const tn = tailNote(raw); info.title = tn ? tn.title : '';
      if (!n) { mount(info, '이 기간에는 받은 봉이 없습니다(봉 0개)'); return; }
      mount(info, `${date(off)} ~ ${date(endIdx)} · 봉 ${fmt.int(count())}개${endIdx > closed ? '(마지막 봉은 아직 끝나지 않음)' : ''}${off ? ` · 그 앞 ${fmt.int(off)}봉은 지표 준비에만 씀` : ''} · ${bars.adjusted ? (adjDiffers(raw) ? '수정주가(배당 반영)' : '수정주가(이 기간에는 배당 조정이 없어 원래 가격과 같음)') : st.adjusted ? '이 자료에는 수정주가가 없어 원래 가격을 씁니다' : '원래 가격'}${tn ? ` · ${tn.text}` : ''}`);
    };
    const data = () => {
      if (!dataP) {
        const my = ++token; stale('all'); mount(info, '시세를 불러오는 중…');
        const wr = warmRange(S.interval, st.ranges[S.interval]); let lost = false;   // 앞쪽 봉은 못 받아도 계산은 한다(그때는 준비되지 않은 봉 수를 화면에 적는다)
        dataP = Promise.all([ctx.bars(interval, st.ranges[interval], symbol), wr ? ctx.bars(interval, wr, symbol).catch(() => { lost = true; return null; }) : null]).then(([b, w]) => {
          if (my !== token || !current()) return;
          raw = b; wide = w; wideLost = lost; prep(); drawCtl(); loaded = my;
        });
        dataP.catch(() => { if (my !== token || !current()) return; dataP = null; mount(info, '시세를 받지 못했습니다.'); });
      }
      return dataP;
    };
    // 설정이 바뀌면 낡은 탐색 결과를 지운다. which: 'gw'(탐색·워크포워드) | 'all'(순위표까지)
    function stale(which) {
      cancel(el.gridOut); cancel(el.wfOut);
      mount(el.gridOut, note('버튼을 누르면 이 전략의 매개변수 조합을 모두 돌려 보고, 앞 구간에서 고른 조합이 뒤 구간에서 어땠는지 보여 줍니다.'));
      mount(el.wfOut, note('버튼을 누르면 학습 구간에서 조합을 고르고 바로 다음 시험 구간에 적용하기를 되풀이합니다. 시험 구간 성과만 이어 붙입니다.'));
      if (which === 'all') { drawMulti(); cancel(el.lbOut); lbRows = null; mount(el.lbOut, note(`버튼을 누르면 전략 ${usable.length}가지를 기본값으로 모두 돌려 위험 대비 성과 순으로 줄 세웁니다.`)); }
    }
    let refreshId = 0;
    const refresh = () => fill(el.res, async () => {
      const id = ++refreshId;
      try { await data(); } catch (e) {
        if (!current() || id !== refreshId) return null;
        mount(el.trades, note('시세를 받지 못했습니다.')); mount(el.chartNote, note('시세를 받지 못했습니다.')); throw e;
      }
      return current() && id === refreshId && loaded === token && bars ? run() : null;
    });

    // ---------------------------------------------------------------- ① 전략과 가정
    function drawCtl() {
      const s = strategyById(st.strat), P = curParams(s), groups = [...new Set(STRATEGIES.map((x) => x.group))];
      const num = (key, label, hint, o = {}) => field(label, numFix(st[key], (v) => { st[key] = v; save(); stale('all'); refresh(); }, { min: 0, step: 0.01, width: 72, label, ...o }), hint);
      let hasShort = false;
      if (bars && st.mode === 'preset' && !s.custom) { try { hasShort = !!s.signals(bars, P).short; } catch (e) { hasShort = false; } }
      const elsewhere = Object.keys(st.taxes).filter((m) => m !== market && taxOf(st, m) > 0).map((m) => [m, taxOf(st, m)]), ccy = ccyOf();
      const presetPart = () => [
        field('전략', h('select', { class: 'inp', 'aria-label': '전략', onchange: (e) => { st.strat = e.target.value; save(); drawCtl(); stale('gw'); refresh(); } },
          groups.map((g) => h('optgroup', { label: g }, STRATEGIES.filter((x) => x.group === g).map((x) => h('option', { value: x.id, selected: x.id === st.strat }, x.name)))))),
        note(s.desc),
        s.params.length ? h('div', { class: 'row', style: { alignItems: 'flex-end' } },
          s.params.map((d) => field(d.label, numFix(P[d.key], (v) => { st.params[s.id] = { ...curParams(s), [d.key]: v }; save(); refresh(); }, { min: d.min, max: d.max, int: d.step === 1, step: d.step, width: 76, label: lab(d) }))),
          button('기본값', () => { delete st.params[s.id]; save(); drawCtl(); refresh(); }, 'sm')) : null,
        s.custom ? note('이 전략은 당일 목표가에 들어가 당일 종가에 나오는 계산이라 체결 방식·손절·익절 설정을 쓰지 않습니다.') : null,
        s.forceOpts ? note('이 전략은 종가 체결로 고정됩니다.') : null,
        s.id === 'buyHold' ? note('비교 기준이라 손절·익절·추적 손절·최대 보유 설정을 쓰지 않습니다.') : null,
      ];
      const formulaPart = () => {
        const ta = (key, label) => { const f = field(label, h('textarea', { class: 'inp', rows: 2, spellcheck: 'false', value: st[key], onchange: (e) => { st[key] = e.target.value; save(); refresh(); } })); f.style.display = 'flex'; return f; };
        const sIn = h('input', { class: 'inp', type: 'text', value: st.sentence, placeholder: `예: ${SENTENCES[0]}`, 'aria-label': '문장으로 쓴 규칙', style: { flex: '1 1 160px', minWidth: '0' }, onkeydown: (e) => { if (e.key === 'Enter') conv(); } });
        const conv = (text = sIn.value) => {
          st.sentence = text; const r = parseSentence(text, { interval: S.interval });
          if (!r) sentenceMsg = { fail: '이 문장은 알아듣지 못했습니다. 아래 예시처럼 지표 이름과 기준을 넣어 적어 주세요. 차트에서 계산되는 조건(가격·이동평균·RSI·MACD·볼린저·거래량 등)만 알아듣습니다.', notes: sentenceHints(text, { interval: S.interval }) };
          else {
            // 진입식·청산식은 알아들은 것만 바꾼다. 손절·익절 같은 설정은 문장에 적힌 것만 넣고, 적히지 않은 것은 건드리지 않는다(무엇이 남아 있는지는 알려 준다).
            const notes = r.notes.filter((t) => !(r.noEntry && /^사는 조건을 알아듣지 못해/.test(t)));
            if (r.noEntry) notes.unshift('사는 조건은 알아듣지 못해 진입식을 그대로 두었습니다. 진입식을 직접 확인해 주세요.'); else st.entry = r.entry;
            st.exit = r.exit === '0' ? '' : r.exit;
            const put = [], kept = [];
            for (const [k, label, unit] of RISK_KEYS) { if (r.opts[k] != null) { st[k] = r.opts[k]; put.push(`${label} ${r.opts[k]}${unit}`); } else if (st[k] > 0) kept.push(`${label} ${st[k]}${unit}`); }
            if (put.length) notes.push(`문장에 적힌 설정을 아래에 넣었습니다: ${put.join(', ')}.`);
            if (kept.length) notes.push(`문장에 없는 설정은 그대로 두었습니다: ${kept.join(', ')}. 필요 없으면 아래에서 0으로 바꿔 주세요.`);
            sentenceMsg = { parts: r.parts, unknown: r.unknown, notes };
          }
          save(); drawCtl(); if (r) refresh();
        };
        return [
          ta('entry', '진입식 (참인 봉 다음에 진입)'), ta('exit', '청산식 (참인 봉 다음에 청산 · 비우면 손절·익절·최대 보유로만 청산)'),
          h('div', { class: 'row' }, button('실행', () => refresh(), 'primary sm'), h('span', { class: 'muted' }, '식을 고친 뒤 칸 밖을 누르거나 실행을 누르면 계산합니다.')), hitBox,
          h('div', { class: 'muted b' }, '예시 식'),
          h('div', { class: 'pill-list' }, FORMULA_EXAMPLES.map((ex) => button(ex.label, () => { st.entry = ex.entry; st.exit = ex.exit; sentenceMsg = null; save(); drawCtl(); refresh(); }, 'xs'))),
          h('div', { class: 'muted b' }, '문장 도우미'),
          h('div', { class: 'row' }, sIn, button('식으로 바꾸기', () => conv(), 'sm')),
          sentenceMsg ? (sentenceMsg.fail ? [warn(sentenceMsg.fail), (sentenceMsg.notes || []).map((t) => note(t))] : [
            note(`알아들은 조건: ${sentenceMsg.parts.map((t, i) => `${'①②③④⑤⑥⑦⑧⑨⑩'[i] || '·'} ${t}`).join('  ')}`),
            sentenceMsg.unknown.length ? warn(`못 알아들은 부분: ${sentenceMsg.unknown.map((t) => `"${t}"`).join(', ')} — 이 부분은 식에 들어가지 않았습니다. 뜻이 달라지지 않는지 확인해 주세요.`) : null,
            sentenceMsg.notes.map((t) => note(t)),
          ]) : null,
          h('div', { class: 'pill-list' }, SENTENCES.map((t) => button(t, () => conv(t), 'xs ghost'))),
          note('문장 도우미는 낱말 규칙으로 식을 만드는 변환기이며 AI가 아닙니다. 가격·이동평균·RSI·MACD·볼린저·스토캐스틱·CCI·ADX·거래량·VWAP·신고가·봉 모양·등락률·요일과 금액(7만원), 기간(개월·년), "며칠 연속", "터치·반등·근처", "20일선의 95%", "어제 …였고", "5일 전보다", "아니면 매도", 손절·익절·추적 손절·보유 기간을 알아듣고, "그리고·또는"으로 이은 조건도 됩니다. 재무·수급·뉴스 같은 말은 알아듣지 못합니다.'),
          note('"아래면·위면·이상이면"은 그 상태인 동안 참으로("이상·이하"는 값이 꼭 같은 날도 넣습니다), "돌파·이탈·올라가면·내려가면"은 넘어가는 그 봉에서만 참으로 바꿉니다. "N% 오르면 판다"는 산 값에서 N% 오르면 파는 익절로, "하루에 N% 오르면"은 하루 등락으로 읽습니다. 적어도 며칠은 들고 있으라는 최소 보유 기간은 없습니다. 바뀐 식이 뜻한 대로인지 꼭 확인해 주세요.'),
          h('details', null, h('summary', null, '식에 쓸 수 있는 이름'), h('dl', { class: 'kv' }, NAMES.map(([k, v]) => [h('dt', null, k), h('dd', { style: { textAlign: 'left', whiteSpace: 'normal' } }, v)]))),
        ];
      };
      mount(el.ctl,
        segmented([['preset', '전략 모음'], ['formula', '내 규칙(수식)']], st.mode, (v) => { st.mode = v; save(); drawCtl(); stale('gw'); refresh(); }),
        st.mode === 'preset' ? presetPart() : formulaPart(),
        h('div', { class: 'muted b' }, '비용과 체결'),
        h('div', { class: 'row', style: { alignItems: 'flex-start' } }, num('fee', '수수료(%)', '살 때·팔 때마다', { max: 5 }), num('slip', '슬리피지(%)', '주문한 값과 체결된 값의 차이', { max: 5 }), field('매도 세금(%)', numFix(tax(), (v) => { if (v > 0) st.taxes[market] = v; else delete st.taxes[market]; save(); stale('all'); refresh(); }, { min: 0, max: 5, step: 0.01, width: 72, label: '매도 세금', disabled: taxFree(market, kind()) }), `${hasShort && st.short ? '팔 때만(공매도는 들어갈 때)' : '팔 때만'} · ${marketName(S.symbol)} 종목에 씁니다`),
          field('체결', select([['nextOpen', '다음 봉 시가'], ['close', '신호 봉 종가']], st.execution, (v) => { st.execution = v; save(); stale('all'); refresh(); }))),
        h('div', { class: 'muted b' }, '위험 관리 (0은 쓰지 않음)'),
        h('div', { class: 'row', style: { alignItems: 'flex-start' } }, num('stop', '손절(%)', null, { step: 0.5, max: 90 }), num('take', '익절(%)', null, { step: 0.5, max: 1000 }), num('trail', '추적 손절(%)', null, { step: 0.5, max: 90 }), num('maxHold', '최대 보유(봉)', '1이면 다음 봉 종가에 팝니다', { step: 1, max: 5000, int: true })),
        taxFree(market, kind()) ? note('국내에 상장된 ETF는 팔 때 증권거래세가 붙지 않아, 한국 주식에 쓰려고 적어 둔 매도 세금을 쓰지 않고 0%로 셈합니다. 여기서 고치면 한국 주식의 세율이 바뀌므로 칸을 잠가 두었습니다.') : /\.(KS|KQ)$/i.test(S.symbol) ? note('한국 주식은 팔 때 증권거래세가 붙습니다. 세율은 해마다 달라졌으니 확인해서 "매도 세금"에 넣어 주세요(기본값 0%).') : null,
        elsewhere.length && !tax() ? note(`다른 시장에 적어 둔 매도 세금(${elsewhere.map(([m, v]) => `${MARKET_NAME[m] || m} ${v}%`).join(', ')})은 여기에 쓰지 않습니다. 이 시장에도 세금이 있으면 위에 따로 적어 주세요.`) : null,
        hasShort ? checkbox('하락 신호에는 공매도(대여 비용은 계산하지 않음)', st.short, (v) => { st.short = v; save(); drawCtl(); stale('all'); refresh(); }) : null,
        // 시세를 받기 전에는 통화를 몰라 어디에 저장할지 정할 수 없으므로 칸을 잠가 둔다
        h('div', { class: 'row' }, field('처음 자금', numFix(cap(), (v) => { st.capitals[ccy] = v; save(); refresh(); }, { min: 1, step: 'any', width: 130, label: '처음 자금', disabled: !ccy }), ccy ? `${ccy} · 끝 자금 계산에만 쓰고, 통화마다 따로 기억합니다` : null)),
        ccy && st.capital > 0 ? h('div', { class: 'row' }, note(`예전에 적어 둔 처음 자금 ${fmt.int(st.capital)}은 어느 통화였는지 남아 있지 않아 쓰지 않고 있습니다.`),
          button(`${josa(ccy, '으로/로')} 쓰기`, () => { st.capitals[ccy] = st.capital; st.capital = null; save(); drawCtl(); refresh(); }, 'xs'), button('지우기', () => { st.capital = null; save(); drawCtl(); }, 'xs ghost')) : null,
        note('입력을 바꾸면 바로 다시 계산합니다. 봉 간격은 화면 위쪽에서 바꿉니다.'));
    }

    // ---------------------------------------------------------------- 결과
    // 식이 최근에 며칠이나 참이었는지. 뜻과 다른 식을 결과를 보기 전에 알아챌 수 있게 식 아래에 적는다
    const drawHits = () => {
      const rows = st.mode !== 'formula' || !bars || closed < off ? [] : [['entry', '진입식'], ['exit', '청산식']].filter(([k]) => k === 'entry' || !noExit()).map(([k, name]) => { try { return { name, ...trueCount(evalFormula(st[k], bars), off, closed) }; } catch (e) { return null; } }).filter(Boolean);
      const odd = rows.filter((x) => x.kind), say = (x) => (x.kind === 'never' ? `${josa(x.name, '은/는')} 최근 ${fmt.int(x.of)}봉에서 한 번도 참이 아니었습니다. 숫자나 방향이 뜻한 것과 다른지 확인해 주세요.` : `${josa(x.name, '은/는')} 최근 ${fmt.int(x.of)}봉의 절반 넘게(${fmt.int(x.hit)}봉) 참이었습니다. 그 상태인 동안 내내 참인 조건인지, 뜻한 대로인지 확인해 주세요.`);
      mount(hitBox, rows.length ? note(`참이었던 봉(최근 ${fmt.int(rows[0].of)}봉 가운데): ${rows.map((x) => `${x.name} ${fmt.int(x.hit)}봉`).join(' · ')}`) : null, odd.map((x) => warn(say(x))));
    };

    function run() {
      drawHits();
      let s, p, r; last = null;
      if (!bars.c.length) {
        mount(el.trades, note('계산 결과가 없습니다.')); mount(el.chartNote, note('받은 봉이 없어 그릴 것이 없습니다.'));
        return warn(`이 기간(${RANGE_LABEL[st.ranges[S.interval]] || st.ranges[S.interval]})에 받은 봉이 0개라 계산할 수 없습니다. ${intraday ? '장이 막 열렸거나(분봉은 첫 봉이 끝나야 생깁니다) 휴장일·장 시간 밖일 수 있습니다. 잠시 뒤 다시 보거나 기간을 늘려 주세요.' : '기간이나 봉 간격을 바꿔 주세요.'}`);
      }
      try {
        if (st.mode === 'formula') for (const [k, name] of [['entry', '진입식'], ['exit', '청산식']]) { if (k === 'exit' && noExit()) continue; try { evalFormula(st[k], bars); } catch (e) { throw new Error(`${name} 오류: ${e.message}`); } }
        s = curStrat(); p = curParams(s);
        if (noReturns(bars, off)) throw new Error(noReturns(bars, off));
        if (unfit(s)) throw new Error(unfit(s));
        if (s.valid && !s.valid(p)) throw new Error('매개변수 조합이 맞지 않습니다. 짧은 기간이 긴 기간보다 작아야 하는 것 같은 조건을 확인해 주세요.');
        r = runStrategy(bars, s, p, { ...holdOpts(s, opts()), ...span() });
        if (!r) throw new Error('봉이 너무 적어 계산할 수 없습니다.');
      } catch (e) { drawChart(); mount(el.trades, note('계산 결과가 없습니다.')); return warn(e.message); }
      last = { s, p, r };
      const till = r.stats.ruined ? r.stats.ruinIdx + 1 : r.t.length;   // 자금이 없어진 뒤의 0 은 넘기지 않는다(수익률을 낼 수 없다)
      ctx.shared.backtest = { symbol: S.symbol, interval: S.interval, name: s.name, rule: ruleText(s, p), t: r.t.slice(0, till), equity: r.equity.slice(0, till), bench: r.bench.slice(0, till), gmtoffset: bars.gmtoffset };
      drawChart(); mount(el.trades, tradeNodes());
      return resultNodes();
    }

    // 기간 끝에 들고 있는 쪽(1 매수, -1 공매도, 0 현금). 변동성 돌파의 position 은 "그 봉에 거래가 있었다"는 뜻이라 마지막 거래가 열려 있는지로 본다
    const posNow = ({ s, r }) => { const t = r.trades[r.trades.length - 1]; return s.custom ? (t && t.open ? t.dir : 0) : r.position[r.position.length - 1]; };
    // 지표가 준비되기 전에 사고팔 수 없던 봉이 있으면 그 사실을 적는다(사서 보유는 그동안에도 들고 있어 견주기가 고르지 않다)
    function readyNote(s, p, firstEntry) {
      const x = deadSpan(s, p, off), dead = x && x.n;
      if (dead == null) return off >= 400 ? null : note(`직접 쓴 식은 지표 준비에 몇 봉이 필요한지 알 수 없습니다. ${firstEntry >= 0 ? `진입 조건이 처음 참이 된 봉은 ${date(firstEntry)}입니다. 그 앞은 조건이 맞지 않았거나 지표가 준비되지 않은 때이고, 사서 보유는 그동안에도 들고 있었습니다.` : '이 기간에는 진입 조건이 참인 봉이 없었습니다.'}`);
      if (!dead) return null;
      if (x.from + dead > endIdx) return warn(`이 전략의 지표는 ${x.from + dead - off + 1}번째 봉부터 값이 나오는데 봉이 ${count()}개뿐이라 한 번도 사고팔 수 없었습니다. 기간을 늘리거나 매개변수의 기간을 줄여 주세요.`);
      return warn(`지표가 준비되기 전인 처음 ${dead}봉(${date(x.from)}${dead > 1 ? ` ~ ${date(x.from + dead - 1)}` : ''})에는 사고팔 수 없어 현금으로 있었습니다. 사서 보유는 그동안에도 들고 있었으니 견줄 때 감안해 주세요. ${wideLost ? '앞쪽 시세를 받지 못해서입니다. 화면을 새로 고치면 다시 받습니다.' : warmRange(S.interval, st.ranges[S.interval]) ? '이보다 앞선 시세가 없거나 모자랍니다.' : '고른 기간이 받을 수 있는 가장 긴 기간이라 앞쪽 봉이 더 없습니다.'}`);
    }

    function resultNodes() {
      const { s, p, r } = last, A = r.stats, B = r.benchStats, ccy = bars.currency, gmt = bars.gmtoffset, c0 = cap(), won = ccyOf(), tn = tailNote(raw);
      const pos = posNow(last), lastTrade = r.trades[r.trades.length - 1] || null, open = lastTrade && lastTrade.open ? lastTrade : null;
      let firstEntry = -1, pending = null, live = null, when = null;
      if (!s.custom) {
        const sg = s.signals(bars, p), short = r.opts.allowShort && sg.short, inAt = (i) => !!(sg.entry[i] || (short && sg.short[i])), see = sideConditions(sg, pos, r.opts.allowShort);
        const lastOn = (on) => { for (let i = closed; i >= off; i--) if (on[i]) return date(i); return '없음'; };
        when = `조건이 마지막으로 참이었던 봉: ${see.map((x) => `${x.label} ${lastOn(x.on)}`).join(' · ')}`;
        for (let i = off; i <= closed && firstEntry < 0; i++) if (inAt(i)) firstEntry = i;
        // 끝난 봉의 조건만 확정된 신호다. 아직 끝나지 않은 봉이 있으면 앞 봉의 신호는 이미 그 봉 시가에 체결됐고, 지금 값으로 본 조건은 따로 적는다
        if (endIdx > closed) live = `아직 끝나지 않은 봉(${date(endIdx)})의 지금 값 기준: ${see.map((x) => `${x.label} 조건 ${x.on[endIdx] ? '참' : '거짓'}`).join(' · ')}. 봉이 끝나야 확정됩니다.${short && pos ? ' 둘 중 하나라도 참으로 끝나면 규칙은 지금 포지션을 닫습니다.' : ''}`;
        else if (!A.ruined) {
          const hit = see.filter((x) => x.acts && x.on[endIdx]).map((x) => x.label).slice(0, pos ? 2 : 1);   // 현금이면 엔진처럼 매수 진입을 먼저 본다
          if (hit.length) pending = `마지막 봉에서 ${hit.join('·')} 조건이 참이 됐습니다. 기간의 마지막 봉이라 체결에는 반영되지 않았습니다.`;
        }
      }
      const risky = !s.custom && ['stopLossPct', 'takeProfitPct', 'trailingPct', 'maxHoldBars'].some((k) => r.opts[k] > 0), again = risky ? quickReentries(r) : 0, atClose = r.opts.execution === 'close';
      const stateTag = A.ruined ? tag('규칙대로였다면 자금 소진', 0) : pos > 0 ? tag('규칙대로였다면 보유 중', 1) : pos < 0 ? tag('규칙대로였다면 공매도 중', -1) : tag('규칙대로였다면 대기(현금)', 0);
      const exec = r.opts.execution === 'nextOpen' ? '신호 다음 봉 시가' : r.opts.execution === 'close' ? '신호 봉 종가' : '장중 목표가(당일 종가 청산)';
      const breaks = s.id === 'timeWindow' && intraday ? heldOverBreak(r.trades, bars.t) : 0;
      const dd = drawdownSeries(r.equity), ddB = drawdownSeries(r.bench);
      return [
        h('div', { class: 'row' }, h('b', null, '지금 상태'), stateTag,
          h('span', null, open ? `진입 ${when2(open.entryIdx, open.entryAt)} · 진입가 ${fmt.price(open.entryPrice, ccy)} · 평가 수익률 ${rpct(open.ret, 1)}` : lastTrade ? `마지막 청산 ${when2(lastTrade.exitIdx, lastTrade.exitAt)} (${lastTrade.reason})` : '이 기간에는 거래가 없었습니다'),
          h('span', { class: 'grow' }), button('지금 상태를 일지에 계획으로 적기', toJournal, 'sm')),
        when ? h('div', { class: 'muted' }, when) : null,
        pending ? note(pending) : null, live ? note(live) : null,
        A.ruined ? warn(`공매도 손실이 넣은 돈을 모두 없애 ${date(r.startIdx + A.ruinIdx)} 봉에서 강제로 닫았습니다. 그 뒤로는 거래하지 않았고, 통계는 그 봉까지만 셌습니다. 실제로는 증권사가 이보다 먼저 닫거나, 넣은 돈보다 더 잃을 수도 있습니다.`) : null,
        readyNote(s, p, firstEntry),
        h('div', { class: 'stats' },
          stat('총수익률', rpct(A.totalReturn, 1), `사서 보유 ${rpct(B.totalReturn, 1)}`), stat('연환산 수익률', rpct(A.cagr, 1), `사서 보유 ${rpct(B.cagr, 1)}`),
          stat('샤프', metricCell('sharpe', A), `사서 보유 ${n2(B.sharpe)}`), stat('소르티노', metricCell('sortino', A), `사서 보유 ${n2(B.sortino)}`),
          stat('최대 낙폭', fmt.pct(A.maxDrawdown, 1), `사서 보유 ${fmt.pct(B.maxDrawdown, 1)}`), stat('연 변동성', fmt.pct(A.vol, 1), `사서 보유 ${fmt.pct(B.vol, 1)}`),
          stat('거래 수', `${A.trades}회`, `평균 보유 ${fmt.num(A.avgBars, 1)}봉`), stat('승률', fmt.pct(A.tradeWinRate, 0), `연속 손실 최대 ${A.maxLossStreak}회`),
          stat('손익비', n2(A.payoff), `평균 이익 ${rpct(A.avgWin, 1)} · 평균 손실 ${rpct(A.avgLoss, 1)}`), stat('기대값(거래당)', rpct(A.expectancy, 2), `최고 ${rpct(A.bestTrade, 1)} · 최저 ${rpct(A.worstTrade, 1)}`),
          stat('노출도', fmt.pct(A.exposure, 0), `포지션을 들고 있던 봉의 비율${A.ruined ? '(자금이 없어진 봉까지)' : ''}`), stat('끝 자금', money(c0 * r.equity[r.equity.length - 1]), `처음 ${money(c0)} · 사서 보유 ${money(c0 * r.bench[r.bench.length - 1])} ${won}`)),
        A.annNotes && A.annNotes.length ? note(`"-"로 적힌 칸: ${A.annNotes.join(' ')}`) : null,
        xyPlot({ height: 230, xType: 'time', off: gmt, yFormat: (v) => rpct(v - 1, 0), title: '자산 곡선: 전략과 사서 보유', hlines: [{ y: 1 }],
          series: [{ name: s.name, x: r.t, y: r.equity, color: '--s1' }, { name: '사서 보유', x: r.t, y: r.bench, color: '--s2' }] }),
        xyPlot({ height: 150, xType: 'time', off: gmt, yFormat: (v) => fmt.pct(v, 0), yMax: 0, title: '낙폭: 직전 최고점에서 얼마나 내려와 있었나',
          series: [{ name: `${s.name} 낙폭`, type: 'area', x: r.t, y: dd, color: '--s1' }, { name: '사서 보유 낙폭', x: r.t, y: ddB, color: '--s2' }] }),
        note(`규칙: ${s.name} — ${ruleText(s, p)}. 가정: 수수료 ${st.fee}%·슬리피지 ${st.slip}%를 살 때와 팔 때마다, 매도 세금 ${tax()}%. 신호는 봉이 끝난 뒤에 확정되고 체결은 ${exec}. 한 봉 안에서 손절과 익절이 모두 닿으면 손절로 계산합니다. 시가가 이미 손절가나 익절가를 넘어 시작하면 그 시가에 나갑니다. 소수점 단위로 살 수 있다고 보고, 공매도 대여 비용은 넣지 않았습니다.`),
        note(`사서 보유는 ${s.custom ? '첫 봉의 시가' : atClose ? '첫 봉의 종가' : '첫 봉의 다음 봉 시가'}에 같은 비용으로 사서 끝까지 든 경우입니다.`),
        // 닫힌 사이의 값 차이는 손절로도 막을 수 없다. 하루 안에 닫는 줄 알고 쓰는 전략이라 몇 번이나 그랬는지 적는다
        breaks ? note(`주말이나 연휴처럼 하루 반 넘게 쉬는 동안 들고 있던 거래가 ${A.trades}건 가운데 ${breaks}건 있습니다.${p.enter < p.exit ? ' 그날 장이 평소보다 일찍 끝나 팔지 못하고 다음에 열린 날 첫 봉에서 판 경우입니다.' : ''} 쉬는 동안 벌어진 값 차이가 수익률에 들어 있습니다.`) : null,
        tn ? note(`분봉 자료에 대해: ${tn.title}`) : null,
        s.id === 'formula' ? volumeNotes(raw, `${st.entry} ${st.exit}`).map((x) => note(x)) : null,   // 전략 모음에는 거래량을 보는 전략이 없다
        risky ? note(`손절·익절·추적 손절·최대 보유로 나온 뒤에도 그 봉 종가에서 진입 조건이 참이면 ${atClose ? '같은 봉 종가' : '다음 봉 시가'}에 다시 들어갑니다. 이번 계산에서는 ${again ? `${again}번 그랬습니다` : '그런 적이 없었습니다'}.`) : null,
        warn('지난 자료에 규칙을 맞춰 본 결과입니다. 같은 규칙이 앞으로도 통한다는 뜻이 아니며, 사거나 팔라는 조언이 아닙니다.'),
      ];
    }

    function toJournal() {
      if (!last || !raw || !raw.c.length) return;
      const d = new Date(), p2 = (x) => String(x).padStart(2, '0'), got = store.get(JOURNAL_KEY, []), list = Array.isArray(got) ? got : [], pos = posNow(last);
      const state = last.r.stats.ruined ? '자금 소진' : pos > 0 ? '보유 중' : pos < 0 ? '공매도 중' : '대기(현금)';
      const e = cleanEntry({ id: uid(), date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, symbol: S.symbol, name: S.name, side: pos < 0 ? 'short' : 'long', entry: tidy(raw.c[raw.c.length - 1]),
        note: `백테스트: ${last.s.name} ${ruleText(last.s, last.p)}. 적을 때 규칙의 상태: ${state}`, tags: ['백테스트'], status: 'plan', source: 'backtest', currency: raw.currency || '' });
      if (!e) { toast('이 종목은 일지에 적을 수 없습니다.'); return; }
      if (store.set(JOURNAL_KEY, [e, ...list])) toast(`일지에 ${pos < 0 ? '공매도 ' : ''}계획으로 적었습니다(일지·점검표 보기에서 볼 수 있습니다)`);
    }

    function drawChart() {
      if (!bars) return;
      if (!chart) chart = new FinChart(chartBox);
      const marks = []; let ov = [];
      if (last) {
        const { s, p, r } = last, ccy = bars.currency, shown = r.trades.slice(-80);
        for (const t of shown) {
          marks.push({ i: t.entryIdx - off, pos: t.dir > 0 ? 'below' : 'above', color: '--s3', title: `${t.dir > 0 ? '진입' : '공매도 진입'} ${fmt.price(t.entryPrice, ccy)}` });
          if (!t.open) marks.push({ i: t.exitIdx - off, pos: t.dir > 0 ? 'above' : 'below', color: '--s2', title: `청산 ${fmt.price(t.exitPrice, ccy)} (${rpct(t.ret, 1)}, ${t.reason})` });
        }
        try { const b = foldSnap(bars); ov = sliceTail(overlaysFor(s, p, b), b.c.length, off); } catch (e) { ov = []; }
        mount(el.chartNote, h('div', { class: 'row' }, chip('--s3', '진입'), chip('--s2', '청산'), h('span', { class: 'muted' }, r.trades.length > shown.length ? `거래 ${r.trades.length}건 중 최근 ${shown.length}건만 표시` : `거래 ${r.trades.length}건 표시`)),
          note(`세모는 체결된 봉에 그립니다(${r.opts.execution === 'nextOpen' ? '신호가 난 봉의 다음 봉' : r.opts.execution === 'close' ? '신호가 난 그 봉' : '목표가에 닿은 봉'}). 차트를 한 번 누른 뒤 마우스 휠로 넓히고(또는 Ctrl·⌘ 와 함께 휠), 끌어서 옮깁니다. 거래 내역의 줄을 누르면 그 봉으로 옮겨 갑니다.`));
      } else mount(el.chartNote, note('계산 결과가 없어 가격만 보여 줍니다.'));
      chart.setConfig({ overlays: ov, markers: marks, currency: bars.currency, label: `${S.name} ${ivText} 백테스트` });
      if (chartBars !== vis) { chartBars = vis; const b = foldSnap(vis); chart.setData(b); chart.fit(Math.min(b.c.length, 260)); }
    }

    function tradeNodes() {
      const { s, r } = last, ccy = bars.currency, rows = r.trades.map((t, k) => ({ ...t, k: k + 1 })).reverse();
      // 분봉의 시각은 봉이 시작한 때다. 종가에 체결된 거래는 그보다 봉 하나만큼 뒤이므로 머리글과 칸에 밝힌다
      const inHead = intraday ? '진입 봉(시작 시각)' : '진입 시각', outHead = intraday ? '청산 봉(시작 시각)' : '청산 시각';
      const file = () => download(`backtest_${S.symbol}_${s.id}_${S.interval}.csv`, `﻿${csv([['번호', '방향', inHead, '진입가', outHead, '청산가', '수익률(%)', '보유 봉 수', '사유', '최대 유리(%)', '최대 불리(%)', '보유 중', '진입 체결', '청산 체결'],
        ...r.trades.map((t, k) => [k + 1, t.dir > 0 ? '매수' : '공매도', date(t.entryIdx), t.entryPrice, date(t.exitIdx), t.exitPrice, (t.ret * 100).toFixed(3), t.bars, t.reason, (t.mfe * 100).toFixed(2), (t.mae * 100).toFixed(2), t.open ? '예' : '', FILL_AT[t.entryAt], t.open ? '' : FILL_AT[t.exitAt]])])}`, 'text/csv;charset=utf-8');
      return [
        h('div', { class: 'row' }, h('span', { class: 'muted' }, `${rows.length}건 · 최근 것이 위`), h('span', { class: 'grow' }), rows.length ? button('CSV 내려받기', file, 'xs') : null),
        table({ maxHeight: 340, rows, empty: '이 기간에는 거래가 없었습니다', onRow: (t) => jump(t.entryIdx), columns: [
          { key: 'k', label: '#', align: 'r' }, { key: 'dir', label: '방향', render: (t) => (t.dir > 0 ? '매수' : '공매도') },
          { key: 'in', label: intraday ? inHead : '진입', render: (t) => when2(t.entryIdx, t.entryAt), value: (t) => t.entryIdx }, { key: 'inPx', label: '진입가', align: 'r', render: (t) => fmt.price(t.entryPrice, ccy) },
          { key: 'out', label: intraday ? outHead : '청산', render: (t) => (t.open ? '보유 중' : when2(t.exitIdx, t.exitAt)), value: (t) => t.exitIdx }, { key: 'outPx', label: '청산가', align: 'r', title: '보유 중이면 마지막 종가', render: (t) => fmt.price(t.exitPrice, ccy) },
          { key: 'ret', label: '수익률', align: 'r', render: (t) => chg(t.ret, 2), value: (t) => t.ret }, { key: 'bars', label: '보유 봉', align: 'r', value: (t) => t.bars }, { key: 'reason', label: '사유' },
          { key: 'mfe', label: '최대 유리', align: 'r', title: '들고 있는 동안 가장 유리했던 폭(MFE). 수수료와 세금을 빼기 전 값', render: (t) => rpct(t.mfe, 1), value: (t) => t.mfe },
          { key: 'mae', label: '최대 불리', align: 'r', title: '들고 있는 동안 가장 불리했던 폭(MAE). 수수료와 세금을 빼기 전 값', render: (t) => rpct(t.mae, 1), value: (t) => t.mae }] }),
        note('수익률은 수수료·슬리피지·세금을 뺀 값입니다. 머리글을 누르면 정렬됩니다.'),
        intraday ? note('시각 옆의 시가·종가·봉 안은 그 봉의 어디에서 체결됐는지입니다. 시각은 봉이 시작한 때라서, 종가에 체결된 것은 그 봉이 끝날 때입니다.') : null,
      ];
    }

    // ---------------------------------------------------------------- ② 매개변수 탐색
    const NO_GRID = '이 규칙에는 바꿔 볼 매개변수가 없습니다. 전략 모음에서 고른 전략에 쓸 수 있습니다.';
    const searchable = () => { const s = curStrat(); return st.mode === 'preset' && Object.keys(s.grid || {}).length ? s : null; };
    function drawGridCtl() {
      mount(el.gridCtl, h('div', { class: 'row', style: { alignItems: 'flex-end' } },
        field('고를 기준', select(METRICS, st.metric, (v) => { st.metric = v; save(); })),
        field('최소 거래 수', numFix(st.minTrades, (v) => { st.minTrades = v; save(); }, { min: 0, max: 200, int: true, step: 1, width: 64, label: '최소 거래 수' })),
        field('앞 구간 비율(%)', numFix(st.split, (v) => { st.split = v; save(); }, { min: 30, max: 90, int: true, step: 5, width: 64, label: '앞 구간 비율' })),
        button('탐색 실행', runGrid, 'primary')));
    }
    function runGrid() {
      single(el.gridOut, async ({ step }) => {
        const s = searchable();
        if (!s || unfit(s)) return note(s ? unfit(s) : NO_GRID);
        // 계산하는 동안 입력 칸을 바꿔도 글과 표가 계산한 값과 어긋나지 않게 시작할 때의 값을 쓴다
        const o = { ...opts(), ...span() }, m = st.metric, { minTrades, split } = st, keys = Object.keys(s.grid), fast = cacheSignals(bars, s);
        const g = await step(gridSearchSteps(bars, fast, s.grid, o, { metric: m, minTrades }), '전체 기간에서 조합 돌리는 중');
        if (!g.rows.length) return note('계산할 수 있는 조합이 없습니다.');
        const ho = await step(optimizeWithHoldoutSteps(bars, fast, s.grid, o, { split: split / 100, metric: m, minTrades }), '앞 구간에서 조합 고르는 중');
        const best = g.rows[0], out = [], dead = Math.max(...g.rows.map((r) => deadBars(s, r.params) || 0));
        const apply = (p) => { st.params[s.id] = { ...p }; save(); drawCtl(); refresh(); toast('이 조합을 ①에 실었습니다'); };
        if (g.fallback || (ho && ho.fallback)) out.push(warn(`이 기간은 고르는 기준(${metricName(m)}) 값을 연환산할 수 없어(분봉 장 하나, 짧은 기간 등) 같은 기간끼리 순서가 같은 '${g.fallback || ho.fallback}' 값으로 줄 세웠습니다. 표의 ${metricName(m)} 칸은 '-'로 남고, 지도와 순위는 이 값을 씁니다. 기간을 늘리면 원래 기준으로 고릅니다.`));
        out.push(note(`전체 기간에서 조합 ${g.tested}개를 돌렸습니다${g.total > g.tested ? `(전체 ${g.total}개 중 고르게 뽑은 일부)` : ''}. 기준은 ${metricName(m)}. 줄이나 칸을 누르면 그 조합이 ①에 실립니다.`),
          dead > 0 ? warn(`앞쪽 봉이 모자라 지표가 준비되기 전에는 사고팔 수 없는 조합이 있습니다(가장 긴 것은 처음 ${dead}봉). 기간이 긴 조합일수록 현금으로 있던 때가 길어 고른 비교가 아닙니다.`) : null,
          table({ maxHeight: 280, rows: g.rows.slice(0, 15).map((r, k) => ({ ...r, k: k + 1 })), onRow: (r) => apply(r.params), columns: [
            { key: 'k', label: '순위', align: 'r' }, { key: 'p', label: '매개변수', render: (r) => paramText(s, r.params) },
            { key: 'm', label: metricName(m), align: 'r', render: (r) => metricCell(m, r.stats) }, ...sideCols(m, (r) => r.stats),
            { key: 'n', label: '거래 수', align: 'r', render: (r) => `${r.stats.trades}${r.stats.trades >= minTrades ? '' : ' (부족)'}` }, { key: 'wr', label: '승률', align: 'r', render: (r) => fmt.pct(r.stats.tradeWinRate, 0) }] }));
        if (keys.length >= 2) {
          const [k1, k2] = keys, rest = keys.slice(2), v1 = s.grid[k1], v2 = s.grid[k2], d = (k) => s.params.find((x) => x.key === k), anyOk = g.rows.some((r) => r.ok);
          const find = (a, b) => g.rows.find((r) => r.params[k1] === a && r.params[k2] === b && rest.every((k) => r.params[k] === best.params[k]));
          // 거래 수가 모자란 조합은 순위에서 빠지므로 지도에서도 비워 둔다(모두 모자라면 참고로 그대로 보여 준다)
          // 손실 거래가 없는 칸(무한대)과 자금이 없어진 칸(-무한대)은 색의 양 끝으로 칠하되 숫자 대신 말로 적는다. 그래서 다른 칸과 겹치지 않는 값을 하나씩 쓴다
          const cell = (a, b) => { const r = find(a, b); return r && (r.ok || !anyOk || r.stats.ruined) ? rankValue(r.stats, m) : NaN; }, z = metricZero(m), far = Math.max(0, ...v1.flatMap((a) => v2.map((b) => cell(a, b))).filter(isNum).map((v) => Math.abs(v - z))) || 1;
          const top = z + far * (1 + 1e-9), low = z - far * (1 + 1e-9), vals = v1.map((a) => v2.map((b) => { const x = cell(a, b); return x === Infinity ? top : x === -Infinity ? low : x; }));
          out.push(heatGrid({ rows: v1.map((a) => `${lab(d(k1))} ${a}`), cols: v2.map((b) => `${lab(d(k2))} ${b}`), values: vals, format: (v) => (v === top ? '손실 없음' : v === low ? '자금 소진' : g.fallback ? fmt.num(v, 3) : metricFmt(m, v)), scale: 'diverging', mid: metricZero(m),
            mark: [v1.indexOf(best.params[k1]), v2.indexOf(best.params[k2])], onCell: (i, j) => { const r = find(v1[i], v2[j]); if (r) apply(r.params); },
            title: `${metricName(m)} 지도: 세로 ${lab(d(k1))}, 가로 ${lab(d(k2))}${rest.length ? ` · ${josa(rest.map((k) => `${lab(d(k))} ${best.params[k]}`).join(', '), '으로/로')} 고정` : ''}. 테두리가 가장 좋았던 칸. ${anyOk ? `빈 칸은 쓸 수 없거나 거래가 ${minTrades}번에 못 미친 조합.` : '거래 수가 충분하고 자금이 남은 조합이 하나도 없어 참고로만 보여 줍니다.'}` }));
        }
        if (ho && ho.best) {
          const a = ho.best.stats, O = ho.outOfSample, b = O ? O.stats : null, bb = O ? O.benchStats : null, cut = ho.cut;
          const z0 = metricZero(m), verdict = { ruined: '뒤 구간에서 자금 소진', bad: '앞 구간에서도 좋지 않았음', kept: '뒤 구간에서도 이어짐', weaker: '뒤 구간에서 약해짐' }[holdoutVerdict(a, b, m)];
          const rows = [{ name: '앞 구간(고를 때 쓴 자료)', span: `${date(off)} ~ ${date(cut)}`, s: a }];
          if (b) rows.push({ name: '뒤 구간(보지 않은 자료)', span: `${date(Math.min(endIdx, cut + 1))} ~ ${date(endIdx)}`, s: b });
          if (bb) rows.push({ name: '뒤 구간 사서 보유', span: '같은 기간', s: bb });
          out.push(h('div', { class: 'row' }, h('b', null, '보지 않은 구간으로 확인'), verdict ? tag(verdict, 0, '앞 구간 값이 경계보다 좋고, 뒤 구간 값도 경계보다 좋으면서 앞 구간의 절반 이상이면 "이어짐"으로 적습니다') : null),
            h('div', { class: 'muted' }, `앞 ${split}% 구간에서 ${metricSubj(m)} 가장 좋았던 조합: ${paramText(s, ho.best.params)}`),
            table({ rows, columns: [{ key: 'name', label: '구간' }, { key: 'span', label: '기간' }, { key: 'm', label: metricName(m), align: 'r', render: (r) => metricCell(m, r.s) }, ...sideCols(m, (r) => r.s),
              { key: 'n', label: '거래 수', align: 'r', render: (r) => (isNum(r.s.trades) ? r.s.trades : '-') }] }),
            rankValue(a, m) === Infinity ? note(`앞 구간에는 손실 거래가 하나도 없었습니다(거래 ${a.trades}번). 그래서 뒤 구간에서 얼마나 약해졌는지는 비율로 견줄 수 없고, 뒤 구간 값이 ${z0}보다 컸는지만 봤습니다.`) : null,
            note(`앞 구간에서 ${metricSubj(m)} ${z0}보다 컸던 조합은 ${ho.inSample.rows.length}개 중 ${fmt.pct(ho.positiveShare, 0)}입니다. 이 비율이 낮은데 1등만 좋다면 우연히 맞았을 가능성이 큽니다.${!b ? ' 뒤 구간이 너무 짧아 계산하지 못했습니다.' : b.trades < Math.max(3, minTrades) ? ` 뒤 구간 거래가 ${b.trades}번뿐이라 이 비교는 참고만 하세요.` : ''}`));
        }
        out.push(warn('여러 조합 가운데 가장 좋은 것을 고르면 지난 자료에 끼워 맞춘 결과가 되기 쉽습니다(과최적화). 전체 기간 1등보다 뒤 구간 성과와 지도에서 이웃 칸이 고르게 좋은지를 함께 보세요.'));
        return out;
      });
    }

    // ---------------------------------------------------------------- ③ 워크포워드
    function drawWfCtl() {
      mount(el.wfCtl, h('div', { class: 'row', style: { alignItems: 'flex-end' } },
        field('학습 구간(봉)', numFix(st.train, (v) => { st.train = v; save(); }, { min: 60, max: 5000, int: true, step: 21, width: 76, label: '학습 구간' })),
        field('시험 구간(봉)', numFix(st.test, (v) => { st.test = v; save(); }, { min: 20, max: 2000, int: true, step: 21, width: 76, label: '시험 구간' })),
        button('워크포워드 실행', runWf, 'primary'), h('span', { class: 'muted' }, `고르는 기준은 ②와 같습니다.`)));
    }
    function runWf() {
      single(el.wfOut, async ({ step }) => {
        const s = searchable();
        if (!s || unfit(s)) return note(s ? unfit(s) : NO_GRID);
        const m = st.metric, { train, test } = st, w = await step(walkForwardSteps(bars, s, s.grid, { ...opts(), ...span() }, { train, test, metric: m, minTrades: 2 }), '구간마다 조합을 고르고 시험하는 중');
        if (!w) return note(`자료가 모자랍니다. 봉이 ${train + 21}개는 있어야 합니다(지금 ${count()}개). 학습 구간을 줄이거나 기간을 늘려 주세요.`);
        const A = w.stats, B = w.benchStats, wins = w.folds.filter((f) => f.testReturn > 0).length;
        return [
          A.ruined ? warn(`${w.folds.length}번째 시험 구간에서 공매도 손실로 자금이 모두 없어져 거기서 멈췄습니다.`) : null,
          h('div', { class: 'stats' }, stat('시험 구간 총수익률', rpct(A.totalReturn, 1), `사서 보유 ${rpct(B.totalReturn, 1)}`), stat('샤프', metricCell('sharpe', A), `사서 보유 ${n2(B.sharpe)}`),
            stat('최대 낙폭', fmt.pct(A.maxDrawdown, 1), `사서 보유 ${fmt.pct(B.maxDrawdown, 1)}`), stat('수익이 난 구간', `${wins} / ${w.folds.length}`, '시험 구간 기준')),
          xyPlot({ height: 200, xType: 'time', off: bars.gmtoffset, yFormat: (v) => rpct(v - 1, 0), title: '워크포워드 자산 곡선(시험 구간만 이어 붙임)', hlines: [{ y: 1 }],
            series: [{ name: `${s.name} (구간마다 다시 고름)`, x: w.t, y: w.equity, color: '--s1' }, { name: '사서 보유', x: w.t, y: w.bench, color: '--s2' }] }),
          table({ maxHeight: 260, rows: w.folds.map((f, k) => ({ ...f, k: k + 1 })), columns: [{ key: 'k', label: '#', align: 'r' },
            { key: 'tr', label: '학습 구간', render: (f) => `${date(f.trainFrom)} ~ ${date(f.trainTo)}` }, { key: 'te', label: '시험 구간', render: (f) => `${date(f.testFrom)} ~ ${date(f.testTo)}` },
            { key: 'p', label: '고른 매개변수', render: (f) => paramText(s, f.params) }, { key: 'tm', label: `학습 ${metricName(m)}`, align: 'r', render: (f) => metricFmt(m, f.trainMetric) },
            { key: 'ret', label: '시험 수익률', align: 'r', render: (f) => chg(f.testReturn, 1) }, { key: 'sh', label: '시험 샤프', align: 'r', render: (f) => metricFmt('sharpe', f.testSharpe) }, { key: 'n', label: '거래 수', align: 'r', render: (f) => f.trades }] }),
          A.annNotes && A.annNotes.length ? note(`"-"로 적힌 칸: ${A.annNotes.join(' ')}`) : null,
          w.folds.some((f) => f.trainFallback) ? note(`학습 구간 ${w.folds.filter((f) => f.trainFallback).length}곳은 고르는 기준(${metricName(m)}) 값을 연환산할 수 없어 같은 구간끼리 순서가 같은 값(샤프·소르티노는 봉 하나 기준, 연환산 수익률은 총수익률, 칼마는 총수익률 ÷ 최대 낙폭)으로 골랐습니다. '학습' 칸의 값도 그 값입니다.`) : null,
          note('구간마다 그때까지의 자료로만 매개변수를 고르고 그 다음 구간에 적용했습니다. 한 번에 전체를 보고 고른 결과보다 실제에 가까운 가정이지만, 구간 길이와 고르는 기준에 따라 결과가 달라집니다.'),
          note(`구간이 바뀔 때: 시험 구간마다 현금으로 새로 시작합니다. 앞 구간 끝에 들고 있던 포지션은 그 구간 마지막 종가에 판 것으로 보고 매도 비용(수수료·슬리피지·세금)을 뺍니다(시험 수익률에 들어 있음${w.folds.some((f) => f.boundaryCost > 0) ? `, 이번 계산에서 ${w.folds.filter((f) => f.boundaryCost > 0).length}번` : ''}). 마지막 구간의 포지션만 다른 결과처럼 종가로 평가합니다. 다음 구간은 새 신호가 나야 다시 들어가므로, 교차처럼 한 봉에서만 참인 신호는 구간이 바뀐 뒤 한동안 들어가지 못할 수 있습니다. 사서 보유는 첫 시험 구간에서 전략이 가장 빨리 살 수 있는 봉에 같은 비용으로 사서 끝까지 든 경우입니다.`),
        ];
      });
    }

    // ---------------------------------------------------------------- ④ 전략 순위표
    const SH = (x) => (x ? rankValue(x, 'sharpe') : NaN);   // 샤프를 연환산할 수 없는 기간이면 봉 하나 기준 샤프로 대신 비교
    const shCell = (x) => metricCell('sharpe', x);
    const kept = (r) => keptVerdict(r, MIN_LAST);
    function drawLbCtl() {
      mount(el.lbCtl, h('div', { class: 'row' }, button('전체 전략 돌리기', runLb, 'primary'),
        checkbox('뒤 30% 구간에서도 이어진 것만 보기', st.onlyKept, (v) => { st.onlyKept = v; save(); if (lbRows) mount(el.lbOut, lbNodes()); }),
        h('span', { class: 'muted' }, '전략마다 기본 매개변수, 지금의 비용·체결 설정을 씁니다.')));
    }
    // 표의 값은 기본 매개변수로 낸 것이다. ①에 고쳐 둔 매개변수가 남아 있으면 누른 줄과 다른 값이 나오므로 기본값으로 되돌려 싣는다
    function useDefault(id) { const had = st.params[id], s = strategyById(id); if (had && paramText(s, curParams(s)) !== paramText(s, s.defaults)) toast(`${s.name}: ①에 고쳐 둔 매개변수(${paramText(s, curParams(s))})를 기본값으로 되돌려 실었습니다`); delete st.params[id]; st.mode = 'preset'; st.strat = id; save(); }
    // 앞 결과는 시작할 때 버린다. 남겨 두면 도는 중이나 멈춘 뒤에 '이어진 것만 보기'를 누를 때 옛 표가 새 결과처럼 나온다
    function runLb() {
      single(el.lbOut, async ({ step }) => {
        lbRows = null;
        const rows = await step(leaderboardSteps(bars, usable, { ...opts(), ...span() }, { split: 0.7 }), '전략을 하나씩 돌리는 중');
        return () => { lbRows = rows; return lbNodes(); };
      });
    }
    function lbNodes() {
      const ok = lbRows.filter((r) => !r.error), errs = lbRows.filter((r) => r.error), rows = ok.filter((r) => !st.onlyKept || kept(r) === 'kept'), bh = ok.find((r) => r.id === 'buyHold');
      const better = bh ? ok.filter((r) => r.id !== 'buyHold' && SH(r.full) > SH(bh.bench)).length : NaN, tell = (v) => ok.filter((r) => r.id !== 'buyHold' && kept(r) === v).length, few = tell('few'), unsure = tell('unsure');
      const dead = ok.map((r) => [r.name, deadBars(strategyById(r.id), {})]).filter(([, k]) => k > 0).sort((a, b) => b[1] - a[1]);
      const mark = (r) => ({ few: () => tag('표본 부족', 0, `뒤 30% 구간 거래가 ${r.last.trades}번뿐입니다`), unsure: () => tag('판단하지 않음', 0, '앞이나 뒤 구간에 거래가 없거나 봉이 모자라 샤프를 견줄 수 없습니다'), kept: () => h('span', { class: 'mark-pass', title: '이어짐' }, '✔'), no: () => h('span', { class: 'mark-fail', title: '이어지지 않음' }, '✘') })[kept(r)]();
      return [
        lbRows.fallback ? warn(`이 기간은 샤프를 연환산할 수 없어(분봉 장 하나, 짧은 기간 등) '${lbRows.fallback}' 값으로 줄 세우고 견줬습니다. 샤프 칸은 '-'로 남습니다. 기간을 늘리면 원래 샤프로 견줍니다.`) : null,
        h('div', { class: 'muted' }, `전략 ${ok.length - (bh ? 1 : 0)}가지 가운데 전체 기간 샤프가 사서 보유보다 높은 것 ${isNum(better) ? better : '-'}가지 · 뒤 30% 구간에서도 이어진 것 ${tell('kept')}가지${few || unsure ? `(${[few && `뒤 구간 거래가 ${MIN_LAST}번에 못 미쳐 판단을 미룬 것 ${few}가지`, unsure && `거래나 봉이 모자라 판단하지 않은 것 ${unsure}가지`].filter(Boolean).join(', ')}는 뺌)` : ''}. 줄을 누르면 그 전략이 기본 매개변수로 ①에 실립니다.`),
        table({ maxHeight: 420, rows, sort: { key: 'sh', dir: -1 }, empty: '조건에 맞는 전략이 없습니다', rowClass: (r) => (r.id === st.strat && st.mode === 'preset' ? 'sel' : ''),
          onRow: (r) => { useDefault(r.id); drawCtl(); stale('gw'); refresh(); mount(el.lbOut, lbNodes()); el.ctl.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
          columns: [{ key: 'name', label: '전략' },
            { key: 'sh', label: '전체 샤프', align: 'r', render: (r) => shCell(r.full), value: (r) => SH(r.full) }, { key: 'ret', label: '전체 수익률', align: 'r', render: (r) => rpct(r.full.totalReturn, 1), value: (r) => r.full.totalReturn },
            { key: 'mdd', label: '최대 낙폭', align: 'r', render: (r) => fmt.pct(r.full.maxDrawdown, 1), value: (r) => r.full.maxDrawdown }, { key: 'n', label: '거래 수', align: 'r', render: (r) => r.full.trades || '거래 없음', value: (r) => r.full.trades },
            { key: 'sh1', label: '앞 70% 샤프', align: 'r', render: (r) => shCell(r.first), value: (r) => SH(r.first) },
            { key: 'sh2', label: '뒤 30% 샤프', align: 'r', render: (r) => shCell(r.last), value: (r) => SH(r.last) },
            { key: 'ret2', label: '뒤 30% 수익률', align: 'r', render: (r) => rpct(r.last && r.last.totalReturn, 1), value: (r) => (r.last ? r.last.totalReturn : NaN) },
            { key: 'n2', label: '뒤 30% 거래 수', align: 'r', render: (r) => (r.last ? r.last.trades : '-'), value: (r) => (r.last ? r.last.trades : NaN) },
            { key: 'kept', label: '뒤에서도 이어짐', align: 'c', title: `앞 구간 샤프가 0보다 크고, 뒤 구간 샤프가 0보다 크며 앞 구간의 절반 이상. 뒤 구간 거래가 ${MIN_LAST}번에 못 미치면 '표본 부족', 거래가 없거나 봉이 모자라면 '판단하지 않음'`, render: mark, value: (r) => ({ kept: 3, few: 2, no: 1, unsure: 0 })[kept(r)] }] }),
        unusable.length ? note(`${ivText}에서는 쓰지 않는 전략: ${unusable.map((s) => `${s.name}(${s.where}에서만)`).join(', ')}.`) : null,
        dead.length ? warn(`앞쪽 봉이 모자라 지표가 준비되기 전에는 사고팔 수 없던 전략이 있습니다: ${dead.slice(0, 4).map(([name, k]) => `${name} 처음 ${Math.min(k, count())}봉`).join(', ')}${dead.length > 4 ? ` 등 ${dead.length}가지` : ''}. 사서 보유는 그동안에도 들고 있었으니 견줄 때 감안해 주세요.`) : null,
        errs.length ? note(`계산하지 못한 전략: ${errs.map((r) => `${r.name}(${r.error})`).join(', ')}`) : null,
        note(`샤프는 위험(변동성) 한 단위당 수익입니다. "뒤에서도 이어짐"은 앞 70% 구간 샤프가 0보다 크고, 뒤 30% 구간 샤프가 0보다 크면서 앞 구간의 절반 이상인 경우입니다. 뒤 구간 거래가 ${MIN_LAST}번에 못 미치면 우연일 수 있어 "표본 부족"으로 적습니다. 앞이나 뒤 구간에 거래가 없거나 봉이 모자라 샤프를 낼 수 없으면 "판단하지 않음"으로 적습니다. 사서 보유는 손절·익절 설정을 쓰지 않은 값입니다. 여기서는 매개변수를 고르지 않았지만, 여러 전략 중 위쪽만 골라 보는 것도 끼워 맞추기가 될 수 있습니다.`),
      ];
    }

    // ---------------------------------------------------------------- ⑥ 여러 종목으로 시험
    // 지수와 환율은 그대로 사고팔 수 있는 종목이 아니라서, 선물은 달이 바뀔 때마다 값이 이어지지 않아서 처음에는 빼 둔다(직접 고르면 넣는다). 고른 것만 기억한다.
    const ODD = ['INDEX', 'FX', 'FUT'], watch = ctx.watch.list(), usual = new Set(watch.filter((w) => !ODD.includes(marketOf(w.symbol))).slice(0, MAX_SYMBOLS).map((w) => w.symbol));
    const ticked = () => watch.filter((w) => (st.multi[w.symbol] == null ? usual.has(w.symbol) : st.multi[w.symbol])).slice(0, MAX_SYMBOLS);
    const multiKey = () => JSON.stringify([{ ...opts(), taxBps: 0 }, st.taxes, st.adjusted]);   // 세금은 종목의 시장을 따르므로 지금 보는 종목의 것은 넣지 않는다
    function drawMCtl() {
      const on = new Set(ticked().map((w) => w.symbol)), open = !!(el.mCtl.querySelector('details') || {}).open, countEl = h('span', null, `종목 고르기 (${on.size}개 고름)`);
      const pickOnly = (multi) => { st.multi = multi; save(); drawMCtl(); };
      const box = (w) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: on.has(w.symbol), onchange: (e) => {
        if (e.target.checked && on.size >= MAX_SYMBOLS) { e.target.checked = false; toast(`한 번에 ${MAX_SYMBOLS}개까지 고를 수 있습니다`); return; }
        if (e.target.checked) on.add(w.symbol); else on.delete(w.symbol);
        st.multi = { ...st.multi, [w.symbol]: e.target.checked }; save(); countEl.textContent = `종목 고르기 (${on.size}개 고름)`; } }), `${w.name || w.symbol}${ODD.includes(marketOf(w.symbol)) ? ` · ${marketName(w.symbol)}` : ''}`);
      mount(el.mCtl, note(`관심 종목의 일봉 ${RANGE_LABEL[MULTI_RANGE]}에 전략 ${STRATEGIES.length - 1}가지를 기본 매개변수로 모두 돌립니다. 한 종목에서만 좋은 전략인지, 여러 종목에서 두루 나은지 봅니다.`),
        watch.length ? h('details', { open }, h('summary', null, countEl), h('div', { class: 'row bt-pick' }, watch.map(box)), h('div', { class: 'row' }, button('처음 선택으로', () => pickOnly({}), 'xs'), button('모두 빼기', () => pickOnly(Object.fromEntries(watch.map((w) => [w.symbol, false]))), 'xs'))) : warn('관심 종목이 비어 있습니다. 브리핑·스캐너 보기에서 종목을 넣어 주세요.'),
        h('div', { class: 'row' }, button('여러 종목으로 시험', runMulti, 'primary'), h('span', { class: 'muted' }, '수수료·슬리피지·체결·위험 관리는 ①의 설정을 모든 종목에 똑같이 쓰고, 매도 세금은 시장마다 적어 둔 값을 씁니다.')));
    }
    // 설정이 그대로면 앞서 낸 결과를 보여 주고, 바뀌었으면 지운다
    function drawMulti() {
      if (jobs.has(el.mOut) && jobs.get(el.mOut).key === multiKey()) return;
      cancel(el.mOut);
      if (multiKept && multiKept.key === multiKey()) { if (multiShown !== multiKept) mount(el.mOut, multiNodes(multiShown = multiKept)); return; }
      multiShown = null; mount(el.mOut, note(multiKept ? '①의 설정이나 수정주가 선택이 앞서 계산할 때와 달라 그 결과를 감췄습니다. 설정을 되돌리면 다시 보이고, 버튼을 누르면 지금 설정으로 계산합니다.' : '버튼을 누르면 종목마다 시세를 받아 차례로 계산합니다. 처음에는 시세를 받느라 종목 수만큼 오래 걸립니다.'));
    }
    function runMulti() {
      const list = ticked(), key = multiKey(), o = opts(), adjusted = st.adjusted, taxes = Object.fromEntries(list.map((w) => [marketOf(w.symbol), taxOf(st, marketOf(w.symbol))]));
      if (!list.length) { cancel(el.mOut); mount(el.mOut, note('시험할 종목을 하나 이상 골라 주세요.')); return; }
      multiShown = null;
      heavy(el.mOut, async ({ show, j }) => {
        j.key = key; show(`시세 받는 중 0 / ${list.length}`, 0);
        const got = await j.wait(loadItems(list, ctx.bars, { adjusted, check: j.check, onStep: (d) => show(`시세 받는 중 ${d} / ${list.length}`, (d / list.length) * 0.5) }));
        const items = got.filter((x) => !x.error).map((x) => ({ ...x, opts: { taxBps: taxOf(st, marketOf(x.symbol), x.kind) * 100 } })), bad = got.map((x, i) => ({ ...list[i], error: x.error })).filter((x) => x.error); let part = null, r, cut = false;
        if (!items.length) throw new Error(`시세를 하나도 받지 못했습니다. ${bad[0].error}`);
        try { r = await runSteps(crossSteps(items, STRATEGIES, o), { stopped: () => j.off, onStep: (x) => { part = x; show(`계산 중 ${Math.min(x.total, x.symbols.length + 1)} / ${x.total} 종목`, 0.5 + (x.done / x.total) * 0.5); } }); }
        catch (e) { if (!e.stopped || !j.user || !part || !part.symbols.length) throw e; r = summarizeCross(part.symbols, STRATEGIES, part.cut); cut = true; }
        multiKept = { key, r, bad, lost: new Set(items.filter((x) => x.lost).map((x) => x.symbol)), asked: list.length, cut, view: 'full', opts: o, taxes, noTax: items.filter((x) => taxFree(marketOf(x.symbol), x.kind) && taxes[marketOf(x.symbol)] > 0).length, adjusted, at: Date.now() / 1000 };
        return multiNodes(multiShown = multiKept);
      });
    }
    function loadCell(symbol, id) {
      useDefault(id); st.ranges['1d'] = MULTI_RANGE; save(); goTop = true;
      if (S.interval !== '1d') ctx.setInterval('1d');
      ctx.setSymbol(symbol, S.symbol === symbol ? null : (watch.find((w) => w.symbol === symbol) || {}).name);
    }
    function multiNodes(K) {
      const { r, bad, opts: o } = K, plain = STRATEGIES.filter((s) => s.id !== 'buyHold'), hold = r.rows.find((x) => x.hold), day = (x) => fmt.date(x * 86400), used = r.symbols.filter((s) => s.use), out = r.symbols.filter((s) => !s.use), backName = r.cut ? `뒤 구간(${day(r.cut.day + 1)}부터)` : '뒤 구간', cold = used.filter((s) => s.dead), few = r.rows.reduce((k, x) => k + x.few, 0), ruined = r.rows.reduce((k, x) => k + x.ruined, 0);
      const sh = (v) => metricFmt('sharpe', v), short = (n) => n.split('(')[0].trim(), name = (s) => `${s.name}${s.use ? '' : ' (빼고 셈)'}`;
      // 지도: 세로 종목, 가로 전략. 자금이 없어진 칸은 색의 끝으로 칠하고 말로 적는다
      const map = h('div', { class: 'bt-cross' }), drawMap = () => {
        const part = K.view === 'last' ? 'last' : 'full', raw = r.symbols.map((s) => STRATEGIES.map((g) => { const x = s.rows[g.id]; return x && x[part] ? SH(x[part]) : NaN; })), far = Math.max(1, ...raw.flat().filter(isNum).map(Math.abs)), low = -far * (1 + 1e-9);
        mount(map, heatGrid({ rows: r.symbols.map(name), cols: STRATEGIES.map((g) => short(g.name)), values: raw.map((a) => a.map((v) => (v === -Infinity ? low : v))), format: (v) => (v === low ? '자금 소진' : n2(v)), onCell: (i, k) => loadCell(r.symbols[i].symbol, STRATEGIES[k].id),
          title: `종목마다의 샤프 — ${part === 'last' ? backName : '전체 기간'}` }));
      };
      drawMap();
      const pickS = select(r.symbols.map((s) => [s.symbol, s.name]), r.symbols.some((s) => s.symbol === S.symbol) ? S.symbol : r.symbols[0].symbol, () => {}, { 'aria-label': '①에 실을 종목' }), pickG = select(STRATEGIES.map((g) => [g.id, g.name]), r.rows.length && !r.rows[0].hold ? r.rows[0].id : plain[0].id, () => {}, { 'aria-label': '①에 실을 전략' });
      return [
        K.cut ? warn(`도중에 멈춰 ${K.asked}개 가운데 먼저 끝난 ${r.symbols.length}개 종목으로만 모았습니다.`) : null,
        bad.length ? warn(`시세를 받지 못해 뺀 종목: ${bad.map((x) => `${x.name || x.symbol}(${x.error})`).join(', ')}`) : null,
        out.length ? warn(`기간이 짧아 모을 때 뺀 종목: ${out.map((s) => `${s.name}(${s.why})`).join(', ')}. 앞 구간 ${MIN_FRONT}봉, 뒤 구간 ${MIN_BACK}봉은 있어야 셉니다. 값은 아래 지도에 남겨 두었습니다.`) : null,
        cold.length ? warn(`앞쪽 시세가 모자라 지표가 준비될 때까지 사고팔 수 없는 전략이 있는 종목: ${cold.map((s) => `${s.name}(길게는 처음 ${s.dead}봉${K.lost.has(s.symbol) ? ', 앞쪽 시세를 받지 못함' : ''})`).join(', ')}. 사서 보유는 그동안에도 들고 있었으니 감안해 주세요.${cold.some((s) => K.lost.has(s.symbol)) ? ' 버튼을 다시 누르면 받지 못한 시세를 다시 받습니다.' : ''}`) : null,
        used.length ? [
          h('div', { class: 'muted' }, `종목 ${used.length}개 × 전략 ${plain.length}가지. 모든 종목을 같은 날(${r.cut ? day(r.cut.day) : '-'})까지 앞 구간, 그 뒤를 뒤 구간으로 나눴습니다(가장 먼저 시작한 종목의 70% 자리). 늦게 상장한 종목은 자기 기간에서 뒤 구간이 차지하는 몫이 더 큽니다. 사서 보유의 샤프 중앙값은 ${hold ? sh(hold.sharpe) : '-'}입니다(${fmt.ago(K.at)} 계산).`),
          table({ maxHeight: 460, rows: r.rows, sort: { key: 'sh', dir: -1 }, rowClass: (x) => (x.hold ? 'sel' : ''), columns: [{ key: 'name', label: '전략' },
            { key: 'sh', label: '샤프 중앙값', align: 'r', title: '종목마다 낸 전체 기간 샤프를 크기순으로 놓았을 때 한가운데 값', render: (x) => sh(x.sharpe), value: (x) => x.sharpe },
            { key: 'sh2', label: '뒤 구간 샤프 중앙값', align: 'r', render: (x) => sh(x.sharpeLast), value: (x) => x.sharpeLast },
            { key: 'beat', label: '사서 보유를 이긴 종목', align: 'r', title: '전체 기간 샤프가 그 종목을 사서 보유한 것보다 높은 종목 수 / 센 종목 수', render: (x) => (x.hold ? '-' : `${x.beat} / ${x.n}`), value: (x) => (x.hold ? NaN : x.beat / x.n) },
            { key: 'beat2', label: '그중 뒤 구간에서도', align: 'r', title: `뒤 구간에서도 사서 보유를 이긴 종목 수. 뒤 구간 거래가 ${MIN_LAST}번에 못 미친 종목은 세지 않습니다`, render: (x) => (x.hold ? '-' : x.beatLast), value: (x) => (x.hold ? NaN : x.beatLast) },
            { key: 'n', label: '거래 수', align: 'r', render: (x) => fmt.int(x.trades), value: (x) => x.trades }, { key: 'wr', label: '승률', align: 'r', render: (x) => fmt.pct(x.winRate, 0), value: (x) => x.winRate },
            { key: 'ex', label: '기대값(거래당)', align: 'r', render: (x) => rpct(x.expectancy, 2), value: (x) => x.expectancy }] }),
        ] : warn('기간이 넉넉한 종목이 하나도 없어 모은 값을 내지 않았습니다. 종목마다의 값은 아래 지도에서 볼 수 있습니다.'),
        few ? note(`뒤 구간에서도 이겼지만 거래가 ${MIN_LAST}번에 못 미쳐 세지 않은 경우가 ${few}번 있습니다.`) : null,
        ruined ? note(`공매도 손실로 자금이 모두 없어진 경우가 ${ruined}번 있습니다. 중앙값에서는 가장 나쁜 값으로 쳤습니다.`) : null,
        warn(`종목과 전략의 조합 ${fmt.int(r.tried)}개를 한꺼번에 봤습니다. 이렇게 많이 보면 우연히 좋게 나온 조합이 반드시 섞입니다. 그 가운데 가장 좋은 칸 하나는 얼마쯤 운이니, 여러 종목에서 고르게 나은 전략인지를 보세요. 사거나 팔라는 조언이 아닙니다.`),
        h('div', { class: 'row' }, h('b', null, '종목 × 전략'), segmented([['full', '전체 기간'], ['last', backName]], K.view, (v) => { K.view = v; drawMap(); }, '지도에 보일 구간')), map,
        note('맨 오른쪽 사서 보유와 견줘 보세요. 빈 칸은 거래가 없었거나 봉이 모자란 곳입니다. 칸을 누르거나 아래에서 고르면 그 종목과 전략이 기본 매개변수로 ①에 실립니다.'),
        h('div', { class: 'row', style: { alignItems: 'flex-end' } }, field('종목', pickS), field('전략', pickG), button('①에 싣기', () => loadCell(pickS.value, pickG.value), 'sm')),
        h('details', null, h('summary', null, '종목마다 쓴 기간'), table({ maxHeight: 320, rows: r.symbols, columns: [{ key: 'name', label: '종목' }, { key: 'span', label: '기간', render: (s) => `${fmt.date(s.from + s.gmtoffset)} ~ ${fmt.date(s.to + s.gmtoffset)}` }, { key: 'n', label: '봉 수', align: 'r', render: (s) => fmt.int(s.n), value: (s) => s.n },
          { key: 'f', label: '앞 / 뒤', align: 'r', render: (s) => `${fmt.int(s.front)} / ${fmt.int(s.back)}` }, { key: 'd', label: '지표 준비', render: (s) => (s.dead ? `처음 ${Math.min(s.dead, s.n)}봉은 못 사고파는 전략이 있음` : '넉넉함') }, { key: 'w', label: '모을 때', render: (s) => (s.use ? '넣음' : `뺌(${s.why})`) }] })),
        note(`관심 종목은 지금까지 살아남아 눈에 띈 종목들이라 지난 성과가 실제보다 좋게 보입니다. 특히 사서 보유에 유리합니다. 같은 시장의 종목은 함께 움직이므로 "열 종목에서 이겼다"가 열 번 따로 확인했다는 뜻은 아닙니다.`),
        note(`가정: 수수료 ${o.feeBps / 100}%·슬리피지 ${o.slipBps / 100}%를 모든 종목에 똑같이 썼습니다. 매도 세금은 시장마다 적어 둔 값입니다(${Object.entries(K.taxes).map(([m, v]) => `${MARKET_NAME[m] || m} ${v}%`).join(', ')}${K.noTax ? ` · 국내 상장 ETF ${K.noTax}개는 증권거래세가 없어 0%` : ''}). 시장의 세금은 그 시장의 종목을 보고 있을 때 ①에서 바꿉니다. ${K.adjusted ? '배당을 반영한 수정주가' : '원래 가격'}로, 종목마다 자기 통화로 셌습니다(환율 변화는 넣지 않음). 거래 수·승률·기대값은 모든 종목의 거래를 한데 모은 값이고, 아직 들고 있는 거래도 들어 있습니다.`),
      ];
    }

    // ---------------------------------------------------------------- ⑤ 모의 운용에 넘길 지금 설정
    const paperConf = () => {
      if (st.mode === 'formula' && bars) for (const [k, name] of [['entry', '진입식'], ['exit', '청산식']]) { if (k === 'exit' && noExit()) continue; try { evalFormula(st[k], bars); } catch (e) { throw new Error(`${name} 오류: ${e.message}`); } }
      const s = curStrat(), p = curParams(s);
      if (noReturns(bars, off)) throw new Error(noReturns(bars, off));
      if (unfit(s)) throw new Error(`이 전략은 ${s.where}에서만 씁니다`);
      if (s.valid && !s.valid(p)) throw new Error('매개변수 조합이 맞지 않습니다');
      return { cfg: { mode: st.mode, strat: st.strat, params: st.mode === 'formula' ? {} : p, entry: st.entry, exit: st.exit, opts: holdOpts(s, opts()) }, label: `${s.name} — ${ruleText(s, p)}` };
    };
    const paper = paperCard(ctx, paperConf);

    // ---------------------------------------------------------------- 화면
    const flexCard = (flex, title, ...body) => { const c = card(title, ...body); c.style.flex = flex; return c; };
    const gap = { marginTop: '12px' }, pair = { display: 'flex', flexWrap: 'wrap', gap: '12px' };
    // 화면의 글과 선택 칸이 어긋나지 않게 선택 칸의 값(RANGES)에서 만든다
    const longest = INTERVALS.filter(([iv]) => isIntraday(iv)).map(([iv, name]) => `${name}${/봉$/.test(name) ? '' : '봉'} ${RANGE_LABEL[RANGES[iv][RANGES[iv].length - 1]]}`).join(', ');
    root.append(...[
      h('div', { class: 'view-h' }, h('h2', null, '백테스트'), h('span', { class: 'sub' }, `${S.name} (${S.symbol}) · 지난 자료에 규칙을 적용해 본 결과입니다. 앞으로의 수익을 뜻하지 않습니다.`)),
      h('div', { class: 'toolbar' },
        field('기간', select(ranges.map((r) => [r, RANGE_LABEL[r] || r]), st.ranges[S.interval], (v) => { st.ranges[S.interval] = v; save(); dataP = null; refresh(); }, { 'aria-label': '백테스트 기간' })),
        checkbox('수정주가 쓰기(배당 반영)', st.adjusted, (v) => { st.adjusted = v; save(); if (raw && loaded === token) prep(); stale('all'); refresh(); }), info),
      intraday ? note(`분봉은 받을 수 있는 기간이 짧아 표본이 적고 결과가 쉽게 흔들립니다. 이 화면에서 고를 수 있는 가장 긴 기간은 ${longest}입니다. 연 변동성·샤프는 장이 열린 시간의 봉 수로 1년을 셉니다(예: 미국 주식 1분봉 하루 390봉 × 252일, 가상자산 1분봉 1,440봉 × 365일). 80일보다 짧은 기간은 연환산 수익률을 내지 않습니다.`) : null,
      h('div', { style: intraday ? { ...pair, ...gap } : pair }, flexCard('1 1 320px', '① 전략과 가정', el.ctl), flexCard('3 1 520px', '결과', el.res)),
      h('div', { class: 'grid g2', style: gap }, card('가격 위 진입·청산', chartBox, el.chartNote), card('거래 내역', el.trades)),
      h('div', { class: 'grid g2', style: gap }, card('② 매개변수 탐색과 보지 않은 구간 확인', el.gridCtl, el.gridOut), card('③ 워크포워드', el.wfCtl, el.wfOut)),
      h('div', { class: 'grid', style: gap }, card('④ 전략 순위표', el.lbCtl, el.lbOut)),
      h('div', { class: 'grid', style: gap }, card('⑤ 전략 모의 운용(지금부터 앞으로)', paper.node)),
      h('div', { class: 'grid', style: gap }, card('⑥ 여러 종목으로 시험', el.mCtl, el.mOut))].filter(Boolean));
    mount(el.trades, loading()); mount(el.chartNote, loading());
    drawCtl(); drawGridCtl(); drawWfCtl(); drawLbCtl(); drawMCtl(); refresh();
    if (goTop) { goTop = false; el.ctl.scrollIntoView({ block: 'center' }); }

    return () => { alive = false; for (const k of [...jobs.keys()]) cancel(k); if (chart) chart.destroy(); paper.destroy(); };
  },
};
