// 2026-12-11 에 넘겨받은 고침의 검사: 문장 도우미 59개(뜻한 식을 손으로 적고 봉마다 같은 날인지 견줌), '지금 값' 알림, 분봉의 끝줄, 일봉과 견준 글.
import { parseSentence } from '../web/js/lib/sentence.js';
import { evalFormula } from '../web/js/lib/strategies.js';
import { newAlert, checkAlert, applyCheck, firedAt } from '../web/js/lib/alerts.js';
import { foldSnap } from '../web/js/lib/paper.js';
import { openPriceNote, openVolumeNote, tailNote, volumeOffDays } from '../web/js/data/api.js';
import { volumeNotes } from '../web/js/lib/volumenotes.js';
import { agentSnapshot } from '../web/js/lib/aiexport.js';

let pass = 0, fail = 0; const fails = [];
const check = (name, ok, got) => { if (ok) pass++; else { fail++; fails.push(`${name}${got === undefined ? '' : ` → ${typeof got === 'string' ? got : JSON.stringify(got)}`}`); } };
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), got);

// ---------------------------------------------------------------- 문장: 식의 글자가 아니라 참인 날이 같은지 본다
// 값을 지어낸 일봉 셋(씨앗을 정한 걸음). 이평선·볼린저·신고가·갭·거래량 급증이 모두 나온다
function fake(seed, n = 1500) {
  let s = seed; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647), b = { t: [], o: [], h: [], l: [], c: [], v: [], gmtoffset: 0, interval: '1d' }; let p = 50000, drift = 0;
  for (let i = 0; i < n; i++) {
    if (i % 60 === 0) drift = (R() - 0.48) * 0.012;
    const o = p * (1 + (R() - 0.5) * (R() < 0.08 ? 0.09 : 0.012)), c = o * (1 + drift + (R() - 0.5) * 0.05), h = Math.max(o, c) * (1 + R() * 0.012), l = Math.min(o, c) * (1 - R() * 0.012);
    b.t.push(1609459200 + (i + 2 * Math.floor((i + 4) / 5)) * 86400); b.o.push(o); b.h.push(h); b.l.push(l); b.c.push(c); b.v.push(Math.round(1e6 * (0.5 + R()) * (R() < 0.08 ? 3.5 : 1))); p = c;
  }
  return b;
}
const B = [11, 222, 3333].map((x) => fake(x));
const V20='sma(volume,20)', X='cross(close, sma(close,20))', XD='crossdown(close, sma(close,20))', XU='cross(macd(), macdsignal())', XS='crossdown(macd(), macdsignal())', E=(t)=>'RSI가 30 아래면 매수, '+t;
const T={
'이번 고침에서 생긴 것':[
['MACD 골든크로스에 매수, 시그널선이 깨지면 매도','exit',XS],['MACD가 시그널 위면 매수, 시그널이 무너지면 매도','exit',XS],['MACD 골든크로스에 매수, 시그널선이 붕괴되면 매도','exit',XS],
['3일 전부터 양봉이면 매수','entry','close>open and ref(close,1)>ref(open,1) and ref(close,2)>ref(open,2) and ref(close,3)>ref(open,3)'],['3일 전부터 20일선 위면 매수','entry','close>sma(close,20) and ref(close,1)>ref(sma(close,20),1) and ref(close,2)>ref(sma(close,20),2) and ref(close,3)>ref(sma(close,20),3)'],
['이틀 전부터 RSI가 30 아래면 매수','entry','rsi(14)<30 and ref(rsi(14),1)<30 and ref(rsi(14),2)<30'],['3일 전부터 거래량이 늘면 매수','entry','volume>ref(volume,1) and ref(volume,1)>ref(volume,2) and ref(volume,2)>ref(volume,3) and ref(volume,3)>ref(volume,4)'],
['5일선 또는 10일선이 20일선을 돌파하면 매수','exit','sma(close,5) < sma(close,20) and sma(close,10) < sma(close,20)'],['20일 고점이나 60일 고점 대비 10% 이상 하락하면 매수','entry','close <= 0.9*highest(high,20) or close <= 0.9*highest(high,60)'],
['20일 신고가에 주가가 5만원 이상이면 매수','entry','close > ref(highest(high,20),1) and close >= 50000']],
'넘긴 목록에서 남은 것과 같은 꼴':[
['거래량을 동반한 20일선 돌파에 매수','entry',`volume > ${V20} and ${X}`],['20일선을 거래량 2배 이상으로 돌파하면 매수','entry',`volume >= 2*${V20} and ${X}`],[E('거래량을 동반한 20일선 이탈에 매도'),'exit',`volume > ${V20} and ${XD}`],
['거래량이 급증한 날 상승하면 매수','entry',`volume > 2*${V20} and close > ref(close,1)`],['거래량이 평균보다 많은 날 상승하면 매수','entry',`volume > ${V20} and close > ref(close,1)`],['거래량이 줄어든 날 하락하면 매수','entry','volume < ref(volume,1) and close < ref(close,1)'],
['어제 올랐고 거래량이 늘었으면 매수','entry','ref(close,1) > ref(close,2) and ref(volume,1) > ref(volume,2)'],['20일선 위에 있으면서 하락하면 매수','entry','close > sma(close,20) and close < ref(close,1)'],['20일선 위일 때 하락하면 매수','entry','close > sma(close,20) and close < ref(close,1)'],
['볼린저 하단이나 60일선에 닿으면 매수','entry','low <= bblower(20,2) or (low <= sma(close,60) and high >= sma(close,60))'],['볼린저 상단이나 신고가면 매도','exit','close > bbupper(20,2) or close > ref(highest(high,252),1)'],['신고가나 신저가면 매수','entry','close > ref(highest(high,252),1) or close < ref(lowest(low,252),1)'],
['전일보다 고가가 높고 저가도 높으면 매수','entry','high > ref(high,1) and low > ref(low,1)'],['전일 종가보다 2% 이상 높게 갭상승하면 매수','entry','open >= 1.02*ref(close,1)'],['거래량이 평균 이상이고 전일보다 많으면 매수','entry',`volume >= ${V20} and volume > ref(volume,1)`]],
'지금 맞는 것(고치면서 틀려지면 안 됨)':[
['MACD 골든크로스에 매수, 시그널을 이탈하면 매도','exit',XS],['MACD 골든크로스에 매수, 시그널선 깨지면 매도','exit',XS],['시그널이 MACD 위면 매도','exit','macdsignal() > macd()'],[E('20일선이 깨지면 매도'),'exit',XD],[E('120선 이탈하면 매도'),'exit','crossdown(close, sma(close,120))'],
['스토캐스틱 D선과 K선이 골든크로스하면 매수','entry','cross(stochk(), stochd())'],['3일 전부터 하락하면 매수','entry','close<ref(close,1) and ref(close,1)<ref(close,2) and ref(close,2)<ref(close,3) and ref(close,3)<ref(close,4)'],['어제부터 하락하면 매수','entry','close < ref(close,1) and ref(close,1) < ref(close,2)'],
['그저께부터 5% 오르면 매수','entry','pct(close,2) > 5'],['거래량이 늘고 20일선을 돌파하면 매수','entry',`volume > ref(volume,1) and ${X}`],['거래량이 늘고 전일보다 오르면 매수','entry','volume > ref(volume,1) and close > ref(close,1)'],['거래량 터진 날 20일선 돌파하면 매수','entry',`volume > 2*${V20} and ${X}`],['거래량이 급증하고 상승하면 매수','entry',`volume > 2*${V20} and close > ref(close,1)`],
['거래량 2배 이상으로 20일선을 돌파하면 매수','entry',`volume >= 2*${V20} and ${X}`],['20일선 위에 있고 하락하면 매수','entry','close > sma(close,20) and close < ref(close,1)'],['20일선 위에 있고 상승하면 매수','entry','close > sma(close,20) and close > ref(close,1)'],['어제 하락했고 거래량이 줄었으면 매수','entry','ref(close,1) < ref(close,2) and ref(volume,1) < ref(volume,2)'],['어제 상승했고 거래량이 늘었으면 매수','entry','ref(close,1) > ref(close,2) and ref(volume,1) > ref(volume,2)'],
['어제 하락했고 오늘 상승하면 매수','entry','ref(close,1) < ref(close,2) and close > ref(close,1)'],['어제보다 저가가 높으면 매수','entry','low > ref(low,1)'],['전일보다 고가가 높고 저가도 전일보다 높으면 매수','entry','high > ref(high,1) and low > ref(low,1)'],['전일 대비 2% 이상 갭상승하면 매수','entry','open >= 1.02*ref(close,1)'],['전일 대비 2% 이상 갭하락하면 매수','entry','open <= 0.98*ref(close,1)'],
['20일 신저가나 3일 연속 하락하면 매수','entry','close < ref(lowest(low,20),1) or (close<ref(close,1) and ref(close,1)<ref(close,2) and ref(close,2)<ref(close,3))'],['5일선 또는 10일선이 20일선 위면 매수','entry','sma(close,5) > sma(close,20) or sma(close,10) > sma(close,20)'],['5일선 또는 10일선이 20일선을 돌파하면 매수','entry','cross(sma(close,5), sma(close,20)) or cross(sma(close,10), sma(close,20))'],['골든크로스 상태면 매수','entry','sma(close,20) > sma(close,60)'],['골든크로스에 매수','entry','cross(sma(close,20), sma(close,60))'],
['최근 14일간 RSI가 30 아래면 매수','entry','rsi(14) < 30'],['RSI가 30을 돌파하면 매수','entry','cross(rsi(14), 30)'],['RSI 30 이하면 매수','entry','rsi(14) <= 30'],['월요일부터 수요일까지 매수','entry','dayofweek()==1 or dayofweek()==2 or dayofweek()==3'],['MACD가 시그널 위면 매수','entry','macd() > macdsignal()'],['MACD 골든크로스에 매수','entry',XU]],
};
const days = (f, b) => evalFormula(f, b).map((x) => (x ? 1 : 0)).join('');
function same(s, side, want) {
  const r = parseSentence(s, { interval: '1d' }) || {}; let hit = 0, off = 0;
  for (const b of B) { const w = days(want, b), g = days(r[side] || '0', b); for (let i = 0; i < w.length; i++) { hit += w[i] === '1'; off += w[i] !== g[i]; } }
  check(`문장: ${s}`, hit > 0 && !off && !(r.unknown || []).length, `${r[side]} (뜻한 날 ${hit}, 어긋난 날 ${off}) ${(r.unknown || []).join(', ')}`);
}
let count = 0; for (const L of Object.values(T)) for (const x of L) { same(...x); count++; } eq('검사표의 문장 수', count, 59);
for (const x of [
  ['거래량을 동반하지 않은 20일선 돌파면 매수', 'entry', `volume <= ${V20} and ${X}`], ['거래량을 동반한 골든크로스에 매수', 'entry', `volume > ${V20} and cross(sma(close,20), sma(close,60))`],
  ['3일 전부터 어제까지 하락하면 매수', 'entry', 'ref(close,1)<ref(close,2) and ref(close,2)<ref(close,3) and ref(close,3)<ref(close,4)'], ['그저께부터 어제까지 20일선 위면 매수', 'entry', 'ref(close,1)>ref(sma(close,20),1) and ref(close,2)>ref(sma(close,20),2)'],
  ['RSI가 30 아래인 날 상승하면 매수', 'entry', 'rsi(14)<30 and close>ref(close,1)'], ['5일선이 20일선 위일 때 하락하면 매수', 'entry', 'sma(close,5)>sma(close,20) and close<ref(close,1)'],
  [E('20일선이 뚫리면 매도'), 'exit', XD], ['20일선이 뚫리면 매수', 'entry', X],
  ['거래량이 급증하며 오르면 매수', 'entry', `volume > 2*${V20} and close > ref(close,1)`], ['거래량이 2배 상승하면 매수', 'entry', `volume > 2*${V20}`],
]) same(...x);
// 식에 넣지 못한 말은 못 알아들은 부분에 보인다
for (const [s, w] of [['거래량이 급증 상승하면 매수', '상승'], ['거래량이 실린 상승이면 매수', '상승']]) { const r = parseSentence(s, { interval: '1d' }) || { unknown: [] }; check(`못 알아들은 말을 알림: ${s}`, r.unknown.join(' ').includes(w), r.unknown); }
check('기간을 두 번 말하면 엉뚱한 식을 만들지 않음', ((r) => !r || !r.entry || r.entry === '0')(parseSentence('3일 전부터 3일 연속 하락하면 매수', { interval: '1d' })));
for (const iv of ['1wk', '5m']) { const r = parseSentence('어제부터 하락하면 매수', { interval: iv }); check(`주의 글이 적지 않은 말을 따옴표로 보여 주지 않음(${iv})`, !r.notes.some((x) => /"2일/.test(x)), r.notes); }
{ const r = parseSentence('5일선 또는 10일선이 20일선을 돌파하면 매수', { interval: '1d' }), n = B.map((b) => evalFormula(r.exit, b).filter(Boolean).length); check('두 선 가운데 하나로 사는 규칙의 매도식이 드물지 않음', n.every((x) => x > 50), n); }

// ---------------------------------------------------------------- '지금 값' 알림: 해외 분봉의 끝줄
const D = Date.UTC(2026, 11, 9) / 1000, at = (h, m, s = 0) => D + h * 3600 + m * 60 + s, REG = { start: at(14, 30), end: at(21, 0) };
// k 번째 5분봉까지 있고, 마지막에 값만 담은 줄이 붙은 자료. vol: 마지막 봉의 거래량, low: 그 봉의 저가
const five = (k, { vol = 100, low = 99, c = 100, sec = 120 } = {}) => {
  const t = Array.from({ length: k }, (_, i) => at(14, 30) + i * 300), f = (x, z) => [...t.map(() => x), z];
  return { symbol: 'AAPL', interval: '5m', gmtoffset: -18000, snapLast: true, meta: { exchangeTimezoneName: 'America/New_York', currentTradingPeriod: { regular: REG }, regularMarketTime: t[k - 1] + sec },
    t: [...t, t[k - 1] + sec], o: f(100, c), h: f(101, c), l: [...t.map((_, i) => (i === k - 1 ? low : 99)), c], c: f(100, c), v: [...t.map((_, i) => (i === k - 1 ? vol : 100)), 0] };
};
{
  const now = at(16, 32), mk = (expr) => newAlert({ symbol: 'AAPL', interval: '5m', expr, mode: 'live' }, five(24), now), later = now + 60;
  const a = mk('volume > 2 * sma(volume, 20)'), fired = applyCheck(a, checkAlert(a, five(24, { vol: 900 }), later), later);
  check('거래량 조건이 해외 분봉에서도 울림', fired.length === 1 && !fired[0].late && fired[0].price === 100 && firedAt(a, fired[0]) === later, fired);
  const b = mk('low <= 97'), hit = applyCheck(b, checkAlert(b, five(24, { low: 96.5 }), later), later); check('봉 안에서 스친 손절 값에도 울림(지금 값은 이미 위로 돌아옴)', hit.length === 1 && hit[0].price === 100, hit);
  check('이미 참인 조건으로 걸면 바로 울리지 않음', (() => { const x = newAlert({ symbol: 'AAPL', interval: '5m', expr: 'low <= 97', mode: 'live' }, five(24, { low: 96 }), now); return x.state === true && !applyCheck(x, checkAlert(x, five(24, { low: 96 }), later), later).length; })());
  const c = newAlert({ symbol: 'AAPL', interval: '5m', expr: 'volume > 2 * sma(volume, 20)', mode: 'closed' }, five(24), now); check('끝난 봉 기준은 끝줄도 덜 끝난 봉도 쓰지 않음', checkAlert(c, five(24, { vol: 900 }), later).state === false);
  check('받은 시세는 고치지 않음', (() => { const x = five(24), s = JSON.stringify(x); checkAlert(a, x, later); return JSON.stringify(x) === s; })());
}
{
  // 쉬는 동안 참이 된 것은 참이 된 때와 그때 값으로 적는다
  const T0 = Date.UTC(2026, 11, 1) / 1000, day = (c) => ({ t: [T0 - 86400, T0, T0 + 86400], o: [100, 100, c], h: [100, 100, c], l: [100, 100, c], c: [100, 100, c], v: [1, 1, 1], gmtoffset: 0 }), n0 = T0 + 90000;
  const run = (steps) => { const a = newAlert({ symbol: 'X', interval: '1d', expr: 'close < 90', mode: 'live' }, day(100), T0 + 86400), got = []; for (const [m, c] of steps) { const now = n0 + m * 60; for (const f of applyCheck(a, checkAlert(a, day(c), now), now)) got.push([m, (firedAt(a, f) - n0) / 60, f.price, f.late, f.lateWhy || '']); } return { a, got }; };
  const r = run([[0, 85], [2, 95], [5, 84], [10, 82], [15, 80]]);
  eq('쉬고 난 뒤 울린 기록: 5분에 84로 참이 된 것', r.got, [[0, 0, 85, false, ''], [15, 5, 84, true, 'rest']]); check('적은 때는 울린 때', r.a.lastFire.at === n0 + 900 && !r.a.owed, r.a.lastFire);
  eq('쉬는 동안 닫아 두었다가 다음 날 열면 닫아 둔 것으로 적음', run([[0, 85], [2, 95], [5, 84], [900, 80]]).got[1], [900, 5, 84, true, 'away']);
  eq('쉬는 동안 풀렸다 다시 참이면 나중 것의 때', run([[0, 85], [2, 95], [5, 84], [8, 95], [10, 83], [16, 82]]).got[1], [16, 10, 83, true, 'rest']);
  const old = run([[0, 85], [2, 95], [5, 84]]).a; old.owed = true; const f = applyCheck(old, checkAlert(old, day(82), n0 + 960), n0 + 960); check('예전 판이 적어 둔 기록(때를 모름)은 울린 때로 적음', f.length === 1 && f[0].late === false && f[0].price === 82, f);
}

// ---------------------------------------------------------------- 일봉과 견준 글
{
  const mk = (n, more = {}) => { const t = []; for (let d = 0; d < n; d++) for (let k = 0; k < 4; k++) t.push(D + d * 86400 + k * 900); const f = (x) => t.map(() => x); return { symbol: '7203.T', interval: '15m', gmtoffset: 32400, meta: { currentTradingPeriod: { regular: { start: D, end: D + 23400 } } }, openVolumeMissing: { days: 0, of: n, short: [], shortUnknown: false }, t, o: f(5), h: f(6), l: f(4), c: f(5), v: f(9), ...more }; };
  const off = (n, bad, vol = []) => mk(n, { dayCheck: { of: n, openOff: bad.map((d) => D + d * 86400), volumeOff: vol.map((d) => D + d * 86400) } });
  check('시가가 다른 날이 넷에 하루를 넘으면 적음', /^받은 4일 가운데 2일은 첫 봉의 시가가 일봉 시가와/.test(openPriceNote(off(4, [0, 2]))), openPriceNote(off(4, [0, 2]))); check('넷에 하루면 적지 않음', openPriceNote(off(4, [1])) === null);
  check('하루만 보는 차트에서도 적음', /^이날은 첫 봉의 시가가/.test(openPriceNote(off(1, [0]))) && openPriceNote(off(1, [])) === null);
  check('1분봉 하루: 견주지 못했으면 첫 봉이 없는 것을 봄', /^이날은 장을 연 직후의 봉이 없습니다/.test(openPriceNote({ ...mk(1), interval: '1m', t: [300, 360, 420, 480].map((x) => D + x) })));
  check('일봉과 지수·가상자산에는 글이 없음', openPriceNote({ ...off(4, [0, 1, 2]), interval: '1d' }) === null && openPriceNote(null) === null && openPriceNote({ ...mk(4), openVolumeMissing: null }) === null); check('거래량 글과 따로', openVolumeNote(off(4, [0, 2])) === null);
  const v = off(5, [], [1, 3]); eq('거래량을 믿기 어려운 날 수', volumeOffDays(v), 2); check('차트 아래 글과 거래량 조건의 글에 나옴', /단일가.* · 2일은 거래량을 믿기 어려움$/.test(tailNote(v).text) && volumeNotes(v, 'volume > 5').some((x) => /2일은 거래량을 믿기 어렵/.test(x)) && !volumeNotes(v, 'close > 5').length, tailNote(v));
  eq('고친 봉이 함께 있으면 잇달아 적음', tailNote({ ...v, symbol: 'AAPL', volumeFixed: [1] }).text, '거래량 오류 1봉을 고침 · 2일은 거래량을 믿기 어려움'); check('아무 일 없으면 글이 없음', tailNote({ ...off(5, []), symbol: 'AAPL' }) === null);
}
// ---------------------------------------------------------------- AI 내보내기: 요약과 원자료가 같은 봉을 쓴다
{
  const got = five(40, { c: 107 }), b = foldSnap(got, '5m'), s = agentSnapshot(b, { bars: 250, symbol: 'AAPL', interval: '5m', now: at(22, 0) }); eq('합친 봉 수와 담은 봉 수, 마지막 종가가 같음', [b.c.length, s.summary.bars, s.summary.lastClose, b.c[b.c.length - 1]], [40, 40, 107, 107]);
  eq('받은 그대로 넣어도 같은 요약', agentSnapshot(got, { bars: 250, symbol: 'AAPL', interval: '5m', now: at(22, 0) }).csv, s.csv);
}

print(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) print(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);
