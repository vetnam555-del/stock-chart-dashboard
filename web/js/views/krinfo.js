// 한국 상장 종목의 요약(시가총액·배수·증권사 목표가), 투자자별 순매수, 실적과 증권사 추정치.
// 자료는 네이버 금융 모바일 화면이 쓰는 주소(비공식)에서 받는다. 가치평가 보기에 카드로 끼워 넣는다.
import { h, card, note, warn, button, table, fill, kv, fmt, stat, chg, isNum, segmented, rgba, cssVar } from '../ui/dom.js';
import { xyPlot } from '../ui/plots.js';
import { apiGet, getKrSummary, getBars } from '../data/api.js';
import { INVESTORS, cumulativeFlows, flowWindow, streak, growthRows, upside, recommWord, rangePos, commonSymbol, dividendBasis, flatPeers } from '../lib/krinfo.js';
import { riskLens } from '../lib/analysis.js';
import { keepOpen } from './common.js';

const head = (t, sub) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, t), sub ? h('span', { class: 'sub' }, sub) : null);
const won = (v) => (isNum(v) ? `${fmt.compact(v)}원` : '-');
const qty = (v) => (isNum(v) ? `${v > 0 ? '+' : ''}${fmt.compact(v, 1)}주` : '-');
const pctText = (v, d = 2) => (isNum(v) ? `${fmt.num(v, d)}%` : '-');
const COLOR = { foreign: '--s1', organ: '--s2', individual: '--s3' };
const AMOUNT_ROWS = ['매출액', '영업이익', '당기순이익', '지배주주순이익', '비지배주주순이익'];   // 억 원
const WON_ROWS = ['EPS', 'BPS', '주당배당금'];   // 원

