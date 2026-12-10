// 매매 일지·매매 계획의 검산: 값의 단위(펜스), 손익·R·본전, 닫은 날짜 순서, 저장(두 탭·저장 실패·읽을 수 없는 기록), 적기 전 확인, 수량이 0 인 까닭, 거래 단위, 알림 조건식과 걸기, 모의 장부, 위쪽 종목의 호가 찾기, 거래소 비교. 실행: jsc -m tests/journal.mjs
import * as J from '../web/js/lib/journal.js';
import { evalFormula } from '../web/js/lib/strategies.js';
import { mergeFills, positions, trimPaper, cleanPaper, headPair } from '../web/js/views/orderbook.js';
import { quoteOf, compareCoin, tetherPremium, fxOf } from '../web/js/lib/premium.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)) : JSON.stringify(a) === JSON.stringify(b));
const eq = (name, got, want) => check(name, Array.isArray(want) && Array.isArray(got) && want.length === got.length ? want.every((w, i) => same(got[i], w)) : same(got, want), JSON.stringify(got));
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n')[0] : ''}`); } };

// 가짜 저장소와 알림 창
const box = {}; let full = false; const noop = () => {};
const el = () => ({ children: [], style: {}, dataset: {}, append: noop, setAttribute: noop, addEventListener: noop, remove: noop });
globalThis.localStorage = { getItem: (k) => (k in box ? box[k] : null), setItem: (k, v) => { if (full) throw new Error('가득 참'); box[k] = String(v); }, removeItem: (k) => { delete box[k]; } };
if (typeof console === 'undefined') globalThis.console = { error: noop };   // jsc 에는 console 이 없다
globalThis.Node = class {}; globalThis.document = { querySelector: () => el(), createElement: el, createTextNode: el, body: el(), visibilityState: 'visible' };
const KEY = 'sd:journal', put = (list) => { box[KEY] = JSON.stringify(list); }, saved = () => JSON.parse(box[KEY]);

const base = { id: 'a', date: '2026-12-01', symbol: 'AAPL', side: 'long', status: 'open', entry: 100, stop: 90, target: 130, qty: 10, currency: 'USD' };
const mk = (x) => J.cleanEntry({ ...base, ...x }), shut = (id, date, exitDate, exit, x = {}) => mk({ id, date, exitDate, exit, status: 'closed', ...x });

section('단위', () => {
  eq('잔돈 단위는 그대로, 예전 판이 대문자로 바꾼 것은 되돌림', ['GBp', 'GBP', 'gbp', 'GBX', 'ZAc', 'ZAC', 'ILA', 'pt', 'PT', 'usd', ''].map(J.cleanCcy), ['GBp', 'GBP', 'GBP', 'GBp', 'ZAc', 'ZAc', 'ILA', 'pt', 'pt', 'USD', '']);
  eq('기호로 짐작한 단위', ['000660.KS', '7203.T', '0700.HK', '600519.SS', '2330.TW', 'VOD.L', 'SAP.DE', 'NPN.JO', 'BRK-B', 'BTC-USD', 'BTC-KRW', 'ETH-USDT', 'KRW=X', '^GSPC', 'GC=F', 'X.QQ'].map(J.guessCcy), ['KRW', 'JPY', 'HKD', 'CNY', 'TWD', 'GBp', 'EUR', 'ZAc', 'USD', 'USD', 'KRW', 'USD', 'KRW/USD', 'pt', 'USD', '']);
  // 쉘 10주: 3,712.5펜스에 사서 3,800펜스에 닫음 = 875펜스 = 8.75파운드
  const s = J.entryResult(shut('s', '2026-12-01', '2026-12-02', 3800, { symbol: 'SHEL.L', entry: 3712.5, stop: 3500, currency: 'GBp' }));
  eq('펜스 종목의 손익은 파운드로', [s.pnl, s.ccy, s.unsure], [8.75, 'GBP', false]);
  const old = shut('s', '2026-12-01', null, 3800, { symbol: 'SHEL.L', entry: 3712.5, stop: 3500, currency: 'GBP' }), r = J.entryResult(old);
  eq('파운드로 적힌 옛 런던 기록: 고르기 전에는 금액을 비움(R 과 수익률은 단위와 무관)', [J.needsUnit(old), r.pnl, r.unsure, r.r], [true, null, true, 87.5 / 212.5]);
  eq('파운드라고 확인한 것은 파운드로 셈함', [J.needsUnit(mk({ symbol: 'SHEL.L', currency: 'GBP', unitOk: true })), J.entryResult({ ...old, unitOk: true }).pnl], [false, 875]);
  eq('보유 중에도 고르기 전에는 금액을 비움', (({ pnl, lossAtStop, unsure }) => [pnl, lossAtStop, unsure])(J.openResult(mk({ symbol: 'VOD.L', currency: 'GBP' }), 110)), [null, null, true]);
  eq('시세의 단위를 일지의 단위로', [J.unitFactor('GBP', 'GBp'), J.unitFactor('GBp', 'GBP'), J.unitFactor('GBp', 'GBp'), J.unitFactor('USD', 'KRW'), J.unitFactor('KRW', 'KRW/USD'), J.unitFactor('USD', 'pt'), J.unitFactor('', 'KRW')], [0.01, 100, 1, null, 1, 1, 1]);
  eq('여섯 자리 코드만 적은 한국 종목은 원(달러로 저장된 옛 기록도)', [J.guessCcy('005930'), J.guessCcy('0193w0'), mk({ symbol: '005930', currency: 'USD' }).currency, mk({ symbol: '005930', currency: '' }).currency, J.entryResult(shut('k', '2026-12-01', '2026-12-02', 77000, { symbol: '005930', currency: 'USD', entry: 70000, stop: 65000 })).ccy], ['KRW', 'KRW', 'KRW', 'KRW', 'KRW']);
  const hit = (...a) => { const r = J.pickKr(a.slice(1).map((symbol) => ({ symbol })), a[0]); return r && r.symbol; };
  eq('여섯 자리 코드의 시장: 하나로 정해질 때만', [hit('247540', '247540.KQ'), hit('0193W0', 'AAPL', '0193W0.KS'), hit('999999', '999999.KS', '999999.KQ'), hit('005930', '005935.KS'), J.pickKr(null, '005930')], ['247540.KQ', '0193W0.KS', null, null, null]);
  eq('달러를 그대로 두는 것: 미국 종목', mk({ symbol: 'NVDA', currency: 'USD' }).currency, 'USD');
  eq('기호만으로 정해지는 단위와, 시세를 봐야 아는 것(빈 글자)', ['NVDA', '005930.KS', '7203.T', 'BTC-KRW', 'KRW=X', '^GSPC', '^TNX', 'VOD.L', 'VWRL.L', 'CSPX.L', 'ZC=F', 'GC=F', 'SAP.DE', '0700.HK', 'X.QQ'].map(J.fixedUnit), ['USD', 'KRW', 'JPY', 'KRW', 'KRW/USD', 'pt', '%', '', '', '', '', '', '', '', '']);
  eq('환율에 건 거래의 손익은 원', (({ pnl, ccy }) => [pnl, ccy])(J.entryResult(shut('f', '2026-12-01', '2026-12-02', 1320, { symbol: 'KRW=X', entry: 1300, stop: 1290, qty: 100, currency: 'KRW/USD' }))), [2000, 'KRW']);
});

