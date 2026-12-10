// 매매 일지의 항목 모양과 계산, 저장, 매매 계획의 수량 계산. 저장 열쇠는 'journal' 하나이고, 쓰는 곳은 일지 보기·백테스트(결과 옮기기)·차트(계획 선)·하루 보고서다.
import { store, isNum, fmt } from '../ui/dom.js';
import { marketOf, majorUnit, priceUnit, isKrCode, yahooToKrCode } from '../data/api.js';

export const JOURNAL_KEY = 'journal';
export const NOTE_MAX = 5000, TAG_MAX = 10, TAG_LEN = 30;   // 메모 글자 수, 꼬리표 수와 한 꼬리표의 글자 수
export const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

// ---------------------------------------------------------------- 통화와 값의 단위
const EURO = ['DE', 'F', 'BE', 'DU', 'HM', 'MU', 'SG', 'PA', 'AS', 'MI', 'MC', 'BR', 'HE', 'VI', 'LS', 'IR', 'AT'];
const TAIL_CCY = { L: 'GBp', IL: 'USD', SW: 'CHF', ST: 'SEK', CO: 'DKK', OL: 'NOK', TO: 'CAD', V: 'CAD', NE: 'CAD', CN: 'CAD', MX: 'MXN', SA: 'BRL', AX: 'AUD', NZ: 'NZD', NS: 'INR', BO: 'INR', SI: 'SGD', KL: 'MYR', JK: 'IDR', TA: 'ILA', IS: 'TRY', JO: 'ZAc', BK: 'THB', SR: 'SAR', WA: 'PLN', ...Object.fromEntries(EURO.map((k) => [k, 'EUR'])) };
// 종목 기호로 짐작한 값의 단위(통화 코드, 지수 pt, 환율 KRW/USD). 모르면 빈 글자. 정확한 단위는 시세(getBars 의 currency)에 있다
export function guessCcy(symbol) {
  if (isKrCode(symbol)) return 'KRW';   // 꼬리(.KS·.KQ) 없이 적은 한국 종목 코드. 미국 기호로 보면 원화 값이 달러가 된다
  const s = String(symbol || '').toUpperCase(), m = marketOf(s), fixed = { KR: 'KRW', JP: 'JPY', HK: 'HKD', CN: 'CNY', TW: 'TWD', US: 'USD', FUT: 'USD' }[m];
  if (fixed) return fixed;
  if (m === 'CRYPTO') { const q = /-([A-Z]+)$/.exec(s)[1]; return q === 'USDT' || q === 'USDC' ? 'USD' : q; }   // 1달러에 맞춘 코인은 달러로 본다
  if (m === 'FX' || m === 'INDEX') return priceUnit(s);
  return TAIL_CCY[(/\.([A-Z]{1,4})$/.exec(s) || [])[1]] || '';
}
// 종목 검색의 답(items)에서 여섯 자리 코드의 종목 { symbol: '005930.KS', name }. 검색이 시장을 확인하지 못하면 코스피와 코스닥 두 후보를 함께 주므로, 하나로 정해질 때만 쓴다
export function pickKr(items, code) { const hit = (items || []).filter((x) => yahooToKrCode(x.symbol) === String(code).toUpperCase()); return hit.length === 1 ? hit[0] : null; }
// 시세를 받기 전에도 기호만으로 정해지는 단위. 같은 꼬리에 단위가 여럿인 곳은 빈 글자다: 런던에는 펜스·파운드·달러로 나오는 것이 섞여 있고, 곡물 선물은 달러가 아니라 센트로 나온다
export const fixedUnit = (symbol) => (['KR', 'JP', 'US', 'CRYPTO', 'FX'].includes(marketOf(symbol)) || String(symbol || '').startsWith('^') ? guessCcy(symbol) : '');
// 돈으로 셈할 때의 통화와, 그 통화 1 에 해당하는 값: 펜스 → { GBP, 100 }, 환율 KRW/USD → { KRW, 1 }
export function moneyOf(unit) { const fx = /^([A-Z]{3})\/[A-Z]{3}$/.exec(unit || ''); return fx ? { ccy: fx[1], per: 1 } : majorUnit(unit); }
// 시세의 값을 일지에 적힌 단위로 바꿀 때 곱하는 수(시세가 펜스이고 일지가 파운드면 0.01). 서로 다른 통화면 null
export function unitFactor(entryCcy, quoteUnit) {
  if (!entryCcy || !quoteUnit || entryCcy === quoteUnit || quoteUnit === 'pt' || quoteUnit === '%') return 1;
  const a = moneyOf(entryCcy), b = moneyOf(quoteUnit);
  return a.ccy === b.ccy ? a.per / b.per : null;
}
// 통화 표기. 펜스(GBp) 같은 잔돈 단위는 대문자로 바꾸면 뜻이 100배 달라지므로 그대로 둔다. 예전 판이 대문자로 바꿔 적은 것 가운데 다른 뜻이 없는 것(ZAC·PT)은 되돌린다
const CCY_FIX = { GBX: 'GBp', ZAC: 'ZAc', PT: 'pt' };
export const cleanCcy = (x) => { const s = str(x, 8).trim(), u = s.toUpperCase(); return s === 'GBp' ? s : CCY_FIX[u] || u; };
// 런던 종목인데 파운드로 적힌 항목: 예전 판이 펜스(GBp)를 대문자로 바꿔 적었을 수 있어, 사용자가 골라 주기 전에는 금액을 셈하지 않는다
export const needsUnit = (e) => !e.unitOk && /\.L$/.test(e.symbol) && (e.currency === 'GBP' || !e.currency);

