// 호가·모의매매: 가상자산 거래소와 한국 주식의 공개 호가로 사다리·깊이·응답 시간을 보고, 지금 호가에 시장가 주문을 넣으면 어떻게 채워질지 흉내 내 본다.
// 실제 주문은 어디에도 보내지 않는다. 거래소·증권사 계정이나 인증키를 쓰지 않는다. 모의 장부는 이 브라우저에만 남는다.
// 한국 주식 호가는 네이버 금융의 호가 화면이 쓰는 주소(비공식)에서 온다: 매수·매도 5단계뿐이고, 약 20분 늦게 온다(2026-12-08 09:13~09:58 에 삼성전자 호가를 20초마다 받아 1분봉 시세와 견줌:
//   호가 중간값이 20~22분 전 가격과 가장 잘 맞았다). 09:00 에 장이 열려도 09:10 무렵까지는 비어 있고, 09:20 무렵까지는 3단계만 온다. 다른 나라 주식의 호가는 없다.
import { h, mount, fmt, card, note, warn, table, chg, stat, kv, isNum, select, field, numInput, button, segmented, store, toast, download, csv, tag } from '../ui/dom.js';
import { xyPlot, barList } from '../ui/plots.js';
import { getOrderbook, getSpark, isKrCode, yahooToKrCode } from '../data/api.js';
import { COINS, quoteOf, compareCoin, tetherPremium, fxOf } from '../lib/premium.js';

// every: 호가를 새로 받는 간격(ms) · keep: 대시보드 서버가 같은 호가를 다시 쓰는 시간(초) · far: 대시보드 서버가 다녀오는 곳 · shares: 한 주 단위로만 사고파는 주식
const EX = {
  binance: { name: '바이낸스', far: '거래소', quote: 'USDT', ccy: 'USD', fee: 0.1, defQuote: 1000, every: 2500, keep: 0.8, pairs: [['BTCUSDT', 'BTC/USDT'], ['ETHUSDT', 'ETH/USDT'], ['SOLUSDT', 'SOL/USDT'], ['XRPUSDT', 'XRP/USDT'], ['BNBUSDT', 'BNB/USDT']] },
  upbit: { name: '업비트', far: '거래소', quote: 'KRW', ccy: 'KRW', fee: 0.05, defQuote: 1000000, every: 2500, keep: 0.8, pairs: [['KRW-BTC', 'BTC/KRW'], ['KRW-ETH', 'ETH/KRW'], ['KRW-XRP', 'XRP/KRW'], ['KRW-SOL', 'SOL/KRW']] },
  // 한국 주식: 종목은 목록에서 고르지 않고 여섯 자리 코드(글자가 섞이기도 함: 0193W0)로 넣는다. 가격은 원, 수량은 주. 비공식 주소라 3초보다 자주 받지 않는다.
  krx: { name: '한국 주식(네이버)', far: '네이버', quote: '원', ccy: 'KRW', fee: 0.015, defQuote: 1000000, every: 3000, keep: 1.5, shares: true, pairs: [] },
};
const KRX_CLOSED_EVERY = 10000, KRX_RETRY_EVERY = 15000;   // 장이 닫혀 있거나 받지 못할 때는 더 드물게 받는다
const baseOf = (ex, pair) => (ex === 'krx' ? '주' : ex === 'upbit' ? pair.split('-')[1] : pair.replace(/USDT$/, ''));
const pairFor = (ex, base) => { const p = base && EX[ex].pairs.find((x) => baseOf(ex, x[0]) === base); return p ? p[0] : null; };   // 그 거래소에 있는 코인의 쌍
const pairName = (ex, pair) => { const p = EX[ex] && EX[ex].pairs.find((x) => x[0] === pair); return p ? p[1] : pair; };
const sz = (x) => (isNum(x) ? fmt.num(x, Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 1 ? 3 : 5) : '-');
const qf = (ex, x) => (EX[ex] && EX[ex].shares ? fmt.int(x) : sz(x));   // 주식 수량은 한 주 단위라 소수 자리를 두지 않는다
// 매수·매도 호가의 한가운데. 한쪽이 비어 있으면(상한가에서는 팔려는 주문이, 하한가에서는 사려는 주문이 없다) null
const midOf = (bk) => (bk.asks.length && bk.bids.length ? (bk.asks[0][0] + bk.bids[0][0]) / 2 : null);
// 값 하나가 필요할 때 쓰는 호가: 중간값, 한쪽뿐이면 남아 있는 쪽의 가장 좋은 호가. side: 'ask' 매도 호가뿐 · 'bid' 매수 호가뿐 · '' 둘 다 있음
export function markOf(bk) { const m = midOf(bk); return m != null ? { v: m, side: '' } : bk.bids.length ? { v: bk.bids[0][0], side: 'bid' } : bk.asks.length ? { v: bk.asks[0][0], side: 'ask' } : null; }
const ONE_SIDE = { bid: '매수 호가만 있음', ask: '매도 호가만 있음' }, LIMIT = { ask: '상한가일 수 있음', bid: '하한가일 수 있음' };   // LIMIT 의 열쇠는 비어 있는 쪽
const bpText = (v) => (isNum(v) ? `${fmt.num(v, 2)}bp` : '-');
// 위쪽에서 고른 종목의 호가가 있는 곳 { ex, pair }. 없으면 null(미국 주식 등).
// 가상자산은 지금 보던 거래소에 그 코인이 있으면 거기 머물고, 원화로 고른 것(BTC-KRW)은 업비트를 먼저 본다
export function headPair(symbol, cur = 'binance') {
  const code = yahooToKrCode(symbol); if (code) return { ex: 'krx', pair: code };
  const m = /^([A-Z0-9]+)-(USDT?|KRW)$/.exec(String(symbol || '').toUpperCase()); if (!m) return null;
  const found = (m[2] === 'KRW' || cur === 'upbit' ? ['upbit', 'binance'] : ['binance', 'upbit']).map((ex) => ({ ex, pair: pairFor(ex, m[1]) })).find((x) => x.pair);
  return found || null;
}
// 금액은 통화별로 자릿수를 고정한다(값 크기에 따라 자릿수가 오락가락하지 않게). 수수료처럼 작은 값은 extra 로 자릿수를 더 준다.
const money = (v, ccy, extra = 0) => (isNum(v) ? fmt.num(v, (ccy === 'KRW' || ccy === 'JPY' ? 0 : 2) + extra) : '-');
// 누름단추 묶음에 붙이는 이름표(label 로 감싸면 이름표를 눌렀을 때 첫 단추가 눌리므로 div 로 감싼다)
const group = (label, control) => h('div', { class: 'field' }, h('span', { class: 'field-l' }, label), control);
const head = (t, sub) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, t), sub ? h('span', { class: 'sub' }, sub) : null);
// 손익 칸: 보이는 자릿수로 반올림하면 0 이 되는 값은 오르내림 표시 없이 0 으로 적는다(▼ 0.00 처럼 보이지 않게)
const pnl = (v, ccy) => { if (!isNum(v)) return '-'; const k = 10 ** (ccy === 'KRW' || ccy === 'JPY' ? 0 : 2), r = Math.round(v * k) / k || 0; return chg(r, 0, money(r, ccy)); };
// 받지 못한 까닭을 화면에 적을 글로 다듬는다(공용 요청 함수가 덧붙이는 뜻 없는 꼬리는 뗀다)
const errText = (e) => String((e && e.message) || e).replace(/\s*—\s*\[object Object\]\s*$/, '');

// 지금 호가를 가까운 값부터 차례로 채운다. 매수는 매도 호가를, 매도는 매수 호가를 쓴다.
export function simulate(bk, side, mode, amount) {
  if (!bk || !(amount > 0)) return null;
  const lv = side === 'buy' ? bk.asks : bk.bids, m = midOf(bk);
  let rq = mode === 'qty' ? amount : Infinity, rv = mode === 'quote' ? amount : Infinity, qty = 0, cost = 0, used = 0, last = NaN;
  for (const [p, s] of lv) { if (rq <= 1e-12 || rv <= 1e-9) break; const take = Math.min(s, rq, rv / p); if (!(take > 0)) break; qty += take; cost += take * p; rq -= take; rv -= take * p; used++; last = p; }
  if (!(qty > 0)) return null;
  const avg = cost / qty, done = mode === 'qty' ? qty : cost;
  return { qty, cost, avg, mid: m, best: lv[0][0], last, used, total: lv.length, partial: done < amount * (1 - 1e-9), slipBp: slipOf(side, avg, m), impactBp: slipOf(side, avg, lv[0][0]) };
}
// 평균 체결가가 기준값보다 불리한 정도(bp). 중간값이 없으면(한쪽 호가뿐) 셈하지 않는다
const slipOf = (side, avg, base) => (base == null ? null : (side === 'buy' ? avg / base - 1 : 1 - avg / base) * 1e4);

