// 종합 판단: 기술·재무·뉴스·거시·위험 근거를 규칙으로 모아 강세/약세 근거로 나눈다.
// 언어 모델이 아니라 정해진 규칙의 집계이며, 사라·팔라는 조언이 아니다.
import * as I from './indicators.js';
import { detectEvents, candlePatterns, supportResistance } from './patterns.js';
import { std, simpleReturns, maxDrawdown, varHistorical, cvarHistorical, betaAlpha, barsPerYear, alignByDate, MIN_ANN_RETURNS } from './stats.js';
import { grahamNumber, lastPoint, lastValue, nthFromEnd, splitAdjustedShares, statementFinancial } from './valuation.js';

const { isNum } = I;
const pct = (v, d = 1) => (isNum(v) ? `${(v * 100).toFixed(d).replace(/^-(0(?:\.0+)?)$/, '$1')}%` : '-');   // 반올림해서 0 이 된 음수를 '-0.0%'로 적지 않는다
const num = (v, d = 2) => (isNum(v) ? v.toLocaleString('ko-KR', { maximumFractionDigits: d }).replace(/^-0$/, '0') : '-');
// 근거 한 줄. dir: 1 강세, -1 약세, 0 어느 쪽도 아님, null 방향을 매기지 않음. null 이면 why 로 까닭을 가린다: 'empty' 자료가 없거나 모자람, 'skip' 값은 있으나 일부러 세지 않음, 'fail' 요청이 실패해 받지 못함.
const item = (label, value, dir, weight = 1, note = '', why = 'empty') => { const d = dir === null || Number.isNaN(dir) ? null : dir; return { label, value, dir: d, weight, note, ...(d === null ? { why } : {}) }; };
// 줄마다 출처를 적는다: src 자료의 출처, asOf 값의 기준 시각이나 회계 기간, how 무엇으로 어떻게 낸 값인지. 항목에 기준이 이미 적혀 있으면(며칠 전 신호) 그것을 둔다.
// showAsOf: 기준이 줄마다 달라(재무·거시) 단추를 누르지 않아도 보여야 하는 것. 기술·뉴스는 한 묶음의 기준이 같아 묶음 머리에 한 번만 적는다.
const cite = (it, c) => Object.assign(it, c, { asOf: it.asOf || c.asOf || '' });
const p2 = (x) => String(x).padStart(2, '0');
// 봉 i 의 거래소 현지 날짜. 분봉·시간봉이면 시각까지. 시각이 없는 자료는 빈 글
const barWhen = (b, i) => { if (!Array.isArray(b.t) || !isNum(b.t[i])) return ''; const d = new Date((b.t[i] + (b.gmtoffset || 0)) * 1000), day = d.toISOString().slice(0, 10); return /^\d+(m|h)$/.test(b.interval || '') ? `${day} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` : day; };
// 항목들의 기준 글에 든 날짜의 처음과 끝('2026-09-30', 여럿이면 '2026-12-07~2026-12-08')
const dateSpan = (items) => { const ds = items.flatMap((it) => String(it.asOf || '').match(/\d{4}-\d{2}-\d{2}/g) || []).sort(); return !ds.length ? '' : ds[0] === ds[ds.length - 1] ? ds[0] : `${ds[0]}~${ds[ds.length - 1]}`; };
const sign3 = (v, up, down) => (!isNum(v) ? null : v > up ? 1 : v < down ? -1 : 0);
// 두 값의 크기 견주기. 값이 같으면 0 이다(움직임이 없는 종목을 약세로 세지 않게). 이동평균의 셈 오차만큼은 같은 값으로 본다.
const side = (a, b) => (!isNum(a) || !isNum(b) ? null : Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)) ? 0 : a > b ? 1 : -1);

// ---------------------------------------------------------------- 달력 기간
// 마지막 봉에서 달력으로 days 일(또는 years 해) 거슬러 간 때 이전의 마지막 봉 번호. 그런 봉이 없으면 -1.
// 봉 수(252봉 = 1년)가 아니라 날짜로 재므로, 한 해 약 250봉인 주식과 365봉인 가상자산에 똑같이 맞다.
// 서머타임으로 봉 시각이 한 시간 밀리는 것을 견디도록 6시간 여유를 둔다.
export function calendarBack(t, { days = 0, years = 0 } = {}) {
  const n = t ? t.length : 0; if (!n) return -1;
  let cut;
  if (years) { const d = new Date(t[n - 1] * 1000), y = d.getUTCFullYear() - years, m = d.getUTCMonth(), dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    cut = Date.UTC(y, m, Math.min(d.getUTCDate(), dim), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()) / 1000 - days * 86400; }
  else cut = t[n - 1] - days * 86400;
  cut += 6 * 3600;
  let lo = 0, hi = n - 1, ans = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (t[mid] <= cut) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans === n - 1 ? -1 : ans;
}
// 달력 기간 등락: 그 시점 이전 마지막 종가와 견준다
export function calendarReturn(t, c, spec) { const i = calendarBack(t, spec); return i >= 0 && c[i] > 0 ? c[c.length - 1] / c[i] - 1 : NaN; }
// 최근 1년(달력) 창의 시작 봉. 시각이 없으면 예전처럼 252봉. 자료가 1년보다 짧으면 처음 봉.
export function yearStart(b) { const n = b.c.length; if (!Array.isArray(b.t) || b.t.length !== n) return Math.max(0, n - 252); const i = calendarBack(b.t, { years: 1 }); return i < 0 ? 0 : i + 1; }

// 마지막으로 거래된 때가 오래됐는가(거래 정지, 상장 폐지를 앞둔 종목). 그런 종목의 마지막 값으로 낸 지표·위험은 지금의 시장을 말해 주지 않는다.
// 거래가 없어도 출처는 같은 값의 봉을 날마다 이어 보내므로(2026-12-10 의 001570.KS: 마지막 거래 2025-03-21, 봉은 어제까지) 봉의 날짜만 보면 놓친다.
// 마지막 거래 = 거래량이 있는 마지막 봉과 시세에 적힌 마지막 체결 가운데 이른 쪽. 거래량을 한 번도 주지 않은 것(지수·환율)은 체결 시각만 본다.
// 20일 넘게 지났거나, 비교 지수가 그 뒤로 5봉 넘게 움직였으면 오래된 것이다(설·추석·춘절·골든위크의 긴 휴장도 13일을 넘지 않는다). 아니면 null
export const STALE_DAYS = 20, STALE_BARS = 5;
export function tradeStop(b, bench = null, nowSec = Date.now() / 1000) {
  const n = b.t ? b.t.length : 0; if (!n) return null;
  const at = b.meta && isNum(b.meta.regularMarketTime) ? b.meta.regularMarketTime : Infinity, v = b.v || []; let i = n - 1; while (i >= 0 && !(v[i] > 0)) i--;
  const bar = i >= 0 ? b.t[i] : b.t[n - 1], t = Math.min(bar, at), off = b.gmtoffset || 0, day = (x) => Math.floor((x + off) / 86400), days = day(nowSec) - day(t), behind = bench && bench.t ? bench.t.filter((x) => x > t + 12 * 3600).length : 0;
  return days > STALE_DAYS || behind > STALE_BARS ? { t, days } : null;
}

// 오래 멈춘 한국 종목의 마지막 값을 네이버 일봉의 마지막 종가와 견준다. 20% 넘게 다르면 { price, date }, 아니면 null
// (2026-12-11 의 182400.KQ: Yahoo 47,981원, 네이버 3,670원. 멈춘 사이의 감자·병합을 한쪽만 반영하면 이렇게 된다)
export function stopPriceGap(b, rows) {
  const r = (rows || [])[(rows || []).length - 1], c = b.c[b.c.length - 1]; if (!r || !(r.c > 0) || !(c > 0)) return null;
  return Math.abs(Math.log(c / r.c)) > Math.log(1.2) ? { price: r.c, date: r.date } : null;
}

// 앞에서부터 n 봉만 남긴 시세. 아직 끝나지 않은 마지막 봉을 빼고 셈할 때 쓴다(배열만 자르고 이름·통화 같은 나머지는 그대로 둔다).
export function cutBars(b, n) {
  const len = b.c.length; if (n >= len) return b;
  return { ...Object.fromEntries(Object.entries(b).map(([k, x]) => [k, Array.isArray(x) && x.length === len ? x.slice(0, Math.max(0, n)) : x])), ...(b.gapBeforeLast ? { gapBeforeLast: false } : null) };   // 빠진 봉은 잘려 나간 마지막 봉의 바로 앞이었다
}

// 출처가 마지막 봉의 바로 앞 봉을 비워 보냈을 때(gapBeforeLast) 빠진 날짜들. 가상자산은 날마다, 나머지는 토·일요일을 빼고 센다.
// 가상자산은 날짜가 바뀐 직후 한동안 전날 봉이 비어 온다. 이때 '아직 끝나지 않아 뺐다'고 하면 까닭을 잘못 적는 것이다.
export const realGaps = (events, b, n = b.c.length) => (b.gapBeforeLast ? events.filter((e) => !(e.i === n - 1 && (e.id === 'gapUp' || e.id === 'gapDown'))) : events);
export function missingDays(b) {
  const n = b.t ? b.t.length : 0, out = []; if (!b.gapBeforeLast || n < 2) return out;
  const every = !!b.meta && b.meta.instrumentType === 'CRYPTOCURRENCY', day = (i) => Math.floor((b.t[i] + (b.gmtoffset || 0)) / 86400);
  for (let d = day(n - 2) + 1; d < day(n - 1); d++) { const x = new Date(d * 86400000), w = x.getUTCDay(); if (every || (w !== 0 && w !== 6)) out.push(x.toISOString().slice(0, 10)); }
  return out;
}

// ---------------------------------------------------------------- 기술 근거
// 거래량을 근거로 써도 되는지. 'none' 최근 20봉에 거래량이 없음(환율·일부 지수), 'holes' 최근 60봉의 3분의 1 넘게 0(자주 비는 자료), 'ok' 씀.
export function volumeState(v) {
  const a = (v || []).slice(-60), zero = a.filter((x) => !(x > 0)).length;
  return { state: !a.slice(-20).some((x) => x > 0) ? 'none' : zero > a.length / 3 ? 'holes' : 'ok', zero, n: a.length };
}
// MACD 막대(MACD - 시그널)가 3봉 전과 견줘 어떻게 달라졌는지. 부호와 크기를 따로 본다: 0 아래에서 커지면 내림세가 세지는 것이다.
export function macdNote(hist) {
  const n = hist.length, x = hist[n - 1], y = hist[n - 4]; if (!isNum(x) || !isNum(y)) return '';
  if (x > 0 && y <= 0) return '막대(MACD와 시그널의 차이)가 3봉 사이에 0 위로 올라섬';
  if (x < 0 && y >= 0) return '막대(MACD와 시그널의 차이)가 3봉 사이에 0 아래로 내려감';
  const g = side(Math.abs(x), Math.abs(y)); if (!g || x === 0) return '';
  return x > 0 ? (g > 0 ? '막대가 0 위에서 커지는 중(상승 힘이 강해짐)' : '막대가 0 위에서 줄어드는 중(상승 힘이 약해짐)') : g > 0 ? '막대가 0 아래에서 커지는 중(하락 힘이 강해짐)' : '막대가 0 아래에서 줄어드는 중(하락 힘이 약해짐)';
}
// 추세 지표에서 나온 신호. 이동평균·MACD·슈퍼트렌드의 교차는 위의 추세 지표와 같은 사실이라 추세 묶음에 넣는다.
const TREND_EVENTS = new Set(['goldenCross', 'deadCross', 'maCross20_60Up', 'maCross20_60Down', 'priceAboveMa20', 'priceBelowMa20', 'ema20Pullback', 'macdCrossUp', 'macdCrossDown', 'supertrendUp', 'supertrendDown']);
const VOLUME_EVENTS = new Set(['volumeBreakout', 'volumeSelloff']);
// 서로 되돌리는 신호의 짝. 5봉 안에 둘 다 나왔으면 나중 것만 남긴다(이미 되돌려진 돌파를 근거로 세지 않게).
const OPPOSITE = [['goldenCross', 'deadCross'], ['maCross20_60Up', 'maCross20_60Down'], ['priceAboveMa20', 'priceBelowMa20'], ['macdCrossUp', 'macdCrossDown'], ['supertrendUp', 'supertrendDown'], ['breakout20', 'breakdown20'], ['high52w', 'low52w'], ['bbLowerBreak', 'bbLowerReentry']];
export const TREND_WEIGHT = 3;
// 묶음의 가중치 합이 cap 을 넘으면 같은 비율로 줄인다(방향은 항목마다 그대로). 줄이기 전의 합을 돌려준다.
function capGroup(list, cap, group, note) {
  const raw = list.reduce((s, it) => s + it.weight, 0);
  if (raw > cap) for (const it of list) { it.weight = (it.weight * cap) / raw; it.group = group; it.note = [it.note, note].filter(Boolean).join(' · '); }
  return raw;
}

