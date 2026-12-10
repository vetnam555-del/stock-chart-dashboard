// 실제로 받은 자료의 모양 그대로 넣어, 모의 운용·조건 알림이 잘못 적지 않는지 본다.
//   1) 날짜가 바뀐 직후의 어긋난 일봉(가상자산)   2) 만들어지는 중인 분봉(5분봉 이상은 값을 달고 온다)
// 실행(stock_dashboard 폴더에서): jsc -m tests/livedata.mjs
//
// 쓰는 자료는 2026-12-08 00:00 UTC(한국 시각 09:00) 앞뒤로 야후 일봉 주소가 비트코인(BTC-USD)에 실제로 준 값이다.
//   A. 23:54 UTC(바뀌기 전)   … 12-06 끝남, 12-07 만들어지는 중
//   B. 00:03 UTC(바뀐 직후)   … 12-07 이 통째로 비어서 옴(null). 12-08 자리에 12-07 의 시가·고가·저가·거래량이 옴
//   C. 00:07 UTC             … 12-07 은 여전히 빔. 12-08 은 새 날의 값으로 바뀜
//   D. 12-07 이 채워진 뒤     … 12-06, 12-07(끝남), 12-08(만들어지는 중)
//      야후는 12-07 을 적어도 06:23 UTC 까지(6시간 넘게) 비워 보냈고, 대시보드에 걸어 둔 운용은 07:03 UTC 에 채워진 값으로 체결을 적었다.
//      채워진 12-07 은 장중에 받던 값과 시가부터 달랐다(46,394.64 → 46,408.95, 곧 12-06 종가). D 의 12-07 줄은 10:09 UTC 에 받은 최종값,
//      D 의 12-08 줄은 00:31:50 UTC 에 받은 값이다(그때는 12-07 이 비어 있었으니, 두 줄을 한 자료로 묶은 것은 만든 상황이다).
// 서버는 빈 줄을 버리고, "마지막 봉의 바로 앞 줄이 비어 있었다"는 표시(gapBeforeLast)를 붙인다. B·C 가 그 상태다.
// 기대값은 손으로 따진 것이다: 사서 보유는 시작 봉의 다음 봉 시가 × (1 + 슬리피지 0.0005) 에 한 번 산다.
import { newRun, evaluate, mergeEvents, gapHold, usableEnd, GAP_HOLD_SEC, lateness, dataDelay, fillRet, openEntry, tradePairs, summarizeRun, DELAY_CAP } from '../web/js/lib/paper.js';
import { newAlert, checkAlert, applyCheck, lastClosedIndex, closedAt } from '../web/js/lib/alerts.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

