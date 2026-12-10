// 계산 모듈 검산. 실행: jsc -m tests/unit.mjs  (macOS 에 들어 있는 JavaScriptCore) 또는 node tests/unit.mjs
import * as I from '../web/js/lib/indicators.js';
import * as S from '../web/js/lib/stats.js';
import * as P from '../web/js/lib/patterns.js';
import * as B from '../web/js/lib/backtest.js';
import * as ST from '../web/js/lib/strategies.js';
import * as PF from '../web/js/lib/portfolio.js';
import * as V from '../web/js/lib/valuation.js';
import * as F from '../web/js/lib/forecast.js';
import * as A from '../web/js/lib/analysis.js';
import * as EV from '../web/js/lib/eventstudy.js';
import * as AX from '../web/js/lib/aiexport.js';
import * as PP from '../web/js/lib/paper.js';
import * as KR from '../web/js/lib/krinfo.js';
import * as ML from '../web/js/lib/mlfactor.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const nearAbs = (a, b, tol) => Math.abs(a - b) <= tol;
const section = (name, fn) => { try { fn(); } catch (e) { fail++; fails.push(`${name}: 예외 ${e && e.message} ${e && e.stack ? String(e.stack).split('\n')[0] : ''}`); } };

function synth(n = 1500, { seed = 3, mu = 0.0004, sigma = 0.015, start = 100 } = {}) {
  const r = S.rng(seed), t = [], o = [], h = [], l = [], c = [], v = []; let px = start, ts = 1262304000;
  for (let i = 0; i < n; i++) {
    const op = px * Math.exp(r.normal() * sigma * 0.3), cl = op * Math.exp(mu + r.normal() * sigma);
    const hi = Math.max(op, cl) * (1 + Math.abs(r.normal()) * sigma * 0.4), lo = Math.min(op, cl) * (1 - Math.abs(r.normal()) * sigma * 0.4);
    ts += 86400; while ([0, 6].includes(new Date(ts * 1000).getUTCDay())) ts += 86400;
    t.push(ts); o.push(op); h.push(hi); l.push(lo); c.push(cl); v.push(Math.round(1e6 * (1 + Math.abs(r.normal())))); px = cl;
  }
  return { t, o, h, l, c, v, gmtoffset: 0 };
}
const bars = synth();

section('지표 기본', () => {
  const s = I.sma([1, 2, 3, 4, 5, 6], 3);
  check('SMA 값', Number.isNaN(s[1]) && s[2] === 2 && s[5] === 5);
  const e = I.ema([1, 2, 3, 4, 5], 3);
  check('EMA 는 SMA 로 시작', Number.isNaN(e[1]) && near(e[2], 2) && near(e[3], 3) && near(e[4], 4));
  check('WMA', near(I.wma([1, 2, 3], 3)[2], (1 + 4 + 9) / 6));
  const up = Array.from({ length: 40 }, (_, i) => 100 + i), dn = up.map((x) => 200 - x);
  check('RSI 계속 상승이면 100', near(I.rsi(up, 14)[39], 100));
  check('RSI 계속 하락이면 0', near(I.rsi(dn, 14)[39], 0));
  // 널리 쓰이는 RSI 예제 자료(14일)와 그 결과
  const px = [44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.6140, 46.2820, 46.2820, 46.0028, 46.0328, 46.4116, 46.2222, 45.6439, 46.2122, 46.2521, 45.7137, 46.4515, 45.7835, 45.3548, 44.0288, 44.1783, 44.2181, 44.5672, 43.4205, 42.6628, 43.1314];
  const want = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99, 41.46, 41.87, 45.46, 37.30, 33.08, 37.77];
  const got = I.rsi(px, 14).slice(14); let worst = 0; want.forEach((w, i) => { worst = Math.max(worst, Math.abs(got[i] - w)); });
  check('RSI 널리 쓰이는 예제(허용 0.01)', worst <= 0.01, `최대 차이 ${worst.toFixed(4)}`);
  const flat = new Array(60).fill(50), bb = I.bollinger(flat, 20, 2);
  check('볼린저: 값이 같으면 밴드 폭 0', bb.upper[59] === 50 && bb.lower[59] === 50);
  const bb2 = I.bollinger([1, 2, 3, 4, 5], 5, 2);
  check('볼린저: 모표준편차', near(bb2.upper[4], 3 + 2 * Math.sqrt(2)));
  const m = I.macd(bars.c), e12 = I.ema(bars.c, 12), e26 = I.ema(bars.c, 26);
  check('MACD 히스토그램 = MACD - 시그널', near(m.hist[500], m.macd[500] - m.signal[500]));
  check('MACD 는 EMA12-EMA26 에 수렴', nearAbs(m.macd[1400], e12[1400] - e26[1400], 1e-6), `${m.macd[1400]} vs ${e12[1400] - e26[1400]}`);
  const hh = flat.map((x) => x + 1), ll = flat.map((x) => x - 1);
  check('ATR: 범위가 늘 2 이면 2', near(I.atr(hh, ll, flat, 14)[59], 2));
  const st = I.stochastic(bars.h, bars.l, bars.h, 14, 1, 3);
  check('스토캐스틱: 종가=최고가면 100', near(st.fastK[100], 100));
  check('윌리엄스 %R 범위', I.williamsR(bars.h, bars.l, bars.c, 14).slice(20).every((x) => x <= 0 && x >= -100));
  check('OBV', JSON.stringify(I.obv([1, 2, 2, 1], [10, 20, 30, 40])) === JSON.stringify([0, 20, 20, -20]) || JSON.stringify(I.obv([1, 2, 2, 1], [10, 20, 30, 40])) === JSON.stringify([10, 30, 30, -10]), JSON.stringify(I.obv([1, 2, 2, 1], [10, 20, 30, 40])));
  const ich = I.ichimoku(bars.h, bars.l, bars.c);
  check('일목: 선행스팬은 26봉 앞까지', ich.senkouA.length === bars.c.length + 26);
  check('일목: 전환선 = 9봉 고저 중간', near(ich.tenkan[300], (Math.max(...bars.h.slice(292, 301)) + Math.min(...bars.l.slice(292, 301))) / 2));
  const d = I.dmi(bars.h, bars.l, bars.c, 14);
  check('ADX 범위 0~100', d.adx.slice(40).every((x) => x >= 0 && x <= 100));
  const sar = I.parabolicSar(bars.h, bars.l);
  check('SAR 은 고저 범위 밖', sar.slice(5).every((x, i) => !(x > bars.l[i + 5] && x < bars.h[i + 5])));
  const mfi = I.mfi(bars.h, bars.l, bars.c, bars.v, 14);
  check('MFI 범위', mfi.slice(20).every((x) => x >= 0 && x <= 100));
  const cci = I.cci(bars.h, bars.l, bars.c, 20);
  check('CCI 계산됨', I.isNum(cci[100]));
  const don = I.donchian(bars.h, bars.l, 20);
  check('돈치안 상단 = 20봉 최고가', near(don.upper[200], Math.max(...bars.h.slice(181, 201))));
  const ha = I.heikinAshi(bars.o, bars.h, bars.l, bars.c);
  check('하이킨아시 종가 = OHLC 평균', near(ha.c[10], (bars.o[10] + bars.h[10] + bars.l[10] + bars.c[10]) / 4));
  const lr = I.linearRegression(up, 14);
  check('선형회귀: 직선이면 기울기 1', near(lr.slope[30], 1) && near(lr.value[30], up[30]));
  const pp = I.pivotPoints(110, 90, 100);
  check('피벗 포인트', near(pp.P, 100) && near(pp.R1, 110) && near(pp.S1, 90) && near(pp.R2, 120), JSON.stringify(pp));
  const vp = I.volumeProfile(bars.h, bars.l, bars.c, bars.v, 0, 200, 24);
  check('매물대: 거래량 합 보존', near(vp.vol.reduce((a, b) => a + b, 0), bars.v.slice(0, 201).reduce((a, b) => a + b, 0), 1e-6) || near(vp.vol.reduce((a, b) => a + b, 0), bars.v.slice(0, 200).reduce((a, b) => a + b, 0), 1e-6));
  for (const name of Object.keys(I.MA_TYPES)) check(`이동평균 ${name} 계산됨`, I.isNum(I.movingAverage(name, bars.c, 20)[400]));
  for (const [name, arr] of Object.entries({ cmo: I.cmo(bars.c), trix: I.trix(bars.c), uo: I.ultimateOscillator(bars.h, bars.l, bars.c), ao: I.awesomeOscillator(bars.h, bars.l), natr: I.natr(bars.h, bars.l, bars.c), hv: I.historicalVolatility(bars.c), z: I.zscore(bars.c), dis: I.disparity(bars.c),
    aroon: I.aroon(bars.h, bars.l).osc, ad: I.adLine(bars.h, bars.l, bars.c, bars.v), cho: I.chaikinOscillator(bars.h, bars.l, bars.c, bars.v), cmf: I.cmf(bars.h, bars.l, bars.c, bars.v), vwap: I.vwap(bars.h, bars.l, bars.c, bars.v), fi: I.forceIndex(bars.c, bars.v), pvt: I.pvt(bars.c, bars.v),
    kel: I.keltner(bars.h, bars.l, bars.c).upper, env: I.envelope(bars.c).upper, sup: I.supertrend(bars.h, bars.l, bars.c).line, srsi: I.stochRsi(bars.c).k, ppo: I.ppo(bars.c), apo: I.apo(bars.c), roc: I.roc(bars.c), mom: I.momentum(bars.c), er: I.elderRay(bars.h, bars.l, bars.c).bull })) check(`지표 ${name} 계산됨`, I.isNum(arr[600]), String(arr[600]));
});

