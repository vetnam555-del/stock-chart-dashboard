// 조건 알림 계산(web/js/lib/alerts.js) 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/alerts.mjs
// 기대값은 모두 만든 봉에서 손으로 따져 적은 것이다(어느 봉에서 거짓→참으로 바뀌는지 미리 정해 두고 그 봉만 울리는지 본다).
import { dailyClosed, lastClosedIndex, newAlert, checkAlert, applyCheck, alertRange, ALERT_TEMPLATES, ALERT_RANGE, ALERT_INTERVALS } from '../web/js/lib/alerts.js';
import { evalFormula } from '../web/js/lib/strategies.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };
const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };

const D = 86400, T0 = 1767225600;   // 2026-01-01 00:00 UTC
// 종가 목록으로 일봉을 만든다(시각은 하루 간격). 정규장 시간은 넣지 않는다 → "시작 + 하루"로 끝남을 본다
const daily = (closes, start = T0) => ({ t: closes.map((_, i) => start + i * D), o: closes.slice(), h: closes.map((c) => c + 1), l: closes.map((c) => c - 1), c: closes.slice(), v: closes.map(() => 1000), gmtoffset: 0 });
// 분봉. 마지막 줄을 "지금 값만 담은 줄"(시각이 경계와 어긋남)로 덧붙일 수 있다
const minute = (closes, step = 60, start = T0, nowRow = null) => {
  const b = { t: closes.map((_, i) => start + i * step), o: closes.slice(), h: closes.slice(), l: closes.slice(), c: closes.slice(), v: closes.map(() => 10), gmtoffset: 0 };
  if (nowRow) { b.t.push(nowRow.t); for (const k of ['o', 'h', 'l', 'c']) b[k].push(nowRow.c); b.v.push(0); }
  return b;
};

section('일봉이 끝났는지', () => {
  const b = daily([10, 11, 12]), tLast = b.t[2];
  check('정규장 정보가 없으면 시작+하루 전에는 안 끝남', dailyClosed(b, tLast + D - 1) === false);
  check('정규장 정보가 없으면 시작+하루부터 끝남', dailyClosed(b, tLast + D) === true);
  // 정규장 09:30~16:00(= 시작 뒤 6.5시간)
  const reg = { start: tLast, end: tLast + 23400 };
  const m = { ...b, meta: { currentTradingPeriod: { regular: reg } } };
  check('장중에는 안 끝남', dailyClosed(m, tLast + 3600) === false);
  check('장이 끝난 직후(20분 안)는 아직 안 끝남', dailyClosed(m, reg.end + 1199) === false);
  check('장이 끝나고 20분 뒤부터 끝남', dailyClosed(m, reg.end + 1200) === true);
  // 마지막 봉이 지난 거래일 것이고, 오늘 장은 아직 시작 전
  const m2 = { ...b, meta: { currentTradingPeriod: { regular: { start: tLast + D, end: tLast + D + 23400 } } } };
  check('마지막 봉이 오늘 장 시작보다 앞이면 끝난 봉', dailyClosed(m2, tLast + D - 3600) === true);
  check('정규장 값이 이상하면(끝이 시작보다 앞) 시작+하루로 본다', dailyClosed({ ...b, meta: { currentTradingPeriod: { regular: { start: tLast, end: tLast - 5 } } } }, tLast + 100) === false);
  check('빈 자료는 안 끝남', dailyClosed({ t: [] }, T0) === false);
  // 한국: Yahoo 가 정규장 끝을 15:00 으로 알려 주지만 실제 마지막 체결은 15:30(시세는 20분쯤 늦음) → 16:00 부터 끝난 봉
  const ks = { ...b, meta: { exchangeTimezoneName: 'Asia/Seoul', currentTradingPeriod: { regular: { start: tLast, end: tLast + 6 * 3600 } } } };
  check('한국 일봉: 15:20(알려 준 끝 + 20분)에는 아직 안 끝남', dailyClosed(ks, tLast + 6 * 3600 + 1200) === false);
  check('한국 일봉: 15:59 에는 아직, 16:00 부터 끝남', dailyClosed(ks, tLast + 7 * 3600 - 1) === false && dailyClosed(ks, tLast + 7 * 3600) === true);
  check('일봉: 안 끝났으면 마지막으로 끝난 봉은 끝에서 둘째', lastClosedIndex(b, '1d', tLast + 100) === 1);
  check('일봉: 끝났으면 마지막 봉', lastClosedIndex(b, '1d', tLast + D) === 2);
  check('빈 자료는 -1', lastClosedIndex({ t: [] }, '1d', T0) === -1);
});