// ---------------------------------------------------------------- 항목의 모양
const numOrNull = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(+x) ? +x : null);
function str(x, n) { return String(x == null ? '' : x).slice(0, n); }
export const isDay = (s) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false; const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
// 일지 항목을 정해진 모양으로 다듬는다. 모양이 맞지 않으면 null.
//  exitDate: 닫은 날짜. 예전에 닫은 항목에는 없다(null). unitOk: 런던 종목의 파운드 표기를 사용자가 확인했다는 표시(있을 때만 true)
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  const date = str(e.date, 10), symbol = str(e.symbol, 24).trim().toUpperCase(), qty = numOrNull(e.qty), ccy = cleanCcy(e.currency);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[\^A-Z0-9.=\-]{1,24}$/.test(symbol)) return null;
  if (!['long', 'short'].includes(e.side) || !['plan', 'open', 'closed'].includes(e.status)) return null;
  return { id: str(e.id || uid(), 40), date, symbol, name: str(e.name, 80), side: e.side, entry: numOrNull(e.entry), stop: numOrNull(e.stop), target: numOrNull(e.target), exit: numOrNull(e.exit),
    qty: qty ? Math.abs(qty) : null,   // 방향은 side 에 있으므로 예전에 음수로 적은 수량은 부호를 떼고, 0 은 '적지 않음'으로 본다
    note: str(e.note, NOTE_MAX), tags: (Array.isArray(e.tags) ? e.tags : []).slice(0, TAG_MAX).map((t) => str(t, TAG_LEN).trim()).filter(Boolean), status: e.status, source: str(e.source, 40), currency: isKrCode(symbol) && (!ccy || ccy === 'USD') ? 'KRW' : ccy,   // 예전 판은 여섯 자리 코드만 적은 한국 종목에 달러를 붙였다
    exitDate: e.status === 'closed' && isDay(e.exitDate) ? e.exitDate : null, ...(e.unitOk === true ? { unitOk: true } : {}) };
}
const rawJournal = () => { const got = store.get(JOURNAL_KEY, []); return Array.isArray(got) ? got : []; };
export const readJournal = () => rawJournal().map(cleanEntry).filter(Boolean);

