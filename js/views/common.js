// 여러 보기가 같이 쓰는 자료 모으기: 시세와 비교 지수, 재무 비율, 기본 DCF 가정. 근거(기술·재무·뉴스·거시·위험) 집계는 evidence.js 에 있다.
import { h, mount, fmt, isNum, josa, button } from '../ui/dom.js';
import { apiGet, getBars, getFundamentals, getUsSummary, getKrSummary, getKrDaily, isUsListed, isKrListed, isPartial, normalizeSymbol, majorUnit, benchmarkFor, benchmarkNotes, marketOf } from '../data/api.js';
import { buildRatios, piotroski, dcf, readDcf, capmWacc, spanCagr, shareBasisCheck, cashFlowFit, scaleFund, ttmDividends, periodFlows, unleveredFcf, fillEps, KNOWN_CLASS } from '../lib/valuation.js';
import { riskLens, yearBeta, tradeStop, stopPriceGap, MIN_BETA } from '../lib/analysis.js';
import { commonSymbol } from '../lib/krinfo.js';
import { viewAge } from '../lib/fresh.js';
import { sma } from '../lib/indicators.js';

const cache = new Map();
// 같은 열쇠의 자료 모으기를 잠시 나눠 쓴다(실패한 것과, keep 이 아니라고 한 것은 기억하지 않는다).
// from: 이 묶음이 딛고 선 앞 묶음의 약속. 앞 묶음이 새로 만들어졌으면 이것도 새로 만든다. 저마다 따로 시간을 재면 나이가 더해져, 막 연 보기가 10분 전 값으로 계산된다.
export function once(key, ttlMs, fn, keep = null, from = null) {
  const hit = cache.get(key); if (hit && hit.from === from && Date.now() - hit.at < ttlMs) return hit.p;
  const p = fn(), rec = { at: Date.now(), p, from }, drop = () => { if (cache.get(key) === rec) cache.delete(key); };
  cache.set(key, rec); p.then((v) => { if (keep && !keep(v)) drop(); }, drop); return p;
}
export const settle = async (p) => { try { return { ok: true, value: await p }; } catch (e) { return { ok: false, error: e.message || String(e), status: e.status }; } };
const CORE_MS = 60000;   // 일봉을 다시 묻는 간격(서버와 api.js 가 같은 요청을 60초 동안 나눠 쓴다)과 같다

// 한 보기의 여러 칸이 같은 묶음을 쓰게 붙들어 둔다(칸마다 따로 부르면 시간이 지난 뒤 그린 칸만 값이 다르다).
// 실패한 것은 놓아주므로, 칸의 '다시 시도'를 누르면 정말로 다시 받는다.
export function hold(load) {
  let p = null; const get = () => { if (!p) { const q = load(); p = q; q.catch(() => { if (p === q) p = null; }); } return p; };
  get.drop = () => { p = null; }; return get;
}
// 종목의 묶음을 모두 지우고 시세를 새로 묻는다('다시 받기' 단추). 일부만 온 재무제표는 브라우저가 45초쯤 다시 쓰므로 그것도 새로 묻는다.
const thin = new Set();
export function refetch(symbol) {
  for (const k of ['core', 'val', 'evidence', 'analysis']) cache.delete(`${k}:${symbol}`);
  getBars(symbol, '1d', '5y', { force: true }).catch(() => {}); if (thin.has(symbol)) { thin.delete(symbol); apiGet('fundamentals', { symbol }, { ttl: 3600000, force: true }).catch(() => {}); }
}
// 보기 머리글에 붙이는 '언제 받은 값인가' 줄. 오래됐거나 그사이 장이 열리고 닫혔으면 다시 계산할 단추를 또렷하게 바꾼다.
// 스스로 다시 그리지는 않는다: 넣던 값이나 펼쳐 둔 설명, 읽던 자리가 사라지기 때문이다. redraw: 단추를 누르면 할 일(약속을 돌려준다), set(at, bars): 값이 왔을 때
export function freshLine(redraw) {
  const when = h('span', { role: 'status' }), b = button('다시 받기', () => go(), 'xs ghost'), el = h('span', { class: 'fresh', hidden: true }, when, b); let at = 0, bars = [], busy = false, shown = '', lost = false;
  const draw = () => {
    if (lost) { const key = `lost|${busy}`; if (key === shown) return; shown = key; el.hidden = false; mount(when, '값을 받지 못함'); mount(b, busy ? '받는 중…' : '다시 받기'); b.className = 'btn xs'; el.classList.add('old'); return; }
    if (!at) return; const { old, why } = viewAge(at, Date.now(), bars), day = fmt.at(at / 1000), today = fmt.at(Date.now() / 1000), text = `${day.slice(0, 10) === today.slice(0, 10) ? day.slice(11) : day.slice(5)}에 받은 값${why ? ` · ${why}` : ''}`, key = `${text}|${busy}`;
    if (key === shown) return; shown = key; el.hidden = false; mount(when, text); mount(b, busy ? '받는 중…' : old ? '새 값으로 다시 계산' : '다시 받기'); b.className = old && !busy ? 'btn xs' : 'btn xs ghost'; el.classList.toggle('old', old);
  };
  const go = async () => { if (busy) return; busy = true; draw(); try { await redraw(); } finally { busy = false; draw(); } };
  const id = setInterval(draw, 15000); document.addEventListener('visibilitychange', draw);
  return { el, go, set(a, list) { at = a; bars = list.filter(Boolean); lost = false; draw(); }, fail() { lost = true; draw(); }, stop() { clearInterval(id); document.removeEventListener('visibilitychange', draw); } };
}