// 주식용: 한 주 단위로만 채운다. 금액 기준이면 그 돈으로 채울 수 있는 만큼만 채우고, 한 주 값에 못 미쳐 남는 돈은 left 로 돌려준다.
// partial 은 '보이는 호가를 다 쓰고도 주문이 남았다'는 뜻이다(남은 돈이 한 주 값에 못 미쳐 멈춘 것은 partial 이 아니다).
export function simulateShares(bk, side, mode, amount) {
  if (!bk || !(amount > 0)) return null;
  const lv = side === 'buy' ? bk.asks : bk.bids, m = midOf(bk);
  let rq = mode === 'qty' ? Math.floor(amount + 1e-9) : Infinity, rv = mode === 'quote' ? amount : Infinity, qty = 0, cost = 0, used = 0, last = NaN, ended = false;
  for (const [p, s] of lv) {
    const have = Math.floor(s + 1e-9); if (!(p > 0) || !(have > 0)) continue;                 // 잔량이 없는 단계는 건너뛴다
    const take = Math.min(have, rq, Math.floor(rv / p + 1e-9));
    if (take > 0) { qty += take; cost += take * p; rq -= take; rv -= take * p; used++; last = p; }
    if (take < have) { ended = true; break; }                                                  // 이 단계의 잔량이 남았다 = 주문이 여기서 끝났다
  }
  if (!(qty > 0)) return null;
  const avg = cost / qty;
  return { qty, cost, avg, mid: m, best: lv[0][0], last, used, total: lv.length, partial: !ended && (mode === 'qty' ? rq > 0 : rv >= last), left: mode === 'quote' ? rv : 0,
    slipBp: slipOf(side, avg, m), impactBp: slipOf(side, avg, lv[0][0]) };
}

const EMPTY_BOOK = /장이 열리기 전/;   // 서버와 이 화면이 "호가가 비어 있음"을 알릴 때 쓰는 말

// 한국 주식 정규장 시간(평일 09:00~15:30, 한국 시각)인지. 공휴일·임시 휴장은 알지 못한다.
export function krxOpen(nowMs) {
  const k = new Date(nowMs + 9 * 3600000), day = k.getUTCDay(), min = k.getUTCHours() * 60 + k.getUTCMinutes();
  return day >= 1 && day <= 5 && min >= 540 && min < 930;
}

// 지금 보는 호가로 모의 체결을 적어도 되는가. 안 되면 그 까닭을, 되면 null 을 준다.
//  err: 마지막 요청이 실패했는가, paused: 사용자가 일부러 멈춰 둔 호가인가(멈춘 호가를 들여다보고 적는 것은 막지 않는다), at: 호가를 받은 시각, every: 받는 간격(모두 ms)
export function fillBlock({ err, paused, at, every, now }) {
  if (err) return '호가를 새로 받지 못하고 있어 적을 수 없습니다. 다시 받으면 적을 수 있습니다.';
  return !paused && now - at > Math.max(30000, 3 * every) ? '보이는 호가가 오래돼 적을 수 없습니다. 새 호가를 받으면 적을 수 있습니다.' : null;
}

// 체결 기록에서 보유 수량·평균 단가·실현 손익을 다시 계산한다(평균 단가 방식, 현물 기준이라 보유분까지만 판다).
// carry: 장부에서 덜어 낸 앞선 체결들의 합계(positions 의 한 줄과 같은 모양, 열쇠는 '거래소|종목'). 여기에 이어서 계산한다
export function positions(fills, carry = {}) {
  const P = {}; for (const [k, c] of Object.entries(carry)) P[k] = { ...c };
  for (const f of [...fills].sort((a, b) => a.t - b.t)) {
    const k = `${f.ex}|${f.pair}`, p = (P[k] = P[k] || { key: k, ex: f.ex, pair: f.pair, qty: 0, avg: 0, realized: 0, fees: 0, n: 0 });
    if (f.side === 'buy') { p.avg = (p.qty * p.avg + f.qty * f.avg) / (p.qty + f.qty); p.qty += f.qty; }
    else { const q = Math.min(f.qty, p.qty); p.realized += q * (f.avg - p.avg); p.qty -= q; if (p.qty < 1e-12) { p.qty = 0; p.avg = 0; } }
    p.fees += f.fee || 0; p.n++;
  }
  return Object.values(P);
}

// 모의 장부는 'ob:paper' 에 둔다. 예전에는 'paper' 를 썼는데, 전략 모의 운용(paperrun.js)이 같은 이름에 다른 모양(배열)을 저장해 서로 지우게 되어 옮겼다.
// 예전 자리에 이 화면의 장부({fills})가 남아 있으면 처음 한 번 그대로 가져온다(옛 자리는 건드리지 않는다).
// extra: 저장에 실패해 아직 이 창에만 있는 체결. 다른 탭이 적은 것을 지우지 않도록 늘 지금 저장된 장부에 더한다
export function mergeFills(saved, extra) { const have = new Set(saved.map((f) => f.id)); return [...saved, ...extra.filter((f) => !have.has(f.id))]; }
// 체결 기록은 최근 것만 남기고, 앞선 것은 종목별 합계(carry)로 접어 둔다. 그냥 버리면 그 체결로 산 보유분과 실현 손익이 사라진다
export const KEEP_FILLS = 500;
export function trimPaper(paper, max = KEEP_FILLS) {
  if (paper.fills.length <= max) return paper;
  const drop = new Set([...paper.fills].sort((a, b) => a.t - b.t).slice(0, paper.fills.length - max));
  return { ...paper, fills: paper.fills.filter((f) => !drop.has(f)), carry: Object.fromEntries(positions([...drop], paper.carry).map((p) => [p.key, p])) };
}
// 저장된 장부를 정해진 모양 { fills, carry, lost } 로. lost: 예전 판이 500건을 넘긴 앞의 기록을 버렸을 수 있는 장부(그때는 합계를 남기지 않았다)
export function cleanPaper(got) {
  const carry = {}; for (const [k, c] of Object.entries(got.carry || {})) if (c && ['qty', 'avg', 'realized', 'fees', 'n'].every((x) => isNum(c[x]))) carry[k] = { key: k, ex: c.ex, pair: c.pair, qty: c.qty, avg: c.avg, realized: c.realized, fees: c.fees, n: c.n };
  return { fills: got.fills, carry, lost: got.lost === true || (!got.carry && got.fills.length >= KEEP_FILLS) };
}
function loadPaper() {
  const mine = store.get('ob:paper', null); if (mine && Array.isArray(mine.fills)) return cleanPaper(mine);
  const old = store.get('paper', null); if (old && !Array.isArray(old) && Array.isArray(old.fills) && old.fills.length) { const moved = cleanPaper(old); store.set('ob:paper', moved); return moved; }
  return cleanPaper({ fills: [] });
}

// 저장하지 못해 이 창에만 남은 체결. 다른 보기로 옮기면 이 화면은 새로 그려지므로, 사라지지 않게 화면 밖에 둔다
let unsaved = [];

