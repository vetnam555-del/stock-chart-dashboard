// 근거 모으기와 보여 주기: 기술·재무·뉴스·거시·위험 근거를 한데 모아 강세·약세로 집계한다(종합 판단과 한눈에 보기가 같이 쓴다).
import { h, fill, fmt, isNum, josa, tag, button } from '../ui/dom.js';
import { getBars, getNews, getKrSummary, newsQuery, marketOf, isKrListed, isPartial, benchmarkNotes } from '../data/api.js';
import { quoteFreshness } from '../ui/quote.js';
import { sma } from '../lib/indicators.js';
import { technicalLens, fundamentalLens, newsLens, macroLens, debate, investorChecklists, tidyNewsQuery, recentNewsQuery, cutBars, riskLens, lostLens, macroUnfit, missingDays, yearPair, yearBeta, riskSpan, betaSpan } from '../lib/analysis.js';
import { scopeEvidence } from '../lib/evidencescope.js';
import { correlation } from '../lib/stats.js';
import { lastClosedIndex } from '../lib/alerts.js';
import { loadCore, loadValuation, once, settle, stopText } from './common.js';

// 뉴스를 찾을 이름. 한국 종목을 주소로 바로 열면 시세에는 영문 이름만 있어('KB Financial Group') 한국어 기사가 거의 나오지 않으므로 네이버 금융의 한글 이름을 묻는다.
// 다른 종목도 이름을 모르면 시세에 든 회사 이름을 기다린다('9984.T 株価'로 물으면 다른 회사 기사만 나온다).
async function newsName(ctx, symbol) {
  const known = ctx.nameOf(symbol), name = known === symbol ? '' : known;
  if (isKrListed(symbol) && !/[가-힣]/.test(name)) { const k = await settle(getKrSummary(symbol)); if (k.ok && k.value.name) return k.value.name; }
  if (name) return name;
  const c = await settle(loadCore(ctx)); return c.ok ? c.value.bars.name : symbol;
}
// 지수와 거의 똑같이 움직이는 종목인지(S&P 500 자신이나 그것을 따르는 ETF). 이런 종목에서 지수의 추세를 또 세면 같은 사실을 두 번 세는 것이다.
function moveAlike(a, b) { const { x, y } = yearPair(a, b); return x.length >= 120 && correlation(x, y) >= 0.99; }

