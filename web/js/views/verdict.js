// 종합 판단: 기술·재무·뉴스·거시 근거를 규칙으로 모아 강세 쪽과 약세 쪽으로 나눠 보여 준다.
// 글을 지어내는 AI 가 아니라 계산 규칙의 결과이며, 결론을 대신 내려 주지 않는다.
import { h, mount, fmt, card, note, warn, fill, stat, isNum, button, copyText, download, tag } from '../ui/dom.js';
import { getSecFacts, isUsListed } from '../data/api.js';
import { dataGaps, secCompare, riskSpan, betaSpan } from '../lib/analysis.js';
import { splitBar, barList } from '../ui/plots.js';
import { checkItem, more, symbolTitle, shareBasisText, hold, refetch, freshLine, keepOpen, stopText } from './common.js';
import { loadAnalysis, loadEvidence, fillEvidence, lensTag, evidenceRow, barNote, analysisQuoteInfo, debateNotes, riskNames, scoreScopeText, exampleComparison } from './evidence.js';

const ERR_NAME = { fund: '재무제표', news: '뉴스', bench: '비교 지수', vix: 'VIX' };
// 받지 못한 것(요청 실패)과 값이 비어 있는 것을 나눠 적는다.
function gapLines(a, most = 6) {
  const miss = Object.keys(a.errors), g = dataGaps(a.debate, a.newsLens), e = g.empty;
  return [miss.length ? `확인하지 못한 자료: ${miss.map((k) => ERR_NAME[k] || k).join(', ')}` : '', a.live.missing.length ? `출처가 비워 보낸 봉: ${a.live.missing.join(', ')}` : '', a.noStatements ? '재무제표가 없는 자산이라 재무 근거는 없습니다' : '',
    e.length ? `값이 비어 있는 항목: ${e.slice(0, most).join(', ')}${e.length > most ? ` 밖 ${e.length - most}개` : ''}` : '', g.news ? `뉴스: ${g.news}` : ''].filter(Boolean);
}
const withLens = (it) => ({ ...it, note: [it.lens, it.note].filter(Boolean).join(' · ') });

function summaryText(a, S) {
  const d = a.debate, b = a.bars, rk = a.risk, w = riskNames(a), last = b.t[b.t.length - 1], gaps = gapLines(a, 99), line = (x) => `- ${x.label}: ${x.value} (${[x.lens, x.showAsOf ? x.asOf : ''].filter(Boolean).join(', ')})`;
  return [
    `[${S.name} ${S.symbol}] ${fmt.date(last, b.gmtoffset)} ${a.live.open ? '진행 중인 일봉 가격' : '일봉 종가'} ${fmt.price(b.c[b.c.length - 1], b.currency)} ${b.currency} 기준`,
    `${fmt.at(a.at / 1000)}에 받은 값`,
    analysisQuoteInfo(b).text, scoreScopeText(a), barNote(a), ...debateNotes(a).map((x) => `주의: ${x}`),
    `집계: ${d.verdict} · ${isNum(d.bullShare) ? `강세 근거 ${fmt.pct(d.bullShare, 0)} 대 약세 근거 ${fmt.pct(1 - d.bullShare, 0)}` : '강세·약세 비율은 내지 않음'} (가중치 기준, 확인한 근거 ${d.known}개 / 전체 ${d.total}개${d.failed ? `, 받지 못한 항목 ${d.failed}개` : ''})`,
    '', '강세 쪽 근거', ...d.bull.slice(0, 6).map(line), '', '약세 쪽 근거', ...d.bear.slice(0, 6).map(line), '',
    a.stop ? '위험: 오래 거래되지 않아 내지 않음' : `위험: ${[isNum(rk.vol) ? `연 변동성 ${fmt.pct(rk.vol, 0)}(${rk.level})` : `연 변동성 없음(${rk.volWhy})`, `${w.mdd} ${fmt.pct(rk.mdd, 0)}`, isNum(rk.var95) ? `하루 VaR 95% ${fmt.pct(rk.var95, 1)}` : '', `${w.high} ${fmt.spct(rk.fromHigh, 0)}${a.live.open ? '(지금 값)' : ''}`, isNum(rk.beta) ? `베타 ${fmt.num(rk.beta, 2)}(${w.beta})` : ''].filter(Boolean).join(', ')}`,
    '', ...(gaps.length ? gaps : ['빠진 자료 없음']),
    '', '쓴 자료', ...a.lenses.filter((L) => L.items.some((i) => i.why !== 'fail')).map((L) => `- ${L.name}: ${[L.source, L.asOf, L.checked].filter(Boolean).join(' · ')}`), `- 위험: ${(a.scope && b.source) || '시세(Yahoo Finance)'}${rk.benchName ? `, 비교 지수 ${rk.benchName}` : ''}`,
    '', '※ 정해진 규칙으로 지표를 세어 모은 것이며 사람이나 AI의 의견이 아닙니다. 투자 권유가 아닙니다.',
  ].filter((x) => x !== null).join('\n');
}