// ---------------------------------------------------------------- 저장
// 화면이 열려 있는 동안 다른 탭이 적은 것을 지우지 않도록, 목록 전체가 아니라 바꾼 항목(put)과 지운 항목(del)만 지금 저장된 목록에 반영한다.
// 읽을 수 없는 모양의 기록도 그 자리에 그대로 남긴다.
export const newChanges = () => ({ put: new Map(), del: new Set() });
const idOf = (r) => (r && typeof r === 'object' && r.id ? str(r.id, 40) : null);
export function applyChanges(raw, { put, del }) {
  const out = [], seen = new Set();
  for (const r of raw) { const id = idOf(r); if (id && del.has(id)) continue; if (id && put.has(id)) { if (!seen.has(id)) out.push(put.get(id)); seen.add(id); } else out.push(r); }
  return [...[...put.values()].filter((e) => !seen.has(e.id)).reverse(), ...out];
}
// 바꾼 것을 저장하고 { ok, raw, entries } 를 준다. 저장하지 못하면(ok: false) 바꾼 것을 changes 에 남겨 두어 다음에 다시 저장한다.
// changes 가 비어 있으면 읽기만 한다. 다만 번호가 없는 옛 기록은 고치거나 지울 수 있게 번호를 붙여 둔다
export function commitJournal(changes) {
  const stored = rawJournal(), noId = stored.some((r) => !idOf(r) && cleanEntry(r)), raw = applyChanges(noId ? stored.map((r) => (!idOf(r) && cleanEntry(r) ? { ...r, id: uid() } : r)) : stored, changes);
  const dirty = noId || changes.put.size > 0 || changes.del.size > 0, ok = !dirty || store.set(JOURNAL_KEY, raw) === true;
  if (ok) { changes.put.clear(); changes.del.clear(); }
  return { ok, raw, entries: raw.map(cleanEntry).filter(Boolean) };
}

// 적다 만 항목. 보기를 옮기거나 새로 고쳐도 남도록 이 탭(sessionStorage)에만 둔다. 저장하거나 그만두면 지운다.
// 모양: { cur: 칸에 적힌 그대로의 항목, id: 고치던 항목의 번호(새 항목이면 null), typed: [직접 고친 칸 이름] }
const DRAFT = 'sd:journal:draft';
export function readDraft() { try { const d = JSON.parse(sessionStorage.getItem(DRAFT)); return d && d.cur && typeof d.cur === 'object' && typeof d.cur.symbol === 'string' && Array.isArray(d.cur.tags) && Array.isArray(d.typed) ? d : null; } catch (e) { return null; } }
export function saveDraft(d) { try { if (d) sessionStorage.setItem(DRAFT, JSON.stringify(d)); else sessionStorage.removeItem(DRAFT); } catch (e) { /* 막혀 있으면 이 화면에 있는 동안만 남는다 */ } }

// ---------------------------------------------------------------- 새 값으로 잇기
// 1년치 일봉(old)의 끝에 새로 받은 짧은 일봉(fresh)의 마지막 날들을 잇는다. 같은 날은 새 값으로 바꾼다(장중에는 시각이 달라도 같은 날의 봉이다).
// 날짜가 이어지지 않으면 null: 처음부터 다시 받아야 한다
export function freshTail(old, fresh) {
  const day = (b, i) => fmt.date(b.t[i], b.gmtoffset), n = old.t.length, last = n ? day(old, n - 1) : '', at = fresh.t.findIndex((_, i) => day(fresh, i) === last); if (at < 0 || old.currency !== fresh.currency || old.gmtoffset !== fresh.gmtoffset) return null;   // 서머타임이 바뀌면 화면용 시각(t)의 기준이 달라진다
  const out = { ...old, lastTime: fresh.lastTime };
  for (const k of ['t', 'tRaw', 'o', 'h', 'l', 'c', 'v', 'adj']) if (Array.isArray(old[k]) && Array.isArray(fresh[k])) out[k] = [...old[k].slice(0, n - 1), ...fresh[k].slice(at)];
  return out;
}

