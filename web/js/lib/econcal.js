// 경제 지표 발표 일정 읽기: 출처(나스닥)의 영어 이름을 우리말로 바꾸고, 시장이 크게 보는 정도를 매기고, 나온 값을 예상과 견준다.
// 출처는 중요도를 주지 않는다. level 은 이 도구가 정한 것이다(3: 시장 전체가 보는 발표, 2: 자주 언급되는 발표, 1: 그 밖).
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const COUNTRY_KO = { 'United States': '미국', 'South Korea': '한국', China: '중국', Japan: '일본', 'Euro Zone': '유로 지역', Germany: '독일', 'United Kingdom': '영국', France: '프랑스', Italy: '이탈리아', Spain: '스페인', Switzerland: '스위스', Canada: '캐나다', Australia: '호주', 'New Zealand': '뉴질랜드', India: '인도', Brazil: '브라질', Russia: '러시아', Singapore: '싱가포르', 'Hong Kong': '홍콩', 'South Africa': '남아공', Taiwan: '대만', Mexico: '멕시코', Turkey: '튀르키예', Indonesia: '인도네시아', Sweden: '스웨덴', Norway: '노르웨이', Denmark: '덴마크', Poland: '폴란드', Israel: '이스라엘', Portugal: '포르투갈', Greece: '그리스', Ireland: '아일랜드', Netherlands: '네덜란드', Belgium: '벨기에', Austria: '오스트리아', Finland: '핀란드' };
export const countryKo = (c) => COUNTRY_KO[c] || c || '';

// 이름의 앞뒤에 붙는 나라·조사 기관 말은 덜어 내고 견준다(나라는 따로 적으므로).
const strip = (s) => String(s || '').replace(/\s+/g, ' ').trim()
  .replace(/^(German|Germany|French|France|Italian|Spanish|Swiss|Chinese|China|Japan|U\.K\.|UK|U\.S\.|US|United States|United Kingdom|South Korea|Brazilian|Russian|Australia|Canada)\s+(?!-)/i, '')
  .replace(/^(HCOB|HSBC(?= (India|Manufacturing|Services))|S&P Global|RatingDog|Caixin|Markit|Judo Bank|Nikkei|au Jibun Bank)\s+((Eurozone|Germany|France|Italy|Spain|Australia|Brazil|India|Canada)\s+)?/i, '').replace(/^(Eurozone)\s+/i, '');

