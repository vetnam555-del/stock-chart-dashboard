// 금융위원회 주식시세정보(원천: 한국거래소), https://www.data.go.kr/data/15094808/openapi.do
// 개인 기기의 메모리에서만 사용한다. 키를 받을 수 있는 주소는 이 HTTPS 오퍼레이션 하나뿐이다.
const ENDPOINT = 'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2';
const SOURCE = '금융위원회 주식시세정보 (원천: 한국거래소)';
const DAY = 86400000, LOOKBACK = 365, PAGE_SIZE = 100, MAX_TOTAL = 400, MAX_PAGES = 40;
const MSG = {
  key: '공공데이터포털에서 주식시세정보 이용 승인을 받은 본인 인증키를 입력해 주세요.',
  equity: '종목코드와 코스피(.KS) 또는 코스닥(.KQ) 심볼이 일치하는 한국 종목을 선택해 주세요.',
  clock: '기기의 기준 날짜를 확인해 주세요.',
  network: '금융위원회에 연결하지 못했습니다. 네트워크와 브라우저의 외부 요청 설정을 확인해 주세요.',
  auth: '인증이 거부됐습니다. 본인 인증키와 주식시세정보 활용 승인 상태를 확인해 주세요.',
  quota: '공공데이터포털의 호출 한도를 확인한 뒤 다시 시도해 주세요.',
  provider: '금융위원회가 정상 응답을 보내지 않았습니다. 잠시 후 다시 시도해 주세요.',
  xml: '공공데이터포털이 일봉 대신 XML 안내를 반환했습니다. 인증키, 활용 승인 상태와 호출 한도를 확인해 주세요.',
  shape: '금융위원회 일봉 응답 형식을 확인할 수 없습니다.',
  page: '금융위원회 일봉의 페이지 범위나 건수가 일치하지 않아 일부 자료만 표시하지 않습니다.',
  row: '금융위원회 일봉에 올바르지 않은 날짜, 가격 또는 거래량이 있습니다.',
  conflict: '같은 거래일의 가격 또는 거래량이 서로 달라 일봉을 표시하지 않습니다.',
  empty: '조회 기간에 종목코드와 시장이 일치하는 확정 일봉이 없습니다.',
  abort: '일봉 조회를 취소했습니다.'
};
function fail(kind) { const e = new Error(MSG[kind]); if (kind === 'abort') e.name = 'AbortError'; throw e; }
function checkAbort(signal) { if (signal?.aborted) fail('abort'); }
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function encodedKey(input) {
  if (typeof input !== 'string') fail('key');
  const value = input.trim();
  if (!value || value.length > 1024) fail('key');
  try {
    const raw = value.includes('%') ? decodeURIComponent(value) : value;
    if (!raw || /[%\s\x00-\x1f\x7f]/.test(raw)) fail('key'); // 중복 인코딩이나 손상된 복사본
    return encodeURIComponent(raw); // 원본의 +를 공백으로 해석하지 않는다.
  } catch { fail('key'); }
}
// 공공데이터포털의 KRW 가격과 주식 수량: 빈칸, 소수, 부호, JS의 암묵적 형변환 금지.
function uint(x, kind) {
  if (typeof x !== 'number' && !(typeof x === 'string' && /^\d+$/.test(x))) fail(kind);
  const n = Number(x);
  if (!Number.isSafeInteger(n) || n < 0) fail(kind);
  return n;
}
const compact = d => d.toISOString().slice(0, 10).replace(/-/g, '');
function windowKst(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) fail('clock');
  const local = new Date(now.getTime() + 9 * 3600000);
  const end = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const start = new Date(end.getTime() - LOOKBACK * DAY);
  if (!(start.getUTCFullYear() >= 1000 && end.getUTCFullYear() <= 9999)) fail('clock');
  return { begin: compact(start), end: compact(end) }; // beginBasDt 이상, endBasDt 미만. 장중/당일봉 미사용.
}
function isoDate(s) {
  if (typeof s !== 'string' || !/^\d{8}$/.test(s)) fail('row');
  const iso = `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6)}`;
  const d = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || compact(d) !== s) fail('row');
  return iso;
}
function bar(item, ticker, market, range) {
  if (!isObject(item)) fail('shape');
  // likeSrtnCd는 포함 검색. 이름만 같거나 다른 시장으로 이전한 때의 봉을 섞지 않는다.
  if (item.srtnCd !== ticker || item.mrktCtg !== market) return null;
  const date = isoDate(item.basDt);
  if (item.basDt < range.begin || item.basDt >= range.end) return null;
  const [open, high, low, close, volume] = ['mkp','hipr','lopr','clpr','trqu'].map(k => uint(item[k], 'row'));
  if (volume === 0 && open === 0 && high === 0 && low === 0) return null; // 거래정지: 종가만 전일 값일 수도 있다.
  if (low <= 0 || low > Math.min(open,close) || high < Math.max(open,close)) fail('row');
  return { date, open, high, low, close, volume };
}
async function readPage(url, signal, fetcher) {
  let res, text;
  try {
    res = await fetcher(url, { method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal });
  } catch (error) { fail(signal?.aborted || error?.name === 'AbortError' ? 'abort' : 'network'); }
  checkAbort(signal);
  if (!res || res.redirected || (res.url && res.url.split('?')[0] !== ENDPOINT)) fail('network');
  if (!res.ok) fail(res.status === 401 || res.status === 403 ? 'auth' : res.status === 429 ? 'quota' : 'provider');
  try { text = await res.text(); } catch { checkAbort(signal); fail('network'); }
  checkAbort(signal);
  if (typeof text !== 'string' || text.length > 2000000) fail('shape');
  text = text.trim();
  if (text.startsWith('<')) fail('xml');
  let json;
  try { json = JSON.parse(text); } catch { fail('shape'); } // SyntaxError에는 원문이 포함될 수 있다.
  const response = json?.response ?? json;
  const code = response?.header?.resultCode;
  if (code == null) fail('shape');
  if (code !== '00' && code !== 0) fail(['20','30','31','32'].includes(String(code)) ? 'auth' : String(code) === '22' ? 'quota' : 'provider');
  if (!isObject(response.body)) fail('shape');
  return response.body;
}
function pageItems(items) {
  if (items == null || items === '') return [];
  if (!isObject(items)) fail('shape');
  const item = items.item;
  if (item == null) return [];
  return Array.isArray(item) ? item : isObject(item) ? [item] : fail('shape');
}