// 봉이 충분할 때 늘 나오는 기술 항목의 이름(최근 신호와 캔들 모양은 있을 때만 나온다)
export const FIXED_TECH = ['종가와 20일 이동평균', '종가와 60일 이동평균', '종가와 120일 이동평균', '종가와 200일 이동평균', '이동평균 배열(20·60·120)', '200일선 기울기(20봉 전 대비)', 'MACD와 시그널', 'RSI(14)', 'ADX(14)와 방향지수', '볼린저 밴드 안 위치(%B)', '슈퍼트렌드(10, 3)', '일목균형표 구름과 종가', 'OBV와 20일 평균', '1년 고저 범위 안 위치', '거래량(20일 평균 대비)'];
export function technicalLens(b) {
  const { o, h, l, c, v } = b, n = c.length, px = c[n - 1], items = [], trend = [], name = '기술 지표', source = (b.evidenceKind && b.source) || '시세(Yahoo Finance)';
  // 갓 상장해 봉이 모자라면 빈 목록이 아니라 '계산 안 함' 항목으로 둔다. 빼 버리면 남은 뉴스·거시 몇 줄만으로 자료 충실도가 높게 나온다.
  if (n < 30) return { items: FIXED_TECH.map((label) => cite(item(label, '자료 부족', null, 1, `봉 ${n}개뿐이라 계산 안 함(30개부터)`), { src: source, asOf: n && barWhen(b, n - 1) ? `${barWhen(b, n - 1)} 종가까지` : '', how: '봉이 모자라 계산하지 않음' })), score: NaN, name, source, asOf: n && barWhen(b, n - 1) ? `${barWhen(b, n - 1)} 종가까지` : '', trendGroup: { n: 0, nIndicators: 0, nSignals: 0, weight: 0, rawWeight: 0 } };
  const dg = Math.abs(px) >= 10000 ? 0 : Math.abs(px) >= 1 ? 2 : 6, pr = (x) => num(x, dg);   // 값의 크기에 맞춘 자릿수(원화 종목에 소수점 아래를 적지 않는다)
  const when = barWhen(b, n - 1), asOf = !when ? '' : /^\d+(m|h)$/.test(b.interval || '') ? `${when} 봉까지` : `${when} 종가까지`, ofBar = (i) => (when ? `${barWhen(b, i)} 봉` : '');
  const put = (it, fam = false) => { items.push(it); if (fam) trend.push(it); return it; };
  const ma = Object.fromEntries([20, 60, 120, 200].map((k) => [k, I.sma(c, k)]));
  for (const [k, w] of [[20, 1], [60, 1], [120, 1], [200, 2]]) {
    const m = ma[k][n - 1];
    put(item(`종가와 ${k}일 이동평균`, isNum(m) ? `${pct(px / m - 1)} (${pr(m)})` : '자료 부족', side(px, m), w), true);
  }
  const a = ma[20][n - 1], b2 = ma[60][n - 1], c2 = ma[120][n - 1], s1 = side(a, b2), s2 = side(b2, c2), order = s1 === null || s2 === null ? null : s1 === s2 ? s1 : 0;
  put(item('이동평균 배열(20·60·120)', order === null ? '자료 부족' : order > 0 ? '정배열' : order < 0 ? '역배열' : '섞임', order, 2), true);
  const m200 = ma[200];
  put(item('200일선 기울기(20봉 전 대비)', isNum(m200[n - 21]) ? pct(m200[n - 1] / m200[n - 21] - 1, 2) : '자료 부족', side(m200[n - 1], m200[n - 21]), 1), true);
  const mc = I.macd(c);
  put(item('MACD와 시그널', isNum(mc.signal[n - 1]) ? `${num(mc.macd[n - 1], dg ? dg + 1 : 0)} / ${num(mc.signal[n - 1], dg ? dg + 1 : 0)}` : '자료 부족', side(mc.macd[n - 1], mc.signal[n - 1]), 1, macdNote(mc.hist)), true);
  const r = I.rsi(c, 14)[n - 1];
  put(item('RSI(14)', num(r, 1), !isNum(r) ? null : r >= 70 || r <= 30 ? 0 : side(r, 50), 1, r >= 70 ? '과열 구간: 추세는 강하지만 되돌림 위험도 큼' : r <= 30 ? '과매도 구간: 반등 여지와 추가 하락 위험이 함께 있음' : ''));
  const d = I.dmi(h, l, c, 14), adx = d.adx[n - 1];
  put(item('ADX(14)와 방향지수', isNum(adx) ? `ADX ${num(adx, 1)}, +DI ${num(d.plusDI[n - 1], 1)} / -DI ${num(d.minusDI[n - 1], 1)}` : '자료 부족', !isNum(adx) ? null : adx < 20 ? 0 : side(d.plusDI[n - 1], d.minusDI[n - 1]), 1.5, isNum(adx) && adx < 20 ? '추세가 약함(방향성 근거로 세지 않음)' : ''), true);
  const bb = I.bollinger(c, 20, 2), pb = bb.percentB[n - 1];
  put(item('볼린저 밴드 안 위치(%B)', num(pb, 2), !isNum(pb) ? null : pb > 1 || pb < 0 ? 0 : side(pb, 0.5), 0.5, pb > 1 ? '상단 밖: 강한 흐름이지만 과열' : pb < 0 ? '하단 밖: 약한 흐름이지만 과매도' : ''));
  const st = I.supertrend(h, l, c, 10, 3).dir[n - 1];
  put(item('슈퍼트렌드(10, 3)', st === 1 ? '상승 추세' : st === -1 ? '하락 추세' : '자료 부족', st === 1 ? 1 : st === -1 ? -1 : null, 1), true);
  const ich = I.ichimoku(h, l, c), top = Math.max(ich.senkouA[n - 1], ich.senkouB[n - 1]), bot = Math.min(ich.senkouA[n - 1], ich.senkouB[n - 1]);
  put(item('일목균형표 구름과 종가', isNum(top) ? (px > top ? '구름 위' : px < bot ? '구름 아래' : '구름 안') : '자료 부족', isNum(top) ? (px > top ? 1 : px < bot ? -1 : 0) : null, 1), true);
  // 거래량을 쓰는 근거(OBV, 거래량 배수, 거래량 신호)는 거래량 자료가 쓸 만할 때만 센다
  const vs = volumeState(v), noVol = vs.state !== 'ok', vWhy = vs.state === 'holes' ? 'skip' : 'empty', vText = vs.state === 'none' ? '자료 없음' : '세지 않음';
  const vNote = vs.state === 'holes' ? `최근 ${vs.n}봉 가운데 ${vs.zero}봉의 거래량이 0이라 거래량 근거를 쓰지 않음` : vs.state === 'ok' && b.meta && b.meta.instrumentType === 'CRYPTOCURRENCY' && /^\d+(m|h)$/.test(b.interval || '') ? '가상자산의 분봉·시간봉 거래량은 출처 값이 자주 비거나 일봉 합계와 달라 참고만 할 값' : '';
  const ob = I.obv(c, v), obm = I.sma(ob, 20)[n - 1], od = noVol ? null : side(ob[n - 1], obm);
  put(item('OBV와 20일 평균', noVol ? vText : od === null ? '자료 부족' : od > 0 ? '평균 위(매집 쪽)' : od < 0 ? '평균 아래(분산 쪽)' : '평균과 같음', od, 0.5, vNote, vWhy));
  const y0 = yearStart(b), win = n - y0, full = Array.isArray(b.t) && b.t.length === n && calendarBack(b.t, { years: 1 }) >= 0;
  const hi = Math.max(...h.slice(y0)), lo = Math.min(...l.slice(y0)), pos = hi > lo ? (px - lo) / (hi - lo) : NaN;
  const range = put(item(full ? `최근 1년(${win}봉) 고저 범위 안 위치` : `받은 ${win}봉 고저 범위 안 위치`, pct(pos, 0), sign3(pos, 0.8, 0.2), 1, `고가 ${pr(hi)} / 저가 ${pr(lo)}`));
  const vr = noVol ? NaN : v[n - 1] / I.sma(v, 20)[n - 1], up = side(c[n - 1], c[n - 2]), loud = isNum(vr) && vr > 1.5;
  const vol = put(item('거래량(20일 평균 대비)', noVol ? vText : isNum(vr) ? `${num(vr, 2)}배` : '자료 없음', !isNum(vr) ? null : loud ? up : 0, 1, [loud && up ? (up > 0 ? '거래가 실린 상승' : '거래가 실린 하락') : '', vNote].filter(Boolean).join(' · '), vWhy));
  // 최근 5봉 안의 신호. 같은 신호가 여러 날 이어지면 한 번만 세고(가장 최근 것), 서로 되돌린 신호는 나중 것만 남긴다.
  const seen = new Map(); for (const e of realGaps(detectEvents(o, h, l, c, v, b.t), b)) if (e.i >= n - 5 && e.dir !== 0 && !(noVol && VOLUME_EVENTS.has(e.id))) { const k = seen.get(e.id); seen.set(e.id, { e, times: k ? k.times + 1 : 1 }); }
  for (const [p, q] of OPPOSITE) { const x = seen.get(p), y = seen.get(q); if (x && y) seen.delete(x.e.i > y.e.i ? q : p); }
  for (const { e, times } of [...seen.values()].sort((x, y) => y.e.i - x.e.i).slice(0, 4)) {
    const it = put({ ...item(`최근 신호: ${e.name}`, `${n - 1 - e.i}봉 전${times > 1 ? ` (5봉 안에 ${times}번)` : ''}`, e.dir, 1), asOf: ofBar(e.i) }, TREND_EVENTS.has(e.id));
    // 같은 사실을 다른 이름으로 또 세지 않는다: 52주 신고가·신저가는 '1년 범위 안 위치'와, 마지막 봉의 거래량 신호는 '거래량' 항목과 합쳐 하나만큼만 센다.
    const twin = (e.id === 'high52w' || e.id === 'low52w') && range.dir === e.dir ? range : VOLUME_EVENTS.has(e.id) && e.i === n - 1 && vol.dir === e.dir ? vol : null;
    if (twin) capGroup([twin, it], 1, 'same', '같은 사실을 보는 두 줄이라 합쳐서 하나로 셈');
  }
  const cp = candlePatterns(o, h, l, c).filter((p) => p.i >= n - 2 && p.dir !== 0).slice(-2);
  for (const p of cp) put({ ...item(`캔들 모양: ${p.name}`, `${n - 1 - p.i}봉 전`, p.dir, 0.5), asOf: ofBar(p.i) });
  // 이동평균·MACD·방향지수·슈퍼트렌드·일목은 모두 '추세가 위냐 아래냐'를 보는 닮은 지표이고, 그 교차 신호도 같은 사실이다. 따로 세면 같은 사실을 여러 번 센다.
  // 그래서 이 묶음의 가중치를 합쳐 TREND_WEIGHT 로 줄여 센다. 자료가 모자라 방향을 못 정한 항목(dir=null)은 점수에 들어가지 않으므로 묶음 합에서도 뺀다.
  const fam = trend.filter((it) => it.dir !== null), nSignals = fam.filter((it) => it.label.startsWith('최근 신호')).length, fw = capGroup(fam, TREND_WEIGHT, 'trend', '추세 묶음');
  for (const it of items) cite(it, { src: source, asOf, how: it.value === '자료 없음' ? '출처가 거래량을 주지 않아 계산하지 않음' : `받은 시세 ${n}봉으로 이 대시보드가 직접 계산` });
  return { name, source, asOf, items, score: lensScore(items), trendGroup: { n: fam.length, nIndicators: fam.length - nSignals, nSignals, weight: Math.min(fw, TREND_WEIGHT), rawWeight: fw } };
}

export function lensScore(items) {
  let s = 0, w = 0; for (const it of items) if (it.dir !== null) { s += it.dir * it.weight; w += it.weight; }
  return w > 0 ? s / w : NaN;
}

