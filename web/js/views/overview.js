// 한눈에: 지금 종목과 시장을 아홉 칸으로 요약한다. 칸마다 따로 불러오므로 하나가 실패해도 나머지는 보인다.
import { h, mount, fmt, card, note, warn, table, chg, fill, stat, isNum, partialNote, termOf, errorBox } from '../ui/dom.js';
import { FinChart } from '../ui/chart.js';
import { xyPlot, heatGrid, treemap, spark, barList, splitBar } from '../ui/plots.js';
import { getSpark, getBars, getOrderbook, marketOf, mapLimit, benchmarkNotes, marketName } from '../data/api.js';
import { loadCore, loadValuation, more, symbolTitle, shareBasisText, hold, refetch, freshLine, keepOpen, stopText, jumpText } from './common.js';
import { loadAnalysis, loadEvidence, fillEvidence, lensTag, evidenceRow, barNote, analysisQuoteInfo, debateNotes, riskNames, scoreScopeText, exampleComparison } from './evidence.js';
import { sma } from '../lib/indicators.js';
import { foldSnap } from '../lib/paper.js';
import { overviewBt, overviewWalk } from '../lib/overviewbt.js';
import { warmRange } from '../lib/warmup.js';
import { simpleReturns, monteCarlo, alignByDate, dividendCloses } from '../lib/stats.js';
import { dcfSensitivity } from '../lib/valuation.js';
import { allocate } from '../lib/portfolio.js';
import { calendarBack } from '../lib/analysis.js';
import { periodReturns, ROUNDED_TEXT } from '../lib/report.js';

// 숫자 칸(stat)이 아닌 곳에 나오는 말에도 같은 풀이를 붙인다
const term = (name, text = name) => h('span', { class: 'term', title: termOf(name) }, text);
const PF_MIN_DAYS = 61;   // 포트폴리오 보기와 같은 최소 거래일 수: 이보다 짧으면 연으로 환산한 값이 터무니없어진다