// 3) + VIX, S&P 500, 환율 → 뉴스를 뺀 근거 묶음과 집계. 일부가 실패해도 나머지는 돌려준다(errors 에 사유, retry 는 잠깐 받지 못한 것이 있다는 뜻).
// 뉴스는 느릴 때가 많아(바깥 검색) 따로 둔다. newsWait: 아직 뉴스를 넣지 않은 집계
export function loadEvidence(ctx) {
  const symbol = ctx.state.symbol, valP = loadValuation(ctx);
  return once(`evidence:${symbol}`, 60000, async () => {
    const mk = marketOf(symbol);
    const fxSym = mk === 'KR' ? 'KRW=X' : mk === 'JP' ? 'JPY=X' : 'DX-Y.NYB', fxName = mk === 'KR' ? '원/달러 환율' : mk === 'JP' ? '엔/달러 환율' : '달러 지수';
    const [v, vixR, spxR, fxR, tnxR] = await Promise.all([valP, settle(getBars('^VIX', '1d', '1y')), settle(getBars('^GSPC', '1d', '2y')), settle(getBars(fxSym, '1d', '6mo')), settle(getBars('^TNX', '1d', '6mo'))]);
    const { bars, bench, benchBars, F, stop } = v, errors = { ...v.errors }, lenses = [], n = bars.c.length, meta = bars.meta || {};
    // 재무제표가 본래 없는 자산은 받지 못한 것으로 치지 않는다
    const noStatements = !F && (['CRYPTO', 'FX', 'FUT', 'INDEX'].includes(mk) || ['ETF', 'MUTUALFUND'].includes(meta.instrumentType)); if (noStatements) delete errors.fund;
    // 지표·신호·캔들·거래량은 끝난 봉까지만으로 셈한다: 장중의 봉은 값과 거래량이 계속 바뀌어 근거가 생겼다 사라졌다 한다. 지금 값은 가격을 견주는 데만 쓴다.
    const now = Date.now() / 1000, closed = (b) => cutBars(b, lastClosedIndex(b, '1d', now) + 1), dayOf = (b) => (b.t.length ? fmt.date(b.t[b.t.length - 1], b.gmtoffset) : '');
    const fin = closed(bars), live = { open: fin.c.length < n, t: fin.t[fin.t.length - 1], close: fin.c[fin.c.length - 1], now: bars.c[n - 1], missing: missingDays(bars) };
    const risk = live.open && fin.c.length > 1 ? finishedRisk(v, fin, benchBars ? closed(benchBars) : null) : v.risk;
    const tech = technicalLens(fin); if (bars.evidenceKind) tech.evidenceKind = bars.evidenceKind; lenses.push(tech);
    // 받지 못한 관점도 빈 자리로 넣어 전체 수에 세게 한다(남은 것만으로 '자료 충실도 100%'가 되지 않게)
    let fundLens = null; if (F) { fundLens = fundamentalLens(F.ratios, F.pio, { financial: F.cashFit, fund: F.fund, fx: F.fx || null }); fundLens.checked = checkedBy(F); if (bars.evidenceKind) fundLens.evidenceKind = F.fund.evidenceKind || 'unknown'; lenses.push(fundLens); if (F.fund.partial) errors['재무제표 일부 항목'] = '출처가 답하지 않은 항목이 있음'; } else if (!noStatements) lenses.push(lostLens('fund', errors.fund));
    // 거시도 끝난 봉까지만 쓰고, 지수마다 마지막 종가 날짜를 함께 넘긴다(시장마다 끝나는 때가 달라 날짜가 다를 수 있다)
    const m = { fxName, localName: bench.name, at: {}, sources: {}, failed: [], same: [], unfit: macroUnfit(symbol, mk, { type: meta.instrumentType, names: [meta.longName, meta.shortName, ctx.nameOf(symbol)] }) }, put = (key, b) => { const f = closed(b); m[key] = f.c; m.at[key] = dayOf(f); if (b.evidenceKind) m.sources[key] = { evidenceKind: b.evidenceKind, src: b.source }; if ((key === 'spx' || key === 'local') && moveAlike(fin, f)) m.same.push(key); return f; };
    for (const [key, name, r] of [['vix', 'vix', vixR], ['spx', 'S&P 500(예시)', spxR], ['tnx', '미국 10년 금리', tnxR], ['fx', fxName, fxR]]) if (r.ok && r.value.c.length) put(key, r.value); else { errors[name] = r.error || '값이 비어 있음'; m.failed.push(key); }
    if (errors.bench && bench.symbol !== '^GSPC') m.failed.push('local');
    const bf = benchBars ? (bench.symbol === '^GSPC' ? closed(benchBars) : put('local', benchBars)) : null, b200 = bf ? sma(bf.c, 200)[bf.c.length - 1] : NaN, marketUp = isNum(b200) && !(bars.evidenceKind === 'observed' && bf.evidenceKind !== 'observed') ? bf.c[bf.c.length - 1] > b200 : null;
    const macro = macroLens(m); if (bars.evidenceKind) macro.source = [...new Set(macro.items.map(it => it.src).filter(Boolean))].join(', '); if (macro.items.length && !stop) lenses.push(macro);   // 오래 멈춘 종목에는 오늘의 시장 분위기를 붙이지 않는다
    for (const [L, view, label] of [[tech, 'chart', '차트에서 보기'], [fundLens, 'valuation', '가치평가에서 보기'], [macro, 'macro', '거시 지표에서 보기']]) if (L) for (const it of L.items) it.link = { href: `#/${view}/${encodeURIComponent(symbol)}`, label };
    const dcfInfo = v.dcfInfo, checklists = investorChecklists({ ratios: F ? F.ratios : null, fund: F ? F.fund : null, bars: fin, price: bars.c[n - 1], dcfPerShare: dcfInfo && dcfInfo.result && !dcfInfo.result.error ? dcfInfo.result.perShare : NaN, dcfJump: dcfInfo && dcfInfo.jump, marketUp, financial: F ? F.cashFit : null, pref: !!(F && F.pref) });
    return { ...v, risk, live, noStatements, tech, fundLens, newsLens: null, newsWait: !stop && !bars.evidenceKind, newsUnavailable: !!bars.evidenceKind, macro, checklists, ...scopeEvidence(lenses, bars.evidenceKind, !!stop), errors, retry: v.failed || m.failed.length > 0, news: null, newsQuery: null };
  }, (a) => !a.retry, valP);
}
// 4) + 뉴스 → 집계 전체. 오래 멈춘 종목은 뉴스를 찾지 않는다(그 이름의 요즘 기사가 이 값의 근거가 되지 않는다).
export function loadAnalysis(ctx) {
  const symbol = ctx.state.symbol, baseP = loadEvidence(ctx);
  return once(`analysis:${symbol}`, 60000, async () => {
    const core = await loadCore(ctx); if (core.stop || core.bars.evidenceKind) return baseP; // 체험판은 뉴스 미제공: 자료 누락이나 재시도 대상으로 세지 않는다.
    const nameP = newsName(ctx, symbol).then(async (name) => { const nq = tidyNewsQuery(newsQuery(symbol, name)); return { nq, r: await settle(getNews(recentNewsQuery(nq.q), nq.lang)) }; }), base = await baseP; if (base.stop) return base;
    const { nq, r } = await nameP, errors = { ...base.errors }, L = r.ok ? newsLens(r.value.items) : lostLens('news', r.error), at = base.lenses.indexOf(base.macro), lenses = [...base.lenses]; if (!r.ok) errors.news = r.error;
    lenses.splice(at < 0 ? lenses.length : at, 0, L);
    return { ...base, newsLens: r.ok ? L : null, newsWait: false, lenses, debate: debate(lenses), errors, retry: base.retry || !r.ok || isPartial(r.value), news: r.ok ? r.value : null, newsQuery: nq };
  }, (a) => !a.retry, baseP);   // 받지 못한 것이 있으면 기억하지 않아, 다시 열 때 다시 받는다
}
// 근거가 드는 칸을 채운다. 뉴스만 늦으면 나머지 근거로 먼저 그리고, 뉴스가 오면 다시 그린다(펼쳐 둔 '출처'와 자판 초점은 그대로 둔다).
// full·base: hold(() => loadAnalysis(ctx)), hold(() => loadEvidence(ctx))
const NEWS_WAIT = 1500, turns = new WeakMap();
export function fillEvidence(el, full, base, draw) {
  return fill(el, async () => {
    const mine = {}, all = full(); turns.set(el, mine); all.catch(() => {});
    const a = await Promise.race([all, base().then((b) => new Promise((go) => setTimeout(() => go(b), b.newsWait ? NEWS_WAIT : 0)))]);
    if (a.newsWait) all.then(async (x) => {
      if (turns.get(el) !== mine) return; const name = (b) => b.getAttribute('aria-label'), open = [...el.querySelectorAll('.ev-src[aria-expanded="true"]')].map(name), on = el.contains(document.activeElement) ? document.activeElement : null, spot = on && (name(on) || on.textContent);
      await fill(el, () => draw(x)); for (const b of el.querySelectorAll('.ev-src')) if (open.includes(name(b))) b.click();
      if (spot && document.activeElement === document.body) { const b = [...el.querySelectorAll('button, a[href]')].find((q) => (name(q) || q.textContent) === spot); if (b) b.focus({ preventScroll: true }); }
    }, () => {});
    return draw(a);
  });
}
// 장중의 위험 값: 변동성·낙폭·VaR·ATR·베타는 지표와 같이 끝난 봉까지로 다시 셈하고, '고점 대비'만 지금 값과 오늘 고가까지로 낸다.
function finishedRisk(v, fin, bench) { return { ...v.risk, ...riskLens(fin), fromHigh: v.risk.fromHigh, hi: v.risk.hi, beta: NaN, ...(bench ? yearBeta(fin, bench) : {}) }; }
// 위험 값의 이름: 시세가 1년이 안 되면 '1년'이라고 적지 않는다
export function riskNames(a) {
  const rk = a.risk, span = riskSpan(rk), away = benchmarkNotes(a.bench).away;
  return { mdd: rk.full ? '최대 낙폭(1년)' : `최대 낙폭(${span})`, high: rk.full ? '1년 고점 대비' : `고점 대비(${span})`, beta: isNum(rk.beta) ? `${rk.benchName} 대비 · ${betaSpan(rk)}${away ? ' · 믿기 어려움' : ''}` : rk.betaN >= 0 && rk.benchName ? `${josa(rk.benchName, '과/와')} 함께 거래된 날이 ${rk.betaN}일뿐` : '비교 지수 없음' };
}
// 집계 아래에 적는 주의 글(종합 판단·한눈에·복사한 글이 같이 쓴다). 없으면 빈 목록
export function debateNotes(a) {
  const d = a.debate, out = [];
  if (a.stop) out.push(stopText(a), '거래가 멈춘 종목이라 뉴스와 거시 근거는 넣지 않았고, 강세·약세 비율도 내지 않았습니다.');
  if (a.newsWait) out.push('뉴스는 아직 받는 중이라 넣지 않은 집계입니다. 오면 다시 셉니다.');
  if (d.only) out.push(`받지 못한 자료가 있어 ${d.only}만으로 낸 집계입니다.`); else if (d.failed) out.push('받지 못한 자료가 있어, 남은 근거만으로 낸 집계입니다. 자료를 다 받으면 결과가 달라질 수 있습니다.');
  if (!a.stop && d.thin) out.push('기술 지표와 재무 가운데 방향이 나온 것이 없거나 확인한 근거가 너무 적어, 강세·약세 비율은 내지 않았습니다.');
  return out;
}