// ---------------------------------------------------------------- 재무 근거
// 비율이 비어 있는 까닭을 가리는 데 쓰는 상태. 적자·자기자본 0 이하·통화 차이로 계산하지 못한 것은 '자료가 없는 것'과 다르다.
const FX_TEXT = '통화가 달라 계산하지 않음';
export function ratioState(ratios, fund = null) {
  const A = (fund && fund.annual) || {}, n0 = lastValue(A.NetIncome), n1 = nthFromEnd(A.NetIncome, 1), known = isNum(n0) && isNum(n1);
  return { loss: isNum(ratios.netIncome) && ratios.netIncome < 0, negEquity: isNum(ratios.equity) && ratios.equity <= 0, fx: ratios.sameCurrency === false,
    // 해마다의 순이익이 흑자와 적자를 오갔는지: 'toLoss' 적자 전환, 'stillLoss' 적자 지속, 'toProfit' 흑자 전환, '' 둘 다 흑자이거나 모름
    turn: !known ? '' : n1 > 0 && n0 <= 0 ? 'toLoss' : n1 <= 0 && n0 <= 0 ? 'stillLoss' : n1 <= 0 ? 'toProfit' : '', smallerLoss: known && n0 > n1 };
}
const TURN_TEXT = { toLoss: '적자 전환', stillLoss: '적자 지속', toProfit: '흑자 전환' };
// 은행·보험·증권처럼 빌린 돈이 영업의 재료인 회사인지. 나스닥 'Finance' 업종에는 자산운용사처럼 일반 기업과 같은 손익계산서를 쓰는 곳도 있어,
// 손익계산서가 은행·보험 모양이거나 영업이익이 아예 없을 때만 그렇게 본다(JP모건·KB금융은 해당, 블랙록은 아님).
export function bankLike(financial, fund) {
  if (!financial || !financial.financial) return false;
  const has = (k) => ['annual', 'trailing'].some((p) => isNum(lastValue(((fund && fund[p]) || {})[k])));
  return statementFinancial(fund) !== null || !(has('EBIT') || has('OperatingIncome'));
}

// 재무 항목을 무엇으로 낸 값인지
const FUND_HOW = { revGrowth: '최근 두 회계연도의 매출을 견줌', niGrowth: '최근 두 회계연도의 순이익을 견줌', opMargin: '영업이익 ÷ 매출', roe: '순이익 ÷ 자기자본', debtEquity: '차입금 ÷ 자기자본', liabEquity: '부채총계 ÷ 자본총계', interestCover: '이자와 세금을 내기 전 이익 ÷ 이자비용',
  fcfMargin: '잉여현금흐름 ÷ 매출', cashConv: '영업현금흐름 ÷ 순이익', per: '시가총액(주식 수 × 지금 주가) ÷ 순이익', fcfYield: '잉여현금흐름 ÷ 시가총액(주식 수 × 지금 주가)' };
// 견준 두 회계연도의 끝 날짜
const twoYears = (fund, key) => { const d = (((fund && fund.annual) || {})[key] || []).filter((p) => p && isNum(p.value) && p.date).map((p) => p.date).sort(); return d.length > 1 ? `연간(${d[d.length - 2]} → ${d[d.length - 1]})` : ''; };
// fx: 재무제표 통화를 주가 통화로 바꾸는 데 쓴 환율 { from, to, rate, date }. 바꾸지 않았으면 null
export function fundamentalLens(ratios, pio, { financial = null, fund = null, fx = null } = {}) {
  const k = ratios.byKey, items = [], S = ratioState(ratios, fund), fin = !!(financial && financial.financial), bank = bankLike(financial, fund);
  const CASH = ['fcfMargin', 'cashConv', 'fcfYield'], DEBT = ['debtEquity', 'liabEquity', 'interestCover'];
  // 비율이 비었지만 까닭을 아는 경우: [값 글, 방향, 설명, why]
  const special = {
    niGrowth: () => (S.turn ? [TURN_TEXT[S.turn], S.turn === 'toProfit' ? 1 : -1, S.turn === 'toLoss' ? '앞 해는 흑자, 최근 해는 적자라 약세로 셈' : S.turn === 'toProfit' ? '앞 해는 적자, 최근 해는 흑자라 강세로 셈' : `두 해 모두 적자라 약세로 셈(${S.smallerLoss ? '적자는 줄었음' : '적자가 줄지 않았음'})`] : null),
    per: () => (S.loss ? ['적자', -1, '순이익이 적자라 PER을 계산할 수 없음. 적자이므로 약세로 셈'] : S.fx ? [FX_TEXT, null, '재무제표와 주가의 통화가 다름', 'skip'] : null),
    fcfYield: () => (S.fx ? [FX_TEXT, null, '재무제표와 주가의 통화가 다름', 'skip'] : null),
    cashConv: () => (S.loss ? ['적자', null, '순이익이 적자라 비율의 뜻이 없어 세지 않음', 'skip'] : null),
    // 자기자본이 0 이하라는 사실은 하나이므로 차입금비율에서 한 번만 세고, 그 항목을 쓰지 않는 은행은 ROE 에서 센다
    roe: () => (S.negEquity ? ['자기자본이 0 이하', bank ? -1 : null, bank ? 'ROE를 계산할 수 없음. 자기자본이 0 이하이므로 약세로 셈' : 'ROE를 계산할 수 없음. 차입금비율에서 이미 약세로 세어 여기서는 세지 않음', 'skip'] : null),
    debtEquity: () => (S.negEquity ? ['자기자본이 0 이하', -1, '비율을 계산할 수 없음. 자기자본이 0 이하이므로 약세로 셈(자사주를 많이 사들여 이렇게 된 회사도 있음)'] : null),
    liabEquity: () => (S.negEquity ? ['자기자본이 0 이하', null, '차입금비율에서 이미 약세로 셈', 'skip'] : null),
  };
  // 값의 회계 기간. 성장률은 견준 두 해를, 나머지는 비율을 낼 때 적어 둔 기준(basis)을 쓴다. 값이 없으면 비운다.
  const meta = new Map((ratios.items || []).map((x) => [x.key, x])), source = '재무제표(Yahoo Finance 재무 시계열, 비공식)';
  const period = (key) => { const b = (meta.get(key) || {}).basis || ''; return key === 'revGrowth' ? twoYears(fund, 'TotalRevenue') || b : key === 'niGrowth' ? twoYears(fund, 'NetIncome') || b : /^\d{4}-\d{2}-\d{2}$/.test(b) ? `${b} 잔액` : b; };
  const push = (key, it) => {
    const cap = key === 'per' || key === 'fcfYield', conv = cap && fx && isNum(fx.rate), made = (meta.get(key) || {}).derived;
    if (conv && isNum(k[key])) it.note = `${it.note} · 재무제표 통화(${fx.from})를 환율로 바꿔 계산`;
    items.push(cite(it, { src: cap ? `${source}, 주가는 시세(Yahoo Finance)` : source, asOf: it.value === '자료 없음' ? '' : period(key), showAsOf: true,
      how: [it.value === '자료 없음' ? `${FUND_HOW[key]}. 출처에 필요한 값이 없어 계산하지 않음` : FUND_HOW[key], conv ? `1 ${fx.from} = ${num(fx.rate, fx.rate < 1 ? 6 : 2)} ${fx.to}(${fx.date} 환율)` : '', made ? '출처가 비워 보낸 값을 다른 항목에서 다시 계산해 씀' : ''].filter(Boolean).join(' · ') }));
  };
  const add = (key, label, unit, up, down, w, rule, invert = false) => {
    const v = k[key], text = !isNum(v) ? '자료 없음' : unit === '%' ? pct(v) : `${num(v, 1)}배`;
    if (fin && CASH.includes(key)) { push(key, item(label, text, null, w, `근거로 세지 않음: ${financial.reason}`, 'skip')); return; }
    if (bank && DEBT.includes(key)) { push(key, item(label, text, null, w, '근거로 세지 않음: 금융업은 빌린 돈이 영업의 재료라 일반 기업의 기준이 맞지 않음', 'skip')); return; }
    const sp = !isNum(v) && special[key] ? special[key]() : null;
    if (sp) { push(key, item(label, sp[0], sp[1], w, sp[2], sp[3])); return; }
    let dir = sign3(v, up, down); if (invert && dir !== null) dir = v < down ? 1 : v > up ? -1 : 0;
    push(key, item(label, text, dir, w, rule));
  };
  add('revGrowth', '매출 성장률(전년 대비)', '%', 0.1, 0, 1, '10% 넘으면 강세, 0 미만이면 약세');
  add('niGrowth', '순이익 성장률(전년 대비)', '%', 0.1, 0, 1, '10% 넘으면 강세, 0 미만이면 약세');
  add('opMargin', '영업이익률', '%', 0.15, 0.05, 1, '15% 넘으면 강세, 5% 미만이면 약세');
  add('roe', 'ROE', '%', 0.15, 0.05, 1, '15% 넘으면 강세, 5% 미만이면 약세');
  // 차입금비율과 부채비율은 닮은 사실이라, 둘 다 있으면 반씩 센다
  const both = isNum(k.liabEquity);
  add('debtEquity', '차입금비율(차입금 ÷ 자기자본)', '%', 1.5, 0.5, both ? 0.5 : 1, '50% 미만이면 강세, 150% 넘으면 약세', true);
  if (both) add('liabEquity', '부채비율(부채총계 ÷ 자본총계)', '%', 2, 1, 0.5, '100% 미만이면 강세, 200% 넘으면 약세', true);
  add('interestCover', '이자보상배율', 'x', 5, 1.5, 1, '5배 넘으면 강세, 1.5배 미만이면 약세');
  add('fcfMargin', 'FCF 마진', '%', 0.05, 0, 1, '잉여현금흐름(FCF) ÷ 매출. 5% 넘으면 강세, 0 미만이면 약세');
  add('cashConv', '영업현금흐름/순이익', 'x', 1, 0.7, 0.5, '1배 넘으면 강세, 0.7배 미만이면 약세');
  add('per', 'PER', 'x', 40, 15, 1, '15배 미만이면 강세, 40배 넘으면 약세(업종에 따라 다름)', true);
  add('fcfYield', 'FCF 수익률', '%', 0.05, 0.015, 1, '잉여현금흐름(FCF) ÷ 시가총액. 5% 넘으면 강세, 1.5% 미만이면 약세');
  if (pio) items.push(cite(item('피오트로스키 F 점수', `${pio.score} / ${pio.known}`, pio.known < 7 ? null : pio.score >= 7 ? 1 : pio.score <= 3 ? -1 : 0, 1, pio.known < 7 ? (fin ? `근거로 세지 않음: 금융업은 현금흐름·차입금 항목의 뜻이 달라 아홉 가지 가운데 ${pio.known}가지만 봄` : `아홉 항목 가운데 ${pio.known}개만 확인되어 세지 않음`) : '7점 이상 강세, 3점 이하 약세', fin ? 'skip' : 'empty'), { src: source, asOf: pio.date && pio.prevDate ? `연간(${pio.prevDate} → ${pio.date})` : twoYears(fund, 'NetIncome'), showAsOf: true, how: '두 회계연도의 재무제표로 아홉 가지를 예·아니오로 점검한 수' }));
  else if (pio === null) items.push(cite(item('피오트로스키 F 점수', '자료 없음', null), { src: source, how: '두 회계연도의 순이익·총자산·영업현금흐름이 모두 있어야 계산함' }));   // null 은 계산할 자료가 모자란 것, 아예 넘기지 않으면 줄을 만들지 않는다
  const last = dateSpan(items).split('~').pop();
  return { name: '재무', source, asOf: last ? `가장 최근 결산일 ${last}` : '', items, score: lensScore(items), bank };
}

// 받지 못한 관점의 자리. 항목을 모두 '받지 못함'으로 채워 전체 수에 넣는다: 빼 버리면 남은 것만으로 '자료 충실도 100%'가 된다.
const lost = (label, weight = 1) => item(label, '받지 못함', null, weight, '', 'fail');
export function lostLens(kind, reason = '') {
  const items = kind === 'news' ? [lost(NEWS_LABEL, 1.5)] : fundamentalLens({ byKey: {} }, { score: 0, known: 0 }).items.map((x) => lost(x.label, x.weight));
  return { name: kind === 'news' ? '뉴스' : '재무', source: '받지 못함', asOf: '', items, score: NaN, failed: reason || '사유 모름' };
}

// 미국 종목의 최근 연간 매출·순이익·자기자본을 SEC 공시의 숫자와 견준다. fund 는 원래 통화의 /api/fundamentals 답, facts 는 /api/sec/facts 답.
// 두 출처는 결산일을 다르게 적으므로(애플 2026-09-30 과 2026-09-26) 10일 안의 것을 같은 해로 본다. 통화가 다르면(예탁증서는 흔히 다르다) 견주지 않는다.
// status: 'same' 견준 값이 모두 tol 안, 'diff' 넘는 것이 있음, 'none' 견줄 것이 없음(why). missed 는 SEC 쪽에 같은 해의 값이 없어 견주지 못한 항목.
export function secCompare(fund, facts, tol = 0.02) {
  const cur = (fund && fund.currency) || '', sc = (facts && facts.currency) || '', rows = [], missed = [];
  if (!cur || !sc || cur !== sc) return { status: 'none', why: cur && sc ? `통화가 다름(Yahoo ${cur}, SEC ${sc})` : '통화를 알 수 없음', rows, missed };
  const list = [['TotalRevenue', 'revenue', '매출'], ['NetIncome', 'netIncome', '순이익'], ['StockholdersEquity', 'equity', '자기자본']].map(([a, b, label]) => [lastPoint((fund.annual || {})[a]), b, label]);
  const end = list.map(([y]) => (y ? y.date : '')).sort().pop();   // 가장 최근 회계연도. 이보다 묵은 항목은 견주지 않는다
  for (const [last, b, label] of list) {
    const y = last && last.date === end ? last : null, gap = (p) => Math.abs(Date.parse(p.date) - Date.parse(y.date)) / 86400000;
    const s = y ? ((facts.series || {})[b] || []).filter((p) => p && isNum(p.value) && p.value !== 0 && gap(p) <= 10).sort((p, q) => gap(p) - gap(q))[0] : null;
    if (s) rows.push({ label, date: y.date, secDate: s.date, yahoo: y.value, sec: s.value, diff: (y.value - s.value) / Math.abs(s.value) }); else missed.push(label);
  }
  return { status: !rows.length ? 'none' : rows.some((r) => Math.abs(r.diff) > tol) ? 'diff' : 'same', why: rows.length ? '' : '같은 회계연도의 값이 없음', rows, missed, currency: cur };
}

