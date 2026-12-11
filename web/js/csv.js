import { analyzePriceCsv, BASES, checkSize, closePlot, CURRENCIES, decodePriceBytes, parsePriceCsv, ZONES } from './lib/pricecsv.js';

const by = (id) => document.getElementById(id), form = by('csv-form');
const text = (id, s) => { by(id).textContent = s; };
const addOption = (id, value, label) => { const opt = document.createElement('option'); opt.value = value; opt.textContent = label; by(id).append(opt); };
for (const c of CURRENCIES) addOption('currency', c, c);
for (const [z, label] of ZONES) if (z !== 'other') addOption('zone', z, label);
const printNum = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 8 }), percent = new Intl.NumberFormat('ko-KR', { style: 'percent', maximumFractionDigits: 2 });
function facts(id, pairs) {
  const frag = document.createDocumentFragment();
  for (const [key, value] of pairs) { const group = document.createElement('div'), term = document.createElement('dt'), def = document.createElement('dd'); term.textContent = key; def.textContent = value; group.append(term, def); frag.append(group); }
  by(id).replaceChildren(frag);
}
let version = 0;
function clear() {
  version++; by('analyze').disabled = false; by('result').hidden = true; by('chart').hidden = true;
  for (const id of ['identity', 'dates', 'prices', 'study', 'notices', 'price-empty', 'study-note', 'chart-caption', 'plot-desc', 'from', 'to', 'status', 'error']) text(id, '');
  by('line').setAttribute('points', '');
}
function render(source, a, encoding) {
  const rows = a.rows, n = rows.length, first = rows[0], end = rows[n - 1];
  const px = (v) => `${printNum.format(v)} ${a.currency}`;
  text('identity', `${source.symbol || '종목코드 열 없음'} · ${a.currency} · ${BASES.get(a.basis)}(사용자 확인) · ${ZONES.get(a.zone)} 기준`);
  facts('dates', [['읽은 인코딩', encoding], ['CSV 마지막 날짜', a.lastFileDate], ['분석 마지막 날짜', end ? end.date : '확정 봉 없음'], ['분석 봉 수 / 파일 봉 수', `${n.toLocaleString('ko-KR')} / ${a.count.toLocaleString('ko-KR')}`]]);
  const notes = [source.order === 'asc' ? '날짜 오름차순 파일입니다.' : source.order === 'desc' ? '역순 파일을 오래된 날짜부터 정렬했습니다.' : '날짜 순서가 섞여 있어 오래된 순으로 정렬했습니다.',
    `${a.cutoff}보다 앞선 날짜만 분석했습니다(제외 ${a.excluded}봉).`, '거래일 누락·휴장·기업행동은 확인할 수 없습니다. 없는 날의 가격은 채우지 않습니다.'];
  if (source.hasAdj) notes.push(a.basis === 'raw' ? '별도 Adj Close(수정종가)는 사용하지 않았습니다. 가격 계산에는 원주가 OHLC만 썼습니다.' : 'Adj Close와 Close가 모든 행에서 일치합니다. 계산에는 OHLC 네 열만 사용했고, 보정 이력을 확인한 것은 아닙니다.');
  if (source.ignored.length) notes.push(`계산에서 제외한 부가 열: ${source.ignored.join(', ')}.`);
  if (a.gap) notes.push(`가장 긴 공백: ${a.gap.from}부터 ${a.gap.to}까지 ${a.gap.days}일 간격입니다.`);
  if (a.zeroVolume) notes.push(`거래량이 0인 봉이 ${a.zeroVolume}개 있습니다.`);
  if (a.basis === 'raw') notes.push('분할·병합·배당락이 원주가 변동과 낙폭에 포함될 수 있습니다.');
  else notes.push('네 가격을 제공처가 같은 기준으로 보정했다고 보고, 추가 보정하지 않습니다.');
  text('notices', notes.join(' '));
  const chart = closePlot(rows);
  if (chart) {
    text('chart-caption', `종가 범위 ${px(chart.min)} ~ ${px(chart.max)}. 가로축은 관측한 봉 순서입니다.`);
    text('plot-desc', `${first.date} ${px(first.close)}에서 ${end.date} ${px(end.close)}까지. 최저 ${px(chart.min)}, 최고 ${px(chart.max)}.`);
    by('line').setAttribute('points', chart.points); text('from', first.date); text('to', end.date); by('chart').hidden = false;
  }
  text('price-empty', n === 0 ? '분석할 확정 일봉이 없습니다. 과거 거래일이 포함된 파일을 선택하세요.' : n === 1 ? '확정 봉이 하나뿐이라 그래프·기간 변동·최대낙폭을 계산하지 않았습니다.' : '기간 변동은 첫 종가 대비 마지막 종가의 변화입니다. 최대낙폭은 앞선 종가 고점에서 이후 종가까지의 가장 큰 하락입니다.');
  const values = n ? [['마지막 종가', px(end.close)]] : [];
  if (n >= 2) { values.push(['기간 종가 변동', percent.format(a.change)], ['종가 최대낙폭', percent.format(a.dd.mdd)]); if (a.dd.mdd < 0) values.push(['낙폭 고점 / 저점 날짜', `${rows[a.dd.peakIdx].date} / ${rows[a.dd.troughIdx].date}`]); }
  facts('prices', values);
  if (!a.study) text('study-note', a.reason);
  else {
    const s = a.study;
    text('study-note', `모의 비교 기간 ${s.start} ~ ${s.end} (${s.bars}봉). 단순 보유 진입은 ${s.firstOpen} 시가입니다. 편도 수수료 ${a.feeBps / 100}%, 슬리피지 ${a.slipBps / 100}%, 매도 거래세 ${printNum.format(a.taxBps / 100)}%. 단순 보유와 마지막 미청산분에는 매도 비용이 없습니다.`);
    facts('study', [['전략 모의 변동', s.entries ? percent.format(s.ret) : '진입 없음 (현금 유지)'], ['같은 기간 단순 보유', percent.format(s.hold)], ['거래 내역', `청산 ${s.closed}건 · 마지막 보유 ${s.open ? 1 : 0}건`]]);
  }
  by('result').hidden = false; text('status', `파일을 읽었습니다. ${n}개 확정 봉을 확인했습니다.`); by('result-head').focus();
}
form.addEventListener('input', clear);
form.addEventListener('change', clear);
form.addEventListener('reset', () => { clear(); text('status', '파일과 결과를 지웠습니다.'); });
form.addEventListener('invalid', (e) => { if (by('costs').contains(e.target)) by('costs').open = true; }, true);
window.addEventListener('pagehide', () => { form.reset(); clear(); });
form.addEventListener('submit', async (event) => {
  event.preventDefault(); clear(); const token = version;
  const file = by('file').files[0], inputs = { currency: by('currency').value, basis: by('basis').value, zone: by('zone').value, feePct: by('fee').value, slipPct: by('slip').value, taxPct: by('tax').value };
  try {
    if (!file || !by('confirm').checked) throw new Error('한 종목의 일봉 CSV를 선택하고 확인란을 체크하세요.');
    if (!/\.csv$/i.test(file.name)) throw new Error('확장자가 .csv인 UTF-8 또는 CP949 파일을 선택하세요.');
    checkSize(file.size); by('analyze').disabled = true; text('status', '기기에서 파일을 읽고 있습니다.');
    const bytes = await file.arrayBuffer(); if (token !== version) return;
    const { text: decoded, encoding } = decodePriceBytes(bytes);
    const source = parsePriceCsv(decoded); render(source, analyzePriceCsv(source, inputs), encoding);
  } catch (e) { if (token === version) { clear(); text('error', e instanceof Error && e.name === 'Error' ? e.message : '파일을 읽지 못했습니다. 접근 권한과 파일 형식을 확인하세요.'); } }
  finally { if (token === version) by('analyze').disabled = false; }
});
clear();