section('분봉에서 마지막으로 끝난 봉', () => {
  const b = minute([1, 2, 3, 4]);                               // 00:00, 00:01, 00:02, 00:03
  check('마지막 봉이 만들어지는 중이면 그 앞 봉', lastClosedIndex(b, '1m', b.t[3] + 30) === 2);
  check('마지막 봉이 끝났으면 그 봉', lastClosedIndex(b, '1m', b.t[3] + 60) === 3);
  // 실제 분봉 응답의 모양: 끝난 봉들(00:00~00:02) 뒤에, 만들어지는 중인 00:03 봉이 "지금 값만 담은 줄"(00:03:47) 하나로 온다
  const withNow = minute([1, 2, 3], 60, T0, { t: T0 + 3 * 60 + 47, c: 4.5 });
  check('지금 값만 담은 줄은 빼고 그 앞 봉(00:02)', lastClosedIndex(withNow, '1m', T0 + 3 * 60 + 50) === 2);
  // 한참 뒤에 봐도(그 줄의 시각+1분이 지났어도) 경계와 어긋난 줄은 끝난 봉으로 치지 않는다
  check('시각이 경계와 어긋난 마지막 줄은 시간이 지나도 끝난 봉이 아님', lastClosedIndex(withNow, '1m', T0 + 10 * 60) === 2);
});

section('새 알림', () => {
  const b = daily([90, 95, 99, 101, 98]), now = b.t[4] + 3600;        // 마지막 봉(98)은 만들어지는 중
  const a = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: ' close > 100 ' }, b, now);
  check('조건식의 앞뒤 빈칸을 뗀다', a.expr === 'close > 100');
  check('끝난 봉 기준: 만들 때 상태는 마지막으로 끝난 봉(101)의 것 = 참', a.state === true && a.mode === 'closed');
  check('끝난 봉 기준: 본 곳은 마지막으로 끝난 봉', a.seenT === b.t[3]);
  check('적어 두는 현재가는 마지막 줄(98)의 종가', a.price === 98);
  check('처음에는 울린 적 없음', a.fires === 0 && a.lastFire === null && a.log.length === 0 && a.error === null);
  const l = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 100', mode: 'live' }, b, now);
  check('지금 값 기준: 만들 때 상태는 마지막 줄(98)의 것 = 거짓', l.state === false && l.mode === 'live' && l.seenT === b.t[4]);
  check('빈 조건식은 거절', throws(() => newAlert({ symbol: 'T', name: 'x', interval: '1d', expr: '   ' }, b, now)));
  check('잘못된 조건식은 거절', throws(() => newAlert({ symbol: 'T', name: 'x', interval: '1d', expr: 'close >> 3' }, b, now)));
  check('모르는 함수는 거절', throws(() => newAlert({ symbol: 'T', name: 'x', interval: '1d', expr: 'nope(3) > 1' }, b, now)));
  check('주봉은 거절', throws(() => newAlert({ symbol: 'T', name: 'x', interval: '1wk', expr: 'close > 1' }, b, now)));
  check('봉이 두 개뿐이면 거절', throws(() => newAlert({ symbol: 'T', name: 'x', interval: '1d', expr: 'close > 1' }, daily([1, 2]), now)));
  check('모르는 기준 이름은 끝난 봉 기준으로', newAlert({ symbol: 'T', name: 'x', interval: '1d', expr: 'close > 1', mode: 'whatever' }, b, now).mode === 'closed');
});

