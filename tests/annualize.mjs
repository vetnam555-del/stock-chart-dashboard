// 연간 봉 수와 연환산(lib/stats.js 의 barsPerYear·periodsPerYear·summarize) 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/annualize.mjs
// 기대값은 손으로 셈한 것이다: 미국 주식 1분봉 = 하루 390봉 × 252일 = 98,280, 가상자산 1분봉 = 1,440 × 365 = 525,600,
// 변동성·샤프는 수익률 표를 따로(파이썬으로) 계산해 소수 그대로 적었다. 구현 결과를 베낀 값이 아니다.
import * as S from '../web/js/lib/stats.js';
import * as B from '../web/js/lib/backtest.js';
import * as ST from '../web/js/lib/strategies.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

const MON = 1767571200;            // 2026-01-05(월) 00:00 UTC
const H = 3600, M = 60, D = 86400;
// 평일만 n일(월요일부터)
const weekdays = (n, at = 0) => { const t = []; let d = 0; while (t.length < n) { const wd = new Date((MON + d * D) * 1000).getUTCDay(); if (wd !== 0 && wd !== 6) t.push(MON + d * D + at); d++; } return t; };
// 평일 days 일, 날마다 start(초)부터 step 간격으로 per 개
const sessions = (days, start, per, step) => { const t = []; for (const d0 of weekdays(days)) for (let k = 0; k < per; k++) t.push(d0 + start + k * step); return t; };
const ppy = (t) => S.periodsPerYear(t);
const info = (t) => S.barsPerYear(t);

// ---------------------------------------------------------------- 연간 봉 수
check('미국 주식 1분봉(5일, 하루 390봉) = 98,280', ppy(sessions(5, 14.5 * H, 390, M)) === 98280, ppy(sessions(5, 14.5 * H, 390, M)));
check('미국 주식 5분봉(3일, 하루 78봉) = 19,656', ppy(sessions(3, 14.5 * H, 78, 5 * M)) === 19656, ppy(sessions(3, 14.5 * H, 78, 5 * M)));
check('미국 주식 60분봉(하루 7봉: 9:30~15:30) = 1,764', ppy(sessions(20, 14.5 * H, 7, H)) === 1764, ppy(sessions(20, 14.5 * H, 7, H)));
check('한국 주식 1분봉(09:00~15:20, 하루 381봉) = 96,012', ppy(sessions(3, 0, 381, M)) === 96012, ppy(sessions(3, 0, 381, M)));
// 도쿄: 오전 09:00~11:30(151봉), 점심 1시간 쉼, 오후 12:30~15:30(181봉) → 하루 332봉(쉬는 시간은 세지 않음)
{ const t = []; for (const d0 of weekdays(3)) { for (let k = 0; k <= 150; k++) t.push(d0 + k * M); for (let k = 0; k <= 180; k++) t.push(d0 + 3.5 * H + k * M); }
  check('점심 휴장이 있는 분봉(하루 332봉) = 83,664', ppy(t) === 332 * 252, ppy(t)); }
// 거래가 드물어 빠진 봉이 있으면 실제 봉 수로 센다(하루 390칸 중 300봉만 있음)
{ const t = []; for (const d0 of weekdays(4)) for (let k = 0; k < 390; k++) if (k % 13 < 10) t.push(d0 + 14.5 * H + k * M);
  check('빠진 봉이 있는 분봉은 실제 봉 수(300 × 252)', ppy(t) === 300 * 252, ppy(t)); }
{ const t = []; for (let k = 0; k < 3 * 1440; k++) t.push(MON + k * M);
  check('가상자산 1분봉(사흘 내내) = 525,600', ppy(t) === 525600, ppy(t));
  const holed = t.filter((x) => x < MON + 30 * H || x >= MON + 33 * H);   // 중간에 3시간 빠짐
  check('가상자산 1분봉에 3시간 구멍이 있어도 525,600', ppy(holed) === 525600, ppy(holed)); }
{ const t = []; for (let k = 0; k < 2 * 24 * 12; k++) t.push(MON + k * 5 * M);
  check('가상자산 5분봉 = 288 × 365 = 105,120', ppy(t) === 105120, ppy(t)); }
check('주식 일봉(평일 30봉) = 252', ppy(weekdays(30, 14.5 * H)) === 252);
check('짧은 주식 일봉(월~금 5봉) = 252', ppy(weekdays(5, 14.5 * H)) === 252, ppy(weekdays(5, 14.5 * H)));
check('가상자산 일봉(30일 내내) = 365', ppy(Array.from({ length: 30 }, (_, k) => MON + k * D)) === 365);
check('가상자산 일봉(월~일 7봉) = 365', ppy(Array.from({ length: 7 }, (_, k) => MON + k * D)) === 365);
check('짧은 가상자산 일봉(금·토·일·월 4봉) = 365', ppy(Array.from({ length: 4 }, (_, k) => MON + (4 + k) * D)) === 365);
check('주식 일봉에 공휴일이 끼어도 252', ppy(weekdays(60).filter((_, i) => i !== 10 && i !== 31)) === 252);
check('주봉 = 52', ppy(Array.from({ length: 60 }, (_, k) => MON + k * 7 * D)) === 52);
check('월봉 = 12', ppy([2020, 2021, 2022].flatMap((y) => Array.from({ length: 12 }, (_, m) => Date.UTC(y, m, 1) / 1000))) === 12);
// 장 하나(하루)뿐인 분봉: 장이 끝까지 왔는지 알 수 없으므로 "확실하지 않음"
{ const one = info(sessions(1, 14.5 * H, 390, M));
  check('분봉이 장 하나뿐이면 확실하지 않다고 표시', one.sure === false && /장 하나/.test(one.why), JSON.stringify(one)); }
