// 전략 모의 운용(지금부터 앞으로): 시작한 뒤에 생기는 봉에만 규칙을 적용하고, 신호가 나면 스스로 모의 주문을 낸다.
// 원칙
//  - 계산은 백테스트 엔진을 그대로 쓴다(시작 봉부터 지금까지를 다시 돌린다). 그래서 백테스트와 모의 운용의 체결 규칙이 어긋나지 않는다.
//  - 신호는 봉이 끝나야 확정된다. 체결은 다음 봉 시가(또는 설정에 따라 신호 봉 종가). 아직 끝나지 않은 봉의 종가로는 판단하지 않는다.
//  - 봉이 끝났는지는 벽시계가 아니라 "자료가 어디까지 왔는가"로 본다(barDone). 15~20분 늦는 시장에서는 시각이 지났어도 봉이 덜 채워져 있다.
//  - 분봉 자료의 마지막 줄은 완성된 봉이 아니라 "지금 값만 담은 줄"일 때가 많아 쓰지 않는다(quoteRow).
//    그래서 분봉에서는 체결이 일어난 봉이 끝난 뒤에야 그 봉의 진짜 시가로 적는다. 일봉 이상은 오늘 봉의 시가가 이미 정해져 있어 바로 적는다.
//  - 봉을 가리키는 이름은 세계시(tRaw)다. 화면·계산용 시각(t)은 서머타임이 바뀌면 같은 봉이라도 한 시간 달라져 기록에 쓰면 안 된다.
//  - 한 번 적은 체결은 고치지 않는다. 다시 계산한 결과가 적어 둔 것과 다르면(시세가 뒤에 고쳐진 경우) 그 사실만 표시한다.
//  - 적어 둔 기록이 기준이다. 들고 있다고 적혀 있는 동안에는 새 진입을 적지 않고, 들고 있지 않으면 청산을 적지 않는다.
//    시세 제공처가 봉을 뺐다 넣거나 값을 조금씩 다르게 보내도(실제로 그런다) 같은 체결이 두 번 적히지 않는다.
//  - 액면분할이 있으면 봉을 "시작할 때의 값"으로 되돌려 계산한다(splitScale). 그래서 장부의 값과 수식 속 가격의 뜻이 그대로다.
//  - 실제 주문은 어디에도 보내지 않는다.
import { runStrategy, runBacktest, sideConditions } from './backtest.js';
import { strategyById, formulaStrategy } from './strategies.js';
import { isNum } from './stats.js';
import { headBars } from './warmup.js';

const DAY = 86400;
export const BAR_SECONDS = { '1m': 60, '2m': 120, '5m': 300, '15m': 900, '30m': 1800, '60m': 3600, '90m': 5400, '1h': 3600, '1d': 86400, '5d': 5 * 86400, '1wk': 7 * 86400, '1mo': 28 * 86400, '3mo': 89 * 86400 };
const stepOf = (interval) => BAR_SECONDS[interval] || DAY;
const HOLD_EXPIRED = '보유 기간 만료';

export function strategyOf(cfg) {
  if (!cfg) return null;
  if (cfg.mode === 'formula') return formulaStrategy(cfg.entry, String(cfg.exit || '').trim() ? cfg.exit : '0');
  return strategyById(cfg.strat) || null;
}

// ---------------------------------------------------------------- 시각
// 봉의 진짜 시각(세계시). 기록에 적고 나중에 같은 봉을 찾을 때는 이것만 쓴다.
export const rawT = (bars) => (bars.tRaw && bars.tRaw.length === bars.t.length ? bars.tRaw : bars.t);
// 화면·계산용으로 옮겨진 시각(분할·배당의 t)을 세계시로 되돌린다: 같은 때의 봉이 옮겨진 만큼을 뺀다
function toRaw(bars, t) {
  const T = rawT(bars); if (T === bars.t || !T.length) return t;
  let i = bars.t.findIndex((x) => x >= t); if (i < 0) i = T.length - 1;
  return t + T[i] - bars.t[i];
}
export const tzOf = (bars) => bars.tz || (bars.meta && bars.meta.exchangeTimezoneName) || '';
const zones = new Map();
// 그 시간대의 그때 시차(초). 모르는 시간대면 0
export function offsetAt(tz, ts) {
  if (!tz) return 0;
  if (!zones.has(tz)) { let f = null; try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch (e) { /* 모르는 시간대 */ } zones.set(tz, f); }
  const f = zones.get(tz); if (!f) return 0;
  const s = Math.floor(ts), p = {}; for (const x of f.formatToParts(new Date(s * 1000))) p[x.type] = +x.value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - s;
}
// 이 종목의 거래소가 그때 쓰던 시차. 시간대를 모르면 지금 시차
const offOf = (bars, ts) => { const tz = tzOf(bars); return tz ? offsetAt(tz, ts) : bars.gmtoffset || 0; };
// 예전 판이 적은 분봉 시각을 세계시로. 예전 판은 "적을 때의 시차"로 읽히게 봉의 시각을 옮겨 적었다: 적힌 값 = 진짜 + 시차(진짜) − 시차(적을 때)
const unshift = (t, at, tz) => { let r = t; for (let k = 0; k < 2; k++) r = t - (offsetAt(tz, r) - offsetAt(tz, at)); return r; };
export const oldToRaw = (interval, tz) => (stepOf(interval) < DAY && tz ? (t, at) => unshift(t, at, tz) : (t) => t);

// 시세 제공처가 "마지막 봉의 바로 앞 봉"을 비워 보낸 상태인지(일봉 이상).
// 실제로 본 일(2026-12-08, 비트코인·이더리움 일봉): 날짜가 바뀐 직후(UTC 00:00) 전날 봉이 통째로 비어서 오고,
// 처음 몇 분은 전날의 시가·고가·저가가 오늘 봉 자리에 온다. 이 상태로 계산하면 전날 시가에 들어간 체결이
// "오늘 날짜의 새 체결"로 한 번 더 적힌다. 그래서 전날 봉이 채워질 때까지 계산을 미룬다.
// 마지막 봉이 시작하고 GAP_HOLD_SEC 이 지나도 그대로면 영영 비어 있는 봉(쉬는 날 등)으로 보고 그냥 계산한다.
// 같은 날 실제로는 6시간 반~7시간 뒤(06:23~07:03 UTC 사이)에야 채워졌다. 그래서 넉넉히 12시간을 둔다.
// 기다림이 풀린 뒤에도 같은 체결이 두 번 적히지는 않는다(mergeEvents 가 적어 둔 기록을 기준으로 삼는다).
export const GAP_HOLD_SEC = 12 * 3600;
export const gapHold = (bars, interval, nowSec) => !!(bars && bars.gapBeforeLast) && stepOf(interval) >= DAY
  && bars.t.length > 0 && nowSec - rawT(bars)[bars.t.length - 1] < GAP_HOLD_SEC;
