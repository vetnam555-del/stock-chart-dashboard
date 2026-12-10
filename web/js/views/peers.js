// 비슷한 회사 고르기와 배수로 본 주당 가치. 가치평가와 예상 가격 보기가 같은 비교군으로 같은 값을 내도록 한 곳에 둔다.
import { store, isNum } from '../ui/dom.js';
import { getBars, getUsPeers, getUsList, getKrSummary, yahooToKrCode, isUsListed, isKrListed, marketOf, mapLimit } from '../data/api.js';
import { loadFundamentals, capOf } from './common.js';
import { comps, pickPeers } from '../lib/valuation.js';

// 처음 비교군. 미국 종목은 나스닥 목록의 같은 산업, 한국 종목은 네이버 금융이 같은 업종으로 묶은 곳, 그 밖이거나 고를 수 없으면 관심 종목 가운데 같은 시장.
export async function defaultPeers(ctx, v) {
  const sym = ctx.state.symbol, mk = marketOf(sym), few = 3; let why = '';
  if (isUsListed(sym)) {
    const u = await getUsPeers(sym).catch(() => null), not = [v.bars.name || ''];
    if (u && u.industry) {
      const list = pickPeers(u.peers, u.marketCap, { not }), kind = `나스닥 산업 분류(${u.industry})가 같은 회사`, tail = ' 이 분류는 실제 사업과 어긋나기도 합니다.';
      if (list.length >= few) return { list, how: `처음 비교군: ${kind} 가운데 ${u.sized === false ? '시가총액이 가장 가까운 곳을 골랐습니다. 크기가 비슷한 회사가 모자랍니다.' : '시가총액이 비슷한 곳을 미국 회사부터 골랐습니다.'}${tail}` };
      // 같은 산업이 한두 곳뿐이면(알파벳) 같은 부문의 비슷한 크기로 채운다
      const all = u.sector ? await getUsList().catch(() => null) : null, names = all ? new Map(all.rows.map((r) => [r[0], r[1]])) : null;
      const add = all ? pickPeers(all.rows.filter((r) => r[6] === u.sector && r[0] !== sym), u.marketCap, { not: [...not, ...list.map((s) => names.get(s) || s)], n: 5 - list.length, least: 0 }) : [];
      if (list.length + add.length >= few) return { list: [...list, ...add], how: `처음 비교군: ${kind}가 ${list.length}곳뿐이라, 같은 부문(${u.sector})에서 시가총액이 비슷한 ${add.length}곳을 더했습니다.${tail}` };
    }
    why = u ? '나스닥 목록에 이 회사의 산업 분류가 없거나 같은 산업의 회사가 모자라서, ' : '같은 산업의 회사 목록을 받지 못해서, ';
  } else if (isKrListed(sym)) {
    const k = await getKrSummary(sym).catch(() => null), own = (yahooToKrCode(sym) || '').slice(0, 5);   // 우선주는 앞 다섯 자리가 보통주와 같다
    const same = ((k && k.peers) || []).filter((p) => p.symbol && !(own && String(p.code || '').startsWith(own))), cap = isNum(capOf(v.F.ratios)) ? capOf(v.F.ratios) : k && k.marketCap;
    const list = pickPeers(same.map((p) => [p.symbol, p.name, 0, 0, 0, p.marketCap]), cap, { least: few });   // 크기가 비슷한 곳을 먼저, 모자라면 세 곳까지만 채운다
    if (list.length >= few) return { list, names: Object.fromEntries(same.map((p) => [p.symbol, p.name || p.symbol])), how: '처음 비교군: 네이버 금융이 같은 업종으로 묶은 종목 가운데 시가총액이 비슷한 곳을 먼저 골랐습니다. 비슷한 곳이 모자라면 세 곳까지만 채웁니다.' };
    why = '네이버 금융에서 같은 업종의 종목을 받지 못해서, ';
  }
  const list = ctx.watch.list().filter((w) => w.symbol !== sym && marketOf(w.symbol) === mk).slice(0, 5).map((w) => w.symbol);
  return { list, how: list.length ? `처음 비교군: ${why}관심 종목 가운데 같은 시장의 회사를 넣었습니다. 같은 업종이라는 보장이 없습니다.` : `비교군이 비어 있습니다. ${why}관심 종목에서 찾았지만 같은 시장의 회사가 없습니다. 아래 칸에 사업이 비슷한 회사를 넣어 주세요.` };
}

// 사용자가 고른 목록(peers:종목)이 있으면 그것, 없으면 처음 비교군. how: 처음 비교군을 어떻게 골랐는지(직접 고른 것이면 null)
export async function peerSet(ctx, v) {
  const own = store.get(`peers:${ctx.state.symbol}`, null); if (Array.isArray(own)) return { list: own, how: null, names: {} };
  const d = await defaultPeers(ctx, v); return { list: d.list, how: d.how, names: d.names || {} };
}
// 비교군의 재무 자료를 받아 배수의 중앙값과 그 배수로 본 주당 가치를 낸다.
// thin: 저절로 고른 비교군에 크기가 비슷한 곳이 둘도 없음(주당 가치를 내세우지 않는다). away: 크기가 열 배 넘게 차이 나는 곳
export async function peerComps(v, my, { how = null, nameOf = (s) => s } = {}) {
  const got = await mapLimit(my, 2, async (s) => { const bp = getBars(s, '1d', '1y'), [b, F] = await Promise.all([bp, loadFundamentals(s, bp)]); if (!F.hasData) throw new Error('재무제표 자료가 비어 있습니다'); return { symbol: s, name: nameOf(s) === s ? b.name || s : nameOf(s), F }; });
  const ok = got.filter((x) => x && !x.error), bad = my.map((s, i) => (got[i] && got[i].error ? `${s}(${got[i].error})` : null)).filter(Boolean), mixed = ok.filter((p) => !p.F.sameCurrency).map((p) => p.symbol);
  const cm = comps({ ratios: v.F.ratios }, ok.map((p) => ({ symbol: p.symbol, ratios: p.F.ratios }))), fin = !!(v.F.cashFit && v.F.cashFit.financial);
  if (fin) { cm.implied = cm.implied.filter((r) => r.key !== 'pfcf'); cm.extreme = cm.extreme.filter((x) => x.key !== 'pfcf'); }
  const cap = (F) => (capOf(F.ratios) / F.per), away = ok.filter((p) => p.F.money === v.F.money && Math.abs(Math.log10(cap(p.F) / cap(v.F))) > 1).map((p) => p.symbol);
  return { ok, bad, mixed, cm, fin, away, thin: !!how && ok.length > 0 && ok.length - away.length < 2 };
}