section('통계', () => {
  check('평균·표준편차', near(S.mean([1, 2, 3, 4]), 2.5) && near(S.std([1, 2, 3, 4]), Math.sqrt(5 / 3)));
  check('정규 역함수', nearAbs(S.normInv(0.975), 1.959964, 1e-5) && nearAbs(S.normCdf(1.959964), 0.975, 1e-6));
  const md = S.maxDrawdown([1, 1.2, 0.9, 1.1, 0.6, 1.3]);
  check('최대 낙폭 -50%', near(md.mdd, -0.5) && md.peakIdx === 1 && md.troughIdx === 4, JSON.stringify(md));
  check('CAGR', near(S.cagr([1, 2], 1), 1) && near(S.cagr([1, 4], 2), 1));
  const r = S.simpleReturns(bars.c);
  check('샤프 = 평균/표준편차 x sqrt(252)', near(S.sharpe(r, 0, 252), (S.mean(r) / S.std(r)) * Math.sqrt(252)));
  check('자기 자신과의 베타는 1', near(S.betaAlpha(r, r, 0, 252).beta, 1, 1e-9));
  check('상관계수 -1', near(S.correlation([1, 2, 3, 4], [8, 6, 4, 2]), -1));
  const mc1 = S.monteCarlo(r, { runs: 2000, horizon: 120, seed: 5 }), mc2 = S.monteCarlo(r, { runs: 2000, horizon: 120, seed: 5 });
  check('몬테카를로 재현성', mc1.finalP50 === mc2.finalP50);
  check('몬테카를로 순서 P05<P50<P95', mc1.finalP05 < mc1.finalP50 && mc1.finalP50 < mc1.finalP95);
  const expMed = Math.exp(120 * S.mean(S.logReturns(bars.c)));
  check('몬테카를로 중앙값이 이론값 근처', Math.abs((1 + mc1.finalP50) / expMed - 1) < 0.03, `${1 + mc1.finalP50} vs ${expMed}`);
  const mt = S.monthlyTable(S.equityFromReturns(r), (i) => { const d = new Date(bars.t[Math.min(i, bars.t.length - 1)] * 1000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }; });
  check('월별 표가 만들어짐', mt.rows.length >= 5 && mt.rows[0].months.length === 12);
  const sm = S.summarize(bars.c, bars.t);
  check('요약: 총수익률', near(sm.totalReturn, bars.c[bars.c.length - 1] / bars.c[0] - 1));
  check('켈리', near(S.kelly(0.6, 1), 0.2));
  const al = S.alignByDate([{ t: [86400, 172800, 259200], c: [1, 2, 3], gmtoffset: 0 }, { t: [172800, 259200, 345600], c: [5, 6, 7], gmtoffset: 0 }]);
  check('날짜 맞추기: 겹치는 날만', al.keys.length === 2 && al.cols[0][0] === 2 && al.cols[1][0] === 5, JSON.stringify(al));
});

section('패턴·신호', () => {
  const v = [...Array.from({ length: 300 }, (_, i) => 200 - i * 0.4), ...Array.from({ length: 400 }, (_, i) => 80 + i * 0.5)];
  const ev = P.detectEvents(v, v.map((x) => x + 1), v.map((x) => x - 1), v, v.map(() => 1000));
  check('V 자 반등에서 골든크로스 검출', ev.some((e) => e.id === 'goldenCross' && e.i > 300));
  check('골든크로스 시점의 실제 교차', (() => { const e = ev.find((x) => x.id === 'goldenCross'); const a = I.sma(v, 50), b = I.sma(v, 200); return a[e.i] > b[e.i] && a[e.i - 1] <= b[e.i - 1]; })());
  const co = Array.from({ length: 21 }, () => 10), cc = co.map((x, i) => (i === 20 ? 10 : i % 2 ? 9.8 : 10.2));
  const cp = P.candlePatterns(co, co.map((x, i) => (i === 20 ? 10.6 : 10.5)), co.map((x, i) => (i === 20 ? 9.4 : 9.5)), cc);
  check('도지 검출', cp.some((p) => p.i === 20 && /도지/.test(p.name)), JSON.stringify(cp.slice(-3)));
  const sw = P.swingPoints(bars.h, bars.l, 5, 5);
  check('전환점: 좌우 5봉보다 높은 고가', sw.highs.every((s) => bars.h[s.i] >= Math.max(...bars.h.slice(s.i - 5, s.i + 6)) - 1e-12));
  check('전환점: 확정 시점은 5봉 뒤', sw.highs.every((s) => s.knownAt === s.i + 5));
  const sr = P.supportResistance(bars.h, bars.l, bars.c);
  check('지지·저항 구분', sr.every((s) => (s.kind === '저항') === (s.price > bars.c[bars.c.length - 1])), JSON.stringify(sr.slice(0, 2)));
  const rc = P.regressionChannel(Array.from({ length: 150 }, (_, i) => 10 + 2 * i), 100, 2);
  check('회귀 채널: 직선이면 R2=1', near(rc.r2, 1, 1e-9) && near(rc.slope, 2, 1e-9));
  const fb = P.fibLevels(200, 100);
  check('피보나치 61.8%', fb.some((f) => near(f.price, 200 - 61.8, 1e-9) || near(f.price, 100 + 61.8, 1e-9)), JSON.stringify(fb));
});

