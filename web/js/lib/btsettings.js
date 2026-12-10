// 백테스트 화면에서 고른 설정(저장 이름 'bt')을 읽고, 예전 모양을 옮기고, 바뀐 것만 저장하는 일. 저장소는 부르는 쪽(views/backtest.js)이 만진다.
//  params: 전략마다의 매개변수, ranges: 봉 간격마다의 기간, multi: 여러 종목 시험에서 고른 종목,
//  capitals: 통화마다의 처음 자금 { KRW: 10000000 }, taxes: 시장마다의 매도 세금(%) { KR: 0.2 }
import { isNum } from './stats.js';

const MAPS = ['params', 'ranges', 'multi', 'capitals', 'taxes'], VERSION = 2;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), copy = (x) => JSON.parse(JSON.stringify(x)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 봉 간격마다 처음에 고르는 기간. 주봉과 월봉은 5년이면 봉이 260개, 60개뿐이라 긴 평균을 쓰는 전략이 한 번도 거래하지 못하고 뒤 구간도 견줄 수 없다.
const FIRST = { '1wk': '10y', '1mo': 'max' };
export const firstRange = (interval, ranges) => [FIRST[interval], '5y'].find((r) => ranges.includes(r)) || ranges[ranges.length - 1];

// 예전 모양을 지금 모양으로 옮긴다.
//  - 세금은 하나뿐이었고, 세금을 넣으라는 안내가 한국 주식에만 있었으므로 한국 것으로 옮긴다. 그대로 두면 미국 주식의 성과까지 깎는다.
//  - 자금은 어느 통화로 적은 것인지 남아 있지 않아 옮기지 않고 capital 에 그대로 둔다. 화면이 보여 주고 어디에 쓸지 고르게 한다.
//  - 월봉의 5년은 거의 다 사용자가 고른 것이 아니라 예전 기본값이 저장된 것이라 한 번만 지워 새 기본값을 쓰게 한다. 그 뒤에 5년을 고르면 그대로 남는다.
function upgrade(saved) {
  const s = isObj(saved) ? copy(saved) : {};
  for (const k of MAPS) s[k] = isObj(s[k]) ? s[k] : {};
  if (!(s.v >= VERSION)) {
    if (s.tax > 0 && s.taxes.KR == null) s.taxes.KR = s.tax;
    if (s.ranges['1mo'] === '5y') delete s.ranges['1mo'];
    delete s.tax; s.v = VERSION;
  }
  return s;
}
export const readSettings = (saved, def) => ({ ...copy(def), ...upgrade(saved) });

// 저장할 것: 지금 저장돼 있는 것(saved)에, 이 화면이 바꾼 것(base 와 now 의 차이)만 얹는다.
// 화면을 열 때 읽은 것을 통째로 쓰면 다른 창에서 그사이에 바꾼 설정이 예전 값으로 돌아간다. 지운 것('기본값' 단추)도 차이로 센다.
export function mergeSettings(saved, base, now) {
  const out = upgrade(saved);
  const put = (to, a, b) => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { if (same(a[k], b[k])) continue; if (b[k] === undefined) delete to[k]; else to[k] = copy(b[k]); } };
  for (const k of MAPS) put(out[k], base[k], now[k]);
  const rest = (x) => Object.fromEntries(Object.entries(x).filter(([k]) => !MAPS.includes(k)));
  put(out, rest(base), rest(now));
  return out;
}

// 이 시장의 매도 세금(%)과 이 통화의 처음 자금. 없거나 쓸 수 없는 값이면 세금은 0, 자금은 null
// 국내 상장 ETF 는 팔 때 증권거래세가 붙지 않으므로, 한국 주식에 쓰려고 적어 둔 세율을 쓰지 않는다(type: 시세에 적힌 종류)
export const taxFree = (market, type) => market === 'KR' && String(type || '').toUpperCase() === 'ETF';
export const taxOf = (st, market, type = '') => taxFree(market, type) ? 0 : (st.taxes[market] > 0 && isNum(st.taxes[market]) ? st.taxes[market] : 0);
export const capitalOf = (st, ccy) => (st.capitals[ccy] > 0 && isNum(st.capitals[ccy]) ? st.capitals[ccy] : null);
