// 차트 보기: 캔들·지표·패턴·신호·지지저항·그리기 도구·참고 가격선·일지의 계획 선·다른 종목과 견주기·되감기·표로 보기
import { h, mount, fmt, store, segmented, checkbox, button, card, note, warn, table, tag, toast, isNum, chg, debounce, josa, errorBox } from '../ui/dom.js';
import { FinChart } from '../ui/chart.js';
import { INDICATORS, INDICATOR_GROUPS, indicatorById, defaultParams, fitParam, fitParams, periodKeys } from './chartdefs.js';
import { candlePatterns, chartPatterns, detectEvents, supportResistance, WEEKS52 } from '../lib/patterns.js';
import { pivotPoints, periodPivots } from '../lib/indicators.js';
import { riskLevels, realGaps } from '../lib/analysis.js';
import { adjustBars } from '../lib/backtest.js';
import { readJournal, planLines } from '../lib/journal.js';
import { isIntraday, tailNote, openVolumeNote, openPriceNote, marketOf, majorUnit, benchmarkFor, normalizeSymbol, isKrCode, searchSymbols, plainName, INTERVALS, RANGE_LABEL, INDEXES } from '../data/api.js';
import { foldSnap } from '../lib/paper.js';
import { warmRange, splitPre, joinBars, sliceTail, shiftSignals, mergeQuote, coarseStep, barKind, midGap, indexOfTime, periodLastDay, headBars, asOfAlign, sameHours, compareBase, changeFrom, strengthFrom, yearLevels, emptyVolume } from '../lib/warmup.js';

const TYPES = [['candle', '캔들'], ['heikin', '하이킨아시'], ['ohlc', '봉'], ['line', '선'], ['area', '면']];
const TOOLS = [['hline', '수평선'], ['trend', '추세선'], ['fib', '피보나치'], ['measure', '자']];
const MARKS = [['candles', '캔들 모양'], ['patterns', '차트 모양'], ['events', '신호'], ['sr', '지지·저항'], ['pivot', '피벗'], ['risk', 'ATR 참고선'], ['plan', '내 계획']];
const MAX_PEERS = 3, PEER_COLORS = ['--s2', '--s3', '--s5'], BIG = 3000;   // BIG: 되감기에서 한 걸음의 계산을 나눠 하기 시작하는 봉 수
const SPEEDS = [['1000', '느리게'], ['500', '보통'], ['200', '빠르게']];

// 일지에 적어 둔 계획·보유 항목을 차트에 그릴 선, 띠, 날짜 표시, 알리는 글로 바꾼다.
//  currency·money 차트 값의 단위와 통화, upto 이 날짜(YYYY-MM-DD)까지 적은 것만(되감기), splits 주식 분할 목록과 off 그 시각에 더할 시차(초)
//  선은 보이는 값에 가까울 때만 축에 들어간다(scale: 'near'). 멀어서 축 밖에 남은 선은 차트가 onNotes 로 알려 주고 값을 글로 적는다.
export function planMarks(entries, { currency = '', money = '', upto = null, splits = [], off = 0, most = 3 }) {
  const open = entries.filter((e) => !upto || e.date <= upto), same = open.filter((e) => !e.currency || e.currency === currency || !money || majorUnit(e.currency).ccy === money || currency === 'pt' || currency === '%');
  const shown = same.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, most), lines = [], zones = [], days = [], says = [], dayOf = (x) => new Date((x.t + off) * 1000).toISOString().slice(0, 10);
  shown.forEach((e, k) => {
    const name = `${e.status === 'open' ? '보유 중' : '계획'} ${+e.date.slice(5, 7)}/${+e.date.slice(8)} ${e.side === 'short' ? '공매도' : '매수'}`;
    for (const [v, what, color] of [[e.entry, '진입', '--s1'], [e.stop, '손절', '--s2'], [e.target, '목표', '--s3']]) {
      if (v > 0) lines.push({ price: v, color, label: `${name} · ${what}`, scale: 'near', rank: 3 });
    }
    // 잃을 수 있는 폭과 얻으려는 폭은 가장 최근 항목 하나만 칠한다
    if (!k) for (const [v, color] of [[e.stop, '--s2'], [e.target, '--s3']]) if (v > 0) zones.push({ from: e.entry, to: v, color, date: e.date });
    days.push({ date: e.date, below: e.side !== 'short', text: e.status === 'open' ? '진입' : '계획', title: `${e.status === 'open' ? '진입한 날' : '계획을 적은 날'}(${name})` });
  });
  if (same.length > shown.length) says.push(`닫지 않은 항목 ${same.length}개 가운데 최근 ${shown.length}개만 그렸습니다.`);
  if (open.length > same.length) says.push(`통화가 이 차트와 다른 항목 ${open.length - same.length}개는 그리지 않았습니다.`);
  const cut = shown.length ? splits.filter((x) => dayOf(x) > shown[shown.length - 1].date) : [];
  for (const x of cut) says.push(`${dayOf(x)}에 주식 분할(${x.ratio || `${x.num}:${x.den}`})이 있었습니다. 차트의 값은 분할을 반영했으므로 그 전에 적은 계획의 값은 맞지 않을 수 있습니다.`);
  return { lines, zones, days, says };
}
// 마지막 봉에 그을 피벗. 분봉에서 바로 앞 봉 하나로 내면 1~5분의 폭으로 낸 선이 현재가 둘레에 몰린다. 앞 거래일의 고가·저가·종가로 낸다(하루만 보는 차트에서는 앞선 봉 calc 에 그날이 들어 있다).
export function pivotLevels(bars, calc) {
  const n = bars.c.length; if (!isIntraday(bars.interval)) return n > 1 ? pivotPoints(bars.h[n - 2], bars.l[n - 2], bars.c[n - 2]) : {};
  return Object.fromEntries(Object.entries(periodPivots(calc.h, calc.l, calc.c, periodKeys(calc))).map(([k, a]) => [k, a[a.length - 1]]));
}
// 찾아보지 않아도 종목 기호라고 알 수 있는 글자인가(^GSPC, KRW=X, 005930.KS, BTC-USD, BRK-B). 'COCA-COLA' 같은 이름은 아니다
export const isExactSymbol = (s) => /^(\^[A-Z0-9.]{1,12}|[A-Z0-9]{1,10}=[XF]|[A-Z0-9-]{1,10}\.[A-Z]{1,4}|[A-Z0-9]{1,10}-(USD|KRW|USDT|EUR|GBP|JPY|[AB]))$/.test(s);

