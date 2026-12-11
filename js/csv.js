import { clearCandles, renderCandles } from './lib/ohlcplot.js';
import { dailyMetricRows, analyzePriceCsv, BASES, checkEquityContext, checkSize, closePlot, CURRENCIES, decodePriceBytes, equityContext, parsePastedPriceTable, parsePriceCsv, ZONES } from './lib/pricecsv.js';

const by = (id) => document.getElementById(id), form = by('csv-form');
const text = (id, s) => { by(id).textContent = s; };
const addOption = (id, value, label) => { const opt = document.createElement('option'); opt.value = value; opt.textContent = label; by(id).append(opt); };
for (const c of CURRENCIES) addOption('currency', c, c);
for (const [z, label] of ZONES) if (z !== 'other') addOption('zone', z, label);
const params=new URLSearchParams(location.search), context=equityContext(params);
// 이 사이트의 분석 탭에 들어있을 때도 입력·원시값·결과를 부모에 전달하지 않는다. CSS 높이만 같은 출처로 알린다.
if(params.get('panel')==='desk' && window.parent!==window) {
  const html=document.documentElement, main=document.querySelector('main');
  html.classList.add('in-desk'); html.dataset.deskTheme=params.get('theme')==='light'?'light':'dark';
  const notify=()=>{const h=Math.ceil(main.getBoundingClientRect().height)+2;if(h>=100&&h<=20000)window.parent.postMessage({type:'stockdesk:local-height:v1',height:h},location.origin);};
  window.addEventListener('message',evt=>{if(evt.origin===location.origin&&evt.source===window.parent&&evt.data?.type==='stockdesk:local-theme:v1'&&['light','dark'].includes(evt.data.theme))html.dataset.deskTheme=evt.data.theme;});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(notify).observe(main);window.addEventListener('resize',notify);window.addEventListener('load',notify);notify();
}
if (context) {
  by('selection').hidden = false;
  if (context.error) { text('selection-title', '선택한 종목을 확인하세요'); text('selection-note', context.error); }
  else {
    // URL의 이름은 참고용으로만 표시한다. 가격·추이를 불러오거나 종목 식별 기준으로 사용하지 않는다.
    text('selection-title', `${context.name ? context.name + ' · ' : ''}${context.symbol} · ${context.market === 'KR' ? '한국' : '미국'} 주식`);
    const back=by('csv-back');if(back){back.href='./#/backtest/'+encodeURIComponent(context.market==='US'&&context.exchange?context.exchange+':'+context.symbol.replace('-','.'):context.symbol);back.textContent='선택한 종목으로 돌아가기';}
    text('selection-note', '선택한 종목의 통화와 거래소 시간대를 채웠습니다. 종목코드 열이 있으면 입력 자료와 대조합니다. 가격은 직접 제공한 자료만 씁니다.');
    text('confirm-label', `사용 권한이 있는 ${context.symbol} 일봉이며, 통화와 가격 기준을 확인했습니다.`);
    for (const [id, val] of [['currency', context.currency], ['zone', context.zone]]) {
      const select = by(id); for (const opt of select.options) opt.defaultSelected = opt.value === val; select.value = val;
    }
  }
}
const printNum = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 8 }), percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 2 });
function facts(id, pairs) {
  const frag = document.createDocumentFragment();
  for (const [key, value] of pairs) { const group = document.createElement('div'), term = document.createElement('dt'), def = document.createElement('dd'); term.textContent = key; def.textContent = value; group.append(term, def); frag.append(group); }
  by(id).replaceChildren(frag);
}
let version = 0;
function clear() {
  version++; by('analyze').disabled = !!context?.error; by('result').hidden = true; by('metrics').hidden=true; by('chart').hidden = true;
  for (const id of ['identity', 'dates', 'prices', 'daily-readings', 'study', 'notices', 'price-empty', 'study-note', 'chart-caption', 'plot-desc', 'from', 'to', 'status', 'error']) text(id, '');
  by('line').setAttribute('points', ''); clearCandles(by('candles'));
}
function render(source, a, inputLabel) {
  const rows = a.rows, n = rows.length, first = rows[0], end = rows[n - 1];
  const px = (v) => `${printNum.format(v)} ${a.currency}`;
  const selected = context ? `${context.symbol} (${source.symbol ? '자료의 종목코드 일치' : '종목코드 열 없음, 사용자 확인'})` : source.symbol || '종목코드 열 없음';
  text('identity', `${selected} · ${a.currency} · ${BASES.get(a.basis)}(사용자 확인) · ${ZONES.get(a.zone)} 기준`);
  facts('dates', [['입력 형식', `${inputLabel} · ${source.format}`], ['자료 마지막 날짜', a.lastFileDate], ['분석 마지막 날짜', end ? end.date : '확정 봉 없음'], ['분석 봉 수 / 입력 봉 수', `${n.toLocaleString('ko-KR')} / ${a.count.toLocaleString('ko-KR')}`]]);
  const notes = [source.order === 'asc' ? '날짜가 오래된 순서입니다.' : source.order === 'desc' ? '역순 자료를 오래된 날짜부터 정렬했습니다.' : '날짜 순서가 섞여 있어 오래된 순으로 정렬했습니다.',
    `${a.cutoff}보다 앞선 날짜만 분석했습니다(제외 ${a.excluded}봉).`, '거래일 누락·휴장·기업행동은 확인할 수 없습니다. 없는 날의 가격은 채우지 않습니다.'];
  if (end) { const age = Math.round((Date.parse(a.cutoff + 'T00:00:00Z') / 1000 - end.t) / 86400); if (age >= 7) notes.unshift(`분석 마지막 봉은 ${end.date}로, 기준일보다 ${age}일 전입니다. 현재 시세가 아닙니다.`); }
  if (source.hasAdj) notes.push(a.basis === 'raw' ? '별도 Adj Close(수정종가)는 사용하지 않았습니다. 가격 계산에는 원주가 OHLC만 썼습니다.' : 'Adj Close와 Close가 모든 행에서 일치합니다. 계산에는 OHLC 네 열만 사용했고, 보정 이력을 확인한 것은 아닙니다.');
  if (source.ignored.length) notes.push(`계산에서 제외한 부가 열: ${source.ignored.join(', ')}.`);
  if (a.gap) notes.push(`가장 긴 공백: ${a.gap.from}부터 ${a.gap.to}까지 ${a.gap.days}일 간격입니다.`);
  if (a.zeroVolume) notes.push(`거래량이 0인 봉이 ${a.zeroVolume}개 있습니다.`);
  if (a.basis === 'raw') notes.push('분할·병합·배당락이 원주가 변동과 낙폭에 포함될 수 있습니다.');
  else notes.push('네 가격을 제공처가 같은 기준으로 보정했다고 보고, 추가 보정하지 않습니다.');
  if(a.rawStep)notes.push(a.rawStep+' 원주가가 크게 단절돼 가격 변화와 지표가 기업행동 영향을 받을 수 있습니다. 자산 수익률로 읽지 마세요.');
  text('notices', notes.join(' '));
  facts('daily-readings',dailyMetricRows(rows,a.currency));by('metrics').hidden=!n;
  renderCandles(by('candles'), rows, a.currency);
  const chart = closePlot(rows);
  if (chart) {
    text('chart-caption', `종가 범위 ${px(chart.min)} ~ ${px(chart.max)}. 가로축은 관측한 봉 순서입니다.`);
    text('plot-desc', `${first.date} ${px(first.close)}에서 ${end.date} ${px(end.close)}까지. 최저 ${px(chart.min)}, 최고 ${px(chart.max)}.`);
    by('line').setAttribute('points', chart.points); text('from', first.date); text('to', end.date); by('chart').hidden = false;
  }
  text('price-empty', n === 0 ? '분석할 확정 일봉이 없습니다. 과거 거래일이 포함된 파일을 선택하세요.' : n === 1 ? '확정 봉이 하나뿐이라 종가 선 그래프·기간 변동·최대낙폭은 계산하지 않았습니다.' : '기간 변동은 첫 종가 대비 마지막 종가의 변화입니다. 최대낙폭은 앞선 종가 고점에서 이후 종가까지의 가장 큰 하락입니다.');
  const values = n ? [['마지막 종가', px(end.close)]] : [];
  if (n >= 2) { values.push(['기간 종가 변동', percent.format(a.change)], ['종가 최대낙폭', percent.format(a.dd.mdd)]); if (a.dd.mdd < 0) values.push(['낙폭 고점 / 저점 날짜', `${rows[a.dd.peakIdx].date} / ${rows[a.dd.troughIdx].date}`]); }
  facts('prices', values);
  if (!a.study) text('study-note', a.reason);
  else {
    const s = a.study;
    text('study-note', `모의 비교 기간 ${s.start} ~ ${s.end} (${s.bars}봉). 단순 보유 진입은 ${s.firstOpen} 시가입니다. 편도 수수료 ${a.feeBps / 100}%, 슬리피지 ${a.slipBps / 100}%, 매도 거래세 ${printNum.format(a.taxBps / 100)}%. 단순 보유와 마지막 미청산분에는 매도 비용이 없습니다.`);
    facts('study', [['전략 모의 변동', s.entries ? percent.format(s.ret) : '진입 없음 (현금 유지)'], ['같은 기간 단순 보유', percent.format(s.hold)], ['거래 내역', `청산 ${s.closed}건 · 마지막 보유 ${s.open ? 1 : 0}건`]]);
  }
  by('result').hidden = false; text('status', `${inputLabel}에서 확정 일봉 ${n}개를 확인했습니다.`); by('result-head').focus();
}
function setInputMode(paste) {
  by('file-panel').hidden = paste; by('paste-panel').hidden = !paste;
  const file = by('file'), table = by('table-paste'); file.required = !paste; file.disabled = paste; table.required = paste; table.disabled = !paste;
  if (paste) file.value = ''; else table.value = '';
}
function changed(e) {
  clear();
  if (e.target === by('use-file') || e.target === by('use-paste')) setInputMode(by('use-paste').checked);
  if (e.target !== by('confirm')) by('confirm').checked = false;
}
form.addEventListener('input', changed); form.addEventListener('change', changed);
form.addEventListener('reset', () => { clear(); setInputMode(false); text('status', '입력 자료와 결과를 지웠습니다.'); });
form.addEventListener('invalid', (e) => { clear(); if (by('costs').contains(e.target)) by('costs').open = true; }, true);
window.addEventListener('pagehide', () => { form.reset(); clear(); });
form.addEventListener('submit', async (event) => {
  event.preventDefault(); clear(); const token = version;
  const paste = by('use-paste').checked, inputs = { currency: by('currency').value, basis: by('basis').value, zone: by('zone').value, feePct: by('fee').value, slipPct: by('slip').value, taxPct: by('tax').value };
  try {
    checkEquityContext(context, null, inputs);
    if (!by('confirm').checked) throw new Error('사용 권한이 있는 한 종목의 일봉인지 확인하고 확인란을 체크하세요.');
    let source, inputLabel; by('analyze').disabled = true;
    if (paste) { source = parsePastedPriceTable(by('table-paste').value); inputLabel = '붙여넣은 표'; }
    else {
      const file = by('file').files[0]; if (!file || !/\.(csv|tsv)$/i.test(file.name)) throw new Error('확장자가 .csv 또는 .tsv인 UTF-8·CP949 파일을 선택하세요.');
      checkSize(file.size); text('status', '기기에서 파일을 읽고 있습니다.');
      const bytes = await file.arrayBuffer(); if (token !== version) return;
      const { text: decoded, encoding } = decodePriceBytes(bytes); source = parsePriceCsv(decoded); inputLabel = `파일 (${encoding})`;
    }
    checkEquityContext(context, source.symbol, inputs); render(source, analyzePriceCsv(source, inputs), inputLabel);
  } catch (e) { if (token === version) { clear(); text('error', e instanceof Error && e.name === 'Error' ? e.message : '자료를 읽지 못했습니다. 접근 권한과 입력 형식을 확인하세요.'); } }
  finally { if (token === version) by('analyze').disabled = !!context?.error; }
});
setInputMode(false); clear();