const CFTC = { Gold: '금', Silver: '은', Copper: '구리', Aluminium: '알루미늄', 'Crude Oil': '원유', 'Natural Gas': '천연가스', Corn: '옥수수', Wheat: '밀', Soybeans: '대두', 'S&P 500': 'S&P 500', 'Nasdaq 100': '나스닥 100', JPY: '엔', EUR: '유로', GBP: '파운드', AUD: '호주 달러', NZD: '뉴질랜드 달러', CAD: '캐나다 달러', CHF: '스위스 프랑', BRL: '헤알', MXN: '페소', RUB: '루블', ZAR: '랜드' };
// [찾을 꼴, 우리말 이름, 정도, 종류]. 위에서부터 처음 맞는 것을 쓴다.
const RULES = [
  // 금리 결정
  [/^Fed Interest Rate Decision$/i, '연준 기준금리 결정', 3, 'rate'], [/^FOMC Statement$/i, '연준 성명', 3, 'rate'], [/^FOMC Press Conference$/i, '연준 의장 기자회견', 3, 'rate'], [/^FOMC Economic Projections$/i, '연준 경제 전망', 3, 'rate'], [/^(FOMC Meeting )?Minutes$|^FOMC.*Minutes/i, '연준 회의록', 3, 'rate'],
  [/^Interest Rate Projection - Current/i, '연준 위원들의 금리 전망(올해 말)', 2, 'rate'], [/^Interest Rate Projection - 1st/i, '연준 위원들의 금리 전망(내년 말)', 2, 'rate'], [/^Interest Rate Projection - 2nd/i, '연준 위원들의 금리 전망(내후년 말)', 2, 'rate'], [/^Interest Rate Projection - 3rd/i, '연준 위원들의 금리 전망(3년 뒤 말)', 2, 'rate'], [/^Interest Rate Projection - Longer/i, '연준 위원들의 금리 전망(장기)', 2, 'rate'], [/^Interest Rate Projection/i, '연준 위원들의 금리 전망', 2, 'rate'], [/^ECB Interest Rate Decision$/i, '유럽중앙은행 기준금리 결정', 3, 'rate'], [/^Deposit Facility Rate$/i, '유럽중앙은행 예금금리', 3, 'rate'], [/^ECB Marginal Lending/i, '유럽중앙은행 한계대출금리', 1, 'rate'], [/^ECB Monetary Policy Statement$/i, '유럽중앙은행 성명', 2, 'rate'], [/^ECB Press Conference$/i, '유럽중앙은행 기자회견', 3, 'rate'],
  [/^BoJ Interest Rate Decision$/i, '일본은행 기준금리 결정', 3, 'rate'], [/^BoJ Monetary Policy Statement$/i, '일본은행 성명', 2, 'rate'], [/^BoJ Press Conference$/i, '일본은행 총재 기자회견', 3, 'rate'], [/^BoE Interest Rate Decision$/i, '영국 중앙은행 기준금리 결정', 3, 'rate'], [/^BoE MPC vote (cut|hike|unchanged)$/i, '영국 중앙은행 위원 표결', 1, 'rate'], [/^BoE MPC Meeting Minutes$/i, '영국 중앙은행 회의록', 2, 'rate'],
  [/Loan Prime Rate 5Y/i, '대출우대금리(5년)', 3, 'rate'], [/Loan Prime Rate/i, '대출우대금리(1년)', 3, 'rate'], [/^BoC Rate Statement$/i, '캐나다 중앙은행 성명', 2, 'rate'], [/^BoC Press Conference$/i, '캐나다 중앙은행 총재 기자회견', 2, 'rate'], [/^RBA Rate Statement$/i, '호주 중앙은행 성명', 2, 'rate'], [/^RBA Chart Pack/i, '호주 중앙은행 경제 그림 자료', 1], [/^RBNZ Monetary Policy Statement$/i, '뉴질랜드 중앙은행 통화정책 보고서', 2, 'rate'], [/^RBNZ Press Conference$/i, '뉴질랜드 중앙은행 총재 기자회견', 2, 'rate'], [/^RBNZ Offshore Holdings$/i, '뉴질랜드 국채의 외국인 보유 비중', 1],
  [/^SNB Monetary Policy Assessment$/i, '스위스 중앙은행 통화정책 발표', 2, 'rate'], [/^SNB Press Conference$/i, '스위스 중앙은행 총재 기자회견', 2, 'rate'], [/^SNB Quarterly Bulletin$/i, '스위스 중앙은행 분기 보고서', 1], [/^CBR Press Conference$/i, '러시아 중앙은행 총재 기자회견', 1, 'rate'], [/^BCB Copom/i, '브라질 중앙은행 회의록', 2, 'rate'], [/^BCB Focus/i, '브라질 중앙은행의 시장 전망 조사', 1], [/^BCB National Monetary Council/i, '브라질 통화위원회 회의', 1], [/^Reverse REPO Rate$/i, '역환매조건부채권 금리', 1, 'rate'], [/^Cash Reserve Ratio$/i, '지급준비율', 1, 'rate'], [/^Prime Rate$/i, '우대 대출금리', 1, 'rate'],
  [/(Interest Rate Decision|Cash Rate|Selic Interest Rate)/i, '기준금리 결정', 3, 'rate'],
  // 물가
  [/^Core CPI( Index)?$/i, '근원 소비자물가(식품·에너지 뺌)', 3], [/^CPI$|^National CPI$/i, '소비자물가', 3], [/^(Common|Median|Trimmed) CPI$/i, '근원 소비자물가(캐나다 중앙은행 기준)', 1], [/^CPI NSA$|^Inflation Ex-Tobacco$/i, '소비자물가(세부)', 1], [/^Mid-Month CPI$/i, '월 중순 소비자물가', 1], [/^IPCA Inflation/i, '소비자물가(IPCA, 계절 조정)', 1], [/^IPC-Fipe/i, '상파울루 소비자물가', 1], [/^IGP-(10|DI|M) /i, '종합 물가지수(IGP)', 1], [/^FPI$/i, '식품 물가', 1], [/^National Core CPI$/i, '소비자물가(신선식품 뺌)', 3], [/^HICP ex/i, '유로 기준 근원 소비자물가', 2], [/^HICP$/i, '유로 기준 소비자물가', 2], [/^Tokyo Core CPI$/i, '도쿄 소비자물가(신선식품 뺌)', 2], [/^CPI Tokyo Ex/i, '도쿄 소비자물가(식품·에너지 뺌)', 2], [/^Tokyo CPI$/i, '도쿄 소비자물가', 2], [/^CPI Index|^CPI, n\.s\.a|^CPI ex Tobacco|^Cleveland CPI/i, '소비자물가(세부)', 1],
  [/^Core PCE/i, '근원 개인소비지출 물가', 3], [/^(PCE Prices?( index)?)$/i, '개인소비지출 물가', 3], [/^Dallas Fed PCE$/i, '댈러스 연은 물가(PCE)', 1], [/^Core PPI/i, '근원 생산자물가', 2], [/^PPI ex/i, '생산자물가(세부)', 1], [/^PPI Input$/i, '생산자물가(사들인 원료값)', 1], [/^PPI/i, '생산자물가', 2], [/^WPI( Inflation)?$/i, '도매물가', 1], [/^WPI /i, '도매물가(세부)', 1], [/^IPPI$/i, '공산품 생산자물가', 1], [/^RMPI$/i, '원자재 물가', 1], [/^ANZ Commodity Price/i, '원자재 가격지수(ANZ)', 1], [/^GlobalDairyTrade|^Milk Auctions$/i, '국제 유제품 경매 가격', 1], [/^(Core )?RPI$/i, '소매물가', 1], [/^Import Price Index$/i, '수입물가', 1], [/^Export Price Index$/i, '수출물가', 1],
  [/^Michigan 1-Year Inflation/i, '미시간대 1년 기대 인플레이션', 2], [/^Michigan 5-Year Inflation/i, '미시간대 5년 기대 인플레이션', 2], [/^NY Fed 1-Year.*Inflation/i, '뉴욕 연은 1년 기대 인플레이션', 2], [/Inflation Expectations/i, '기대 인플레이션 조사', 2], [/^Average Hourly Earnings$/i, '시간당 평균 임금', 3], [/(Average Earnings|Average Weekly Earnings|Avg hourly wages|wage income|Overtime Pay|Wages in|Labor Cost|Unit Labor Costs|Real Earnings)/i, '임금', 1], [/House Price|HPI|House Prices|Housing Price/i, '집값 지수', 1],
  // 고용
  [/^Nonfarm Payrolls$/i, '비농업 취업자 수', 3], [/^Unemployment Rate$/i, '실업률', 3], [/^(Monthly |Quarterly )?Unemployment Rate( [ns]\.(s\.)?a\.)?$/i, '실업률', 2], [/^ANZ Job Advertisements$/i, '구인 광고 수(ANZ)', 1], [/^U6 Unemployment/i, '넓은 의미의 실업률(U6)', 1], [/^Initial Jobless Claims$/i, '신규 실업수당 청구', 2], [/^(Continuing Jobless Claims|Jobless Claims 4-Week)/i, '실업수당(세부)', 1], [/^JOLTS|Job Openings/i, '구인 건수(JOLTS)', 2], [/^ADP Nonfarm/i, '민간 고용(ADP)', 2], [/^ADP/i, '민간 고용 주간(ADP)', 1], [/^Challenger/i, '감원 계획', 1],
  [/(Private Nonfarm|Manufacturing|Government) Payrolls|Participation Rate|Weekly Hours|Employment Trends|Claimant Count|Employment Change|Employment Overall|Jobs\/applications/i, '고용(세부)', 1],
  // 성장·소비·생산
  [/^GDP$/i, '국내총생산', 3], [/^GDP Annualized$/i, '국내총생산(연율)', 3], [/^(Monthly GDP|GDP |NIESR|Atlanta Fed GDPNow)/i, '국내총생산(세부·추정)', 1], [/^Retail Sales( YTD)?$/i, '소매판매', 3], [/^(Core Retail Sales|Retail Control|Retail Sales Ex|Retail Sales Monitor|BRC Retail|Large Scale Retail|Redbook)/i, '소매판매(세부)', 1], [/^Industrial Production( YTD)?$/i, '산업생산', 2], [/^Industrial Production forecast/i, '산업생산 전망', 1], [/^Industrial profit/i, '공업 기업 이익', 2],
  [/^(Manufacturing (Production|Output)|Cumulative Industrial Production)$/i, '산업생산(세부)', 1], [/^Capacity Utilization/i, '설비 가동률', 1], [/^Construction (Output|Orders)$/i, '건설 생산·수주', 1], [/^(Index of Services|Service Sector (Growth|Output)|Tertiary Industry Activity Index)$/i, '서비스업 생산', 1], [/^(Mining|Gold) Production$/i, '광업 생산', 1], [/^IBC-Br/i, '월간 경제활동지수(브라질 중앙은행)', 1], [/^Electronic Card Retail/i, '카드 소매판매', 1], [/^(Business Inventories|Wholesale Inventories|Retail Inventories)/i, '기업 재고', 1], [/^(Wholesale (Trade )?Sales|Manufacturing Sales( Volume)?|Industrial Sales)$/i, '도매·제조업 판매', 1], [/^Business Investment$/i, '기업 투자', 1], [/^(Nonfarm|Labor) Productivity$/i, '노동 생산성', 1], [/^Corporate Profits$/i, '기업 이익', 1], [/^Real (Consumer Spending|Personal Consumption)$/i, '실질 개인 소비', 1],
  [/(Car Registration|Passenger Cars Registration|Vehicle Sales|^(All )?(Car|Truck|Auto) Sales$)/i, '자동차 판매·등록', 1], [/^Auto Production$/i, '자동차 생산', 1], [/^Core Machinery Orders$/i, '핵심 기계 수주', 2], [/^Machine Tool Orders$/i, '공작기계 수주', 1],
  [/^Durable Goods Orders$/i, '내구재 주문', 2], [/^(Core Durable|Durables Ex|Goods Orders Non)/i, '내구재 주문(세부)', 1], [/^Factory [Oo]rders( ex transportation)?$/i, '제조업 수주', 1], [/^Personal Income$/i, '개인 소득', 1], [/^Personal Spending$/i, '개인 소비', 2], [/^Fixed Asset Investment$/i, '고정자산 투자', 2], [/^Household Spending$/i, '가계 지출', 2],
  // 심리·경기
  [/^ISM Manufacturing PMI$/i, 'ISM 제조업 지수', 3], [/^ISM Non-Manufacturing PMI$/i, 'ISM 서비스업 지수', 3], [/^ISM/i, 'ISM 지수(세부)', 1], [/^Manufacturing PMI$/i, '제조업 구매관리자지수', 2], [/^(Services PMI|Non-Manufacturing PMI)$/i, '서비스업 구매관리자지수', 2], [/(Composite|Construction|Manufacturing & Services) PMI/i, '구매관리자지수(세부)', 1], [/^Chicago PMI$/i, '시카고 구매관리자지수', 2],
  [/^CB Consumer Confidence$/i, '소비자신뢰지수(콘퍼런스보드)', 2], [/^Michigan Consumer Sentiment$/i, '미시간대 소비자심리', 2], [/^Michigan/i, '미시간대 조사(세부)', 1], [/(Consumer Confidence|Consumer Climate|Household Confidence)$/i, '소비자 심리', 1], [/Ifo Business Climate/i, 'Ifo 기업 심리', 2], [/ZEW Economic Sentiment/i, 'ZEW 경기 기대', 2], [/^Tankan Large Manufacturers Index$/i, '단칸 대기업 제조업 지수', 3], [/^(Tankan|Reuters Tankan)/i, '단칸(세부)', 1], [/^BSI Large/i, '대기업 제조업 경기 조사(BSI)', 1], [/^Economy Watchers/i, '경기 체감 조사', 1], [/^(Coincident Indicator|Leading Index|Leading Indicators|KOF Leading Indicators|MI Leading Index)$/i, '경기 동행·선행지수', 1], [/^Sentix/i, '센틱스 투자자 심리', 1], [/^ZEW (Current Conditions|Expectations)$/i, 'ZEW 조사(세부)', 1], [/^(Business Expectations|Current Assessment)$/i, 'Ifo 조사(세부)', 1],
  [/(Ivey|Business NZ) PMI/i, '구매관리자지수', 1], [/^Performance of Services Index$/i, '서비스업 경기지수', 1], [/(Business Confidence|Business Survey|Own Activity|CBI )/i, '기업 심리 조사', 1], [/^Westpac Consumer Sentiment$/i, '소비자 심리', 1], [/^NFIB/i, '중소기업 낙관지수(NFIB)', 1], [/^NAHB/i, '주택건설업 체감지수(NAHB)', 1],
  [/^Philly Fed/i, '필라델피아 제조업 지수(세부)', 1], [/^(Richmond|KC Fed|Dallas Fed (Mfg|Services)|Texas Services)/i, '지역 연은 경기 조사', 1], [/^Chicago Fed National Activity$/i, '시카고 연은 경제활동지수', 1], [/Empire State/i, '뉴욕 제조업 지수', 2], [/^Philadelphia Fed Manufacturing/i, '필라델피아 제조업 지수', 2], [/IPSOS PCSI/i, '입소스 소비자 심리', 1],
  // 무역·재정
  [/^Exports( \(USD\))?$/i, '수출', 2], [/^Imports( \(USD\))?$/i, '수입', 1], [/^Non-Oil Exports$/i, '수출(석유 제외)', 1], [/^Balance of Payments/i, '국제수지', 1], [/^(Foreign Securities Purchases|Foreign Bonds Buying|Foreign Investments? in|TIC Net|Overall Net Capital Flow|Foreign Buying|Foreign Exchange Flows|Foreign direct investment)/i, '나라 사이의 투자 자금', 1], [/Forex Intervention$/i, '외환시장 개입', 1], [/^(Goods )?Trade Balance/i, '무역수지', 2], [/Current Account/i, '경상수지', 1], [/(FX Reserves|Foreign Reserves|Reserve Assets|Central Bank reserves)/i, '외환보유액', 1], [/^Federal Budget Balance$/i, '연방 재정수지', 1], [/(Budget (Balance|Surplus)|Public Sector Net Cash|Debt-to-GDP|^Net Debt Forecast)/i, '재정수지·나랏빚', 1], [/^Fed's Balance Sheet$/i, '연준이 가진 자산', 1], [/^Reserve Balances with/i, '은행이 연준에 맡긴 돈', 1], [/(M[1-3] Money|New Loans|Outstanding Loan|Total Social Financing|^Bank Lending$|^(Bank Loan|Deposit) Growth$|^Loans to Non Financial|^Consumer Credit$)/i, '통화·대출', 1],
  [/^(External Migration|Permanent\/Long-Term Migration|Visitor Arrivals)/i, '방문·이주자 수', 1], [/^(ECOFIN|Eurogroup) Meetings$/i, '유럽 재무장관 회의', 1], [/^(SECO )?Economic Forecasts?$/i, '정부 경제 전망', 1], [/^WASDE/i, '세계 농산물 수급 보고서(미국 농무부)', 1],
  // 주택·에너지
  [/^Housing Starts$/i, '주택 착공', 2], [/^Building Permits$/i, '건축 허가', 2], [/(Building|House) Approvals$/i, '건축 승인', 1], [/^Existing Home Sales$/i, '기존 주택 판매', 2], [/^New Home Sales$/i, '신규 주택 판매', 2], [/^Pending Home Sales/i, '잠정 주택 판매', 1], [/(MBA|Mortgage)/i, '주택담보대출', 1], [/^Crude Oil Inventories$/i, '원유 재고', 2], [/(Crude|Gasoline|Distillate|Refinery|Heating Oil|Natural Gas Storage|Rig Count)/i, '에너지 재고·생산', 1], [/(OPEC|IEA|EIA).*(Report|Outlook)/i, '에너지 기관 월간 보고서', 1],
];
// 하나의 발표 이름 → { ko, level, kind }. kind: data(통계) rate(금리 결정) speech(연설) auction(국채 입찰) position(선물 포지션) holiday(휴장) other(모르는 이름은 영어 그대로)
export function econName(event, country = '') {
  const raw = String(event || '').replace(/\s+/g, ' ').trim(), hol = / - (.+)$/.exec(raw);
  if (hol && raw.startsWith(`${country} - `)) { const early = /Early close at (\d{1,2}:\d{2})/i.exec(raw); return { ko: early ? `증시 일찍 마감(현지 ${early[1]})` : '증시 휴장', level: 2, kind: 'holiday' }; }
  let m = /^CFTC (.+) speculative net positions$/i.exec(raw); if (m) return { ko: `${CFTC[m[1]] || m[1]} 선물 투기적 순매수(CFTC)`, level: 1, kind: 'position' };
  m = /^(\d+)-(Year|Month|Week)\b.*(Auction)$/i.exec(strip(raw)); if (m) return { ko: `${m[1]}${{ year: '년', month: '개월', week: '주' }[m[2].toLowerCase()]} 만기 국채 입찰`, level: m[2].toLowerCase() === 'year' && +m[1] >= 10 ? 2 : 1, kind: 'auction' };
  if (/\bSpeaks?$/i.test(raw)) {
    const who = raw.replace(/\s*Speaks?$/i, ''), chief = /(Fed Chair|Fed Chairman|FOMC.*Chair|ECB President|BoJ Governor|BoE Gov\b|BoE Governor)/i.test(who);
    const org = /Fed|FOMC/i.test(who) ? '연준' : /ECB/i.test(who) ? '유럽중앙은행' : /BoJ/i.test(who) ? '일본은행' : /BoE|MPC/i.test(who) ? '영국 중앙은행' : /Buba/i.test(who) ? '독일 중앙은행' : '', name = who.split(' ').pop();
    return { ko: `${org ? `${org} ` : ''}${chief ? (/BoE|BoJ|ECB/i.test(who) ? '총재' : '의장') : '인사'} 연설(${name})`, level: chief ? 3 : 1, kind: 'speech' };
  }
  const s = strip(raw), hit = RULES.find(([re]) => re.test(s) || re.test(raw));
  return hit ? { ko: hit[1], level: hit[2], kind: hit[3] || 'data' } : { ko: raw, level: 1, kind: 'other' };
}

// '3.7%', '215K', '-1.20M', '$45.2B', '1,234' → { v: 수, unit: '%' | '' }. 읽을 수 없으면 null
export function econValue(text) {
  const m = /^\s*([+-]?)\s*[$€£¥]?\s*(-?[\d,]*\.?\d+)\s*([KMBT%]?)\s*$/i.exec(String(text == null ? '' : text)); if (!m) return null;
  const k = m[3].toUpperCase(), v = parseFloat(m[2].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[k] || 1) * (m[1] === '-' ? -1 : 1);
  return isNum(v) ? { v, unit: k === '%' ? '%' : '' } : null;
}
// 나온 값을 예상과 견준다: { dir: 1 예상보다 높음 | 0 같음 | -1 낮음, diff }. 둘 중 하나라도 없거나 단위가 다르면 null. 높고 낮음이 좋고 나쁨을 뜻하지는 않는다.
export function econSurprise(row) {
  const a = econValue(row && row.actual), c = econValue(row && row.consensus); if (!a || !c || a.unit !== c.unit) return null;
  const diff = a.v - c.v; return { dir: Math.abs(diff) <= Math.max(Math.abs(a.v), Math.abs(c.v)) * 1e-9 ? 0 : Math.sign(diff), diff, unit: a.unit };
}

// 화면에 적는 값. 출처의 K·M·B·T 를 만·억·조로 바꾸고 적힌 숫자의 자릿수는 그대로 둔다: '215K' → '21.5만', '1.309M' → '130.9만', '$-45.2B' → '-452억 달러'. 퍼센트와 모르는 꼴은 받은 글 그대로, 값이 없으면 null.
export function econText(text) {
  const m = /^\s*([+-]?)\s*([$€£¥]?)\s*(-?)([\d,]*\.?\d+)\s*([KMBT])\s*$/i.exec(String(text == null ? '' : text)); if (!m) return text == null || String(text).trim() === '' ? null : String(text).trim();
  const raw = m[4].replace(/,/g, ''), v = econValue(text).v, a = Math.abs(v), sig = raw.replace('.', '').replace(/^0+/, '').length;
  const [per, unit] = a >= 1e12 ? [1e12, '조'] : a >= 1e8 ? [1e8, '억'] : a >= 1e4 ? [1e4, '만'] : [1, ''], x = a / per, whole = Math.floor(x).toString().length, [int, dec = ''] = x.toFixed(Math.max(0, Math.min(6, sig - whole))).split('.'), d = dec.replace(/0+$/, '');
  return `${v < 0 ? '-' : ''}${int.replace(/\B(?=(\d{3})+$)/g, ',')}${d ? `.${d}` : ''}${unit}${{ $: ' 달러', '€': ' 유로', '£': ' 파운드', '¥': ' 엔' }[m[2]] || ''}`;
}

// ---- 단위. 출처는 금액에 통화를, 재고에 배럴을 적어 주지 않는다. 확실한 것만 붙이고 모르면 모른다고 알린다.
// 이름은 수준처럼 들리지만 값은 앞 조사보다 늘고 준 양인 것들(2026-12-04 의 비농업 취업자 -6K, 12-09 의 쿠싱 원유 재고 -0.530M 처럼 음수가 온다)
const CHANGE = /Payrolls$|^ADP |Employment Change|^Claimant Count Change$|^Unemployment Change$|Crude Oil (Inventories|Imports|Stock)$|Distillates? (Fuel Production|Stocks)$|^Gasoline (Inventories|Production)$|^Heating Oil Stockpiles$|^Natural Gas Storage$|Refinery (Crude Runs|Utilization)/i;
const PEOPLE = /Payrolls$|^ADP |Employment Change|^Claimant Count Change$|^Unemployment Change$|Jobless Claims|^Challenger/i, BARREL = /Crude Oil (Inventories|Stock)$|Distillates Stocks$|^Gasoline Inventories$|^Heating Oil Stockpiles$/i;
const MONEY = /Trade Balance|Current Account|^Exports|^Imports|Balance of Payments|(FX|Foreign|Central Bank) Reserves|Reserve (Assets|Balances)|Budget (Balance|Surplus)|Net Cash|^Consumer Credit$|Balance Sheet$|Money Supply|^New Loans$|Total Social Financing|^Foreign (Bonds|Securities|Investments?|Buying|Exchange Flows|direct)|^TIC |Net Capital Flow|Forex Intervention$|^Economic Forecast/i;
const BIG = /[KMBT]\s*$/i, USD = /\bUSD\b/, SIGN = /[$€£¥]/;
// 한 줄의 단위: { unit: 값 뒤에 붙일 말(모르면 ''), ask: 화면에 알릴 말(없으면 null) }
function econUnit(country, raw, vals) {
  const s = strip(raw), big = vals.filter((v) => BIG.test(v || '')); if (!big.length) return { unit: '', ask: null };
  if (PEOPLE.test(s)) return { unit: '명', ask: null }; if (BARREL.test(s)) return { unit: '배럴', ask: null }; if (/^Natural Gas Storage$/i.test(s)) return { unit: '세제곱피트', ask: null };
  if (!MONEY.test(s) || big.some((v) => SIGN.test(v))) return { unit: '', ask: null };
  if (/^(Exports|Imports)$/i.test(s) && big.some((v) => Math.abs(econValue(v).v) < 1e8)) return { unit: '', ask: '출처의 단위가 잘못된 것으로 보임' };   // 한 달 수출·수입이 1억도 안 되는 나라는 이 일정에 없다
  return USD.test(raw) || country === 'United States' ? { unit: '달러', ask: null } : { unit: '', ask: '출처가 통화를 적지 않음' };
}
// 단위까지 붙인 값: '331.40B'(미국 수출) → '3,314억 달러', '-6K'(비농업 취업자) → '-6,000명'
export function econShown(row, text) {
  const s = econText(text); if (s === null || !row.unit || !BIG.test(text) || SIGN.test(text)) return s;
  return `${s}${row.unit === '명' && /\d$/.test(s) ? '' : ' '}${row.unit}`;
}
const rowName = (ko, raw) => (CHANGE.test(strip(raw)) ? `${ko} 증감` : USD.test(raw) && /^(수출|수입|무역수지|경상수지)$/.test(ko) ? `${ko}(달러 기준)` : ko);

// ---- 날짜. 시각이 있는 발표는 한국 날짜로 놓는다(한국은 서머타임이 없어 늘 세계시 + 9시간). 시각이 없는 것(휴장 등)은 출처의 날짜 그대로.
const KST = 9 * 3600, isoDay = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);
export const seoulDay = (tsUtc) => isoDay(tsUtc + KST);
export const seoulTime = (tsUtc) => new Date((tsUtc + KST) * 1000).toISOString().slice(11, 16);
// 'YYYY-MM-DD' 에 d 일을 더한 날짜
export const addDays = (day, d) => isoDay(Date.parse(`${day}T00:00:00Z`) / 1000 + d * 86400);

