// 가치평가: 재무 추이, 비율, 현금흐름 할인(DCF)과 민감도·역산, 비슷한 회사 비교, 건전성 점수, 미국 공시 목록.
// 미국 상장 종목에는 실적과 예상치, 기관 보유, 내부자 거래(나스닥 공개 자료)를 더 보여 준다.
// 모든 값은 가정에 따른 계산 예시다. 사거나 팔라는 뜻이 아니다.
import { h, mount, fmt, card, note, warn, table, chg, tag, fill, stat, kv, isNum, numInput, field, button, segmented, select, checkbox, store, toast, errorBox, josa, partialNote } from '../ui/dom.js';
import { xyPlot, heatGrid, barList } from '../ui/plots.js';
import { apiGet, getBars, getSecFacts, getSecFilings, getHolders, getInsiders, getEarnings, getEarningsCalendar, searchSymbols, normalizeSymbol, isUsListed, isKrListed, marketOf, MARKET_NAME, UNIT_NAME, benchmarkNotes } from '../data/api.js';
import { krCards } from './krinfo.js';
import { loadValuation, checkItem, shareBasisText, symbolTitle, dcfIntro, DCF_TAX, capOf, hold, refetch, freshLine, keepOpen, stopText, PREF_DCF, dcfInputs, more } from './common.js';
import { peerSet, peerComps } from './peers.js';
import { basketAdder } from './symboladd.js';
import { betaSpan } from '../lib/analysis.js';
import { dcf, writeDcf, dcfSensitivity, reverseDcf, capmWacc, altmanZ, grahamNumber, periodFlows, unleveredFcf, epsShareFactor, fiscalYear, yearsCagr, secQuarters, mergeFilings, SEC_8K_ITEMS, SEC_FORM_NAMES } from '../lib/valuation.js';
import * as OW from '../lib/ownership.js';

