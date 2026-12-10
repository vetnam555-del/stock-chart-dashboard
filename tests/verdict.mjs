// 종합 판단의 규칙 검사: 항목마다 방향·문턱값·가중치를, 손으로 만든 자료와 손으로 구한 기대값으로 못 박는다.
// 기대값은 이 파일에서 따로 셈한 것이며 구현의 출력을 옮겨 적지 않았다. 실행: jsc -m tests/verdict.mjs
import * as A from '../web/js/lib/analysis.js';
import { lastClosedIndex } from '../web/js/lib/alerts.js';
import { loadAnalysis, loadEvidence, debateNotes, barNote, lensTag } from '../web/js/views/evidence.js';
import { supportResistance } from '../web/js/lib/patterns.js';
import { hold } from '../web/js/views/common.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const eq = (name, got, want) => { const x = JSON.stringify(got), y = JSON.stringify(want); check(name, x === y, `받음 ${x} 기대 ${y}`); };
const near = (name, a, b, e = 1e-9) => check(name, a === b || Math.abs(a - b) <= e, `받음 ${a} 기대 ${b}`);
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n')[0] : ''}`); } };

const DAY = 86400, T0 = Date.UTC(2025, 0, 1) / 1000, N = 400;
const bars = (c, v = c.map(() => 100)) => ({ t: c.map((_, i) => T0 + i * DAY), o: c.slice(), h: c.map((x) => x + 1), l: c.map((x) => x - 1), c, v });
const upC = Array.from({ length: N }, (_, i) => 100 + i), dnC = upC.slice().reverse(), up = bars(upC), dn = bars(dnC);
const find = (L, head) => L.items.find((i) => i.label.startsWith(head)), dirOf = (L, head) => { const x = find(L, head); return x ? x.dir : undefined; };

// ---------------------------------------------------------------- 기술 근거의 방향
section('기술 근거 방향', () => {
  const keys = ['종가와 20일', '종가와 60일', '종가와 120일', '종가와 200일', '이동평균 배열', '200일선 기울기', 'ADX(14)', '볼린저 밴드', '슈퍼트렌드', '일목균형표', 'OBV와 20일'];
  const u = A.technicalLens(up), d = A.technicalLens(dn);
  eq('날마다 1씩 오르는 시세: 모두 강세', keys.map((k) => dirOf(u, k)), keys.map(() => 1));
  eq('날마다 1씩 내리는 시세: 모두 약세', keys.map((k) => dirOf(d, k)), keys.map(() => -1));
  eq('RSI 100·0 은 한쪽으로 세지 않음', [find(u, 'RSI').dir, find(d, 'RSI').dir, find(u, 'RSI').value, find(d, 'RSI').value], [0, 0, '100', '0']);
  eq('1년 범위 안 위치', [dirOf(u, '최근 1년'), dirOf(d, '최근 1년')], [1, -1]);
  eq('200일선과의 거리 글(499 ÷ 399.5 − 1)', find(u, '종가와 200일').value, '24.9% (399.5)');
  eq('200일선 기울기 글(399.5 ÷ 379.5 − 1)', find(u, '200일선 기울기').value, '5.27%');
  // 움직임이 없는 종목: 같은 값은 강세도 약세도 아니다
  const f = A.technicalLens(bars(upC.map(() => 100)));
  eq('값이 그대로인 시세: 이동평균·기울기·배열·MACD·OBV 는 0', ['종가와 20일', '종가와 200일', '이동평균 배열', '200일선 기울기', 'MACD', 'OBV와 20일'].map((k) => dirOf(f, k)), [0, 0, 0, 0, 0, 0]);
  // 슈퍼트렌드는 한 번도 뒤집히지 않으면 처음 상태(상승)로 남는 지표라 뺀다
  check('값이 그대로인 시세: 강세·약세 근거가 하나도 없음', f.items.every((i) => !i.dir || i.label.startsWith('슈퍼트렌드')), JSON.stringify(f.items.filter((i) => i.dir)));
  check('값이 큰 종목은 소수점 없이, 작은 종목은 자세히', find(A.technicalLens(bars(upC.map((x) => x * 333.3))), '종가와 200일').value === '24.9% (133,153)' && /\(0\.\d{4,}\)/.test(find(A.technicalLens(bars(upC.map((x) => x * 0.00033))), '종가와 200일').value), find(A.technicalLens(bars(upC.map((x) => x * 333.3))), '종가와 200일').value);
  const t29 = A.technicalLens(bars(upC.slice(0, 29))), t30 = A.technicalLens(bars(upC.slice(0, 30))); check('30봉보다 짧으면 방향을 매기지 않음', t29.items.every((i) => i.dir === null && i.why === 'empty' && /봉 29개뿐/.test(i.note) && i.src) && Number.isNaN(t29.score) && t30.items.some((i) => i.dir !== null));
  eq('짧아도 항목 수는 늘 나오는 15개 그대로(자료 충실도가 부풀지 않게)', [t29.items.length, A.FIXED_TECH.length, t30.items.filter((i) => !/^(최근 신호|캔들 모양)/.test(i.label)).length], [15, 15, 15]);
  eq('이름도 긴 시세에서 나오는 것과 같음', A.FIXED_TECH.filter((x) => !A.technicalLens(bars(upC)).items.some((i) => i.label.replace(/^(최근 1년|받은 \d+봉).* 고저/, '1년 고저').replace(/^최근 1년\(\d+봉\)/, '1년') === x)), []);
  // RSI: 0.1% 씩 오르내리며 조금 더 오르는 시세 → 50~70 사이는 강세, 뒤집으면 약세
  const zig = (a, b) => { const c = [100]; for (let i = 1; i < 120; i++) c.push(c[i - 1] + (i % 2 ? a : -b)); return bars(c); };
  eq('RSI 60(오름 3 대 내림 2) → 강세, 40 → 약세', [dirOf(A.technicalLens(zig(3, 2)), 'RSI'), dirOf(A.technicalLens(zig(2, 3)), 'RSI')], [1, -1]);
  // ADX 20 미만이면 방향을 세지 않음: 같은 폭으로 오르내리기만 하는 시세
  const flat = A.technicalLens(zig(1, 1)); check('ADX 20 미만은 0', dirOf(flat, 'ADX') === 0 && /추세가 약함/.test(find(flat, 'ADX').note), find(flat, 'ADX').value);
});

// ---------------------------------------------------------------- 화면에 적는 글이 방향 표식과 맞는지
section('글과 방향', () => {
  const u = A.technicalLens(up), d = A.technicalLens(dn), val = (L, keys) => keys.map((k) => find(L, k).value), keys = ['슈퍼트렌드', '일목균형표', 'OBV와 20일', '이동평균 배열'];
  eq('오르는 시세의 글', val(u, keys), ['상승 추세', '구름 위', '평균 위(매집 쪽)', '정배열']);
  eq('내리는 시세의 글', val(d, keys), ['하락 추세', '구름 아래', '평균 아래(분산 쪽)', '역배열']);
  // 날마다 고가·저가가 1씩 오르고 하루 폭은 2: +DM 1, TR 2 → +DI 50, −DI 0, ADX 100
  eq('ADX 와 방향지수의 글', [find(u, 'ADX').value, find(d, 'ADX').value], ['ADX 100, +DI 50 / -DI 0', 'ADX 100, +DI 0 / -DI 50']);
  check('RSI 100 은 과열, 0 은 과매도라고 적음', /^과열/.test(find(u, 'RSI').note) && /^과매도/.test(find(d, 'RSI').note));
  const flat = new Array(60).fill(100), hi = find(A.technicalLens(bars([...flat, 110])), '볼린저'), lo = find(A.technicalLens(bars([...flat, 90])), '볼린저');
  eq('밴드 밖은 세지 않고 어느 쪽 밖인지 적음', [hi.dir, /^상단 밖/.test(hi.note), lo.dir, /^하단 밖/.test(lo.note)], [0, true, 0, true]);
  const ago = (tail) => { const i = A.technicalLens(bars([...flat, ...tail])).items.find((x) => /^최근 신호: .*20일선 상향 돌파/.test(x.label)); return i && i.value; };
  eq('신호가 몇 봉 전인지(5봉 안만)', [ago([110]), ago([110, 111, 112]), ago([110, 111, 112, 113, 114]), ago([110, 111, 112, 113, 114, 115])], ['0봉 전', '2봉 전', '4봉 전', undefined]);
  eq('지수와 이동평균의 거리 글(499 ÷ 399.5 − 1)', A.macroLens({ spx: upC }).items[0].value, '24.9%');
  // 날마다 ±s 로 오르내리는 시세(1년 365봉): 연 변동성은 s × √365 = 0.10, 0.29, 0.48, 0.96 쯤
  eq('변동성 단계', [0.005, 0.015, 0.025, 0.05].map((k) => { const c = [100]; for (let i = 1; i < N; i++) c.push(c[i - 1] * (1 + (i % 2 ? k : -k))); return A.riskLens(bars(c)).level; }), ['낮음', '보통', '높음', '매우 높음']);
});

// ---------------------------------------------------------------- MACD 막대의 글(korean-text-1)
section('MACD 막대', () => {
  const h = (...a) => A.macdNote(a);
  check('0 위에서 커짐', /0 위에서 커지는 중\(상승 힘이 강해짐\)/.test(h(1, 1.1, 1.2, 1.5)), h(1, 1.1, 1.2, 1.5));
  check('0 위에서 줄어듦', /0 위에서 줄어드는 중\(상승 힘이 약해짐\)/.test(h(2, 1.8, 1.5, 1.2)));
  check('0 아래에서 커짐(예전에는 "줄어드는 중")', /0 아래에서 커지는 중\(하락 힘이 강해짐\)/.test(h(-1, -1.2, -1.4, -2)), h(-1, -1.2, -1.4, -2));
  check('0 아래에서 줄어듦(예전에는 "커지는 중")', /0 아래에서 줄어드는 중\(하락 힘이 약해짐\)/.test(h(-2, -1.6, -1.4, -1)));
  check('3봉 사이에 부호가 바뀜', /0 위로 올라섬/.test(h(-1, 0.1, 0.2, 0.3)) && /0 아래로 내려감/.test(h(1, 0.5, -0.1, -0.2)));
  check('3봉 전과 견줌(그보다 앞은 보지 않음)', /커지는 중/.test(h(9, 1, 3, 3, 2)));
  check('값이 없거나 같으면 글을 쓰지 않음', h(NaN, 1, 1, 1) === '' && h(1, 1, 1, 1) === '' && h(1, 2) === '');
  // 실제 근거 줄에서도: 내리막이 가팔라지는 시세는 막대가 0 아래에서 커진다
  const c = Array.from({ length: 80 }, (_, i) => (i < 60 ? 200 : 200 - (i - 59) ** 2 * 0.3)), it = find(A.technicalLens(bars(c)), 'MACD');
  check('가팔라지는 내리막: 약세 표식과 글이 맞음', it.dir === -1 && /0 아래에서 커지는 중/.test(it.note), it.note);
});

