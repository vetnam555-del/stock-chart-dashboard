// node tests/equity_catalog.mjs 또는 jsc -m tests/equity_catalog.mjs. 외부 호출 없이 회사 식별만 검증한다.
import { EQUITIES, resolveEquity, searchEquities } from '../demo/equity-catalog.js';

const log = typeof print === 'function' ? print : console.log;
let ok = 0; const failures = [];
function check(label, condition) { if (condition) ok++; else failures.push(label); }
function eq(label, actual, expected) {
  check(`${label}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`, JSON.stringify(actual) === JSON.stringify(expected));
}
const symbols = (q) => searchEquities(q).map((e) => e.symbol);
const keys = ['exchange', 'market', 'name', 'symbol', 'ticker', 'tv'];

// 직접 적은 거래소·종목코드와 대조한다. 앱 기호의 시장이나 주식 종류가 달라지면 안 된다.
for (const [query, symbol, name, market, exchange, ticker, tv] of [
  ['sk스퀘어 차트', '402340.KS', 'SK스퀘어', 'KR', 'KRX', '402340', 'KRX:402340'],
  ['삼성전자', '005930.KS', '삼성전자', 'KR', 'KRX', '005930', 'KRX:005930'],
  ['삼성전자우', '005935.KS', '삼성전자우', 'KR', 'KRX', '005935', 'KRX:005935'],
  ['SK하이닉스', '000660.KS', 'SK하이닉스', 'KR', 'KRX', '000660', 'KRX:000660'],
  ['247540', '247540.KQ', '에코프로비엠', 'KR', 'KRX', '247540', 'KRX:247540'],
  ['리노공업', '058470.KQ', '리노공업', 'KR', 'KRX', '058470', 'KRX:058470'],
  ['엔비디아', 'NVDA', '엔비디아', 'US', 'NASDAQ', 'NVDA', 'NASDAQ:NVDA'],
  ['AAPL', 'AAPL', '애플', 'US', 'NASDAQ', 'AAPL', 'NASDAQ:AAPL'],
  ['BRK.B', 'BRK-B', '버크셔 해서웨이 B', 'US', 'NYSE', 'BRK.B', 'NYSE:BRK.B'],
  ['V', 'V', '비자', 'US', 'NYSE', 'V', 'NYSE:V'],
]) {
  const e = resolveEquity(query);
  eq(query, e && [e.symbol, e.name, e.market, e.exchange, e.ticker, e.tv], [symbol, name, market, exchange, ticker, tv]);
  eq(`${query} 검색 1순위`, symbols(query)[0], symbol);
}
for (const [want, qs] of [
  ['402340.KS', ['402340', '402340.ks', 'KRX:402340', 'krx:402340 OVERVIEW', '에스케이 스퀘어', ' Sk　스퀘어  차트 ', 'SK Square', 'sksquare', 'SK스퀘어'.normalize('NFD')]],
  ['005930.KS', ['005930', '삼성 전자 백테스트', '삼전', 'Samsung  Electronics']],
  ['000660.KS', ['에스케이 하이닉스', '하이닉스', 'Sk HyniX', 'SK\u00a0하이닉스 한눈에']],
  ['247540.KQ', ['KRX:247540', '247540.KQ', '에코프로 비엠', 'EcoPro BM']],
  ['NVDA', ['nVdA', 'NASDAQ:nvda', 'Nvidia Corporation CHART']],
  ['AAPL', ['APPLE Inc.', '애플', 'NasDaq:AaPL backtest']],
  ['BRK-B', ['brk-b', 'nyse:brk.b', 'NYSE:BRK-B', '버크셔해서웨이 B주', 'Berkshire Hathaway Class B']],
  ['BRK-A', ['brk.a', 'NYSE:BRK.A', '버크셔 해서웨이 A주']],
]) for (const q of qs) eq(`${q} 정확한 별칭`, resolveEquity(q)?.symbol, want);

