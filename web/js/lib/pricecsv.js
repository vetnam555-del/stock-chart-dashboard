// 이용자가 기기에 입력한 일봉 전용. 시세 공급자, 앱 상태, 저장소에 의존하지 않는다.
import { DEFAULT_COSTS, readyIndex, runStrategy } from './backtest.js';
import { strategyById } from './strategies.js';
import { maxDrawdown } from './stats.js';
export { dailyMetricRows } from './equityreadings.js';

export const MAX_BYTES = 2 * 1024 * 1024, MAX_BARS = 10000;
const DAY = 86400, REQUIRED = ['date', 'open', 'high', 'low', 'close', 'volume'];
const HEADERS = new Map(Object.entries({ date: 'date', 날짜: 'date', 일자: 'date', 거래일: 'date', 거래일자: 'date', open: 'open', 시가: 'open', high: 'high', 고가: 'high', low: 'low', 저가: 'low', close: 'close', 종가: 'close', volume: 'volume', 거래량: 'volume', '거래량(주)': 'volume', symbol: 'symbol', ticker: 'symbol', 종목코드: 'symbol', 'adj close': 'adjClose', 수정종가: 'adjClose', 대비: 'change', 전일대비: 'change', 등락률: 'changePct', '등락률(%)': 'changePct', 거래대금: 'amount', '거래대금(원)': 'amount' }));
// KRX 개별종목 시세 추이의 전체·정규시장·애프터마켓 열. 전체 열만 거래량으로 쓰며 상세량을 더하거나 추정하지 않는다.
for (const [base,field,unit] of [['거래량','volume','주'],['거래대금','amount','원']]) {
  for (const [label,key] of [['전체',field],['정규시장',field+'Regular'],['애프터마켓',field+'After']]) {
    for(const text of [base+'/'+label,base+'('+label+')',base+'_'+label,base+'('+unit+')/'+label]) HEADERS.set(text,key);
  }
}
for(const [name,key] of [['시가총액','cap'],['시가총액(원)','cap'],['상장주식수','shares'],['상장주식수(주)','shares']])HEADERS.set(name,key);
const EXTRAS = new Set(['change','changePct','amount','volumeRegular','volumeAfter','amountRegular','amountAfter','cap','shares']);
const MAX_COLUMNS = new Set(HEADERS.values()).size;
const BAD_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\ufffd]/;
const DECIMAL = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,8})?$/;
export const CURRENCIES = ['KRW', 'USD', 'JPY', 'HKD', 'CNY', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'SGD', 'TWD'];
export const ZONES = new Map([['Asia/Seoul', '서울'], ['America/New_York', '뉴욕'], ['Asia/Tokyo', '도쿄'], ['Asia/Hong_Kong', '홍콩'], ['Europe/London', '런던'], ['Europe/Berlin', '베를린'], ['other', '그 밖의 시간대']]);
export const BASES = new Map([['raw', '원주가'], ['adjusted', '수정 OHLC']]);
const strat = strategyById('emaPullback'), firstSignal = readyIndex(strat, strat.defaults);
export const MIN_STRATEGY_BARS = firstSignal + 2;
const fail = (msg) => { throw new Error(msg); };
const rowError = (line, msg) => fail(`${line}행: ${msg}`);
export const checkSize = (bytes) => {
  if (!Number.isSafeInteger(bytes) || bytes <= 0) fail('빈 파일입니다. 열 이름과 일봉이 들어 있는 CSV를 선택하세요.');
  if (bytes > MAX_BYTES) fail('2 MiB를 넘는 파일입니다. 한 종목의 기간을 줄여 다시 내보내세요.');
};

