// 성과·위험: 기간 처음부터 끝까지 그냥 들고 있었을 때의 수익률·위험 통계, 낙폭, 월별 수익률, 시기별로 달라진 샤프·변동성·베타,
// 몬테카를로, 통계적 전망 범위(와 그 방법이 과거에 얼마나 맞았는지), 계절성. 모두 일봉 기준이다.
import { h, mount, fmt, card, note, warn, table, chg, fill, stat, isNum, select, segmented, field, numInput, checkbox, button, loading, store, josa } from '../ui/dom.js';
import { xyPlot, heatGrid } from '../ui/plots.js';
import { getBars, RANGE_LABEL, benchmarkNotes, noReturns } from '../data/api.js';
import { summarize, simpleReturns, drawdownSeries, drawdownTable, monthlyTable, histogram, rolling, sharpe, annualVol, monteCarloSteps, runSliced, pause, dividendCloses, startsLate, betaAlpha, periodsPerYear, mean, std, quantile } from '../lib/stats.js';
import { gbmCone, bootstrapConeSteps, coneCalibrationSteps, compareForecasters, seasonality } from '../lib/forecast.js';
import { calendarBack } from '../lib/analysis.js';
import { symbolTitle, more } from './common.js';

const RANGE_OPTS = ['1y', '2y', '5y', '10y', 'max'], RANGE_YEARS = { '1y': 1, '2y': 2, '5y': 5, '10y': 10 };
const dayKey = (t, off) => { const d = new Date((t + (off || 0)) * 1000); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
const head = (title, sub = null) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, title), sub ? h('span', { class: 'sub' }, sub) : null);
const cap = (text) => h('div', { class: 'muted' }, text);
const wide = (c) => { c.classList.add('span2'); return c; };

// 봉마다 그때까지의 최근 w 봉으로 잰 베타: 공분산 / 지수 분산
function rollingBeta(a, b, w) {
  const n = Math.min(a.length, b.length), out = new Array(n).fill(NaN);
  for (let i = w - 1; i < n; i++) {
    let sa = 0, sb = 0; for (let k = i - w + 1; k <= i; k++) { sa += a[k]; sb += b[k]; }
    const ma = sa / w, mb = sb / w; let cov = 0, vb = 0;
    for (let k = i - w + 1; k <= i; k++) { cov += (a[k] - ma) * (b[k] - mb); vb += (b[k] - mb) ** 2; }
    out[i] = vb > 0 ? cov / vb : NaN;
  }
  return out;
}

// '배당 반영'을 켠 값이 배당 때문에 정말 달라졌는지(paid)에 따라 적는 글. 배당이 없는 자산에 '배당만큼 높게 나온다'고 적지 않기 위해서다
// 종목과 지수의 수익률이 같은 기준인지. adj: 켰는지, paid: 이 기간에 이 종목에 배당이 있었는지, benchTotal: 배당을 넣은 지수인지
export function basisText({ adj, paid, benchTotal }) {
  if (!paid) return benchTotal ? '이 종목은 이 기간에 배당 기록이 없어, 같은 기준으로 견준 것입니다.' : '둘 다 배당을 넣지 않은 값입니다.';
  if (adj) return benchTotal ? '종목에도 배당을 넣었으므로, 같은 기준으로 견준 것입니다.' : '종목에는 배당을 넣고 지수에는 넣지 않았으므로, 종목의 수익률과 알파가 그만큼 높게 나옵니다.';
  return benchTotal ? "종목에는 배당을 넣지 않았으므로, 종목의 수익률과 알파가 그만큼 낮게 나옵니다. '배당 반영'을 켜면 같은 기준이 됩니다." : '둘 다 배당을 넣지 않은 값입니다.';
}
// 봉이 모자랄 때 덧붙이는 글. 기간을 늘려도 봉이 늘지 않으면(all) 늘리라고 하지 않는다
export const moreText = (all, first) => (all ? `이 종목은 받을 수 있는 시세가 ${first}부터라, 기간을 늘려도 봉이 늘지 않습니다.` : '기간을 늘리면 계산합니다.');

// 과거 수익률을 다시 뽑는 두 카드에 함께 쓰는 글. mu: 뽑은 수익률(로그)의 평균, n: 봉 수
// 정규 가정의 기본값은 평균을 0으로 두지만 재추출에는 과거의 평균이 그대로 들어간다. 적지 않으면 그만큼 오른 중앙값을 전망으로 읽게 된다
export const driftText = (mu, n) => `다시 뽑는 수익률에 최근 ${fmt.int(n)}봉의 평균(하루 ${fmt.spct(Math.exp(mu) - 1, 2)})이 들어 있어, 그동안 오른 종목은 중앙값이 지금 가격보다 높게, 내린 종목은 낮게 나옵니다. 앞으로도 그렇게 움직인다는 뜻이 아닙니다.`;