section('항목의 모양', () => {
  const o = J.cleanEntry({ id: 'x', date: '2026-01-02', symbol: 'nvda', side: 'short', status: 'closed', entry: 50, exit: 40, qty: -10, currency: 'USD', note: 'ㄱ'.repeat(3000) });
  eq('옛 항목: 닫은 날짜가 없어도 읽고, 음수 수량은 부호를 뗌', [o.exitDate, o.qty, J.entryResult(o).pnl, o.note.length, 'unitOk' in o], [null, 10, 100, 3000, false]);
  eq('닫지 않은 항목에는 닫은 날짜가 남지 않음', [mk({ exitDate: '2026-12-05' }).exitDate, shut('b', '2026-12-01', '2026-13-40', 1).exitDate, mk({ qty: 0 }).qty], [null, null, null]);
  eq('날짜 확인', ['2026-02-28', '2026-02-30', '2026-13-01', '', '2026-1-1'].map(J.isDay), [true, false, false, false, false]);
});

section('손익과 통계', () => {
  eq('손절가가 반대쪽이면 R 을 셈하지 않음', [J.entryResult(shut('a', '2026-12-01', '2026-12-02', 120, { stop: 105 })).r, J.entryResult(shut('a', '2026-12-01', '2026-12-02', 80, { side: 'short', stop: 95 })).r, J.entryResult(shut('a', '2026-12-01', '2026-12-02', 80, { side: 'short', stop: 110 })).r], [null, null, 2]);
  // 먼저 들어가 늦게 닫은 거래(a: +200, 12-09)가 나중에 들어가 먼저 닫은 거래(b: −50, 12-03)보다 뒤에 온다. c 는 본전, d 는 다른 통화
  const list = [shut('a', '2026-11-01', '2026-12-09', 120), shut('b', '2026-12-01', '2026-12-03', 95), shut('c', '2026-12-02', '2026-12-04', 100), shut('d', '2026-12-02', null, 110, { currency: 'KRW', symbol: '005930.KS' }), mk({ id: 'e' }), mk({ id: 'f', status: 'plan' }), shut('g', '2026-12-02', '2026-12-04', null), shut('h', '2026-12-02', '2026-12-04', 110, { qty: null })];
  const t = J.journalStats(list), usd = t.byCcy.find((g) => g.ccy === 'USD');
  eq('닫은 날짜 순으로 더해 감', [usd.list.map((o) => o.e.id).join(), ...usd.curve, usd.total], ['b,c,a', -50, -50, 150, 150]);
  eq('본전은 이익도 손실도 아님', [t.n, t.wins, t.losses, t.even, t.winRate], [5, 3, 1, 1, 0.75]);
  eq('R: 평균 0.7, 이익 4/3, 손실 −0.5', [t.avgR, t.winR, t.lossR, t.nR], [(2 - 0.5 + 0 + 1 + 1) / 5, 4 / 3, -0.5, 5]);
  eq('손절가가 반대쪽이라 R 에서 빠진 수', (({ nR, noRisk }) => [nR, noRisk])(J.journalStats([shut('a', '2026-12-01', null, 120), shut('b', '2026-12-01', null, 120, { stop: 105 }), shut('c', '2026-12-01', null, 120, { stop: 100 }), shut('d', '2026-12-01', null, 120, { stop: null })])), [1, 2]);
  eq('빠진 것을 셈', [t.total, t.plan, t.open, t.noExit, t.noQty, t.noExitDate, t.unsure], [8, 1, 1, 1, 1, 1, 0]);
  check('통화가 다르면 따로', t.byCcy.length === 2 && t.byCcy.find((g) => g.ccy === 'KRW').total === 100);
  check('닫은 거래가 없으면 승률은 빈 값', Number.isNaN(J.journalStats([mk({})]).winRate));
  const rows = [mk({}), mk({ id: 'b', side: 'short', entry: 200, stop: 210, target: 150, qty: 2 }), mk({ id: 'c', stop: null }), mk({ id: 'd', symbol: 'VOD.L', currency: 'GBp', entry: 105, stop: 101, qty: 1000 }), mk({ id: 'e', qty: null })], px = [110, 190, 90, 110, 100];
  const tot = J.openTotals(rows.map((e, i) => ({ e, x: J.openResult(e, px[i]) })));
  // 달러: 손익 100 + 20 − 100 = 20, 손절 때 −100 − 20 = −120(손절가 없는 1건은 빠짐). 파운드: 손익 50, 손절 때 −40
  eq('보유 중 합계(통화별)', tot.map((g) => [g.ccy, g.n, g.pnl, g.atStop, g.nStop, g.noStop]), [['USD', 3, 20, -120, 2, 1], ['GBP', 1, 50, -40, 1, 0]]);
});

