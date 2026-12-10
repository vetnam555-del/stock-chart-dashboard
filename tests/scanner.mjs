// 브리핑·스캐너와 히트맵의 셈 검산: 훑는 동안 바뀐 관심 목록, 빈 표의 까닭, 자료가 없는 기간, 반올림된 종가, 하루 보고서, 시장에서 찾기. 실행: jsc -m tests/scanner.mjs
import * as R from '../web/js/lib/report.js';
import * as S from '../web/js/lib/screener.js';
import { fmt } from '../web/js/ui/dom.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const near = (name, a, b, tol = 1e-12) => check(name, Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const DAY = 86400, T0 = Date.UTC(2026, 11, 9) / 1000;
const syms = (l) => l.map((r) => r.symbol);

// ---- 훑기: 답이 오는 때를 손으로 정한다
const bench = (first, limit = 2) => {
  let list = first.map((s) => ({ symbol: s, name: s })), clock = 1000; const wait = new Map(), asked = [], told = [];
  const scan = R.watchScan({ list: () => list, limit, now: () => clock, onChange: (w) => told.push(w), get: (w, force) => new Promise((ok, no) => { asked.push(`${w.symbol}${force ? '!' : ''}`); wait.set(w.symbol, { ok, no }); }) });
  const turn = async () => { for (let i = 0; i < 20; i++) await null; };
  return { scan, asked, told, turn, set: (l) => { list = l.map((s) => ({ symbol: s, name: s })); }, tick: (ms) => { clock += ms; },
    ok: async (s, price = 1) => { const w = wait.get(s); wait.delete(s); w.ok({ price }); await turn(); }, no: async (s, why = '막힘') => { const w = wait.get(s); wait.delete(s); w.no(new Error(why)); await turn(); } };
};
const scanTests = async () => {
  let b = bench(['A', 'B', 'C']); const p = b.scan.load(); await b.turn();
  eq('한꺼번에 limit 개까지만 묻는다', b.asked, ['A', 'B']);
  b.set(['A', 'C', 'NEW']); b.scan.sync(); await b.turn();   // 훑는 동안 B 를 빼고 NEW 를 넣었다
  check('훑는 동안 넣은 종목을 기다리지 않고 바로 묻는다', b.asked.includes('NEW') && b.scan.busy(), b.asked);
  await b.ok('NEW'); eq('넣은 종목이 훑기가 끝나기 전에 표에 나온다', syms(b.scan.rows()), ['NEW']);
  await b.ok('A'); await b.ok('B'); eq('뺀 종목은 늦게 온 답으로 되살아나지 않는다', syms(b.scan.rows()), ['A', 'NEW']);
  await b.ok('C'); await p; eq('끝나면 지금의 목록 차례대로', syms(b.scan.rows()), ['A', 'C', 'NEW']);
  check('한 종목을 두 번 묻지 않는다', new Set(b.asked).size === b.asked.length && b.told.includes('done') && !b.scan.busy() && b.scan.at() === 1000, b.asked);
  b.set(['A', 'B', 'C', 'NEW']); b.scan.sync(); await b.turn(); await b.ok('B', 7);
  check('뺐다가 다시 넣으면 새로 받는다', b.asked.filter((x) => x === 'B').length === 2 && b.scan.rows()[1].price === 7);

  // 새로 받기: 다 올 때까지 이전 표를 두고, 못 받은 종목은 전에 받은 때를 남긴다
  b = bench(['A', 'B']); let q = b.scan.load(); await b.turn(); await b.ok('A', 1); await b.ok('B', 2); await q;
  b.tick(300000); q = b.scan.load(true); await b.turn(); await b.ok('A', 10);
  eq('새로 받는 동안 표는 그대로', b.scan.rows().map((r) => r.price), [1, 2]);
  b.set(['A', 'B', 'Z']); b.scan.sync(); await b.turn(); await b.ok('Z', 3); eq('새로 받는 동안 넣은 종목도 바로 나온다', syms(b.scan.rows()), ['A', 'B', 'Z']);
  await b.no('B'); await q;
  eq('못 받은 종목은 전의 값과 그때의 시각', b.scan.rows().map((r) => [r.symbol, r.price, r.old]), [['A', 10, 0], ['B', 2, 1000], ['Z', 3, 0]]);
  eq('받지 못한 목록', b.scan.failed(), [{ symbol: 'B', name: 'B', error: '막힘', kept: true }]);

  // 보기를 떠나면 남은 종목을 더 묻지 않는다
  b = bench(['A', 'B', 'C', 'D']); b.scan.load(); await b.turn(); b.scan.stop(); const n = b.told.length; await b.ok('A'); await b.ok('B');
  check('떠난 뒤에는 묻지도 알리지도 않는다', b.asked.length === 2 && b.told.length === n, b.asked);

  // 모두 실패(서버가 꺼짐)
  b = bench(['A', 'B']); q = b.scan.load(); await b.turn(); await b.no('A', '서버에 닿지 않습니다'); await b.no('B', '서버에 닿지 않습니다'); await q;
  const why = (s, listed) => R.emptyReason({ listed, rows: s.rows().length, failed: s.failed(), waiting: s.waiting(), loadedAt: s.at() });
  const w = why(b.scan, 2); check('모두 실패하면 까닭을 적는다', w.kind === 'failed' && /서버에 닿지/.test(w.text), w);
};
const empty = (o) => R.emptyReason({ listed: 3, rows: 0, failed: [], waiting: 0, loadedAt: 5, ...o }).kind;
eq('빈 표의 까닭: 목록이 빔(받는 중이어도) · 받는 중 · 넣은 종목을 받는 중 · 걸러짐 · 다시 받는 중', [empty({ listed: 0, loadedAt: 0 }), empty({ loadedAt: 0, waiting: 3 }), empty({ waiting: 1, failed: [{ error: 'x' }] }), empty({ rows: 2 }), empty({ busy: true, failed: [{ error: 'x' }] })], ['none', 'loading', 'loading', 'filtered', 'loading']);