section('백테스트', () => {
  const b = { t: bars.t.slice(0, 12), o: [10, 10, 10, 10, 11, 12, 13, 14, 15, 15, 15, 15], h: [], l: [], c: [10, 10, 10, 11, 12, 13, 14, 15, 15, 15, 15, 15], v: new Array(12).fill(1) };
  b.h = b.c.map((x, i) => Math.max(x, b.o[i]) + 0.1); b.l = b.c.map((x, i) => Math.min(x, b.o[i]) - 0.1);
  const sig = { entry: b.c.map((_, i) => i === 2), exit: b.c.map((_, i) => i === 6) };
  const r0 = B.runBacktest(b, sig, { feeBps: 0, slipBps: 0 });
  check('신호 다음 봉 시가에 체결', r0.trades.length === 1 && r0.trades[0].entryIdx === 3 && r0.trades[0].exitIdx === 7, JSON.stringify(r0.trades));
  check('비용 0 일 때 수익률 = 14/10-1', near(r0.trades[0].ret, 0.4));
  check('자산 곡선 끝값 1.4', near(r0.equity[r0.equity.length - 1], 1.4));
  const r1 = B.runBacktest(b, sig, { feeBps: 10, slipBps: 10 });
  const expect = ((14 * (1 - 0.001)) / (10 * (1 + 0.001))) * ((1 - 0.001) / (1 + 0.001)) - 1;
  check('수수료·슬리피지 반영', near(r1.trades[0].ret, expect, 1e-9), `${r1.trades[0].ret} vs ${expect}`);
  const b2 = { ...b, l: b.l.slice() }; b2.l[5] = 9.0;
  const r2 = B.runBacktest(b2, sig, { feeBps: 0, slipBps: 0, stopLossPct: 5 });
  check('손절: 진입가의 -5% 에서 청산', r2.trades[0].exitIdx === 5 && near(r2.trades[0].exitPrice, 9.5) && /손절/.test(r2.trades[0].reason), JSON.stringify(r2.trades[0]));
  const bh = B.runStrategy(bars, ST.strategyById('buyHold'), {}, { feeBps: 5, slipBps: 5 });
  check('사서 보유 = 비교 기준과 같음', near(bh.equity[bh.equity.length - 1], bh.bench[bh.bench.length - 1], 1e-9), `${bh.equity[bh.equity.length - 1]} vs ${bh.bench[bh.bench.length - 1]}`);
  check('사서 보유 끝값 = 끝 종가 / (둘째 봉 시가 x 비용)', near(bh.equity[bh.equity.length - 1], bars.c[bars.c.length - 1] / (bars.o[1] * 1.0005 * 1.0005), 1e-9));
  check('사서 보유: 거래 1건이 보유 중으로 남음', bh.trades.length === 1 && bh.trades[0].open === true);
  for (const s of ST.STRATEGIES) {
    const r = B.runStrategy(bars, s, s.defaults, {});
    check(`전략 ${s.id} 실행`, r && r.equity.length > 10 && I.isNum(r.stats.totalReturn), r && JSON.stringify(r.stats).slice(0, 80));
    check(`전략 ${s.id} 자산이 음수가 되지 않음`, r.equity.every((x) => x > 0));
  }
  const sc = ST.strategyById('smaCross'), g = B.gridSearch(bars, sc, sc.grid, {});
  check('격자 탐색: 조합 수', g.rows.length > 10 && g.rows[0].stats.sharpe >= g.rows[g.rows.length - 1].stats.sharpe, `${g.rows.length}`);
  check('격자 탐색: fast<slow 만', g.rows.every((x) => x.params.fast < x.params.slow));
  const ho = B.optimizeWithHoldout(bars, sc, sc.grid, {});
  check('홀드아웃: 표본 밖 결과가 있음', ho.outOfSample && I.isNum(ho.outOfSample.stats.totalReturn) && ho.cut > 0);
  const wf = B.walkForward(bars, sc, sc.grid, {});
  check('워크포워드: 구간과 곡선', wf.folds.length >= 3 && wf.equity.length === wf.bench.length, `${wf.folds.length} ${wf.equity.length} ${wf.bench.length}`);
  const lb = B.leaderboard(bars, ST.STRATEGIES, {});
  check('리더보드', lb.length >= 10, String(lb.length));
  const ls = B.runStrategy(bars, sc, sc.defaults, { allowShort: true });
  check('롱숏 실행', ls.trades.some((t) => t.dir < 0 || t.dir === 'short' || t.dir === -1), JSON.stringify(ls.trades[0]));
  // 시간 창 전략(분봉): 사흘, 하루 7봉(60분), 첫 봉 뒤 1시간째에 사서 5시간째에 판다. 셋째 날은 4봉에서 자료가 끝난다.
  // 자료의 첫날은 장 중간부터 받았을 수 있어 사고팔지 않는다.
  // "그날 마지막 봉"은 다음 봉을 보지 않고 앞선 날들의 마지막 봉 시각(첫 봉 뒤 6시간)으로 알아본다: 둘째 날 마지막 봉(13)은 알아본다.
  //   셋째 날 4번째 봉(17)은 자료의 끝일 뿐 그날의 마지막 봉이 아니므로 팔지 않는다(예전에는 자료 끝을 그날 끝으로 봐 미래를 봤다).
  { const tw = ST.strategyById('timeWindow'), T0 = 1700000000 - (1700000000 % 86400) + 9 * 3600, tt = [], cc = [];
    for (let d = 0; d < 3; d++) for (let k = 0; k < (d === 2 ? 4 : 7); k++) { tt.push(T0 + d * 86400 + k * 3600); cc.push(100 + d * 10 + k); }
    const ib = { t: tt, o: cc, h: cc.map((x) => x + 0.5), l: cc.map((x) => x - 0.5), c: cc, v: cc.map(() => 1000), gmtoffset: 0 };
    const sg = tw.signals(ib, { enter: 1, exit: 5 }), idx = (a) => a.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    check('시간 창(분봉): 둘째 날부터 날마다 둘째 봉에 진입', JSON.stringify(idx(sg.entry)) === '[8,15]', JSON.stringify(idx(sg.entry)));
    check('시간 창(분봉): 둘째 날부터 여섯째 봉 또는 (앞선 날로 알아본) 그날 마지막 봉에 청산', JSON.stringify(idx(sg.exit)) === '[12,13]', JSON.stringify(idx(sg.exit)));
    const rr = B.runStrategy(ib, tw, { enter: 1, exit: 5 }, { feeBps: 0, slipBps: 0 });
    check('시간 창(분봉): 거래 2번, 수익률 4/111·2/121(둘째는 보유 중 평가)', rr.trades.length === 2 && near(rr.trades[0].ret, 4 / 111) && near(rr.trades[1].ret, 2 / 121) && rr.trades[1].open === true && !rr.trades[0].open, JSON.stringify(rr.trades.map((x) => x.ret)));
    const wd = tw.signals({ t: [0, 1, 2, 3, 4, 5, 6].map((k) => 345600 + k * 86400), c: [1, 1, 1, 1, 1, 1, 1], gmtoffset: 0 }, { enter: 1, exit: 5 });   // 1970-01-05 는 월요일
    check('시간 창(일봉): 월요일 진입, 금요일 청산', JSON.stringify(idx(wd.entry)) === '[0]' && JSON.stringify(idx(wd.exit)) === '[4]', JSON.stringify([idx(wd.entry), idx(wd.exit)])); }
  const vb = B.runStrategy(bars, ST.strategyById('volBreakout'), { k: 0.5, maFilter: 0 }, {});
  check('변동성 돌파: 거래가 있음', vb.trades.length > 20);
});

section('수식 전략', () => {
  const a = ST.evalFormula('close > sma(close, 20) and rsi(14) < 70', bars), m = I.sma(bars.c, 20), r = I.rsi(bars.c, 14);
  check('수식 = 직접 계산', a.every((x, i) => x === (bars.c[i] > m[i] && r[i] < 70)));
  const k = ST.evalFormula('종가 > 이평(종가, 20) 그리고 rsi(14) < 70', bars);
  check('한글 이름', k.every((x, i) => x === a[i]));
  check('연산 순서', ST.evalSeries('1 + 2 * 3 - 4 / 2', bars)[0] === 5);
  check('교차 함수', ST.evalFormula('cross(sma(close,5), sma(close,20))', bars).filter(Boolean).length > 5);
  let threw = false; try { ST.evalFormula('close > foo(3)', bars); } catch (e) { threw = true; }
  check('모르는 함수는 오류', threw);
  threw = false; try { ST.evalFormula('close > (', bars); } catch (e) { threw = true; }
  check('잘못된 수식은 오류', threw);
  // 문장 → 식 변환은 lib/sentence.js 가 맡는다(검산은 tests/sentence.mjs). 옛 변환기(sentenceToFormula)는 지웠다.
  check('옛 문장 변환기는 없음', typeof ST.sentenceToFormula === 'undefined');
  const fs = B.runStrategy(bars, ST.formulaStrategy('close > sma(close, 50)', 'close < sma(close, 50)'), {}, {});
  check('수식 전략 백테스트', fs.trades.length > 3);
});

section('포트폴리오', () => {
  const cov = [[0.04, 0, 0], [0, 0.09, 0], [0, 0, 0.16]], iv = PF.inverseVariance(cov);
  const h = PF.hrp(cov).w;
  check('HRP: 대각 공분산이면 분산 역수 비중', h.every((x, i) => near(x, iv[i], 1e-9)), JSON.stringify(h));
  const mv = PF.minVariance(cov);
  check('최소 분산: 상관 0 이면 분산 역수 비중', mv.every((x, i) => nearAbs(x, iv[i], 1e-5)), JSON.stringify(mv));
  const cov2 = [[0.04, 0.012, 0.01], [0.012, 0.09, 0.03], [0.01, 0.03, 0.16]], rp = PF.riskParity(cov2), rc = PF.riskContributions(rp, cov2);
  check('위험 균형: 위험 기여도가 같음', rc.every((x) => nearAbs(x, 1 / 3, 1e-6)), JSON.stringify(rc));
  const mu = [0.08, 0.12, 0.2], rf = 0.02, raw = mu.map((m, i) => (m - rf) / cov[i][i]), sum = raw.reduce((a, b) => a + b, 0), tang = raw.map((x) => x / sum);
  const ms = PF.maxSharpe(mu, cov, { rf });
  check('최대 샤프: 상관 0 이면 (수익-무위험)/분산 비례', ms.w.every((x, i) => nearAbs(x, tang[i], 2e-3)), `${JSON.stringify(ms.w)} vs ${JSON.stringify(tang)}`);
  const best = PF.portfolioStats(tang, mu, cov, rf).sharpe;
  check('최대 샤프 값', nearAbs(ms.sharpe, best, 1e-5), `${ms.sharpe} vs ${best}`);
  const fr = PF.efficientFrontier(mu, cov2, { rf });
  check('투자선: 수익과 위험이 함께 증가', fr.every((p, i) => i === 0 || (p.ret > fr[i - 1].ret && p.vol >= fr[i - 1].vol - 1e-9)));
  check('투자선: 비중 합 1, 음수 없음', fr.every((p) => near(p.w.reduce((a, b) => a + b, 0), 1, 1e-9) && p.w.every((x) => x >= -1e-12)));
  check('투자선 끝은 수익률 최고 자산', nearAbs(fr[fr.length - 1].w[2], 1, 1e-3), JSON.stringify(fr[fr.length - 1].w));
  const capped = PF.solveMeanVariance(cov2, mu, 5, { cap: 0.5 });
  check('비중 상한', capped.every((x) => x <= 0.5 + 1e-9) && near(capped.reduce((a, b) => a + b, 0), 1, 1e-9), JSON.stringify(capped));
  const cols = [1, 2, 3].map((s) => S.simpleReturns(synth(600, { seed: s, sigma: 0.01 * s }).c)), al = PF.allocate(cols, { ppy: 252 });
  check('한 번에 배분: 여섯 방식', Object.keys(al.methods).length === 6 && Object.values(al.methods).every((m) => near(m.w.reduce((a, b) => a + b, 0), 1, 1e-6)));
  const eq = PF.portfolioEquity(cols, [1, 0, 0], 21);
  check('배분 곡선: 한 자산 100% 면 그 자산 곡선', near(eq[eq.length - 1], S.equityFromReturns(cols[0])[cols[0].length], 1e-9));
});

