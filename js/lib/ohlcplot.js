// 입력은 두 분석기가 검증·정렬한 확정 일봉. 휴장일을 채우거나 봉을 집계하지 않는다.
export const CANDLE_WINDOW = 80;
const MA = 20;
const X0 = 12, X1 = 680, PT = 27, PB = 195, VT = 234, VB = 298;
const SVG = 'http://www.w3.org/2000/svg';

// DOM, 시계, 저장소와 무관하다. 화면 밖 이전 19봉도 평균 준비에만 사용한다.
export function candleGeometry(rows, showAverage = false) {
  if (!rows.length) return null;
  const start = Math.max(0, rows.length - CANDLE_WINDOW), visible = rows.slice(start);
  const step = (X1 - X0) / visible.length, width = Math.min(17, step * 0.65);
  let min = Infinity, max = -Infinity, volumeMax = 0;
  const averages = visible.map((r, offset) => {
    min = Math.min(min, r.low); max = Math.max(max, r.high); volumeMax = Math.max(volumeMax, r.volume);
    const i = start + offset;
    if (!showAverage || i < MA - 1) return null;
    // 기준값과의 차이만 합쳐 같은 소수 가격 20개에서도 원래 가격을 보존한다.
    const base = rows[i - MA + 1].close;
    let delta = 0;
    for (let j = i - MA + 1; j <= i; j++) delta += rows[j].close - base;
    const mean = base + delta / MA;
    min = Math.min(min, mean); max = Math.max(max, mean);
    return mean;
  });
  const y = v => max === min ? (PT + PB) / 2 : PT + (max - v) / (max - min) * (PB - PT);
  const bars = visible.map((row, i) => ({
    row, x: X0 + (i + 0.5) * step,
    high: y(row.high), low: y(row.low), open: y(row.open), close: y(row.close),
    direction: row.close > row.open ? 'up' : row.close < row.open ? 'down' : 'flat',
    volumeHeight: volumeMax ? row.volume / volumeMax * (VB - VT) : 0,
    average: averages[i], averageY: averages[i] === null ? null : y(averages[i]),
  }));
  return { bars, width, min, max, volumeMax, total: rows.length };
}

const digits = new Intl.NumberFormat('ko-KR', {maximumSignificantDigits:17});
const compact = new Intl.NumberFormat('ko-KR', {notation:'compact', maximumSignificantDigits:4});
const value = n => n > 0 && n < 1e-6 ? String(n) : digits.format(n);
const short = new Intl.NumberFormat('ko-KR', {maximumSignificantDigits:5});
const tick = n => n >= 1e6 ? compact.format(n) : n > 0 && n < 1e-4 ? Number(n.toPrecision(4)).toExponential() : short.format(n);
const movement = {up:'상승', down:'하락', flat:'보합'};
const legend = '빈 몸통은 상승(종가 > 시가), 채운 몸통은 하락(종가 < 시가), 가로선은 보합(종가 = 시가)입니다. 꼬리 양 끝은 고가와 저가입니다.';
function barLabel({row:r, direction}, currency) {
  return `${r.date} ${movement[direction]} · 시가 ${value(r.open)}, 고가 ${value(r.high)}, 저가 ${value(r.low)}, 종가 ${value(r.close)} (${currency}) · 거래량 ${value(r.volume)}주`;
}