// hi: 차트 일봉의 최근 1년 장중 고가(모르면 NaN). 네이버의 52주 고가와 다르면 함께 적는다
// px: 위쪽 시세 줄과 같은 현재가(Yahoo). 못 받았으면 네이버 금융의 최근 종가를 쓰고 그렇게 적는다
function summaryBody(d, px, ctx, sym, hi = NaN) {
  const last = d.flows.length ? d.flows[d.flows.length - 1] : null, own = isNum(px), price = own ? px : last && isNum(last.close) ? last.close : NaN;
  const pos = rangePos(price, d.low52, d.high52), c = d.consensus, up = c ? upside(c.targetMean, price) : NaN, out = [], pref = d.kind !== 'etf' ? commonSymbol(sym) : null, dv = dividendBasis(d.dividend, d.finance && d.finance.quarter), dBasis = d.dividendBasis ? d.dividendBasis.replace(/\.$/, '') : '';
  if (d.kind === 'etf' && d.etf) {
    out.push(h('div', { class: 'stats' }, stat('시가총액', won(d.marketCap)), stat('순자산총액', won(d.etf.totalNav)), stat('1좌당 순자산(NAV)', isNum(d.etf.nav) ? `${fmt.num(d.etf.nav, 2)}원` : '-'),
      stat('괴리율', isNum(d.etf.gapPct) ? `${d.etf.gapPct > 0 ? '+' : ''}${fmt.num(d.etf.gapPct, 2)}%` : '-', '시장 가격이 순자산보다 높으면 +'), stat('총보수', pctText(d.etf.feePct), '한 해 기준'), stat('분배율', pctText(d.etf.dividendYieldPct), '최근 12개월')),
    note(`운용사: ${d.etf.issuer || '-'} · 상장지수펀드(ETF)라서 회사 실적과 증권사 목표가는 없습니다.`));
  } else {
    out.push(h('div', { class: 'stats' }, stat('시가총액', won(d.marketCap), pref ? '이 우선주만의 값' : null), stat('PER', fmt.x(d.per, 2), [d.basis ? `${d.basis.replace(/\.$/, '')} 까지 최근 4분기` : '', d.eps <= 0 ? `적자(주당 ${fmt.int(d.eps)}원)라 PER을 내지 않음` : ''].filter(Boolean).join(' · ') || null), stat('추정 PER', fmt.x(d.estPer, 2), isNum(d.estEps) ? `추정 주당순이익 ${fmt.int(d.estEps)}원` : null),
      stat('PBR', fmt.x(d.pbr, 2), isNum(d.bps) ? `주당순자산 ${fmt.int(d.bps)}원` : null), stat('배당수익률', pctText(d.dividendYieldPct), isNum(d.dividend) ? `주당 ${fmt.int(d.dividend)}원${dv.sum4 ? ' · 최근 4분기 합계' : dBasis ? ` · 네이버 표기 기준 ${dBasis}` : ''}${dv.big ? ` (${dv.big.period.replace(/\.$/, '')} 한 분기에 ${fmt.int(dv.big.value)}원)` : ''}` : null),
      stat('외국인 소진율', pctText(d.foreignRatePct), '외국인이 가질 수 있는 한도 가운데 가진 비율'), stat('52주 범위', isNum(d.low52) && isNum(d.high52) ? `${fmt.int(d.low52)} ~ ${fmt.int(d.high52)}` : '-', [isNum(pos) ? `지금은 아래에서 ${fmt.pct(pos, 0)} 자리` : '', isNum(hi) && isNum(d.high52) && Math.abs(d.high52 / hi - 1) > 0.002 ? `차트 일봉의 최고는 ${fmt.int(hi)}` : ''].filter(Boolean).join(' · ') || null)));
    if (c && isNum(c.targetMean)) {
      out.push(h('div', { class: 'stats' }, stat(pref ? '보통주의 증권사 목표가 평균' : '증권사 목표가 평균', `${fmt.int(c.targetMean)}원`, pref ? '이 우선주의 목표가가 아닙니다' : isNum(up) ? h('span', null, `${own ? '현재가' : '네이버 금융의 최근 종가'} ${fmt.int(price)}원 대비 `, chg(up, 1)) : null),
        stat(pref ? '보통주의 증권사 투자의견 평균' : '증권사 투자의견 평균', isNum(c.recommMean) ? `${fmt.num(c.recommMean, 2)} / 5` : '-', isNum(c.recommMean) ? `"${recommWord(c.recommMean)}" 쪽 (네이버 표기: 3 중립 · 4 매수 · 5 적극 매수)` : null), stat('집계 기준일', c.date || '-')),
      pref ? warn('네이버 금융은 우선주에도 보통주의 목표가와 투자의견을 보여 줍니다. 우선주 주가와 견주면 큰 차이가 나는 것이 당연하므로 현재가와의 차이는 적지 않았습니다.') : null,
      note('목표가와 투자의견은 증권사들이 낸 값을 네이버 금융이 평균한 것입니다. 이 도구의 의견이 아니고, 사거나 팔라는 뜻도 아닙니다. 목표가가 실제 주가와 맞는다는 보장은 없습니다.'));
    } else out.push(note('증권사 목표가 집계가 없는 종목입니다.'));
  }
  if (d.research && d.research.length) out.push(h('div', { class: 'muted', style: { marginTop: '4px' } }, '최근 증권사 보고서 제목'),
    table({ rows: d.research, columns: [{ key: 'date', label: '날짜' }, { key: 'broker', label: '증권사' }, { key: 'title', label: '제목', render: (r) => h('span', { style: { whiteSpace: 'normal' } }, r.title) }] }));
  const flat = flatPeers(d.peers);
  if (d.peers && d.peers.length) out.push(h('div', { class: 'muted', style: { marginTop: '4px' } }, d.kind === 'etf' ? '네이버 금융이 함께 보여 주는 다른 ETF(담은 자산은 서로 다를 수 있습니다)' : '네이버 금융이 같은 업종으로 묶은 종목'),
    table({ rows: d.peers, sort: { key: 'cap', dir: -1 }, onRow: (r) => { if (r.symbol) ctx.go('valuation', r.symbol); }, columns: [{ key: 'name', label: '종목', render: (r) => h('span', null, r.name, ' ', h('span', { class: 'muted' }, r.symbol || r.code)) },
      { key: 'cap', label: '시가총액', align: 'r', value: (r) => r.marketCap, render: (r) => won(r.marketCap) }, { key: 'close', label: '종가', align: 'r', value: (r) => r.close, render: (r) => fmt.int(r.close) },
      { key: 'chg', label: '등락', align: 'r', value: (r) => (flat ? NaN : r.changePct), render: (r) => (flat ? '-' : chg(isNum(r.changePct) ? r.changePct / 100 : NaN)) }] }),
    flat ? note('등락이 모두 0으로 와서 비웠습니다. 네이버 금융은 장이 열리기 전에 등락을 0으로 되돌려 놓습니다. 종가는 직전 거래일의 값입니다.') : null);
  out.push(note(`출처: ${d.source}. 값은 네이버 금융이 계산해 보여 주는 그대로입니다. 받은 때 ${fmt.ago(d.fetchedAt)}.`),
    note('위쪽 "한 줄 요약"과 숫자가 다를 수 있습니다. 위는 Yahoo 재무제표의 주식 수에 현재가를 곱해 계산한 값이고, 여기는 네이버 금융이 이 종목의 주식만 세어 적은 값입니다. Yahoo의 주식 수에는 우선주가 들어 있거나 자기주식이 빠져 있기도 합니다. PER·PBR은 기준 기간도 다를 수 있습니다. 배당수익률은 나누는 주가의 날짜와 배당을 세는 기간이 달라 조금 다를 수 있고, 52주 범위는 네이버 금융이 적은 값이라 차트 일봉의 최고·최저와 다를 수 있습니다.'));
  if (pref) out.push(note('우선주는 Yahoo의 주식 수(보통주와 우선주를 더한 회사 전체)와 네이버 금융의 주식 수(이 우선주만)가 몇 배씩 다릅니다. 그래서 위쪽 "한 줄 요약"의 시가총액 칸에는 네이버 금융의 값을 씁니다.'));
  return out;
}