section('가치평가', () => {
  const p = V.dcf({ fcf0: 100, growth: 0, years: 1, wacc: 0.1, terminalGrowth: 0, shares: 10 });
  check('DCF: 100 을 10% 로 영구 할인하면 1000', near(p.enterpriseValue, 1000, 1e-9) && near(p.perShare, 100, 1e-9));
  const g = V.dcf({ fcf0: 100, growth: 0.03, years: 7, wacc: 0.08, terminalGrowth: 0.03 });
  check('DCF: 고든 성장식과 일치(2060)', near(g.enterpriseValue, 2060, 1e-9), String(g.enterpriseValue));
  const base = { fcf0: 500, growth: 0.2, growthEnd: 0.05, years: 5, wacc: 0.09, terminalGrowth: 0.025, netDebt: 300, shares: 100 }, d = V.dcf(base);
  let f = 500, ev = 0; const gp = [0.2, 0.1625, 0.125, 0.0875, 0.05];
  gp.forEach((x, i) => { f *= 1 + x; ev += f / 1.09 ** (i + 1); }); ev += (f * 1.025) / (0.09 - 0.025) / 1.09 ** 5;
  check('DCF: 따로 계산한 값과 일치', near(d.enterpriseValue, ev, 1e-10) && near(d.perShare, (ev - 300) / 100, 1e-10));
  check('DCF: 할인율<=성장률이면 오류', !!V.dcf({ ...base, wacc: 0.02 }).error);
  const sm = V.dcfSensitivity(base, [0.08, 0.09, 0.1], [0.02, 0.025, 0.03]);
  check('민감도: 가운데 값 = 기준', near(sm[1][1], d.perShare) && sm[0][1] > sm[1][1] && sm[1][2] > sm[1][1]);
  const rg = V.reverseDcf({ ...base, growthEnd: 0.05 }, d.perShare);
  check('역산 DCF 가 가정한 성장률을 되찾음', nearAbs(rg, 0.2, 1e-6), String(rg));
  const w = V.capmWacc({ rf: 0.04, beta: 1.2, erp: 0.05, costOfDebt: 0.06, taxRate: 0.25, equity: 800, debt: 200 });
  check('WACC', near(w.costOfEquity, 0.1) && near(w.wacc, 0.8 * 0.1 + 0.2 * 0.045));
  check('그레이엄 수', near(V.grahamNumber(4, 20), Math.sqrt(22.5 * 80)));
  const fund = { annual: { TotalRevenue: [{ date: '2023-12-31', value: 1000 }, { date: '2024-12-31', value: 1200 }], NetIncome: [{ date: '2023-12-31', value: 100 }, { date: '2024-12-31', value: 150 }], StockholdersEquity: [{ date: '2024-12-31', value: 600 }],
    TotalDebt: [{ date: '2024-12-31', value: 200 }], CashAndCashEquivalents: [{ date: '2024-12-31', value: 50 }], OrdinarySharesNumber: [{ date: '2024-12-31', value: 10 }], EBITDA: [{ date: '2024-12-31', value: 300 }], FreeCashFlow: [{ date: '2024-12-31', value: 120 }] }, quarterly: {}, trailing: {} };
  const rt = V.buildRatios(fund, 30, { splits: [{ t: Date.parse('2025-06-01') / 1000, ratio: 2 }] });
  check('비율: 분할 반영 주식 수 20', rt.shares === 20 && rt.marketCap === 600);
  const rt2 = V.buildRatios(fund, 30, { splits: [{ t: Date.parse('2024-01-01') / 1000, ratio: '2:1', num: 2, den: 1 }, { t: Date.parse('2025-06-01') / 1000, ratio: '10:1', num: 10, den: 1 }] });
  check('비율: 서버가 주는 모양(글자 비율과 num·den)의 분할 반영, 보고일 앞의 분할은 건너뜀', rt2.shares === 100 && rt2.marketCap === 3000, String(rt2.shares));
  const rt3 = V.buildRatios({ ...fund, annual: { ...fund.annual, BasicEPS: [{ date: '2024-12-31', value: 15 }] } }, 30);
  check('비율: 희석 주당순이익이 없으면 기본 주당순이익', rt3.eps === 15 && rt3.shares === 10, String(rt3.eps));
  check('비율: PER 4, PBR 1, EV/EBITDA 2.5, 매출 성장 20%', near(rt.byKey.per, 4) && near(rt.byKey.pbr, 1) && near(rt.byKey.evEbitda, 750 / 300) && near(rt.byKey.revGrowth, 0.2), JSON.stringify(rt.byKey));
  const cm = V.comps({ ratios: rt }, [{ symbol: 'A', ratios: { byKey: { per: 10 } } }, { symbol: 'B', ratios: { byKey: { per: 20 } } }, { symbol: 'C', ratios: { byKey: { per: 30 } } }]);
  check('동종 비교: PER 중앙값 20 → 주당 150', near(cm.median.per, 20) && near(cm.implied[0].perShare, 150), JSON.stringify(cm.implied));
});

section('예측', () => {
  const long = synth(6000, { seed: 9, mu: 0.0002, sigma: 0.012 }).c;
  const cone = F.gbmCone(long, 60);
  check('범위 띠 순서', cone.bands.every((b, k) => k === 0 || b[60] > cone.bands[k - 1][60]));
  check('범위 띠: 중앙값 근처에서 시작', cone.bands.every((b) => b[0] === long[long.length - 1]));
  const cal = F.coneCalibration(long, 20, { lookback: 252, step: 5, drift: false });
  check('보정: 90% 띠 적중률이 0.85~0.95', cal.rows[2].coverage > 0.85 && cal.rows[2].coverage < 0.95, String(cal.rows[2].coverage));
  check('보정: 50% 띠 적중률이 0.43~0.57', cal.rows[0].coverage > 0.43 && cal.rows[0].coverage < 0.57, String(cal.rows[0].coverage));
  const bc = F.bootstrapCone(long, 40, { runs: 1500 });
  check('재추출 띠 순서', bc.bands[0][40] < bc.bands[2][40] && bc.bands[2][40] < bc.bands[4][40]);
  const cmp = F.compareForecasters(long.slice(-1500), 5, { start: 300, step: 3 });
  check('모형 비교: 기준 상대오차 1', near(cmp[0].relMae, 1) && cmp.every((m) => I.isNum(m.mae)), JSON.stringify(cmp.map((m) => m.relMae)));
  check('홀트: 직선은 그대로 연장', near(F.holt(Array.from({ length: 50 }, (_, i) => 10 + 2 * i), 0.3, 0.1, 3), 10 + 2 * 52, 1e-6));
  const se = F.seasonality(bars.t, bars.c, 0);
  check('계절성: 12개월·평일 5일', se.months.length === 12 && se.weekdays.length === 5, `${se.weekdays.length}`);
  const ev = F.ewmaVolatility(long);
  check('지수가중 변동성이 실제 근처', Math.abs(ev[ev.length - 1] / (0.012 * Math.sqrt(252)) - 1) < 0.35, String(ev[ev.length - 1]));
});