const EQUITY = ['US', 'KR', 'JP', 'HK', 'CN', 'TW', 'ETC'];
const unitFor = (v) => { const a = Math.abs(v) || 0; return a >= 1e12 ? [1e12, '조'] : a >= 1e8 ? [1e8, '억'] : a >= 1e4 ? [1e4, '만'] : [1, '']; };
const ratioText = (it) => (!it || !isNum(it.value) ? '-' : it.fmt === 'x' ? fmt.x(it.value, Math.abs(it.value) < 10 ? 2 : 1) : fmt.pct(it.value, 1));
const byDate = (arr) => [...(arr || [])].filter((p) => p && isNum(p.value)).sort((a, b) => (a.date < b.date ? -1 : 1));
const head = (t, sub) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, t), sub ? h('span', { class: 'sub' }, sub) : null);
const statT = (label, value, sub, title) => { const s = stat(label, value, sub); if (title) s.title = title; return s; };
const noFund = (v) => note(`재무제표 자료가 없어 비워 둡니다${v.errors && v.errors.fund ? ` (${v.errors.fund})` : ''}.`);
const factorText = (f) => (f >= 1 ? `÷ ${fmt.num(f, Number.isInteger(f) ? 0 : 2)}` : `× ${fmt.num(1 / f, Math.abs(1 / f - Math.round(1 / f)) < 1e-9 ? 0 : 2)}`);
const FCF_KEYS = ['fcfYield', 'fcfMargin', 'pfcf', 'cashConv'];
// 주가 단위로 된 금액을 큰 단위 통화로 적는다(런던 종목: 펜스 → 파운드). 단위 이름은 '펜스'처럼 짧게
const money = (F, v, d = 1) => `${fmt.compact(v / F.per, d)} ${F.money}`;
const unitName = (ccy) => (UNIT_NAME[ccy] ? UNIT_NAME[ccy].replace(/\(.*$/, '') : ccy);
// 출처가 비워 보내 다른 항목으로 다시 계산한 값의 알림. parts: 볼 기간 종류
const FILL_NAME = { TotalRevenue: '매출', EBITDA: 'EBITDA' };
function filledNote(F, parts) {
  const by = new Map(); for (const p of parts) for (const [k, how] of Object.entries((F.fund.filled || {})[p] || {})) by.set(k, how);
  const list = [...by].map(([k, how]) => `${FILL_NAME[k] || k} = ${how}`); if (parts.length === 1 && (F.fund[parts[0]].DilutedEPS || []).some((p) => p.derived)) list.push('주당순이익 = 순이익(우선주 배당을 뺀 것) ÷ 그 기간 말의 주식 수');
  if (!list.length) return null;
  return note(`* 출처가 비워 보내 다른 항목에서 다시 계산한 값입니다: ${list.join(' · ')}.`, [...by.values()].some((x) => /영업수익/.test(x)) ? ' 은행·보험사의 영업수익은 회사가 발표한 매출과 다를 수 있습니다.' : '');
}
const basisNode = (F, ccy) => { const b = shareBasisText(F, ccy); return !b ? null : b.level === 'warn' ? warn(b.text) : note(b.text); };

// ---------------------------------------------------------------- ② 재무 추이
const FLOW = [['TotalRevenue', '매출', '--s1'], ['OperatingIncome', '영업이익', '--s2'], ['NetIncome', '순이익', '--s3'], ['FreeCashFlow', '잉여현금흐름', '--s4']];
const LINES = [['TotalRevenue', '매출'], ['GrossProfit', '매출총이익'], ['OperatingIncome', '영업이익'], ['NetIncome', '순이익'], ['EBITDA', 'EBITDA'], ['OperatingCashFlow', '영업현금흐름'], ['CapitalExpenditure', '설비투자'],
  ['FreeCashFlow', '잉여현금흐름'], ['DilutedEPS', '희석 주당순이익', true], ['TotalAssets', '총자산'], ['StockholdersEquity', '자기자본'], ['TotalDebt', '차입금'], ['CashCashEquivalentsAndShortTermInvestments', '현금·단기투자']];

function trendBody(F) {
  const fund = F.fund, fc = F.finCurrency, body = h('div', { class: 'col' });
  let mode = store.get('val:period', 'annual') === 'quarterly' ? 'quarterly' : 'annual';
  const draw = () => {
    const D = fund[mode] || {}, dates = [...new Set(FLOW.flatMap(([k]) => byDate(D[k]).map((p) => p.date)))].sort();
    if (!dates.length) { mount(body, note(`${mode === 'annual' ? '연간' : '분기'} 자료가 비어 있습니다.`)); return; }
    const val = (k, d) => { const p = (D[k] || []).find((x) => x.date === d); return p && isNum(p.value) ? p.value : NaN; }, made = (k) => (D[k] || []).some((p) => p.derived);
    const cats = dates.map((d) => d.slice(0, 7)), rev = dates.map((d) => val('TotalRevenue', d)), mg = (k) => dates.map((d, i) => (rev[i] > 0 ? val(k, d) / rev[i] : NaN));
    // 바로 앞 분기(80~100일)·회계연도(350~380일)일 때만 증감을 낸다. 가운데가 빠졌으면 다른 때와 견주게 된다
    const nextTo = (a, b) => { const x = (Date.parse(b) - Date.parse(a)) / 86400000; return mode === 'annual' ? x >= 350 && x <= 380 : x >= 80 && x <= 100; };
    const rows = [...LINES.map(([k, label, eps]) => ({ k, label: made(k) ? `${eps ? '주당순이익' : label} *` : label, eps })).filter((r) => dates.some((d) => isNum(val(r.k, d)))), { label: `매출 증감(직전 ${mode === 'annual' ? '연도' : '분기'} 대비)`, growth: true }];
    mount(body,
      xyPlot({ height: 210, xType: 'category', categories: cats, yFormat: (x) => fmt.compact(x, 0), title: `${mode === 'annual' ? '연간' : '분기'} 매출·이익·잉여현금흐름`, series: FLOW.map(([k, name, color]) => ({ name, type: 'bar', color, y: dates.map((d) => val(k, d)) })) }),
      xyPlot({ height: 150, xType: 'category', categories: cats, yFormat: (x) => fmt.pct(x, 0), title: '이익률', series: [{ name: '매출총이익률', color: '--s5', y: mg('GrossProfit') }, { name: '영업이익률', color: '--s2', y: mg('OperatingIncome') }, { name: '순이익률', color: '--s3', y: mg('NetIncome') }] }),
      table({ columns: [{ key: 'label', label: `항목 (${fc})` }, ...dates.map((d, i) => ({ key: d, label: cats[i], align: 'r', render: (r) => (r.growth ? (i > 0 && rev[i - 1] > 0 && nextTo(dates[i - 1], d) ? fmt.spct(rev[i] / rev[i - 1] - 1, 1) : '-') : r.eps ? fmt.num(val(r.k, d), 2) : fmt.compact(val(r.k, d), 1)) }))], rows }),
      filledNote(F, [mode]), (fund.epsHeld || []).includes(mode) ? note(`출처가 주당순이익을 보내지 않았습니다. ${mode === 'annual' ? '연간' : '분기'} 주식 수도 중간에 5% 넘게 바뀌어, 순이익 ÷ 주식 수로 채우지 않고 비웠습니다. 한국 종목은 출처의 주식 수에 우선주가 들었다 빠졌다 하는 일이 있습니다.`) : null, note('열 머리의 연-월은 회계 기간이 끝난 달입니다. Yahoo Finance 재무 시계열(비공식)은 연간 4개 연도, 분기 5개 분기 안팎만 줍니다.'));
  };
  draw();
  return [h('div', { class: 'row' }, segmented([['annual', '연간'], ['quarterly', '분기']], mode, (m) => { mode = m; store.set('val:period', m); draw(); }, '기간'), h('span', { class: 'muted' }, `단위: ${fc} (조·억·만으로 줄여 적음)`)), body];
}

// ---------------------------------------------------------------- ④ DCF
// 금액은 모두 주가와 같은 단위로 셈하고(런던 종목은 펜스), 화면에는 큰 단위 통화로 적는다.
// 저장: dcf:종목 = { 바꾼 값들, interest?: false(이자를 되돌리지 않음), unit: 금액을 적은 단위 }. 단위가 지금과 다른 기록을 읽는 법은 lib/valuation.js 의 readDcf.
// capKeep: 할인율 도우미에서 손으로 바꾼 값. 새 값으로 다시 그려도 지워지지 않게 보기가 들고 있다.
function dcfBody(v, sym, capKeep) {
  const F = v.F, R = F.ratios, d = v.dcfInfo, ccy = v.bars.currency, per = F.per, ac = F.money, price = F.price, cmp = F.sameCurrency && isNum(price) && price > 0, cash = d.cash, adj = cash.adj, use = F.sameCurrency ? ccy : F.finCurrency, pu = unitName(use);
  const key = `dcf:${sym}`, saved = store.get(key, {}) || {}, oldFcf = !saved.unit && isNum(saved.fcf0) && isNum(adj); let { over, held, inp } = dcfInputs(v, saved);
  const on = () => over.interest !== false;   // 이자를 내기 전 값으로 맞추는가
  const baseNow = () => ({ ...d.base, ...(on() ? {} : { fcf0: cash.raw }) });
  const [u, un] = unitFor(Math.max(Math.abs(d.base.fcf0) || 0, Math.abs(d.base.netDebt) || 0) / per), [su, sun] = unitFor(d.base.shares);
  const inputs = h('div', { class: 'row' }), res = h('div', { class: 'col' }), capOut = h('div', { class: 'col' }), overNote = h('div', { class: 'col' }), intro = h('div');
  const amt = (x) => `${fmt.compact(x / per)} ${ac}`, pr = (x) => fmt.price(x, use);
  const FL = periodFlows(F.calc), years = byDate((F.calc.annual || {}).FreeCashFlow).slice(-3).map((p) => unleveredFcf(FL, p.date, { taxRate: DCF_TAX, netDebt: R.netDebt }));
  const avgOf = () => (years.length >= 2 ? years.reduce((a, y) => a + (on() ? y.value : y.raw), 0) / years.length : NaN);
  const changed = () => Object.keys(over).length, save = () => store.set(key, writeDcf(over, held, use));
  const heldText = () => `전에 넣어 둔 ${[['fcf0', '기준 잉여현금흐름'], ['netDebt', '순차입금']].filter(([k]) => isNum(held[k])).map(([, l]) => l).join('과 ')}은 ${unitName(held.unit)} 단위인데, 지금은 환율을 받지 못해 바꿔 쓸 수 없습니다. 기록은 그대로 두었고 환율을 받으면 다시 씁니다. 그때까지 새로 넣는 금액은 이 화면에서만 쓰고 저장하지 않습니다.`;
  const drawOver = () => { mount(intro, note(dcfIntro(cash, on()))); mount(overNote, h('span', { class: 'muted' }, changed() ? `직접 바꾼 값 ${changed()}개${held ? '' : ' (이 브라우저에 기억해 둠)'}` : '기본 가정 그대로'), held ? warn(heldText()) : null); };

  const drawRes = () => {
    if (d.financial && !Object.keys(over).length) { mount(res, note('금융업이라 기본 가정으로 계산한 주당 가치는 내지 않습니다. 위 칸의 값을 직접 바꾸면 그 값으로 계산해 볼 수 있지만, 은행·보험·증권의 잉여현금흐름은 회사의 벌이를 나타내지 못하므로 참고로도 쓰기 어렵습니다.')); return; }
    if (!(inp.fcf0 > 0)) { mount(res, note('기준 잉여현금흐름이 0 이하라서 계산하지 않았습니다. 이 방법은 현금흐름이 플러스인 회사에만 맞습니다. 위 칸에 0보다 큰 값(예: 정상적인 해의 값)을 넣으면 그 값으로 계산합니다.')); return; }
    const r = dcf(inp), fcfAvg = avgOf(), ny = years.length;
    if (r.error) { mount(res, warn(r.error)); return; }
    const ps = r.perShare, cats = ['기준', ...r.rows.map((x) => `${x.year}년 뒤`)];
    const waccs = [-0.02, -0.01, 0, 0.01, 0.02].map((x) => inp.wacc + x), gs = [-0.01, -0.005, 0, 0.005, 0.01].map((x) => inp.terminalGrowth + x), M = dcfSensitivity(inp, waccs, gs);
    const ig = cmp ? reverseDcf(inp, price) : NaN;
    mount(res,
      h('div', { class: 'row' }, h('span', { class: 'big' }, pr(ps)), h('span', { class: 'muted' }, `${pu} · 이 가정으로 계산한 주당 가치`),
        cmp ? [h('span', { class: 'muted' }, `현재가 ${fmt.price(price, ccy)} 대비`), chg(ps / price - 1, 1)] : h('span', { class: 'muted' }, '재무제표 통화를 주가 통화로 바꿀 환율을 받지 못해 현재가와 견주지 않습니다')),
      r.terminalShare > 0.75 ? warn(`잔존가치가 기업가치의 ${fmt.pct(r.terminalShare, 0)}를 차지합니다. 영구 성장률과 할인율을 조금만 바꿔도 결과가 크게 달라집니다.`) : null,
      ps <= 0 ? warn('순차입금이 기업가치보다 커서 주당 가치가 0 이하로 나옵니다. 이 방법이 맞지 않는 경우일 수 있습니다.') : null,
      fcfAvg > 0 && inp.fcf0 > fcfAvg * 1.8 ? warn(`기준 잉여현금흐름(${amt(inp.fcf0)})이 최근 ${ny}개 연도 평균(${amt(fcfAvg)})의 ${fmt.x(inp.fcf0 / fcfAvg, 1)}입니다. 최근에 급히 늘어난 값이라, 업황을 타는 회사면 이 값을 그대로 늘려 잡은 결과가 크게 부풀 수 있습니다. 평균값도 넣어서 견줘 보세요.`) : null,
      fcfAvg > 0 && inp.fcf0 > 0 && inp.fcf0 < fcfAvg * 0.5 ? note(`기준 잉여현금흐름(${amt(inp.fcf0)})이 최근 ${ny}개 연도 평균(${amt(fcfAvg)})의 절반에 못 미칩니다. 잠깐 줄어든 값이라면 결과가 낮게 나옵니다.`) : null,
      h('div', { class: 'grid g2' },
        h('div', { class: 'col' },
          xyPlot({ height: 200, xType: 'category', categories: cats, yFormat: (x) => fmt.compact(x / per, 0), title: `잉여현금흐름 예측과 현재가치 (${ac})`,
            series: [{ name: '예측 잉여현금흐름', type: 'bar', color: '--s4', y: [inp.fcf0, ...r.rows.map((x) => x.fcf)] }, { name: '현재가치(할인 뒤)', type: 'bar', color: '--s7', y: [NaN, ...r.rows.map((x) => x.pv)] }] }),
          kv([[`예측 ${r.rows.length}년 현재가치 합`, amt(r.sumPv)], ['잔존가치(예측 기간 뒤, 영구 성장 가정)', amt(r.terminalValue)], ['잔존가치의 현재가치', amt(r.pvTerminal)], ['기업가치 (위 두 현재가치의 합)', amt(r.enterpriseValue)],
            [inp.netDebt < 0 ? '순현금 (더함)' : '순차입금 (뺌)', amt(Math.abs(inp.netDebt))], ['자기자본 가치', amt(r.equityValue)], ['주식 수', `${fmt.compact(inp.shares)}주`], ['주당 가치', `${pr(ps)} ${pu}`]]),
          h('div', null, h('div', { class: 'muted' }, '기업가치에서 차지하는 몫'), barList([{ label: '예측 기간', value: r.sumPv / r.enterpriseValue }, { label: '잔존가치', value: r.terminalShare }], { max: 1, color: '--s7', labelWidth: 70, format: (x) => fmt.pct(x, 0) }))),
        h('div', { class: 'col' },
          heatGrid({ rows: waccs.map((x) => `할인율 ${fmt.pct(x, 1)}`), cols: gs.map((x) => `영구성장 ${fmt.pct(x, 1)}`), values: cmp ? M.map((row) => row.map((x) => x / price - 1)) : M, format: cmp ? (x) => fmt.spct(x, 0) : (x) => pr(x),
            scale: cmp ? 'diverging' : 'sequential', max: cmp ? 0.8 : null, mark: [2, 2], title: cmp ? '민감도: 주당 가치가 현재가보다 몇 % 높은지(+) 낮은지(-)' : `민감도: 주당 가치 (${pu})`,
            cellTitle: (i, j, x) => `할인율 ${fmt.pct(waccs[i], 1)}, 영구 성장률 ${fmt.pct(gs[j], 1)} → 주당 ${pr(M[i][j])}${cmp ? ` (현재가 대비 ${fmt.spct(x, 0)})` : ''}` }),
          note('테두리 친 가운데 칸이 지금 넣은 가정입니다. 빈칸은 할인율이 영구 성장률보다 크지 않아 계산할 수 없는 조합입니다.'),
          h('p', null, h('b', null, '역산 '), !cmp ? '주가 통화로 바꿀 환율이 있을 때만 합니다.' : isNum(ig) ? `지금 주가(${fmt.price(price, ccy)})에 맞추려면 첫해 성장률이 약 ${fmt.pct(ig, 1)}여야 합니다(다른 가정은 그대로 둘 때). 지금 넣은 값은 ${fmt.pct(inp.growth, 1)}입니다.` : '첫해 성장률 -50%~+150% 범위에서는 지금 주가에 맞는 값을 찾지 못했습니다.'))));
  };

  const set = (k, x) => { inp[k] = x; over[k] = x; save(); drawRes(); drawOver(); };
  const num = (k, label, scale, opt = {}, hint = null) => field(label, numInput(isNum(inp[k]) ? +(inp[k] / scale).toFixed(2) : '', (x) => set(k, x * scale), { width: 96, ...opt }), hint);
  const ul = (name) => `${name ? `${name} ` : ''}${ac}`;
  // 이자를 되돌릴지 바꾸면 손으로 넣은 기준 잉여현금흐름은 지운다(어느 기준의 값인지 알 수 없게 되므로)
  const setInterest = (pre) => { delete over.fcf0; if (held) { delete held.fcf0; if (!isNum(held.netDebt)) held = null; } if (pre) delete over.interest; else over.interest = false; save(); inp = { ...baseNow(), ...over }; drawInputs(); drawRes(); drawOver(); };
  // 칸을 새로 그려도 자판 초점이 같은 칸에 남게 한다(그러지 않으면 다음 Tab 이 화면 맨 위로 간다)
  const drawInputs = () => { const spots = () => [...inputs.querySelectorAll('input, button')], i = spots().indexOf(document.activeElement); mountInputs(); if (i >= 0 && spots()[i]) spots()[i].focus({ preventScroll: true }); };
  const endLabel = h('span'), drawEnd = () => mount(endLabel, `마지막 해(${inp.years}년째) 성장률 (%)`), yearsIn = numInput(inp.years, (x) => { set('years', Math.max(1, Math.min(20, Math.round(x)))); yearsIn.value = inp.years; drawEnd(); }, { min: 1, max: 20, step: 1, width: 70 });
  const mountInputs = () => { yearsIn.value = inp.years; drawEnd(); mount(inputs,
    num('fcf0', `기준 잉여현금흐름 (${ul(un)})`, u * per, {}, isNum(adj) && on() ? '이자를 내기 전' : null), num('growth', '첫해 성장률 (%)', 0.01, { step: 0.5 }), num('growthEnd', endLabel, 0.01, { step: 0.5 }),
    field('예측 연수', yearsIn),
    num('terminalGrowth', '영구 성장률 (%)', 0.01, { step: 0.25 }), num('wacc', '할인율 (%)', 0.01, { step: 0.25 }), num('netDebt', `순차입금 (${ul(un)})`, u * per, {}, '음수면 순현금'), num('shares', `주식 수 (${sun}주)`, su, { min: 0 }),
    button('기본 가정으로', () => { over = {}; held = null; save(); inp = { ...d.base }; drawInputs(); drawRes(); drawOver(); toast('기본 가정으로 되돌렸습니다'); }, 'sm'),
    isNum(adj) ? checkbox(`이자를 내기 전 값으로 맞추기 (${adj > 0 ? '+' : ''}${amt(adj)})`, on(), setInterest) : null); };

  // 할인율 도우미
  const away = benchmarkNotes(v.bench).away, cap = { rf: v.rf, beta: isNum(v.risk.beta) && !away ? +v.risk.beta.toFixed(2) : 1, erp: 0.05, costOfDebt: Math.max(v.rf + 0.015, 0.045), taxRate: DCF_TAX, ...capKeep };
  const drawCap = () => {
    const w = capmWacc({ ...cap, equity: isNum(capOf(R)) ? capOf(R) : 1, debt: isNum(R.debt) && isNum(capOf(R)) ? R.debt : 0 });
    mount(capOut, kv([['자기자본비용 = 무위험 금리 + 베타 × 위험 프리미엄', fmt.pct(w.costOfEquity, 2)], ['세후 차입 비용', fmt.pct(w.afterTaxDebt, 2)], ['자기자본 : 차입금 비중(시가총액 기준)', `${fmt.pct(w.we, 0)} : ${fmt.pct(w.wd, 0)}`], ['가중평균자본비용(WACC)', fmt.pct(w.wacc, 2)]]),
      h('div', { class: 'row' }, button(`이 값(${fmt.pct(w.wacc, 2)})을 할인율에 넣기`, () => { set('wacc', +w.wacc.toFixed(4)); drawInputs(); }, 'sm')));
  };
  const capNum = (k, label, scale, step) => field(label, numInput(+(cap[k] / scale).toFixed(2), (x) => { cap[k] = x * scale; capKeep[k] = cap[k]; drawCap(); }, { step, width: 84 }));
  const capInputs = h('div', { class: 'row' }, capNum('rf', `무위험 금리 (%)${v.rfFromData ? ' · 미국 10년 금리' : ' · 미국 10년 금리를 받지 못해 정해 둔 값'}`, 0.01, 0.1), capNum('beta', `베타${away || !v.risk.benchName ? '' : isNum(v.risk.beta) ? ` · ${v.risk.benchName} 대비 ${betaSpan(v.risk)}` : ' · 잴 자료가 모자라 1'}`, 1, 0.05), capNum('erp', '위험 프리미엄 (%)', 0.01, 0.25), capNum('costOfDebt', '차입 비용 (%)', 0.01, 0.25), capNum('taxRate', '세율 (%)', 0.01, 1));

  drawInputs(); drawRes(); drawOver(); drawCap();
  return [intro,
    !d.usable ? warn(`${d.reason || '기본 가정을 만들 수 없습니다'}. 아래 칸에 값을 직접 넣으면 계산은 해 볼 수 있습니다.`) : null,
    R.shareFactor !== 1 ? note(`주식 수는 주가 1주 기준으로 맞춘 값입니다(재무제표 주식 수 ${factorText(R.shareFactor)}). 맨 위 '한 줄 요약'의 안내를 보세요.`) : null,
    F.pref ? note(PREF_DCF) : null,
    inputs, overNote, isNum(adj) && F.finCurrency !== 'USD' ? note('국제회계기준을 쓰는 회사 가운데는 이자 낸 돈을 영업활동이 아니라 재무활동으로 적는 곳이 있습니다(유럽 회사에 많습니다). 그런 회사의 잉여현금흐름은 이미 이자를 내기 전 값이니, 위의 \'이자를 내기 전 값으로 맞추기\'를 끄세요. 어디에 적었는지는 회사 현금흐름표에서 볼 수 있습니다.') : null, oldFcf ? note('전에 저장해 둔 기준 잉여현금흐름을 쓰고 있습니다. 이자를 낸 뒤의 값으로 넣은 것이라면 \'기본 가정으로\'를 눌러 새 기준으로 바꾸세요.') : null, res,
    h('details', null, h('summary', null, '기본 가정을 정한 방법'), h('ul', { class: 'note' }, d.why.map((w) => h('li', null, w)))),
    h('details', null, h('summary', null, '할인율 도우미 (CAPM으로 가중평균자본비용 계산)'), capInputs, capOut, note(away ? `${away} 그래서 할인율에는 베타 1을 씁니다.` : isNum(v.risk.beta) ? `베타는 ${betaSpan(v.risk)}의 일간 수익률로 잰 값이고 기본 가정에서는 0.6~2.0 범위로 제한해 씁니다.` : '지수와 함께 거래된 날이 60일이 안 되거나 지수를 받지 못해 베타를 1로 두었습니다.',  ' 미국 밖 종목에도 무위험 금리는 미국 10년 금리를 기본으로 넣으니 필요하면 고쳐 주세요.')),
    note('DCF는 앞날의 현금흐름 가정을 현재가치로 바꾼 계산입니다. 가정이 틀리면 결과도 틀립니다. 한 가지 값이 아니라 민감도 표의 범위로 읽어 주세요.')];
}

// ---------------------------------------------------------------- SEC 장기 추이(미국)
const SEC_LINES = [['revenue', '매출', '--s1'], ['operatingIncome', '영업이익', '--s2'], ['netIncome', '순이익', '--s3']];
async function secBody(sym) {
  const [facts, mb] = await Promise.all([getSecFacts(sym), getBars(sym, '1mo', 'max').catch(() => null)]);
  const S = facts.series || {}, rev = byDate(S.revenue), ni = byDate(S.netIncome), eps = byDate(S.epsDiluted);
  if (rev.length < 2 && eps.length < 2) return note('이 종목은 SEC 연간 재무 자료가 비어 있습니다(외국 기업, ETF, 상장한 지 얼마 안 된 회사 등).');
  const splits = mb ? mb.splits || [] : null, cur = facts.currency || '회사 보고 통화', Q = secQuarters(facts, splits);
  // 주당순이익은 보고서를 낸 날 뒤에 있었던 액면분할·병합만큼 나눠 지금 주식 수 기준으로 맞춘다. 회사를 떼어 내면서 주가만 고친 비율은 쓰지 않는다(lib/valuation.js 의 splitInfo).
  const fs = splits ? eps.map((p) => epsShareFactor(p.filed || p.date, splits, facts)) : null, spun = !!fs && fs.some((f) => f.spinoffs);
  const years = (ds) => { const y = ds.map(fiscalYear); return y.map((x, i) => (y.indexOf(x) !== y.lastIndexOf(x) ? ds[i].slice(0, 7) : x)); };
  // 두 보기가 같은 그림을 쓴다: cols = 가로축 날짜, at(항목, 날짜) = 값
  const aDates = [...new Set([...rev, ...ni].map((p) => p.date))].sort(), aMap = Object.fromEntries(SEC_LINES.map(([k]) => [k, new Map(byDate(S[k]).map((p) => [p.date, p.value]))]));
  const qMap = new Map(Q.rows.map((r) => [r.date, r])), VIEW = {
    annual: { word: '회계연도별', cats: years, dates: aDates, at: (k, d) => aMap[k].get(d), type: 'bar', eps: eps.map((p, i) => ({ date: p.date, value: fs ? p.value / fs[i].factor : p.value })), unclear: !!fs && fs.some((f) => f.unclear) },
    quarter: { word: '분기별', cats: (ds) => ds.map((d) => d.slice(0, 7)), dates: Q.rows.filter((r) => SEC_LINES.some(([k]) => isNum(r[k]))).map((r) => r.date), at: (k, d) => qMap.get(d)[k], type: 'line', eps: Q.rows.filter((r) => isNum(r.epsDiluted)).map((r) => ({ date: r.date, value: r.epsDiluted })), unclear: Q.unclear } };
  const titled = (title, o) => h('div', { class: 'col' }, h('div', { class: 'muted' }, title), xyPlot({ ...o, title }));   // 그림의 title 은 화면 읽기용이라 통화가 보이도록 글로도 적는다
  const qTable = () => { const made = (k, f) => (r) => `${f(isNum(r[k]) ? r[k] : NaN)}${r.made[k] ? ' *' : ''}`;
    return h('details', null, h('summary', null, '분기 값을 표로 보기'), table({ maxHeight: 360, rows: [...Q.rows].reverse(), columns: [{ key: 'date', label: '분기 끝난 날' }, ...SEC_LINES.map(([k, l]) => ({ key: k, label: l, align: 'r', render: made(k, (x) => fmt.compact(x)) })), { key: 'epsDiluted', label: '희석 주당순이익', align: 'r', render: made('epsDiluted', (x) => fmt.num(x, 2)) }] })); };
  const body = h('div', { class: 'col' }), draw = (mode) => {
    const V = VIEW[mode], last = V.dates[V.dates.length - 1], ended = SEC_LINES.map(([k, l]) => [l, V.dates.filter((d) => isNum(V.at(k, d))).pop()]).filter(([, d]) => d && d < last), old = (Date.now() - Date.parse(last)) / 86400000 > 500;
    const skipped = V.dates.filter((d, i) => i > 0 && Date.parse(d) - Date.parse(V.dates[i - 1]) > 120 * 86400000).length;
    mount(body, h('div', { class: 'grid g2' },
      !V.dates.length ? note('매출과 이익 자료가 없습니다.') : titled(`${V.word} 매출·영업이익·순이익 (${cur})`, { height: 220, xType: 'category', categories: V.cats(V.dates), yFormat: (x) => fmt.compact(x, 0), series: SEC_LINES.map(([k, name, color]) => ({ name, type: V.type, color, y: V.dates.map((d) => { const x = V.at(k, d); return isNum(x) ? x : NaN; }) })) }),
      V.eps.length >= 2 ? titled(`${V.word} 희석 주당순이익 (${cur})`, { height: 220, xType: 'category', categories: V.cats(V.eps.map((p) => p.date)), yFormat: (x) => fmt.num(x, 2), legend: true, series: [{ name: splits ? '희석 주당순이익(액면분할 반영)' : '희석 주당순이익(보고 당시 값)', type: 'bar', color: '--s6', y: V.eps.map((p) => p.value) }] }) : note('주당순이익 자료가 없습니다.')),
    V.unclear ? warn('회사를 떼어 내면서 주식 병합도 함께 한 때가 있어, 그 앞의 주당순이익을 지금 주식 수에 맞추지 못했습니다. ', mode === 'annual' ? '그 앞뒤의 막대는 바로 견줄 수 없습니다.' : '분기 그림에서는 그때의 값을 비웠습니다.') : null,
    old ? warn(`이 자료는 ${last}에서 끝납니다. 그 뒤의 보고는 SEC의 숫자 자료에 아직 없습니다.`) : null,
    ended.length ? note(`중간에 끊긴 항목: ${ended.map(([l, d]) => `${l}(${d}까지)`).join(', ')}. 회사가 그 뒤로 이 항목을 따로 적지 않았거나 이름을 바꾼 것입니다.`) : null,
    mode === 'quarter' && Q.odd.length ? note(`${Q.odd.map((d) => `${fiscalYear(d)}년`).join(', ')}은 일부 값을 비웠습니다. 분기 매출을 더한 값이 연간 매출과 크게 다르거나, 계산한 4분기가 앞뒤 해와 너무 달랐습니다. 회사가 사업을 떼어 낸 뒤 지난 값을 고쳐 적었거나, 출처에서 다른 항목의 값이 섞인 때입니다.`) : null,
    mode === 'quarter' ? [qTable(), note('* 4분기를 따로 보고하지 않는 회사가 많습니다. 그런 해의 4분기는 연간 값에서 앞 세 분기를 빼서 계산했습니다. 사업을 떼어 판 뒤 연간 값만 조금 고쳐 적은 해는 걸러 내지 못해, 실제 4분기와 다를 수 있습니다. 주당순이익은 분기마다 주식 수가 달라, 이렇게 계산한 값은 어림값입니다.', skipped ? ` 자료에 없는 분기가 있어 ${skipped}곳은 건너뛰고 이어 그렸습니다.` : '')] : null);
  };
  const hasQ = VIEW.quarter.dates.length >= 2; draw('annual'); const since = aDates[0] || eps[0].date;
  return [h('div', { class: 'stats' }, stat('매출 5년 연평균 성장', fmt.spct(yearsCagr(rev, 5), 1), `${rev.length}개 연도 자료`), stat('매출 10년 연평균 성장', fmt.spct(yearsCagr(rev, 10), 1), ''), stat('순이익 5년 연평균 성장', fmt.spct(yearsCagr(ni, 5), 1), '시작 해와 끝 해가 모두 흑자일 때만 계산'), stat('순이익 10년 연평균 성장', fmt.spct(yearsCagr(ni, 10), 1), '')),
    h('div', { class: 'row' }, hasQ ? segmented([['annual', '연간'], ['quarter', '분기']], 'annual', draw, '기간') : null, h('span', { class: 'muted' }, hasQ ? `연간 ${since}부터, 분기 ${VIEW.quarter.dates[0]}부터` : `연간 ${since}부터. 분기 값은 이 자료에 없습니다(외국 회사는 대개 내지 않습니다)`)), body,
    facts.partial ? warn('회사 번호가 바뀌기 전의 자료를 받지 못해 옛 값이 빠져 있습니다. 잠시 뒤 다시 열면 다시 받습니다.') : null,
    cur !== 'USD' ? note(`이 회사는 달러가 아니라 ${josa(cur, '으로/로')} 보고합니다. 달러로 된 주가와 바로 견주지 마세요.`) : null,
    note(`출처: 미국 SEC EDGAR(공식, 무료) · ${String(facts.entity || sym).replace(/\.$/, '')}${(facts.before || []).length ? ` · 회사 번호가 바뀌기 전(${facts.before.map((b) => b.name).filter(Boolean).join(', ') || '옛 번호'})의 보고까지 이었습니다` : ''}. 연간 그림의 가로축은 회계연도가 끝난 해입니다(1월 첫 주에 끝나면 앞 해). 회사가 보고서에 적은 값 그대로이며, 뒤에 정정 공시가 있으면 가장 늦게 낸 보고서의 값을 씁니다.`,
      (facts.tagsCut || {}).revenue ? ' 매출을 세는 방식이 달랐던 옛 값은 이어 붙이지 않았습니다.' : '',
      eps.length < 2 ? '' : splits ? ` 주당순이익은 보고서 제출일 뒤의 액면분할·병합만큼 나눠 지금 주식 수 기준으로 맞췄습니다.${spun ? ' 회사 일부를 떼어 내면서 주가를 고친 비율은 주식 수를 바꾸지 않으므로 쓰지 않았습니다.' : ''}` : ' 액면분할 내역을 받지 못해 주당순이익은 보고 당시 값 그대로입니다(분할 전후를 바로 견줄 수 없음).')];
}

// ---------------------------------------------------------------- ⑦ 공시(미국)
const formName = (f) => SEC_FORM_NAMES[f] || (/13G/.test(f) ? '5% 이상 보유(13G)' : /13D/.test(f) ? '5% 이상 보유(13D)' : f === '4/A' ? '내부자 거래 정정' : /^(10-[KQ]|20-F|40-F).*\/A$/.test(f) ? '정기 보고서 정정' : /^NT 10-/.test(f) ? '정기 보고서 제출 지연 통지' : /^8-K12/.test(f) ? '수시 공시(회사 승계 통지)' : f === '144/A' ? '내부자 매도 예정 정정' : /^[86]-K\/A$/.test(f) ? '수시 공시 정정' : '');
const FILING_GROUPS = [['core', '정기·수시 보고', /^(10-K|10-Q|8-K|20-F|40-F|6-K)/], ['insider', '내부자 거래', /^(3|4|5|144)(\/A)?$/], ['holders', '대량 보유·기관', /13[GDF]/], ['all', '전체', /./]];
const FILING_SHOW = { all: 300, year: 1000 };   // 한 번에 그리는 줄 수: 모든 연도, 한 해(수천 줄을 그리면 화면이 멈칫한다)
async function filingsBody(sym) {
  const r = await getSecFilings(sym), c = r.counts || {}, olderSets = r.older || [], body = h('div', { class: 'col' }), tools = h('div', { class: 'row' }), statEl = h('div', { class: 'stats' }), moreEl = h('div', { class: 'col' });
  let all = r.filings || [], g = 'core', year = 'all', old = null;
  if (!all.length) return note('SEC에 이 종목의 공시가 없습니다.');
  const from = all[all.length - 1].filed, total = (re) => Object.entries(c).reduce((s, [k, n]) => s + (re.test(k) ? n : 0), 0), oldest = () => all[all.length - 1].filed;
  // 정기·수시 보고는 빠짐없이 받으므로 목록에서 세고, 일부만 받는 내부자 거래 등은 EDGAR 가 센 최근 기록의 수를 적는다
  const drawStats = () => {
    const reg = (label, re) => { const x = all.filter((f) => re.test(f.form) && !/\/A$/.test(f.form)); return x.length ? stat(label, `${fmt.int(x.length)}건`, `${[...new Set(x.map((f) => f.form))].join(', ')} · ${oldest().slice(0, 4)}년부터`) : null; };
    const rest = (label, re) => (total(re) ? stat(label, `${fmt.int(total(re))}건`, `${from.slice(0, 4)}년부터`) : null);
    mount(statEl, reg('연차 보고서', /^(10-K|20-F|40-F)/), reg('분기 보고서', /^10-Q/), reg('수시 공시', /^(8-K|6-K)/), rest('내부자 거래(Form 4)', /^4(\/A)?$/), rest('내부자 매도 예정(144)', /^144(\/A)?$/), rest('5% 이상 보유(13G·13D)', /13[GD]/), rest('이 회사가 낸 기관 보유 내역(13F)', /^13F/));
  };
  const draw = () => {
    const re = FILING_GROUPS.find((y) => y[0] === g)[2], inG = all.filter((x) => re.test(x.form)), hit = inG.filter((x) => year === 'all' || x.filed.slice(0, 4) === year), rows = hit.slice(0, year === 'all' ? FILING_SHOW.all : FILING_SHOW.year), n = total(re);
    const cut = g !== 'core' && !old && n > inG.length;
    mount(body, h('div', { class: 'muted' }, hit.length ? `${fmt.int(hit.length)}건${hit.length > rows.length ? ` 가운데 최근 ${rows.length}건을 보여 줍니다${year === 'all' ? '. 그 앞의 것은 연도를 고르면 나옵니다' : ''}` : ''}${year === 'all' ? ` · ${hit[hit.length - 1].filed} ~ ${hit[0].filed}` : ''}` : ''),
      table({ maxHeight: 420, empty: year === 'all' ? '이 묶음의 서류가 받은 목록에 없습니다' : `${year}년에 낸 것이 없습니다`, rows, columns: [{ key: 'filed', label: '제출일', width: '92px' },
        { key: 'form', label: '서류', render: (x) => h('span', null, h('b', null, x.form), formName(x.form) ? ` ${formName(x.form)}` : '') },
        { key: 'items', label: '내용', render: (x) => (x.items ? String(x.items).split(',').map((s) => s.trim()).filter(Boolean).map((s) => `${s} ${SEC_8K_ITEMS[s] || ''}`.trim()).join(' · ') : x.desc && x.desc.replace(/^form\s+/i, '') !== x.form ? x.desc : '') },
        { key: 'period', label: '기준일', width: '92px' },
        { key: 'url', label: '원문', render: (x) => (/^https:\/\/www\.sec\.gov\//.test(x.url || '') ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, '열기 ↗') : '') }] }),
      cut ? note(`이 묶음은 최근 제출 기록에 ${fmt.int(n)}건이 있지만 최근 ${fmt.int(inG.length)}건만 받았습니다.${inG.length * 5 < n ? ' 은행처럼 상품 안내 서류를 하루에도 수십 건씩 내는 회사는 이런 서류가 뒤로 밀립니다.' : ''}`) : null,
      old && g !== 'core' ? note(`더 불러온 ${from} 이전 것은 정기·수시 보고, 주주총회 자료, 증권 신고서, 5% 이상 보유(13D)뿐입니다. 내부자 거래는 들어 있지 않습니다.`) : null);
  };
  const drawTools = () => { const ys = [...new Set(all.map((x) => x.filed.slice(0, 4)))].sort().reverse(); if (year !== 'all' && !ys.includes(year)) year = 'all';
    mount(tools, segmented(FILING_GROUPS.map(([k, l]) => [k, l]), g, (x) => { g = x; draw(); }, '서류 묶음'), select([['all', '모든 연도'], ...ys.map((y) => [y, `${y}년`])], year, (y) => { year = y; draw(); }, { 'aria-label': '제출한 해' }), h('span', { class: 'muted' }, `${r.name || sym}${r.sic ? ` · ${r.sic}` : ''}`)); };
  // 누른 단추가 사라져도 자판 초점이 이 자리에 남게 한다
  const say = (...kids) => { const had = moreEl.contains(document.activeElement); mount(moreEl, ...kids); if (had) { moreEl.firstElementChild.tabIndex = -1; moreEl.firstElementChild.focus({ preventScroll: true }); } };
  const more = async () => {
    say(h('div', { class: 'muted', role: 'status' }, `더 오래된 공시를 받는 중입니다. ${olderSets.length > 10 ? `묶음이 ${olderSets.length}개라 1~2분 걸릴 수 있습니다.` : '10초쯤 걸립니다.'}`));
    try { old = await getSecFilings(sym, true); } catch (e) { say(errorBox(e, more)); return; }
    all = mergeFilings(all, old.filings || []); const lost = Object.keys(old.errors || {}).length;
    say(h('div', { class: 'muted', role: 'status' }, `정기·수시 보고를 ${oldest()} 것까지 불러왔습니다.`), old.partial || lost ? warn(`묶음 ${lost || 1}개를 받지 못해 중간에 빠진 때가 있을 수 있습니다. `, button('다시 받기', more, 'xs')) : null); drawStats(); drawTools(); draw();
  };
  const first = olderSets.map((f) => f.from).filter(Boolean).sort()[0], hasOld = olderSets.length > 0 || (r.before || []).length > 0;
  mount(moreEl, hasOld ? h('div', { class: 'row' }, button('더 오래된 공시 불러오기', more, 'sm'), h('span', { class: 'muted' }, first ? `${first}부터 있습니다` : '회사 번호가 바뀌기 전의 것이 있습니다')) : h('div', { class: 'muted' }, 'SEC가 전자 문서로 가진 이 회사의 공시는 이것이 전부입니다.'));
  drawStats(); drawTools(); draw();
  return [statEl, tools, body, moreEl,
    note(`출처: 미국 SEC EDGAR(공식, 무료). 처음에는 SEC가 한 번에 주는 최근 제출 기록(${from}부터)을 보여 줍니다. 정기·수시 보고는 모두 담고, 내부자 거래와 기관 보유 서류는 각각 최근 200건, 그 밖의 잔 서류는 최근 100건만 담습니다. 링크는 sec.gov 원문을 새 창으로 엽니다.`),
    note('Form 4·144·13G의 내용(누가 얼마나 사고팔았는지, 몇 %를 들고 있는지)은 풀어 읽지 않고 목록만 보여 줍니다. 13F는 이 회사가 운용사로서 낸 보유 내역이라, 다른 기관이 이 종목을 얼마나 들고 있는지는 이 목록으로 알 수 없습니다.')];
}

// ---------------------------------------------------------------- ⑧ 실적과 예상치 · 기관 보유 · 내부자 거래 (미국 상장 종목, 나스닥 공개 자료)
const US_ONLY = '미국 상장 종목만 됩니다(출처: 나스닥 공개 자료)';
const shr = (v) => (!isNum(v) ? '-' : Math.abs(v) >= 1e8 ? fmt.compact(v, 2) : Math.abs(v) >= 1e6 ? fmt.compact(v, 1) : fmt.int(v));   // 주식 수: 100만 주가 안 되면 줄이지 않는다
const clip = (text, w = 250) => h('span', { title: text, style: { display: 'inline-block', maxWidth: `${w}px`, overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'bottom' } }, text);   // 긴 이름은 자르고 마우스를 올리면 다 보인다
const signedShr = (v) => (isNum(v) && v > 0 ? `+${shr(v)}` : shr(v));
const cnt = (v, unit = '건') => (isNum(v) ? `${fmt.int(v)}${unit}` : '-');
const eps2 = (v) => fmt.num(v, 2);
const tip = (title, text) => h('span', { title }, text);
// 시세 자료에 적힌 종목 종류(EQUITY, ETF …). 머리가 이미 보낸 시세 요청을 같이 쓰므로 요청이 늘지 않는다. 못 받으면 빈 글자
const instrumentKind = (sym) => getBars(sym, '1d', '1mo').then((b) => String((b.meta && b.meta.instrumentType) || '').toUpperCase(), () => '');
const ETF_SKIP = ' 이 종목은 시세 자료에 ETF로 표시되어 있어 나스닥에 요청을 보내지 않았습니다.';
// 미국 상장 종목이 아니면 한 줄만 적는다. 출처에 그 종목 자료가 없다는 답은 오류가 아니라 안내 글로 적는다.
// ETF 는 묻지 않는다: 나스닥 공개 자료는 ETF 에 실적·기관 보유·내부자 거래를 내지 않는다(SPY·QQQ·IVV·GLD·ARKK 다섯 종목으로 확인. 기관 보유는 'Unsupported Asset Class', 나머지는 빈 답).
function usCard(el, sym, what, body, etfText) {
  if (!isUsListed(sym)) { mount(el, note(US_ONLY)); return null; }
  return fill(el, async () => {
    if (etfText && (await instrumentKind(sym)) === 'ETF') return note(etfText, ETF_SKIP);
    try { return await body(); }
    catch (e) {
      const msg = String((e && e.message) || e), up = (/\(([^()]+)\)[^()]*$/.exec(msg) || [])[1];
      if (/자료가 없습니다/.test(msg)) return note(`나스닥 공개 자료에 이 종목의 ${what} 없습니다. ETF·펀드이거나 출처가 다루지 않는 종목이면 이렇게 나옵니다.${up ? ` (출처의 답: ${up})` : ''}`);
      throw e;
    }
  });
}

// again: 이 카드를 새로 받아 다시 그리는 함수
async function earningsBody(sym, again) {
  const [e, bars] = await Promise.all([getEarnings(sym), getBars(sym, '1d', '1mo').catch(() => null)]);
  const px = bars && bars.c && bars.c.length ? bars.c[bars.c.length - 1] : NaN, ccy = (bars && bars.currency) || 'USD', sm = e.summary || {}, er = e.errors || {};
  const sur = OW.surpriseRows(e.surprise), tr = OW.trailingEps(e.surprise), yr = OW.yearlyOutlook(e.yearly, px, tr), qt = OW.forecastRows(e.quarterly);
  if (!sur.length && !qt.length && !yr.length) return note(`나스닥 공개 자료에 이 종목의 실적·예상치가 없습니다. ${sm.assetClass === 'etf' ? 'ETF는 회사 실적이 없습니다.' : '분석가 예상치가 모이지 않은 종목이면 이렇게 나옵니다.'}`);

  // 다음 발표일: 출처가 날짜를 주면 그것, 아니면 앞으로 2주 달력에서 찾는다(달력은 느릴 수 있어 이 칸만 따로 채운다)
  const nextEl = h('div', { class: 'row' }), timeText = (t) => (t === 'pre' || t === 'after' ? OW.calTimeKo(t) : '시간 미정');
  const showNext = () => {
    const dd = e.nextDate ? OW.dayDiff(OW.easternIso() || OW.localIso(), e.nextDate) : NaN, past = isNum(dd) && dd < 0;   // 출처가 지난 발표일을 아직 적어 둔 때
    if (e.nextDate && !past) { mount(nextEl, h('b', null, `${e.nextDate} (${OW.weekdayKo(e.nextDate)})`), isNum(dd) ? h('span', null, dd === 0 ? '오늘' : `${dd}일 뒤`) : null, h('span', { class: 'muted' }, '나스닥 표기 · 미국 동부 날짜 기준 · 회사가 바꿀 수 있음')); return; }
    const lost = er.date ? h('span', { class: 'muted' }, `발표일을 받지 못했습니다(${er.date}). `, button('다시 받기', again, 'xs')) : null, old = past ? h('span', { class: 'muted' }, `나스닥에 적힌 날짜 ${e.nextDate}은 이미 지났습니다`) : null;
    mount(nextEl, h('span', { class: 'muted' }, '앞으로 2주 실적 달력을 확인하는 중…'), lost);
    getEarningsCalendar(10, [sym]).then((cal) => {
      const hit = OW.findInCalendar(cal, sym), rg = OW.calendarRange(cal);
      mount(nextEl, hit ? [h('b', null, `앞으로 2주 안에 발표 예정: ${hit.date} (${OW.weekdayKo(hit.date)}) · ${timeText(hit.time)}`), isNum(hit.epsForecast) ? h('span', null, `예상 주당순이익 ${eps2(hit.epsForecast)}${isNum(hit.estimates) ? ` (예상치 ${fmt.int(hit.estimates)}개)` : ''}`) : null]
        : h('span', null, `앞으로 2주 달력에는 없음 (${rg.from} ~ ${rg.to}, 미국 동부 기준 평일 ${rg.days}일)`),
      rg.missing.length ? h('span', { class: 'muted' }, `달력 ${rg.days}일 가운데 ${rg.missing.length}일치는 받지 못했습니다`) : null, lost, old);
    }).catch((err) => mount(nextEl, errorBox(err, showNext), lost));
  };
  showNext();

  const s0 = sur[0] || null, y0 = yr[0] || null, yg = yr.find((r) => isNum(r.growth)) || null, gap = OW.targetGap(sm.target1y, px), ttmPe = OW.forwardPE(px, tr.eps), asc = [...sur].reverse();
  const stats = h('div', { class: 'stats' },
    s0 ? statT('최근 분기 주당순이익', eps2(s0.eps), `${s0.label} 분기 · 예상 ${eps2(s0.consensus)} · ${fmt.spct(s0.surprise, 2)}`, `발표일 ${s0.reported || '?'}`) : null,
    isNum(tr.eps) ? statT('최근 4분기 합', eps2(tr.eps), `${tr.from} ~ ${tr.to}${isNum(ttmPe) ? ` · PER ${fmt.x(ttmPe, 1)}` : ''}`, '발표된 분기 주당순이익 4개를 더한 값') : null,
    y0 ? statT('선행 PER', fmt.x(y0.pe, 1), isNum(px) ? `지금 주가 ${fmt.price(px, ccy)} ÷ ${y0.label} 회계연도 예상 ${eps2(y0.consensus)}` : '주가를 받지 못해 계산하지 않았습니다', '지금 주가 ÷ 연간 예상 주당순이익') : null,
    yg ? statT('예상 이익 성장률', fmt.spct(yg.growth, 1), yg.baseKind === 'reported' ? `발표 값 합 ${eps2(yg.base)} → ${yg.label} 예상 ${eps2(yg.consensus)}` : `${yg.baseLabel} 예상 ${eps2(yg.base)} → ${yg.label} 예상 ${eps2(yg.consensus)}`, '한 해 앞의 주당순이익과 견준 값') : null,
    isNum(sm.target1y) ? statT('분석가 평균 목표가(나스닥 표기)', `${fmt.price(sm.target1y, 'USD')} USD`, `${isNum(gap) ? `지금 주가 대비 ${fmt.spct(gap, 1)} · ` : ''}예측이 맞는다는 뜻이 아님`, '나스닥이 보여 주는 1년 목표가') : null);
  const recent = sur.length ? h('div', { class: 'grid g2' },
    h('div', { class: 'col' }, h('div', { class: 'muted' }, '분기 주당순이익: 실제 대 예상 (USD)'),
      xyPlot({ height: 200, xType: 'category', categories: asc.map((r) => r.label), yFormat: (x) => fmt.num(x, 2), title: '분기 주당순이익: 실제 대 예상', series: [{ name: '실제', type: 'bar', color: '--s1', y: asc.map((r) => r.eps) }, { name: '예상치', type: 'bar', color: '--s4', y: asc.map((r) => r.consensus) }] })),
    table({ caption: '최근 분기 실적 (주당순이익, USD)', rows: sur, columns: [{ key: 'reported', label: '발표일', render: (r) => r.reported || '-' }, { key: 'label', label: '분기(끝난 달)' }, { key: 'eps', label: '주당순이익', align: 'r', render: (r) => eps2(r.eps) },
      { key: 'consensus', label: '예상치', align: 'r', render: (r) => eps2(r.consensus) }, { key: 'surprise', label: '차이 %', align: 'r', render: (r) => chg(r.surprise, 2), title: '(발표 값 − 예상치) ÷ 예상치' }] }))
    : note(`지난 분기 실적 비교는 받지 못했습니다${er.surprise ? ` (${er.surprise})` : ''}.`);
  const fcHead = (first) => [{ key: 'label', label: first }, { key: 'consensus', label: '예상치', align: 'r', render: (r) => eps2(r.consensus) }];
  const fcTail = [{ key: 'high', label: '최고', align: 'r', render: (r) => eps2(r.high) }, { key: 'low', label: '최저', align: 'r', render: (r) => eps2(r.low) }, { key: 'n', label: '예상치 수', align: 'r', render: (r) => cnt(r.n, '개') },
    { key: 'up', label: '4주 상향', align: 'r', render: (r) => cnt(r.up), title: '최근 4주 동안 예상치를 올린 횟수' }, { key: 'down', label: '4주 하향', align: 'r', render: (r) => cnt(r.down), title: '최근 4주 동안 예상치를 내린 횟수' }];
  const forecast = qt.length || yr.length ? [
    yr.length ? table({ caption: `연간 예상치 (주당순이익, USD)${isNum(px) ? ` · 선행 PER은 지금 주가 ${fmt.price(px, ccy)} 기준` : ''}`, rows: yr, columns: [...fcHead('회계연도(끝나는 달)'), { key: 'pe', label: '선행 PER', align: 'r', render: (r) => fmt.x(r.pe, 1), title: '지금 주가 ÷ 그 회계연도의 예상 주당순이익' },
      { key: 'growth', label: '한 해 앞 대비', align: 'r', render: (r) => (isNum(r.growth) ? tip(`${r.baseKind === 'reported' ? `${r.baseLabel}까지 4분기 발표 값의 합` : `${r.baseLabel} 예상치`} ${eps2(r.base)} 값과 견줌`, fmt.spct(r.growth, 1)) : '-'), title: '꼭 한 해 앞의 주당순이익과 견준 성장률' }, ...fcTail] }) : note('연간 예상치가 없습니다.'),
    qt.length ? table({ caption: '분기 예상치 (주당순이익, USD)', rows: qt, columns: [...fcHead('분기(끝나는 달)'), ...fcTail] }) : note('분기 예상치가 없습니다.')]
    : note(`앞으로의 예상치는 받지 못했습니다${er.forecast ? ` (${er.forecast})` : ''}.`);
  return [h('div', { class: 'row' }, h('span', { class: 'b' }, '다음 실적 발표'), nextEl), stats, recent, forecast,
    note('선행 PER = 지금 주가 ÷ 연간 예상 주당순이익. 예상 이익 성장률은 꼭 한 해 앞의 값(바로 앞 회계연도의 발표 값 합, 또는 앞 줄의 예상치)과 견준 것이고, 기준이 적자이거나 한 해 앞 값이 없으면 비워 둡니다.'),
    note('분석가 평균 목표가는 나스닥이 보여 주는 1년 목표가입니다. 여러 분석가의 예상을 평균한 값일 뿐, 그 예측이 맞는다는 뜻이 아닙니다.'),
    er.summary ? note(`목표가는 받지 못했습니다 (${er.summary}).`) : null,
    note(`출처: ${e.source || '나스닥 공개 실적 자료 (비공식)'}. 주당순이익은 출처가 적은 값 그대로라 회사가 회계 기준으로 발표한 값과 다를 수 있고, 발표일과 예상치는 바뀔 수 있습니다.`)];
}

async function holdersBody(sym) {
  const d = await getHolders(sym), so = OW.sharesOutstanding(d.sharesOutMil), rows = OW.holderRows(d.holders, d.sharesOutMil), top = OW.topHolders(rows, 10), pos = OW.positionRows(d.positions), au = OW.positionsAddUp(d.positions), ip = OW.holderPrice(rows), rd = OW.reportDates(rows);
  const byPct = top.rows.length > 0 && top.rows.every((r) => isNum(r.pctOut)), twice = OW.supersededHolders(rows), named = (list) => list.map((r) => `${r.name}(${r.date})`).join(', ');
  const twicePct = twice.reduce((a, r) => a + r.pctOut, 0), others = top.stale.filter((r) => !twice.includes(r));
  return [h('div', { class: 'stats' },
      statT('기관 보유 비율', fmt.pct(OW.pctUnit(d.instPct), 2), twice.length ? '나스닥 표기 · 겹친 줄이 있어 실제보다 높음' : '발행 주식 가운데 기관이 보고한 몫', '나스닥 표기'),
      statT('보고한 기관 수', cnt(d.total, '곳'), `아래 표는 가치가 큰 순 ${rows.length}곳`),
      statT('보유 가치', isNum(d.holdingsValueMil) ? `${fmt.compact(d.holdingsValueMil * 1e6)} USD` : '-', ip.same ? `주당 ${fmt.price(ip.price, 'USD')} USD로 계산된 값` : null),
      statT('발행 주식 수', isNum(so) ? `${fmt.compact(so)}주` : '-', '나스닥 표기(백만 주 단위)'),
      statT(`상위 ${top.rows.length}곳 합계`, fmt.pct(top.pctOut, 2), top.stale.length ? `발행 주식 대비 · 보고가 멈춘 ${top.stale.length}곳은 뺌` : '발행 주식 대비')),
    twice.length ? warn(`${named(twice)} 줄은 보고가 멈춘 옛 기록입니다. 지금은 뱅가드의 여러 법인이 같은 주식을 나눠 보고합니다. 그래서 상위 10곳의 합계와 그림에서 뺐습니다. 나스닥이 낸 기관 보유 비율·보유 가치·합계 주식 수에는 이 줄${isNum(twicePct) ? `(발행 주식의 ${fmt.pct(twicePct, 2)})` : ''}이 함께 들어 있어 실제보다 높습니다.`) : null,
    others.length ? note(`보고가 석 달 넘게 늦은 곳이라 상위 합계에서 뺐습니다: ${named(others)}.`) : null,
    h('div', { class: 'grid g2' },
      h('div', { class: 'col' },
        table({ caption: '지난 보고 때와 견준 움직임', rows: pos, empty: '움직임 자료가 없습니다', columns: [{ key: 'label', label: '구분' }, { key: 'holders', label: '기관 수', align: 'r', render: (r) => cnt(r.holders, '곳') },
          { key: 'shares', label: '주식 수(늘린·줄인 곳은 바뀐 양)', align: 'r', render: (r) => (r.means && isNum(r.shares) ? tip(`${fmt.int(r.shares)}주`, h('span', null, h('span', { class: 'muted' }, `${r.means} `), shr(r.shares))) : r.key === 'held' ? tip('나스닥이 적은 값은 그 기관들의 보유량이 아니라서 비워 둡니다', '-') : shr(r.shares)) }] }),
        note(au.holders ? '늘린 곳 + 줄인 곳 + 그대로 둔 곳 = 합계입니다(기관 수). ' : '', '늘린 곳·줄인 곳의 주식 수는 보유량이 아니라 바뀐 양입니다. 나스닥은 그대로 둔 곳 줄에 합계에서 이 두 값을 뺀 나머지를 적는데, 그 기관들의 보유량이 아니라서 비워 둡니다. 새로 산 곳과 모두 판 곳은 나스닥이 따로 적은 줄입니다.')),
      h('div', { class: 'col' }, h('div', { class: 'muted' }, byPct ? `상위 ${top.rows.length}곳 · 발행 주식 대비` : `상위 ${top.rows.length}곳 · 주식 수`),
        top.rows.length ? barList(top.rows.map((r) => ({ label: r.name, value: byPct ? r.pctOut : r.shares, text: byPct ? fmt.pct(r.pctOut, 2) : shr(r.shares) })), { color: '--s1', labelWidth: 190 }) : note('기관 목록이 비어 있습니다.'))),
    table({ maxHeight: 420, sort: { key: 'value', dir: -1 }, rows, rowClass: (r) => (top.stale.includes(r) ? 'muted' : ''), empty: '기관 목록이 비어 있습니다', columns: [
      { key: 'name', label: '기관', value: (r) => r.name, render: (r) => clip(r.name) },
      { key: 'date', label: '보고 기준일', value: (r) => r.date || '', render: (r) => (top.stale.includes(r) ? h('span', null, r.date, ' ', tag('옛 보고')) : r.date || '-') },
      { key: 'shares', label: '주식 수', align: 'r', value: (r) => r.shares, render: (r) => tip(isNum(r.shares) ? `${fmt.int(r.shares)}주` : '', shr(r.shares)) },
      { key: 'change', label: '변동', align: 'r', value: (r) => r.change, render: (r) => (isNum(r.change) ? tip(`${fmt.int(r.change)}주`, chg(r.change, 1, signedShr(r.change))) : '-'), title: '지난 보고 때보다 늘거나 준 주식 수' },
      { key: 'changeRatio', label: '변동 %', align: 'r', value: (r) => r.changeRatio, render: (r) => fmt.spct(r.changeRatio, 2) },
      { key: 'value', label: '가치 (USD)', align: 'r', value: (r) => r.value, render: (r) => fmt.compact(r.value) },
      { key: 'pctOut', label: '발행 주식 대비', align: 'r', value: (r) => r.pctOut, render: (r) => fmt.pct(r.pctOut, 2) }] }),
    isNum(d.instPct) && d.instPct > 100 ? note('기관 보유 비율이 100%를 넘습니다. 기관마다 보고 기준일이 다르고 빌려준 주식이 겹쳐 세어지면 이렇게 나올 수 있습니다.') : null,
    note(`보고 기준일은 기관마다 다릅니다${rd.groups.length ? ` (이 표에서는 ${rd.groups.map((g) => `${g.date} ${g.n}곳`).join(', ')})` : ''}. 기관이 분기마다 내는 보유 보고(13F)를 모은 값이라, 분기가 끝난 뒤에야 나오고 그 뒤의 거래는 담기지 않습니다. 그래서 길게는 몇 달 전 모습입니다.`,
      ip.same ? ` 가치는 모든 기관에서 주식 수 × 주당 ${fmt.price(ip.price, 'USD')} USD로 계산되어 있습니다(기준일이 달라도 같은 주가라, 기준일 당시의 주가가 아닙니다).` : ''),
    note(`출처: ${d.source || '나스닥 공개 기관 보유 자료 (비공식)'}. 머리글을 누르면 정렬됩니다. 줄인 숫자에 마우스를 올리면 주식 수를 끝자리까지 보여 줍니다.`)];
}

async function insidersBody(sym) {
  const d = await getInsiders(sym), rows = OW.insiderRows(d.rows), c = d.counts || {}, s = d.shares || {}, w = OW.insiderWindows(d.rows, OW.easternIso() || OW.localIso(), d.total);
  if (!rows.length && !(d.total > 0)) return note('나스닥 공개 자료에 이 종목의 내부자 거래 내역이 없습니다(0건). ETF·펀드이거나 최근 보고된 거래가 없는 종목이면 이렇게 나옵니다.');
  const at = (a, i) => (Array.isArray(a) && isNum(a[i]) ? a[i] : NaN), in3 = new Map(w.m3.byType.map((g) => [g.type, g]));
  // 장내 거래를 먼저, 그 밖(주식 보수·옵션 행사·증여·신탁 이동)을 뒤에 둔다
  const types = [...(w.m12.byType.length ? w.m12.byType : OW.insiderTally(d.rows).byType.map((g) => ({ ...g, n: 0, shares: 0 })))].sort((a, b) => Math.abs(b.dir) - Math.abs(a.dir));
  const WIN = [['3개월', w.m3, 0], ['12개월', w.m12, 1]], part = (t) => (t.covered ? '' : ' · 받은 줄까지만 센 값'), noPrice = rows.filter((r) => !isNum(r.value)).length;
  const open = (name, t, k) => statT(`${k === 'buys' ? '장내 매수' : '장내 매도'} · ${name}`, cnt(t[k].n), `${shr(t[k].shares)}주${part(t)}`, '거래소에서 사고판 것만 셉니다(미리 정해 둔 자동 매매 포함)');
  // 나스닥의 기간별 집계. '매수'는 장내 매수 + 장외 취득, '매도'는 장내 매도 + 장외 처분이다(받은 줄로 다시 세면 맞는다). 다시 센 값과 다르면 알린다
  const nasdaq = [['취득 (주식 보수·신탁 이동 포함)', c.buys, s.bought, 'buysAll'], ['처분 (세금으로 낸 주식·신탁 이동 포함)', c.sells, s.sold, 'sellsAll']].map(([label, n, sh, k]) => ({ label, n, sh, k })).filter((x) => WIN.some(([, , i]) => isNum(at(x.n, i))));
  const differ = WIN.filter(([, t, i]) => t.covered && nasdaq.some((x) => isNum(at(x.n, i)) && at(x.n, i) !== t[x.k].n)).map(([name]) => name);
  return [h('div', { class: 'stats' }, WIN.map(([name, t]) => open(name, t, 'buys')), WIN.map(([name, t]) => open(name, t, 'sells')),
      WIN.map(([name, t]) => statT(`장내 순매수 · ${name}`, t.buys.n + t.sells.n ? chg(t.netOpen, 1, `${signedShr(t.netOpen)}주`) : '거래 없음', `산 주식 − 판 주식${part(t)}`, '음수면 판 쪽이 많음'))),
    note(`위 칸은 거래소에서 실제로 사고판 것만 셌습니다. 보수로 받은 주식, 옵션 행사, 증여, 신탁으로 옮긴 것은 넣지 않았습니다(아래 표에 따로 있음). 3개월은 ${w.m3.since}부터, 12개월은 ${w.m12.since}부터입니다.`),
    !w.m12.covered ? warn(`받은 거래 줄(${rows.length}건, ${w.oldest || '-'}부터)이 12개월${!w.m3.covered ? '과 3개월' : ''}을 다 덮지 못해, 그 기간의 값은 실제보다 적게 센 것입니다.`) : null,
    types.length ? table({ caption: '거래 종류별로 센 값', rows: types, columns: [{ key: 'typeKo', label: '종류', render: (g) => tag(g.typeKo, g.dir) }, { key: 'where', label: '구분', render: (g) => (g.dir ? '장내(거래소)' : '장외·기타') },
      { key: 'n3', label: '3개월 건수', align: 'r', render: (g) => cnt(in3.has(g.type) ? in3.get(g.type).n : 0) }, { key: 's3', label: '3개월 주식 수', align: 'r', render: (g) => shr(in3.has(g.type) ? in3.get(g.type).shares : 0) },
      { key: 'n12', label: '12개월 건수', align: 'r', render: (g) => cnt(g.n) }, { key: 's12', label: '12개월 주식 수', align: 'r', render: (g) => shr(g.shares) }] }) : null,
    nasdaq.length ? h('details', null, h('summary', null, '나스닥이 낸 기간별 집계'), table({ rows: nasdaq, columns: [{ key: 'label', label: '구분' }, ...WIN.flatMap(([name, , i]) => [{ key: `n${i}`, label: `${name} 건수`, align: 'r', render: (x) => cnt(at(x.n, i)) }, { key: `s${i}`, label: `${name} 주식 수`, align: 'r', render: (x) => shr(at(x.sh, i)) }])] }),
      note('나스닥은 ‘매수’와 ‘매도’라고 적지만, 거래소 밖에서 받거나 넘긴 주식까지 더한 값입니다. 옵션 행사와 증여는 들어 있지 않습니다.', differ.length ? ` ${differ.join('·')} 건수는 받은 거래 줄로 다시 센 값과 다릅니다. 기간을 자르는 날짜가 하루 이틀 달라서일 수 있습니다.` : '')) : null,
    table({ maxHeight: 420, sort: { key: 'date', dir: -1 }, rows, empty: '거래 줄이 없습니다', columns: [
      { key: 'date', label: '날짜', value: (r) => r.date || '', render: (r) => r.date || '-' },
      { key: 'insider', label: '이름', value: (r) => r.insider, render: (r) => clip(r.insider, 220) },
      { key: 'relation', label: '관계', render: (r) => (r.own === '-' ? r.relation : `${r.relation} · ${r.own}`), title: '뒤의 직접·간접은 본인 이름으로 가졌는지, 신탁·가족 등을 거쳐 가졌는지' },
      { key: 'typeKo', label: '종류', value: (r) => r.typeKo, render: (r) => tag(r.typeKo, r.dir) },
      { key: 'shares', label: '주식 수', align: 'r', value: (r) => r.shares, render: (r) => tip(isNum(r.shares) ? `${fmt.int(r.shares)}주` : '', shr(r.shares)) },
      { key: 'price', label: '단가 (USD)', align: 'r', value: (r) => r.price, render: (r) => fmt.price(r.price, 'USD') },
      { key: 'value', label: '금액 (USD)', align: 'r', value: (r) => r.value, render: (r) => fmt.compact(r.value), title: '주식 수 × 단가' },
      { key: 'held', label: '거래 뒤 보유', align: 'r', value: (r) => r.held, render: (r) => tip(isNum(r.held) ? `${fmt.int(r.held)}주` : '', shr(r.held)) }] }),
    note('장외 취득은 주로 보수로 받은 주식이거나 신탁 사이에 옮긴 것이고, 장외 처분은 세금을 내려고 회사에 넘긴 주식이 많습니다. 자동 매도는 미리 정해 둔 계획에 따라 판 것입니다. 종류는 나스닥이 붙인 분류입니다. 내부자의 매도는 세금을 내거나 주식으로 받은 보수를 현금으로 바꾸는 일처럼 회사 전망과 상관없는 까닭으로도 일어나므로, 건수만으로 좋고 나쁨을 가릴 수 없습니다.'),
    note(`출처: ${d.source || '나스닥 공개 내부자 거래 자료 (비공식)'}. ${isNum(d.total) ? `전체 ${fmt.int(d.total)}건 가운데 ` : ''}최근 ${rows.length}건을 받았습니다(가장 오래된 줄 ${w.oldest || '-'}).${noPrice ? ` 단가가 없거나 0인 ${noPrice}건(옵션 행사, 장외 처분, 증여 등)은 금액을 비워 둡니다.` : ''} 종류 꼬리표의 점은 장내 매수·매도에만 색이 들어갑니다.`)];
}

export default {
  id: 'valuation', title: '가치평가', uses: ['symbol'],
  async render(root, ctx) {
    const S = ctx.state, sym = S.symbol, mk = marketOf(sym), wrap = h('div', { class: 'col', style: { gap: '12px' } });
    const full = hold(() => loadValuation(ctx)), capKeep = {}, again = [];   // again: 주가가 드는 카드를 다시 그리는 일들
    const fresh = freshLine(() => { refetch(sym); full.drop(); return Promise.all(again.map((f) => f())); }), redo = (box, f) => { again.push(() => keepOpen(box, f)); f(); };
    root.append(h('div', { class: 'view-h' }, h('h2', null, '가치평가'), h('span', { class: 'sub' }, `${symbolTitle(S)} · 재무제표로 따져 본 값어치. 모든 값은 가정에 따른 계산 예시이며 사거나 팔라는 뜻이 아닙니다.`), fresh.el, EQUITY.includes(mk) ? more(ctx, 'targets', '예상 가격 모아 보기') : null), wrap);
    if (!EQUITY.includes(mk)) { wrap.append(card('재무제표가 없는 자산', note(`${MARKET_NAME[mk] || '이 자산'}(${sym})에는 매출·이익 같은 재무제표가 없어 가치평가를 계산할 수 없습니다. 차트, 성과·위험 보기를 이용해 주세요.`))); return () => fresh.stop(); }
    const el = Object.fromEntries(['head', 'trend', 'ratios', 'dcf', 'peers', 'health', 'earn', 'holders', 'insiders', 'sec', 'filings'].map((k) => [k, h('div', { class: 'col' })]));
    const kr = isKrListed(sym) ? krCards(ctx) : null; if (kr) again.push(kr.redraw);
    wrap.append(card(head('한 줄 요약', '시가총액과 주요 배수'), el.head), h('div', { class: 'grid g2' }, card(head('재무 추이', '연간·분기'), el.trend), card(head('비율', '수익성·안정성·성장'), el.ratios)),
      card(head('현금흐름 할인 (DCF)', '가정을 바꾸면 바로 다시 계산합니다'), el.dcf), h('div', { class: 'grid g2' }, card(head('비슷한 회사 비교', '배수의 중앙값으로 본 값'), el.peers), card(head('재무 건전성', '점수는 참고용 규칙입니다'), el.health)),
      // 한국 상장 종목은 미국 자료 카드 셋 대신 네이버 금융의 요약·수급·실적 추정 카드 셋을 보여 준다
      ...(kr ? kr.cards : [card(head('실적과 예상치', '지난 분기 실적, 앞으로의 예상치, 다음 발표일 · 미국 상장 종목'), el.earn),
        card(head('기관 보유', '분기 보유 보고(13F)를 모은 값 · 미국 상장 종목'), el.holders), card(head('내부자 거래', '임원·이사의 거래 보고(SEC Form 4)를 모은 값 · 미국 상장 종목'), el.insiders)]),
      card(head('장기 추이', 'SEC 공시 자료 · 미국 종목'), el.sec), card(head('공시 목록', 'SEC EDGAR · 미국 종목'), el.filings));

    redo(el.head, () => fill(el.head, async () => {
      const v = await full(); fresh.set(v.at, [v.bars]); if (!v.F) return note(v.errors.fund || '재무제표 자료가 없습니다');
      const F = v.F, R = F.ratios, it = Object.fromEntries(R.items.map((i) => [i.key, i])), ccy = v.bars.currency, fc = F.finCurrency, u = unitName(ccy), fx = F.fx;
      const st = (label, k) => statT(label, ratioText(it[k]), it[k] && it[k].basis ? it[k].basis : null, it[k] ? `${it[k].label} · 기준: ${it[k].basis || '?'}` : null);
      const pref = F.pref, whole = !pref ? '' : isNum(R.companyCap) ? `기업가치와 EV·P/FCF·FCF 수익률에는 회사 전체의 시가총액 ${money(F, R.companyCap)}(모든 주식 수 × 보통주 주가 ${fmt.price(pref.price, ccy)}, 어림)을 썼습니다.` : `보통주(${pref.symbol})의 주가를 받지 못해 기업가치와 EV·P/FCF·FCF 수익률은 비워 둡니다.`;
      return [v.stop ? warn(stopText(v)) : null, !F.sameCurrency ? warn(`재무제표 통화(${fc})와 주가 통화(${u})가 다른데 환율을 받지 못했습니다(${F.fxError || '값 없음'}). 시가총액이 들어가는 배수와 주당 가치는 비워 둡니다.`) : null,
        fx ? note(`재무제표 통화(${fc})가 주가 통화(${u})와 달라, 1 ${fx.from} = ${fmt.num(fx.rate, fx.rate >= 100 ? 2 : fx.rate >= 1 ? 4 : 6)} ${fx.to}(${fx.date} 환율)로 모두 바꿔 계산했습니다. 지난 해의 값도 같은 환율로 바꾼 것입니다. '재무 추이' 표만 원래 통화(${fc})입니다.`) : null,
        partialNote(F.fund), basisNode(F, ccy), F.cashFit && F.cashFit.financial ? warn(`${F.cashFit.reason}. 이 보기의 DCF와 FCF 수익률·FCF 마진·P/FCF·영업현금흐름/순이익은 종합 판단의 근거로 세지 않습니다. 금융업은 PBR·ROE로 견주는 일이 흔합니다.`) : null,
        h('div', { class: 'stats' }, pref ? statT('시가총액', isNum(F.krCap) ? money(F, F.krCap) : '-', '이 우선주만 · 네이버 금융') : statT('시가총액', isNum(R.marketCap) ? money(F, R.marketCap) : '-', isNum(R.shares) ? `주식 수 ${fmt.compact(R.shares)}주` : null, `주식 수 기준일 ${R.sharesDate || '?'} × 현재가`),
          st('PER', 'per'), st('PBR', 'pbr'), st('PSR', 'psr'), st('EV/EBITDA', 'evEbitda'), st('ROE', 'roe'), st('영업이익률', 'opMargin'), F.cashFit && F.cashFit.financial ? statT('FCF 수익률', ratioText(it.fcfYield), '금융업에는 맞지 않음') : st('FCF 수익률', 'fcfYield'), st('배당수익률', 'divYield')),
        pref ? note(`우선주입니다. PER·PBR·PSR은 이 우선주의 주가를 한 주 몫의 실적으로 나눈 값입니다. ${whole}`) : isNum(F.krCap) && F.basis.status !== 'kr' && R.marketCap > F.krCap * 1.03 ? note(`위의 시가총액은 보통주와 우선주를 모두 더한 주식 수에 지금 주가를 곱한 값입니다. 이 종목의 주식만 센 시가총액은 ${money(F, F.krCap)}입니다(네이버 금융). 순이익과 자본에는 보통주와 우선주의 몫이 함께 들어 있어, PER·PBR은 모두 더한 주식 수로 냅니다.`) : null,
        note(`현재가 ${fmt.price(F.price, ccy)} ${u} · ${isNum(R.netDebt) ? `${R.netDebt < 0 ? '순현금' : '순차입금'} ${money(F, Math.abs(R.netDebt))}` : '순차입금 -'}${R.netDebtNote ? `(${R.netDebtNote})` : ''} · 기업가치(EV) ${isNum(R.enterpriseValue) ? money(F, R.enterpriseValue) : '-'}. 칸 아래 작은 글씨는 그 값을 계산한 기준 기간입니다. 재무 자료: Yahoo Finance 재무 시계열(비공식).`)];
    }));
    redo(el.trend, () => fill(el.trend, async () => { const v = await full(); return v.F ? trendBody(v.F) : noFund(v); }));
    redo(el.ratios, () => fill(el.ratios, async () => { const v = await full(); if (!v.F) return noFund(v); const fin = v.F.cashFit && v.F.cashFit.financial;
      return [table({ rows: v.F.ratios.items, columns: [{ key: 'label', label: '비율', render: (r) => `${r.label}${r.derived ? ' *' : ''}` }, { key: 'value', label: '값', align: 'r', render: ratioText }, { key: 'basis', label: '기준', render: (r) => h('span', { class: 'muted' }, `${r.basis || ''}${fin && FCF_KEYS.includes(r.key) ? ' · 금융업에는 맞지 않음' : ''}`) }] }),
        v.F.ratios.items.some((r) => r.derived) ? filledNote(v.F, ['annual', 'quarterly', 'trailing']) : null,
        (v.F.fund.thinDepreciation || []).length ? note('출처의 최근 분기 감가상각비가 연간 값의 일부뿐이라, 최근 12개월 EBITDA는 내지 않고 마지막 회계연도의 값을 썼습니다.') : null,
        note('부채비율은 매입채무까지 모든 빚을 센 값이고, 차입금비율은 이자를 내는 빚만 센 값입니다. 자본총계는 자회사의 다른 주주 몫까지 든 자본이고, 자기자본은 이 회사 주주의 몫만 센 것입니다.'),
        note('빈칸(-)은 필요한 항목이 없거나, 너무 오래된 값이거나, 분모가 0 이하여서 계산하지 않은 것입니다. 두 값을 나눈 비율은 같은 날에 끝난 기간끼리만 냅니다.')]; }));
    redo(el.dcf, () => fill(el.dcf, async () => { const v = await full(); return v.F && v.dcfInfo ? dcfBody(v, sym, capKeep) : noFund(v); }));

    // ⑤ 비슷한 회사
    // 사용자가 고른 목록(peers:종목)이 있으면 그것, 없으면 기본 비교군. how: 기본 비교군을 어떻게 골랐는지
    const key = `peers:${sym}`; let peers = null, how = null, names = {}; const nameOf = (s) => (ctx.nameOf(s) !== s ? ctx.nameOf(s) : names[s] || s);
    // 목록을 바꾸면 이 카드 전체를 새로 그린다. 누르던 단추가 사라지므로 자판 초점을 종목 넣는 칸으로 옮긴다
    const redrawPeers = async () => { await drawPeers(); if (alive && document.activeElement === document.body) inp.focus({ preventScroll: true }); };
    const setPeers = (list) => { peers = list; how = null; store.set(key, list); redrawPeers(); };
    // 넣는 칸은 한 번만 만들어, 카드를 다시 그려도 적던 글과 찾은 목록이 남게 한다
    let alive = true; const found = h('div', { class: 'pill-list', 'aria-live': 'polite' }), say = (text) => mount(found, text ? h('span', { class: 'muted' }, text) : null), canAdd = (s) => { const now = peers || [], why = s === sym ? '지금 보고 있는 종목입니다' : now.includes(s) ? '이미 들어 있습니다' : now.length >= 8 ? '비교군은 8곳까지 넣을 수 있습니다' : ''; if (why) toast(why); return !why; };
    const inp = h('input', { class: 'inp', type: 'search', placeholder: '이름이나 기호 (예: 카카오, AMD)', 'aria-label': '비교군에 넣을 종목의 이름이나 기호', style: { width: '210px' }, onkeydown: (e) => { if (e.key === 'Enter') lookup(inp.value.trim()); } });
    const { add, lookup } = basketAdder({ alive: () => alive, price: (s) => getBars(s, '1d', '1y'), search: searchSymbols, ready: canAdd, say, tell: toast,
      put: (s, name) => { if (name) names[s] = name; if (name || normalizeSymbol(inp.value) === s) { inp.value = ''; say(null); } toast(`${s} 재무제표를 받아 옵니다(길면 20초)`); setPeers([...(peers || []), s]); },
      list: (items) => mount(found, items.map((it) => h('button', { class: 'btn xs', type: 'button', title: `${it.exchange || ''} ${it.type || ''}`.trim(), onclick: async () => { if (!(await add(it.symbol, it.name)) && alive) toast(`${josa(it.name, '은/는')} 시세를 주지 않는 종목이라 넣지 못했습니다`); } }, `${it.name} (${it.symbol})`))) });
    const drawPeers = () => fill(el.peers, async () => {
      const v = await full(); if (!v.F) return noFund(v);
      if (!peers) { const d = await peerSet(ctx, v); if (!peers) { peers = d.list; how = d.how; names = { ...names, ...d.names }; } }
      const my = peers.slice(), { ok, bad, mixed, cm, fin, away, thin } = await peerComps(v, my, { how, nameOf }), ccy = v.bars.currency, px = v.F.price;
      const adjPeers = ok.filter((p) => p.F.ratios.shareFactor !== 1).map((p) => `${p.symbol}(주식 수 ${factorText(p.F.ratios.shareFactor)})`);
      const COLS = [['per', 'PER', 'x'], ['pbr', 'PBR', 'x'], ['psr', 'PSR', 'x'], ['evEbitda', 'EV/EBITDA', 'x'], ['opMargin', '영업이익률', '%'], ['roe', 'ROE', '%'], ['revGrowth', '매출 성장률', '%']];
      // 저절로 고른 비교군에 크기가 비슷한 곳이 둘도 없으면 주당 가치는 접어 둔다. 직접 고른 비교군은 그대로 보여 준다
      const implied = !cm.implied.length ? null : table({ caption: `비교군 중앙값 배수를 ${S.name}의 실적에 곱해 본 주당 가치 (현재가 ${fmt.price(px, ccy)} ${unitName(ccy)})`, rows: cm.implied, columns: [{ key: 'label', label: '방법' }, { key: 'basis', label: '쓴 배수' }, { key: 'perShare', label: '주당 가치', align: 'r', render: (r) => fmt.price(r.perShare, ccy) }, { key: 'diff', label: '현재가 대비', align: 'r', render: (r) => chg(r.perShare / px - 1, 1) }] });
      const part = COLS.some(([k]) => cm.counts[k] < ok.length), rows = [{ kind: 'target', name: S.name, symbol: sym, v: v.F.ratios.byKey }, ...ok.map((p) => ({ kind: 'peer', name: p.name, symbol: p.symbol, v: p.F.ratios.byKey })), ...(ok.length ? [{ kind: 'median', name: `비교군 중앙값 (받은 ${ok.length}곳${part ? ' 가운데 값이 있는 곳' : ''})`, symbol: '', v: cm.median }] : [])];
      // 배수마다 값이 있는 회사 수가 다르다(적자인 회사는 PER 이 비어 빠진다). 한두 곳으로 낸 중앙값은 그렇다고 적는다
      const few = ok.length >= 3 ? cm.implied.filter((r) => r.n < 3) : [];
      return [note(how || '직접 고른 비교군입니다.'), h('div', { class: 'pill-list' }, my.map((s) => h('span', { class: 'tag' }, `${nameOf(s)}${nameOf(s) === s ? '' : ` ${s}`}`, h('button', { class: 'btn xs ghost', type: 'button', title: `${josa(s, '을/를')} 비교군에서 빼기`, 'aria-label': `${s} 빼기`, onclick: () => setPeers(my.filter((x) => x !== s)) }, '×')))),
        h('div', { class: 'row' }, inp, button('넣기', () => lookup(inp.value.trim()), 'sm'), button('처음 비교군으로', () => { store.set(key, null); peers = null; redrawPeers(); }, 'sm ghost')), found,
        table({ rows, rowClass: (r) => (r.kind === 'target' ? 'sel' : ''), columns: [{ key: 'name', label: '종목', render: (r) => (r.kind === 'median' ? h('b', null, r.name) : h('span', null, r.name, ' ', h('span', { class: 'muted' }, r.symbol), r.kind === 'target' ? h('span', { class: 'muted' }, ' · 지금 종목') : away.includes(r.symbol) ? h('span', { class: 'muted' }, ' · 크기 차이 큼') : null)) },
          ...COLS.map(([k, label, f]) => ({ key: k, label, align: 'r', render: (r) => { const x = f === 'x' ? fmt.x(r.v[k], 1) : fmt.pct(r.v[k], 1); return r.kind === 'median' && cm.counts[k] > 0 && cm.counts[k] < ok.length ? h('span', null, x, ' ', h('span', { class: 'muted' }, `(${cm.counts[k]}곳)`)) : x; } }))] }),
        implied && thin ? [note(`크기가 비슷한 회사가 ${ok.length - away.length ? '한 곳뿐이라' : '없어'} 비교군 배수로 본 주당 가치는 접어 두었습니다. 위 칸에 비슷한 회사를 넣으면 바로 보입니다.`), h('details', null, h('summary', null, '크기가 다른 회사의 배수로 계산한 값 보기(참고용)'), implied)] : implied
          || note(v.F.sameCurrency ? '비교군 배수로 계산할 수 있는 값이 없습니다(비교군이 비었거나 이익이 적자).' : '재무제표 통화를 주가 통화로 바꿀 환율을 받지 못해 주당 가치는 계산하지 않습니다.'),
        cm.extreme.length ? note(`중앙값이 너무 커서 주당 가치를 내지 않은 배수: ${cm.extreme.map((x) => `${x.name} ${fmt.x(x.multiple, 0)}(${x.max}배 넘음)`).join(', ')}. 이익이나 현금흐름이 0에 가까운 회사가 섞이면 이렇게 됩니다.`) : null,
        ok.length > 0 && ok.length < 3 ? warn(`비교군이 ${ok.length}곳뿐이라 중앙값이 한두 회사의 값 그대로입니다. 사업이 비슷한 회사를 3곳 이상 넣어야 견줄 만합니다.`) : null,
        few.length ? warn(`${few.map((r) => `${r.label.replace(/^동종 | 중앙값 적용$/g, '')}(${r.n}곳)`).join(', ')}: 값이 있는 회사가 한두 곳뿐이라 그 회사의 배수 그대로입니다. 나머지는 적자이거나 자료가 없습니다. 이 배수로 본 주당 가치는 견줄 만한 값이 아닙니다.`) : null,
        v.F.pref ? note('우선주라서 EV/EBITDA와 P/FCF로 본 주당 가치는 보통주와 우선주를 모두 더한 주식 수로 나눈 평균입니다.') : null,
        bad.length ? note(`자료를 받지 못한 곳: ${bad.join(' · ')}`) : null, adjPeers.length ? note(`나스닥 요약의 시가총액과 견줘 주식 수를 주가 1주 기준으로 맞춘 곳(예탁증서 등): ${adjPeers.join(', ')}`) : null,
        fin ? note('금융업이라 P/FCF로 본 주당 가치는 뺐습니다.') : null, mixed.length ? note(`환율을 받지 못해 시가총액 배수를 비운 곳: ${mixed.join(', ')}`) : null,
        away.length ? (away.length * 2 > ok.length ? warn : note)(`크기 차이 큼: 시가총액이 이 회사의 10분의 1이 안 되거나 10배가 넘는 곳입니다.${away.length * 2 > ok.length ? ' 비교군의 절반 넘게 여기에 들어, 위의 중앙값과 주당 가치는 참고로만 보세요.' : ' 크기가 많이 다르면 배수를 바로 견주기 어렵습니다.'}`) : null,
        note('같은 산업으로 묶여 있어도 하는 일이 다를 수 있습니다. 맞지 않는 회사는 빼고 사업이 비슷한 회사를 넣어 보세요. 배수가 0 이하(적자 등)인 칸은 비워 둡니다.')];
    });
    again.push(() => keepOpen(el.peers, drawPeers)); drawPeers();

    // ⑥ 건전성
    redo(el.health, () => fill(el.health, async () => { const v = await full(); if (!v.F) return noFund(v);
      const F = v.F, R = F.ratios, pio = F.pio, fin = F.cashFit && F.cashFit.financial, z = fin ? null : altmanZ(F.calc, capOf(R)), ccy = v.bars.currency;
      const eps = R.eps, gn = grahamNumber(eps, R.bvps), ok = isNum(gn) && F.sameCurrency;
      return [h('div', { class: 'stats' }, stat('피오트로스키 F 점수', pio ? `${pio.score} / ${pio.known}` : '-', pio ? `${pio.known < 9 ? `9개 가운데 ${pio.known}개만 판정` : '9개 모두 판정'} · ${josa(pio.date, '과/와')} 한 해 전을 견줌` : '연간 자료 2개 연도가 필요'),
        stat('알트만 Z 점수', z ? fmt.num(z.z, 2) : '-', z ? `${z.zone} · ${z.date} 재무상태표 · 이익과 매출은 ${z.flowBasis} · 지금 시가총액${F.pref ? '(보통주 주가 기준)' : ''}` : fin ? '금융업에는 맞지 않아 계산하지 않음' : !F.sameCurrency ? '환율을 받지 못해 계산하지 않음' : F.pref && !isNum(capOf(R)) ? '보통주 주가를 받지 못해 계산하지 않음' : '필요한 항목이 없음'), stat('그레이엄 수', ok ? fmt.price(gn, ccy) : '-', ok ? `현재가 ${fmt.price(F.price, ccy)} · 주당순이익 ${fmt.price(eps, ccy)}(${R.epsBasis}) · 주당순자산 ${fmt.price(R.bvps, ccy)}` : !F.sameCurrency ? '환율을 받지 못해 계산하지 않음' : '주당순이익·주당순자산이 양수일 때만')),
        pio ? h('ul', { class: 'checklist' }, pio.items.map((x) => checkItem({ label: x.label, pass: x.pass, value: x.why }))) : null,
        note('F 점수: 수익성·재무 안정성·효율이 한 해 전보다 나아졌는지 9가지를 세는 규칙입니다(높을수록 개선). 알트만 Z: 2.99 초과 안전, 1.81 미만 주의로 보는 제조업용 식입니다. 그레이엄 수 = √(22.5 × 주당순이익 × 주당순자산).')]; }));

    if (mk === 'US') { fill(el.sec, () => secBody(sym).catch((e) => { if (e && e.status === 404) return note('SEC에 이 종목의 재무 자료가 없습니다. ETF·펀드이거나 미국에 재무제표를 내지 않는 종목이면 이렇게 나옵니다.'); throw e; })); fill(el.filings, () => filingsBody(sym).catch((e) => { if (e && e.status === 404) return note('SEC의 종목 목록에 없어 공시를 보여 줄 수 없습니다. 펀드 묶음으로 신고하는 ETF가 대개 그렇습니다.'); throw e; })); }
    else { const msg = 'SEC 자료는 미국에 상장한 회사만 있습니다. 한국(DART)·일본(EDINET) 등의 공시는 이 대시보드가 쓰는 출처에 없습니다.'; mount(el.sec, note(msg)); mount(el.filings, note(msg)); }
    // ⑧ 나스닥 공개 자료 카드 셋. 위 카드들의 요청을 먼저 내보낸 뒤에 시작하고, 카드마다 따로 받아서 하나가 늦거나 실패해도 다른 카드는 그대로다.
    const drawEarn = () => usCard(el.earn, sym, '실적·예상치가', () => earningsBody(sym, async () => { await apiGet('us/earnings', { symbol: sym }, { force: true }).catch(() => {}); await keepOpen(el.earn, drawEarn); }), 'ETF는 회사가 아니라서 분기 실적과 분석가 예상치가 없습니다.'); if (!kr) { drawEarn(); if (isUsListed(sym)) again.push(() => keepOpen(el.earn, drawEarn)); }
    usCard(el.holders, sym, '기관 보유 내역이', () => holdersBody(sym), '나스닥 공개 자료는 ETF의 기관 보유 내역을 다루지 않습니다(나스닥의 답: Unsupported Asset Class).');
    usCard(el.insiders, sym, '내부자 거래 내역이', () => insidersBody(sym), '나스닥 공개 자료에는 ETF의 내부자 거래 내역이 없습니다(확인한 ETF 다섯 종목 모두 0건).');
    return () => { alive = false; fresh.stop(); };
  },
};