section('끝난 봉 기준: 거짓→참으로 바뀐 봉에서만 한 번', () => {
  // 종가:            0   1   2   3    4   5    6    7
  const closes = [90, 95, 99, 98, 101, 103, 97, 104];
  const upTo = (k) => daily(closes.slice(0, k));
  // 봉 0~3 까지 있고 봉 3 이 만들어지는 중일 때 건다 → 마지막으로 끝난 봉은 2(99, 거짓)
  let b = upTo(4), now = b.t[3] + 3600;
  const a = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 100' }, b, now);
  check('걸 때 거짓', a.state === false && a.seenT === b.t[2]);
  // 봉 4(101)가 만들어지는 중: 끝난 봉은 3(98) → 아직 안 울림
  b = upTo(5); now = b.t[4] + 3600;
  let r = checkAlert(a, b, now); let f = applyCheck(a, r, now);
  check('만들어지는 중인 봉(101)으로는 울리지 않음', r.ok && f.length === 0 && a.state === false && a.seenT === b.t[3]);
  // 봉 5 가 생김 → 봉 4(101)가 끝남 → 울림
  b = upTo(6); now = b.t[5] + 120;   // 봉 4 가 끝난 것으로 치게 된 때(봉 5 가 생김)에서 2분 뒤에 확인
  { // 같은 일을 확인 없이 1시간 뒤에야 봤다면 "뒤늦게(닫아 둠)"
    const c = JSON.parse(JSON.stringify(a)), rl = checkAlert(c, b, b.t[5] + 3600);
    check('1시간 동안 확인하지 않았다가 보면 뒤늦게(닫아 둠)', rl.fired.length === 1 && rl.fired[0].late === true && rl.fired[0].lateWhy === 'away', JSON.stringify(rl.fired));
  }
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('봉 4 가 끝나자 한 번 울림', f.length === 1 && f[0].t === b.t[4] && f[0].price === 101 && f[0].late === false && a.fires === 1 && a.state === true);
  // 같은 자료로 다시 확인 → 또 울리지 않음
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('같은 봉으로 다시 울리지 않음', f.length === 0 && a.fires === 1);
  // 봉 6 이 생김 → 봉 5(103)가 끝남: 계속 참 → 안 울림
  b = upTo(7); now = b.t[6] + 3600;
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('계속 참이면 다시 울리지 않음', f.length === 0 && a.state === true);
  // 봉 7 이 생김 → 봉 6(97)이 끝남: 거짓으로
  b = upTo(8); now = b.t[7] + 3600;
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('거짓으로 돌아가면 상태만 바뀜', f.length === 0 && a.state === false);
  // 봉 7(104)이 끝남(시작+하루) → 다시 울림
  now = b.t[7] + D;
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('거짓이 됐다가 다시 참이 되면 다시 울림', f.length === 1 && f[0].t === b.t[7] && a.fires === 2 && a.lastFire.price === 104);
  check('울린 기록은 최근 것부터', a.log.length === 2 && a.log[0].t === b.t[7] && a.log[1].t === b.t[4]);
});