for (const [q, expected] of [
  ['삼성전자', ['005930.KS', '005935.KS']], ['에코프로', ['086520.KQ', '247540.KQ']],
  ['구글', ['GOOGL', 'GOOG']], ['버크셔', ['BRK-B', 'BRK-A']], ['SK', ['402340.KS', '000660.KS']],
  ['엔비', ['NVDA']], ['sk sq', ['402340.KS']], ['4023', ['402340.KS']], ['GOOG', ['GOOG']],
]) eq(`${q} 후보와 순서`, symbols(q), expected);
for (const q of ['삼성', '엔비', 'sk sq', '4023', 'SK', '구글', 'Alphabet', '버크셔 해서웨이']) eq(`${q} 부분·다중 후보는 확정 안 함`, resolveEquity(q), null);

// 입력에서 태그·문장부호·코드 안 공백을 지워 등록 종목으로 만들지 않는다. 숫자도 0으로 채우지 않는다.
for (const q of [null, undefined, false, 402340, {}, [], { toString() { throw Error('문자열 강제 변환 금지'); } },
  '', '    ', '차트', 'chart', '한눈에', '백테스트', '삼', '0', '00',
  '없는회사', 'ZZZZZZ', '999999', '123456.KS', '999999.KQ', 'KRX:999999', 'NASDAQ:NOTLISTED',
  '402340.KQ', '247540.KS', 'NASDAQ:BRK.B', 'NYSE:AAPL', 'KRX:AAPL', 'NYSE:005930', 'AMEX:NVDA', 'KRX:40234',
  'XX:402340', 'KRX:402340.KS', '5930', '0059300', '00 5930', '40 2340', 'A APL', 'BRK B', 'BRKB', 'BRK..B',
  'SK스퀘어차트', '차트 SK스퀘어', 'SK스퀘어 차트 백테스트', '엔비디아 차트 주세요', 'AAPLsomething',
  '<b>AAPL</b>', '엔비디아<img>', 'javascript:AAPL', '//AAPL', '%3CAAPL%3E', 'AAPL&x;', 'NVDA\n', 'AA\u200bPL',
  'K\u202eRX:402340', ' AAPL '.repeat(15), '__proto__', 'constructor', 'BTC-USD', '^GSPC', 'SPY', '7203.T']) {
  const label = typeof q === 'string' ? JSON.stringify(q) : typeof q;
  eq(`거부 ${label}`, [resolveEquity(q), symbols(q)], [null, []]);
}

// 사전 전체의 불변성과 식별자 왕복, 선행 0, 앱 표기와 거래소 표기의 일관성을 확인한다.
check('목록 변경 금지', Object.isFrozen(EQUITIES));
eq('앱 기호 유일', new Set(EQUITIES.map((e) => e.symbol)).size, EQUITIES.length);
eq('거래소 기호 유일', new Set(EQUITIES.map((e) => e.tv)).size, EQUITIES.length);
for (const e of EQUITIES) {
  eq(`${e.symbol} 회사 식별 키만`, Object.keys(e).sort(), keys);
  check(`${e.symbol} 정적 식별자`, Object.isFrozen(e) && e.name && e.tv === `${e.exchange}:${e.ticker}`);
  check(`${e.symbol} 시장 표기`, e.market === 'KR' ? e.exchange === 'KRX' && /^\d{6}$/.test(e.ticker) && [e.ticker + '.KS', e.ticker + '.KQ'].includes(e.symbol) : e.market === 'US' && ['NYSE', 'NASDAQ', 'AMEX'].includes(e.exchange) && e.symbol === e.ticker.replace('.', '-'));
  for (const q of [e.symbol, e.ticker, e.tv, e.name]) check(`${e.symbol} 왕복 ${q}`, resolveEquity(q) === e && searchEquities(q)[0] === e);
}
const original = symbols('삼성'); searchEquities('삼성').reverse(); eq('후보 배열은 호출마다 독립', symbols('삼성'), original);
for (const failure of failures) log(`실패: ${failure}`);
log(`통과 ${ok}건, 실패 ${failures.length}건`); if (failures.length) throw Error('종목 식별 사전 검사 실패');