section('지금 값으로 본 보유 항목', () => {
  const row = (x, q) => { const o = J.openRow(mk(x), q); return [o.why, o.x && o.x.pnl, o.x && o.x.ccy, o.x && o.x.stopHit]; }, vw = { symbol: 'VWRL.L', entry: 130, stop: 120, target: 150, currency: 'GBP', unitOk: true }, zc = { symbol: 'ZC=F', entry: 440, stop: 430, target: 600, qty: 5000, currency: 'USX' };
  // 기호로 짐작한 단위(펜스, 달러)로 셈하면 −98.96%, +10,252% 가 된다. 단위를 확인하기 전에는 비운다
  eq('단위를 모르면 셈하지 않음', [row(vw, { price: 134.68, unit: '' }), row(zc, { price: 455.5, unit: '' })], [['unit', null, null, null], ['unit', null, null, null]]);
  eq('단위를 확인한 뒤: (134.68 − 130) × 10 = 46.80파운드, (455.5 − 440) × 5,000 ÷ 100 = 775달러', [row(vw, { price: 134.68, unit: 'GBP' }), row(zc, { price: 455.5, unit: 'USX' })], [['', (134.68 - 130) * 10, 'GBP', false], ['', 775, 'USD', false]]);
  eq('값이 없음, 통화가 다름, 펜스인지 고르지 않음', [row({}, null), row({}, { price: NaN, unit: 'USD' }), row({}, { price: 1, unit: 'KRW' }), row({ ...vw, unitOk: false }, { price: 134, unit: 'GBP' })].map((a) => a[0]), ['none', 'none', 'ccy', 'ask']);
  eq('통화를 적지 않은 옛 항목은 시세의 단위로', row({ ...zc, currency: '' }, { price: 455.5, unit: 'USX' }), ['', 775, 'USD', false]);
  const t = J.openRow(mk({ symbol: 'VOD.L', entry: 1.05, stop: 1.01, currency: 'GBP', unitOk: true }), { price: 109, unit: 'GBp', bar: { h: 111, l: 100.5, date: '2026-12-02' } });
  eq('하루의 범위도 일지의 단위로 바꿔 견줌', [t.x.price, t.touch.stop, t.touch.target], [1.09, true, false]);
  const o = J.openResult(mk({ target: 130 }), 110); eq('손절·목표까지의 거리는 지금 값에서 잼', [o.toStop, o.toTarget], [90 / 110 - 1, 130 / 110 - 1]);
});