// 재무제표를 다른 출처로 확인한 것이 있으면 무엇을 확인했는지. 실제로 받아 쓴 것만 적는다.
function checkedBy(F) {
  const b = F.basis, cap = !!b && b.checked && b.status !== 'kr' && isNum(b.ref);
  return cap || F.sector ? `체험판 종목 요약으로 확인한 것: ${[cap ? '시가총액으로 주식 수의 기준' : '', F.sector ? '업종으로 금융업인지' : ''].filter(Boolean).join(', ')}` : '';
}

// 헤더와 별개로 이 분석에 실제로 투입한 일봉의 시각을 적는다. 조회일과 가격 기준일을 혼동하지 않도록 복사한 요약에도 보존한다.
export function analysisQuoteInfo(b, now = Date.now() / 1000) {
  if (!b?.c?.length) return { text: '분석 시세 없음', warning: true };
  const q = quoteFreshness(b, { now }); return { text: '분석 시세: ' + [q.stamp.text, q.text].filter(Boolean).join(' · '), warning: q.warning };
}
// 기술 근거가 어느 날의 종가까지인지, 출처가 빠뜨린 봉이 있는지. 오늘 봉이 끝났고 빠진 봉도 없으면 null(알릴 것이 없음)
export function barNote(a) {
  const L = a.live, b = a.bars, d = (L && L.missing) || [], gone = d.length ? `${d.length > 1 ? `${d[0]}~${d[d.length - 1]}` : d[0]} 봉은 출처가 값을 비워 보내` : ''; if (!L || !isNum(L.close)) return null;
  if (!L.open) return gone ? `${gone}, 그 봉 없이 계산했습니다.` : null;
  return `지표와 신호는 ${fmt.date(L.t, b.gmtoffset)} 종가 ${fmt.price(L.close, b.currency)}까지로 계산했습니다. ${gone ? `${gone} 빠졌고, 오늘 봉은` : '그 뒤의 봉은'} 아직 끝나지 않아 넣지 않았습니다. 진행 중인 봉에서 받은 값은 ${fmt.price(L.now, b.currency)} ${b.currency}입니다.`;
}