export const GAP_HOLD_TEXT = '시세 제공처가 직전 봉을 아직 채워 보내지 않았습니다(가상자산은 날짜가 바뀐 직후에 한동안 그렇습니다). 채워지면 이어서 계산합니다';

// ---------------------------------------------------------------- "뒤늦게" 판정(모의 운용과 조건 알림이 같이 쓴다)
// 시세가 늦게 오는 정도(초)를 받은 자료로 어림한다: 지금 시각 − 자료에 담긴 마지막 거래 시각. 장이 닫혀 있으면 크게 나오므로 30분에서 자른다.
export const DELAY_CAP = 1800;
// 체결 시각이 없는 공개 코인 캔들은 해당 봉을 조회한 시각까지만 관측된 것으로 본다. 캐시를 읽은 시각은 쓰지 않는다.
const marketTime = (bars) => { const m = bars && bars.meta; return m && isNum(m.regularMarketTime) ? m.regularMarketTime : m && isNum(m.quoteReceivedAt) ? m.quoteReceivedAt : NaN; };
export const dataDelay = (bars, nowSec) => {
  const n = bars && bars.t ? bars.t.length : 0, mt = marketTime(bars);
  return Math.min(DELAY_CAP, Math.max(0, nowSec - Math.max(isNum(mt) ? mt : 0, n ? rawT(bars)[n - 1] : 0)));
};
// 확인 간격을 모를 때 쓰는 여유(초): 분봉 4분, 일봉 이상 8분. 확인하는 쪽(data/paperloop.js 등)이 자기 간격에 맞춰 넘겨주면 그 값을 쓴다.
export const lateGap = (step) => (step < DAY ? 240 : 480);
// 그 일을 알 수 있게 된 때(known + 시세 지연)보다 여유(gap)를 넘겨서 적는가. 아니면 null.
//  'data': 계속 확인하고 있었는데 자료가 늦게 왔다(제공처가 봉을 늦게 채움)
//  'outage': 대시보드는 줄곧 열려 있었는데(watch: 끊김 없이 확인을 시도하기 시작한 때) 시세를 받지 못했다
//  'away': 그사이에 확인을 시도한 적이 없다(화면을 닫아 두었거나 컴퓨터가 잠들었다)
export function lateness(known, delay, gap, nowSec, prevCheck, watch = null) {
  const k = known + delay;
  if (nowSec - k <= gap) return null;
  if (isNum(prevCheck) && nowSec - prevCheck <= gap && prevCheck >= k) return 'data';
  return isNum(watch) && watch <= k ? 'outage' : 'away';
}
// 확인을 시도할 때마다 부른다. 끊김 없이 시도해 온 것이 언제부터인지 돌려준다(사이가 allow 초를 넘게 비면 지금부터 다시 센다).
// 잠에서 깬 뒤 첫 시도가 실패해도 "그동안 보고 있었다"가 되지 않는다.
export function watcher() { let last = null, since = null; return (nowSec, allow) => { if (last === null || nowSec - last > allow) since = nowSec; last = nowSec; return since; }; }

// 거래 한 번의 수익률. 체결가에는 슬리피지가 이미 들어 있다. held 면 아직 들고 있는 것의 평가 수익률(나갈 때의 비용은 빼지 않는다).
// 수수료와 세금을 매기는 방법을 여기에 다시 적지 않고 백테스트 엔진에 봉 셋을 넣어 묻는다. 엔진이 바뀌어도 장부와 다시 계산한 값이 어긋나지 않는다.
export function fillRet(dir, inPx, outPx, o = {}, held = false) {
  const p = [inPx, inPx, outPx], on = [true], off = [false, !held];
  const r = runBacktest({ t: [0, 1, 2], o: p, h: p, l: p, c: p }, dir > 0 ? { entry: on, exit: off } : { short: on, cover: off }, { feeBps: o.feeBps, taxBps: o.taxBps, slipBps: 0, allowShort: dir < 0 });
  return r.trades[0].ret;
}

// ---------------------------------------------------------------- 봉이 끝났는가(모의 운용과 조건 알림이 같이 쓴다)
const CLOSE_MARGIN = 1200;   // 장이 끝난 뒤 이만큼(20분) 지나야 그날 일봉을 끝난 것으로 본다(늦게 오는 시세의 마지막 값까지 기다림)
// 시세 제공처가 알려 주는 정규장 끝이 실제 마지막 체결보다 이른 시장. 한국: Yahoo 는 15:00 으로 알려 주지만 15:20~15:30 종가 단일가 매매가
// 있고(2026-12-08 삼성전자: 정규장 끝 15:00, 마지막 거래 시각 15:30), Yahoo 의 한국 시세는 20분쯤 늦다. 그래서 30분 + 늦는 몫 10분을 더 기다린다.
// 미국 밖의 다른 시장도 시세가 15~20분 늦고, 정규장 끝이라고 알려 준 뒤에 종가 단일가 매매가 있다(2026-12-09: 정규장 끝 16:30 세계시, 마지막 거래는
// SAP 16:38:59, 보다폰 16:45:50 이고 901~910초 늦게 왔다. 그때까지 일봉에는 종가 109.95 가 아니라 단일가 직전의 110.50 이 들어 있었다). 그래서 25분을 더 기다린다.
const END_FIX = { 'Asia/Seoul': 2400, 'America/New_York': 0 }, END_OTHER = 1500;
export function endFix(bars) { const z = bars ? tzOf(bars) : '', r = bars && session(bars); return z && r && !allDay(r) ? END_FIX[z] ?? END_OTHER : 0; }
const allDay = (r) => r.end - r.start >= 20 * 3600;   // 하루 종일 열리는 시장(가상자산·환율·선물)에는 종가 단일가 매매가 없다
const session = (bars) => { const r = bars.meta && bars.meta.currentTradingPeriod && bars.meta.currentTradingPeriod.regular; return r && isNum(r.start) && isNum(r.end) && r.end > r.start ? r : null; };
// t 가 속한 날(현지 날짜)의 정규장 [시작, 끝]. 머리 정보의 정규장은 이미 다음 장 것일 수 있어 시각만 빌려 쓴다. 하루 종일 열리는 시장·모르는 시장은 null
export function sessionOn(bars, t) {
  const r = session(bars); if (!r || allDay(r)) return null;
  const off = (x) => offOf(bars, x), mod = (x) => ((x % DAY) + DAY) % DAY, day0 = t - mod(t + off(t));
  return [day0 + mod(r.start + off(r.start)), day0 + mod(r.end + off(r.end))];
}
// 일봉 이상의 봉이 끝나는 때(다음 봉이 시작하는 때). 달의 길이는 28~31일이라 거래소의 현지 달력으로 센다.
// 시차는 그 봉의 때와 끝나는 때의 것을 따로 쓴다: 지금 시차로 세면 서머타임이 끝난 달의 첫날(현지 0시)이 앞 달로 읽혀, 달이 시작하자마자 끝난 봉이 된다.
function periodEnd(bars, t, interval) {
  const m = { '1mo': 1, '3mo': 3 }[interval], off = offOf(bars, t), d = new Date((t + off) * 1000);
  if (m) { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + m); } else d.setTime(d.getTime() + stepOf(interval) * 1000);
  const local = d.getTime() / 1000; return local - offOf(bars, local - off);
}