section('종합 판단·신호 검증', () => {
  const upb = synth(600, { seed: 4, mu: 0.004, sigma: 0.008 }), dnb = synth(600, { seed: 4, mu: -0.004, sigma: 0.008 });
  const tu = A.technicalLens(upb), td = A.technicalLens(dnb);
  check('기술 근거: 상승 추세는 +, 하락 추세는 -', tu.score > 0.3 && td.score < -0.2, `${tu.score} ${td.score}`);   // 추세 묶음 가중치를 합친 뒤(analysis.js TREND_WEIGHT) 하락 쪽 반등 봉의 점수가 -0.28
  const db = A.debate([tu]);
  check('맞세우기: 강세 비중', db.bullShare > 0.65 && db.verdict === '강세 근거 우세', `${db.bullShare}`);
  const c = [100]; const idx = [];
  for (let i = 1; i < 2000; i++) { const jump = i % 50 === 1 && i > 60; c.push(c[i - 1] * (jump ? 1.02 : 1)); if (i % 50 === 0 && i > 59) idx.push(i); }
  const es = EV.signalStudy(c, idx, { horizons: [1, 5] });
  check('신호 검증: 신호 뒤 1봉 평균 +2%', near(es.rows[0].mean, 0.02, 1e-9) && es.rows[0].hit === 1 && es.rows[0].t > 5, JSON.stringify({ m: es.rows[0].mean, t: es.rows[0].t }));
  check('신호 검증: 평균 경로 0 시점은 0', es.path.find((p) => p.k === 0).mean === 0);
  const fwd = bars.c.map((x, i) => (i + 5 < bars.c.length ? bars.c[i + 5] / x - 1 : NaN)), fq = EV.factorQuantiles(fwd, bars.c, 5, 5);
  check('분위 분석: 완전한 지표면 IC=1', near(fq.ic, 1, 1e-9) && fq.rows[4].mean > fq.rows[0].mean);
  const rnd = S.rng(8), noise = bars.c.map(() => rnd.normal()), fq2 = EV.factorQuantiles(noise, bars.c, 5, 5);
  check('분위 분석: 무작위 지표면 IC 가 0 근처', Math.abs(fq2.ic) < 0.08, String(fq2.ic));
  check('뉴스 낱말: 긍정/부정', A.headlineTone('삼성전자 급등, 사상 최대 실적') === 1 && A.headlineTone('Shares plunge after earnings miss') === -1 && A.headlineTone('주주총회 개최') === 0);
  const nl = A.newsLens([{ title: '급등', t: 1000, source: 'a' }, { title: '상승 랠리', t: 1000, source: 'b' }, { title: '호실적', t: 1000, source: 'a' }, { title: '강세', t: 1000, source: 'c' }, { title: '하락', t: 1000, source: 'c' }], 2000);
  check('뉴스 근거: 매체 수와 방향', nl.publishers === 3 && nl.items[0].dir === 1);
  const ps = A.positionSize({ capital: 10000000, riskPct: 0.01, entry: 50000, stop: 47500 });
  check('수량 계산: 위험 10만원 / 주당 2,500원 = 40주', ps.qty === 40 && ps.value === 2000000);
  const rl = A.riskLevels(bars);
  check('참고 가격선', rl.stop < rl.price && rl.target > rl.price && near(rl.rr, 1.5));
  const rk = A.riskLens(bars, S.simpleReturns(bars.c));
  check('위험: 자기 자신 기준 베타 1', near(rk.beta, 1, 1e-6) && rk.vol > 0 && rk.mdd < 0, JSON.stringify(rk));
  const qs = A.quickScan(upb);
  check('훑어보기', qs && qs.tags.length > 0 && I.isNum(qs.techScore), JSON.stringify(qs && qs.tags));
  const ml = A.macroLens({ vix: Array.from({ length: 252 }, (_, i) => 14 + (i % 5) * 0.1), spx: Array.from({ length: 260 }, (_, i) => 100 + i), tnx: Array.from({ length: 30 }, () => 4.2), fx: Array.from({ length: 30 }, (_, i) => 100 + i * 0.2), fxName: '달러 지수' });
  check('거시 근거', ml.items.length >= 5 && ml.items[0].dir === 1 && ml.items[2].dir === 1, JSON.stringify(ml.items.map((x) => x.dir)));
  const ic = A.investorChecklists({ ratios: { byKey: { roe: 0.2, opMargin: 0.3, debtEquity: 0.2, interestCover: 20, fcfMargin: 0.2, per: 12, pbr: 1.2, currentRatio: 2.5, divYield: 0.02, niGrowth: 0.2, revGrowth: 0.1, cashConv: 1.2 }, eps: 5, bvps: 50, sameCurrency: true },
    fund: { annual: { NetIncome: [{ date: 'a', value: 1 }, { date: 'b', value: 2 }, { date: 'c', value: 3 }] } }, bars: upb, price: 60, dcfPerShare: 90, marketUp: true });
  check('점검표 다섯 가지', ic.length === 5 && ic[0].passed === 7 && ic[1].passed === 7 && ic[2].passed === 5, JSON.stringify(ic.map((x) => `${x.id}:${x.passed}/${x.known}`)));
  const snap = AX.agentSnapshot(bars, { bars: 30, symbol: 'TEST' });
  check('AI 요약: 30행과 머리글', snap.rows.length === 30 && snap.csv.split('\n').length === 31 && JSON.parse(snap.json).summary.symbol === 'TEST');
  const dec = (x) => (String(x).split('.')[1] || '').length, sm = snap.summary;
  check('AI 요약: 비율·점수는 소수 둘째 자리까지, 신호는 40건까지', dec(sm.changePct) <= 2 && dec(sm.techScore) <= 2 && dec(sm.annualVolPct) <= 2 && sm.events.length <= 40 && sm.eventsTotal >= sm.events.length && snap.rows.every((r) => r.rsi14 === null || dec(r.rsi14) <= 2), JSON.stringify([sm.changePct, sm.techScore, sm.events.length, sm.eventsTotal]));
});