// 일부만 실패한 것은 답이 성공으로 오므로 칸의 '다시 시도'가 나오지 않는다. 그 칸만 다시 받는 단추를 붙인다
const lostNote = (text, why, again) => note(`${text}${why ? ` (${why})` : ''}. `, button('다시 받기', again, 'xs'));
function flowBody(d, again) {
  const F = d.flows || [];
  if (F.length < 2) return d.errors && d.errors.flows ? lostNote('투자자별 순매수 자료를 받지 못했습니다', d.errors.flows, again) : note('이 종목은 출처에 투자자별 순매수 자료가 없습니다.');
  const cum = cumulativeFlows(F), wins = [5, 20, 60].map((n) => flowWindow(F, n)), last = F[F.length - 1];
  const rows = INVESTORS.map(([k, name]) => { const s = streak(F, k); return { k, name, w: wins.map((w) => w[k]), s }; });
  const residual = INVESTORS.reduce((a, [k]) => a + (isNum(last[k]) ? last[k] : 0), 0);
  return [
    table({ caption: `순매수 합계 (${wins[2].from} ~ ${wins[2].to}, ${F.length}거래일)`, rows, columns: [
      { key: 'name', label: '투자자', render: (r) => h('span', null, h('i', { class: 'sw', style: { background: `var(${COLOR[r.k]})`, display: 'inline-block', width: '9px', height: '9px', borderRadius: '2px', marginRight: '6px' }, 'aria-hidden': 'true' }), r.name) },
      { key: 'd5', label: '최근 5거래일', align: 'r', render: (r) => qty(r.w[0].qty) }, { key: 'd20', label: '20거래일', align: 'r', render: (r) => qty(r.w[1].qty) }, { key: 'd60', label: `${wins[2].days}거래일`, align: 'r', render: (r) => qty(r.w[2].qty) },
      { key: 'amt', label: `${wins[2].days}거래일 어림 금액`, align: 'r', title: '날마다 순매수 수량에 그날 종가를 곱해 더한 값', render: (r) => (isNum(r.w[2].amount) ? `${r.w[2].amount > 0 ? '+' : ''}${fmt.compact(r.w[2].amount)}원` : '-') },
      { key: 'streak', label: '이어지는 흐름', render: (r) => (r.s.days ? `${r.s.days}거래일 연속 ${r.s.dir > 0 ? '순매수' : '순매도'}` : '-') }] }),
    xyPlot({ height: 230, xType: 'time', title: '누적 순매수 수량(주)', legend: true, yFormat: (v) => fmt.compact(v, 0), hlines: [{ y: 0 }],
      series: INVESTORS.map(([k, name]) => ({ name, color: COLOR[k], x: cum.t, y: cum[k] })) }),
    xyPlot({ height: 150, xType: 'time', title: '외국인 보유율(%)', yFormat: (v) => `${fmt.num(v, 2)}%`, series: [{ name: '외국인 보유율', color: COLOR.foreign, x: cum.t, y: F.map((r) => r.foreignHoldPct) }] }),
    table({ rows: [...F].reverse(), maxHeight: 280, columns: [{ key: 'date', label: '날짜' }, { key: 'close', label: '종가', align: 'r', render: (r) => fmt.int(r.close) },
      ...INVESTORS.map(([k, name]) => ({ key: k, label: name, align: 'r', value: (r) => r[k], render: (r) => (isNum(r[k]) ? `${r[k] > 0 ? '+' : ''}${fmt.int(r[k])}` : '-') })),
      { key: 'foreignHoldPct', label: '외국인 보유율', align: 'r', value: (r) => r.foreignHoldPct, render: (r) => pctText(r.foreignHoldPct) }] }),
    note(`단위는 주(株)이고 +는 순매수, -는 순매도입니다. 누적 그림은 ${F[0].date}을 0으로 놓고 더한 값입니다. 세 투자자를 더해도 0이 되지 않는 것은 이 셋에 들지 않는 투자자(기타 법인 등)가 있기 때문으로 보입니다(마지막 날 합계 ${residual > 0 ? '+' : ''}${fmt.int(residual)}주). 어림 금액은 날마다 수량에 종가를 곱한 값이라 실제 거래 금액과 다릅니다. 장중에는 그날 값이 비어 있거나 바뀔 수 있습니다.`),
    note('미국 종목의 "기관 보유"(분기마다 내는 보유 보고)와 달리, 이 자료는 날마다 누가 순매수했는지를 보여 줍니다. 한국 종목의 기관별 보유 목록은 인증키(API 키) 없이 받을 수 있는 출처가 없어 넣지 못했습니다.'),
    note('이 표의 종가와 어림 금액은 네이버 금융의 값이고, 차트와 시세 줄의 종가는 Yahoo Finance 값입니다. 같은 날이라도 조금 다를 수 있습니다. 어느 쪽이 맞는지는 이 화면에서 가리지 않습니다.')];
}