// 카드를 새 값으로 다시 그려도 펼쳐 둔 설명(details)은 펼친 채로 둔다. 자판 초점이 있던 칸이 사라지면 같은 차례의 칸으로 돌려놓는다
export async function keepOpen(el, redraw) {
  const name = (d) => { const s = d.querySelector('summary'); return s ? s.textContent : ''; }, open = new Set([...el.querySelectorAll('details')].filter((d) => d.open).map(name)), spots = () => [...el.querySelectorAll('input, select, button, summary')];
  let i = -1; const track = () => { i = spots().indexOf(document.activeElement); }; el.addEventListener('focusin', track); track();
  try { await redraw(); } finally { el.removeEventListener('focusin', track); }
  for (const d of el.querySelectorAll('details')) if (open.has(name(d))) d.open = true;
  if (i >= 0 && document.activeElement === document.body && spots()[i]) spots()[i].focus({ preventScroll: true });
}
// 오래 거래되지 않은 종목의 주의 글(a: loadCore 의 묶음)
export const stopPrice = (a) => (a.stop && a.stop.other ? ` 마지막 값도 출처마다 다릅니다: 여기 쓴 체험판 자료 값은 ${fmt.price(a.bars.c[a.bars.c.length - 1], a.bars.currency)}, 체험판 자료는 ${fmt.price(a.stop.other.price, a.bars.currency)}입니다. 어느 쪽이 맞는지 알 수 없으니 이 값으로 낸 숫자는 쓰지 마세요.` : '');
export const stopText = (a) => `마지막 거래가 ${fmt.date(a.stop.t, a.bars.gmtoffset)}입니다(${fmt.int(a.stop.days)}일 전). 거래가 멈췄거나 상장 폐지 절차에 든 종목일 수 있습니다. 여기 나온 값은 모두 그때의 것이고 지금의 시장을 말해 주지 않습니다. 거래소 공시를 확인하세요.${stopPrice(a)}`;

// 최근 12개월 주당 배당 합계(차트 자료의 배당 내역에서). 세는 법은 lib/valuation.js 의 ttmDividends
export const dividendTtm = (bars) => ttmDividends(bars.dividends, Date.now() / 1000).sum;

// 재무제표 통화 → 주가 통화 환율(1 단위에 얼마인지)과 그 날짜. 받지 못하거나 통화가 다른 답이면 까닭만 돌려준다
async function fxRate(from, to) {
  const r = await settle(getBars(`${from}${to}=X`, '1d', '1mo')); if (!r.ok) return { error: r.error };
  const b = r.value; let i = b.c.length - 1; while (i >= 0 && !(b.c[i] > 0)) i--;
  if (i < 0 || (b.meta && b.meta.currency && b.meta.currency !== to)) return { error: '환율 자료가 비어 있음' };
  return { from, to, rate: b.c[i], date: fmt.date(b.t[i], b.gmtoffset) };
}