// ---------------------------------------------------------------- 거래량 자료가 쓸 만한지(indicators-3, indicators-15)
section('거래량', () => {
  const vOf = (last, upDay) => { const c = upC.slice(), v = c.map(() => 100); v[N - 1] = last; if (!upDay) c[N - 1] = c[N - 2] - 1; return A.technicalLens(bars(c, v)); };
  // 300 ÷ ((19×100+300)/20 = 110) = 2.73배, 160 ÷ 103 = 1.553배, 150 ÷ 102.5 = 1.463배
  eq('1.5배를 넘을 때만 그날의 방향으로 셈', [dirOf(vOf(300, true), '거래량'), dirOf(vOf(300, false), '거래량'), dirOf(vOf(160, true), '거래량'), dirOf(vOf(150, true), '거래량')], [1, -1, 1, 0]);
  const zero = A.technicalLens(bars(upC, upC.map(() => 0))), full = A.technicalLens(up);
  eq('거래량이 모두 0: OBV·거래량은 자료 없음', ['OBV와 20일', '거래량'].map((k) => [dirOf(zero, k), find(zero, k).value, find(zero, k).why]), [[null, '자료 없음', 'empty'], [null, '자료 없음', 'empty']]);
  const score = (L) => A.lensScore(L.items.filter((i) => !/^OBV|^거래량/.test(i.label)));
  near('거래량이 모두 0: 점수는 두 항목을 뺀 점수와 같음', zero.score, score(full));
  const stop = upC.map((_, i) => (i < N - 20 ? 100 : 0)); eq('최근 20봉에서 거래량이 끊기면 자료 없음', A.volumeState(stop), { state: 'none', zero: 20, n: 60 });
  const holes = (k) => upC.map((_, i) => (i >= N - 60 && i < N - 60 + k ? 0 : 100));
  eq('60봉 가운데 20봉까지는 쓰고 21봉부터는 쓰지 않음', [A.volumeState(holes(20)).state, A.volumeState(holes(21)).state], ['ok', 'holes']);
  const hv = upC.map((_, i) => (i % 2 ? 100 : 0)), H = A.technicalLens(bars(upC, hv)), ob = find(H, 'OBV');
  check('절반이 0: 세지 않고 까닭을 적음', ob.dir === null && ob.why === 'skip' && /60봉 가운데 30봉/.test(ob.note) && dirOf(H, '거래량') === null, JSON.stringify(ob));
  // 거래량 신호도 함께 막는다: 마지막 봉에 거래량 10배와 +2% 넘는 상승
  const c2 = upC.slice(); c2[N - 1] = c2[N - 2] * 1.05; const v2 = hv.slice(); v2[N - 1] = 1000; const v3 = upC.map(() => 100); v3[N - 1] = 1000;
  check('절반이 0: "거래량 2배" 신호도 근거로 세지 않음', !find(A.technicalLens(bars(c2, v2)), '최근 신호: 거래량') && !!find(A.technicalLens(bars(c2, v3)), '최근 신호: 거래량'));
  const coin = { ...up, interval: '15m', meta: { instrumentType: 'CRYPTOCURRENCY' } };
  check('가상자산 분봉: 거래량 줄에 한계를 적음(일봉에는 적지 않음)', /출처 값이 자주 비거나/.test(find(A.technicalLens(coin), '거래량').note) && find(A.technicalLens({ ...coin, interval: '1d' }), '거래량').note === '' && find(A.technicalLens({ ...coin, interval: '1mo' }), 'OBV').note === '');
});

// ---------------------------------------------------------------- 같은 사실을 두 번 세지 않기(valuation-verdict-6)
section('묶음', () => {
  // 날마다 0.1 씩 내려 70.1 이 된 뒤(20일 평균은 약 71): 한 봉이 20일선을 위로 넘었다가(72.5) 다음 봉에 되돌아옴(69.9)
  const base = Array.from({ length: 300 }, (_, i) => 100 - i * 0.1);
  const undone = base.concat([72.5, 69.9]), once = base.concat([72.5]);
  const sig = (c) => A.technicalLens(bars(c)).items.filter((i) => i.label.startsWith('최근 신호')).map((i) => i.label.slice(7));
  check('넘은 것만 있으면 상향 돌파를 적음', sig(once).includes('종가가 20일선 상향 돌파'), sig(once).join('/'));
  check('되돌려진 돌파는 빼고 나중 신호만 남김', !sig(undone).includes('종가가 20일선 상향 돌파') && sig(undone).includes('종가가 20일선 하향 이탈'), sig(undone).join('/'));
  for (const c of [once, undone]) {
    const L = A.technicalLens(bars(c)), fam = L.items.filter((i) => i.group === 'trend'), cross = fam.filter((i) => i.label.startsWith('최근 신호'));
    near('추세 묶음(지표 + 교차 신호)의 가중치 합은 3', fam.reduce((s, i) => s + i.weight, 0), 3);
    check('교차 신호도 묶음에 들어 원래 가중치 1 이 줄어듦', cross.length >= 1 && cross.every((i) => i.weight < 0.35 && /이동평균|20일선|60일선|MACD|슈퍼트렌드|EMA20|크로스/.test(i.label)), cross.map((i) => `${i.label} ${i.weight}`).join('/'));
    eq('묶음의 셈', [L.trendGroup.nIndicators + L.trendGroup.nSignals, L.trendGroup.nSignals], [fam.length, cross.length]);
    const rest = L.items.filter((i) => i.label.startsWith('최근 신호') && !i.group); check('갭·돌파처럼 다른 사실은 1 그대로', rest.every((i) => i.weight === 1) && rest.length > 0, rest.map((i) => i.label).join('/'));
  }
  // 52주 신고가와 '1년 범위 안 위치'는 같은 사실: 둘을 합쳐 1
  const hi = bars(Array.from({ length: 420 }, (_, i) => (i < 419 ? 100 + (i % 2) : 104))), H = A.technicalLens(hi), s52 = find(H, '최근 신호: 52주'), rg = find(H, '최근 1년');
  check('신고가와 범위 안 위치를 합쳐 1', s52 && rg && s52.dir === 1 && rg.dir === 1 && Math.abs(s52.weight + rg.weight - 1) < 1e-9, JSON.stringify([s52, rg]));
  // 마지막 봉의 거래량 신호와 '거래량' 항목도 같은 사실
  // 날마다 1 씩 내려 102 가 된 뒤 3% 오름(20일선 아래라 다른 신호는 거의 없음)
  const c = Array.from({ length: 300 }, (_, i) => (i < 299 ? 400 - i : 105)), v = c.map((_, i) => (i < 299 ? 100 : 1000)), V = A.technicalLens(bars(c, v)), a1 = find(V, '거래량'), a2 = find(V, '최근 신호: 거래량');
  check('거래 실린 상승과 거래량 신호를 합쳐 1', a1.dir === 1 && a2 && Math.abs(a1.weight + a2.weight - 1) < 1e-9, JSON.stringify([a1, a2]));
  check('신호는 네 개까지만', sig(c.concat([112, 96, 118])).length <= 4);
});

// ---------------------------------------------------------------- 끝나지 않은 봉 빼기(ui-desktop-5)
section('끝난 봉', () => {
  const b = { ...up, symbol: 'X', adj: upC.slice(), dividends: [{ t: 1, amount: 1 }] }, k = A.cutBars(b, N - 1);
  eq('배열만 한 봉 짧아지고 나머지는 그대로', [k.c.length, k.t.length, k.adj.length, k.v.length, k.dividends.length, k.symbol, b.c.length], [N - 1, N - 1, N - 1, N - 1, 1, 'X', N]);
  for (const m of [0, 1, 20]) {   // 오늘 처음 거래된 종목: 끝난 봉이 하나도 없을 수 있다
    const few = A.cutBars(b, m), L = A.technicalLens(few), ck = A.investorChecklists({ ratios: null, fund: null, bars: few, price: 100, dcfPerShare: NaN, marketUp: null, financial: null });
    check(`끝난 봉 ${m}개여도 멈추지 않고 근거를 내지 않음`, L.items.every((i) => i.dir === null) && Number.isNaN(L.score) && ck.flatMap((c) => c.items).every((i) => i.pass === null), JSON.stringify(ck.flatMap((c) => c.items).filter((i) => i.pass !== null)));
  }
  check('더 길게 부르면 원래 것', A.cutBars(b, N) === b && A.cutBars(b, N + 5) === b);
  // 장이 열려 있는 동안: 오늘 봉(급등 + 거래량 폭증)은 근거에 들어가지 않는다
  const c = Array.from({ length: 300 }, (_, i) => (i < 299 ? 100 : 130)), v = c.map((_, i) => (i < 299 ? 100 : 5000)), day = { ...bars(c, v) }, start = day.t[299];
  day.meta = { currentTradingPeriod: { regular: { start, end: start + 6.5 * 3600 } } };
  const during = lastClosedIndex(day, '1d', start + 3600), afterClose = lastClosedIndex(day, '1d', start + 8 * 3600);
  const L1 = A.technicalLens(A.cutBars(day, during + 1)), L2 = A.technicalLens(A.cutBars(day, afterClose + 1));
  check('장중에는 어제 봉까지: 신호가 없음', during === 298 && !L1.items.some((i) => i.label.startsWith('최근 신호')));
  check('장이 끝나면 오늘 봉까지: 신호가 생김', afterClose === 299 && L2.items.some((i) => i.label.startsWith('최근 신호')));
});