// 거래소 비교: 같은 코인의 바이낸스(테더)와 업비트(원) 값을 나란히. 이 칸이 화면에 보이는 동안에만 받는다.
const COMPARE_EVERY = 5000, COMPARE_RETRY = 15000;
const COMPARE_WHY = { old: '받은 지 오래된 값', skew: '두 거래소의 값을 받은 시각이 벌어짐' };
function compareCard(isPaused) {
  let alive = true, busy = false, doneAt = 0, gotAt = 0, wait = COMPARE_EVERY, last = null, fxItem = null, fxErr = '', fxBusy = false;   // doneAt: 마지막으로 물어본 때, gotAt: 그 가운데 값이 하나라도 온 때. last: 마지막으로 받은 호가 { got, usdt, now, errs }, fxItem: 환율 시세(못 받으면 앞의 것을 그 시각과 함께 계속 쓴다)
  const status = h('span', { class: 'muted' }), top = h('div', { class: 'stats' }), why = h('div'), pct = (v) => (isNum(v) ? chg(Math.round(v * 1e4) / 1e4 || 0, 2) : '-'), bp = (v) => (isNum(v) ? `${fmt.num(v, 2)}bp` : '-');
  const tbl = table({ rows: COINS.map(([coin, name]) => ({ coin, name })), columns: [{ key: 'coin', label: '코인', render: (r) => h('span', null, r.coin, ' ', h('span', { class: 'muted' }, r.name)) },
    { key: 'byFx', label: '차이 (환율 기준)', title: '업비트 값 ÷ (바이낸스 값 × 환율) − 1. 흔히 김치 프리미엄이라고 부르는 값', align: 'r', render: (r) => pct(r.byFx) },
    { key: 'byTether', label: '차이 (테더 기준)', title: '업비트 값 ÷ (바이낸스 값 × 업비트의 테더 값) − 1', align: 'r', render: (r) => pct(r.byTether) },
    { key: 'binance', label: '바이낸스 (USDT)', title: '매수·매도 호가의 중간값', align: 'r', render: (r) => fmt.price(r.binance, 'USD') }, { key: 'inWon', label: '바이낸스를 환율로 바꾼 값 (원)', align: 'r', render: (r) => fmt.price(r.inWon, 'KRW') },
    { key: 'upbit', label: '업비트 (원)', title: '매수·매도 호가의 중간값', align: 'r', render: (r) => fmt.price(r.upbit, 'KRW') },
    { key: 'spreadB', label: '호가 차이 (바이낸스)', align: 'r', render: (r) => bp(r.spreadB) }, { key: 'spreadU', label: '호가 차이 (업비트)', align: 'r', render: (r) => bp(r.spreadU) }] });
  const el = card(head('거래소 비교', '바이낸스와 업비트의 같은 코인'), top, status, tbl, why,
    note("'환율 기준'은 업비트 값 ÷ (바이낸스 값 × 환율) − 1이며, 흔히 김치 프리미엄이라고 부르는 값입니다. 테더(USDT)를 1달러로 보고 셈합니다. '테더 기준'은 환율 대신 업비트에서 실제로 거래되는 테더 값을 씁니다. 두 값이 다르면 그만큼은 코인이 아니라 테더에 붙은 웃돈입니다."),
    note('환율은 외환 시장이 쉬는 주말과 휴일에 멈춥니다. 그동안의 환율 기준 차이는 멈춘 환율로 셈한 값입니다. 수수료, 보내는 데 걸리는 시간, 입출금 제한과 규정은 넣지 않았으니 이 차이만큼 벌 수 있다는 뜻이 아닙니다. 호가 차이는 가장 가까운 매도 호가와 매수 호가의 간격이고, 1bp는 0.01%입니다.'));
  const drawStatus = () => {
    const at = gotAt ? `${new Date(gotAt).toLocaleTimeString('ko-KR')}에 받은 값` : '', missed = doneAt > gotAt;   // missed: 마지막에는 아무 값도 오지 않았다
    mount(status, isPaused() ? `${at ? `${at} · ` : ''}멈춘 상태` : !doneAt ? '두 거래소의 값을 받는 중…' : missed ? `두 거래소의 값을 받지 못했습니다 · 이 칸이 보이는 동안 ${wait / 1000}초마다 다시 시도함` : `${at} · 이 칸이 보이는 동안 ${wait / 1000}초마다 새로 받음`);
  };
  const draw = () => {
    const { got, usdt, now, errs } = last, fx = fxOf(fxItem, now), rows = COINS.map(([coin, name], i) => ({ coin, name, ...compareCoin({ b: got[i][0], u: got[i][1], usdt, fx: fx && fx.price, now }) }));
    const said = [...errs, fxErr && `환율: ${fxErr}`, ...rows.filter((r) => COMPARE_WHY[r.why]).map((r) => `${r.coin}: ${COMPARE_WHY[r.why]}`), ...['old', 'skew'].map((w) => [w, rows.filter((r) => r.whyTether === w).map((r) => r.coin)]).filter(([, c]) => c.length).map(([w, c]) => `${c.join('·')}의 테더 기준: ${w === 'old' ? '테더 값이 받은 지 오래됨' : '테더 값과 코인 값을 받은 시각이 벌어짐'}`)].filter(Boolean);
    mount(top, stat('환율 (1달러)', fx ? `${fmt.price(fx.price, 'KRW/USD')}원` : '-', fx ? `${fmt.at(fx.at, 'Asia/Seoul')} 값(한국 시각)${fx.stopped ? ' · 멈춘 환율' : ''}` : fxErr ? '받지 못함' : '받는 중…'), stat('업비트의 테더 (1 USDT)', usdt ? `${fmt.num(usdt.mid, 1)}원` : '-', usdt ? '' : '받지 못함'), stat('테더에 붙은 웃돈', pct(tetherPremium(usdt, fx && fx.price)), '테더 값 ÷ 환율 − 1'));
    mount(why, said.length ? warn(`받지 못했거나 비워 둔 값: ${said.join(' · ')}`) : null); tbl.update(rows); drawStatus();
  };
  // 환율은 천천히 바뀌므로 호가가 기다리지 않게 따로 받는다(같은 환율은 1분 동안 다시 묻지 않는다)
  const loadFx = async () => {
    if (fxBusy) return; fxBusy = true;
    try { const j = await getSpark(['KRW=X'], '5m', '1d'), item = j.items && j.items['KRW=X']; fxErr = item ? '' : '답에 값이 없음'; if (item) fxItem = item; } catch (e) { fxErr = errText(e); }
    fxBusy = false; if (alive && last) draw();
  };
  const cycle = async () => {
    busy = true; loadFx(); const errs = new Set(), got = [];
    const get = async (ex, pair) => { try { const q = quoteOf(await getOrderbook(ex, pair, 5)); if (!q) errs.add(`${EX[ex].name}: ${pair}의 호가가 비어 있음`); return q; } catch (e) { errs.add(`${EX[ex].name}: ${errText(e)}`); return null; } };
    // 위 호가창의 요청이 밀리지 않도록 코인은 하나씩 차례로 받고, 한 코인의 두 거래소 값만 같이 받아 시각을 맞춘다.
    // 테더 값은 모든 코인과 견주므로 가운데에서 받는다(맨 앞에서 받으면 답이 느릴 때 뒤쪽 코인과 시각이 벌어진다)
    let usdt = null;
    for (const [i, [coin]] of COINS.entries()) { if (!alive) return; if (i === COINS.length / 2) usdt = await get('upbit', 'KRW-USDT'); got.push(await Promise.all([get('binance', `${coin}USDT`), get('upbit', `KRW-${coin}`)])); }
    if (!alive) return;
    const some = !!usdt || got.flat().some(Boolean); last = { got, usdt, now: Date.now() / 1000, errs }; doneAt = Date.now(); if (some) gotAt = doneAt; wait = some ? COMPARE_EVERY : COMPARE_RETRY; busy = false; draw();
  };
  const onScreen = () => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight; };
  const step = () => { if (!busy && !isPaused() && document.visibilityState === 'visible' && Date.now() - doneAt >= wait && onScreen()) cycle(); };
  const timer = setInterval(step, 1000); drawStatus();
  return { el, pause: drawStatus, stop: () => { alive = false; clearInterval(timer); } };
}

