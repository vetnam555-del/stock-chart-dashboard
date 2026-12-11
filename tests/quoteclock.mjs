// 거래소에 연결하지 않고 공개 캔들의 거래쌍, 원래 조회 시각, 시간대와 완료 봉을 함께 검증한다.
import { install, answer, exampleChart } from '../demo/server.js';
import { getBars } from '../web/js/data/api.js';
import { quoteStamp } from '../web/js/ui/quote.js';
import { dataDelay, usableEnd } from '../web/js/lib/paper.js';
let pass = 0, fail = 0; const out = typeof print === 'function' ? print : console.log;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; out(`${name}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); } };
const day = Date.UTC(2026, 11, 11) / 1000, clock = day + 15 * 3600 + 30 * 60, realNow = Date.now; let sec = clock; Date.now = () => sec * 1000;
const calls = []; install({ fetch: async (url, opts) => {
  calls.push([url, opts.cache]);
  const data = url.includes('binance') ? [[day * 1000, '10', '12', '9', '11', '20', (day + 86400) * 1000 - 1, '220']] : url.includes('&to=') ? [] : [{ candle_date_time_utc: '2026-12-11T15:00:00', opening_price: 100, high_price: 102, low_price: 99, trade_price: 101, candle_acc_trade_price: 800, timestamp: clock * 1000 - 10000 }];
  return { ok: true, status: 200, json: async () => data };
} });
const read = async (symbol) => { const [code, result] = await answer('chart', { symbol, interval: '1d', range: '1mo' }); eq(`${symbol} 시세 성공`, code, 200); return result; };
const btc = await read('BTC-USD'); eq('검색 기호와 공급처 거래쌍을 구분함', [btc.symbol, btc.meta.marketPair, btc.meta.currency], ['BTC-USD', 'BTC/USDT', 'USDT']);
eq('시장 체결 시각과 아직 오지 않은 봉 종료 시각을 만들지 않음', [btc.meta.regularMarketTime, btc.meta.quoteReceivedAt, btc.fetchedAt], [undefined, clock, clock]);
eq('실제 바이낸스 기호로 요청, 브라우저 캐시의 묵은 값을 새 응답으로 받지 않음', calls.every(([u, c]) => u.includes('symbol=BTCUSDT&') && c === 'no-store'), true);
const count = calls.length; sec += 5; const cached = await read('BTC-USD'); eq('같은 캔들을 다시 조립해도 원래 조회 시각 보존', [calls.length, cached.fetchedAt, cached.meta.quoteReceivedAt], [count, clock, clock]);
sec += 10; const fresh = await read('BTC-USD'); eq('다시 캔들을 받았을 때만 시각 갱신', [fresh.meta.quoteReceivedAt, calls.length > count], [sec, true]);
for (const [sym, pair, unit] of [['ETH-USD', 'ETH/USDT', 'USDT'], ['BTC-USDC', 'BTC/USDC', 'USDC'], ['ETH-BTC', 'ETH/BTC', 'BTC'], ['BTC-KRW', 'BTC/KRW', 'KRW']]) { const b = await read(sym); eq(`${sym} 실제 거래쌍·통화·조회 시각`, [b.meta.marketPair, b.meta.currency, b.meta.quoteReceivedAt, b.meta.regularMarketTime], [pair, unit, sec, undefined]); }
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => btc }); const b = await getBars('BTC-USD'); eq('화면 단위와 자금 단위에 실제 거래통화 사용', [b.currency, b.money, b.lastTime], ['USDT', 'USDT', clock]); eq('UTC 자정을 기다리지 않고 KST의 날짜가 바뀜', quoteStamp(b).text, '최근 조회 12-12 00:30 KST');
const yahoo = { lastTime: clock, gmtoffset: -18000, meta: { regularMarketTime: clock } }; eq('설치판 거래소 현지 체결 시각 보존', quoteStamp(yahoo).text, '마지막 체결 12-11 10:30');
eq('장중 제공처 시세는 체결이라고 하지 않음', quoteStamp({ ...yahoo, live: { source: '네이버 금융', time: clock } }).text, '시세 시각 12-11 10:30');
eq('체결을 모르면 봉 시각으로 표시', quoteStamp({ lastTime: day, gmtoffset: 0, meta: {} }).text, '마지막 봉 12-11 00:00'); eq('기준 금리·환율에는 거래가 아닌 기준일', quoteStamp({ lastTime: day, meta: { quoteTimeKind: 'reference' } }).text, '자료 기준일 2026-12-11'); const ex = exampleChart('EXCHIP', '1d', '1mo'); eq('예시 주식에는 실제 체결이라는 표시 없음', quoteStamp({ meta: ex.meta, lastTime: ex.meta.regularMarketTime, gmtoffset: ex.meta.gmtoffset }).text.startsWith('예시 기준 '), true);
const mini = { t: [clock - 300, clock], c: [8, 12], o: [7, 11], h: [9, 14], l: [6, 9], v: [9, 12], meta: { quoteReceivedAt: clock + 22 } }; eq('아직 끝나지 않은 5분봉은 대기', usableEnd(mini, '5m', clock + 30).last, 0); eq('캐시로 5분 경계를 지나도 덜 받은 마지막 봉을 확정하지 않음', usableEnd(mini, '5m', clock + 310).last, 0); eq('닫힌 뒤 실제 재조회한 봉을 사용', usableEnd({ ...mini, meta: { quoteReceivedAt: clock + 305 } }, '5m', clock + 310).last, 1); eq('지연 판단은 캐시를 다시 읽은 시각을 쓰지 않음', dataDelay(mini, clock + 100), 78);
Date.now = realNow; out(`통과 ${pass}건, 실패 ${fail}건`); if (fail) throw Error('시세 검증 실패');
