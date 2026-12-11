// 공개판의 종목 식별 사전. 등록한 회사·주식 종류만 다루며 시세, 네트워크, 저장소에 의존하지 않는다.
// 코드의 숫자로 시장을 추측하지 않는다. KS/KQ는 행에 적힌 시장, 미국 클래스주는 거래소의 점 표기다.
const kr = (ticker, board, name, ...aliases) => row(`${ticker}.${board}`, name, 'KR', 'KRX', ticker, aliases);
const us = (exchange, ticker, name, ...aliases) => row(ticker.replace('.', '-'), name, 'US', exchange, ticker, aliases);

// 이름에서 한글에 붙은 띄어쓰기만 자유롭게 한다. 영문 이름은 등록한 단어 경계 또는 붙여 쓴 표기만 허용한다.
// 식별자에는 적용하지 않는다. 'A APL', '40 2340', 'BRKB'를 다른 기호로 바꾸지 않는다.
const nameKey = (s) => s.toLowerCase().replace(/([가-힣]) +/g, '$1').replace(/ +(?=[가-힣])/g, '');
function row(symbol, name, market, exchange, ticker, aliases) {
  const equity = Object.freeze({ symbol, name, market, exchange, ticker, tv: `${exchange}:${ticker}` });
  const label = nameKey(name);
  const keys = [...new Set([name, ...aliases].flatMap((s) => {
    const k = nameKey(s); return [k, k.replace(/ /g, '')];
  }))];
  return { equity, label, keys, code: ticker.toLowerCase() };
}

const rows = [
  kr('402340', 'KS', 'SK스퀘어', '에스케이스퀘어', 'SK Square'),
  kr('005930', 'KS', '삼성전자', '삼전', 'Samsung Electronics'),
  kr('005935', 'KS', '삼성전자우', '삼성전자우선주', 'Samsung Electronics Preferred'),
  kr('000660', 'KS', 'SK하이닉스', '에스케이하이닉스', '하이닉스', 'SK Hynix', 'Hynix'),
  kr('373220', 'KS', 'LG에너지솔루션', '엘지에너지솔루션', 'LG엔솔', 'LG Energy Solution'),
  kr('005380', 'KS', '현대차', '현대자동차', 'Hyundai Motor'),
  kr('000270', 'KS', '기아', '기아자동차', 'Kia'),
  kr('035420', 'KS', 'NAVER', '네이버'),
  kr('035720', 'KS', '카카오', 'Kakao'),
  kr('207940', 'KS', '삼성바이오로직스', '삼바', 'Samsung Biologics'),
  kr('068270', 'KS', '셀트리온', 'Celltrion'),
  kr('005490', 'KS', 'POSCO홀딩스', '포스코홀딩스', 'POSCO Holdings'),
  kr('105560', 'KS', 'KB금융', '케이비금융', 'KB금융지주', 'KB Financial Group'),
  kr('051910', 'KS', 'LG화학', '엘지화학', 'LG Chem'),
  kr('006400', 'KS', '삼성SDI', '삼성에스디아이', 'Samsung SDI'),
  kr('066570', 'KS', 'LG전자', '엘지전자', 'LG Electronics'),
  kr('012450', 'KS', '한화에어로스페이스', 'Hanwha Aerospace'),
  kr('012330', 'KS', '현대모비스', 'Hyundai Mobis'),
  kr('247540', 'KQ', '에코프로비엠', '에코프로BM', 'EcoPro BM'),
  kr('086520', 'KQ', '에코프로', 'EcoPro'),
  kr('058470', 'KQ', '리노공업', 'Leeno Industrial'),
  kr('263750', 'KQ', '펄어비스', 'Pearl Abyss'),
  kr('041510', 'KQ', '에스엠', 'SM엔터테인먼트', 'SM Entertainment'),
  us('NASDAQ', 'NVDA', '엔비디아', '엔비디아 코퍼레이션', 'NVIDIA', 'NVIDIA Corporation'),
  us('NASDAQ', 'AAPL', '애플', 'Apple', 'Apple Inc', 'Apple Inc.'),
  us('NASDAQ', 'MSFT', '마이크로소프트', 'Microsoft'),
  us('NASDAQ', 'TSLA', '테슬라', 'Tesla'),
  us('NASDAQ', 'AMZN', '아마존', 'Amazon', 'Amazon.com', '아마존닷컴'),
  us('NASDAQ', 'GOOGL', '알파벳 A', '알파벳', '구글', '구글 A', '알파벳 A주', 'Alphabet', 'Google', 'Alphabet Class A'),
  us('NASDAQ', 'GOOG', '알파벳 C', '알파벳', '구글', '구글 C', '알파벳 C주', 'Alphabet', 'Google', 'Alphabet Class C'),
  us('NASDAQ', 'META', '메타 플랫폼스', '메타', '페이스북', 'Meta Platforms', 'Facebook'),
  us('NASDAQ', 'AVGO', '브로드컴', 'Broadcom'),
  us('NASDAQ', 'AMD', 'AMD', '에이엠디', 'Advanced Micro Devices'),
  us('NASDAQ', 'NFLX', '넷플릭스', 'Netflix'),
  us('NASDAQ', 'INTC', '인텔', 'Intel'),
  us('NASDAQ', 'COST', '코스트코', 'Costco', 'Costco Wholesale'),
  us('NASDAQ', 'MU', '마이크론 테크놀로지', '마이크론', 'Micron', 'Micron Technology'),
  us('NASDAQ', 'QCOM', '퀄컴', 'Qualcomm'),
  us('NASDAQ', 'PLTR', '팔란티어', '팔란티어 테크놀로지스', 'Palantir', 'Palantir Technologies'),
  us('NYSE', 'BRK.B', '버크셔 해서웨이 B', '버크셔', '버크셔 해서웨이', '버크셔 해서웨이 B주', 'Berkshire Hathaway', 'Berkshire Hathaway Class B'),
  us('NYSE', 'BRK.A', '버크셔 해서웨이 A', '버크셔', '버크셔 해서웨이', '버크셔 해서웨이 A주', 'Berkshire Hathaway', 'Berkshire Hathaway Class A'),
  us('NYSE', 'TSM', 'TSMC ADR', 'TSMC', '티에스엠씨', '대만반도체', 'Taiwan Semiconductor Manufacturing'),
  us('NYSE', 'JPM', 'JP모건 체이스', '제이피모건체이스', 'JP모건', 'JPMorgan Chase'),
  us('NYSE', 'V', '비자', 'Visa'),
  us('NYSE', 'MA', '마스터카드', 'Mastercard'),
  us('NYSE', 'KO', '코카콜라', 'Coca-Cola', 'Coca Cola'),
  us('NYSE', 'LLY', '일라이 릴리', '일라이릴리앤드컴퍼니', 'Eli Lilly'),
  us('NYSE', 'XOM', '엑슨모빌', 'Exxon Mobil'),
  us('NYSE', 'DIS', '월트 디즈니', '디즈니', 'Walt Disney', 'Disney'),
  us('NYSE', 'ORCL', '오라클', 'Oracle'),
];