function earnBody(d, st, redraw, sym, again) {
  if (d.kind === 'etf') return note('상장지수펀드(ETF)는 회사 실적 자료가 없습니다.');
  const fin = d.finance && d.finance[st.mode], errs = d.errors || {}, has = (m) => !!(d.finance && d.finance[m] && (d.finance[m].periods || []).length), pickMode = () => segmented([['annual', '연간'], ['quarter', '분기']], st.mode, (v) => { st.mode = v; redraw(); });
  if (!has('annual') && !has('quarter') && !errs.annual && !errs.quarter) return note('이 종목은 출처에 실적 자료가 없습니다.');
  if (!has(st.mode)) return [h('div', { class: 'row' }, pickMode()), errs[st.mode] ? lostNote('실적 자료를 받지 못했습니다', errs[st.mode], again) : note(`이 종목은 출처에 ${st.mode === 'annual' ? '연간' : '분기'} 실적 자료가 없습니다.`)];
  const lag = st.mode === 'annual' ? 1 : 4, cats = fin.periods.map((p) => `${p.title}${p.est ? ' 추정' : ''}`), rowOf = (t) => fin.rows.find((r) => r.title === t);
  const bars = [['매출액', '--s1'], ['영업이익', '--s2'], ['당기순이익', '--s3']].filter(([t]) => rowOf(t));
  const est = fin.periods.map((p) => p.est), anyEst = est.some(Boolean);
  const lines = [], pref = commonSymbol(sym), rate = (word, v) => (word ? h('b', null, word) : chg(v, 1));
  for (const [t] of bars) for (const g of growthRows(fin, t, lag).filter((x) => x.est && isNum(x.value)))
    lines.push(h('li', null, `${g.period} 추정 ${t} ${fmt.compact(g.value * 1e8)}원`, g.yoyTurn || isNum(g.yoy) ? [' · 한 해 전 대비 ', rate(g.yoyTurn, g.yoy)] : null, st.mode === 'quarter' && (g.prevTurn || isNum(g.prev)) ? [' · 앞 분기 대비 ', rate(g.prevTurn, g.prev)] : null));
  const cell = (r, i) => { const v = r.values[i]; if (!isNum(v)) return '-'; if (v < 0 && /^PER/.test(r.title)) return '적자'; return AMOUNT_ROWS.includes(r.title) || WON_ROWS.includes(r.title) ? fmt.int(v) : fmt.num(v, 2); };
  const unit = (t) => (AMOUNT_ROWS.includes(t) ? '억 원' : WON_ROWS.includes(t) ? '원' : /PER|PBR/.test(t) ? '배' : '%');
  return [
    h('div', { class: 'row' }, pickMode(), anyEst ? h('span', { class: 'muted' }, '옅은 막대와 "추정" 열은 증권사 추정치 평균이며 실제 실적이 아닙니다') : null),
    xyPlot({ height: 220, xType: 'category', categories: cats, yFormat: (v) => fmt.compact(v * 1e8, 0), title: `${st.mode === 'annual' ? '연간' : '분기'} 매출·영업이익·순이익 (원)`,
      series: bars.map(([t, color]) => ({ name: t, type: 'bar', color, y: rowOf(t).values, colors: (v, i) => (est[i] ? rgba(cssVar(color), 0.42) : color) })) }),
    lines.length ? h('ul', { style: { margin: '2px 0', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '3px' } }, lines) : null,
    table({ rows: fin.rows, maxHeight: 420, columns: [{ key: 'title', label: '항목', render: (r) => h('span', null, r.title, ' ', h('span', { class: 'muted' }, `${unit(r.title)}${pref && /PER|PBR|배당수익률/.test(r.title) ? ' · 보통주 주가 기준' : ''}`)) },
      ...fin.periods.map((p, i) => ({ key: `p${i}`, label: `${p.title}${p.est ? ' 추정' : ''}`, align: 'r', render: (r) => (p.est ? h('span', { class: 'muted' }, cell(r, i)) : cell(r, i)) }))] }),
    note('금액은 억 원, 주당 값은 원, 비율은 %입니다. 네이버 금융이 보여 주는 요약 재무를 그대로 옮겼습니다. 추정치는 증권사들이 낸 값의 평균이라 바뀔 수 있고, 추정한 증권사 수는 이 출처에 없습니다. 실적 발표 예정일도 이 출처에 없습니다.')];
}