// 근거 한 줄(방향 표식 + 이름 + 값 + 출처 단추 + 설명). 단추를 누르면 출처·기준 시각·계산 방법이 그 줄 아래에 펼쳐진다.
export function evidenceRow(it) {
  const mark = it.dir === null ? h('span', { class: 'mark-na', title: it.why === 'skip' ? '세지 않음(까닭은 설명에)' : it.why === 'fail' ? '받지 못함' : '자료 없음' }, '?') : it.dir > 0 ? h('i', { class: 'tri up', title: '강세 근거' }, '▲') : it.dir < 0 ? h('i', { class: 'tri down', title: '약세 근거' }, '▼') : h('span', { class: 'mark-na', title: '어느 쪽도 아님' }, '–');
  const text = [it.note, it.showAsOf ? it.asOf : ''].filter(Boolean).join(' · '), row = h('div', { class: 'ev-row' }, mark, h('span', null, it.label), h('span', { class: 'ev-v' }, it.value));
  if (it.src) {
    let open = null; const b = button('출처', () => { if (open) { open.remove(); open = null; } else { open = sourceLine(it); row.append(open); } b.setAttribute('aria-expanded', String(!!open)); }, 'xs ghost ev-src');
    b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-label', `${it.label} 출처`); row.append(b);
  }
  if (text) row.append(h('span', { class: 'ev-n' }, text));
  return row;
}
const sourceLine = (it) => h('span', { class: 'ev-n ev-s' }, h('span', null, `출처: ${it.src}`), it.asOf ? h('span', null, `기준: ${it.asOf}`) : null, it.how ? h('span', null, `계산: ${it.how}`) : null, it.link ? h('a', { href: it.link.href }, `${it.link.label} →`) : null);
// 관점 하나의 꼬리표. 집계(debate.byLens)와 관점 자체(lenses) 어느 쪽을 주어도 된다. 점수가 없을 때 '자료가 없는 것', '받지 못한 것', '있지만 판단하지 않은 것'을 가려 적는다.
export const lensTag = (L) => tag(`${L.name} ${isNum(L.score) ? (L.score > 0 ? '+' : '') + L.score.toFixed(2) : L.items.some((i) => i.why === 'skip') ? '판단 안 함' : L.items.some((i) => i.why === 'fail') ? '받지 못함' : '자료 없음'}`, !isNum(L.score) ? 0 : L.score > 0.15 ? 1 : L.score < -0.15 ? -1 : 0, `${[L.source, L.asOf].filter(Boolean).join(' · ')} · 근거 ${L.items.filter((i) => i.dir !== null).length}개(전체 ${L.items.length}개 중)`);