section('손절가를 이미 넘어선 것은 지금 값으로', () => {
  // 숏 100,000원, 손절 120,000원, 3주, 지금 182,400원: 손절가로는 −60,000원이지만 이미 −247,200원
  const a = mk({ symbol: '005930.KS', side: 'short', entry: 100000, stop: 120000, target: null, qty: 3, currency: 'KRW' }), b = mk({ id: 'b', symbol: '000660.KS', entry: 1000, stop: 900, target: null, qty: 10, currency: 'KRW' }), rows = [{ e: a, x: J.openResult(a, 182400) }, { e: b, x: J.openResult(b, 1100) }];
  eq('항목 하나', [rows[0].x.lossAtStop, rows[0].x.ifStopped, rows[1].x.ifStopped], [-60000, -247200, -1000]);
  eq('합계', J.openTotals(rows).map((g) => [g.atStop, g.nStop, g.nPast]), [[-248200, 2, 1]]);
  const up = J.openResult(mk({ stop: 110 }), 105); eq('이익을 지키려고 올린 손절가를 넘어선 것', [up.lossAtStop, up.ifStopped], [100, 50]);
});

section('더한 값의 찌꺼기', () => {
  // 12.30 + 4.10 − 16.40 = 0 인데 소수 셈으로는 −1.4e-14
  const l = [112.3, 104.1, 83.6].map((x, i) => shut(`z${i}`, '2026-12-01', `2026-12-0${i + 2}`, x, { qty: 1 })), g = J.journalStats(l).byCcy[0];
  check('합계와 누적선이 정확히 0 으로 끝남', g.total === 0 && g.curve[2] === 0 && Math.abs(g.curve[1] - 16.4) < 1e-9, g.curve);
  const r = [112.3, 104.1, 83.6].map((px, i) => ({ e: mk({ id: `o${i}`, qty: 1 }), x: J.openResult(mk({ qty: 1 }), px) })); check('보유 중 합계도', J.openTotals(r)[0].pnl === 0, J.openTotals(r)[0].pnl);
  const big = J.journalStats([shut('p', '2026-12-01', '2026-12-02', 2e9, { entry: 1e9, qty: 1, currency: 'KRW', stop: null }), shut('q', '2026-12-01', '2026-12-03', 1e9 + 1, { entry: 2e9, qty: 1, currency: 'KRW', stop: null })]).byCcy[0]; check('큰 금액 사이의 1원 차이는 지우지 않음', big.total === 1, big.total);
});

section('하루의 범위에 닿았는가', () => {
  const t = (x, bar) => { const r = J.dayTouch(mk(x), bar); return r && [r.stop, r.target, r.sameDay]; };
  eq('롱: 저가가 손절가에, 고가가 목표가에', [t({}, { h: 120, l: 90, date: '2026-12-02' }), t({}, { h: 130, l: 91, date: '2026-12-02' }), t({}, { h: 120, l: 91, date: '2026-12-01' })], [[true, false, false], [false, true, false], [false, false, true]]);
  eq('숏은 반대로, 들어가기 전의 봉은 보지 않음', [t({ side: 'short', stop: 110, target: 80 }, { h: 111, l: 79, date: '2026-12-02' }), t({}, { h: 1, l: 1, date: '2026-11-30' })], [[true, true, false], null]);
  eq('마지막 날의 값을 단위에 맞춰', J.lastDay({ t: [0, 86400], h: [1, 110], l: [1, 100], c: [1, 105], gmtoffset: 0 }, 0.01), { h: 1.1, l: 1, c: 1.05, date: '1970-01-02' });
});

section('저장', () => {
  const odd = { weird: true, id: 'zz' }; put([{ ...base, id: 'old' }, odd, { ...base, id: undefined, symbol: 'MSFT' }]);
  const ch = J.newChanges(); let r = J.commitJournal(ch);
  check('번호가 없는 옛 기록에 번호를 붙여 둠', r.ok && r.entries.length === 2 && saved()[2].id === r.entries[1].id && !!saved()[2].id, saved());
  // 그 사이 다른 탭이 한 건을 더 적음
  put([{ ...base, id: 'other' }, ...saved()]); const mine = mk({ id: 'mine' }); ch.put.set('mine', mine); r = J.commitJournal(ch);
  eq('다른 탭이 적은 것과 읽을 수 없는 기록을 지우지 않음', [r.ok, saved().map((e) => e.id).slice(0, 4), ch.put.size], [true, ['mine', 'other', 'old', 'zz'], 0]);
  put(saved().filter((e) => e.id !== 'other')); ch.put.set('old', mk({ id: 'old', note: '고침' })); r = J.commitJournal(ch);
  check('다른 탭이 지운 것은 되살아나지 않고, 고친 것은 제자리에', !saved().some((e) => e.id === 'other') && saved()[1].id === 'old' && saved()[1].note === '고침' && saved().length === 4, saved().map((e) => e.id));
  full = true; ch.put.set('new', mk({ id: 'new' })); ch.del.add('mine'); r = J.commitJournal(ch); full = false;
  check('저장하지 못하면 ok 가 false 이고, 바꾼 것은 화면에 남음', r.ok === false && r.entries.some((e) => e.id === 'new') && !r.entries.some((e) => e.id === 'mine') && ch.put.size === 1 && !saved().some((e) => e.id === 'new'));
  r = J.commitJournal(ch); check('다음에 저장될 때 같이 저장됨', r.ok && saved().some((e) => e.id === 'new') && !saved().some((e) => e.id === 'mine') && !ch.put.size && !ch.del.size);
  box[KEY] = '{망가진'; check('망가진 저장 내용이면 빈 목록', J.readJournal().length === 0);
  const a = { id: '1' }, b = { id: '2' }, c = { id: '3' };
  eq('모의 장부: 저장된 체결에 이 창에만 남은 체결을 더함(겹치면 한 번)', mergeFills([a, b], [b, c]).map((f) => f.id), ['1', '2', '3']);
});