// 가치평가 보기에 넣을 카드 세 장(cards)과, 현재가가 드는 첫 카드를 다시 그리는 함수(redraw)를 돌려준다.
export function krCards(ctx) {
  const sym = ctx.state.symbol, el = { sum: h('div', { class: 'col' }), flow: h('div', { class: 'col' }), earn: h('div', { class: 'col' }) }, st = { mode: 'annual' };
  const load = () => getKrSummary(sym);   // 칸마다 '다시 시도'를 누르면 실패한 것만 새로 받는다(성공한 답은 api.js 가 나눠 준다)
  const again = async () => { await apiGet('kr/summary', { symbol: sym }, { force: true }).catch(() => {}); for (const [box, go] of [[el.sum, drawSum], [el.flow, drawFlow], [el.earn, drawEarn]]) keepOpen(box, go); }, drawFlow = () => fill(el.flow, async () => flowBody(await load(), again));
  const drawEarn = () => fill(el.earn, async () => earnBody(await load(), st, drawEarn, sym, again));
  // 현재가와 1년 고가는 이 보기가 이미 받은 5년 일봉에서 읽는다(요청이 늘지 않고, 위쪽 카드와 같은 값이다)
  const px = () => getBars(sym, '1d', '5y').then((b) => ({ last: b.c.filter(isNum).pop(), hi: riskLens(b, null).hi }), () => ({ last: NaN, hi: NaN }));
  const drawSum = () => fill(el.sum, async () => { const [d, p] = await Promise.all([load(), px()]); return summaryBody(d, p.last, ctx, sym, p.hi); });
  drawSum();
  drawFlow();
  drawEarn();
  return { redraw: drawSum, cards: [card(head('한국 종목 요약', '시가총액·배수·증권사 목표가 · 네이버 금융'), el.sum), card(head('투자자별 순매수', '외국인·기관·개인이 날마다 얼마나 샀는지 · 최근 60거래일 · 네이버 금융'), el.flow),
    card(head('실적과 증권사 추정치', '연간·분기 요약 재무와 앞으로의 추정 · 네이버 금융'), el.earn)] };
}