// 일봉의 마지막 줄이 끝난 봉인지. 시세 제공처가 알려 준 정규장 시간을 쓰고(위의 보정 포함), 없으면 "시작 + 하루"로 본다.
export function dailyClosed(bars, nowSec) {
  const n = bars.t.length; if (!n) return false;
  const T = rawT(bars), reg = session(bars);
  if (reg) return T[n - 1] < reg.start || nowSec >= reg.end + endFix(bars) + CLOSE_MARGIN;
  return periodEnd(bars, T[n - 1], '1d') <= nowSec;
}
// 봉 j 를 끝난 것으로 치게 되는 때(시세 지연은 따로 더한다). "뒤늦게 알렸는지"를 가리는 데만 쓴다.
//  분봉: 시작 + 봉 길이.  일봉: 다음 봉이 생긴 때와 '그날 장 길이 + 20분(미국 밖은 endFix 만큼 더)' 가운데 이른 쪽(장 시간을 모르면 시작 + 하루).
export function closedAt(bars, j, interval) {
  const T = rawT(bars), n = T.length, step = stepOf(interval);
  if (step < DAY) return T[j] + step;
  const reg = interval === '1d' ? session(bars) : null;
  const own = reg ? T[j] + Math.min(step, reg.end - reg.start + endFix(bars)) + CLOSE_MARGIN : periodEnd(bars, T[j], interval);
  return j + 1 < n ? Math.min(T[j + 1], own) : own;
}

// 분봉의 마지막 줄이 봉이 아니라 "지금 값만 담은 줄"인가.
//  - 서버가 그렇게 표시했거나(snapLast), 거래량이 0 이고 시가=고가=저가=종가인 줄. 장이 끝난 뒤에는 이 줄의 시각이 봉 경계에 딱 맞기도 한다
//    (2026-12-09 삼성전자 15:00:00, 도요타 15:30:00). 다음 날이면 사라지는 줄이라 봉으로 치면 없는 봉에 체결이 적힌다.
//    거래가 없던 진짜 봉도 이 모양일 수 있지만, 그때는 다음 봉이 생기는 대로 쓰이므로 조금 늦어질 뿐이다.
//  - 앞 줄과의 간격이 봉 간격의 배수가 아닌 줄. 값이 움직이고 거래량도 있으면 진짜 봉이다(홍콩 60분봉은 점심 때문에 11:30 다음이 13:00).
//  정규장이 끝난 뒤의 시각이라는 것만으로는 빼지 않는다: 홍콩은 16:05 에 종가 단일가 봉이 진짜로 있다.
export function quoteRow(bars, step) {
  const n = bars.t.length, i = n - 1; if (n < 2) return false;
  if (bars.snapLast === true) return true;
  const T = rawT(bars), flat = bars.o[i] === bars.h[i] && bars.h[i] === bars.l[i] && bars.l[i] === bars.c[i], none = !(bars.v && bars.v[i] > 0);
  return (T[i] - T[i - 1]) % step !== 0 ? flat || none : flat && none;
}
// 그 줄을 봉 하나로 세지 않게 다듬는다(차트와 AI 내보내기가 쓴다). 그대로 두면 이동평균·ATR 의 봉 수가 하나 어긋나고 없는 신호가 생긴다.
//  - 앞 봉이 아직 끝나지 않았거나 장이 끝난 뒤의 줄: 앞 봉의 종가(와 고가·저가)에 합친다   - 새 봉이 막 시작한 때의 줄: 시각을 봉의 시작에 맞춘다
// snapFolded: 'merge' | 'start'. 손대지 않았으면 받은 것을 그대로 돌려준다
export function foldSnap(b, interval = b && b.interval) {
  const n = b && b.t ? b.t.length : 0, step = n > 1 && b.snapLast === true ? stepOf(interval) : 0; if (!(step > 0 && step < DAY)) return b;
  const i = n - 1, T = rawT(b), gap = T[i] - T[i - 1], s = sessionOn(b, T[i]), over = !!s && T[i] >= s[1];
  if (gap >= step && !over) { const cut = gap % step, at = (a) => { const y = a.slice(); y[i] -= cut; return y; }; return { ...b, t: at(b.t), ...(Array.isArray(b.tRaw) ? { tRaw: at(b.tRaw) } : {}), snapLast: false, snapFolded: 'start' }; }
  const out = headBars(b, i), put = (k, x) => { out[k][i - 1] = x; };
  put('c', b.c[i]); put('h', Math.max(b.h[i - 1], b.c[i])); put('l', Math.min(b.l[i - 1], b.c[i])); if (Array.isArray(b.adj)) put('adj', b.adj[i]);
  return { ...out, snapLast: false, snapFolded: 'merge' };
}
// 뒤에 다른 봉이 없는 분봉 i 가 끝났는가. 늦게 오는 시세는 시각이 지난 뒤에도 그 봉을 계속 채워 보낸다
// (2026-12-09 SAP: 16:20 봉이 시각으로는 끝난 뒤인 16:37~16:40 에도 거래량이 10,169 → 19,813 으로 늘고 종가가 192.62 → 192.72 로 바뀌었다).
// 그래서 자료에 담긴 마지막 거래 시각이 봉의 끝에 닿았을 때만 끝난 것으로 본다. 거래가 뜸하거나 장이 끝나 더 올 거래가 없으면:
//  - 자료가 그날 정규장 끝까지 왔으면 봉의 끝 시각에   - 아니면 봉이 끝나고 30분(늦는 시세의 최대치)이 지난 뒤에
function barDone(bars, i, step, nowSec) {
  const t = rawT(bars)[i], end = t + step, mt = marketTime(bars);
  if (end > nowSec) return false;
  if (!isNum(mt) || mt >= end || nowSec >= end + DELAY_CAP) return true;
  const s = sessionOn(bars, t); return !!s && mt >= s[1];
}