export default {
  id: 'chart', title: '차트', uses: ['symbol', 'interval'],
  async render(root, ctx) {
    const st = store.get('chart', { type: 'candle', log: false, profile: false, adjust: false, marks: { candles: false, patterns: true, events: true, sr: true, pivot: false, risk: false, plan: true }, active: [{ id: 'sma', p: { p1: 20, p2: 60, p3: 120, p4: 0 } }, { id: 'rsi', p: { n: 14 } }, { id: 'macd', p: { f: 12, s: 26, g: 9 } }] });
    const save = () => store.set('chart', st);
    const box = h('div', { class: 'chart-box' }), side = h('div', { class: 'col' }), tableBox = h('div'), indBox = h('div', { class: 'col' }), status = h('span', { class: 'sub' }), again = h('span'), hints = h('div', { class: 'fc-notes' }), pickBox = h('span');
    // raw: 받은 그대로, full: 수정주가를 반영한 전체, bars: 화면에 쓰는 봉(되감기 중에는 full 의 앞부분만)
    let chart = null, bars = null, full = null, raw = null, signals = [], toolSeg = null, alive = true, job = 0, tries = 0;
    // 예열: 고른 기간보다 앞선 봉(pre)을 더 받아 지표와 신호·모양 찾기에만 쓴다(lib/warmup.js). 화면의 봉·매물대·지지저항은 고른 기간 그대로다.
    let pre = null, preKey = '', preBusy = '', preTries = 0, preState = '', found = null, longSplits = [];
    // 주봉의 기간 피벗이 쓸 해마다의 고가·저가·종가. 월봉에서 낸다(주봉은 해를 걸친다). yearState: ''(아직) | 'ok' | 'failed'
    let years = null, yearKey = '', yearState = '', yearTries = 0;
    // f: 봉마다의 조정 비율(수정주가 ÷ 원래 종가). 수정주가를 켜고 끈 뒤에도 그린 선을 같은 자리에 두는 데 쓴다
    const adjusted = (got) => { const b = foldSnap(got), x = b.adj ? { ...b, f: b.c.map((c, i) => (c ? b.adj[i] / c : 1)) } : b; return st.adjust && b.adj ? { ...x, ...adjustBars(x) } : x; };
    // 받지 못했으면 preKey 를 남기지 않는다. 그래야 다음 확인 때 다시 받는다(다섯 번까지, '다시 받기'를 누르면 처음부터).
    const keyOf = () => (full ? `${ctx.state.symbol}|${ctx.state.interval}|${ctx.state.range}|${st.adjust ? 1 : 0}|${full.t[0]}` : ''), PRE_TRIES = 5;
    const syncPre = async () => {
      const S = ctx.state, wr = warmRange(S.interval, S.range), key = keyOf(); if (!key || key === preKey || key === preBusy || preTries >= PRE_TRIES) return false;
      let long = null, failed = false;
      if (wr) { preBusy = key; try { long = await ctx.bars(S.interval, wr); } catch (e) { failed = true; } if (preBusy === key) preBusy = ''; }
      if (!alive || keyOf() !== key) return false;
      const was = preState; if (failed) { preTries++; if (pre) return false; preState = 'failed'; return was !== preState; }   // 이미 받아 둔 앞선 봉이 있으면 그대로 쓴다
      const got = long ? splitPre(adjusted(long), full) : null; if (long) longSplits = long.splits || [];
      const changed = (got ? got.t.length : 0) !== (pre ? pre.t.length : 0) || (!!got && !!pre && got.t[0] !== pre.t[0]);
      pre = got; preKey = key; preTries = 0; preState = !wr ? 'none' : got ? 'ok' : 'short'; chart.setPast(pre); return changed || was !== preState;
    };
    const warmUp = () => syncPre().then((changed) => { if (changed && alive && bars) { apply(); setStatus(); } });
    const syncYears = async () => {
      const key = keyOf(); if (!key || key === yearKey || ctx.state.interval !== '1wk' || yearTries >= PRE_TRIES || !st.active.some((x) => x.id === 'pivots')) return;
      yearKey = key; let got = null; try { got = yearLevels(adjusted(await ctx.bars('1mo', 'max'))); } catch (e) { /* 다음 확인 때 다시 */ }
      if (!alive || keyOf() !== key) return; years = got; yearState = got ? 'ok' : 'failed'; if (!got) { yearKey = ''; yearTries++; }
      if (found) found.built = new Map(); if (bars) apply();
    };
    const drawKey = `draw:${ctx.state.symbol}`;   // 종목이 바뀌면 이 보기가 새로 그려진다
    const labelOf = (list, v) => (list.find((x) => x[0] === v) || ['', v])[1], dayOf = (t, b) => new Date((t + (b.gmtoffset || 0)) * 1000).toISOString().slice(0, 10);
    const last = (a) => a[a.length - 1], pause = () => new Promise((ok) => { setTimeout(ok, 0); });

    // 신호·모양은 앞선 봉까지 넣어 찾고 화면의 봉 번호로 옮긴다. 화면의 봉만으로 찾으면 1년 차트에서 52주 신고가가 거의 빠지고, 앞 값을 물려받는 선(MACD 등)과 어긋난 자리에 신호가 찍힌다.
    const joined = () => { const b = joinBars(pre, bars); return years ? { ...b, years } : b; };
    const findSignals = (calc, off) => {
      if (found && found.bars === bars && found.pre === pre) return found;
      const cut = (list) => shiftSignals(list, off);
      found = { bars, pre, built: new Map(), cp: cut(candlePatterns(calc.o, calc.h, calc.l, calc.c)), cps: cut(chartPatterns(calc.h, calc.l, calc.c)), ev: cut(realGaps(detectEvents(calc.o, calc.h, calc.l, calc.c, calc.v, calc.t), replay ? { ...calc, gapBeforeLast: false } : calc)) };
      return found;
    };

    const apply = () => {
      if (!bars) return;
      const overlays = [], panes = [], says = []; let future = 0;
      const calc = joined(), off = calc.c.length - bars.c.length;
      const { cp, cps, ev } = findSignals(calc, off);
      for (const a of st.active) {
        const def = indicatorById(a.id); if (!def) continue;
        try {
          const params = fitParams(def, a.p);   // 저장된 값이 범위 밖이어도 맞춰서 쓴다
          // 보이는 기간에 기준점을 두는 지표(warm: false)는 예열하지 않는다
          const ahead = typeof def.future === 'function' ? def.future(params) : def.future || 0;
          const key = `${def.id}|${JSON.stringify(params)}`; let out = found.built.get(key);   // 표시 단추를 누를 때마다 지표를 모두 다시 계산하지 않는다
          if (!out) { out = off > 0 && def.warm !== false ? sliceTail(def.build(calc, params), calc.c.length, off, Math.max(400, ahead)) : def.build(off > 0 ? bars : calc, params); found.built.set(key, out); }
          if (def.where === 'main') overlays.push(...out); else panes.push({ id: def.id, ...out }); future = Math.max(future, ahead);
          if (def.warnText) says.push(note(h('b', null, `${def.name}: `), def.warnText));
        } catch (e) { console.error(def.id, e); }
      }
      const uses = (id) => st.active.some((x) => x.id === id);
      if (uses('pivots') && yearState === 'failed' && ctx.state.interval === '1wk') says.push(note(h('b', null, '기간 피벗: '), '앞 해의 값을 월봉에서 받지 못해 주봉을 모아 계산했습니다. 해가 바뀌는 주가 두 해에 걸쳐 있어 실제 앞 해의 고가·저가·종가와 조금 다를 수 있습니다.'));
      // 거래량을 쓰는 것이 켜져 있을 때만 거래량 자료의 흠을 알린다
      const volumeOn = st.profile || uses('vwma') || st.active.some((x) => (indicatorById(x.id) || {}).group === '거래량');
      if (volumeOn && marketOf(ctx.state.symbol) === 'CRYPTO' && isIntraday(bars.interval) && emptyVolume(bars.v) > 0.2) says.push(note('가상자산의 분봉·시간봉 거래량은 출처 값이 자주 비거나 일봉 합계와 달라 참고만 할 값입니다.'));
      const firstNote = openPriceNote(bars); if (firstNote) says.push(note(firstNote));
      const openNote = volumeOn ? openVolumeNote(bars) : null; if (openNote) says.push(note(openNote));
      panes.unshift(...peerPanes(says));
      const markers = [], lines = [], n = bars.c.length, zones = [];
      if (st.marks.plan !== false) {   // 예전에 저장된 설정에는 plan 이 없다. 그때는 켠 것으로 본다
        const pm = planMarks(planLines(readJournal(), ctx.state.symbol), { currency: bars.currency, money: bars.money, upto: replay ? periodLastDay(last(bars.t) + (bars.gmtoffset || 0), barKind(bars)) : null, splits: longSplits.length ? longSplits : full.splits || [], off: full.gmtoffset || 0 });
        if (pm.lines.length) {
          const T = bars.t.map((t) => t + (bars.gmtoffset || 0)), kind = barKind(bars), gap = midGap(bars.t), at = (d) => indexOfTime(T, Date.parse(`${d}T00:00:00Z`) / 1000, kind, gap);
          lines.push(...pm.lines); for (const z of pm.zones) zones.push({ ...z, i0: Math.max(0, at(z.date).i) });
          for (const d of pm.days) { const q = at(d.date); if (!q.est) markers.push({ i: q.i, pos: d.below ? 'below' : 'above', shape: 'dot', color: '--s1', text: d.text, title: d.title, of: 'plan' }); }
          if (st.adjust && raw.adj) pm.says.unshift(`수정주가를 켰지만 선은 적어 둔 원래 가격 그대로입니다. ${replay ? '되감은 봉들은 그 뒤의 배당만큼 낮게 그려져 선과의 거리가 조금 다르게 보일 수 있습니다.' : '지금 값과의 거리는 맞습니다. 지난 봉은 배당만큼 낮게 그려져 진입한 날의 봉과 진입선이 어긋나 보일 수 있습니다.'}`);
        }
        if (pm.says.length) says.push(note(h('b', null, '내 계획: '), pm.says.join(' ')));
      }
      signals = [];
      for (const p of cp) { signals.push({ ...p, kind: '캔들 모양' }); if (st.marks.candles && p.dir !== 0) markers.push({ i: p.i, pos: p.dir > 0 ? 'below' : 'above', shape: 'dot', color: p.dir > 0 ? '--up' : '--down', title: `캔들: ${p.name}`, of: 'candles' }); }
      for (const p of cps) { signals.push({ ...p, kind: '차트 모양' }); if (st.marks.patterns) markers.push({ i: p.i, pos: p.dir > 0 ? 'below' : 'above', color: p.dir > 0 ? '--up' : '--down', text: p.name, title: `모양: ${p.name}`, of: 'patterns' }); }
      for (const e of ev) { signals.push({ ...e, kind: '신호' }); if (st.marks.events && e.dir !== 0) markers.push({ i: e.i, pos: e.dir > 0 ? 'below' : 'above', color: e.dir > 0 ? '--s3' : '--s2', title: e.name, of: 'events' }); }
      signals.sort((a, b) => b.i - a.i);
      if (st.marks.sr) for (const s of supportResistance(bars.h, bars.l, bars.c)) lines.push({ price: s.price, color: s.kind === '저항' ? '--s5' : '--s3', label: `${s.kind} · 고점·저점 ${s.touches}번`, rank: 1 });
      if (st.marks.pivot && n > 1) {
        const intra = isIntraday(bars.interval), pv = pivotLevels(bars, calc);
        for (const [k, v] of Object.entries(pv)) if (isNum(v)) lines.push({ price: v, color: '--s7', label: `피벗 ${k} (앞 ${intra ? '거래일' : '봉'} 기준)` });
        if (!isNum(pv.P) && preState) says.push(note('앞 거래일의 봉이 없어 피벗을 그리지 못했습니다. 기간을 늘려 보세요.'));
      }
      if (st.marks.risk) { const r = riskLevels(bars); lines.push({ price: r.stop, color: '--s2', label: `손절 참고선: 종가 − ${r.stopAtr} × ATR`, scale: true, rank: 2 }, { price: r.target, color: '--s3', label: `목표 참고선: 종가 + ${r.targetAtr} × ATR`, scale: true, rank: 2 }); }
      chart.setConfig({ type: st.type, log: st.log, profile: st.profile, overlays, panes, markers, priceLines: lines, zones, future, replay: !!replay, currency: bars.currency, adjusted: !!(st.adjust && raw.adj) });
      // 아주 싼 코인: 받은 값부터 거칠게 반올림돼 있어 소수점을 늘려 적어도 정확해지지 않는다
      const rough = marketOf(ctx.state.symbol) === 'CRYPTO' ? coarseStep(bars.c) : null;
      if (rough) says.unshift(warn(`시세 제공처가 이 종목의 값을 ${fmt.num(rough.step, Math.round(-Math.log10(rough.step)))} 단위로 반올림해 줍니다. 지금 값의 ${fmt.pct(rough.share, 0)}나 되는 크기라 봉마다의 등락과 지표, 신호를 그대로 믿기 어렵습니다.${isIntraday(bars.interval) ? '' : ' 분봉은 더 자세한 값으로 오는 경우가 많습니다.'}`));
      else if (bars.rounded) says.unshift(warn('시세 제공처가 지난 종가를 소수 여섯째 자리(0.000001)까지만 보냅니다. 이 종목은 값이 아주 작아 봉마다의 등락과 지표, 신호를 그대로 믿기 어렵습니다.'));
      // 52주 신호를 가리려면 첫 봉보다 1년 앞부터 봉이 있어야 한다
      if (preState === 'failed') says.push(note('앞선 봉을 받지 못했습니다. 52주·200봉 신호와 긴 이동평균이 일부 빠질 수 있습니다. ', button('다시 받기', () => { preTries = 0; warmUp(); }, 'xs')));
      else if (preState && !isIntraday(bars.interval) && last(calc.t) - calc.t[0] < WEEKS52) says.push(note('받은 봉이 1년어치가 안 되어 52주 신고가·신저가 신호는 나오지 않습니다.'));
      if (replay && st.adjust && raw.adj) says.push(note('수정주가는 되감은 때보다 뒤에 나온 배당까지 반영한 값입니다. 그때 화면에 보이던 값과 조금 다릅니다.'));
      mount(hints, says);
      box.style.minHeight = `${Math.min(1000, 270 + 64 * panes.length)}px`;   // 창이 여럿이면 차트를 키운다. 안 그러면 좁은 화면에서 창마다 47px 밖에 안 남는다
      drawSide(); drawTable();
    };

    const drawSide = () => {
      const off = bars.gmtoffset, intra = isIntraday(bars.interval), rows = signals.slice(0, 40);
      mount(side, table({ maxHeight: 300, empty: '이 기간에는 잡힌 신호가 없습니다', onRow: (r) => chart.center(r.i),
        columns: [{ key: 't', label: '시각', render: (r) => fmt.bar(bars.t[r.i], off, intra) }, { key: 'kind', label: '종류' }, { key: 'name', label: '이름', render: (r) => tag(r.name, r.dir) }, { key: 'px', label: '종가', align: 'r', render: (r) => fmt.price(bars.c[r.i], bars.currency) },
          { key: 'after', label: '그 뒤 등락', align: 'r', title: '신호 봉 종가에서 마지막 봉 종가까지', render: (r) => chg(bars.c[bars.c.length - 1] / bars.c[r.i] - 1, 1) }], rows }),
      note('표의 줄을 누르면 그 봉으로 이동합니다. 캔들·차트 모양은 정해진 규칙으로 찾은 것이며, 차트 모양은 모양이 확정된 뒤 목선이나 추세선, 쉬던 폭 밖에서 마감한 첫 봉에 표시합니다. 규칙의 결과일 뿐 사거나 팔라는 뜻은 아닙니다.'));
    };
    // 접고 펴는 칸은 한 번만 만든다(그릴 때마다 새로 만들면 '펼쳐짐' 알림이 다시 와서 끝없이 되풀이된다). 화면을 옮기거나 확대하면 따라 바뀐다.
    const tableBody = h('div'), tableDet = h('details', { ontoggle: () => drawTable() }, h('summary', null, '표로 보기(화면에 보이는 봉, 최근 300개까지)'), tableBody);
    tableBox.append(tableDet);
    const drawTable = () => {
      if (!tableDet.open) return;
      if (!bars || !chart.n) { mount(tableBody, note('보여 줄 봉이 없습니다.')); return; }
      const [i0, i1] = chart.visibleRange(), off = bars.gmtoffset, intra = isIntraday(bars.interval), rows = [], px = fmt.priceDigits(bars.c[i1], bars.currency);
      for (let i = i1; i >= Math.max(i0, i1 - 299); i--) rows.push(i);
      const ser = [...chart.cfg.overlays.map((s) => [s, true]), ...chart.cfg.panes.flatMap((p) => p.series.map((s) => [s, false]))].filter(([s]) => s.label && s.data), was = tableBody.firstChild ? tableBody.firstChild.scrollTop : 0;
      mount(tableBody, table({ maxHeight: 320, rows, columns: [{ key: 't', label: '시각', render: (i) => fmt.bar(bars.t[i], off, intra) }, ...[['o', '시가'], ['h', '고가'], ['l', '저가'], ['c', '종가']].map(([k, l]) => ({ key: k, label: l, align: 'r', render: (i) => fmt.num(bars[k][i], px) })),
        { key: 'v', label: '거래량', align: 'r', render: (i) => fmt.compact(bars.v[i]) }, ...ser.map(([s, main], k) => ({ key: `s${k}`, label: s.label, align: 'r', render: (i) => chart.seriesText(s, i, main, true) }))] }));
      if (was) tableBody.firstChild.scrollTop = was;
    };
    // 축 밖에 있어 안 보이는 계획 선은 값을 적어 준다. 범례가 접힌 좁은 화면에서는 감춘 표시 같은 알림도 여기에 적는다.
    const chartNotes = h('div', { class: 'fc-notes' }), drawNotes = ({ outside, hints: more, folded }) => mount(chartNotes, outside.length ? note(h('b', null, '보이는 값의 범위 밖에 있는 선: '), `${outside.join(', ')}. 축을 거기까지 늘리면 캔들이 납작해져 값만 적습니다.`) : null, folded && more.length ? note(`${more.join('. ')}.`) : null);
    const viewMoved = debounce(() => { if (alive) drawTable(); }, 200);

    // 넣고 뺄 때 목록은 그대로 두고 단추의 눌림만 바꾼다(다시 만들면 펴 둔 목록이 접히고 자판 초점이 사라진다)
    const pills = h('div', { class: 'pill-list' }), indBtns = new Map(), indSum = h('summary', null, `지표 넣기 (${INDICATORS.length}가지)`);
    const toggleIndicator = (d) => { if (st.active.some((x) => x.id === d.id)) st.active = st.active.filter((x) => x.id !== d.id); else st.active.push({ id: d.id, p: defaultParams(d) }); save(); drawIndicators(); apply(); syncYears(); };
    mount(indBox, pills, h('details', null, indSum, INDICATOR_GROUPS.map((g) => h('div', { class: 'row', style: { marginBottom: '6px' } }, h('span', { class: 'muted', style: { width: '70px' } }, g),
      INDICATORS.filter((d) => d.group === g).map((d) => { const b = h('button', { class: 'btn xs', type: 'button', title: d.warnText || null, onclick: () => toggleIndicator(d) }, d.name); indBtns.set(d.id, b); return b; })))));
    const drawIndicators = () => {
      for (const [id, b] of indBtns) { const on = st.active.some((a) => a.id === id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      mount(pills, st.active.map((a) => { const def = indicatorById(a.id); if (!def) return null; return h('span', { class: 'tag' }, def.name, def.params.map((p) => h('input', { class: 'inp num', type: 'number', title: p.label, 'aria-label': `${def.name} ${p.label}`, value: a.p[p.key] ?? p.def, min: p.min, max: p.max, step: p.step, style: { width: '58px', minHeight: '22px', padding: '0 4px' },
          onchange: (e) => { const v = fitParam(p, e.target.value); e.target.value = v; if (a.p[p.key] !== v) { a.p[p.key] = v; save(); apply(); } } })), h('button', { class: 'btn xs ghost', type: 'button', title: '빼기', 'aria-label': `${def.name} 빼기`, onclick: () => { const k = st.active.indexOf(a); st.active = st.active.filter((x) => x !== a); save(); drawIndicators(); apply(); const rest = pills.querySelectorAll('button'); (rest[Math.min(k, rest.length - 1)] || indSum).focus(); } }, '×')); }));
    };

    // ---------------------------------------------------------------- 견주기: 이 종목마다 셋까지 골라 둔다(chart 열쇠의 compare)
    const sym = ctx.state.symbol, peerTags = h('span', { class: 'pill-list' }), peerBtns = h('span', { class: 'row' });
    let peers = [], peerJob = 0; const peerAge = () => (isIntraday(ctx.state.interval) ? 25000 : 300000);   // 이보다 오래된 견주기 봉은 다시 받는다
    const peerList = () => { const a = st.compare && st.compare[sym]; return (Array.isArray(a) ? a : []).filter((x) => x && typeof x.symbol === 'string' && x.symbol !== sym).slice(0, MAX_PEERS); };
    const setPeers = (list) => {
      const all = { ...(st.compare || {}) }; delete all[sym]; if (list.length) all[sym] = list; for (const k of Object.keys(all).slice(0, -40)) delete all[k];
      st.compare = all; save(); loadPeers();
    };
    const addPeer = (symbol, name = '') => {
      const list = peerList(); if (symbol === sym) toast('지금 보는 종목입니다. 다른 종목을 골라 주세요.'); else if (list.some((x) => x.symbol === symbol)) toast(`${josa(name || symbol, '은/는')} 이미 견주고 있습니다`);
      else if (list.length >= MAX_PEERS) toast(`${MAX_PEERS}개까지 견줄 수 있습니다. 하나를 빼고 더해 주세요.`); else { setPeers([...list, { symbol, name }]); return true; }
      return false;
    };
    const alignPeers = () => { for (const p of peers) p.line = p.bars && full ? asOfAlign(full, p.bars) : null; };
    // 하나를 넣고 뺄 때 나머지까지 다시 받지 않는다. 받을 것도 시작을 조금씩 띄워, 저장해 둔 값이 한꺼번에 와도 화면이 오래 멈추지 않게 한다.
    const loadPeers = async () => {
      const my = ++peerJob, S = ctx.state, list = peerList(); if (!list.length && !peers.length) { drawPeers(); return; }
      const before = peers, now = Date.now(); let asked = 0; drawPeers(true);
      const got = await Promise.all(list.map(async (x) => {
        const old = before.find((p) => p.symbol === x.symbol && p.raw); if (old && now - old.at < peerAge()) return old.adj === st.adjust ? old : { ...old, adj: st.adjust, bars: adjusted(old.raw) };
        const wait = 30 * asked++;
        try {
          if (wait) await new Promise((ok) => { setTimeout(ok, wait); });
          const got = await ctx.bars(S.interval, S.range, x.symbol), b = adjusted(got); if (!b.t.length) throw new Error('이 기간에는 받은 봉이 없습니다');
          if (isIntraday(S.interval) && raw && !sameHours({ tz: raw.tz, market: marketOf(sym) }, { tz: b.tz, market: marketOf(x.symbol) })) throw new Error('여는 시간이 다른 시장이라 분봉으로는 견주지 않습니다. 일봉에서는 볼 수 있습니다.');
          return { ...x, name: x.name || plainName(b.name) || x.symbol, raw: got, adj: st.adjust, at: now, bars: b };
        } catch (e) { return old ? { ...old, at: now, adj: st.adjust, bars: adjusted(old.raw) } : { ...x, name: x.name || x.symbol, at: now, err: e.message }; }
      }));
      if (!alive || my !== peerJob) return; peers = got; alignPeers(); drawPeers(); if (full) apply();
    };
    // 보이는 첫 봉을 0%(상대 강도는 100)로 놓는 창 둘. 화면을 옮기면 차트가 onRange 로 알려 주고, 기준이 바뀐 때만 다시 셈한다.
    const peerPanes = (says) => {
      const on = peers.filter((p) => p.line); if (!on.length || !bars) return [];
      const intra = isIntraday(bars.interval), lists = [bars.c, ...on.map((p) => p.line.slice(0, bars.c.length))], me = ctx.state.name, short = (p) => (p.name.length > 12 ? p.symbol : p.name), pct = (v) => fmt.spct(v / 100, 1);
      const ser = lists.map((_, k) => ({ type: 'line', data: [], color: k ? PEER_COLORS[k - 1] : '--s1', label: k ? short(on[k - 1]) : me, width: 1.5, fmt: pct })), rs = on.map((p, k) => ({ type: 'line', data: [], color: PEER_COLORS[k], label: `${short(p)} 대비`, width: 1.5, digits: 1 }));
      const a = { id: 'peer', title: '', height: 1.3, restEdge: true, wrap: true, lines: [{ value: 0, dash: false }], series: ser }, b = { id: 'strength', title: '', height: 1.2, restEdge: true, wrap: true, lines: [{ value: 100, dash: false }], series: rs }, names = [me, ...on.map(short)], day = (i) => fmt.bar(bars.t[i], bars.gmtoffset, intra), where = h('b'); let base = null, told = '';
      a.onRange = (i0) => {
        const { base: k, late } = compareBase(lists, i0), text = k < 0 ? '지금 보이는 구간에는 값이 겹치는 봉이 없습니다.' : late.length ? `기준은 ${day(k)} 종가입니다. ${late.map((j) => names[j]).join(', ')}의 자료가 그때부터 있어, 화면의 첫 봉(${day(i0)}) 대신 모두 그 봉부터 쟀습니다.` : `기준은 화면에 보이는 첫 봉(${day(k)})의 종가입니다.`;
        if (text !== told) { told = text; where.textContent = text; }   // 좁은 화면에서는 창 이름이 빠지므로 기준 날짜를 차트 아래에도 적는다
        if (k === base) return; base = k;
        ser.forEach((s, j) => { s.data = k < 0 ? [] : changeFrom(lists[j], k); }); rs.forEach((s, j) => { s.data = k < 0 ? [] : strengthFrom(lists[0], lists[j + 1], k); });
        const from = k < 0 ? '겹치는 봉이 없음' : `${day(k)} = `; a.title = k < 0 ? `견주기: ${from}` : `견주기 ${from}0%`; b.title = k < 0 ? `상대 강도: ${from}` : `상대 강도 ${from}100`;
      };
      says.push(note(h('b', null, '견주기: '), where, ' 화면을 옮기거나 확대하면 기준 봉도 바뀝니다. 상대 강도는 이 종목의 값을 견주는 종목의 값으로 나눈 것입니다. 오르면 이 종목이 더 많이 오른 것입니다.',
        on.some((p) => p.bars.money && raw.money && p.bars.money !== raw.money) ? ` 통화가 다른 종목이 있습니다(${[...new Set([raw.money, ...on.map((p) => p.bars.money)])].join(', ')}). 각자의 통화로 잰 등락이며 환율 변동은 넣지 않았습니다.` : '',
        !intra && on.some((p) => p.bars.tz !== raw.tz) ? ' 장을 마치는 시각이 다른 시장은 같은 날짜끼리 맞췄습니다. 같은 소식이 하루 늦게 나타날 수 있습니다.' : ''));
      return [a, b];
    };
    const drawPeers = (busyNow = false) => {
      const list = peerList(), bm = benchmarkFor(sym), state = (x) => peers.find((p) => p.symbol === x.symbol) || {};
      mount(peerBtns, bm.symbol !== sym && !list.some((x) => x.symbol === bm.symbol) ? button(`+ ${bm.name}`, () => addPeer(bm.symbol, bm.name), 'sm') : null);
      mount(peerTags, list.map((x, k) => { const p = state(x), name = p.name || x.name || x.symbol; return h('span', { class: 'tag', title: x.symbol }, h('i', { class: 'sw', style: { background: `var(${PEER_COLORS[k]})` } }), name, p.err ? h('span', { class: 'muted' }, `: ${p.err}`) : busyNow && !p.line ? h('span', { class: 'muted' }, ' 받는 중…') : null,
        h('button', { class: 'btn xs ghost', type: 'button', title: '빼기', 'aria-label': `견주기에서 ${name} 빼기`, onclick: () => { setPeers(peerList().filter((q) => q.symbol !== x.symbol)); peerIn.focus(); } }, '×')); }));
    };
    const peerBusy = h('span', { class: 'muted', role: 'status' }), addBtn = button('더하기', () => submitPeer(), 'sm');
    const peerIds = `peers-${sym.replace(/[^A-Z0-9]/g, '')}`, peerIn = h('input', { class: 'inp', type: 'text', placeholder: '종목 이름이나 기호', 'aria-label': '견줄 종목의 이름이나 기호', list: peerIds, style: { width: '150px' }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) submitPeer(); } });
    // 아는 기호로 적으면 바로 더하고, 이름으로 적으면 찾아 준 것 가운데 첫째를 쓴다. 찾기는 몇 초 걸릴 때가 있어 기다리는 중이라고 알린다.
    const submitPeer = async () => {
      const text = peerIn.value.trim(), s = normalizeSymbol(text), busyAt = (on) => { peerIn.disabled = addBtn.disabled = on; peerBusy.textContent = on ? '찾는 중…' : ''; }; if (!text || peerIn.disabled) return;
      let hit = isExactSymbol(s) || ctx.nameOf(s) !== s || [...ctx.watch.list(), ...INDEXES].some((x) => x.symbol === s) ? { symbol: s } : null, failed = '';
      if (!hit) {
        busyAt(true);
        try { const items = (await searchSymbols(text)).items || []; hit = items.find((x) => x.symbol === s) || items[0]; } catch (e) { failed = e.message; }
        if (!alive) return; busyAt(false);
      }
      if (!hit && failed && /^[A-Z]{1,5}$/.test(s)) hit = { symbol: s };
      if (!hit) toast(failed ? `찾지 못했습니다: ${failed}` : `${josa(text, '을/를')} 찾지 못했습니다${isKrCode(text) ? '. 005930.KS처럼 시장까지 적어 보세요' : ''}`); else if (addPeer(hit.symbol, ctx.nameOf(hit.symbol) !== hit.symbol ? ctx.nameOf(hit.symbol) : plainName(hit.name))) peerIn.value = '';
      peerIn.focus();
    };
    const peerBox = h('div', { class: 'row fc-peers' }, h('span', { class: 'muted' }, '견주기'), peerIn, h('datalist', { id: peerIds }, [...ctx.watch.list(), ...INDEXES].filter((x, k, a) => x.symbol !== sym && a.findIndex((y) => y.symbol === x.symbol) === k).map((x) => h('option', { value: x.symbol }, x.name))), addBtn, peerBusy, peerBtns, peerTags);

    // ---------------------------------------------------------------- 되감기: 고른 봉까지만 남기고 한 봉씩 앞으로 간다
    // 뒤의 봉은 캔들뿐 아니라 지표·신호·모양·지지저항·견주기·계획 선에서도 빠진다(모두 bars 만 보고 셈한다). 끝낼 때까지 새 봉을 받지 않는다.
    let replay = null, picking = false, playing = false, playTimer = 0, showJob = 0, speed = 500, slideTo = null; const LEAST = 10;   // slideTo: 막대로 옮겼지만 아직 그리지 않은 자리
    const showAt = async (k) => {
      const my = ++showJob, first = !replay; k = Math.max(Math.min(LEAST, full.c.length), Math.min(full.c.length, Math.round(k))); replay = { k }; bars = headBars(full, k);
      if (first) chart.setConfig({ overlays: [], panes: [], markers: [], priceLines: [], zones: [], future: 0, replay: true });   // 뒤의 봉까지 넣어 낸 선이 잠깐이라도 남지 않게
      chart.setData(bars, { keepView: true }); if (first) chart.putLast(0.8); setStatus();
      if (k + (pre ? pre.t.length : 0) > BIG) { await pause(); if (!alive || my !== showJob) return; const calc = joined(); findSignals(calc, calc.c.length - bars.c.length); await pause(); if (!alive || my !== showJob) return; }
      apply();
    };
    const play = (on) => { clearTimeout(playTimer); playing = on && !!replay; syncReplay(); if (playing) playStep(); };
    const playStep = async () => {
      if (!alive || !playing || !replay) return; if (replay.k >= full.c.length) { play(false); return; }
      const t = performance.now(); await showAt(replay.k + 1); if (alive && playing) playTimer = setTimeout(playStep, Math.max(30, speed - (performance.now() - t)));
    };
    const leaveReplay = () => { const was = replay; clearTimeout(playTimer); playing = false; replay = null; slideTo = null; showJob++; if (picking) { picking = false; chart.onBar = null; chart.setTool(null); } syncReplay(); return was; };
    const endReplay = () => {
      if (!leaveReplay() || !full) return;
      bars = full; chart.setConfig({ replay: false }); chart.setData(bars, { keepView: true }); apply(); setStatus(); refresh().catch(() => { /* 다음 확인 때 다시 */ });
    };
    const startPick = () => {
      if (!full || full.c.length < LEAST * 2) { toast('되감기에는 봉이 20개 넘게 있어야 합니다. 기간을 늘려 주세요.'); return; }
      play(false); picking = true; toolSeg.set(''); syncReplay(); box.focus({ preventScroll: true });
      chart.askBar((i) => { picking = false; if (i == null) { syncReplay(); return; } showAt(i + 1); nextBtn.focus({ preventScroll: true }); });
    };
    const backBtn = button('◀ 이전 봉', () => { play(false); showAt(replay.k - 1); }, 'sm'), nextBtn = button('다음 봉 ▶', () => { play(false); showAt(replay.k + 1); }, 'sm'), playBtn = button('재생', () => play(!playing), 'sm'), againBtn = button('시작 봉 다시 고르기', () => startPick(), 'sm');
    // 막대의 값은 움직인 그 자리에서 읽어 둔다. 나중에 읽으면 그사이 재생이 한 봉 나아가며 막대를 제자리로 되돌려 놓아 옮긴 것이 없던 일이 된다.
    const slideSoon = debounce(() => { const k = slideTo; slideTo = null; if (k != null && alive && full && !replayBox.hidden) showAt(k); }, 60);
    const slide = h('input', { type: 'range', min: LEAST, 'aria-label': '되감기 위치(몇 번째 봉까지 볼지)', oninput: () => { if (!full || replayBox.hidden) return; slideTo = +slide.value; if (picking) { picking = false; chart.onBar = null; chart.setTool(null); } showJob++; play(false); slideSoon(); } }), replayText = h('span');
    const replayBtn = button('되감기', () => { if (replay || picking) endReplay(); else startPick(); }, 'sm');
    const replayBox = h('div', { class: 'toolbar fc-replay', role: 'group', 'aria-label': '되감기', hidden: true }, h('b', null, '되감기'), replayText, backBtn, playBtn, nextBtn, segmented(SPEEDS, String(speed), (v) => { speed = +v; }, '재생 빠르기'), slide, againBtn, button('되감기 끝내기', () => { endReplay(); replayBtn.focus(); }, 'sm'));
    const syncReplay = () => {
      const on = !!replay, n = full ? full.c.length : 0; replayBox.hidden = !on && !picking && slideTo == null; replayBtn.setAttribute('aria-pressed', String(on || picking)); replayBtn.classList.toggle('on', on || picking);
      if (replayBox.hidden) return;
      slide.max = n; if (slideTo == null && (document.activeElement !== slide || playing)) slide.value = on ? replay.k : n;
      replayText.textContent = picking || !on ? '차트에서 시작할 봉을 누르세요. 방향키로 옮기고 Enter를 눌러도 되고, 막대를 끌어도 됩니다.' : `${fmt.bar(full.t[replay.k - 1], full.gmtoffset, isIntraday(full.interval))} · ${n.toLocaleString()}봉 가운데 ${replay.k.toLocaleString()}번째`;
      backBtn.disabled = !on || replay.k <= LEAST; nextBtn.disabled = playBtn.disabled = !on || replay.k >= n; playBtn.textContent = playing ? '멈춤' : '재생'; againBtn.disabled = !on;
    };

    const setStatus = () => {
      const n = bars.c.length, tn = tailNote(bars); syncReplay();
      if (replay) { status.textContent = `${ctx.state.name} · 되감기 중: ${fmt.bar(last(bars.t), bars.gmtoffset, isIntraday(bars.interval))}까지의 봉 ${n.toLocaleString()}개만 봅니다. 새 봉은 받지 않습니다. 맨 위의 시세는 지금 값입니다.`; status.title = '지표, 신호, 모양, 지지·저항도 이 봉까지만 넣어 계산합니다.'; return; }
      if (!n) { status.textContent = `${ctx.state.name} · 이 기간에는 받은 봉이 없습니다. 기간을 늘리거나 다른 봉 간격을 골라 보세요.`; status.title = ''; return; }
      status.textContent = `${ctx.state.name} · 봉 ${n.toLocaleString()}개 · ${fmt.bar(bars.t[0], bars.gmtoffset, isIntraday(bars.interval))} ~ ${fmt.bar(bars.t[n - 1], bars.gmtoffset, isIntraday(bars.interval))} (거래소 현지 시각)${bars.droppedBars ? ` · 빈 봉 ${bars.droppedBars}개 제외` : ''}${st.adjust && raw.adj ? ' · 배당 반영 수정주가' : ''}${pre && pre.t.length ? ` · 지표·신호는 앞선 ${pre.t.length.toLocaleString()}봉을 더 받아 계산` : ''}${tn ? ` · ${tn.text}` : ''}`;
      status.title = [tn && tn.title, pre && pre.t.length ? '이동평균·RSI·ADX 같은 지표와 신호·모양은 고른 기간보다 앞선 봉까지 넣어 계산한 뒤 고른 기간만 보여 줍니다. 그래야 기간의 첫머리에도 값이 나오고 52주 신고가도 가려낼 수 있습니다. VWAP처럼 보이는 기간에 기준점을 두는 지표는 그대로 계산합니다.' : ''].filter(Boolean).join(' ');
    };
    const retry = (on) => mount(again, on ? button('다시 시도', () => { tries = 0; load(); }, 'xs') : null);
    const load = async () => {
      const my = ++job; leaveReplay(); drawReady(false); years = null; yearKey = yearState = ''; yearTries = 0; status.textContent = '불러오는 중…'; status.title = ''; retry(false); preTries = 0; chart.setConfig({ emptyText: '불러오는 중…' });
      // 실패하거나 비었으면 옛 자료를 함께 비운다(남겨 두면 화면은 비었는데 아래 표와 새로 받기는 옛 자료를 본다)
      const empty = (text, err) => { raw = full = bars = pre = found = null; preKey = preState = ''; signals = []; chart.setConfig({ emptyText: '표시할 자료가 없습니다' }); chart.setData(null); mount(hints); mount(side, err ? [errorBox(err, () => { tries = 0; load(); }), note('신호와 모양은 봉을 받은 뒤에 찾습니다.')] : note('보여 줄 신호가 없습니다.')); drawTable(); status.textContent = text; retry(true); };
      try {
        const got = await ctx.bars(); if (!alive || my !== job) return;
        if (!got || !got.t || !got.t.length) { empty(`${ctx.state.name} · 이 기간에는 받은 봉이 없습니다.${got && got.lastBarBefore ? ` 마지막 봉은 ${fmt.date(got.lastBarBefore)}입니다(거래 정지나 상장 폐지일 수 있음).` : ''} 기간을 늘리거나 다른 봉 간격을 골라 보세요.`); return; }
        raw = got; full = bars = adjusted(raw); alignPeers(); pre = null; longSplits = []; preKey = ''; preState = warmRange(ctx.state.interval, ctx.state.range) ? '' : 'none'; tries = 0;
        chart.setPast(null); chart.setConfig({ overlays: [], panes: [], markers: [], priceLines: [], zones: [], future: 0, label: `${ctx.state.name} ${labelOf(INTERVALS, ctx.state.interval)}봉 ${RANGE_LABEL[ctx.state.range] || ''}` }); chart.setData(bars); chart.setDrawings(store.get(drawKey, [])); drawReady(true); setStatus();
        // 봉부터 보여 주고, 신호 찾기와 지표 계산은 사이를 띄워 한다(1만 봉이 넘는 자료에서 화면이 한 번에 오래 멈추지 않게)
        await pause(); if (!alive || my !== job) return;
        const calc = joined(); findSignals(calc, calc.c.length - bars.c.length);
        await pause(); if (!alive || my !== job) return;
        apply(); warmUp(); loadPeers(); syncYears();
      } catch (e) { if (alive && my === job) empty(`불러오지 못했습니다: ${e.message}`, e); }
    };
    // 받은 자료가 달라졌으면 보던 자리를 지키며 바꿔 넣는다
    const take = (next) => {
      const old = full; raw = next; full = bars = adjusted(raw); alignPeers();
      if (full.t[0] !== old.t[0]) { pre = splitPre(joinBars(pre, old), bars); chart.setPast(pre); }   // 앞에서 빠진 봉은 예열 봉으로 넘긴다
      chart.setData(bars, { keepView: true }); apply(); setStatus(); warmUp();
      if (peers.some((p) => Date.now() - p.at > peerAge())) loadPeers();   // 견주는 종목의 새 봉도 받는다
    };
    const refresh = async () => {
      const my = job, nb = await ctx.bars(); if (!alive || my !== job || replay || !raw || !nb.t.length) return;
      if (nb.t.length !== raw.t.length || last(nb.t) !== last(raw.t) || last(nb.c) !== last(raw.c) || last(nb.v) !== last(raw.v)) take(nb);
    };
    // 30초마다: 분봉은 새 봉을 받고, 화면이 비어 있으면(첫 불러오기나 다시 불러오기가 실패) 다시 불러온다. 일·주·월봉은 다섯 번까지만 스스로 다시 해 본다. 앞선 봉을 못 받았으면 그것도 다시 받는다.
    let busy = false;
    const tick = async () => {
      const intra = isIntraday(ctx.state.interval); if (busy || replay || document.visibilityState !== 'visible' || (!intra && !chart.n && tries >= 5)) return;
      busy = true; try { if (!chart.n) { tries++; await load(); } else { if (intra) await refresh(); await warmUp(); await syncYears(); } } catch (e) { /* 다음 번에 다시 */ } finally { busy = false; }
    };
    // 일·주·월봉: 위쪽 시세 줄이 새로 받은 오늘 값을 마지막 봉에 반영한다(요청을 더 하지 않는다). 새 날이 시작됐으면 봉을 다시 받는다.
    const onQuote = (q) => {
      if (!alive || !raw || replay || !chart.n || q.symbol !== ctx.state.symbol || isIntraday(raw.interval)) return;
      const got = mergeQuote(raw, q.bars); if (got === 'new') refresh().catch(() => { /* 다음 시세 때 다시 */ }); else if (got) take(got);
    };

    toolSeg = segmented([['', '이동'], ...TOOLS], '', (v) => chart.setTool(v || null), '그리기 도구');
    // 지운 것은 알림의 단추로 되살린다. 그사이 봉 간격을 바꿔 차트가 새로 만들어졌어도 저장된 목록에서 되살아난다.
    const clearAll = () => {
      const old = chart.drawings; if (!old.length) { toast('그린 선이 없습니다'); return; }
      chart.clearDrawings();
      toast(`그린 선 ${old.length}개를 지웠습니다`, { ms: 10000, action: { label: '되살리기', onClick: () => { if (alive) chart.replaceDrawings([...old, ...chart.drawings]); else store.set(drawKey, [...old, ...store.get(drawKey, [])]); } } });
    };
    // 저장해 둔 그림을 불러오기 전이나 불러오지 못했을 때 누르면 차트에는 아무것도 없어, 누른 것이 듣지 않거나 저장된 그림을 건드린 것처럼 보인다
    const undoBtn = button('되돌리기', () => chart.undoDrawing(), 'sm'), clearBtn = button('모두 지우기', clearAll, 'sm'), drawReady = (on) => { undoBtn.disabled = clearBtn.disabled = !on; };
    // 휴대폰 너비에서는 표시 확인란과 그리기 도구를 접어 둔다. 다 펴 두면 차트와 견주기 사이를 한 화면 넘게 차지한다
    const looks = [checkbox('로그 축', st.log, (v) => { st.log = v; save(); apply(); }), checkbox('매물대', st.profile, (v) => { st.profile = v; save(); apply(); }),
      checkbox('수정주가', st.adjust, (v) => { st.adjust = v; save(); load(); }),
      h('span', { class: 'muted' }, '표시'), ...MARKS.map(([k, l]) => checkbox(l, k === 'plan' ? st.marks.plan !== false : st.marks[k], (v) => { st.marks[k] = v; save(); apply(); }))];
    const tools = [h('span', { class: 'muted' }, '그리기'), toolSeg, undoBtn, clearBtn], grow = h('span', { class: 'grow' });
    const foldBody = h('div', { class: 'row' }), fold = h('details', { class: 'ct-fold' }, h('summary', null, '표시·그리기 도구'), foldBody), narrow = matchMedia('(max-width: 560px)');
    const placeTools = () => { if (narrow.matches) { grow.before(fold); foldBody.append(...looks, ...tools); } else { grow.before(...looks); grow.after(...tools); fold.remove(); } };
    const zoomBtn = (text, name, k) => h('button', { type: 'button', title: name, 'aria-label': name, onclick: () => chart.zoom(k) }, text);
    root.append(
      h('div', { class: 'view-h' }, h('h2', null, '차트'), status, again),
      h('div', { class: 'toolbar' },
        segmented(TYPES, st.type, (v) => { st.type = v; save(); apply(); }, '그림 종류'),
        grow, pickBox,
        button('최근으로', () => chart.fit(), 'sm'), button('전체', () => chart.showAll(), 'sm'), h('span', { class: 'seg' }, zoomBtn('−', '축소', 1 / 1.4), zoomBtn('+', '확대', 1.4)), replayBtn),
      peerBox, replayBox, indBox,
      card(null, box, chartNotes, hints, note('마우스 휠: 확대·축소 · 끌기: 이동 · 두 번 누르기: 최근 구간 · 좌우 방향키: 한 봉씩 값 읽기 · Shift+방향키: 이동 · +와 - 키: 확대·축소. 손가락으로는 누르면 그 봉의 값이 남고, 두 손가락으로 벌리면 확대됩니다. 그린 선은 눌러서 고르고, 고른 선은 끌어 옮기거나 Delete 키로 지웁니다. 가로축은 거래가 있던 봉만 이어 붙인 것입니다.')),
      h('div', { class: 'grid g2', style: { marginTop: '12px' } }, card('신호·모양 목록', side), card('보이는 구간의 값', tableBox)));
    placeTools(); narrow.addEventListener('change', placeTools);
    chart = new FinChart(box, { wheelZoom: 'always', onDrawings: (list) => store.set(drawKey, list), onView: viewMoved, onNotes: drawNotes, onSelect: (d) => mount(pickBox, d ? button('고른 선 지우기', () => chart.removePicked(), 'sm') : null) });
    chart.onTool = () => toolSeg.set('');
    const stop = () => { alive = false; clearTimeout(playTimer); clearInterval(timer); narrow.removeEventListener('change', placeTools); offQuote(); chart.destroy(); }, timer = setInterval(tick, 30000), offQuote = ctx.onQuote(onQuote);
    drawIndicators(); drawPeers(); load();   // 기다리지 않는다: 받는 동안 다른 보기로 가도 바로 정리되게
    return stop;
  },
};