const D = 86400;
const T04 = 1796342400, T05 = T04 + D, T06 = T05 + D, T07 = T06 + D, T08 = T07 + D;   // 2026-12-04 … 12-08 00:00 UTC
// 실제로 받은 줄(시각, 시가, 고가, 저가, 종가, 거래량)
const R04 = [T04, 52760.890625, 53516.57421875, 41949.03515625, 45358.2890625, 95890660337];
const R05 = [T05, 45358.2890625, 45844.7265625, 40863.9296875, 43018.3359375, 84404762936];
const R06 = [T06, 43018.3359375, 47245.1328125, 42900.92578125, 46408.94921875, 40450212875];
const R07_LIVE = [T07, 46394.64453125, 48650.57421875, 45856.2578125, 47487.9296875, 46083612672];     // A: 23:54 UTC 의 12-07(만들어지는 중)
const R08_STALE = [T08, 46394.64453125, 48650.57421875, 45856.2578125, 47412.48828125, 46083612672];   // B: 12-08 자리에 온 12-07 의 값(종가만 지금 값)
const R08_EARLY = [T08, 47401.7265625, 47464.1171875, 47401.7265625, 47472.578125, 46310764544];       // C: 새 날의 값
const R07_FINAL = [T07, 46408.94921875, 48720.70703125, 45854.1171875, 47403.43359375, 45959781146];    // D: 채워진 12-07 (10:09 UTC 에 받은 최종값)
const R08_LATER = [T08, 47401.7265625, 47523.46875, 47156.44140625, 47093.2890625, 46305591296];        // D: 00:31:50 UTC 에 받은 12-08
// 앞쪽 봉 40개는 지표가 자리 잡게 하려고 만든 값이다(45,000 근처에서 조금씩 움직임). 검사하는 조건은 이 봉들에서 모두 거짓이다.
const lead = []; for (let i = 40; i >= 1; i--) { const c = 45000 + ((i * 37) % 11) * 20; lead.push([T04 - i * D, c, c + 150, c - 150, c, 5e10]); }
const mk = (rows, extra = {}) => { const all = [...lead, ...rows]; return { t: all.map((r) => r[0]), o: all.map((r) => r[1]), h: all.map((r) => r[2]), l: all.map((r) => r[3]), c: all.map((r) => r[4]), v: all.map((r) => r[5]), gmtoffset: 0, ...extra }; };
// 가상자산의 정규장 정보: 그날 00:00 ~ 23:59 UTC. mt: 자료에 담긴 마지막 거래 시각(야후 meta.regularMarketTime; 가상자산은 받은 때와 1~2초 차이)
const reg = (dayStart, mt) => ({ meta: { currentTradingPeriod: { regular: { start: dayStart, end: dayStart + D - 60 } }, ...(mt ? { regularMarketTime: mt } : {}) } });
const tA = T08 - 360, tB = T08 + 190, tC = T08 + 452, tD = T08 + 1910;
const A = mk([R04, R05, R06, R07_LIVE], reg(T07, tA - 2));
const B = mk([R04, R05, R06, R08_STALE], { ...reg(T08, tB - 2), gapBeforeLast: true });
const C = mk([R04, R05, R06, R08_EARLY], { ...reg(T08, tC - 2), gapBeforeLast: true });
const Dn = mk([R04, R05, R06, R07_FINAL, R08_LATER], { ...reg(T08, tD - 2), gapBeforeLast: false });
const CADENCE = 290;   // 일봉만 있을 때의 확인 간격(초)
const cfg = { mode: 'preset', strat: 'buyHold', params: {}, opts: { feeBps: 5, slipBps: 5, execution: 'nextOpen' } };
const SLIP = 1.0005;

section('기다림 판정', () => {
  check('B: 직전 봉이 빈 일봉은 기다림', gapHold(B, '1d', tB) === true);
  check('C: 새 날 값으로 바뀌어도 직전 봉이 비어 있으면 기다림', gapHold(C, '1d', tC) === true);
  check('A·D: 표시가 없으면 기다리지 않음', gapHold(A, '1d', tA) === false && gapHold(Dn, '1d', tD) === false);
  check('분봉에는 쓰지 않음(거래 없는 분이 비는 것은 보통 일)', gapHold({ ...B }, '5m', tB) === false && gapHold({ ...B }, '60m', tB) === false);
  check(`마지막 봉이 시작하고 ${GAP_HOLD_SEC / 3600}시간이 지나면 영영 빈 봉으로 보고 기다리지 않음`, gapHold(B, '1d', T08 + GAP_HOLD_SEC) === false && gapHold(B, '1d', T08 + GAP_HOLD_SEC - 1) === true);
  check('빈 자료·없는 자료', gapHold({ t: [], gapBeforeLast: true }, '1d', tB) === false && gapHold(null, '1d', tB) === false);
});

