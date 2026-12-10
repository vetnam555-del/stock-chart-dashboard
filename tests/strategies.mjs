// 전략 모음 15가지가 "설명에 적힌 봉"에서 사고파는지. 작은 봉 몇 개를 손으로 따져 적은 값과 견준다.
// 실행(프로젝트 폴더에서): jsc -m tests/strategies.mjs
// formula.mjs 는 전략이 앞날을 보지 않는지만 보므로, 비교 방향이 뒤집히거나 종가 자리에 시가가 들어가도 모른다. 이 파일이 그것을 본다.
// 시가·고가·저가·종가를 일부러 서로 다르게(시가는 때로 고가보다도 높게) 적어, 다른 계열을 읽으면 봉 번호가 달라지게 했다.
import { STRATEGIES, strategyById } from '../web/js/lib/strategies.js';
import { runStrategy } from '../web/js/lib/backtest.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `→ ${JSON.stringify(got)}  (기대 ${JSON.stringify(want)})`);
const DAY = 86400, MON = Date.UTC(2026, 11, 7) / 1000;   // 2026-12-07 월요일
const at = (a) => a.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
const bars = (c, { o = c, h = c.map((x) => x + 1), l = c.map((x) => x - 1), t = c.map((_, i) => MON + i * DAY), off = 0 } = {}) => ({ t, o, h, l, c, v: c.map(() => 1000), gmtoffset: off });
const sig = (id, b, p) => Object.fromEntries(Object.entries(strategyById(id).signals(b, p)).map(([k, a]) => [k, at(a)]));
const tested = new Set(), is = (id, name, b, p, want) => { tested.add(id); const got = sig(id, b, p); eq(`${strategyById(id).name}: ${name}`, Object.fromEntries(Object.keys(want).map((k) => [k, got[k]])), want); };

// ---------------------------------------------------------------- 이동평균·모멘텀
// 2봉 평균 [-, 10.5, 11.5, 11.5, 10, 8.5, 9, 11.5]. 1봉 평균은 종가 그대로
const wave = bars([10, 11, 12, 11, 9, 8, 10, 13], { o: [13, 10, 8, 9, 10, 11, 12, 10] });
const W = { entry: [1, 2, 6, 7], exit: [3, 4, 5], short: [3, 4, 5], cover: [1, 2, 6, 7] };
is('smaCross', '짧은 평균이 위인 봉에서 사고 아래인 봉에서 판다', wave, { fast: 1, slow: 2 }, W);
// 2봉 EMA [-, 10.5, 11.5, 11.17, 9.72, 8.57, 9.52, 11.84]
is('emaCross', '짧은 EMA가 위인 봉에서 사고 아래인 봉에서 판다', wave, { fast: 1, slow: 2 }, W);
// 빠른 선 = 종가, 느린 선 = EMA(2) [-, 1.5, 2.5, 3.5, 6.5, 8.17, 5.39, 3.80]: MACD [-, .5, .5, .5, 1.5, .83, -1.39, -.80], 시그널 EMA(3) [-, -, -, .5, 1, .92, -.24, -.52]
is('macdCross', 'MACD가 시그널 위인 봉에서 사고 아래인 봉에서 판다', bars([1, 2, 3, 4, 8, 9, 4, 3], { o: [9, 8, 7, 6, 1, 1, 9, 9] }), { fast: 1, slow: 2, signal: 3 }, { entry: [4], exit: [5, 6, 7], short: [5, 6, 7], cover: [4] });
// 2봉 전과 견준다: 12>10, 11=11, 9<12, 8<11, 10>9, 13>8
is('momentum', '2봉 전보다 높은 봉에서 사고 낮은 봉에서 판다(같으면 둘 다 아님)', wave, { n: 2 }, { entry: [2, 6, 7], exit: [4, 5] });

