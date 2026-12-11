// 전략 모의 운용(web/js/lib/paper.js)과 주기적 확인(web/js/data/paperloop.js, alertloop.js) 검산. 실행: jsc -m tests/paper.mjs
// 기대값은 손으로 따졌거나, 같은 구간을 끊지 않고 한 번에 돌린 백테스트다. 시세 줄은 2026-12-09 에 실제로 받은 것이다(SAP·삼성전자·텐센트·도요타).
import * as P from '../web/js/lib/paper.js';
import * as A from '../web/js/lib/alerts.js';
import * as B from '../web/js/lib/backtest.js';
import { rng } from '../web/js/lib/stats.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const near = (name, a, b, tol = 1e-9) => check(name, Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n').slice(0, 3).join(' < ') : ''}`); } };
const copy = (x) => JSON.parse(JSON.stringify(x));
const utc = (y, m, d, hh = 0, mi = 0) => Date.UTC(y, m - 1, d, hh, mi) / 1000;
const D = 86400, H = 3600;
// 줄 [시각, 시, 고, 저, 종, 거래량] → 봉
const mk = (rows, extra = {}) => ({ t: rows.map((r) => r[0]), o: rows.map((r) => r[1]), h: rows.map((r) => r[2]), l: rows.map((r) => r[3]), c: rows.map((r) => r[4]), v: rows.map((r) => r[5]), gmtoffset: 0, ...extra });
const bar = (t, o, c, v = 100) => [t, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c, v];
const meta = (zone, off, start, end, mt) => ({ gmtoffset: off, tz: zone, meta: { exchangeTimezoneName: zone, gmtoffset: off, regularMarketTime: mt, currentTradingPeriod: { regular: { start, end, gmtoffset: off } } } });
const FREE = { feeBps: 0, slipBps: 0 }, formula = (entry, exit = '0', opts = FREE) => ({ mode: 'formula', entry, exit, opts });
const head = (interval, cfg) => ({ symbol: 'T', name: 'T', interval, cfg });
const ledger = (run) => P.tradePairs(run).map((p) => `${p.entry.t}@${p.entry.price.toFixed(6)}>${p.exit ? `${p.exit.t}@${p.exit.price.toFixed(6)}` : 'open'}`).join('|');

// ---------------------------------------------------------------- 늦게 오는 시세의 분봉
const SAP0 = 1796829000, sapMeta = (mt) => meta('Europe/Berlin', 3600, 1796803200, 1796833800, mt);
const R1 = [SAP0, 192.78, 192.86, 192.62, 192.64, 8210], R2 = [SAP0 + 300, 192.68, 192.98, 192.6, 192.96, 11087], q = (t, px) => [t, px, px, px, px, 0];
const SAP = [   // [지금 시각, 봉들]
  [1796830480, mk([R1, [SAP0 + 300, 192.68, 192.86, 192.6, 192.86, 8693], q(1796829570, 192.94)], sapMeta(1796829570))],
  [1796830557, mk([R1, R2, q(1796829655, 192.88)], sapMeta(1796829655))],
  [1796830638, mk([R1, R2, [SAP0 + 600, 192.98, 193.02, 192.62, 192.62, 10169], q(1796829735, 192.64)], sapMeta(1796829735))],
  [1796830717, mk([R1, R2, [SAP0 + 600, 192.98, 193.02, 192.58, 192.7, 14411], q(1796829809, 192.82)], sapMeta(1796829809))],
  [1796830798, mk([R1, R2, [SAP0 + 600, 192.98, 193.02, 192.58, 192.72, 19813], q(1796829892, 192.64)], sapMeta(1796829892))],
  [1796830952, mk([R1, R2, [SAP0 + 600, 192.98, 193.02, 192.58, 192.62, 22094], [SAP0 + 900, 192.62, 192.98, 192.6, 192.9, 3449], q(1796830045, 192.76)], sapMeta(1796830045))],
];
section('15분 늦는 시장: 덜 채워진 봉', () => {
  eq('SAP 5분봉 여섯 번: 끝난 봉은 자료가 그 봉의 끝을 지난 것까지만', SAP.map(([now, b]) => P.usableEnd(b, '5m', now).last), [0, 1, 1, 1, 1, 2]);
  // 거래가 뜸해 자료의 마지막 거래가 봉 안에 머무는 때: 봉이 끝나고 30분 뒤에는 끝난 것으로 친다
  const thin = mk([R1, R2], sapMeta(SAP0 + 420));
  eq('더 올 거래가 없으면 봉이 끝나고 30분 뒤', [P.usableEnd(thin, '5m', SAP0 + 600 + 1799).last, P.usableEnd(thin, '5m', SAP0 + 600 + 1800).last], [0, 1]);
  // 미국 60분봉의 마지막 봉은 15:30~16:00 뿐이다. 자료가 장 끝(16:00)까지 왔으면 30분을 더 기다리지 않는다
  const d = utc(2026, 12, 9), us = (mt) => mk([bar(d + 19.5 * H, 1, 2), bar(d + 20.5 * H, 2, 3)], meta('America/New_York', -18000, d + 14.5 * H, d + 21 * H, mt));
  eq('미국 60분봉 마지막 봉: 16:29 에는 아직, 16:30 부터 끝남', [P.usableEnd(us(d + 21 * H), '60m', d + 21.5 * H - 1).last, P.usableEnd(us(d + 21 * H), '60m', d + 21.5 * H).last], [0, 1]);
  eq('장중에 자료가 뒤처져 있으면 시각이 지나도 끝난 것이 아님', P.usableEnd(us(d + 20.9 * H), '60m', d + 21.5 * H).last, 0);
  eq('다음 날·주말 뒤에 열면 끝난 봉', P.usableEnd(us(d + 20.9 * H), '60m', d + 4 * D).last, 1);
  // 알림: 16:20 봉의 덜 채워진 값(192.62)으로 울리지 않고, 다 채워진 뒤에 그 종가로 울린다
  const a = A.newAlert({ symbol: 'SAP.DE', name: 'SAP', interval: '5m', expr: 'close < 192.65 and open > 192.9' }, SAP[1][1].t.length >= 3 ? SAP[1][1] : null, SAP[1][0]), rang = [];
  for (const [now, b] of SAP.slice(2)) for (const f of A.applyCheck(a, A.checkAlert(a, b, now), now)) rang.push([now, f.t, f.price, f.late]);
  eq('알림은 봉이 다 채워진 뒤 한 번', rang, [[1796830952, SAP0 + 600, 192.62, false]]);
});

section('장이 끝난 뒤 봉 경계에 딱 맞게 붙는 지금 값 줄', () => {
  const kr = mk([[1796795400, 181400, 181400, 181200, 181400, 156296], [1796795700, 181300, 181800, 181200, 181500, 186869], q(1796796000, 182400)], meta('Asia/Seoul', 32400, 1796774400, 1796796000, 1796797827));
  const jp = mk([[1796796900, 3373, 3374, 3371, 3372, 152700], [1796797200, 3371, 3376, 3371, 3373, 220100], q(1796797800, 3368)], meta('Asia/Tokyo', 32400, 1796774400, 1796797800, 1796797800));
  const hk = mk([[1796802600, 347.8, 348.6, 347.8, 348.6, 382036], [1796802900, 348.6, 348.8, 348, 348.8, 306100], [1796803500, 347.6, 347.6, 347.6, 347.6, 2055100]], meta('Asia/Hong_Kong', 28800, 1796779800, 1796803800, 1796803714));
  const night = 1796830000;
  eq('삼성전자 15:00:00 줄과 도요타 15:30:00 줄은 봉이 아님', [P.usableEnd(kr, '5m', night).last, P.usableEnd(jp, '5m', night).last], [1, 1]);
  eq('텐센트 16:05 종가 단일가 봉(거래량 있음)은 진짜 봉', P.usableEnd(hk, '5m', night).last, 2);
  eq('거래 없던 봉이 맞으면 다음 봉이 온 뒤에 쓰인다', P.usableEnd(mk([...[0, 1].map((i) => [kr.t[i], kr.o[i], kr.h[i], kr.l[i], kr.c[i], kr.v[i]]), q(1796796000, 182400), [1796796300, 182400, 182500, 182300, 182400, 10]]), '5m', night).last, 3);
  // 홍콩 60분봉: 11:30 다음이 13:00 이라 간격이 배수가 아니지만 거래가 있는 진짜 봉이다
  const t = utc(2026, 12, 9, 3, 30), lunch = mk([bar(t - H, 1, 2), bar(t, 2, 3), bar(t + 1.5 * H, 3, 4)]);
  check('점심 뒤의 첫 봉은 지금 값 줄이 아님', P.quoteRow(lunch, H) === false && P.quoteRow(mk([bar(t - H, 1, 2), bar(t, 2, 3), q(t + 1.6 * H, 4)]), H) === true);
  // 없는 봉에 체결이 적히지 않는다: 14:55 봉에서 참이 된 신호의 체결은 다음 날 첫 봉 시가
  const run = { ...P.newRun(head('5m', formula('close == 181500')), mk([...Array.from({ length: 4 }, (_, i) => bar(1796794200 + i * 300, 181000, 181000)), [1796795400, 181400, 181400, 181200, 181400, 156296]]), 1796795701) };
  const rows = (b) => b.t.map((_, i) => [b.t[i], b.o[i], b.h[i], b.l[i], b.c[i], b.v[i]]), lead = Array.from({ length: 4 }, (_, i) => bar(1796794200 + i * 300, 181000, 181000));
  const ev = P.evaluate(run, { ...kr, ...mk([...lead, ...rows(kr)]), gmtoffset: 32400, meta: kr.meta }, night);
  check('그날 밤: 체결 없이 다음 봉을 기다림', ev.status === 'waiting' || (ev.status === 'ok' && ev.events.length === 0), ev.status);
});

// ---------------------------------------------------------------- 일봉이 끝난 때
section('일봉은 장이 끝나면 끝난 봉', () => {
  const d = utc(2026, 12, 9, 14, 30), end = d + 6.5 * H, b = (mt) => mk([bar(d - 2 * D, 10, 11), bar(d - D, 11, 12), bar(d, 12, 13)], meta('America/New_York', -18000, d, end, mt));
  const run = P.newRun(head('1d', formula('close == 13')), mk([bar(d - 3 * D, 9, 10), bar(d - 2 * D, 10, 11), bar(d - D, 11, 12)]), d - H);   // 9일 개장 전에 시작 → 시작 봉은 8일
  const evs = [end + 1199, end + 1200].map((now) => P.evaluate(run, b(end), now));
  eq('마감 20분 뒤부터 확정 신호와 내일 시가 체결 예고', evs.map((e) => [e.done, e.pending, !!e.live]), [[false, null, true], [true, 'buy', false]]);
  // 한국: 정규장 끝을 15:00 으로 알려 주지만 16:00 부터
  const k = utc(2026, 12, 9), kr = mk([bar(k - D, 1, 2), bar(k, 2, 3), bar(k + D, 3, 4)], meta('Asia/Seoul', 32400, k + D, k + D + 6 * H, k + D + 6.5 * H));
  eq('한국 일봉은 16:00 부터', [P.usableEnd(kr, '1d', k + D + 7 * H - 1).done, P.usableEnd(kr, '1d', k + D + 7 * H).done], [false, true]);
  eq('끝난 것으로 치는 때: 미국 6.5시간 장은 시작 + 24,600초, 한국은 시작 + 27,000초(장 6.5시간으로 알려 준 경우)',
    [P.closedAt(b(end), 2, '1d') - d, P.closedAt(mk([bar(k, 1, 2)], meta('Asia/Seoul', 32400, k, k + 6.5 * H, k)), 0, '1d') - k], [24600, 27000]);
  eq('뒤에 봉이 있으면 다음 봉이 생긴 때와 견줘 이른 쪽', P.closedAt(b(end), 1, '1d') - (d - D), 24600);
  eq('분봉은 시작 + 봉 길이', P.closedAt(mk([bar(1000, 1, 2)]), 0, '5m'), 1300);
  // 주말: 금요일 봉은 금요일 밤부터 월요일까지 끝난 봉
  const fri = utc(2026, 12, 11, 14, 30), w = mk([bar(fri - D, 1, 2), bar(fri, 2, 3)], meta('America/New_York', -18000, fri, fri + 6.5 * H, fri + 6.5 * H));
  eq('금요일 봉: 금요일 밤·일요일', [P.usableEnd(w, '1d', fri + 8 * H).done, P.usableEnd(w, '1d', fri + 2 * D).done], [true, true]);
  // 유럽: 정규장 끝(16:30 세계시) 뒤의 종가 단일가 매매가 16:52~17:01 에야 자료에 들어온다. 2026-12-09 보다폰의 실제 값: 단일가 전 110.50, 종가 109.95
  const u = (dd, hh = 8, mi = 0) => utc(2026, 12, dd, hh, mi), vod = (close, mt) => mk([[u(4), 105.7, 107, 105, 106.2, 1e7], [u(7), 106.1, 109.06, 105.8, 108.45, 1e7], [u(8), 107.65, 109.15, 107.45, 109.05, 1e7], [u(9), 109.95, 110.75, 108.85, close, 1e7]], meta('Europe/London', 0, u(9), u(9, 16, 30), mt));
  const before = mk([[u(3), 108, 108.5, 105, 105.7, 1e7], [u(4), 105.7, 107, 105, 106.2, 1e7], [u(7), 106.1, 109.06, 105.8, 108.45, 1e7]], meta('Europe/London', 0, u(7), u(7, 16, 30), u(7, 16, 45)));
  const hold1 = P.newRun(head('1d', formula('close > 108.4', '0', { ...FREE, maxHoldBars: 1 })), before, u(7, 12)), al = A.newAlert({ symbol: 'T', name: 'T', interval: '1d', expr: 'close > 110' }, before, u(7, 12)), rang = [];
  for (const [b2, now] of [[vod(110.5, u(9, 16, 29)), u(9, 16, 50)], [vod(109.95, u(9, 16, 45)), u(9, 17, 1)], [vod(109.95, u(9, 16, 45)), u(9, 17, 15)]]) { P.mergeEvents(hold1, P.evaluate(hold1, b2, now), now); rang.push(...A.applyCheck(al, A.checkAlert(al, b2, now), now)); }
  eq('런던: 종가가 들어오기 전의 값(110.50)으로 적거나 울리지 않고 17:15 에 종가로 적음', [hold1.events.map((e) => [e.kind, e.price, e.late]), hold1.mismatch, rang.length], [[['buy', 107.65, true], ['sell', 109.95, false]], null, 0]);
  const wait = (zone, hours = 8) => P.endFix(mk([bar(u(9), 1, 2)], meta(zone, 0, u(9), u(9) + hours * H, u(9))));
  eq('장이 끝난 뒤 더 기다리는 몫: 유럽·일본·캐나다 25분, 한국 40분, 미국과 하루 종일 열리는 시장은 0', [wait('Europe/Berlin'), wait('Asia/Tokyo'), wait('America/Toronto'), wait('Asia/Seoul'), wait('America/New_York'), wait('Europe/London', 23.98), P.endFix({ t: [] })], [1500, 1500, 1500, 2400, 0, 0, 0]);
  // 서머타임이 끝난 달: 그 달의 첫 봉은 여름 시차로 현지 0시다(미국 11월 1일 04:00, 독일 10월 1일은 9월 30일 22:00 세계시). 지금 시차(겨울)로 읽으면 앞 달이 된다
  const us = (now) => P.usableEnd({ ...mk([bar(utc(2026, 10, 1, 4), 1, 2), bar(utc(2026, 11, 1, 4), 2, 3)]), tz: 'America/New_York', gmtoffset: -5 * H }, '1mo', now).done, de = (now) => P.usableEnd({ ...mk([bar(utc(2026, 8, 31, 22), 1, 2), bar(utc(2026, 9, 30, 22), 2, 3)]), tz: 'Europe/Berlin', gmtoffset: H }, '1mo', now).done;
  eq('미국 11월 봉: 11-02 에는 아직, 현지 12-01 0시(05:00 세계시)부터 끝남', [us(utc(2026, 11, 2, 15)), us(utc(2026, 12, 1, 5) - 1), us(utc(2026, 12, 1, 5))], [false, false, true]);
  eq('독일 10월 봉: 10-26 에는 아직, 현지 11-01 0시(10-31 23:00 세계시)부터 끝남', [de(utc(2026, 10, 26, 12)), de(utc(2026, 10, 31, 23) - 1), de(utc(2026, 10, 31, 23))], [false, false, true]);
  // 월봉의 길이는 달마다 다르다
  const dec = utc(2026, 12, 1), mo = mk([bar(utc(2026, 11, 1), 1, 2), bar(dec, 2, 3)]);
  eq('12월 봉은 12-31 까지 끝난 봉이 아님', [P.usableEnd(mo, '1mo', dec + 30 * D).done, P.usableEnd(mo, '1mo', dec + 31 * D).done], [false, true]);
});

// ---------------------------------------------------------------- 시작 시점
section('이미 열린 봉의 시가로는 사지 않는다', () => {
  // 한국 일봉. 12-10 09:18 에 시작했는데 시세가 20분 늦어 아직 12-10 봉이 없다
  const k = (d) => utc(2026, 12, d), rows = [bar(k(7), 98, 98), bar(k(8), 99, 99), bar(k(9), 100, 100), bar(k(10), 101, 105), bar(k(11), 110, 111), bar(k(14), 112, 113)], cfg = formula('1');
  const go = (now, startBars, later) => { const r = P.newRun(head('1d', cfg), mk(startBars), now); P.mergeEvents(r, P.evaluate(r, mk(later), now + 5 * D), now + 5 * D); return r.events.map((e) => [e.t, e.price]); };
  eq('09:18 에 시작: 12-11 시가 110', go(k(10) + 18 * 60, rows.slice(0, 3), rows), [[k(11), 110]]);
  eq('08:50 에 시작: 12-10 시가 101', go(k(10) - 600, rows.slice(0, 3), rows), [[k(10), 101]]);
  eq('쉬는 날(12-10 봉이 끝내 없음) 09:18 에 시작: 12-11 시가 110', go(k(10) + 18 * 60, rows.slice(0, 3), [...rows.slice(0, 3), ...rows.slice(4)]), [[k(11), 110]]);
  // 분봉도 같다: 10:20 에 시작했고 자료는 10:00 까지 왔다. 나중에 채워진 10:05~10:15 봉의 시가로 사면 안 된다
  const t = k(10) + H, m = Array.from({ length: 20 }, (_, i) => bar(t - 10 * 300 + i * 300, 50 + i, 50 + i)), r = P.newRun(head('5m', cfg), mk(m.slice(0, 10), meta('Asia/Seoul', 32400, k(10), k(10) + 6 * H, t)), t + 1200);
  const ev = P.evaluate(r, mk(m, meta('Asia/Seoul', 32400, k(10), k(10) + 6 * H, t + 3000)), t + 4200);
  eq('5분봉: 시작 봉은 10:20, 체결은 10:25 시가', [ev.startT - t, ev.events[0].t - t, ev.events[0].price], [1200, 1500, 65]);
  const old = { ...P.newRun(head('1d', cfg), mk(rows.slice(0, 3)), k(10) + 18 * 60) }; delete old.strict;
  // 장이 끝난 뒤에 시작: 시작한 봉의 신호로 다음 날 시가 체결이 이미 정해져 있다 → 미리 알리고, 다음 봉이 생기면 정말 그 시가에 적힌다
  const us = (n, cfg2, now) => { const b = mk(rows.slice(0, n), meta('America/New_York', -18000, k(9), k(9) + 6.5 * H, k(9) + 6.5 * H)), r2 = P.newRun(head('1d', cfg2), b, now), e = P.evaluate(r2, b, now); P.mergeEvents(r2, P.evaluate(r2, mk(rows), k(16)), k(16)); return [e.status, e.done, e.pending, e.live, r2.events.slice(0, 1).map((x) => [x.kind, x.t, x.price])]; };
  eq('장이 끝난 뒤 시작, 조건이 참', us(3, formula('close == 100'), k(9) + 8 * H), ['waiting', true, 'buy', null, [['buy', k(10), 101]]]);
  eq('장이 끝난 뒤 시작, 조건이 거짓', us(3, formula('close == 105'), k(9) + 8 * H), ['waiting', true, null, null, [['buy', k(11), 110]]]);
  eq('신호 봉 종가로 체결하는 설정', us(3, formula('close == 100', '0', { ...FREE, execution: 'close' }), k(9) + 8 * H), ['waiting', true, 'buy', null, [['buy', k(9), 100]]]);
  eq('장중에 시작하면 예고하지 않고 지금 값으로 본 조건만', us(3, formula('close == 100'), k(9) + 3 * H).slice(0, 4), ['waiting', false, null, [{ label: '진입', on: true }, { label: '청산', on: false }]]);
  // 공매도로 자금이 바닥난 기록: 마지막 봉에서 다시 들어갈 신호가 나와도 주문을 예고하지 않는다(엔진은 그 뒤로 체결하지 않는다)
  {
    const wild = [[100, 100], [100, 100], [100, 100], [100, 95], [95, 250], [250, 260]], bb = (n) => mk(wild.slice(0, n).map(([op, cl], i) => bar(k(1 + i), op, cl)), meta('America/New_York', -18000, k(n), k(n) + 6.5 * H, k(n) + 6.5 * H));
    const cfg2 = { mode: 'preset', strat: 'smaCross', params: { fast: 1, slow: 2 }, opts: { feeBps: 0, slipBps: 0, allowShort: true } };
    const r3 = P.newRun(head('1d', cfg2), bb(3), k(3) + 7 * H), e3 = P.evaluate(r3, bb(6), k(6) + 8 * H);
    check('바닥난 뒤에는 다음 주문을 예고하지 않음', e3.status === 'ok' && e3.result.stats.ruined === true && e3.pending === null, JSON.stringify([e3.status, e3.message, e3.pending, e3.result && e3.result.stats.ruined, e3.pos]));
  }
  const m60 = mk(m.slice(0, 10)), r5 = P.newRun(head('5m', cfg), m60, t), e5 = P.evaluate(r5, m60, t); eq('분봉에서 시작 봉이 아직 없으면 예고도 없음', [e5.status, e5.startIdx, e5.pending], ['waiting', -1, undefined]);
  const e6 = P.evaluate(r5, mk(m.slice(0, 11)), t + 100); eq('시작 봉이 자료에 들어왔지만 아직 끝나지 않음', [e6.status, e6.startIdx, e6.done, e6.pending], ['waiting', 10, false, undefined]);
  eq('예전 판이 시작한 운용은 예전 규칙 그대로(이미 적은 체결과 어긋나지 않게)', P.evaluate(old, mk(rows), k(16)).events[0].t, k(10));
});

// ---------------------------------------------------------------- 서머타임
// 뉴욕 60분봉. 시각은 세계시로 만들고, 화면용 t 는 api.js 의 dstNormalize 와 같은 식(그때 시차 − 지금 시차)으로 옮긴다
const NY = 'America/New_York', nyOff = (t) => (t >= utc(2026, 11, 1, 6) && t < utc(2027, 3, 14, 7) ? -5 * H : -4 * H);   // 손으로 적은 규칙
const nyBars = (days, now, fn) => { const raw = [], rows = []; for (const [y, m, d] of days) for (let k = 0; k < 7; k++) { const g = utc(y, m, d, 9, 30) + k * H, t = g - nyOff(g + 5 * H); if (t + H <= now) raw.push(t); }
  raw.forEach((t, i) => rows.push(bar(t, fn(i), fn(i) + 0.2))); const off = nyOff(now), last = raw[raw.length - 1], g = last + nyOff(last), s = g - (g % D) + 9.5 * H - nyOff(last);
  return { ...mk(rows), t: raw.map((t) => t + nyOff(t) - off), tRaw: raw, ...meta(NY, off, s, s + 6.5 * H, last + H) }; };
section('서머타임이 바뀌어도 같은 봉은 같은 봉', () => {
  eq('시차 계산', [utc(2026, 10, 30, 12), utc(2026, 11, 2, 12), utc(2027, 3, 15, 12)].map((t) => P.offsetAt(NY, t) / H), [-4, -5, -4]);
  for (const [name, days, mid] of [['11월', [[2026, 10, 28], [2026, 10, 29], [2026, 10, 30], [2026, 11, 2], [2026, 11, 3]], utc(2026, 10, 30, 21)], ['3월', [[2027, 3, 10], [2027, 3, 11], [2027, 3, 12], [2027, 3, 15], [2027, 3, 16]], utc(2027, 3, 12, 22)]]) {
    const wave = (i) => 100 + [0, 1, 2, 1, 0, -1, -2, -1][i % 8], cfg = formula('close > 101', 'close < 100'), at0 = nyBars(days, mid - 30 * H, wave), at1 = nyBars(days, mid, wave), end = mid + 5 * D, at2 = nyBars(days, end, wave);
    check(`${name}: 시험 자료에서 화면용 시각이 실제로 옮겨짐`, at2.t[0] !== at2.tRaw[0] && at1.t[0] === at1.tRaw[0]);
    const run = P.newRun(head('60m', cfg), at0, mid - 30 * H); P.mergeEvents(run, P.evaluate(run, at1, mid), mid);
    const before = copy(run.events), n1 = before.length; P.mergeEvents(run, P.evaluate(run, at2, end), end);
    check(`${name}: 먼저 적은 체결이 그대로고 두 번 적히지 않음`, n1 >= 2 && run.mismatch === null && JSON.stringify(run.events.slice(0, n1).map((e) => e.key)) === JSON.stringify(before.map((e) => e.key)) && run.events.length > n1, [n1, run.events.length, run.mismatch]);
    const s0 = at2.tRaw.indexOf(run.startT), whole = B.runStrategy(at2, P.strategyOf(cfg), {}, { ...FREE, startIdx: s0 });
    eq(`${name}: 끝까지 적은 거래 = 한 번에 돌린 거래`, ledger(run), whole.trades.map((t) => `${at2.tRaw[t.entryIdx]}@${t.entryPrice.toFixed(6)}>${t.open ? 'open' : `${at2.tRaw[t.exitIdx]}@${t.exitPrice.toFixed(6)}`}`).join('|'));
    const a = A.newAlert({ symbol: 'T', name: 'T', interval: '60m', expr: 'close > 101' }, at0, mid - 30 * H), f1 = A.applyCheck(a, A.checkAlert(a, at1, mid), mid), f2 = A.applyCheck(a, A.checkAlert(a, at2, end), end);
    check(`${name}: 알림도 같은 봉으로 다시 울리지 않음`, f1.length >= 1 && f2.every((x) => x.t > f1[f1.length - 1].t) && a.log.length === new Set(a.log.map((x) => x.t)).size, [f1, f2]);

    // 예전 판이 적은 기록: 시각이 화면용 t 이고 시간대가 없다. 바뀌기 전에 적은 것(at1)과 바뀐 뒤에 적은 것(at2)이 섞여 있다
    const ix = (b, e) => b.tRaw.indexOf(e), toOld = (b, e, seenAt) => { const en = e.key.startsWith('in:') ? e.t : e.entryT; return { ...e, t: b.t[ix(b, e.t)], key: `${e.key.startsWith('in:') ? 'in' : 'out'}:${b.t[ix(b, en)]}`, ...(e.key.startsWith('in:') ? {} : { entryT: b.t[ix(b, en)] }), seenAt }; };
    const oldRun = copy(run); delete oldRun.v; delete oldRun.tz; delete oldRun.ref; delete oldRun.splits; oldRun.gmtoffset = at0.gmtoffset;
    // 바뀐 뒤에 예전 판이 열렸다면 마지막 왕복 한 번을 한 시간 어긋난 열쇠로 또 적었다
    const pair = P.tradePairs({ events: before }).filter((p) => p.exit).slice(-1)[0], again = [pair.entry, pair.exit].map((e) => toOld(at2, e, end));
    oldRun.events = [...before.map((e) => toOld(at1, e, mid)), ...run.events.slice(n1).map((e) => toOld(at2, e, end)), ...again];
    check(`${name}: 예전 모양에는 두 번 적힌 것이 들어 있음`, oldRun.events.length === run.events.length + 2 && new Set(oldRun.events.map((e) => e.key)).size === oldRun.events.length);
    check(`${name}: 옮김`, P.migrateRun(oldRun, at2) === true && P.migrateRun(oldRun, at2) === false);
    eq(`${name}: 예전 기록을 옮기면 새 판이 적은 것과 같고, 두 번 적힌 것은 따로 남음`, [oldRun.startT, ledger(oldRun), oldRun.dups.length, oldRun.tz], [run.startT, ledger(run), 2, NY]);
    P.mergeEvents(oldRun, P.evaluate(oldRun, at2, end + 60), end + 60);
    check(`${name}: 옮긴 뒤 다시 계산해도 어긋남이 없고 새로 적히지 않음`, oldRun.mismatch === null && oldRun.events.length === run.events.length, oldRun.mismatch);
    // 알림의 예전 모양
    const oa = copy(a); delete oa.v; delete oa.tz; delete oa.ref; delete oa.splits; oa.checkedAt = end; oa.seenT = at2.t[ix(at2, a.seenT)];
    oa.log = a.log.map((x) => ({ ...x, t: (x.at === Math.round(mid) ? at1 : at2).t[ix(at2, x.t)] })); oa.log.unshift({ ...oa.log[oa.log.length - 1], at: Math.round(end), t: at2.t[ix(at2, f1[0].t)] }); oa.fires = oa.log.length; oa.lastFire = copy(oa.log[1]);
    A.migrateAlert(oa, at2);
    eq(`${name}: 예전 알림도 같은 봉으로 모이고 두 번 적힌 울림은 빠짐`, [oa.seenT, oa.log.map((x) => x.t).sort(), oa.fires, oa.dups.length], [a.seenT, a.log.map((x) => x.t).sort(), a.fires, 1]);
    check(`${name}: 옮긴 알림은 다시 울리지 않음`, A.applyCheck(oa, A.checkAlert(oa, at2, end + 60), end + 60).length === 0);
  }
  // 일봉은 예전 판도 세계시로 적었다(여름 13:30, 겨울 14:30). 새 판의 화면용 t 와 헷갈리지 않는다
  const raw = [utc(2026, 10, 29, 13, 30), utc(2026, 10, 30, 13, 30), utc(2026, 11, 2, 14, 30), utc(2026, 11, 3, 14, 30)], b = { ...mk(raw.map((t, i) => bar(t, 10 + i, 10 + i))), tRaw: raw, t: raw.map((t) => t + nyOff(t) + 5 * H), tz: NY, gmtoffset: -5 * H };
  const run = { id: '1', symbol: 'T', interval: '1d', cfg: formula('1'), gmtoffset: -4 * H, createdAt: raw[0] + 100, startT: raw[0], checkedAt: raw[1], events: [{ key: `in:${raw[1]}`, kind: 'buy', t: raw[1], price: 11, seenAt: raw[1] + 60 }] };
  P.migrateRun(run, b); P.mergeEvents(run, P.evaluate(run, b, raw[3] + 60), raw[3] + 60);
  check('예전 일봉 기록: 같은 진입을 다시 적지 않고 어긋남도 없음', run.events.length === 1 && run.events[0].t === raw[1] && run.mismatch === null, run);
});

// ---------------------------------------------------------------- 액면분할
section('액면분할', () => {
  const d = (k) => utc(2026, 6, 1 + k, 13, 30), px = [1000, 1010, 1020, 1030, 1040, 1100, 1210, 1190, 1180, 1170], S = { t: d(5), num: 10, den: 1 };
  const full = (n, adj, list = adj) => ({ ...mk(px.slice(0, n).map((c, i) => [d(i), c, c + 5, c - 5, c, 1000]).map((r) => [r[0], ...r.slice(1, 5).map((x) => (adj ? x / 10 : x)), adj ? r[5] * 10 : r[5]])), splits: list ? [S] : [] });
  const now = (n) => d(n - 1) + D;
  const mkA = (expr) => A.newAlert({ symbol: 'T', name: 'T', interval: '1d', expr }, full(4, false), d(3) + H);
  const run = (a, steps) => steps.flatMap(([b, t]) => A.applyCheck(a, A.checkAlert(a, b, t), t).map((f) => [f.t, f.price]));
  const steps = [[full(5, false), now(5)], [full(6, true), now(6)], [full(7, true), now(7)], [full(8, true), now(8)]];
  const lo = mkA('close < 900'), hi = mkA('close > 1200'), free = mkA('pct(close, 1) > 5'), vol = mkA('volume > 5000');
  eq('close < 900: 10:1 분할로 값이 121 이 되어도 울리지 않음', run(lo, steps), []);
  eq('close > 1200: 분할 전 값으로 1,210 이 된 날 울리고, 알리는 값은 지금 시세(121)', run(hi, steps), [[d(6), 121]]);
  eq('값의 크기와 상관없는 조건은 그대로(1,100 은 전날보다 5.8%, 1,210 은 10% 올랐지만 계속 참이라 한 번)', run(free, steps), [[d(5), 110]]);
  eq('거래량 조건도 분할 때문에 울리지 않음', run(vol, steps), []);
  check('분할 비율을 알림에 적어 둠', P.splitFactor(hi) === 10 && A.splitNote(hi).typed === 1200 && A.splitNote(hi).now === 120 && A.splitNote(free).typed === null && A.splitNote({ ...hi, splits: [] }) === null);
  eq('받은 기간에서 분할 기록이 빠져도 비율을 기억함', run(lo, [[{ ...full(10, true), splits: [] }, now(10)]]), []);
  // 분할 기록만 먼저 오고 지난 봉은 아직 옛 값인 때, 지난 봉만 먼저 고쳐지고 분할 기록이 없는 때: 판단을 미룬다
  const half = mk([...px.slice(0, 5).map((c, i) => bar(d(i), c, c)), bar(d(5), 110, 110)], { splits: [S] }), a1 = mkA('close < 900'), r1 = A.checkAlert(a1, half, now(6)), r2 = A.checkAlert(a1, full(6, true, false), now(6));
  check('덜 고쳐진 시세에서는 기다림', r1.hold === true && r1.fired.length === 0 && r2.hold === true && r2.message === P.SCALE_HOLD_TEXT && r1.message === P.SPLIT_HOLD_TEXT, [r1, r2]);
  eq('다 고쳐지면 이어서(거짓 울림 없음)', run(a1, steps.slice(1)), []);
  // 분할 날 개장 전, 이미 고쳐진 값을 보고 건 알림에는 비율을 또 곱하지 않는다
  const late = A.newAlert({ symbol: 'T', name: 'T', interval: '1d', expr: 'close > 120' }, full(5, true, false), d(5) - H);
  eq('이미 고쳐진 값으로 건 알림', run(late, steps.slice(1)), [[d(6), 121]]);

  // 모의 운용: 분할 전 1,040 에 사서 분할 뒤에 판다. 장부는 시작할 때의 값 한 가지로 적고, 어긋남도 없다
  const r = P.newRun(head('1d', formula('close > 1025', 'close > 1200')), full(3, false), d(2) + H);
  for (const [b, t] of [[full(5, false), now(5)], [full(6, true), now(6)], [full(8, true), now(8)]]) P.mergeEvents(r, P.evaluate(r, b, t), t);
  eq('장부: 1,040 에 사서 1,190 에 팖', r.events.map((e) => [e.kind, e.t, +e.price.toFixed(6)]), [['buy', d(4), 1040], ['sell', d(7), 1190]]);
  near('수익률은 분할과 상관없음', r.events[1].ret, 1190 / 1040 - 1); check('어긋남 표시 없음', r.mismatch === null, r.mismatch);
  eq('보여 주는 값: 산 때의 시세 1,040(지금 값으로 104), 판 때의 시세 119', [P.eventPrices(r, r.events[0]), P.eventPrices(r, r.events[1])].map((x) => [+x.then.toFixed(6), +x.now.toFixed(6)]), [[1040, 104], [119, 119]]);
  eq('분할을 재는 자는 확인할 때마다 마지막으로 끝난 봉과 그 앞 봉으로 바뀜(오래된 봉은 받은 기간 밖으로 밀려나므로)', [r.ref.t, r.ref.c, r.ref.p], [d(7), 1190, [d(6), 1210]]);
  const ev = P.evaluate(r, full(8, true), now(8)); eq('지금 값은 지금 시세 그대로', [ev.nowPrice, ev.factor], [119, 10]);
  // 예전 판이 분할 뒤에 적은 청산(새 값 119, 수익률을 1,040 과 바로 견줘 −88.6%)도 옮길 때 바로잡는다
  const old = { id: '1', symbol: 'T', interval: '1d', cfg: formula('1'), gmtoffset: 0, createdAt: d(2) + H, startT: d(2), events: [{ key: `in:${d(4)}`, kind: 'buy', t: d(4), price: 1040, seenAt: d(4) + 60 }, { key: `out:${d(4)}`, kind: 'sell', t: d(7), price: 119, ret: 119 / 1040 - 1, entryT: d(4), rekeyed: true, seenAt: d(7) + 60 }] };
  P.migrateRun(old, { ...full(8, true), tz: NY }); near('예전 장부의 분할 뒤 청산: 값', old.events[1].price, 1190); near('예전 장부의 분할 뒤 청산: 수익률', old.events[1].ret, 1190 / 1040 - 1);
  // 작은 비율(1.1:1): 지난 봉이나 분할 기록이 며칠 늦게 와도 거짓 울림과 거짓 체결이 없다. 값은 분할 전 기준으로 1,000 근처를 오간다
  const sp = [1000, 1004, 998, 1002, 1001, 1003, 999, 1006, 1030, 1001], S2 = { t: d(5), num: 11, den: 10 };
  // hist: 지난 봉까지 새 값으로 고쳐졌는가, list: 분할 기록이 왔는가. 분할 날(d5)부터의 봉은 늘 새 값이다
  const small = (n, hist, list) => { const x = sp.slice(0, n).map((c, i) => { const z = i >= 5 || (hist && n > 5) ? c / 1.1 : c; return bar(d(i), z, z); }); return mk(x, { splits: list ? [S2] : [] }); };
  for (const [name, at] of [['지난 봉이 늦음', (n) => small(n, n > 7, n > 5)], ['분할 기록이 늦음', (n) => small(n, true, n > 7)], ['함께 옴', (n) => small(n, true, n > 5)]]) {
    const lo2 = A.newAlert({ symbol: 'T', name: 'T', interval: '1d', expr: 'close < 950' }, at(4), d(3) + H), hi2 = A.newAlert({ symbol: 'T', name: 'T', interval: '1d', expr: 'close > 1020' }, at(4), d(3) + H);
    const r2 = P.newRun(head('1d', formula('close > 1003', 'close < 950', { ...FREE, stopLossPct: 8 })), at(3), d(2) + H); let held = 0; const rang2 = [];
    for (let n = 4; n <= 10; n++) { const b = at(n), t = now(n) - H, ev2 = P.evaluate(r2, b, t); if (ev2.hold) held++; if (ev2.status === 'ok') P.mergeEvents(r2, ev2, t); rang2.push(...[lo2, hi2].flatMap((a) => A.applyCheck(a, A.checkAlert(a, b, t), t).map((f) => [a.expr, f.t]))); }
    eq(`1.1:1 분할, ${name}: 1,030 이 된 날 한 번만 울리고, 1,006 다음 날 사서 그대로 들고 있음`, [rang2, r2.events.map((e) => [e.kind, e.t, +e.price.toFixed(6)]), r2.mismatch, held > 0], [[['close > 1020', d(8)]], [['buy', d(8), 1030]], null, name !== '함께 옴']);
  }
  const one = mkA('close < 900'); check('봉 하나만 2% 고쳐진 것은 분할로 보지 않음', !P.splitScale(one, (() => { const b = full(5, false); b.c[2] *= 0.98; return b; })()).hold && one.ref.t === d(2));
  // 이미 고쳐진 값을 보고 만든 기록(분할 날 개장 전)은 기다리지 않고, 끝내 고쳐지지 않으면 닷새 뒤에 그대로 이어 간다
  eq('작은 분할: 개장 전에 만든 기록 / 사흘째 / 엿새째', [[d(5) - H, d(5)], [d(1), d(8)], [d(1), d(11)]].map(([made, last]) => !!P.splitScale({ createdAt: made, splits: [], ref: { t: d(0), c: 10, p: null } }, mk([bar(d(0), 10, 10), bar(d(5), 9, 9), bar(last, 9, 9)], { splits: [S2] })).hold), [false, true, false]);
  eq('비율 글', [P.ratioText(10), P.ratioText(0.1), P.ratioText(1.5)], ['10:1', '1:10', '1.5:1']);
});

// ---------------------------------------------------------------- 이어 계산하기
const walk = (n, seed, step, t0) => { const r = rng(seed), rows = []; let p = 100; for (let i = 0; i < n; i++) { const o = p * Math.exp(r.normal() * 0.001), c = o * Math.exp(r.normal() * 0.006); rows.push([t0 + i * step, o, Math.max(o, c) * 1.001, Math.min(o, c) * 0.999, c, 1000]); p = c; } return rows; };
section('받을 수 있는 기간보다 오래 이어 가기', () => {
  // 5분봉 1,200개를 한 번에 420개씩만 볼 수 있다. 세 개씩 나아가며 확인한 장부가, 끊지 않고 한 번에 돌린 것과 같아야 한다
  const N = 1200, WIN = 420, S0 = 400, t0 = utc(2026, 1, 5), rows = walk(N, 5, 300, t0), whole = mk(rows);
  const cases = [['이동평균 교차', { mode: 'preset', strat: 'smaCross', params: { fast: 5, slow: 20 }, opts: { feeBps: 5, slipBps: 5 } }], ['손절·보유 만료', { ...formula('close > ref(highest(high, 10), 1)', '0', { feeBps: 5, slipBps: 5, stopLossPct: 1, maxHoldBars: 12 }) }],
    ['종가 체결', formula('close > sma(close, 8)', 'close < sma(close, 8)', { feeBps: 5, slipBps: 0, execution: 'close' })], ['당일 청산(변동성 돌파)', { mode: 'preset', strat: 'volBreakout', params: {}, opts: {} }]];
  for (const [name, cfg] of cases) {
    const run = P.newRun(head('5m', cfg), mk(rows.slice(0, S0)), rows[S0][0] + 10), t = rows[S0][0]; let moves = 0, last = null, ev = null, bad = 0;
    for (let m = S0 + 3; m <= N; m += 3) { const now = rows[m - 1][0] + 300; ev = P.evaluate(run, mk(rows.slice(Math.max(0, m - WIN), m)), now); if (ev.status === 'ok') P.mergeEvents(run, ev, now); else if (ev.status !== 'waiting') bad++; if (run.ck && run.ck.t !== last) { moves++; last = run.ck.t; } if (run.mismatch) bad++; }
    const strat = P.strategyOf(cfg), end = S0 + 3 + Math.floor((N - S0 - 3) / 3) * 3 - 1, w = B.runStrategy(whole, strat, { ...strat.defaults, ...(cfg.params || {}) }, { ...cfg.opts, startIdx: strat.custom ? S0 + 1 : S0, endIdx: end });
    eq(`${name}: 이어 계산한 장부 = 한 번에 돌린 것`, ledger(run), w.trades.map((x) => `${whole.t[x.entryIdx]}@${x.entryPrice.toFixed(6)}>${x.open ? 'open' : `${whole.t[x.exitIdx]}@${x.exitPrice.toFixed(6)}`}`).join('|'));
    check(`${name}: 자리를 여러 번 옮겼고 멈추거나 어긋난 적이 없음`, moves >= 2 && bad === 0 && w.trades.length >= 8, [moves, bad, w.trades.length]);
    near(`${name}: 시작부터의 자산도 같음`, ev.equity, w.equity[w.equity.length - 1], 1e-9); near(`${name}: 사서 보유도 같음`, ev.bench, w.bench[w.bench.length - 1], 1e-9);
    eq(`${name}: 지나간 봉 수`, ev.barsSince, end - S0);
    check(`${name}: 곡선은 시작부터 끝까지, 저장하는 점은 240개까지`, ev.curve.t[0] <= rows[S0 + 1][0] && ev.curve.t[ev.curve.t.length - 1] === whole.t[end] && run.ck.curve.length <= 240 && ev.curve.t.every((x, i, a) => !i || x > a[i - 1]), [ev.curve.t[0] - t, run.ck.curve.length]);
  }
  // 들고 있는 동안에는 옮길 수 없다 → 기한을 넘기면 멈춘다
  const hold = P.newRun(head('1m', formula('1')), mk(rows.slice(0, 30).map((r, i) => [t0 + i * 60, ...r.slice(1)])), t0 + 30 * 60 + 5), all = rows.slice(0, 1000).map((r, i) => [t0 + i * 600, ...r.slice(1)]);
  const e1 = P.evaluate(hold, mk(rows.slice(0, 400).map((r, i) => [t0 + i * 60, ...r.slice(1)])), t0 + 400 * 60); P.mergeEvents(hold, e1, t0 + 400 * 60);
  const cutBars = mk(rows.slice(500, 600).map((r, i) => [t0 + D + i * 60, ...r.slice(1)])), soon = P.evaluate(hold, cutBars, t0 + D + 6000), gone = P.evaluate(hold, cutBars, t0 + 8 * D);
  check('들고 있으면 자리를 옮기지 않음', hold.events.length === 1 && !hold.ck && all.length === 1000);
  eq('하루 만에 시작 봉이 없으면 시세가 짧게 온 것, 기한이 지났으면 멈춤', [soon.status, soon.final, gone.status, gone.final], ['truncated', false, 'truncated', true]);
  eq('기한: 1분봉 7일, 5분봉 60일, 60분봉은 알리지 않음', [P.lastsUntil(hold) - hold.startT, P.lastsUntil({ interval: '5m', startT: 0 }), P.lastsUntil({ interval: '60m', startT: 0 }), P.lastsUntil({ interval: '5m', startT: 0, ck: { t: 100 } })], [7 * D, 60 * D, null, 60 * D + 100]);
});

// ---------------------------------------------------------------- 잠·끊김·다시 열기
section('뒤늦게의 까닭', () => {
  const w = P.watcher(), allow = 235;
  eq('끊김 없이 확인한 때를 센다(235초 넘게 비면 다시)', [w(1000, allow), w(1060, allow), w(1290, allow), w(5000, allow), w(5060, allow)], [1000, 1000, 1000, 5000, 5000]);
  // 알 수 있게 된 때 2000, 지금 2900, 여유 235
  eq('닫아 둠·끊김·늦은 시세', [P.lateness(2000, 0, 235, 2900, 1900, 2880), P.lateness(2000, 0, 235, 2900, 1900, 1500), P.lateness(2000, 0, 235, 2900, 2850, 1500), P.lateness(2000, 0, 235, 2200, 1900, 2190)], ['away', 'outage', 'data', null]);
  eq('잠에서 깬 뒤 첫 확인이 실패해도 닫아 둔 것', P.lateness(2000, 0, 235, 9060, 1900, 9000), 'away');
});

// ---------------------------------------------------------------- 망가진 기록
section('망가진 기록 가려내기', () => {
  const good = P.newRun(head('1d', formula('1')), mk([bar(0, 1, 1), bar(D, 1, 1), bar(2 * D, 1, 1)]), 2 * D + 5); good.events.push({ key: `in:${3 * D}`, t: 3 * D, price: 1, kind: 'buy' });
  const r = P.sortRecords(JSON.stringify([null, good, { id: 'x' }, { ...good, events: [null] }, { ...good, events: 'no' }, 7]), P.validRun);
  check('쓸 수 있는 것 하나, 망가진 것 다섯은 원래 글 그대로', r.ok.length === 1 && r.ok[0].id === good.id && r.bad.length === 5 && r.bad[0] === 'null' && JSON.parse(r.bad[1]).id === 'x', r.bad);
  eq('글 전체를 읽을 수 없거나 목록이 아니면 통째로', [P.sortRecords('[{"id":', P.validRun), P.sortRecords('{"a":1}', P.validRun), P.sortRecords(null, P.validRun), P.sortRecords('[]', P.validRun)], [{ ok: [], bad: ['[{"id":'] }, { ok: [], bad: ['{"a":1}'] }, { ok: [], bad: [] }, { ok: [], bad: [] }]);
  const a = { id: '1', symbol: 'T', interval: '1d', expr: 'close > 1', log: [] };
  eq('알림', [A.validAlert(a), A.validAlert({ ...a, log: [null] }), A.validAlert({ ...a, expr: null }), A.validAlert(null)], [true, false, false, false]);
});

// ---------------------------------------------------------------- 값을 바꿔 보아도 걸리지 않던 자리(손으로 셈한 값)
section('손으로 셈한 값', () => {
  near('매수 수익률: 세금은 1만분의 18', P.fillRet(1, 100, 110, { feeBps: 10, taxBps: 18 }), (110 * (1 - 0.001 - 0.0018)) / (100 * 1.001) - 1, 1e-12);
  near('공매도 수익률: 판 돈에서 수수료, 되살 때 수수료', P.fillRet(-1, 100, 90, { feeBps: 10 }), 0.999 - 0.9 * 1.001, 1e-12);
  near('아직 들고 있는 매수: 나갈 때의 비용은 빼지 않음', P.fillRet(1, 100, 110, { feeBps: 10, taxBps: 18 }, true), 110 / (100 * 1.001) - 1, 1e-12);
  near('아직 들고 있는 공매도', P.fillRet(-1, 100, 90, { feeBps: 10 }, true), 0.999 - 0.9, 1e-12);
  const E = (key, kind, t, price, ret) => ({ key, kind, t, price, ret, ...(key.startsWith('out:') ? { entryT: +key.slice(4) } : {}) });
  const s = P.summarizeRun({ events: [E('in:1', 'buy', 1, 1), E('out:1', 'sell', 2, 1.1, 0.1), E('in:3', 'buy', 3, 1), E('out:3', 'sell', 4, 1.2, 0.2), E('in:5', 'buy', 5, 1), E('out:5', 'sell', 6, 0.5, -0.5), E('in:7', 'buy', 7, 1)] });
  check('요약: 끝난 3, 이긴 2, 승률 2/3, 합친 수익률 −34%, 보유 중', s.closed === 3 && s.wins === 2 && Math.abs(s.winRate - 2 / 3) < 1e-12 && Math.abs(s.realized + 0.34) < 1e-12 && s.holding && s.entries === 4, s);
  const run = { interval: '1d', cfg: { opts: {} }, events: [E('in:5', 'buy', 5, 1)] };
  P.mergeEvents(run, { delaySec: 0, events: [E('in:5', 'buy', 5, 1), { ...E('out:5', 'sell', 10, 2, 1), known: 10 }, { ...E('in:10', 'buy', 10, 2), known: 10 }] }, 11);
  eq('같은 봉에서 팔고 다시 사면 판 것이 먼저', run.events.map((e) => e.key), ['in:5', 'out:5', 'in:10']);
  // 산 날 바로 손절: 그 봉에서 산 것이 먼저, 판 것이 나중. 앞서 들고 있던 것의 청산은 그보다 먼저
  eq('산 봉에서 바로 나가면 산 것이 먼저', [E('out:10', 'sell', 10, 1), E('in:10', 'buy', 10, 2), E('out:5', 'sell', 10, 2), E('in:5', 'buy', 5, 1)].sort(P.byTime).map((e) => e.key), ['in:5', 'out:5', 'in:10', 'out:10']);
  const b = (step) => mk([10, 11, 12, 13, 14, 15].map((c, i) => bar(i * step, c, c))), kn = (iv, step) => P.evaluate({ interval: iv, cfg: formula('close == 11', 'close == 13'), startT: 0, events: [] }, b(step), 6 * step + 5);
  const e1 = kn('1d', D), e5 = kn('5m', 300);
  eq('체결을 알 수 있는 때: 일봉은 그 봉이 열릴 때, 5분봉은 그 봉이 끝날 때', [e1.events.map((e) => [e.t / D, e.known / D, e.price]), e5.events.map((e) => [e.t / 300, e.known / 300])], [[[2, 2, 12], [4, 4, 14]], [[2, 3], [4, 5]]]);
  eq('지금 값은 마지막 봉의 종가', [e1.nowPrice, e1.lastT / D], [15, 5]);
  // 종가 체결은 다음 봉을 쓸 수 있을 때, 보유 만료는 그 봉이 끝날 때
  const ec = P.evaluate({ interval: '5m', cfg: formula('close == 11', 'close == 13', { ...FREE, execution: 'close' }), startT: 0, events: [] }, b(300), 1805), eh = P.evaluate({ interval: '1d', cfg: formula('close == 11', '0', { ...FREE, maxHoldBars: 3 }), startT: 0, events: [] }, b(D), 6 * D);
  eq('종가 체결·보유 만료를 알 수 있는 때', [ec.events.map((e) => [e.t / 300, e.known / 300]), eh.events.map((e) => [e.t / D, e.known / D])], [[[1, 3], [3, 5]], [[2, 2], [5, 6]]]);
  // 끝난 마지막 봉의 청산 예고: 매도 조건 하나만 참이어도, 공매도 조건 하나만 참이어도
  const held = (exit) => P.evaluate({ interval: '1d', cfg: formula('close == 11', exit), startT: 0, events: [] }, b(D), 6 * D + 5).pending;
  eq('청산 예고', [held('close == 15'), held('close == 99')], ['sell', null]);
  // 당일 청산 전략은 끝나지 않은 봉을 쓰지 않는다
  const vb = b(D); vb.h = vb.c.map((x) => x + 3); const v = (now) => Math.max(...P.evaluate({ interval: '1d', cfg: { mode: 'preset', strat: 'volBreakout', params: { k: 0.5 }, opts: FREE }, startT: 0, events: [] }, vb, now).events.map((e) => e.t / D));
  eq('당일 청산 전략: 5일째 봉이 끝나기 전에는 4일째까지', [v(5 * D + 100), v(6 * D)], [4, 5]);
});

// ---------------------------------------------------------------- 장부와 다시 계산한 결과
section('적어 둔 청산이 다시 계산한 것과 다를 때', () => {
  // 99 로 끝난 다음 날 100 에 삼. 그다음 날 아침 106 까지 올라 익절 105 로 적음. 오후에 94 까지 내려가자 엔진은 손절 95 가 먼저였다고 본다
  const d = (i) => utc(2026, 12, 7) + i * D, cfg = formula('close == 99', '0', { ...FREE, stopLossPct: 5, takeProfitPct: 5 }), run = P.newRun(head('1d', cfg), mk([bar(d(-2), 98, 98), bar(d(-1), 98, 98), bar(d(0), 98, 98)]), d(0) + 60);
  const upTo = (low, close) => mk([bar(d(-2), 98, 98), bar(d(-1), 98, 98), bar(d(0), 98, 98), bar(d(1), 99, 99), bar(d(2), 100, 101), [d(3), 101, 106, low, close, 100]]);
  let ev = P.evaluate(run, upTo(100, 105), d(3) + H); P.mergeEvents(run, ev, d(3) + H);
  check('아침: 익절 105 로 적고 어긋남 없음', run.events.length === 2 && run.events[1].price === 105 && run.mismatch === null, run);
  near('어긋나지 않으면 장부로 셈한 자산 = 다시 계산한 자산', P.ledgerEquity(run, ev.lastPrice), ev.equity, 1e-12);
  ev = P.evaluate(run, upTo(94, 95), d(3) + 6 * H); const more = P.mergeEvents(run, ev, d(3) + 6 * H);
  check('오후: 다시 계산하면 손절이지만 적어 둔 것은 그대로, 어긋남 1건', more.length === 0 && run.events[1].price === 105 && run.mismatch && run.mismatch.count === 1 && run.mismatch.skipped === 0, run.mismatch);
  near('다시 계산한 자산은 −5%', ev.equity, 0.95, 1e-12); near('장부로 셈한 자산은 +5%', P.ledgerEquity(run, ev.lastPrice), 1.05, 1e-12);
  const base = { interval: '1d', cfg: { opts: FREE } }, E = (key, kind, t, price) => ({ key, kind, t, price }), miss = (mine, now) => { const x = { ...base, events: copy(mine) }; P.mergeEvents(x, { delaySec: 0, events: now }, 99); return x.mismatch && x.mismatch.count; };
  const I = E('in:5', 'buy', 5, 10), O = { ...E('out:5', 'sell', 8, 12), entryT: 5, reason: '익절' };
  eq('청산의 봉이 다름 / 청산이 없어짐 / 방향이 다름 / 사유의 글만 다름 / 값이 0.04% 다름 / 진입 봉이 다른 청산', [miss([I, O], [I, { ...O, t: 9 }]), miss([I, O], [I]), miss([I], [{ ...I, kind: 'short' }]), miss([I, O], [I, { ...O, reason: '신호' }]), miss([I, O], [I, { ...O, price: 12.0048 }]), miss([I, { ...O, rekeyed: true }], [I])], [1, 1, 1, null, null, null]);
});
section('장부로 셈한 자산', () => {
  // 매수와 공매도가 섞이고 비용이 있는 운용: 확인할 때마다 장부만으로 셈한 자산이 엔진의 자산과 같아야 한다
  const rows = walk(260, 11, D, utc(2025, 1, 1)), opts = { feeBps: 7, slipBps: 4, taxBps: 18, allowShort: true, stopLossPct: 2 };
  const run = P.newRun(head('1d', { mode: 'preset', strat: 'smaCross', params: { fast: 4, slow: 12 }, opts }), mk(rows.slice(0, 40)), rows[39][0] + 60); let worst = 0, kinds = new Set(), held = 0;
  for (let m = 42; m <= rows.length; m++) { const now = rows[m - 1][0] + D, ev = P.evaluate(run, mk(rows.slice(0, m)), now); if (ev.status !== 'ok') continue; P.mergeEvents(run, ev, now); worst = Math.max(worst, Math.abs(P.ledgerEquity(run, ev.lastPrice) / ev.equity - 1)); if (ev.pos) held++; for (const e of run.events) kinds.add(e.kind); }
  check('매수·공매도·손절이 섞여도 엔진과 같음', worst < 1e-12 && kinds.size === 4 && held > 50 && run.events.length > 20 && run.mismatch === null, [worst, [...kinds], held, run.events.length]);
  eq('끝난 거래의 수익률을 모르면 셈하지 않음', String(P.ledgerEquity({ cfg: {}, events: [{ key: 'out:1', t: 2, price: 1 }] }, 1)), 'NaN');
});
section('자금이 모두 없어진 공매도', () => {
  // 90 에 공매도한 뒤 210 까지 오름(넣은 돈보다 많이 잃음). 그 뒤로 들고 있는 것이 없어도 이어 계산할 자리를 거기로 옮기지 않는다(새로 1 을 들고 다시 거래하게 되므로)
  const px = (i) => (i < 6 ? 100 : i < 10 ? 90 : 210), rows = Array.from({ length: 80 }, (_, i) => bar(i * 300, px(i), px(i))), cfg = { mode: 'preset', strat: 'smaCross', params: { fast: 2, slow: 3 }, opts: { ...FREE, allowShort: true, maxHoldBars: 20 } };
  const run = { ...P.newRun(head('5m', cfg), mk(rows.slice(0, 5)), 5 * 300) };
  const ev = P.evaluate(run, mk(rows), 80 * 300); check('자금이 없어진 뒤로는 자리를 옮기지 않음', ev.status === 'ok' && ev.pos === 0 && ev.events[0].kind === 'short' && !(ev.equity > 0) && ev.ck && ev.ck.eq === 1 && ev.ck.t < ev.events[0].t, [ev.equity, ev.pos, ev.ck, ev.events]);
});

// ---------------------------------------------------------------- 주기적 확인(저장·알림까지). 가짜 화면·저장소·서버
globalThis.Node = class {};
const mem = new Map(), el = (tag) => { const e = Object.assign(new Node(), { tag, children: [], on: {}, style: { setProperty() {} }, dataset: {}, className: '', gone: false, isConnected: true, setAttribute() {}, addEventListener(k, f) { e.on[k] = f; }, remove() { e.gone = true; }, append(...k) { e.children.push(...k); }, appendChild(k) { e.children.push(k); return k; },
  removeChild(k) { e.children.splice(e.children.indexOf(k), 1); }, contains: (x) => x === e || e.children.some((k) => k.contains && k.contains(x)), querySelectorAll: () => [], closest: () => null, focus() {}, scrollIntoView() {} }); Object.defineProperty(e, 'firstChild', { get: () => e.children[0] }); return e; };
const said = [], notes = [], box = el(); box.append = (t) => { said.push(textOf(t)); notes.push(t); };
const textOf = (n) => (n == null ? '' : typeof n === 'string' ? n : n.textContent != null ? n.textContent : (n.children || []).map(textOf).join(''));
let full = false;   // 저장 공간이 찬 상태를 흉내 낸다
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { if (full && String(v).length > (mem.get(k) || '').length) throw new Error('QuotaExceededError'); mem.set(k, String(v)); }, removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i], get length() { return mem.size; } };
globalThis.document = { visibilityState: 'hidden', querySelector: () => box, createElement: el, createTextNode: (s) => Object.assign(new Node(), { textContent: String(s) }), body: el(), addEventListener() {}, removeEventListener() {} };
const heard = {}, hear = (k, f) => { (heard[k] = heard[k] || []).push(f); }; globalThis.addEventListener = hear; globalThis.setInterval = () => 1; globalThis.location = { hash: '#/chart/NVDA' };
globalThis.window = globalThis; globalThis.console = { log() {}, warn() {}, error() {} };
let clock = 0, answer = null, asked = [];
const RealDate = Date; globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock * 1000); } static now() { return clock * 1000; } };
globalThis.fetch = (url) => { asked.push(url); const body = answer(url); return body ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) }) : Promise.reject(new Error('끊김')); };

const loops = async () => {
  const t0 = utc(2026, 12, 7), rows = Array.from({ length: 30 }, (_, i) => bar(t0 + i * 300, 100 + (i % 10 < 5 ? 0 : 10), 100 + (i % 10 < 5 ? 0 : 10)));   // 5·15·25번째 봉부터 110
  const serve = (n) => ({ symbol: 'BTC-USD', interval: '5m', ...mk(rows.slice(0, n)), adj: null, dividends: [], splits: [], meta: { symbol: 'BTC-USD', currency: 'USD', exchangeTimezoneName: 'UTC', gmtoffset: 0, regularMarketTime: rows[n - 1][0] + 300 } });
  const a = A.newAlert({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 105' }, { ...mk(rows.slice(0, 4)), tz: 'UTC' }, rows[4][0]);
  const run = P.newRun({ symbol: 'BTC-USD', name: '비트', interval: '5m', cfg: formula('close > 105', 'close < 105') }, { ...mk(rows.slice(0, 4)), tz: 'UTC' }, rows[4][0]);
  // 망가진 것이 섞인 목록: null 과, 안쪽 체결이 망가진 기록. 하나는 겉모양은 멀쩡하지만 계산하다 넘어진다
  const trap = { ...copy(run), id: 'trap', cfg: { mode: 'formula', entry: 'close > 105', exit: '0', opts: null, params: null }, ref: { t: 1, c: 1 }, splits: [null] };
  mem.set('sd:paper', JSON.stringify([null, { ...run, id: 'inner', events: [null] }, trap, run, { ...run, id: 'r2' }])); mem.set('sd:alerts', JSON.stringify([null, a]));
  const L = await import('../web/js/data/paperloop.js'), M = await import('../web/js/data/alertloop.js');
  const list = (k) => JSON.parse(mem.get(`sd:${k}`)), log = () => list('alerts')[0].log;
  clock = rows[6][0] + 30; answer = () => serve(6); await M.tick(true);
  clock = rows[7][0]; answer = () => serve(7); asked = [];
  await L.tick(true); await M.tick(true);
  eq('망가진 기록이 있어도 나머지는 적힌다', list('paper').map((r) => [r.id, r.events.length]), [['trap', 0], [run.id, 1], ['r2', 1]]);
  check('망가진 기록은 원래 글 그대로 따로 남는다', list('paper:broken').length === 2 && list('paper:broken')[0].text === 'null' && JSON.parse(list('paper:broken')[1].text).id === 'inner' && list('alerts:broken').length === 1, mem.get('sd:paper:broken'));
  check('넘어진 기록은 까닭을 보이고 저장된 것은 그대로', L.getEval('trap').ev.status === 'error' && JSON.stringify(list('paper')[0]) === JSON.stringify(trap), L.getEval('trap'));
  eq('같은 종목·같은 봉은 한 번만 받는다', asked.filter((u) => u.includes('chart')).length, 2);   // 모의 운용 한 번, 알림 한 번(force 로 물었으므로)
  eq('망가진 기록 안내는 한 번씩', said.filter((s) => s.includes('따로 옮겨')).length, 2);
  eq('알림이 제때 울림', log().map((x) => [x.t, x.late]), [[rows[5][0], false]]);
  // 줄곧 열려 있는데 15분 넘게 시세가 끊겼고 그사이에 조건이 다시 참이 됐다(15번째 봉) → 하나씩 알리고 까닭은 '받지 못함'
  said.length = 0; answer = () => null;
  for (let t = rows[7][0] + 60; t < rows[20][0]; t += 60) { clock = t; await M.tick(true); await L.tick(true); }
  check('끊긴 동안: 마지막으로 성공한 확인은 그대로, 시도한 때만 바뀜', list('alerts')[0].checkedAt === rows[7][0] && list('alerts')[0].triedAt === clock && /받지 못/.test(list('alerts')[0].error), list('alerts')[0]);
  clock = rows[20][0]; answer = () => serve(20); await M.tick(true); await L.tick(true);
  eq('다시 이어지면 까닭은 시세를 받지 못함', [log()[0].t, log()[0].lateWhy], [rows[15][0], 'outage']);
  check('하나씩 알림', said.some((s) => s.startsWith('조건 알림: 비트')) && !said.some((s) => s.includes('확인하지 못한 사이')) && said.some((s) => s.startsWith('모의 매수: 비트')), said);
  // 잠들었다 깼다: 세 시간 비고, 첫 확인은 실패, 다음 확인은 성공 → 묶어서 한 번, 까닭은 닫아 둠
  said.length = 0; clock = rows[29][0] + 3 * H; answer = () => null; await M.tick(true); await L.tick(true); clock += 60; answer = () => serve(30); await M.tick(true); await L.tick(true);
  eq('깬 뒤 첫 확인이 실패해도 까닭은 닫아 둔 것', [log()[0].t, log()[0].lateWhy], [rows[25][0], 'away']);
  check('종류마다 묶어서 한 번만 알림', said.length === 2 && said[0].includes('조건 알림 1건이 있었습니다') && said[1].includes('모의 운용 기록 ') && said.every((s) => s.startsWith('확인하지 못한 사이에(')), said);
  check('모의 운용도 같은 까닭', list('paper')[1].events.slice(-1)[0].lateWhy === 'away', list('paper')[1].events.slice(-1));
  // 들고 있는 채로 두 달이 넘게 지남 → 한 번 알리고 멈추며, 더는 시세를 받지 않는다
  said.length = 0; clock = rows[0][0] + 70 * D; answer = () => ({ ...serve(30), ...mk(rows.map((r) => [r[0] + 65 * D, ...r.slice(1)])) }); mem.set('sd:paper', JSON.stringify([list('paper')[1]]));
  await L.tick(true); asked = []; await L.tick(true);
  check('기한이 지나면 한 번 알리고 멈춤', said.filter((s) => s.startsWith('모의 운용이 멈췄습니다')).length === 1 && said[0].includes('들고 있는 채로') && list('paper')[0].stopped && asked.length === 0 && list('paper')[0].events.length >= 5, said);
  // 글 전체가 깨진 목록: 원래 글을 남기고 새로 시작할 수 있다
  mem.set('sd:alerts', '[{"id":'); clock += 100; await M.tick(true);
  check('목록 전체를 읽을 수 없을 때도 원래 글이 남는다', list('alerts:broken').some((x) => x.text === '[{"id":'), mem.get('sd:alerts:broken'));

  // ---- 보지 않은 수와 알림 글. 처음부터 다시 시작한다(같은 시세, 알림 둘과 운용 하나)
  const now = (n) => rows[n][0] + 5, setUp = async () => { clock = now(4); answer = () => serve(4); mem.delete('sd:alerts'); mem.delete('sd:paper'); await M.tick(); await L.tick(); };
  await setUp(); said.length = 0; let rang = 0; const off = M.subscribe(() => { rang = M.unread(); });
  const a1 = await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 105' }), a2 = await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 106' });
  eq('새로 건 알림은 울리기 전', [M.unread(), a1.state, said.length], [0, false, 0]);
  // n 번째 봉이 막 시작한 때까지 2분마다 확인하며 간다
  const go = async (n) => { do { clock = Math.min(clock + 120, now(n)); const k = Math.floor((clock - t0) / 300); answer = () => serve(k); await L.tick(); await M.tick(); } while (clock < now(n)); };
  asked = []; const twice = await Promise.all([L.start({ symbol: 'BTC-USD', name: '비트', interval: '5m' }, { cfg: formula('close > 105', 'close < 105'), label: '' }), L.start({ symbol: 'BTC-USD', name: '비트', interval: '5m' }, { cfg: formula('close > 105', 'close < 105'), label: '' })]);
  check('시작을 두 번 눌러도 하나만 생김', twice[0] === twice[1] && list('paper').length === 1, list('paper').length);
  let why = null; try { await L.start({ symbol: 'BTC-USD', name: '비트', interval: '5m' }, { cfg: formula('close > 105', 'close < 105'), label: '' }); } catch (e) { why = e; }
  check('끝난 뒤 또 눌러도 같은 봉이면 만들지 않고 있던 것을 알려 줌', why && why.runId === twice[0].id && list('paper').length === 1, String(why));
  await go(6); clock += 60; asked = []; await L.tick(); await M.tick();
  eq('주기적 확인: 모의 운용과 조건 알림이 같은 시세를 한 번만 받음', asked.filter((u) => u.includes('chart')).length, 1);
  eq('지금 확인은 새로 받음', (asked = [], await L.tick(true), asked.length), 1);
  eq('울린 둘이 보지 않은 수로 잡히고, 듣는 쪽에도 알림', [M.unread(), rang, L.unread()], [2, 2, 0]);
  await go(7); eq('모의 체결도 보지 않은 수로 잡힘', [M.unread(), L.unread()], [2, 1]);
  check('알림 글은 종류마다 하나: 하나는 내용, 나머지는 수', said.length === 2 && said[1].startsWith('모의 매수: 비트') && /^조건 알림: 비트 \(BTC-USD\) · close > 10[56] · .*그 밖에 아직 보지 않은 것이 1건 있습니다\./.test(said[0]), said);
  M.markRead(); M.markRead(); const first = list('alerts')[0].log[0].at; eq('본 것으로 치면 0, 듣는 쪽에도 알림, 새로 적힌 표시는 남음', [M.unread(), rang, M.isNew(list('alerts')[0].log[0].at), typeof list('alertsSeen')], [0, 0, true, 'number']);
  let dup = ''; try { await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: ' close > 105 ', mode: 'closed' }); } catch (e) { dup = e.message; }
  check('똑같은 알림은 두 번 걸리지 않음', /이미 걸려 있습니다/.test(dup) && list('alerts').length === 2, dup);
  await go(12); why = null; const again = await L.start({ symbol: 'BTC-USD', name: '비트', interval: '5m' }, { cfg: formula('close > 105', 'close < 105'), label: '' });
  check('나중 봉에서 같은 규칙으로 다시 시작할 수 있음', again.id !== twice[0].id && list('paper').length === 2); L.remove(again.id);

  // ---- 다른 탭이 먼저 적은 울림: 이 탭에도 글을 띄우되 브라우저 알림은 다시 내지 않는다
  const pushed = []; globalThis.Notification = class { constructor(t, o) { pushed.push([t, o.body]); } close() {} }; Notification.permission = 'granted'; mem.set('sd:notify', 'true');
  M.startLoop(); L.startLoop(); await null; said.length = 0; const other = list('alerts'); other[0].log.unshift({ t: rows[10][0], price: 110, at: clock + 1, late: false }); other[0].fires++; mem.set('sd:alerts', JSON.stringify(other));
  for (const f of heard.storage) f({ key: 'sd:alerts' });
  check('다른 탭의 울림도 보임', said.length === 1 && said[0].startsWith('조건 알림: 비트') && M.unread() === 1 && pushed.length === 0, [said, pushed]);
  mem.set('sd:alertsSeen', String(clock + 1)); for (const f of heard.storage) f({ key: 'sd:alertsSeen' }); eq('다른 탭에서 보았으면 여기서도 0', M.unread(), 0);
  // 다음 울림까지 보고 나면 앞의 것은 새로 적힌 것이 아니다
  eq('새로 적힌 표시는 마지막으로 보기 전의 것에만', [M.isNew(first), M.isNew(clock + 1)], [false, true]); const tenth = clock + 1;
  mem.set('sd:paperSeen', String(clock + 1)); for (const f of heard.storage) f({ key: 'sd:paperSeen' }); eq('모의 운용도 다른 탭에서 보았으면 0', L.unread(), 0);
  // 화면이 보여도 다른 앱을 쓰는 중이면 브라우저 알림, 이 창을 쓰는 중이면 내지 않음
  document.visibilityState = 'visible'; document.hasFocus = () => false; await go(17); eq('창을 보고 있지 않으면 브라우저 알림', pushed.map((x) => x[0]).sort(), ['전략 모의 운용', '조건 알림', '조건 알림']);
  pushed.length = 0; document.hasFocus = () => true; await go(27); eq('창을 쓰고 있으면 브라우저 알림 없음', [pushed.length, M.unread() > 0], [0, true]); document.visibilityState = 'hidden';
  M.markRead(); eq('보고 나면 그 앞에 본 것까지는 새로 적힌 것이 아님', [M.isNew(tenth), M.isNew(list('alerts')[0].log[0].at)], [false, true]);

  // ---- 저장 공간이 참
  for (const k of ['sd:alertsSeen', 'sd:paperSeen']) { mem.set(k, '0'); for (const f of heard.storage) f({ key: k }); }
  await setUp(); await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 105' }); await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 105', mode: 'live' });
  const kept = await L.start({ symbol: 'BTC-USD', name: '비트', interval: '5m' }, { cfg: formula('close > 105', 'close < 105'), label: '' }); await null; said.length = 0; full = true;
  await go(9);
  eq('저장하지 못해도 알리되, 같은 일을 다시 알리지 않음(알림 둘은 한 글에, 모의 매수 하나)', [said.length, said.filter((s) => s.startsWith('조건 알림') && s.includes('그 밖에 아직 보지 않은 것이 1건')).length, said.filter((s) => s.startsWith('모의 매수')).length, M.unread(), said.filter((s) => s.startsWith('이 브라우저에 저장하지 못했습니다')).length], [3, 1, 1, 2, 1]);
  check('저장된 것에는 없고, 화면의 목록에는 있음, 저장하지 못했다는 표시', list('alerts').every((x) => x.fires === 0) && list('paper')[0].events.length === 0 && M.notSaved() && L.notSaved() && L.getRuns()[0].events.length === 1 && M.getAlerts().every((x) => x.fires === 1), [M.getAlerts(), L.getRuns()]);
  const errs = []; try { await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 1' }); } catch (e) { errs.push(e.message); } try { await L.start({ symbol: 'BTC-USD', name: '비트', interval: '5m' }, { cfg: formula('close > 1'), label: '' }); } catch (e) { errs.push(e.message); }
  check('저장하지 못하면 걸거나 시작하지 못했다고 하고, 목록에도 넣지 않음', errs.length === 2 && errs.every((x) => /저장하지 못했습니다/.test(x)) && M.getAlerts().length === 2 && L.getRuns().length === 1, errs);
  M.remove(M.getAlerts()[0].id); eq('자리가 없어도 지울 수 있음', [M.getAlerts().length, list('alerts').length], [1, 1]);
  full = false; await go(10); check('자리가 나면 들고 있던 기록까지 저장', !M.notSaved() && !L.notSaved() && list('alerts')[0].fires === 1 && list('paper')[0].events.length === 1 && list('paper')[0].id === kept.id && !('known' in list('paper')[0].events[0]), list('paper'));
  // 일봉: 모의 운용은 5년, 알림은 2년치면 되지만 같은 종목이면 긴 쪽으로 한 번만 받는다
  // 일봉 공유를 검산할 때에는 요청대로 실제로 일봉 모양·간격의 자료를 준다. 5분봉 응답은 다른 자료라 재사용하지 않는다.
  const dayTimes = Array.from({ length: 10 }, (_, i) => t0 - (9 - i) * D);
  answer = () => ({ ...serve(10), interval: '1d', ...mk(dayTimes.map((t, i) => bar(t, 100 + i, 100 + i))), meta: { ...serve(10).meta, regularMarketTime: t0 } });
  mem.set('sd:paper', JSON.stringify([{ ...list('paper')[0], interval: '1d' }])); mem.set('sd:alerts', JSON.stringify([{ ...list('alerts')[0], interval: '1d' }])); clock += 600; asked = []; await L.tick(); await M.tick();
  eq('기간이 달라도 같은 종목·봉이면 한 번', asked.map((u) => /range=(\w+)/.exec(u)[1]), ['5y']);
  eq('긴 쪽 고르기', [A.longerRange('2y', '5y'), A.longerRange('60d', '1mo'), A.longerRange('5d', null)], ['5y', '60d', '5d']);
  off();

  // ---- 알림 글은 닫을 때까지 남고 보통 글은 사라진다. 시간이 걸리는 타이머는 모아 두었다가 한꺼번에 흘려보낸다
  const realTimeout = globalThis.setTimeout, waits = []; globalThis.setTimeout = (f, ms) => (ms >= 100 ? (waits.push(f), waits.length) : realTimeout(f, 0)); globalThis.clearTimeout = (i) => { if (i > 0) waits[i - 1] = null; };
  const pass = () => { for (const f of waits.splice(0)) if (f) f(); }, button = (n, text) => { if (n.tag === 'button' && textOf(n) === text) return n; for (const k of n.children || []) { const b = button(k, text); if (b) return b; } return null; };
  document.visibilityState = 'visible'; document.hasFocus = () => true; location.hash = '#/guide/NVDA';
  for (const k of ['sd:alertsSeen', 'sd:paperSeen']) { mem.set(k, '0'); for (const f of heard.storage) f({ key: k }); }
  await setUp(); const b1 = await M.add({ symbol: 'BTC-USD', name: '비트', interval: '5m', expr: 'close > 105' }), run1 = { ...copy(kept), id: '801', name: '앞', events: [] }, run2 = { ...copy(kept), id: '802', name: '뒤', events: [] };
  mem.set('sd:paper', JSON.stringify([run1])); notes.length = 0; await go(6); pass(); (await import('../web/js/ui/dom.js')).toast('보통 글'); pass();
  const ring = notes.find((n) => textOf(n).startsWith('조건 알림')), plain = notes[notes.length - 1];
  eq('조건 알림 글은 시간이 지나도 남고, 보통 글은 사라짐', [M.unread(), ring.gone, plain.gone], [1, false, true]); await go(7); const fill = notes.filter((n) => textOf(n).startsWith('모의 매수')).pop(); pass(); check('모의 체결 글도 남음', fill && !fill.gone && L.unread() === 1, notes.map(textOf));

  // ---- 칸이 화면 밖이면 보기를 열어도 본 것으로 치지 않는다. 눈앞에 와서 잠시 머물러야 글을 거두고 수를 0 으로 한다
  let back = null; document.addEventListener = (k, f) => { if (k === 'visibilitychange') back = f; };
  const sights = []; globalThis.IntersectionObserver = class { constructor(f) { this.f = f; sights.push(this); } observe() {} disconnect() { this.off = true; } }; document.activeElement = null;
  const see = (i, on) => sights[i].f([{ isIntersecting: on }]), V = await import('../web/js/views/alertcard.js'), W = await import('../web/js/views/paperrun.js'), state = { symbol: 'BTC-USD', name: '비트', interval: '5m' }, marks = (n) => textOf(n).split('새로').length - 1;
  let card = V.alertCard({ state, nameOf: (s) => s }); pass();
  eq('스캐너를 열었지만 칸이 화면 밖: 글과 수가 그대로, 새로 표시는 있음', [M.unread(), ring.gone, marks(card.node) > 0], [1, false, true]);
  see(0, true); see(0, false); pass(); eq('위쪽이 채워지며 잠깐 걸쳤다 밀려난 것은 본 것이 아님', [M.unread(), ring.gone], [1, false]);
  see(0, true); document.visibilityState = 'hidden'; pass(); document.visibilityState = 'visible'; eq('눈앞에 오자마자 다른 탭으로 갔으면 본 것이 아님', [M.unread(), ring.gone], [1, false]);
  back(); pass(); eq('눈앞에 머물면 본 것: 글을 거두고 수는 0, 새로 표시는 이번에는 남음', [M.unread(), ring.gone, marks(card.node) > 0], [0, true, true]);
  card.destroy(); card = V.alertCard({ state, nameOf: (s) => s }); pass(); eq('다시 열면 이미 본 것에는 새로 표시가 없음', [marks(card.node), sights[0].off], [0, true]); card.destroy();
  // 까닭이 글로 보인다
  mem.set('sd:alerts', JSON.stringify([{ ...list('alerts')[0], expr: 'close <' }])); await M.tick(); card = V.alertCard({ state, nameOf: (s) => s });
  check('수식이 잘못된 알림: 까닭이 목록에 글로 있고, 시세를 못 받았다고 하지 않음', /확인하지 못한 까닭: 수식/.test(textOf(card.node)) && /그 뒤로 확인하지 못함/.test(textOf(card.node)) && !/못 받음/.test(textOf(card.node)), textOf(card.node).slice(0, 900)); card.destroy();

  // ---- 모의 운용 글의 '보기'는 새 기록이 있는 운용을 펼친다
  run1.id = '803'; run2.id = '804'; const at = clock + 1, ev2 = { key: `in:${rows[5][0]}`, kind: 'buy', t: rows[5][0], price: 100, seenAt: at, late: false }; L.markRead(); mem.set('sd:paper', JSON.stringify([run1, run2])); for (const f of heard.storage) f({ key: 'sd:paper' });
  mem.set('sd:paper', JSON.stringify([run1, { ...run2, events: [ev2] }])); for (const f of heard.storage) f({ key: 'sd:paper' });
  const bell = notes[notes.length - 1], n0 = sights.length; let paper = W.paperCard({ state }, () => ({})); const body = () => textOf(paper.node.children[2]);
  eq('백테스트를 그냥 열면 맨 앞 운용, 수는 그대로, 목록의 새 기록 줄에 새로 표시', [body().startsWith('앞'), L.unread(), bell.gone, marks(paper.node.children[1])], [true, 1, false, 1]);
  paper.destroy(); button(bell, '보기').on.click(); check('보기를 누르면 그 보기로 감', location.hash.startsWith('#/backtest/') && bell.gone);
  paper = W.paperCard({ state }, () => ({})); eq('보기로 오면 새 기록이 있는 운용이 펼쳐지고 본 것으로 침', [body().startsWith('뒤'), L.unread(), marks(paper.node.children[1])], [true, 0, 1]); paper.destroy();
  // 화면이 가려진 채로 '보기'로 왔으면(브라우저 알림을 눌러 탭이 앞으로 오는 중) 다시 보일 때 본 것으로 친다
  location.hash = '#/guide/NVDA'; mem.set('sd:paper', JSON.stringify([run1, { ...run2, events: [ev2, { ...ev2, key: `in:${rows[6][0]}`, t: rows[6][0], seenAt: at + 1 }] }])); for (const f of heard.storage) f({ key: 'sd:paper' });
  button(notes[notes.length - 1], '보기').on.click(); document.visibilityState = 'hidden'; paper = W.paperCard({ state }, () => ({})); const hid = L.unread(); document.visibilityState = 'visible'; L.remove('없는 것'); eq('가려진 채로 왔으면 다시 보일 때 본 것', [hid, L.unread()], [1, 0]); paper.destroy();
  check('화면을 떠나면 지켜보기도 그만둠', sights.slice(n0).length === 3 && sights.slice(n0).every((s) => s.off));
  // 다시 열었을 때의 안내: 그 보기를 열어 둔 채로 새로 열어도 나온다(칸은 화면 밖일 수 있다)
  const { inbox } = await import('../web/js/data/notify.js'); mem.set('sd:tryoutSeen', '5'); location.hash = '#/scanner/NVDA'; notes.length = 0; const ib = inbox({ key: 'tryout', view: 'scanner', noun: '조건 알림', title: '', times: () => [4, 6, 7], changed() {} }); ib.hello();
  eq('보지 않고 닫은 것을 다시 열 때 알림', notes.map((n) => textOf(n).slice(0, 24)), ['아직 보지 않은 조건 알림 2건이 있습니다.']);
  const day = (d) => L.lifeText({ interval: '15m', startT: utc(2026, 11, d), tz: 'UTC', v: 2 }); check('날짜 뒤의 조사', /\d{4}-\d\d-\d9를 넘겨서/.test(day(20)) && /-01-03을 넘겨서/.test(day(4)), [day(20), day(4)]);
  // 가짜 타이머는 되돌리지 않는다: 시계가 멈춰 있어, 시간이 될 때까지 되풀이하는 것(bringIn)이 남아 있으면 검사가 끝나지 않는다
};

await loops().catch((e) => { fail++; fails.push(`주기적 확인: 예외 ${e && e.message} ${e && e.stack}`); }).then(() => {
  out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
  for (const f of fails) out(`  실패: ${f}`);
});
if (fail) throw new Error(`실패 ${fail}건`);   // 맨 바깥에서 던져야 끝내는 값이 0 이 아니다(약속 안에서 던지거나 quit(1) 을 부르면 jsc 는 0 으로 끝낸다)