section('전략 모의 운용', () => {
  // 봉을 하나씩 먹여 가며 적은 체결이, 같은 구간을 한 번에 돌린 백테스트와 같아야 한다(같은 엔진, 미래 봉을 쓰지 않음)
  const full = synth(900, { seed: 11 }), s0 = 500;
  const cut = (m) => ({ t: full.t.slice(0, m), o: full.o.slice(0, m), h: full.h.slice(0, m), l: full.l.slice(0, m), c: full.c.slice(0, m), v: full.v.slice(0, m), gmtoffset: 0 });
  const cases = [
    ['이동평균 교차', { mode: 'preset', strat: 'smaCross', params: { fast: 5, slow: 20 }, opts: { feeBps: 5, slipBps: 5 } }],
    ['RSI 되돌림 + 손절·익절', { mode: 'preset', strat: 'rsiReversion', params: {}, opts: { feeBps: 5, slipBps: 5, stopLossPct: 4, takeProfitPct: 6 } }],
    ['고가 돌파 + 추적 손절 + 보유 만료', { mode: 'preset', strat: 'donchian', params: {}, opts: { feeBps: 0, slipBps: 0, trailingPct: 5, maxHoldBars: 15 } }],
    ['수식 + 종가 체결', { mode: 'formula', entry: 'cross(sma(5), sma(20))', exit: 'crossdown(sma(5), sma(20))', opts: { execution: 'close' } }],
    ['변동성 돌파(당일 청산)', { mode: 'preset', strat: 'volBreakout', params: {}, opts: {} }],
  ];
  for (const [label, cfg] of cases) {
    const run = PP.newRun({ symbol: 'T', name: 'T', interval: '1d', cfg }, cut(s0 + 1), full.t[s0] + 3600);
    let ahead = 0, firstWait = null;
    for (let m = s0 + 1; m <= 900; m++) {
      const b = cut(m);
      for (const now of [b.t[m - 1] + 3600, b.t[m - 1] + 86400]) {   // 한 봉을 두 번 본다: 만들어지는 중, 끝난 뒤
        const ev = PP.evaluate(run, b, now);
        if (firstWait === null) firstWait = ev.status;
        if (ev.status !== 'ok') continue;
        for (const e of PP.mergeEvents(run, ev, now)) if (e.t > b.t[m - 1] || e.seenAt < e.t) ahead++;
      }
    }
    const strat = PP.strategyOf(cfg), whole = B.runStrategy(full, strat, { ...strat.defaults, ...(cfg.params || {}) }, { ...cfg.opts, startIdx: strat.custom ? s0 + 1 : s0 });
    const want = whole.trades.map((t) => `${full.t[t.entryIdx]}@${t.entryPrice.toFixed(6)}>${t.open ? 'open' : `${full.t[t.exitIdx]}@${t.exitPrice.toFixed(6)}`}`).join('|');
    const got = PP.tradePairs(run).map((p) => `${p.entry.t}@${p.entry.price.toFixed(6)}>${p.exit ? `${p.exit.t}@${p.exit.price.toFixed(6)}` : 'open'}`).join('|');
    check(`${label}: 봉을 하나씩 먹인 체결 = 한 번에 돌린 체결`, whole.trades.length >= 3 && got === want, `거래 ${whole.trades.length} / 기록 ${PP.tradePairs(run).length}`);
    check(`${label}: 미래 봉을 쓰지 않고, 적어 둔 것과 어긋나지 않음`, ahead === 0 && run.mismatch === null && firstWait === 'waiting', `${ahead} ${JSON.stringify(run.mismatch)} ${firstWait}`);
    const sm = PP.summarizeRun(run), closed = whole.trades.filter((t) => !t.open);
    check(`${label}: 요약의 끝난 거래 수와 승 수`, sm.closed === closed.length && sm.wins === closed.filter((t) => t.ret > 0).length && sm.holding === whole.trades.some((t) => t.open));
  }
  // 만들어지는 중인 봉의 종가로 나가는 청산(보유 기간 만료)은 봉이 끝나야 적는다
  const cfgH = { mode: 'formula', entry: '1', exit: '0', opts: { maxHoldBars: 2, feeBps: 0, slipBps: 0 } };
  const runH = PP.newRun({ symbol: 'T', name: 'T', interval: '1d', cfg: cfgH }, cut(601), full.t[600] + 60);
  const b4 = cut(604), early = PP.evaluate(runH, b4, b4.t[603] + 3600), lateEv = PP.evaluate(runH, b4, b4.t[603] + 86400);
  check('보유 기간 만료: 봉이 끝나기 전에는 청산을 적지 않고 보유로 본다', early.status === 'ok' && early.events.length === 1 && early.pos === 1 && lateEv.events.length === 2 && lateEv.events[1].reason === '보유 기간 만료', JSON.stringify([early.events.length, early.pos, lateEv.events.length]));
  // 끝난 마지막 봉에서 조건이 참이면 '다음 봉에 체결 예정'으로 알린다
  const cfgP = { mode: 'formula', entry: '1', exit: '0', opts: {} }, runP = PP.newRun({ symbol: 'T', name: 'T', interval: '1d', cfg: cfgP }, cut(601), full.t[600] + 60);
  const evP = PP.evaluate(runP, cut(602), full.t[601] + 86400), evP2 = PP.evaluate(runP, cut(602), full.t[601] + 600);
  check('체결 예정과 지금 봉 기준 조건', evP.status === 'ok' && evP.pos === 1 && evP.pending === null && evP.events[0].t === full.t[601] && evP2.live && evP2.live[0].label === '진입' && evP2.live[0].on === true, JSON.stringify([evP.pos, evP.pending, evP2.live]));
  const runQ = PP.newRun({ symbol: 'T', name: 'T', interval: '1d', cfg: { mode: 'formula', entry: 'close > 0', exit: '0', opts: {} } }, cut(601), full.t[600] + 60);
  check('시작 직후에는 새 봉을 기다린다', PP.evaluate(runQ, cut(601), full.t[600] + 86400).status === 'waiting');
  // 분봉: 마지막 줄이 "지금 값만 담은 줄"(봉 경계가 아닌 시각, 시가=고가=저가=종가)일 때 그 줄을 쓰지 않는다
  const m1 = (() => { const z = synth(400, { seed: 21, sigma: 0.002 }); z.t = z.t.map((_, i) => 1700000040 + i * 60); return z; })();
  const withQuote = (m, sec) => { const b = { t: m1.t.slice(0, m), o: m1.o.slice(0, m), h: m1.h.slice(0, m), l: m1.l.slice(0, m), c: m1.c.slice(0, m), v: m1.v.slice(0, m), gmtoffset: 0 }, px = m1.o[m] * 1.001; b.t.push(m1.t[m] + sec); for (const k of ['o', 'h', 'l', 'c']) b[k].push(px); b.v.push(0); return b; };
  const cfgM = { mode: 'formula', entry: 'close > sma(5)', exit: 'close < sma(5)', opts: { feeBps: 5, slipBps: 5 } };
  const nowM = m1.t[200] + 17, runM = PP.newRun({ symbol: 'T', name: 'T', interval: '1m', cfg: cfgM }, withQuote(200, 17), nowM);
  check('분봉: 시작 봉은 지금 만들어지고 있는 봉', runM.startT === m1.t[200] && PP.usableEnd(withQuote(200, 17), '1m', nowM).last === 199 && PP.evaluate(runM, withQuote(200, 17), nowM).status === 'waiting', String(runM.startT - m1.t[200]));
  let aheadM = 0;
  for (let m = 201; m < 399; m++) for (const sec of [7, 31, 55]) { const now = m1.t[m] + sec, ev = PP.evaluate(runM, withQuote(m, sec), now); if (ev.status === 'ok') for (const e of PP.mergeEvents(runM, ev, now)) if (e.t + 60 > now) aheadM++; }
  const wholeM = B.runStrategy({ ...m1, t: m1.t.slice(0, 399), o: m1.o.slice(0, 399), h: m1.h.slice(0, 399), l: m1.l.slice(0, 399), c: m1.c.slice(0, 399) }, PP.strategyOf(cfgM), {}, { ...cfgM.opts, startIdx: 200 });
  const wantM = wholeM.trades.map((t) => `${m1.t[t.entryIdx]}@${t.entryPrice.toFixed(6)}>${t.open ? 'open' : `${m1.t[t.exitIdx]}@${t.exitPrice.toFixed(6)}`}`).join('|');
  const gotM = PP.tradePairs(runM).map((p) => `${p.entry.t}@${p.entry.price.toFixed(6)}>${p.exit ? `${p.exit.t}@${p.exit.price.toFixed(6)}` : 'open'}`).join('|');
  check('분봉: 지금 값만 담은 줄을 섞어 먹여도 체결은 완성된 봉으로만, 한 번에 돌린 것과 같음', wholeM.trades.length >= 10 && gotM === wantM && runM.mismatch === null, `거래 ${wholeM.trades.length} / 기록 ${PP.tradePairs(runM).length}`);
  check('분봉: 체결은 그 봉이 끝난 뒤에만 적힌다', aheadM === 0 && runM.events.every((e) => e.t % 60 === 0), String(aheadM));
  // 시작 봉이 받아 온 기간 밖으로 밀려나면 멈춘다
  const tail = { t: full.t.slice(700), o: full.o.slice(700), h: full.h.slice(700), l: full.l.slice(700), c: full.c.slice(700), v: full.v.slice(700), gmtoffset: 0 };
  check('시작 봉이 창 밖이면 이어 계산하지 않는다', PP.evaluate(runQ, tail, full.t[899] + 86400).status === 'truncated');
  // 화면을 닫아 둔 사이의 체결은 뒤늦게 적었다고 표시한다
  const runL = PP.newRun({ symbol: 'T', name: 'T', interval: '1d', cfg: cases[0][1] }, cut(s0 + 1), full.t[s0] + 3600);
  const freshL = PP.mergeEvents(runL, PP.evaluate(runL, full, full.t[899] + 86400), full.t[899] + 86400);
  check('뒤늦게 적은 체결 표시', freshL.length > 2 && freshL[0].late === true && freshL.every((e) => e.seenAt >= e.t));
  // 시세가 뒤에 고쳐져 적어 둔 진입가와 달라지면 표시한다(적어 둔 값은 그대로 둔다)
  const kept = runL.events[0].price; runL.events[0].price = kept * 1.01;
  PP.mergeEvents(runL, PP.evaluate(runL, full, full.t[899] + 86400), full.t[899] + 86400);
  check('적어 둔 것과 다시 계산한 것이 다르면 표시', runL.mismatch && runL.mismatch.count === 1 && runL.events[0].price === kept * 1.01);
});