// 실제 조회는 사용자가 개인 키를 전달해 명시적으로 호출할 때만 한다. 저장소, 프록시, 자동 요청 없음.
export async function fetchKrDaily({equity, key, signal, fetcher = fetch, now = new Date()}) {
  const secret = encodedKey(key);
  const { ticker, symbol } = equity || {};
  if (equity?.market !== 'KR' || typeof ticker !== 'string' || !/^[A-Z0-9]{6}$/.test(ticker) ||
      (symbol !== `${ticker}.KS` && symbol !== `${ticker}.KQ`)) fail('equity');
  const market = symbol.endsWith('.KS') ? 'KOSPI' : 'KOSDAQ', range = windowKst(now);
  const query = `?serviceKey=${secret}&resultType=json&likeSrtnCd=${ticker}&mrktCls=${market}&beginBasDt=${range.begin}&endBasDt=${range.end}`;
  const byDate = new Map(), priorPages = new Set();
  let total = null, size = PAGE_SIZE, count = 0;
  for (let pageNo = 1; ; pageNo++) {
    checkAbort(signal);
    const body = await readPage(`${ENDPOINT}${query}&numOfRows=${size}&pageNo=${pageNo}`, signal, fetcher);
    const all = uint(body.totalCount, 'page'), limit = uint(body.numOfRows, 'page');
    if (uint(body.pageNo, 'page') !== pageNo || all > MAX_TOTAL || (total !== null && all !== total) || limit > size) fail('page');
    const items = pageItems(body.items);
    if (total === null) { total = all; size = limit; }
    if (total === 0) { if (items.length) fail('page'); break; }
    const expected = Math.min(size, total - count);
    if (!size || Math.ceil(total / size) > MAX_PAGES || (limit !== size && limit !== expected) || items.length !== expected) fail('page');
    const signature = JSON.stringify(items.map(i => [i?.srtnCd,i?.mrktCtg,i?.basDt]).sort());
    if (priorPages.has(signature)) fail('page'); // 같은 페이지를 다시 받고 끝난 것으로 오인하지 않는다.
    priorPages.add(signature);
    for (const item of items) {
      const row = bar(item, ticker, market, range);
      if (!row) continue;
      const old = byDate.get(row.date);
      if (old && ['open','high','low','close','volume'].some(k => row[k] !== old[k])) fail('conflict');
      byDate.set(row.date, row);
    }
    count += items.length;
    if (count === total) break;
  }
  if (!byDate.size) fail('empty');
  const rows = [...byDate.values()].sort((a,b) => a.date < b.date ? -1 : 1);
  return { rows, symbol, source: SOURCE, basis: 'raw', currency: 'KRW' };
}