// ---------------------------------------------------------------- 손익
const unitOf = (e) => moneyOf(e.currency || guessCcy(e.symbol));
const dirOf = (e) => (e.side === 'long' ? 1 : -1);
// 처음 정한 위험. 손절가가 반대쪽에 있으면(이익을 지키려고 옮긴 손절가 등) 처음 위험이 아니므로 R 을 셈하지 않는다
const riskOf = (e) => (isNum(e.stop) && isNum(e.entry) && (e.entry - e.stop) * dirOf(e) > 0 ? Math.abs(e.entry - e.stop) : null);
// 닫은 항목의 손익. 청산가가 있어야 계산한다. R = 주당 손익 ÷ (진입가와 손절가의 차이). pnl 은 큰 단위의 통화(펜스면 파운드)로 준다.
// unsure: 값이 펜스인지 파운드인지 아직 몰라 금액(pnl)을 비워 둔 것
export function entryResult(e) {
  const per = isNum(e.exit) && isNum(e.entry) ? (e.exit - e.entry) * dirOf(e) : null, risk = riskOf(e), m = unitOf(e), unsure = needsUnit(e);
  return { per, pnl: per != null && isNum(e.qty) && !unsure ? (per * e.qty) / m.per : null, r: per != null && risk ? per / risk : null, ret: per != null && e.entry > 0 ? per / e.entry : null, ccy: m.ccy || '통화 미상', unsure };
}
// 보유 중인 항목을 지금 값으로 본 손익. price 는 일지에 적힌 단위의 값(시세의 단위가 다르면 unitFactor 를 곱해서 준다).
// toStop·toTarget: 지금 값에서 손절·목표까지의 거리(+면 위쪽). lossAtStop: 손절가에서 닫으면 나오는 손익(큰 단위 통화).
// ifStopped: 지금부터 손절로 닫는다고 볼 때의 손익. 이미 손절가를 넘어섰으면 그 값에는 닫을 수 없으므로 지금 값의 손익이다
export function openResult(e, price) {
  if (!isNum(price) || !(e.entry > 0)) return null;
  const dir = dirOf(e), per = (price - e.entry) * dir, risk = riskOf(e), m = unitOf(e), unsure = needsUnit(e), q = isNum(e.qty) && !unsure ? e.qty / m.per : null;
  const lossAtStop = q == null || !isNum(e.stop) ? null : (e.stop - e.entry) * dir * q, stopHit = isNum(e.stop) && (price - e.stop) * dir <= 0;
  return { price, per, ret: per / e.entry, r: risk ? per / risk : null, pnl: q == null ? null : per * q, toStop: isNum(e.stop) ? e.stop / price - 1 : null, toTarget: isNum(e.target) ? e.target / price - 1 : null,
    lossAtStop, ifStopped: lossAtStop != null && stopHit ? per * q : lossAtStop, stopHit, targetHit: isNum(e.target) && (price - e.target) * dir >= 0, ccy: m.ccy || '통화 미상', unsure };
}
// 마지막 거래일의 고가·저가가 손절가·목표가에 닿았는가. bar: { h, l, date } 는 일지 단위의 값. 들어간 날보다 앞선 봉이면 null.
// sameDay: 들어간 날의 봉이라 들어가기 전의 값일 수 있다
export function dayTouch(e, bar) {
  if (!bar || !isNum(bar.h) || !isNum(bar.l) || !(bar.date >= e.date)) return null;
  const up = e.side === 'long';
  return { stop: isNum(e.stop) && (up ? bar.l <= e.stop : bar.h >= e.stop), target: isNum(e.target) && (up ? bar.h >= e.target : bar.l <= e.target), sameDay: bar.date === e.date, date: bar.date };
}
// 시세(q: { price, unit, bar })를 일지의 단위로 바꿔 본 보유 항목 { x: openResult, touch: dayTouch, why }. 셈할 수 없으면 x 는 null 이고 why 가 까닭이다:
// 'ask' 펜스인지 파운드인지 골라야 함 · 'none' 값이 없음 · 'unit' 시세의 단위를 아직 모름(짐작한 단위로 셈하면 100배 틀릴 수 있다) · 'ccy' 통화가 다름
export function openRow(e, q) {
  const no = (why) => ({ x: null, touch: null, why }); if (needsUnit(e)) return no('ask'); if (!q || !isNum(q.price)) return no('none'); if (!q.unit) return no('unit');
  const k = unitFactor(e.currency, q.unit); if (k == null) return no('ccy');
  return { x: openResult(e.currency ? e : { ...e, currency: q.unit }, q.price * k), touch: q.bar ? dayTouch(e, { ...q.bar, h: q.bar.h * k, l: q.bar.l * k }) : null, why: '' };
}
const sum = (a) => a.reduce((s, v) => s + v, 0), avg = (a) => (a.length ? sum(a) / a.length : NaN);
// 더한 크기에 견줘 아주 작은 나머지는 소수 셈의 찌꺼기다(12.3 + 4.1 − 16.4 = −1.4e-14). 손익이 0 인데 ▼ 로 보이지 않게 0 으로 본다
const tidy = (s, size) => (Math.abs(s) <= 1e-12 * size ? 0 : s), total = (a) => tidy(sum(a), sum(a.map(Math.abs)));
const groupBy = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return [...m]; };
// 보유 중인 것의 합계를 통화별로. rows: [{ e, x: openResult }]. atStop 은 모두 손절될 때의 손익(이미 손절가를 넘어선 nPast 건은 지금 값으로), noStop 은 손절가가 없어 거기서 빠진 수
export const openTotals = (rows) => groupBy(rows.filter((o) => o.x && !o.x.unsure && isNum(o.e.qty)), (o) => o.x.ccy).map(([ccy, l]) => { const s = l.filter((o) => o.x.lossAtStop != null); return { ccy, n: l.length, pnl: total(l.map((o) => o.x.pnl)), atStop: s.length ? total(s.map((o) => o.x.ifStopped)) : null, nStop: s.length, nPast: s.filter((o) => o.x.stopHit).length, noStop: l.length - s.length }; });
// 닫은 날짜. 예전에 닫은 항목은 닫은 날짜가 없어 처음 적은 날짜로 대신한다
export const closeDay = (e) => e.exitDate || e.date;
const before = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// 닫은 거래의 통계. noRisk 는 손절가가 있어도 반대쪽이라 R 에서 빠진 수. 본전(청산가 = 진입가)은 이익도 손실도 아니므로 승률에서 뺀다. byCcy 의 curve 는 닫은 날짜 순으로 더해 간 손익
export function journalStats(entries) {
  const of = (s) => entries.filter((e) => e.status === s), all = of('closed').map((e) => ({ e, x: entryResult(e) }));
  const done = all.filter((o) => o.x.per != null).sort((a, b) => before(closeDay(a.e), closeDay(b.e)) || before(a.e.date, b.e.date) || before(a.e.id, b.e.id));
  const wins = done.filter((o) => o.x.per > 0).length, losses = done.filter((o) => o.x.per < 0).length, rs = done.map((o) => o.x.r).filter((v) => v != null), rets = done.map((o) => o.x.ret).filter((v) => v != null);
  return { total: entries.length, plan: of('plan').length, open: of('open').length, n: done.length, noExit: all.length - done.length, wins, losses, even: done.length - wins - losses, winRate: wins + losses ? wins / (wins + losses) : NaN,
    avgR: avg(rs), nR: rs.length, winR: avg(rs.filter((v) => v > 0)), lossR: avg(rs.filter((v) => v < 0)), avgRet: avg(rets), nRet: rets.length,
    noRisk: done.filter((o) => isNum(o.e.stop) && o.x.r == null).length, noQty: done.filter((o) => o.x.pnl == null && !o.x.unsure).length, unsure: done.filter((o) => o.x.unsure).length, noExitDate: done.filter((o) => !o.e.exitDate).length,
    byCcy: groupBy(done.filter((o) => o.x.pnl != null), (o) => o.x.ccy).map(([ccy, list]) => { let s = 0, size = 0; const curve = list.map((o) => { size += Math.abs(o.x.pnl); s = tidy(s + o.x.pnl, size); return s; }); return { ccy, list, curve, total: s }; }) };
}
// 큰 차트에 그릴 계획·보유 선. 그 종목의 닫지 않은 항목만 준다
export function planLines(entries, symbol) {
  const sym = String(symbol || '').toUpperCase();
  return (entries || []).map(cleanEntry).filter((e) => e && e.symbol === sym && e.status !== 'closed' && e.entry > 0).map(({ id, status, side, date, entry, stop, target, qty, currency, name }) => ({ id, status, side, date, entry, stop, target, qty, currency, name }));
}

