// AI 에 붙여 넣을 숫자 요약(시세·지표·신호를 글과 CSV, JSON 으로).
import * as I from './indicators.js';
import { detectEvents, candlePatterns, supportResistance } from './patterns.js';
import { technicalLens, riskLens, realGaps } from './analysis.js';
import { joinBars, shiftSignals } from './warmup.js';
import { lastClosedIndex, endFix } from './alerts.js';
import { BAR_SECONDS } from './paper.js';

const { isNum } = I;

const DAY = 86400, CLOSE_WAIT = 1200;
// 분봉: 마지막 줄이 든 날의 정규장이 끝나고 늦게 오는 값까지 왔을 만큼 지났는가. 머리 정보의 정규장은 이미 다음 장 것일 수 있어 시각만 빌려 쓴다.
// 조건 알림의 규칙(lastClosedIndex)만으로는 장이 끝난 값만 담은 마지막 줄을 밤새, 주말 내내 '끝나지 않은 봉'으로 본다.
function sessionOver(b, now) {
  const reg = b.meta && b.meta.currentTradingPeriod && b.meta.currentTradingPeriod.regular; if (!reg || !isNum(reg.start) || !isNum(reg.end) || reg.end <= reg.start) return false;
  const off = b.gmtoffset || 0, clock = (x) => (x + off) - Math.floor((x + off) / DAY) * DAY, last = b.t[b.t.length - 1]; let end = last - clock(last) + clock(reg.end);
  if (clock(reg.end) <= clock(reg.start) && last > end) end += DAY;   // 자정을 넘겨 열리는 장
  return now >= end + endFix(b) + CLOSE_WAIT;
}
// 마지막 봉이 아직 끝나지 않았는가(종가와 거래량이 더 바뀌는가). 분봉·일봉은 조건 알림과 같은 규칙을 쓰되, 분봉은 그날 장이 끝났으면 끝난 것이다.
// 주봉·월봉은 그 주·그 달의 마지막 평일에 장이 끝났는지로 본다. 월말이 평일 휴장이면 그날이 지날 때까지 끝나지 않은 것으로 본다.
export function lastBarOpen(b, interval, now) {
  const n = b.t.length; if (!n) return false;
  if (interval !== '1wk' && interval !== '1mo') return lastClosedIndex(b, interval, now) < n - 1 && !((BAR_SECONDS[interval] || DAY) < DAY && sessionOver(b, now));
  const off = b.gmtoffset || 0, midnight = (x) => Math.floor(x / DAY) * DAY, dow = (x) => new Date(x * 1000).getUTCDay(), m = b.meta || {};
  const first = midnight(b.t[n - 1] + off), d = new Date(first * 1000), today = midnight(now + off);
  const end = interval === '1wk' ? first - ((dow(first) + 6) % 7) * DAY + 7 * DAY : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
  if (today >= end) return false;
  let last = end - DAY; if (m.instrumentType !== 'CRYPTOCURRENCY') while (dow(last) % 6 === 0) last -= DAY;
  if (today !== last) return today < last;
  const reg = m.currentTradingPeriod && m.currentTradingPeriod.regular;
  return !(reg && isNum(reg.end) && midnight(reg.end - 1 + off) === today && now >= reg.end + endFix(b) + CLOSE_WAIT);
}

// 마지막 줄에 대해 적을 글. 분봉의 마지막 줄은 봉이 아니라 받은 때의 값 하나만 담은 줄일 때가 많다(snapLast). 적을 것이 없으면 null
function lastRowNote(b, interval, open) {
  const n = b.t.length;
  if (b.snapLast !== true) return open ? '마지막 봉은 아직 끝나지 않았습니다. 그 봉의 종가·고가·저가·거래량과 지표 값은 더 바뀝니다.' : null;
  if (!open) return '마지막 줄은 한 봉이 아니라 장이 끝난 값만 담은 줄입니다(거래량 0).';
  return `마지막 줄은 한 봉이 아니라 받은 때의 값만 담은 줄입니다(거래량 0). ${n > 1 && b.t[n - 1] < b.t[n - 2] + (BAR_SECONDS[interval] || DAY) ? '그 앞의 봉도 아직 끝나지 않아 두 줄의 값과 지표가 더 바뀝니다.' : '다음에 받으면 값이 바뀝니다.'}`;
}