section('한국 종목 수급·실적 추정', () => {
  // 손으로 따라갈 수 있는 닷새치
  const F = [
    { date: '2026-12-01', foreign: 100, organ: -40, individual: -50, close: 1000 },
    { date: '2026-12-02', foreign: -30, organ: 20, individual: 5, close: 1100 },
    { date: '2026-12-03', foreign: 50, organ: null, individual: -60, close: 1200 },
    { date: '2026-12-04', foreign: 70, organ: -10, individual: -55, close: 900 },
    { date: '2026-12-07', foreign: 10, organ: -5, individual: 0, close: 950 },
  ];
  const cum = KR.cumulativeFlows(F);
  check('누적 순매수: 날마다 더한 값', cum.foreign.join() === '100,70,120,190,200' && cum.organ.join() === '-40,-20,-20,-30,-35' && cum.individual.join() === '-50,-45,-105,-160,-160', cum.foreign.join());
  check('누적 순매수: 날짜를 초로', cum.t[0] === Date.UTC(2026, 11, 1) / 1000 && cum.t[4] - cum.t[3] === 3 * 86400);
  const w3 = KR.flowWindow(F, 3), w9 = KR.flowWindow(F, 9);
  check('구간 합계: 최근 3거래일', w3.days === 3 && w3.from === '2026-12-03' && w3.to === '2026-12-07' && w3.foreign.qty === 130 && w3.organ.qty === -15 && w3.individual.qty === -115);
  check('구간 어림 금액: 수량 × 그날 종가의 합', w3.foreign.amount === 50 * 1200 + 70 * 900 + 10 * 950 && w3.organ.amount === -10 * 900 - 5 * 950, String(w3.foreign.amount));
  check('구간이 자료보다 길면 있는 만큼만', w9.days === 5 && w9.foreign.qty === 200 && w9.from === '2026-12-01');
  check('이어지는 흐름: 방향과 일수', KR.streak(F, 'foreign').dir === 1 && KR.streak(F, 'foreign').days === 3 && KR.streak(F, 'organ').dir === -1 && KR.streak(F, 'organ').days === 2 && KR.streak(F, 'individual').days === 0);
  check('빈 자료', KR.cumulativeFlows([]).t.length === 0 && Number.isNaN(KR.flowWindow([], 5).foreign.qty) && KR.streak([], 'foreign').days === 0);
  // 실적 표: 연간(한 해 전 = 한 칸 앞), 분기(한 해 전 = 네 칸 앞)
  const annual = { periods: [{ title: '2024.12', est: false }, { title: '2025.12', est: false }, { title: '2026.12', est: true }], rows: [{ title: '매출액', values: [200, 250, 300] }, { title: '영업이익', values: [-10, 20, 30] }] };
  const gA = KR.growthRows(annual, '매출액', 1), gO = KR.growthRows(annual, '영업이익', 1);
  check('연간 증감률', near(gA[1].yoy, 0.25) && near(gA[2].yoy, 0.2) && Number.isNaN(gA[0].yoy) && gA[2].est === true && gA[1].est === false);
  check('앞 값이 적자이면 증감률을 비운다', Number.isNaN(gO[1].yoy) && near(gO[2].yoy, 0.5));
  const quarter = { periods: ['2025.09', '2025.12', '2026.03', '2026.06', '2026.09', '2026.12'].map((t, i) => ({ title: t, est: i === 5 })), rows: [{ title: '매출액', values: [100, 110, 120, 130, 150, 165] }] };
  const gQ = KR.growthRows(quarter, '매출액', 4);
  check('분기 증감률: 앞 분기 대비와 한 해 전 대비', near(gQ[5].prev, 0.1) && near(gQ[5].yoy, 0.5) && near(gQ[4].yoy, 0.5) && Number.isNaN(gQ[3].yoy) && near(gQ[1].prev, 0.1));
  check('없는 항목은 빈 목록', KR.growthRows(annual, '없는 줄', 1).length === 0 && KR.growthRows(null, '매출액').length === 0);
  // 부호가 바뀐 분기는 말로. 숫자(prev·yoy)는 그대로 둔다
  const gT = KR.growthRows({ periods: [1, 2, 3, 4, 5].map((i) => ({ title: `Q${i}` })), rows: [{ title: '영업이익', values: [-4217, 4189, -4217, -100, 1659] }] }, '영업이익', 4);
  check('흑자 전환·적자 전환·적자 지속', JSON.stringify(gT.map((x) => [x.prevTurn, x.yoyTurn])) === JSON.stringify([['', ''], ['흑자 전환', ''], ['적자 전환', ''], ['적자 지속', ''], ['흑자 전환', '흑자 전환']]) && Math.abs(gT[2].prev - (-4217 / 4189 - 1)) < 1e-12 && Number.isNaN(gT[4].yoy), JSON.stringify(gT));
  check('값이 없거나 흑자가 이어지면 말이 없음', [KR.turn(NaN, 1), KR.turn(1, null), KR.turn(5, 3), KR.turn(0, 3), KR.turn(3, 0)].join('|') === '||||흑자 전환');
  check('우선주의 보통주 기호', [['005935.KS', '005930.KS'], ['00088K.KS', '000880.KS'], ['005930.KS', null], ['0126Z0.KS', null], ['247540.KQ', null], ['NVDA', null], ['BRK-B', null]].every(([a, b]) => KR.commonSymbol(a) === b));
  // 삼성전자우의 실제 모양: 567 + 372 + 374 + 4,601 = 5,914. 추정 분기는 세지 않는다
  const dq = (v) => ({ periods: ['2025.09', '2025.12', '2026.03', '2026.06', '2026.09', '2026.12'].map((title, i) => ({ title, est: i === 5 })), rows: [{ title: '주당배당금', values: v }] }), d1 = KR.dividendBasis(5914, dq([370, 567, 372, 374, 4601, 900])), d2 = KR.dividendBasis(5070, dq([1000, 1605, 1143, 1155, 1167, null]));
  check('주당 배당이 최근 4분기 합계인지, 절반을 넘는 분기가 있는지', d1.sum4 && d1.big.period === '2026.09' && d1.big.value === 4601 && d2.sum4 && d2.big === null && !KR.dividendBasis(1669, dq([370, 567, 372, 374, 4601, 900])).sum4 && !KR.dividendBasis(5914, null).sum4, JSON.stringify([d1, d2]));
  check('개장 전 0 으로 되돌린 등락', KR.flatPeers([0, 0, 0].map((changePct) => ({ changePct }))) && !KR.flatPeers([0, 0, 0.1].map((changePct) => ({ changePct }))) && !KR.flatPeers([{ changePct: 0 }, { changePct: 0 }]) && !KR.flatPeers([{ changePct: null }, { changePct: null }, { changePct: null }]) && !KR.flatPeers(null));
  check('목표가 괴리와 52주 자리', near(KR.upside(120, 100), 0.2) && Number.isNaN(KR.upside(120, 0)) && near(KR.rangePos(150, 100, 200), 0.5) && KR.rangePos(250, 100, 200) === 1 && Number.isNaN(KR.rangePos(150, 200, 200)));
  check('투자의견을 말로', KR.recommWord(4.0) === '매수' && KR.recommWord(3.2) === '중립' && KR.recommWord(4.6) === '적극 매수' && KR.recommWord(1.2) === '적극 매도' && KR.recommWord(NaN) === '');
});