section('모의 운용: 12-06 에 시작해 12-07 시가에 이미 산 기록', () => {
  // 12-06 이 만들어지는 중일 때 시작 → 12-06 이 끝나며 신호 확정 → 12-07 시가에 삼
  const start = mk([R04, R05, [T06, 43018.3359375, 44000, 42900.92578125, 43500, 1e10]], reg(T06));
  const run = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', cfg }, start, T06 + 3600);
  check('시작 봉은 12-06', run.startT === T06);
  const evA = evaluate(run, A, tA), freshA = mergeEvents(run, evA, tA);
  check('A: 12-07 시가에 산 것 하나가 적힘', evA.status === 'ok' && freshA.length === 1 && freshA[0].key === `in:${T07}` && near(freshA[0].price, 46394.64453125 * SLIP), JSON.stringify(freshA));
  // 막지 않았다면: B 의 자료로 그대로 계산하면 같은 체결이 12-08 날짜로 한 번 더 나온다(이 검사가 막는 이유)
  const naked = evaluate(run, { ...B, gapBeforeLast: false }, tB);
  check('막지 않으면 B 에서 같은 값의 체결이 12-08 날짜로 다시 나옴(막아야 하는 까닭)', naked.status === 'ok' && naked.events.length === 1 && naked.events[0].key === `in:${T08}` && near(naked.events[0].price, 46394.64453125 * SLIP), JSON.stringify(naked.events));
  // 둘째 안전장치: 기다림 장치가 없더라도(또는 기다림 시간이 지나 풀리더라도) 합칠 때 적어 둔 기록을 기준으로 삼아 두 번 적지 않는다
  const copy = JSON.parse(JSON.stringify(run)), freshN = mergeEvents(copy, naked, tB);
  check('막지 않은 계산을 그대로 합쳐도 두 번 적지 않음(어긋남만 표시)', freshN.length === 0 && copy.events.length === 1 && copy.events[0].key === `in:${T07}` && copy.mismatch && copy.mismatch.skipped === 1 && copy.mismatch.count === 1, JSON.stringify(copy.mismatch));
  check('그 뒤 12-07 이 채워지면 어긋남 표시가 풀림', mergeEvents(copy, evaluate(copy, Dn, tD), tD).length === 0 && copy.mismatch === null && copy.events.length === 1);
  const evB = evaluate(run, B, tB), evC = evaluate(run, C, tC);
  check('B: 기다림(체결을 내놓지 않음)', evB.status === 'waiting' && evB.hold === true && !evB.events);
  check('C: 기다림', evC.status === 'waiting' && evC.hold === true && !evC.events);
  check('기다리는 동안에도 지금 값은 알려 줌', evB.lastPrice === 47412.48828125 && evC.lastT === T08);
  const before = JSON.stringify(run.events);
  const evD = evaluate(run, Dn, tD), freshD = mergeEvents(run, evD, tD);
  check('D: 새로 적히는 것이 없고 기록도 그대로', evD.status === 'ok' && freshD.length === 0 && JSON.stringify(run.events) === before && run.events.length === 1);
  check('D: 적어 둔 것과 다시 계산한 것이 어긋나지 않음', run.mismatch === null && evD.pos === 1);
});

section('모의 운용: 12-07 에 시작(바뀌기 직전) → 12-08 시가에 삼', () => {
  const run = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', cfg }, A, tA);
  check('시작 봉은 12-07', run.startT === T07 && run.events.length === 0);
  const evA = evaluate(run, A, tA);
  check('A: 아직 새 봉이 없어 기다림(직전 봉 문제는 아님)', evA.status === 'waiting' && !evA.hold);
  const evB = evaluate(run, B, tB), evC = evaluate(run, C, tC);
  check('B·C: 직전 봉을 기다림', evB.status === 'waiting' && evB.hold === true && evC.status === 'waiting' && evC.hold === true);
  run.checkedAt = tD - CADENCE;   // 기다리는 동안에도 5분마다 확인하고 있었다
  const evD = evaluate(run, Dn, tD), freshD = mergeEvents(run, evD, tD, { gap: CADENCE + 180 });
  check('D: 12-08 시가 × 1.0005 에 한 번 삼', evD.status === 'ok' && freshD.length === 1 && freshD[0].key === `in:${T08}` && freshD[0].kind === 'buy' && near(freshD[0].price, R08_LATER[1] * SLIP), JSON.stringify(freshD));
  check('D: 봉이 생긴 지 32분 뒤에 적었으므로 "뒤늦게", 까닭은 시세가 늦게 채워진 것(화면을 닫아 둔 것이 아님)', freshD[0].late === true && freshD[0].lateWhy === 'data' && freshD[0].known === T08 && evD.delaySec === 2, JSON.stringify([freshD[0].late, freshD[0].lateWhy, evD.delaySec]));
  // 같은 일을 화면을 닫아 두었다가(마지막 확인이 바뀌기 전) 본 경우
  const run2 = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', cfg }, A, tA), f2 = mergeEvents(run2, evaluate(run2, Dn, tD), tD, { gap: CADENCE + 180 });
  check('닫아 두었다가 본 것이면 까닭이 "닫아 둠"', f2.length === 1 && f2[0].late === true && f2[0].lateWhy === 'away');
  // 바로 적은 경우(12-07 이 처음부터 멀쩡히 왔다면): 00:03 에 확인해 적는다
  const run3 = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', cfg }, A, tA), okB = mk([R04, R05, R06, R07_FINAL, R08_EARLY], reg(T08, tB - 2));
  const f3 = mergeEvents(run3, evaluate(run3, okB, tB), tB, { gap: CADENCE + 180 });
  check('제때 적은 것은 "뒤늦게"가 아님', f3.length === 1 && f3[0].late === false && !('lateWhy' in f3[0]));
  const again = mergeEvents(run, evaluate(run, Dn, tD + 300), tD + 300);
  check('다시 확인해도 한 번 더 적지 않음', again.length === 0 && run.events.length === 1 && run.mismatch === null);
});