// pre: 담을 기간보다 앞선 봉(lib/warmup.js 의 splitPre). 주면 200일 평균 같은 긴 지표가 첫 줄부터 나온다.
// notes: 자료에 대해 함께 적을 글(빠진 봉 등). now: 지금 시각(세계시 초), 마지막 봉이 끝났는지 볼 때 쓴다
export function agentSnapshot(b, { bars = 60, symbol = '', name = '', interval = '1d', currency = '', pre = null, notes = [], now = Date.now() / 1000 } = {}) {
  const { t, o, h, l, c, v } = b, n = c.length, k = Math.min(bars, n), off = b.gmtoffset || 0, intraday = n > 2 && t[1] - t[0] < 20 * 3600;
  const ds = (ts) => { const d = new Date((ts + off) * 1000).toISOString(); return intraday ? d.slice(0, 16).replace('T', ' ') : d.slice(0, 10); };
  const J = joinBars(pre, b), p = J.c.length - n, mac = I.macd(J.c), bol = I.bollinger(J.c);   // 지표와 신호·모양은 앞선 봉까지 이어서 계산하고 p 만큼 건너뛰어 읽는다(차트 보기와 같다)
  const ind = { sma20: I.sma(J.c, 20), sma60: I.sma(J.c, 60), sma200: I.sma(J.c, 200), ema20: I.ema(J.c, 20), rsi14: I.rsi(J.c, 14), macd: mac.macd, macdSignal: mac.signal, bbUpper: bol.upper, bbLower: bol.lower, atr14: I.atr(J.h, J.l, J.c, 14), adx14: I.dmi(J.h, J.l, J.c, 14).adx, obv: I.obv(J.c, J.v) };
  // 자릿수: 시세는 유효숫자 7자리(출처가 단정밀도 값이라 그 뒤는 꼬리다), 가격 단위 지표는 가격 크기에 맞춰, 비율·점수는 소수 둘째 자리까지
  const lastAbs = Math.abs(c[n - 1]), pd = lastAbs >= 10000 ? 1 : lastAbs >= 100 ? 2 : lastAbs >= 1 ? 4 : 8;
  const r4 = (x) => (isNum(x) ? +x.toPrecision(7) : null), rp = (x) => (isNum(x) ? +x.toFixed(pd) : null), r2 = (x) => (isNum(x) ? +x.toFixed(2) : null), r0 = (x) => (isNum(x) ? Math.round(x) : null);
  const rnd = { rsi14: r2, adx14: r2, obv: r0 }, rows = [];
  for (let i = n - k; i < n; i++) rows.push({ time: ds(t[i]), open: r4(o[i]), high: r4(h[i]), low: r4(l[i]), close: r4(c[i]), volume: v[i], ...Object.fromEntries(Object.entries(ind).map(([key, a]) => [key, (rnd[key] || rp)(a[i + p])])) });
  const evAll = shiftSignals(realGaps(detectEvents(J.o, J.h, J.l, J.c, J.v, J.t), b, J.c.length), p).filter((e) => e.i >= n - k).map((e) => ({ time: ds(t[e.i]), event: e.name, direction: e.dir > 0 ? 'bullish' : e.dir < 0 ? 'bearish' : 'neutral' }));
  const EV_MAX = 40, ev = evAll.slice(-EV_MAX);   // 신호는 최근 것부터 40건까지만 싣는다
  const cp = shiftSignals(candlePatterns(J.o, J.h, J.l, J.c), p).filter((x) => x.i >= n - Math.min(k, 20)).map((x) => ({ time: ds(t[x.i]), pattern: x.name }));
  const sr = supportResistance(h, l, c).map((s) => ({ price: rp(s.price), kind: s.kind, touches: s.touches }));
  const tech = technicalLens(J), risk = riskLens(J), N = J.c.length, rn = risk.returns;   // riskLens 가 실제로 쓴 수익률 수(달력으로 1년, 모자라면 있는 만큼)
  const riskPeriod = { from: ds(J.t[Math.max(0, N - rn - 1)]), to: ds(t[n - 1]), bars: rn };
  const open = lastBarOpen(b, interval, now), blank = Object.keys(ind).map((key) => [key, rows.filter((r) => r[key] === null).length]).filter((x) => x[1]).sort((x, y) => y[1] - x[1]), blankRows = blank.length ? blank[0][1] : 0;
  const barNote = lastRowNote(b, interval, open), blankNote = blankRows ? `봉이 모자라 앞쪽이 빈칸인 지표가 있습니다: ${blank.map(([key, x]) => `${key} ${x}줄`).join(', ')}.` : null;
  const tz = b.tz || (b.meta && b.meta.exchangeTimezoneName) || '';
  const about = [`시각은 거래소 현지 시각${tz ? `(${tz})` : ''}입니다. 가격은 액면분할만 반영했고 배당은 반영하지 않았습니다.`,
    barNote, blankNote, ...notes].filter(Boolean);
  const summary = { symbol, name, interval, currency, bars: k, lastTime: ds(t[n - 1]), lastClose: r4(c[n - 1]), changePct: r2((c[n - 1] / c[n - 2] - 1) * 100), techScore: r2(tech.score), annualVolPct: r2(risk.vol * 100), maxDrawdownPct: r2(risk.mdd * 100), riskPeriod, atr14: rp(risk.atr), levels: sr, events: ev, eventsTotal: evAll.length, candlePatterns: cp, timezone: tz || null, priceBasis: '액면분할만 반영, 배당 미반영', lastBarInProgress: open, lastRowPriceOnly: b.snapLast === true, blankRows, blankByColumn: Object.fromEntries(blank), about };
  const cols = Object.keys(rows[0] || {}), csv = [cols.join(','), ...rows.map((r) => cols.map((cn) => (r[cn] === null ? '' : r[cn])).join(','))].join('\n');
  const text = [`# ${symbol} ${name} (${interval}, ${currency}) 최근 ${k}봉`, ...about, `마지막 ${b.snapLast === true ? `줄(${open ? '받은 때의' : '장이 끝난'} 값)` : `봉${open ? '(아직 끝나지 않음)' : ''}`} ${summary.lastTime} 종가 ${summary.lastClose} (직전 봉 대비 ${summary.changePct}%)`,
    `기술 근거 점수 ${summary.techScore} (-1 약세 ~ +1 강세), ATR(14) ${summary.atr14}`, `연 변동성 ${risk.volWhy || `${summary.annualVolPct}%`}, 최대 낙폭 ${summary.maxDrawdownPct}% (아래 표가 아니라 ${riskPeriod.from} ~ ${riskPeriod.to}의 ${riskPeriod.bars}봉으로 잰 값)`,
    `지지·저항: ${sr.map((s) => `${s.kind} ${s.price}(고점·저점 ${s.touches}번)`).join(', ') || '없음'}`, `신호${evAll.length > ev.length ? `(구간 안 ${evAll.length}건 가운데 최근 ${ev.length}건)` : ''}: ${ev.map((e) => `${e.time} ${e.event}`).join(' / ') || '없음'}`,
    `캔들 모양: ${cp.map((p) => `${p.time} ${p.pattern}`).join(' / ') || '없음'}`, '', csv].join('\n');
  return { summary, rows, csv, text, json: JSON.stringify({ summary, rows }), barNote, blankNote };
}
