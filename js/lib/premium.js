// 두 가상자산 거래소의 값을 견주는 계산: 바이낸스(테더, USDT)와 업비트(원). 요청은 하지 않는다.
// 차이를 둘로 나눠 본다. 테더는 1달러로 여겨지지만 업비트에서는 환율보다 비싸거나 싸게 거래되므로, 환율로만 바꾸면 테더의 웃돈이 코인 값의 차이처럼 보인다.
//   환율 기준(흔히 말하는 김치 프리미엄) = 업비트 ÷ (바이낸스 × 환율) − 1
//   테더 기준                          = 업비트 ÷ (바이낸스 × 업비트의 테더 값) − 1
//   테더의 웃돈                        = 업비트의 테더 값 ÷ 환율 − 1        → (1 + 환율 기준) = (1 + 테더 기준) × (1 + 웃돈)
export const COINS = [['BTC', '비트코인'], ['ETH', '이더리움'], ['XRP', '엑스알피(리플)'], ['SOL', '솔라나']];
export const MAX_SKEW = 4, MAX_AGE = 20, FX_STOP = 1800;   // 두 호가를 받은 시각의 차이, 받은 지 지난 시간, 환율이 멈춘 것으로 보는 시간(모두 초)
const pos = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// 호가 → { mid: 중간값, spreadBp: 가장 가까운 매도·매수 호가의 차이, at: 받은 시각(세계시, 초) }. 한쪽이 비었거나 순서가 뒤집혔으면 null
export function quoteOf(book) {
  const ask = book && book.asks && book.asks[0] && book.asks[0][0], bid = book && book.bids && book.bids[0] && book.bids[0][0];
  if (!pos(ask) || !pos(bid) || ask < bid || !pos(book.fetchedAt)) return null;
  const mid = (ask + bid) / 2; return { mid, spreadBp: ((ask - bid) / mid) * 1e4, at: book.fetchedAt };
}
const ratio = (a, b) => (pos(a) && pos(b) ? a / b - 1 : null);

// 한 코인의 비교. b·u·usdt: quoteOf 의 결과(없으면 null), fx: 1달러의 원화 값, now: 지금(초).
// 어느 한쪽이 없거나, 오래됐거나, 두 값을 받은 시각이 벌어졌으면 그 차이는 비운다. why: '' | 'missing' | 'old' | 'skew'. whyTether: 두 코인 값은 쓸 수 있는데 테더 기준만 비운 까닭
export function compareCoin({ b, u, usdt, fx, now }) {
  const old = (q) => now - q.at > MAX_AGE, apart = (...qs) => Math.max(...qs.map((q) => q.at)) - Math.min(...qs.map((q) => q.at)) > MAX_SKEW;
  const why = !b || !u ? 'missing' : old(b) || old(u) ? 'old' : apart(b, u) ? 'skew' : '', whyTether = why ? '' : !usdt ? 'missing' : old(usdt) ? 'old' : apart(b, u, usdt) ? 'skew' : '', tether = !why && !whyTether ? usdt.mid : null;
  return { binance: b ? b.mid : null, upbit: u ? u.mid : null, inWon: b && pos(fx) ? b.mid * fx : null, byFx: !why && pos(fx) ? ratio(u.mid, b.mid * fx) : null, byTether: tether ? ratio(u.mid, b.mid * tether) : null,
    spreadB: b ? b.spreadBp : null, spreadU: u ? u.spreadBp : null, why, whyTether };
}
export const tetherPremium = (usdt, fx) => ratio(usdt ? usdt.mid : null, fx);

// 환율 시세의 마지막 값 { price, at }. 외환 시장이 쉬는 주말·휴일에는 마지막 값이 그대로 오므로, 값의 시각이 오래됐으면 stopped
export function fxOf(item, now) {
  if (!item || !Array.isArray(item.c) || !Array.isArray(item.t)) return null;
  for (let i = item.c.length - 1; i >= 0; i--) if (pos(item.c[i]) && pos(item.t[i])) return { price: item.c[i], at: item.t[i], stopped: now - item.t[i] > FX_STOP };
  return null;
}