section('조건 알림: 끝난 봉 기준', () => {
  const mkAlert = (expr) => newAlert({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', expr, mode: 'closed' }, A, tA);
  const hi = mkAlert('close > 47000'), lo = mkAlert('close > 46500'), far = mkAlert('close > 99999');
  check('걸 때: 마지막으로 끝난 봉은 12-06(종가 46,408.95)이라 둘 다 거짓', hi.seenT === T06 && hi.state === false && lo.state === false);
  for (const [name, bars, now] of [['B', B, tB], ['C', C, tC]]) {
    const r = checkAlert(hi, bars, now), f = applyCheck(hi, r, now);
    check(`${name}: 기다림(울리지 않고 상태·본 봉 그대로, 가격만 새로)`, r.ok && r.hold === true && f.length === 0 && hi.state === false && hi.seenT === T06 && hi.hold === true && hi.price === bars.c[bars.c.length - 1]);
    applyCheck(lo, checkAlert(lo, bars, now), now); applyCheck(far, checkAlert(far, bars, now), now);
  }
  const want = (thr) => R07_FINAL[4] > thr;
  hi.checkedAt = tD - CADENCE;    // hi 는 기다리는 동안에도 5분마다 확인했고, lo 는 00:07 뒤로 확인하지 못했다(닫아 둠)
  const gap = { gap: CADENCE + 180 };
  const fh = applyCheck(hi, checkAlert(hi, Dn, tD, gap), tD), fl = applyCheck(lo, checkAlert(lo, Dn, tD, gap), tD), ff = applyCheck(far, checkAlert(far, Dn, tD, gap), tD);
  check('D: 12-07 종가가 47,000 을 넘었으면 12-07 봉으로 한 번, 그 종가로 울림(아니면 안 울림)', want(47000) ? (fh.length === 1 && fh[0].t === T07 && fh[0].price === R07_FINAL[4] && hi.state === true) : (fh.length === 0 && hi.state === false), JSON.stringify(fh));
  check('D: 12-07 봉은 12-08 봉이 생긴 00:00 에 끝난 것으로 치므로 32분 늦게 울린 것 → "뒤늦게"', closedAt(Dn, Dn.t.length - 2, '1d') === T08 && fh[0].late === true && fh[0].lateWhy === 'data' && fl[0].late === true && fl[0].lateWhy === 'away', JSON.stringify([fh[0], fl[0]]));
  check('D: 46,500 알림도 같은 규칙', want(46500) ? (fl.length === 1 && fl[0].t === T07 && fl[0].price === R07_FINAL[4]) : fl.length === 0, JSON.stringify(fl));
  check('D: 닿지 않은 조건은 울리지 않음', ff.length === 0 && far.state === false && far.seenT === T07);
  check('D: 기다림 표시가 풀림', hi.hold === false && lo.hold === false);
  const again = applyCheck(hi, checkAlert(hi, Dn, tD + 300), tD + 300);
  check('다시 확인해도 한 번 더 울리지 않음', again.length === 0 && hi.fires === (want(47000) ? 1 : 0));
});

section('조건 알림: 지금 값 기준', () => {
  // 하루 등락률. A 에서는 12-07 지금 값 대 12-06 종가(+2.3%)라 참. B 에서 막지 않으면 "12-08" 이 12-06 과 견줘져 엉뚱하게 참이 된다
  const up = newAlert({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', expr: 'pct(close, 1) > 2', mode: 'live' }, A, tA);
  check('걸 때 A: 12-07 이 12-06 보다 2% 넘게 올라 참', up.state === true && up.seenT === T07);
  // 12-07 장중에 거짓이 된 적이 있다고 치고(상태만 거짓으로 돌림) B 를 본다
  const a2 = { ...up, state: false };
  const naked = checkAlert(a2, { ...B, gapBeforeLast: false }, tB);
  check('막지 않으면 B 에서 울림(12-08 을 12-06 과 견준 탓)', naked.ok && naked.fired.length === 1 && naked.fired[0].t === T08);
  const held = checkAlert(a2, B, tB);
  check('B: 기다림(울리지 않음)', held.ok && held.hold === true && held.fired.length === 0 && held.state === false && held.seenT === a2.seenT);
  const after = checkAlert(a2, Dn, tD), move = (R08_LATER[4] / R07_FINAL[4] - 1) * 100;
  check('D: 12-08 을 12-07 종가와 견준 값으로 판단', after.ok && !after.hold && after.state === (move > 2) && after.fired.length === (move > 2 ? 1 : 0), `(등락 ${move.toFixed(3)}%)`);
});

// ---------------------------------------------------------------- 만들어지는 중인 분봉
// 2026-12-08 00:10~00:16 UTC 에 야후가 비트코인 분봉 주소로 실제로 준 줄들(서버가 빈 줄을 버린 뒤의 모양).
//  - 1분봉: 만들어지는 중인 봉은 비어서 온다 → 버려진다. 끝에 "지금 값만 담은 줄"(시각이 경계와 어긋남)이 붙는다
//  - 5·15·60분봉: 만들어지는 중인 봉이 그 안에서 이미 끝난 더 작은 봉들의 값으로 채워져 온다. 그 뒤에 "지금 값만 담은 줄"
const rowsToBars = (rows) => ({ t: rows.map((r) => r[0]), o: rows.map((r) => r[1]), h: rows.map((r) => r[2]), l: rows.map((r) => r[3]), c: rows.map((r) => r[4]), v: rows.map((r) => r[5] || 0), gmtoffset: 0 });
const flatRow = (t, px) => [t, px, px, px, px, 0];
const H = 3600, M5 = 300;
const F0 = [T08, 47384.671875, 47479.44921875, 47384.671875, 47453.05859375, 177745920];              // 5분봉 00:00 (끝남)
const F5 = [T08 + M5, 47455.46875, 47535.76953125, 47369.1484375, 47507.5390625, 305750016];           // 5분봉 00:05 (끝남)
const F10_PART = [T08 + 2 * M5, 47508.21875, 47522.171875, 47467.19140625, 47518.53125, 0];            // 5분봉 00:10, 00:12:04 에 본 값(만들어지는 중)
const F10_FINAL = [T08 + 2 * M5, 47508.21875, 47536.359375, 47423.8203125, 47507.5, 0];                // 5분봉 00:10, 끝난 뒤(00:32:29) 받은 값
// 00:32:29 UTC 에 받은 5분봉 전체(그대로): 끝난 봉 00:00~00:25, 만들어지는 중인 00:30 봉(값을 달고 옴), 지금 값만 담은 줄(00:32:28)
const SNAP_AT = T08 + 1949;
const SNAP = [[0, 47384.671875, 47479.44921875, 47384.671875, 47453.05859375, 177745920], [300, 47455.46875, 47535.76953125, 47369.1484375, 47507.5390625, 305750016],
  [600, 47508.21875, 47536.359375, 47423.8203125, 47507.5, 0], [900, 47496.359375, 47513.87109375, 47341.21875, 47361.8984375, 347119616],
  [1200, 47357.3984375, 47400.33984375, 47113.73828125, 47165.08984375, 114110464], [1500, 47148.71875, 47235.01171875, 47108.6796875, 47114.640625, 733220864],
  [1800, 47147.8203125, 47161.3984375, 47077.5703125, 47093.2890625, 6324224], [1948, 47127.4296875, 47127.4296875, 47127.4296875, 47127.4296875, 0]].map((r) => [T08 + r[0], ...r.slice(1)]);
const m5a = rowsToBars([F0, F5, flatRow(T08 + 648, 47478.390625)]);                 // 00:10:48 … 00:10 봉은 비어서 와 버려짐
const m5b = rowsToBars([F0, F5, F10_PART, flatRow(T08 + 723, 47517.1015625)]);      // 00:12:03 … 00:10 봉이 값을 달고 옴
const m5c = rowsToBars([F0, F5, F10_FINAL, flatRow(T08 + 902, 47496.359375)]);     // 00:15:02 … 00:10 봉이 끝남(끝난 값은 00:32 에 받은 것, 지금 값은 00:15 봉의 시가로 둠)
const m5s = { ...rowsToBars(SNAP), meta: { regularMarketTime: T08 + 1948 } };
const h60 = rowsToBars([
  [T08 - 3 * H, 47651.73828125, 47808.98828125, 47316.140625, 47666.609375, 225726464],
  [T08 - 2 * H, 47655.08984375, 47980.7109375, 47617.640625, 47673.23828125, 0],
  [T08 - H, 47671.609375, 47715.421875, 47465.94921875, 47665.5703125, 373383168],
  [T08, 47384.671875, 47535.76953125, 47369.1484375, 47507.5390625, 483495936],      // 00:00 봉: 10분밖에 안 됐는데 값이 있음
  flatRow(T08 + 648, 47478.390625)]);
const m15 = rowsToBars([[T08, 47384.671875, 47535.76953125, 47369.1484375, 47518.53125, 483495936], flatRow(T08 + 723, 47517.1015625)]);
const m1 = rowsToBars([[T08 + 480, 47462.53125, 47526.890625, 47369.1484375, 47526.890625, 0], [T08 + 540, 47521.53125, 47535.76953125, 47473.3984375, 47507.5390625, 78598144], flatRow(T08 + 643, 47498.94140625)]);

section('분봉: 만들어지는 중인 봉은 끝난 봉이 아니다', () => {
  const ue = (b, iv, now) => { const r = usableEnd(b, iv, now); return `${r.last}/${r.done}`; };
  check('1분봉 00:10:43 → 끝난 마지막 봉은 00:09', ue(m1, '1m', T08 + 643) === '1/true' && lastClosedIndex(m1, '1m', T08 + 643) === 1);
  check('5분봉 00:10:48(00:10 봉이 아직 없음) → 00:05', ue(m5a, '5m', T08 + 648) === '1/true');
  check('5분봉 00:12:03(00:10 봉이 값을 달고 옴) → 여전히 00:05', ue(m5b, '5m', T08 + 723) === '1/true' && lastClosedIndex(m5b, '5m', T08 + 723) === 1);
  check('5분봉 00:14:59 → 여전히 00:05, 00:15:00 부터 00:10', ue(m5b, '5m', T08 + 899) === '1/true' && ue(m5c, '5m', T08 + 900) === '2/true');
  check('60분봉 00:10:48(00:00 봉이 값을 달고 옴) → 끝난 마지막 봉은 23:00', ue(h60, '60m', T08 + 648) === '2/true' && lastClosedIndex(h60, '60m', T08 + 648) === 2);
  check('60분봉 00:59:59 → 여전히 23:00, 01:00:00 부터 00:00', ue(h60, '60m', T08 + H - 1) === '2/true' && ue(h60, '60m', T08 + H) === '3/true');
  check('15분봉 00:12:03(끝난 봉이 하나도 없음) → 없음', ue(m15, '15m', T08 + 723) === '-1/false' && lastClosedIndex(m15, '15m', T08 + 723) < 0);
  // 장이 닫힌 뒤: 마지막 줄이 경계에 맞는 끝난 봉이면 그 봉
  const closed = rowsToBars([F0, F5, [T08 + 2 * M5, 1, 2, 0.5, 1.5, 10]]);
  check('마지막 줄이 끝난 봉이면 그 봉', ue(closed, '5m', T08 + 3 * M5) === '2/true' && ue(closed, '5m', T08 + 3 * M5 - 1) === '1/true');
  check('00:32:29 에 받은 5분봉: 만들어지는 중인 00:30 봉과 지금 값 줄을 빼고 00:25 봉까지', ue(m5s, '5m', SNAP_AT) === '5/true' && lastClosedIndex(m5s, '5m', SNAP_AT) === 5 && m5s.t[5] === T08 + 1500);
});

section('분봉 조건 알림(끝난 봉 기준): 만들어지는 중인 봉으로는 울리지 않는다', () => {
  // 00:10:48 에 건다. 마지막으로 끝난 봉은 00:05(종가 47,507.54)
  const a = newAlert({ symbol: 'BTC-USD', name: '비트코인', interval: '5m', expr: 'close > 47510', mode: 'closed' }, m5a, T08 + 648);
  check('걸 때: 00:05 봉 기준으로 거짓', a.seenT === T08 + M5 && a.state === false);
  // 00:12:03: 만들어지는 중인 00:10 봉의 값은 47,518.53 으로 조건을 넘지만 아직 끝난 봉이 아니다
  const f1 = applyCheck(a, checkAlert(a, m5b, T08 + 723), T08 + 723);
  check('00:12:03: 울리지 않음(예전 판정이면 여기서 울렸다)', f1.length === 0 && a.state === false && a.seenT === T08 + M5);
  const f2 = applyCheck(a, checkAlert(a, m5c, T08 + 902), T08 + 902), want = F10_FINAL[4] > 47510;
  check('00:10 봉이 끝난 뒤: 끝난 종가가 47,510 을 넘었을 때만 그 종가로 울림', want ? (f2.length === 1 && f2[0].t === T08 + 2 * M5 && f2[0].price === F10_FINAL[4]) : (f2.length === 0 && a.state === false), `${JSON.stringify(f2)} 끝난 종가 ${F10_FINAL[4]}`);
});

section('분봉 모의 운용: 시작 봉과 체결 시점', () => {
  const cfgF = { mode: 'formula', entry: 'close > 47000', exit: '0', opts: { feeBps: 5, slipBps: 5, execution: 'nextOpen' } };
  // 60분봉을 00:10:48 에 시작 → 시작 봉은 지금 만들어지고 있는 00:00 봉
  const r60 = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '60m', cfg: cfgF }, h60, T08 + 648);
  check('60분봉: 시작 봉은 만들어지는 중인 00:00 봉', r60.startT === T08);
  const e60 = evaluate(r60, h60, T08 + 648);
  check('60분봉: 00:00 봉이 끝나기 전에는 기다림(체결도 체결 예정도 없음)', e60.status === 'waiting' && !e60.hold && !e60.events);
  // 5분봉을 00:10:48 에 시작 → 시작 봉은 00:10. 그 봉이 끝나야 신호가 확정된다
  const r5 = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '5m', cfg: cfgF }, m5a, T08 + 648);
  check('5분봉: 시작 봉은 00:10', r5.startT === T08 + 2 * M5);
  const eb = evaluate(r5, m5b, T08 + 723), ec = evaluate(r5, m5c, T08 + 902);
  check('5분봉 00:12:03: 기다림', eb.status === 'waiting' && !eb.events);
  check('5분봉 00:10 봉이 끝난 직후: 아직 체결 없음(다음 봉이 끝나야 그 시가로 적음)', ec.status === 'waiting' || (ec.status === 'ok' && ec.events.length === 0), JSON.stringify([ec.status, ec.events && ec.events.length, ec.pending]));
});

