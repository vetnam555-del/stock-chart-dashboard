// 옵션 보기. 미국 상장 주식·ETF 의 옵션 시세(지연)를 받아 체인 표, 변동성 미소, 미결제약정, 만기 구조, 만기 손익 계산을 보여 준다.
// 내재 변동성과 그리스 값은 출처가 주지 않아 lib/options.js 가 블랙-숄즈 식으로 계산한다(근삿값).
import { h, mount, fmt, card, note, warn, fill, errorBox, table, stat, select, field, numInput, button, segmented, checkbox, store, toast, isNum } from '../ui/dom.js';
import { xyPlot } from '../ui/plots.js';
import { apiGet, getOptions, getUsSummary, getBars, isUsListed } from '../data/api.js';
import * as O from '../lib/options.js';

const EXAMPLES = [['AAPL', '애플'], ['NVDA', '엔비디아'], ['SPY', 'S&P 500 ETF'], ['QQQ', '나스닥 100 ETF'], ['TSLA', '테슬라']];
const FALLBACK_RATE = 0.04;      // 금리를 못 받았을 때 쓰는 값
const AROUND = 12;               // 체인 표에 기본으로 보여 주는 등가 위아래 행사가 수
const MAX_LEGS = 4;
const TIPS = {
  last: '마지막으로 거래된 값입니다. 언제 거래됐는지는 출처가 알려 주지 않습니다',
  bid: '사려는 쪽이 부른 가장 높은 값',
  ask: '팔려는 쪽이 부른 가장 낮은 값',
  iv: '옵션 값에서 거꾸로 푼 변동성(1년 기준). 매수·매도호가의 중간값으로 계산하고, 호가가 한쪽이라도 없으면 마지막 체결가(남은 호가를 벗어나면 그 호가)로 계산해 *를 붙입니다',
  delta: '기초자산이 1 오를 때 옵션 값이 변하는 크기. 콜은 0~1, 풋은 -1~0',
  gamma: '기초자산이 1 오를 때 델타가 변하는 크기',
  theta: '하루가 지나면 옵션 값(1주)이 변하는 크기. 보통 음수입니다. 남은 시간이 하루보다 짧으면 만기까지 사라질 시간 가치입니다',
  vega: '변동성이 1%포인트 오르면 옵션 값(1주)이 변하는 크기',
  vol: '마지막 거래일에 거래된 계약 수',
  oi: '청산되지 않고 남아 있는 계약 수. 하루에 한 번 바뀝니다',
};

const head = (t, sub) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, t), sub ? h('span', { class: 'sub' }, sub) : null);
const kText = (k) => fmt.num(k, Math.abs(k - Math.round(k)) < 1e-9 ? 0 : Math.abs(k * 10 - Math.round(k * 10)) < 1e-9 ? 1 : 2);
const pm = (v, d = 2) => (isNum(v) ? `±${fmt.num(Math.abs(v), d)}` : '-');
const pmPct = (v, d = 1) => (isNum(v) ? `±${fmt.pct(Math.abs(v), d)}` : '-');
const dayLabel = (d) => (!isNum(d) ? '-' : d < 0 ? '지남' : d === 0 ? '오늘' : `${d}일`);
const small = (node) => { node.style.fontSize = '12px'; return node; };
const quoted = O.ivReliable;      // 그림에 쓸 만한 값: 양쪽 호가가 다 있고 호가 폭이 넓지 않은 것
const spreadMax = fmt.pct(O.ATM_SPREAD_MAX, 0);
// 등가 값을 믿기 어려운 까닭(lib/options.js 의 atmRow 가 주는 why·moveWhy)
const DOUBT = { wide: '호가 폭이 넓어 믿기 어려움', last: '호가가 모자라 믿기 어려움', far: '행사가가 현재가와 멀어 쓰기 어려움' };
const ptText = (band) => (isNum(band) ? ` ±${fmt.num(band * 100, 1)}%p` : '');
const NAME = { straddle: '변동 폭(콜+풋 값)', sigma: '변동 폭(1표준편차)' };
const TIP2 = { straddle: '현재가에 가장 가까운 행사가의 콜 값과 풋 값을 더한 것. 만기 때 주가가 움직여 있을 크기의 평균에 가깝습니다', sigma: '현재가 × 내재 변동성 × √기간. 정규분포라면 세 번에 두 번쯤 이 안에서 끝납니다' };
// 배당 기록으로 직접 계산했을 때의 설명(lib/options.js 의 trailingYield 결과)
const paidText = (p) => {
  const extra = p.special ? `특별 배당으로 보이는 ${p.special}번은 뺌` : '';
  if (!p.n) return extra ? `최근 1년의 정기 배당 없음, ${extra}` : '최근 1년 배당 없음';
  return [`최근 배당 ${p.n}번의 합 ${fmt.num(p.sum, 2)}달러 ÷ 최근 종가로 직접 계산`, extra, p.uneven ? '지급액이 들쭉날쭉해 앞으로는 크게 다를 수 있음' : ''].filter(Boolean).join(', ');
};
const whyDim = (s) => {   // 흐리게 적은 값의 까닭
  if (s.src === 'last') {
    const miss = s.ask > 0 ? '매수호가가' : s.bid > 0 ? '매도호가가' : '호가가';
    return s.capped === 'ask' ? `${miss} 없고 마지막 체결가가 매도호가보다 높아, 매도호가로 계산한 값입니다` : s.capped === 'bid' ? `${miss} 없고 마지막 체결가가 매수호가보다 낮아, 매수호가로 계산한 값입니다` : `${miss} 없어 마지막 체결가로 계산한 값입니다`;
  }
  return !(s.bid > 0) ? '매수호가가 없어 믿기 어려운 값입니다' : `호가 폭이 넓어${ptText(s.band)}만큼 불확실한 값입니다`;
};

function notListed(ctx, who) {
  return card(head('옵션 보기는 미국 상장 종목만 됩니다'),
    note(`지금 고른 종목: ${who}. 미국에 상장된 주식이나 ETF가 아니어서 옵션 시세를 받을 곳이 없습니다. 아래 종목으로 바꿔 볼 수 있습니다.`),
    h('div', { class: 'row' }, EXAMPLES.map(([s, n]) => button(`${s} · ${n}`, () => ctx.go('options', s), 'sm'))),
    note('옵션 시세는 나스닥 사이트가 쓰는 공개 주소에서 받습니다(비공식, 15분 이상 지연). 미국 상장 주식과 ETF만 있습니다.'));
}

function about() {
  return [
    warn('시세는 늦게 오는 값입니다. 나스닥 사이트 안내로는 15분 이상 늦고, 장이 끝난 뒤에는 마지막 호가가 그대로 남습니다. 나스닥 사이트가 쓰는 공개 주소에서 받는 비공식 자료라 예고 없이 막히거나 모양이 바뀔 수 있습니다.'),
    note('내재 변동성과 그리스 값(델타·감마·세타·베가)은 출처가 주는 값이 아니라 이 대시보드가 유럽식 블랙-숄즈 식으로 계산한 근삿값입니다. 미국 주식 옵션은 만기 전에도 행사할 수 있는 미국식이라, 배당이 있거나 깊은 내가격일 때 실제와 차이가 날 수 있습니다.'),
    note('매수·매도호가가 다 있으면 그 중간값으로 계산합니다. 한쪽이라도 없으면 마지막 체결가를 씁니다(표에서 * 표시). 그 체결가가 남아 있는 호가를 벗어나 있으면 오래된 값이므로 호가로 바꿔 씁니다. 값이 내재가치(지금 행사하면 받는 돈)보다 작으면 비워 둡니다. 장이 끝난 뒤에는 매수호가가 매도호가보다 높게 남은 줄도 있는데, 그때도 두 값의 중간을 씁니다.'),
    note(`호가 폭이 넓은 행사가의 값은 믿기 어렵습니다. 그래서 등가 내재 변동성, 변동 폭, 만기 구조의 선에는 호가 폭이 중간값의 ${spreadMax}를 넘는 옵션을 쓰지 않습니다.`),
    note('옵션 호가와 표시된 현재가는 찍힌 시각이 다를 수 있습니다(주가는 방금 값, 옵션 호가는 15분 전 값). 그래서 기본으로는 콜과 풋 호가에서 거꾸로 낸 가격(풋-콜 패리티)을 기준으로 계산합니다. "표시된 현재가"로 바꾸면 콜과 풋의 내재 변동성이 서로 벌어져 보일 수 있습니다.'),
    note('세타는 하루(달력 기준)가 지날 때, 베가는 변동성이 1%포인트 오를 때 옵션 1주 값이 변하는 크기입니다. 남은 시간이 하루보다 짧으면 세타는 만기까지 사라질 시간 가치입니다. 1계약은 100주이고, 남은 기간은 1년을 365일로 셉니다.'),
    note('미국 장이 일찍 닫는 날(추수감사절 다음 날, 12월 24일, 7월 3일)은 뉴욕 오후 1시에 끝나는 것으로 계산합니다. 갑자기 쉬거나 일찍 닫는 날은 알지 못합니다.'),
    note('이 화면은 분석용입니다. 어떤 옵션을 사거나 팔라는 뜻이 아닙니다.'),
  ];
}