// ---------------------------------------------------------------- 재무 근거의 문턱값과 가중치
const K = ['revGrowth', 'niGrowth', 'opMargin', 'roe', 'debtEquity', 'interestCover', 'fcfMargin', 'cashConv', 'per', 'fcfYield'];
const R = (a, x = {}) => ({ byKey: Object.fromEntries(K.map((k, i) => [k, a[i]])), sameCurrency: true, ...x });
const yr = (a) => a.map((value, i) => ({ date: `${2026 - a.length + i}-12-31`, value }));
const stm = (o) => ({ annual: Object.fromEntries(Object.entries(o).map(([k, a]) => [k, yr(a)])) });
section('재무 근거', () => {
  const dirs = (a, pio) => A.fundamentalLens(R(a), pio).items.map((i) => i.dir);
  eq('기준을 막 넘긴 값은 모두 강세', dirs([0.101, 0.101, 0.151, 0.151, 0.499, 5.01, 0.051, 1.01, 14.9, 0.051]), K.map(() => 1));
  eq('기준에 못 미친 값은 모두 약세', dirs([-0.001, -0.001, 0.049, 0.049, 1.501, 1.49, -0.001, 0.69, 40.1, 0.0149]), K.map(() => -1));
  eq('그 사이는 모두 0', dirs([0.099, 0.099, 0.149, 0.149, 0.501, 4.99, 0.049, 0.99, 15.1, 0.049]), K.map(() => 0));
  eq('경계값 자체는 0', dirs([0.1, 0, 0.15, 0.05, 0.5, 5, 0.05, 1, 15, 0.015]), K.map(() => 0));
  // 강세 7(가중치 1씩), 약세: 순이익 성장 1 + 현금 0.5 + PER 1 → (7 − 2.5) ÷ 9.5
  near('점수의 가중치', A.fundamentalLens(R([0.2, -0.1, 0.2, 0.2, 0.3, 6, 0.1, 0.5, 50, 0.06])).score, 4.5 / 9.5);
  eq('F 점수: 7점 이상·3점 이하, 7개 넘게 확인될 때만', [[7, 9], [3, 9], [4, 9], [6, 9], [6, 6], [7, 7]].map(([score, known]) => A.fundamentalLens(R(K.map(() => NaN)), { score, known }).items.pop().dir), [1, -1, 0, 0, null, 1]);
  check('값이 없으면 자료 없음', A.fundamentalLens(R(K.map(() => NaN))).items.every((i) => i.dir === null && i.value === '자료 없음' && i.why === 'empty'));
});
section('적자·자기자본·통화(valuation-verdict-10)', () => {
  const none = K.map(() => NaN), L = (x, fund) => A.fundamentalLens(R(none, x), null, { fund }), get = (l, h) => { const i = find(l, h); return [i.value, i.dir, i.why || '']; };
  const swing = L({ netIncome: -5 }, stm({ NetIncome: [3, 10, -5] })), still = L({ netIncome: -5 }, stm({ NetIncome: [3, -9, -5] })), back = L({ netIncome: 4 }, stm({ NetIncome: [3, -9, 4] }));
  eq('흑자 → 적자', get(swing, '순이익 성장률'), ['적자 전환', -1, '']); eq('적자 → 적자', get(still, '순이익 성장률'), ['적자 지속', -1, '']); eq('적자 → 흑자', get(back, '순이익 성장률'), ['흑자 전환', 1, '']);
  check('적자가 줄었는지도 적음', /적자는 줄었음/.test(find(still, '순이익 성장률').note) && /줄지 않았음/.test(find(L({ netIncome: -9 }, stm({ NetIncome: [-5, -9] })), '순이익 성장률').note));
  eq('적자: PER 은 약세, 현금흐름 비율은 세지 않음', [get(swing, 'PER'), get(swing, '영업현금흐름')], [['적자', -1, ''], ['적자', null, 'skip']]);
  const neg = L({ netIncome: 5, equity: -10 }, stm({ NetIncome: [3, 4] }));
  eq('자기자본이 0 이하: 차입금비율에서 한 번만 약세', [get(neg, '차입금비율'), get(neg, 'ROE')], [['자기자본이 0 이하', -1, ''], ['자기자본이 0 이하', null, 'skip']]);
  eq('통화가 다르면 자료 없음이 아니라 계산하지 않음', [get(L({ netIncome: 5, sameCurrency: false }), 'PER'), get(L({ netIncome: 5, sameCurrency: false }), 'FCF 수익률')], [['통화가 달라 계산하지 않음', null, 'skip'], ['통화가 달라 계산하지 않음', null, 'skip']]);
  eq('까닭을 모르면 자료 없음', get(L({ netIncome: 5 }, stm({ NetIncome: [3, 4] })), 'PER'), ['자료 없음', null, 'empty']);
  const d = A.debate([swing]); check('적자 항목은 약세 근거로 감', d.bear.some((i) => i.label === 'PER') && d.missing.length - d.skipped === d.missing.filter((i) => i.why === 'empty').length && d.skipped === 1, `${d.skipped}`);
});
section('차입금비율·부채비율, 금융업(valuation-verdict-11)', () => {
  const r = (liab, debt = 0.4) => { const x = R([0, 0, 0.1, 0.1, debt, 6, 0, 0.8, 20, 0.03]); x.byKey.liabEquity = liab; return A.fundamentalLens(x); };
  eq('부채비율이 있으면 둘이 반씩', [find(r(0.9), '차입금비율').weight, find(r(0.9), '부채비율').weight, dirOf(r(0.99), '부채비율'), dirOf(r(1.5), '부채비율'), dirOf(r(2.01), '부채비율')], [0.5, 0.5, 1, 0, -1]);
  check('부채비율이 없으면 줄을 만들지 않고 차입금비율을 1 로 셈', !find(r(undefined), '부채비율') && find(r(undefined), '차입금비율').weight === 1);
  const fin = { financial: true, reason: '금융업' }, vals = [0.2, 0.2, 0.3, 0.16, 1.35, 1.2, 0.4, 1.5, 10, 0.1];
  const bank = stm({ OperatingRevenue: [100], InterestIncome: [80], NetIncome: [10, 11] }), manager = stm({ OperatingRevenue: [100], GrossProfit: [50], CostOfRevenue: [50], EBIT: [30], OperatingIncome: [30], NetIncome: [10, 11] });
  const B = A.fundamentalLens(R(vals), null, { financial: fin, fund: bank }), M = A.fundamentalLens(R(vals), null, { financial: fin, fund: manager });
  eq('은행: 차입금비율·이자보상배율은 세지 않음(값은 보여 줌)', [find(B, '차입금비율').dir, find(B, '이자보상배율').dir, find(B, '차입금비율').value, find(B, '차입금비율').why, dirOf(B, '영업이익률')], [null, null, '135.0%', 'skip', 1]);
  eq('자산운용사처럼 일반 손익계산서를 쓰는 금융업: 그대로 셈', [dirOf(M, '차입금비율'), dirOf(M, '이자보상배율')], [0, -1]);
  check('금융업이 아니면 그대로', dirOf(A.fundamentalLens(R(vals), null, { fund: bank }), '이자보상배율') === -1);
  const ck = (fund) => { const l = A.investorChecklists({ ratios: R(vals), fund, financial: fin, price: 1 }); return l.flatMap((c) => c.items).filter((i) => /차입금비율|이자보상/.test(i.label)).map((i) => i.pass); };
  eq('점검표: 은행이면 세 줄 모두 ?, 자산운용사는 판정', [ck(bank), ck(manager)], [[null, null, null], [false, false, false]]);
});

// ---------------------------------------------------------------- 점검표: 기준을 막 채운 값과 막 못 채운 값
section('점검표', () => {
  const key = (o) => ({ byKey: { roe: 0.15, opMargin: 0.15, debtEquity: 0.8, interestCover: 5, fcfMargin: 0.01, per: 15, pbr: 1.5, currentRatio: 2, divYield: 0.01, niGrowth: 0.15, revGrowth: 0.01, cashConv: 1, ...o }, eps: 10, bvps: 40, netIncome: 1, equity: 1, sameCurrency: true });
  const q = (a) => ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((date, i) => ({ date, value: a[i] })), y2 = (a, b) => [{ date: '2024-12-31', value: a }, { date: '2025-12-31', value: b }];
  // 그레이엄 수 √(22.5 × 10 × 40) = 94.87
  const good = { ratios: key({}), fund: { annual: { NetIncome: yr([1, 2, 3]), DilutedEPS: y2(1, 1.25) }, quarterly: { DilutedEPS: q([1, 9, 9, 9, 1.25]) } }, bars: up, dcfPerShare: 112.5, price: 90, marketUp: true };
  const marks = (o) => Object.fromEntries(A.investorChecklists(o).map((s) => [s.id, s.items.map((i) => (i.pass === null ? '-' : i.pass ? 'O' : 'X')).join('')]));
  eq('기준을 막 채움', marks(good), { buffett: 'OOOOOOO', graham: 'OOOOOOO', lynch: 'OOOOO', trend: 'OOOOOOO', oneil: 'OOOXO' });
  const bad = { ratios: key({ roe: 0.149, opMargin: 0.149, debtEquity: 0.81, interestCover: 4.9, fcfMargin: -0.01, per: 15.1, pbr: 1.51, currentRatio: 1.99, divYield: 0, niGrowth: 0.09, revGrowth: -0.01, cashConv: 0.99 }),
    fund: { annual: { NetIncome: yr([1, -2, 3]), DilutedEPS: y2(1, 1.24) }, quarterly: { DilutedEPS: q([1, 1, 1, 1, 1.24]) } }, bars: dn, dcfPerShare: 124, price: 100, marketUp: false };
  eq('기준을 막 못 채움', marks(bad), { buffett: 'XXXXXXX', graham: 'XXXXXXX', lynch: 'XXXXX', trend: 'XXXXXXX', oneil: 'XXXXX' });
  const s = A.investorChecklists(bad)[0]; eq('충족·확인 셈', [s.passed, s.known], [0, 7]);
  // 20일 거래량이 60일 평균을 넘는 때: 최근 20봉 200, 그 앞 100 → 200 ÷ 133.3 = 1.5배
  const vb = bars(upC, upC.map((_, i) => (i >= N - 20 ? 200 : 100))); check('거래량 1.5배 → 충족', A.investorChecklists({ ...good, bars: vb }).find((c) => c.id === 'oneil').items[3].pass === true);
  const pick = (o, id, re) => { const i = A.investorChecklists(o).find((c) => c.id === id).items.find((x) => re.test(x.label)); return [i.value, i.pass]; };
  // 적자: 이익에 기댄 조건은 못 채운 것이고, 현금흐름과 견주는 조건은 판정하지 않는다
  const loss = { ...good, ratios: { ...key({ per: NaN, niGrowth: NaN, cashConv: NaN, roe: -0.1 }), eps: -2, netIncome: -5 }, fund: { annual: { NetIncome: yr([3, 10, -5]) } } };
  eq('적자: PER·PER x PBR·그레이엄 수·PEG·성장률', [pick(loss, 'graham', /^PER 15/), pick(loss, 'graham', /PER x/), pick(loss, 'graham', /그레이엄 수/), pick(loss, 'lynch', /PEG/), pick(loss, 'lynch', /성장률 10/)], [['적자', false], ['적자', false], ['적자', false], ['적자', false], ['적자 전환', false]]);
  eq('적자: 영업현금흐름이 순이익 이상인지는 판정하지 않음', pick(loss, 'lynch', /영업현금/), ['적자라 비교하지 않음', null]);
  eq('이익이 줄면 PEG 는 못 채움', pick({ ...good, ratios: key({ niGrowth: -0.1 }) }, 'lynch', /PEG/), ['이익이 늘지 않음', false]);
  eq('흑자 전환이면 PEG·성장률은 판정하지 않음', [pick({ ...good, ratios: key({ niGrowth: NaN }), fund: { annual: { NetIncome: yr([3, -1, 5]) } } }, 'lynch', /PEG/)[1], pick({ ...good, ratios: key({ niGrowth: NaN }), fund: { annual: { NetIncome: yr([3, -1, 5]) } } }, 'lynch', /성장률 10/)], [null, ['흑자 전환', null]]);
  const negEq = { ...good, ratios: { ...key({ roe: NaN, pbr: NaN, debtEquity: NaN }), bvps: -4, equity: -10 } };
  eq('자기자본이 0 이하: ROE·PBR·그레이엄 수·차입금비율은 못 채움', [pick(negEq, 'buffett', /ROE/), pick(negEq, 'graham', /PBR 1/), pick(negEq, 'graham', /그레이엄 수/), pick(negEq, 'buffett', /차입금/)], [1, 2, 3, 4].map(() => ['자기자본이 0 이하', false]));
  eq('통화가 다르면 판정하지 않음', [pick({ ...good, ratios: { ...key({ per: NaN, pbr: NaN }), sameCurrency: false } }, 'graham', /^PER 15/), pick({ ...good, ratios: { ...key({ per: NaN, pbr: NaN }), sameCurrency: false } }, 'graham', /그레이엄 수/)], [['통화가 달라 계산하지 않음', null], ['통화가 달라 계산하지 않음', null]]);
  eq('정말 없는 값은 자료 없음', pick({ ...good, ratios: key({ currentRatio: NaN }) }, 'graham', /유동/), ['자료 없음', null]);
});
section('1년 전 분기(valuation-verdict-15)', () => {
  const P = (o) => Object.entries(o).map(([date, value]) => ({ date, value }));
  near('다섯 분기가 다 있으면 같은 분기와 견줌', A.yearAgo(P({ '2025-09-30': 2, '2025-12-31': 9, '2026-03-31': 9, '2026-06-30': 9, '2026-09-30': 3 })).g, 0.5);
  // 2026-03-31 이 빠짐: 끝에서 다섯째는 2025-06-30(값 1)이라 예전 계산은 +200%, 바른 값은 2025-09-30 과 견준 +50%
  near('한 분기가 빠져도 날짜로 찾음', A.yearAgo(P({ '2025-06-30': 1, '2025-09-30': 2, '2025-12-31': 9, '2026-06-30': 9, '2026-09-30': 3 })).g, 0.5);
  const miss = A.yearAgo(P({ '2025-03-31': 1, '2025-06-30': 1, '2025-12-31': 9, '2026-03-31': 9, '2026-06-30': 9, '2026-09-30': 3 })); check('1년 전 분기가 없으면 계산하지 않음', Number.isNaN(miss.g) && /1년 전 자료 없음/.test(miss.why));
  near('결산일이 며칠 다른 52·53주 회계연도도 찾음(364일)', A.yearAgo(P({ '2025-09-27': 2, '2026-09-26': 3 })).g, 0.5);
  check('순서가 뒤섞여 와도 같음', A.yearAgo(P({ '2026-09-30': 3, '2025-09-30': 2 })).g === 0.5);
  eq('적자가 끼면', [A.yearAgo(P({ '2025-09-30': -2, '2026-09-30': 3 })), A.yearAgo(P({ '2025-09-30': -2, '2026-09-30': -3 }))].map((x) => [Number.isNaN(x.g), !!x.loss]), [[true, false], [true, true]]);
  { const x = A.yearAgo(P({ '2025-09-30': 2, '2026-09-30': -1 })); eq('흑자 → 적자는 -150% 같은 숫자 대신 적자 전환(못 채움)', [Number.isNaN(x.g), x.why, x.loss], [true, '적자 전환', true]); }
  // 희석 주당순이익이 비어 있으면 순이익 ÷ 주식 수: 100 ÷ 50 = 2, 120 ÷ 40 = 3
  const f = { quarterly: { NetIncome: P({ '2025-09-30': 100, '2026-09-30': 120 }), OrdinarySharesNumber: P({ '2025-09-30': 50, '2026-09-30': 40 }) } }, e = A.epsSeries(f, 'quarterly');
  eq('주당순이익을 다시 셈', [e.rebuilt, e.points.map((p) => p.value)], [true, [2, 3]]);
  // 두 날짜 사이에 2:1 분할: 앞의 주식 수 50 은 지금 기준 100 → 1
  eq('그 뒤의 액면분할을 반영', A.epsSeries(f, 'quarterly', [{ t: Date.UTC(2026, 0, 5) / 1000, num: 2, den: 1 }]).points.map((p) => p.value), [1, 3]);
  eq('보고된 값이 있으면 그것을 씀', A.epsSeries({ quarterly: { ...f.quarterly, DilutedEPS: P({ '2026-09-30': 2.9 }) } }, 'quarterly').rebuilt, false);
});