section('기다림 시간이 지나도 비어 있을 때: 기다림이 풀려도 두 번 적지 않음', () => {
  // 12-06 에 시작해 12-07 시가에 산 기록이 있는 운용. 06:00 UTC 가 지나 기다림이 풀리고, 자료는 여전히 B·C 모양(12-07 이 빠짐)
  const start = mk([R04, R05, [T06, 43018.3359375, 44000, 42900.92578125, 43500, 1e10]], reg(T06));
  const run = newRun({ symbol: 'BTC-USD', name: '비트코인', interval: '1d', cfg }, start, T06 + 3600);
  mergeEvents(run, evaluate(run, A, tA), tA);
  const t6 = T08 + GAP_HOLD_SEC + 60, still = { ...C, gapBeforeLast: true };
  check(`${GAP_HOLD_SEC / 3600}시간 뒤에는 기다리지 않음`, gapHold(still, '1d', t6) === false);
  const ev = evaluate(run, still, t6), fresh = mergeEvents(run, ev, t6);
  check('계산은 12-08 진입을 내놓지만 적지 않고, 어긋남으로만 표시', ev.status === 'ok' && ev.events.some((e) => e.key === `in:${T08}`) && fresh.length === 0 && run.events.length === 1 && run.mismatch && run.mismatch.skipped === 1, JSON.stringify(run.mismatch));
  // 그 뒤 12-07 이 채워지면(시가가 46,394.64 → 46,408.95 로 고쳐져 옴, 차이 0.03%) 어긋남 표시가 풀린다
  const f2 = mergeEvents(run, evaluate(run, Dn, T08 + GAP_HOLD_SEC + 3600), T08 + GAP_HOLD_SEC + 3600);
  check('채워진 뒤: 새로 적는 것 없고 어긋남 풀림(시가가 고쳐진 폭이 0.05% 안)', f2.length === 0 && run.mismatch === null && run.events[0].price === 46394.64453125 * SLIP);
});