export default {
  id: 'options', title: '옵션', uses: ['symbol'],
  async render(root, ctx) {
    const sym = ctx.state.symbol, name = ctx.state.name || ctx.nameOf(sym) || sym, who = name && name !== sym ? `${name} (${sym})` : sym;
    const sub = h('span', { class: 'sub' }, `${who} · 옵션 시세로 본 변동성과 수급. 지연 시세이며 사거나 팔라는 뜻이 아닙니다.`), wrap = h('div', { class: 'col', style: { gap: '12px' } });
    root.append(h('div', { class: 'view-h' }, h('h2', null, '옵션'), sub), wrap);
    if (!isUsListed(sym)) { wrap.append(notListed(ctx, who)); return () => {}; }

    const prefs = { all: false, more: false, oi: 'oi', basis: 'parity', ...(store.get('opt', null) || {}) };
    if (!['parity', 'spot'].includes(prefs.basis)) prefs.basis = 'parity';
    if (!['oi', 'vol'].includes(prefs.oi)) prefs.oi = 'oi';
    const save = () => store.set('opt', { all: !!prefs.all, more: !!prefs.more, oi: prefs.oi, basis: prefs.basis });
    const el = Object.fromEntries(['bar', 'stats', 'chain', 'smile', 'oi', 'term', 'calc'].map((k) => [k, h('div', { class: 'col' })]));
    let alive = true, expiry = null, envP = null, envMissing = false, baseP = null, modelP = null, calc = null;
    // 받은 응답은 새로 고침 전까지 그대로 쓴다(토글을 누를 때마다 다시 받지 않게, 카드끼리 값이 어긋나지 않게)
    let nearRaw = null; const fullRaw = new Map();
    const getNear = async () => nearRaw || (nearRaw = await getOptions(sym));
    const getFull = async (e) => { if (!fullRaw.has(e)) fullRaw.set(e, await getOptions(sym, e)); return fullRaw.get(e); };

    // ---- 자료
    // 금리(미국 3개월 국채 금리)와 배당 수익률, 최근 실현 변동성. 못 받으면 정해 둔 값으로 두고 화면에 그렇게 적는다.
    // good: 항목마다 마지막으로 잘 받은 것. 새로 고침 때 하나를 못 받아도 앞서 받은 값이 '4%로 둠' 같은 기본값으로 되돌아가지 않게 한다
    const good = { rate: null, summary: null, daily: null };
    const loadEnv = () => envP || (envP = (async () => {
      const [irx, summary, daily] = await Promise.all([getBars('^IRX', '1d', '1mo').catch(() => null), getUsSummary(sym).catch(() => null), getBars(sym, '1d', '2y').catch(() => null)]);
      const last = irx && irx.c ? [...irx.c].reverse().find(isNum) : null, got = { rate: isNum(last) && last >= 0 && last < 25 ? last / 100 : null, summary: summary || null, daily: daily && daily.c && daily.c.some(isNum) ? daily : null };
      const kept = [['rate', '금리'], ['summary', '배당 수익률'], ['daily', '실현 변동성']].filter(([k]) => { if (got[k] != null) { good[k] = got[k]; return false; } return good[k] != null; }).map((x) => x[1]);
      const rOk = good.rate != null, closes = good.daily ? good.daily.c.filter(isNum) : [];
      // 배당 수익률: 나스닥 요약이 먼저, 없으면(ETF 와 일부 주식) 시세에 딸린 배당 기록에서 낸다. 30% 가 넘으면 잘못된 값으로 본다.
      const pctY = good.summary ? good.summary.dividendYieldPct : null, fromNasdaq = pctY > 0 && pctY < 30 ? pctY / 100 : null;
      const paid = closes.length ? O.trailingYield(good.daily.dividends, closes[closes.length - 1], Date.now() / 1000) : null, paidOk = paid && paid.yield < 0.3;
      const q = fromNasdaq != null ? fromNasdaq : paidOk ? paid.yield : 0;
      const qFrom = fromNasdaq != null ? '나스닥 종목 요약' : paidOk ? paidText(paid) : paid ? '직접 계산한 값이 30%를 넘어 쓰지 않고 0으로 둠' : '받지 못해 0으로 둠';
      envMissing = Object.values(got).some((x) => x == null);
      return { r: rOk ? good.rate : FALLBACK_RATE, rOk, q, qFrom, kept, rv20: O.realizedVol(closes, 20), rv60: O.realizedVol(closes, 60) };
    })());
    // 처음 보여 줄 만기: 일주일 넘게 남은 첫 정규 월 만기(셋째 금요일. 그날이 쉬는 날이면 앞 목요일). 거래가 가장 많이 몰리는 만기다.
    const isMonthly = (e) => { const [y, m, d] = e.split('-').map(Number), wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return wd === 5 ? d >= 15 && d <= 21 : wd === 4 && d >= 14 && d <= 20 && O.isUsMarketHoliday(y, m, d + 1); };
    const pickDefault = (list) => (list.find((x) => x.days >= 7 && isMonthly(x.e)) || list.find((x) => x.days >= 7) || list.find((x) => x.days >= 1) || list[list.length - 1]).e;
    // 모든 만기(등가 근처 행사가): 만기 목록과 만기 구조에 쓴다
    const loadBase = () => {
      if (baseP) return baseP;
      const p = (async () => {
        const [env, near] = await Promise.all([loadEnv(), getNear()]);
        if (!near || !Array.isArray(near.expiries) || !near.expiries.length) throw new Error('이 종목은 받을 수 있는 옵션 만기가 없습니다');
        const today = Date.now() / 1000, quoteTs = O.lastQuoteTs(isNum(near.fetchedAt) ? near.fetchedAt : today);
        const expiries = near.expiries.map((e) => ({ e, days: O.daysToExpiry(e, today) }));
        if (!expiry || !expiries.some((x) => x.e === expiry)) expiry = pickDefault(expiries);
        const term = isNum(near.spot) && near.spot > 0 ? O.termStructure(near.rows, { spot: near.spot, nowSec: quoteTs, todaySec: today, r: env.r, q: env.q, basis: prefs.basis }) : [];
        return { env, near, today, expiries, term };
      })();
      baseP = p; p.catch(() => { if (baseP === p) baseP = null; });
      return p;
    };
    // 고른 만기의 모든 행사가: 나머지 카드가 모두 이것을 쓴다
    const loadModel = () => {
      if (modelP) return modelP;
      const p = (async () => {
        const B = await loadBase().catch((e) => { e.fromBase = true; throw e; });
        const e = expiry, full = await getFull(e), spot = isNum(full.spot) && full.spot > 0 ? full.spot : B.near.spot;
        if (!isNum(spot) || !(spot > 0)) throw new Error('현재가를 받지 못했습니다');
        const rows = (full.rows || []).filter((x) => x && (!x.e || x.e === e));
        if (!rows.length) throw new Error(`${e} 만기의 옵션 시세가 비어 있습니다`);
        const quoteTs = O.lastQuoteTs(isNum(full.fetchedAt) ? full.fetchedAt : B.today), T = O.yearsToExpiry(e, quoteTs), { r, q } = B.env;
        const ref = O.refPrice(rows, { spot, T, r, q, basis: prefs.basis }), chain = O.enrichChain(rows, { spot: ref.price, T, r, q }), sum = O.summarizeExpiry(chain, { spot, T, refErr: ref.err });
        return { ...B, e, full, spot, rows, quoteTs, T, days: O.daysToExpiry(e, B.today), ref, chain, sum, mfv: O.modelFreeVol(rows, { spot, T, r }), atmIndex: sum.atm ? sum.atm.index : O.nearestIndex(chain, spot) };
      })();
      modelP = p; p.catch(() => { if (modelP === p) modelP = null; });
      return p;
    };

    // ---- 카드 채우기. 같은 자료를 여러 카드가 쓰므로 오류는 한 곳(첫 카드)에만 상자로 보이고 나머지는 한 줄로 알린다. "다시 시도"는 모두 다시 불러온다.
    const quiet = () => h('p', { class: 'note' }, '옵션 시세를 받지 못해 비워 두었습니다. 위쪽의 "다시 시도"를 누르면 함께 다시 불러옵니다.');
    const guard = (box, producer, primary) => fill(box, async () => {
      try { return await producer(); } catch (e) { if (primary(e)) { console.error(e); return errorBox(e, () => { retryEnv(); fillAll(); }); } return quiet(); }
    });
    const drawBar = () => guard(el.bar, async () => barRow(await loadBase()), () => true);
    const drawStats = () => guard(el.stats, async () => statsCard(await loadModel()), (e) => !e.fromBase);
    const drawChain = () => guard(el.chain, async () => chainCard(await loadModel()), () => false);
    const drawSmile = () => guard(el.smile, async () => smileCard(await loadModel()), () => false);
    const drawOi = () => guard(el.oi, async () => oiCard(await loadModel()), () => false);
    const drawCalc = () => guard(el.calc, async () => { const M = await loadModel(); return M.e === expiry ? calcCard(M) : null; }, () => false);   // 만기를 잇달아 바꿨을 때 늦게 온 앞 만기의 답이 조합을 옮겨 놓지 않게 한다
    const drawTerm = () => guard(el.term, async () => termCard(await loadBase()), () => false);
    const drawModel = () => { drawStats(); drawChain(); drawSmile(); drawOi(); drawCalc(); };
    function fillAll() { drawBar(); drawModel(); drawTerm(); }
    // 금리·종목 요약·일봉 가운데 못 받은 것이 있으면 다음에 불러올 때 다시 받는다(받은 것은 잠시 저장해 둔 값이 쓰여 요청이 늘지 않는다)
    const retryEnv = () => { if (envMissing) { envP = null; envMissing = false; } };
    const setExpiry = (e) => { if (e === expiry) return; expiry = e; modelP = null; drawBar(); drawModel(); drawTerm(); };
    const setBasis = (v) => { prefs.basis = v; save(); baseP = null; modelP = null; fillAll(); };
    const refresh = async (ev) => {
      const b = ev && ev.currentTarget; if (b) { b.disabled = true; b.textContent = '불러오는 중…'; }
      const e = expiry;
      try {
        const [near, full] = await Promise.all([apiGet('options', { symbol: sym }, { ttl: 120000, force: true }), e ? apiGet('options', { symbol: sym, expiry: e }, { ttl: 120000, force: true }) : null]);
        if (!alive) return;
        if (nearRaw && near && near.fetchedAt === nearRaw.fetchedAt) toast(`조금 전(한국 ${O.koTime(near.fetchedAt)})에 받은 시세를 그대로 보여 줍니다. 3분이 지나면 새로 받습니다.`);
        nearRaw = near; fullRaw.clear(); if (full && e) fullRaw.set(e, full); envP = null;   // 금리·배당·실현 변동성도 새로 받는다. 못 받은 항목은 앞의 값을 쓴다(loadEnv)
      } catch (err) { if (alive) toast(`새 시세를 받지 못했습니다. 이전 값을 그대로 보여 줍니다. (${String((err && err.message) || err).slice(0, 80)})`); }
      if (!alive) return;
      retryEnv(); baseP = null; modelP = null; fillAll();
    };

    // ---- 1. 머리: 만기 고르기, 새로 고침
    function barRow(B) {
      return h('div', { class: 'row' },
        field('만기', select(B.expiries.map((x) => [x.e, `${x.e} · ${x.days === 0 ? '오늘 만기' : x.days < 0 ? '지남' : `${x.days}일 남음`}`]), expiry, (v) => setExpiry(v), { 'aria-label': '만기 고르기' })),
        h('button', { class: 'btn sm', type: 'button', style: { alignSelf: 'flex-end' }, title: '옵션 시세를 다시 받습니다. 3분 안에는 조금 전에 받은 시세가 그대로 나옵니다', onclick: refresh }, '새로 고침'),
        h('span', { class: 'note', style: { alignSelf: 'flex-end' } }, `만기 ${B.expiries.length}개 · 받은 시각 한국 ${O.koTime(B.near.fetchedAt)} · ${B.near.source || '나스닥 공개 옵션 시세'}`));
    }

    // ---- 1. 통계 칸
    function statsCard(M) {
      const { sum, spot, env, ref, T, mfv } = M, a = sum.atm, asOf = M.full.asOf || '', asOfKo = O.asOfKo(asOf), asOfTs = O.parseAsOf(asOf), staleLabel = asOfTs != null && M.quoteTs - asOfTs > 20 * 3600;
      sub.textContent = `${who} · ${M.full.assetClass === 'etf' ? 'ETF' : '주식'} · 현재가 ${fmt.price(spot)}${asOfKo ? ` · ${asOfKo}` : ''} · 지연 시세이며 사거나 팔라는 뜻이 아닙니다.`;
      const faint = (t) => h('span', { class: 'muted' }, t);
      const ivOne = (type, v) => `${type === 'call' ? '콜' : '풋'} ${a.used.includes(type) ? fmt.pct(v, 1) : v == null ? '값 없음' : '호가가 나빠 뺌'}`;
      const closeAt = O.koTime(O.expiryTs(M.e), 'us'), [ey, em, ed] = M.e.split('-').map(Number), early = O.usCloseMinutes(ey, em, ed) < 960;
      const mpGap = isNum(sum.maxPain) ? sum.maxPain / spot - 1 : null;
      return [
        h('div', { class: 'row' }, h('span', { class: 'b' }, `현재가 ${fmt.price(spot)}`), h('span', { class: 'muted' }, `출처가 적은 시각: ${asOfKo || '없음'}`),
          h('span', { class: 'muted' }, `고른 만기 ${M.e} · ${M.days === 0 ? '오늘 만기' : M.days < 0 ? '지남' : `${M.days}일 남음`}`)),
        h('div', { class: 'stats' },
          stat('등가 내재 변동성', a && a.reliable ? fmt.pct(a.iv, 1) : faint('-'), !a ? '호가가 없어 계산하지 못함' : a.reliable ? `행사가 ${kText(a.k)} · ${ivOne('call', a.callIv)} · ${ivOne('put', a.putIv)}` : `${DOUBT[a.why]} · 참고 ${fmt.pct(a.iv, 1)}${ptText(a.band)}`),
          stat(NAME.straddle, a && a.moveReliable ? pm(sum.moveStraddle) : faint('-'), !a || a.straddle == null ? '콜과 풋 값이 다 있지 않음' : a.moveReliable ? `현재가의 ${pmPct(sum.moveStraddlePct)}` : `${DOUBT[a.moveWhy]} · 참고 ${a.straddleLow != null ? `${fmt.num(a.straddleLow, 2)}~${fmt.num(a.straddleHigh, 2)}` : fmt.num(a.straddle, 2)}`, TIP2.straddle),
          stat(NAME.sigma, a && a.reliable ? pm(sum.moveSigma) : faint('-'), !a ? '변동성을 내지 못함' : a.reliable ? `현재가의 ${pmPct(sum.moveSigmaPct)}` : `${DOUBT[a.why]} · 참고 ${pm(sum.moveSigma)}`, TIP2.sigma),
          stat('풋/콜 비율(거래량)', fmt.num(sum.pcrVol, 2), `풋 ${fmt.int(sum.putVol)} ÷ 콜 ${fmt.int(sum.callVol)}`),
          stat('풋/콜 비율(미결제약정)', fmt.num(sum.pcrOi, 2), '풋 ÷ 콜'),
          stat('맥스 페인', isNum(sum.maxPain) ? kText(sum.maxPain) : '-', isNum(mpGap) ? `현재가 대비 ${fmt.spct(mpGap, 1)}` : '미결제약정이 없음'),
          stat('콜 미결제약정', fmt.int(sum.callOi), `거래량(마지막 거래일) ${fmt.int(sum.callVol)}`),
          stat('풋 미결제약정', fmt.int(sum.putOi), `거래량(마지막 거래일) ${fmt.int(sum.putVol)}`),
          stat('변동성 지수 방식', mfv && mfv.reliable ? fmt.pct(mfv.vol, 1) : faint('-'), !mfv ? '쓸 호가가 모자람' : mfv.reliable ? `외가격 옵션 ${mfv.strikes}개로 계산` : `${DOUBT.wide} · 참고 ${fmt.pct(mfv.vol, 1)}`),
          stat('실현 변동성(20일)', fmt.pct(env.rv20, 1), `60일 ${fmt.pct(env.rv60, 1)} · 실제로 움직인 크기`)),
        h('div', { class: 'row' }, h('span', { class: 'muted' }, '계산 기준 가격'), segmented([['parity', '옵션 호가에 맞춘 값'], ['spot', '표시된 현재가']], prefs.basis, (v) => setBasis(v), '계산 기준 가격'),
          h('span', { class: 'note' }, ref.implied != null ? `옵션 호가에서 거꾸로 낸 값 ${fmt.num(ref.implied, 2)}${ref.err > 0.005 * spot ? ` ±${fmt.num(ref.err, 2)}` : ''} (표시된 현재가와 ${fmt.spct(ref.gap, 2)})${ref.err > 0.005 * spot ? '. ±는 호가 폭이 넓어 틀릴 수 있는 크기입니다' : ''}` : '옵션 호가에서 값을 낼 수 없어 표시된 현재가를 씁니다')),
        M.days <= 0 ? warn('오늘이 만기이거나 이미 지난 옵션입니다. 남은 시간이 거의 없어 내재 변동성과 그리스 값이 크게 튈 수 있습니다. 남은 시간은 적어도 1시간으로 계산합니다.') : null,
        staleLabel ? warn(`출처가 적어 준 시각(${asOfKo})이 마지막 거래일보다 앞섭니다. 날짜 표기만 늦은 것일 수 있으니, 현재가가 옵션 호가와 맞는지는 "옵션 호가에서 거꾸로 낸 값"과 견줘 보세요.`) : null,
        ref.gap != null && Math.abs(ref.gap) > 0.005 ? warn(`표시된 현재가와 옵션 호가에서 거꾸로 낸 값이 ${fmt.pct(Math.abs(ref.gap), 2)} 벌어져 있습니다. 두 값이 찍힌 시각이 다르거나, 호가 폭이 넓거나, 만기 전에 배당이 끼어 있을 때 생깁니다.`) : null,
        a && !a.nearest ? note(`현재가에 가장 가까운 행사가에 쓸 만한 호가가 없어 옆 행사가(${kText(a.k)})를 등가로 썼습니다.`) : null,
        a && !(a.reliable && a.moveReliable) ? warn(`값 대신 '-'를 적은 변동성과 변동 폭은 믿기 어려워 비워 둔 것입니다. 등가 옵션의 호가 폭이 중간값의 ${spreadMax}를 넘거나, 양쪽 호가가 다 있지 않거나, 콜과 풋 가운데 한쪽만 쓸 수 있는데 계산 기준 가격이 불확실하거나, 행사가가 현재가와 멀 때입니다. '참고'는 그 호가로 그대로 계산한 값입니다.`) : null,
        note('등가는 현재가에 가장 가까운 행사가이고, 내재 변동성은 옵션 값에 담긴 1년 기준의 변동성입니다.'),
        note(`두 변동 폭은 만기(${M.e})까지 주가가 위나 아래로 얼마나 움직일지를 옵션 값에서 읽은 것입니다. 1표준편차는 정규분포라면 세 번에 두 번쯤 그 안에서 끝나는 폭이고, 콜+풋 값은 움직임 크기의 평균에 가까워 보통 그 80%쯤으로 작게 나옵니다. 방향은 알려 주지 않고, 맞는다는 보장도 없습니다.`),
        note('풋/콜 비율은 풋 수량을 콜 수량으로 나눈 값입니다. 맥스 페인은 주가가 그 값에서 만기를 맞으면 옵션을 가진 쪽 전체가 받는 돈이 가장 적어지는 행사가입니다. 주가가 그리로 간다는 뜻은 아닙니다. 변동성 지수 방식은 VIX를 계산하는 방법을 이 만기 하나에 적용한 값입니다. 외가격 옵션(지금 행사하면 돈이 되지 않는 옵션)의 값을 행사가 전체에 걸쳐 모읍니다.'),
        note(`계산에 쓴 값: 무위험 금리 ${fmt.pct(env.r, 2)}(${env.rOk ? '미국 3개월 국채 금리' : '금리를 받지 못해 4%로 둠'}), 배당 수익률 ${fmt.pct(env.q, 2)}(${env.qFrom}).${env.kept.length ? ` 이번에 새로 받지 못해 앞서 받은 값을 쓰는 것: ${env.kept.join(', ')}.` : ''}`),
        note(`남은 기간: ${fmt.num(T * 365, 1)}일. 옵션 호가가 찍힌 때부터 만기일 장이 닫는 뉴욕 ${closeAt}까지 셉니다.${early ? ' 이날은 미국 장이 일찍 닫습니다.' : ''} 호가가 찍힌 때는 ${O.bothTimes(M.quoteTs)}로 추정했습니다.`),
      ];
    }

    // ---- 2. 옵션 체인 표
    function chainCard(M) {
      const { chain, spot, atmIndex } = M, more = !!prefs.more, all = !!prefs.all;
      const lo = all ? 0 : Math.max(0, atmIndex - AROUND), hi = all ? chain.length - 1 : Math.min(chain.length - 1, atmIndex + AROUND), rows = chain.slice(lo, hi + 1);
      const cols = [['체결가', TIPS.last], ['매수호가', TIPS.bid], ['매도호가', TIPS.ask], ['내재 변동성', TIPS.iv], ['델타', TIPS.delta], ...(more ? [['감마', TIPS.gamma], ['세타', TIPS.theta], ['베가', TIPS.vega]] : []), ['거래량', TIPS.vol], ['미결제약정', TIPS.oi]];
      const side = (s, shaded) => {
        const st = shaded ? { background: 'var(--surface-2)' } : null, viaLast = s.iv != null && s.src === 'last', dim = s.iv != null && !quoted(s);
        const why = dim ? whyDim(s) : null;
        const td = (text, title = null, faint = false) => h('td', { class: `r${faint ? ' muted' : ''}`, style: st, title }, text);
        return [td(fmt.num(s.last, 2)), td(fmt.num(s.bid, 2)), td(fmt.num(s.ask, 2)), td(s.iv == null ? '-' : `${fmt.pct(s.iv, 1)}${viaLast ? '*' : ''}`, why, dim), td(fmt.num(s.delta, 2), why, dim),
          ...(more ? [td(fmt.num(s.gamma, 4), why, dim), td(fmt.num(s.theta, 3), why, dim), td(fmt.num(s.vega, 3), why, dim)] : []), td(fmt.int(s.vol)), td(fmt.int(s.oi))];
      };
      let atmTr = null;
      const body = rows.map((x, i) => {
        const isAtm = lo + i === atmIndex;
        const tr = h('tr', { class: isAtm ? 'sel' : '' }, side(x.c, !isAtm && x.k < spot),
          h('td', { class: 'c b', style: { borderLeft: '1px solid var(--border)', borderRight: '1px solid var(--border)' }, title: !isAtm ? null : M.sum.atm && !M.sum.atm.nearest ? '등가로 쓴 행사가. 현재가에 더 가까운 행사가에는 쓸 만한 호가가 없습니다' : '현재가에 가장 가까운 행사가(등가)' }, kText(x.k)), side(x.p, !isAtm && x.k > spot));
        if (isAtm) atmTr = tr;
        return tr;
      });
      const tr1 = h('tr', null, h('th', { class: 'c', colspan: cols.length }, '콜 (정한 값에 살 권리)'), h('th', { class: 'c' }, ''), h('th', { class: 'c', colspan: cols.length }, '풋 (정한 값에 팔 권리)'));
      const tr2 = h('tr', null, cols.map(([l, t]) => h('th', { class: 'r', title: t }, l)), h('th', { class: 'c', title: '옵션을 행사할 때 사고파는 값' }, '행사가'), cols.map(([l, t]) => h('th', { class: 'r', title: t }, l)));
      const box = h('div', { class: 'tbl-wrap', style: all ? { maxHeight: '520px' } : null }, h('table', { class: 'tbl', style: { fontSize: '12px' } }, h('thead', null, tr1, tr2), h('tbody', null, body)));
      requestAnimationFrame(() => {   // 머리글 두 줄이 겹치지 않게 둘째 줄을 첫 줄 높이만큼 내리고, 모든 행사가를 볼 때는 등가 줄이 보이게 옮긴다
        const hh = tr1.offsetHeight; if (!hh) return;
        for (const th of tr2.children) th.style.top = `${hh}px`;
        if (all && atmTr) box.scrollTop = Math.max(0, atmTr.offsetTop - box.clientHeight / 2);
      });
      return [
        h('div', { class: 'row' }, checkbox('모든 행사가 보기', all, (v) => { prefs.all = v; save(); drawChain(); }), checkbox('감마·세타·베가도 보기', more, (v) => { prefs.more = v; save(); drawChain(); }),
          h('span', { class: 'note' }, `행사가 ${chain.length}개 가운데 ${rows.length}개${all ? '' : ` (등가 위아래 ${AROUND}개씩)`}`)),
        box,
        note('짙게 칠한 줄이 등가이고, 옅게 칠한 칸은 내가격(지금 행사하면 돈이 되는 쪽)입니다. 값은 1주 기준이며 1계약은 100주입니다.'),
        note('흐리게 적힌 내재 변동성과 그리스 값은 호가 폭이 넓거나 호가가 모자라 믿기 어려운 값입니다(깊은 내가격에서 흔함). 뒤에 *가 붙은 것은 매수·매도호가가 다 있지 않아 마지막 체결가로 계산한 값입니다. 그 체결가가 남아 있는 호가를 벗어나면 호가로 바꿔 씁니다. 머리글이나 흐린 값에 마우스를 올리면 설명이 나옵니다.'),
      ];
    }

    // ---- 3. 변동성 미소
    function smileCard(M) {
      const { chain, spot, sum, T } = M, [lo, hi] = O.strikeWindow(spot, sum.atm ? sum.atm.iv : null, T, { width: 3, minPct: 0.08 });
      const rows = chain.filter((x) => x.k >= lo && x.k <= hi && (quoted(x.c) || quoted(x.p)));
      if (rows.length < 3) return note('믿을 만한 호가가 있는 행사가가 모자라 그릴 수 없습니다.');
      return [
        sum.atm && sum.atm.refBand > 0.03 ? warn(`옵션 호가 폭이 넓어 계산 기준 가격이 ±${fmt.num(M.ref.err, 2)}만큼 불확실합니다. 콜과 풋 선의 높이가 실제와 다를 수 있습니다(등가에서 ±${fmt.num(sum.atm.refBand * 100, 1)}%p쯤).`) : null,
        xyPlot({ series: [{ name: '콜', type: 'line', color: '--s1', x: rows.map((x) => x.k), y: rows.map((x) => (quoted(x.c) ? x.c.iv : null)) }, { name: '풋', type: 'line', color: '--s2', x: rows.map((x) => x.k), y: rows.map((x) => (quoted(x.p) ? x.p.iv : null)) }],
          xType: 'linear', yFormat: (v) => fmt.pct(v, 1), xTip: (v) => `행사가 ${kText(v)}`, vlines: [{ x: spot, label: `현재가 ${fmt.price(spot)}` }], xLabel: '행사가', yLabel: '내재 변동성', height: 260, title: `${sym} ${M.e} 변동성 미소` }),
        note(`가로는 행사가, 세로는 그 행사가의 옵션 값에 담긴 변동성입니다. 주식 옵션은 보통 낮은 행사가 쪽이 더 높습니다(떨어질 때를 대비하는 풋이 비싸기 때문). 양쪽 호가가 다 있고 호가 폭이 좁아 믿을 만한 값만(호가 폭에서 오는 불확실성 3%p 이하), 행사가 ${kText(Math.round(lo))} ~ ${kText(Math.round(hi))} 사이를 그렸습니다.`),
      ];
    }

    // ---- 4. 행사가별 미결제약정·거래량
    function oiCard(M) {
      const { chain, spot, sum, T, atmIndex } = M, [lo, hi] = O.strikeWindow(spot, sum.atm ? sum.atm.iv : null, T, { width: 3, minPct: 0.1 });
      const rows = chain.filter((x, i) => x.k >= lo && x.k <= hi && Math.abs(i - atmIndex) <= 30);
      if (rows.length < 2) return note('그릴 행사가가 모자랍니다.');
      const ks = rows.map((x) => x.k), cats = ks.map(kText);
      const pos = (v) => { if (!isNum(v) || v < ks[0] || v > ks[ks.length - 1]) return null; for (let i = 1; i < ks.length; i++) if (v <= ks[i]) return i - 1 + (v - ks[i - 1]) / (ks[i] - ks[i - 1]); return ks.length - 1; };
      const pSpot = pos(spot), pPain = pos(sum.maxPain), close = pSpot != null && pPain != null && Math.abs(pSpot - pPain) < ks.length * 0.22;
      const vlines = [pSpot != null ? { x: pSpot, label: close ? '' : `현재가 ${fmt.price(spot)}` } : null,
        pPain != null ? { x: pPain, color: '--s3', label: close ? `맥스 페인 ${kText(sum.maxPain)} · 현재가 ${fmt.price(spot)}` : `맥스 페인 ${kText(sum.maxPain)}` } : null].filter(Boolean);
      const series = (mode) => [{ name: '콜', type: 'bar', color: '--s1', y: rows.map((x) => (mode === 'vol' ? x.c.vol : x.c.oi)) }, { name: '풋', type: 'bar', color: '--s2', y: rows.map((x) => (mode === 'vol' ? x.p.vol : x.p.oi)) }];
      const label = (mode) => (mode === 'vol' ? '거래량(마지막 거래일, 계약)' : '미결제약정(계약)');
      const plot = xyPlot({ series: series(prefs.oi), xType: 'category', categories: cats, vlines, xLabel: '행사가', yLabel: label(prefs.oi), height: 260, title: `${sym} ${M.e} 행사가별 미결제약정과 거래량` });
      const top = (get) => { let best = null; for (const x of chain) { const v = get(x); if (isNum(v) && v > 0 && (!best || v > best.v)) best = { k: x.k, v }; } return best; };
      const tc = top((x) => x.c.oi), tp = top((x) => x.p.oi);
      return [
        h('div', { class: 'row' }, segmented([['oi', '미결제약정'], ['vol', '거래량(마지막 거래일)']], prefs.oi, (v) => { prefs.oi = v; save(); plot.update({ series: series(v), yLabel: label(v) }); }, '막대로 그릴 값')),
        plot,
        note(`미결제약정이 가장 많은 행사가: 콜 ${tc ? `${kText(tc.k)} (${fmt.int(tc.v)}계약)` : '-'}, 풋 ${tp ? `${kText(tp.k)} (${fmt.int(tp.v)}계약)` : '-'}. ${isNum(sum.maxPain) ? `맥스 페인은 ${kText(sum.maxPain)}${pPain == null ? ' (그림 범위 밖)' : ''}입니다. ` : ''}현재가 가까운 행사가 ${rows.length}개만 그렸고, 가로 간격은 행사가 순서대로 같게 두었습니다. 전체는 위의 체인 표에서 볼 수 있습니다.`),
      ];
    }

    // ---- 5. 만기 구조 (모든 만기의 등가 근처 행사가로 계산)
    function termCard(B) {
      const rows = B.term;
      if (!rows.length) return note('만기별 값을 낼 자료가 없습니다.');
      const sel = rows.findIndex((x) => x.expiry === expiry), rv = B.env.rv20;
      // 실현 변동성은 그림 안 글씨 대신 점선 하나로 그려 범례에 넣는다(고른 만기 글씨와 겹치지 않게)
      // 믿기 어려운 만기는 선에서 빼고 흐린 점으로만 둔다. 앞뒤가 빠져 홀로 남은 믿을 만한 만기는 선이 되지 못하므로 점을 찍는다.
      const good = rows.map((x) => x.iv != null && x.days >= 1 && x.reliable), doubt = rows.map((x) => x.iv != null && x.days >= 1 && !x.reliable), nDoubt = doubt.filter(Boolean).length, nAll = nDoubt + good.filter(Boolean).length;
      const dots = (on, tip) => rows.map((x, i) => (on[i] ? { x: i, y: x.iv, label: `${dayLabel(x.days)} (${x.expiry})`, tip: tip(x) } : null)).filter(Boolean);
      const alone = good.map((v, i) => v && !good[i - 1] && !good[i + 1]);
      const lines = [{ name: '등가 내재 변동성', type: 'line', color: '--s1', y: rows.map((x, i) => (good[i] ? x.iv : null)) },
        ...(alone.some(Boolean) ? [{ name: '등가 내재 변동성', type: 'scatter', color: '--s1', r: 4, labels: false, noLegend: true, points: dots(alone, () => '') }] : []),
        ...(nDoubt ? [{ name: '믿기 어려운 값', type: 'scatter', color: '--text-3', r: 4, labels: false, points: dots(doubt, (x) => `${DOUBT[x.why]}${ptText(x.band)}`) }] : []),
        ...(isNum(rv) ? [{ name: '최근 20일 실현 변동성', type: 'line', color: '--s3', dash: [4, 4], width: 1.5, y: rows.map(() => rv) }] : [])];
      // 오늘 만기(또는 지난 만기)는 호가가 멀쩡해도 남은 시간이 거의 없어 믿기 어려운 값으로 친다
      const unsure = (x, ok, why, text) => (text === '-' ? '-' : ok && x.days >= 1 ? text : h('span', { class: 'muted', title: x.days < 1 ? '남은 시간이 거의 없어 믿기 어려움' : DOUBT[why] }, `(${text})`));
      const today = rows.some((x) => x.days < 1);
      return h('div', { class: 'grid g2' },
        h('div', { class: 'col' },
          xyPlot({ series: lines, xType: 'category', categories: rows.map((x) => dayLabel(x.days)), yFormat: (v) => fmt.pct(v, 1),
            vlines: sel >= 0 ? [{ x: sel, label: `고른 만기 ${rows[sel].expiry}` }] : [],
            tipExtra: (i) => (rows[i] ? `만기 ${rows[i].expiry}${doubt[i] ? ` · ${DOUBT[rows[i].why]}` : ''}` : ''), xLabel: '만기까지 남은 일수', yLabel: '변동성(1년 기준)', height: 260, legend: true, table: false, title: `${sym} 만기 구조` }),   // 그림의 표는 점(믿기 어려운 값)을 담지 못한다. 같은 값이 모두 옆의 표에 있어 따로 두지 않는다
          nDoubt ? note(h('b', null, `${today ? '오늘 만기를 뺀 ' : '만기 '}${nAll}개 중 믿을 만한 것은 ${nAll - nDoubt}개입니다. `), '호가 폭이 넓거나 호가가 모자란 만기는 선에서 빼고 흐린 점으로만 찍었습니다.') : null,
          note(`만기가 가까운 쪽이 더 높으면 시장이 당장의 움직임(실적 발표 같은 일)을 크게 본다는 뜻이고, 먼 쪽이 더 높으면 보통 때의 모양입니다.${isNum(rv) ? ' 점선은 최근 20일 동안 실제로 움직인 크기(실현 변동성)로, 옵션 값에 담긴 변동성과 견줘 보라고 그렸습니다.' : ''} 오늘 만기인 옵션은 값이 튀어 선에서 뺐습니다. 가로 간격은 만기 순서대로 같게 두었습니다.`)),
        h('div', { class: 'col' },
          small(table({ columns: [
            { key: 'expiry', label: '만기' },
            { key: 'days', label: '남은 일수', align: 'r', render: (x) => dayLabel(x.days) },
            { key: 'iv', label: '등가 변동성', align: 'r', title: '현재가에 가장 가까운 행사가의 콜·풋 내재 변동성 평균', render: (x) => unsure(x, x.reliable, x.why, x.iv == null ? '-' : fmt.pct(x.iv, 1)) },
            { key: 'mv', label: NAME.straddle, align: 'r', title: TIP2.straddle, render: (x) => unsure(x, x.moveReliable, x.moveWhy, x.straddle == null ? '-' : `${pm(x.straddle)} · ${pmPct(x.straddlePct)}`) },
            { key: 'sd', label: NAME.sigma, align: 'r', title: TIP2.sigma, render: (x) => unsure(x, x.reliable, x.why, x.sigmaMove == null ? '-' : `${pm(x.sigmaMove)} · ${pmPct(x.sigmaMovePct)}`) },
          ], rows, onRow: (x) => setExpiry(x.expiry), rowClass: (x) => (x.expiry === expiry ? 'sel' : ''), maxHeight: 300 })),
          note(`줄을 누르면 그 만기로 바뀝니다.${rows.some((x) => (x.iv != null && (!x.reliable || x.days < 1)) || (x.straddle != null && (!x.moveReliable || x.days < 1))) ? ' 괄호에 넣어 흐리게 적은 것은 믿기 어려운 값입니다.' : ''} 이 표는 만기마다 현재가 가까운 행사가 몇 개만 받아 계산한 것이라, 위의 통계 칸(그 만기의 모든 행사가로 계산)과 값이 조금 다를 수 있습니다.${today ? ' 오늘 만기인 줄은 남은 시간이 거의 없어(적어도 1시간으로 계산) 호가와 관계없이 괄호에 넣었습니다.' : ''}`)));
    }

    // ---- 6. 손익 계산기
    function calcCard(M) {
      const { chain, spot } = M, strikes = chain.map((x) => x.k), byK = new Map(chain.map((x) => [x.k, x]));
      if (!strikes.length) return note('행사가가 없습니다.');
      // 프리미엄 자동 채움: 호가 중간값. 호가가 모자라면 체결가(오래된 값일 수 있어 그렇게 적는다), 그것도 없으면 0 으로 두고 직접 넣게 한다. 주식은 매입가(strike)를 현재가로 채운다.
      // auto: 우리가 채운 값인가(직접 고친 값은 시세를 다시 받아도 그대로 둔다).
      const quote = (type, k) => { const x = byK.get(k), s = x ? (type === 'call' ? x.c : x.p) : null; return s && s.mid != null && s.mid > 0 ? { p: Math.round(s.mid * 1000) / 1000, src: s.src, capped: s.capped } : null; };
      const refill = (g) => {
        g.auto = true;
        if (g.type === 'stock') { g.strike = Math.round(spot * 10000) / 10000; g.premium = 0; g.hint = null; return g; }
        const v = quote(g.type, g.strike); g.premium = v ? v.p : 0;
        g.hint = !v ? '호가가 없어 직접 넣어야 합니다' : v.src === 'mid' ? null : v.capped ? `마지막 체결가가 오래돼 ${v.capped === 'ask' ? '매도' : '매수'}호가를 넣었습니다` : '호가가 모자라 마지막 체결가를 넣었습니다(오래된 값일 수 있음)';
        return g;
      };
      const atmK = strikes[Math.max(0, M.atmIndex)], step = (k, n) => strikes[Math.max(0, Math.min(strikes.length - 1, strikes.indexOf(k) + n))];
      const mk = (side, type, k, qty = 1) => refill({ side, type, strike: k, qty, premium: 0, hint: null }), stock = () => mk('buy', 'stock', spot);
      const presets = [
        ['콜 1개 매수', () => [mk('buy', 'call', atmK)]],
        ['풋 1개 매수', () => [mk('buy', 'put', atmK)]],
        ['스트래들(콜+풋 매수)', () => [mk('buy', 'call', atmK), mk('buy', 'put', atmK)]],
        ['콜 스프레드', () => [mk('buy', 'call', atmK), mk('sell', 'call', step(atmK, 2))]],
        ['아이언 콘도르', () => [mk('buy', 'put', step(atmK, -4)), mk('sell', 'put', step(atmK, -2)), mk('sell', 'call', step(atmK, 2)), mk('buy', 'call', step(atmK, 4))]],
        ['커버드 콜(주식+콜 매도)', () => [stock(), mk('sell', 'call', step(atmK, 2))]],
        ['보호 풋(주식+풋 매수)', () => [stock(), mk('buy', 'put', step(atmK, -2))]],
        ['칼라(주식+풋 매수+콜 매도)', () => [stock(), mk('buy', 'put', step(atmK, -2)), mk('sell', 'call', step(atmK, 2))]],
      ];
      // 만기를 바꾸거나 새 시세에 그 행사가가 없으면: 손댄 조합은 새 만기의 행사가로 옮기고 프리미엄을 다시 채운다(주식 줄과 직접 넣은 매입가는 그대로). 손대지 않은 처음 예시는 새 만기의 등가로 다시 만든다.
      const same = calc && calc.e === M.e && calc.legs.every((g) => g.type === 'stock' || byK.has(g.strike));
      if (!calc || (!same && !calc.mine)) calc = { e: M.e, legs: presets[0][1](), mine: false, moved: null };
      else if (same) for (const g of calc.legs) {
        const v = g.type === 'stock' ? null : quote(g.type, g.strike);
        if (g.type === 'stock') { if (g.auto) refill(g); }
        else if (g.auto) { if (v || !(g.premium > 0)) refill(g); else g.hint = '새 호가가 없어 앞서 채운 값을 그대로 두었습니다'; }
        else g.hint = v && v.p !== g.premium ? `직접 넣은 값입니다. 지금 ${v.src === 'mid' ? '호가 중간값' : v.capped ? '남은 호가' : '마지막 체결가'}은 ${fmt.num(v.p, v.p * 100 % 1 ? 3 : 2)}` : null;
      }
      else {
        const opts = calc.legs.filter((g) => g.type !== 'stock'), to = O.moveStrikes(opts.map((g) => g.strike), strikes), shifted = opts.some((g) => to.get(g.strike) !== g.strike);
        for (const g of calc.legs) { if (g.type !== 'stock') { g.strike = to.get(g.strike); refill(g); } else if (g.auto) refill(g); }
        calc.e = M.e; calc.moved = opts.length ? `조합을 ${M.e} 만기로 옮기고 프리미엄을 이 만기의 값으로 다시 채웠습니다.${shifted ? ' 같은 행사가가 없는 옵션은 가까운 행사가로 바꿨습니다.' : ''}` : null;
      }
      const legsEl = h('div', { class: 'col' }), statsEl = h('div', { class: 'stats' }), oddEl = h('div');
      const touched = () => { calc.mine = true; calc.moved = null; };
      // 만기 전 손익(점선): 옵션마다 넣은 프리미엄에서 푼 변동성이 그대로라고 보고 호가가 찍힌 때의 값을 다시 매긴다. 프리미엄에서 변동성을 풀 수 없는 옵션이 하나라도 있으면 그리지 않는다.
      const before = (legs, xs) => {
        const { T, ref, env: { r, q } } = M, L = legs.map((g) => (g.type === 'stock' ? g : { ...g, iv: O.quoteIv(g.type, g.premium, ref.price, g.strike, T, r, q) }));
        if (!L.some((g) => g.type !== 'stock') || L.some((g) => g.type !== 'stock' && g.iv == null)) return null;
        return xs.map((x) => (x > 0 ? O.payoffBefore(L, x, { T, r, q, scale: ref.price / spot }) : null));
      };
      const lines = (P) => {
        const x = P ? P.curve.map((p) => p.x) : [], now = P ? before(P.legs, x) : null;
        return [{ name: '만기 손익', type: 'area', color: '--s1', x, y: P ? P.curve.map((p) => p.y) : [] }, ...(now ? [{ name: '지금 이 주가가 된다면(근삿값)', type: 'line', color: '--s3', dash: [4, 4], width: 1.5, x, y: now }] : [])];
      };
      const plot = xyPlot({ series: lines(null), xType: 'linear', xTip: (v) => `주가 ${fmt.num(v, 2)}`, hlines: [{ y: 0, label: '손익 0', dash: false }], vlines: [{ x: spot, label: `현재가 ${fmt.price(spot)}` }],
        xLabel: '주가', yLabel: '손익(달러)', height: 260, legend: true, title: `${sym} ${M.e} 만기 손익` });
      const drawOut = () => {
        const P = O.payoffProfile(calc.legs, { spot });
        plot.update({ series: lines(P) });
        mount(oddEl);
        if (!P) { mount(statsEl, stat('손익', '-', '옵션이나 주식을 하나 이상 넣으세요')); return; }
        const be = P.breakevens, up = P.slopeRight > 0 ? '주가가 오를수록 커짐' : null, down = P.slopeRight < 0 ? '주가가 오를수록 커짐' : null, withStock = P.legs.some((g) => g.type === 'stock'), ends = O.payoffEnds(P);
        mount(statsEl,
          stat(P.netDebit >= 0 ? '처음에 내는 돈' : '처음에 받는 돈', fmt.num(Math.abs(P.netDebit), 2), withStock ? '주식 값 + 프리미엄 합계 × 100주' : '프리미엄 합계 × 100주'),
          stat('손익분기점', be.length ? be.map((v) => fmt.num(v, 2)).join(' · ') : '없음', be.length ? `현재가 대비 ${be.map((v) => fmt.spct(v / spot - 1, 1)).join(' · ')}` : '만기 손익이 0을 지나지 않음'),
          ends.noProfit ? stat('최대 이익', '이익 없음', ends.noProfit === 'zero' ? '가장 나을 때 손익이 0' : `가장 나을 때도 손실 ${fmt.num(P.maxProfit, 2)}`) : stat('최대 이익', P.maxProfit === Infinity ? '제한 없음' : fmt.num(P.maxProfit, 2), up),
          ends.noLoss ? stat('최대 손실', '손실 없음', ends.noLoss === 'zero' ? '가장 나쁠 때 손익이 0' : `가장 적을 때도 이익 ${fmt.num(P.maxLoss, 2)}`) : stat('최대 손실', P.maxLoss === -Infinity ? '제한 없음' : fmt.num(P.maxLoss, 2), down),
          stat('주가가 그대로면', fmt.num(P.atSpot, 2), `만기에 ${fmt.price(spot)}일 때`));
        // 우리가 호가로 채운 값뿐인데 언제나 이익이거나 언제나 손실이면 호가끼리 맞지 않는 것이다(장이 끝난 뒤의 넓은 호가에서 흔하다)
        if ((ends.noLoss === 'gain' || ends.noProfit === 'loss') && calc.legs.every((g) => g.auto)) mount(oddEl, warn(`주가가 어디로 가든 ${ends.noLoss ? '이익으로' : '손실로'} 나왔습니다. 자동으로 채운 호가가 넓거나 오래돼 서로 맞지 않을 때 생기는 일입니다.${withStock ? ' 주식을 산 돈의 이자를 셈에 넣지 않아서일 수도 있습니다.' : ''} 실제로 이 값에 모두 체결된다고 보기 어렵습니다.`));
      };
      // 숫자 칸: 바꿀 때마다 실제로 쓰는 값(반올림하고 범위를 넘으면 자른 값, 비우면 앞의 값)을 칸에 되적는다. 칸에 적힌 값과 셈에 쓴 값이 다르지 않게.
      const numBox = (get, set, opts) => { const el2 = numInput(get(), set, opts); el2.addEventListener('change', () => { el2.value = String(get()); }); return el2; };
      const drawLegs = () => { const names = O.legNames(calc.legs); mount(legsEl, calc.moved ? note(calc.moved) : null, calc.legs.map((g, i) => {
        // 값을 직접 고치면 안내를 감춘다. 자리는 남긴다: 줄이 줄어들면 그 순간 누르던 아래쪽 단추가 움직여 누른 것이 먹지 않는다
        const hintEl = g.hint ? h('span', null, g.hint) : null, isStock = g.type === 'stock', own = () => { g.auto = false; g.hint = null; if (hintEl) hintEl.style.visibility = 'hidden'; drawOut(); };
        return h('div', { class: 'row', role: 'group', 'aria-label': names[i] },
          h('span', { class: 'muted', style: { alignSelf: 'flex-end', minWidth: '44px', paddingBottom: '6px' } }, names[i]),
          field('매수/매도', select([['buy', '매수'], ['sell', '매도']], g.side, (v) => { g.side = v; if (isStock) redraw(); else drawOut(); })),
          field('종류', select([['call', '콜'], ['put', '풋'], ['stock', '주식']], g.type, (v) => { if (isStock) g.strike = atmK; g.type = v; refill(g); redraw(); })),
          isStock ? field(g.side === 'sell' ? '판 값(1주당)' : '매입가(1주당)', numBox(() => g.strike, (v) => { g.strike = Math.max(0.01, v); own(); }, { min: 0.01, step: 0.01, width: 90 }))
            : field('행사가', select(strikes.map((k) => [k, kText(k)]), g.strike, (v) => { g.strike = Number(v); refill(g); redraw(); })),
          field(isStock ? '수량(100주 묶음)' : '수량(계약)', numBox(() => g.qty, (v) => { g.qty = Math.max(1, Math.min(1000, Math.round(v))); drawOut(); }, { min: 1, max: 1000, step: 1, width: 70 })),
          isStock ? null : field('프리미엄(1주당)', numBox(() => g.premium, (v) => { g.premium = Math.max(0, v); own(); }, { min: 0, step: 0.01, width: 90 }), hintEl),
          h('button', { class: 'btn sm ghost', type: 'button', style: { alignSelf: 'flex-end' }, 'aria-label': `${names[i]} 빼기`, disabled: calc.legs.length <= 1, onclick: () => { calc.legs.splice(i, 1); redraw(); } }, '빼기'));
      }),
        h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', disabled: calc.legs.length >= MAX_LEGS, onclick: () => { if (calc.legs.length < MAX_LEGS) { calc.legs.push(mk('buy', 'call', atmK)); redraw(); } } }, '옵션 추가'),
          h('span', { class: 'note' }, `${calc.legs.length}/${MAX_LEGS}줄 · 종류에서 주식도 고를 수 있습니다`))); };
      legsEl.addEventListener('change', touched, true); legsEl.addEventListener('click', (ev) => { if (ev.target.closest('button')) touched(); }, true);
      // 줄을 새로 만들어도 자판 초점이 있던 자리로 돌려놓는다
      function redraw() {
        const ctl = () => [...legsEl.querySelectorAll('select, input, button')], at = ctl().indexOf(document.activeElement);
        drawLegs(); drawOut();
        if (at >= 0) { const now = ctl(); now[Math.min(at, now.length - 1)].focus(); }
      }
      redraw();
      return [
        note('사거나 팔라는 조언이 아닙니다. 고른 조합을 만기까지 들고 있으면 주가에 따라 얼마가 되는지 셈만 합니다.'),
        h('div', { class: 'row' }, h('span', { class: 'muted' }, '예시 조합'), presets.map(([label, make]) => button(label, () => { calc.legs = make(); touched(); redraw(); }, 'sm'))),
        legsEl, statsEl, oddEl, plot,
        note('점선은 만기를 기다리지 않고 지금 주가가 그 값이 된다면 얼마인지를 같은 변동성으로 어림한 값입니다. 실제로는 주가가 움직이면 변동성도 바뀝니다. 넣은 프리미엄에서 변동성을 풀 수 없으면 그리지 않습니다.'),
        note(`프리미엄(옵션을 사고파는 값)은 ${M.e} 만기의 호가 중간값으로, 주식 값은 현재가로 채우며 직접 고칠 수 있습니다. '새로 고침'을 누르면 자동으로 채운 값은 새 호가로 바뀌고, 직접 고친 값은 그대로 남습니다. 실제로는 사는 쪽은 더 비싸게, 파는 쪽은 더 싸게 체결되기 쉽습니다. 금액은 달러이고 1계약은 100주입니다. 수수료, 세금, 증거금, 배당, 만기 전에 행사당하는 경우는 넣지 않았습니다.`),
      ];
    }

    wrap.append(
      card(head('한눈에', '만기를 고르면 아래가 모두 그 만기로 바뀝니다'), el.bar, el.stats),
      card(head('옵션 체인', '왼쪽이 콜, 가운데가 행사가, 오른쪽이 풋'), el.chain),
      h('div', { class: 'grid g2' }, card(head('변동성 미소', '행사가별 내재 변동성'), el.smile), card(head('행사가별 미결제약정과 거래량', '어느 행사가에 계약이 몰려 있나'), el.oi)),
      card(head('만기 구조', '만기별 등가 내재 변동성과 변동 폭'), el.term),
      card(head('손익 계산기', '고른 조합이 만기에 얼마가 되는지. 주식도 함께 넣을 수 있습니다'), el.calc),
      card(head('알아 둘 것'), about()));
    fillAll();
    const first = el.stats.querySelector('.loading'); if (first) first.textContent = '옵션 시세를 불러오는 중… 처음에는 5~20초쯤 걸릴 수 있습니다';
    return () => { alive = false; };
  },
};