// ---------------------------------------------------------------- 뉴스 제목(valuation-verdict-7·8·16). 적은 값은 사람이 읽은 방향
section('뉴스 제목', () => {
  const H = {
    1: ['주가급등', '실적개선', '주가 급등', '삼성전자, 3분기 영업이익 10조원…역대 최대', 'SK하이닉스 사상 최대 분기 실적', '매출 사상 최대 기록', '영업손실 축소', '적자 폭 축소에 성공', '적자축소', '순손실 1조에서 2000억으로 감소', '흑자전환 성공', '재고 감소로 업황 개선', '부채 축소', '연체율 하락', '경기 침체 우려 완화', '파업 철회', '소송 취하',
      '목표가 12만원으로 상향', '목표주가 올려 잡은 증권사들', '목표가↑', '호실적에 주가 강세', '적자에도 주가 상승', '하락세 멈춰', '외국인 순매수 전환', '매출 크게 늘었다', '낙폭 축소', '실적 예상치 상회', '비용 절감', '규제 완화', 'LG에너지솔루션, 생산시설 15곳 중 13곳 가동 재개', '[특징주] LG엔솔, 공장 재가동…주가 6%↑', '우려 딛고 반등', '손실 줄었다', '애플, 기술주 약세 속 반등…목표주가 상향', '목표주가 20만→24만원', '매수세가 단기 과열 우려를 상쇄',
      'LG디스플레이, 3분기 적자→흑자 전환', '적자에서 흑자로 전환', '적자서 흑자로 전환', '영업손실 300억→흑자 전환', '급락→반등 성공', '공매도 잔고 급감', '위기 극복', '파산 위기 넘겼다', '상장폐지 위기 모면', '리콜 취소', '과징금 취소', '소송 리스크 해소', '실적우려 완화', '침체우려 완화', '성장 둔화 우려 완화', '하락 압력 완화', '재고 자산 감소', '부채 비율 하락', '연체 잔액 감소', '차입금 의존도 낮춰', '최저가 대비 50% 상승', '상승 폭 확대', '수주 잔고 증가', '수주 줄이어', '신고가 경신', '외국인순매수 확대', '위험자산 강세', '위험자산 확대', '위험 자산 확대', '자사주 소각 결정',
      'Judge dismisses lawsuit against Meta', 'Ford swings to profit', 'Shares of Broadcom hit all-time high',
      'Nvidia stock surges to record high', 'Apple raises dividend', 'Analysts raise price target on Micron', 'Company beats estimates, raises full-year guidance', 'Tesla tops delivery expectations', 'Company narrows loss in third quarter', 'Losses shrink as costs fall', 'Shares move higher after results', 'Broadcom upgraded to buy', 'Inflation cools', 'Fears ease over chip demand', 'Stock rebounds despite weak outlook', 'FDA approval boosts Lilly weight-loss drug', 'Lower rates boost stocks', 'Lower inflation lifts stocks', 'Pared losses lift Nasdaq', 'Why Is Apple (AAPL) Up 5.8% Since Last Earnings Report?'],
    [-1]: ['영업손실 확대', '영업손실 300억원…전년보다 확대', '순손실 증가', '당기순손실 1조2000억으로 늘어', '적자 확대', '적자확대', '손실확대', '손실증가', '우려확대', '성장둔화', '성장 둔화', '매출성장둔화', '수주감소', '수주 급감', '흑자 감소', '실적악화', '적자전환', '순손실 1조로 확대', '3분기 실적 기대치 하회', '시장 기대 못 미쳐', '영업이익 전망치 밑돌아', '목표가 하향', '목표주가 8만원으로 낮췄다', '목표가 8만원→7만원으로 하향', '신용등급 하향', '반등 실패', '상승세 꺾여', '회복 지연', '개선되지 않아', '호실적에도 주가 하락', '실적 호조에도 급락', '재고 증가', '재고 급증', '공매도 급증', '연체율 상승', '비용 증가에 수익성 악화', '최대 낙폭 기록', '최대 과징금 부과', '주가 추락', '주가 2주 만에 최저치', '외국인 순매도', '유상증자 결정', '생산 중단', '하루 매출 줄었다', '경기 둔화 우려', '우려에 하락', '주가 장중 5.5% 급락', '삼성전자 목표주가 44만→23만원', '단기 위험 증가',
      '롯데케미칼 3분기 흑자→적자 전환', '흑자에서 적자로 전환', '흑자 200억→적자 50억', '상승→하락 전환', '적자→흑자 전환 실패', '재고 자산 증가', '재고자산 증가', '부채 비율 상승', '연체 잔액 증가', '차입금 의존도 상승', '흑자 규모 축소', '흑자 폭 축소', '흑자폭 축소', '상승 폭 축소', '상승 폭 줄여', '엔비디아, 상승분 모두 반납', '코스피 장중 상승폭 대부분 반납', '수주 규모 감소', '수주 잔고 감소', '성장 속도 둔화', '실적우려', '실적우려 확대', '침체우려 확대', '물가 상승 우려', '성장우려', '최고가 경신 실패', '52주 최고가 대비 40% 하락', '신고가보다 30% 하락', '하락 폭 확대', '하락폭 확대', '리콜 확대', '파업 확대', '파산 위기', '상승 가능성 낮다', '하락 가능성 커져', '매출원가 상승', '수출규제 강화', '외국인순매도 확대', '공매도 잔고 급증', '신용등급 강등', '시가총액 100조원 증발',
      'Intel slashes dividend', 'Short interest in Tesla rises', 'Stock hits 52-week low', 'Tesla is 30% off its all-time high as shares slide',
      'Shares plunge after earnings miss', 'Growth slows at cloud unit', 'Slowing growth weighs on Adobe', 'Net loss widens', 'Widening losses at Rivian', 'Company swings to a loss', 'Costs surge at Boeing', 'Stock falls despite earnings beat', 'Despite strong growth, shares tumble', 'Analyst lowers price target on Intel', 'Intel cuts 15,000 jobs', 'Company fails to beat estimates', 'Rally fades on Wall Street', 'Earnings fall short of expectations', 'Beaten-down chip stocks', 'Report raises concerns over accounting', 'Tech sell-off deepens', 'Stock slips', 'Shares crash 20%', 'Bitcoin dives', 'Palantir posts record loss', 'Guidance lowered for 2027', 'Stocks trade lower', 'Gains erased as yields spike', 'Nvidia Stock Has Lost About 45% Since Its October Record', 'Nvidia Stock Is Down More Than 40%'],
    0: ['실적최대', '외국인매도세', '반도체급등', '주주총회 개최', '금리 낮췄다', '한은, 기준금리 인하', '최대 5% 할인 행사', '여론조사 결과 발표', '설문 조사 결과', '주가급등락 주의', '급등락 장세', '재개발 사업 참여', '성장주 펀드 출시', '성장률 발표', '손실 없어', '부채 현황 공개', '가격 낮춰 출시', '연기금 포트폴리오 공개', '감소 우려에도 문제 없다', '하락 가능성 낮다', '침체 가능성 낮다', '하락 가능성 크지 않아', '암호학 거장 “비트코인 붕괴 가능성 낮아...한국 2031년 전환 목표, 늦어”', '52주 최고가 대비 현재 위치', '수출규제 발표',
      'A Deep Dive Into Nvidia Stock', "Let's dive into Tesla earnings", 'Why a rate cut matters', 'Top 5 stocks to watch', 'Is Apple the new Coca-Cola?', "Don't miss this event", 'Company cuts costs', 'Lilly weight-loss drug study', 'Best growth stocks for 2027', 'Apple Inc. (AAPL) stock price, news, quote and history', 'Samsung to invest 10 trillion won', 'Retailer promises lower prices', 'Company raises $5 billion in bonds', 'Does A Strong Dollar Hurt Apple Stock?', 'No recall planned'],
  };
  let n = 0; for (const [want, list] of Object.entries(H)) for (const t of list) { n++; const got = A.headlineTone(t); check(`제목 "${t}" → ${want}`, got === +want, `받음 ${got}`); }
  check('제목을 60개 넘게 검사', n >= 60, String(n));
  for (const t of ['ソフトバンクG株が一段高', '【アナリスト評価】ソフトバンク、目標株価285円に引上げ', 'SoftBank Group株価が15%急落', '台積電股價上漲', 'Акции выросли', '7203']) check(`읽지 못하는 제목은 중립이 아니라 null: ${t}`, A.headlineTone(t) === null, String(A.headlineTone(t)));
  check('한자가 섞인 한국어 제목은 읽음', A.headlineTone('美 증시 급락') === -1 && A.headlineTone('해킹發 생산 중단에 주가 급락') === -1);
});
section('뉴스 근거', () => {
  const now = 1.8e9, mk = (title, d, source = 'a') => ({ title, t: now - d * DAY, source }), one = (rows) => { const L = A.newsLens(rows, now); return [L.items[0].dir, L.pos, L.neg]; };
  const w = (t, k, d, src) => Array.from({ length: k }, (_, i) => mk(`${t} ${i}`, d, src));
  eq('2주 안의 기사만', one([...w('주가 급등', 5, 1), ...w('주가 급락', 20, 14.1)]), [1, 5, 0]);
  // 3일 안은 1, 그 밖은 0.5: (3×1 − 5×0.5) ÷ (3 + 2.5) = 0.0909 → 0 / 4건이면 (4 − 2.5) ÷ 6.5 = 0.23 → 강세
  eq('최근 사흘 기사는 두 배로 셈', [one([...w('주가 급등', 3, 1), ...w('주가 급락', 5, 5)])[0], one([...w('주가 급등', 4, 1), ...w('주가 급락', 5, 5)])[0]], [0, 1]);
  eq('점수 0.15 를 넘어야 방향을 냄', [one([...w('주가 급등', 3, 1), ...w('주주총회 개최', 17, 1)])[0], one([...w('주가 급등', 4, 1), ...w('주주총회 개최', 16, 1)])[0], one([...w('주가 급락', 4, 1), ...w('주주총회 개최', 16, 1)])[0]], [0, 1, -1]);
  const few = A.newsLens(w('주가 급등', 4, 1), now); check('4건이면 판단하지 않고 건수와 까닭을 적음', few.items[0].dir === null && few.items[0].why === 'skip' && /4건뿐이라 판단하지 않음/.test(few.items[0].note) && Number.isNaN(few.score), few.items[0].note);
  const thin = A.newsLens([...w('주가 급등', 2, 1), ...w('주주총회 개최', 4, 1)], now); check('방향이 나온 제목이 2건뿐이면 판단하지 않음', thin.items[0].dir === null && /2건뿐/.test(thin.items[0].note), thin.items[0].note);
  const ja = A.newsLens(w('ソフトバンク 急騰', 30, 1), now); check('일본어 기사만 있으면 중립이 아니라 읽지 못함', ja.items[0].dir === null && /읽지 못함/.test(ja.items[0].value) && ja.neutral === 0 && ja.unread === 30 && ja.rows.every((r) => r.tone === null), JSON.stringify(ja.items[0]));
  const none = A.newsLens([], now); eq('기사가 없으면 자료 없음', [none.items[0].value, none.items[0].dir, none.items[0].why], ['기사 없음', null, 'empty']);
  const same = A.newsLens([mk('주가 급등', 1, 'a'), mk('주가  급등', 1, 'b'), mk('다른 제목', 1, 'c')], now); check('같은 제목은 한 번만 셈', same.rows.length === 2 && same.pos === 1);
  const L = A.newsLens([...w('주가 급등', 4, 1), ...w('주가 급락', 1, 9)], now), d = (k) => { const x = new Date((now - k * DAY) * 1000); return `${x.getMonth() + 1}월 ${x.getDate()}일`; };
  check('몇 건을 언제부터 언제까지 보았는지 적음', L.items[0].note.includes(`${d(9)}~${d(1)} 제목 5건`) && L.source.includes('기사 5건, 매체 1곳'), L.items[0].note);
  eq('검색어: 최근 2주 조건을 붙이고 80자를 넘지 않음', [A.recentNewsQuery('삼성전자 주가'), A.recentNewsQuery('a'.repeat(100)).length, A.recentNewsQuery('x when:7d')], ['삼성전자 주가 when:14d', 80, 'x when:7d']);
  eq('검색어: 한글 이름의 일본 종목은 한국어 기사로', [A.tidyNewsQuery({ q: '토요타 株価', lang: 'ja' }), A.tidyNewsQuery({ q: 'SoftBank Group 株価', lang: 'ja' })], [{ q: '토요타 주가', lang: 'ko' }, { q: 'SoftBank Group 株価', lang: 'ja' }]);
});