section('적기 전 확인', () => {
  const today = '2026-12-10', bad = (x, o) => Object.keys(J.checkForm({ ...base, exit: null, exitDate: null, note: '', tags: [], ...x }, today, o)).sort().join();
  eq('올바른 롱·숏·수량 없는 계획', [bad({}), bad({ side: 'short', stop: 110, target: 80 }), bad({ status: 'plan', qty: null, stop: null, target: null, date: '2027-01-01' })], ['', '', '']);
  eq('수량은 양수, 손절·목표는 맞는 쪽', [bad({ qty: -10 }), bad({ qty: 0 }), bad({ stop: 100 }), bad({ stop: 105 }), bad({ side: 'short', target: 80, stop: 90 }), bad({ target: 95 }), bad({ entry: null })], ['qty', 'qty', 'stop', 'stop', 'stop', 'target', 'entry']);
  eq('날짜', [bad({ date: '' }), bad({ date: '2026-12-11' }), bad({ status: 'closed', exit: 90, exitDate: '2026-12-11' }), bad({ status: 'closed', exit: 90, exitDate: '2026-11-30' }), bad({ status: 'closed', exit: 90 }), bad({ status: 'closed', exit: 90 }, { noExitDate: true }), bad({ status: 'closed', exit: 90, exitDate: today })], ['date', 'date', 'exitDate', 'exitDate', 'exitDate', '', '']);
  // 손절가를 본전으로 올린 채 저장돼 있던 항목: 그 칸을 그대로 두면 닫기와 고치기를 막지 않고, 새로 적거나 바꾼 값이면 막는다
  const was = { ...base, stop: 100 }, shutIt = { status: 'closed', exit: 120, exitDate: today };
  eq('반대쪽 손절가·목표가를 그대로 둔 옛 항목', [bad({ ...shutIt, stop: 100 }, { was }), bad({ ...shutIt, stop: 101 }, { was }), bad({ ...shutIt, stop: 100, entry: 99 }, { was }), bad({ ...shutIt, stop: 100 }), bad({ ...shutIt, target: 95 }, { was: { ...base, target: 95 } }), bad({ ...shutIt, side: 'short', stop: 100, target: 80 }, { was })], ['', 'stop', 'stop', 'stop', '', 'stop']);
  eq('막지 않는 대신 그 사실을 알림', [J.keptNotes({ ...base, stop: 100 }, was), J.keptNotes(base, base), J.keptNotes({ ...base, stop: 100 }, null)].map((x) => [!!x.stop, !!x.target]), [[true, false], [false, false], [false, false]]);
  eq('여섯 자리 코드만으로는 저장하지 않음', [bad({ symbol: '005930' }), bad({ symbol: '0193W0' }), bad({ symbol: '005930.KS', currency: 'KRW' })], ['symbol', 'symbol', '']);
  eq('청산가와 상태', [bad({ status: 'closed', exitDate: today }), bad({ exit: 120 })], ['exit', 'exit']);
  eq('긴 메모·꼬리표는 자르지 않고 알림', [bad({ note: 'x'.repeat(J.NOTE_MAX) }), bad({ note: 'x'.repeat(J.NOTE_MAX + 1) }), bad({ tags: Array(11).fill('a') }), bad({ tags: ['x'.repeat(31)] }), bad({ symbol: '', currency: '' })], ['', 'note', 'tags', 'tags', 'currency,symbol']);
});