section('끝난 봉 기준: 닫아 둔 사이에 지나간 봉도 빠짐없이', () => {
  const closes = [90, 95, 99, 98, 101, 97, 105, 106, 96, 102, 103];
  let b = daily(closes.slice(0, 4)), now = b.t[3] + 3600;
  const a = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 100' }, b, now);
  // 한참 뒤(봉 10 이 생기고 2분 뒤)에 다시 열었다 → 끝난 봉 4(101), 6(105), 9(102)에서 바뀜
  b = daily(closes); now = b.t[10] + 120;
  const r = checkAlert(a, b, now), f = applyCheck(a, r, now);
  check('지나간 바뀜 세 번을 모두 찾음', f.length === 3 && f.map((x) => x.price).join() === '101,105,102');
  check('오래된 것은 뒤늦게, 방금 끝난 것은 아님', f[0].late === true && f[1].late === true && f[2].late === false);
  check('본 곳은 마지막으로 끝난 봉', a.seenT === b.t[9] && a.state === true && a.fires === 3);
  // 걸 때 이미 끝나 있던 봉(0~2)은 따지지 않는다: 조건을 "close > 94"로 걸면 봉 1(95)에서 바뀌었지만 지난 일
  const a2 = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 94' }, daily(closes.slice(0, 4)), daily(closes.slice(0, 4)).t[3] + 3600);
  const r2 = checkAlert(a2, b, now), f2 = applyCheck(a2, r2, now);
  // 봉 1(95)부터 끝까지 줄곧 94 위라, 건 뒤로는 거짓→참 바뀜이 없다
  check('걸기 전에 이미 지나간 바뀜은 울리지 않음', a2.state === true && f2.length === 0 && a2.fires === 0);
});

section('지금 값 기준', () => {
  let b = daily([90, 95, 99, 98]), now = b.t[3] + 3600;
  const a = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 100', mode: 'live' }, b, now);
  check('걸 때 거짓', a.state === false);
  b = daily([90, 95, 99, 101]); now += 600;                    // 같은 봉이 101 로 오름
  let r = checkAlert(a, b, now), f = applyCheck(a, r, now);
  check('만들어지는 중인 봉이 조건을 넘자 바로 울림', f.length === 1 && f[0].price === 101 && a.state === true);
  b = daily([90, 95, 99, 102]); now += 600;
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('계속 참이면 다시 울리지 않음', f.length === 0);
  b = daily([90, 95, 99, 99.5]); now += 600;
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('거짓으로 돌아감', f.length === 0 && a.state === false);
  b = daily([90, 95, 99, 99.5, 103]); now = b.t[4] + 60;      // 다음 봉에서 다시 넘음
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('다시 참이 되면 다시 울림', f.length === 1 && f[0].t === b.t[4] && a.fires === 2);
});

section('분봉(지금 값만 담은 줄 빼기)', () => {
  // 1분봉 종가: 00:00=9, 00:01=9, 00:02=11, 00:03(만들어지는 중)=8. 만들어지는 중인 봉은 "지금 값만 담은 줄" 하나로 온다
  let b = minute([9, 9], 60, T0, { t: T0 + 2 * 60 + 20, c: 9 }), now = T0 + 2 * 60 + 25;   // 00:02 봉이 만들어지는 중
  const a = newAlert({ symbol: 'T', name: '시험', interval: '1m', expr: 'close > 10' }, b, now);
  check('걸 때 거짓, 본 곳은 00:01 봉', a.state === false && a.seenT === T0 + 60);
  b = minute([9, 9], 60, T0, { t: T0 + 2 * 60 + 50, c: 11 }); now = T0 + 2 * 60 + 55;      // 00:02 봉이 11 로 올랐지만 아직 안 끝남
  let r = checkAlert(a, b, now), f = applyCheck(a, r, now);
  check('안 끝난 분봉으로는 울리지 않음', f.length === 0);
  b = minute([9, 9, 11], 60, T0, { t: T0 + 3 * 60 + 12, c: 8 }); now = T0 + 3 * 60 + 15;   // 00:02 봉이 11 로 끝남(00:03 이 만들어지는 중)
  r = checkAlert(a, b, now); f = applyCheck(a, r, now);
  check('00:02 봉이 끝나자 울림', f.length === 1 && f[0].t === T0 + 120 && f[0].price === 11 && a.state === true);
  // 지금 값 기준이면 00:02 봉이 끝나기 전(11 로 오른 순간)에 울린다
  const lv = newAlert({ symbol: 'T', name: '시험', interval: '1m', expr: 'close > 10', mode: 'live' }, minute([9, 9], 60, T0, { t: T0 + 2 * 60 + 20, c: 9 }), T0 + 2 * 60 + 25);
  const bl = minute([9, 9], 60, T0, { t: T0 + 2 * 60 + 50, c: 11 }), fl = applyCheck(lv, checkAlert(lv, bl, T0 + 2 * 60 + 55), T0 + 2 * 60 + 55);
  check('지금 값 기준은 봉이 끝나기 전에 울림', fl.length === 1 && fl[0].t === T0 + 2 * 60 + 50 && fl[0].price === 11);
});