// 하루만 봉이 더 있거나 덜 있어도 1년의 봉 수가 흔들리지 않는다(가장 많았던 장으로 세면 7봉짜리 60분봉이 8 × 252 = 2,016 이 된다)
{ const t = sessions(20, 14.5 * H, 7, H), extra = [...t, t[t.length - 1] + H], mid = t.flatMap((x, i) => (i === 41 ? [x, x + H] : [x]));
  check('마지막 날에 봉이 하나 더 붙어도 1,764', ppy(extra) === 1764, ppy(extra)); check('가운데 하루에 하나 더 있어도 1,764', ppy(mid) === 1764, ppy(mid));
  check('첫날이 잘려 있고 마지막 날이 덜 끝났어도 1,764', ppy(t.slice(4, -5)) === 1764, ppy(t.slice(4, -5)));
  check('장이 둘뿐이면 온전한 쪽(7봉)으로', ppy(t.slice(4, 14)) === 1764, ppy(t.slice(4, 14))); }
check('분봉이 장 둘 이상이면 확실', info(sessions(2, 14.5 * H, 390, M)).sure === true);

// ---------------------------------------------------------------- summarize: 손으로 구한 연환산 값
const eqFrom = (rets) => { const e = [1]; for (const r of rets) e.push(e[e.length - 1] * (1 + r)); return e; };
{
  // 평일 121봉(월요일부터 24주 = 168일), 수익률 +1%, -0.5% 가 번갈아 120개
  const t = weekdays(121, 14.5 * H), e = eqFrom(Array.from({ length: 120 }, (_, i) => (i % 2 ? -0.005 : 0.01))), s = S.summarize(e, t);
  check('일봉 168일: 연간 봉 수 252', s.ppy === 252);
  check('일봉 168일: 총수익률 0.34482963792349586', near(s.totalReturn, 0.34482963792349586));
  check('일봉 168일: 연 변동성 0.11955800954791279', near(s.vol, 0.11955800954791279), s.vol);
  check('일봉 168일: 샤프 5.269408568963573', near(s.sharpe, 5.269408568963573), s.sharpe);
  check('일봉 168일: 소르티노 11.224972160321824', near(s.sortino, 11.224972160321824), s.sortino);
  check('일봉 168일: 연환산 수익률 0.9043046788155698', near(s.cagr, 0.9043046788155698), s.cagr);
  check('일봉 168일: 연환산을 막은 까닭 없음', s.annNotes.length === 0, JSON.stringify(s.annNotes));
}
{
  // 평일 41봉(56일): 변동성·샤프는 내지만 연환산 수익률은 내지 않는다(80일 미만)
  const t = weekdays(41, 14.5 * H), e = eqFrom(Array.from({ length: 40 }, (_, i) => (i % 2 ? -0.005 : 0.01))), s = S.summarize(e, t);
  check('일봉 56일: 연 변동성 0.12057554287027503', near(s.vol, 0.12057554287027503), s.vol);
  check('일봉 56일: 샤프 5.22494019104525', near(s.sharpe, 5.22494019104525), s.sharpe);
  check('일봉 56일: 연환산 수익률·칼마 없음', Number.isNaN(s.cagr) && Number.isNaN(s.calmar));
  check('일봉 56일: 까닭에 기간이 적힘', s.annNotes.length === 1 && /56일/.test(s.annNotes[0]) && /80일/.test(s.annNotes[0]), JSON.stringify(s.annNotes));
}
{
  // 미국 주식 1분봉 5일(1,950봉), 수익률 +0.1%, -0.1% 번갈아 1,949개 → 변동성 0.001 × √(1949/1948) × √98280
  const t = sessions(5, 14.5 * H, 390, M), e = eqFrom(Array.from({ length: 1949 }, (_, i) => (i % 2 ? -0.001 : 0.001))), s = S.summarize(e, t);
  check('미국 1분봉 5일: 연간 봉 수 98,280', s.ppy === 98280);
  check('미국 1분봉 5일: 연 변동성 0.313576826087986', near(s.vol, 0.313576826087986, 1e-8), s.vol);
  check('미국 1분봉 5일: 연환산 수익률은 내지 않음(4일)', Number.isNaN(s.cagr) && s.annNotes.some((x) => /4일/.test(x)), JSON.stringify(s.annNotes));
}
{
  // 가상자산 1분봉 사흘(4,320봉) → 변동성 0.001 × √(4319/4318) × √525600
  const t = Array.from({ length: 4320 }, (_, k) => MON + k * M), e = eqFrom(Array.from({ length: 4319 }, (_, i) => (i % 2 ? -0.001 : 0.001))), s = S.summarize(e, t);
  check('가상자산 1분봉 사흘: 연 변동성 0.7250666830276467', near(s.vol, 0.7250666830276467, 1e-8), s.vol);
}
{
  // 점검 보고 (나): 가상자산 1분봉 5개(00:00~00:04) → 연환산 값 모두 없음
  const t = Array.from({ length: 5 }, (_, k) => MON + k * M), e = [1, 0.999, 1.0005, 0.998, 0.9985], s = S.summarize(e, t);
  check('봉 5개: 연 변동성·샤프·소르티노·연환산 수익률 없음', [s.vol, s.sharpe, s.sortino, s.cagr, s.calmar].every(Number.isNaN), JSON.stringify([s.vol, s.sharpe, s.cagr]));
  check('봉 5개: 총수익률은 그대로', near(s.totalReturn, -0.0015));
  check('봉 5개: 까닭 두 가지(봉 수, 기간)', s.annNotes.length === 2 && /봉이 5개/.test(s.annNotes[0]) && /4분/.test(s.annNotes[1]), JSON.stringify(s.annNotes));
}
{
  // 점검 보고 (가): 미국 주식 1분봉 하루치(장 하나) → 1년 봉 수를 정할 수 없어 연 변동성·샤프를 내지 않는다
  const t = sessions(1, 14.5 * H, 390, M), e = eqFrom(Array.from({ length: 389 }, (_, i) => (i % 2 ? -0.001 : 0.0012))), s = S.summarize(e, t);
  check('장 하나뿐인 분봉: 연 변동성·샤프 없음', Number.isNaN(s.vol) && Number.isNaN(s.sharpe));
  check('장 하나뿐인 분봉: 까닭이 적힘', s.annNotes.some((x) => /장 하나/.test(x) && /기간을 늘리면/.test(x)), JSON.stringify(s.annNotes));
  // 백테스트 결과에도 그대로 실린다
  const c = e.map((x) => 100 * x), bars = { t, o: c, h: c, l: c, c, v: c.map(() => 1), gmtoffset: 0 };
  const r = B.runStrategy(bars, ST.strategyById('buyHold'), {}, {});
  check('백테스트 통계에도 까닭이 실림', Number.isNaN(r.stats.vol) && r.stats.annNotes.length >= 1 && Number.isNaN(r.benchStats.sharpe));
}
{
  // 비교 지수가 있으면: 표본이 모자랄 때 연율 알파도 내지 않는다(베타는 낸다)
  const t = weekdays(15, 14.5 * H), e = eqFrom(Array.from({ length: 14 }, (_, i) => (i % 3 ? 0.002 : -0.003))), bm = eqFrom(Array.from({ length: 14 }, (_, i) => (i % 3 ? 0.001 : -0.002)));
  const s = S.summarize(e, t, { bench: bm });
  check('표본이 모자라면 알파 없음, 베타는 있음', Number.isNaN(s.alpha) && Number.isFinite(s.beta));
}
{
  // 순위표의 전체·앞·뒤와 워크포워드는 모두 같은 1년 봉 수를 쓴다. 60분봉 40일, 마지막 날에만 봉이 하나 더 있다
  const base = sessions(40, 14.5 * H, 7, H), t = [...base, base[base.length - 1] + H], c = t.map((_, i) => 100 * Math.exp(0.02 * Math.sin(i / 5) + 0.0003 * i)), b = { t, o: c, h: c.map((x) => x * 1.001), l: c.map((x) => x * 0.999), c, v: c.map(() => 1), gmtoffset: 0 };
  const s = ST.strategyById('smaCross'), p = { fast: 3, slow: 9 }, parts = [{}, { endIdx: 200 }, { startIdx: 201 }, { startIdx: 270 }].map((o) => B.runStrategy(b, s, p, o)), wf = B.walkForward(b, s, { fast: [3, 5], slow: [9, 15] }, {}, { train: 100, test: 40 });
  check('전체·앞·뒤·마지막 이틀의 1년 봉 수가 모두 1,764', [...parts.flatMap((r) => [r.stats.ppy, r.benchStats.ppy]), wf.stats.ppy, wf.benchStats.ppy].every((x) => x === 1764), JSON.stringify(parts.map((r) => r.stats.ppy)));
  const one = { ...b }; for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) one[k] = b[k].slice(0, 7);
  check('장 하나뿐인 분봉은 여전히 연환산하지 않음', Number.isNaN(B.runStrategy(one, s, { fast: 2, slow: 3 }, {}).stats.sharpe));
}

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