section('기계학습 팩터 모델', () => {
  const r = S.rng(11);
  // 릿지: 손으로 풀 수 있는 예제. x = -1, 0, 1 / y = -2, 0, 2 → 벌점이 없으면 y = 2x, 벌점이 표본 수와 같으면(대각선이 두 배) 기울기가 절반
  const X1 = [[-1], [0], [1]].map((a) => Float64Array.from(a));
  const m0 = ML.fitRidge(X1, [-2, 0, 2], { lambda: 0 }), m1 = ML.fitRidge(X1, [-2, 0, 2], { lambda: 1 });
  check('릿지: 벌점이 없으면 최소제곱과 같다', near(m0.predict([1]), 2, 1e-9) && near(m0.predict([-0.5]), -1, 1e-9));
  check('릿지: 벌점이 표본 수와 같으면 기울기가 절반', near(m1.predict([1]), 1, 1e-9) && near(m1.predict([0]), 0, 1e-9));
  const N = 800, XA = [], yA = [];
  for (let i = 0; i < N; i++) { const a = r.normal(), b = r.normal(), c = r.normal(); XA.push(Float64Array.from([a, b, c])); yA.push(2 * a - 3 * b + 0.01 * r.normal()); }
  const m2 = ML.fitRidge(XA, yA, { lambda: 1e-6 }), d = (x) => m2.predict(x) - m2.predict([0, 0, 0]);
  check('릿지: 심어 둔 계수를 되찾는다', nearAbs(d([1, 0, 0]), 2, 0.01) && nearAbs(d([0, 1, 0]), -3, 0.01) && nearAbs(d([0, 0, 1]), 0, 0.01), `${d([1, 0, 0])} ${d([0, 1, 0])}`);
  check('릿지: 무게가 큰 특성 순서', m2.importance[1] > m2.importance[0] && m2.importance[0] > m2.importance[2] * 50);
  // 부스팅: 계단 함수(경계는 부스팅이 쓰는 분위 경계 가운데 하나)
  const sorted = XA.map((x) => x[0]).sort((a, b) => a - b), thr = sorted[400], yS = XA.map((x) => (x[0] >= thr ? 1 : -1));
  const mb = ML.fitBoost(XA, yS, { rounds: 40, rate: 0.3 });
  let mono = true; for (let i = 1; i < mb.mse.length; i++) if (mb.mse[i] > mb.mse[i - 1] + 1e-12) mono = false;
  const errB = XA.filter((x, i) => Math.sign(mb.predict(x)) !== yS[i]).length;
  check('부스팅: 학습 오차가 회를 거듭할수록 줄어든다', mono && mb.mse.length >= 10 && mb.mse[mb.mse.length - 1] < 1e-6, String(mb.mse[mb.mse.length - 1]));
  check('부스팅: 계단 함수를 맞히고 그 특성만 쓴다', errB === 0 && mb.importance[0] > 0.999 * mb.importance.reduce((s, v) => s + v, 0), String(errB));
  const yV = XA.map((x) => Math.abs(x[0])), mbV = ML.fitBoost(XA, yV, { rounds: 200, rate: 0.2 }), mrV = ML.fitRidge(XA, yV, { lambda: 1e-6 });
  const mseOf = (m, y) => S.mean(XA.map((x, i) => (m.predict(x) - y[i]) ** 2));
  check('부스팅: 직선으로는 못 맞히는 모양(절댓값)을 맞힌다', mseOf(mbV, yV) < 0.25 * mseOf(mrV, yV), `${mseOf(mbV, yV)} / ${mseOf(mrV, yV)}`);
  // 순위 상관. 손으로: 순위 차 1,-1,1,-1,0 → 1 - 6×4/(5×24) = 0.8
  check('순위 상관', near(ML.rankCorr([1, 2, 3, 4], [10, 20, 30, 40]), 1) && near(ML.rankCorr([1, 2, 3, 4], [4, 3, 2, 1]), -1) && near(ML.rankCorr([1, 2, 3, 4, 5], [2, 1, 4, 3, 5]), 0.8));
  const it = ML.icTest(0.1, 1000, 5);
  check('순위 상관의 t 값: 겹치는 만큼 표본 수를 줄인다', near(it.nEff, 200) && near(it.t, 0.1 * Math.sqrt(198 / 0.99), 1e-9) && it.p > 0.1 && it.p < 0.2);
  // 특성은 과거만 본다: 뒤쪽 봉이 없어도 앞쪽 특성은 그대로
  const full = synth(900, { seed: 5 }), cut = (m) => ({ t: full.t.slice(0, m), o: full.o.slice(0, m), h: full.h.slice(0, m), l: full.l.slice(0, m), c: full.c.slice(0, m), v: full.v.slice(0, m) });
  const fa = ML.buildFeatures(full), fb = ML.buildFeatures(cut(700)); let same = true, cnt = 0;
  for (const [k] of ML.FEATURES) for (let i = 252; i < 700; i++) { cnt++; if (!near(fa[k][i], fb[k][i], 1e-9)) same = false; }
  check('특성은 그 봉까지의 자료로만 만든다', same && cnt === 15 * 448);
  check('처음 252봉은 쓰지 않는다', ML.FEATURES.every(([k]) => Number.isNaN(fa[k][251])) && ML.FEATURES.every(([k]) => S.isNum(fa[k][260])));
  const keys = ML.usableFeatures(full).used, sm = ML.makeSamples(full, 5, keys), j = sm.idx.indexOf(400);
  check('표본의 목표 수익률과 확정 시각', keys.length === 15 && near(sm.y[j], full.c[405] / full.c[400] - 1) && sm.tEnd[j] === full.t[405] && sm.y.slice(-5).every((v) => Number.isNaN(v)) && S.isNum(sm.y[sm.y.length - 6]));
  const noVol = { ...full, v: full.v.map(() => 0) };
  check('값이 없는 특성(거래량 없는 자산)은 뺀다', ML.usableFeatures(noVol).dropped.join() === 'vr' && ML.usableFeatures(noVol).used.length === 14);
  // 걸어가며 검증
  const wf = ML.walkForward(sm, { model: 'ridge', horizon: 5, folds: 5 });
  check('검증: 학습 표본의 목표는 검증 구간이 시작되기 전에 확정된 것뿐', wf.ok && wf.folds.length === 5 && wf.folds.every((f) => f.maxTrainEnd < f.testStart) && wf.folds.every((f, i) => i === 0 || f.nTrain > wf.folds[i - 1].nTrain));
  check('검증: 예측 수와 봉 번호', wf.n === wf.preds.length && wf.at.every((k, i) => i === 0 || k > wf.at[i - 1]) && wf.firstIdx > 252 + 300 && wf.latest && wf.latest.idx === 899 && wf.latest.known === false, `${wf.firstIdx}`);
  const long = synth(3000, { seed: 9, mu: 0 }), sl = ML.makeSamples(long, 5, ML.usableFeatures(long).used);
  const wr = ML.walkForward(sl, { model: 'ridge', horizon: 5 }), wb = ML.walkForward(sl, { model: 'boost', horizon: 5 });
  // 예측할 것이 없는 자료(무작위 걸음)에서는 순위 상관이 0 근처여야 한다. 한 벌로는 흔들리므로 여섯 벌의 평균을 본다
  // (24벌로 재 보니 5봉 기준 평균 -0.01, 표준편차 0.04 였다. 0보다 아주 조금 아래로 치우친다)
  const noise = { ridge: [], boost: [] };
  for (let sd = 1; sd <= 6; sd++) { const z = synth(3000, { seed: sd * 7 + 1, mu: 0 }), zs = ML.makeSamples(z, 5, ML.usableFeatures(z).used); for (const m of ['ridge', 'boost']) noise[m].push(ML.walkForward(zs, { model: m, horizon: 5 }).ic); }
  check('검증: 무작위 걸음에서는 순위 상관이 0 근처', wr.ok && wb.ok && ['ridge', 'boost'].every((m) => Math.abs(S.mean(noise[m])) < 0.05 && noise[m].every((x) => Math.abs(x) < 0.2)), `${S.mean(noise.ridge)} ${S.mean(noise.boost)}`);
  const planted = { ...sl, y: sl.y.map((v, i) => (S.isNum(v) ? 0.02 * sl.X[i][7] + 0.005 * r.normal() : NaN)) };
  const wp = ML.walkForward(planted, { model: 'ridge', horizon: 1 }), wpb = ML.walkForward(planted, { model: 'boost', horizon: 1 });
  check('검증: 심어 둔 신호는 찾아낸다', wp.ic > 0.5 && wpb.ic > 0.4 && wp.p < 0.001 && wpb.p < 0.001, `${wp.ic} ${wpb.ic}`);
  check('검증: 부스팅이 심어 둔 특성을 가장 무겁게 본다', wpb.importance.indexOf(Math.max(...wpb.importance)) === 7 && near(wpb.importance.reduce((s, v) => s + v, 0), 1, 1e-9), wpb.importance.map((v) => v.toFixed(2)).join());
  check('검증: 다섯 묶음의 평균이 예측 순서대로', wp.quint.length === 5 && wp.quint[4].mean > wp.quint[2].mean && wp.quint[2].mean > wp.quint[0].mean && wp.quint.reduce((s, q) => s + q.n, 0) === wp.n);
  const other = synth(3000, { seed: 10, mu: 0 }), so = ML.makeSamples(other, 5, ML.usableFeatures(other).used);
  const wx = ML.walkForward(sl, { model: 'ridge', horizon: 5, extra: [so] });
  check('검증: 다른 종목 표본을 보태도 확정 시각을 지킨다', wx.ok && wx.folds.every((f, i) => f.nTrain > wr.folds[i].nTrain && f.maxTrainEnd < f.testStart));
  check('검증: 표본이 모자라면 멈춘다', ML.walkForward(ML.makeSamples(cut(500), 5, keys), {}).ok === false);
  const sg = ML.signalsFromPreds(long.c.length, wr);
  check('예측을 신호로: 검증 구간 밖에는 신호가 없다', sg.entry.slice(0, wr.firstIdx).every((x) => !x) && sg.exit.slice(0, wr.firstIdx).every((x) => !x) && wr.at.every((k, i) => sg.entry[k] === (wr.preds[i] > 0) && sg.exit[k] === (wr.preds[i] <= 0)));
});

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