// ---------------------------------------------------------------- 적기 전 확인
// 칸 이름 → 고칠 점. 빈 객체면 저장해도 된다. e 는 화면의 칸에 적힌 그대로의 값(숫자 칸은 숫자나 null), today 는 오늘 날짜.
// noExitDate: 닫은 날짜 없이 저장된 옛 항목이라 그 칸을 비워 두어도 된다. was: 고치는 항목의 저장된 모양(새 항목이면 null)
const wrongSide = (e, k) => e[k] > 0 && e.entry > 0 && (k === 'stop' ? e.entry - e[k] : e[k] - e.entry) * dirOf(e) <= 0;
// 예전부터 반대쪽에 적혀 있던 손절가·목표가를 그대로 둔 것. 그 때문에 닫기나 다른 칸 고치기를 막지 않는다
const keptWrong = (e, was, k) => !!was && wrongSide(e, k) && ['side', 'entry', k].every((x) => e[x] === was[x]);
export const keptNotes = (e, was) => ({ stop: keptWrong(e, was, 'stop') ? '진입가와 같거나 반대쪽이라 처음 손절가가 아닌 것으로 봅니다. 이대로 저장할 수 있고 R은 비워 둡니다' : '', target: keptWrong(e, was, 'target') ? '진입가와 같거나 반대쪽입니다. 이대로 저장할 수 있습니다' : '' });
export function checkForm(e, today, { noExitDate = false, was = null } = {}) {
  const bad = {}, long = e.side === 'long', closed = e.status === 'closed', has = (v) => v != null;
  if (!isDay(e.date)) bad.date = '날짜를 연-월-일로 넣어 주세요'; else if (e.status !== 'plan' && e.date > today) bad.date = '오늘보다 뒤의 날짜입니다. 아직 들어가지 않았으면 상태를 계획으로 두세요';
  if (!/^[\^A-Z0-9.=\-]{1,24}$/.test(String(e.symbol || ''))) bad.symbol = '종목 기호를 넣어 주세요(예: NVDA, 005930.KS)';
  else if (isKrCode(e.symbol)) bad.symbol = '여섯 자리 코드 뒤에 시장을 붙여 주세요(코스피는 005930.KS, 코스닥은 247540.KQ처럼)';
  if (!cleanCcy(e.currency)) bad.currency = '통화를 넣어 주세요(예: USD)';
  if (!(e.entry > 0)) bad.entry = '0보다 큰 숫자를 넣어 주세요';
  if (has(e.qty) && !(e.qty > 0)) bad.qty = '0보다 큰 숫자를 넣어 주세요. 내릴 때 이익인 거래도 수량은 양수로 적습니다';
  if (has(e.stop) && !(e.stop > 0)) bad.stop = '0보다 큰 숫자를 넣어 주세요';
  else if (wrongSide(e, 'stop') && !keptWrong(e, was, 'stop')) bad.stop = `진입가보다 ${long ? '낮아야' : '높아야'} 합니다. 처음 정한 손절가를 적어 주세요(R을 그 값으로 셈합니다). 나중에 옮긴 손절가는 메모에 적습니다`;
  if (has(e.target) && !(e.target > 0)) bad.target = '0보다 큰 숫자를 넣어 주세요';
  else if (wrongSide(e, 'target') && !keptWrong(e, was, 'target')) bad.target = `진입가보다 ${long ? '높아야' : '낮아야'} 합니다`;
  if (closed && !(e.exit > 0)) bad.exit = '닫은 값을 0보다 큰 숫자로 넣어 주세요'; else if (!closed && has(e.exit)) bad.exit = "닫은 거래면 상태를 '닫음'으로 바꾸고, 아니면 이 칸을 비워 주세요";
  if (closed && !(noExitDate && !e.exitDate)) { if (!isDay(e.exitDate)) bad.exitDate = '닫은 날짜를 넣어 주세요'; else if (e.exitDate > today) bad.exitDate = '오늘보다 뒤의 날짜입니다'; else if (isDay(e.date) && e.exitDate < e.date) bad.exitDate = '들어간 날짜보다 앞섭니다'; }
  if (String(e.note || '').length > NOTE_MAX) bad.note = `메모는 ${NOTE_MAX.toLocaleString('ko-KR')}자까지입니다. 줄인 뒤 저장해 주세요`;
  const tags = e.tags || []; if (tags.length > TAG_MAX || tags.some((t) => t.length > TAG_LEN)) bad.tags = `꼬리표는 ${TAG_MAX}개까지, 하나에 ${TAG_LEN}자까지입니다`;
  return bad;
}