// ---------------------------------------------------------------- 거시·위험·수량·맞세우기
section('거시', () => {
  const F = (x, k) => Array.from({ length: k }, () => x), v = (x, old = x) => A.macroLens({ vix: [...F(old, 10), x] }).items.map((i) => i.dir);
  eq('VIX 15 미만 강세, 25 초과 약세', [14.9, 15, 25, 25.1].map((x) => v(x)[0]), [1, 0, 0, -1]);
  eq('VIX 5일 변화 ±20%', [v(24.1, 20)[1], v(15.9, 20)[1], v(23.9, 20)[1], v(16.1, 20)[1]], [-1, 1, 0, 0]);
  // 여덟 값 가운데 20 보다 낮은 것은 10·15·12·11 네 개 → 50%
  check('VIX 자리: 이보다 낮았던 날의 비율', A.macroLens({ vix: [10, 20, 30, 40, 15, 12, 11, 20] }).items[0].value === '20 (1년 중 이보다 낮았던 날 50%)', A.macroLens({ vix: [10, 20, 30, 40, 15, 12, 11, 20] }).items[0].value);
  const m = (tnx, fx) => A.macroLens({ tnx: [...F(4, 25), tnx], fx: [...F(100, 25), fx] }).items.map((i) => i.dir);
  eq('금리 ±0.25%p, 달러 ±2%', [m(4.26, 102.1), m(3.74, 97.9), m(4.24, 101.9), m(3.76, 98.1)], [[-1, -1], [1, 1], [0, 0], [0, 0]]);
  eq('S&P 500 과 200일선, 해당 지수와 60일선', [A.macroLens({ spx: upC, local: dnC }).items.map((i) => i.dir), A.macroLens({ spx: dnC, local: upC }).items.map((i) => i.dir), A.macroLens({ spx: F(100, 250) }).items.map((i) => i.dir)], [[1, -1], [-1, 1], [0]]);
  // 주식에 맞춘 규칙이 맞지 않는 자산: 값은 보여 주되 세지 않는다
  eq('환율·금리·변동성 지수·원자재에는 맞지 않음', [['KRW=X', 'FX'], ['DX-Y.NYB', 'INDEX'], ['^TNX', 'INDEX'], ['^VIX', 'INDEX'], ['GC=F', 'FUT']].map(([a, b]) => A.macroUnfit(a, b) !== ''), [true, true, true, true, true]);
  eq('주식·가상자산·주가지수와 그 선물에는 맞음', [['AAPL', 'US'], ['005930.KS', 'KR'], ['BTC-USD', 'CRYPTO'], ['^GSPC', 'INDEX'], ['^KS11', 'INDEX'], ['ES=F', 'FUT']].map(([a, b]) => A.macroUnfit(a, b)), ['', '', '', '', '', '']);
  const off = A.macroLens({ spx: upC, fx: [...F(100, 25), 103], unfit: '까닭' }); eq('맞지 않으면 방향 없이 까닭을 적음', [off.items.map((i) => [i.dir, i.why, i.note]), Number.isNaN(off.score)], [[[null, 'skip', '까닭'], [null, 'skip', '까닭']], true]);
  const twin = A.macroLens({ spx: upC, local: upC, same: ['spx'] }); eq('보고 있는 종목과 같은 지수는 다시 세지 않음', twin.items.map((i) => i.dir), [null, 1]);
  const gone = A.macroLens({ spx: upC, failed: ['vix', 'tnx', 'fx', 'local'], localName: '코스피', fxName: '원/달러 환율' }); eq('받지 못한 것도 자리를 남김', [gone.items.length, gone.items.filter((i) => i.why === 'fail').map((i) => i.label), gone.score], [6, ['VIX(변동성 지수)', 'VIX 5일 변화', '미국 10년 금리 20일 변화', '원/달러 환율 20일 변화', '코스피의 60일선 대비 거리'], 1]);
  near('거시 가중치(S&P 1.5 강세, 금리 1 약세)', A.macroLens({ tnx: [...F(4, 25), 4.3], spx: upC }).score, 0.5 / 2.5);
});
section('달력 1년과 짧은 표본의 위험 값', () => {
  // 평일만 있는 시세: 1년이면 261봉 안팎. 옛날의 높은 값(1,000)은 13개월 전에 있어 1년 고점에 들지 않는다
  const day = 86400, t = []; for (let d = Date.UTC(2026, 11, 9) / 1000; t.length < 400; d -= day) { const w = new Date(d * 1000).getUTCDay(); if (w && w !== 6) t.unshift(d); }
  const cut = Date.UTC(2025, 11, 9) / 1000, c = t.map((x, i) => (x < cut - 30 * day ? 1000 : 100 + (i % 2))), b = { t, o: c, h: c.map((x) => x + 1), l: c.map((x) => x - 1), c, v: c.map(() => 1) }, rk = A.riskLens(b), inYear = t.filter((x) => x > cut).length;
  eq('수익률 수 = 1년 안의 봉 수(앞 종가 하나를 더 씀)', [rk.returns, rk.bars, rk.full, A.riskSpan(rk)], [inYear, inYear + 1, true, '최근 1년']); near('고점 대비는 1년 안의 장중 고가에서', rk.fromHigh, c[399] / 102 - 1);
  const head = (n) => A.riskLens({ ...b, ...Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, b[k].slice(-n)])) }), s5 = head(5), s21 = head(21), s60 = head(60);
  eq('5봉: 변동성·VaR 을 내지 않고 까닭을 줌', [s5.vol, s5.var95, s5.cvar95, s5.level, /4개뿐/.test(s5.volWhy), s5.full], [NaN, NaN, NaN, '확인 못 함', true, false]); check('수익률 20개부터 냄', s21.vol > 0 && s21.volWhy === '' && A.riskLens({ ...b, ...Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, b[k].slice(-20)])) }).volWhy !== '');
  eq('1년이 안 되면 받은 봉 수로 적음', A.riskSpan(s60), '받은 60봉');
  // 5분봉 하루치: 1년에 봉이 몇 개인지 알 수 없다
  const m = Array.from({ length: 70 }, (_, i) => Date.UTC(2026, 11, 9, 14, 30) / 1000 + i * 300), x = m.map((_, i) => 100 + (i % 3)), one = A.riskLens({ t: m, o: x, h: x, l: x, c: x, v: x }); check('분봉 하루치는 연으로 환산하지 않음', Number.isNaN(one.vol) && /장 하나/.test(one.volWhy), one.volWhy);
  // 베타: 지수의 두 배로 움직이면 2. 60일이 안 되면 내지 않는다
  const rnd = t.map((_, i) => Math.sin(i * 1.7) * 0.01), px = (k) => { const o = [100]; for (let i = 1; i < t.length; i++) o.push(o[i - 1] * (1 + k * rnd[i])); return { t, c: o, gmtoffset: 0 }; }, B = A.yearBeta(px(2), px(1)), sh = (y, n) => ({ ...y, t: y.t.slice(-n), c: y.c.slice(-n) });
  near('두 배로 움직이면 베타 2', B.beta, 2); eq('달력 1년', [B.betaN, B.betaFull, A.betaSpan(B)], [inYear, true, '최근 1년']);
  eq('함께 거래된 날 60일부터', [60, 61].map((n) => { const z = A.yearBeta(sh(px(2), n), px(1)); return [z.betaN, Number.isNaN(z.beta), A.betaSpan(z)]; }), [[59, true, '함께 거래된 59일'], [60, false, '함께 거래된 60일']]);
});
section('오래 멈춘 종목', () => {
  const day = 86400, end = Date.UTC(2026, 11, 9) / 1000, t = Array.from({ length: 300 }, (_, i) => end - (299 - i) * day), mk = (lastVol, at = null, vol = 1) => ({ t, v: t.map((x) => (x <= lastVol ? vol : 0)), meta: at === null ? {} : { regularMarketTime: at } }), now = end + 12 * 3600;
  eq('거래량이 끊긴 지 20일 넘음 / 20일까지는 휴장으로 봄', [21, 20, 0].map((n) => { const s = A.tradeStop(mk(end - n * day), null, now); return s && s.days; }), [21, null, null]);
  eq('봉은 어제까지 와도 마지막 체결이 1년 반 전이면 멈춘 것', A.tradeStop(mk(end, end - 600 * day), null, now).t, end - 600 * day);
  eq('지수·환율처럼 거래량이 늘 0이면 마지막 봉으로 봄', A.tradeStop(mk(end, null, 0), null, now), null);
  const bench = { t }; eq('비교 지수가 그 뒤로 6봉 움직였으면 멈춘 것, 5봉이면 아님', [6, 5].map((n) => !!A.tradeStop(mk(end - n * day), bench, now)), [true, false]); eq('빈 시세', A.tradeStop({ t: [], v: [] }), null);
  const L = (name, ...dirs) => ({ name, source: '', items: dirs.map((dir, i) => ({ label: `${i}`, dir, weight: 1, why: dir === null ? 'empty' : undefined })) }), d = A.debate([L('기술 지표', 1, 1, -1), L('재무', 1)], { stale: true });
  eq('멈춘 종목: 비율을 내지 않음', [d.verdict, d.bullShare, d.agreement], ['자료가 오래됨', NaN, NaN]);
  const thin = A.debate([L('기술 지표', null, null, null), L('뉴스', 1), L('거시·심리', 1, 1, -1)]); eq('기술·재무에 방향이 하나도 없으면 뉴스·거시만으로 우세를 말하지 않음', [thin.verdict, thin.bullShare, thin.coverage], ['근거 부족', NaN, 4 / 7]);
  const lost = { name: '뉴스', source: '', items: [{ label: 'n', dir: null, weight: 1, why: 'fail' }] }; eq('받지 못해 한 관점만 남음', [A.debate([L('기술 지표', 1, -1), lost]).only, A.debate([L('기술 지표', 1, -1), L('재무', 1), lost]).only, A.debate([L('기술 지표', 1, -1)]).only], ['기술 지표', '', '']);
});
section('거시 규칙이 뒤집히는 상품, 반올림한 0', () => {
  const inv = (type, ...names) => A.isInverse(type, ...names);
  eq('인버스로 가림', [inv('ETF', 'ProShares UltraPro Short QQQ'), inv('ETF', 'Samsung KODEX INVERSE ETF'), inv('ETF', 'x', 'KODEX 인버스'), inv('ETF', 'Direxion Daily Semiconductor Bear 3X Shares')], [true, true, true, true]);
  eq('단기채·회사 이름은 아님', [inv('ETF', 'iShares Short Treasury Bond ETF'), inv('EQUITY', 'Build-A-Bear Workshop, Inc.'), inv('ETF', 'Vanguard Short-Term Bond ETF'), inv('ETF', 'SPDR S&P 500 ETF Trust'), inv('', 'x')], [false, false, false, false, false]);
  const why = A.macroUnfit('SQQQ', 'US', { type: 'ETF', names: ['ProShares UltraPro Short QQQ'] }), L = A.macroLens({ vix: Array(30).fill(12), spx: upC, unfit: why }); check('인버스 ETF 에는 거시를 세지 않고 까닭을 적음', /인버스/.test(why) && L.items.length >= 2 && L.items.every((i) => i.dir === null && i.why === 'skip' && /인버스/.test(i.note)), why);
  eq('보통 종목은 그대로', A.macroUnfit('NVDA', 'US', { type: 'EQUITY', names: ['NVIDIA'] }), '');
  const flat = [...Array(60).fill(100), 99.99]; eq('-0.0% 로 적지 않음', A.macroLens({ local: flat, localName: '코스피' }).items[0].value, '0.0%');
});
section('장중의 꼬리표', () => {
  // 20일선이 오르고 종가가 그 언저리인 시세. 어제까지 거래량 100, 어제 50(평균의 절반), 오늘은 개장 직후라 1
  const n = 200, c = Array.from({ length: n }, (_, i) => 100 + i * 0.05), mk = (last2, last) => { const v = Array(n).fill(100); v[n - 2] = last2; v[n - 1] = last; return { o: c, h: c.map((x) => x + 0.1), l: c.map((x) => x - 0.1), c, v }; }, has = (b, o) => A.quickScan(b, o).tags.some((x) => x.text === '눌림 뒤 안정');
  eq('오늘 봉의 거래량이 아직 덜 찬 것을 안정으로 보지 않음', [has(mk(100, 1)), has(mk(100, 1), { closed: false }), has(mk(50, 1), { closed: false })], [true, false, true]); eq('끝났는지를 함께 돌려줌', [A.quickScan(mk(100, 1)).closed, A.quickScan(mk(100, 1), { closed: false }).closed], [true, false]);
});
section('위험·수량', () => {
  eq('셈 오차로 한 단위가 모자라지 않음: 5.7/5.6 에 100주 묶음, 1.1/1.0', [A.positionSize({ capital: 100000, riskPct: 0.01, entry: 5.7, stop: 5.6, lot: 100 }).qty, A.positionSize({ capital: 10000, riskPct: 0.01, entry: 1.1, stop: 1 }).qty], [10000, 1000]);
  const r = A.riskLens(up); near('ATR', r.atr, 2); near('ATR 비율', r.atrPct, 2 / 499); near('고점 대비(오름): 마지막 종가 499, 장중 고가 500', r.fromHigh, 499 / 500 - 1); check('고점 대비(내림)는 음수', A.riskLens(dn).fromHigh < -0.5);
  const L = A.riskLevels(up); eq('참고 가격선: 손절 −2 ATR, 목표 +3 ATR', [L.stop, L.target, L.rr], [495, 505, 1.5]);
  // 지지·저항이 여섯 곳을 넘어도 지금 값에 가장 가까운 것이 빠지지 않음: 60부터 5씩 높아지는 고점들을 만들고 마지막 값을 그 사이에 둔다
  const peaks = [95, 90, 85, 80, 75, 70, 65, 60], zz = []; for (let rep = 0; rep < 3; rep++) for (const p of peaks) for (let k = -7; k <= 7; k++) zz.push(p - Math.abs(k) * 1.5 - (rep && p <= 65 ? 0.01 : 0)); zz.push(57); const many = { h: zz.map((x) => x + 0.1), l: zz.map((x) => x - 0.1), c: zz }, RL = A.riskLevels(many), allSr = supportResistance(many.h, many.l, many.c, { maxLevels: 99 }).map((x) => x.price), up1 = Math.min(...allSr.filter((x) => x > 57));
  eq('가장 가까운 저항이 목록의 첫째', [allSr.length > 6, RL.resistances[0].price, RL.supports.length + RL.resistances.length], [true, up1, allSr.length]);
  // 위험 10,000 ÷ 700 = 14.28 → 14주, 손실 9,800
  eq('수량은 내림', A.positionSize({ capital: 1e6, riskPct: 0.01, entry: 10000, stop: 9300 }), { qty: 14, riskAmount: 10000, perShare: 700, value: 140000, share: 0.14, lossIfStopped: 9800 });
  eq('거래 단위 10주', A.positionSize({ capital: 1e6, riskPct: 0.01, entry: 10000, stop: 9300, lot: 10 }).qty, 10);
  eq('공매도(손절이 위)', A.positionSize({ capital: 1e6, riskPct: 0.01, entry: 9300, stop: 10000 }).qty, 14);
  // 여러 값에서 손절 손실이 한도를 넘지 않고, 한 단위를 더 사면 한도를 넘는다
  let over = 0, loose = 0, seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 4000; i++) { const lot = [1, 10, 0.001, 0.0001][i % 4], entry = 1 + rnd() * 1000, x = { capital: 1000 + rnd() * 1e6, riskPct: 0.001 + rnd() * 0.05, entry, stop: entry * (0.8 + rnd() * 0.19), lot }, p = A.positionSize(x); if (p.lossIfStopped > p.riskAmount * (1 + 1e-9)) over++; if ((p.qty + 1.01 * lot) * p.perShare <= p.riskAmount) loose++; }
  eq('무작위 4,000번: 한도를 넘는 수량도, 덜 쓴 수량도 없음', [over, loose], [0, 0]);
  // 딱 떨어지는 값: 100 ÷ 0.2 = 500, 10 ÷ 5 = 2, 100 ÷ 0.01 = 10,000
  eq('딱 떨어지는 값에서 한 단위 모자라지 않음', [[10000, 50.5, 50.3, 10], [10000, 50.5, 50.3, 1], [1000, 12.3, 7.3, 1], [10000, 100000.01, 100000, 1]].map(([capital, entry, stop, lot]) => A.positionSize({ capital, riskPct: 0.01, entry, stop, lot }).qty), [500, 500, 2, 10000]);
  near('0.1 단위: 0.3 ÷ 1 ÷ 0.1 = 3단위', A.positionSize({ capital: 30, riskPct: 0.01, entry: 10, stop: 9, lot: 0.1 }).qty, 0.3);
  // 센트와 천분율의 정수로 따로 셈한 답과 견줌: 자금 × 천분율 ÷ (10 × 차이(센트) × 단위)
  let off = 0; for (let i = 0; i < 5000; i++) { const capital = 1000 + Math.floor(rnd() * 1e6), pm = 1 + Math.floor(rnd() * 50), stop = 100 + Math.floor(rnd() * 100000), diff = 1 + Math.floor(rnd() * 2000), lot = [1, 10][i % 2], top = capital * pm, unit = 10 * diff * lot, want = ((top - (top % unit)) / unit) * lot; if (A.positionSize({ capital, riskPct: pm / 1000, entry: (stop + diff) / 100, stop: stop / 100, lot }).qty !== want) off++; }
  eq('무작위 5,000번: 정수로 따로 셈한 수량과 같음', off, 0);
});
section('맞세우기', () => {
  const it = (dir, weight, note = '', why) => ({ label: 'x', dir, weight, note, why });
  const d = A.debate([{ name: 'a', items: [it(1, 2), it(1, 1), it(0, 1, 'n')] }, { name: 'b', items: [it(-1, 1), it(null, 4, '', 'empty'), it(null, 1, '', 'skip')] }]);
  eq('셈', [d.bull.length, d.bear.length, d.mixed.length, d.missing.length, d.skipped, d.bullWeight, d.bearWeight, d.bullShare, d.agreement, d.verdict], [2, 1, 1, 2, 1, 3, 1, 0.75, 0.5, '강세 근거 우세']);
  near('점수: (2 − 1) ÷ (2 + 1 + 1)', A.lensScore([it(1, 2), it(-1, 1), it(null, 5), it(0, 1)]), 0.25);
  const v = (a, b) => A.debate([{ name: 'a', items: [it(1, a), it(-1, b)] }]).verdict; eq('문턱 65%·35%', [v(65, 35), v(64, 36), v(36, 64), v(35, 65)], ['강세 근거 우세', '혼조', '혼조', '약세 근거 우세']);
  check('방향이 하나도 없으면 근거 부족', A.debate([{ name: 'a', items: [it(0, 1)] }]).verdict === '근거 부족');
});
section('중립과 빠진 자료(valuation-verdict-18, ui-desktop-9)', () => {
  const it = (label, dir, note = '', why) => ({ label, value: 'v', dir, weight: 1, note, why });
  const d = A.debate([{ name: '기술', items: [it('가', 1), it('나(설명)', 0), it('다', 0, '글'), it('라(20일)', null, '', 'empty'), it('마', null, '', 'skip')] }]);
  eq('설명이 없는 중립도 셈: 강세 + 약세 + 중립 + 방향 없음 = 전체', [d.mixed.map((x) => x.label), d.bull.length + d.bear.length + d.mixed.length + d.missing.length, d.total], [['나(설명)', '다'], 5, 5]);
  eq('값이 빈 항목만 이름으로, 일부러 세지 않은 것은 빼고', A.dataGaps(d), { empty: ['라'], news: '' });
  const now = 1.8e9, rows = (k) => Array.from({ length: k }, (_, i) => ({ title: `주가 급등 ${i}`, t: now - DAY })), gap = (k) => { const L = A.newsLens(rows(k), now); return A.dataGaps(A.debate([L]), L); };
  eq('기사 0건', gap(0), { empty: [], news: '최근 2주 기사가 없음' });
  check('기사 3건은 없다고 하지 않고 적어서 판단하지 않았다고 함', gap(3).empty.length === 0 && /3건뿐이라 판단하지 않음/.test(gap(3).news), JSON.stringify(gap(3)));
  eq('기사가 넉넉하면 빠진 것 없음', gap(8), { empty: [], news: '' });
  const bank = A.fundamentalLens({ byKey: { roe: 0.1 } }, null, { financial: { financial: true, reason: '금융업' }, fund: { annual: { OperatingRevenue: [{ date: '2025-12-31', value: 100 }], InterestIncome: [{ date: '2025-12-31', value: 80 }] } } });
  eq('은행: 현금흐름·차입금 항목은 빠진 자료가 아님', A.dataGaps(A.debate([bank])).empty, ['매출 성장률', '순이익 성장률', '영업이익률', 'PER', '피오트로스키 F 점수']);
});
// ---------------------------------------------------------------- 줄마다 출처와 기준(features-vs-posts-3·4)
section('출처와 기준', () => {
  // T0 = 2025-01-01, 400일째 = 2026-02-04
  const T = A.technicalLens({ ...up, gmtoffset: 0 }), sig = (L) => L.items.find((i) => i.label.startsWith('최근 신호'));
  check('기술: 모든 줄에 출처와 마지막 종가 날짜', T.items.every((i) => i.src === '시세(Yahoo Finance)' && i.asOf && i.how) && T.asOf === '2026-02-04 종가까지' && find(T, 'RSI').asOf === '2026-02-04 종가까지', T.asOf);
  const flat = new Array(60).fill(100), S1 = sig(A.technicalLens(bars([...flat, 110, 111, 112])));   // 61번째 봉 = 2025-03-02
  eq('며칠 전 신호는 그 봉의 날짜', [S1.value, S1.asOf], ['2봉 전', '2025-03-02 봉']);
  eq('거래소 현지 날짜와 시각', [A.technicalLens({ ...up, t: up.t.map((x) => x + 20 * 3600), gmtoffset: 9 * 3600 }).asOf, A.technicalLens({ ...up, t: up.t.map((x) => x + 5 * 3600 + 1800), gmtoffset: 9 * 3600, interval: '15m' }).asOf], ['2026-02-05 종가까지', '2026-02-04 14:30 봉까지']);
  check('거래량이 없는 종목은 계산하지 않았다고 적음', /주지 않아/.test(find(A.technicalLens(bars(upC, upC.map(() => 0))), 'OBV').how));

  const basis = { per: '최근 12개월(2026-09-30까지)', debtEquity: '2026-09-30', roe: '최근 12개월(2026-09-30까지)', revGrowth: '연간' }, vals = [0.2, 0.2, 0.3, 0.2, 0.4, 6, NaN, 1.2, 20, 0.03];
  const ratios = { ...R(vals), items: K.map((key) => ({ key, basis: basis[key] || '최근 12개월', derived: key === 'opMargin' })) }, fund = stm({ TotalRevenue: [1, 2, 3], NetIncome: [1, 2, 3] });
  const F = A.fundamentalLens(ratios, { score: 8, known: 9, date: '2025-12-31', prevDate: '2024-12-31' }, { fund }), by = (h) => find(F, h);
  check('재무: 쓰지 않는 SEC를 출처로 적지 않음', !/SEC|EDGAR/.test(F.source + F.items.map((i) => i.src).join('')) && F.items.every((i) => /Yahoo Finance/.test(i.src) && i.how && i.showAsOf), F.source);
  eq('재무: 줄마다 회계 기간', ['PER', '차입금비율', '매출 성장률', '순이익 성장률', '피오트로스키', 'FCF 마진'].map((h) => by(h).asOf), ['최근 12개월(2026-09-30까지)', '2026-09-30 잔액', '연간(2024-12-31 → 2025-12-31)', '연간(2024-12-31 → 2025-12-31)', '연간(2024-12-31 → 2025-12-31)', '']);
  check('재무: 가장 최근 결산일', F.asOf === '가장 최근 결산일 2026-09-30', F.asOf);
  check('다시 계산한 값과 없는 값을 밝힘', /다시 계산해 씀/.test(by('영업이익률').how) && /값이 없어/.test(by('FCF 마진').how) && !/다시 계산/.test(by('ROE').how));
  const X = A.fundamentalLens(ratios, null, { fund, fx: { from: 'TWD', to: 'USD', rate: 0.03125, date: '2026-12-09' } });
  check('환율로 바꾼 것은 시가총액이 드는 배수에만 적음', /통화\(TWD\)/.test(find(X, 'PER').note) && /1 TWD = 0\.03125 USD\(2026-12-09 환율\)/.test(find(X, 'PER').how) && !/TWD/.test(find(X, 'ROE').note + find(X, 'ROE').how), find(X, 'PER').how);

  const M = A.macroLens({ vix: new Array(30).fill(20), spx: upC, at: { vix: '2026-12-09', spx: '2026-12-08' } });
  eq('거시: 지수마다 자기 날짜', [M.items.map((i) => i.asOf), M.asOf], [['2026-12-09 종가', '2026-12-09 종가', '2026-12-08 종가'], '2026-12-08~2026-12-09 종가까지']);
  const N1 = A.newsLens([{ title: '주가 급등', t: 1.8e9 - 5 * DAY }, { title: '주가 급락', t: 1.8e9 - DAY }], 1.8e9), nd = new Date((1.8e9 - DAY) * 1000);
  check('뉴스: 가장 최근 기사의 날짜', N1.items[0].asOf === `${nd.getFullYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}-${String(nd.getDate()).padStart(2, '0')} 기사까지`, N1.items[0].asOf);
  check('집계한 뒤에도 줄에 남음', A.debate([T, F, M]).bull.every((i) => i.src && i.how));
});
section('SEC 공시와 견주기', () => {
  const P = (date, value) => [{ date: '2020-12-31', value: 1 }, { date, value }], Y = (r, n, e, currency = 'USD') => ({ currency, annual: { TotalRevenue: P('2026-09-30', r), NetIncome: P('2026-09-30', n), StockholdersEquity: P('2026-09-30', e) } });
  const sec = { currency: 'USD', series: { revenue: P('2026-09-26', 100), netIncome: P('2026-09-26', -50), equity: P('2026-09-26', 200) } };
  const a = A.secCompare(Y(101.9, -50.9, 200), sec); eq('결산일이 나흘 달라도 같은 해, 2% 안이면 같음', [a.status, a.rows.length, a.rows[0].secDate, a.missed], ['same', 3, '2026-09-26', []]);
  const b = A.secCompare(Y(102.1, -40, 200), sec); eq('2% 넘으면 다름', [b.status, b.rows.map((r) => Math.round(r.diff * 1000) / 1000)], ['diff', [0.021, 0.2, 0]]);
  eq('한 항목만 2.1% 넘거나 3% 모자라도 다름', [A.secCompare(Y(102.1, -50, 200), sec).status, A.secCompare(Y(97, -50, 200), sec).status], ['diff', 'diff']);
  const old = Y(100, -50, 200); old.annual.TotalRevenue = P('2025-09-30', 100); const o = A.secCompare(old, { ...sec, series: { ...sec.series, revenue: P('2025-09-27', 100) } }); eq('한 해 묵은 항목은 최근 해의 값처럼 견주지 않음', [o.rows.map((r) => r.label), o.missed], [['순이익', '자기자본'], ['매출']]);
  const c = A.secCompare(Y(100, -50, 200, 'TWD'), sec); check('통화가 다르면 견주지 않음(같다고도 다르다고도 하지 않음)', c.status === 'none' && /통화가 다름/.test(c.why) && !c.rows.length);
  const d = A.secCompare(Y(100, -50, 200), { currency: 'USD', series: { revenue: P('2025-09-27', 100), netIncome: P('2026-09-26', -50) } }); eq('다른 해의 값과는 견주지 않고, 못 견준 항목을 남김', [d.status, d.rows.map((r) => r.label), d.missed], ['same', ['순이익'], ['매출', '자기자본']]);
  const at = (d) => A.secCompare(Y(100, -50, 200), { currency: 'USD', series: { revenue: P(d, 100), netIncome: P(d, -50), equity: P(d, 200) } }).rows.length;
  eq('결산일이 10일 다르면 같은 해, 11일 다르면 견주지 않음', [at('2026-09-20'), at('2026-10-10'), at('2026-09-19'), at('2026-10-11')], [3, 3, 0, 0]);
  eq('하나도 없으면 견주지 못함', A.secCompare(Y(1, 1, 1), { currency: 'USD', series: {} }).status, 'none');
});