// 계산에 쓸 마지막 봉. 분봉은 끝난 봉까지만 쓴다.
//  분봉은 아직 끝나지 않은 봉도 값을 달고 온다: 1분봉은 비어서 와 서버가 버리지만, 5분봉 이상은 그 안에서 이미 끝난 더 작은 봉들의 값으로
//  채워진 채 온다(실제로 본 것: 00:12 의 5분봉 자료에 00:10 봉이, 00:10 의 60분봉 자료에 00:00 봉이 값을 달고 있음).
// 돌려주는 값: { last: 쓸 마지막 봉의 번호(없으면 -1), done: 그 봉이 끝났는지 }
export function usableEnd(bars, interval, nowSec) {
  const n = bars.t.length, step = stepOf(interval), T = rawT(bars);
  if (step >= DAY) return { last: n - 1, done: n > 0 && (interval === '1d' ? dailyClosed(bars, nowSec) : periodEnd(bars, T[n - 1], interval) <= nowSec) };
  const end = quoteRow(bars, step) ? n - 2 : n - 1;
  let last = end; if (last >= 0 && !barDone(bars, last, step, nowSec)) last--;   // 뒤에 다른 봉이 있는 봉은 자료로는 끝났다
  while (last >= 0 && T[last] + step > nowSec) last--;
  return { last, done: last >= 0 };
}

// ---------------------------------------------------------------- 액면분할
// 분할이 있으면 시세 제공처가 지난 봉까지 모두 새 값으로 바꿔 보낸다(10:1 이면 10분의 1). 적어 둔 값과 수식 속 가격은 옛 값이므로
// 기록을 만든 뒤의 분할 비율을 곱해, 봉을 "기록을 만든 때의 값"으로 되돌려 놓고 계산한다.
//  rec: { createdAt, splits: [{ t, r, use }], ref: { t, c, p: [t, c] } }. ref 는 마지막으로 끝난 봉과 그 앞 봉의 종가(기록을 만든 때의 값)이고, 실제로
//  얼마나 바뀌었는지 재는 자다. 두 봉이 똑같은 비율로 바뀌었으면 봉 하나가 고쳐진 것이 아니라 값의 단위가 바뀐 것이라, 1.1:1 같은 작은 비율도 알아챈다.
//  돌려주는 값: { factor, splits } 또는 { hold: true, message }
export const SPLIT_HOLD_TEXT = '액면분할이 시세에 아직 다 반영되지 않았습니다. 지난 봉의 값이 고쳐져 올 때까지 판단을 멈춥니다';
export const SCALE_HOLD_TEXT = '지난 봉의 값이 통째로 바뀌었는데 액면분할 기록이 아직 오지 않았습니다. 까닭이 확인될 때까지 판단을 멈춥니다. 며칠이 지나도 그대로면 지우고 새로 만들어 주세요';
const apart = (a, b) => Math.abs(Math.log(a / b)), BIG = Math.log(1.3), SMALL = Math.log(1.015);
export const refOf = (T, bars, i) => ({ t: T[i], c: bars.c[i], p: i > 0 ? [T[i - 1], bars.c[i - 1]] : null });
export const splitFactor = (rec, upTo = Infinity) => (rec.splits || []).reduce((f, s) => (s.use && s.t <= upTo ? f * s.r : f), 1);
const listedSplits = (bars) => (bars.splits || []).map((s) => ({ t: toRaw(bars, s.t), r: s.num / s.den })).filter((s) => isNum(s.t) && s.r > 0 && s.r !== 1 && Number.isFinite(s.r)).sort((a, b) => a.t - b.t);
export function splitScale(rec, bars) {
  const T = rawT(bars), splits = (rec.splits || []).slice(), ratio = (t, c) => { const k = T.indexOf(t); return k >= 0 && bars.c[k] > 0 ? c / bars.c[k] : NaN; };
  const got = rec.ref ? ratio(rec.ref.t, rec.ref.c) : NaN, before = rec.ref && rec.ref.p ? ratio(...rec.ref.p) : NaN;
  let factor = splitFactor(rec);
  for (const s of listedSplits(bars)) {
    if (!(s.t > (rec.createdAt || 0)) || splits.some((x) => Math.abs(x.t - s.t) < DAY / 2)) continue;
    const i = T.findIndex((t) => t >= s.t), use = isNum(got) ? apart(got, factor * s.r) < apart(got, factor) : true, big = apart(s.r, 1) > BIG;
    // 분할 날에 비율만큼의 턱이 남아 있으면 지난 봉이 아직 고쳐지지 않은 것이다
    const jump = i > 0 ? bars.o[i] / bars.c[i - 1] : NaN;
    if (big && isNum(jump) && apart(jump * s.r, 1) < apart(jump, 1)) return { hold: true, message: SPLIT_HOLD_TEXT };
    // 작은 비율의 턱은 보통의 등락과 가릴 수 없다. 자로 쓰는 봉이 아직 옛 값이면 닷새까지 기다린다. 분할 전날이나 그날 만든 기록은 이미 고쳐진 값을
    // 보고 만들었을 수 있어 기다리지 않는다
    if (!big && !use && i >= 0 && apart(s.r, 1) > SMALL && s.t - (rec.createdAt || 0) > DAY && T[T.length - 1] - s.t < 5 * DAY) return { hold: true, message: SPLIT_HOLD_TEXT };
    if (use) { splits.push({ ...s, use: true }); factor *= s.r; } else if (big && i >= 0) splits.push({ ...s, use: false });   // 만들 때 이미 고쳐진 값이었다
  }
  if (isNum(got) && (apart(got, factor) > Math.log(1.25) || (isNum(before) && apart(got, before) < 0.004 && apart(got, factor) > SMALL))) return { hold: true, message: SCALE_HOLD_TEXT };
  return { factor, splits };
}
export function scaleBars(bars, f) {
  if (f === 1) return bars;
  const m = (a) => a.map((x) => x * f); return { ...bars, o: m(bars.o), h: m(bars.h), l: m(bars.l), c: m(bars.c), v: bars.v ? bars.v.map((x) => x / f) : bars.v };
}
export const ratioText = (r) => (r >= 1 ? `${+r.toFixed(3)}:1` : `1:${+(1 / r).toFixed(3)}`);