// ---------------------------------------------------------------- 매매 계획의 수량
// 시장의 기본 거래 단위와 알림 글. 정확한 단위는 종목마다 다를 수 있어 화면에서 고칠 수 있다
export function lotOf(symbol) {
  const m = marketOf(symbol), s = String(symbol || '');
  if (m === 'JP') return { lot: 100, hint: '일본 주식은 100주 단위입니다(상장지수펀드는 1주·10주인 것도 있음)' };
  if (m === 'CN') return /^68[89]\d{3}\.SS$/i.test(s) ? { lot: 200, hint: '과창판 주식은 200주부터이고 그 위로는 1주씩 늘릴 수 있습니다' } : { lot: 100, hint: '중국 본토 주식은 100주 단위입니다' };
  if (m === 'TW') return { lot: 1000, hint: '대만 주식은 1,000주 단위입니다. 1~999주를 사는 단주 거래도 따로 있습니다' };
  if (m === 'HK') return { lot: 1, hint: '홍콩은 거래 단위가 종목마다 다릅니다. 거래소나 증권사 화면에서 확인해 직접 넣어 주세요' };
  return m === 'CRYPTO' ? { lot: 0.001, hint: '' } : { lot: 1, hint: '' };
}
// 자금과 위험으로 수량을 정한다. 가격은 시세의 단위(펜스 등), capital 은 큰 단위의 통화이고 per 은 그 비율(펜스면 100).
// 값이 모자라면 null. zero: 수량이 0 일 때 그 까닭과, 거래 단위 하나가 되는 데 필요한 값
export function planCalc({ side, entry, stop, target, capital, riskPct, lot, per = 1 }) {
  if (![entry, stop, target, capital, riskPct, lot].every((v) => isNum(v) && v > 0) || stop === entry || riskPct > 100) return null;
  const dir = side === 'long' ? 1 : -1, risk = Math.abs(entry - stop), reach = Math.abs(target - entry), riskAmount = (capital * riskPct) / 100, lotLoss = (risk * lot) / per, lotCost = (entry * lot) / per;
  const byRisk = Math.floor(riskAmount / lotLoss + 1e-9), byCash = Math.floor(capital / lotCost + 1e-9), qty = +(Math.min(byRisk, byCash) * lot).toFixed(8);
  return { dir, valid: (entry - stop) * dir > 0 && (target - entry) * dir > 0, qty, capped: byRisk > byCash, risk, riskAmount, lotLoss, lotCost, r: reach / risk, value: (qty * entry) / per, loss: (qty * risk) / per, gain: (qty * reach) / per,
    zero: qty > 0 ? null : { byRisk: byRisk < 1, byCash: byCash < 1, capital: Math.max((lotLoss * 100) / riskPct, lotCost), riskPct: lotLoss <= capital ? (lotLoss / capital) * 100 : null, distance: (riskAmount * per) / lot } };
}
// 저장해 둔 자금(통화별). 예전 판은 펜스 종목의 자금을 펜스로 남겼으므로 그때 것은 파운드로 바꿔 읽는다
export function savedCapital(caps, unit) {
  const m = moneyOf(unit), c = caps && typeof caps === 'object' ? caps : {}, ok = (v) => isNum(v) && v > 0;
  if (ok(c[m.ccy])) return c[m.ccy]; if (m.per > 1 && ok(c[unit])) return c[unit] / m.per;
  return { KRW: 10000000, JPY: 1000000, TWD: 300000, HKD: 80000, CNY: 70000, INR: 800000, BTC: 0.2, ETH: 5 }[m.ccy] || 10000;   // 코인으로 값을 매기는 쌍(ETH-BTC)에 10,000을 넣으면 1만 비트코인이 된다
}
// 손절·목표 알림의 조건식. 값은 시세의 단위. 이미 넘어선 쪽은 past 로 알린다(조건이 처음부터 참이면 알림이 울리지 않는다)
const plain = (v) => { const s = v.toFixed(10); return s.replace(/\.?0+$/, ''); };
export function alertRules(e, price) {
  const up = e.side === 'long', rule = (kind, level, below) => ({ kind, level, expr: below ? `low <= ${plain(level)}` : `high >= ${plain(level)}`, past: isNum(price) && (below ? price <= level : price >= level) });
  return [isNum(e.stop) && e.stop > 0 ? rule('손절', e.stop, up) : null, isNum(e.target) && e.target > 0 ? rule('목표', e.target, !up) : null].filter(Boolean);
}
// 조건식을 하나씩 알림으로 건다. 하나를 걸지 못해도 나머지는 그대로 걸고, 줄마다 결과를 적어 { said, on: 건 수 } 로 준다.
// has(expr): 이미 걸려 있는가 · add(rule, interval): 거는 함수(못 걸면 예외) · day: 오늘의 고가·저가(없으면 null) · show(값): 화면에 적는 값
export async function placeAlerts(rules, { has, add, day, show }) {
  const said = []; let on = 0;
  for (const r of rules) {
    try {
      if (has(r.expr)) { said.push(`${r.kind}: 이미 걸려 있음`); continue; }
      if (r.past) { said.push(`${r.kind}: 지금 값이 이미 넘어서 걸지 않음`); continue; }
      // 일봉은 하루의 고가·저가를 보므로 놓치는 일이 적다. 오늘 이미 한 번 닿았다면 다시 닿는 것을 알 수 없어 5분봉으로 건다
      const hit = day && (/^low/.test(r.expr) ? day.l <= r.level : day.h >= r.level);
      await add(r, hit ? '5m' : '1d'); on++; said.push(`${r.kind}: ${show(r.level)} 알림을 걸었음`);
    } catch (err) { said.push(`${r.kind}: 걸지 못함(${err.message})`); }
  }
  return { said, on };
}
// 봉 자료의 마지막 날 고가·저가를 k 배 해서(단위 맞추기) 준다
export const lastDay = (b, k = 1) => { const i = b.t.length - 1; return i < 0 ? null : { h: b.h[i] * k, l: b.l[i] * k, c: b.c[i] * k, date: fmt.date(b.t[i], b.gmtoffset) }; };