// ---------------------------------------------------------------- 뉴스 근거(제목 낱말 집계)
// 제목만 보고 낱말의 방향을 센다. 낱말 하나가 아니라 '무엇이 어떻게 되었는지'를 본다: 손실·우려처럼 나쁜 것은 늘면 부정, 줄면 긍정이고,
// 성장·수주처럼 좋은 것도 뒤에 둔화·실패가 오면 부정이다. 문맥과 반어는 가려내지 못한다.
const words = (s) => s.trim().split(/\s+/);

// --- 영어
// 낱말이 사전의 말이나 그 굴린 꼴(-s, -ed, -ing 등)과 같을 때만 센다. 'Bank' 안의 'ban' 같은 부분 글자는 세지 않는다. 'won'(원화)은 'win'의 과거형과 꼴이 같아 세지 않는다.
const EN_POS = words('surge soar jump rally beat record upgrade strong growth gain outperform bullish win approval buyback rebound boost climb rise recover recovery');
const EN_NEG = words('plunge slump fall drop miss downgrade cut weak lawsuit sue probe recall bearish warn decline sink tumble investigation fraud ban delay slide slip plummet crash dive selloff slowdown sluggish disappoint bankruptcy');
const EN_IRREGULAR = { fell: 'fall', sank: 'sink', sunk: 'sink', slid: 'slide', rose: 'rise', risen: 'rise', weaker: 'weak', weakest: 'weak', stronger: 'strong', strongest: 'strong' };
const EN_SKIP_FORMS = new Set(['rising', 'cutting', 'sued']);   // 'rising costs'·'cost-cutting'처럼 꾸미는 말로 더 자주 쓰이는 꼴
// 늘면 나쁜 것. 방향 말이 없을 때 값(0 이면 세지 않음)
const EN_BAD = { loss: -1, losses: -1, layoffs: -1, layoff: -1, fears: -1, worries: -1, concerns: -1, jitters: -1, shortage: -1, shortages: -1, delinquencies: -1, cost: 0, costs: 0, expenses: 0, debt: 0, inflation: 0, defaults: 0, outflows: 0, inventories: 0, inventory: 0, unemployment: 0, tariffs: 0, tariff: 0 };
function enForms(w) {
  // -d 는 e 로 끝나는 말에만(raise→raised), -es 는 s·x·z·ch·sh 로 끝나는 말에만 붙인다('ban'+'d'='band', 'win'+'es'='wines' 같은 다른 낱말을 만들지 않게).
  const f = new Set([w, `${w}s`, `${w}ed`, `${w}ing`]);
  if (/(?:[sxz]|ch|sh)$/.test(w)) f.add(`${w}es`);
  if (w.endsWith('e')) { f.add(`${w}d`); f.add(`${w.slice(0, -1)}ing`); f.delete(`${w}ed`); }
  if (w.endsWith('y')) { f.add(`${w.slice(0, -1)}ies`); f.add(`${w.slice(0, -1)}ied`); }
  if (/[^aeiou][aeiou][bdgmnprt]$/.test(w)) { f.add(`${w}${w.slice(-1)}ed`); f.add(`${w}${w.slice(-1)}ing`); }
  return f;
}
const formSet = (text) => { const out = new Set(); for (const w of words(text)) for (const f of enForms(w)) out.add(f); return out; };
const EN_MAP = new Map();
for (const [list, d] of [[EN_POS, 1], [EN_NEG, -1]]) for (const w of list) for (const f of enForms(w)) if (!EN_MAP.has(f) && !EN_SKIP_FORMS.has(f)) EN_MAP.set(f, d);
for (const [f, base] of Object.entries(EN_IRREGULAR)) EN_MAP.set(f, EN_MAP.get(base));
const EN_UP = new Set([...formSet('widen surge jump soar climb rise increase swell mount balloon deepen grow spike'), 'rose', 'grew', 'wider', 'higher', 'rising']);
const EN_DOWN = new Set([...formSet('narrow shrink fall drop decline ease cool cut reduce slash trim pare erase recoup fade subside slide'), 'fell', 'shrank', 'narrower', 'lower', 'smaller', 'fewer', 'falling']);
const EN_FADE = new Set([...formSet('fade stall fizzle evaporate pause cool slow'), 'slower', 'slowdown', 'sluggish', 'weak', 'weaker', 'concerns', 'fears', 'worries']);   // 좋은 말 곁에 오면 뜻이 뒤집히는 말
const EN_GIVEBACK = formSet('pare trim erase');
const EN_NOT = new Set(['not', 'no', 'never', 'without', 'cannot', 'unlikely', ...formSet('fail')]);
const EN_STOP = new Set(['after', 'on', 'amid', 'as', 'for', 'over', 'by', 'from', 'with', 'following', 'to', 'and', 'but', 'while', 'despite']);   // 이 말을 건너서는 짝을 찾지 않는다
const G = '(?:guidance|forecasts?|outlook|estimates?|ratings?|views?|dividends?|(?:price )?targets?)';
// 낱말 하나로 세면 틀리는 표현: 찾은 자리는 지우고 정해진 값만 더한다
const EN_PHRASES = [
  [/\bweight[- ]loss\b|\bstop[- ]loss(?:es)?\b|\bgrowth stocks?\b|\btrack record\b|\brecord date\b|\bstrong(?:er)? dollar\b|\bdeep dives?\b|\bdiv(?:e|es|ing) in(?:to)?\b|\bmiss(?:ed|ing)? out\b|\b(?:don['’]t|can['’]t|can['’]t afford to|do not|never) miss\b/g, 0],
  [/\b(?:rate|rates|tax|cost|costs|price)[- ]cut(?:s|ting)?\b|\bcut(?:s|ting)? (?:interest |tax )?(?:rates?|costs?|prices|taxes|emissions)\b/g, 0],
  [/\brecord (?=(?:\w+ )?(?:loss|losses|drop|decline|slump|plunge|layoffs|sell-?offs?)\b)/g, 0],
  [/\bbeaten[- ]down\b|\bfalls? short\b|\bcomes? up short\b|\brecord (?:low|fine|penalty|outflows?)\b|\braises? (?:\w+ )?(?:concerns?|questions?|doubts?|fears|worries|alarms?|red flags?|eyebrows)\b/g, -1],
  [new RegExp(`\\braise[sd]? (?:[\\w']+ ){0,3}?${G}|\\braising (?:[\\w']+ ){0,3}?${G}|\\b${G} (?:is |was |has been |gets )?raised\\b|\\braised to (?:buy|outperform|overweight)\\b`, 'g'), 1],
  [new RegExp(`\\blower(?:s|ed|ing) (?:[\\w']+ ){0,3}?${G}|\\b${G} (?:is |was |has been |gets )?lowered\\b`, 'g'), -1],
  [/\btop(?:s|ped|ping)? (?:[\w']+ ){0,3}?(?:estimates?|expectations?|forecasts?|views?)\b/g, 1],
  [/\b(?:stocks?|shares|futures) (?:\w+ ){0,2}?higher\b/g, 1], [/\b(?:stocks?|shares|futures) (?:\w+ ){0,2}?lower\b/g, -1],
  [/\bsell-?\s?offs?\b/g, -1],
  [/\b(?:since|from|below|off) (?:[\w'’]+ ){0,3}?(?:record\b(?! (?:low|loss))|(?:all-time|52-week) high\b)/g, 0],   // '기록(최고가)보다 아래'는 기록을 세웠다는 말이 아니다
  [/\b(?:all-time|52-week) highs?\b|\b(?:swings?|swung|returns?|returned) to (?:a )?(?:\w+ )?profit\b|\bdismiss(?:es|ed)? (?:[\w']+ ){0,2}?(?:lawsuit|suit|case|probe)\b|\b(?:lawsuit|suit|case|probe) (?:is |was )?(?:dismissed|dropped)\b/g, 1],
  [/\b(?:all-time|52-week) lows?\b|\b(?:slash(?:es|ed)?|cuts?|suspend(?:s|ed)?|scrap(?:s|ped)?) (?:[\w']+ )?dividends?\b|\bshort interest (?:[\w']+ ){0,4}?(?:rises?|rose|jumps?|jumped|surges?|surged|climbs?|climbed|increases?|increased|grows?|grew)\b/g, -1],
  [/\b(?:down|lost|loses) (?:about |nearly |almost |over |more than )?[\d.]+%/g, -1], [/\bup (?:about |nearly |almost |over |more than )?[\d.]+%/g, 1],
];
function englishTone(t) {
  let p = 0, n = 0; const add = (d) => { if (d > 0) p++; else if (d < 0) n++; };
  for (let cl of t.split(/[,;:?!](?=\s|$)|\.(?=\s|$)|\s[-–—|]\s|[—…]/)) {
    // '악재에도'에 해당하는 말 뒤는 양보하는 내용이라 세지 않는다(Stock falls despite earnings beat → 하락만)
    cl = cl.replace(/\b(?:despite|even as|even though|although|in spite of|defy|defies|defying|defied|shrug(?:s|ged|ging)? off)\b.*$/, ' ');
    for (const [re, d] of EN_PHRASES) cl = cl.replace(re, () => { add(d); return ' | '; });
    const w = cl.match(/[a-z]+(?:['’][a-z]+)?|\|/g) || [], used = new Set();
    // i 앞뒤 두 낱말 안에서 집합에 드는 말을 찾는다. 이음말을 만나면 멈춘다.
    const near = (i, set, reach = 2) => { for (const st of [1, -1]) for (let k = 1; k <= reach; k++) { const x = w[i + st * k]; if (!x || x === '|' || EN_STOP.has(x)) break; if (set.has(x) && !used.has(i + st * k)) return i + st * k; } return -1; };
    const negated = (i) => { for (let k = 1; k <= 3; k++) { const x = w[i - k]; if (!x || x === '|') return false; if (EN_NOT.has(x) || /n['’]t$/.test(x)) return true; } return false; };
    w.forEach((x, i) => {
      if (!Object.prototype.hasOwnProperty.call(EN_BAD, x)) return; used.add(i);
      const u = near(i, EN_UP), d = u >= 0 ? -1 : near(i, EN_DOWN);
      if (u >= 0) { used.add(u); add(-1); } else if (d >= 0) { used.add(d); add(1); } else if (!negated(i)) add(EN_BAD[x]);
    });
    w.forEach((x, i) => {
      const d = used.has(i) ? 0 : EN_MAP.get(x) || 0; if (!d) return; used.add(i);
      if (d > 0) { const f = near(i, EN_FADE), g = f >= 0 ? f : EN_GIVEBACK.has(w[i - 1]) ? i - 1 : EN_GIVEBACK.has(w[i + 1]) ? i + 1 : -1; if (g >= 0) { used.add(g); add(-1); return; } }
      if (negated(i)) { if (d > 0) add(-1); return; }
      add(d);
    });
  }
  return [p, n];
}

// --- 한국어
// 조사·어미가 낱말 뒤에 붙으므로 띄어 쓴 낱말(어절)이 사전의 말로 '시작'할 때만 센다('급등세'는 셈, '여론조사'의 '조사'·'안철수'의 '철수'는 세지 않음).
// 붙여 쓴 합성어는 앞말이 시세·실적을 가리키는 말(KO_HEAD)일 때만 그 뒤에 오는 움직임 말(KO_TAIL)을 센다('주가급등', '실적개선', '수출감소').
const KO_POS = words('급등 상승 호실적 흑자 신고가 최고가 최고치 수주 상향 돌파 강세 호조 개선 성장 확대 반등 회복 서프라이즈 어닝서프라이즈 깜짝실적 승인 증가 수혜 훈풍 랠리 상한가 껑충 순매수 오름세 재개 재가동 상회 웃돌 승소 호재 호황 급반등 소각');
const KO_NEG = words('급락 하락 부진 하향 줄하향 약세 리콜 소송 제재 감소 쇼크 어닝쇼크 둔화 경고 조사 파업 철수 연기 취소 과징금 벌금 폭락 위기 악재 매도세 추락 악화 급감 신저가 최저가 최저치 하한가 하회 밑돌 중단 붕괴 최악 파산 부도 횡령 배임 패소 결함 내림세 곤두박질 셧다운 압수수색 상장폐지 유상증자 역성장 침체 실망 미달 반토막 타격 차질 해킹 강등 증발');
const KO_EXCEPT = words('급등락 연기금 연기자 조사기관 성장주 성장통 수주전 돌파구 재개발 확대경 확대해석 개선안 흑자도산');
// 긴 것부터 맞춘다('영업이익'이 '영업'보다 먼저)
const KO_HEAD = words('목표주가 영업이익 신용등급 투자의견 순이익 영업익 전망치 목표가 눈높이 외국인 코스피 코스닥 성장률 점유율 주가 실적 매출 이익 순익 수익 수출 수주 판매 증시 지수 수요 외인 업황 시총');
const KO_TAIL = words('급등 상승 반등 회복 개선 호조 증가 확대 성장 상향 강세 흑자 급증 상회 급락 하락 폭락 부진 둔화 감소 하향 약세 적자 쇼크 손실 악화 급감 하회 순매수');
// 늘면 나쁜 것(긴 것부터). 방향 말이 없을 때의 값: -1 은 그 자체로 나쁜 소식, 0 은 세지 않음
const KO_BAD = Object.entries({ 당기순손실: -1, 불확실성: 0, 영업손실: -1, 영업적자: -1, 이자비용: 0, 순손실: -1, 순적자: -1, 순매도: -1, 미분양: -1, 연체율: 0, 변동성: 0, 실업률: 0, 리스크: 0, 차입금: 0, 공매도: 0, 인건비: 0, 적자: -1, 손실: -1, 우려: -1, 낙폭: -1, 연체: 0, 부채: 0, 재고: 0, 비용: 0, 원가: 0, 부담: 0, 규제: 0, 위험: 0 });
const KO_UP = words('확대 증가 급증 심화 늘어 늘었 늘며 늘고 커지 커져 커졌 커질 불어 악화 고조 가중 폭증 누적 지속 강화'), KO_DOWN = words('축소 감소 개선 완화 해소 탈출 탈피 벗어 급감 만회 불식 절감 진정 털어 털고 덜어 덜고 상환 줄어 줄여 줄였 줄인 줄이 줄며 줄고 줄었 낮아 낮춰 낮췄 딛고 상쇄');
const KO_RATE = new Set(words('연체율 실업률 변동성 차입금 공매도 이자비용 인건비 연체 부채 재고 비용 원가 부담'));   // '상승·하락'이 바로 이 값의 움직임을 뜻하는 말
const KO_TURN_BAD = words('둔화 감소 축소 부진 실패 무산 불발 지연 꺾 주춤 급감 취소 난망 멈 제동 하향 악화 못 않 없 어려 불투명 더딘 더뎌 제한 후퇴 미흡 반납 끝 종료 미달 중단 낮 희박 줄어 줄었 줄여 줄였 줄며 줄이며');   // 좋은 말 뒤에 오면 뜻이 뒤집힘
const KO_TURN_GOOD = words('완화 해소 축소 감소 탈출 탈피 벗어 진정 멈 철회 취하 기각 종결 종료 일단락 합의 무혐의 승소 줄어 끝 면해 면했 모면 회피 딛 둔화 극복 넘겨 넘겼 넘긴 해결 취소'), KO_TURN_NONE = words('없 않 제한 기우 과도 낮 희박 작다 작아 작은'), KO_WORSE = words('확대 증가 급증 강화 심화');   // KO_WORSE: 나쁜 말 바로 뒤에서는 '더 나빠짐'을 뜻하는 말('하락 폭 확대', '리콜 확대')
// 방향을 정하는 말까지 건너뛸 수 있는 말: 좋은 말 뒤(KO_BRIDGE), 나쁜 말 뒤(KO_BRIDGE_BAD), 늘면 나쁜 것과 실적·주가 뒤(KO_FILL)
const KO_BRIDGE = /^(?:기대|전망|예상|추정|추세|흐름|가능성|소식|분위기|전환|여력|폭|규모|분|속도|모멘텀|동력|탄력|잔고|물량|모두|전부|대부분|일부|크게|대폭|경신|행진|기록|달성)/, KO_BRIDGE_BAD = /^(?:가능성|확률|압력|폭|속도|위험|리스크|사태|국면|상황|크지)/;
const KO_FILL = /^(?:[\d.%]|폭|규모|액|자산|비율|잔액|잔고|물량|의존도|수준|대폭|소폭|크게|더|다시|전년|전분기|작년|지난해|대비|사상|역대|최대|조원|억원)/;
const KO_VERB_UP = words('급증 늘어 늘었 늘려 뛰어 뛰었 껑충 치솟 올라 올랐 오른 높여 높였 높인 올려 올렸 올린 날았'), KO_VERB_DOWN = words('줄어 줄었 떨어 내렸 내려 내린 낮춰 낮췄 낮춘 꺾 무너 주저앉 미끄러 뒷걸음');
const KO_BEST = words('실적 영업이익 영업익 순이익 순익 이익 매출 수주 수출 흑자 판매');
const startsAny = (x, list) => list.find((w) => x.startsWith(w)) || '';
const CAUSE = /(?:에|로|으로|에서|속)$/;   // '우려에 하락'의 하락은 우려가 줄었다는 뜻이 아니다
function koreanTone(t) {
  let p = 0, n = 0; const add = (d) => { if (d > 0) p++; else if (d < 0) n++; };
  t = t.replace(/(\d),(?=\d)/g, '$1').replace(/([가-힣\d%])\s*↑/g, '$1 상승 ').replace(/([가-힣\d%])\s*↓/g, '$1 하락 ').replace(/(?:사상|역대)\s*(최대|최고)(?![가치])/g, ' 역대$1 ').replace(/깜짝\s+실적/g, '깜짝실적')
    // '흑자→적자 전환', '적자에서 흑자로': 바뀐 뒤의 말만 남긴다. '침체우려'는 '침체 우려'와 같게 읽는다.
    .replace(/(?:흑자|적자|영업손실|순손실)(?:\s*[\d.]+[조억만원]*)?(?:\s*→\s*|에?서\s+)(?=(?:\S+\s+)?(?:흑자|적자))/g, ' ').replace(/[가-힣]+\s*→\s*(?=[가-힣])/g, ' ').replace(/([가-힣]{2})우려/g, '$1 우려');
  if (/못\s?미[치쳐친]|(?:기대|예상|전망치?)\s?이하/.test(t)) n++;
  const aim = /목표주?가[^,…]{0,12}?([\d.]+)만?\s?원?\s*→\s*([\d.]+)/.exec(t); if (aim) add(+aim[2] - +aim[1]);   // '목표가 44만→23만원'
  if (/주가\s*\+\s?\d/.test(t)) p++; else if (/주가\s*-\s?\d/.test(t)) n++;
  // 어절과, 그 앞에 쉼표·말줄임표 같은 끊김이 있었는지
  const T = [], brk = []; let cutNext = false;
  for (const m of t.matchAll(/([^\s,'"“”‘’·…!?()\[\]{}<>«»「」『』/|:;~=+&\-]+)|([,…!?()\[\]/|:;"“”])/g)) { if (m[2]) { cutNext = true; continue; } T.push(m[1].replace(/^\.+|\.+$/g, '')); brk.push(cutNext); cutNext = false; }
  const used = new Set(), next = (i) => (i + 1 < T.length && (!brk[i + 1] || /^(?:전년|전분기|직전|작년|지난해)/.test(T[i + 1])) ? i + 1 : -1);   // '영업손실 300억…전년보다 확대'는 이어진 말로 본다
  // '~에도'는 양보하는 내용이라 세지 않는다('호실적에도 주가 하락' → 하락만)
  const conceded = (i) => { for (let j = i; j >= 0; j = next(j)) { if (/에도$/.test(T[j]) || T[j].startsWith('불구')) return true; const k = next(j); if (k < 0 || !(KO_BRIDGE.test(T[k]) || /^우려/.test(T[k]) || T[k].startsWith('불구'))) return false; } return false; };
  // i 번째 말(붙은 꼬리 rest) 바로 뒤에서 목록에 드는 말을 찾는다. 사이에는 건너뛸 말(skip)만 올 수 있다.
  const after = (i, rest, lists, skip) => {
    const glued = rest.replace(/^(?:세|폭|률|분|이|가|은|는|을|를|도|하지|되지|규모|액)+/, '');
    for (const [k, list] of lists) if (glued && startsAny(glued, list)) return [k, -1];
    if (CAUSE.test(rest)) { const j = next(i); return j >= 0 && T[j].startsWith('실패') && lists[0][0] === 'bad' ? ['bad', j] : null; }
    for (let j = next(i), c = 0; j >= 0 && c < 5; j = next(j), c++) { for (const [k, list] of lists) if (startsAny(T[j], list)) return [k, j]; if (!skip.test(T[j]) || (CAUSE.test(T[j]) && !/^\d/.test(T[j]))) return null; }
    return null;
  };
  for (let i = 0; i < T.length; i++) {
    const x = T[i]; if (used.has(i) || !/[가-힣]/.test(x)) continue;
    // '매출원가'·'수출규제'처럼 앞말에 붙은 것도 본다. '위험 자산'은 나쁜 것이 아니라 주식 같은 투자 대상을 이르는 말이다.
    const lead = KO_BAD.some(([w]) => x.startsWith(w)) ? '' : startsAny(x, KO_HEAD), y = x.slice(lead.length), bad = /^위험자산/.test(x) || (x === '위험' && next(i) >= 0 && T[next(i)].startsWith('자산')) ? null : KO_BAD.find(([w]) => y.startsWith(w));
    if (bad) {
      const rate = KO_RATE.has(bad[0]), r = after(i, y.slice(bad[0].length), [['up', rate ? [...KO_UP, '상승', '급등', '늘'] : KO_UP], ['down', rate ? [...KO_DOWN, '하락', '급락'] : KO_DOWN], ['none', KO_TURN_NONE]], KO_FILL);
      if (r && r[1] >= 0) used.add(r[1]);
      if (!conceded(r && r[1] >= 0 ? r[1] : i)) add(!r ? bad[1] : r[0] === 'up' ? -1 : r[0] === 'down' ? 1 : 0);
      continue;
    }
    // '최대'는 바로 뒤나 앞이 실적·매출 같은 말일 때만 좋은 소식이다('최대 낙폭', '최대 5% 할인'은 아님)
    if (/^(?:역대)?(?:최대|최고)(?![가치])/.test(x)) {
      const ever = x.startsWith('역대'); let j = i, rest = x.slice(ever ? 4 : 2); if (!rest) { j = next(i); while (j >= 0 && /^(?:분기|연간|월간|반기|상반기|하반기)$/.test(T[j])) j = next(j); rest = j >= 0 ? T[j] : ''; }
      // 앞말: 바로 앞 어절, '역대 최대'이면 끊긴 곳을 넘어 네 어절 앞까지('영업이익 10조원…역대 최대')
      const back = ever ? T.slice(Math.max(0, i - 4), i) : i > 0 && !brk[i] ? [T[i - 1]] : [], prev = back.some((y) => startsAny(y, KO_HEAD)) && !back.some((y) => KO_BAD.some(([b]) => y.startsWith(b)) || startsAny(y, KO_NEG)), hit = startsAny(rest, KO_BEST);
      if (hit && !startsAny(rest.slice(hit.length), KO_TURN_BAD) && !conceded(j)) { const k = after(j, rest.slice(hit.length), [['bad', KO_TURN_BAD]], /^$/); if (!k) { add(1); used.add(j); } }
      else if (prev && (!rest || /^(?:기록|달성|경신|전망|예상|수준|행진)/.test(rest))) add(1);
      continue;
    }
    if (startsAny(x, KO_EXCEPT)) continue;
    let w = x.startsWith('성장률') ? '' : startsAny(x, KO_POS), d = w ? 1 : 0, rest = x.slice(w.length);   // '성장률'은 그 자체로는 방향이 없는 말이라 아래 앞말(KO_HEAD)로 읽는다
    if (!d) { w = startsAny(x, KO_NEG); if (w) { d = -1; rest = x.slice(w.length); } }
    if (w === '조사' && (/^(?:결과|에|원|단|대상)/.test(rest) || (i > 0 && /(?:여론|설문|시장|실태|인구)$/.test(T[i - 1])) || (next(i) >= 0 && /^(?:결과|대상|기관)/.test(T[next(i)])))) continue;
    if (!d) {
      const head = startsAny(x, KO_HEAD); if (!head) continue;
      const tail0 = x.slice(head.length), tail = tail0.startsWith('급등락') ? '' : startsAny(tail0, KO_TAIL);
      if (tail) { d = KO_POS.includes(tail) || tail === '급증' ? 1 : -1; rest = tail0.slice(tail.length); }
      else {   // '매출 늘었다', '목표가 8만원으로 올려'처럼 동사가 띄어 나오는 꼴
        const r = after(i, tail0, [['up', KO_VERB_UP], ['down', KO_VERB_DOWN]], KO_FILL); if (!r || r[1] < 0) continue;
        used.add(r[1]); if (!conceded(r[1])) add(r[0] === 'up' ? 1 : -1); continue;
      }
    }
    const nx = next(i) >= 0 ? T[next(i)] : '';
    if (conceded(i) || nx.startsWith('우려') || (d < 0 && nx.startsWith('위기'))) continue;   // '침체 우려 완화', '파산 위기 넘겨': 방향은 뒤의 '우려 완화', '위기 넘겨'가 정한다
    if (/^[최신][고저][가치]/.test(w) && (/^(?:대비|보다|에서)/.test(rest) || /^(?:대비|보다)/.test(nx))) continue;   // '최고가 대비 40% 하락'은 최고가를 세웠다는 말이 아니다
    if (d > 0) { const r = after(i, rest, [['bad', KO_TURN_BAD]], KO_BRIDGE), k = r && r[1] >= 0 ? next(r[1]) : -1; if (r) { if (r[1] >= 0) used.add(r[1]); if (!(r[1] >= 0 && conceded(r[1])) && !(k >= 0 && T[k].startsWith('우려'))) add(-1); } else add(1); }
    else { const r = after(i, rest, [['good', KO_TURN_GOOD], ['none', KO_TURN_NONE], ['worse', KO_WORSE]], KO_BRIDGE_BAD); if (r && r[1] >= 0) used.add(r[1]); if (!(r && r[1] >= 0 && conceded(r[1]))) add(!r || r[0] === 'worse' ? -1 : r[0] === 'good' ? 1 : 0); }
  }
  return [p, n];
}
// 읽을 수 있는 제목인지. 한글이 있으면 한국어로 읽고, 일본 글자·한자만 있거나 로마자가 거의 없으면(러시아어 등) 읽지 못한다.
export function readableTitle(title) {
  const t = String(title || ''); if (/[가-힣]/.test(t)) return true;
  return !/[぀-ヿ㐀-鿿]/.test(t) && /[a-z]{2}/i.test(t);
}
// 제목의 방향: 1 긍정, -1 부정, 0 중립, null 읽지 못하는 언어
export function headlineTone(title) {
  if (!title) return 0; if (!readableTitle(title)) return null;
  const t = String(title).toLowerCase(), [a, b] = englishTone(t), [c, d] = /[가-힣]/.test(t) ? koreanTone(t) : [0, 0];
  return Math.sign(a + c - b - d);
}
// 뉴스 검색어 다듬기: 같은 낱말이 되풀이되면('BAC BAC stock') 한 번만 두고, 한글이 든 검색어는 한국어 뉴스로 찾는다.
// 한글 이름에 일본어 낱말이 붙은 것(토요타 株価)은 '주가'로 바꾼다: 그대로 물으면 한국어 기사도 일본어 기사도 잘 나오지 않는다.
export function tidyNewsQuery(nq) {
  const ko = /[가-힣]/.test((nq && nq.q) || ''), seen = new Set();
  const q = String((nq && nq.q) || '').split(/\s+/).map((w) => (ko && w === '株価' ? '주가' : w)).filter((w) => { const k = w.toLowerCase(); if (!w || seen.has(k)) return false; seen.add(k); return true; }).join(' ');
  return { q, lang: ko ? 'ko' : (nq && nq.lang) || 'en' };
}
// 최근 기사만 달라고 덧붙인다(구글 검색의 when:14d). 이것이 없으면 관련도 순 40건에 오래된 기사가 섞여, 2주 안의 기사가 몇 건만 남는다.
// 서버가 검색어를 80자에서 자르므로 앞부분을 줄여 자리를 남긴다.
export const NEWS_DAYS = 14, NEWS_MIN = 5, NEWS_MIN_TONED = 3;
const NEWS_LABEL = '최근 2주 기사 제목의 낱말 집계';
export const recentNewsQuery = (q) => (/\bwhen:/.test(q) ? q : `${String(q).slice(0, 80 - 9).trim()} when:${NEWS_DAYS}d`);
const monthDay = (ts) => { const d = new Date(ts * 1000); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
export function newsLens(news, nowSec = Date.now() / 1000) {
  // 같은 제목이 여러 매체에 실린 것은 한 번만 센다
  const seen = new Set(), rows = [];
  for (const x of news || []) {
    if (x.t && nowSec - x.t >= NEWS_DAYS * 86400) continue;
    const key = String(x.title || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (key && seen.has(key)) continue;
    seen.add(key); rows.push({ ...x, tone: headlineTone(x.title) });
  }
  let s = 0, w = 0; const pubs = new Set(), read = rows.filter((r) => r.tone !== null), unread = rows.length - read.length;
  for (const r of rows) if (r.source) pubs.add(r.source);
  for (const r of read) { const wt = r.t && nowSec - r.t < 3 * 86400 ? 1 : 0.5; s += r.tone * wt; w += wt; }
  const score = w > 0 ? s / w : NaN, pos = read.filter((r) => r.tone > 0).length, neg = read.filter((r) => r.tone < 0).length, raw = score > 0.15 ? 1 : score < -0.15 ? -1 : 0;
  const ts = rows.map((r) => r.t).filter(isNum), from = ts.length ? Math.min(...ts) : null, to = ts.length ? Math.max(...ts) : null, span = from === null ? '' : monthDay(from) === monthDay(to) ? monthDay(to) : `${monthDay(from)}~${monthDay(to)}`;
  // 판단하지 않는 까닭: 기사가 없음 / 읽지 못하는 언어 / 기사가 적음 / 방향이 나온 제목이 적음
  const few = !rows.length ? '최근 2주 기사가 없음' : read.length < NEWS_MIN ? (unread > read.length ? '일본어처럼 읽지 못하는 언어의 제목은 세지 않음' : `읽을 수 있는 제목이 ${read.length}건뿐이라 판단하지 않음(${NEWS_MIN}건부터 셈)`) : raw !== 0 && pos + neg < NEWS_MIN_TONED ? `방향이 나온 제목이 ${pos + neg}건뿐이라 판단하지 않음(${NEWS_MIN_TONED}건부터 셈)` : '';
  const value = !rows.length ? '기사 없음' : !read.length ? `기사 ${rows.length}건, 읽지 못함` : `긍정 ${pos} · 부정 ${neg} · 중립 ${read.length - pos - neg}${unread ? ` · 읽지 못함 ${unread}` : ''}`;
  const items = [item(NEWS_LABEL, value, few ? null : raw, 1.5, [few, span ? `${span} 제목 ${rows.length}건` : '', read.length ? '본문은 읽지 않고 제목의 낱말만 세는 단순 규칙이라 문맥·반어·오보는 가려내지 못함' : ''].filter(Boolean).join(' · '), rows.length ? 'skip' : 'empty')];
  const td = to === null ? null : new Date(to * 1000);
  for (const it of items) cite(it, { src: 'Google 뉴스 검색', asOf: td ? `${td.getFullYear()}-${p2(td.getMonth() + 1)}-${p2(td.getDate())} 기사까지` : '', how: "제목에 든 낱말의 방향을 세어 모음 · 제목과 원문은 종합 판단 보기의 '최근 뉴스' 칸에 있음" });
  return { name: '뉴스', asOf: '', source: `Google 뉴스 검색(${span ? `${span}, ` : ''}기사 ${rows.length}건, 매체 ${pubs.size}곳)`, items, score: lensScore(items), rows, publishers: pubs.size, pos, neg, neutral: read.length - pos - neg, unread, from, to, few };
}

// ---------------------------------------------------------------- 거시 근거
// 아래 규칙은 주식처럼 경기를 타는 자산에 맞춘 것이다. 환율·금리·변동성 지수·원자재에는 방향이 뒤집히거나 뜻이 없어(달러가 강해지면 원/달러는 오른다) 세지 않는다.
// 맞지 않으면 까닭을, 맞으면 빈 글을 준다.
// 거꾸로 움직이게 만든 ETF: S&P 500 이 오르면 값이 내리므로 '위험 선호 = 강세'가 뒤집힌다. 종류를 알려 주는 항목이 출처에 없어 이름으로 가린다.
// 단기채 펀드(Short-Term, Short Treasury …)의 short 는 만기가 짧다는 뜻이라 뺀다.
const INVERSE = /\bInverse\b|인버스|\bBear\b|UltraShort|UltraPro Short|ProShares Short/i, SHORT_TERM = /Short[- ](?:Term|Duration|Treasury|Maturity)/i;
export const isInverse = (type, ...names) => String(type || '').toUpperCase() === 'ETF' && names.some((x) => INVERSE.test(x || '') && !SHORT_TERM.test(x || ''));
export function macroUnfit(symbol, market, { type = '', names = [] } = {}) {
  const s = String(symbol || '').toUpperCase(), why = (what) => `주식에 맞춘 규칙이라 ${what}에는 세지 않음`;
  if (isInverse(type, ...names)) return '인버스 상품이라 세지 않음(지수가 오르면 값이 내리게 만든 상품)';
  if (market === 'FX' || /\.NYB$/.test(s)) return why('환율');
  if (/^\^(?:TNX|FVX|IRX|TYX)$/.test(s)) return why('금리');
  if (/^\^(?:VIX\w*|VXN|VVIX|RVX|OVX|GVZ|MOVE|SKEW)$/.test(s)) return why('변동성 지수');
  return market === 'FUT' && !/^(?:ES|NQ|YM|RTY|MES|MNQ|MYM|M2K|NKD|NIY)=F$/.test(s) ? why('원자재·채권 선물') : '';
}
// m: { vix, spx, tnx, fx, local } 각각 종가 배열(없으면 생략), fxName·localName 은 표시용 이름, at 은 같은 열쇠의 마지막 종가 날짜
// failed: 받지 못한 것의 열쇠들, same: 보고 있는 종목과 거의 똑같이 움직이는 지수의 열쇠들, unfit: 이 규칙이 맞지 않는 자산이면 그 까닭(macroUnfit)
export function macroLens(m) {
  const twin = (key) => ((m.same || []).includes(key) ? '이 종목과 거의 똑같이 움직이는 지수라 기술 지표에서 이미 셈' : '');
  const off = (key, it) => { const why = m.unfit || twin(key); return why && it.dir !== null ? { ...it, dir: null, why: 'skip', note: why } : it; };
  const items = [], at = m.at || {}, put = (key, what, it) => items.push(cite(off(key, it), { ...(m.sources && m.sources[key]), src: (m.sources && m.sources[key] && m.sources[key].src) || `${what} 시세(Yahoo Finance)`, asOf: at[key] ? `${at[key]} 종가` : '', showAsOf: true, how: `일봉 종가 ${m[key].length}개로 이 대시보드가 직접 계산` })), L = (a, k = 1) => (a && a.length >= k ? a[a.length - k] : NaN);
  if (m.vix) {
    const v = L(m.vix), pr = m.vix.filter((x) => x < v).length / m.vix.length;
    put('vix', 'VIX 지수', item('VIX(변동성 지수)', `${num(v, 1)} (1년 중 이보다 낮았던 날 ${pct(pr, 0)})`, !isNum(v) ? null : v < 15 ? 1 : v > 25 ? -1 : 0, 1.5, '15 미만이면 위험 선호, 25 넘으면 위험 회피'));
    const ch = v / L(m.vix, 6) - 1;
    put('vix', 'VIX 지수', item('VIX 5일 변화', pct(ch), !isNum(ch) ? null : ch > 0.2 ? -1 : ch < -0.2 ? 1 : 0, 0.5));
  }
  const trend = (key, what, k, w) => { const arr = m[key]; if (!arr || arr.length < k) return; const ma = I.sma(arr, k), x = L(arr), mm = L(ma); put(key, what, item(`${what}의 ${k}일선 대비 거리`, `${pct(x / mm - 1)}`, side(x, mm), w)); };
  trend('spx', 'S&P 500', 200, 1.5);
  trend('local', m.localName || '해당 시장 지수', 60, 1);
  if (m.tnx && m.tnx.length > 21) { const ch = L(m.tnx) - L(m.tnx, 21); put('tnx', '미국 10년 금리', item('미국 10년 금리 20일 변화', `${ch >= 0 ? '+' : ''}${num(ch, 2)}%p (종가 ${num(L(m.tnx), 2)}%)`, ch > 0.25 ? -1 : ch < -0.25 ? 1 : 0, 1, '0.25%p 넘게 오르면 부담, 내리면 완화')); }
  if (m.fx && m.fx.length > 21) { const ch = L(m.fx) / L(m.fx, 21) - 1; put('fx', m.fxName || '달러 지수', item(`${m.fxName || '달러 지수'} 20일 변화`, pct(ch), ch > 0.02 ? -1 : ch < -0.02 ? 1 : 0, 1, '달러가 2% 넘게 강해지면 위험 자산에 부담')); }
  const GONE = { vix: ['VIX(변동성 지수)', 'VIX 5일 변화'], spx: ['S&P 500의 200일선 대비 거리'], local: [`${m.localName || '해당 시장 지수'}의 60일선 대비 거리`], tnx: ['미국 10년 금리 20일 변화'], fx: [`${m.fxName || '달러 지수'} 20일 변화`] };
  for (const key of m.failed || []) for (const label of GONE[key] || []) items.push(lost(label));
  const span = dateSpan(items);
  return { name: '거시·심리', source: '지수·금리·환율 시세(Yahoo Finance)', asOf: span ? `${span} 종가까지` : '', items, score: lensScore(items) };
}

// ---------------------------------------------------------------- 위험
// 최근 1년(달력)의 봉으로 낸 위험 값. 1년이 안 된 종목은 있는 만큼으로 내고 full: false 와 봉 수(bars)를 함께 돌려줘, 화면이 '최근 1년'이라고 적지 않게 한다.
//  returns: 쓴 일간 수익률 수, bars: 그 봉 수, hi: 그 기간의 장중 고가(차트와 점검표의 '52주 고가'와 같은 값), fromHigh: 거기서 얼마나 내려와 있나
//  표본이 20개가 안 되면 변동성과 VaR 을 내지 않고(5봉짜리 종목의 변동성이 300%로 나온다) 까닭을 volWhy 에 적는다. 1년 봉 수를 자료로 정하지 못할 때(분봉 하루치)도 같다.
export function riskLens(b, benchReturns = null) {
  const { h, l, c, t } = b, n = c.length, timed = Array.isArray(t) && t.length === n, P = barsPerYear(t), ppy = P.ppy, y0 = yearStart(b), cc = c.slice(Math.max(0, y0 - 1)), r = simpleReturns(cc);
  const few = r.length < MIN_ANN_RETURNS, sure = P.sure || !timed, vol = few || !sure ? NaN : std(r) * Math.sqrt(ppy), a = I.atr(h, l, c, 14)[n - 1], hi = Math.max(...h.slice(y0));
  const out = { ppy, vol, volWhy: few ? `일간 수익률이 ${r.length}개뿐이라 계산하지 않음(${MIN_ANN_RETURNS}개부터)` : !sure ? P.why : '', mdd: maxDrawdown(cc).mdd, var95: few ? NaN : varHistorical(r, 0.05), cvar95: few ? NaN : cvarHistorical(r, 0.05), atr: a, atrPct: a / c[n - 1], hi, fromHigh: Math.min(0, c[n - 1] / hi - 1),
    bars: cc.length, returns: r.length, full: timed ? calendarBack(t, { years: 1 }) >= 0 : n > 252, beta: NaN };
  if (benchReturns && benchReturns.length >= MIN_BETA) { const k = Math.min(r.length, benchReturns.length); out.beta = betaAlpha(r.slice(-k), benchReturns.slice(-k), 0, ppy).beta; }
  out.level = !isNum(vol) ? '확인 못 함' : vol < 0.2 ? '낮음' : vol < 0.4 ? '보통' : vol < 0.6 ? '높음' : '매우 높음';
  return out;
}
// 위험 값과 베타를 잰 기간을 적는 말
export const riskSpan = (rk) => (rk.full ? '최근 1년' : `받은 ${rk.bars}봉`);
export const betaSpan = (rk) => (rk.betaFull ? '최근 1년' : `함께 거래된 ${rk.betaN}일`);
export const MIN_BETA = 60;
// 두 시세를 날짜로 맞춘 최근 1년(달력)의 하루 수익률. full: 함께 거래된 날이 1년이 되는가
export function yearPair(a, b) {
  const al = alignByDate([a, b].map((x) => ({ t: x.t, c: x.c, gmtoffset: x.gmtoffset }))), t = al.keys.map((k) => Date.UTC(Math.floor(k / 1e4), (Math.floor(k / 100) % 100) - 1, k % 100) / 1000), i = calendarBack(t, { years: 1 });
  const [x, y] = al.cols.map((c) => simpleReturns(c.slice(Math.max(0, i)))); return { x, y, full: i >= 0 };
}
// 비교 지수에 대한 1년 베타. 함께 거래된 날이 60일이 안 되면 NaN(열흘로 잰 베타는 -3 이 되기도 하고 5 가 되기도 한다)
export function yearBeta(a, b) { const { x, y, full } = yearPair(a, b); return { beta: x.length >= MIN_BETA ? betaAlpha(x, y, 0, 252).beta : NaN, betaN: x.length, betaFull: full }; }

// ATR 배수와 지지·저항으로 본 참고 가격선(주문 지시가 아니라 계산 예시)
export function riskLevels(b, { stopAtr = 2, targetAtr = 3 } = {}) {
  const { h, l, c } = b, n = c.length, px = c[n - 1], a = I.atr(h, l, c, 14)[n - 1];
  // 가까운 차례로 다시 세우므로 먼저 자르지 않는다(자르면 가장 가까운 값이 빠질 수 있다)
  const sr = supportResistance(h, l, c, { maxLevels: 99 }), sup = sr.filter((s) => s.price < px).sort((x, y) => y.price - x.price), res = sr.filter((s) => s.price > px).sort((x, y) => x.price - y.price);
  return { price: px, atr: a, stop: px - stopAtr * a, target: px + targetAtr * a, rr: targetAtr / stopAtr, supports: sup, resistances: res, stopAtr, targetAtr };
}

// 한 번에 잃어도 되는 금액으로 수량을 정한다
export function positionSize({ capital, riskPct, entry, stop, lot = 1 }) {
  // 100000.01 − 100000 처럼 큰 값끼리 뺀 차이에 남는 셈 오차를 지운다(값의 유효 숫자 12자리까지만 믿는다)
  const top = Math.max(entry, stop), perShare = +Math.abs(entry - stop).toFixed(Math.min(100, Math.max(0, 12 - Math.ceil(Math.log10(top > 0 ? top : 1))))), riskAmount = capital * riskPct;
  if (!(perShare > 0) || !(capital > 0) || !(riskPct > 0) || !(lot > 0)) return { qty: 0, riskAmount, perShare, value: 0, share: 0, lossIfStopped: 0, invalid: true };
  // 늘 내림한다. 딱 떨어지는 값이 셈 오차로 한 단위 모자라지 않게 10억분의 1 단위만 더해 내린다(0.3 ÷ 0.1 은 컴퓨터 셈으로 2.9999999999999996).
  const units = Math.floor((riskAmount / perShare / lot) * (1 + 1e-12) + 1e-9);
  const qty = units * lot, value = qty * entry;
  return { qty, riskAmount, perShare, value, share: value / capital, lossIfStopped: qty * perShare };
}

// ---------------------------------------------------------------- 강세·약세 근거 맞세우기
// 기술과 재무 어느 쪽도 방향이 나온 항목이 없으면 비율을 내지 않는다: 남은 뉴스와 거시는 그 종목의 근거가 아니거나 한두 줄뿐이다.
// stale: 마지막 거래가 오래된 종목(tradeStop)이면 비율을 내지 않는다.
const OWN = new Set(['기술 지표', '재무']);
export function debate(lenses, { stale = false } = {}) {
  const all = []; let total = 0, known = 0;
  for (const L of lenses) for (const it of L.items) { total++; if (it.dir !== null) known++; all.push({ ...it, lens: L.name, source: L.source }); }
  const bull = all.filter((x) => x.dir > 0).sort((a, b) => b.weight - a.weight), bear = all.filter((x) => x.dir < 0).sort((a, b) => b.weight - a.weight);
  const mixed = all.filter((x) => x.dir === 0), missing = all.filter((x) => x.dir === null), skipped = missing.filter((x) => x.why === 'skip').length, failed = missing.filter((x) => x.why === 'fail').length;
  const bw = bull.reduce((s, x) => s + x.weight, 0), sw = bear.reduce((s, x) => s + x.weight, 0), tot = bw + sw;
  const coverage = total ? known / total : 0, thin = (lenses.some((L) => OWN.has(L.name)) && !all.some((x) => x.dir !== null && OWN.has(x.lens))) || coverage < 0.25, shown = tot > 0 && !thin && !stale, bullShare = shown ? bw / tot : NaN;
  const heard = lenses.filter((L) => L.items.some((i) => i.dir !== null));   // 받지 못한 자료 때문에 한 관점만 남았으면 그 이름(only)
  return { bull, bear, mixed, missing, skipped, failed, bullWeight: bw, bearWeight: sw, bullShare, agreement: shown ? Math.abs(bw - sw) / tot : NaN, coverage, total, known, thin, only: failed && heard.length === 1 ? heard[0].name : '',
    verdict: stale ? '자료가 오래됨' : !isNum(bullShare) ? '근거 부족' : bullShare >= 0.65 ? '강세 근거 우세' : bullShare <= 0.35 ? '약세 근거 우세' : '혼조',
    byLens: lenses.map((L) => ({ name: L.name, source: L.source, asOf: L.asOf || '', score: L.score, n: L.items.filter((i) => i.dir !== null).length, total: L.items.length, items: L.items })) };
}

// 값이 비어 있는 항목. '받지 못함'(요청 실패)이나 일부러 세지 않은 것(금융업의 현금흐름 등)과 섞지 않는다.
// empty: 이름 목록, news: 뉴스로 판단하지 않았으면 그 까닭
export function dataGaps(d, news = null) {
  const few = (news && news.few) || '';
  return { empty: d.missing.filter((x) => x.why === 'empty' && !(few && x.lens === news.name)).map((x) => x.label.replace(/\(.*\)$/, '')), news: few };
}

// ---------------------------------------------------------------- 투자자 관점 점검표(공개된 원칙을 단순화한 기준)
// 주당순이익의 시계열. 보고된 희석 주당순이익을 쓰고, 출처가 그 값을 주지 않으면 같은 날의 순이익 ÷ 주식 수로 낸다(그 뒤의 액면분할은 주식 수에 반영).
export function epsSeries(fund, per, splits = []) {
  if (((fund && fund.epsHeld) || []).includes(per)) return { points: [], rebuilt: false };   // 주식 수를 믿을 수 없어 일부러 비워 둔 것(valuation.js)
  const P = (fund && fund[per]) || {}, rep = (P.DilutedEPS || []).filter((p) => p && isNum(p.value));
  if (rep.length) return { points: rep, rebuilt: false };
  const sh = new Map((P.OrdinarySharesNumber || []).filter((p) => p && p.value > 0).map((p) => [p.date, splitAdjustedShares(p, splits)]));
  return { points: (P.NetIncome || []).filter((p) => p && isNum(p.value) && sh.has(p.date)).map((p) => ({ date: p.date, value: p.value / sh.get(p.date) })), rebuilt: true };
}
// 마지막 값과 '1년 전 같은 기간'의 값을 날짜로 찾아 견준다(350~380일 앞). 순서로 찾으면 빠진 분기가 있을 때 다른 분기와 견주게 된다.
export function yearAgo(points) {
  const end = lastPoint(points); if (!end) return { g: NaN, why: '자료 없음' };
  const at = Date.parse(end.date), prev = (points || []).find((p) => { const d = (at - Date.parse(p.date)) / 86400000; return isNum(p.value) && d >= 350 && d <= 380; });
  if (!prev) return { g: NaN, why: '1년 전 자료 없음', end };
  if (prev.value > 0 && end.value > 0) return { g: end.value / prev.value - 1, why: '', end, prev };
  return { g: NaN, why: end.value > 0 ? '1년 전이 적자라 계산하지 않음' : prev.value > 0 ? '적자 전환' : '1년 전도 지금도 적자', loss: end.value <= 0, end, prev };
}
// bars: 추세 조건에 쓸 시세(끝난 봉까지). price: 가치 조건에 쓸 지금 주가
export function investorChecklists({ ratios, fund, bars, dcfPerShare = NaN, dcfJump = null, price, marketUp = null, financial = null, pref = false }) {
  const k = ratios ? ratios.byKey : {}, A = (fund && fund.annual) || {}, out = [], dcfItem = () => {
    // 최근에 급히 늘어난 현금흐름으로 낸 값과 평균으로 낸 값의 판정이 갈리면 어느 쪽이라고 말할 수 없다
    const label = 'DCF 주당 가치가 주가보다 25% 이상 높음', ok = isNum(dcfPerShare) && isNum(price) ? dcfPerShare >= price * 1.25 : null; if (ok === null || !dcfJump) return chk(label, isNum(dcfPerShare) ? `${num(dcfPerShare)} / ${num(price)}` : 'DCF 미계산', ok);
    const avg = dcfJump.perShare > 0 ? num(dcfJump.perShare) : '0 이하', low = dcfJump.perShare >= price * 1.25;
    return chk(label, `${num(dcfPerShare)} / ${num(price)} · 최근 현금흐름이 급히 늘어난 값이라${isNum(dcfJump.ratio) ? `(평균의 ${num(dcfJump.ratio, 1)}배)` : ''} 평균으로 셈하면 ${avg}${low === ok ? '' : '. 판정이 갈려 정하지 않음'}`, low === ok ? ok : null);
  }, fin = !!(financial && financial.financial), bank = bankLike(financial, fund), S = ratios ? ratioState(ratios, fund) : {};
  const chk = (label, value, pass) => ({ label, value, pass: pass === null || (typeof pass === 'number' && Number.isNaN(pass)) ? null : !!pass });
  const cmp = (v, f) => (isNum(v) ? f(v) : null);
  // 값이 있으면 기준과 견주고, 없으면 까닭을 적는다. why = [글, 판정]: 적자처럼 조건을 못 채운 것이 분명하면 false, 알 수 없으면 null
  const test = (label, v, text, f, why = null) => (isNum(v) ? chk(label, text(v), f(v)) : why ? chk(label, why[0], why[1]) : chk(label, '자료 없음', null));
  const x1 = (v) => `${num(v, 1)}배`, x2 = (v) => `${num(v, 2)}배`, p1 = (v) => pct(v);
  const niHist = (A.NetIncome || []).map((p) => p.value).filter(isNum), allProfit = niHist.length >= 3 ? niHist.every((x) => x > 0) : null;
  if (ratios) {
    const NEG = ['자기자본이 0 이하', false], LOSS = ['적자', false], FX = [FX_TEXT, null], noEq = S.negEquity ? NEG : null, noPer = S.loss ? LOSS : S.fx ? FX : null, noPbr = S.negEquity ? NEG : S.fx ? FX : null;
    const debt = () => (bank ? chk('차입금비율(차입금 ÷ 자기자본) 80% 이하', '금융업이라 보지 않음', null) : test('차입금비율(차입금 ÷ 자기자본) 80% 이하', k.debtEquity, p1, (v) => v <= 0.8, noEq));
    out.push({ id: 'buffett', name: '버핏식: 좋은 기업을 적정한 값에', items: [
      test('ROE 15% 이상', k.roe, p1, (v) => v >= 0.15, noEq), test('영업이익률 15% 이상', k.opMargin, p1, (v) => v >= 0.15),
      debt(), bank ? chk('이자보상배율 5배 이상', '금융업이라 보지 않음', null) : test('이자보상배율 5배 이상', k.interestCover, x1, (v) => v >= 5),
      fin ? chk('잉여현금흐름 흑자', '금융업이라 보지 않음', null) : test('잉여현금흐름 흑자', k.fcfMargin, (v) => `매출의 ${pct(v)}`, (v) => v > 0), chk(niHist.length ? `최근 ${niHist.length}개 연도 순이익 모두 흑자` : '최근 여러 해 순이익 모두 흑자', allProfit === null ? '자료 부족' : allProfit ? '예' : '아니오', allProfit),
      fin ? chk('DCF 주당 가치가 주가보다 25% 이상 높음', '금융업이라 계산하지 않음', null) : pref && isNum(dcfPerShare) ? chk('DCF 주당 가치가 주가보다 25% 이상 높음', `${num(dcfPerShare)} / ${num(price)} · 보통주와 우선주를 합친 평균값이라 우선주 주가와 견주지 않음`, null) : dcfItem()] });
    const gn = S.fx ? NaN : grahamNumber(ratios.eps, ratios.bvps), epsB = ratios.epsBasis ? ` · 주당순이익 ${num(ratios.eps)}(${ratios.epsBasis})` : '';
    out.push({ id: 'graham', name: '그레이엄식: 안전마진', items: [
      test('PER 15배 이하', k.per, x1, (v) => v <= 15, noPer), test('PBR 1.5배 이하', k.pbr, x2, (v) => v <= 1.5, noPbr),
      test('PER x PBR 22.5 이하', k.per * k.pbr, (v) => num(v, 1), (v) => v <= 22.5, S.loss ? LOSS : noPbr), test('유동비율 2배 이상', k.currentRatio, x2, (v) => v >= 2),
      isNum(gn) ? chk('주가가 그레이엄 수 이하', `${num(price)} / ${num(gn)}${epsB}`, isNum(price) ? price <= gn : null) : S.fx ? chk('주가가 그레이엄 수 이하', ...FX) : ratios.eps <= 0 ? chk('주가가 그레이엄 수 이하', ...LOSS) : ratios.bvps <= 0 ? chk('주가가 그레이엄 수 이하', ...NEG) : chk('주가가 그레이엄 수 이하', '자료 없음', null),
      test('배당 지급', k.divYield, (v) => pct(v, 2), (v) => v > 0),
      chk('순이익 연속 흑자', allProfit === null ? '자료 부족' : allProfit ? '예' : '아니오', allProfit)] });
    const g = k.niGrowth, peg = isNum(k.per) && g > 0 ? k.per / (g * 100) : NaN, turn = S.turn ? [TURN_TEXT[S.turn], S.turn === 'toProfit' ? null : false] : null;
    const noPeg = S.loss ? LOSS : (isNum(g) && g <= 0) || S.turn === 'toLoss' || S.turn === 'stillLoss' ? ['이익이 늘지 않음', false] : S.turn === 'toProfit' ? ['흑자 전환이라 계산하지 않음', null] : S.fx ? FX : null;
    out.push({ id: 'lynch', name: '린치식: 성장에 견준 가격', items: [
      test('PEG 1 이하(PER ÷ 이익 성장률)', peg, (v) => num(v, 2), (v) => v <= 1, noPeg), test('순이익 성장률 10~50%', g, p1, (v) => v >= 0.1 && v <= 0.5, turn),
      test('매출 성장 중', k.revGrowth, p1, (v) => v > 0), debt(),
      fin ? chk('영업현금흐름이 순이익 이상', '금융업이라 보지 않음', null) : test('영업현금흐름이 순이익 이상', k.cashConv, x2, (v) => v >= 1, S.loss ? ['적자라 비교하지 않음', null] : null)] });
  }
  if (bars && bars.c.length >= 220) {
    const c = bars.c, n = c.length, px = c[n - 1], m50 = I.sma(c, 50), m150 = I.sma(c, 150), m200 = I.sma(c, 200), y0 = yearStart(bars), hi = Math.max(...bars.h.slice(y0)), lo = Math.min(...bars.l.slice(y0));
    const pr = (x) => num(x, px >= 10000 ? 0 : px >= 1 ? 2 : 6), mAgo = Array.isArray(bars.t) && bars.t.length === n ? calendarBack(bars.t, { days: 30 }) : n - 22, m200a = mAgo >= 0 ? m200[mAgo] : NaN;
    out.push({ id: 'trend', name: '추세 추종식: 미너비니 추세 조건', items: [
      chk('종가가 150일선·200일선 위', `${pr(px)} / ${pr(m150[n - 1])} / ${pr(m200[n - 1])}`, px > m150[n - 1] && px > m200[n - 1]), chk('150일선이 200일선 위', '', m150[n - 1] > m200[n - 1]),
      chk('200일선이 한 달 넘게 상승', pct(m200[n - 1] / m200a - 1, 2), isNum(m200a) ? m200[n - 1] > m200a : null), chk('50일선이 150일선·200일선 위', pr(m50[n - 1]), m50[n - 1] > m150[n - 1] && m50[n - 1] > m200[n - 1]),
      chk('종가가 50일선 위', '', px > m50[n - 1]), chk('52주 저가보다 30% 이상 높음', pct(px / lo - 1, 0), px >= lo * 1.3), chk('52주 고가의 25% 이내', pct(px / hi - 1, 0), px >= hi * 0.75)] });
    const es = { q: epsSeries(fund, 'quarterly', bars.splits), a: epsSeries(fund, 'annual', bars.splits) }, vs = volumeState(bars.v), vr = vs.state === 'ok' ? I.sma(bars.v, 20)[n - 1] / I.sma(bars.v, 60)[n - 1] : NaN;
    const grow = (label, s) => { const y = yearAgo(s.points), span = y.prev ? ` (${y.prev.date.slice(0, 7)} → ${y.end.date.slice(0, 7)}${s.rebuilt ? ', 순이익 ÷ 주식 수' : ''})` : ''; return chk(label, `${isNum(y.g) ? pct(y.g, 0) : y.why}${span}`, isNum(y.g) ? y.g >= 0.25 : y.loss ? false : null); };
    out.push({ id: 'oneil', name: '오닐식: 이익 성장과 신고가', items: [
      grow('최근 분기 주당순이익이 1년 전보다 25% 이상 증가', es.q), grow('연간 주당순이익 25% 이상 증가', es.a),
      chk('52주 고가의 15% 이내', pct(px / hi - 1, 0), px >= hi * 0.85), chk('최근 20일 거래량이 60일 평균보다 많음', isNum(vr) ? `${num(vr, 2)}배` : vs.state === 'holes' ? '거래량이 자주 비어 보지 않음' : '자료 없음', cmp(vr, (v) => v > 1)),
      chk('시장 지수가 200일선 위', marketUp === null ? '지수 자료 없음' : marketUp ? '예' : '아니오', marketUp)] });
  }
  for (const s of out) { s.passed = s.items.filter((i) => i.pass === true).length; s.known = s.items.filter((i) => i.pass !== null).length; }
  return out;
}

// ---------------------------------------------------------------- 훑어보기(스캐너 한 줄)
// closed: 마지막 봉이 끝났는가. 장중의 거래량은 하루치가 아직 차지 않아 늘 적게 보이므로, '거래가 줄며 안정'을 보는 꼬리표는 끝난 봉으로만 가린다.
// 거래량이 많아야 붙는 꼬리표는 장중에 이미 넘었으면 그대로 맞으므로 지금 봉으로 본다.
export function quickScan(b, { closed = true } = {}) {
  const { o, h, l, c, v } = b, n = c.length; if (n < 30) return null;
  const px = c[n - 1], prev = c[n - 2], m20 = I.sma(c, 20), m60 = I.sma(c, 60), m120 = I.sma(c, 120), m200 = I.sma(c, 200), r = I.rsi(c, 14)[n - 1];
  const y0 = yearStart(b), hi = Math.max(...h.slice(y0)), lo = Math.min(...l.slice(y0)), pos = hi > lo ? (px - lo) / (hi - lo) : NaN, vr = v[n - 1] / I.sma(v, 20)[n - 1];
  const bb = I.bollinger(c, 20, 2), bw = bb.bandwidth, bwMin = Math.min(...bw.slice(-120).filter(isNum)), hh20 = I.highest(h, 20)[n - 2], ll20 = I.lowest(l, 20)[n - 2];
  const ev = realGaps(detectEvents(o, h, l, c, v, b.t), b).filter((e) => e.i >= n - 5), has = (id) => ev.some((e) => e.id === id), tags = [], tag = (text, dir) => tags.push({ text, dir });
  if (px > hh20 && vr > 1.5) tag('거래 실린 돌파', 1); else if (px > hh20) tag('20일 고가 돌파', 1);
  if (px < ll20) tag('20일 저가 이탈', -1);
  if (m20[n - 1] > m60[n - 1] && m60[n - 1] > m120[n - 1]) tag('이평 정배열', 1); else if (m20[n - 1] < m60[n - 1] && m60[n - 1] < m120[n - 1]) tag('이평 역배열', -1);
  if (has('goldenCross')) tag('골든크로스', 1); if (has('deadCross')) tag('데드크로스', -1);
  if (r >= 75 || px / m20[n - 1] > 1.12) tag('과열 주의', 0); if (r <= 30) tag('과매도', 0);
  if (pos >= 0.97) tag('신고가 근처', 1); if (pos <= 0.03) tag('신저가 근처', -1);
  const q = closed ? n - 1 : n - 2, va = I.sma(v, 20); if (m20[q] > m20[q - 5] && Math.abs(c[q] / m20[q] - 1) < 0.02 && v[q] / va[q] < 0.9 && c[q] > m60[q]) tag('눌림 뒤 안정', 1);
  if (isNum(bwMin) && bw[n - 1] <= bwMin * 1.05) tag('변동성 수축', 0);
  if (!b.gapBeforeLast) { if (o[n - 1] > h[n - 2]) tag('갭 상승', 1); if (o[n - 1] < l[n - 2]) tag('갭 하락', -1); }   // 앞 거래일이 비어 왔으면 그 전날과 견준 것이라 갭이 아니다
  if (vr > 2 && px < prev) tag('거래 실린 하락', -1);
  const tech = technicalLens(b);
  return { price: px, chg: px / prev - 1, rsi: r, vsMa20: px / m20[n - 1] - 1, vsMa60: px / m60[n - 1] - 1, vsMa200: isNum(m200[n - 1]) ? px / m200[n - 1] - 1 : NaN, pos52: pos, volRatio: vr,
    ret5: n > 5 ? px / c[n - 6] - 1 : NaN, ret20: n > 20 ? px / c[n - 21] - 1 : NaN, ret60: n > 60 ? px / c[n - 61] - 1 : NaN, techScore: tech.score, closed, tags, events: ev.filter((e) => e.i === n - 1) };
}