section('결과 반영', () => {
  const b = daily([90, 95, 99, 98]), now = b.t[3] + 3600;
  const a = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 100' }, b, now);
  const before = JSON.stringify(a);
  const fr = applyCheck(a, { ok: false, error: '시세를 받지 못했습니다' }, now + 60);
  check('실패하면 오류와 시도한 때만 적고, 상태와 마지막으로 확인한 때는 그대로', fr.length === 0 && a.error === '시세를 받지 못했습니다' && a.state === false && a.fires === 0 && a.checkedAt === Math.round(now) && a.triedAt === Math.round(now + 60));
  applyCheck(a, { ok: true, state: false, seenT: a.seenT, price: 98, fired: [] }, now + 120);
  check('다음에 성공하면 오류가 지워지고 확인한 때가 바뀜', a.error === null && a.checkedAt === Math.round(now + 120));
  // 같은 때(t)는 한 번만 적는다
  const fired = [{ t: 111, price: 1, late: false }, { t: 111, price: 1, late: false }, { t: 222, price: 2, late: true }];
  const f2 = applyCheck(a, { ok: true, state: true, seenT: 222, price: 2, fired }, now + 180);
  check('같은 때는 한 번만', f2.length === 2 && a.fires === 2 && a.log.length === 2 && a.log[0].t === 222 && a.log[0].late === true);
  const f3 = applyCheck(a, { ok: true, state: true, seenT: 222, price: 2, fired: [{ t: 222, price: 2, late: false }] }, now + 240);
  check('이미 적은 때는 다시 적지 않음', f3.length === 0 && a.fires === 2);
  // 기록 개수 제한
  const many = []; for (let i = 0; i < 50; i++) many.push({ t: 1000 + i, price: i, late: false });
  applyCheck(a, { ok: true, state: true, seenT: 2000, price: 1, fired: many }, now + 300, 30);
  check('기록은 정한 개수까지만(울린 횟수는 다 셈)', a.log.length === 30 && a.fires === 52 && a.log[0].t === 1049);
  check('검사가 원본을 실제로 바꿨는지(자기 확인)', before !== JSON.stringify(a));
  // checkAlert 는 기록을 고치지 않는다
  const fresh = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'close > 100' }, b, now), snap = JSON.stringify(fresh);
  checkAlert(fresh, daily([90, 95, 99, 98, 101, 102]), b.t[3] + 3 * D);
  check('확인만으로는 기록이 바뀌지 않음', JSON.stringify(fresh) === snap);
  check('잘못된 식은 예외가 아니라 오류 값으로', checkAlert({ ...fresh, expr: 'close >' }, b, now).ok === false);
});

