// 신호 검증·차트 모양·사건·거래량 지표 검사. 기대값은 손으로 구했거나, 이 파일에 따로 쓴 느리지만 단순한 계산으로 구했다.
// 실행: tests/run.py signals
import * as S from '../web/js/lib/stats.js';
import * as I from '../web/js/lib/indicators.js';
import * as P from '../web/js/lib/patterns.js';
import * as EV from '../web/js/lib/eventstudy.js';
import * as ML from '../web/js/lib/mlfactor.js';
import { FACTORS, INDICATORS, defaultParams } from '../web/js/views/chartdefs.js';
import { evalFormula } from '../web/js/lib/strategies.js';
import { technicalLens } from '../web/js/lib/analysis.js';

let pass = 0, fail = 0; const fails = [], out = globalThis.print || console.log;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; fails.push(`${name}${info !== '' ? ` → ${info}` : ''}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const rd = (x) => (typeof x === 'number' ? (Number.isFinite(x) ? +x.toFixed(8) : String(x)) : Array.isArray(x) ? x.map(rd) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rd(v)])) : x);
const eq = (name, a, b) => { const x = JSON.stringify(rd(a)), y = JSON.stringify(rd(b)); check(name, x === y, `받음 ${x} 기대 ${y}`); };
const section = (name, fn) => { try { fn(); } catch (e) { check(`${name}: 예외`, false, `${e && e.message} ${e && e.stack ? e.stack.split('\n')[0] : ''}`); } };
const N = NaN;
// 꺾은선 값: [봉, 값] 사이를 곧게 잇는다
const line = (pts) => { const a = []; for (let k = 0; k + 1 < pts.length; k++) { const [x0, y0] = pts[k], [x1, y1] = pts[k + 1]; for (let i = x0; i < x1; i++) a.push(y0 + ((y1 - y0) * (i - x0)) / (x1 - x0)); } a.push(pts[pts.length - 1][1]); return a; };
const flip = (pts) => pts.map(([x, y]) => [x, 200 - y]);

// ---------------------------------------------------------------- 스윙 고점·저점
section('스윙', () => {
  const c = line([[0, 105], [10, 110], [20, 100], [30, 110], [40, 100], [50, 110], [60, 105]]), s = P.swingPoints(c.map((x) => x + 1), c.map((x) => x - 1));
  eq('고점은 고가, 저점은 저가로', [s.highs.map((x) => [x.i, x.price, x.knownAt]), s.lows.map((x) => [x.i, x.price, x.knownAt])], [[[10, 111, 15], [30, 111, 35], [50, 111, 55]], [[20, 99, 25], [40, 99, 45]]]);
  // 10번과 13번 봉이 같은 고가 120: 둘 다 버리지 않고 앞의 것 하나만 남긴다
  const h = line([[0, 100], [10, 110], [24, 96]]); h[10] = 120; h[13] = 120;
  eq('같은 고가가 5봉 안에 두 번이면 앞의 것 하나', P.swingPoints(h, h.map((x) => x - 1)).highs.map((x) => [x.i, x.price]), [[10, 120]]);
  eq('같은 저가가 5봉 안에 두 번이면 앞의 것 하나', P.swingPoints(h.map((x) => 301 - x), h.map((x) => 300 - x)).lows.map((x) => [x.i, x.price]), [[10, 180]]);
  h[13] = 121; eq('뒤가 더 높으면 뒤의 것', P.swingPoints(h, h.map((x) => x - 1)).highs.map((x) => x.i), [13]);
  eq('내내 같은 값이면 없음', P.swingPoints(new Array(40).fill(5), new Array(40).fill(4)), { highs: [], lows: [] });
  eq('지지·저항', P.supportResistance(c, c, c).map((x) => [x.price, x.touches, x.kind, x.lastTouch]), [[110, 3, '저항', 50], [100, 2, '지지', 40]]);
  // 세 번씩 닿은 지지대 여섯(100~150)이 자리 여섯을 다 채워도, 두 번 모인 바로 위의 저항 200 은 남아야 한다. 한 번뿐인 고점(모두 4%씩 다름)은 가격대가 아니다
  const six = [100, 110, 120, 130, 140, 150], pts = [[0, 160]]; let top = 210; for (const low of six) for (let k = 0; k < 3; k++) { pts.push([pts.length * 10, low]); pts.push([pts.length * 10, top]); top *= 1.04; }
  for (const v of [160, 200, 170, 200, 190]) pts.push([pts.length * 10, v]);
  const w = line(pts), got = P.supportResistance(w, w, w, { lookback: 1000 });
  eq('지지·저항: 먼 지지대가 많아도 바로 위의 저항이 남음', got.map((x) => [x.price, x.touches, x.kind]), [[200, 2, '저항'], ...six.slice(1).reverse().map((v) => [v, 3, '지지'])]);
  eq('지지·저항: 자리가 둘이면 바로 위와 바로 아래', P.supportResistance(w, w, w, { lookback: 1000, maxLevels: 2 }).map((x) => x.price), [200, 150]);
  eq('지지·저항: 최근 25봉만', P.supportResistance(c, c, c, { lookback: 25 }), []);
});

// ---------------------------------------------------------------- 차트 모양
section('차트 모양', () => {
  const cp = (pts) => { const c = line(pts); return P.chartPatterns(c, c, c).map((e) => [e.id, e.i, e.level, e.points]); }, hs = (pts) => cp(pts).filter((e) => /houlders/.test(e[0]));
  eq('이중 천장', cp([[0, 90], [10, 110], [20, 100], [30, 110], [50, 90]]), [['doubleTop', 41, 100, [10, 30]]]);
  eq('이중 바닥', cp([[0, 110], [10, 90], [20, 100], [30, 90], [50, 110]]), [['doubleBottom', 41, 100, [10, 30]]]);
  eq('높이가 다르면 아님', [cp([[0, 90], [10, 110], [20, 100], [30, 113], [53, 90]]), cp([[0, 113], [10, 90], [20, 100], [30, 87], [53, 110]])], [[], []]);
  eq('너무 멀면 아님(90봉)', [cp([[0, 90], [10, 110], [55, 100], [100, 110], [120, 90]]), cp([[0, 110], [10, 90], [55, 100], [100, 90], [120, 110]])], [[], []]);
  eq('얕으면 아님', cp([[0, 100], [10, 110], [20, 108], [30, 110], [50, 90]]), []);
  // 골 90(20번)·92(40번): 목선은 올라가므로 마지막 골 92 가 기준. 종가 = 150 - i 이므로 59번 봉(91)에서 처음 벗어난다
  const base = [[0, 80], [10, 100], [20, 90], [30, 110], [40, 92], [50, 100], [70, 80]];
  eq('머리어깨형', hs(base), [['headShoulders', 59, 92, [10, 30, 50]]]); eq('역머리어깨형', hs(flip(base)), [['invHeadShoulders', 59, 108, [10, 30, 50]]]);
  // 확인되기 전에 62번 봉에서 머리(110) 위인 112 로 올라간 모양은 깨진 것이다
  const broken = [[0, 80], [10, 100], [20, 90], [30, 110], [40, 92], [50, 100], [56, 97], [62, 112], [80, 80]], held = broken.map((p) => (p[0] === 62 ? [62, 109] : p));
  eq('머리 위로 다시 오르면 버림', [hs(broken), hs(flip(broken))], [[], []]);
  check('머리 아래에 머물면 그대로', hs(held).length === 1 && hs(flip(held)).length === 1, JSON.stringify([hs(held), hs(flip(held))]));
  // 골 80·92 로 가파르게 올라가는 목선: 늘린 선(59번 봉에서 103.4)은 이미 가격 위에 있다. 마지막 골 92 를 깨기 전에는 확인이 아니다
  const steep = [[0, 70], [10, 100], [20, 80], [30, 110], [40, 92], [50, 100], [57, 93], [90, 105]];
  eq('가파른 목선: 마지막 골이 남아 있으면 아님', [hs(steep), hs(flip(steep))], [[], []]);
  // 골 95·85 로 내려가는 목선: 선(i) = 105 - i/2, 종가 = 150 - i. i > 90 에서 처음 아래 → 91번 봉, 그때 선은 59.5
  const down = [[0, 80], [10, 100], [20, 95], [30, 110], [40, 85], [50, 100], [95, 55]];
  eq('내려가는 목선은 늘린 선으로 봄', [hs(down), hs(flip(down))], [[['headShoulders', 91, 59.5, [10, 30, 50]]], [['invHeadShoulders', 91, 140.5, [10, 30, 50]]]]);
  // 높이 규칙. 머리는 두 어깨보다 모두 2% 넘게 높고, 어깨끼리는 4% 안이어야 한다
  eq('머리가 어깨보다 1%만 높으면 아님', [hs([[0, 80], [10, 100], [20, 90], [30, 101], [40, 92], [50, 100], [70, 80]]), hs(flip([[0, 80], [10, 100], [20, 90], [30, 101], [40, 92], [50, 100], [70, 80]]))], [[], []]);
  { const one = [[0, 80], [10, 100], [20, 90], [30, 103], [40, 92], [50, 101.5], [75, 76.5]], two = one.map(([x, y]) => [x, x === 10 ? 101.5 : x === 50 ? 100 : y]); eq('한쪽 어깨보다만 높아도 아님', [one, two, flip(one), flip(two)].map(hs), [[], [], [], []]); }
  { const sh = (r) => [[0, 70], [10, 100], [20, 80], [30, 115], [40, 80], [50, r], [75, 65]]; eq('어깨 높이가 10% 다르면 아님', [hs(sh(90)), hs(flip(sh(90)))], [[], []]); check('어깨 높이가 3% 다른 것은 됨', hs(sh(97)).length === 1 && hs(flip(sh(97))).length === 1); }
  { const far = (g) => [[0, 80], [10, 100], [10 + g / 4, 90], [10 + g / 2, 110], [10 + (3 * g) / 4, 92], [10 + g, 100], [30 + g, 80]]; check('두 어깨가 148봉 떨어지면 되고 156봉이면 아님', hs(far(148)).length === 1 && hs(flip(far(148))).length === 1 && !hs(far(156)).length && !hs(flip(far(156))).length); }
  // 두 천장 뒤 113 으로 다시 올라(1% 넘음) 무너진 모양은 이중 천장이 아니다. 110.5 까지면 그대로 센다
  const again = (top) => { const p = [[0, 90], [10, 110], [20, 100], [30, 110], [36, 104], [42, top], [62, 90]], dt = (pts, id) => cp(pts).filter((e) => e[0] === id && e[3][0] === 10).length; return [dt(p, 'doubleTop'), dt(flip(p), 'doubleBottom')]; };
  eq('목선을 깨기 전에 천장(바닥)을 다시 넘으면 버림', [again(113), again(110.5)], [[0, 0], [1, 1]]);
  eq('40봉 뒤에 시작해도 같은 모양', cp([[0, 90], [50, 110], [60, 100], [70, 110], [90, 90]]).filter((e) => e[0] === 'doubleTop'), [['doubleTop', 81, 100, [50, 70]]]);
  { const near10 = (g) => [[0, 90], [10, 110], [10 + g / 2, 100], [10 + g, 110], [30 + g, 90]]; check('두 천장이 8봉 사이면 아님', !cp(near10(8)).some((e) => e[0] === 'doubleTop') && !cp(flip(near10(8))).some((e) => e[0] === 'doubleBottom') && cp(near10(10)).some((e) => e[0] === 'doubleTop')); }
  const r = P.regressionChannel(Array.from({ length: 12 }, (_, i) => 10 + 2 * i), 10); eq('회귀 채널', [r.from, r.slope, r.startValue, r.endValue, r.r2, r.slopePctPerBar], [2, 2, 14, 32, 1, 6.25]);
  eq('피보나치', P.fibLevels(200, 100).map((x) => x.price), [200, 176.4, 161.8, 150, 138.2, 121.4, 100]);
});

// 새 모양 셋은 위·아래가 거울처럼 같아야 하므로 뒤집은 값으로도 본다
section('삼각형·깃발·박스', () => {
  const ids = /^(triangle|flag|box)/, run = (c, d = 0) => P.chartPatterns(c.map((x) => x + d), c.map((x) => x - d), c).filter((e) => ids.test(e.id)).map((e) => [e.id, e.i, e.level, e.points, e.dir]), mir = (c) => c.map((x) => 220 - x);
  const both = (name, c, want, d = 0) => { eq(name, run(c, d), want ? [[`${want[0]}Up`, want[1], want[2], want[3], 1]] : []); eq(`${name}(뒤집음)`, run(mir(c), d), want ? [[`${want[0]}Down`, want[1], 220 - want[2], want[3], -1]] : []); };
  // 고점 120(10)·114(30) → 위 선 123 - 0.3i, 저점 90(20)·92(40) → 아래 선 88 + 0.1i. 40번 뒤 종가는 52 + i. 52 + i > 123 - 0.3i 는 i > 54.6 부터
  const tri = (rest, b = 114) => line([[0, 110], [10, 120], [20, 90], [30, b], [40, 92], ...rest]);
  both('수렴 삼각형 돌파', tri([[80, 132]]), ['triangle', 55, 106.5, [10, 20, 30, 40]]);
  both('저점이 확정되기(45번) 전에 벗어나면 버림', tri([[80, 292]]), null);
  { const up2 = line([[0, 110], [10, 120], [20, 90], [30, 121], [40, 110], [60, 140]]); eq('고점이 높아지면 좁아져도 삼각형이 아님', [up2, mir(up2)].map((c) => run(c).filter((e) => /^tri/.test(e[0]))), [[], []]); }
  // 폭 31 → 25(81%): 거의 좁아지지 않음(위 선 121 - 0.1i)
  both('폭이 덜 줄면 아님', tri([[80, 132]], 118), null);
  // 100·101 을 오가다(ATR 1) 다섯 봉에 120 까지 오르고(깃대: 28번 100 → 34번 120), 0.5씩 내려가다 43번에 123
  const flag = (rest, last = 123) => [...Array.from({ length: 30 }, (_, i) => 100 + (i % 2)), 104, 108, 112, 116, 120, ...rest, last], drift = (n, step) => Array.from({ length: n }, (_, i) => 120 - step * (i + 1));
  both('깃발형', flag(drift(8, 0.5)), ['flag', 43, 119.5, [28, 34]]);
  both('네 봉만 쉬면 아님', flag(drift(4, 0.5)), null); both('스물한 봉을 쉬면 아님', flag(drift(21, 0.2)), null); both('스무 봉은 됨', flag(drift(20, 0.2)), ['flag', 55, 119.8, [28, 34]]);
  both('절반 넘게 되돌리면 아님', flag(drift(8, 1.3)), null); both('쉬는 동안 종가가 올라가면 아님', flag([115, 115.5, 116, 116.5, 117, 117.5]), null);
  // 100~105 를 20봉마다 오가는 값에 고가·저가를 1씩 벌림: ATR 2, 폭 99~106 = 7 ≤ 10. 50번 고점은 55번 봉에서 확정된다
  const wave = (n, last, amp = 0.5) => [...Array.from({ length: n }, (_, i) => 100 + amp * (i % 20 < 10 ? i % 20 : 20 - (i % 20))), last];
  both('박스권 돌파', [...wave(56, 108), 110], ['box', 56, 106, [16, 55]], 1); both('둘째 고점이 확정되기 전이면 아님', wave(55, 108), null, 1); both('폭 안에 있으면 아님', wave(56, 105.9), null, 1);
  both('둘째 고점이 확정되기 전에 반대쪽으로 벗어나도 아님', wave(55, 90), null, 1);
  both('같은 박스를 다시 세지 않음', [...wave(56, 106.5), 104, 108.5], ['box', 56, 106, [16, 55]], 1);
  both('폭이 ATR 의 5배를 넘으면 아님', wave(56, 130, 1), null, 1);   // 폭 99~111 = 12, ATR 2 남짓
  // 위 wave 의 박스에는 고점 둘(30·50번)과 저점 둘(20·40번)뿐이다. 설명도 '두 번 이상'이어야 한다
  check('박스 설명이 규칙과 같음', /두 번 이상/.test(P.CHART_SHAPES.boxUp.desc) && P.swingPoints(wave(56, 108), wave(56, 108)).highs.filter((x) => x.i >= 16 && x.knownAt < 56).length === 2);
  check('모양마다 이름·방향·설명이 있음', Object.values(P.CHART_SHAPES).every((d) => d.name && d.desc && (d.dir === 1 || d.dir === -1)));
});

// ---------------------------------------------------------------- 사건
section('사건', () => {
  // 교과서에서 보는 방향
  const up = ['goldenCross', 'maCross20_60Up', 'priceAboveMa20', 'ema20Pullback', 'macdCrossUp', 'rsiOversoldExit', 'rsiBullDiv', 'bbUpperBreak', 'bbLowerReentry', 'high52w', 'breakout20', 'volumeBreakout', 'gapUp', 'supertrendUp'];
  const dn = ['deadCross', 'maCross20_60Down', 'priceBelowMa20', 'macdCrossDown', 'rsiOverboughtExit', 'rsiBearDiv', 'bbLowerBreak', 'low52w', 'breakdown20', 'volumeSelloff', 'gapDown', 'supertrendDown'];
  for (const [id, d] of Object.entries(P.EVENT_DEFS)) check(`방향: ${id}`, d.dir === (up.includes(id) ? 1 : dn.includes(id) ? -1 : 0), String(d.dir));
  check('방향을 적은 사건이 빠짐없음', up.length + dn.length + 1 === Object.keys(P.EVENT_DEFS).length);
  // 100 에 가만히 있다가 마지막 봉만 크게
  const ids = (o, h, l, c, v, i) => P.detectEvents(o, h, l, c, v).filter((e) => e.i === i).map((e) => e.id), flat = (x, n = 300) => { const a = new Array(n).fill(100); a[n - 1] = x; return a; }, vol = flat(200);
  const u = ids(flat(101.5), flat(103.5), flat(101), flat(103), vol, 299), d = ids(flat(98.5), flat(99), flat(96.5), flat(97), vol, 299);
  const U = ['goldenCross', 'maCross20_60Up', 'priceAboveMa20', 'macdCrossUp', 'bbUpperBreak', 'breakout20', 'volumeBreakout', 'gapUp'], W = ['deadCross', 'maCross20_60Down', 'priceBelowMa20', 'macdCrossDown', 'bbLowerBreak', 'breakdown20', 'volumeSelloff', 'gapDown'];
  eq('위로 튐', [U.filter((x) => !u.includes(x)), W.filter((x) => u.includes(x))], [[], []]); eq('아래로 튐', [W.filter((x) => !d.includes(x)), U.filter((x) => d.includes(x))], [[], []]);
  eq('거래량 1.9배는 아님', ids(flat(101.5), flat(103.5), flat(101), flat(103), flat(190), 299).includes('volumeBreakout'), false); eq('1.9% 는 아님', ids(flat(101), flat(102), flat(100), flat(101.9), vol, 299).includes('volumeBreakout'), false);
  const at = (c, id) => P.detectEvents(c, c, c, c, c.map(() => 1)).filter((e) => e.id === id).map((e) => e.i);
  eq('돌파는 첫날만', [at([...new Array(60).fill(100), 103, 104, 105], 'breakout20'), at([...new Array(60).fill(100), 97, 96, 95], 'breakdown20')], [[60], [60]]);
  // 100 이 255봉, 그 뒤 99·100·98: 255번(99)은 앞 봉이 최저(100)와 같았던 자리라 이탈이 아니고, 새 저가를 깬 257번만 신저가
  eq('52주 신저가', at([...new Array(255).fill(100), 99, 100, 98], 'low52w').slice(-1), [257]); eq('52주 신고가', at([...new Array(255).fill(100), 101, 100, 102], 'high52w').slice(-1), [257]);
  const a = [...line([[0, 100], [20, 80]]), 90, 91], b = [...line([[0, 80], [20, 100]]), 90, 89];
  eq('RSI 복귀', [at(a, 'rsiOversoldExit'), at(b, 'rsiOverboughtExit'), at(a, 'rsiOverboughtExit')], [[21], [21], []]);
  // +3, -1 을 일곱 번 되풀이하면 14번 봉의 RSI 는 75. 이어 -1 씩 두 번이면 72.2 → 69.4 라서 16번 봉에서 70 아래로 내려온다(80 까지 오르지 않은 경우)
  const zig = [100]; for (let i = 1; i <= 14; i++) zig.push(zig[i - 1] + (i % 2 ? 3 : -1)); zig.push(zig[14] - 1, zig[14] - 2, zig[14] - 3);
  eq('RSI 70·30 기준', [at(zig, 'rsiOverboughtExit'), at(zig.map((x) => 250 - x), 'rsiOversoldExit')], [[16], [16]]);
  const far = [...line([[0, 200], [260, 330]]), 190, 180, 170]; eq('신저가·신고가는 첫날만', [at(far, 'low52w'), at(far.map((x) => 520 - x), 'high52w')], [[261], [261]]);
  const re = [...new Array(40).fill(0).map((_, i) => 100 + (i % 2)), 90, 89, 101, 100]; eq('볼린저 하단 이탈은 첫날만, 그 뒤 복귀', [at(re, 'bbLowerBreak'), at(re, 'bbLowerReentry')], [[40], [42]]);
  const t = line([[0, 100], [60, 160], [80, 100], [110, 170]]), st = I.supertrend(t, t, t, 10, 3).dir, turn = (x, y) => st.map((q, i) => (i && st[i - 1] === x && q === y ? i : 0)).filter(Boolean);
  eq('슈퍼트렌드 전환', [at(t, 'supertrendUp'), at(t, 'supertrendDown')], [turn(-1, 1), turn(1, -1)]); check('내림 전환은 꺾인 뒤, 오름 전환은 되돌린 뒤', turn(1, -1).length === 1 && turn(1, -1)[0] > 60 && turn(-1, 1).slice(-1)[0] > 80);
  const bl = line([[0, 100], [30, 130], [40, 118], [55, 133], [70, 110]]), div = (c) => P.detectEvents(c, c, c, c, c.map(() => 1)).filter((x) => /Div/.test(x.id)).map((x) => [x.id, x.i, x.at]);
  eq('다이버전스', [div(bl), div(bl.map((x) => 250 - x))], [[['rsiBearDiv', 60, 55]], [['rsiBullDiv', 60, 55]]]);
  // 둘째 저점이 더 낮아도 RSI 가 2 넘게 높아지지 않았으면 다이버전스가 아니다(여기서는 29.3 → 30.6)
  const weak = line([[0, 100], [20, 120], [30, 98], [40, 108], [50, 97.5], [65, 107.5]]), wr = I.rsi(weak, 14); check('전제: RSI 차이가 0~2', wr[50] > wr[30] && wr[50] - wr[30] < 2, String(wr[50] - wr[30]));
  eq('RSI 차이가 2 이하면 다이버전스 아님', [div(weak), div(weak.map((x) => 250 - x))], [[], []]);
  // 첫 저점의 RSI 가 45 아래(고점은 55 위)라야 한다. 저점의 자리(l)와 RSI 를 만드는 종가(c)를 따로 준다: 30번까지 +1, -down 을 되풀이하고 그 뒤 +1, -1
  { const lo = line([[0, 110], [30, 98], [40, 108], [50, 97], [70, 110]]), flat = lo.map(() => 120), mk = (down) => { const a = [100]; for (let i = 1; i < lo.length; i++) a.push(a[i - 1] + (i % 2 ? 1 : i <= 30 ? -down : -1)); return a; }, run = (down) => { const c = mk(down), m = c.map((x) => 250 - x), id = (h, l, q) => P.detectEvents(q, h, l, q, q.map(() => 1)).filter((x) => /Div/.test(x.id)).map((x) => x.id); return { r: I.rsi(c, 14), got: [id(flat, lo, c), id(lo.map((x) => 250 - x), flat.map((x) => 250 - x), m)] }; }, hi = run(1.15), low = run(1.6);
    check('전제: 첫 저점의 RSI 가 45 위(아래)이고 둘째는 2 넘게 높음', hi.r[30] > 45 && hi.r[50] > hi.r[30] + 2 && low.r[30] < 45 && low.r[50] > low.r[30] + 2, [hi.r[30], hi.r[50], low.r[30], low.r[50]].join());
    eq('첫 저점의 RSI 가 45 아래일 때만', [hi.got, low.got], [[[], []], [['rsiBullDiv'], ['rsiBearDiv']]]); }
  const alt = new Array(40).fill(0).map((_, i) => 100 + (i % 2)); eq('볼린저 돌파·이탈은 이어져도 첫날만', [at([...alt, 111, 121], 'bbUpperBreak'), at([...alt, 90, 80], 'bbLowerBreak')], [[40], [40]]);
  // 밴드 폭 수축: 흔들림이 줄곧 커지다 200번 봉부터 작아진다. 폭을 따로 구해, 앞 126봉의 최저가 된 첫 봉과 견준다
  const sq = Array.from({ length: 240 }, (_, i) => 100 + (i % 2 ? 1 : -1) * (i < 200 ? 1 + i * 0.01 : 0.2)), bw = sq.map((_, i) => { if (i < 19) return N; const w = sq.slice(i - 19, i + 1), m = S.mean(w); return (4 * Math.sqrt(S.mean(w.map((x) => (x - m) ** 2)))) / m; });
  let first = -1; for (let i = 146; i < 240 && first < 0; i++) if (bw[i] <= Math.min(...bw.slice(i - 125, i + 1))) first = i;
  check('밴드 폭 수축은 126봉 최저가 된 첫 봉', first > 200 && JSON.stringify(at(sq, 'bbSqueeze')) === JSON.stringify([first]), `${at(sq, 'bbSqueeze')} 기대 ${first}`);
});

section('사건 이름과 봉 간격', () => {
  const n = 80, c = [...new Array(n - 1).fill(100), 103], f = (step) => P.detectEvents(c, c, c, c, c.map(() => 1), Array.from({ length: n }, (_, i) => 1.7e9 + i * step)), name = (step, id) => f(step).find((e) => e.id === id).name;
  eq('일봉: 일', [name(86400, 'breakout20'), name(86400, 'priceAboveMa20')], ['20일 고가 돌파 마감', '종가가 20일선 상향 돌파']);
  eq('5분봉: 봉', [name(300, 'breakout20'), name(300, 'maCross20_60Up')], ['20봉 고가 돌파 마감', '20봉선이 60봉선 상향 돌파']);
  eq('주봉: 봉', name(604800, 'breakout20'), '20봉 고가 돌파 마감'); eq('시각을 모르면 일봉으로', P.isDailyBars(null), true);
  check('앞 봉·126봉은 어느 간격에서나 맞는 이름', /앞 봉 고가/.test(P.eventName('gapUp')) && /앞 봉 저가/.test(P.eventName('gapDown')) && /126봉/.test(P.eventName('bbSqueeze')));
  check('분봉 이름에 "일"로 잰 기간이 없음', Object.keys(P.EVENT_DEFS).every((id) => !/\d일|전일|개월/.test(P.eventName(id, false))));
});

// ---------------------------------------------------------------- 하루 첫 봉의 거래량이 빠진 분봉
section('첫 봉의 거래량이 0', () => {
  // 하루 7봉씩 6일. 값은 100 에서 봉마다 오르내리고 거래량은 1000, 하루의 첫 봉만 0
  const n = 42, day = Array.from({ length: n }, (_, i) => Math.floor(i / 7)), c = day.map((_, i) => 100 + (i % 2)), h = c.map((x) => x + 1), l = c.map((x) => x - 1), o = c.map((x, i) => (i ? c[i - 1] : 100)), v = day.map((_, i) => (i % 7 ? 1000 : 0)), t = day.map((d, i) => 1.7e9 + d * 86400 + (i % 7) * 3600);
  const vw = I.vwap(h, l, c, v, day), bad = (a, from) => a.findIndex((x, i) => i >= from && !Number.isFinite(x));
  check('VWAP: 거래량이 없던 첫 봉만 빈칸, 둘째 봉부터는 그 봉의 대표가', vw.every((x, i) => (i % 7 ? Number.isFinite(x) : Number.isNaN(x))) && near(vw[8], c[8]), vw.slice(6, 10).join());
  check('VWAP 띠도 같음', I.vwapBands(h, l, c, v, 2, day).upper.every((x, i) => Number.isFinite(x) === i % 7 > 0));
  eq('OBV·MFI·CMF 에 빈 값이 없음', [bad(I.obv(c, v), 0), bad(I.mfi(h, l, c, v, 14), 14), bad(I.cmf(h, l, c, v, 20), 19)], [-1, -1, -1]); eq('OBV: 거래량이 없는 봉은 더하지도 빼지도 않음', [I.obv(c, v)[6], I.obv(c, v)[7]], [0, 0]);
  const vp = I.volumeProfile(h, l, c, v, 0, n - 1, 8); check('매물대: 합이 거래량의 합, 첫 봉은 아무 칸에도 안 들어감', near(vp.vol.reduce((x, y) => x + y, 0), 36000) && Number.isFinite(vp.poc));
  // 마지막 봉이 3% 오르고 거래량은 1900: 적힌 거래량(1000)의 1.9배라 신호가 아니다. 0 까지 넣은 평균은 850 이라 2.2배로 잘못 잡힌다. 2100 이면 신호다
  const ev = (x) => { const C = c.slice(), V = v.slice(), k = n - 1; C[k] = C[k - 1] * 1.03; V[k] = x; return P.detectEvents(o, h.map((y, i) => Math.max(y, C[i])), l, C, V, t).filter((e) => e.i === k && e.id === 'volumeBreakout').length; };
  eq('거래량 신호: 빠진 봉 때문에 잘못 잡히지 않음', [ev(1900), ev(2100)], [0, 1]);
});

// ---------------------------------------------------------------- 지표(손계산)
section('지표', () => {
  const b = I.bollinger([10, 12], 2, 2); eq('%B·밴드 폭', [b.upper[1], b.lower[1], b.percentB[1], b.bandwidth[1]], [13, 9, 0.75, 400 / 11]);
  eq('CMF', I.cmf([10, 10, 12], [8, 8, 8], [9.5, 8.5, 11], [10, 20, 30], 2), [N, -5 / 30, 0.1]);
  eq('하이킨아시', I.heikinAshi([10, 12, 10], [14, 15, 11], [9, 11.8, 9], [13, 14, 10]), { o: [11.5, 11.5, 12.35], h: [14, 15, 12.35], l: [9, 11.5, 9], c: [11.5, 13.2, 10] });
  eq('PVT', I.pvt([10, 11, 9.9], [1, 100, 200]), [0, 10, -10]); eq('강도 지수', I.forceIndex([10, 11, 8.8], [1, 100, 100], 1), [N, 100, -220]);
  eq('매물대', I.volumeProfile([4, 20], [0, 5], [2, 10], [10, 20], 0, 1, 2), { lo: 0, hi: 20, step: 10, vol: [10 + 20 / 3, 40 / 3], poc: 5 });
  eq('매물대: 가장 낮은 값이 0 이 아닐 때', I.volumeProfile([14, 30], [10, 15], [12, 20], [10, 20], 0, 1, 2), { lo: 10, hi: 30, step: 10, vol: [10 + 20 / 3, 40 / 3], poc: 15 });
  // 칸 0~10~20~30. 1~29 에서 800 이 거래된 봉은 칸마다 9·10·9 에 비례(÷28), 25 한 값의 봉 100 은 그 칸에 모두, 5~15 의 봉 60 은 반씩
  eq('매물대: 겹친 길이에 비례, 값 하나뿐인 봉은 한 칸에', I.volumeProfile([30, 29, 25, 15], [0, 1, 25, 5], [5, 5, 25, 10], [0, 800, 100, 60], 0, 3, 3).vol, [(800 * 9) / 28 + 30, (800 * 10) / 28 + 30, (800 * 9) / 28 + 100]);
  eq('윌리엄스 AD: 갭이면 앞 종가까지 넣음', I.williamsAD([10, 14, 11], [10, 12, 9], [10, 13, 10]), [0, 3, 0]);
  eq('윌리엄스 AD: 내리는 갭', I.williamsAD([10, 8], [10, 6], [10, 7]), [0, -3]);
  eq('윌리엄스 AD', I.williamsAD([10, 12, 12.5], [10, 9, 10.5], [10, 12, 11]), [0, 3, 1.5]); eq('클링거 VF', I.klinger([10, 12, 11], [8, 9, 7], [9, 11, 9], [1, 100, 200]).vf, [N, 2000, -20000 / 7]);
  const s = I.stochRsi([10, 9, 8, 7, 8, 9, 8.5], 2, 4, 1, 1); eq('스토캐스틱 RSI', [s.fastK[5], s.fastK[6]], [100, 200 / 3]);
  // 피셔 변환: 2봉 창에서 줄곧 오르면 위치가 늘 0.5 → v 는 0.33 + 0.67·v 로 1 에 다가간다.
  // 0.33·(1 + 0.67 + … + 0.67^11) = 1 - 0.67^12 = 0.99182 라서 12번 봉에서 처음 0.99 를 넘고, 그때부터 0.999 를 넣는다
  const x = Array.from({ length: 16 }, (_, i) => i), got = I.fisher(x, x, 2).fisher; let v = 0, f = 0; const want = [N];
  for (let i = 1; i < 16; i++) { v = i >= 12 ? 0.999 : 1 - 0.67 ** i; f = Math.atanh(v) + f / 2; want.push(f); }
  eq('피셔 변환: 0.99 를 넘으면 0.999', got, want); eq('피셔 변환: 내림은 대칭', I.fisher(x.map((q) => -q), x.map((q) => -q), 2).fisher, want.map((q) => -q));
});

section('거래량이 없는 자산', () => {
  const rg = S.rng(3), n = 300, b = { t: [], o: [], h: [], l: [], c: [], v: new Array(n).fill(0) }; let px = 1;
  for (let i = 0; i < n; i++) { const o = px; px *= Math.exp(rg.normal() * 0.005); b.t.push(1.6e9 + i * 86400); b.o.push(o); b.c.push(px); b.h.push(Math.max(o, px) * 1.001); b.l.push(Math.min(o, px) * 0.999); }
  const none = (name, a) => check(`${name}: 빈 값`, a.length === n && a.every((x) => !Number.isFinite(x)), JSON.stringify(a.slice(-2))), { h, l, c, v } = b;
  none('MFI', I.mfi(h, l, c, v)); none('CMF', I.cmf(h, l, c, v)); none('OBV', I.obv(c, v)); none('A/D', I.adLine(h, l, c, v)); none('차이킨', I.chaikinOscillator(h, l, c, v)); none('강도 지수', I.forceIndex(c, v)); none('PVT', I.pvt(c, v));
  none('EMV', I.easeOfMovement(h, l, v)); none('NVI', I.volumeIndexes(c, v).nvi); none('클링거', I.klinger(h, l, c, v).kvo); check('매물대: 가장 많이 거래된 가격 없음', Number.isNaN(I.volumeProfile(h, l, c, v, 0, n - 1).poc));
  for (const id of ['mfi', 'cmf', 'obv', 'adl', 'chaikin', 'force', 'pvt', 'emv', 'klinger']) { const d = INDICATORS.find((x) => x.id === id), r = d.build(b, defaultParams(d)); check(`차트 지표 ${id}: 그릴 값이 없음`, r.series.length > 0 && r.series.every((s) => s.data.every((x) => !Number.isFinite(x)))); }
  for (const id of ['mfi', 'cmf', 'volr']) none(`지표 값 구간 ${id}`, FACTORS.find((x) => x.id === id).fn(b));
  check("조건식 'mfi(14) < 20' 이 한 번도 참이 아님", evalFormula('mfi(14) < 20', b).every((x) => !x));
  const obv = technicalLens(b).items.find((x) => /OBV/.test(x.label)); check('종합 판단: OBV 를 약세 근거로 세지 않음', obv.dir === null, JSON.stringify(obv));
  // 거래가 있던 때와 없던 때가 섞인 자료: 창 안에 거래가 하나도 없는 봉만 비운다
  // 거래량이 소수(가상자산)면 더하고 뺀 나머지가 0 이 되지 않으므로, 합이 아니라 거래가 있던 봉 수로 가린다
  const v2 = v.map((_, i) => (i < 100 ? 0.1 + (i % 7) * 0.3 : 0)), m = I.mfi(h, l, c, v2, 14), k = I.cmf(h, l, c, v2, 20);
  eq('MFI 는 113번 봉까지, CMF 는 118번 봉까지 값이 있음', [m.map((x, i) => (Number.isFinite(x) ? i : -1)).reduce((a, x) => Math.max(a, x)), k.map((x, i) => (Number.isFinite(x) ? i : -1)).reduce((a, x) => Math.max(a, x))], [112, 118]);
});

// ---------------------------------------------------------------- 신호 검증
// 따로 쓴 계산: 봉마다 "이 봉의 일간 수익률이 들어간 창이 몇 개인가"를 하나하나 세고, t 분포의 꼬리는 밀도를 잘게 더해 구한다
function slowStudy(c, idxs, hz) {
  const n = c.length, sel = idxs.filter((i) => i + hz < n), d = [], r = (i) => c[i + hz] / c[i] - 1; for (let j = 1; j < n; j++) d.push(Math.log(c[j] / c[j - 1]));
  const all = []; for (let i = 0; i + hz < n; i++) all.push(i);
  const md = d.reduce((a, b) => a + b, 0) / d.length; let s2 = 0;
  for (let j = 0; j < d.length; j++) { const inn = (i) => i <= j && j < i + hz, w = sel.filter(inn).length / sel.length - all.filter(inn).length / all.length; s2 += (w * (d[j] - md)) ** 2; }
  let k = 0, p = -1e9; for (const i of sel) if (i >= p + hz) { k++; p = i; }
  const avg = (a) => a.reduce((x, i) => x + r(i), 0) / a.length, diff = avg(sel) - avg(all);
  return { n: sel.length, nEff: k, mean: avg(sel), baseMean: avg(all), t: diff / Math.sqrt(s2) };
}
function slowT(t, df) {   // 1 - 2·∫(0→|t|) 밀도. 정규화 상수도 적분으로 구한다(x = √df·tan θ 로 바꾸면 밀도는 cos^(df-1) θ)
  const g = (a, b) => { const m = 4000, h = (b - a) / m; let s = 0; for (let i = 0; i <= m; i++) s += (i === 0 || i === m ? 1 : i % 2 ? 4 : 2) * Math.cos(a + i * h) ** (df - 1); return (s * h) / 3; };
  const th = Math.atan(Math.abs(t) / Math.sqrt(df)); return g(th, Math.PI / 2) / g(0, Math.PI / 2);
}
const garch = (seed, n, A = [0.1, 0.88, 0.03]) => {   // 변동성이 뭉치고 꼬리가 두꺼운 가격. 하루 수익률의 기대값은 늘 같다
  const r = S.rng(seed), c = [100]; let s2 = 1;
  for (let i = 1; i < n; i++) { let q = 0; for (let k = 0; k < 6; k++) q += r.normal() ** 2; const e = (r.normal() / Math.sqrt(q / 6)) * Math.sqrt(4 / 6); c.push(c[i - 1] * (1 + Math.max(-0.6, A[2] * Math.sqrt(s2) * e))); s2 = 1 - A[0] - A[1] + A[0] * s2 * e * e + A[1] * s2; }
  return c;
};
section('신호 검증', () => {
  // 손으로: 종가 100·110·99·108.9, 1봉 뒤, 신호 0·2. d = ln1.1, ln0.9, ln1.1, 가중치 w = 1/6, -1/3, 1/6.
  // 평균에서 벗어난 몫은 q, -2q, q (q = (ln1.1 - ln0.9)/3 = 0.0668902) → 표준오차² = 2·(q/6)² + (2q/3)²
  const dv = (Math.log(1.1) - Math.log(0.9)) / 3, se = Math.sqrt(2 * (dv / 6) ** 2 + ((2 * dv) / 3) ** 2), one = EV.signalStudy([100, 110, 99, 108.9], [0, 2], { horizons: [1], pre: 0, post: 1 }).rows[0];
  check('손계산: t = (0.1 - 0.0333333) ÷ 표준오차', near(one.t, (0.1 - 0.1 / 3) / se, 1e-10) && one.n === 2 && one.nEff === 2, `${one.t}`); check('신호 둘이면 자유도 1 인 t 분포', near(one.p, 1 - (2 / Math.PI) * Math.atan(one.t), 1e-9), `${one.p}`);
  check('신호가 하나뿐이면 t·p 를 내지 않음', [0].concat(EV.signalStudy([100, 110, 99, 108.9], [0], { horizons: [1] }).rows.map((r) => (Number.isFinite(r.t) || Number.isFinite(r.p) ? 1 : 0))).every((x) => x === 0));
  const up = Array.from({ length: 40 }, (_, i) => 100 + i), r5 = EV.signalStudy(up, [10, 11, 12, 20], { horizons: [5] }).rows[0];
  check('겹치는 신호도 평균에 다 넣고, 겹침 뺀 수는 따로 셈', r5.n === 4 && r5.nEff === 2 && near(r5.mean, (5 / 110 + 5 / 111 + 5 / 112 + 5 / 120) / 4), JSON.stringify([r5.n, r5.nEff, r5.mean]));
  const c = garch(11, 700), ix = []; for (let i = 30; i < 700; i++) if (c[i] < c[i - 10] * 0.97 || i % 37 === 0 || i === 699) ix.push(i);
  const es = EV.signalStudy(c, ix, { horizons: [1, 5, 20], pre: 10, post: 20 });
  for (const r of es.rows) { const w = slowStudy(c, ix, r.horizon); check(`따로 쓴 계산과 같음: ${r.horizon}봉`, r.n === w.n && r.nEff === w.nEff && near(r.mean, w.mean) && near(r.baseMean, w.baseMean) && near(r.t, w.t, 1e-8) && near(r.p, slowT(w.t, w.nEff - 1), 1e-7), JSON.stringify([r.t, w.t, r.p, slowT(w.t, w.nEff - 1)])); }
  for (const r of es.rows) { const q = es.path.find((x) => x.k === r.horizon); check(`표와 그래프가 같은 값: ${r.horizon}봉`, near(q.mean, r.mean, 1e-12) && near(q.base, r.baseMean, 1e-12) && q.n === r.n, JSON.stringify([q, r.mean, r.baseMean])); }
  { const q = es.path.find((x) => x.k === -3), v = []; for (let i = 3; i < 700; i++) v.push(c[i - 3] / c[i] - 1); check('신호 전 기준선: 모든 날의 3봉 전 값', near(q.base, S.mean(v), 1e-12)); }
  const ev2 = (a) => [...new Set(a)], ev = (minGap) => EV.signalStudy(up, [1, 6, 11, 12, 12, 17], { horizons: [1], minGap }).events;
  eq('최소 간격 0: 모두(같은 봉은 한 번)', ev(0), [1, 6, 11, 12, 17]); eq('최소 간격 5: 5봉 떨어진 신호는 셈', ev(5), [1, 6, 11, 17]); eq('최소 간격 6', ev(6), [1, 11, 17]);
  // 종가가 0 이하인 봉이 하나라도 있으면(원유 선물 -37.63) 수익률을 내지 않는다. 평균이 말이 안 되는 값이 되고 t 는 모두 빈 값이 된다
  { const oil = c.slice(); oil[300] = -37.63; const bad = EV.signalStudy(oil, ix, { horizons: [5] }), zero = EV.signalStudy([1, 0, 1, 2], [0, 2], { horizons: [1] });
    eq('종가가 0 이하면 수익률 없이 까닭만', [bad.error, bad.rows, bad.path, bad.events.length === ev2(ix).length, zero.error], ['nonpositive', [], [], true, 'nonpositive']); eq('지표 값 구간도', EV.factorQuantiles(c.map((_, i) => i), oil, 5, 5), { error: 'nonpositive' });
    eq('0 이하인 마지막 봉', [EV.lastNonPositive(oil), EV.lastNonPositive([1, 0, -1, 2]), EV.lastNonPositive(c)], [300, 2, -1]); check('모두 양수면 까닭이 없음', es.error === undefined); }
  for (const [t, df] of [[0.3, 4], [1.5, 1], [2.2, 9], [3.1, 29], [4.5, 300], [1.96, 2000]]) check(`t 분포 ${t}, 자유도 ${df}`, near(EV.tTwoSided(t, df), slowT(t, df), 1e-7), `${EV.tTwoSided(t, df)} ${slowT(t, df)}`);
  eq('t 분포: 0 이면 1, 자유도 0 이면 빈 값', [EV.tTwoSided(0, 5), EV.tTwoSided(2, 0)], [1, N]);
});

section('기간과 글', () => {
  const now = 1.8e9, Y = 365.25 * 86400, D = 86400, b = (t0, born) => ({ t: [t0, t0 + D], meta: { firstTradeDate: born } });
  eq('기간을 늘리면 봉이 더 나오나', [EV.hasOlder(b(now - 10 * Y + 2 * D, now - 25 * Y), '10y', now), EV.hasOlder(b(now - 5 * Y, now - 5 * Y), '10y', now), EV.hasOlder(b(now - 5 * Y + D, undefined), '5y', now), EV.hasOlder(b(now - 10 * Y + D, now - 10 * Y + D), '10y', now), EV.hasOlder(b(now - 40 * Y, now - 45 * Y), 'max', now)], [true, false, true, false, false]);
  const z = (yearsAgo) => ({ t: [now - 30 * Y, now - yearsAgo * Y, now], c: [5, -1, 5] });
  eq('0 이하인 날을 피하는 가장 긴 기간', [EV.cleanRange(z(6.6), '10y', now), EV.cleanRange(z(12), 'max', now), EV.cleanRange(z(6.6), 'max', now), EV.cleanRange(z(3), 'max', now), EV.cleanRange(z(3), '5y', now)], ['5y', '10y', '5y', null, null]);
  eq('p 를 글로', [0.2, 0.0004, N].map((p) => EV.pText(p)), ['0.200', '0.001 미만', '-']);
  // 75가지를 한꺼번에 검정하면 기준은 0.00067. 통과하지 못한 0.0008 이 '0.001 미만'으로만 보이면 까닭을 알 수 없다
  eq('여러 신호를 검정할 때는 자릿수를 늘림', [0.05 / 75, 0.0008, 0.0000012, 0.0123, N].map((p) => EV.pText(p, true)), ['0.00067', '0.00080', '0.00001 미만', '0.0123', '-']);
  eq('통과를 방향으로 나눔: 못한 쪽으로도 통과한다', EV.passSplit([{ p: 0.0001, diff: -0.1 }, { p: 0.0002, diff: 0.2 }, { p: 0.0001, diff: -0.3 }, { p: 0.04, diff: 0.5 }, { p: N, diff: 1 }], 0.001), { n: 3, up: 1, down: 2 });
});

section('거짓 양성', () => {
  // 예측할 것이 없지만 변동성이 뭉치는 가격 120개 × 1,500봉. 신호는 크게 움직인 날(5% 넘게).
  // 모든 날의 변동성이 같다고 보는 계산은 크게 부풀고, 쓰는 계산은 명목 5% 근처여야 한다.
  let runs = 0; const hit = { now5: 0, now1: 0, flat1: 0 };
  for (let s = 1; s <= 120; s++) {
    const c = garch(4000 + s, 1500), ix = []; for (let i = 1; i < c.length; i++) if (Math.abs(c[i] / c[i - 1] - 1) > 0.05) ix.push(i);
    const [a, b] = EV.signalStudy(c, ix, { horizons: [1, 5], pre: 0, post: 0 }).rows; if (b.nEff < 30) continue; runs++;
    if (a.p < 0.05) hit.now1++; if (b.p < 0.05) hit.now5++;
    const d = S.logReturns(c), B = d.length, se = S.std(d) * Math.sqrt(1 / a.n - 1 / B); if (Math.abs(a.diff / se) > 1.96) hit.flat1++;   // 1봉이면 Σw² = 1/n - 1/B
  }
  const pc = (x) => (100 * x) / runs;
  check('검사할 만한 가격이 충분함', runs >= 80, String(runs)); check('거짓 양성 비율 1봉 1~10%', pc(hit.now1) >= 1 && pc(hit.now1) <= 10, `${pc(hit.now1)}%`); check('거짓 양성 비율 5봉 1~10%', pc(hit.now5) >= 1 && pc(hit.now5) <= 10, `${pc(hit.now5)}%`);
  check('이 모의 실험은 변동성이 같다고 본 계산을 잡아낸다(12% 넘음)', pc(hit.flat1) > 12, `${pc(hit.flat1)}%`);
  out(`  참고: 거짓 양성 1봉 ${pc(hit.now1).toFixed(1)}%, 5봉 ${pc(hit.now5).toFixed(1)}%, 변동성이 같다고 보면 1봉 ${pc(hit.flat1).toFixed(1)}% (${runs}개)`);
});

// ---------------------------------------------------------------- 목표와 손절 가운데 어디에 먼저
section('먼저 닿은 쪽', () => {
  // 0번 봉이 신호, 1번 봉 시가 100 에 들어감. ATR 1, 손절 2배(98), 목표 3배(103), 세 봉까지. 줄: [시가, 고가, 저가, 종가]
  const mk = (rows) => { const r = [[100, 100, 100, 100], ...rows]; return { o: r.map((x) => x[0]), h: r.map((x) => x[1]), l: r.map((x) => x[2]), c: r.map((x) => x[3]) }; }, opt = (b, more) => ({ stopAtr: 2, targetAtr: 3, maxBars: 3, atr14: b.c.map(() => 1), ...more });
  const flat = [100, 101, 99, 100], one = (rows) => { const b = mk(rows), x = EV.firstTouch(b, [0], 1, opt(b)); return x.length ? [x[0].out, x[0].exit, x[0].r] : null; };
  const down = (rows) => { const b = mk(rows.map(([o, h, l, c]) => [200 - o, 200 - l, 200 - h, 200 - c])), x = EV.firstTouch(b, [0], -1, opt(b)); return x.length ? [x[0].out, x[0].exit, x[0].r] : null; };
  for (const [name, rows, want] of [['목표에 먼저', [flat, [101, 103.5, 99.5, 102], flat], ['target', 2, 1.5]], ['손절에 먼저', [flat, [100, 101, 97.5, 100], [104, 110, 104, 110]], ['stop', 2, -1]], ['한 봉에서 둘 다면 손절', [flat, [100, 104, 97, 103], flat], ['stop', 2, -1]],
    ['손절 아래로 갭이면 시가', [flat, [96, 105, 95, 104], flat], ['stop', 2, -2]], ['목표 위로 갭이면 시가', [flat, [105, 106, 97, 98], flat], ['target', 2, 2.5]], ['들어간 봉에서 바로 손절', [[100, 101, 97, 100], flat, flat], ['stop', 1, -1]], ['들어간 봉에서 바로 목표', [[100, 103, 99, 100], flat, flat], ['target', 1, 1.5]],
    ['끝까지 닿지 않으면 마지막 봉 종가', [flat, flat, [100, 102, 99, 101]], ['time', 3, 0.5]], ['볼 봉이 모자라면 결론이 났어도 뺌', [flat, [101, 103.5, 99.5, 102]], null], ['딱 닿아도 닿은 것', [flat, [100, 103, 99, 100], flat], ['target', 2, 1.5]]]) { eq(name, one(rows), want); eq(`${name}(파는 쪽)`, down(rows), want); }
  const long = mk(Array.from({ length: 12 }, () => flat)), ii = (a, more) => EV.firstTouch(long, a, 1, opt(long, more)).map((x) => [x.i, x.exit]);
  eq('거래 중에 나온 신호는 건너뛰고, 끝난 봉의 신호부터 다시', ii([4, 0, 2, 3, 5]), [[0, 3], [3, 6]]); eq('겹쳐도 세기', ii([0, 1, 2], { overlap: true }), [[0, 3], [1, 4], [2, 5]]);
  // 신호 봉 종가 100, 다음 봉 시가 101. ATR 은 신호 봉에서 1, 그 뒤 3 → 손절 99, 목표 104. 종가에 들어갔다고 치면 손절 98·목표 103, 다음 봉의 ATR 을 쓰면 손절 95·목표 110 이 된다
  { const at = (rows, dir) => { const b = mk(dir > 0 ? rows : rows.map(([o, h, l, c]) => [200 - o, 200 - l, 200 - h, 200 - c])); return EV.firstTouch(b, [0], dir, opt(b, { atr14: b.c.map((_, i) => (i ? 3 : 1)) })).map((x) => [x.out, x.exit, x.r]); }, go = [101, 102, 100, 101];
    for (const dir of [1, -1]) { const w = dir > 0 ? '사는 쪽' : '파는 쪽'; eq(`다음 봉 시가에 들어감: 103.5 는 목표가 아님(${w})`, at([go, [101, 103.5, 100, 102], [102, 102.5, 101, 102]], dir), [['time', 3, 0.5]]); eq(`신호 봉의 ATR 로 잰 손절 99(${w})`, at([go, [101, 102, 98.9, 100], go], dir), [['stop', 2, -1]]); eq(`신호 봉의 ATR 로 잰 목표 104(${w})`, at([go, [101, 104, 100, 103], go], dir), [['target', 2, 1.5]]); } }
  eq('ATR 이 없거나 0 이면 뺌', ii([0, 5], { atr14: long.c.map((_, i) => (i === 0 ? N : 0)) }), []);
});

section('한 종목의 시험 결과', () => {
  // 하루에 0.1 씩 오르는 값, 고가·저가 폭은 14번 봉까지 2, 그 뒤 4.8. ATR(14봉, 와일더)은 14번에서 2, 그 뒤 k 봉이면 2 + 2.8·(1 - (13/14)^k).
  // 손절(ATR 2배)에도 목표(3배)에도 닿지 않으므로 i + 1 번 시가에 들어가 i + 5 번 종가에 나온다: 손익 0.4 ÷ (2·ATR). 봉 사이는 이틀
  const n = 40, c = Array.from({ length: n }, (_, i) => 100 + 0.1 * i), w = (i) => (i <= 14 ? 1 : 2.4), b = { t: c.map((_, i) => i * 2 * 86400 + 3600), gmtoffset: 0, o: c, h: c.map((x, i) => x + w(i)), l: c.map((x, i) => x - w(i)), c, v: c.map(() => 1) };
  const rule = { kinds: ['ev'], stopAtr: 2, targetAtr: 3, maxBars: 5 }, got = EV.runAll(EV.touchSteps(b, rule)), atr = (i) => 2 + 2.8 * (1 - (13 / 14) ** (i - 14));
  eq('아무 날은 14번부터 다섯 봉마다, 끝까지 볼 봉이 있는 것만', [got.base[1].map((x) => x.day / 2 - 1), got.base[-1].length], [[14, 19, 24, 29, 34], 5]);
  eq('들어간 날과 나온 날', got.base[1].map((x) => [x.day, x.end]), [14, 19, 24, 29, 34].map((i) => [2 * (i + 1), 2 * (i + 5)]));
  eq('손익은 신호 봉의 ATR(14) 로 나눔', [got.base[1].map((x) => x.r), got.base[-1].map((x) => x.r)], [1, -1].map((d) => [14, 19, 24, 29, 34].map((i) => (d * 0.4) / (2 * atr(i)))));
  // 20번째 봉부터 값이 있는 '20일 고가 돌파'가 30번 봉에서 나오게 하면, 그 거래도 31번 봉 날짜에 들어간다
  const j = { ...b, o: c.slice(), h: b.h.slice(), l: b.l.slice(), c: c.slice() }; for (let i = 30; i < n; i++) { j.o[i] += 4; j.h[i] += 4; j.l[i] += 4; j.c[i] += 4; }
  eq('신호의 거래도 다음 봉 날짜', EV.runAll(EV.touchSteps(j, rule)).sig['ev:breakout20'].map((x) => x.day), [62]);
});

section('여러 종목 모으기', () => {
  const tr = (day, r, out = 'time', len = 5) => ({ day, end: day + len, out, r });
  // 손으로: 신호 둘(손익 1, 0)이 다른 토막에, 아무 날은 늘 0. 차이 0.5, 토막의 몫 ±0.25 → 분산 2·0.0625·(2/1) = 0.25, t = 1, 자유도 1 → p = 0.5
  const a = EV.poolTouches([{ sig: { k: [tr(0, 1, 'target'), tr(100, 0, 'stop')] }, base: { 1: [tr(0, 0), tr(200, 0)], [-1]: [] } }], 'k', 1, { blockDays: 30 });
  eq('손계산', [a.n, a.symbols, a.nEff, a.blocks, a.win, a.stop, a.time, a.diff, a.t, a.p], [2, 1, 2, 2, 0.5, 0.5, 0, 0.5, 1, 0.5]);
  // 신호 셋 나온 종목의 아무 날 평균 0.2(목표 먼저 절반), 하나 나온 종목은 -0.2(한 번도 없음) → 섞은 값 0.1, 37.5%
  const A = { sig: { k: [tr(0, 1), tr(50, 1), tr(100, 1)] }, base: { 1: [tr(0, 0.4, 'target'), tr(60, 0)] } }, B = { sig: { k: [tr(3, 1)], z: [] }, base: { 1: [tr(0, -0.2), tr(9, -0.2)] } }, ab = EV.poolTouches([A, B], 'k', 1);
  eq('아무 날은 신호 수만큼 무게를 줌', [ab.baseMean, ab.baseWin, ab.diff, ab.symbols], [0.1, 0.375, 0.9, 2]); eq('다른 종목이라도 같은 때면 하나', ab.nEff, 3);
  eq('나온 날에 들어간 것도 겹친 것', EV.poolTouches([{ ...A, sig: { k: [tr(0, 1), tr(5, 1)] } }], 'k', 1).nEff, 1);
  eq('신호가 없거나 한 번뿐이면', [EV.poolTouches([A, B], 'z', 1), Number.isFinite(EV.poolTouches([B], 'k', 1).p)], [null, false]);
  // 따로 쓴 계산과 견줌: 토막마다 (신호의 남은 몫 - 아무 날의 남은 몫)을 하나씩 더한다
  const r = S.rng(77), parts = [1, 2, 3].map((q) => ({ sig: { k: Array.from({ length: 10 * q }, () => tr(Math.floor(r() * 3000), r.normal())) }, base: { 1: Array.from({ length: 200 }, () => tr(Math.floor(r() * 3000), r.normal() + q * 0.1)) } })), got = EV.poolTouches(parts, 'k', 1, { blockDays: 45 });
  const all = parts.flatMap((p) => p.sig.k), nn = all.length, mb = parts.map((p) => S.mean(p.base[1].map((x) => x.r))), diff = S.mean(all.map((x) => x.r)) - parts.reduce((s, p, i) => s + (p.sig.k.length * mb[i]) / nn, 0); let v = 0, used = 0;
  for (let b = 0; b * 45 < 3000; b++) { const inn = (x) => x.day >= b * 45 && x.day < b * 45 + 45; let u = 0, any = 0; parts.forEach((p, i) => { for (const x of p.sig.k.filter(inn)) { u += (x.r - mb[i] - diff) / nn; any = 1; } const bb = p.base[1].filter(inn); u -= (p.sig.k.length / nn) * (bb.reduce((s, x) => s + x.r - mb[i], 0) / 200); }); v += u * u; used += any; }
  check('따로 쓴 계산과 같음', near(got.diff, diff) && near(got.t, diff / Math.sqrt((v * used) / (used - 1)), 1e-9) && got.blocks === used, JSON.stringify([got.diff, diff, got.t]));
  eq('같은 회사는 하나만', [EV.onePerCompany(['TSM', '2330.TW', 'GOOG', 'GOOGL', '005935.KS', '005930.KS', '00088K.KS', '000880.KS', '0193W0.KS', 'NVDA', '035420.KS', '035720.KS'].map((symbol) => ({ symbol })))].map((x) => [x.use.map((w) => w.symbol), x.same.map((w) => w.symbol)])[0],
    [['TSM', 'GOOG', '005935.KS', '00088K.KS', '0193W0.KS', 'NVDA', '035420.KS', '035720.KS'], ['2330.TW', 'GOOGL', '005930.KS', '000880.KS']]);
});

// 함께 움직이고 변동성이 뭉치는 가격 여러 개. 하루 수익률의 기대값은 늘 같다(예측할 것이 없음)
const panel = (seed, K, n) => {
  const r = S.rng(seed), fat = () => { let q = 0; for (let k = 0; k < 6; k++) q += r.normal() ** 2; return (r.normal() / Math.sqrt(q / 6)) * Math.sqrt(4 / 6); }, next = (s, e) => 0.02 + 0.1 * s * e * e + 0.88 * s; let g = 1;
  const out = Array.from({ length: K }, () => ({ t: [], o: [], h: [], l: [], c: [], v: [], p: 100, s: 1 }));
  for (let i = 0; i < n; i++) { const f = fat(), com = Math.sqrt(g) * f; g = next(g, f);
    for (const b of out) { const e = fat(), ret = Math.max(-0.4, 0.0004 + 0.011 * com + 0.013 * Math.sqrt(b.s) * e), o = b.p * (1 + 0.3 * ret + 0.003 * r.normal()), w = 0.006 * Math.sqrt(b.s) * o; b.s = next(b.s, e); b.p *= 1 + ret;
      b.t.push(Math.floor(i * 1.4) * 86400); b.o.push(o); b.c.push(b.p); b.h.push(Math.max(o, b.p) + w * Math.abs(r.normal())); b.l.push(Math.min(o, b.p) - w * Math.abs(r.normal())); b.v.push(1e6 * Math.exp(0.4 * r.normal() + 0.4 * Math.abs(e))); } }
  return out;
};
section('모아 검정: 거짓 양성', () => {
  let tests = 0, hit = 0, gap = 0; const defs = EV.signalDefs().filter((d) => d.dir);
  for (let s = 1; s <= 12; s++) { const parts = panel(s * 31, 6, 1500).map((b) => EV.runAll(EV.touchSteps(b, { stopAtr: 2, targetAtr: 3, maxBars: 10 })));
    for (const d of defs) { const x = EV.poolTouches(parts, d.key, d.dir, { blockDays: 15 }); if (!x || x.nEff < 30) continue; tests++; gap += x.diff; if (x.p < 0.05) hit++; } }
  const pc = (100 * hit) / tests; check('검정이 충분함', tests > 500, String(tests)); check('거짓 양성 비율 2~8%', pc >= 2 && pc <= 8, `${pc}%`); check('평균 차이는 0 근처', Math.abs(gap / tests) < 0.03, String(gap / tests));
  out(`  참고: 모아 검정 거짓 양성 ${pc.toFixed(1)}% (${tests}가지)`);
});

// ---------------------------------------------------------------- 신호 목록, 나눠 돌리기, 기계학습
section('신호 목록', () => {
  const [b] = panel(9, 1, 900), list = EV.runAll(EV.signalSteps(b)), want = [...P.detectEvents(b.o, b.h, b.l, b.c, b.v, b.t).map((e) => `ev:${e.id}@${e.i}`), ...P.candlePatterns(b.o, b.h, b.l, b.c).map((e) => `cd:${e.id}@${e.i}`), ...P.chartPatterns(b.h, b.l, b.c).map((e) => `cp:${e.id}@${e.i}`)];
  eq('찾은 것을 빠짐없이 나눠 담음', list.flatMap((d) => d.idxs.map((i) => `${d.key}@${i}`)).sort(), want.sort()); check('모든 신호에 이름·묶음', list.length === EV.signalDefs().length && list.every((d) => d.name && d.group));
  eq('시킨 묶음만', [...new Set(EV.runAll(EV.signalSteps(b, ['cp'])).map((d) => d.key.slice(0, 3)))], ['cp:']);
});
const wait = async (name, fn) => { try { await fn(); } catch (e) { check(`${name}: 예외`, false, String(e && e.message)); } };
await wait('나눠 돌리기', async () => {
  const gen = function* (n) { let s = 0; for (let i = 1; i <= n; i++) { s += i; yield i / n; } return s; }, seen = [];
  eq('끝까지 돌면 같은 답', [await EV.inChunks(gen(10), { budget: 0, onProgress: (v) => seen.push(v) }), EV.runAll(gen(10))], [55, 55]); eq('차례를 넘길 때마다 진행률', [seen.length, seen[9]], [10, 1]);
  let left = 4; const g = gen(1000); eq('멈추면 null', await EV.inChunks(g, { budget: 0, alive: () => left-- > 0 }), null); check('멈춘 뒤에는 더 돌지 않음', g.next().value === 5 / 1000);
  const [b] = panel(5, 1, 1300), cols = ML.buildFeatures(b), sm = ML.makeSamples(b, 5, ML.usableFeatures(b, cols).used, cols);
  for (const model of ['ridge', 'boost']) { const opt = { model, horizon: 5 }, vs = [], r = await EV.inChunks(ML.walkForwardSteps(sm, opt), { budget: 0, onProgress: (v) => vs.push(v) }); check(`${model}: 나눠 돌려도 같은 결과`, r.ok && JSON.stringify(r) === JSON.stringify(ML.walkForward(sm, opt))); check(`${model}: 진행률은 0~1 로 늘기만 함`, vs.length > 7 && vs.every((v, i) => v >= 0 && v <= 1 && (!i || v >= vs[i - 1] - 1e-12)), vs.slice(0, 5).join()); }
});
section('무작위 가격의 순위 상관', () => {
  // 화면은 "우연히 흔들리는 폭"을 1/√(유효 표본 - 1) 로 적는다. 5년치(1,260봉) 무작위 가격 40개의 표준편차와 견준다
  for (const [hz, n] of [[5, 1260], [20, 1260], [5, 2520]]) { const ic = []; let ch = 0; for (let s = 1; s <= 40; s++) { const [b] = panel(500 + s * 7, 1, n), cols = ML.buildFeatures(b), r = ML.walkForward(ML.makeSamples(b, hz, ML.usableFeatures(b, cols).used, cols), { horizon: hz }); ic.push(r.ic); ch = ML.chanceIc(r.nEff); }
    const q = S.std(ic) / ch; check(`${n}봉, ${hz}봉 뒤: 실제 폭과 0.7~1.35배 안`, q > 0.7 && q < 1.35, `${S.std(ic)} / ${ch}`); check(`${n}봉, ${hz}봉 뒤: 늘 0.04 라고 적으면 틀림`, S.std(ic) > 0.05, String(S.std(ic))); }
  eq('표본이 하나면 빈 값', [ML.chanceIc(1), ML.chanceIc(101)], [N, 0.1]);
});

// ---------------------------------------------------------------- 지표 값 구간
section('지표 값 구간', () => {
  const c = garch(21, 400), fw = (h) => c.map((x, i) => (i + h < 400 ? c[i + h] / x - 1 : N));
  const ok = EV.factorQuantiles(fw(5), c, 5, 5); check('뒤 수익률 그대로면 IC 1, 전체 평균은 모든 봉의 평균', near(ok.ic, 1) && near(ok.meanAll, S.mean(fw(5).slice(0, 395))) && ok.rows.every((r) => r.n === 79));
  eq('값이 모두 같으면', EV.factorQuantiles(c.map(() => 0), c, 5, 5), { error: 'flat' }); eq('값이 모자라면', [EV.factorQuantiles(c.map(() => N), c, 5, 5), EV.factorQuantiles(c.map((x, i) => (i < 49 ? x : N)), c, 5, 5)], [{ error: 'few' }, { error: 'few' }]);
  // 같은 값이 30% 인 지표를 10구간으로: 빈 구간이 생겨도 IC 와 전체 평균은 나온다
  const rg = S.rng(5), tie = EV.factorQuantiles(c.map(() => Math.max(0.3, rg())), c, 5, 10);
  check('같은 값이 많아 구간이 비어도 IC 는 냄', tie.rows.some((r) => r.n === 0 && Number.isNaN(r.mean) && Number.isNaN(r.lo)) && Number.isFinite(tie.ic) && Number.isFinite(tie.meanAll), JSON.stringify(tie.rows.map((r) => r.n)));
});

// ---------------------------------------------------------------- 끝난 봉만 쓰기
section('끝난 봉만', () => {
  const day = 86400, t0 = 1.75e9 - (1.75e9 % day) + 52200, mk = (reg) => ({ symbol: 'X', t: [0, 1, 2].map((k) => t0 + k * day), tRaw: [0, 1, 2].map((k) => t0 + k * day), o: [1, 2, 3], h: [1, 2, 3], l: [1, 2, 3], c: [1, 2, 3], v: [9, 9, 1], adj: [1, 2, 3], dividends: [{ t: t0, amount: 1 }], meta: { exchangeTimezoneName: 'America/New_York', currentTradingPeriod: { regular: reg } } });
  const b = mk({ start: t0 + 2 * day, end: t0 + 2 * day + 23400 }), open = EV.closedDaily(b, t0 + 2 * day + 3600), shut = EV.closedDaily(b, t0 + 2 * day + 23400 + 3600);
  eq('장중: 오늘 봉을 뺌', [open.bars.c, open.bars.v, open.bars.t.length, open.bars.tRaw.length, open.bars.adj.length, open.openT === b.t[2]], [[1, 2], [9, 9], 2, 2, 2, true]);
  check('원래 자료와 배당 기록은 그대로', b.c.length === 3 && open.bars.dividends.length === 1 && open.bars.symbol === 'X'); check('장이 끝난 뒤에는 그대로', shut.bars === b && shut.openT === null);
});

out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