// UTF-8 BOM은 파일의 선언이다. 선언이 손상됐거나 UTF-16/32 BOM이면 CP949로 다시 해석하지 않는다.
export function decodePriceBytes(input, Decoder = globalThis.TextDecoder) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input); checkSize(bytes.byteLength);
  const starts = (...s) => s.every((x, i) => bytes[i] === x), bom = starts(0xef, 0xbb, 0xbf);
  if (bytes.length < 3 && starts(...[0xef,0xbb].slice(0, bytes.length))) fail('UTF-8 BOM이 중간에 잘렸습니다. 원본 CSV를 다시 저장하세요.');
  if (starts(0xff,0xfe,0,0) || starts(0,0,0xfe,0xff)) fail('UTF-32 BOM은 지원하지 않습니다. UTF-8 또는 CP949 CSV로 다시 저장하세요.');
  if (starts(0xfe,0xff) || starts(0xff,0xfe)) fail('UTF-16 BOM은 지원하지 않습니다. UTF-8 또는 CP949 CSV로 다시 저장하세요.');
  if (bytes.includes(0)) fail('NUL 바이트가 있습니다. 바이너리·UTF-16/32 또는 손상된 파일입니다. UTF-8 또는 CP949 CSV로 다시 저장하세요.');
  function decoder(label) {
    try { const d = new Decoder(label, { fatal: true, ignoreBOM: true }); if (d.fatal) return d; } catch { /* 아래에서 지원 불가를 구분한다. */ }
    fail('이 환경에서는 ' + (label === 'euc-kr' ? 'CP949(EUC-KR)' : 'UTF-8') + ' 엄격 디코딩을 지원하지 않습니다. 최신 브라우저를 사용하거나 UTF-8로 다시 저장하세요.');
  }
  const utf8 = decoder('utf-8'); let text;
  try { text = utf8.decode(bom ? bytes.subarray(3) : bytes); }
  catch { if (bom) fail('UTF-8 BOM이 있지만 본문의 바이트가 손상됐습니다. 다른 인코딩으로 추측하지 않습니다. 원본을 다시 저장하세요.'); }
  if (text !== undefined) {
    if (BAD_TEXT.test(text)) fail('UTF-8 본문에 제어·대체 문자 또는 중복 BOM이 있습니다. 원본을 다시 확인하세요.');
    return { text, encoding: bom ? 'UTF-8 (BOM)' : 'UTF-8' };
  }
  // 일부 ICU는 잘못된 단일 바이트를 제어 문자로 돌려주므로 fatal 모드에만 의존하지 않는다.
  const kr = decoder('euc-kr'), broken = () => fail('UTF-8 또는 CP949(EUC-KR)로 읽을 수 없습니다. 지원하지 않는 인코딩이거나 파일이 손상됐습니다.');
  let extended = false;
  for (let i = 0; i < bytes.length; i++) {
    const lead = bytes[i]; if (lead < 0x80) continue; const trail = bytes[++i];
    if (lead < 0x81 || lead > 0xfe || !(trail >= 0x41 && trail <= 0x5a || trail >= 0x61 && trail <= 0x7a || trail >= 0x81 && trail <= 0xfe)) broken();
    if (trail < 0xa1 && (lead > 0xc6 || (lead === 0xc6 && trail > 0x52))) broken();
    if (lead < 0xa1 || trail < 0xa1) extended = true;
  }
  let needsExtension = false;
  if (extended) { try { needsExtension = kr.decode(Uint8Array.of(0x81, 0x41)) !== '갂'; } catch { needsExtension = true; } }
  try { text = needsExtension ? decodeExtended949(bytes, kr) : kr.decode(bytes); } catch { broken(); }
  if (BAD_TEXT.test(text) || /[\ue000-\uf8ff]/.test(text)) broken();
  return { text, encoding: 'CP949 (EUC-KR)' };
}
// 일부 런타임의 euc-kr은 KS X 1001까지만 제공한다. CP949 확장 구간은 기본 한글 2,350자를 뺀
// 나머지 현대 한글 8,822자를 유니코드 순서로 채운다. 기본 표는 내장 디코더를 쓰고 임의 대체하지 않는다.
function decodeExtended949(bytes, decoder) {
  const base = new Uint8Array(2350 * 2); let j = 0;
  for (let a = 0xb0; a <= 0xc8; a++) for (let b = 0xa1; b <= 0xfe; b++) { base[j++] = a; base[j++] = b; }
  const basic = new Set(decoder.decode(base)); if (basic.size !== 2350) throw new Error('KS X 1001');
  const ext = []; for (let cp = 0xac00; cp <= 0xd7a3; cp++) if (!basic.has(String.fromCharCode(cp))) ext.push(String.fromCharCode(cp));
  if (ext.length !== 8822) throw new Error('CP949');
  const pieces = []; let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    const a = bytes[i]; if (a < 0x80) continue; const b = bytes[++i]; if (a >= 0xa1 && b >= 0xa1) continue;
    const offset = b <= 0x5a ? b - 0x41 : b <= 0x7a ? b - 0x61 + 26 : b - 0x81 + 52;
    const index = a < 0xa1 ? (a - 0x81) * 178 + offset : 5696 + (a - 0xa1) * 84 + offset;
    if (index >= ext.length) throw new Error('CP949');
    if (start < i - 1) pieces.push(decoder.decode(bytes.subarray(start, i - 1))); pieces.push(ext[index]); start = i + 1;
  }
  if (start < bytes.length) pieces.push(decoder.decode(bytes.subarray(start))); return pieces.join('');
}