// ---------------------------------------------------------------- EMA 눌림목: 조건을 하나씩 깨 본다
{
  // EMA(2) = [-, 10.5, 11.5, 12.5], EMA(3) = [-, -, 11, 12]
  const c = [10, 11, 12, 13], l = [10, 11, 11.8, 12.4], o = [10, 11, 11.9, 12.5], h = [10, 11, 12, 13], p = { n: 2, slow: 3, look: 1 };
  is('emaPullback', '저가가 EMA에 닿고 양봉으로 끝난 봉에서 산다', bars(c, { o, h, l }), p, { entry: [3], exit: [] });
  is('emaPullback', '음봉이면 사지 않는다', bars(c, { o: [10, 11, 11.9, 13.5], h: [10, 11, 12, 14], l }), p, { entry: [], exit: [] });
  is('emaPullback', '저가가 EMA까지 내려오지 않으면 사지 않는다', bars(c, { o, h, l: [10, 11, 11.8, 12.6] }), p, { entry: [], exit: [] });
  // EMA(2) = [-, 17, 12.33, 12.78], EMA(3) = [-, -, 14.67, 13.83]: 종가 13이 EMA(2) 위지만 느린 EMA 아래
  is('emaPullback', '종가가 느린 EMA 아래면 사지 않고 판다', bars([20, 14, 10, 13], { o: [25, 25, 25, 12], h: [25, 25, 25, 14], l: [1, 1, 1, 12] }), p, { entry: [], exit: [2, 3] });
  // 시가의 EMA(3)은 [-, -, 1, 6.5]라 시가로 재면 팔지 않는다
  is('emaPullback', '느린 EMA는 종가로 잰다', bars([20, 14, 10, 13], { o: [1, 1, 1, 12], h: [25, 25, 25, 14], l: [1, 1, 1, 12] }), p, { entry: [], exit: [2, 3] });
  // EMA(2) = [-, 12, 10, 10.87], EMA(3) = [-, -, 11, 11.15]: 1봉 전보다는 올랐고 2봉 전보다는 낮다
  const back = bars([10, 14, 9, 11.3], { o: [10, 14, 9, 10.6], h: [10, 14, 9, 12], l: [10, 14, 9, 10.5] });
  is('emaPullback', 'EMA가 2봉 전보다 낮으면 사지 않는다', back, { n: 2, slow: 3, look: 2 }, { entry: [], exit: [2] });
  is('emaPullback', '같은 봉도 1봉 전과 견주면 산다', back, p, { entry: [3], exit: [2] });
}

// ---------------------------------------------------------------- 되돌림
// 2봉 RSI = [-, -, 0, 0, 50, 75, 87.5, 93.75]
is('rsiReversion', 'RSI가 30 아래인 봉에서 사고 60 위인 봉에서 판다', bars([10, 9, 8, 7, 8, 9, 10, 11], { o: [1, 9, 1, 9, 1, 9, 1, 9] }), { n: 2, buy: 30, sell: 60 }, { entry: [2, 3], exit: [5, 6, 7] });
// 4봉 평균 [-, -, -, 25, 32.25, 36.75, 41.75], 2봉 RSI [-, -, 100, 100, 90.9, 76.9, 95.1], 2봉 평균 [-, 15, 25, 35, 39.5, 38.5, 44]
is('rsi2', '장기 평균 위에서 RSI(2)가 낮은 봉에 사고, 짧은 평균 위인 봉에서 판다', bars([10, 20, 30, 40, 39, 38, 50], { o: [50, 1, 1, 1, 50, 1, 1] }), { trend: 4, buy: 80, exitMa: 2 }, { entry: [5], exit: [1, 2, 3, 6] });
is('rsi2', '장기 평균은 종가로 잰다(시가 평균 90이면 사지 않았을 봉)', bars([10, 20, 30, 40, 39, 38, 50], { o: [90, 90, 90, 90, 90, 90, 90] }), { trend: 4, buy: 80, exitMa: 2 }, { entry: [5], exit: [1, 2, 3, 6] });
// 4봉 평균 [-, -, -, 25, 18.75], RSI 는 마지막 봉에서 더 낮지만 종가가 장기 평균 아래
is('rsi2', '장기 평균 아래면 RSI(2)가 낮아도 사지 않는다', bars([40, 30, 20, 10, 15]), { trend: 4, buy: 80, exitMa: 2 }, { entry: [], exit: [4] });
// 2봉, 0.5배: 평균 9, 표준편차 1 → 하단 8.5, 상단 9.5. 시가로 보면 반대가 되게 적었다
const K = { n: 2, k: 0.5 };
is('bbReversion', '종가가 하단 아래인 봉에서 산다', bars([10, 8], { o: [20, 20] }), K, { entry: [1], exit: [] });
is('bbReversion', '종가가 중심선 위인 봉에서 판다', bars([8, 10], { o: [1, 1] }), K, { entry: [], exit: [1] });
is('bbReversion', '배수를 2로 넓히면 하단이 7이라 사지 않는다', bars([10, 8]), { n: 2, k: 2 }, { entry: [], exit: [] });
// 시가를 반대쪽에 두면 띠나 평균을 시가로 잘못 잰 경우가 드러난다(시가가 늘 같으면 그 띠는 시가 한 점이 된다)
is('bbReversion', '띠는 종가로 잰다(시가 1이면 하단도 1이라 사지 않았을 봉)', bars([10, 8], { o: [1, 1] }), K, { entry: [1], exit: [] });
is('bbBreakout', '띠는 종가로 잰다(시가 20이면 상단도 20이라 사지 않았을 봉)', bars([8, 10], { o: [20, 20] }), K, { entry: [1], exit: [] });
is('bbBreakout', '종가가 상단 위인 봉에서 산다', bars([8, 10], { o: [1, 1] }), K, { entry: [1], exit: [] });
is('bbBreakout', '종가가 중심선 아래인 봉에서 판다', bars([10, 8], { o: [20, 20] }), K, { entry: [], exit: [1] });

