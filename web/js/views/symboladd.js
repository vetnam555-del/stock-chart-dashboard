// 입력 칸에 적은 글(기호나 이름)로 종목을 찾는 공통 부분. 기호로 보이면 시세가 있는지 먼저 보고, 없으면 이름으로 찾는다.
import { normalizeSymbol, getBars, searchSymbols } from '../data/api.js';

const LIKE_SYMBOL = /^[\^A-Z0-9.=\-]{1,15}$/i;

// 글 하나로 종목 하나를 정한다(알림 조건처럼 한 칸에 한 종목만 쓰는 곳). 기호가 맞으면 { symbol, name }, 이름으로 찾아 여럿이면 { choices: [{ symbol, name, exchange, type }] }, 못 찾으면 { error }.
// 잠깐 시세를 받지 못한 것(404 가 아님)이면 맞는 기호인지 알 수 없으므로 그렇다고 알린다.
export async function pickSymbol(text, { price = (s) => getBars(s, '1d', '1mo'), search = searchSymbols } = {}) {
  const q = String(text || '').trim(); if (!q) return { error: '종목 이름이나 기호를 넣어 주세요' };
  if (LIKE_SYMBOL.test(q)) { const s = normalizeSymbol(q); try { const b = await price(s); return { symbol: s, name: (b && b.name) || s }; } catch (e) { if (e.status !== 404) return { error: `${s}의 시세를 받지 못했습니다: ${e.message}` }; } }
  try { const r = await search(q), items = r.items || []; return items.length ? { choices: items.slice(0, 8) } : { error: `'${q}'에 맞는 종목을 찾지 못했습니다` }; } catch (e) { return { error: `찾지 못했습니다: ${e.message}` }; }
}

// 목록(포트폴리오 바구니, 가치평가 비교군)에 종목을 넣는 차례. 확인하는 사이에 다른 종목을 또 넣어도 앞뒤 어느 쪽도 말없이 사라지지 않게, 넣기는 저마다 끝까지 하고 안내 글과 찾은 목록만 마지막 것을 따른다.
// price(기호) 시세 · search(글) 찾기 · ready(기호) 넣을 수 있는가 · put(기호, 이름, 시세) 넣기 · say(글)과 list(목록) 입력 칸 아래에 적기 · tell(글) 잠깐 뜨는 알림
export function basketAdder({ alive, price, search, ready, put, say, list, tell }) {
  let last = 0;
  // 시세가 있는 기호인지 먼저 본다. 없는 기호(404)만 거절하고(false), 잠깐 받지 못한 것이면 그대로 넣는다(계산할 때 다시 받는다)
  async function add(symbol, name = null, my = ++last) {
    const s = normalizeSymbol(symbol), mine = () => alive() && my === last; let b = null, none = false; say(null); if (!s || !ready(s)) return true;
    say('시세가 있는지 확인하는 중…'); try { b = await price(s); } catch (e) { none = e.status === 404; }
    if (mine()) say(null); if (none) return false;
    if (alive() && ready(s)) put(s, name, b); return true;
  }
  // 기호로 보이면 그 기호를 먼저 넣어 보고, 없으면 이름으로 찾아 고르게 한다
  async function lookup(text) {
    const my = ++last; if (!text) { say(null); return; }
    if (LIKE_SYMBOL.test(text) && await add(text, null, my)) return;
    if (!alive()) return; if (my !== last) { tell(`'${text}'에 맞는 종목이 없어 넣지 않았습니다`); return; }
    say('찾는 중…');
    try { const r = await search(text); if (alive() && my === last) { if (r.items.length) list(r.items.slice(0, 8)); else say(`'${text}'에 맞는 종목을 찾지 못했습니다`); } } catch (e) { if (alive() && my === last) say(`찾지 못했습니다: ${e.message}`); }
  }
  return { add, lookup };
}