/** 읽기 전용 회사 식별자 목록. ticker는 거래소 표기, symbol은 앱 표기, tv는 거래소를 포함한 표기. */
export const EQUITIES = Object.freeze(rows.map((r) => r.equity));
const identifiers = new Map();
for (const e of EQUITIES) {
  for (const id of [e.symbol, e.ticker, e.tv]) identifiers.set(id.toLowerCase(), e);
  if (e.market === 'US') identifiers.set(`${e.exchange}:${e.symbol}`.toLowerCase(), e);
}

// 앱에서 받는 화면 이름은 끝의 독립된 토큰 하나만 뗀다. 사용자 입력을 결과나 HTML에 복사하지 않는다.
const intent = / (?:차트|chart|백테스트|backtest|한눈에|overview)$/;
function term(query) {
  if (typeof query !== 'string' || query.length > 64) return '';
  const s = query.normalize('NFC').replace(/[ \u00a0\u3000]+/g, ' ');
  if (/[^A-Za-z0-9가-힣 .:-]/.test(s)) return '';
  return s.trim().toLowerCase().replace(intent, '');
}

function matches(query, partial) {
  const q = term(query);
  if (!q) return [];
  const id = identifiers.get(q);
  if (id) return [id];
  const key = nameKey(q);
  // 모르는 거래소:기호, .KS/.KQ, 클래스 표기는 더 느슨한 이름 검색으로 재해석하지 않는다.
  // 한 글자나 짧은 숫자만으로 후보가 쏟아지지 않게 한다. 정확한 한 글자 티커는 이미 찾았다.
  const prefix = partial && !/[.:-]/.test(q) && (/^\d+$/.test(q) ? q.length >= 3 && q.length < 6 : key.length >= 2);
  const found = [];
  for (const r of rows) {
    let rank;
    if (r.label === key) rank = 0;
    else if (r.keys.includes(key)) rank = 1;
    else if (prefix && r.code.startsWith(q)) rank = 2;
    else if (prefix && r.label.startsWith(key)) rank = 3;
    else if (prefix && r.keys.some((k) => k.startsWith(key))) rank = 4;
    else continue;
    found.push({ rank, equity: r.equity });
  }
  // 같은 순위의 후보는 사전 순서를 유지한다. 부분 일치가 하나여도 단일 종목으로 확정하지 않는다.
  return found.sort((a, b) => a.rank - b.rank).map((hit) => hit.equity);
}

/** 정확한 식별자 또는 이름/별칭, 그 뒤에 접두어 후보. 미등록 코드는 만들지 않는다. */
export function searchEquities(query) { return matches(query, true); }
/** 정확히 한 종목으로 식별될 때만 반환. 종목 종류가 모호하거나 목록에 없으면 null. */
export function resolveEquity(query) {
  const exact = matches(query, false);
  return exact.length === 1 ? exact[0] : null;
}