// 같은 발표인지 가르는 이름. 출처가 같은 지표를 'PCE Price index'·'PCE price index', 'Energy & Food'·'Energy and Food' 처럼 조금 다르게 적는 일이 있다
const sameKey = (t, country, event) => `${t}|${country}|${String(event || '').toLowerCase().replace(/&/g, 'and')}`;
// 서버의 답(getEconCalendar)을 한 줄에 하나씩 펼친다. 같은 시각에 같은 이름이 두 번 나오면(전월 대비와 전년 대비) twin: true. 출처가 어느 쪽인지 적지 않으므로 화면에서 알린다.
// day 는 한국 날짜, date 는 출처의 날짜(한 해 내내 세계시 − 5시간)다. unit·ask 는 값의 단위(econShown 이 쓴다)와 단위에 대해 알릴 말. 같은 나라의 휴장이 하루에 여러 번 오면(거래소마다 한 줄) 하나만 남긴다.
export function econRows(cal, { minLevel = 1, countries = null, kinds = null } = {}) {
  const out = [];
  for (const d of (cal && cal.days) || []) {
    const seen = new Map(), shut = new Set(); for (const r of d.rows) { const k = sameKey(r[0], r[1], r[2]); seen.set(k, (seen.get(k) || 0) + 1); }
    for (const [t, country, event, actual, consensus, previous] of d.rows) {
      const n = econName(event, country); if (n.level < minLevel || (countries && !countries.includes(country)) || (kinds && !kinds.includes(n.kind))) continue;
      const off = n.kind === 'holiday', key = `${country}|${n.ko}`; if (off) { if (shut.has(key)) continue; shut.add(key); }
      out.push({ t, date: d.date, day: isNum(t) ? seoulDay(t) : d.date, country, countryKo: countryKo(country), event, ko: n.kind === 'data' ? rowName(n.ko, event) : n.ko, ...(n.kind === 'data' ? econUnit(country, event, [actual, consensus, previous]) : { unit: '', ask: null }), level: n.level, kind: n.kind, actual, consensus, previous, twin: !off && seen.get(sameKey(t, country, event)) > 1 });
    }
  }
  return out;
}
const byTime = (a, b) => (isNum(a.t) ? 0 : 1) - (isNum(b.t) ? 0 : 1) || (isNum(a.t) ? a.t - b.t : 0) || b.level - a.level;
// 한국 날짜로 nowSec 이 든 날의 발표만, 이른 것부터(시각이 없는 것은 맨 뒤). 줄의 모양은 econRows 와 같다.
// 한국의 하루는 출처의 이틀에 걸친다. cal 은 하루 넘게 앞에서부터 받은 것이어야 한다(getEconCalendar(days, back) 의 back 이 1 이상).
export function todaysEvents(cal, { nowSec = Date.now() / 1000, countries = null, minLevel = 1, kinds = null } = {}) {
  const day = seoulDay(nowSec); return econRows(cal, { minLevel, countries, kinds }).filter((r) => r.day === day).sort(byTime);
}
// 한국 날짜별로 묶는다: [{ day, rows }] 이른 날부터. rows 안은 이른 시각부터, 시각이 없는 것은 맨 뒤.
export function econByDay(rows) {
  const m = new Map(); for (const r of rows) { if (!m.has(r.day)) m.set(r.day, []); m.get(r.day).push(r); }
  return [...m.keys()].sort().map((day) => ({ day, rows: m.get(day).sort(byTime) }));
}
// 같은 이름이 두 줄일 때 어느 기준인지, 확인되는 것만 적는다. 돌려주는 것: Map(줄 → '전년 대비' | '전월 대비' | '변화율' | '값 자체'). 모르는 줄은 들어 있지 않다.
// before(줄) 은 다른 출처에서 얻은 그 발표의 직전 값 { yoy: 전년 대비 %, mom: 전월 대비 % }(모르면 null). 출처는 소수 한 자리로 반올림하므로 0.05 까지는 같은 값으로 본다.
// 두 줄 가운데 한 줄의 직전 값만 들어맞을 때에만 가린다(둘 다 맞거나 둘 다 어긋나면 모르는 것이다).
export function twinBasis(rows, before = () => null) {
  const g = new Map(), res = new Map(); for (const r of rows) if (r.twin) { const k = sameKey(r.t, r.country, r.event); if (!g.has(k)) g.set(k, []); g.get(k).push(r); }
  for (const pair of g.values()) {
    if (pair.length !== 2) continue;
    const val = pair.map((r) => econValue(r.previous) || econValue(r.actual) || econValue(r.consensus)); if (val.some((v) => !v)) continue;
    if (val[0].unit !== val[1].unit) { pair.forEach((r, i) => res.set(r, val[i].unit === '%' ? '변화율' : '값 자체')); continue; }
    const b = val[0].unit === '%' ? before(pair[0]) : null; if (!b) continue;
    const only = (x) => { if (!isNum(x)) return -1; const hit = pair.map((r) => { const p = econValue(r.previous); return !!p && Math.abs(p.v - x) < 0.0501; }); return hit[0] === hit[1] ? -1 : hit[0] ? 0 : 1; };
    const y = only(b.yoy), m = only(b.mom); if (y < 0 && m < 0) continue; if (y >= 0 && m >= 0 && y === m) continue;   // 두 근거가 같은 줄을 가리키면 어느 쪽도 믿지 않는다
    const yi = y >= 0 ? y : 1 - m; pair.forEach((r, i) => res.set(r, i === yi ? '전년 대비' : '전월 대비'));
  }
  return res;
}