// ---------------------------------------------------------------- 망가진 기록 가려내기
// 저장된 글(JSON)을 읽어 쓸 수 있는 기록(ok)과 망가진 기록(bad: 원래 글 그대로)으로 나눈다. 글 전체를 읽을 수 없으면 통째로 bad 하나.
export function sortRecords(text, valid) {
  if (text == null || text === '') return { ok: [], bad: [] };
  let v; try { v = JSON.parse(text); } catch (e) { return { ok: [], bad: [text] }; }
  if (!Array.isArray(v)) return { ok: [], bad: v === null ? [] : [text] };
  const ok = [], bad = [];
  for (const x of v) { let good = false; try { good = !!valid(x); } catch (e) { good = false; } if (good) ok.push(x); else bad.push(JSON.stringify(x)); }
  return { ok, bad };
}
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), str = (x) => typeof x === 'string' && x !== '';
export const validHead = (r) => isObj(r) && str(r.id) && str(r.symbol) && str(r.interval);
export const validRun = (r) => validHead(r) && isObj(r.cfg) && isNum(r.startT) && Array.isArray(r.events) && r.events.every((e) => isObj(e) && str(e.key) && /^(in|out):/.test(e.key) && isNum(e.t) && isNum(e.price));

// ---------------------------------------------------------------- 모의 운용
// 시세 제공처가 주는 기간(초). 계산을 시작한 봉이 이 밖으로 밀려나면 이어서 계산할 수 없다.
export const WINDOW_SEC = { '1m': 7 * DAY, '5m': 60 * DAY, '15m': 60 * DAY, '30m': 60 * DAY, '60m': 730 * DAY, '1d': 5 * 365 * DAY };
// 계산을 시작하는 봉. 오래된 운용은 이어 계산할 자리(ck)를 뒤로 옮겨 간다(nextCheckpoint).
export const calcStart = (run) => (run.ck ? run.ck.t : run.startT);
// 들고 있는 채로 이때까지 가면 멈춘다(분봉만. 60분봉부터는 2년 넘게라 알릴 것이 없다)
export const lastsUntil = (run) => (WINDOW_SEC[run.interval] <= 60 * DAY ? calcStart(run) + WINDOW_SEC[run.interval] : null);

// 새 모의 운용 기록. 시작 봉(startT)이 끝나며 확정되는 신호부터 쓰고, 체결은 그다음 봉부터 생긴다.
// 일봉 이상: 지금 마지막 봉이 시작 봉. 분봉: 끝난 마지막 봉의 다음 봉이 시작 봉.
// 시세가 늦는 시장에서는 이미 열린 봉이 아직 자료에 없을 수 있다. 그런 봉은 나중에 자료가 오면 시작 봉 쪽으로 친다(strict, evaluate).
export function newRun({ symbol, name, interval, currency = '', gmtoffset = 0, cfg, label = '' }, bars, nowSec) {
  const n = bars.t.length, step = stepOf(interval), T = rawT(bars);
  if (n < 3) throw new Error('봉이 너무 적어 시작할 수 없습니다');
  if (!strategyOf(cfg)) throw new Error('전략을 찾지 못했습니다');
  const { last, done } = usableEnd(bars, interval, nowSec);
  if (last < 0) throw new Error('끝난 봉이 없어 시작할 수 없습니다');
  const k = done ? last : last - 1;
  return { id: String(Math.round(nowSec * 1000)), v: 2, createdAt: Math.round(nowSec), symbol, name, interval, currency, gmtoffset, tz: tzOf(bars), cfg, label, strict: true,
    startT: step < DAY ? T[last] + step : T[last], startPrice: bars.c[n - 1], ref: refOf(T, bars, k), splits: [], events: [], checkedAt: Math.round(nowSec), mismatch: null };
}

// 예전 판이 적은 기록(v 없음)을 지금 모양으로 옮긴다. 시간대를 알아야 하므로 시세를 받았을 때 한다. 옮겼으면 true.
//  - 분봉 시각을 세계시로 되돌린다(서머타임이 바뀐 뒤에 적힌 옛 봉만 달라진다). 일봉 이상은 처음부터 세계시로 적혀 있었다.
//  - 되돌리고 보니 같은 체결이 두 번 적혀 있으면(예전 판의 잘못) 먼저 적은 것만 장부에 두고 나머지는 dups 에 남긴다.
//  - 분할 뒤에 적힌 값은 시작할 때의 값으로 되돌린다.
export function migrateRun(run, bars) {
  const tz = tzOf(bars); if (run.v >= 2 || (!tz && stepOf(run.interval) < DAY)) return false;
  const raw = oldToRaw(run.interval, tz), splits = listedSplits(bars).filter((s) => s.t > (run.createdAt || 0)).map((s) => ({ ...s, use: true }));
  const at = (e) => (isNum(e.seenAt) ? e.seenAt : run.createdAt || 0), o = (run.cfg && run.cfg.opts) || {}, seen = new Set(), moved = new Map(), keep = [], dups = [];
  const order = run.events.map((e, i) => [e, i]).sort((a, b) => at(a[0]) - at(b[0]) || (a[0].key.startsWith('in:') ? 0 : 1) - (b[0].key.startsWith('in:') ? 0 : 1) || a[1] - b[1]).map((x) => x[0]);
  for (const e of order) if (e.key.startsWith('in:')) moved.set(e.key.slice(3), raw(e.t, at(e)));
  for (const e of order) {
    const isIn = e.key.startsWith('in:'), id = isIn ? raw(e.t, at(e)) : moved.has(e.key.slice(4)) ? moved.get(e.key.slice(4)) : raw(Number(e.key.slice(4)), at(e));
    const x = { ...e, key: `${isIn ? 'in' : 'out'}:${id}`, t: isIn ? id : raw(e.t, at(e)), price: e.price * splitFactor({ splits }, at(e)) };
    if (!isIn) x.entryT = id;
    if (seen.has(x.key)) { dups.push(e); continue; }
    seen.add(x.key); keep.push(x);
  }
  const ins = new Map(keep.filter((e) => e.key.startsWith('in:')).map((e) => [e.t, e]));
  if (splits.length) for (const e of keep) if (e.rekeyed && ins.has(e.entryT)) { const b = ins.get(e.entryT); e.ret = fillRet(b.kind === 'short' ? -1 : 1, b.price, e.price, o); }
  run.startT = raw(run.startT, run.createdAt || 0); run.events = keep.sort(byTime); if (dups.length) run.dups = dups;
  // 분할이 정말 시세에 반영됐는지는 처음 확인할 때 splitScale 이 다시 본다
  run.splits = run.events.length ? splits.filter((s) => run.events.some((e) => at(e) >= s.t)) : []; run.tz = tz; run.v = 2;
  return true;
}