// 재무 자료와 비율. bars 는 시세이거나 시세를 기다리는 약속(Promise)이다. 시세·재무제표·종목 요약은 서로 기다리지 않고 함께 받는다.
// 돌려주는 값의 단위는 모두 주가와 같다(런던 종목은 펜스). 재무제표 통화가 다르면 환율로 바꾼 사본(calc)으로 비율을 내고, 화면의 추이 표는 원래 통화(fund, finCurrency)를 쓴다.
//  per·money: 주가 단위 값을 per 로 나누면 큰 단위 통화 money 의 금액이 된다(545펜스 → 5.45 GBP). 시가총액 같은 금액을 적을 때 쓴다.
//  k: 재무제표의 값에 곱한 수(환율 × per).  fx: 쓴 환율 { from, to, rate, date }. 환율을 받지 못하면 fxError 를 적고 sameCurrency 는 false(시가총액이 드는 배수를 비운다).
// 미국 상장 종목은 나스닥 종목 요약의 시가총액과 '주식 수 × 주가'를 견줘, 예탁증서(ADR)처럼 주가 1주가 보통주 여러 주인 경우
// 주식 수를 주가 1주 기준으로 맞춘다(basis). 같은 요약의 업종으로 금융업인지 보고, 요약이 없는 종목은 손익계산서 모양으로 가린다(cashFit).
// krCap: 네이버 금융의 시가총액(그 종목 코드의 주식만 센 값).
// 한국 종목은 주당순자산을 네이버 금융의 값과 견줘 주식 수 기준이 다르면 알린다(현대차는 Yahoo 의 최근 주식 수에 우선주가 빠져 있다).
// 여기서 기억하는 것은 주식 수 기준(basis)뿐이다. 나스닥 시가총액은 그것을 받은 때의 값이므로 그때의 주가와 한 번만 견준다.
// 값이 든 비율은 부를 때마다 넘겨받은 시세로 다시 낸다. 전에는 주가까지 함께 기억해, 몇십 분 전 주가로 낸 PER 이 '현재가'로 나왔다.
// pref: 한국 우선주면 { symbol: 보통주 기호, price: 보통주 주가(못 받으면 NaN), error }. 회사 전체의 값(EV 따위)은 보통주 주가로 낸다(buildRatios 의 capPrice)
const basisOf = new WeakMap();
export async function loadFundamentals(symbol, bars) {
  const us = isUsListed(symbol), kr = isKrListed(symbol), side = us ? settle(getUsSummary(symbol)) : kr ? settle(getKrSummary(symbol)) : null, common = kr ? commonSymbol(symbol) : null;
  const [B, raw0] = await Promise.all([bars, getFundamentals(symbol)]), price = B.c[B.c.length - 1], { ccy: money, per } = majorUnit(B.currency), acc = majorUnit(raw0.currency);
  const hasData = Object.values(raw0.annual || {}).some((a) => a && a.length), differ = !!acc.ccy && !!money && acc.ccy !== money, etf = B.meta && B.meta.instrumentType === 'ETF';
  const [sideR, fxR, comR] = await Promise.all([hasData ? side : null, hasData && differ ? fxRate(acc.ccy, money) : null, hasData && common && !etf ? settle(getBars(common, '1d', '1mo')) : null]);
  const summary = us && sideR && sideR.ok ? sideR.value : null, summaryErr = us && sideR && !sideR.ok ? sideR.error : '', pref = comR ? { symbol: common, price: comR.ok && comR.value.c.length ? comR.value.c[comR.value.c.length - 1] : NaN, error: comR.ok ? '' : comR.error } : null;
  const fx = fxR && !fxR.error ? fxR : null, sameCurrency = !differ || !!fx, k = ((fx ? fx.rate : 1) * per) / acc.per, calc = sameCurrency && k !== 1 ? scaleFund(raw0, k) : raw0;
  const dv = ttmDividends(B.dividends, Date.now() / 1000), opt = { splits: B.splits || [], sameCurrency, dividendsPerShareTtm: dv.sum, dividendCount: dv.n, ...(pref ? { capPrice: pref.price } : {}) };
  const raw = buildRatios(calc, price, opt), refCap = summary && isNum(summary.marketCap) ? summary.marketCap : NaN, known = KNOWN_CLASS[normalizeSymbol(symbol)] || null, kept = summary ? basisOf.get(summary) : null;
  let basis = kept && kept.raw === raw0 && kept.sameCurrency === sameCurrency ? kept.basis : null;
  if (!basis) {
    let check = shareBasisCheck(raw.marketCap, refCap, known);
    // 견줄 시가총액을 못 받았어도, 정관의 비율을 아는 종목의 PBR 이 터무니없이 작으면 그 비율을 쓴다
    if (known && check.status === 'unknown' && raw.byKey.pbr < 0.05) check = { status: 'adjusted', factor: known.factor, ratio: NaN, rounded: false, k: known.k, official: true };
    basis = { ...check, checked: us && sameCurrency, calc: raw.marketCap, ref: refCap, error: summaryErr || (us && summary && !isNum(refCap) ? '체험판 요약에 시가총액이 없음' : '') };
    if (summary) basisOf.set(summary, { raw: raw0, sameCurrency, basis });
  }
  const ratios = basis.factor !== 1 ? buildRatios(calc, price, { ...opt, shareFactor: basis.factor }) : raw, kb = kr && sideR && sideR.ok ? sideR.value : null;
  if (kb && isNum(kb.bps) && kb.bps > 0 && ratios.bvps > 0 && Math.abs(ratios.bvps / kb.bps - 1) > 0.1) basis = { ...basis, status: 'kr', checked: true, ratio: ratios.bvps / kb.bps, calc: ratios.bvps, ref: kb.bps, refBasis: kb.basis || '' };
  const eps = fillEps(raw0), cashFit = cashFlowFit(summary, raw0); if (isPartial(raw0)) thin.add(symbol);
  return { fund: eps.fund, calc, ratios, pio: piotroski(calc, { financial: !!(cashFit && cashFit.financial) }), sameCurrency, price, money: sameCurrency ? money : acc.ccy, per: sameCurrency ? per : 1, k: sameCurrency ? k : 1, fx, fxError: fxR && fxR.error ? fxR.error : '', hasData, finCurrency: raw0.currency || money || '', krCap: kb && isNum(kb.marketCap) ? kb.marketCap : NaN, pref, basis, cashFit, sector: summary ? summary.sector || '' : '',
    // 잠깐 받지 못한 것이 있는가(다음에 열 때 다시 받는다)
    retry: isPartial(raw0) || !!(sideR && !sideR.ok && sideR.status !== 404) || !!(fxR && fxR.error) || !!(comR && !comR.ok && comR.status !== 404) };
}
// 주식 수 기준 안내 글(가치평가·종합 판단 보기가 같이 쓴다). 고칠 것이 없으면 null
export function shareBasisText(F, ccy) {
  const b = F && F.basis; if (!b || !b.checked) return null;
  const cap = (v) => `${fmt.compact(v)} ${ccy}`, times = (r) => (r > 0.2 ? `${fmt.num(r, 2)}배로` : `${fmt.num(1 / r, 1)}분의 1로`);
  if (b.status === 'kr') return { level: 'warn', text: `이 화면이 계산한 주당순자산(${fmt.price(b.calc, ccy)})이 체험판 자료의 값(${fmt.price(b.ref, ccy)}${b.refBasis ? `, ${String(b.refBasis).replace(/\.$/, '')} 기준` : ''})과 ${fmt.spct(b.ratio - 1, 0)} 다릅니다. 체험판 자료가 준 주식 수에 우선주가 빠져 있거나 기준일이 다르면 이렇게 됩니다. PER·PBR·주당 가치가 이만큼 어긋날 수 있으니 가치평가 보기 아래쪽의 체험판 자료 값을 함께 보세요.` };
  if (b.official) return { level: 'note', text: `이 종목은 버크셔 해서웨이 B주입니다. 회사 정관에 따라 A주 1주가 B주 ${fmt.int(b.k)}주와 같습니다. 출처의 주식 수가 A주 기준이라 ${fmt.int(b.k)}을 곱해 B주 기준으로 바꿔 썼습니다.` };
  if (b.status === 'adjusted') {
    const how = b.rounded ? `${b.factor >= 1 ? b.k : `1/${b.k}`}(잰 비율에 가장 가까운 ${b.factor >= 1 ? '정수' : '1/정수'})` : `${b.factor >= 1 ? fmt.num(b.factor, 2) : `1/${fmt.num(1 / b.factor, 1)}`}(잰 비율 그대로)`;
    return { level: 'warn', text: `'재무제표 주식 수 × 주가'(${cap(b.calc)})가 체험판 종목 요약의 시가총액(${cap(b.ref)})의 ${times(b.ratio)} 나옵니다. 예탁증서(ADR) 1주가 보통주 여러 주이거나 주식 종류가 여럿이면 이렇게 됩니다. 그래서 주식 수를 ${how}로 나눠 주가 1주 기준으로 맞췄습니다. 시가총액·PER·PBR·DCF 주당 가치·그레이엄 수가 모두 이 기준입니다. ${b.approx ? '이 비율은 두 시가총액에서 잰 어림값이라 주당 값이 10% 안팎 틀릴 수 있습니다.' : '이 비율은 두 시가총액에서 거꾸로 잰 추정치입니다.'} 정확한 예탁 비율은 예탁 기관 자료로 확인하세요.` };
  }
  if (b.status === 'gap' && b.far) return { level: 'warn', text: `체험판 종목 요약의 시가총액(${cap(b.ref)})과 '재무제표 주식 수 × 주가'(${cap(b.calc)})가 ${fmt.num(b.ratio, 2)}배 다릅니다. 두 법인이 함께 상장된 회사(예: 리오 틴토)의 한쪽 몫만 셌거나, 주식 종류가 여럿이거나, 예탁 비율이 정수가 아니면 이렇게 됩니다. 어느 쪽이 맞는지 가릴 수 없어 주식 수는 고치지 않았으니, 시가총액·PER·PBR·DCF 주당 가치가 이 비율만큼 틀릴 수 있습니다. 회사 공시의 주식 수로 확인하세요.` };
  if (b.status === 'gap') return { level: 'note', text: `체험판 종목 요약의 시가총액(${cap(b.ref)})과 '재무제표 주식 수 × 주가'(${cap(b.calc)})가 ${fmt.spct(b.ratio - 1, 0)} 다릅니다. 주식 수 기준일이나 주가 시각이 달라서일 수 있어 주식 수는 고치지 않았습니다.` };
  if (b.status === 'unknown') return { level: 'warn', text: `체험판 종목 요약의 시가총액을 받지 못해(${b.error || '값 없음'}) 주식 수가 주가 1주 기준인지(예탁증서 비율 등) 확인하지 못했습니다. 예탁증서이면 시가총액·배수·주당 가치가 그 비율만큼 틀릴 수 있습니다.` };
  return null;
}