section('이미 본 봉의 값이 뒤에 고쳐짐', () => {
  // 종가 99 로 본 봉 3(거짓)이 나중에 고쳐져 온다. 새 봉은 하나 더 생긴다. [고쳐진 봉 3, 봉 4, 만들어지는 중인 봉 5] → 울려야 할 봉
  const go = (expr, first, later, st = null) => {
    const b0 = daily([90, 95, 96, first, 99]), a = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr }, b0, b0.t[4] + 3600); if (st !== null) a.state = st;
    const b1 = daily([90, 95, 96, ...later]), now = b1.t[b1.t.length - 1] + 3600, f = applyCheck(a, checkAlert(a, b1, now), now), again = applyCheck(a, checkAlert(a, b1, now + 60), now + 60);
    return JSON.stringify([f.map((x) => [(x.t - T0) / D, x.price]), again.length, a.state]);
  };
  check('거짓(99) → 참(101)으로 고쳐지고 계속 참: 고쳐진 봉으로 한 번', go('close > 100', 99, [101, 102, 103]) === '[[[3,101]],0,true]', go('close > 100', 99, [101, 102, 103]));
  check('새 봉이 아직 없어도 울림', go('close > 100', 99, [101, 99]) === '[[[3,101]],0,true]', go('close > 100', 99, [101, 99]));
  check('고쳐진 봉만 참이고 다음 봉은 거짓이어도 놓치지 않음', go('close > 100', 99, [101, 98, 97]) === '[[[3,101]],0,false]');
  check('교차 조건', go('cross(close, 100)', 99, [101, 102, 103]) === '[[[3,101]],0,false]', go('cross(close, 100)', 99, [101, 102, 103]));
  check('참(101)으로 봤던 봉이 거짓(99)으로 고쳐지고 다음 봉이 참: 다음 봉으로 울림(예전과 같음)', go('close > 100', 101, [99, 102, 103]) === '[[[4,102]],0,true]');
  check('참으로 본 봉이 그대로 참이면 울리지 않음', go('close > 100', 101, [102, 103, 104]) === '[[],0,true]');
  // 봉은 그대로인데 받은 기간이 길어져 쌓아 온 값이 달라진 것은 울리지 않는다. 오르면 더하고 내리면 빼서 손으로 센 obv: 짧게 받으면 −1000, 길게 받으면 +3000 − 1000
  const long = daily([101, 102, 103, 104, 103]), s3 = daily([104, 104, 103], long.t[2]);
  const o = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'obv() > 0' }, s3, long.t[4] + D), later = checkAlert(o, long, long.t[4] + D + 300);
  check('받은 기간만 길어져 참이 된 것은 울리지 않음', o.state === false && o.seenT === long.t[4] && evalFormula('obv() > 0', long)[4] === true && later.ok && later.fired.length === 0 && later.state === true, JSON.stringify(later));
  const up = daily([104, 104, 105], long.t[2]); check('같은 조건이라도 그 봉의 종가가 고쳐져 참이 되면 울림', checkAlert(o, up, long.t[4] + D + 300).fired.length === 1);
  const vol = newAlert({ symbol: 'T', name: '시험', interval: '1d', expr: 'volume > 1500' }, s3, long.t[4] + D), more = { ...s3, v: [1000, 1000, 2000] };
  check('거래량만 고쳐져 참이 되어도 울림', checkAlert(vol, more, long.t[4] + D + 300).fired.length === 1);
  const noRef = { ...JSON.parse(JSON.stringify(o)), ref: null }; check('그때 값을 모르는 예전 기록은 고쳐진 것으로 보고 울림', checkAlert(noRef, up, long.t[4] + D + 300).fired.length === 1);
  check('거짓으로 본 봉이 여전히 거짓이면 울리지 않음', go('close > 100', 99, [99.5, 98, 97]) === '[[],0,false]');
});