section('매매 계획', () => {
  // 하이닉스: 자금 1,000만 원의 1% = 10만 원, 한 주를 손절하면 192,380원 → 0주. 한 주가 되려면 자금 19,238,000원 또는 위험 1.9238% 또는 차이 10만 원
  const c = J.planCalc({ side: 'long', entry: 1229000, stop: 1036620, target: 1517569, capital: 10000000, riskPct: 1, lot: 1 });
  eq('수량 0: 까닭과 필요한 값', [c.qty, c.valid, c.zero.byRisk, c.zero.byCash, c.zero.capital, c.zero.riskPct, c.zero.distance], [0, true, true, false, 19238000, 1.9238, 100000]);
  const again = (x) => J.planCalc({ side: 'long', entry: 1229000, stop: 1036620, target: 1517569, capital: 10000000, riskPct: 1, lot: 1, ...x }).qty;
  eq('필요하다고 알린 값을 넣으면 한 단위가 나옴', [again({ capital: 19238000 }), again({ riskPct: 1.9238 }), again({ stop: 1129000 })], [1, 1, 1]);
  const d = J.planCalc({ side: 'long', entry: 200, stop: 199, target: 203, capital: 100, riskPct: 50, lot: 1 });
  eq('자금이 한 주 값보다 작음', [d.qty, d.zero.byRisk, d.zero.byCash, d.zero.capital], [0, false, true, 200]);
  // 보다폰: 자금 10,000파운드의 1% = 100파운드 = 10,000펜스 ÷ 5.37펜스 = 1,862.1주
  const v = J.planCalc({ side: 'long', entry: 109.95, stop: 104.58, target: 118, capital: 10000, riskPct: 1, lot: 1, per: 100 });
  eq('펜스 종목: 자금은 파운드', [v.qty, v.value, v.loss, v.zero], [1862, 1862 * 1.0995, 1862 * 0.0537, null]);
  const f = J.planCalc({ side: 'short', entry: 10, stop: 10.1, target: 9, capital: 10000, riskPct: 1, lot: 1 });
  eq('숏', [f.qty, f.valid, f.r, f.capped], [1000, true, 10, false]);
  // 1.1 − 1.0 은 소수 셈으로 0.10000000000000009 라서, 그대로 나눠 버림하면 999 가 된다
  const g = J.planCalc({ side: 'long', entry: 1.1, stop: 1, target: 2.2, capital: 10000, riskPct: 1, lot: 1 }); check('그대로 나누면 하나가 모자라는 값인지', Math.floor(100 / (1.1 - 1)) === 999);
  eq('나누어떨어지는 수량에서 하나를 잃지 않음(100 ÷ 0.1 = 1,000주)', g.qty, 1000);
  eq('자금으로 살 수 있는 만큼까지', (({ qty, capped }) => [qty, capped])(J.planCalc({ side: 'long', entry: 100, stop: 99, target: 103, capital: 10000, riskPct: 5, lot: 1 })), [100, true]);
  eq('순서가 틀린 계획, 값이 빠진 계획', [J.planCalc({ side: 'long', entry: 100, stop: 110, target: 130, capital: 1000, riskPct: 1, lot: 1 }).valid, J.planCalc({ side: 'long', entry: 100, stop: 100, target: 130, capital: 1000, riskPct: 1, lot: 1 }), J.planCalc({ side: 'long', entry: 100, stop: NaN, target: 130, capital: 1000, riskPct: 1, lot: 1 }), J.planCalc({ side: 'long', entry: 100, stop: 90, target: 130, capital: 1000, riskPct: 101, lot: 1 })], [false, null, null, null]);
  eq('거래 단위', ['7203.T', '600519.SS', '688981.SS', '2330.TW', '0700.HK', 'NVDA', '005930.KS', 'BTC-USD'].map((s) => J.lotOf(s).lot), [100, 100, 200, 1000, 1, 1, 1, 0.001]);
  check('홍콩은 직접 넣어야 한다고 알림', /종목마다/.test(J.lotOf('0700.HK').hint) && J.lotOf('NVDA').hint === '');
  eq('저장해 둔 자금: 예전에 펜스로 남긴 것은 파운드로', [J.savedCapital({ GBp: 1000000 }, 'GBp'), J.savedCapital({ GBp: 1000000, GBP: 5000 }, 'GBp'), J.savedCapital({ KRW: 3000000 }, 'KRW/USD'), J.savedCapital(null, 'KRW'), J.savedCapital({ USD: -5 }, 'USD')], [10000, 5000, 3000000, 10000000, 10000]);
});

section('알림 조건식', () => {
  const R = (x, p) => J.alertRules({ side: 'long', stop: 90, target: 130, ...x }, p).map((r) => [r.kind, r.expr, r.past]);
  eq('롱과 숏', [R({}, 100), R({ side: 'short', stop: 110, target: 80.5 }, 100)], [[['손절', 'low <= 90', false], ['목표', 'high >= 130', false]], [['손절', 'high >= 110', false], ['목표', 'low <= 80.5', false]]]);
  eq('이미 넘어선 쪽, 빈 쪽, 아주 작은 값', [R({ target: null }, 89), R({ stop: null, target: 0.0000012 }, 0.000001)], [[['손절', 'low <= 90', true]], [['목표', 'high >= 0.0000012', false]]]);
  const b = { t: [1, 2, 3], o: [100, 100, 100], h: [101, 101, 131], l: [99, 90, 99], c: [100, 100, 100], v: [1, 1, 1] };
  eq('조건식이 실제로 읽히고 맞는 봉에서 참', R({}, 100).map((r) => evalFormula(r[1], b)), [[false, true, false], [false, false, true]]);
});