// 이어 계산할 자리(ck)를 뒤로 옮긴다. 분봉은 제공처가 주는 기간이 짧아서(1분봉 7일) 언제까지나 시작 봉부터 다시 돌릴 수 없다.
// 그 봉과 바로 앞 봉에 들고 있는 것이 없으면, 그 봉부터 새로 돌려도 이어서 돌린 것과 체결이 똑같다(엔진의 상태가 현금뿐이므로).
// 그래서 그때까지의 자산·사서 보유·지나간 봉 수를 적어 두고 거기서부터 계산한다. 들고 있는 동안에는 옮기지 못한다.
//  시작 쪽 여유가 받은 기간의 40% 아래로 줄었을 때만 옮긴다(자주 옮기면 저장만 잦아진다). 옮길 자리가 없으면 null.
const CURVE_MAX = 240;
function nextCheckpoint(run, T, r, from, startIdx, endIdx, custom, curve, barsAt, eqAt, benchAt) {
  const n = T.length; if (T[startIdx] - T[0] >= 0.4 * (T[n - 1] - T[0])) return null;
  for (let c = endIdx - 1; c > from; c--) {
    if (!custom && (r.position[c - from] !== 0 || r.position[c - from - 1] !== 0)) continue;
    let pts = curve.filter((p) => p[0] <= T[c]); while (pts.length > CURVE_MAX) pts = pts.filter((p, i) => i % 2 === 0 || i === pts.length - 1);
    if (!(eqAt(c) > 0)) continue;   // 공매도로 자금이 모두 없어진 뒤: 여기서부터 새로 돌리면 없는 돈으로 다시 거래한다
    const num = (x) => +x.toPrecision(12), short = (x) => +x.toPrecision(6);
    return { t: T[c], eq: num(eqAt(c)), bench: num(benchAt(c)), bars: barsAt(c), curve: pts.map((p) => [p[0], short(p[1]), short(p[2])]) };
  }
  return null;
}

// 마지막 봉(last)의 신호로 본 앞일: { pending: 다음 봉에 낼 주문, live: 지금 값으로 본 조건 [{ label, on }] }. 당일 안에 들어갔다 나오는 전략에는 없다
function outlook(strat, b, params, o, pos, last, done) {
  const out = { pending: null, live: null }; if (strat.custom) return out;
  let sg = null; try { sg = strat.signals(b, params); } catch (e) { return out; }
  const at = (a) => !!(a && a[last]);
  // 마지막 봉이 아직 끝나지 않음 → 지금 값으로 본 조건(봉이 끝나야 확정)
  if (!done) { out.live = sideConditions(sg, pos, o.allowShort).map((x) => ({ label: x.label, on: !!x.on[last] })); return out; }
  // 마지막 봉이 끝났다 → 그 봉의 신호는 다음 확인 때(다음 봉이 생기면) 체결로 적힌다
  if (pos === 0 && at(sg.entry)) out.pending = 'buy';
  else if (pos === 0 && o.allowShort && at(sg.short)) out.pending = 'short';
  else if (pos > 0 && (at(sg.exit) || (o.allowShort && at(sg.short)))) out.pending = 'sell';
  else if (pos < 0 && (at(sg.cover) || at(sg.entry))) out.pending = 'cover';
  return out;
}

// 지금까지의 봉으로 다시 계산한다. run 은 고치지 않는다. 시각은 모두 세계시(tRaw)로 준다(curve.t 만 그림용: t + gmtoffset = 현지 시각).
// 돌려주는 값(waiting 의 done 은 시작 봉이 끝났는가): { status: 'ok' | 'waiting' | 'truncated' | 'error', message, result, events, pos, open, pending, live, equity, bench, ... }
//  events 의 값은 "시작할 때의 값"이고, open·lastPrice·nowPrice 는 지금 시세의 값이다(분할이 없으면 같다).
// 이 설정으로 실제 쓰는 체결 방식. 종가 체결로 고정된 전략(시간 창)은 화면의 설정과 상관없이 'close' 다
export function optsOf(cfg, strat = null) {
  let s = strat; if (!s) { try { s = strategyOf(cfg); } catch (e) { s = null; } }
  return { ...(cfg.opts || {}), ...(s && s.forceOpts ? s.forceOpts({ ...s.defaults, ...(cfg.params || {}) }) : {}) };
}

