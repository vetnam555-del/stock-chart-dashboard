// 백테스트 통계의 출발점과 비용 검산(lib/backtest.js): 변동성 돌파의 첫 봉 거래, 비교 기준(사서 보유)의 진입 비용, 워크포워드의 구간 경계.
// 실행(stock_dashboard 폴더에서): jsc -m tests/backtest_costs.mjs
// 기대값은 봉 몇 개를 손으로 따라가 적은 식이다(엔진을 돌려 얻은 값을 베낀 것이 아니다).
import * as B from '../web/js/lib/backtest.js';
import * as ST from '../web/js/lib/strategies.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };
const near = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const T0 = 1767571200, D = 86400;   // 2026-01-05(월)

// ---------------------------------------------------------------- 변동성 돌파(k = 0.5)
// 봉0: 시 100 고 102 저 98 종 100 (변동폭 4)
// 봉1: 시 100 고 105 저 99 종 104 → 목표 100 + 0.5×4 = 102, 고가가 닿음 → 102에 사서 104에 판다
// 봉2: 시 104 고 105 저 103 종 103 → 목표 104 + 0.5×6 = 107, 닿지 않음
// 봉3: 시 103 고 106 저 102 종 105 → 목표 103 + 0.5×2 = 104, 닿음 → 104에 사서 105에 판다
{
  const o = [100, 100, 104, 103], h = [102, 105, 105, 106], l = [98, 99, 103, 102], c = [100, 104, 103, 105];
  const bars = { t: [0, 1, 2, 3].map((k) => T0 + k * D), o, h, l, c, v: [1, 1, 1, 1], gmtoffset: 0 }, vb = ST.strategyById('volBreakout');
  const r0 = B.runStrategy(bars, vb, { k: 0.5, maFilter: 0 }, { feeBps: 0, slipBps: 0 });
  check('변동성 돌파: 거래 2번(첫 봉 포함)', r0.trades.length === 2 && r0.trades[0].entryIdx === 1, JSON.stringify(r0.trades.map((x) => x.entryIdx)));
  check('변동성 돌파(비용 0): 총수익률 = 104/102 × 105/104 − 1 = 105/102 − 1', near(r0.stats.totalReturn, 105 / 102 - 1), `${r0.stats.totalReturn}`);
  check('변동성 돌파(비용 0): 사서 보유 = 봉1 시가 100 → 봉3 종가 105', near(r0.benchStats.totalReturn, 0.05), `${r0.benchStats.totalReturn}`);
  const r1 = B.runStrategy(bars, vb, { k: 0.5, maFilter: 0 }, { feeBps: 10, slipBps: 10 });
  const s = 0.001, f = 0.001, leg = (buy, sell) => (sell * (1 - s) * (1 - f)) / (buy * (1 + s) * (1 + f));
  check('변동성 돌파(수수료·슬리피지 0.1%): 총수익률 = 두 거래의 곱', near(r1.stats.totalReturn, leg(102, 104) * leg(104, 105) - 1), `${r1.stats.totalReturn}`);
  check('변동성 돌파(수수료·슬리피지 0.1%): 사서 보유에 진입 비용 = 105/(100×1.001×1.001) − 1', near(r1.benchStats.totalReturn, 105 / (100 * 1.001 * 1.001) - 1), `${r1.benchStats.totalReturn}`);
  check('변동성 돌파: 거래 목록과 통계가 맞음', near(r1.stats.totalReturn, r1.trades.reduce((a, x) => a * (1 + x.ret), 1) - 1));
  check('변동성 돌파: 곡선 끝값 = 1 + 총수익률', near(r1.equity[r1.equity.length - 1], 1 + r1.stats.totalReturn) && near(r1.bench[r1.bench.length - 1], 1 + r1.benchStats.totalReturn));
}

// ---------------------------------------------------------------- 다른 전략의 비교 기준과 같은 계산인지(사서 보유 전략, 다음 봉 시가 체결)
{
  const c = [100, 100, 110, 121], bars = { t: [0, 1, 2, 3].map((k) => T0 + k * D), o: [100, 100, 105, 120], h: c, l: c, c, v: [1, 1, 1, 1], gmtoffset: 0 };
  const r = B.runStrategy(bars, ST.strategyById('buyHold'), {}, { feeBps: 10, slipBps: 10 });
  check('사서 보유 기준: 봉1 시가 100×1.001에 수수료 0.1% → 봉3 종가 121', near(r.benchStats.totalReturn, 121 / (100 * 1.001 * 1.001) - 1), `${r.benchStats.totalReturn}`);
}