// 회사 전체의 시가총액. 우선주를 볼 때만 '주식 수 × 이 종목의 주가'(marketCap)와 다르다
export const capOf = (R) => (R.companyCap === undefined ? R.marketCap : R.companyCap);
export const PREF_DCF = 'DCF의 주당 가치는 회사 전체를 보통주와 우선주를 더한 주식 수로 나눈 평균입니다. 우선주는 의결권이 없어 보통주보다 싸게 거래되는 일이 많으므로, 우선주 값의 짐작으로 읽지 마세요.';
// 따로 정하지 않았을 때 쓰는 DCF 가정(모두 화면에서 고칠 수 있다). 근거를 함께 돌려준다. 금액은 주가와 같은 단위다.
// 이자를 내기 전의 현금흐름을 가중평균자본비용으로 할인하고 순차입금을 뺀다(셋의 기준이 같아야 이자를 두 번 빼지 않는다).
export const DCF_TAX = 0.21;
export function defaultDcf(F, { beta = 1, rf = 0.04, betaNote = '', rfNote = '' } = {}) {
  const { ratios, cashFit = null } = F, fund = F.calc || F.fund, A = fund.annual || {}, per = F.per || 1, amt = (v) => `${fmt.compact(v / per)} ${F.money || F.finCurrency || ''}`.trim();
  const cash = unleveredFcf(periodFlows(fund), ratios.fcfDate, { taxRate: DCF_TAX, netDebt: ratios.netDebt }), fcf0 = cash.value;
  const { value: g3, years: n } = spanCagr(A.TotalRevenue, 3), growth = isNum(g3) ? Math.max(0, Math.min(0.25, g3)) : 0.05;
  const b = Math.max(0.6, Math.min(2, isNum(beta) ? beta : 1));
  const w = capmWacc({ rf, beta: b, erp: 0.05, costOfDebt: Math.max(rf + 0.015, 0.045), taxRate: DCF_TAX, equity: isNum(capOf(ratios)) ? capOf(ratios) : 1, debt: isNum(ratios.debt) && isNum(capOf(ratios)) ? ratios.debt : 0 });
  const base = { fcf0, growth, growthEnd: 0.04, years: 5, terminalGrowth: 0.025, wacc: Math.max(0.06, w.wacc), netDebt: isNum(ratios.netDebt) ? ratios.netDebt : 0, shares: ratios.shares };
  const cost = `이자비용 ${amt(cash.expense)}`, income = `이자수익 ${amt(cash.income)}`, put = cash.adj < 0 ? `${josa(amt(-cash.adj), '을/를')} 뺐습니다` : `${josa(amt(cash.adj), '을/를')} 더했습니다`;
  const tax = `(1 − 세율 ${fmt.pct(DCF_TAX, 0)})`, interest = { net: `이자를 내기 전 값으로 맞추려고 (${cash.adj < 0 ? `${income} − ${cost}` : `${cost} − ${income}`}) × ${tax} = ${put}`, expenseOnly: `이자를 내기 전 값으로 맞추려고 ${cost} × ${tax} = ${put}. 이자수익 항목은 출처에 없습니다`,
    noExpense: '같은 기간의 이자비용 자료가 없어 이자는 되돌리지 않았습니다', noIncome: '이자수익 자료가 없고 현금이 빚보다 많아 이자는 되돌리지 않았습니다' }[cash.why] || '';
  const why = [isNum(cash.raw) ? `기준 잉여현금흐름: ${ratios.fcfBasis} ${amt(cash.raw)}. ${interest}` : '기준 잉여현금흐름: 쓸 수 있는 자료가 없음',
    isNum(g3) ? `첫해 성장률: 매출 ${n >= 2 ? `${n}년 연평균 성장률` : '한 해 성장률'} ${fmt.pct(g3, 1)}${g3 === growth ? '' : `를 0~25% 범위로 제한해 ${fmt.pct(growth, 1)}`}` : '첫해 성장률: 매출 자료가 없어 정해 둔 기본값 5%를 씀', '5년째 성장률 4%, 영구 성장률 2.5%',
    `할인율: 무위험 ${fmt.pct(rf, 2)}${rfNote} + 베타 ${b.toFixed(2)} × 위험 프리미엄 5%로 자기자본비용 ${fmt.pct(w.costOfEquity, 1)}, 차입금 비중 ${fmt.pct(w.wd, 0)} 반영 (최소 6%)`, betaNote, ratios.netDebtNote, F.pref ? PREF_DCF : '', F.pref && !isNum(F.pref.price) ? '보통주 주가를 받지 못해 할인율에 차입금 비중을 넣지 않음' : ''].filter(Boolean);
  const fin = cashFit && cashFit.financial, debtOk = isNum(ratios.netDebt);
  return { base, why, cash, financial: !!fin, usable: !fin && isNum(fcf0) && fcf0 > 0 && ratios.shares > 0 && ratios.sameCurrency && debtOk, reason: fin ? `${cashFit.reason}. 그래서 기본 가정으로는 계산하지 않았습니다` : !ratios.sameCurrency ? '재무제표 통화와 주가 통화가 다르고 환율도 받지 못해 주당 가치를 견줄 수 없습니다' : !isNum(fcf0) ? '최근 잉여현금흐름 자료가 없어 이 방법을 쓸 수 없습니다' : !(fcf0 > 0) ? '잉여현금흐름이 0 이하여서 이 방법을 쓸 수 없습니다' : !(ratios.shares > 0) ? '주식 수 자료가 없습니다' : !debtOk ? ratios.netDebtNote : '' };
}

