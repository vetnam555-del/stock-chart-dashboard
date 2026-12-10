// 지표 예열(web/js/lib/warmup.js) 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/warmup.mjs
// 핵심 확인: (1) 앞쪽 봉을 붙여 계산한 뒤 자른 값이 "긴 자료로 통째로 계산한 값의 뒷부분"과 같고,
//            (2) 예열 없이 계산한 값과는 다르며(그래서 예열이 뜻이 있고), (3) 자른 결과의 길이·봉 번호가 화면 자료와 맞는다.
import { WARM_RANGE, warmRange, splitPre, joinBars, sliceTail } from '../web/js/lib/warmup.js';
import * as I from '../web/js/lib/indicators.js';
import { RANGES } from '../web/js/data/api.js';
import { agentSnapshot } from '../web/js/lib/aiexport.js';
import { detectEvents, candlePatterns, supportResistance } from '../web/js/lib/patterns.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message}`); } };

// 정해진 씨앗으로 만든 가짜 시세(검사가 돌릴 때마다 같은 값이 나오게)
let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const mk = (n, start = 1700000000) => { const b = { t: [], o: [], h: [], l: [], c: [], v: [], gmtoffset: 0, currency: 'USD', interval: '1d' }; let p = 100; for (let i = 0; i < n; i++) { const o = p, c = Math.max(1, p * (1 + (rnd() - 0.48) * 0.04)); b.t.push(start + i * 86400); b.o.push(o); b.h.push(Math.max(o, c) * (1 + rnd() * 0.01)); b.l.push(Math.min(o, c) * (1 - rnd() * 0.01)); b.c.push(c); b.v.push(1000 + Math.round(rnd() * 500)); p = c; } return b; };
const tail = (b, n) => { const o = { ...b }; for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) o[k] = b[k].slice(-n); return o; };
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

section('받아 올 기간 표', () => {
  let bad = 0, n = 0;
  for (const [iv, m] of Object.entries(WARM_RANGE)) for (const [r, w] of Object.entries(m)) { n++; const list = RANGES[iv] || []; if (!list.includes(r) || !list.includes(w) || list.indexOf(w) <= list.indexOf(r)) bad++; }
  check('표의 기간은 모두 그 봉 간격에서 고를 수 있는 것이고, 예열 기간이 고른 기간보다 길다', n > 15 && bad === 0, `(${bad}/${n})`);
  check('일봉 1년 → 5년', warmRange('1d', '1y') === '5y');
  check('가장 긴 기간은 예열 없음', warmRange('1d', 'max') === null && warmRange('1m', '7d') === null && warmRange('1mo', 'max') === null);
  check('모르는 봉 간격은 예열 없음', warmRange('3mo', '1y') === null && warmRange(undefined, '1y') === null);
});

section('앞쪽 봉 떼어 내기', () => {
  const long = mk(600), bars = tail(long, 250), pre = splitPre(long, bars);
  check('앞쪽 350봉을 뗀다', pre && pre.t.length === 350 && pre.c.length === 350 && pre.v.length === 350 && pre.t[349] < bars.t[0]);
  const j = joinBars(pre, bars);
  check('붙이면 긴 자료와 같다', j.t.length === 600 && j.t.every((t, i) => t === long.t[i]) && j.c.every((c, i) => c === long.c[i]) && j.currency === 'USD');
  check('화면 자료는 건드리지 않는다', bars.t.length === 250);
  check('화면 자료가 긴 자료와 같으면(앞쪽 봉이 없으면) 예열 없음', splitPre(long, long) === null);
  const shifted = tail(long, 250); shifted.t = shifted.t.map((t) => t + 3600);
  check('눈금이 어긋나면(첫 봉 시각이 긴 자료에 없으면) 예열 없음', splitPre(long, shifted) === null);
  const other = tail(long, 250); other.c = other.c.map((c) => c * 1.3);
  check('첫 봉의 값이 다르면(수정주가 여부가 다른 경우 등) 예열 없음', splitPre(long, other) === null);
  check('빈 값은 예열 없음', splitPre(null, bars) === null && splitPre(long, { t: [] }) === null && splitPre({}, bars) === null);
  check('앞쪽 봉이 없으면 붙여도 그대로', joinBars(null, bars) === bars && joinBars({ t: [] }, bars) === bars);
  // 화면 자료의 마지막 봉이 긴 자료보다 새것이어도(나중에 받은 경우) 된다
  const newer = tail(long, 250); newer.c[249] = newer.c[249] * 1.01;
  const j2 = joinBars(splitPre(long, newer), newer);
  check('마지막 봉은 화면 자료의 것을 쓴다', j2.c[599] === newer.c[249] && j2.c[598] === long.c[598]);
});