// ---------------------------------------------------------------- 훑어보기(스캐너)
section('훑어보기', () => {
  const v = upC.map(() => 100); v[N - 1] = 300; const b = bars(upC.slice(), v); b.o[N - 1] = 499.5; const q = A.quickScan(b), tags = (x) => x.tags.map((t) => t.text), T = tags(q);
  // 종가 100..499: 이동평균은 마지막 k 개의 가운데 값 = 499 − (k−1)/2
  for (const [k, want] of [['chg', 499 / 498 - 1], ['vsMa20', 499 / 489.5 - 1], ['vsMa60', 499 / 469.5 - 1], ['vsMa200', 499 / 399.5 - 1], ['ret5', 499 / 494 - 1], ['ret20', 499 / 479 - 1], ['ret60', 499 / 439 - 1], ['volRatio', 300 / 110], ['pos52', (499 - 134) / (500 - 134)]]) near(`훑어보기 ${k}`, q[k], want);
  eq('오름 꼬리표', ['이평 정배열', '과열 주의', '신고가 근처', '갭 상승', '이평 역배열', '20일 저가 이탈', '갭 하락', '거래 실린 하락', '과매도'].map((x) => T.includes(x)), [true, true, true, true, false, false, false, false, false]);
  const d = bars(dnC.slice(), v.slice()); d.o[N - 1] = 99.5; const D = tags(A.quickScan(d));
  eq('내림 꼬리표', ['이평 역배열', '과매도', '신저가 근처', '갭 하락', '거래 실린 하락', '이평 정배열', '갭 상승', '과열 주의'].map((x) => D.includes(x)), [true, true, true, true, true, false, false, false]);
  const e = bars([...new Array(60).fill(100), 110], [...new Array(60).fill(100), 300]); check('거래 실린 돌파', tags(A.quickScan(e)).includes('거래 실린 돌파')); e.v[60] = 100; check('거래 없는 돌파', tags(A.quickScan(e)).includes('20일 고가 돌파') && !tags(A.quickScan(e)).includes('거래 실린 돌파'));
  check('20일 저가 이탈', tags(A.quickScan(bars([...new Array(60).fill(100), 90]))).includes('20일 저가 이탈'));
});