// DOM 생성은 렌더 시점에 호스트 문서에서만 수행한다. 페이지 밖으로 데이터를 내보내지 않는다.
function chartSvg(doc, model, currency) {
  function el(name, attrs = {}, text) {
    const node = doc.createElementNS(SVG, name);
    for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, String(val));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const {bars, width, min, max, volumeMax} = model;
  const first = bars[0], last = bars[bars.length - 1];
  const summary = `${first.row.date} ~ ${last.row.date}, 확정 ${bars.length}봉. 마지막 봉: ${barLabel(last, currency)}.`;
  const svg = el('svg', {viewBox:'0 0 776 326', role:'img', 'aria-label':summary});
  svg.append(el('title', {}, summary), el('desc', {}, `위는 가격(${currency}), 아래는 같은 거래일의 거래량(주)입니다. ${legend}`));
  const label = (x, y, text, anchor = 'start') => svg.append(el('text', {x,y,'text-anchor':anchor}, text));
  const grid = (y, v, name = tick(v)) => {
    svg.append(el('line', {class:'ohlc-grid', x1:X0, x2:X1, y1:y, y2:y}));
    label(X1 + 7, y + 4, name);
  };
  label(X0, 15, `가격 (${currency})`);
  if (min === max) grid((PT + PB) / 2, min);
  else if (tick(min) === tick(max)) { grid(PT, max, '상단'); grid(PB, min, '하단'); }
  else { grid(PT, max); grid(PB, min); }
  label(X0, VT - 9, '거래량 (주)');
  if (volumeMax) grid(VT, volumeMax);
  grid(VB, 0);
  for (const b of bars) {
    const x = b.x, left = x - width / 2, top = Math.min(b.open,b.close), bottom = Math.max(b.open,b.close);
    const group = el('g', {class:`ohlc-${b.direction}`});
    group.append(el('title', {}, barLabel(b, currency)),
      el('path', {class:'ohlc-wick', d:`M${x} ${b.high}V${top} M${x} ${bottom}V${b.low}`}));
    group.append(b.direction === 'flat' ? el('line', {class:'ohlc-doji', x1:left, x2:left+width, y1:top, y2:top}) :
      el('rect', {class:'ohlc-body', x:left, y:top, width, height:bottom-top}));
    if (b.volumeHeight > 0) group.append(el('rect', {class:'ohlc-volume', x:left, width, y:VB-b.volumeHeight, height:b.volumeHeight}));
    svg.append(group);
  }
  const ma = bars.filter(b => b.averageY !== null);
  if (ma.length > 1) svg.append(el('polyline', {class:'ohlc-average', points:ma.map(b => `${b.x},${b.averageY}`).join(' ')}));
  else if (ma.length === 1) svg.append(el('circle', {class:'ohlc-average-dot', cx:ma[0].x, cy:ma[0].averageY, r:2.5}));
  if (bars.length === 1) label(first.x, 319, first.row.date, 'middle');
  else { label(X0, 319, first.row.date); label(X1, 319, last.row.date, 'end'); }
  return svg;
}

export function clearCandles(host) {
  host.hidden = true;
  host.replaceChildren();
}

export function renderCandles(host, rows, currency) {
  clearCandles(host);
  const doc = host.ownerDocument;
  if (!rows.length || typeof doc?.createElementNS !== 'function') return; // SVG가 없으면 기존 종가·수치 결과만 유지한다.
  const plain = candleGeometry(rows);
  const html = (tag, text) => { const node = doc.createElement(tag); if (text !== undefined) node.textContent = text; return node; };
  const first = plain.bars[0], last = plain.bars[plain.bars.length-1];
  const figure = html('figure'), cap = html('figcaption');
  cap.append(html('p', `전체 확정 ${plain.total}봉 중 최근 ${plain.bars.length}봉 · ${first.row.date} ~ ${last.row.date} · 가격 ${currency}, 거래량 주`),
    html('p', `마지막 봉: ${barLabel(last, currency)}`));
  const note = html('p', `${legend}${plain.volumeMax === 0 ? ' 표시 기간의 거래량은 모두 0주입니다.' : ''}`);
  note.className = 'ohlc-note';
  const toggle = html('input'); toggle.type = 'checkbox'; toggle.autocomplete = 'off';
  const withAverage = plain.total >= MA ? candleGeometry(rows, true) : null;
  toggle.disabled = !withAverage;
  const control = html('label'); control.className = 'ohlc-option';
  control.append(toggle, html('span', withAverage ? '20봉 종가 단순이동평균선 표시 (점선)' : '20봉 종가 단순이동평균선 (확정 20봉 이상 필요)'));
  const viewport = html('div'); viewport.className = 'ohlc-scroll'; viewport.tabIndex = 0;
  viewport.setAttribute('role','region'); viewport.setAttribute('aria-label','일봉 캔들과 거래량, 좁은 화면에서 좌우로 스크롤');
  const bounds = html('p'); bounds.className = 'ohlc-note';
  const draw = () => {
    const model = toggle.checked && withAverage ? withAverage : plain;
    viewport.replaceChildren(chartSvg(doc, model, currency));
    bounds.textContent = `가격축 ${value(model.min)} ~ ${value(model.max)} ${currency} · 거래량축 0 ~ ${value(model.volumeMax)}주`;
  };
  toggle.addEventListener('change', draw); draw();
  figure.append(cap, control, viewport, bounds, note);
  host.append(html('h3', '일봉 캔들과 거래량'), figure);
  host.hidden = false;
}