section('잘라 맞추기', () => {
  const longN = 600, off = 350, arr = Array.from({ length: longN }, (_, i) => i);
  check('봉마다 값인 배열은 앞을 자른다', sliceTail(arr, longN, off).length === 250 && sliceTail(arr, longN, off)[0] === 350);
  const fut = Array.from({ length: longN + 26 }, (_, i) => i);
  check('앞날 칸이 붙은 배열(길이 +26)도 앞만 자른다', sliceTail(fut, longN, off).length === 276 && sliceTail(fut, longN, off)[0] === 350);
  check('길이가 다른 배열(색 목록 등)은 그대로', sliceTail(['a', 'b', 'c'], longN, off).join() === 'a,b,c');
  const f64 = new Float64Array(longN).map((_, i) => i);
  check('형식 배열도 자른다', sliceTail(f64, longN, off).length === 250 && sliceTail(f64, longN, off)[0] === 350);
  const pane = { id: 'x', height: 90, levels: [30, 70], series: [{ label: 'A', color: '--s1', data: arr, digits: 1 }, { label: 'B', type: 'hist', data: arr.map((x) => -x) }], fmt: (v) => `${v}` };
  const cut = sliceTail(pane, longN, off);
  check('묶음 안의 계열을 모두 자르고 나머지 값은 그대로', cut.series.length === 2 && cut.series[0].data.length === 250 && cut.series[1].data[0] === -350 && cut.series[0].label === 'A' && cut.levels.join() === '30,70' && cut.height === 90 && typeof cut.fmt === 'function');
  check('원본은 바뀌지 않는다', pane.series[0].data.length === longN);
  const marks = [{ i: 10, text: 'a' }, { i: 349, text: 'b' }, { i: 350, text: 'c' }, { i: 599, text: 'd' }];
  const mcut = sliceTail({ markers: marks }, longN, off).markers;
  check('봉 번호를 가진 표시는 번호를 당기고 화면 밖은 버린다', mcut.length === 2 && mcut[0].i === 0 && mcut[0].text === 'c' && mcut[1].i === 249);
  const dots = Array.from({ length: longN }, (_, i) => ({ i, price: i * 2 }));     // 봉마다 하나씩 있는 표시(길이가 봉 수와 같아도 번호 기준으로 다룬다)
  const dcut = sliceTail(dots, longN, off);
  check('봉마다 하나씩인 표시 목록도 번호 기준으로', dcut.length === 250 && dcut[0].i === 0 && dcut[0].price === 700 && dcut[249].i === 249);
  const perBar = Array.from({ length: longN }, (_, i) => ({ up: i % 2 === 0 }));   // 봉 번호 없이 봉마다 객체 하나
  check('봉마다 객체 하나씩 든 배열은 앞을 자른다', sliceTail(perBar, longN, off).length === 250 && sliceTail(perBar, longN, off)[0].up === true);
  check('자를 것이 없으면(off 0) 그대로 돌려준다', sliceTail(pane, longN, 0) === pane);
  check('숫자·글자·null 은 그대로', sliceTail(5, longN, off) === 5 && sliceTail('x', longN, off) === 'x' && sliceTail(null, longN, off) === null);
});

