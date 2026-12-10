// 예상 가격 모아 보기: 성과·위험과 가치평가에 흩어진 범위와 기준 가격을 현재가와 함께 한 축에 놓는다.
// 값은 그 보기들의 기본값과 같은 계산(lib/targets.js, common.js 의 dcfNow, peers.js)으로 낸다. 방식끼리 평균을 내지 않는다.
import { h, mount, fmt, card, note, warn, table, chg, isNum, segmented, field, errorBox, loading, store } from '../ui/dom.js';
import { getKrSummary, getEarnings, isUsListed, isKrListed, noReturns, UNIT_NAME, marketOf } from '../data/api.js';
import { loadCore, loadValuation, dcfNow, jumpText, shareBasisText, symbolTitle, stopText, hold, refetch, freshLine } from './common.js';
import { peerSet, peerComps } from './peers.js';
import { commonSymbol } from '../lib/krinfo.js';
import { runSliced, monteCarloSteps } from '../lib/stats.js';
import { ROWS, coneRow, yearInput, yearRow, dcfRow, peersRow, targetRow, spread, axis } from '../lib/targets.js';

const GROUP = { move: ['--s1', '지난 움직임이 이어진다면 들 범위'], worth: ['--s2', '재무제표로 계산한 지금의 값어치'], view: ['--s3', '다른 사람들의 예상'] };
const NAME = { cone: '통계적 전망 범위', year: '1년 모의 범위(몬테카를로)', dcf: '현금흐름 할인(DCF)', peers: '비슷한 회사의 배수', target: '증권사 목표가 평균' };
const SHORT = { dcf: 'DCF', target: '증권사 목표가' };
const FROM = { cone: 'performance', year: 'performance', dcf: 'valuation', peers: 'valuation', target: 'valuation' };
const EQUITY = ['US', 'KR', 'JP', 'HK', 'CN', 'TW', 'ETC'];

const whenText = (r) => (r.key === 'cone' ? `${r.info.H}봉 뒤${isNum(r.info.months) ? `(약 ${+r.info.months.toFixed(r.info.months < 1.75 ? 1 : 0)}개월)` : ''}` : r.key === 'year' ? '1년 뒤' : r.key === 'target' ? '대개 1년 안' : '지금의 값어치');
function infoText(r) {
  const i = r.info;
  if (r.key === 'cone') return `최근 ${fmt.int(i.nUsed)}봉의 출렁임으로 만든 90% 범위. ${isNum(i.hit) ? `지난 ${fmt.int(i.n)}개 시점에서 같은 방법으로 내 보니, 실제 가격이 범위에 든 비율은 ${fmt.pct(i.hit, 0)}였습니다(90%에 가까울수록 믿을 만함).${i.hit < 0.8 ? ' 이 종목은 범위를 벗어난 일이 잦았으니, 실제 폭은 이보다 넓다고 보세요.' : ''}${i.separate < 30 ? ` 서로 겹치지 않는 구간은 약 ${fmt.int(i.separate)}개뿐이라 이 비율도 흔들립니다.` : ''}` : '봉이 모자라 지난날 얼마나 맞았는지는 재지 못했습니다.'}`;
  if (r.key === 'year') return `${i.all ? `받은 시세 전부(${fmt.int(i.n)}일)` : '최근 3년'}의 하루 수익률을 ${fmt.int(i.runs)}번 다시 뽑은 90% 범위. 그동안 오른 종목은 높게, 내린 종목은 낮게 나옵니다. 지금보다 낮게 끝난 경우는 ${fmt.pct(i.loss, 0)}.`;
  if (r.key === 'dcf') return `${i.changed ? `직접 바꾼 값 ${i.changed}개가 든 가정` : '기본 가정'}: 첫해 성장 ${fmt.pct(i.growth, 1)}, 할인율 ${fmt.pct(i.wacc, 1)}, 영구 성장 ${fmt.pct(i.terminalGrowth, 1)}. 범위는 할인율 ±1%p, 영구 성장률 ±0.5%p로 바꿨을 때입니다.${i.terminalShare > 0.75 ? ` 먼 뒷날의 몫이 ${fmt.pct(i.terminalShare, 0)}라 가정에 크게 흔들립니다.` : ''}${i.date ? ` 현금흐름 자료: ${i.date}까지.` : ''}`;
  if (r.key === 'peers') return `회사 ${i.ok}곳의 배수 중앙값을 이 회사 실적에 곱한 값입니다.${i.far * 2 > i.ok ? ' 절반 넘는 곳이 크기가 10배 넘게 차이 나, 참고로만 보세요.' : ''}${i.left ? ` 값이 있는 회사가 세 곳이 안 되는 배수 ${i.left}가지는 뺐습니다.` : ''}${i.big.length ? ` 중앙값이 너무 커서 뺀 배수: ${i.big.map((x) => `${x.name} ${fmt.x(x.multiple, 0)}(${x.max}배 넘음)`).join(', ')}.` : ''}`;
  return `${i.from}${i.date ? `, ${i.date} 기준` : '(출처가 기준 날짜를 적지 않음)'}. 여러 분석가의 예상을 평균한 값이고, 맞는다는 보장은 없습니다.`;
}