// ---------------------------------------------------------------- 돌파
// 직전 3봉 최고가 [.., 12, 13, 14, 14, 14], 직전 2봉 최저가 [.., 8, 7, 7, 9, 5, 4], 직전 3봉 최저가 [.., 6, 7, 7, 5, 4], 직전 2봉 최고가 [.., 12, 12, 13, 14, 14, 9]
{
  const h = [10, 12, 11, 13, 14, 9, 8, 15], p = { entryN: 3, exitN: 2 };
  is('donchian', '종가가 직전 최고가를 넘은 봉에 사고 직전 최저가를 깬 봉에 판다', bars([8, 10, 9, 12.5, 13.5, 8, 4.5, 12], { o: [8, 1, 1, 8, 20, 20, 20, 8], h, l: h.map((x) => x - 4) }), p, { entry: [3, 4], exit: [5, 6], short: [6], cover: [3, 4, 7] });
  is('donchian', '오늘 고가가 아니라 어제까지의 고가와 견준다', bars([10, 10, 10, 12], { h: [11, 11, 11, 50], l: [9, 9, 9, 9] }), p, { entry: [3], exit: [] });
  // 3번 봉 저가가 5까지 내려갔으므로 4번 봉의 기준은 5다. 종가 6은 그 아래가 아니다
  is('donchian', '공매도 기준도 어제까지의 저가다', bars([10, 10, 10, 10, 6], { h: [11, 11, 11, 11, 11], l: [9, 9, 9, 5, 6] }), p, { short: [], exit: [] });
}
// 슈퍼트렌드(ATR 2봉, 1배). 윗선은 내려오기만, 아랫선은 올라가기만 하고 종가가 넘은 봉에서 뒤집힌다. tests/formula.mjs 의 봉과 같다
is('supertrend', '상승 추세인 봉에서 사고 하락 추세인 봉에서 판다', bars([12, 11, 13, 15, 12, 16, 9], { o: [10, 12, 11, 14, 13, 15, 12], h: [13, 15, 14, 18, 16, 17, 15], l: [9, 10, 8, 12, 11, 10, 7] }), { n: 2, m: 1 }, { entry: [2, 3, 4, 5], exit: [6], short: [6], cover: [2, 3, 4, 5] });
{
  // ATR 1봉, 1배. 1번 봉: 중간 8, 변동폭 4 → 선 4와 12. 2번 종가 3은 아랫선 4 아래라 하락. 3번 종가 10은 윗선 12를 못 넘어 그대로 하락. 4번 종가 20은 넘어서 상승
  const b = bars([8, 9, 3, 10, 20], { o: [8, 8, 20, 3, 3], h: [10, 10, 9, 11, 21], l: [6, 6, 2, 7, 10] });
  is('supertrend', '1배 선을 깨면 하락, 윗선을 넘어야 다시 상승', b, { n: 1, m: 1 }, { entry: [1, 4], exit: [2, 3] });
  is('supertrend', '3배로 넓히면 같은 봉에서 뒤집히지 않는다', b, { n: 1, m: 3 }, { entry: [1, 2, 3, 4], exit: [] });
}
{
  // 전환선 1봉 [9, 11, 13, 15, 17, 9, 8, 11], 기준선 2봉 [-, 10, 12, 14, 16, 12, 8.5, 9], 선행B 3봉 [-, -, 11, 13, 15, 12, ..]
  // 구름은 2봉 앞으로 민다. 선행A: 3번 봉 10.5, 4번 12.5, 5번 14.5, 6번 16.5, 7번 10.5 / 선행B: 4번 11, 5번 13, 6번 15, 7번 12
  const b = bars([9, 11, 13, 15, 17, 7, 8, 11], { o: [1, 1, 1, 30, 1, 30, 30, 30], h: [10, 12, 14, 16, 18, 12, 11, 13], l: [8, 10, 12, 14, 16, 6, 5, 9] });
  is('ichimoku', '구름 위이고 전환선이 기준선 위인 봉에서만 산다(구름 안은 아님). 기준선 아래면 판다', b, { conv: 1, base: 2, span: 3 }, { entry: [4], exit: [5, 6] });
}
// 변동성 돌파: 목표가 = 시가 + 0.5 x 전일 변동폭. 1번 봉 10+1=11(고가 11에 닿음), 2번 12+1=13, 3번 8+1.5=9.5, 4번 8+3.5=11.5
{
  const b = bars([10, 10, 13, 9, 9], { o: [10, 10, 12, 8, 8], h: [11, 11, 14, 14, 14], l: [9, 9, 11, 7, 7] }), run = (p) => runStrategy(b, strategyById('volBreakout'), p, { feeBps: 0, slipBps: 0 }).trades.map((x) => [x.entryIdx, x.exitIdx, x.entryPrice, x.exitPrice]);
  tested.add('volBreakout');
  eq('변동성 돌파: 목표가에 사서 그날 종가에 판다', run({ k: 0.5, maFilter: 0 }), [[1, 1, 11, 10], [2, 2, 13, 13], [3, 3, 9.5, 9], [4, 4, 11.5, 9]]);
  eq('변동성 돌파: 시가가 직전 2봉 평균 위인 날만(10 < 12)', run({ k: 0.5, maFilter: 2 }), [[2, 2, 13, 13]]);
}