export default {
  id: 'performance', title: '성과·위험', uses: ['symbol'],
  async render(root, ctx) {
    const symbol = ctx.state.symbol, nm = ctx.nameOf(symbol), bench = ctx.benchmarkFor(symbol), hasBench = bench.symbol.toUpperCase() !== symbol.toUpperCase(), bNote = benchmarkNotes(bench), coinBench = ctx.marketOf(bench.symbol) === 'CRYPTO';
    const opt = { range: '5y', rf: 0, adj: false, ...store.get('perf', {}) }; if (!RANGE_OPTS.includes(opt.range)) opt.range = '5y'; if (!isNum(opt.rf)) opt.rf = 0;
    // 몬테카를로 기간·표본은 달력(개월·해)으로 고르고, 봉 수는 이 자료에서 그만큼의 기간에 든 봉 수로 정한다(주식 약 250봉/해, 가상자산 365봉/해)
    const mc = { runs: 10000, months: 12, sampleY: 3, seed: 42 }, fc = { method: 'gbm0', horizon: 60 };
    let alive = true, D = null, mcRun = 0, fcRun = 0;
    // 오래 걸리는 계산을 나눠서 하며 진행 정도를 적는다. 화면을 떠나거나 새로 시키면(mine 이 false) 그만두고 undefined 를 준다
    const slow = (gen, box, mine) => runSliced(gen, { alive: mine, onProgress: (p) => { if (mine()) mount(box, loading(`계산 중… ${Math.round(p * 100)}%`)); } });
    const el = Object.fromEntries(['sum', 'cum', 'month', 'roll', 'dist', 'season'].map((k) => [k, h('div', { class: 'col' })])), mcOut = h('div', { class: 'col' }), fcOut = h('div', { class: 'col' });

    // 시세와 비교 지수를 받아 같은 날짜끼리 맞춘다. 실패하면 다음 시도 때 다시 받는다.
    const fetchData = async () => {
      const [bars, bR] = await Promise.all([getBars(symbol, '1d', opt.range), hasBench ? getBars(bench.symbol, '1d', opt.range).then((v) => ({ v }), (e) => ({ e: e.message || String(e) })) : null]);
      await pause();   // 받은 값이 이미 있으면 여기까지가 화면을 만드는 일과 한 덩어리로 이어지므로 끊어 준다
      const off = bars.gmtoffset, dv = dividendCloses(bars), adjOk = !!dv, paid = dv ? dv.paid : (bars.dividends || []).length > 0, px = opt.adj && dv ? dv.c : bars.c, t = bars.t, n = px.length, more = moreText(startsLate(t, RANGE_YEARS[opt.range]), fmt.date(t[0], off));
      if (n < 30) throw new Error(`봉이 ${n}개뿐이라 통계를 낼 수 없습니다(30개 넘게 필요). ${more}`);
      const rf = (opt.rf || 0) / 100, ppy = periodsPerYear(t), ret = simpleReturns(px), own = summarize(px, t, { rf });
      let al = null; await pause();
      if (bR && bR.v) {
        const bb = bR.v, bpx = opt.adj && bb.adj && bb.adj.length === bb.c.length ? bb.adj : bb.c, m = new Map(); bb.t.forEach((tt, i) => m.set(dayKey(tt, bb.gmtoffset), bpx[i]));
        const at = [], ac = [], ab = []; t.forEach((tt, i) => { const v = m.get(dayKey(tt, off)); if (isNum(v) && isNum(px[i])) { at.push(tt); ac.push(px[i]); ab.push(v); } });
        if (at.length >= 30) { await pause(); const ra = simpleReturns(ac), rb = simpleReturns(ab); al = { t: at, c: ac, b: ab, ra, rb, stats: summarize(ab, at, { rf }), rel: betaAlpha(ra, rb, rf, periodsPerYear(at)) }; }
      }
      return { bars, off, px, t, n, rf, ppy, ret, own, al, adjOk, paid, more, redone: !!dv && dv.rebuilt, benchErr: bR && bR.e ? bR.e : null, ccy: bars.currency };
    };
    const data = () => { if (!D) { const p = fetchData(); D = p; p.catch(() => { if (D === p) D = null; }); } return D; };
    // 자료가 오면 여섯 칸이 한꺼번에 계산하지 않고 한 칸씩 차례로 하게, 칸마다 한 번 쉬고 시작한다(화면이 멈추지 않게)
    const ready = async () => { const d = await data(); await pause(); return d; };

    // ------------------------------------------------------------ 성과 요약
    const sumP = async () => {
      const d = await ready(), s = d.own, a = d.al, b = a ? a.stats : null, r = a ? a.rel : null;
      const dt = (tt, i) => (i >= 0 && i < tt.length ? fmt.date(tt[i], d.off) : '-');
      const M = [
        ['총수익률', (x) => fmt.spct(x.totalReturn, 1), '기간 첫 종가에서 마지막 종가까지'],
        ['연환산 수익률(CAGR)', (x) => fmt.spct(x.cagr, 1), '(끝 ÷ 처음)^(1 ÷ 햇수) − 1'],
        ['연 변동성', (x) => fmt.pct(x.vol, 1), '일간 수익률 표준편차 × √(연간 봉 수)'],
        ['샤프', (x) => fmt.num(x.sharpe, 2), '(평균 수익률 − 무위험) ÷ 변동성, 연율'],
        ['소르티노', (x) => fmt.num(x.sortino, 2), '샤프의 분모를 내린 날의 편차로 바꾼 것'],
        ['최대 낙폭', (x) => fmt.pct(x.maxDrawdown, 1), '그때까지의 고점 대비 가장 깊은 하락'],
        ['최대 낙폭 구간', (x, tt) => `${dt(tt, x.mddPeakIdx)} → ${dt(tt, x.mddTroughIdx)}`, '고점일 → 저점일'],
        ['최대 낙폭 회복일', (x, tt) => (x.mddRecoveryIdx >= 0 ? dt(tt, x.mddRecoveryIdx) : '아직 회복 못 함'), '고점 값을 되찾은 날'],
        ['칼마', (x) => fmt.num(x.calmar, 2), '연환산 수익률 ÷ 최대 낙폭'],
        ['하루 VaR 95%', (x) => fmt.pct(x.var95, 2), '스무 날에 하루꼴로 이보다 더 내렸다(과거 분포 기준)'],
        ['하루 CVaR 95%', (x) => fmt.pct(x.cvar95, 2), '그 나쁜 5% 날들의 평균 수익률'],
        ['왜도', (x) => fmt.num(x.skew, 2), '음수면 큰 하락 쪽 꼬리가 더 길다'],
        ['첨도(초과)', (x) => fmt.num(x.kurt, 2), '0보다 크면 정규분포보다 꼬리가 두껍다'],
        ['가장 좋은 날', (x) => fmt.spct(x.best, 2), '하루 수익률의 최댓값'],
        ['가장 나쁜 날', (x) => fmt.spct(x.worst, 2), '하루 수익률의 최솟값'],
        ['오른 날 비율', (x) => fmt.pct(x.winRate, 1), '보합인 날은 뺀 비율'],
        ['오메가', (x) => fmt.num(x.omega, 2), '오른 폭의 합 ÷ 내린 폭의 합'],
        ['꼬리 비율', (x) => fmt.num(x.tail, 2), '상위 5% 수익 ÷ 하위 5% 손실(크기)'],
        ['얼서 지수(Ulcer)', (x) => fmt.num(x.ulcer, 2), '낙폭의 깊이와 길이를 함께 본 값(%)'],
      ];
      const rows = M.map(([label, f, tip]) => ({ label, own: f(s, d.t), bench: b ? f(b, a.t) : '-', tip }));
      if (r) rows.push(
        { label: '베타', own: fmt.num(r.beta, 2), bench: '1.00', tip: `${josa(bench.name, '이/가')} 1% 움직일 때 함께 움직인 폭` },
        { label: '알파(연율)', own: fmt.spct(r.alpha, 1), bench: '-', tip: '베타로 설명되지 않는 초과 수익률' },
        { label: '결정계수 R²', own: fmt.num(r.r2, 2), bench: '-', tip: '움직임 가운데 지수로 설명되는 비율' },
        { label: '상관계수', own: fmt.num(r.corr, 2), bench: '-', tip: '일간 수익률끼리의 상관' },
        { label: '추적 오차(연)', own: fmt.pct(r.trackingError, 1), bench: '-', tip: '지수와의 수익률 차이의 변동성' },
        { label: '정보 비율', own: fmt.num(r.infoRatio, 2), bench: '-', tip: '지수 대비 초과 수익률 ÷ 추적 오차' });
      const cols = [{ key: 'label', label: '지표' }, { key: 'own', label: nm, align: 'r' }];
      if (b) cols.push({ key: 'bench', label: bench.name, align: 'r' });
      cols.push({ key: 'tip', label: '뜻', render: (x) => h('span', { class: 'muted', style: { display: 'inline-block', minWidth: '150px', whiteSpace: 'normal' } }, x.tip) });
      return [
        h('div', { class: 'stats' }, stat('총수익률', chg(s.totalReturn, 1), `연환산 ${fmt.spct(s.cagr, 1)}`), stat('연 변동성', fmt.pct(s.vol, 1), b ? `${bench.name} ${fmt.pct(b.vol, 1)}` : null), stat('샤프', fmt.num(s.sharpe, 2), `소르티노 ${fmt.num(s.sortino, 2)}`),
          stat('최대 낙폭', fmt.pct(s.maxDrawdown, 1), b ? `${bench.name} ${fmt.pct(b.maxDrawdown, 1)}` : null), stat('하루 VaR 95%', fmt.pct(s.var95, 2), `CVaR ${fmt.pct(s.cvar95, 2)}`), r ? stat('베타', fmt.num(r.beta, 2), `${bench.name} 대비${bNote.away ? ' · 믿기 어려움' : ''}`) : null),
        r && bNote.away ? warn(bNote.away) : null,
        table({ columns: cols, rows }),
        note(`${fmt.date(d.t[0], d.off)} ~ ${fmt.date(d.t[d.n - 1], d.off)} · ${fmt.int(d.n)}봉(약 ${s.years.toFixed(1)}년) · 한 해 봉 수 ${Math.round(s.ppy)} · 무위험 수익률 연 ${fmt.num(opt.rf, 1)}%${opt.rf === 0 ? '(위 칸에서 바꿀 수 있음)' : ''}. 세금·수수료·환율은 넣지 않았습니다. `,
          opt.adj ? (d.adjOk && !d.paid ? "이 기간에는 배당 기록이 없어 '배당 반영'을 켜도 값이 같습니다. " : d.adjOk ? `배당을 다시 투자했다고 본 수정 종가로 계산했습니다. ${d.redone ? '시세 출처의 수정 종가에 배당이 제대로 들어 있지 않아 배당 기록으로 다시 만들었습니다. ' : ''}` : '이 종목은 수정 종가가 없어 종가로 계산했습니다. ') : d.paid ? "배당은 넣지 않은 종가로 계산했습니다(위의 '배당 반영'을 켜면 수정 종가로 다시 계산). " : '종가로 계산했습니다. 이 기간에는 배당 기록이 없습니다. ',
          b ? `${bench.name} 열과 베타·알파 등은 두 시장이 함께 열린 ${fmt.int(a.t.length)}일만으로 계산했습니다.` : hasBench ? `비교 지수(${bench.name})를 받지 못해 상대 지표는 비웠습니다${d.benchErr ? `: ${d.benchErr}` : ''}.` : '이 자산은 비교 기준이 자기 자신이라 상대 지표(베타 등)는 내지 않습니다.'),
        b && !coinBench ? note(`비교 지수 ${bNote.dividend}입니다. `, d.ccy === 'pt' ? '' : basisText({ adj: opt.adj && d.adjOk, paid: d.paid, benchTotal: bench.total })) : null,
      ];
    };

    // ------------------------------------------------------------ 누적 수익률, 낙폭
    const cumP = async () => {
      const d = await ready(), a = d.al, t = a ? a.t : d.t, c = a ? a.c : d.px, dt = (i) => (i >= 0 ? fmt.date(d.t[i], d.off) : '-');
      const s1 = [{ name: nm, x: t, y: c.map((v) => v / c[0] - 1), color: '--s1' }], s2 = [{ name: nm, type: 'area', x: t, y: drawdownSeries(c), color: '--s1' }];
      if (a) { s1.push({ name: bench.name, x: t, y: a.b.map((v) => v / a.b[0] - 1), color: '--s2' }); s2.push({ name: bench.name, x: t, y: drawdownSeries(a.b), color: '--s2', width: 1.5 }); }
      const dd = drawdownTable(d.px, 5).map((x, i) => ({ rank: i + 1, ...x }));
      return [h('div', { class: 'grid g2' },
        h('div', { class: 'col' }, cap('누적 수익률(시작 = 0%)'), xyPlot({ height: 250, xType: 'time', off: d.off, yFormat: (v) => fmt.spct(v, 0), series: s1, hlines: [{ y: 0, dash: false, scale: false }], title: '누적 수익률' })),
        h('div', { class: 'col' }, cap('낙폭(그때까지의 고점 대비)'), xyPlot({ height: 250, xType: 'time', off: d.off, yFormat: (v) => fmt.pct(v, 0), series: s2, title: '낙폭' }))),
      table({ caption: `큰 낙폭 다섯 번(깊은 순, ${nm})`, rows: dd, empty: '낙폭이 없습니다', columns: [{ key: 'rank', label: '순위' }, { key: 'depth', label: '깊이', align: 'r', render: (x) => fmt.pct(x.depth, 1) }, { key: 'peak', label: '고점일', render: (x) => dt(x.peakIdx) }, { key: 'trough', label: '저점일', render: (x) => dt(x.troughIdx) },
        { key: 'rec', label: '회복일', render: (x) => (x.recoveryIdx >= 0 ? dt(x.recoveryIdx) : '아직 회복 못 함') }, { key: 'down', label: '고점 → 저점', align: 'r', render: (x) => `${x.troughIdx - x.peakIdx}봉` }, { key: 'len', label: '고점 → 회복', align: 'r', render: (x) => (x.recoveryIdx >= 0 ? `${x.recoveryIdx - x.peakIdx}봉` : `${d.n - 1 - x.peakIdx}봉째 진행 중`) }] }),
      a ? note('두 그림은 두 시장이 함께 열린 날만으로 그렸습니다. 낙폭 표는 종목의 모든 거래일 기준입니다.') : null];
    };

    // ------------------------------------------------------------ 월별·연도별 수익률
    const monthP = async () => {
      const d = await ready(), mt = monthlyTable(d.px, (i) => { const x = new Date((d.t[i] + d.off) * 1000); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1 }; });
      if (!mt.rows.length) return note('월별 수익률을 낼 자료가 없습니다.');
      const mx = Math.max(0.02, quantile(mt.monthly.map(Math.abs), 0.9));
      const grid = heatGrid({ rows: mt.rows.map((r) => String(r.year)), cols: Array.from({ length: 12 }, (_, i) => `${i + 1}월`), values: mt.rows.map((r) => r.months.map((v) => (v === null ? NaN : v))), format: (v) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}`, max: mx, corner: '연도',
        title: '월별 수익률(%)', cellTitle: (i, j, v) => `${mt.rows[i].year}년 ${j + 1}월: ${fmt.spct(v, 2)}` });
      return [h('div', { style: { maxHeight: '430px', overflow: 'auto' } }, grid),
      h('div', { class: 'grid g2' },
        h('div', { class: 'col' }, cap('연도별 수익률'), xyPlot({ height: 210, xType: 'category', categories: mt.rows.map((r) => String(r.year)), yFormat: (v) => fmt.spct(v, 0), series: [{ name: '연간 수익률', type: 'bar', y: mt.rows.map((r) => r.total), colors: (v) => (v >= 0 ? '--up' : '--down') }], title: '연도별 수익률' })),
        h('div', { class: 'col' }, cap('달 단위로 보면'), h('div', { class: 'stats' }, stat('가장 좋은 달', fmt.spct(mt.bestMonth, 1)), stat('가장 나쁜 달', fmt.spct(mt.worstMonth, 1)), stat('오른 달 비율', fmt.pct(mt.positiveMonths, 0), `${mt.monthly.length}개월 가운데`), stat('달 수익률의 중앙값', fmt.spct(quantile(mt.monthly, 0.5), 1), '절반의 달은 이보다 낮았다')))),
      note(`색은 ±${(mx * 100).toFixed(0)}%에서 가장 진해집니다(그보다 큰 달도 같은 진하기). 첫 달·첫 해와 이번 달·올해는 기간을 다 채우지 않은 값입니다.`)];
    };

    // ------------------------------------------------------------ 시기별로 달라진 샤프·변동성·베타
    const rollP = async () => {
      const d = await ready(), W1 = 126, W2 = 63, x = d.t.slice(1);
      if (d.ret.length < W1 + 5) return note(`이 그림을 그리려면 ${W1 + 5}봉 넘게 필요합니다(지금 ${d.ret.length}봉). ${d.more}`);
      const rs = rolling(d.ret, W1, (w) => sharpe(w, d.rf, d.ppy)); await pause(); const rv = rolling(d.ret, W2, (w) => annualVol(w, d.ppy)); await pause();
      const plots = [
        h('div', { class: 'col' }, cap(`최근 ${W1}봉으로 잰 샤프의 변화`), xyPlot({ height: 180, xType: 'time', off: d.off, yFormat: (v) => fmt.num(v, 1), series: [{ name: '샤프', x, y: rs, color: '--s1' }], hlines: [{ y: 0, dash: false }], title: `최근 ${W1}봉으로 잰 샤프의 변화` })),
        h('div', { class: 'col' }, cap(`최근 ${W2}봉으로 잰 연 변동성의 변화`), xyPlot({ height: 180, xType: 'time', off: d.off, yFormat: (v) => fmt.pct(v, 0), series: [{ name: '연 변동성', x, y: rv, color: '--s2' }], yZero: true, title: `최근 ${W2}봉으로 잰 연 변동성의 변화` }))];
      if (d.al && d.al.ra.length >= W1 + 5) plots.push(h('div', { class: 'col' }, cap(`최근 ${W1}봉으로 잰 베타의 변화(${bench.name} 대비${bNote.away ? ', 믿기 어려움' : ''})`), xyPlot({ height: 180, xType: 'time', off: d.off, yFormat: (v) => fmt.num(v, 1), series: [{ name: '베타', x: d.al.t.slice(1), y: rollingBeta(d.al.ra, d.al.rb, W1), color: '--s3' }], hlines: [{ y: 1, label: '1 = 지수와 같은 폭' }], title: `최근 ${W1}봉으로 잰 베타의 변화` })));
      else plots.push(h('div', { class: 'col' }, cap('베타의 변화'), note(hasBench ? '비교 지수와 겹치는 날이 모자라 그리지 못했습니다.' : '비교 기준이 자기 자신이라 그리지 않습니다.')));
      const mo = (w) => fmt.num((w / d.ppy) * 12, 1);
      return [h('div', { class: 'grid g3' }, plots), note(`이 자료는 한 해 약 ${Math.round(d.ppy)}봉이라 ${W1}봉은 약 ${mo(W1)}개월, ${W2}봉은 약 ${mo(W2)}개월입니다(주식은 약 반년·석 달, 하루도 쉬지 않는 가상자산은 약 넉 달·두 달). 단위가 서로 달라 그림을 따로 그렸습니다. 한 시기의 값이 다른 시기에도 이어진다는 뜻은 아닙니다.`)];
    };

    // ------------------------------------------------------------ 일간 수익률 분포
    const distP = async () => {
      const d = await ready(), r = d.ret, m = mean(r), sd = std(r), nb = Math.max(21, Math.min(61, Math.round(Math.sqrt(r.length)) | 1)), hg = histogram(r, nb);
      const centers = hg.edges.map((e) => e + hg.step / 2), normal = centers.map((c) => (r.length * hg.step * Math.exp(-0.5 * ((c - m) / sd) ** 2)) / (sd * Math.sqrt(2 * Math.PI)));
      const outside = (k) => r.filter((x) => Math.abs(x - m) > k * sd).length / r.length;
      return [xyPlot({ height: 230, xType: 'category', categories: centers.map((c) => fmt.spct(c, 1)), yFormat: (v) => fmt.num(v, 0), xLabel: '하루 수익률', yLabel: '날 수', title: '일간 수익률 분포',
        series: [{ name: '실제 날 수', type: 'bar', y: hg.counts, color: '--s1', barWidth: 0.92 }, { name: '정규분포였다면', y: normal, color: '--s2' }] }),
      h('div', { class: 'stats' }, stat('평균 ± 2σ 밖', fmt.pct(outside(2), 1), '정규분포면 4.6%'), stat('평균 ± 3σ 밖', fmt.pct(outside(3), 2), '정규분포면 0.27%'), stat('하루 표준편차 σ', fmt.pct(sd, 2), `평균 ${fmt.spct(m, 3)}`), stat('왜도 · 첨도', `${fmt.num(d.own.skew, 2)} · ${fmt.num(d.own.kurt, 2)}`, '정규분포면 0 · 0')),
      note("양 끝에서 막대가 '정규분포였다면' 선보다 높으면 큰 등락이 정규분포 가정보다 자주 나왔다는 뜻입니다. 그럴 때는 정규분포를 가정한 위험 수치가 실제 위험을 낮게 잡습니다. 위의 VaR은 정규분포가 아니라 과거 분포에서 바로 잰 값입니다.")];
    };

    // ------------------------------------------------------------ 계절성
    const seasonP = async () => {
      const d = await ready(), se = seasonality(d.t, d.px, d.off);
      const bars = (rows, title) => xyPlot({ height: 190, xType: 'category', categories: rows.map((x) => x.label), yFormat: (v) => fmt.spct(v, 1), title, series: [{ name: title, type: 'bar', y: rows.map((x) => x.mean), colors: (v) => (v >= 0 ? '--up' : '--down') }],
        tipExtra: (i) => (rows[i] ? `표본 ${rows[i].n}개 · 오른 비율 ${fmt.pct(rows[i].win, 0)} · p값(t 분포) ${fmt.num(rows[i].p, 2)}` : null) });
      const tbl = (rows, first) => table({ rows, columns: [{ key: 'label', label: first }, { key: 'n', label: '표본 수', align: 'r' }, { key: 'mean', label: '평균 수익률', align: 'r', render: (x) => fmt.spct(x.mean, 2) }, { key: 'win', label: '오른 비율', align: 'r', render: (x) => fmt.pct(x.win, 0) }, { key: 'p', label: 'p값', align: 'r', render: (x) => fmt.num(x.p, 2), title: '실제로는 아무 차이가 없는데도 우연히 이만큼 벌어질 확률. 작을수록 우연으로 보기 어렵습니다. 표본 수에 맞춘 t 분포로 계산합니다.' }] });
      const minN = Math.min(...se.months.map((x) => x.n));
      return [cap('달별 평균 월간 수익률'), bars(se.months, '달별 평균 수익률'), cap('요일별 평균 하루 수익률'), bars(se.weekdays, '요일별 평균 수익률'),
        h('details', null, h('summary', { class: 'muted' }, '표본 수와 p값 보기'), tbl(se.months, '달'), tbl(se.weekdays, '요일'),
          note('p값은 실제로는 아무 차이가 없는데도 우연히 이만큼 벌어질 확률입니다. 표본 수에 맞춘 t 분포로 계산했습니다. 달이 열두 개라, 아무 효과가 없어도 0.1보다 작은 달이 평균 한 개쯤 나옵니다.')),
        warn(`달마다 표본이 ${minN}~${Math.max(...se.months.map((x) => x.n))}개뿐입니다. 열두 달을 한꺼번에 견주면 우연히 두드러져 보이는 달이 생기기 쉽습니다.${opt.range === 'max' || startsLate(d.t, RANGE_YEARS[opt.range]) ? '' : ` 기간을 ${opt.range === '10y' ? "'전체'로" : "'10년'이나 '전체'로"} 늘려도 같은 모양인지 확인하세요.`}`)];
    };

    // ------------------------------------------------------------ 몬테카를로
    const runMc = async () => {
      const my = ++mcRun, mine = () => alive && my === mcRun;
      mount(mcOut, loading('계산 중…')); let d;
      try { d = await ready(); } catch (e) { if (mine()) mount(mcOut, note(`시세를 받지 못해 계산하지 못했습니다: ${e.message}`)); return; }
      if (noReturns(d.bars)) { if (mine()) mount(mcOut, note(SKIP)); return; }
      const iS = mc.sampleY > 0 ? calendarBack(d.t, { years: mc.sampleY }) : -1, src = iS >= 0 ? d.ret.slice(iS) : d.ret, short = mc.sampleY > 0 && iS < 0;
      const iH = calendarBack(d.t, { days: Math.round(mc.months * 365.25 / 12) }), horizon = iH >= 0 ? d.n - 1 - iH : Math.max(1, Math.round((d.ppy * mc.months) / 12));
      const r = await slow(monteCarloSteps(src, { runs: mc.runs, horizon, seed: mc.seed, points: Math.min(63, horizon) }), mcOut, mine); if (!mine()) return;
      if (!r) { mount(mcOut, note('표본이 20봉 미만이라 계산할 수 없습니다.')); return; }
      // 배당 반영이면 다시 뽑는 것이 배당을 넣은 수익률이라 결과는 앞으로의 주가가 아니라 '배당을 다시 투자한 한 주의 가치'다. 이름을 그렇게 적는다
      const total = opt.adj && d.adjOk && d.paid, what = total ? '가치' : '가격', last = d.bars.c[d.n - 1], P = (v) => fmt.price(v, d.ccy), x = r.steps, at = (ret) => P(last * (1 + ret));
      mount(mcOut, h('div', { class: 'grid g2' }, xyPlot({ height: 270, xType: 'linear', xFormat: (v) => `${Math.round(v)}봉`, xTip: (v) => `${Math.round(v)}봉 뒤`, yFormat: P, legend: true, title: total ? '몬테카를로: 배당을 다시 투자한 한 주의 가치 범위' : '몬테카를로 가격 범위',
        series: [{ name: '5~95% 범위', type: 'band', x, y: r.p95.map((v) => v * last), y0: r.p05.map((v) => v * last), color: '--s1', alpha: 0.12 }, { name: '25~75% 범위', type: 'band', x, y: r.p75.map((v) => v * last), y0: r.p25.map((v) => v * last), color: '--s1', alpha: 0.22 }, { name: '중앙값', x, y: r.p50.map((v) => v * last), color: '--s1' }],
        hlines: [{ y: last, label: `지금 ${P(last)}` }] }),
      h('div', { class: 'col' }, h('div', { class: 'stats' }, stat(`끝 ${what} · 나쁜 5%`, at(r.finalP05), fmt.spct(r.finalP05, 1)), stat(`끝 ${what} · 중앙값`, at(r.finalP50), fmt.spct(r.finalP50, 1)), stat(`끝 ${what} · 좋은 5%`, at(r.finalP95), fmt.spct(r.finalP95, 1)), stat('손실 확률', fmt.pct(r.probLoss, 0), total ? '배당을 넣어도 지금보다 낮은 경로' : '끝 가격이 지금보다 낮은 경로'),
        stat('기간 중 낙폭', fmt.pct(r.mddP50, 1), `중앙값 · 나쁜 5% ${fmt.pct(r.mddP05, 1)}`)),
      total ? warn(`'배당 반영'이 켜져 있어, 이 카드의 값은 앞으로의 주가가 아니라 지금 한 주(${P(last)})를 들고 배당이 나올 때마다 다시 투자했을 때의 가치입니다. 주가만 본 것보다 높게 나오고 손실 확률은 낮게 나옵니다. 주가 범위를 보려면 '배당 반영'을 끄세요.`) : note(`배당을 넣지 않은 가격의 범위입니다.${!opt.adj ? '' : d.adjOk ? ' 이 기간에는 배당 기록이 없어, 배당을 넣어도 값이 같습니다.' : ' 이 종목은 수정 종가가 없어 배당을 넣지 못했습니다.'}`),
      note(`${mc.sampleY > 0 ? `최근 ${mc.sampleY}년${short ? '(받은 시세가 그보다 짧아 전부)' : ''} 일간 수익률 ${fmt.int(src.length)}개` : `고른 기간 전체 일간 수익률 ${fmt.int(src.length)}개`}를 무작위로 다시 뽑아, 앞으로 ${mc.months}개월(이 자료에서 ${fmt.int(horizon)}봉${iH >= 0 ? '' : ', 한 해 봉 수로 어림'})의 경로 ${fmt.int(r.runs)}개를 만든 것입니다.`, ` ${driftText(mean(src.map((x) => Math.log(1 + x))), src.length)} 과거 분포의 재현이지 예측이 아닙니다. 날마다 따로 뽑으므로 추세와 변동성이 몰리는 성질은 반영되지 않습니다. 무작위 뽑기 번호 ${mc.seed}(번호와 입력이 같으면 결과도 같습니다).`))));
    };
    const mcCtl = h('div', { class: 'toolbar' }, field('횟수', segmented([[1000, '1,000회'], [10000, '10,000회']], mc.runs, (v) => { mc.runs = Number(v); runMc(); })), field('앞으로', segmented([[3, '3개월'], [6, '6개월'], [12, '1년']], mc.months, (v) => { mc.months = Number(v); runMc(); })),
      field('뽑을 표본', segmented([[1, '최근 1년'], [3, '최근 3년'], [0, '고른 기간 전체']], mc.sampleY, (v) => { mc.sampleY = Number(v); runMc(); })), button('다시 뽑기', () => { mc.seed = (mc.seed * 7 + 13) % 99991; runMc(); }, 'sm'));

    // ------------------------------------------------------------ 통계적 전망 범위
    const runFc = async () => {
      const my = ++fcRun, mine = () => alive && my === fcRun;
      mount(fcOut, loading('계산 중…')); let d;
      try { d = await ready(); } catch (e) { if (mine()) mount(fcOut, note(`시세를 받지 못해 계산하지 못했습니다: ${e.message}`)); return; }
      if (noReturns(d.bars)) { if (mine()) mount(fcOut, note(SKIP)); return; }
      const closes = d.bars.c, n = closes.length, H = fc.horizon, drift = fc.method === 'gbm1', boot = fc.method === 'boot', P = (v) => fmt.price(v, d.ccy), enough = n >= 252 + H + 40;
      const cone = boot ? await slow(bootstrapConeSteps(closes, H), fcOut, mine) : gbmCone(closes, H, { drift }); if (!mine()) return;
      const cal = enough ? await slow(coneCalibrationSteps(closes, H, boot ? { method: 'boot' } : { drift }), fcOut, mine) : null; if (!mine()) return;
      const back = Math.min(120, n), X = [], hist = [], B = cone.bands.map(() => []);
      for (let i = -back + 1; i <= 0; i++) { X.push(i); hist.push(closes[n - 1 + i]); B.forEach((arr, k) => arr.push(i === 0 ? cone.bands[k][0] : NaN)); }
      for (let k2 = 1; k2 <= H; k2++) { X.push(k2); hist.push(NaN); B.forEach((arr, k) => arr.push(cone.bands[k][k2])); }
      const end = X.length - 1, last = closes[n - 1], out = [], left = [], right = [];
      left.push(xyPlot({ height: 260, xType: 'linear', xFormat: (v) => (Math.round(v) === 0 ? '지금' : v > 0 ? `+${Math.round(v)}봉` : `${Math.round(v)}봉`), xTip: (v) => (v === 0 ? '지금(마지막 종가)' : v > 0 ? `${v}봉 뒤` : `${-v}봉 전`), yFormat: P, legend: true, vlines: [{ x: 0, label: '지금' }], title: '통계적 전망 범위',
        series: [{ name: '종가', x: X, y: hist, color: '--s1' }, { name: '5~95% 범위', type: 'band', x: X, y: B[4], y0: B[0], color: '--s2', alpha: 0.14 }, { name: '25~75% 범위', type: 'band', x: X, y: B[3], y0: B[1], color: '--s2', alpha: 0.26 }, { name: '중앙값', x: X, y: B[2], color: '--s2', dash: [5, 4] }] }));
      left.push(h('div', { class: 'stats' }, stat(`${H}봉 뒤 90% 범위`, `${P(B[0][end])} ~ ${P(B[4][end])}`, `${fmt.spct(B[0][end] / last - 1, 0)} ~ ${fmt.spct(B[4][end] / last - 1, 0)}`), stat(`${H}봉 뒤 50% 범위`, `${P(B[1][end])} ~ ${P(B[3][end])}`, `${fmt.spct(B[1][end] / last - 1, 0)} ~ ${fmt.spct(B[3][end] / last - 1, 0)}`),
        stat('중앙값', P(B[2][end]), fmt.spct(B[2][end] / last - 1, 1)), isNum(cone.sigma) ? stat('하루 변동성 σ', fmt.pct(cone.sigma, 2), `연율 ${fmt.pct(cone.sigma * Math.sqrt(d.ppy), 0)}`) : stat('방법', '재추출', '분포 가정 없음')));
      left.push(note(`방법: ${cone.method}. 최근 ${fmt.int(cone.nUsed)}봉의 수익률로 만든 범위입니다.${cone.nUsed < (boot ? 504 : 252) ? ` 원래는 ${boot ? 504 : 252}봉을 쓰는데 받은 시세가 그보다 짧아 있는 만큼만 썼습니다.` : ''} 과거 분포의 재현이지 예측이 아닙니다. 학습형 예측 모델이 아니라 단순한 통계 계산입니다.${fc.method === 'gbm0' ? ' 평균 수익률을 0으로 두면 변동성 때문에 중앙값은 지금 가격보다 조금 낮게 나옵니다(로그정규분포의 성질).' : ''}${boot ? ` ${driftText(cone.mu, cone.nUsed)}` : ''}`),
        note(`이 카드는 '배당 반영'과 상관없이 늘 배당을 넣지 않은 종가로 계산합니다.${opt.adj && d.adjOk && d.paid ? ' 그래서 배당을 넣은 위의 몬테카를로 카드와는 기준이 다릅니다.' : ''}`));
      // 같은 방법을 과거에 썼다면 얼마나 맞았나
      if (cal && cal.n) {
        const rows = [...cal.rows.map((x) => ({ name: x.name, nominal: x.nominal, actual: x.coverage })), { name: '5% 선 아래로 벗어남', nominal: 0.05, actual: cal.belowP05 }, { name: '95% 선 위로 벗어남', nominal: 0.05, actual: cal.aboveP95 }];
        right.push(table({ caption: `과거 ${fmt.int(cal.n)}개 시점에서 같은 방법으로 ${H}봉 뒤 범위를 냈을 때, 실제 가격이 들어간 비율`, rows, columns: [{ key: 'name', label: '범위' }, { key: 'nominal', label: '맞아야 할 비율', align: 'r', render: (x) => fmt.pct(x.nominal, 0) }, { key: 'actual', label: '실제 비율', align: 'r', render: (x) => fmt.pct(x.actual, 1) },
          { key: 'diff', label: '차이', align: 'r', render: (x) => `${x.actual - x.nominal > 0 ? '+' : ''}${((x.actual - x.nominal) * 100).toFixed(1)}%p` }] }));
        right.push(note(`'실제 비율'이 '맞아야 할 비율'에 가까울수록 범위의 너비를 믿을 만합니다. ${cal.step}봉마다 한 번씩 세었습니다.${cal.step < H ? ` 세어 본 구간이 서로 겹쳐서, 겹치지 않는 구간은 약 ${fmt.int(cal.separate)}개뿐입니다.` : ''}${cal.separate < 30 ? ' 이만큼 적으면 이 비율도 우연에 크게 흔들립니다.' : ''}`));
        if (boot) right.push(note(`점검에서는 시점마다 그때까지의 최근 ${fmt.int(cal.window)}봉을 ${fmt.int(cal.draws)}번 다시 뽑았습니다(왼쪽 그림은 ${fmt.int(cone.runs)}번).${cal.from < cal.window ? ` 앞쪽 시점은 그때까지의 봉이 모자라 ${fmt.int(cal.from)}봉부터 썼습니다.` : ''}`));
      } else right.push(note(cal ? '값이 움직이지 않은 구간뿐이라 과거 점검을 하지 못했습니다.' : `과거 점검에는 ${252 + H + 40}봉 넘게 필요합니다(지금 ${n}봉). ${d.more}`));
      out.push(h('div', { class: 'grid g2' }, h('div', { class: 'col' }, left), h('div', { class: 'col' }, right)));
      // 단순 예측 방법 비교
      const cl = closes.slice(-2520);
      if (cl.length >= 300 + H + 40) {
        const stepC = Math.max(1, Math.round((cl.length - 300 - H) / 600)), cmp = compareForecasters(cl, H, { start: 300, step: stepC });
        let upN = 0, allN = 0; for (let i = 300; i + H < cl.length; i += stepC) { if (cl[i + H] !== cl[i]) { allN++; if (cl[i + H] > cl[i]) upN++; } }
        out.push(table({ caption: `${H}봉 뒤 가격을 맞히는 단순한 방법들의 과거 오차(최근 ${fmt.int(cl.length)}봉)`, rows: cmp, sort: { key: 'mae', dir: 1 }, columns: [{ key: 'name', label: '방법' }, { key: 'n', label: '시점 수', align: 'r', render: (x) => fmt.int(x.n) }, { key: 'mae', label: '평균 오차(크기)', align: 'r', value: (x) => x.mae, render: (x) => fmt.pct(x.mae, 2) },
          { key: 'rmse', label: 'RMSE', title: '오차를 제곱해 평균한 뒤 제곱근을 낸 값. 크게 빗나간 때를 더 무겁게 봅니다.', align: 'r', value: (x) => x.rmse, render: (x) => fmt.pct(x.rmse, 2) }, { key: 'relMae', label: '기준 대비', align: 'r', value: (x) => x.relMae, render: (x) => fmt.x(x.relMae, 2), title: "'지금 가격 그대로'의 오차를 1배로 본 값. 1배보다 작아야 기준보다 낫다." }, { key: 'dirAcc', label: '방향 적중률', align: 'r', value: (x) => x.dirAcc, render: (x) => (x.dirN ? fmt.pct(x.dirAcc, 0) : '-') }] }));
        out.push(note("'기준 대비'가 1배보다 작아야 '지금 가격 그대로'보다 나은 것입니다. 단순한 방법이 기준을 이기지 못하는 일이 흔합니다. 방향 적중률도 50% 안팎이면 우연과 구별하기 어렵습니다." + (allN ? ` 같은 시점들에서 ${H}봉 뒤 가격이 실제로 오른 비율은 ${fmt.pct(upN / allN, 0)}였습니다. '늘 오른다'고만 해도 그만큼은 맞으므로 방향 적중률은 이 값과 견주어 봐야 합니다.` : '')));
      } else out.push(note(`방법 비교에는 ${300 + H + 40}봉 넘게 필요합니다(지금 ${cl.length}봉). ${d.more}`));
      mount(fcOut, out);
    };
    const fcCtl = h('div', { class: 'toolbar' }, field('방법', segmented([['gbm0', '정규 가정(평균 0)'], ['gbm1', '정규 가정(과거 평균 반영)'], ['boot', '과거 수익률 재추출(과거 평균 포함)']], fc.method, (v) => { fc.method = v; runFc(); })), field('앞으로', segmented([[20, '20봉'], [60, '60봉'], [120, '120봉']], fc.horizon, (v) => { fc.horizon = Number(v); runFc(); })));

    // 지난 종가가 끝자리에서 잘려 온 종목은 어떤 통계도 맞지 않는다. 까닭은 맨 위 칸에 한 번만 적는다
    const SKIP = "셈하지 않았습니다. 까닭은 맨 위 '성과 요약' 칸에 있습니다.", sound = (draw, first = false) => async () => { const why = noReturns((await ready()).bars); return why ? note(first ? why : SKIP) : draw(); };
    const drawAll = () => { D = null; store.set('perf', opt); fill(el.sum, sound(sumP, true)); for (const [box, draw] of [[el.cum, cumP], [el.month, monthP], [el.roll, rollP], [el.dist, distP], [el.season, seasonP]]) fill(box, sound(draw)); runMc(); runFc(); };

    root.append(
      h('div', { class: 'view-h' }, h('h2', null, '성과·위험'), h('span', { class: 'sub' }, `${symbolTitle({ name: nm, symbol })} · 고른 기간의 처음부터 끝까지 그냥 들고 있었을 때의 성과와 위험. 일봉 기준.`), more(ctx, 'targets', '예상 가격 모아 보기')),
      h('div', { class: 'toolbar' }, field('기간', select(RANGE_OPTS.map((r) => [r, RANGE_LABEL[r]]), opt.range, (v) => { opt.range = v; drawAll(); })), field('무위험 수익률(연 %)', numInput(opt.rf, (v) => { opt.rf = Math.max(0, Math.min(20, v)); drawAll(); }, { min: 0, max: 20, step: 0.1, width: 76 })),
        checkbox('배당 반영(수정 종가)', opt.adj, (v) => { opt.adj = v; drawAll(); }), hasBench ? h('span', { class: 'muted' }, `비교 지수: ${bench.name} (${bench.symbol})`) : null),
      h('div', { class: 'grid g2' },
        wide(card(head('성과 요약', '사서 보유 기준'), el.sum)), wide(card(head('누적 수익률과 낙폭'), el.cum)), wide(card(head('월별·연도별 수익률'), el.month)), wide(card(head('시기별 샤프·변동성·베타', '때에 따라 얼마나 달라졌나'), el.roll)),
        card(head('일간 수익률 분포', '정규분포와 견주기'), el.dist), card(head('계절성', '달·요일별 평균'), el.season),
        wide(card(head('몬테카를로', '과거 수익률을 다시 뽑아 만든 범위'), mcCtl, mcOut)), wide(card(head('통계적 전망 범위', '앞으로 얼마나 벌어질 수 있는지를 통계로 어림한 것'), fcCtl, fcOut))));
    drawAll();
    return () => { alive = false; };
  },
};