// ---- 기간 등락과 묶음 평균
const series = (n, f, last = T0) => ({ t: Array.from({ length: n }, (_, i) => last - (n - 1 - i) * DAY), c: Array.from({ length: n }, (_, i) => f(i, n)) });
const young = R.periodReturns('0193W0.KS', series(45, (i) => 100 + i));   // 상장한 지 45일: 마지막 144
near('새 종목의 하루', young.d1, 144 / 143 - 1); near('새 종목의 1개월(30일 전 114)', young.m1, 144 / 114 - 1);
check('상장 전 기간은 값이 없다(1년도 첫 봉과 견주지 않는다)', [young.m3, young.m6, young.y1].every(Number.isNaN), young);
const old = R.periodReturns('NVDA', series(364, (i) => 200 + i)); near('1년은 받은 범위의 첫 봉과 견준다', old.y1, 563 / 200 - 1);
const st = R.groupStats([{ v: 0.06, cap: 100 }, { v: 0.02, cap: 300 }, { v: 0, cap: NaN }, { v: NaN, cap: 600 }, { v: -0.04 }]);
near('단순 평균은 값이 있는 넷으로만', st.avg, 0.01); near('시가총액 가중 평균도 값이 있는 종목의 시가총액으로만', st.capAvg, 12 / 400);
eq('오름·내림·그대로·자료 없음', [st.up, st.down, st.flat, st.none, st.count], [2, 1, 1, 1, 4]);
check('모두 값이 없으면 평균도 없다', Number.isNaN(R.groupStats([{ v: NaN }]).avg) && Number.isNaN(R.groupStats([]).avg));
eq('서버가 빠졌다고 해도 마지막 두 봉 사이에 평일이 없으면 믿지 않는다(장이 막 열려 오늘 줄이 빈 때). 화→수, 금→월, 월→수, 목→월', [[1, 0], [5, 2], [2, 0], [6, 2]].map(([a, b]) => R.gapBefore('005930.KS', { gapBeforeLast: true, t: [T0 - a * DAY, T0 - b * DAY] })), [false, false, true, true]);
check('전 거래일이 빠진 것: 서버의 표시와 가상자산의 날짜', R.gapBefore('2330.TW', { gapBeforeLast: true }) && !R.gapBefore('NVDA', { t: [T0 - 3 * DAY, T0] }) && R.gapBefore('BTC-USD', { t: [T0 - 2 * DAY, T0] }) && !R.gapBefore('BTC-USD', { t: [T0 - DAY, T0 + 80000] }));

// 미국 종목의 봉은 세계시 14:30(여름 13:30)에 시작한다. 반나절을 더해 날짜를 세면 금요일 봉이 토요일 것이 되어 주말이 빠진 날로 보였다
const utc = (m, d, h = 0, mi = 0, y = 2026) => Date.UTC(y, m - 1, d, h, mi) / 1000, gapped = (s, a, b) => R.gapBefore(s, { gapBeforeLast: true, t: [a, b] });
eq('미국 종목: 금→월은 주말뿐이라 빠진 날이 아니고(겨울·여름), 금→화는 월요일이 빠졌다. 휴장한 월요일(노동절)은 아니다', [gapped('NVDA', utc(12, 4, 14, 30), utc(12, 7, 14, 30)), gapped('NVDA', utc(7, 10, 13, 30), utc(7, 13, 13, 30)), gapped('^TNX', utc(12, 4, 13, 20), utc(12, 7, 13, 20)), gapped('NVDA', utc(12, 4, 14, 30), utc(12, 8, 14, 30)), gapped('NVDA', utc(9, 4, 13, 30), utc(9, 8, 13, 30))], [false, false, false, true, false]);
eq('시간대를 모르는 거래소: 독일 금→월, 세계시 전날 밤에 여는 호주 금→월(목 23시, 일 23시)과 수→금', [gapped('SAP.DE', utc(12, 4, 8), utc(12, 7, 8)), gapped('BHP.AX', utc(12, 3, 23), utc(12, 6, 23)), gapped('BHP.AX', utc(12, 1, 23), utc(12, 3, 23))], [false, false, true]);
// 2026-12-10 한국 아침의 실제 답: 금 선물의 봉이 화 12-08 05:00 다음에 목 12-10 00:24 였고 서버의 표시는 없었다(12-09 하루가 빠져 이틀의 변화가 하루로 보였다)
const gold = (a, b) => ({ t: [a, b], c: [3797.1, 3839.4] });
eq('선물은 뉴욕 저녁 6시부터 다음 날의 장이다: 화→목은 수요일이 빠졌고, 화→수 낮은 아니다. 금→일요일 저녁(월요일 장)도 아니다', [gold(utc(12, 8, 5), utc(12, 10, 0, 24)), gold(utc(12, 8, 5), utc(12, 9, 15)), gold(utc(12, 4, 5), utc(12, 6, 23, 30)), gold(utc(11, 25, 5), utc(11, 27, 5))].map((x) => R.gapBefore('GC=F', x)), [true, false, false, false]);
eq('달러 지수도 같다(2026-12-10 00:46 세계시의 실제 봉. 12-09 가 빠져 있었다)', [[utc(12, 8, 5), utc(12, 10, 0, 46)], [utc(12, 8, 5), utc(12, 9, 5)]].map(([a, b]) => [R.gapBefore('DX-Y.NYB', gold(a, b)), R.sparkQuote('DX-Y.NYB', gold(a, b)).day]), [[true, '2026-12-10'], [false, '2026-12-09']]);
eq('선물의 날짜도 그 장의 날짜로', [utc(12, 8, 5), utc(12, 10, 0, 24), utc(12, 9, 22)].map((t) => R.sparkQuote('GC=F', gold(t - 5 * DAY, t)).day), ['2026-12-08', '2026-12-10', '2026-12-09']);
// 금·S&P 500 의 2026년 일봉에서 실제로 비어 있던 평일(2026-12-10 에 받음)과, 토요일·일요일에 걸린 해
const shutDays = []; for (let t = utc(1, 1); t < utc(12, 9); t += DAY) if (new Date(t * 1000).getUTCDay() % 6 && R.usHoliday(fmt.date(t))) shutDays.push(fmt.date(t).slice(5));
eq('미국 휴장일: 2026년', shutDays, ['01-01', '01-19', '02-16', '04-03', '05-25', '06-19', '07-03', '09-07', '11-26']);
eq('미국 휴장일: 2021-12-24(토요일 성탄), 2022-12-26(일요일 성탄), 2023-01-02, 2025-04-18(성금요일)은 쉬고, 2021-12-31 과 2026-12-24 는 연다', ['2021-12-24', '2022-12-26', '2023-01-02', '2025-04-18', '2021-12-31', '2026-12-24'].map(R.usHoliday), [true, true, true, true, false, false]);