// 함께 묶을 종목: 지금 종목 + 같은 시장의 관심 종목 넷. 같은 시장에 둘이 안 되면 관심 종목 앞쪽의 넷(mixed: 시장이 섞인다)
export function pfSet(S, watch) {
  const mk = marketOf(S.symbol), others = watch.filter((w) => w.symbol !== S.symbol), peers = others.filter((w) => marketOf(w.symbol) === mk).slice(0, 4), mixed = peers.length < 2;
  return { mixed, set: [{ symbol: S.symbol, name: S.name }, ...(mixed ? others.slice(0, 4) : peers)] };
}
// 받은 봉(all: [{ symbol, name, b }], 첫째가 지금 종목)으로 계산할 수 있는지 본다. 값은 포트폴리오 보기와 같이 배당을 넣은 수정 종가를 쓴다. { stop: 계산하지 않는 까닭, lost: 시세를 받지 못한 탓인가(다시 시도할 만한가) } 또는 { ok: 쓸 종목, al: 함께 거래된 날, warns: 함께 적을 글 }
export function pfCheck(all, mixed) {
  const S = all[0], bad = all.filter((x) => !x.b || x.b.error), names = (l) => l.map((x) => x.name).join(', ');
  if (bad.includes(S)) return { stop: `${S.name}의 시세를 받지 못해 계산하지 않았습니다`, lost: true };
  // 갓 상장한 종목이 하나 섞이면 함께 거래된 날이 그만큼 줄어 나머지까지 못 쓰게 된다. 지금 종목이 아니면 빼고 그 이름을 적는다
  const young = all.filter((x) => !bad.includes(x) && x !== S && x.b.c.length < PF_MIN_DAYS), ok = all.filter((x) => !bad.includes(x) && !young.includes(x));
  const left = [bad.length ? `시세를 받지 못해 뺀 종목: ${names(bad)}.` : null, young.length ? `거래 기간이 ${PF_MIN_DAYS}일이 안 돼 뺀 종목: ${names(young)}.` : null].filter(Boolean);
  if (ok.length < 2) return { stop: ['함께 묶을 종목이 모자라 계산하지 않았습니다.', ...left].join(' '), lost: bad.length > 0 };
  const px = ok.map((x) => dividendCloses(x.b)), plain = ok.filter((x, i) => !px[i]);   // plain: 수정 종가가 오지 않아 종가로 셈하는 것
  const al = alignByDate(ok.map((x, i) => ({ t: x.b.t, c: px[i] ? px[i].c : x.b.c, gmtoffset: x.b.gmtoffset })));
  if (al.keys.length < PF_MIN_DAYS) return { stop: [`${ok.map((x) => x.name).join('·')}: 함께 거래된 날이 ${al.keys.length}일뿐이라 계산하지 않았습니다(${PF_MIN_DAYS}일부터 계산).`, ...left].join(' ') };
  // currency 는 값의 단위라 지수는 pt, 금리는 %, 환율은 KRW/USD 다. 통화로 치지 않고 따로 적는다
  const unit = ok.filter((x) => /^(pt|%)$|\//.test(x.b.currency || '')), ccys = [...new Set(ok.filter((x) => !unit.includes(x)).map((x) => x.b.money || x.b.currency).filter(Boolean))];
  return { ok, al, plain: plain.map((x) => x.name), warns: [mixed ? `지금 종목 말고는 같은 시장(${marketName(S.symbol)})의 관심 종목이 둘이 안 돼, 목록 앞쪽의 다른 시장 종목과 묶었습니다.` : null,
    unit.length ? `지수·금리·환율은 그대로 사고팔 수 있는 것이 아니라서 비중은 계산 예시일 뿐입니다: ${names(unit)}.` : null,
    ccys.length > 1 ? `통화가 섞여 있습니다(${ccys.join(', ')}). 환율 변동은 넣지 않고 각자 통화로 본 수익률로 계산합니다.` : null,
    new Set(ok.map((x) => marketOf(x.symbol))).size > 1 ? '거래 시간이 다른 시장이 섞여 있어 상관이 실제보다 낮게 나올 수 있고, 모두 함께 거래된 날만 씁니다.' : null, ...left].filter(Boolean) };
}

export default {
  id: 'overview', title: '한눈에', uses: ['symbol', 'interval'],
  async render(root, ctx) {
    const S = ctx.state, panel = (title, view, body, sub = null) => { const c = card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, title), sub ? h('span', { class: 'sub' }, sub) : null, h('span', { class: 'grow' }), view ? more(ctx, view) : null), body); return c; };
    const sym = S.symbol, redo = []; let sp = null;   // redo: 칸을 다시 그리는 일들. sp: 관심 종목 시세(움직임과 히트맵이 같이 쓴다)
    const A = hold(() => loadAnalysis(ctx)), E = hold(() => loadEvidence(ctx)), C = hold(() => loadCore(ctx)), V = hold(() => loadValuation(ctx));
    const fresh = freshLine(() => { refetch(sym); for (const x of [A, E, C, V, sp]) x.drop(); return Promise.all(redo.map((f) => f())); }), put = (box, producer) => { const go = () => fill(box, producer); redo.push(() => keepOpen(box, go)); go(); };
    const el = Object.fromEntries(['debate', 'chart', 'movers', 'heat', 'bt', 'val', 'risk', 'pf', 'ob'].map((k) => [k, h('div', { class: 'col' })]));
    let chart = null, alive = true, obTimer = null;
    const narrow = globalThis.matchMedia?.('(max-width: 720px)'), mode = () => narrow?.matches ? 'small' : 'wide';
    const rowState = { small: false, wide: true }; let detailRows;
    const foldRows = (items) => {
      const d = h('details', { class: 'overview-evidence', open: rowState[mode()] }, h('summary', null, '개별 근거 보기'), h('div', { class: 'ev' }, items));
      d.addEventListener('toggle', () => { if (d === detailRows) rowState[mode()] = d.open; }); detailRows = d; return d;
    };
    const priceCard = panel('가격', 'chart', el.chart), scoreCard = panel('강세·약세 근거', 'verdict', el.debate, '규칙으로 모은 근거');
    const grid = h('div', { class: 'grid g3' },
        scoreCard, priceCard, panel('관심 종목 움직임', 'scanner', el.movers, '마지막 거래일 등락 큰 순'),
        panel('히트맵', 'heatmap', el.heat, '관심 종목 하루 등락(마지막 거래일)'), panel('전략 백테스트', 'backtest', el.bt, [term('EMA 눌림목'), ', 일봉 5년']), panel('가치평가(DCF)', 'valuation', el.val),
        panel('성과·위험', 'performance', el.risk, '앞으로 1년 모의 범위'), panel('포트폴리오 배분', 'portfolio', el.pf), panel('호가(BTC/USDT)', 'orderbook', el.ob, '바이낸스 · 모의 전용'));
    // DOM 순서까지 바꿔서 휴대폰에서 읽거나 Tab으로 옮길 때도 가격이 먼저 온다. 차트 인스턴스는 유지한다.
    const arrange = () => { const first = narrow?.matches ? priceCard : scoreCard; if (grid.firstChild !== first) grid.insertBefore(first, grid.firstChild); if (detailRows) detailRows.open = rowState[mode()]; };
    arrange(); narrow?.addEventListener('change', arrange);
    root.append(h('div', { class: 'view-h' }, h('h2', null, '한눈에'), h('span', { class: 'sub' }, symbolTitle(S), h('span', { class: 'overview-help' }, ` · 관심 종목 요약. 칸 오른쪽의 '자세히'를 누르면 해당 보기로 갑니다.`), ' ', h('a', { href: `#/guide/${encodeURIComponent(S.symbol)}/terms` }, '용어 풀이')), fresh.el), grid);

    // 가격 차트
    const drawChart = async () => {
      try {
        const b = foldSnap(await ctx.bars()); if (!alive) return; const again = !!chart;
        if (!again) { const box = h('div', { class: 'mini-chart' }); mount(el.chart, box); chart = new FinChart(box); }
        chart.setConfig({ overlays: [{ type: 'line', data: sma(b.c, 20), color: '--s2', label: 'SMA 20', width: 1.5 }, { type: 'line', data: sma(b.c, 60), color: '--s3', label: 'SMA 60', width: 1.5 }], currency: b.currency, label: `${S.name}` }); chart.setData(b, { keepView: again }); if (!again) chart.fit(120);
      } catch (e) { if (!alive) return; if (chart) { chart.destroy(); chart = null; } mount(el.chart, errorBox(e, drawChart)); }
    };
    mount(el.chart, h('div', { class: 'mini-chart' })); redo.push(drawChart); drawChart();

    // 칸마다 필요한 단계까지만 기다린다: 백테스트·위험은 시세, 가치평가는 재무, 근거는 뉴스까지(뉴스만 늦으면 나머지로 먼저 그린다)
    const drawDebate = () => fillEvidence(el.debate, A, E, (a) => { const d = a.debate, qi = analysisQuoteInfo(a.bars); return [isNum(d.bullShare) ? splitBar(d.bullShare) : null, h('div', { class: 'row' }, h('b', null, d.verdict), h('span', { class: 'muted' }, scoreScopeText(a) || `근거 ${d.known}개(전체 ${d.total}개 중) · 자료 충실도 ${fmt.pct(d.coverage, 0)}`)), qi.warning ? warn(qi.text) : note(qi.text), debateNotes(a).map((x) => warn(x)),
      h('div', { class: 'pill-list' }, d.byLens.map(lensTag)), foldRows([...d.bull.slice(0, 3), ...d.bear.slice(0, 3)].map(evidenceRow)), barNote(a) ? note(barNote(a)) : null,
      Object.keys(a.errors).length ? note(`빠진 자료: ${Object.entries(a.errors).map(([k, v]) => `${{ fund: '재무', news: '뉴스', bench: '비교 지수', vix: 'VIX' }[k] || k}(${v})`).join(' · ')}`) : null, exampleComparison(a)]; });
    redo.push(() => keepOpen(el.debate, drawDebate)); drawDebate();

    let btRun = 0;
    put(el.bt, async () => {
      const my = ++btRun, stopped = () => !alive || my !== btRun, a = await C(); if (stopped()) return null;
      fresh.set(a.at, [a.bars, a.benchBars]);
      const wr = warmRange('1d', '5y'); let warmLost = false;
      const wide = wr && a.bars.c.length ? await ctx.bars('1d', wr, sym).catch(() => { warmLost = true; return null; }) : null;
      if (stopped()) return null;
      const p = overviewBt(a.bars, wide, sym); if (p.error) return note(p.error);
      const { full: r, bars: bb, strategy: st } = p, s = r.stats, b = r.benchStats, day = (t) => fmt.bar(t, bb.gmtoffset);
      const trial = h('div', { class: 'col', role: 'status' }, note('보지 않은 시험 구간을 계산하는 중…'));
      const drawTrial = async () => { try {
        const w = await overviewWalk(p, stopped); if (stopped()) return;
        if (!w) { mount(trial, note(`시험 구간을 만들 일봉이 부족합니다(계산 기간 ${fmt.int(p.count)}봉). 시험 수익률은 표시하지 않습니다.`)); return; }
        mount(trial, h('b', null, '보지 않은 구간 검증'), note(`${day(w.from)} ~ ${day(w.to)} · 직전 ${w.trainBars}봉에서 고른 조건을 다음 구간에 적용했습니다.`),
          h('div', { class: 'stats' }, stat('시험 전략 수익률', fmt.spct(w.strategyReturn, 1), `수익이 난 구간 ${w.wins} / ${w.folds}`), stat('같은 구간 단순 보유', fmt.spct(w.holdReturn, 1), `전략 거래 ${w.trades}회`)),
          !w.trades ? note('시험 구간에 전략 거래가 없었습니다.') : null);
      } catch (e) { if (!stopped()) mount(trial, errorBox(e, drawTrial)); } };
      drawTrial();
      return [h('div', { class: 'row' }, h('b', null, '전체 기간 · 고정 조건'), h('span', { class: 'muted' }, `${day(r.t[0])} ~ ${day(r.t[r.t.length - 1])}`)),
        xyPlot({ height: 170, xType: 'time', off: bb.gmtoffset, yFormat: (v) => fmt.pct(v - 1, 0), series: [{ name: st.name, x: r.t, y: r.equity, color: '--s1' }, { name: '사서 보유', x: r.t, y: r.bench, color: '--s2' }], title: '전략과 사서 보유의 자산 곡선' }),
        h('div', { class: 'stats' }, stat('총수익률', fmt.spct(s.totalReturn, 1), `사서 보유 ${fmt.spct(b.totalReturn, 1)}`), stat('샤프', fmt.num(s.sharpe, 2), `사서 보유 ${fmt.num(b.sharpe, 2)}`), stat('최대 낙폭', fmt.pct(s.maxDrawdown, 1), `사서 보유 ${fmt.pct(b.maxDrawdown, 1)}`), stat('거래 수·승률', `${s.trades}회`, fmt.pct(s.tradeWinRate, 0))), trial,
        warmLost ? note('더 이른 일봉을 받지 못해 선택 기간 안에서만 지표를 준비했습니다.') : null,
        note(`${bb.adjusted ? '수정주가(배당 반영)' : '원래 가격(이 자료에는 수정주가가 없음)'} 기준으로, 백테스트 보기의 기본값과 같습니다. 수수료 0.05%, `, term('슬리피지'), ` 0.05%를 매수·매도마다 반영. 신호 다음 봉 시가 체결. 지난 성과가 앞으로도 이어진다는 뜻은 아닙니다.`)]; });

    put(el.val, async () => { const a = await V(); if (!a.F) return note(a.errors.fund || '재무 자료가 없습니다');
      const k = a.F.ratios.byKey, d = a.dcfInfo, px = a.F.price, ccy = a.bars.currency, head = h('div', { class: 'stats' }, stat('PER', fmt.x(k.per), ''), stat('PBR', fmt.x(k.pbr, 2), ''), stat('ROE', fmt.pct(k.roe, 1), ''), stat('영업이익률', fmt.pct(k.opMargin, 1), ''));
      const bn = shareBasisText(a.F, ccy), bNode = bn ? note(bn.level === 'warn' && a.F.basis.status === 'adjusted' ? `주식 수를 주가 1주 기준으로 맞췄습니다(나스닥 시가총액과 견줘 잰 비율 ${fmt.num(a.F.basis.ratio, 2)}, 예탁증서 등). 자세한 것은 가치평가 보기에 있습니다.` : a.F.basis.status === 'gap' && a.F.basis.far ? `나스닥 시가총액과 '재무제표 주식 수 × 주가'가 ${fmt.num(a.F.basis.ratio, 2)}배 달라 시가총액·배수가 틀릴 수 있습니다(어느 쪽이 맞는지 몰라 고치지 않음). 자세한 것은 가치평가 보기에 있습니다.` : bn.text) : null;
      if (!d || !d.usable || !d.result || d.result.error) return [head, note(`DCF: ${(d && (d.reason || (d.result && d.result.error))) || '계산할 수 없습니다'}`), bNode];
      const w = d.base.wacc, g = d.base.terminalGrowth, ws = [w - 0.01, w, w + 0.01], gs = [g - 0.005, g, g + 0.005], m = dcfSensitivity(d.base, ws, gs);
      return [h('div', { class: 'row' }, h('span', { class: 'big' }, fmt.price(d.result.perShare, ccy)), h('span', { class: 'muted' }, term('DCF 주당 가치'), `(기본 가정) · 현재가 ${fmt.price(px, ccy)}`), chg(d.result.perShare / px - 1, 0)), d.jump ? warn(jumpText(a.F, d.jump, ccy, px)) : null,
        heatGrid({ rows: ws.map((x) => `할인율 ${fmt.pct(x, 1)}`), cols: gs.map((x) => `영구성장 ${fmt.pct(x, 1)}`), values: m.map((r) => r.map((v) => v / px - 1)), format: (v) => fmt.spct(v, 0), max: 0.6, mark: [1, 1], title: '가정을 바꿨을 때 주당 가치와 현재가의 차이' }), head, a.stop ? warn(stopText(a)) : null, a.rfFromData ? null : note(`미국 10년 금리를 받지 못해 무위험 금리를 ${fmt.pct(a.rf, 0)}로 두고 계산했습니다.`), a.F.pref ? note('주당 가치는 보통주와 우선주를 모두 더한 주식 수로 나눈 평균이라, 이 우선주의 값으로 읽으면 안 됩니다.') : null,
        note('기본 가정으로 계산한 예시입니다. 가정을 조금만 바꿔도 값이 크게 달라집니다.'), bNode]; });

    put(el.risk, async () => { const a = await C(); if (a.stop) return warn(stopText(a), ' 그래서 변동성·낙폭·모의 범위는 내지 않습니다.'); const c = a.bars.c, t = a.bars.t, n = c.length, i3 = calendarBack(t, { years: 3 }), i1 = calendarBack(t, { years: 1 });
      // 달력으로 3년 표본, 1년 뒤(주식은 약 250봉, 가상자산은 365봉). 자료가 짧으면 있는 만큼
      const r = simpleReturns(c.slice(i3 >= 0 ? i3 : 0)), hz = i1 >= 0 ? n - 1 - i1 : 252, mc = monteCarlo(r, { runs: 3000, horizon: hz, seed: 7, points: 42 }), last = c[n - 1], x = mc && mc.steps, rk = a.risk, w = riskNames(a);
      return [!mc ? note(`일봉이 ${fmt.int(r.length + 1)}개뿐이라 모의 범위를 그리지 않았습니다(21개부터).`) : xyPlot({ height: 170, xType: 'linear', xFormat: (v) => `${Math.round(v)}봉`, xTip: (v) => `${Math.round(v)}봉 뒤`, yFormat: (v) => fmt.price(v, a.bars.currency), legend: true, title: '몬테카를로 가격 범위',
        series: [{ name: '5~95% 범위', type: 'band', x, y: mc.p95.map((v) => v * last), y0: mc.p05.map((v) => v * last), color: '--s1', alpha: 0.12 }, { name: '25~75% 범위', type: 'band', x, y: mc.p75.map((v) => v * last), y0: mc.p25.map((v) => v * last), color: '--s1', alpha: 0.2 }, { name: '중앙값', x, y: mc.p50.map((v) => v * last), color: '--s1' }] }),
      h('div', { class: 'stats' }, stat('연 변동성', fmt.pct(rk.vol, 0), rk.level), stat(w.mdd, fmt.pct(rk.mdd, 0), ''), stat('하루 VaR 95%', fmt.pct(rk.var95, 1), ''), stat('베타', fmt.num(rk.beta, 2), w.beta)), rk.volWhy ? note(`${rk.volWhy}.`) : null,
      !mc ? null : note(`${i3 >= 0 ? '최근 3년' : `받은 ${fmt.int(r.length + 1)}봉`}(일간 수익률 ${fmt.int(r.length)}개)을 3,000번 다시 뽑아(`, term('몬테카를로'), `) ${fmt.int(hz)}봉(${i1 >= 0 ? '달력으로 1년' : '약 1년'}) 뒤까지 만든 범위입니다(예측이 아니라 과거 분포의 재현). 1년 뒤 손실 확률 ${fmt.pct(mc.probLoss, 0)}.`), benchmarkNotes(a.bench).away ? note(benchmarkNotes(a.bench).away) : null]; });

    // 관심 종목과 히트맵
    const watch = ctx.watch.list(), watchName = Object.fromEntries(watch.map((w) => [w.symbol, w.name]));
    sp = hold(() => getSpark(watch.map((w) => w.symbol), '1d', '1mo'));
    const rowsOf = async () => { const r = await sp(); return watch.map((w) => { const it = r.items[w.symbol], p = it && !it.error && it.c ? periodReturns(w.symbol, it) : null; return p && { ...w, ...p, chg: p.d1 }; }).filter(Boolean); };
    put(el.movers, async () => { const got = await rowsOf(), miss = watch.filter((w) => !got.some((r) => r.symbol === w.symbol)).map((w) => w.name), rows = got.sort((a, b) => (Math.abs(b.chg) || 0) - (Math.abs(a.chg) || 0)).slice(0, 8), src = await sp();
      return [miss.length ? partialNote({ ...src, errors: miss }) : partialNote(src, watchName), table({ rows, onRow: (r) => ctx.setSymbol(r.symbol, r.name), columns: [{ key: 'name', label: '종목', render: (r) => h('div', { style: { maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' }, title: `${r.name} (${r.symbol})` }, r.name, ' ', h('span', { class: 'muted' }, r.symbol)) }, { key: 'sp', label: '1개월', render: (r) => spark(r.c, { w: 60, h: 22 }) }, { key: 'chg', label: '등락', align: 'r', render: (r) => (r.rounded ? h('span', { class: 'muted', title: ROUNDED_TEXT }, '-') : [chg(r.chg), r.gap ? h('span', { class: 'muted', title: '직전 거래일의 값이 아직 오지 않아 그 전 거래일 종가와 견줬습니다' }, ' 이틀 치') : null]) }] }), note('등락은 종목마다 마지막 거래일의 값입니다. 쉬는 시장은 지난 거래일의 등락이 남아 있습니다.')]; });
    put(el.heat, async () => { const rows = await rowsOf(); return treemap({ height: 250, max: 0.04, items: rows.map((r) => ({ label: r.name, sub: r.symbol, size: 1, value: r.chg, onClick: () => ctx.setSymbol(r.symbol, r.name) })) }); });

    put(el.pf, async () => { const { set, mixed } = pfSet(S, watch), got = await mapLimit(set, 4, (w) => getBars(w.symbol, '1d', '2y')), chk = pfCheck(set.map((w, i) => ({ ...w, b: got[i] })), mixed);
      if (chk.stop) { if (chk.lost) throw new Error(chk.stop); return note(chk.stop); } const { ok, al, warns, plain } = chk, day = (k) => `${Math.floor(k / 1e4)}-${String(Math.floor(k / 100) % 100).padStart(2, '0')}-${String(k % 100).padStart(2, '0')}`;
      const cols = al.cols.map(simpleReturns), ks = (k) => Date.UTC(Math.floor(k / 1e4), (Math.floor(k / 100) % 100) - 1, k % 100) / 1000,
        yrs = al.keys.length > 1 ? (ks(al.keys[al.keys.length - 1]) - ks(al.keys[0])) / (365.25 * 86400) : 0, ppy = yrs > 0 ? cols[0].length / yrs : 252,   // 함께 거래된 날 수로 센 1년 봉 수(가상자산만 담기면 약 365)
        res = allocate(cols, { ppy, rf: 0.03 }), ms = res.methods.maxSharpe, hr = res.methods.hrp;
      return [xyPlot({ height: 170, xType: 'linear', xLabel: '연 변동성', yLabel: '연 기대수익률', xFormat: (v) => fmt.pct(v, 0), yFormat: (v) => fmt.pct(v, 0), table: false, title: '효율적 투자선',
        series: [{ name: '효율적 투자선', x: res.frontier.map((p) => p.vol), y: res.frontier.map((p) => p.ret), color: '--s1' }, { name: '종목', type: 'scatter', color: '--s3', points: res.assets.map((p, i) => ({ x: p.vol, y: p.ret, label: ok[i].name })) }, { name: '최대 샤프', type: 'scatter', color: '--s2', r: 6, points: [{ x: ms.vol, y: ms.ret, label: '최대 샤프' }] }] }),
      h('div', { class: 'grid g2' }, h('div', null, h('div', { class: 'muted' }, term('최대 샤프 비중')), barList(ok.map((x, i) => ({ label: x.name, value: ms.w[i] })), { max: 1, color: '--s2', labelWidth: 84 })), h('div', null, h('div', { class: 'muted' }, term('HRP 비중')), barList(ok.map((x, i) => ({ label: x.name, value: hr.w[i] })), { max: 1, color: '--s1', labelWidth: 84 }))),
      warns.length ? warn(warns.join(' ')) : null, note(`${day(al.keys[0])} ~ ${day(al.keys[al.keys.length - 1])}(함께 거래된 ${fmt.int(al.keys.length)}일), 배당을 넣은 수정 종가 기준${plain.length ? `(수정 종가가 오지 않아 종가로 셈한 종목: ${plain.join(', ')})` : ''}. 한 해를 ${Math.round(ppy)}거래일로 환산(함께 거래된 날 기준), 무위험 수익률 연 3%(포트폴리오 보기의 기본값과 같음). 과거 평균을 기대수익률로 쓴 계산 예시입니다. 기대수익률은 일간 수익률의 단순 평균이라, 많이 출렁인 종목은 실제로 번 수익보다 높게 나옵니다.`)]; });

    // 호가. 앞 요청의 답이 늦으면 이번 차례는 건너뛴다(쌓이지도 않고, 늦게 온 옛 호가가 새 호가를 덮지도 않는다)
    let obBusy = false;
    const drawOb = async () => { if (obBusy) return; obBusy = true; try { const t0 = performance.now(), ob = await getOrderbook('binance', 'BTCUSDT', 8), ms = Math.round(performance.now() - t0); if (!alive) return;
      const asks = ob.asks.slice(0, 6).reverse(), bids = ob.bids.slice(0, 6);
      if (!asks.length || !bids.length) { mount(el.ob, note('거래소가 호가를 비워 보냈습니다. 3초마다 다시 시도합니다.')); return; }
      const mx = Math.max(...asks.map((x) => x[1]), ...bids.map((x) => x[1])), mid = (ob.asks[0][0] + ob.bids[0][0]) / 2;
      const row = (x, side) => h('tr', null, h('td', { class: 'r dc' }, h('i', { class: `depth ${side}`, style: { width: `${(x[1] / mx) * 100}%` } }), fmt.num(x[0], 2)), h('td', { class: 'r' }, fmt.num(x[1], 4)));
      mount(el.ob, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', { class: 'r' }, '가격(USDT)'), h('th', { class: 'r' }, '수량(BTC)'))), h('tbody', null, asks.map((x) => row(x, 'ask')), h('tr', null, h('td', { class: 'r b' }, fmt.num(mid, 2)), h('td', { class: 'r muted' }, `중간값 · 호가 차이 ${fmt.num(ob.asks[0][0] - ob.bids[0][0], 2)}`)), bids.map((x) => row(x, 'bid')))),
        note(`위 여섯 줄은 매도 호가, 아래 여섯 줄은 매수 호가. 응답 ${ms}ms(이 컴퓨터의 대시보드 서버를 거쳐 거래소까지 갔다 온 시간). 3초마다 새로 받습니다.`)); }
    catch (e) { if (alive) mount(el.ob, note(`호가를 받지 못했습니다: ${e.message}. 3초마다 다시 시도합니다.`)); }
    finally { obBusy = false; } };
    drawOb(); obTimer = setInterval(() => { if (document.visibilityState === 'visible') drawOb(); }, 3000);
    return () => { alive = false; narrow?.removeEventListener('change', arrange); clearInterval(obTimer); fresh.stop(); if (chart) chart.destroy(); };
  },
};