// 열 구분자는 첫 행으로 한 번만 결정한다. 한 셀이 여러 줄인 표나 깨진 따옴표는 고쳐 쓰지 않는다.
function cells(line, num, sep) {
  if (!line.trim()) rowError(num, '중간에 빈 행이 있습니다. 빠진 자료인지 확인하세요.');
  if (line.length > 1024) rowError(num, '한 줄이 너무 깁니다(최대 1,024자).');
  const out = []; let i = 0;
  for (;;) {
    let val = '';
    if (line[i] === '"') {
      let closed = false; i++;
      while (i < line.length) { const ch = line[i++]; if (ch !== '"') val += ch; else if (line[i] === '"') { val += '"'; i++; } else { closed = true; break; } }
      if (!closed || (i < line.length && line[i] !== sep)) rowError(num, '따옴표가 닫히지 않았거나 뒤에 다른 문자가 있습니다.');
    } else {
      const begin = i; while (i < line.length && line[i] !== sep) i++;
      val = line.slice(begin, i); if (val.includes('"')) rowError(num, '따옴표는 셀 전체를 감싸야 합니다.');
    }
    out.push(val.trim()); if (i === line.length) break;
    if (out.length >= MAX_COLUMNS) rowError(num, '허용한 열보다 많습니다. 지원하지 않는 열을 빼고 천 단위 쉼표는 큰따옴표로 감싸세요.');
    i++;
  }
  return out;
}
function calendar(value, line) {
  const m = /^(\d{4})([-./]?)(\d{2})\2(\d{2})$/.exec(value);
  if (!m || m[1] === '0000') rowError(line, '날짜는 연·월·일만 적으세요(예: 2024-02-29).');
  const date = `${m[1]}-${m[3]}-${m[4]}`, ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) rowError(line, '달력에 없는 날짜입니다.');
  return { date, t: ms / 1000 };
}
function number(value, key, line) {
  if (!value) rowError(line, `${key} 값이 비었습니다. 빈칸을 0으로 바꾸지 않습니다.`);
  if (!DECIMAL.test(value)) rowError(line, `${key} 숫자 형식을 확인하세요. 단위, 음수, 지수 표기는 받지 않습니다.`);
  const str = value.replace(/,/g, ''), n = Number(str);
  if (key === 'volume') {
    if (!Number.isSafeInteger(n) || (str.includes('.') && /[1-9]/.test(str.split('.')[1]))) rowError(line, '거래량은 0 이상의 안전한 정수여야 합니다.');
  } else if (!(n > 0 && n <= 1e12)) rowError(line, `${key} 가격은 0보다 크고 1조 이하여야 합니다.`);
  return n;
}
export function parsePriceCsv(text) {
  if (typeof text !== 'string') fail('UTF-8 또는 CP949 CSV 파일을 선택하세요.');
  // 파일 읽기 전에 실제 바이트 크기를 별도로 확인한다. 문자열 직접 호출에서도 메모리 사용을 제한한다.
  checkSize(text.length);
  text = text.replace(/^\ufeff/, '');
  if (BAD_TEXT.test(text)) fail('읽을 수 없는 문자입니다. 원본을 UTF-8 또는 CP949 CSV로 다시 내보내세요.');
  const lines = text.replace(/[\r\n]+$/, '').split(/\r\n|\r|\n/, MAX_BARS + 2);
  if (lines.length > MAX_BARS + 1) fail('일봉은 최대 10,000개까지 읽습니다. 기간을 줄여 주세요.');
  const sep = lines[0].includes('\t') ? '\t' : ',';
  if (sep === '\t' && lines[0].includes(',')) rowError(1, '열 구분자가 섞였습니다. 헤더와 모든 행을 같은 쉼표 또는 탭으로 구분하세요.');
  const headers = cells(lines[0], 1, sep), keys = headers.map((cell) => {
    const key = HEADERS.get(cell.toLowerCase().replace(/\s*\/\s*/g,'/'));
    if (!key) rowError(1, '지원하지 않는 열입니다. 계좌·체결·다른 식별 열을 제외하고 안내한 일봉 열만 남기세요.');
    return key;
  });
  if (keys.length !== new Set(keys).size) rowError(1, '같은 열 이름이 두 번 들어 있습니다.');
  for (const k of REQUIRED) if (!keys.includes(k)) rowError(1, `필수 열 ${k}가 없습니다.`);
  if (lines.length < 2) fail('열 이름만 있고 일봉이 없습니다.');
  const rows = [], seen = new Set(), adj = keys.indexOf('adjClose'), close = keys.indexOf('close');
  const ignored = headers.filter((_, i) => EXTRAS.has(keys[i]));
  // 종가 비교는 부동소수점으로 반올림하지 않는다. 수치 표기만 다르면 같은 가격이다.
  const priceKey = (v) => /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v) ? v.replace(/,/g, '').replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') : null;
  let symbol = null, up = false, down = false, adjConflict = 0;
  for (let i = 1; i < lines.length; i++) {
    const line = i + 1;
    if (sep === ',' && lines[i].includes('\t')) rowError(line, 'CSV 행에 탭이 섞였습니다. 모든 행을 같은 구분자로 작성하세요.');
    const fields = cells(lines[i], line, sep);
    if (fields.length !== keys.length) rowError(line, '열 개수가 첫 행과 다릅니다. 빠진 값 또는 따옴표 없는 천 단위 쉼표를 확인하세요.');
    const row = { line };
    keys.forEach((k, j) => {
      const v = fields[j];
      if (k === 'date') Object.assign(row, calendar(v, line));
      else if (k === 'symbol') {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9.:_-]{0,39}$/.test(v)) rowError(line, 'symbol을 빈칸 없이 영문·숫자 종목코드로 적으세요.');
        const ticker = v.toUpperCase(); if (symbol !== null && symbol !== ticker) rowError(line, '여러 종목이 섞였습니다. 한 파일에는 한 종목만 담으세요.');
        symbol = ticker;
      } else if (k !== 'adjClose' && !EXTRAS.has(k)) row[k] = number(v, k, line);
    });
    if (adj !== -1 && !adjConflict && priceKey(fields[close]) !== priceKey(fields[adj])) adjConflict = line;
    if (row.low > Math.min(row.open, row.close) || row.high < Math.max(row.open, row.close)) rowError(line, '저가 ≤ 시가·종가 ≤ 고가여야 합니다. 가격 보정 기준도 확인하세요.');
    if (seen.has(row.date)) rowError(line, `${row.date} 날짜가 중복됩니다. 어느 행도 임의로 선택하지 않습니다.`);
    if (i > 1) { if (rows[i - 2].t < row.t) up = true; else down = true; }
    seen.add(row.date); rows.push(row);
  }
  const order = !down ? 'asc' : !up ? 'desc' : 'mixed';
  if (order === 'desc') rows.reverse(); else if (order === 'mixed') rows.sort((a, b) => a.t - b.t);
  return { rows, symbol, order, hasAdj: adj !== -1, adjConflict, ignored, format: sep === '\t' ? 'TSV' : 'CSV' };
}