// ---- 아주 싼 가상자산
const step6 = (x) => Math.round(x * 1e6) / 1e6, f32 = new Float32Array(1), as32 = (x) => { f32[0] = x; return f32[0]; };   // 차트 주소는 32비트 소수로 온다(3.999999989900971e-06)
const shib = series(120, (i, n) => (i === n - 1 ? 3.3e-6 : as32(step6(3.4e-6 + 1e-6 * Math.sin(i)))));
check('소수 여섯째 자리로 반올림된 종가를 알아본다', R.sourceRounded('SHIB-USD', shib.c));
check('같은 크기라도 잘게 오면 셈한다', !R.sourceRounded('SHIB-USD', shib.c.map((_, i) => 3.4e-6 + 1.2345e-8 * i)));
check('값이 크면 반올림이 보이지 않는다(한 칸이 0.01%)', !R.sourceRounded('XRP-USD', series(80, (i) => step6(0.01 + i * 1e-6)).c));
{
  const g = (caps) => caps.map(([symbol, cap]) => ({ symbol, name: symbol, cap })), us = g([['NVDA', NaN], ['AAPL', 3.8e12], ['MSFT', NaN]]), jp = g([['7203.T', NaN]]), kr = g([['005930.KS', NaN]]);
  eq('히트맵: 시가총액을 받은 묶음에서 빠진 종목만 이름과 까닭을 적고, 원래 주지 않는 시장은 따로', R.capGaps([['미국', us], ['일본·중화권', jp], ['한국', kr]], { errors: { NVDA: '시간 초과', '005930.KS': '연결 실패' }, skipped: ['7203.T', 'MSFT'] }),
    { missing: [{ symbol: 'NVDA', name: 'NVDA', why: '시간 초과' }, { symbol: 'MSFT', name: 'MSFT', why: '출처에 값이 없음' }], failed: ['한국'], never: ['일본·중화권'] });
  eq('히트맵: 요청이 통째로 실패하면 받을 수 있는 묶음만 이번의 실패', R.capGaps([['일본·중화권', jp], ['한국', kr]], { items: {}, failed: '서버 없음' }), { missing: [], failed: ['한국'], never: ['일본·중화권'] });
  eq('히트맵: 모두 받았으면 알릴 것이 없음', R.capGaps([['미국', g([['AAPL', 1]])]], { errors: {} }), { missing: [], failed: [], never: [] });
}
check('주식은 호가 단위라 대상이 아니다', !R.sourceRounded('ABCD', series(80, () => 0.0001).c));
const sr = R.periodReturns('SHIB-USD', shib); check('히트맵: 그런 종목의 등락은 모두 비운다', sr.rounded && ['d1', 'w1', 'm1', 'm3'].every((k) => Number.isNaN(sr[k])) && sr.price === 3.3e-6, sr);
const bar = (s) => ({ ...s, o: s.c, h: s.c, l: s.c, v: s.c.map(() => 1000), currency: 'USD', lastTime: T0 });
const r1 = R.watchRow('SHIB-USD', bar(shib)), r2 = R.watchRow('NVDA', bar(series(120, (i) => 100 + i)));
check('스캐너: 등락·RSI·꼬리표를 비우고 값은 남긴다', r1.rounded && Number.isNaN(r1.chg) && Number.isNaN(r1.rsi) && r1.tags.length === 0 && r1.price === 3.3e-6, r1.tags);
check('보통 종목은 그대로 셈한다', !r2.rounded && Math.abs(r2.chg - (219 / 218 - 1)) < 1e-12 && r2.tags.length > 0);
const longer = R.watchRow('NVDA', bar(series(364, (i) => 100 + i)));
check('52주 위치는 1년치가 있을 때만: 120일 된 종목은 비우고 다른 값은 남긴다', Number.isNaN(r2.pos52) && r2.rsi === 100 && longer.pos52 === 1, [r2.pos52, longer.pos52]);
check('봉이 30개가 안 되면 줄이 없다', R.watchRow('NVDA', bar(series(29, () => 1))) === null);
eq('히트맵 값의 자릿수: 싼 코인은 뜻있는 네 자리, 원·엔·환율·지수', [['SHIB-USD', 3.3e-6], ['005930.KS', 182400], ['7203.T', 2999.5], ['KRW=X', 1317.65], ['^KS11', 2500.5], ['BTC-KRW', 70000000], ['NVDA', 132.82]].map(([s, v]) => fmt.price(v, R.unitOf(s))), ['0.000003300', '182,400', '2,999.5', '1,317.65', '2,500.50', '70,000,000', '132.82']);

// ---- 하루 보고서
// 끝난 봉과 끝나지 않은 봉: 뉴욕 장 09:30~16:00(세계시 14:30~21:00)
const NYO = Date.UTC(2026, 11, 9, 14, 30) / 1000, ny = (n, f) => { const s = series(n, f, NYO); return { ...bar(s), gmtoffset: -18000, tz: 'America/New_York', meta: { currentTradingPeriod: { regular: { start: NYO, end: NYO + 23400 } } } }; };
const jump = (i, n) => (i === n - 1 ? 200 : 100 + (i % 2));   // 마지막 날에만 20일 고가를 뚫는다
const live = R.watchRow('NVDA', ny(120, jump), NYO + 3600), shut = R.watchRow('NVDA', ny(120, jump), NYO + 23400 + 1300), has = (m, t) => m.tags.some((x) => x.text === t);
check('장중: 마지막 봉은 12-09 이고, 견줄 봉은 끝난 12-08 과 12-07', live.open && live.day === '2026-12-09' && live.done.d === '2026-12-08' && live.before.d === '2026-12-07', [live.day, live.done, live.before]);
check('장중의 돌파는 표에는 나오고 끝난 봉의 꼬리표에는 없다', has(live, '20일 고가 돌파') && !has(live.done, '20일 고가 돌파') && live.done.c === 100, live.done);
check('장이 끝나면(20분 뒤) 그날이 끝난 봉이 된다', !shut.open && shut.done.d === '2026-12-09' && has(shut.done, '20일 고가 돌파') && shut.before.d === '2026-12-08' && shut.done.c === 200);
check('값이 반올림된 종목은 견주지 않는다', r1.done === null && r1.before === null);

