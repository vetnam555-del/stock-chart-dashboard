// 실제판으로 옮기는 경로. 호스트/포트는 입력에서 절대로 만들지 않는다. 종목과 검색어는 URL 조각에만 남는다.
// 여섯 자리 코드는 시장을 알 수 없고 회사명은 중복될 수 있다. .KS를 붙이거나 첫 종목을 고르지 않는다.
const LOCAL = 'http://127.0.0.1:8930/';
const viewOf = (v) => ['overview', 'chart', 'backtest'].includes(v) ? v : 'chart';
const clean = (q) => typeof q === 'string' && q.trim().length <= 64 && /^[\p{L}\p{M}\d ._&'()^=\-]+$/u.test(q.trim()) ? q.trim() : '';
const readTerm = (x) => { try { return clean(decodeURIComponent(x)); } catch (_) { return ''; } };
export const stockEntryHref = (term, view) => { const q = clean(term); return q ? `stocks.html#/${viewOf(view)}/${encodeURIComponent(q)}` : 'stocks.html'; };
export function stockIntent(hash) { const p = String(hash || '').split('/'); return p.length === 3 && p[0] === '#' ? { term: readTerm(p[2]), view: viewOf(p[1]) } : { term: '', view: 'chart' }; }
export function localStockHref(term, view) {
  const q = clean(term), v = viewOf(view); if (!q) return LOCAL;
  // 거래소 접미사가 붙은 기호와 미국 기호만 바로 연다. 시장 불명의 국내 코드는 검색 후 사용자가 고른다.
  const s = q.toUpperCase().replace(/^([A-Z]{1,5})\.([AB])$/, '$1-$2');
  const ticker = /^[A-Z]{1,5}(?:-[A-Z])?$/.test(s) && (q === q.toUpperCase() || ['NVDA','AAPL','MSFT','TSLA','GOOGL','AMZN','SPY','QQQ','META','AMD'].includes(s));
  if (s !== 'NAVER' && (ticker || /^[A-Z\d][A-Z\d-]{0,11}\.[A-Z]{1,3}$/.test(s))) return `${LOCAL}#/${v}/${encodeURIComponent(s)}`;
  return `${LOCAL}#/${v}//find/${encodeURIComponent(q)}`;
}
export function readLocalFind(hash) {
  const p = String(hash || '').split('/'); if (p.length !== 5 || p[0] !== '#' || p[1] !== viewOf(p[1]) || p[2] !== '' || p[3] !== 'find') return '';
  const q = readTerm(p[4]); return q ? `${q} ${{ chart: '차트', backtest: '백테스트', overview: '한눈에' }[p[1]]}` : '';
}
