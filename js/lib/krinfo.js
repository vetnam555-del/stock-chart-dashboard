// 한국 종목의 수급(투자자별 순매수)과 실적 추정치를 다루는 계산. 화면과 분리해 따로 검사한다.
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const INVESTORS = [['foreign', '외국인'], ['organ', '기관'], ['individual', '개인']];

// 한국 우선주의 보통주 기호(005935.KS → 005930.KS, 00088K.KS → 000880.KS). 종목코드의 앞 다섯 자리는 같고, 여섯째 자리가 0 이면 보통주다(새 코드 0126Z0 도 같다). 보통주이면 null
// ETF·ETN 에는 쓰지 않는다(부르는 쪽에서 종류를 먼저 본다)
export function commonSymbol(symbol) { const m = /^([0-9A-Z]{5})([0-9A-Z])\.(KS|KQ)$/i.exec(String(symbol || '')); return m && m[2] !== '0' ? `${m[1]}0.${m[3]}`.toUpperCase() : null; }

// 'YYYY-MM-DD' -> 그날 0시(UTC)의 초
export const dayTs = (date) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000 : NaN; };

// 누적 순매수(주). flows: 옛날 것부터 [{date, foreign, organ, individual, close}]. 빈 값은 0 으로 본다.
export function cumulativeFlows(flows) {
  const out = { t: [], foreign: [], organ: [], individual: [] }, sum = { foreign: 0, organ: 0, individual: 0 };
  for (const r of flows || []) {
    out.t.push(dayTs(r.date));
    for (const [k] of INVESTORS) { if (isNum(r[k])) sum[k] += r[k]; out[k].push(sum[k]); }
  }
  return out;
}

// 최근 n거래일의 순매수 합계(주)와 어림 금액(원: 그날 수량 × 그날 종가를 더한 값). 자료가 n일보다 적으면 있는 만큼만.
export function flowWindow(flows, n) {
  const rows = (flows || []).slice(-n), out = { days: rows.length, from: rows.length ? rows[0].date : null, to: rows.length ? rows[rows.length - 1].date : null };
  for (const [k] of INVESTORS) {
    let qty = 0, amount = 0, any = false, priced = true;
    for (const r of rows) { if (!isNum(r[k])) continue; any = true; qty += r[k]; if (isNum(r.close)) amount += r[k] * r.close; else priced = false; }
    out[k] = { qty: any ? qty : NaN, amount: any && priced ? amount : NaN };
  }
  return out;
}

// 가장 최근부터 같은 방향(순매수 또는 순매도)이 며칠 이어졌는지. dir: 1 순매수, -1 순매도, 0 없음
export function streak(flows, key) {
  const rows = flows || []; let dir = 0, days = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const v = rows[i][key]; if (!isNum(v) || v === 0) break;
    const d = v > 0 ? 1 : -1; if (!dir) dir = d; if (d !== dir) break; days++;
  }
  return { dir, days };
}

// 실적 표(fin: { periods: [{title, est}], rows: [{title, values}] })에서 한 줄을 꺼내 앞 기간 대비·한 해 전 대비 증감률을 붙인다.
// lag: 한 해 전이 몇 칸 앞인지(연간 1, 분기 4). 앞 값이 0 이하이면 증감률을 비운다(적자에서 흑자로 간 것을 % 로 말할 수 없다).
// 부호가 바뀐 것은 증감률로 말할 수 없어 말로 적는다. 앞 값이 0 이하이면 증감률이 비고, 흑자에서 적자로 가면 -200% 같은 숫자가 나온다
export const turn = (now, before) => (!isNum(now) || !isNum(before) ? '' : before <= 0 && now > 0 ? '흑자 전환' : before > 0 && now < 0 ? '적자 전환' : before < 0 && now < 0 ? '적자 지속' : '');
export function growthRows(fin, title, lag = 1) {
  const row = fin && (fin.rows || []).find((r) => r.title === title); if (!row) return [];
  const rate = (a, b) => (isNum(a) && isNum(b) && b > 0 ? a / b - 1 : NaN);
  return fin.periods.map((p, i) => ({ period: p.title, est: !!p.est, value: row.values[i], prev: i >= 1 ? rate(row.values[i], row.values[i - 1]) : NaN, yoy: i >= lag ? rate(row.values[i], row.values[i - lag]) : NaN, prevTurn: i >= 1 ? turn(row.values[i], row.values[i - 1]) : '', yoyTurn: i >= lag ? turn(row.values[i], row.values[i - lag]) : '' }));
}

// 목표가가 지금 값보다 얼마나 위·아래인지
export const upside = (target, price) => (isNum(target) && isNum(price) && price > 0 ? target / price - 1 : NaN);

// 투자의견 평균(5점 척도)을 말로. 네이버 금융의 표기를 따른다(3 중립, 4 매수, 5 적극 매수).
export const recommWord = (v) => (!isNum(v) ? '' : v < 1.5 ? '적극 매도' : v < 2.5 ? '매도' : v < 3.5 ? '중립' : v < 4.5 ? '매수' : '적극 매수');

// 52주 범위 안에서 지금 값의 자리(0 = 최저, 1 = 최고)
export const rangePos = (price, low, high) => (isNum(price) && isNum(low) && isNum(high) && high > low ? Math.max(0, Math.min(1, (price - low) / (high - low))) : NaN);

// 네이버의 '주당 배당금'이 무엇을 더한 값인지 가린다. 붙어 오는 '2025.12.' 같은 글자만 적으면 그해 배당처럼 읽히는데, 실제로는 최근 네 분기의 합일 때가 많다.
// { sum4: 네 분기 합과 같은가, big: 합의 절반을 넘는 분기 { period, value } 또는 null }
export function dividendBasis(dividend, quarter) {
  const row = quarter && (quarter.rows || []).find((x) => x.title === '주당배당금'); if (!row || !(dividend > 0)) return { sum4: false, big: null };
  const q = quarter.periods.map((p, i) => ({ period: p.title, est: !!p.est, value: row.values[i] })).filter((x) => !x.est && isNum(x.value)).slice(-4), sum = q.reduce((a, x) => a + x.value, 0);
  if (q.length < 4 || Math.abs(sum - dividend) > 2) return { sum4: false, big: null };   // 분기마다 원 단위로 반올림되어 있다
  return { sum4: true, big: q.find((x) => x.value > dividend / 2) || null };
}
// 네이버 금융은 장이 열리기 전에 등락을 모두 0 으로 되돌려 둔다. 세 종목 이상이 모두 정확히 0 이면 '안 움직였다'가 아니라 '아직 거래 전'으로 본다
export const flatPeers = (peers) => (peers || []).length >= 3 && peers.every((p) => p.changePct === 0);