// 꼬리표 견주기
const T = (...a) => a.map((text) => ({ text, dir: 0 })), row = (symbol, o = {}) => ({ symbol, name: symbol, price: 100, chg: 0.01, rsi: 50, currency: 'USD', tags: [], tz: 'America/New_York', day: '2026-12-09', open: false, old: 0, done: { d: '2026-12-09', c: 100, tags: [] }, before: null, ...o });
const kept = { made: '2026-12-09', days: { '2026-12-04': { A: [90, ['가', '나']], B: [1, ['다']] }, '2026-12-08': { A: [95, ['가', '라', '갭 상승']] }, '2026-12-09': { A: [99, ['라']] } } };
const diff = (r, k = kept) => R.tagChanges([r], k).map((c) => [c.from, c.to, c.added.map((t) => t.text), c.gone])[0] || null;
eq('더 앞선 날짜 가운데 가장 가까운 기록과 견준다(같은 날짜의 기록은 건너뛴다). 갭이 없어진 것은 적지 않는다', diff(row('A', { done: { d: '2026-12-09', c: 1, tags: T('가', '마') } })), ['2026-12-08', '2026-12-09', ['마'], ['라']]);
eq('그 종목의 기록이 며칠 전에만 있으면 그날과 견준다', diff(row('B', { done: { d: '2026-12-09', c: 1, tags: [] } })), ['2026-12-04', '2026-12-09', [], ['다']]);
eq('주말에 열어 봉이 그대로면 앞선 봉과의 차이가 그대로다', diff(row('A', { done: { d: '2026-12-08', c: 95, tags: T('가', '라', '갭 상승') } })), ['2026-12-04', '2026-12-08', ['라', '갭 상승'], ['나']]);
eq('기록이 없으면 앞 거래일의 봉과', diff(row('Z', { done: { d: '2026-12-09', c: 1, tags: T('가') }, before: { d: '2026-12-08', c: 1, tags: T('나') } })), ['2026-12-08', '2026-12-09', ['가'], ['나']]);
check('견줄 것이 없거나 달라지지 않았으면 줄이 없다', diff(row('Z')) === null && diff(row('A', { done: { d: '2026-12-09', c: 1, tags: T('가', '라') } })) === null);
const add1 = R.addBrief(kept, [row('A', { done: { d: '2026-12-09', c: 101, tags: T('새') } }), row('K', { done: { d: '2026-12-10', c: 5, tags: [] } }), row('OLD', { old: 5 })], '2026-12-10');
eq('같은 날짜의 봉은 덮어쓰고 새 날짜는 더한다. 새로 받지 못한 종목은 남기지 않는다', [add1.made, add1.days['2026-12-09'], add1.days['2026-12-10'], Object.keys(add1.days).length], ['2026-12-10', { A: [101, ['새']] }, { K: [5, []] }, 4]);
let many = null; for (let i = 0; i < 40; i++) many = R.addBrief(many, [row('A', { done: { d: fmt.date(T0 + i * DAY), c: i, tags: [] } })], '2026-12-10');
eq('최근 30개 날짜만 남긴다', [Object.keys(many.days).length, many.days[fmt.date(T0 + 10 * DAY)].A[0], many.days[fmt.date(T0 + 9 * DAY)]], [30, 10, undefined]);
eq('망가진 기록은 버리고 나머지를 쓴다', [R.cleanBriefs('x'), R.cleanBriefs({ made: 5, days: { '2026-12-01': { A: [1, ['가']], B: 'x' }, bad: { A: [1, []] }, '2026-12-02': null } })], [{ made: null, days: {} }, { made: null, days: { '2026-12-01': { A: [1, ['가']] } } }]);

// 뉴스 고르기
const NOW = Date.UTC(2026, 11, 9, 23) / 1000, nw = (title, ago) => ({ title, source: 'S', link: 'https://x', t: ago == null ? null : NOW - ago });
eq('3일 안의 것만, 새것부터 두 개, 같은 제목은 한 번, 시각을 모르면 뺀다', R.pickNews([nw('오래됨', 3 * DAY + 1), nw('둘째', 7200), nw('첫째!', 3600), nw('첫째', 3700), nw('시각 없음'), nw('셋째', 9000)], NOW).map((x) => x.title), ['첫째!', '둘째']);
eq('오래된 제목은 자리가 남아도 싣지 않는다', R.pickNews([nw('오래됨', 3 * DAY + 1), nw('새것', 60)], NOW).map((x) => x.title), ['새것']);
eq('크게 움직인 순서(방향은 가리지 않음)', R.newsTargets([row('A', { chg: 0.01 }), row('B', { chg: -0.05 }), row('C', { chg: NaN }), row('D', { chg: 0 }), row('E', { chg: 0.03 })], 2).map((r) => r.symbol), ['B', 'E']);

const both = new Set(); R.pickNews([nw('같은 기사', 60), nw('가', 70), nw('나', 80)], NOW, both);
eq('앞 종목에 실은 제목은 다음 종목에 다시 싣지 않고, 싣지 않은 것은 쓸 수 있다', R.pickNews([nw('같은 기사', 60), nw('나', 80), nw('다', 90)], NOW, both).map((x) => x.title), ['나', '다']);

// 보고서 한 장
const US = 'United States', cal = { days: [{ date: '2026-12-09', rows: [[Date.UTC(2026, 11, 9, 14, 30) / 1000, US, 'Core CPI', '0.2%', null, null], [Date.UTC(2026, 11, 9, 15) / 1000, US, 'CPI', null, '3.1%', '3.0%']] }, { date: '2026-12-10', rows: [[Date.UTC(2026, 11, 10, 15, 30) / 1000, US, 'Nonfarm Payrolls', null, '50K', null], [Date.UTC(2026, 11, 10, 13) / 1000, 'Brazil', 'CPI', null, null, null]] }, { date: '2026-12-11', failed: true, rows: [] }] };
const E0 = { name: '', side: 'long', stop: null, target: null, qty: 1, status: 'open', currency: 'USD' };
const inp = { now: NOW * 1000, cal, prev: kept, earnings: { days: [{ date: '2026-12-10', count: 1, rows: [['AVGO', 'Broadcom', 'after', 1e12, 3.45, 11, 'Oct/2026', 1.61, null]] }] }, watch: [{ symbol: 'AVGO', name: '브로드컴' }],
  rows: [row('NVDA', { name: '엔비디아', price: 132.82, chg: 0.0228, rsi: 72, tags: [{ text: '갭 상승', dir: 1 }] }), row('AVGO', { name: '브로드컴', chg: -0.01 }), row('AMD', { day: '2026-12-07', chg: 0 }), row('005930.KS', { name: '삼성전자', tz: 'Asia/Seoul', day: '2026-12-10', open: true, currency: 'KRW', price: 70000, chg: -0.03, done: null })],
  failed: [{ symbol: 'TSM', name: 'TSMC', kept: false }], idx: [{ symbol: '^GSPC', name: 'S&P 500', price: 6000, chg: 0.005, day: '2026-12-09', tz: 'America/New_York' }, { symbol: '^KS11', name: '코스피', price: 2500, chg: -0.01, day: '2026-12-10', tz: 'Asia/Seoul' }], macro: null,
  news: [{ symbol: '005930.KS', name: '삼성전자', chg: -0.03, items: [nw('기사', 3600)] }, { symbol: 'NVDA', name: '엔비디아', chg: 0.02, error: 'x' }],
  journal: [{ ...E0, symbol: 'NVDA', name: '엔비디아', entry: 140, stop: 125, target: 160 }, { ...E0, symbol: 'VOD.L', name: '보다폰', entry: 1, stop: 1.2, currency: 'GBP' }, { ...E0, symbol: 'AVGO', status: 'plan', entry: 102 }, { ...E0, symbol: 'AMD', status: 'plan', entry: 110 }, { ...E0, symbol: '005930.KS', entry: 50, currency: 'USD' }, { ...E0, symbol: 'AMD', status: 'closed', entry: 1 }],
  quotes: [{ symbol: 'VOD.L', price: 110, currency: 'GBp', day: '2026-12-09', open: false }] };