// 미국 종목: 근거를 보여 준 다음 SEC 공시의 숫자를 따로 받아 최근 연간 값과 견준다(오래 걸릴 수 있어 다른 칸을 기다리게 하지 않는다).
async function secCheck(el, symbol, fund) {
  mount(el, note('SEC 공시의 숫자와 견주는 중…'));
  let r; try { r = secCompare(fund, await getSecFacts(symbol)); } catch (e) { r = { status: 'none', why: e.status === 404 ? 'SEC에 이 종목의 재무 자료가 없음' : e.message, rows: [], missed: [] }; }
  if (r.status === 'none') { mount(el, note(`SEC 공시와는 견주지 못했습니다: ${r.why}. 위 재무 값은 Yahoo Finance만으로 계산한 것입니다.`)); return; }
  const day = r.rows[0].secDate, rest = r.missed.length ? ` ${r.missed.join('·')}은 두 출처에 같은 해의 값이 없어 견주지 못했습니다.` : '', one = (x) => `${x.label} Yahoo ${fmt.compact(x.yahoo)}, SEC ${fmt.compact(x.sec)} ${r.currency}(${fmt.spct(x.diff, 1)})`, off = r.rows.filter((x) => Math.abs(x.diff) > 0.02), ok = r.rows.filter((x) => !off.includes(x)).map((x) => x.label);
  mount(el, off.length ? warn(`최근 회계연도(${day}에 끝남)의 값이 SEC 공시와 2% 넘게 다릅니다: ${off.map(one).join(' / ')}. 어느 항목까지 넣느냐가 출처마다 달라서일 수 있습니다.${ok.length ? ` ${ok.join('·')}은 2% 안에서 같습니다.` : ''}${rest}`)
    : note(`최근 회계연도(${day}에 끝남)의 ${ok.join('·')} 값은 SEC 공시와 2% 안에서 같습니다.${rest} 분기 값과 다른 항목은 견주지 않았습니다.`));
}