export default {
  id: 'targets', title: '예상 가격', uses: ['symbol'],
  async render(root, ctx) {
    const S = ctx.state, sym = S.symbol, rows = new Map(); let H = 60, alive = true, run = 0, v0 = null, basis = null, jump = null;
    const chart = h('div', { class: 'col' }), facts = h('div', { class: 'col tg-facts' }), core = hold(() => loadCore(ctx)), full = hold(() => loadValuation(ctx));
    const P = (x) => fmt.price(x, v0.bars.currency), ccy = () => { const c = v0.bars.currency; return UNIT_NAME[c] ? UNIT_NAME[c].replace(/\(.*$/, '') : c; }, gap = (x) => x / v0.px - 1;
    const link = (key) => h('a', { href: `#/${FROM[key]}/${encodeURIComponent(sym)}` }, NAME[key]);

    const side = (p) => (p < 0.08 ? 'l' : p > 0.92 ? 'r' : ''), pc = (p) => `${(p * 100).toFixed(2)}%`;
    const draw = () => {
      if (!v0) return; const list = ROWS.map(([key, group]) => rows.get(key) || { key, group, busy: true }), got = list.filter((r) => !r.busy && !r.why), A = axis(got, v0.px), now = A.at(v0.px);
      const track = (...kids) => h('div', { class: 'tg-track' }, A.ticks.map((t) => h('i', { class: 'tg-grid', style: { left: pc(A.at(t)) } })), h('i', { class: 'tg-now', style: { left: pc(now) } }), kids);
      const bar = (cls, a, b, title) => h('i', { class: cls, title, style: { left: pc(A.at(a)), width: pc(A.at(b) - A.at(a)) } }), dot = (x, title) => (A.out(x) ? null : h('i', { class: 'tg-dot', title, style: { left: pc(A.at(x)) } }));
      const marks = (r) => { const band = isNum(r.lo) && isNum(r.hi), out = [r.lo, r.hi, r.mid, ...(r.marks || []).map((m) => m.v)].filter(isNum).map(A.out);
        return [band ? bar('tg-band', r.lo, r.hi, `${P(r.lo)} ~ ${P(r.hi)}`) : null, isNum(r.q1) ? bar('tg-band2', r.q1, r.q3, `가운데 절반: ${P(r.q1)} ~ ${P(r.q3)}`) : null, r.marks ? r.marks.map((m) => dot(m.v, `${m.label}로 본 값 ${P(m.v)}`)) : dot(r.mid, `${NAME[r.key]} ${P(r.mid)}`), out.includes(-1) ? h('i', { class: 'tg-out lo' }, '◀') : null, out.includes(1) ? h('i', { class: 'tg-out hi' }, '▶') : null]; };
      const say = (r) => (r.marks ? `${r.marks.map((m) => `${m.label} ${P(m.v)}`).join(', ')}` : `${P(r.mid)}${isNum(r.lo) ? `, 범위 ${P(r.lo)}에서 ${P(r.hi)}` : ''}`);
      const line = (r) => h('div', { class: 'tg-row', style: { '--c': `var(${GROUP[r.group][0]})` } }, h('div', { class: 'tg-name' }, h('b', null, NAME[r.key]), h('span', null, r.busy ? '받는 중…' : whenText(r))), track(r.busy ? null : marks(r)),
        h('div', { class: 'tg-val' }, r.busy ? null : r.marks ? [h('b', null, r.marks.length > 1 ? `${P(r.lo)} ~ ${P(r.hi)}` : P(r.lo)), h('span', null, `배수 ${r.marks.length}가지`)] : [h('b', null, P(r.mid)), h('span', null, `현재가 대비 ${fmt.spct(gap(r.mid), 1)}`)]));
      const show = list.filter((r) => r.busy || !r.why), off = list.filter((r) => r.why), edge = (cls, inner) => h('div', { class: `tg-row ${cls}` }, h('div', { class: 'tg-name', style: { padding: 0 } }), h('div', { class: 'tg-track' }, inner), h('div'));
      const gr = [...new Set(show.map((r) => r.group))], sp = spread(got), nm = (p) => `${p.label ? `비슷한 회사의 ${p.label}` : SHORT[p.key]} ${P(p.v)}`;
      mount(chart, v0.stop ? warn(stopText(v0)) : null, !show.length ? note('낼 수 있는 값이 없습니다. 까닭은 아래에 있습니다.') : [
        h('div', { class: 'tg', role: 'img', 'aria-label': `현재가 ${P(v0.px)}. ${got.map((r) => `${NAME[r.key]}: ${say(r)}`).join('. ')}` }, edge('tg-nowtext', h('span', { class: side(now), style: { left: pc(now) } }, `현재가 ${P(v0.px)}`)),
          gr.map((g) => [h('div', { class: 'tg-row tg-group', style: { '--c': `var(${GROUP[g][0]})` } }, h('div', { class: 'tg-name', style: { padding: 0, whiteSpace: 'nowrap' } }, h('i'), GROUP[g][1]), track(), h('div')), show.filter((r) => r.group === g).map(line)]),
          edge(`tg-axis${A.ticks.length > 4 ? ' many' : ''}`, A.ticks.map((t) => h('span', { class: side(A.at(t)), style: { left: pc(A.at(t)) } }, t >= 1 && Number.isInteger(+t.toFixed(6)) ? fmt.int(t) : P(t))))),
        note(`단위: ${ccy()}. 세로줄은 현재가, 점은 그 방식이 낸 값, 옅은 띠는 범위, 짙은 띠는 가운데 절반입니다.${got.some((r) => A.out(r.hi) > 0 || A.out(r.mid) > 0) ? ' ▶는 현재가의 3배를 넘어 그림 밖에 있는 값이 있다는 표시이고, 숫자는 아래 표에 있습니다.' : ''}`)],
      got.some((r) => r.key === 'cone' && r.mid < v0.px) ? note('통계적 전망 범위의 가운데 값이 현재가보다 낮은 것은 내린다는 예상이 아닙니다. 평균 수익률을 0으로 두고 셈하면 출렁임 때문에 늘 조금 낮게 나옵니다. 방향이 아니라 폭을 보세요.') : null,
      jump && got.some((r) => r.key === 'dcf') ? warn('현금흐름 할인(DCF): ', jump) : null,
      sp ? h('p', null, sp.ratio < 1.005 ? '재무제표와 증권사로 본 값은 거의 같습니다.' : [`재무제표와 증권사로 본 값은 `, h('b', null, `${nm(sp.low)}부터 ${nm(sp.high)}까지 ${fmt.x(sp.ratio, 1)}`), ` 벌어져 있습니다. ${sp.low.v > v0.px ? '모두 현재가보다 높습니다.' : sp.high.v < v0.px ? '모두 현재가보다 낮습니다.' : '현재가는 그 사이에 있습니다.'}`]) : null,
      note('하나의 평균은 내지 않았습니다. 몇 달 뒤에 들 범위, 지금의 값어치, 남의 예상은 서로 다른 물음의 답이라 섞으면 근거 없이 정확해 보이기만 합니다. 어느 것도 앞날의 가격을 보장하지 않으며, 사거나 팔라는 뜻이 아닙니다.'));
      const span = (r) => h('div', null, r.marks ? r.marks.map((m) => h('div', null, `${m.label} ${P(m.v)} `, chg(gap(m.v), 0))) : isNum(r.lo) ? [h('div', null, `${P(r.lo)} ~ ${P(r.hi)}`), h('div', { class: 'muted' }, `${fmt.spct(gap(r.lo), 0)} ~ ${fmt.spct(gap(r.hi), 0)}`)] : '없음');
      mount(facts, got.length ? table({ rows: got, columns: [{ key: 'key', label: '방식', render: (r) => link(r.key) }, { key: 'when', label: '언제의 값', render: whenText }, { key: 'mid', label: '가운데 값', align: 'r', render: (r) => (isNum(r.mid) ? h('div', null, h('div', null, P(r.mid)), chg(gap(r.mid), 1)) : '하나로 모으지 않음') }, { key: 'span', label: '범위', align: 'r', render: span }, { key: 'info', label: '무엇으로 냈고 얼마나 믿을 수 있나', render: (r) => h('div', { class: 'tg-info' }, infoText(r)) }] }) : null,
        off.length ? [h('h4', null, '내지 않은 값과 까닭'), h('ul', { class: 'checklist' }, off.map((r) => h('li', null, h('span', null, link(r.key), `: ${r.why}`))))] : null,
        basis && basis.level === 'warn' && got.some((r) => r.group === 'worth') ? warn(basis.text) : null);
    };

    // 저마다 따로 받아서, 하나가 늦거나 실패해도 나머지는 보인다
    const put = async (key, my, job) => {
      rows.delete(key); draw(); let r; const group = ROWS.find(([k]) => k === key)[1];
      try { r = await job(); } catch (e) { r = { key, group, why: `받지 못했습니다(${e.message || e}). 위의 '다시 받기'를 누르면 다시 시도합니다.` }; }
      if (r && alive && my === run) { rows.set(key, r); draw(); }
    };
    const still = (key) => ({ key, group: 'move', why: v0.stop ? '오래 거래되지 않아 앞으로의 범위를 내지 않았습니다.' : noReturns(v0.bars) });
    const cone = async () => (v0.stop || noReturns(v0.bars) ? still('cone') : coneRow(v0.bars.c, v0.bars.t, H));
    const year = async (my) => { if (v0.stop || noReturns(v0.bars)) return still('year'); const i = yearInput(v0.bars.c, v0.bars.t), r = i.why ? null : await runSliced(monteCarloSteps(i.ret, i.opt), { alive: () => alive && my === run }); return alive && my === run ? yearRow(v0.px, i, r) : null; };
    const none = !EQUITY.includes(marketOf(sym)), NO_FUND = '회사가 아니라서 재무제표가 없습니다.';
    const worth = async () => { if (none) return { key: 'dcf', group: 'worth', why: NO_FUND }; const v = await full(); const now = dcfNow(v, store.get(`dcf:${sym}`, {}) || {}); if (alive) { basis = v.F ? shareBasisText(v.F, v.bars.currency) : null; jump = now.jump ? jumpText(v.F, now.jump, v.bars.currency, v0 && v0.px) : null; } return dcfRow(now); };
    const peers = async () => {
      if (none) return peersRow({ why: NO_FUND }); const v = await full(); if (!v.F) return peersRow({ why: dcfNow(v, {}).why });
      if (v.F.pref) return peersRow({ why: `우선주라서 넣지 않았습니다. 배수로 본 값은 보통주와 우선주를 가리지 않은 한 주의 값이라 이 우선주와 바로 견줄 수 없습니다.` });
      if (!v.F.sameCurrency) return peersRow({ why: '재무제표 통화를 주가 통화로 바꿀 환율을 받지 못했습니다.' });
      const set = await peerSet(ctx, v), c = await peerComps(v, set.list, { how: set.how }); return peersRow({ ok: c.ok.length, far: c.away.length, thin: c.thin, implied: c.cm.implied, extreme: c.cm.extreme });
    };
    const target = async () => {
      if (none) return targetRow({ why: '회사가 아니라서 증권사 목표가가 없습니다.' });
      if (isKrListed(sym)) {
        const d = await getKrSummary(sym), c = d.consensus; if (d.kind === 'etf') return targetRow({ why: '상장지수펀드(ETF)라서 증권사 목표가가 없습니다.' });
        if (commonSymbol(sym)) return targetRow({ why: '우선주에는 따로 집계된 목표가가 없습니다. 네이버 금융이 보여 주는 값은 보통주의 목표가입니다.' });
        return targetRow({ value: c ? c.targetMean : NaN, date: (c && c.date) || '', from: '네이버 금융이 증권사들의 목표가를 평균한 값' });
      }
      if (!isUsListed(sym)) return targetRow({ why: '목표가는 한국 종목과 미국 상장 종목만 받을 수 있습니다.' });
      let e; try { e = await getEarnings(sym); } catch (x) { if (/자료가 없습니다/.test(String(x && x.message))) return targetRow({ why: '나스닥 공개 자료에 이 종목의 목표가가 없습니다. ETF·펀드이면 이렇게 나옵니다.' }); throw x; }
      const sm = e.summary || {}, lost = (e.errors || {}).summary; return targetRow({ value: sm.target1y, why: lost ? `받지 못했습니다(${lost}).` : sm.assetClass === 'etf' ? 'ETF라서 증권사 목표가가 없습니다.' : '나스닥 공개 자료에 이 종목의 목표가가 없습니다.', from: '나스닥이 보여 주는 1년 목표가' });
    };
    const start = async () => {
      const my = ++run; let v; try { v = await core(); } catch (e) { if (alive && my === run) { v0 = null; mount(chart, errorBox(e, start)); mount(facts); } return; }
      if (!alive || my !== run) return; v0 = { ...v, px: v.bars.c[v.bars.c.length - 1] }; fresh.set(v.at, [v.bars]);
      if (!(v0.px > 0)) { v0 = null; mount(chart, note('받은 시세가 비어 있거나 0 이하라서 견줄 현재가가 없습니다.')); mount(facts); return; }
      await Promise.all([put('cone', my, cone), put('target', my, target), put('dcf', my, worth), put('year', my, () => year(my)), put('peers', my, peers)]);
    };
    const fresh = freshLine(() => { refetch(sym); core.drop(); full.drop(); return start(); });

    mount(chart, loading());
    root.append(h('div', { class: 'view-h' }, h('h2', null, '예상 가격'), h('span', { class: 'sub' }, `${symbolTitle(S)} · 여러 방식으로 낸 범위와 기준 가격을 현재가와 나란히 놓은 것`), fresh.el),
      h('div', { class: 'toolbar' }, field('전망 범위', segmented([[20, '20봉 뒤'], [60, '60봉 뒤'], [120, '120봉 뒤']], H, (x) => { H = Number(x); if (v0) put('cone', run, cone); }))),
      h('div', { class: 'col', style: { gap: '12px' } }, card('현재가와 나란히', chart), card('방식마다의 값과 한계', facts)));
    start();
    return () => { alive = false; fresh.stop(); };
  },
};