section('적어 둔 기록이 기준: 진입 봉이 달라진 청산', () => {
  // 손으로 만든 기록: 봉 t=100 에 샀다고 적혀 있다. 다시 계산하면 t=200 에 사고 t=300 에 판 것으로 나온다(제공처가 봉을 고친 경우)
  const run = { interval: '1d', cfg: { opts: { feeBps: 5, slipBps: 5 } }, checkedAt: 290, events: [{ key: 'in:100', kind: 'buy', t: 100, price: 10, seenAt: 100 }] };
  const ev = { delaySec: 0, events: [{ key: 'in:200', kind: 'buy', t: 200, price: 11, known: 200 }, { key: 'out:200', kind: 'sell', t: 300, price: 12, ret: 12 / 11 - 1, entryT: 200, known: 300 }] };
  const f = mergeEvents(run, ev, 310);
  const r = fillRet(1, 10, 12, { feeBps: 5 });
  check('새 진입은 적지 않고, 청산은 적어 둔 진입(t=100)을 닫는 것으로 적음', f.length === 1 && f[0].key === 'out:100' && f[0].entryT === 100 && f[0].rekeyed === true && f[0].price === 12, JSON.stringify(f));
  check('수익률은 적어 둔 진입가 10 으로 다시 셈(수수료 양쪽 0.05%)', near(f[0].ret, r) && near(r, (12 * 0.9995) / (10 * 1.0005) - 1));
  check('짝 맞추기·요약도 그 기록으로', tradePairs(run).length === 1 && tradePairs(run)[0].exit === f[0] && summarizeRun(run).closed === 1 && !summarizeRun(run).holding && openEntry(run.events) === null);
  check('다시 계산에만 있는 진입 1건은 어긋남으로 셈', run.mismatch && run.mismatch.skipped === 1 && run.mismatch.count === 1);
  // 공매도 수익률: 10 에 팔고 8 에 되삼 → (1 − 0.0005) − 0.8 × 1.0005
  check('공매도 수익률 식', near(fillRet(-1, 10, 8, { feeBps: 5 }), 0.9995 - 0.8 * 1.0005));
  // 들고 있지 않은데 청산만 나오면 적지 않음
  const run2 = { interval: '1d', cfg: { opts: {} }, events: [] }, f3 = mergeEvents(run2, { delaySec: 0, events: [{ key: 'out:50', kind: 'sell', t: 60, price: 1, entryT: 50, known: 60 }] }, 70);
  check('들고 있지 않으면 청산을 적지 않음', f3.length === 0 && run2.events.length === 0 && run2.mismatch.skipped === 1);
});

section('뒤늦게 판정 함수', () => {
  check('여유 안이면 아님', lateness(1000, 0, 300, 1300, 1290) === null);
  check('여유를 넘고 그사이 확인이 없었으면 닫아 둠', lateness(1000, 0, 300, 1301, 900) === 'away');
  check('여유를 넘었지만 계속 확인하고 있었으면 시세 늦음', lateness(1000, 0, 300, 1400, 1200) === 'data');
  check('시세 지연만큼은 늦은 것으로 치지 않음', lateness(1000, 600, 300, 1900, 0) === null && lateness(1000, 600, 300, 1901, 0) === 'away');
  check('시세 지연 어림: 마지막 거래 시각 기준, 30분에서 자름', dataDelay({ t: [0], meta: { regularMarketTime: 100 } }, 160) === 60 && dataDelay({ t: [0] }, 99999) === DELAY_CAP && dataDelay({ t: [500] }, 400) === 0);
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
