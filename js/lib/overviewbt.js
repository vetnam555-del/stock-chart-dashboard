// 한눈에 백테스트는 상세 보기의 일봉 5년 기본 설정을 따른다. 두 화면이 예열 봉, 체결 비용, 시험 구간의 보유 기준을 따로 계산하지 않게 한다.
import { noReturns } from '../data/api.js';
import { prepareBars } from './multibt.js';
import { DEFAULT_COSTS, runStrategy, walkForwardSteps, runSteps, breathe } from './backtest.js';
import { strategyById } from './strategies.js';

export function overviewBt(raw, wide, symbol, nowSec) {
  if (!raw.c.length) return { error: '받은 일봉이 없어 백테스트할 수 없습니다.' };
  const { bars, off, endIdx, closed } = prepareBars(raw, wide, { symbol, interval: '1d', adjusted: true, nowSec });
  const error = noReturns(bars, off); if (error) return { error };
  const strategy = strategyById('emaPullback'), opts = { ...DEFAULT_COSTS, execution: 'nextOpen', startIdx: off, endIdx, openIdx: endIdx > closed ? endIdx : undefined };
  const count = Math.max(0, endIdx - off + 1), full = runStrategy(bars, strategy, strategy.defaults, opts);
  return full ? { bars, strategy, opts, count, full } : { error: `일봉이 ${count}개뿐이라 백테스트하지 않았습니다.` };
}

// 전체 기간 결과가 그려질 수 있도록 먼저 차례를 넘기고, 이후 계산도 작은 조각으로 나눈다. 화면 이동·새로 받기는 이전 계산을 버린다.
// 상세 ③의 기본값은 walkForwardSteps 자체의 기본값(샤프, 학습 504봉/시험 126봉, 학습 최소 2거래)과 같다.
export async function overviewWalk(p, stopped = () => false) {
  await breathe();
  const w = await runSteps(walkForwardSteps(p.bars, p.strategy, p.strategy.grid, p.opts), { slice: 8, stopped });
  if (!w) return null;
  const fs = w.folds, first = fs[0], last = fs[fs.length - 1];
  return { strategyReturn: w.stats.totalReturn, holdReturn: w.benchStats.totalReturn, folds: fs.length,
    wins: fs.filter((f) => f.testReturn > 0).length, trades: fs.reduce((n, f) => n + f.trades, 0),
    trainBars: first.trainTo - first.trainFrom + 1, from: p.bars.t[first.testFrom], to: p.bars.t[last.testTo] };
}