section('받을 수 있는 기간보다 오래 닫아 두었을 때', () => {
  // 하루 종일 열리는 시장(정규장 정보 없음)의 1분봉. 10:00 까지 보고 닫았다가 여드레 뒤에 열었다
  const b0 = minute(Array(10).fill(9), 60, T0), a = newAlert({ symbol: 'T', name: '시험', interval: '1m', expr: 'close > 10' }, b0, T0 + 600), S1 = T0 + 8 * D;
  const g = (start, closes, x = a) => checkAlert(x, minute(closes, 60, start), start + closes.length * 60);
  const r1 = g(S1, [12, 12, 12]), r2 = g(S1, [9, 12, 12]), r3 = g(T0 + 300, Array(10).fill(9));
  check('빠진 기간을 알리고, 그사이에 참이 된 것은 확실하다고 적음', r1.gap && r1.gap.from === T0 + 540 && r1.gap.to === S1 && r1.gap.crossed === true && r1.fired.length === 0, JSON.stringify(r1.gap));
  check('받은 첫 봉이 거짓이면 그사이의 일은 알 수 없음, 받은 뒤의 일은 그대로 울림', r2.gap && r2.gap.crossed === false && r2.fired.length === 1 && r2.fired[0].t === S1 + 60);
  check('이어지면 빠진 기간이 없음', !r3.gap && !g(T0 + 600, Array(5).fill(9)).gap);
  const c = JSON.parse(JSON.stringify(a)), f = applyCheck(c, r1, S1 + 180);
  check('빠진 기간은 울린 기록과 따로 둠', f.length === 0 && c.fires === 0 && c.log.length === 0 && c.gap.from === T0 + 540 && c.gap.at === S1 + 180 && c.state === true);
  // 미국 주식 1분봉(정규장 14:30~21:00 UTC). 2026-01-08 은 목요일
  const us = (t0, n, start) => ({ ...minute(Array(n).fill(9), 60, t0), tz: 'UTC', meta: { exchangeTimezoneName: 'UTC', currentTradingPeriod: { regular: { start, end: start + 23400 } } } });
  const thu = T0 + 7 * D + 52200, day = (seen, first, n = 5) => { const x = newAlert({ symbol: 'T', name: 'T', interval: '1m', expr: 'close > 10' }, us(seen - 240, 5, thu), seen + 60); return !!checkAlert(x, us(first, n, first), first + n * 60).gap; };
  const lastMin = thu + 23400 - 60;
  check('장 끝까지 보고 다음 날 첫 봉부터 받았으면 빠진 것이 아님', day(lastMin, thu + D) === false);
  check('금요일 장 끝까지 보고 월요일 첫 봉부터여도 아님(주말)', day(lastMin + D, thu + 4 * D) === false);
  check('장중에 닫았으면 그날의 나머지가 빠짐', day(thu + 7200, thu + D) === true);
  check('거래일 하루가 통째로 빠짐(화요일까지 보고 목요일부터)', day(lastMin + 5 * D, thu + 7 * D) === true);
  check('받은 첫날의 앞부분이 빠짐', day(lastMin, thu + D + 3600) === true);
  check('받을 기간: 평소에는 짧게, 오래 닫아 두었으면 길게', alertRange('1m', T0, T0 + 3 * D) === '5d' && alertRange('1m', T0, T0 + 5 * D) === '7d' && alertRange('5m', T0, T0 + 30 * D) === '60d' && alertRange('60m', T0, T0 + 200 * D) === '2y' && alertRange('15m', T0, T0 + 30 * D) === '60d' && alertRange('1m', 0, T0) === '5d');
});

section('틀과 설정', () => {
  const closes = []; for (let i = 0; i < 260; i++) closes.push(100 + 10 * Math.sin(i / 9) + i * 0.05);
  const b = daily(closes);
  let bad = 0;
  for (const t of ALERT_TEMPLATES) { try { const arr = evalFormula(t.make(t.ask ? 105 : undefined), b); if (!Array.isArray(arr) || arr.length !== closes.length) bad++; } catch (e) { bad++; } }
  check('틀 12가지가 모두 풀리는 조건식을 만든다', ALERT_TEMPLATES.length === 12 && bad === 0, `(${bad}개 실패)`);
  check('틀 이름이 겹치지 않는다', new Set(ALERT_TEMPLATES.map((t) => t.id)).size === ALERT_TEMPLATES.length);
  check('알림을 걸 수 있는 봉마다 받아 올 기간이 정해져 있다', ALERT_INTERVALS.every((iv) => typeof ALERT_RANGE[iv] === 'string'));
  // "20일선 위로 올라섬" 틀: 직접 만든 자료에서 올라선 봉 하나만 참
  const flat = []; for (let i = 0; i < 30; i++) flat.push(100); flat.push(99, 99, 103, 104);
  const arr = evalFormula(ALERT_TEMPLATES.find((t) => t.id === 'ma20up').make(), daily(flat));
  check('20일선 위로 올라선 봉(103)에서만 참', arr[32] === true && arr[31] === false && arr[33] === false);
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