section('예열한 값이 긴 자료로 계산한 값과 같은지', () => {
  const long = mk(1300), bars = tail(long, 250), pre = splitPre(long, bars), calc = joinBars(pre, bars), off = calc.c.length - bars.c.length, N = calc.c.length;
  const last = (a) => a[a.length - 1];
  // (1) 200일 이동평균: 예열 없으면 앞 199칸이 비지만, 예열하면 처음부터 값이 있다
  const cold = I.sma(bars.c, 200), warm = sliceTail(I.sma(calc.c, 200), N, off), full = I.sma(long.c, 200);
  check('예열 없이는 200일선 앞 199칸이 비어 있다', cold.slice(0, 199).every((x) => !Number.isFinite(x)) && Number.isFinite(cold[199]));
  check('예열하면 화면 첫 봉부터 200일선 값이 있다', warm.length === 250 && warm.every(Number.isFinite));
  check('그 값은 긴 자료로 계산한 값의 뒷부분과 같다', warm.every((x, i) => close(x, full[full.length - 250 + i])));
  // 손으로: 화면 첫 봉의 200일선 = 그 봉까지 200개 종가의 평균
  let s = 0; for (let k = 0; k < 200; k++) s += long.c[long.c.length - 250 - k]; 
  check('화면 첫 봉의 200일선을 직접 더해 구한 값과 같다', close(warm[0], s / 200, 1e-12));
  // (2) 앞 값을 물려받는 지표(기간 100): 예열 없이 계산하면 마지막 값이 다르고, 예열하면 긴 자료 값과 같다
  for (const [name, f] of [['RSI(100)', (b) => I.rsi(b.c, 100)], ['ATR(100)', (b) => I.atr(b.h, b.l, b.c, 100)], ['ADX(100)', (b) => I.dmi(b.h, b.l, b.c, 100).adx], ['EMA(120)', (b) => I.ema(b.c, 120)]]) {
    const w = last(sliceTail(f(calc), N, off)), fl = last(f(long)), cd = last(f(bars));
    check(`${name}: 예열한 값 = 긴 자료 값`, close(w, fl, 1e-12), `(${w} / ${fl})`);
    check(`${name}: 예열 없는 값은 그와 다르다(250봉으로는 덜 풀림)`, !Number.isFinite(cd) || Math.abs(cd - fl) > 1e-6, `(${cd} / ${fl})`);
  }
  // (3) 기간이 짧은 지표는 예열해도 마지막 값이 사실상 같다(예열이 값을 망치지 않는다)
  const r14w = last(sliceTail(I.rsi(calc.c, 14), N, off)), r14c = last(I.rsi(bars.c, 14));
  check('RSI(14)는 예열 전후 차이가 아주 작다', Math.abs(r14w - r14c) < 1e-4, `(${r14w} / ${r14c})`);
  // (4) 여러 줄을 내는 지표(MACD)의 묶음도 통째로 잘린다
  const m = sliceTail(I.macd(calc.c, 12, 26, 9), N, off), mf = I.macd(long.c, 12, 26, 9);
  check('MACD 세 줄 모두 길이가 화면 자료와 같고 값이 긴 자료와 같다', ['macd', 'signal', 'hist'].every((k) => m[k].length === 250 && close(last(m[k]), last(mf[k]), 1e-12)));
});

section('AI 내보내기: 차트와 같은 봉으로 찾은 신호', () => {
  const long = mk(760), b = tail(long, 63), pre = splitPre(long, b), at = long.c.length - 63, day = (i) => new Date(long.t[i] * 1000).toISOString().slice(0, 10), opt = { bars: 60, symbol: 'T', now: long.t[759] + 86400 * 3 };
  const s = agentSnapshot(b, { ...opt, pre }).summary, alone = agentSnapshot(b, opt).summary;
  const ev = detectEvents(long.o, long.h, long.l, long.c, long.v, long.t).filter((e) => e.i >= at + 3).map((e) => `${day(e.i)} ${e.name}`), cp = candlePatterns(long.o, long.h, long.l, long.c).filter((e) => e.i >= at + 43).map((e) => `${day(e.i)} ${e.name}`);
  check('신호 = 긴 자료에서 찾은 것의 뒷부분', ev.length > 5 && s.eventsTotal === ev.length && s.events.map((e) => `${e.time} ${e.event}`).join() === ev.slice(-40).join(), `${s.eventsTotal}/${ev.length}`); check('앞선 봉이 없으면 신호가 모자람', alone.eventsTotal < s.eventsTotal, `${alone.eventsTotal} ${s.eventsTotal}`);
  check('캔들 모양도 같음', cp.length > 0 && s.candlePatterns.map((e) => `${e.time} ${e.pattern}`).join() === cp.join(), `${s.candlePatterns.length}/${cp.length}`);
  check('지지·저항은 고른 기간의 봉으로', JSON.stringify(s.levels) === JSON.stringify(alone.levels) && s.levels.length === supportResistance(b.h, b.l, b.c).length);
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