// 지금 쓰는 DCF 가정: 기본 가정에 이 브라우저에 적어 둔 값(dcf:종목)을 얹은 것. 가치평가와 예상 가격 보기가 같은 값을 내도록 한 곳에서 정한다
export function dcfInputs(v, saved) {
  const F = v.F, d = v.dcfInfo, { over, held } = readDcf(saved, { unit: F.sameCurrency ? v.bars.currency : F.finCurrency, finUnit: F.finCurrency, k: F.k });
  const baseNow = () => ({ ...d.base, ...(over.interest !== false ? {} : { fcf0: d.cash.raw }) });
  return { over, held, inp: { ...baseNow(), ...over } };
}
// 최근 세 개 연도의 잉여현금흐름 평균 { value, n }(두 해가 안 되면 null). on: 이자를 내기 전 값인가(DCF 가 쓰는 값과 같은 기준)
export function fcfAverage(F, on = true) {
  const fund = F.calc || F.fund; if (!fund || !fund.annual) return null;
  const flows = periodFlows(fund), list = [...(fund.annual.FreeCashFlow || [])].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-3).map((p) => unleveredFcf(flows, p.date, { taxRate: DCF_TAX, netDebt: F.ratios.netDebt })).map((y) => (on ? y.value : y.raw)).filter(isNum);
  return list.length >= 2 ? { value: list.reduce((a, x) => a + x, 0) / list.length, n: list.length } : null;
}
// 기준 잉여현금흐름이 평균보다 급히 늘었는가(1.8배 넘음). { ratio, avg, n, fcf0, perShare: 평균을 넣었을 때의 주당 가치 } 아니면 null.
// DCF 값을 보여 주는 화면(가치평가, 예상 가격, 한눈에, 종합 판단)은 모두 이것을 함께 적는다
export const FCF_JUMP = 1.8;
export function fcfJump(F, inp, on = true) {
  const avg = fcfAverage(F, on); if (!avg || !(inp.fcf0 > 0) || (avg.value > 0 && inp.fcf0 <= avg.value * FCF_JUMP)) return null;
  const r = avg.value > 0 ? dcf({ ...inp, fcf0: avg.value }) : null;
  return { ratio: avg.value > 0 ? inp.fcf0 / avg.value : NaN, avg: avg.value, n: avg.n, fcf0: inp.fcf0, perShare: r && !r.error ? r.perShare : NaN };
}
export function jumpText(F, j, ccy, price = NaN) {
  const amt = (x) => `${fmt.compact(x / (F.per || 1))} ${F.money || F.finCurrency || ''}`.trim(), head = `기준 잉여현금흐름(${amt(j.fcf0)})이 최근 ${j.n}개 연도 평균(${amt(j.avg)})${j.avg > 0 ? `의 ${fmt.x(j.ratio, 1)}입니다` : '과 크게 다릅니다'}.`;
  const than = isNum(price) && price > 0 ? `, 현재가 대비 ${fmt.spct(j.perShare / price - 1, 0)}` : '';
  return `${head} 최근에 급히 늘어난 값이라, 업황을 타는 회사면 이 값을 그대로 늘려 잡은 결과가 크게 부풀 수 있습니다. ${!(j.avg > 0) ? '평균이 0 이하라 평균으로는 이 방법을 쓸 수 없습니다.' : j.perShare > 0 ? `평균을 넣으면 주당 가치는 ${fmt.price(j.perShare, ccy)}입니다(나머지 가정은 그대로${than}).` : '평균을 넣으면 주당 가치가 0 이하로 나옵니다.'}`;
}
// 그 가정으로 낸 주당 가치 { inp, result, changed, date, jump } 또는 내지 않는 까닭 { why }
export function dcfNow(v, saved) {
  const F = v.F, d = v.dcfInfo; if (!F || !d) return { why: `${v.errors.fund || '재무제표 자료가 없습니다'}.`.replace(/\.\.$/, '.') };
  if (F.pref) return { why: `우선주라서 넣지 않았습니다. ${PREF_DCF}` };
  if (!F.sameCurrency) return { why: '재무제표 통화를 주가 통화로 바꿀 환율을 받지 못해 주당 가치를 견줄 수 없습니다.' };
  const { over, inp } = dcfInputs(v, saved), changed = Object.keys(over).length;
  if (!changed && !d.usable) return { why: `${d.reason}.` };
  if (!(inp.fcf0 > 0)) return { why: '기준 잉여현금흐름이 0 이하라서 계산하지 않았습니다.' };
  const result = dcf(inp); if (result.error) return { why: result.error };
  if (!(result.perShare > 0)) return { why: '순차입금이 기업가치보다 커서 주당 가치가 0 이하로 나옵니다. 이 방법이 맞지 않는 경우일 수 있습니다.' };
  return { inp, result, changed, date: F.ratios.fcfDate || '', jump: fcfJump(F, inp, over.interest !== false) };
}