export default {
  id: 'verdict', title: '종합 판단', uses: ['symbol'],
  async render(root, ctx) {
    const S = ctx.state, sym = S.symbol, full = hold(() => loadAnalysis(ctx)), base = hold(() => loadEvidence(ctx)), redo = [];   // redo: 칸을 다시 그리는 일들
    const fresh = freshLine(() => { refetch(sym); full.drop(); base.drop(); return Promise.all(redo.map((f) => f())); }), put = (box, go) => { redo.push(() => keepOpen(box, go)); go(); };
    const el = Object.fromEntries(['top', 'sides', 'lenses', 'checks', 'news'].map((k) => [k, h('div', { class: 'col' })]));
    root.append(h('div', { class: 'view-h' }, h('h2', null, '종합 판단'), h('span', { class: 'sub' }, `${symbolTitle(S)} · 기술 지표, 재무, 뉴스, 거시 근거를 규칙으로 모아 강세 쪽과 약세 쪽으로 나눕니다.`), fresh.el),
      el.top, el.sides, el.lenses, el.checks, el.news);

    put(el.top, () => fillEvidence(el.top, full, base, (a) => {
      fresh.set(a.at, [a.bars, a.benchBars]); const d = a.debate, rk = a.risk, w = riskNames(a), miss = Object.entries(a.errors), gaps = gapLines(a), qi = analysisQuoteInfo(a.bars);
      const steps = h('div', { class: 'steps' },
        h('div', { class: 'step' }, h('h4', null, '1. 강세 쪽이 내세울 근거'), d.bull.length ? d.bull.slice(0, 3).map((x) => h('div', null, `${x.label} — ${x.value}`)) : h('div', { class: 'muted' }, '강세로 분류된 근거가 없습니다')),
        h('div', { class: 'step' }, h('h4', null, '2. 약세 쪽이 내세울 반론'), d.bear.length ? d.bear.slice(0, 3).map((x) => h('div', null, `${x.label} — ${x.value}`)) : h('div', { class: 'muted' }, '약세로 분류된 근거가 없습니다')),
        h('div', { class: 'step' }, h('h4', null, '3. 위험 점검'), h('div', null, a.stop ? '오래 거래되지 않아 위험 값은 내지 않습니다' : `연 변동성 ${isNum(rk.vol) ? `${fmt.pct(rk.vol, 0)}(${rk.level})` : '-'} · ${w.mdd} ${fmt.pct(rk.mdd, 0)} · 하루 평균 진폭(ATR) ${fmt.pct(rk.atrPct, 1)}`),
          (gaps.length ? gaps : ['빠진 자료 없음']).map((x) => h('div', null, x)), h('div', null, `방향을 매기지 않은 항목 ${d.total - d.known}개`)));
      return [a.stop ? warn(stopText(a)) : null, h('div', { class: 'grid g3' },
        card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '근거 집계'), h('span', { class: 'grow' }), button('요약 복사', () => copyText(summaryText(a, S)), 'xs ghost'), button('내려받기', () => download(`${S.symbol}_근거요약.txt`, summaryText(a, S)), 'xs ghost')),
          qi.warning ? warn(qi.text) : note(qi.text), scoreScopeText(a) ? h('p', { class: 'note' }, scoreScopeText(a)) : null,
          isNum(d.bullShare) ? splitBar(d.bullShare, { left: '강세 근거', right: '약세 근거' }) : null,
          h('div', { class: 'row' }, h('span', { class: 'big' }, d.verdict), h('span', { class: 'muted' }, `가중치 합 ${fmt.num(d.bullWeight, 1)} 대 ${fmt.num(d.bearWeight, 1)}`)),
          h('div', { class: 'stats' }, stat('확인한 근거', `${d.known} / ${d.total}`, `${a.scope ? '확인 대상 중' : '자료 충실도'} ${fmt.pct(d.coverage, 0)}${d.failed ? ` · 받지 못한 항목 ${d.failed}개` : ''}`), isNum(d.agreement) ? stat('한쪽 쏠림', fmt.pct(d.agreement, 0), '0%는 팽팽, 100%는 한쪽뿐') : null),
          h('div', { class: 'pill-list' }, d.byLens.map(lensTag)), debateNotes(a).slice(a.stop ? 1 : 0).map((x) => warn(x)), barNote(a) ? note(barNote(a)) : null,
          note('65% 이상이면 "강세 근거 우세", 35% 이하면 "약세 근거 우세", 그 사이는 "혼조"로 적습니다. 근거마다 정해 둔 가중치를 더한 비율이며 오를 확률이 아닙니다.'), exampleComparison(a)),
        card('세 단계로 읽기', steps, note('여러 AI가 토론하는 방식 대신, 같은 순서(주장 → 반론 → 위험 점검)를 정해진 규칙으로 채웠습니다. 문장을 지어내지 않고 계산된 값만 보여 줍니다.')),
        card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '위험'), h('span', { class: 'grow' }), more(ctx, 'performance')),
          a.stop ? note('오래 거래되지 않아 변동성·낙폭·베타를 내지 않습니다. 멈추기 전의 값은 지금의 위험을 말해 주지 않습니다.') : [
            h('div', { class: 'stats' }, stat('연 변동성', fmt.pct(rk.vol, 0), rk.level), stat(w.mdd, fmt.pct(rk.mdd, 0), ''), stat('하루 VaR 95%', fmt.pct(rk.var95, 1), `CVaR ${fmt.pct(rk.cvar95, 1)}`),
              stat(w.high, fmt.spct(rk.fromHigh, 0), a.live.open ? '지금 값으로' : ''), stat('ATR(14)', fmt.pct(rk.atrPct, 1), '종가 대비'), stat('베타', fmt.num(rk.beta, 2), w.beta)),
            rk.volWhy ? warn(`${rk.volWhy}. 연 변동성과 VaR은 비워 둡니다.`) : null,
            note(`VaR 95%: ${riskSpan(rk)} 일간 수익률 ${fmt.int(rk.returns)}개에서 나쁜 쪽 5% 지점. 그보다 큰 손실도 실제로 일어납니다. 고점은 장중 최고가입니다. ${isNum(rk.beta) ? `베타는 ${betaSpan(rk)}의 일간 수익률로 잰 값이라 성과·위험 보기의 고른 기간 값과 다를 수 있습니다.` : ''}`),
            a.live.open ? note(`위험 값도 ${fmt.date(a.live.t, a.bars.gmtoffset)} 종가까지로 계산했습니다. '${w.high}'만 지금 값입니다.`) : null],
          miss.length ? warn(`받지 못한 자료가 있습니다 — ${miss.map(([k, v]) => `${ERR_NAME[k] || k}: ${v}`).join(' / ')}. `, button('못 받은 자료 다시 받기', fresh.go, 'xs')) : null))];
    }));

    put(el.sides, () => fillEvidence(el.sides, full, base, (a) => {
      const d = a.debate, lost = d.missing.filter((x) => x.why === 'fail'), list = (items, empty) => (items.length ? h('div', { class: 'ev' }, items.map(withLens).map(evidenceRow)) : note(empty));
      const w = (items) => barList(Object.entries(items.reduce((m, x) => { m[x.lens] = (m[x.lens] || 0) + x.weight; return m; }, {})).map(([label, value]) => ({ label, value, text: fmt.num(value, 1) })), { labelWidth: 70, color: '--s1' });
      return [h('div', { class: 'grid g2' },
        card(`강세 쪽 근거 ${d.bull.length}개`, h('div', { class: 'muted' }, '관점별 가중치 합'), w(d.bull), list(d.bull, '강세로 분류된 근거가 없습니다')),
        card(`약세 쪽 근거 ${d.bear.length}개`, h('div', { class: 'muted' }, '관점별 가중치 합'), w(d.bear), list(d.bear, '약세로 분류된 근거가 없습니다'))),
      d.mixed.length || d.missing.length ? card('어느 쪽으로도 세지 않은 항목', h('div', { class: 'grid g2' },
        h('div', null, h('div', { class: 'muted' }, `중립 ${d.mixed.length}개`), list(d.mixed, '없음')), h('div', null, h('div', { class: 'muted' }, `방향을 매기지 않은 항목 ${d.missing.length}개(자료 없음 ${d.missing.length - d.skipped - d.failed}, ${d.failed ? `받지 못함 ${d.failed}, ` : ''}일부러 세지 않음 ${d.skipped})`),
          lost.length || !d.missing.length ? null : list(d.missing, '없음'), lost.length ? [d.missing.length > lost.length ? list(d.missing.filter((x) => x.why !== 'fail')) : null, note(`받지 못한 항목: ${[...new Set(lost.map((x) => x.lens))].map((k) => `${k} ${lost.filter((x) => x.lens === k).length}개`).join(', ')}`)] : null))) : null];
    }));

    put(el.lenses, () => fillEvidence(el.lenses, full, base, (a) => {
      const sec = h('div'); if (a.F && isUsListed(S.symbol)) secCheck(sec, S.symbol, a.F.fund);
      return card('관점별로 보기', h('div', { class: 'grid g2' }, a.lenses.map((L) => h('div', null,
        h('div', { class: 'row' }, lensTag(L), h('span', { class: 'muted' }, L.failed ? '' : [L.source, L.asOf].filter(Boolean).join(' · '))), L.failed ? note(`쓸 자료가 없습니다: ${L.failed}`) : h('div', { class: 'ev' }, L.items.map(evidenceRow)), L.checked ? note(`${L.checked}.`) : null, L === a.fundLens ? sec : null))),
      note("줄마다 있는 '출처'를 누르면 어디서 받은 값인지, 언제 기준인지, 어떻게 계산했는지가 나옵니다."),
      note('점수는 -1(모두 약세)에서 +1(모두 강세) 사이. 항목마다 가중치가 다릅니다. 재무 항목의 기준선(예: ROE 15%)은 업종에 따라 맞지 않을 수 있습니다.'),
      a.tech && a.tech.trendGroup && a.tech.trendGroup.rawWeight > a.tech.trendGroup.weight ? note(`'추세 묶음'이라고 적힌 줄: 이동평균·MACD·방향지수·슈퍼트렌드·일목균형표는 모두 '추세가 위냐 아래냐'를 봅니다. 그 지표 ${a.tech.trendGroup.nIndicators}개${a.tech.trendGroup.nSignals ? `와 거기서 나온 최근 신호 ${a.tech.trendGroup.nSignals}개` : ''}는 같은 사실이라 합쳐서 ${fmt.num(a.tech.trendGroup.weight, 0)}만큼만 셉니다. 따로 셌다면 ${fmt.num(a.tech.trendGroup.rawWeight, 1)}입니다. 방향 표식은 줄마다 그대로입니다.`) : null);
    }));

    put(el.checks, () => fill(el.checks, async () => {
      const a = await base();
      return card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '투자 방식별 점검표'), h('span', { class: 'sub' }, '널리 알려진 방식의 공개된 기준을 본뜬 것'), h('span', { class: 'grow' }), more(ctx, 'valuation', '가치평가')),
        a.stop ? warn(`마지막 거래가 ${fmt.date(a.stop.t, a.bars.gmtoffset)}(${fmt.int(a.stop.days)}일 전)인 종목입니다. 주가가 들어가는 조건(PER·PBR, 이동평균, 52주 고가와 저가, 거래량)은 모두 그때 값으로 본 것이라 지금 채웠는지를 말해 주지 않습니다.`) : null,
        h('div', { class: 'grid g3' }, a.checklists.map((c) => h('div', null,
          h('div', { class: 'row' }, h('b', null, c.name), tag(`충족 ${c.passed} / 확인 ${c.known}`, 0, `전체 ${c.items.length}개 항목 중 자료로 확인할 수 있었던 것이 ${c.known}개`)),
          h('ul', { class: 'checklist' }, c.items.map(checkItem))))),
        note('해당 인물이나 기관의 의견이 아니며, 책·공개 자료에 나온 기준을 단순한 숫자 조건으로 옮긴 것입니다. ?는 판정하지 않은 항목이고, 까닭을 오른쪽에 적었습니다(자료 없음, 금융업, 적자라 비율의 뜻이 없음 등). 이익이나 자기자본이 있어야 하는 조건은 적자이거나 자기자본이 0 이하이면 못 채운 것으로 봅니다.'),
        a.F ? null : a.noStatements ? note('재무제표가 없는 자산이라 재무 조건은 보지 않습니다.') : warn(`재무제표가 없어 재무 조건은 확인하지 못했습니다(${a.errors.fund || '사유 모름'}).`),
        a.F && a.F.cashFit && a.F.cashFit.financial ? note(`${a.F.cashFit.reason}. 그래서 DCF·잉여현금흐름·영업현금흐름 조건은 ?로 두고 재무 근거에서도 세지 않습니다.${a.fundLens && a.fundLens.bank ? ' 은행·보험·증권은 빌린 돈이 영업의 재료라, 차입금비율과 이자보상배율도 일반 기업의 기준으로 세지 않습니다.' : ''}`) : null,
        (() => { const b = a.F ? shareBasisText(a.F, a.bars.currency) : null; return b ? (b.level === 'warn' ? warn(b.text) : note(b.text)) : null; })());
    }));

    put(el.news, () => fill(el.news, async () => {
      const a = await full(), L = a.newsLens; if (a.stop) return null;
      if (a.newsUnavailable) return card('최근 뉴스', note('웹 체험판은 뉴스를 제공하지 않아 확인 대상에서 제외했습니다.'));
      if (!L) return card('최근 뉴스', note(`뉴스를 받지 못했습니다: ${a.errors.news || '사유 모름'}`));
      const rows = [...L.rows].sort((x, y) => (y.t || 0) - (x.t || 0)).slice(0, 40);
      const mark = (r) => (r.tone === null ? h('span', { class: 'mark-na', title: '읽지 못하는 언어라 세지 않음' }, '?') : r.tone > 0 ? h('i', { class: 'tri up', title: '제목에 긍정 낱말' }, '▲') : r.tone < 0 ? h('i', { class: 'tri down', title: '제목에 부정 낱말' }, '▼') : h('span', { class: 'mark-na', title: '중립' }, '–'));
      return card(h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, '최근 뉴스'), h('span', { class: 'sub' }, `${L.source}${L.pos + L.neg + L.neutral ? ` · 긍정 ${L.pos} · 부정 ${L.neg} · 중립 ${L.neutral}` : ''}${L.unread ? ` · 읽지 못함 ${L.unread}` : ''}${a.newsQuery ? ` · 검색어 "${a.newsQuery.q}"(${a.newsQuery.lang === 'ko' ? '한국어' : a.newsQuery.lang === 'ja' ? '일본어' : '영어'} 뉴스)` : ''}`)),
        L.few && rows.length ? note(`뉴스는 근거로 세지 않았습니다: ${L.few}`) : null,
        rows.length ? h('ul', { class: 'news' }, rows.map((r) => h('li', null,
          mark(r),
          h('div', null, h('a', { href: r.link, target: '_blank', rel: 'noopener noreferrer' }, r.title), h('div', { class: 'meta' }, [r.source, r.t ? fmt.ago(r.t) : null].filter(Boolean).join(' · ')))))) : note('최근 2주 기사가 없습니다'),
        note('세모는 제목에 든 낱말만 보고 붙인 표식입니다. 무엇이 어떻게 되었는지를 봅니다. "적자 축소"는 긍정, "적자 확대"와 "성장 둔화"는 부정입니다. "호실적에도 하락"이면 하락만 셉니다. 한국어는 띄어 쓴 낱말의 앞머리를 봅니다. 붙여 쓴 말은 앞말부터 읽습니다. 앞이 주가·실적·매출·수출 같은 말이면 뒤의 움직임 말을 셉니다(예: 주가급등, 실적개선, 실적우려). 앞이 성장·수주·적자 같은 말이면 뒤에서 뜻이 바뀌는지도 봅니다(예: 성장둔화, 적자확대). 그 밖의 말이 앞에 붙으면 놓칩니다(예: 반도체급등). 한국어와 영어만 읽고, 일본어 제목은 ?로 두고 세지 않습니다.'),
        note('본문은 읽지 않으며 문맥과 반어는 가려내지 못합니다. 이름으로 찾은 기사라 다른 회사의 기사가 섞일 수 있습니다. 같은 제목은 한 번만 셉니다. 제목을 누르면 원문이 새 창으로 열립니다.'));
    }));
    return () => fresh.stop();
  },
};