// ---------------------------------------------------------------- 꼭 같을 때: 위도 아래도 아니므로 사지도 팔지도 않는다
{
  const flat = bars(new Array(12).fill(10), { h: new Array(12).fill(10), l: new Array(12).fill(10) }), none = { entry: [], exit: [] };
  for (const [id, p] of [['smaCross', { fast: 2, slow: 3 }], ['emaCross', { fast: 2, slow: 3 }], ['macdCross', { fast: 2, slow: 3, signal: 2 }], ['donchian', { entryN: 3, exitN: 2 }]]) is(id, '값이 그대로면 아무 신호도 없다', flat, p, { ...none, short: [], cover: [] });
  for (const [id, p] of [['momentum', { n: 2 }], ['bbReversion', K], ['bbBreakout', K], ['ichimoku', { conv: 1, base: 2, span: 3 }], ['emaPullback', { n: 2, slow: 3, look: 1 }], ['rsi2', { trend: 4, buy: 80, exitMa: 2 }]]) is(id, '값이 그대로면 아무 신호도 없다', id === 'rsi2' ? bars([10, 10, 10, 10]) : flat, p, none);
  is('rsiReversion', 'RSI가 기준과 꼭 같은 50이면 사지도 팔지도 않는다', bars([10, 9, 8, 7, 8, 9]), { n: 2, buy: 50, sell: 50 }, { entry: [2, 3], exit: [5] });
}