// 붙여넣기 한글은 UTF-8에서 글자당 여러 바이트다. 초과 자료를 잘라 일부만 분석하지 않는다.
export function parsePastedPriceTable(text) {
  if (typeof text !== 'string' || !text) fail('헤더와 한 종목의 일봉을 복사해 붙여넣으세요.');
  checkSize(text.length); if (!text.trim()) fail('헤더와 한 종목의 일봉을 복사해 붙여넣으세요.'); let bytes = 0;
  for (const ch of text) { const c = ch.codePointAt(0); bytes += c < 128 ? 1 : c < 2048 ? 2 : c < 65536 ? 3 : 4; if (bytes > MAX_BYTES) checkSize(bytes); }
  return parsePriceCsv(text);
}

const LINK_NAME = /^[\p{L}\p{M}\p{N} &.'()·+\-]{1,64}$/u;
const LINK_ERROR = '링크의 종목코드 또는 시장을 확인할 수 없습니다. 종목을 다시 선택하거나 종목 지정 없이 열어 주세요.';
function equityCode(raw, market) {
  if (typeof raw !== 'string' || raw.length > 32 || !/^[A-Za-z0-9.:\-]+$/.test(raw)) return null;
  const s = raw.toUpperCase();
  if (market === 'KR') {
    // 국내 단축코드(앞자리 0 보존). KRX는 시장을 특정하지 않으므로 접미사를 추정하지 않는다.
    const m = /^(?:(KRX|KOSPI|KOSDAQ):)?A?(\d[0-9A-Z]{4}\d|\d{5}[A-Z])(?:\.(KS|KQ))?$/.exec(s);
    if (!m) return null;
    const ex = m[1] === 'KOSPI' ? 'KS' : m[1] === 'KOSDAQ' ? 'KQ' : '';
    if (ex && m[3] && ex !== m[3]) return null;
    const exchange = m[3] || ex; return { key: m[2], exchange, symbol: m[2] + (exchange ? '.' + exchange : '') };
  }
  if (market !== 'US') return null;
  const m = /^(?:(NASDAQ|NYSE|AMEX|NYSEARCA|ARCA|CBOE|BATS):)?([A-Z]{1,5})(?:[.-]([A-Z]))?$/.exec(s);
  // .T, .L, .V, .F 등 해외 거래소 식별자와 모호한 점 표기는 미국 클래스로 추정하지 않는다.
  if (!m || (s.includes('.') && !['A','B'].includes(m[3]))) return null;
  const key = m[2] + (m[3] ? '-' + m[3] : ''); return { key, exchange: m[1] === 'ARCA' ? 'NYSEARCA' : m[1] || '', symbol: key };
}
// URLSearchParams를 주입받아 중복 필드도 감지한다. URL 값은 가격·파일·HTML이 될 수 없다.
export function equityContext(params) {
  const fields = ['symbol','name','market'].map((k) => params.getAll(k));
  if (fields.every((v) => !v.length)) return null;
  if (fields.some((v) => v.length > 1)) return { error: LINK_ERROR };
  const [[raw], [name], [market]] = fields, code = equityCode(raw, market);
  if (!code) return { error: LINK_ERROR };
  return { ...code, market, name: name && LINK_NAME.test(name) ? name : '', currency: market === 'KR' ? 'KRW' : 'USD', zone: market === 'KR' ? 'Asia/Seoul' : 'America/New_York' };
}
export function checkEquityContext(context, symbol, { currency, zone }) {
  if (!context) return;
  if (context.error) fail(context.error);
  if (currency !== context.currency || zone !== context.zone) fail('선택한 종목과 통화 또는 거래소 시간대가 다릅니다. 종목이나 자료를 다시 확인하세요.');
  if (symbol === null) return; // 열이 없는 경우 이용자의 명시적 확인만 가능하다. 결과에서도 구별한다.
  const actual = equityCode(symbol, context.market);
  if (!actual || actual.key !== context.key || (actual.exchange && context.exchange && actual.exchange !== context.exchange)) fail(`선택한 종목(${context.symbol})과 자료의 종목코드(${symbol})가 일치하지 않습니다. 다른 종목의 가격으로 계산하지 않았습니다.`);
}

export function marketDays(zone, now = Date.now()) {
  if (!ZONES.has(zone) || !Number.isFinite(now)) fail('거래소 시간대를 확인하세요.');
  if (zone === 'other') { const day = (h) => new Date(now + h * 3600000).toISOString().slice(0, 10); return { cutoff: day(-12), latest: day(14) }; }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (key) => parts.find((p) => p.type === key).value;
  const date = `${get('year')}-${get('month')}-${get('day')}`; return { cutoff: date, latest: date };
}
function costBps(value, fallback, tax = false) {
  if (value === undefined) return fallback;
  const fmt = tax ? /^(?:\d+(?:\.\d{1,4})?|\.\d{1,4})$/ : /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;
  if (!fmt.test(String(value)) || Number(value) > 5) fail(tax ? '매도 거래세는 0~5% 범위에서 소수점 넷째 자리까지 적으세요.' : '비용은 0~5% 범위에서 소수점 둘째 자리까지 적으세요.');
  return tax ? Math.round(Number(value) * 10000) / 100 : Math.round(Number(value) * 100);
}
export function analyzePriceCsv(parsed, { currency, basis, zone, feePct, slipPct, taxPct, now = Date.now() }) {
  if (!CURRENCIES.includes(currency) || !BASES.has(basis)) fail('파일에 맞는 통화와 가격 보정 기준을 선택하세요.');
  if (basis === 'adjusted' && parsed.adjConflict) rowError(parsed.adjConflict, '수정 OHLC를 선택했지만 Close와 Adj Close(수정종가)가 다르거나 수정종가 값이 없습니다. 파일의 보정 기준을 확인하세요.');
  const feeBps = costBps(feePct, DEFAULT_COSTS.feeBps), slipBps = costBps(slipPct, DEFAULT_COSTS.slipBps), taxBps = costBps(taxPct, DEFAULT_COSTS.taxBps, true);
  const { cutoff, latest } = marketDays(zone, now), all = parsed.rows, last = all[all.length - 1];
  if (last.date > latest) rowError(last.line, `${last.date}은 미래 날짜입니다. 파일과 거래소 시간대를 확인하세요.`);
  const rows = all.filter((r) => r.date < cutoff), n = rows.length, closes = rows.map((r) => r.close);
  const dd = n >= 2 ? maxDrawdown(closes) : null;
  let gap = null, longGaps = 0, rawStep=null;
  if(basis==='raw')for(let i=1;i<n;i++){const ratio=rows[i].open/rows[i-1].close;if(ratio>=1.5||ratio<=2/3){rawStep=rows[i].date;break;}}
  for (let i = 1; i < n; i++) { const days = (rows[i].t - rows[i - 1].t) / DAY; if (days >= 5) longGaps++; if (days > 7 && (!gap || days > gap.days)) gap = { days, from: rows[i - 1].date, to: rows[i].date }; }
  const out = { currency, basis, zone, feeBps, slipBps, taxBps, cutoff, lastFileDate: last.date, count: all.length, excluded: all.length - n, rows,
    gap, rawStep, change: n >= 2 ? closes[n - 1] / closes[0] - 1 : null, dd, zeroVolume: rows.filter((r) => r.volume === 0).length, study: null, reason: '' };
  if (n < MIN_STRATEGY_BARS) out.reason = `전략 비교에는 확정 일봉 ${MIN_STRATEGY_BARS}개 이상이 필요합니다(첫 신호까지 ${firstSignal + 1}봉, 다음 시가 1봉). 현재 ${n}개입니다.`;
  else if (rawStep) out.reason = rawStep+' 시가가 직전 확정 봉 종가의 1.5배 이상 또는 2/3 이하입니다. 분할·병합인지 실제 급변인지 원주가만으로 판별할 수 없어 전략과 보유 성과 비교를 보류합니다. 제공처에서 확인한 수정 OHLC로 다시 분석하세요. 차트와 가격 변동은 입력값 그대로입니다.';
  else if (out.zeroVolume) out.reason = '거래량이 0인 봉이 있어 시가 체결을 가정할 수 없습니다. 전략과 보유 비교를 생략합니다.';
  else if (longGaps * 2 >= n - 1) out.reason = '날짜 간격의 절반 이상이 5일 이상입니다. 주봉·월봉이나 누락된 일봉일 수 있어 전략을 계산하지 않습니다.';
  else {
    const col = (k) => rows.map((r) => r[k]);
    const bars = { t: col('t'), o: col('open'), h: col('high'), l: col('low'), c: closes, v: col('volume'), gmtoffset: 0 };
    const r = runStrategy(bars, strat, strat.defaults, { startIdx: firstSignal, endIdx: n - 1, execution: 'nextOpen', feeBps, slipBps, taxBps });
    if (!r || !r.equity.every(Number.isFinite) || !r.bench.every(Number.isFinite)) out.reason = '수치 범위를 벗어나 안정적으로 비교할 수 없습니다.';
    else out.study = { start: rows[firstSignal].date, firstOpen: rows[firstSignal + 1].date, end: rows[n - 1].date, bars: n - firstSignal,
      ret: r.stats.totalReturn, hold: r.benchStats.totalReturn, closed: r.trades.filter((tr) => !tr.open).length, open: r.trades.some((tr) => tr.open), entries: r.trades.length };
  }
  return out;
}

// 긴 파일은 구간마다 종가의 최댓값·최솟값을 시간순으로 남긴다. 통계는 늘 원래 모든 봉으로 계산한다.
export function closePlot(rows, bins = 240) {
  if (rows.length < 2) return null;
  const n = rows.length, min = Math.min(...rows.map((r) => r.close)), max = Math.max(...rows.map((r) => r.close));
  const idx = [0], step = Math.max(1, Math.ceil((n - 2) / bins));
  for (let lo = 1; lo < n - 1; lo += step) {
    let mi = lo, ma = lo; for (let i = lo + 1; i < Math.min(n - 1, lo + step); i++) { if (rows[i].close < rows[mi].close) mi = i; if (rows[i].close > rows[ma].close) ma = i; }
    idx.push(Math.min(mi, ma)); if (mi !== ma) idx.push(Math.max(mi, ma));
  }
  idx.push(n - 1);
  return { min, max, points: idx.map((i) => `${(4 + 632 * i / (n - 1)).toFixed(2)},${(min === max ? 80 : 154 - 148 * (rows[i].close - min) / (max - min)).toFixed(2)}`).join(' ') };
}