const rp = R.buildReport(inp), sec = (id, r = rp) => r.sections.find((s) => s.id === id), txt = (id, r = rp) => sec(id, r).lines.map(R.lineText);
check('지수의 날짜와 장중 표시', txt('market')[0] === 'S&P 500 6,000.00 +0.50% · 12-09' && txt('market')[1] === '코스피 2,500.00 -1.00% · 12-10 장중', txt('market'));
const ec = txt('econ'); check('경제 발표는 한국 날짜로 가른다: 세계시 9일 15시는 오늘(10일 0시), 10일 15:30 은 내일, 9일 14:30 은 어제라 없음', ec.length === 5 && /^오늘 12-10/.test(ec[0]) && /^00:00 미국 소비자물가 · 예상 3\.1%/.test(ec[1]) && /^내일 12-11/.test(ec[2]) && /^00:30 미국 비농업/.test(ec[3]), ec);
check('내일의 일부를 받지 못했으면 빠진 발표가 있을 수 있다고 적는다', /받지 못한 날\(미국 날짜 12-11\).*빠진 발표가 있을 수/.test(ec[4]), ec[4]);
const econOf = (days) => { const r = R.buildReport({ ...inp, cal: { days } }); return { t: txt('econ', r), miss: r.missing.filter((m) => /경제/.test(m)) }; }, dayOff = (date, failed = false, rows = []) => ({ date, failed, rows });
const lostAll = econOf(['2026-12-09', '2026-12-10', '2026-12-11'].map((d) => dayOff(d, true))), noDays = econOf([]), quiet = econOf(['2026-12-09', '2026-12-10', '2026-12-11'].map((d) => dayOff(d))), far = econOf([...['2026-12-09', '2026-12-10', '2026-12-11'].map((d) => dayOff(d)), dayOff('2026-12-20', true)]);
check("받지 못한 날을 '큰 발표 없음'이라고 하지 않는다(실패했거나 답에 아예 없거나)", [lostAll, noDays].every((x) => x.t.length === 2 && x.t.every((l) => /알 수 없습니다/.test(l) && !/없음/.test(l)) && /12-09, 12-10, 12-11/.test(x.miss[0])), [lostAll, noDays]);
check('다 받았는데 없으면 없음이고, 이 보고서가 쓰지 않는 먼 날의 실패는 적지 않는다', [quiet, far].every((x) => x.t.every((l) => /큰 발표 없음/.test(l)) && !x.miss.length), [quiet, far]);
// 2026-12-09~10 의 실제 줄: 이름은 같지만 전월 대비·전년 대비의 짝이 아니다
const t0 = Date.UTC(2026, 11, 9, 15) / 1000, t1 = t0 + 3600, t2 = t0 + 7200, UK = 'United Kingdom', same = econOf([dayOff('2026-12-09', false, [[t0, UK, 'Trade Balance', null, '-21.00B', '-22.29B'], [t0, UK, 'Trade Balance Non-EU', null, null, '-8.99B'], [t1, US, 'Core CPI', null, '0.3%', '0.2%'], [t1, US, 'Core CPI', null, '3.0%', '2.9%'], [t1, US, 'Core CPI Index', null, null, '339.90']]), dayOff('2026-12-10'), dayOff('2026-12-11')]).t;
check('출처의 이름이 다르면 그 이름을 적는다', same.filter((l) => /출처의 이름/.test(l)).length === 2 && same.some((l) => /무역수지 \[출처의 이름 Trade Balance Non-EU\]/.test(l)) && same.some((l) => /\[출처의 이름 Core CPI Index\]/.test(l)), same);
check('이름까지 같은 줄이 남았을 때만 알리고, 전월·전년 대비라고 단정하지 않는다', same.some((l) => /재는 방법이 서로 다른 값/.test(l)) && !ec.some((l) => /재는 방법/.test(l)) && !econOf([dayOff('2026-12-09', false, [[t2, UK, 'Trade Balance', null, null, '-22.29B'], [t2, UK, 'Trade Balance Non-EU', null, null, '-8.99B']])]).t.some((l) => /재는 방법/.test(l)), same);
const ten = Date.UTC(2026, 11, 10, 1), onlyUs = inp.rows.filter((r) => r.symbol === 'NVDA'), kospi = (o) => txt('market', R.buildReport({ ...inp, now: ten, rows: onlyUs, ...o }))[1];
eq("지수의 '장중'은 관심 목록에 그 시장의 종목이 없어도 적는다: 한국 10:00, 15:59, 16:00, 다음 날", [ten, Date.UTC(2026, 11, 10, 6, 59), Date.UTC(2026, 11, 10, 7), Date.UTC(2026, 11, 11, 1)].map((now) => / 장중$/.test(kospi({ now }))), [true, true, false, false]);
check('밤에 움직이는 선물이 관심 목록에 있어도 끝난 미국 지수를 장중이라 하지 않는다. 선물과 환율에는 장중을 적지 않는다', (() => { const l = txt('market', R.buildReport({ ...inp, rows: [row('GC=F', { open: true })], macro: [{ symbol: 'GC=F', name: '금', unit: '$', price: 3800, chg: 0.01, diff: 1, day: '2026-12-09', tz: 'America/New_York' }] })); return !/장중/.test(l[0]) && !/장중/.test(l[2]); })());
const mv = txt('moves'); check('시장마다 기준 날짜를 적는다', mv[1] === '기준: 미국 12-09 마감 · 한국 12-10 장중', mv[1]);
check('오름·내림의 수와 순서', /^4개 가운데 오름 1 · 내림 2 · 그대로 1/.test(mv[0]) && mv[3] === '엔비디아 (NVDA) 132.82 +2.28% [갭 상승]' && /^삼성전자/.test(mv[5]) && /^브로드컴/.test(mv[6]), mv);
const own = txt('own'); check('보유: 닿은 손절이 먼저, 펜스 시세는 파운드로 바꿔 견준다', /^보다폰 \(VOD\.L\) 보유\(롱\) · 진입 1\.00 → 지금 1\.10 \(12-09 값\) 손익 \+10\.00% · \[손절가 1\.20에 닿음\]/.test(own[0]), own);
check('보유: 손절·목표까지의 거리(125/132.82-1, 160/132.82-1)', /손익 -5\.13% · 손절가 125\.00까지 -5\.89% · 목표가 160\.00까지 \+20\.46%/.test(own[1]), own[1]);
check('계획: 3% 안의 것만 적고 나머지는 센다. 통화가 다른 항목은 견주지 않는다', /^브로드컴|^AVGO 계획/.test(own[2]) && /\+2\.00%/.test(own[2]) && /계획 1개는 뺐습니다/.test(own[3]) && own.length === 4 && /005930/.test(rp.ownMissing[0]), [own, rp.ownMissing]);
check('펜스로 적고 파운드로 남은 옛 항목은 견주지 않는다', R.buildReport({ ...inp, journal: [{ ...E0, symbol: 'VOD.L', entry: 105, currency: 'GBP' }] }).ownMissing.length === 1);
check('실적 발표 줄', /^12-10 \(목\) 장 뒤 · 브로드컴 \(AVGO\) · 예상 주당순이익 3\.45/.test(txt('earnings')[0]), txt('earnings'));
const past = (time, h, mi = 0, d = 10) => R.earningsPast({ date: '2026-12-10', time }, utc(12, d, h, mi));
eq('실적 발표할 때가 지났나(뉴욕): 장 전 09:29·09:30, 장 뒤 17:59·18:00, 시간 미정은 그날이 지나야', [past('pre', 14, 29), past('pre', 14, 30), past('after', 22, 59), past('after', 23), past('', 23), past('', 5, 1, 11)], [false, true, false, true, false, true]);
check('끝난 발표는 그렇게 적는다(뉴욕 12-10 19:00 = 한국 12-11 아침)', !/지남/.test(txt('earnings')[0]) && /발표할 때가 지남/.test(txt('earnings', R.buildReport({ ...inp, now: Date.UTC(2026, 11, 11) }))[0]));
check('받지 못한 것을 모두 적는다(나머지는 그대로 만든다)', ['금리·환율', '일정(미국 날짜 12-11)', 'TSMC', '뉴스 엔비디아', '닛케이'].every((w) => rp.missing.some((m) => m.includes(w))) && !rp.waiting, rp.missing);
const plain = R.reportText(rp, { md: false }), full = R.reportText(rp, { own: true });
check('글에는 내 보유·계획이 빠져 있고, 켰을 때만 들어간다', !/보다폰|내 보유|일지/.test(plain) && /보다폰/.test(full) && /일지 종목/.test(full));
check('메신저용 글에는 마크다운 기호가 없고, 기사 주소는 넣지 않는다', !/^#/m.test(plain) && /^■ 시장$/m.test(plain) && /^## 시장$/m.test(full) && !/https:/.test(full) && /  - 기사 · S, /.test(plain), plain.slice(0, 200));
const wait = R.buildReport({ now: NOW * 1000, rows: inp.rows }); check('아직 받는 중인 것과 받지 못한 것은 다르다', wait.waiting && sec('news', wait).wait && sec('econ', wait).wait && !wait.missing.some((m) => /지수|경제|실적|뉴스/.test(m)), wait.missing);
const none = R.buildReport({ now: NOW * 1000, rows: [row('A', { old: 5 })], idx: null, macro: null, cal: null, earnings: null, news: 'skip' }); check('바깥 자료가 모두 실패해도 만들어진다. 전에 받은 값은 그렇게 적는다', none.missing.length === 4 && /전에 받은 값\(12-09\)/.test(txt('moves', none).join()), [none.missing, txt('moves', none)]);
eq('추이선 → 값과 날짜(뉴욕 기준), 빈칸은 건너뛴다', (({ price, chg, day }) => [price, +chg.toFixed(4), day])(R.sparkQuote('^TNX', { t: [NYO - 2 * DAY, NYO - DAY, NYO], c: [4, 5, null] })), [5, 0.25, '2026-12-08']);

// ---------------------------------------------------------------- 시장에서 찾기
{
const COLS = ['symbol', 'name', 'price', 'changePct', 'volume', 'marketCap', 'sector', 'industry', 'country', 'value'];
const us = S.listRows({ columns: COLS, rows: [['AAA', 'Alpha Inc.', 100, 5, 1e6, 5e9, 'Technology', 'Semiconductors', 'United States', 1e8], ['BBB', 'Beta', 10, -2, 1e6, 3e9, 'Finance', 'Major Banks', null, 1e7], ['CCC', 'Gamma', 1, 50, 1e6, 1e9, 'Technology', 'EDP Services', null, 1e6],
  ['DDD', 'Delta', 20, null, 1e6, 8e9, null, null, null, 2e7], ['EEE', 'Echo', 30, 5, 2e6, 9e9, 'Energy', 'Coal Mining', null, 6e7], ['FFF', 'Fox', 5, 0, 0, 0, 'Energy', '새 산업', null, 0]] });
check('목록의 열을 이름으로 읽는다: 등락은 비율로, 모르는 값과 0 인 시가총액은 빈칸', us[0].chg === 0.05 && Number.isNaN(us[3].chg) && us[3].sector === '' && Number.isNaN(us[5].cap) && us[0].value === 1e8, us[3]);
eq('열의 순서가 바뀌어도 같은 값', S.listRows({ columns: ['name', 'symbol', 'price'], rows: [['Alpha', 'AAA', 7]] }).map((r) => [r.symbol, r.name, r.price, Number.isNaN(r.cap)]), [['AAA', 'Alpha', 7, true]]);
eq('빈 답에도 멈추지 않는다', [S.listRows(null), S.listRows({})], [[], []]);
const base = S.defaultFilter('USD'), fil = (o) => S.filterRows(us, { ...base, minCap: null, minValue: null, ...o }, 'USD');
eq('처음 조건: 시가총액 20억 달러·거래대금 1,000만 달러 이상(경계 포함)', syms(S.filterRows(us, base, 'USD').rows), ['AAA', 'BBB', 'DDD', 'EEE']);
eq('조건에 쓰는 값이 비면 빼고 센다. 다른 조건에서 이미 빠진 것은 세지 않는다', [fil({ minChg: 1 }).unknown, syms(fil({ minChg: 1 }).rows), fil({ minChg: 1, sector: 'Technology' }).unknown, fil({}).unknown], [1, ['AAA', 'CCC', 'EEE'], 0, 0]);
eq('등락 구간은 퍼센트로 적는다', syms(fil({ minChg: -2, maxChg: 5 }).rows), ['AAA', 'BBB', 'EEE', 'FFF']);
eq('시가총액 10억~50억 달러, 값 10달러 이상', [syms(fil({ minCap: 10, maxCap: 50 }).rows), syms(fil({ minPrice: 10 }).rows)], [['AAA', 'BBB', 'CCC'], ['AAA', 'BBB', 'DDD', 'EEE']]);
eq('업종, 업종 정보 없음, 세부 업종, 이름·기호 찾기', [fil({ sector: 'Technology' }), fil({ sector: S.NO_SECTOR }), fil({ group: '은행' }), fil({ q: ' ALPHA ' }), fil({ q: 'ee' })].map((x) => syms(x.rows)), [['AAA', 'CCC'], ['DDD'], ['BBB'], ['AAA'], ['EEE']]);
const exact = [[3.1, 5], [-3.1, 5], [35, 5], [4.02, 5], [1.22, 5], [-280, 5]].map(([p]) => [p, S.listRows({ columns: COLS, rows: [['X', 'X', 1, p, 1, 1.1e8, '', '', '', 7e4]] })]);
check('적은 값과 똑같은 종목은 들어간다: 등락의 최소와 최대, 시가총액 1.1억, 거래대금 7만', exact.every(([p, l]) => ['minChg', 'maxChg'].every((k) => S.filterRows(l, { ...base, minCap: 1.1, maxCap: 1.1, minValue: 7, [k]: p }, 'USD').rows.length === 1)), exact.map((x) => x[0]));
check('0.01%p 벗어나면 빠진다', S.filterRows(exact[0][1], { ...base, minCap: null, minValue: null, minChg: 3.11 }, 'USD').rows.length === 0 && S.filterRows(exact[0][1], { ...base, minCap: null, minValue: null, maxChg: 3.09 }, 'USD').rows.length === 0);
eq('한글로 찾은 기호도 이름이 맞는 것으로 친다(다른 조건은 그대로)', [fil({ q: '알파', also: ['AAA', 'ZZZ'] }), fil({ q: '알파', also: ['CCC'], minPrice: 5 }), fil({ q: '알파' })].map((x) => syms(x.rows)), [['AAA'], [], []]);
eq('빈 표의 까닭: 조건에 걸림, 이름은 있지만 다른 조건에 걸림, 목록에 없는 이름', [{}, { q: 'gamma' }, { q: '알파' }, { q: '알파', also: ['CCC'] }].map((o) => [/최소를 낮추거나/, /1개 있지만/, /영어 이름만/].findIndex((re) => re.test(S.emptyWhy(us, { ...base, ...o }, 'USD')))), [0, 1, 2, 1]);
const won = S.listRows({ columns: COLS, rows: [['1', '가', 1, 1, 1, 1e11, '주식', null, '', 1e9], ['2', '나', 1, 1, 1, 9e10, '주식', null, '', 1e9], ['3', '다', 1, 1, 1, 1e12, 'ETF', null, '', 1e12], ['4', '라', 1, 1, 1, 1e12, '주식', null, '', 9e8]] });
eq('한국: 주식만, 1,000억 원·10억 원 이상', syms(S.filterRows(won, S.defaultFilter('KRW'), 'KRW').rows), ['1']);
eq('줄 세우기: 같은 값은 시가총액 큰 것부터, 모르는 값은 어느 방향이든 맨 뒤', [S.sortRows(us, S.presetSort('up')), S.sortRows(us, S.presetSort('down'))].map(syms), [['CCC', 'EEE', 'AAA', 'FFF', 'BBB', 'DDD'], ['BBB', 'FFF', 'EEE', 'AAA', 'CCC', 'DDD']]);
eq('거래대금·시가총액 순, 원래 목록은 그대로', [syms(S.sortRows(us, S.presetSort('value'))).slice(0, 2), syms(S.sortRows(us, S.presetSort('cap'))), us[0].symbol], [['AAA', 'EEE'], ['EEE', 'DDD', 'AAA', 'BBB', 'CCC', 'FFF'], 'AAA']);
eq('한 번에 100개: 250개의 첫 쪽, 마지막 쪽, 넘친 쪽, 빈 목록', [S.pageOf(250, 0), S.pageOf(250, 2), S.pageOf(250, 9), S.pageOf(0, 3), S.pageOf(100, 1)].map((p) => [p.page, p.last, p.from, p.to]), [[0, 2, 1, 100], [2, 2, 201, 250], [2, 2, 201, 250], [0, 0, 0, 0], [0, 0, 1, 100]]);
eq('남겨 둔 조건: 망가진 값은 처음 값으로, 빈칸(null)은 빈칸으로, 이름 글은 되살리지 않는다', (({ minCap, maxCap, minValue, sector, q }) => [minCap, maxCap, minValue, sector, q])(S.cleanFilter({ minCap: 'x', minValue: null, maxCap: 7, sector: 'Energy', q: 'zz' }, 'USD')), [20, 7, null, 'Energy', '']);
eq('없거나 망가진 기록', [S.cleanFilter(null, 'KRW'), S.cleanFilter(5, 'USD')], [S.defaultFilter('KRW'), S.defaultFilter('USD')]);
check('장이 열리기 전의 한국 목록: 거래가 하나도 없으면 등락 0 을 빈칸으로', S.noTrades([{ volume: 0 }, { volume: NaN }]) && !S.noTrades([{ volume: 0 }, { volume: 3 }]) && !S.noTrades([]) && Number.isNaN(S.blankTrades([{ symbol: 'A', price: 5, chg: 0, value: 0 }])[0].chg) && S.blankTrades([{ price: 5 }])[0].price === 5);
check('업종도 같게: 세어진 종목이 없으면 아직 값이 없는 것', S.industriesIdle([{ up: 0, down: 0, flat: 0 }]) && !S.industriesIdle([{ up: 0, down: 0, flat: 2 }]) && !S.industriesIdle([]));

// 목록의 날짜: 종가 100 → 102 → 99.96(-2%) → 104.958(+5%). 날짜는 12-07, 12-08, 12-09 의 뉴욕 시각
const four = [100, 102, 99.96, 104.958], feed = { t: [NYO - 5 * DAY, NYO - 2 * DAY, NYO - DAY, NYO], c: four }, five = ['A', 'B', 'C', 'D', 'E'], items = Object.fromEntries(five.map((s) => [s, feed])), at = (price, chg) => five.map((symbol) => ({ symbol, price, chg })), NYZ = 'America/New_York', dayIs = (l, it = items) => (({ day, latest, late }) => [day, latest, late])(S.listDay(l, it, NYZ));
eq('마지막 거래일의 값', dayIs(at(104.958, 0.05)), ['2026-12-09', '2026-12-09', false]);
eq('하루 늦은 목록: 값과 등락이 앞 거래일의 것', dayIs(at(99.96, -0.02)), ['2026-12-08', '2026-12-09', true]);
eq('장중: 값은 일봉과 달라도 앞 거래일 종가가 맞으면 오늘이다(101 은 99.96 의 +1.0404%)', dayIs(at(101, 101 / 99.96 - 1)), ['2026-12-09', '2026-12-09', false]);
const fresh = [...at(106.00758, 0.01)]; eq('장이 막 열려 목록이 일봉보다 앞섰으면 오늘이다(104.958 의 +1%). 오늘이 마지막 봉의 날이면 아니다', ['2026-12-10', '2026-12-09'].map((now) => S.listDay(fresh, items, NYZ, now).day), ['2026-12-10', null]);
eq('맞는 날이 없으면 모른다고 한다', dayIs(at(90, 0.1))[0], null);
eq('맞는 종목이 절반이 안 되거나 셋보다 적으면 모른다고 한다', [dayIs([...at(99.96, -0.02).slice(0, 2), ...at(90, 0.1).slice(2)])[0], dayIs(at(99.96, -0.02).slice(0, 2))[0], dayIs(at(99.96, -0.02).slice(0, 3))[0]], [null, null, '2026-12-08']);
const seven = [...at(99.96, -0.02).slice(0, 3), ...['F', 'G', 'H', 'I'].map((symbol) => ({ symbol, price: 90, chg: 0.1 }))]; eq('일곱 가운데 셋만 맞으면 모른다고 한다', dayIs(seven, Object.fromEntries(seven.map((r) => [r.symbol, feed])))[0], null);
eq('일봉을 받지 못하면', (({ day, latest, checked }) => [day, latest, checked])(S.listDay(at(1, 0.1), {}, NYZ)), [null, null, 0]);

// 2단계: 300일 동안 1씩 오른 종목. 마지막 값 400, 20일 평균 390.5, 200일 평균 300.5
const rise = { t: Array.from({ length: 300 }, (_, i) => NYO - (299 - i) * 1.4 * DAY), c: Array.from({ length: 300 }, (_, i) => 101 + i) }, up = S.techOf('A', rise, NYZ);
near('20일선 대비', up.vs20, 400 / 390.5 - 1); near('200일선 대비', up.vs200, 400 / 300.5 - 1); near('하루', up.tchg, 1 / 399); near('20일 등락', up.ret20, 20 / 380);
eq('오르기만 하면 RSI 100, 정배열, 52주 위치 100%', [up.rsi, up.order, up.pos52, up.day, up.gap], [100, 1, 1, '2026-12-09', false]);
const down = S.techOf('A', { t: rise.t, c: rise.c.slice().reverse() }, NYZ); eq('내리기만 하면 0, 역배열, 0%', [down.rsi, down.order, down.pos52], [0, -1, 0]);
const young = S.techOf('A', { t: [...rise.t.slice(-51, -2), NYO], c: rise.c.slice(-50), gapBeforeLast: true }, NYZ);
check('상장한 지 얼마 안 되면 52주 위치·200일선·배열은 빈칸이고, 빠진 앞 거래일은 표시한다', Number.isNaN(young.pos52) && Number.isNaN(young.vs200) && young.order === null && young.vs20 > 0 && young.gap === true, young);
check('값이 둘도 안 되면 null, 빈칸은 건너뛴다', S.techOf('A', { t: [1], c: [1] }, NYZ) === null && S.techOf('A', null, NYZ) === null && S.techOf('A', { t: [NYO - DAY, NYO, NYO + 60], c: [4, 5, null] }, NYZ).price === 5);
eq('기술 조건: 맞음, 아님, 알 수 없음', [S.techPasses(up, { ma: 'up', rsi: 'high', pos: 'top' }), S.techPasses(up, { ma: 'up', rsi: 'low' }), S.techPasses(young, { ma: 'above200' }), S.techPasses(young, { ma: 'above200', rsi: 'low' }), S.techPasses(null, { rsi: 'low' }), S.techPasses(null, {}), S.techPasses(up, null)], [true, false, null, false, null, true, true]);
eq('RSI 의 경계: 30 과 70', [30, 30.1, 69.9, 70].map((rsi) => ['low', 'mid', 'high'].filter((k) => S.techPasses({ rsi }, { rsi: k })).join()), ['low', 'mid', 'mid', 'high']);
eq('세부 업종 묶음: 많은 순, 모르는 산업은 맨 뒤', [S.groupsIn(us), S.groupsIn(us, 'Technology'), S.groupOfIndustry(' Medicinal Chemicals and Botanical Products ')], [[['반도체', 1], ['은행', 1], ['소프트웨어', 1], ['석탄', 1], ['그 밖의 산업', 2]], [['반도체', 1], ['소프트웨어', 1]], '바이오·제약']);
eq('시가총액 적기', [S.capText(5.144e12, 'USD'), S.capText(3.5e9, 'USD'), S.capText(1.2e7, 'USD'), S.capText(1.5e12, 'KRW'), S.capText(NaN, 'KRW')], ['5.14조 달러', '35억 달러', '1,200.0만 달러', '1.50조원', '-']);
}

await scanTests().catch((e) => { fail++; fails.push(`예외 ${e && e.message} ${e && e.stack}`); }).then(() => {
  fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
});
if (fail) throw new Error(`실패 ${fail}건`);   // 맨 바깥에서 던져야 끝내는 값이 0 이 아니다(약속 안에서 던지거나 quit(1) 을 부르면 jsc 는 0 으로 끝낸다)