// DCF 카드의 첫 글. 지금 쓰는 현금흐름이 이자를 내기 전 값인지 낸 뒤 값인지에 따라 다르게 적는다. cash: defaultDcf 의 cash, on: '이자를 내기 전 값으로 맞추기'가 켜져 있는가
export function dcfIntro(cash, on = true) {
  const pre = isNum(cash.adj) && on, way = '할인율로 지금 값어치로 바꾼 뒤, 빚에서 현금을 뺀 순차입금을 덜어 주주 몫을 구합니다.';
  if (pre) return `이자를 내기 전의 잉여현금흐름을 ${way} 이자는 할인율에 들어 있어 현금흐름에서는 빼지 않습니다.`;
  const why = isNum(cash.adj) ? '' : cash.why === 'noExpense' ? ' 같은 기간의 이자비용 자료가 없어 이자를 내기 전 값으로 바꾸지 못했습니다.' : cash.why === 'noIncome' ? ' 이자수익 자료가 없어 이자를 내기 전 값으로 바꾸지 못했습니다.' : '';
  return `이자를 낸 뒤의 잉여현금흐름을 ${way}${why} 이자는 할인율에도 들어 있어 두 번 셈하게 됩니다. 그래서 빚이 많은 회사는 값이 낮게, 현금이 많은 회사는 높게 나올 수 있습니다.`;
}