export function evaluate(run, bars, nowSec) {
  let strat;
  try { strat = strategyOf(run.cfg); } catch (e) { strat = null; }
  if (!strat) return { status: 'error', message: '전략을 찾지 못했습니다' };
  const T = rawT(bars), n = T.length, params = { ...strat.defaults, ...(run.cfg.params || {}) }, o = optsOf(run.cfg, strat), base = run.ck || null, t0 = calcStart(run);
  if (!n) return { status: 'error', message: '받은 봉이 없습니다' };
  const now = { lastT: T[n - 1], lastPrice: bars.c[n - 1], gmtoffset: bars.gmtoffset || 0 };
  if (T[0] > t0) {
    // 시간이 덜 됐는데 시작 봉이 없으면 시세가 잠깐 짧게 온 것이다. 멈춘 것으로 치지 않고 다음 확인을 기다린다
    const final = nowSec - t0 > 0.85 * (WINDOW_SEC[run.interval] || Infinity);
    return { status: 'truncated', final, ...now, message: final ? '이어서 계산할 봉이 받아 올 수 있는 기간 밖으로 밀려나 더는 계산할 수 없습니다' : '이번에 온 시세가 짧아 시작한 봉이 들어 있지 않습니다. 다음 확인 때 다시 계산합니다' };
  }
  if (gapHold(bars, run.interval, nowSec)) return { status: 'waiting', hold: true, startIdx: -1, done: false, message: GAP_HOLD_TEXT, ...now };
  const sc = splitScale(run, bars);
  if (sc.hold) return { status: 'waiting', hold: true, startIdx: -1, done: false, message: sc.message, ...now };
  const f = sc.factor, b = scaleBars(bars, f), { last, done } = usableEnd(bars, run.interval, nowSec), custom = !!strat.custom;
  let startIdx = T.findIndex((t) => t >= t0);
  // 시작 단추를 누르기 전에 이미 열려 있던 봉은(시세가 늦어 그때는 안 보였더라도) 시작 봉 쪽이다. 그러지 않으면 지나간 시가에 산 것으로 적힌다
  if (run.strict && !base && startIdx >= 0) while (startIdx + 1 <= last && T[startIdx + 1] <= run.createdAt) startIdx++;
  // 당일 안에 들어갔다 나오는 전략(변동성 돌파)은 시작한 다음 봉부터, 끝난 봉만 쓴다
  const from = custom ? startIdx + 1 : startIdx, endIdx = custom && !done ? last - 1 : last;
  const waiting = { status: 'waiting', startIdx, startT: startIdx >= 0 ? T[startIdx] : t0, done: done && startIdx >= 0 && startIdx <= last, message: '시작한 뒤로 새 봉이 아직 없습니다', ...now };
  // 시작 봉이 이미 끝나 있으면(장이 끝난 뒤에 시작함) 그 봉의 신호로 다음 봉에 낼 주문이 벌써 정해져 있다
  if (startIdx >= 0 && startIdx === last) Object.assign(waiting, outlook(strat, b, params, o, 0, last, done));
  if (startIdx < 0 || endIdx - from < (custom ? 0 : 1)) return waiting;   // 당일 청산 전략은 첫 봉 하나로 끝난 거래가 나온다
  let r;
  try { r = runStrategy(b, strat, params, { ...o, startIdx: from, endIdx, minBars: 1 }); } catch (e) { return { status: 'error', message: `계산하지 못했습니다: ${e.message || e}` }; }
  if (!r) return waiting;
  const events = [], intra = stepOf(run.interval) < DAY;
  // known: 이 계산이 그 체결을 처음 내놓을 수 있는 때(시세 지연은 따로 더한다). "뒤늦게 적었는지"를 가리는 데만 쓴다.
  //   시가 체결 … 그 봉의 시가를 쓸 수 있게 될 때(일봉은 봉이 생길 때, 분봉은 끝난 봉만 쓰므로 봉이 끝날 때)
  //   봉 안의 체결(손절가·익절가)과 그 봉 종가 체결(보유 기간 만료, 당일 청산) … 늦어도 그 봉이 끝난 것으로 칠 때
  //   신호 봉 종가 체결 … 다음 봉을 쓸 수 있게 될 때(엔진이 다음 봉이 있어야 신호를 처리한다)
  const doneAt = (k) => closedAt(bars, k, run.interval), openAt = (k) => (intra ? doneAt(k) : T[k]);
  const nextAt = (k) => (k + 1 < n ? openAt(k + 1) : doneAt(k));
  const openFill = !custom && o.execution !== 'close';
  for (const tr of r.trades) {
    events.push({ key: `in:${T[tr.entryIdx]}`, kind: tr.dir > 0 ? 'buy' : 'short', t: T[tr.entryIdx], price: tr.entryPrice,
      known: openFill ? openAt(tr.entryIdx) : custom ? doneAt(tr.entryIdx) : nextAt(tr.entryIdx) });
    // 아직 끝나지 않은 봉의 종가로 나가는 청산(보유 기간 만료)은 봉이 끝난 뒤에 적는다
    if (!tr.open && (custom || done || tr.exitIdx < last || tr.reason !== HOLD_EXPIRED)) {
      const sig = tr.reason === '신호', gapFill = /\(갭\)/.test(tr.reason || '');
      events.push({ key: `out:${T[tr.entryIdx]}`, kind: tr.dir > 0 ? 'sell' : 'cover', t: T[tr.exitIdx], price: tr.exitPrice, reason: tr.reason, ret: tr.ret, entryT: T[tr.entryIdx],
        known: gapFill || (sig && openFill) ? openAt(tr.exitIdx) : sig && !custom ? nextAt(tr.exitIdx) : doneAt(tr.exitIdx) });
    }
  }
  const lastTr = r.trades[r.trades.length - 1] || null, held = lastTr && (lastTr.open || !events.some((e) => e.key === `out:${T[lastTr.entryIdx]}`)) ? lastTr : null;
  const pos = held ? held.dir : 0;
  const { pending: order, live } = outlook(strat, b, params, o, pos, last, done), pending = r.stats.ruined ? null : order, k = done ? last : last - 1;
  // 이어 계산한 것이면 앞부분의 값을 곱해 시작부터의 곡선으로 만든다
  const eqAt = (i) => (base ? base.eq : 1) * r.equity[i - from], benchAt = (i) => (base ? (base.bench * b.c[i]) / b.c[startIdx] : r.bench[i - from]), barsAt = (i) => (base ? base.bars : 0) + i - startIdx;   // 시작한 뒤로 지나간 봉. 당일 청산 전략은 시작한 다음 봉(from)도 이미 지나간 하나다
  const raw = base ? base.curve.slice() : []; for (let i = base ? Math.max(from, startIdx + 1) : from; i <= endIdx; i++) raw.push([T[i], eqAt(i), benchAt(i)]);
  const tz = tzOf(bars), shift = bars.gmtoffset || 0, local = new Map(); for (let i = startIdx; i <= endIdx; i++) local.set(T[i], bars.t[i]);
  return { status: 'ok', startIdx: from, startT: T[startIdx], done, result: r, events, pos, pending, live, delaySec: dataDelay(bars, nowSec), factor: f, splits: sc.splits, gmtoffset: shift,
    fromT: base ? t0 : null, ref: k >= 0 ? refOf(T, b, k) : null, ck: nextCheckpoint(run, T, r, from, startIdx, endIdx, custom, raw, barsAt, eqAt, benchAt),
    curve: { t: raw.map((p) => (local.has(p[0]) ? local.get(p[0]) : p[0] + (tz ? offsetAt(tz, p[0]) - shift : 0))), equity: raw.map((p) => p[1]), bench: raw.map((p) => p[2]) },
    open: held ? { entryT: T[held.entryIdx], entryPrice: held.entryPrice / f, ret: held.ret, dir: held.dir } : null,
    equity: eqAt(endIdx), bench: benchAt(endIdx), lastT: T[endIdx], lastDone: done || endIdx < last, lastPrice: bars.c[endIdx], nowPrice: bars.c[n - 1], barsSince: barsAt(endIdx) };
}

// 일어난 순서. 같은 봉에서는 앞서 들고 있던 것의 청산 → 진입 → 그 봉에서 바로 나간 청산(산 날 손절에 닿음) 순이다
const rankOf = (e) => (e.key.startsWith('in:') ? 1 : e.key === `out:${e.t}` ? 2 : 0);
export function byTime(a, b) { return a.t - b.t || rankOf(a) - rankOf(b); }

// 적어 둔 기록에서 아직 들고 있는 진입(짝이 되는 청산이 없는 마지막 진입). 없으면 null.
export function openEntry(events) {
  const closed = new Set(events.filter((e) => e.key.startsWith('out:')).map((e) => e.key.slice(4)));
  const left = events.filter((e) => e.key.startsWith('in:') && !closed.has(e.key.slice(3)));
  return left.length ? left[left.length - 1] : null;
}