// ---------------------------------------------------------------- 자료 모으기 전체(가짜 서버). 받지 못한 것, ETF, 빠진 봉, 장중, 한글 이름, 같은 지수
class FakeNode { constructor() { this.childNodes = []; this.attrs = {}; } append(...k) { this.childNodes.push(...k); } setAttribute(k, v) { this.attrs[k] = v; } get text() { return this.childNodes.map((x) => x.text).join(''); } }
const loads = async () => {
  globalThis.Node = FakeNode; globalThis.document = { createElement: () => new FakeNode(), createTextNode: (text) => { const x = new FakeNode(); Object.defineProperty(x, 'text', { value: text }); return x; } };
  const realNow = Date.now, H = 3600, sec = (...a) => Date.UTC(...a) / 1000; let now = sec(2026, 11, 10, 0, 11), down = /^$/, calls = [];
  Date.now = () => now * 1000;
  // 시장마다 끝난 일봉: 평일만(가상자산은 날마다). open 은 세계시로 본 개장 시각(시), last 는 마지막 봉의 날짜
  const META = { US: { currency: 'USD', gmtoffset: -5 * H, exchangeTimezoneName: 'America/New_York', instrumentType: 'EQUITY' }, KR: { currency: 'KRW', gmtoffset: 9 * H, exchangeTimezoneName: 'Asia/Seoul', instrumentType: 'EQUITY' }, COIN: { currency: 'USD', gmtoffset: 0, exchangeTimezoneName: 'UTC', instrumentType: 'CRYPTOCURRENCY' } };
  const chart = (symbol, { mkt = 'US', f = (i) => 100 + i + 5 * Math.sin(i), last = sec(2026, 11, 9), drop = null, kind = null, name = symbol, tail = null } = {}) => {
    const open = { US: 14.5, KR: 0, COIN: 0 }[mkt] * H, len = { US: 6.5, KR: 6.5, COIN: 24 }[mkt] * H, t = []; for (let d = last; t.length < 420; d -= DAY) { const w = new Date(d * 1000).getUTCDay(); if ((mkt === 'COIN' || (w && w !== 6)) && d !== drop) t.unshift(d + open); }
    const c = t.map((_, i) => f(i)); if (tail) c[c.length - 1] = tail;
    return { symbol, interval: '1d', t, o: c.slice(), h: c.map((x) => x + 1), l: c.map((x) => x - 1), c, v: c.map((_, i) => 1000 + (i % 7)), adj: null, dividends: [], splits: [], gapBeforeLast: drop !== null, meta: { symbol, longName: name, ...META[mkt], ...(kind ? { instrumentType: kind } : {}), currentTradingPeriod: { regular: { start: last + open, end: last + open + len } } } };
  };
  const index = (i) => 5000 - i + 40 * Math.sin(i * 1.7), S = {}, put = (x) => { S[x.symbol] = x; };
  for (const s of ['^VIX', '^TNX', 'DX-Y.NYB', 'KRW=X']) put(chart(s, { f: (i) => 20 + Math.sin(i * 0.9), kind: 'INDEX' })); put(chart('^GSPC', { f: index, kind: 'INDEX' })); put(chart('^KS11', { mkt: 'KR', f: (i) => 2500 + 30 * Math.sin(i * 2.3), kind: 'INDEX' }));
  const yrs = (a) => a.map((value, i) => ({ date: `${2026 - a.length + i}-12-31`, value })), fund = { currency: 'USD', annual: { TotalRevenue: yrs([100, 120, 150]), NetIncome: yrs([10, 12, 15]), StockholdersEquity: yrs([50, 60, 70]), TotalDebt: yrs([20, 20, 20]), TotalAssets: yrs([100, 110, 120]), FreeCashFlow: yrs([9, 10, 11]), OperatingIncome: yrs([20, 22, 30]), OrdinarySharesNumber: yrs([10, 10, 10]) }, quarterly: {}, trailing: {} };
  const tone = Array.from({ length: 8 }, (_, i) => ({ title: `주가 급등 ${i}`, t: now - DAY, source: 'a' }));
  globalThis.fetch = (url) => { const [path, qs = ''] = url.replace('/api/', '').split('?'), q = Object.fromEntries(qs.split('&').map((x) => x.split('=').map(decodeURIComponent))), id = `${path} ${q.symbol || q.q || ''}`; calls.push(id);
    const body = down.test(id) ? null : path === 'chart' ? S[q.symbol] : path === 'news' ? { items: tone } : path === 'fundamentals' ? (/^(?:SPY|0193W0|NOFUND)/.test(q.symbol) ? null : fund) : path === 'kr/summary' ? { name: 'KB금융' } : path === 'us/summary' && /^(?:GOOG|AMD)$/.test(q.symbol) ? { marketCap: 5190, sector: 'Technology' } : null;
    return Promise.resolve({ ok: !!body, status: body ? 200 : /^fundamentals NOFUND/.test(id) ? 404 : 502, json: () => Promise.resolve(body || { error: { message: '받지 못함' } }) }); };
  const open = (symbol, name = symbol) => { calls = []; return loadAnalysis({ state: { symbol }, nameOf: () => name }); }, later = () => { now += 2 * H; }, tagText = (L) => lensTag(L).text;

  put(chart('AAPL')); put(chart('MSFT')); const ok = await open('AAPL'), all = ok.debate; later();
  eq('모두 받으면: 실패 없음', [Object.keys(ok.errors), all.failed, all.bull.length + all.bear.length + all.mixed.length + all.missing.length === all.total], [[], 0, true]);
  down = /^(?:news|fundamentals)|\^VIX|\^TNX|DX-Y/; const bad = await open('MSFT'), d = bad.debate; down = /^$/; later();
  eq('받지 못해도 전체 항목 수는 그대로: 재무 11 + 뉴스 1 + VIX 2 + 금리 1 + 달러 1 = 16개가 받지 못한 항목', [d.total, d.failed, d.known], [all.total, 16, d.total - d.missing.length]);
  check('뉴스·재무·거시를 못 받으면 자료 충실도가 60% 아래', d.coverage < 0.6 && all.coverage > d.coverage + 0.3, `${d.coverage} / ${all.coverage}`);
  eq('받지 못한 관점의 꼬리표', d.byLens.map(tagText).filter((x) => /받지 못함/.test(x)), ['재무 받지 못함', '뉴스 받지 못함']);
  eq('받지 못한 것은 값이 비어 있는 항목에 섞지 않음', A.dataGaps(d, bad.newsLens).empty, []);

  // ETF: 재무제표가 본래 없음. S&P 500 을 그대로 따르므로 지수의 추세를 다시 세지 않음
  put(chart('SPY', { f: (i) => index(i) / 10, kind: 'ETF' })); const spy = await open('SPY'), spx = spy.macro.items.find((i) => i.label.startsWith('S&P 500')); later();
  eq('ETF: 재무제표를 받지 못했다고 하지 않음', [spy.noStatements, Object.keys(spy.errors), spy.lenses.map((L) => L.name)], [true, [], ['기술 지표', '뉴스', '거시·심리']]);
  eq('S&P 500 을 따르는 ETF: 지수의 추세는 세지 않음, 다른 종목에서는 셈', [spx.dir, spx.why, ok.macro.items.find((i) => i.label.startsWith('S&P 500')).dir], [null, 'skip', -1]);
  const gspc = await open('^GSPC'); later(); eq('S&P 500 자신도 같음', gspc.macro.items.find((i) => i.label.startsWith('S&P 500')).dir, null);

  put(chart('000660.KS', { mkt: 'KR' })); down = /\^KS11/; const noBench = await open('000660.KS', 'SK하이닉스'); down = /^$/; later();
  eq('비교 지수만 받지 못함', noBench.debate.missing.filter((i) => i.why === 'fail').map((i) => i.label), ['코스피의 60일선 대비 거리']);

  // 한글 이름을 모르는 한국 종목. 12월 10일 아침(장중, 값이 뛰는 중)
  put(chart('105560.KS', { mkt: 'KR', name: 'KB Financial Group Inc.', last: sec(2026, 11, 10), tail: 9999 })); now = sec(2026, 11, 10, 2, 0);
  const kb = await open('105560.KS', 'KB Financial Group Inc.'); eq('한국 종목은 한글 이름으로 뉴스를 찾음', calls.filter((x) => x.startsWith('news')), ['news KB금융 주가 when:14d']);
  // 끝난 봉까지의 고가·저가 폭은 앞 종가가 ±5 흔들려 10 안팎. 오늘의 9,999 가 섞이면 600 을 넘는다
  check('장중: ATR·변동성·낙폭은 끝난 봉까지, 고점 대비만 지금 값', kb.live.open && kb.risk.atr < 20 && Math.abs(kb.risk.fromHigh - (9999 / 10000 - 1)) < 1e-12 && kb.risk.vol < 1 && Math.abs(kb.risk.atr - A.riskLens(A.cutBars(kb.bars, 419)).atr) < 1e-9 && typeof kb.risk.benchName === 'string' && Math.abs(kb.risk.beta) < 5, JSON.stringify(kb.risk));
  eq('장중 안내: 어느 종가까지인지', barNote(kb).startsWith('지표와 신호는 2026-12-09 종가') && /그 뒤의 봉은 아직 끝나지 않아/.test(barNote(kb)), true);

  // 가상자산: 날짜가 바뀐 직후 전날(12-09) 봉이 비어 옴
  now = sec(2026, 11, 10, 0, 11) + 5 * DAY; put(chart('BTC-USD', { mkt: 'COIN', last: sec(2026, 11, 15), drop: sec(2026, 11, 14) })); const btc = await open('BTC-USD', '비트코인');
  eq('빠진 날과 근거의 마지막 날', [btc.live.missing, btc.tech.asOf], [['2026-12-14'], '2026-12-13 종가까지']);
  check('빠진 봉을 아직 끝나지 않은 봉이라고 하지 않음', /2026-12-14 봉은 출처가 값을 비워 보내 빠졌고, 오늘 봉은 아직 끝나지 않아/.test(barNote(btc)), barNote(btc));
  const done = { bars: { ...btc.bars }, live: { open: false, close: 1, missing: ['2026-12-14'] } }; check('마지막 봉이 끝났어도 그 앞이 비면 알림, 빠진 것이 없으면 알리지 않음', /2026-12-14 봉은 .*그 봉 없이 계산/.test(barNote(done)) && barNote({ ...done, live: { ...done.live, missing: [] } }) === null, barNote(done));

  // 뉴스를 기다리는 동안의 집계: 뉴스 줄이 없고 그렇다고 적음. 뉴스가 오면 그 자리에 들어감
  now = sec(2026, 11, 10, 0, 11); put(chart('GOOG')); const ctxOf = (symbol, name = symbol) => ({ state: { symbol }, nameOf: () => name }), first = await loadEvidence(ctxOf('GOOG')), whole = await loadAnalysis(ctxOf('GOOG')); later();
  eq('뉴스 앞의 집계', [first.newsWait, first.lenses.map((L) => L.name), first.debate.total, debateNotes(first).length > 0 && /뉴스는 아직/.test(debateNotes(first)[0])], [true, ['기술 지표', '재무', '거시·심리'], whole.debate.total - 1, true]); eq('뉴스까지', [whole.newsWait, whole.lenses.map((L) => L.name), debateNotes(whole)], [false, ['기술 지표', '재무', '뉴스', '거시·심리'], []]);
  // 앞 묶음이 새로 만들어지면 뒤 묶음도 새로: 40초 뒤 다시 부르면 같은 것, 70초 뒤면 새 시세로
  put(chart('AMD')); const a1 = await loadAnalysis(ctxOf('AMD')); now += 40; const a2 = await loadAnalysis(ctxOf('AMD')); now += 30; put(chart('AMD', { tail: 777 })); const a3 = await loadAnalysis(ctxOf('AMD')); eq('40초 안에는 나눠 쓰고 70초 뒤에는 새 시세', [a1 === a2, a3 === a1, a3.bars.c[419], a3.at - a1.at], [true, false, 777, 70000]); later();
  // 한 번 실패한 뒤 다시 부르면 새로 받는다('다시 시도')
  put(chart('INTC')); down = /^chart INTC/; const held = hold(() => loadAnalysis(ctxOf('INTC'))), fail1 = await held().then(() => 'ok', (e) => e.message); down = /^$/; const again = await held().then((a) => a.symbol, (e) => e.message); eq('다시 시도하면 정말 다시 받음', [fail1 !== 'ok', again], [true, 'INTC']); const same = held(); eq('성공한 것은 붙들어 둠', held() === same, true); held.drop(); later();
  // 잠깐 받지 못한 것(502)만 다시 받을 것으로 치고, 재무제표가 본래 없는 종목(404)은 아니다
  put(chart('QCOM')); down = /^fundamentals/; const lostF = await loadEvidence(ctxOf('QCOM')); down = /^$/; put(chart('NOFUND')); const none = await loadEvidence(ctxOf('NOFUND')); eq('다시 받을 것', [lostF.retry, none.retry, !!none.errors.fund, first.retry], [true, false, true, false]); later();
  // 거래가 멈춘 종목: 마지막 체결이 600일 전
  const dead = chart('001570.KS', { mkt: 'KR' }); dead.v = dead.v.map((x, i) => (i < 200 ? x : 0)); dead.meta.regularMarketTime = dead.t[199]; put(dead); calls = []; const gone = await loadAnalysis(ctxOf('001570.KS', '금양'));
  eq('멈춘 종목: 비율 없음, 거시·뉴스 없음, 날짜를 적음', [gone.debate.verdict, gone.debate.bullShare, gone.lenses.map((L) => L.name).includes('거시·심리'), gone.newsWait, gone.newsLens, debateNotes(gone)[0].startsWith(`마지막 거래가 ${new Date((dead.t[199] + 9 * H) * 1000).toISOString().slice(0, 10)}입니다`)], ['자료가 오래됨', null, false, false, null, true]); later();
  // 봉 열 개짜리 새 종목: 변동성·베타를 내지 않고, 기술 항목 15개는 '계산 안 함'으로 전체 수에 남는다
  const baby = chart('NEWCO'); for (const k of ['t', 'o', 'h', 'l', 'c', 'v']) baby[k] = baby[k].slice(-10); put(baby); const nb = await loadAnalysis(ctxOf('NEWCO')); eq('새 종목', [nb.risk.level, Number.isNaN(nb.risk.vol), Number.isNaN(nb.risk.beta), nb.risk.betaN, nb.risk.bars, nb.tech.items.length], ['확인 못 함', true, true, 9, 10, 15]); check('재무가 있으면 비율을 내되 충실도가 낮음', nb.debate.verdict !== '근거 부족' && nb.debate.coverage < 0.6, nb.debate.coverage); later();
  Date.now = realNow;
};
section('빠진 날짜', () => {
  const g = (from, to, type, gap = true) => A.missingDays({ t: [from, to].map((x) => Date.parse(x) / 1000), gmtoffset: 0, gapBeforeLast: gap, meta: { instrumentType: type } });
  eq('금요일 다음이 화요일이면 월요일만(주식), 사흘 모두(가상자산)', [g('2026-12-04', '2026-12-08', 'EQUITY'), g('2026-12-04', '2026-12-08', 'CRYPTOCURRENCY')], [['2026-12-07'], ['2026-12-05', '2026-12-06', '2026-12-07']]);
  eq('출처가 비웠다는 표시가 없으면 휴일로 보고 적지 않음', g('2026-12-04', '2026-12-08', 'EQUITY', false), []);
});

await loads().catch((e) => { fail++; fails.push(`자료 모으기: 예외 ${e && e.message} ${e && e.stack}`); }).then(() => {
  fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
});
if (fail) throw new Error(`실패 ${fail}건`);   // 맨 바깥에서 던져야 끝내는 값이 0 이 아니다(약속 안에서 던지거나 quit(1) 을 부르면 jsc 는 0 으로 끝낸다)