// ---------------------------------------------------------------- 워크포워드: 값이 늘 100인 봉 140개, 학습 60 · 시험 20 → 시험 구간 3개
// 사서 보유 전략은 구간마다 첫 봉 다음 시가에 산다: 남는 비율 A = 1/(1.0005 × 1.0005) (슬리피지·수수료 0.05%씩)
// 앞 두 구간은 끝 종가에 판 것으로 보고 B = (1 − 0.0005) × (1 − 0.0005) 가 더 곱해진다. 마지막 구간은 평가만.
{
  const n = 140, c = Array.from({ length: n }, () => 100), bars = { t: c.map((_, k) => T0 + k * D), o: c, h: c, l: c, c, v: c.map(() => 1), gmtoffset: 0 };
  const w = B.walkForward(bars, ST.strategyById('buyHold'), {}, { feeBps: 5, slipBps: 5 }, { train: 60, test: 20, minTrades: 0 });
  const A = 1 / (1.0005 * 1.0005), Bk = 0.9995 * 0.9995;
  check('워크포워드: 시험 구간 3개', w && w.folds.length === 3, w ? `${w.folds.length}` : 'null');
  check('워크포워드: 끝 자산 = A³ × B²', near(w.equity[w.equity.length - 1], A ** 3 * Bk ** 2), `${w.equity[w.equity.length - 1]} 기대 ${A ** 3 * Bk ** 2}`);
  check('워크포워드: 앞 구간 수익률에 경계 매도 비용 포함 = A × B − 1', near(w.folds[0].testReturn, A * Bk - 1) && near(w.folds[1].testReturn, A * Bk - 1), `${w.folds[0].testReturn}`);
  check('워크포워드: 마지막 구간은 평가만 = A − 1', near(w.folds[2].testReturn, A - 1) && w.folds[2].boundaryCost === 0);
  check('워크포워드: 경계 비용을 적어 둠 = 1 − B', near(w.folds[0].boundaryCost, 1 - Bk));
  check('워크포워드: 사서 보유 기준에 진입 비용 = A − 1(한 번만 산다)', near(w.benchStats.totalReturn, A - 1) && near(w.bench[w.bench.length - 1], A), `${w.benchStats.totalReturn}`);
  check('워크포워드: 곡선과 시각의 길이가 같음', w.equity.length === w.t.length && w.bench.length === w.t.length);
  check('워크포워드: 첫 점은 시험 구간 앞 종가 시각', w.t[0] === bars.t[59]);
}

// ---------------------------------------------------------------- 연환산 값이 없는 기간의 순위(독립 재점검 지적)
// 1분봉 한 장(381봉)은 샤프를 연환산하지 않는다(NaN). 그래도 아무 조합이나 1등이 되면 안 되고, 봉 하나 기준 샤프 순서대로 줄 서야 한다.
{
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const mk = (times) => { const b = { t: [], o: [], h: [], l: [], c: [], v: [], gmtoffset: 32400 }; let p = 100; for (const t of times) { const o = p, c = p * (1 + (rnd() - 0.5) * 0.004); b.t.push(t); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) * 1.0005); b.l.push(Math.min(o, c) * 0.9995); b.v.push(1000); p = c; } return b; };
  const one = mk(Array.from({ length: 381 }, (_, i) => Date.UTC(2026, 11, 7, 0, 0) / 1000 + i * 60)), s = ST.strategyById('smaCross');
  const g = B.gridSearch(one, s, s.grid, {}, { metric: 'sharpe', minTrades: 3 }), okRows = g.rows.filter((r) => r.ok), pb = (r) => r.stats.perBar.sharpe;
  check('1분봉 한 장: 샤프는 모두 NaN', g.rows.every((r) => Number.isNaN(r.stats.sharpe)));
  check('1분봉 한 장: 대신 봉 하나 기준 샤프 순서로 줄 섬, 대체 기준을 알림', okRows.length > 1 && okRows.every((r, i) => i === 0 || pb(okRows[i - 1]) >= pb(r)) && /봉 하나 기준 샤프/.test(g.fallback || ''), g.fallback);
  const lb = B.leaderboard(one, ST.STRATEGIES), lbOk = lb.filter((r) => r.full);
  check('순위표도 봉 하나 기준 샤프 순서, 대체 기준을 알림', lbOk.every((r, i) => i === 0 || !(lbOk[i - 1].full.perBar.sharpe < r.full.perBar.sharpe)) && !!lb.fallback);
  // 일봉 50개(약 10주, 80일 미만)는 연환산 수익률을 내지 않는다 → 기준이 연환산 수익률이면 총수익률이 가장 큰 조합을 고른다
  const days = []; for (let d = Date.UTC(2026, 8, 7) / 1000; days.length < 50; d += D) { const w = new Date(d * 1000).getUTCDay(); if (w && w < 6) days.push(d); }
  const b3 = mk(days); for (let i = 0; i < 50; i++) { b3.c[i] = 100 * (1 + 0.3 * Math.sin(i / 3)); b3.o[i] = i ? b3.c[i - 1] : b3.c[i]; b3.h[i] = Math.max(b3.o[i], b3.c[i]); b3.l[i] = Math.min(b3.o[i], b3.c[i]); }
  const g2 = B.gridSearch(b3, s, s.grid, {}, { metric: 'cagr', minTrades: 1 }), ok2 = g2.rows.filter((r) => r.ok);
  check('일봉 10주, 기준 연환산 수익률: 총수익률이 가장 큰 조합이 1등', near(ok2[0].stats.totalReturn, Math.max(...ok2.map((r) => r.stats.totalReturn))) && g2.fallback === '총수익률');
  const g3 = B.gridSearch(b3, s, s.grid, {}, { metric: 'sharpe', minTrades: 1 });
  check('연환산할 수 있는 기간이면 대체 기준을 쓰지 않음', g3.fallback === null && g3.rows.some((r) => Number.isFinite(r.stats.sharpe)), String(g3.fallback));
}

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