// 관심 종목의 실적 발표를 일정 줄로. cal 은 getEarningsCalendar 의 답, watch 는 [{ symbol, name }].
// 장 마감 뒤(after) 발표는 한국에서는 다음 날 새벽이다. 출처가 시각까지 주지는 않으므로 t 는 null 이고 when 에 'pre' | 'after' | '' 를 담는다.
export function earningsRows(cal, watch) {
  const key = (s) => String(s || '').trim().toUpperCase().replace(/-/g, '.'), by = new Map((watch || []).map((w) => [key(w.symbol), w])), out = [];
  const at = Object.fromEntries(((cal && cal.columns) || ['symbol', 'name', 'time', 'marketCap', 'epsForecast', 'estimates', 'fiscalQuarter', 'lastYearEps', 'lastYearDate']).map((c, i) => [c, i]));
  for (const d of (cal && cal.days) || []) for (const r of d.rows || []) {
    const w = by.get(key(r[at.symbol])); if (!w) continue; const when = r[at.time] || '';
    out.push({ t: null, date: d.date, day: when === 'after' ? addDays(d.date, 1) : d.date, kind: 'earnings', symbol: w.symbol, name: w.name || r[at.name] || w.symbol, when, eps: isNum(r[at.epsForecast]) ? r[at.epsForecast] : null, lastEps: isNum(r[at.lastYearEps]) ? r[at.lastYearEps] : null });
  }
  return out;
}