// 새로 생긴 체결만 덧붙인다. 적어 둔 것은 고치지 않는다. 덧붙인 것을 돌려준다.
//  - 적어 둔 기록이 기준이다. 들고 있는 동안 다시 계산한 결과가 "다른 봉에서 들어갔다"고 해도 진입을 또 적지 않는다(skipped 로 센다).
//    그 뒤에 나온 청산은 적어 둔 진입을 닫는 것으로 적고(rekeyed), 수익률은 적어 둔 진입가로 다시 셈한다.
//  - opt.gap: "뒤늦게"로 보지 않는 여유(초). 확인하는 쪽이 자기 확인 간격에 맞춰 넘긴다. opt.watch: 끊김 없이 확인해 온 때(watcher)
export function mergeEvents(run, ev, nowSec, opt = {}) {
  const have = new Set(run.events.map((e) => e.key)), fresh = [], step = stepOf(run.interval), o = (run.cfg && run.cfg.opts) || {};
  const delay = isNum(ev.delaySec) ? ev.delaySec : DELAY_CAP, gap = isNum(opt.gap) ? opt.gap : lateGap(step), prev = run.checkedAt, seenAt = Math.round(nowSec);
  let open = openEntry(run.events), lastT = run.events.reduce((m, e) => Math.max(m, e.t), -Infinity);
  const skipT = [], badT = [];   // 적지 않은 체결과 어긋난 체결의 시각
  const add = (e, extra = {}) => {
    const why = lateness(isNum(e.known) ? e.known : e.t + step, delay, gap, nowSec, prev, opt.watch);
    const rec = { ...e, ...extra, seenAt, late: !!why }; if (why) rec.lateWhy = why;
    run.events.push(rec); fresh.push(rec); have.add(rec.key); lastT = Math.max(lastT, rec.t);
    return rec;
  };
  for (const e of ev.events || []) {
    if (have.has(e.key)) continue;
    if (e.key.startsWith('in:')) {
      if (open || e.t < lastT) { skipT.push(e.t); continue; }
      open = add(e);
    } else {
      const long = !!open && open.kind !== 'short';
      if (!open || e.t < open.t || (e.kind === 'sell') !== long) { skipT.push(e.t); continue; }
      if (e.key === `out:${open.t}`) add(e);
      else add(e, { key: `out:${open.t}`, entryT: open.t, ret: fillRet(long ? 1 : -1, open.price, e.price, o), rekeyed: true });
      open = null;
    }
  }
  run.events.sort(byTime);
  // 적어 둔 체결이 다시 계산한 결과에 없거나, 봉이나 값이 다르면 표시만 한다. 시세가 뒤에 고쳐졌을 때만이 아니라, 하루 안에 익절가와 손절가에
  // 모두 닿은 일봉에서도 생긴다: 아침에 익절로 적은 뒤 오후에 손절가까지 내려가면 엔진은 그날 손절이 먼저였다고 다시 본다.
  // 진입 봉이 다른 청산(rekeyed)은 견줄 짝이 없어 빼고, 사유의 글만 다른 것은 세지 않는다.
  // 이어 계산한 자리(fromT) 앞의 체결은 다시 계산하지 않으므로, 자리를 옮길 때 세어 둔 것(ck.bad)을 더한다
  const now = new Map((ev.events || []).map((e) => [e.key, e])), old = (run.ck && run.ck.bad) || { count: 0, skipped: 0 };
  for (const e of run.events) if (!e.rekeyed && !(isNum(ev.fromT) && e.t <= ev.fromT)) { const x = now.get(e.key); if (!x || x.t !== e.t || x.kind !== e.kind || Math.abs(x.price / e.price - 1) > 5e-4) badT.push(e.t); }
  const sum = (upTo) => ({ count: old.count + badT.filter((t) => t <= upTo).length, skipped: old.skipped + skipT.filter((t) => t <= upTo).length }), all = sum(Infinity);
  run.mismatch = all.count || all.skipped ? { ...all, at: Math.round(nowSec) } : null;
  if (ev.splits) run.splits = ev.splits;
  if (ev.ref) run.ref = ev.ref;
  // 장부로도 그때 들고 있는 것이 없어야 자리를 옮긴다(들고 있다고 적혀 있으면 그 청산을 계산해야 한다)
  if (ev.ck && ev.ck.t > calcStart(run) && !openEntry(run.events.filter((e) => e.t <= ev.ck.t))) run.ck = { ...ev.ck, bad: sum(ev.ck.t) };
  run.checkedAt = Math.round(nowSec);
  return fresh;
}

// 저장할 때 자리를 줄인다. known 은 적는 순간에만 쓰고 다시 읽지 않는다(기록 크기의 11%쯤)
export function slimRun(run) { for (const e of run.events) delete e.known; return run; }

// 적어 둔 체결만으로 셈한 지금까지의 자산(시작 = 1). price 는 지금 시세의 값. 다시 계산한 결과와 장부가 다를 때 화면의 수익률로 쓴다.
// 장부와 계산이 같으면 evaluate 의 equity 와 같은 값이다. 셈할 수 없으면 NaN.
export function ledgerEquity(run, price) {
  const o = (run.cfg && run.cfg.opts) || {}, part = isNum(o.fraction) ? o.fraction : 1, open = openEntry(run.events);
  let eq = 1; for (const e of run.events) if (e.key.startsWith('out:')) eq *= isNum(e.ret) ? 1 + part * e.ret : NaN;
  return open ? eq * (1 + part * fillRet(open.kind === 'short' ? -1 : 1, open.price, price * splitFactor(run), o, true)) : eq;
}

// 적어 둔 체결로 본 요약(끝난 거래만)
export function summarizeRun(run) {
  const outs = run.events.filter((e) => e.key.startsWith('out:')), ins = run.events.filter((e) => e.key.startsWith('in:'));
  let eq = 1, wins = 0;
  for (const e of outs) { if (isNum(e.ret)) { eq *= 1 + e.ret; if (e.ret > 0) wins++; } }
  return { entries: ins.length, closed: outs.length, wins, winRate: outs.length ? wins / outs.length : NaN, realized: eq - 1, holding: ins.length > outs.length };
}

// 체결 기록을 거래 단위(진입-청산 짝)로 묶는다. 아직 들고 있는 것은 exit 가 null.
export function tradePairs(run) {
  const outBy = new Map(run.events.filter((e) => e.key.startsWith('out:')).map((e) => [e.entryT, e]));
  return run.events.filter((e) => e.key.startsWith('in:')).map((e) => ({ entry: e, exit: outBy.get(e.t) || null }));
}
// 체결 하나의 값. 장부에는 시작할 때의 값으로 적혀 있다. then: 그 체결이 일어난 때의 시세로 본 값, now: 그 뒤의 분할까지 반영해 지금 시세와 견줄 수 있는 값
export function eventPrices(run, e) { return { then: e.price / splitFactor(run, e.t), now: e.price / splitFactor(run) }; }