// ---------------------------------------------------------------- 시간 창
{
  // 12월 7일(월)부터. 첫 주 금요일(11일)과 셋째 주 월요일(21일)이 휴장
  const days = [7, 8, 9, 10, 14, 15, 16, 17, 18, 22, 23, 24, 25, 28, 29, 30, 31, 32], b = bars(days.map((d) => 100 + d), { t: days.map((d) => Date.UTC(2026, 11, d) / 1000 + 14.5 * 3600), off: -18000 });
  is('timeWindow', '일봉: 월요일 봉에 사고 금요일 봉에 판다', b, { enter: 1, exit: 5 }, { entry: [0, 4, 13], exit: [8, 12, 17] });
  eq('시간 창: 파는 요일이 휴장이면 다음 주 그 요일까지 들고, 사는 요일이 휴장이면 그 주는 사지 않는다(설명과 같은지)', runStrategy(b, strategyById('timeWindow'), { enter: 1, exit: 5 }, { feeBps: 0, slipBps: 0 }).trades.map((x) => [x.entryIdx, x.exitIdx]), [[0, 8], [13, 17]]);
  check('시간 창 설명에 휴장 이야기가 있다', /파는 요일이 휴장이면 다음 주 그 요일까지/.test(strategyById('timeWindow').desc) && /사는 요일이 휴장이면 그 주는 사지 않/.test(strategyById('timeWindow').desc));
  // 세계시로는 일요일 23:30, 현지(+9시간)로는 월요일 08:30
  const kst = bars([1, 2, 3, 4, 5], { t: [0, 1, 2, 3, 4].map((d) => MON - 1800 + d * DAY), off: 32400 });
  is('timeWindow', '요일은 거래소 현지 날짜로 센다', kst, { enter: 1, exit: 5 }, { entry: [0], exit: [4] });
  // 1시간봉 사흘, 현지 08~14시 = 세계시 전날 23시~05시. 날짜가 바뀌는 것도 현지로 세야 첫 봉이 맞는다
  const t = []; for (let d = 0; d < 3; d++) for (let k = 0; k < 7; k++) t.push(MON - 3600 + d * DAY + k * 3600);
  is('timeWindow', '분봉: 하루의 시작은 현지 날짜로 센다', bars(t.map(() => 100), { t, off: 32400 }), { enter: 1, exit: 3 }, { entry: [8, 15], exit: [10, 13, 17, 20] });
  // 현지 09:30~15:30 은 시차가 얼마든 같은 봉에서 사고판다
  for (const off of [-18000, 19800, 32400, 46800]) is('timeWindow', `분봉: 시차 ${off / 3600}시간`, bars(t.map(() => 100), { t: t.map((x) => x + 3600 + 9.5 * 3600 - off), off }), { enter: 1, exit: 3 }, { entry: [8, 15], exit: [10, 13, 17, 20] });
  // 30분봉 이틀, 하루 6봉(첫 봉 뒤 0, 0.5, 1, 1.5, 2, 2.5시간): '1시간 뒤'는 두 봉이지만 첫 봉에서만 산다
  const half = []; for (let d = 0; d < 2; d++) for (let k = 0; k < 6; k++) half.push(MON + d * DAY + k * 1800);
  is('timeWindow', '30분봉: 고른 시간의 첫 봉에서만 산다', bars(half.map(() => 100), { t: half }), { enter: 1, exit: 2 }, { entry: [8], exit: [10, 11] });
}
is('buyHold', '처음부터 끝까지 산 채로 둔다', bars([3, 2, 1]), {}, { entry: [0, 1, 2], exit: [] });

// ---------------------------------------------------------------- 빠짐없이, 그리고 칸의 범위
eq('전략을 하나도 빠뜨리지 않고 봤다', STRATEGIES.map((s) => s.id).filter((id) => !tested.has(id)), []);
for (const s of STRATEGIES) {
  check(`${s.name}: 기본값이 칸의 범위 안이고 규칙에 맞는다`, s.params.every((p) => p.def >= p.min && p.def <= p.max && s.defaults[p.key] === p.def) && (!s.valid || s.valid(s.defaults)));
  check(`${s.name}: 탐색 값이 칸의 범위 안이다`, Object.entries(s.grid).every(([k, xs]) => { const p = s.params.find((q) => q.key === k); return p && xs.every((x) => x >= p.min && x <= p.max); }));
  check(`${s.name}: 설명은 합니다체`, s.desc.split(/\.(?:\s|$)/).filter(Boolean).every((x) => /니다$/.test(x)), s.desc);
}
const bad = (id, p) => check(`${strategyById(id).name}: 거꾸로 된 기간은 받지 않는다`, strategyById(id).valid(p) === false);
bad('smaCross', { fast: 60, slow: 60 }); bad('emaCross', { fast: 26, slow: 12 }); bad('emaPullback', { n: 50, slow: 20 }); bad('rsiReversion', { buy: 60, sell: 60 }); bad('macdCross', { fast: 26, slow: 26 });
bad('ichimoku', { conv: 26, base: 26, span: 52 }); bad('ichimoku', { conv: 9, base: 52, span: 52 }); bad('timeWindow', { enter: 3, exit: 3 });

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