// 알림 걸기: 한 줄이 안 되더라도 나머지는 걸고, 줄마다 결과를 말한다
{
  const run = async (o) => { const done = [], r = await J.placeAlerts(J.alertRules({ side: 'long', stop: 90, target: 130 }, o.px || 100), { has: () => false, day: null, show: String, add: async (x, iv) => { if (o.fail && o.fail === x.kind) throw new Error('20개까지'); done.push(`${x.expr} ${iv}`); }, ...o }); return [r.on, r.said, done]; };
  try {
    eq('둘 다', await run({}), [2, ['손절: 90 알림을 걸었음', '목표: 130 알림을 걸었음'], ['low <= 90 1d', 'high >= 130 1d']]);
    eq('목표만 걸지 못함: 걸린 손절을 걸지 못했다고 하지 않음', await run({ fail: '목표' }), [1, ['손절: 90 알림을 걸었음', '목표: 걸지 못함(20개까지)'], ['low <= 90 1d']]);
    eq('손절이 안 되더라도 목표는 걺', await run({ fail: '손절' }), [1, ['손절: 걸지 못함(20개까지)', '목표: 130 알림을 걸었음'], ['high >= 130 1d']]);
    eq('이미 걸린 것, 이미 넘어선 것, 오늘 이미 닿은 것은 5분봉으로', [await run({ has: (x) => x === 'low <= 90' }), await run({ px: 89 }), await run({ day: { h: 131, l: 95 } })], [[1, ['손절: 이미 걸려 있음', '목표: 130 알림을 걸었음'], ['high >= 130 1d']], [1, ['손절: 지금 값이 이미 넘어서 걸지 않음', '목표: 130 알림을 걸었음'], ['high >= 130 1d']], [2, ['손절: 90 알림을 걸었음', '목표: 130 알림을 걸었음'], ['low <= 90 1d', 'high >= 130 5m']]]);
  } catch (e) { fail++; fails.push(`알림 걸기: 예외 ${e && e.message}`); }
}

section('모의 장부: 앞선 체결을 덜어 내도 보유분이 남음', () => {
  const F = (id, t, side, qty, avg, pair = 'BTCUSDT') => ({ id, t, ex: 'binance', pair, side, qty, avg, fee: 1 });
  // 2개를 100 에 사고 1개를 130 에 팖(실현 +30) → 남은 1개(100) + 1개를 200 에 사면 평균 150 → 1개를 160 에 팔면 실현 +10
  const list = [F('a', 1, 'buy', 2, 100), F('b', 2, 'sell', 1, 130), F('c', 3, 'buy', 1, 200), F('d', 4, 'sell', 1, 160)], want = [1, 150, 40, 4, 4], of = (p) => positions(p.fills, p.carry).filter((x) => x.pair === 'BTCUSDT').flatMap((x) => [x.qty, x.avg, x.realized, x.fees, x.n]);
  eq('덜어 내기 전', of({ fills: list, carry: {} }), want);
  for (const keep of [3, 2, 1]) { const p = trimPaper({ fills: list, carry: {} }, keep); eq(`${keep}건만 남겨도 같음`, [p.fills.length, ...of(p)], [keep, ...want]); }
  eq('한 건씩 되풀이해 덜어 내도 같음', of([3, 2, 1].reduce((p, k) => trimPaper(p, k), { fills: list, carry: {} })), want);
  eq('가장 오래된 것부터 덜고 남은 것의 순서는 그대로', trimPaper({ fills: [list[3], list[0], list[2], list[1]], carry: {} }, 2).fills.map((f) => f.id), ['d', 'c']);
  // 한 번 사 두고 다른 종목만 600번 거래: 예전에는 첫 매수가 밀려나 보유분이 사라졌다
  let p = cleanPaper({ fills: [] }); for (const f of [F('first', 0, 'buy', 3, 50), ...Array.from({ length: 600 }, (_, i) => F(`x${i}`, i + 1, i % 2 ? 'sell' : 'buy', 1, 10, 'ETHUSDT'))]) { p = trimPaper({ ...p, fills: [...p.fills, f] }); }
  const back = cleanPaper(JSON.parse(JSON.stringify(p)));
  eq('저장했다 읽어도 오래된 보유분이 남음', [back.fills.length, ...of(back), back.lost, positions(back.fills, back.carry).find((x) => x.pair === 'ETHUSDT').n], [500, 3, 50, 0, 1, 1, false, 600]);
  eq('예전 장부: 그대로 읽고, 500건이 꽉 찼을 때만 앞부분이 없을 수 있다고 표시', [cleanPaper({ fills: list }).fills.length, cleanPaper({ fills: list }).lost, cleanPaper({ fills: back.fills }).lost, trimPaper({ ...cleanPaper({ fills: back.fills }), fills: [...back.fills, list[0]] }).lost], [4, false, true, true]);
  eq('모양이 맞지 않는 합계는 쓰지 않음', Object.keys(cleanPaper({ fills: [], carry: { x: { qty: 1 }, y: null } }).carry), []);
});