export default {
  id: 'orderbook', title: '호가·모의매매', uses: [],
  async render(root, ctx) {
    const headSymbol = () => (ctx && ctx.state && ctx.state.symbol) || '', krName = (code) => { if (!ctx || typeof ctx.nameOf !== 'function') return ''; for (const sfx of ['.KS', '.KQ']) { const s = `${code}${sfx}`, n = ctx.nameOf(s); if (n && n !== s) return n; } return ''; };
    const saved = store.get('ob:state', {}) || {}, st = { ex: EX[saved.ex] ? saved.ex : 'binance', pair: saved.pair, depth: saved.depth, paused: false };
    // 위쪽 종목이 지난번과 다르면 그 종목의 호가로 연다. 같으면 여기서 직접 고른 호가를 그대로 둔다(위쪽이 비트코인이어도 솔라나를 골라 볼 수 있게)
    const want = saved.head !== headSymbol() ? headPair(headSymbol(), st.ex) : null; if (want) Object.assign(st, want);
    if (EX[st.ex].shares ? !isKrCode(st.pair) : !EX[st.ex].pairs.some((p) => p[0] === st.pair)) st.pair = EX[st.ex].shares ? '005930' : EX[st.ex].pairs[0][0];
    if (![10, 20, 50].includes(st.depth)) st.depth = 20;
    let alive = true, inflight = null, book = null, lastErr = null, fails = 0, lat = [], lastAt = 0, wipeArmed = 0, timer = 0, seenHead = headSymbol(), lastCode = EX[st.ex].shares ? st.pair : '', dead = false;   // dead: 없는 종목 코드라 다시 받지 않는 상태
    const marks = {}, askedAt = {}, order = { side: 'buy', mode: 'quote', amount: EX[st.ex].defQuote, fee: EX[st.ex].fee };
    let paper = null;
    const reload = () => { const got = loadPaper(); paper = { ...got, fills: mergeFills(got.fills, unsaved) }; };
    const savePaper = () => { const next = trimPaper(paper), ok = store.set('ob:paper', next); if (ok) { paper = next; unsaved = []; } return ok; };
    reload(); if (unsaved.length && savePaper()) toast('앞서 저장하지 못했던 모의 체결을 저장했습니다');
    const E = () => EX[st.ex], px = (v) => fmt.price(v, E().ccy), save = () => store.set('ob:state', { ex: st.ex, pair: st.pair, depth: st.depth, head: seenHead });   // head: 그때 위쪽에서 보던 종목
    const pairLabel = (ex, pair) => { if (!(EX[ex] && EX[ex].shares)) return pairName(ex, pair); const n = krName(pair); return n ? `${n} ${pair}` : pair; };
    const amt = (ex, v, pair) => (EX[ex] && EX[ex].shares ? `${fmt.int(v)}주` : `${sz(v)} ${baseOf(ex, pair)}`);          // 수량 + 단위
    const won = (text) => (E().shares ? `${text}원` : `${text} ${E().quote}`);                                               // 금액 + 단위
    const sim = () => (E().shares ? simulateShares : simulate)(book, order.side, order.mode, order.amount);
    // 새로 받는 간격: 가상자산은 2.5초. 한국 주식은 3초, 장이 닫혀 있으면 10초, 받지 못하고 있으면 15초
    const every = () => (!E().shares ? E().every : lastErr ? KRX_RETRY_EVERY : krxOpen(Date.now()) ? E().every : KRX_CLOSED_EVERY);
    const el = Object.fromEntries(['status', 'pair', 'ladder', 'stats', 'lat', 'form', 'sim', 'pos', 'fills'].map((k) => [k, h(k === 'status' || k === 'pair' ? 'span' : 'div', { class: k === 'status' ? 'muted' : k === 'pair' ? '' : 'col' })]));
    const depthPlot = xyPlot({ height: 220, xType: 'linear', xFormat: (v) => px(v), xTip: (v) => `가격 ${px(v)}`, yFormat: sz, yZero: true, legend: true, title: '누적 호가 깊이', xLabel: '가격', yLabel: '누적 수량', series: [] });
    const pauseBtn = button('멈춤', () => { st.paused = !st.paused; pauseBtn.textContent = st.paused ? '다시 받기' : '멈춤'; pauseBtn.classList.toggle('on', st.paused); drawStatus(); drawGuard(); compare.pause(); if (!st.paused) { poll(); heldPoll(); tick(); } }, 'sm'), compare = compareCard(() => st.paused);
    const fillBtn = button('모의 체결 (장부에 적기)', () => doFill(), 'primary'), fillWhy = h('span', { class: 'muted' });
    // marks: 종목마다 마지막으로 본 값 { v, side, at }. 보고 있지 않은 보유 종목의 값은 heldPoll 이 따로 새로 받는다
    const hms = (ms) => new Date(ms).toLocaleTimeString('ko-KR'), gotMs = (ob) => (isNum(ob.fetchedAt) ? ob.fetchedAt * 1000 : Date.now()), setMark = (key, ob) => { const m = markOf(ob); if (m) marks[key] = { ...m, at: gotMs(ob) }; };

    const secs = (ms) => fmt.num(ms / 1000, ms % 1000 ? 1 : 0);
    const drawStatus = () => {
      const closed = E().shares && !krxOpen(Date.now()), empty = !!E().shares && !dead && EMPTY_BOOK.test(lastErr || '');   // empty: 답은 왔지만 호가가 비어 있음(장이 열리기 전 등). 고장이 아니다
      mount(el.status, dead ? `호가를 받지 못했습니다: ${lastErr} 다시 시도하지 않으니 코드를 고친 뒤 '보기'를 눌러 주세요.`
        : empty ? `호가가 아직 비어 있습니다(장이 열리기 전이거나 거래가 멈춘 종목) · ${st.paused ? '멈춘 상태' : `${secs(every())}초마다 다시 확인합니다`}`
        : lastErr ? `${lastErr.startsWith('호가를 받지 못했습니다') ? lastErr : `호가를 받지 못했습니다: ${lastErr}`} · ${st.paused ? '멈춘 상태' : `${E().shares ? `${secs(every())}초마다 다시 시도합니다` : '계속 다시 시도합니다'} (${fails}번 실패)`}`
        : !book ? '호가를 받는 중…' : `${E().name} ${pairLabel(st.ex, st.pair)} · 마지막으로 받은 시각 ${hms(lastAt)}${st.paused ? ' · 멈춘 상태' : ` · ${closed ? '장이 닫혀 있어 ' : ''}${secs(every())}초마다 새로 받음`}`);
    };

    const drawBook = () => {
      const bids = book.bids, asks = book.asks, m = midOf(book), mark = markOf(book), spread = m == null ? null : asks[0][0] - bids[0][0], cumOf = (lv) => { let s = 0; return lv.map((x) => (s += x[1])); }, cb = cumOf(bids), ca = cumOf(asks);
      const none = !asks.length ? 'ask' : !bids.length ? 'bid' : '', noneText = none && `${none === 'ask' ? '매도' : '매수'} 호가 없음${E().shares ? ` · ${LIMIT[none]}` : ''}`;
      const spreadText = m == null ? '-' : fmt.num(spread, fmt.priceDigits(m, E().ccy)), spreadBp = m == null ? '' : bpText((spread / m) * 1e4), shares = !!E().shares, qn = (v) => qf(st.ex, v), unit = shares ? '주' : '';
      const both = m != null ? Math.min(bids.length, asks.length) : Infinity, na = Math.min(15, asks.length, both), nb = Math.min(15, bids.length, both), n = Math.max(na, nb), mx = Math.max(0, ...asks.slice(0, na).map((x) => x[1]), ...bids.slice(0, nb).map((x) => x[1])), base = baseOf(st.ex, st.pair), q = E().quote;
      const row = (x, cum, side) => h('tr', null, h('td', { class: 'r' }, px(x[0])), h('td', { class: 'r dc' }, h('i', { class: `depth ${side}`, style: { width: `${mx > 0 ? (x[1] / mx) * 100 : 0}%` } }), qn(x[1])), h('td', { class: 'r muted' }, qn(cum)));
      mount(el.ladder, shares && !krxOpen(Date.now()) ? warn('장이 닫혀 있어 마지막 호가가 그대로 보입니다. 정규장은 평일 09:00~15:30(한국 시각)이며, 공휴일은 가려내지 못합니다.') : null,
        h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', { class: 'r' }, `가격 (${q})`), h('th', { class: 'r' }, `수량 (${base})`), h('th', { class: 'r' }, '누적'))),
          h('tbody', null, asks.slice(0, na).map((x, i) => row(x, ca[i], 'ask')).reverse(), none ? h('tr', null, h('td', { class: 'r b' }, '-'), h('td', { colspan: 2, class: 'muted' }, noneText)) : h('tr', null, h('td', { class: 'r b' }, px(m)), h('td', { colspan: 2, class: 'muted' }, `중간값 · 호가 차이 ${spreadText} (${spreadBp})`)), bids.slice(0, nb).map((x, i) => row(x, cb[i], 'bid')))),
        none && shares ? note(none === 'ask' ? '팔려는 주문이 없습니다. 하루에 오를 수 있는 가장 높은 값(상한가)까지 오르면 사려는 주문만 남아 이렇게 보이곤 합니다. 중간값과 호가 차이는 낼 수 없습니다.' : '사려는 주문이 없습니다. 하루에 내릴 수 있는 가장 낮은 값(하한가)까지 내리면 팔려는 주문만 남아 이렇게 보이곤 합니다. 중간값과 호가 차이는 낼 수 없습니다.') : null,
        shares ? note(`위쪽이 매도 호가, 아래쪽이 매수 호가입니다. 네이버 금융은 매수·매도 5단계씩만 줍니다(이번에 받은 것: 매도 ${asks.length}단계 · 매수 ${bids.length}단계). 그 바깥에 쌓인 호가는 여기서 보이지 않습니다.`)
          : note(`위쪽이 매도 호가, 아래쪽이 매수 호가입니다. 사다리는 가까운 ${n}단계만 보여 주고, 깊이 그림과 모의 체결은 받은 ${bids.length}단계를 모두 씁니다.${st.ex === 'upbit' && st.depth > 30 ? ' 업비트는 30단계까지만 줍니다.' : ''}`),
        shares ? warn('이 호가는 약 20분 늦은 값입니다(시세와 견줘 직접 잰 값). 더 새로운 가격은 위쪽 현재가를 보세요. 출처: 네이버 금융 호가(비공식 주소).') : null);
      const bv = cb[cb.length - 1] || 0, av = ca[ca.length - 1] || 0, imb = (bv - av) / (bv + av), val = (lv) => lv.reduce((s, x) => s + x[0] * x[1], 0), xt = shares ? book.extra || {} : {};
      mount(el.stats, h('div', { class: 'stats' }, stat('중간값', px(m), none ? noneText : q), stat('호가 차이', spreadText, spreadBp), stat('매수 잔량', `${qn(bv)}${unit}`, bids.length ? `${fmt.compact(val(bids))} ${q}` : '호가 없음'), stat('매도 잔량', `${qn(av)}${unit}`, asks.length ? `${fmt.compact(val(asks))} ${q}` : '호가 없음'), stat('잔량 불균형', fmt.spct(imb, 0), imb > 0 ? '매수 쪽이 많음' : imb < 0 ? '매도 쪽이 많음' : '같음'),
          isNum(xt.prevClose) && xt.prevClose > 0 ? stat('전일 종가 대비', chg(mark.v / xt.prevClose - 1), `전일 종가 ${px(xt.prevClose)}원 · ${!none ? '중간값' : none === 'ask' ? '가장 높은 매수 호가' : '가장 낮은 매도 호가'} 기준`, '전일 종가와 견준 값입니다. 위쪽 시세 줄의 등락률과 조금 다른 까닭은 호가가 약 20분 늦고, 체결가가 아니라 호가로 셈하기 때문입니다') : null),
        barList([{ label: '매수 잔량', value: bv, color: '--up', text: qn(bv) }, { label: '매도 잔량', value: av, color: '--down', text: qn(av) }], { labelWidth: 70 }),
        note(`잔량 불균형 = (매수 잔량 − 매도 잔량) ÷ 합계, 받은 ${shares || none ? `매수 ${bids.length}단계 · 매도 ${asks.length}단계` : `${bids.length}단계`} 기준입니다. 호가는 눈 깜짝할 새 바뀌고 취소될 수 있어 방향을 알려 주는 값이 아닙니다.`),
        isNum(xt.totalAsk) && isNum(xt.totalBid) ? note(`네이버가 함께 주는 총잔량은 매도 ${fmt.int(xt.totalAsk)}주 · 매수 ${fmt.int(xt.totalBid)}주입니다. 위의 5단계 합과 다르면 그 바깥 단계까지 더한 값으로 보이는데, 몇 단계까지인지는 확인하지 못했습니다.`) : null);
      const top = Math.max(bv, av), yd = shares ? 0 : top >= 1000 ? 0 : top >= 10 ? 1 : top >= 1 ? 2 : 4;
      depthPlot.update({ yFormat: (v) => fmt.num(v, yd), xLabel: `가격 (${q})`, yLabel: `누적 수량 (${base})`, vlines: m == null ? [] : [{ x: m, label: '중간값' }],
        series: [{ name: '매수 누적', type: 'area', color: '--up', x: bids.map((x) => x[0]).reverse(), y: cb.slice().reverse() }, { name: '매도 누적', type: 'area', color: '--down', x: asks.map((x) => x[0]), y: ca }].filter((s) => s.x.length) });
      const now = lat[lat.length - 1], so = [...lat].sort((a, b) => a - b), med = so.length % 2 ? so[(so.length - 1) / 2] : (so[so.length / 2 - 1] + so[so.length / 2]) / 2, far = E().far;
      mount(el.lat, h('div', { class: 'stats' }, stat('응답 시간 (이번)', `${Math.round(now)}ms`, ''), stat(`최근 ${lat.length}번 중앙값`, `${Math.round(med)}ms`, `가장 빠른 값 ${Math.round(so[0])}ms · 가장 느린 값 ${Math.round(so[so.length - 1])}ms`)),
        note(`이 화면 → 대시보드 서버(이 컴퓨터) → ${far}를 다녀온 왕복 시간입니다. 거래소 안에서 주문이 처리되는 지연이 아니며, 실제 체결 속도와는 다릅니다.${shares ? ' 호가가 거래소에서 네이버까지 오는 데 걸린 시간도 여기에는 들어 있지 않습니다.' : ''} 같은 호가는 대시보드 서버가 ${fmt.num(E().keep, 1)}초 동안 다시 쓰므로 그때는 몇 ms로 짧게 나옵니다. ${far}를 처음 부를 때와 아래 거래소 비교가 함께 받는 동안에는 길게 나올 수 있습니다.`));
    };

    const held = () => { const p = positions(paper.fills, paper.carry).find((x) => x.ex === st.ex && x.pair === st.pair); return p ? p.qty : 0; };
    const drawSim = () => {
      const base = baseOf(st.ex, st.pair), q = E().quote, shares = !!E().shares, qa = (v) => amt(st.ex, v, st.pair);
      if (!book) { mount(el.sim, note('호가를 받으면 계산합니다.')); fillBtn.disabled = true; mount(fillWhy, ''); return; }
      const s = sim(), side = order.side === 'buy' ? book.asks : book.bids;
      if (!s) {
        mount(el.sim, note(!side.length ? `${order.side === 'buy' ? '매도' : '매수'} 호가가 없어 시장가 ${order.side === 'buy' ? '매수' : '매도'}는 체결되지 않습니다${shares ? `(${LIMIT[order.side === 'buy' ? 'ask' : 'bid']})` : ''}.` : shares && order.amount > 0 ? (order.mode === 'qty' ? '주식 수량은 한 주 단위로 1 이상 넣어 주세요.' : `이 금액으로는 한 주도 채울 수 없습니다. 가장 가까운 호가는 ${px(side[0][0])}원입니다.`) : '수량이나 금액을 0보다 크게 넣어 주세요.'));
        fillBtn.disabled = true; mount(fillWhy, ''); return;
      }
      const fee = s.cost * (order.fee / 100), have = held(), short = order.side === 'sell' && s.qty > have * (1 + 1e-9);
      mount(el.sim, !s.partial ? null : shares ? warn(`보이는 ${s.total}단계 안에서는 다 채워지지 않습니다. 그 잔량으로는 ${qa(s.qty)}(${money(s.cost, E().ccy)}원)까지만 채울 수 있어 나머지는 체결되지 않은 것으로 봅니다. 실제 시장에는 그 바깥에도 호가가 있지만 이 출처로는 보이지 않습니다.`)
        : warn(`받은 호가 ${s.total}단계의 잔량으로는 ${order.mode === 'qty' ? `${sz(s.qty)} ${base}` : `${fmt.compact(s.cost)} ${q}`}까지만 채울 수 있습니다. 나머지는 체결되지 않은 것으로 봅니다.`),
        kv([['채워지는 수량', qa(s.qty)], ['평균 체결가', won(px(s.avg))], ['체결 금액', won(money(s.cost, E().ccy))], ['중간값 대비 슬리피지', bpText(s.slipBp), s.mid == null ? '한쪽 호가가 없어 중간값을 낼 수 없습니다' : '평균 체결가가 중간값보다 불리한 정도. 1bp = 0.01%'], ['가장 좋은 호가 대비', bpText(s.impactBp), '주문이 호가를 먹어 들어가며 생기는 가격 밀림'],
          ['쓴 호가 단계', `${s.used} / ${s.total}단계 (마지막 ${px(s.last)})`], [`수수료 (${fmt.num(order.fee, 3)}%)`, won(money(fee, E().ccy, 2))], [order.side === 'buy' ? '내는 금액 (수수료 포함)' : '받는 금액 (수수료 뺌)', won(money(order.side === 'buy' ? s.cost + fee : s.cost - fee, E().ccy))],
          shares && order.mode === 'quote' ? [order.side === 'buy' ? '쓰지 않고 남는 금액' : '채우지 못하고 남는 금액', won(money(s.left, E().ccy)), s.partial ? '보이는 호가가 모자라 채우지 못한 금액' : '한 주 값에 못 미쳐 채우지 않은 금액'] : null]),
        shares ? note('주식은 한 주 단위로만 채웁니다. 이 계산은 약 20분 늦게 온 호가로 한 것이라 지금 주문하면 값이 다를 수 있습니다. 팔 때 붙는 세금(증권거래세 등)은 넣지 않았고, 수수료는 증권사마다 다릅니다.') : null);
      shortWhy = short ? `모의 장부의 보유 수량(${qa(have)})보다 많아 적을 수 없습니다(현물 기준). 위 계산은 그대로 볼 수 있습니다.` : ''; drawGuard();
    };
    // 적어도 되는 때인지 단추에 나타낸다. 답이 끊기면 호가는 그대로인데 시간만 가므로 간격마다 다시 본다
    let shortWhy = '';
    const blocked = () => fillBlock({ err: lastErr, paused: st.paused, at: lastAt, every: every(), now: Date.now() });
    const drawGuard = () => { if (!book || !sim()) return; const why = shortWhy || blocked(); fillBtn.disabled = !!why; mount(fillWhy, why || `${st.paused ? '멈춘 상태입니다. ' : ''}${hms(lastAt)}에 받은 호가로 한 이 계산을 그대로 모의 장부에 적습니다. 실제 주문이 아닙니다.`); };
    const doFill = () => {
      const s = sim(); if (!s) return; const why = blocked(); if (why) { toast(why); drawGuard(); return; } reload();
      if (order.side === 'sell' && s.qty > held() * (1 + 1e-9)) { toast('보유 수량보다 많이 팔 수 없습니다'); drawSim(); drawPos(); drawFills(); return; }
      const one = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, t: Date.now(), quoteAt: lastAt, ex: st.ex, pair: st.pair, side: order.side, qty: s.qty, avg: s.avg, cost: s.cost, fee: s.cost * (order.fee / 100), slipBp: s.slipBp, mid: s.mid, partial: s.partial }; paper.fills.push(one);
      unsaved.push(one); if (savePaper()) toast('모의 장부에 적었습니다 (실제 주문 아님)'); else toast("모의 장부에 저장하지 못했습니다. 창을 닫거나 새로고침하기 전에 'CSV 내려받기'로 남겨 두세요", { ms: 12000 });
      drawSim(); drawPos(); drawFills();
    };

    const drawForm = () => {
      const base = baseOf(st.ex, st.pair), q = E().quote, shares = !!E().shares;
      mount(el.form, h('div', { class: 'row' }, group('방향', segmented([['buy', '매수'], ['sell', '매도']], order.side, (v) => { order.side = v; drawSim(); }, '방향')),
        group('기준', segmented([['quote', `금액 (${q})`], ['qty', `수량 (${base})`]], order.mode, (v) => { order.mode = v; order.amount = v === 'quote' ? E().defQuote : !book ? (shares ? 1 : 0.01) : shares ? Math.max(1, Math.round(E().defQuote / markOf(book).v)) : +(E().defQuote / markOf(book).v).toPrecision(2); drawForm(); drawSim(); }, '기준')),
        field(order.mode === 'quote' ? `금액 (${q})` : `수량 (${base})`, numInput(order.amount, (v) => { order.amount = v; drawSim(); }, shares && order.mode === 'qty' ? { min: 1, step: 1, width: 130 } : { min: 0, width: 130 })),
        field('수수료 (%)', numInput(order.fee, (v) => { order.fee = Math.max(0, Math.min(5, v)); drawSim(); }, { min: 0, max: 5, step: 0.01, width: 80 }), shares ? '증권사마다 다름 · 세금은 넣지 않음' : '거래소·등급마다 다름')));
    };

    const ccyOf = (ex) => (EX[ex] ? EX[ex].ccy : '');
    const unitOf = (ex) => (!EX[ex] ? '-' : EX[ex].shares ? 'KRW' : EX[ex].quote);   // 장부의 통화 칸(화면과 CSV 가 같은 말을 쓴다): USDT · KRW
    // 보유한 종목의 평가에 쓰는 값. 2분 넘게 새로 받지 못한 값은 지금 값이 아니라고 적는다
    const STALE_MARK = 120000, stale = (m) => Date.now() - m.at > STALE_MARK;
    const markCell = (p) => { const m = marks[p.key]; return m ? h('span', { title: m.side ? `${ONE_SIDE[m.side]}: 중간값 대신 그 호가를 씁니다` : null }, fmt.price(m.v, ccyOf(p.ex)), m.side ? h('span', { class: 'muted' }, ` (${ONE_SIDE[m.side]})`) : null) : h('span', { class: 'muted', title: p.qty > 0 ? '아직 받지 못했습니다' : '보유 수량이 없는 종목은 호가를 열 때만 받습니다' }, '-'); };
    const markAt = (p) => { const m = marks[p.key]; return !m ? '-' : stale(m) ? h('span', { class: 'muted' }, `${hms(m.at)} · 오래된 값`) : hms(m.at); };
    const drawPos = () => {
      const rows = positions(paper.fills, paper.carry);
      mount(el.pos, table({ empty: '아직 모의 체결이 없습니다', rows, columns: [{ key: 'pair', label: '종목', render: (p) => h('span', null, pairLabel(p.ex, p.pair), ' ', h('span', { class: 'muted' }, EX[p.ex] ? EX[p.ex].name : p.ex)) },
        { key: 'ccy', label: '통화', render: (p) => unitOf(p.ex) },
        { key: 'qty', label: '보유 수량', align: 'r', render: (p) => qf(p.ex, p.qty) }, { key: 'avg', label: '평균 단가', align: 'r', render: (p) => (p.qty > 0 ? fmt.price(p.avg, ccyOf(p.ex)) : '-') },
        { key: 'mid', label: '호가 중간값', align: 'r', render: markCell }, { key: 'at', label: '호가 받은 시각', align: 'r', render: markAt },
        { key: 'value', label: '평가 금액', align: 'r', render: (p) => (marks[p.key] && p.qty > 0 ? money(p.qty * marks[p.key].v, ccyOf(p.ex)) : '-') },
        { key: 'unreal', label: '평가 손익', align: 'r', render: (p) => (marks[p.key] && p.qty > 0 ? pnl(p.qty * (marks[p.key].v - p.avg), ccyOf(p.ex)) : '-') },
        { key: 'realized', label: '실현 손익', align: 'r', render: (p) => pnl(p.realized, ccyOf(p.ex)) }, { key: 'fees', label: '수수료 합계', align: 'r', render: (p) => money(p.fees, ccyOf(p.ex), 2) }, { key: 'n', label: '체결 수', align: 'r' }] }));
    };
    const carried = () => Object.values(paper.carry).reduce((n, c) => n + c.n, 0);
    const drawFills = () => mount(el.fills, unsaved.length ? warn(`아직 저장하지 못한 체결이 ${unsaved.length}건 있습니다. 다른 보기로 옮겨도 남아 있고 다음에 저장될 때 함께 저장됩니다. 창을 닫거나 새로고침하면 사라지니 그 전에 'CSV 내려받기'로 남겨 두세요.`) : null, carried() ? note(`앞선 체결 ${fmt.int(carried())}건은 한 줄씩 남기지 않고, 위 표의 보유 수량·평균 단가·실현 손익·수수료에 합쳐 두었습니다.`) : null, paper.lost ? warn(`예전 판은 체결이 ${KEEP_FILLS}건을 넘으면 앞선 기록을 버렸습니다. 이 장부가 그랬다면 보유 수량과 실현 손익이 실제로 적은 것과 다를 수 있습니다.`) : null, table({ maxHeight: 280, empty: '체결 기록이 없습니다', rows: [...paper.fills].reverse(), columns: [{ key: 't', label: '시각', render: (f) => new Date(f.t).toLocaleString('ko-KR') }, { key: 'quoteAt', label: '호가 받은 시각', title: '이 체결을 셈한 호가를 받은 시각. 예전 판이 적은 기록에는 없습니다', render: (f) => (isNum(f.quoteAt) ? hms(f.quoteAt) : '-') }, { key: 'ex', label: '거래소', render: (f) => (EX[f.ex] ? EX[f.ex].name : f.ex) }, { key: 'pair', label: '종목', render: (f) => pairLabel(f.ex, f.pair) },
      { key: 'side', label: '방향', render: (f) => tag(f.side === 'buy' ? '매수' : '매도', f.side === 'buy' ? 1 : -1) }, { key: 'qty', label: '수량', align: 'r', render: (f) => qf(f.ex, f.qty) }, { key: 'avg', label: '평균 체결가', align: 'r', render: (f) => fmt.price(f.avg, ccyOf(f.ex)) },
      { key: 'cost', label: '금액', align: 'r', render: (f) => money(f.cost, ccyOf(f.ex)) }, { key: 'ccy', label: '통화', render: (f) => unitOf(f.ex) }, { key: 'slipBp', label: '슬리피지', align: 'r', render: (f) => bpText(f.slipBp) }, { key: 'fee', label: '수수료', align: 'r', render: (f) => money(f.fee, ccyOf(f.ex), 2) }] }));
    const wipeBtn = button('장부 지우기', () => { if (Date.now() - wipeArmed < 4000) { wipeArmed = 0; wipeBtn.textContent = '장부 지우기'; const empty = cleanPaper({ fills: [] }); if (store.set('ob:paper', empty)) { paper = empty; unsaved = []; toast('모의 장부를 지웠습니다'); } else toast('지운 것을 저장하지 못했습니다. 장부는 그대로입니다'); drawSim(); drawPos(); drawFills(); } else { wipeArmed = Date.now(); wipeBtn.textContent = '정말 지울까요? 한 번 더 누르세요'; setTimeout(() => { if (alive && wipeArmed) { wipeArmed = 0; wipeBtn.textContent = '장부 지우기'; } }, 4000); } }, 'sm');
    // 한국 종목 코드는 표 계산 프로그램이 숫자로 읽어 앞의 0 을 떼지 않도록 'KRX:' 를 붙여 적는다
    const csvBtn = button('CSV 내려받기', () => { if (!paper.fills.length) { toast('내려받을 기록이 없습니다'); return; }
      download('모의장부.csv', `﻿${csv([['시각(이 컴퓨터 기준)', '거래소', '종목', '통화', '방향', '수량', '평균체결가', '금액', '수수료', '슬리피지bp', '체결당시중간값', '일부만채움', '비고', '호가받은시각'], ...Object.values(paper.carry).map((c) => ['', EX[c.ex] ? EX[c.ex].name : c.ex, c.ex === 'krx' ? `KRX:${c.pair}` : c.pair, unitOf(c.ex), '앞선 기록 합계', c.qty, c.avg, '', c.fees, '', '', '', `앞선 체결 ${c.n}건의 보유 수량·평균 단가·수수료 합계. 실현 손익 ${c.realized}`, '']), ...paper.fills.map((f) => [new Date(f.t).toLocaleString('sv-SE'), EX[f.ex] ? EX[f.ex].name : f.ex, f.ex === 'krx' ? `KRX:${f.pair}` : f.pair, unitOf(f.ex), f.side === 'buy' ? '매수' : '매도', f.qty, f.avg, f.cost, f.fee, isNum(f.slipBp) ? f.slipBp.toFixed(3) : '', f.mid, f.partial ? '예' : '', '', isNum(f.quoteAt) ? new Date(f.quoteAt).toLocaleString('sv-SE') : ''])])}`, 'text/csv;charset=utf-8'); }, 'sm');

    const poll = async () => {
      const ex = st.ex, pair = st.pair, depth = st.depth, key = `${ex}|${pair}|${depth}`; if (!alive || inflight === key) return; inflight = key; const t0 = performance.now();
      const mine = () => alive && ex === st.ex && pair === st.pair && depth === st.depth;   // 기다리는 사이 거래소·종목·단계를 바꿨으면 늦게 온 답은 버린다
      try {
        const ob = await getOrderbook(ex, pair, depth), ms = performance.now() - t0; if (!mine()) return;
        if (!Array.isArray(ob.bids) || !Array.isArray(ob.asks) || (!ob.bids.length && !ob.asks.length)) throw new Error(EX[ex].shares ? '호가가 비어 있습니다(장이 열리기 전이거나 거래가 멈춘 종목)' : '호가가 비어 있습니다');   // 한쪽만 빈 것은 상한가·하한가의 정상 호가다
        book = ob; lastErr = null; fails = 0; lastAt = gotMs(ob); lat.push(ms); if (lat.length > 20) lat.shift(); setMark(`${ex}|${pair}`, ob);
        drawStatus(); drawBook(); drawSim(); drawPos();
      } catch (e) {
        if (mine()) {
          const m = errText(e); dead = !!EX[ex].shares && /\b409\b/.test(m);   // 네이버는 없는 종목 코드에 409 를 돌려준다
          lastErr = dead ? `${pair} 코드로는 호가가 오지 않습니다(없는 종목 코드로 보입니다).` : m; fails++; drawStatus(); drawGuard(); if (dead) mount(el.ladder, note('이 코드의 호가가 없습니다.'));
          else if (!book && EX[ex].shares && EMPTY_BOOK.test(m)) mount(el.ladder, note('네이버 금융이 준 호가가 비어 있습니다. 장이 열리기 전(평일 09:00 이전, 한국 시각)에는 비어 있고, 이 주소는 호가가 약 20분 늦게 오기 때문에 장이 열린 뒤에도 09:10 무렵까지 비어 있을 수 있습니다. 채워지면 저절로 보입니다. 거래가 멈춘 종목은 계속 비어 있습니다.'));
          else if (!book) mount(el.ladder, note(`호가를 받지 못했습니다: ${m}. 정해진 간격으로 다시 시도합니다.`));
        }
      }
      finally { if (inflight === key) inflight = null; }
    };
    // 정해진 간격으로 다시 받는다. 거래소나 종목을 바꾸면 처음부터 다시 센다(한국 주식을 3초 안에 두 번 받지 않게).
    const tick = () => { clearTimeout(timer); timer = setTimeout(() => { if (!alive) return; if (!st.paused && !dead && document.visibilityState === 'visible') { poll(); heldPoll(); } drawGuard(); tick(); }, every()); };
    // 보고 있지 않은 보유 종목의 값: 한 종목씩 차례로, 종목마다 30초에 한 번만(장이 닫힌 한국 주식은 5분에 한 번) 5단계 호가를 받는다
    let heldBusy = false;
    const heldPoll = async () => {
      if (heldBusy) return; heldBusy = true;
      try {
        for (const p of positions(paper.fills, paper.carry)) {
          const wait = p.ex === 'krx' && !krxOpen(Date.now()) ? 300000 : 30000;
          if (!alive || st.paused) break; if (!EX[p.ex] || !(p.qty > 0) || p.key === `${st.ex}|${st.pair}` || Date.now() - (askedAt[p.key] || 0) < wait) continue;
          askedAt[p.key] = Date.now(); try { const ob = await getOrderbook(p.ex, p.pair, 5); if (alive) { setMark(p.key, ob); drawPos(); } } catch (e) { /* 앞의 값을 그 시각과 함께 둔다 */ }
        }
      } finally { heldBusy = false; }
    };
    // 가려 두었던 창이 다시 보이면 간격을 기다리지 않고 바로 받는다
    const onShow = () => { if (alive && document.visibilityState === 'visible' && !st.paused && !dead) { poll(); heldPoll(); } };
    const reset = () => { book = null; lastErr = null; dead = false; fails = 0; lat = []; save(); mount(el.ladder, note('호가를 받는 중…')); mount(el.stats); mount(el.lat); depthPlot.update({ series: [], vlines: [] }); drawStatus(); drawForm(); drawSim(); poll(); tick(); };
    // 보여 줄 호가를 바꾼다. redraw: 종목 칸도 새로 그린다(그 칸에서 직접 바꾼 때는 자판 초점이 남도록 그대로 둔다)
    const show = (ex, pair, redraw = true) => {
      const moved = ex !== st.ex; st.ex = ex; st.pair = pair; if (E().shares) lastCode = pair;
      if (moved) { exSeg.set(ex); order.fee = E().fee; } if (moved || order.mode === 'qty') { order.mode = 'quote'; order.amount = E().defQuote; }
      if (redraw) drawPair(); syncDepth(); drawHead(); reset();
    };
    const krNameEl = h('span', { class: 'muted', style: { paddingBottom: '5px' } });
    const drawPair = () => {
      if (!E().shares) { mount(el.pair, select(E().pairs, st.pair, (v) => show(st.ex, v, false), { 'aria-label': '종목', title: '종목' })); return; }
      const inp = h('input', { class: 'inp num', type: 'text', maxlength: 6, autocapitalize: 'characters', value: st.pair, style: { width: '86px' }, 'aria-label': '한국 종목 코드 여섯 자리', title: '한국 종목 코드 여섯 자리 (예: 005930, 0193W0)', onkeydown: (e) => { if (e.key === 'Enter') apply(); } });
      const apply = () => { const v = inp.value.trim().toUpperCase(); if (!isKrCode(v)) { toast('한국 종목 코드는 여섯 자리입니다 (예: 005930, 0193W0)'); inp.value = st.pair; return; } inp.value = v; if (v !== st.pair) show('krx', v, false); else if (lastErr) reset(); };   // 같은 코드라도 받지 못한 상태면 다시 받는다
      mount(el.pair, h('span', { style: { display: 'inline-flex', alignItems: 'flex-end', gap: '6px' } }, field('종목 코드 여섯 자리', inp), button('보기', apply, 'sm'), krNameEl));
    };
    // 거래소 단추로 옮길 때의 종목: 보던 코인이 그 거래소에도 있으면 그대로, 아니면 위쪽 종목, 그것도 없으면 첫 종목
    const pairOn = (ex) => { const w = headPair(headSymbol(), ex), mine = w && w.ex === ex ? w.pair : null; return EX[ex].shares ? mine || lastCode || '005930' : (E().shares ? null : pairFor(ex, baseOf(st.ex, st.pair))) || mine || EX[ex].pairs[0][0]; };
    const exSeg = segmented([['binance', '바이낸스'], ['upbit', '업비트'], ['krx', '한국 주식(네이버)']], st.ex, (v) => { if (v !== st.ex) show(v, pairOn(v)); }, '거래소');
    // 위쪽 종목과 보이는 호가가 다르면 그 사실을 적는다
    const headLine = h('div', { class: 'row' }); let headSaid = null;
    const drawHead = () => {
      mount(krNameEl, E().shares ? krName(st.pair) : '');
      const s = headSymbol(), w = headPair(s, st.ex), same = !s || !!(w && w.ex === st.ex && w.pair === st.pair), nm = !same && ctx && typeof ctx.nameOf === 'function' ? ctx.nameOf(s) : s, name = nm && nm !== s ? `${nm}, ${s}` : s;
      const text = same ? '' : `${w ? `위쪽 종목(${name})이 아니라 다른 종목을 골라 두었습니다.` : `위쪽 종목(${name})의 호가는 없습니다.`} 아래는 ${pairLabel(st.ex, st.pair)}의 호가입니다.`;
      if (text === headSaid) return; headSaid = text; headLine.hidden = same;   // 같은 글이면 그대로 둔다(단추의 자판 초점이 남는다)
      mount(headLine, h('span', { class: 'muted' }, text), w && !same ? button('위쪽 종목의 호가 보기', () => { const x = headPair(headSymbol(), st.ex); if (x) show(x.ex, x.pair); const box = el.pair.querySelector('select, input'); if (box) box.focus(); }, 'xs') : null);
    };
    const depthGroup = group('받을 호가 단계', segmented([[10, '10'], [20, '20'], [50, '50']], st.depth, (v) => { st.depth = +v; reset(); }, '받을 호가 단계'));
    const syncDepth = () => { depthGroup.hidden = !!E().shares; };   // 한국 주식은 늘 5단계라 고를 것이 없다
    // 위쪽에서 다른 종목으로 바꾸면 그 종목의 호가로 따라간다(이 보기는 종목이 바뀌어도 새로 그리지 않는다). 시세를 받지 못해도 따라가도록 주소 바뀜도 본다
    const follow = () => {
      if (!alive) return; const s = headSymbol(); if (s === seenHead) { drawHead(); return; }
      seenHead = s; const w = headPair(s, st.ex); if (w && (w.ex !== st.ex || w.pair !== st.pair)) show(w.ex, w.pair); else { save(); drawHead(); }
    };
    const offQuote = ctx && typeof ctx.onQuote === 'function' ? ctx.onQuote(follow) : null;
    window.addEventListener('hashchange', follow);

    root.append(h('div', { class: 'view-h' }, h('h2', null, '호가·모의매매'), h('span', { class: 'sub' }, '가상자산 거래소와 한국 주식의 공개 호가, 그리고 그 호가에 시장가 주문을 넣었을 때의 모의 계산')),
      h('section', { class: 'card' }, h('div', { class: 'card-b' }, h('p', { style: { fontSize: '15px', fontWeight: '700', margin: '0' } }, '모의 전용 화면입니다. 실제 주문은 어디에도 보내지 않습니다. 거래소·증권사 계정이나 인증키(API 키)를 쓰지 않습니다.'),
        note('가상자산은 거래소가 누구에게나 공개하는 호가를, 한국 주식은 네이버 금융의 호가 화면이 쓰는 주소(비공식)를 읽어 옵니다. 한국 주식은 매수·매도 5단계까지만 보이고, 호가가 약 20분 늦게 옵니다. 그래서 한국 주식의 모의 체결은 20분쯤 전의 호가로 계산한 것입니다. 미국 등 다른 나라 주식의 호가는 인증키 없이 쓸 수 있는 공개 출처를 찾지 못해 없습니다. 모의 장부는 이 브라우저에만 저장됩니다.'))),
      h('div', { class: 'toolbar', style: { marginTop: '10px' } }, exSeg, el.pair,
        depthGroup, pauseBtn, button('거래소 비교 ↓', () => compare.el.scrollIntoView({ block: 'start' }), 'sm'), el.status), headLine,
      h('div', { class: 'grid g3' }, card(head('호가 사다리', '가격·수량·누적'), el.ladder), card(head('잔량과 깊이'), el.stats, depthPlot, el.lat),
        card(head('모의 시장가 주문', '지금 호가로 채워 보기'), el.form, el.sim, h('div', { class: 'row' }, fillBtn), fillWhy,
          note('시장가 주문은 반대편 호가를 가까운 값부터 차례로 가져갑니다. 수량이 클수록 평균 체결가가 불리해집니다. 이렇게 주문할 때 본 값과 실제 체결된 값이 벌어지는 것을 슬리피지라고 합니다. 실제로는 주문이 닿기 전에 호가가 바뀌므로 이 계산보다 더 나쁠 수 있습니다.'))),
      h('div', { style: { marginTop: '12px' } }, card(head('모의 장부', '이 브라우저에만 저장'), el.pos, h('div', { class: 'row' }, h('b', null, '체결 기록'), h('span', { class: 'grow' }), csvBtn, wipeBtn), el.fills,
        note('평가 손익은 표에 적힌 시각에 받은 호가의 중간값으로 셈합니다. 보고 있지 않은 보유 종목은 30초쯤마다 새로 받습니다(장이 닫힌 한국 주식은 5분마다). 한국 주식의 호가는 받은 시각보다 약 20분 앞선 값입니다. 평가·실현 손익에는 수수료를 빼지 않았으니 수수료 합계 칸을 함께 보세요. 금액은 종목마다 그 종목의 통화(통화 칸)로 따로 적으며, 통화가 다른 종목끼리 더하지 않습니다. 파는 수량은 장부의 보유분까지만 적을 수 있습니다(현물 기준). 체결 기록은 최근 500건까지 한 줄씩 남기고, 그보다 앞선 것은 합계로 남깁니다.'))),
      h('div', { style: { marginTop: '12px' } }, compare.el));
    // 다른 창에서 장부를 고치면 다시 읽는다
    const onStore = (e) => { if (e.key === 'sd:ob:paper' || e.key === null) { reload(); drawSim(); drawPos(); drawFills(); } };
    window.addEventListener('storage', onStore); document.addEventListener('visibilitychange', onShow);
    drawPair(); syncDepth(); drawHead(); drawForm(); drawPos(); drawFills(); reset(); heldPoll();
    return () => { alive = false; window.removeEventListener('storage', onStore); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('hashchange', follow); clearTimeout(timer); compare.stop(); if (offQuote) offQuote(); };
  },
};