// 자료를 세 단계로 나눠 모은다. 앞 단계만 필요한 칸은 뒤 단계(뉴스 등 느린 자료)를 기다리지 않는다. 셋째 단계(loadAnalysis)는 evidence.js 에 있다.
// 1) 시세 5년 + 비교 지수 → 위험, 베타
// at: 시세를 받은 때(밀리초). 이 묶음에서 나온 값은 모두 이때의 것이다.  stop: 오래 거래되지 않은 종목이면 { t: 마지막 거래, days }, 아니면 null
export function loadCore(ctx) {
  const symbol = ctx.state.symbol;
  return once(`core:${symbol}`, CORE_MS, async () => {
    const bench = benchmarkFor(symbol), errors = {}, at = Date.now(), [bars, benchR] = await Promise.all([getBars(symbol, '1d', '5y'), settle(getBars(bench.symbol, '1d', '5y'))]);
    let benchBars = null, marketUp = null; const risk = riskLens(bars, null);
    if (benchR.ok && benchR.value.symbol !== bars.symbol) {
      benchBars = benchR.value; Object.assign(risk, yearBeta(bars, benchBars), { benchName: bench.name });
      const m200 = sma(benchBars.c, 200), n = benchBars.c.length; marketUp = isNum(m200[n - 1]) ? benchBars.c[n - 1] > m200[n - 1] : null;
    } else if (!benchR.ok) errors.bench = benchR.error;
    const stop = tradeStop(bars, bench.away ? null : benchBars), kr = stop && /^(\w{6})\.K[SQ]$/.exec(symbol);
    if (kr) { const day = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, ''), r = await settle(getKrDaily(kr[1], day(at - 14 * 86400000), day(at))); if (r.ok) stop.other = stopPriceGap(bars, r.value.rows); }
    return { symbol, at, bars, bench, benchBars, marketUp, risk, errors, stop };
  }, (v) => !v.errors.bench);
}
const NO_STATEMENTS = '재무제표가 없는 자산입니다';
// 2) + 재무제표, 미국 10년 금리 → 비율, 기본 DCF. 재무제표와 종목 요약은 시세를 기다리지 않고 함께 부른다.
export function loadValuation(ctx) {
  const symbol = ctx.state.symbol, coreP = loadCore(ctx);
  return once(`val:${symbol}`, CORE_MS, async () => {
    const mk = marketOf(symbol), barsP = getBars(symbol, '1d', '5y'); barsP.catch(() => {});   // loadCore 와 같은 요청을 나눠 쓴다(비교 지수를 기다리지 않으려고 따로 부름)
    const [core, tnxR, fundR] = await Promise.all([coreP, settle(getBars('^TNX', '1d', '6mo')), ['US', 'KR', 'JP', 'HK', 'CN', 'TW', 'ETC'].includes(mk) ? settle(loadFundamentals(symbol, barsP)) : Promise.resolve({ ok: false, error: NO_STATEMENTS })]), errors = { ...core.errors };
    // 답은 왔는데 봉이 비어 있는 때도 있다. 그때도 받지 못한 것으로 보고 4%를 쓴다
    const tnx = tnxR.ok ? tnxR.value.c.filter(isNum) : [], rfFromData = tnx.length > 0, rf = rfFromData ? tnx[tnx.length - 1] / 100 : 0.04, away = benchmarkNotes(core.bench).away; let F = null, dcfInfo = null;
    // 장 마감 시각이 다른 지수로 잰 베타는 실제보다 작게 나오므로 할인율에는 1 을 쓴다
    const betaNote = away ? `베타는 1로 둠. ${away}` : isNum(core.risk.beta) ? '' : core.risk.betaN >= 0 && core.risk.betaN < MIN_BETA ? `지수와 함께 거래된 날이 ${core.risk.betaN}일뿐이라(${MIN_BETA}일부터 잼) 베타를 1로 둠` : '베타를 잴 자료가 없어 1로 둠';
    if (fundR.ok && fundR.value.hasData) { F = fundR.value; const d = defaultDcf(F, { beta: away ? 1 : core.risk.beta, rf, rfNote: rfFromData ? '' : '(미국 10년 금리를 받지 못해 정해 둔 값)', betaNote }); dcfInfo = { ...d, result: d.usable ? dcf(d.base) : null, jump: d.usable ? fcfJump(F, d.base) : null }; }
    else errors.fund = fundR.ok ? '이 종목은 재무제표 자료가 비어 있습니다' : fundR.error;
    // 잠깐 받지 못한 것이 있으면 기억해 두지 않는다(다음에 열 때 다시 받는다). 재무제표가 본래 없는 것(404)은 실패로 치지 않는다
    const failed = !rfFromData || !!core.errors.bench || (!fundR.ok && fundR.error !== NO_STATEMENTS && fundR.status !== 404) || !!(F && F.retry);
    return { ...core, errors, failed, rf, rfFromData, tnx: rfFromData ? tnx : null, F, dcfInfo };
  }, (v) => !v.failed, coreP);
}

// 보기 머리글의 종목 표기
export const symbolTitle = (S) => (!S.name || String(S.name).toUpperCase() === String(S.symbol).toUpperCase() ? S.symbol : `${S.name} (${S.symbol})`);
// 점검표 한 줄
export const checkItem = (it) => h('li', null, it.pass === true ? h('span', { class: 'mark-pass', title: '충족' }, '✔') : it.pass === false ? h('span', { class: 'mark-fail', title: '미충족' }, '✘') : h('span', { class: 'mark-na', title: '확인 못 함' }, '?'), h('span', null, it.label), h('span', { class: 'v' }, it.value || ''));
// 다른 보기로 가는 작은 이음
export const more = (ctx, view, label = '자세히') => h('a', { class: 'btn xs ghost', href: `#/${view}/${encodeURIComponent(ctx.state.symbol)}` }, `${label} →`);