section('위쪽 종목의 호가 찾기', () => {
  const H = (s, cur) => { const r = headPair(s, cur); return r && `${r.ex} ${r.pair}`; };
  eq('가상자산·한국 주식·호가가 없는 종목', [H('BTC-USD'), H('BNB-USD', 'upbit'), H('ETH-USD', 'upbit'), H('XRP-KRW'), H('sol-usd', 'krx'), H('005930.KS', 'binance'), H('0193W0.KS'), H('AAPL'), H('DOGE-USD'), H('KRW=X'), H('')], ['binance BTCUSDT', 'binance BNBUSDT', 'upbit KRW-ETH', 'upbit KRW-XRP', 'binance SOLUSDT', 'krx 005930', 'krx 0193W0', null, null, null, null]);
});

section('거래소 비교', () => {
  const now = 1000, bk = (bid, ask, at = now - 1) => ({ bids: [[bid, 1]], asks: [[ask, 1]], fetchedAt: at });
  // 바이낸스 100달러, 환율 1,000원, 업비트 테더 1,020원, 업비트 코인 103,020원 → 환율 기준 +3.02%, 테더 기준 +1%, 테더 웃돈 +2%
  const b = quoteOf(bk(99.9, 100.1)), u = quoteOf(bk(103000, 103040)), usdt = quoteOf(bk(1019, 1021)), c = compareCoin({ b, u, usdt, fx: 1000, now });
  eq('중간값과 호가 차이', [b.mid, b.spreadBp, u.mid, usdt.mid], [100, 20, 103020, 1020]);
  eq('차이를 환율 기준과 테더 기준으로 나눔', [c.byFx, c.byTether, tetherPremium(usdt, 1000), c.inWon, c.why], [0.0302, 0.01, 0.02, 100000, '']);
  eq('(1 + 환율 기준) = (1 + 테더 기준) × (1 + 웃돈)', 1 + c.byFx, (1 + c.byTether) * (1 + tetherPremium(usdt, 1000)));
  const D = (x) => { const r = compareCoin({ b, u, usdt, fx: 1000, now, ...x }); return [r.byFx == null, r.byTether == null, r.why]; };
  eq('한쪽이 없거나, 오래됐거나, 시각이 벌어지면 차이를 비움', [D({ b: null }), D({ u: null }), D({ now: now + 30 }), D({ u: quoteOf(bk(103000, 103040, now - 7)) })], [[true, true, 'missing'], [true, true, 'missing'], [true, true, 'old'], [true, true, 'skew']]);
  eq('환율이나 테더만 없으면 그 칸만 비움', [D({ fx: null }), D({ usdt: null }), D({ usdt: quoteOf(bk(1019, 1021, now - 15)) })], [[true, false, ''], [false, true, ''], [false, true, '']]);
  // 코인 두 값은 1초 차이인데 테더만 5초 앞섬 → 테더 기준만 비우고 그 까닭을 준다
  const T = (x) => { const r = compareCoin({ b, u, usdt, fx: 1000, now, ...x }); return [r.byTether == null, r.why, r.whyTether]; }, at = (t) => quoteOf(bk(1019, 1021, t));
  eq('테더 기준만 비운 까닭', [T({}), T({ usdt: null }), T({ usdt: at(now - 6) }), T({ usdt: at(now - 25) }), T({ u: null })], [[false, '', ''], [true, '', 'missing'], [true, '', 'skew'], [true, '', 'old'], [true, 'missing', '']]);
  eq('값은 남아 있음', (({ binance, upbit, spreadU }) => [binance, upbit, spreadU])(compareCoin({ b, u: null, usdt, fx: 1000, now })), [100, null, null]);
  eq('쓸 수 없는 호가', [quoteOf(null), quoteOf({ bids: [], asks: [[1, 1]], fetchedAt: 1 }), quoteOf(bk(101, 100)), quoteOf({ bids: [[1, 1]], asks: [[2, 1]] }), tetherPremium(null, 1000), tetherPremium(usdt, null)], [null, null, null, null, null, null]);
  eq('환율: 마지막 값과 멈춤', [fxOf({ t: [100, 400, 700], c: [1300, 1310, null] }, 1000), fxOf({ t: [100], c: [1300] }, 2000).stopped, fxOf({ t: [], c: [] }, 1), fxOf(null, 1)], [{ price: 1310, at: 400, stopped: false }, true, null, null]);
});

fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
if (fail) throw new Error(`실패 ${fail}건`);