// 같은 출처 범위를 화면, 복사한 요약과 텍스트 파일에서 명시한다. 확인한 수에는 중립 근거도 포함된다.
export function scoreScopeText(a) {
  const s = a.scope; if (!s) return null;
  if (s.mode === 'example') return '예시 종목의 체험용 점수입니다. 실제 시장을 판단하는 점수가 아닙니다.';
  if (s.mode !== 'observed') return '시세의 출처를 확인하지 못해 점수를 내지 않았습니다.';
  return `실제 자료로 확인한 근거 ${a.debate.known}개 · 예시 ${s.examples.length}개 제외${s.unknown ? ` · 출처 미확인 ${s.unknown}개 제외` : ''}`;
}

export function exampleComparison(a) {
  const s = a.scope, d = s && s.combined; if (!d) return null;
  return h('details', { class: 'example-comparison' }, h('summary', null, '예시 포함 결과 보기'),
    h('p', null, `체험용 비교: ${d.verdict}${isNum(d.bullShare) ? ` · 강세 ${fmt.pct(d.bullShare, 0)} / 약세 ${fmt.pct(1 - d.bullShare, 0)}` : ''}. 이 결과는 실제 점수에 반영되지 않습니다.`),
    h('div', { class: 'ev' }, s.examples.map(evidenceRow)));
}
