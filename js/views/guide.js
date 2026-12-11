// 안내: 쓰는 법, 용어 풀이, 내 자료(백업·되살리기), 기능별 상태, 자료 출처와 지연, 계산을 확인하는 법.
// 이 보기는 종목이 바뀌어도 다시 그리지 않는다. 종목이 든 주소는 data-go 를 달아 두면 app.js 가 지금 종목으로 고친다.
// 주소 '#/guide/종목/칸'으로 바로 그 칸을 연다(예: #/guide/NVDA/mydata). 칸 이름은 아래 SECTIONS.
import { h, mount, card, note, warn, table, fill, kv, fmt, segmented, button, store, toast, download, debounce } from '../ui/dom.js';
import { getStatus } from '../data/api.js';
import { GLOSSARY, findTerms } from '../lib/glossary.js';
import { MAX_BYTES, readTexts, parseAll, makeBackup, readBackup, planRestore, savedAfter, applyAll, tally } from '../lib/backup.js';
import { STRATEGIES } from '../lib/strategies.js';
import { CANDLE_PATTERNS, CANDLE_VARIANTS, CHART_SHAPES, EVENT_DEFS } from '../lib/patterns.js';
import { FEATURES as ML_FEATURES } from '../lib/mlfactor.js';
import { INDICATORS } from './chartdefs.js';

const SECTIONS = [['start', '처음 쓸 때'], ['terms', '용어 풀이'], ['mydata', '내 자료'], ['features', '기능별 상태'], ['sources', '자료 출처와 지연'], ['check', '값이 다를 때']];

// [자료, 출처, [갱신·지연], [한계]]. 한 문장을 글 하나로 적는다(고칠 때 그 문장만 바꾸면 된다)
const SOURCES = [
  ['시세(분·일·주·월봉)', 'Yahoo Finance 공개 차트 주소(비공식)',
    ['거래소에 따라 실시간에 가깝거나 15~20분 늦음', '한국 종목의 장중 현재가와 일봉은 네이버 금융의 지금 값을 씀. 분봉과 코스피·코스닥 지수는 그대로 20분쯤 늦음', '같은 요청을 일봉 60초, 분봉 20초 동안 다시 묻지 않음', '정규장이 닫혀 있는 종목은 다음 장이 열리기 전까지 10분씩'],
    ['공식 계약 자료가 아님. 주소나 형식이 바뀌면 멈출 수 있음', '분봉은 받을 수 있는 과거 기간이 짧음(1분봉 7일, 5~30분봉 60일, 60분봉 2년)', '가상자산의 분봉·시간봉 거래량은 자주 비거나 일봉 합계와 달라 참고만 할 값임', '장 첫 봉의 거래량이 0으로 오는 날이 많음(일본·대만·유럽은 거의 날마다). 15·30분봉은 그런 날 첫 5분치만 빠져서 옴. 어림하지 않고 화면에 알림']],
  ['마지막 거래일 봉 보정', 'Yahoo 현재가 + 네이버 금융 일봉(한국 종목의 시가·고가·저가·거래량만)', ['장이 끝난 뒤'],
    ['한국·일본·홍콩·대만 종목은 마지막 거래일의 일봉이 빈 채로 올 때가 있어 종가를 현재가로 채움', '한국 종목은 그날의 시가·고가·저가·거래량도 비어 있어 네이버 일봉에서 가져옴', '네이버 일봉의 종가는 쓰지 않음. 견줘 본 1년 244거래일 가운데 53~59일이 Yahoo의 종가와 달랐음(시간외 거래 뒤 값으로 보임)', 'TradingView 화면의 10~100일 단순 평균은 Yahoo 종가로 계산한 값과 같았음', 'Yahoo 분봉에 없는 15:00~15:30은 네이버 1분봉으로 채움']],
  ['재무제표·비율', 'Yahoo Finance 재무 시계열(비공식)', ['분기마다 바뀜', '6시간 동안 다시 묻지 않음'],
    ['연간 4개 안팎, 분기 5개 안팎만 옴', '종목에 따라 항목이 비어 있음. 다른 항목에서 다시 계산해 채운 값에는 별표(*)가 붙음', '재무 통화와 주가 통화가 다르면(예: 미국에 상장된 해외 기업) 최근 환율 하나로 바꾸고, 쓴 환율과 날짜를 화면에 적음']],
  ['미국 공시와 장기 재무', '미국 증권거래위원회 SEC(data.sec.gov, efts.sec.gov)', ['공시 직후 SEC에 올라옴', '이 대시보드는 공시 목록을 길게는 6시간, 장기 재무를 길게는 24시간 지난 저장본으로 보여 줄 수 있음'],
    ['미국에 상장된 종목만', '정기·수시 보고는 1990년대 것까지, 내부자 거래 같은 작은 서류는 최근 200건', '공시 목록과 숫자 자료만 읽음', '내부자 거래(Form 4)·기관 보유(13F) 서류의 원문은 풀어 읽지 않고, 그 내용은 아래 나스닥 집계로 봄(원문이 있는 www.sec.gov는 자동 요청에 연락처를 밝히라고 요구함)']],
  ['미국 기관 보유·내부자 거래·실적 예상·발표 달력', '나스닥 사이트가 쓰는 공개 주소(api.nasdaq.com, 비공식)', ['기관 보유는 분기마다 내는 보고(13F) 기준이라 길게는 석 달 넘게 늦음', '저장해 둔 값을 다시 쓰므로 기관 보유는 길게는 12시간, 내부자 거래·실적·달력은 길게는 6시간 지난 값일 수 있음'],
    ['미국 상장 종목만. ETF는 없음', '기관 목록은 40곳, 내부자 거래 줄은 최근 300건, 달력은 하루 120곳까지', '나스닥이 모아 계산한 값 그대로임']],
  ['미국 옵션 시세', '나스닥 사이트가 쓰는 공개 주소(비공식)', ['지연 시세(호가는 15분쯤 전 값)', '3분 동안 다시 묻지 않음'],
    ['미국 상장 주식·ETF만', '내재 변동성과 그리스 값은 출처가 주지 않아 블랙-숄즈 식으로 직접 계산한 근삿값', '만기 전에 미리 행사하는 것과 날짜가 정해진 배당은 반영하지 못함', '나스닥이 배당 수익률을 주지 않으면(ETF 등) 최근 배당 기록으로 직접 계산함']],
  ['미국 상장 종목 목록(시장에서 찾기)', '나스닥 사이트가 쓰는 공개 주소(비공식)', ['15분에 한 번만 새로 받음'], ['하루 늦을 때가 있어 어느 날의 값인지 화면에 적음', '거래대금은 값 × 거래량으로 어림한 값']],
  ['한국 종목 요약·수급·실적 추정', '네이버 금융 모바일 화면이 쓰는 주소(비공식)', ['10분 동안 다시 묻지 않음', '저장본까지 치면 길게는 30분 지난 값일 수 있음'],
    ['시가총액·PER·PBR·배당·외국인 소진율, 증권사 목표가·투자의견 평균, 투자자별 순매수(최근 60거래일까지), 연간·분기 요약 재무와 추정치', '값은 네이버 금융이 계산한 그대로', '실적 발표 일정은 없음']],
  ['한국 업종과 시장별 종목 목록', '네이버 금융(비공식)', ['10분에 한 번만 새로 받음'], ['업종 79개의 하루 등락, 시장별 상위 1,000개 종목']],
  ['한국 종목 이름 찾기', '네이버 금융 검색', ['찾을 때마다'], ['한글 이름으로 찾을 때 씀']],
  ['뉴스', 'Google 뉴스 검색', ['10분 동안 다시 묻지 않음'], ['제목·매체·시각만 받음. 본문은 읽지 않음', '긍정·부정 표식은 제목 속 낱말을 센 것']],
  ['호가', '가상자산: 바이낸스·업비트 공개 주소 / 한국 주식: 네이버 금융 호가 주소(비공식)', ['가상자산은 2~3초마다', '한국 주식은 장중 3초, 장 밖 10초마다', '바이낸스·업비트 비교는 보이는 동안 5초마다'],
    ['계정·인증키 없이 볼 수 있는 호가만. 주문은 보내지 않음', '한국 주식은 매수·매도 5단계뿐이고 약 20분 늦게 옴. 장 시작 뒤 09:10 무렵까지는 비어 있음', '미국 등 다른 나라 주식은 인증키 없이 쓸 수 있는 출처를 찾지 못함', '거래소 비교의 환율은 주말과 휴일에 멈춤']],
  ['거시(시장 가격)', '위 시세 출처의 지수·금리·환율·선물 가격', ['시세와 같음'], ['시장에서 거래되는 값만', '선물 만기 곡선에는 만기마다 따로 받은 값을 씀']],
  ['미국 국채 만기별 수익률', '미국 재무부(home.treasury.gov, 공식)', ['영업일마다 한 번'], ['10년 − 2년 금리 차이에 씀. 2021년부터']],
  ['경제 지표 일정', '나스닥 사이트가 쓰는 공개 주소(비공식)', ['어제부터 모레까지는 10분, 나머지는 6시간 동안 저장본을 씀'], ['발표의 크기는 출처가 아니라 이 대시보드가 이름을 보고 나눈 것', '전월 대비인지 전년 대비인지, 어느 통화인지 적혀 오지 않는 값이 있음']],
  ['경제 발표 통계', '미국 노동통계국(api.bls.gov) · 국제결제은행(stats.bis.org) · 경제협력개발기구 OECD(sdmx.oecd.org) · 세계은행(api.worldbank.org). 모두 공식',
    ['월별·분기·연간 통계. 발표된 뒤 반영', '6시간 동안 다시 묻지 않고, 저장본까지 치면 길게는 12시간 지난 값일 수 있음', '새로 받지 못하면 더 오래된 저장본을 \'예전 값\'으로 표시'],
    ['미국 물가·고용 8가지, 12개 나라·지역의 정책금리·물가, 14개 나라·지역의 성장률·실업률·산업생산·경기선행지수·소매판매·수출과 수입·장기 금리·심리지수', '노동통계국은 인증키 없이 하루 25번까지만 답함',
      '미국 소비자물가는 2025년 10월 지수가 비어 있어, 2025년 10월과 2026년 10월의 전년 대비는 계산하지 못함(다른 달은 나옴)',
      '중국·인도·브라질·스위스는 월별 실업률이 없어 연간 추정치만 있고, 유로 지역·스위스는 경기선행지수가, 중국·호주는 산업생산이 없음', '세계은행 연간 값은 한 해 넘게 지난 숫자이며 호주·인도는 회계연도 기준', '추정·잠정 표시가 붙은 값은 뒤에 바뀜',
      '실업률은 나라마다 조사 방식이 달라 수준을 그대로 견주기 어려움(한국은 계절 조정 값)', '미국 연준 자료(FRED)와 유럽중앙은행 자료는 이 컴퓨터에서 연결되지 않아 쓰지 못함', '한국은행·통계청 자료는 인증키가 필요해 쓰지 않음']],
  ['시가총액(히트맵 칸 크기)', '미국 상장 종목: 나스닥 종목 요약 / 한국 종목: 네이버 금융(모두 비공식)', ['미국 종목은 길게는 6시간, 한국 종목은 길게는 30분 지난 값일 수 있음'],
    ['다른 시장의 종목·지수·환율·가상자산은 값이 없어 같은 크기로 그림', 'ETF는 순자산', '통화가 다른 종목은 한 그림에 섞지 않음']],
];

// 개수는 코드에서 세어 적는다(손으로 적으면 늘 때마다 틀린 숫자가 남는다)
const N = { indicators: INDICATORS.length, candles: Object.keys(CANDLE_PATTERNS).length, variants: Object.keys(CANDLE_VARIANTS).length, events: Object.keys(EVENT_DEFS).length, shapes: Object.keys(CHART_SHAPES).length, strategies: STRATEGIES.length, ml: ML_FEATURES.length };
// 보기마다 [보기, [[기능, 상태, 비고 문장…], …]]. 상태: ok(됨) / part(일부만 됨) / no(안 됨). 비고는 한 문장을 글 하나로 적는다
const FEATURES = [
  ['chart', [
    ['캔들 차트, 이동평균, 밴드, 거래량, 현재가 표시', 'ok', '봉 종류 5가지, 로그 축, 매물대, 수정주가.', '그리기 도구: 가로선·추세선·피보나치·재기.', '일지에 적은 계획과 보유 중인 거래를 진입·손절·목표 선으로 보여 줍니다.'],
    ['견주기와 되감기', 'ok', '다른 종목을 3개까지 같은 출발점에서 견줍니다.', '지난 봉을 골라 그 뒤를 가리고 한 봉씩 넘겨 봅니다.'],
    ['기술 지표', 'ok', `차트에 올릴 수 있는 지표 ${N.indicators}가지.`, '고른 기간보다 앞선 봉을 더 받아 계산하므로 기간 첫머리에도 값이 나옵니다.', '알려진 지표 묶음(200가지 이상)을 모두 옮긴 것은 아닙니다.'],
    ['캔들 모양·차트 모양·신호 표시', 'ok', `캔들 모양 ${N.candles}가지(세부 이름 ${N.variants}가지 포함), 차트 모양 ${N.shapes}가지(이중 천장·바닥, 머리어깨형, 수렴 삼각형, 깃발형, 박스권 돌파), 신호 ${N.events}가지.`, '52주 신고가·신저가는 달력 52주로 잽니다.'],
    ['여러 시장(미국·한국·일본·홍콩·중국·대만·가상자산)', 'ok', '시세와 기술 분석은 모두 됩니다.', '재무는 종목에 따라 비어 있습니다.'],
  ]],
  ['verdict', [
    ['강세·약세 근거 정리(기술·재무·뉴스·거시)', 'part', '정해진 규칙으로 근거를 세어 나눕니다. 근거마다 출처와 기준 날짜가 나옵니다.', '여러 AI가 글로 토론하는 기능은 없습니다.'],
    ['투자 방식별 관점', 'part', '공개된 기준을 숫자 조건으로 옮긴 점검표 5가지입니다.', '인물의 말투나 의견을 흉내 내지 않습니다.'],
  ]],
  ['scanner', [
    ['관심 종목 브리핑과 하루 보고서', 'ok', '시장, 경제 발표, 많이 움직인 종목, 달라진 꼬리표, 뉴스 제목, 내 보유와 계획, 실적 발표 일정을 한 장에 모읍니다.', '그날 처음 열 때 저절로 만듭니다. 복사·내려받기·인쇄를 할 수 있습니다.'],
    ['시장에서 찾기', 'ok', '관심 목록에 없는 미국 상장 종목과 한국 시장별 상위 1,000개를 업종·시가총액·거래대금·등락·값으로 거릅니다.', '위 60개에는 이동평균·RSI·52주 위치를 붙여 한 번 더 거를 수 있습니다.', '순서는 고른 값으로 줄을 세운 것이며 추천이 아닙니다.'],
    ['조건 알림(가격·지표 조건이 참이 되는 때)', 'ok', '대시보드 탭을 열어 둔 동안 어느 보기에서든 1~5분마다 살핍니다. 탭을 닫으면 멈춥니다.', '화면 알림으로 알리고, 켜 두면 브라우저 알림으로도 알립니다.', '아직 보지 않은 알림의 수는 메뉴와 탭 제목에 나옵니다.'],
    ['브리핑을 메신저·메일로 자동 발송', 'no', '계정 연결과 인증키가 필요해 넣지 않았습니다.', '글을 복사하거나 내려받아 직접 보냅니다.'],
  ]],
  ['heatmap', [
    ['히트맵', 'ok', '관심 종목·미국 업종·한국 업종·세계 지수.', '칸 크기는 같은 크기·등락 크기 순·시가총액 가운데 고릅니다(시가총액은 미국 상장 종목과 한국 종목만).'],
  ]],
  ['backtest', [
    ['백테스트(자산 곡선 대 사서 보유), 수수료·슬리피지', 'ok', `전략 ${N.strategies}가지, 손절·익절.`, '신호가 난 다음 봉의 시가에 체결합니다.'],
    ['문장으로 전략 만들기', 'part', '낱말 규칙으로 알아듣는 변환기입니다. AI가 아닙니다.', '가격·이동평균·RSI·MACD·볼린저·스토캐스틱·거래량·신고가·봉 모양·등락률을 "그리고·또는"으로 잇고, 손절·익절·보유 기간도 읽습니다.', '재무·수급·뉴스 같은 말이나 틀에서 벗어난 문장은 알아듣지 못합니다. 못 알아들은 말은 식에 넣지 않고 따로 알려 줍니다.', '조건식을 직접 쓸 수도 있습니다.', '\'사고 5% 오르면 판다\'는 산 값에서 잰 익절로 읽습니다. 하루의 움직임은 \'하루에 5% 오르면\'이라고 적습니다.'],
    ['전략 탐색과 과최적화 점검', 'ok', '격자 탐색, 보지 않은 구간 검증, 워크포워드, 전략 순위표.'],
    ['여러 종목으로 시험', 'ok', '전략 14가지를 관심 종목 24개까지 10년 일봉으로 돌려, 여러 종목에서 나았는지 한 종목에서만 나았는지 봅니다.', '칸을 누르면 그 종목과 전략을 위쪽 시험으로 불러옵니다.'],
    ['시간대 전략', 'ok', '분봉에서 장 시작 뒤 정해진 시간에 사고파는 전략입니다(일봉에서는 요일).'],
    ['전략을 모의로 굴리기(신호가 나면 스스로 모의 주문)', 'ok', '고른 전략을 그 시점부터 새 봉이 올 때마다 다시 계산해 모의 주문을 적습니다. 실제 주문은 내지 않습니다.', '대시보드 탭을 열어 둔 동안 어느 보기에서든 1분마다(일봉만 있으면 5분마다) 살핍니다.', '탭을 닫아 둔 사이의 봉은 다음에 열 때 한꺼번에 반영합니다.', '아직 보지 않은 체결의 수는 메뉴와 탭 제목에 나옵니다.'],
  ]],
  ['signals', [
    ['진입 조건의 통계 검정', 'ok', '신호 뒤 평균 수익률과 오른 비율을 아무 날과 견줍니다.', '지표 값 구간별로 그 뒤 수익률을 봅니다.'],
    ['관심 종목을 모아 신호 검정', 'ok', '신호 뒤에 목표와 손절 가운데 어디에 먼저 닿았는지 관심 종목 24개까지 모아 세고, 같은 종목의 아무 날과 견줍니다.'],
    ['기계학습 팩터 모델', 'part', `지표 ${N.ml}가지로 앞날 수익률을 맞혀 보는 작은 모델 둘(직선 모델, 나무 모델)입니다.`, '보지 않은 구간에서의 순위 상관, 다섯 묶음 수익률, 전략 곡선을 함께 보여 줍니다.', '미리 학습된 큰 모델은 아닙니다.'],
  ]],
  ['performance', [
    ['성과 지표(샤프·소르티노·최대 낙폭·승률 등)', 'ok', '비교 지수 대비 베타·알파도 나옵니다.'],
    ['몬테카를로 10,000회, 월별 수익률 색 격자', 'ok', '과거 수익률을 다시 뽑는 방식입니다.'],
    ['시계열 전망', 'part', '통계로 만든 범위와 그 범위가 지난날 맞은 기록입니다.', '학습된 예측 모델은 없습니다.'],
  ]],
  ['valuation', [
    ['DCF, 민감도 표, 현금흐름 예측, 비슷한 회사 비교', 'ok', '가정을 직접 바꿀 수 있습니다.', '재무 자료가 없는 종목은 안 됩니다.'],
    ['미국 공시(10-K·10-Q·8-K)', 'ok', '목록과 원문 링크, 8-K 항목 이름을 보여 줍니다.', '\'더 오래된 공시 불러오기\'를 누르면 1990년대 것까지 받습니다.'],
    ['실적 분석', 'ok', '연간·분기 실적 추이와 이익률, 재무 건전성 점수.', '미국 상장 종목은 예상치 대비, 앞으로의 예상치, 다음 발표일도 나옵니다. 2주 발표 달력은 브리핑·스캐너에 있습니다.', '한국 종목은 요약 재무와 증권사 추정치가 나오고, 발표 일정은 없습니다.'],
    ['내부자 거래', 'part', '미국 상장 종목만 됩니다.', '3·12개월 매수·매도 건수와 주식 수, 최근 300건의 거래(나스닥이 SEC 공시를 모은 값).'],
    ['기관 보유', 'part', '미국 상장 종목은 기관 보유 비율, 늘린 곳·줄인 곳, 많이 가진 기관 40곳이 나옵니다.', '한국 종목은 기관 목록 대신 외국인·기관·개인의 날짜별 순매수(60거래일)가 나옵니다.'],
  ]],
  ['targets', [
    ['예상 가격 모아 보기', 'ok', '전망 범위, 1년 모의 범위, DCF, 비슷한 회사의 배수, 증권사 목표가를 현재가와 한 축에 놓습니다.', '방식끼리 평균을 내지 않습니다. 내지 못한 값은 까닭을 적습니다.'],
  ]],
  ['portfolio', [
    ['효율적 투자선, 최대 샤프, HRP 배분', 'ok', '위험 균형·최소 분산 등 6가지 방법과 내 비중을 견줍니다.', '배당을 넣고, 통화가 섞이면 그날 환율로 원이나 달러로 바꿔 계산합니다.', '앞의 1년만 보고 정한 비중을 다음 달에 쓰는 시험과, 금액을 주식 수로 바꾸는 계산이 있습니다.'],
  ]],
  ['options', [
    ['옵션 자료', 'part', '미국 상장 주식·ETF만 됩니다(지연 시세).', '체인 표, 변동성 미소, 행사가별 미결제약정, 풋/콜 비율, 맥스 페인, 변동 폭(콜+풋 값과 1표준편차), 만기 손익 계산기(주식 포함).', '내재 변동성과 그리스 값은 직접 계산한 근삿값입니다.'],
  ]],
  ['orderbook', [
    ['호가창, 응답 시간, 모의 체결(슬리피지)', 'part', '가상자산(바이낸스·업비트)과 한국 주식(네이버, 매수·매도 5단계)만 됩니다.', '미국 등 다른 나라 주식의 호가는 없습니다.', '같은 코인의 바이낸스·업비트 값 차이를 환율 기준과 테더 기준으로 나눠 보여 줍니다.'],
    ['실제 주문, 증권사·거래소 계정 연결', 'no', '일부러 넣지 않았습니다. 이 도구는 분석용입니다.'],
  ]],
  ['journal', [
    ['매매 계획(진입·손절·목표), 수량 계산, 일지, 점검표', 'ok', '보유 중인 항목은 지금 손익과 손절·목표까지의 거리가 나오고, 손절·목표 알림을 바로 걸 수 있습니다.', '이 브라우저에만 저장됩니다.', '아래 \'내 자료\'에서 파일로 내려받아 둘 수 있습니다.'],
  ]],
  ['macro', [
    ['시장 지표(지수·금리·환율·원자재·변동성)', 'ok', '시장에서 거래되는 가격만 씁니다.', '선물 만기 곡선은 원유·천연가스·금·구리·옥수수·S&P 500입니다.'],
    ['경제 지표 일정(예상치와 결과)', 'ok', '지난 하루 이틀과 앞으로 두 주의 발표를 한국 시각으로 봅니다. 나라와 발표의 크기를 고를 수 있습니다.'],
    ['경제 발표 통계(물가·고용 등)', 'part', '미국 물가·고용 8가지, 12개 나라·지역의 정책금리·물가·실질금리, 14개 나라·지역의 성장·고용·소비·무역·금리·심리 통계.', '구매관리자지수의 지난 값 묶음은 없습니다. 일정에 나오는 발표 값만 있습니다.'],
  ]],
  ['export', [
    ['봉 자료를 AI가 읽기 좋은 숫자 형식으로', 'ok', '요약 글·JSON·CSV. 시간대, 마지막 봉이 끝났는지, 변동성을 잰 기간도 함께 적습니다.', '어디로도 보내지 않고 글만 만듭니다.'],
  ]],
];
const STATE = { ok: ['good', '●', '됨'], part: ['warning', '◐', '일부만 됨'], no: ['critical', '○', '안 됨'] };
const VIEW_NAME = { chart: '차트', verdict: '종합 판단', scanner: '브리핑·스캐너', heatmap: '히트맵', backtest: '백테스트', signals: '신호 검증', performance: '성과·위험', valuation: '가치평가', targets: '예상 가격', portfolio: '포트폴리오', options: '옵션', orderbook: '호가·모의매매', journal: '일지·점검표', macro: '거시 지표', export: 'AI 내보내기' };

const TRIAL = '지금 보시는 것은 웹 체험판입니다. 아래 안내는 내려받아 쓰는 판을 기준으로 적은 것이라, 실제 주식 시세·뉴스·공시·경제 일정처럼 체험판에 없는 기능도 나옵니다. 체험판의 가상자산 시세는 바이낸스와 빗썸, 환율은 유럽중앙은행 기준환율, 금리와 경제 통계는 함께 저장한 공식 통계입니다. 항목마다 자료 기준일을 확인하세요.';
const lines = (list) => h('div', { class: 'lines' }, list.map((x) => h('div', null, x)));
const items = (...list) => h('ul', { class: 'says' }, list.map((x) => h('li', null, x)));

// ---------------------------------------------------------------- 용어 풀이
function termsCard() {
  const list = h('div', { class: 'col' }), count = h('span', { class: 'muted', role: 'status' });
  const dl = (rows) => h('dl', { class: 'terms' }, rows.map((g) => [h('dt', null, g.name, g.also.length ? h('span', { class: 'muted' }, ` ${g.also.join(', ')}`) : null), h('dd', null, g.text)]));
  const draw = (q) => {
    const got = findTerms(q), groups = [...new Set(GLOSSARY.map((g) => g.group))];
    mount(count, q.trim() ? `${got.length}개를 찾았습니다` : `${GLOSSARY.length}개`);
    mount(list, q.trim() ? (got.length ? dl(got) : note('찾지 못했습니다. 다른 낱말로 찾아 보세요.')) : groups.map((name) => { const rows = GLOSSARY.filter((g) => g.group === name); return h('details', null, h('summary', null, `${name} (${rows.length})`), dl(rows)); }));
  };
  const later = debounce(draw, 150), box = h('input', { class: 'inp', type: 'search', placeholder: '낱말로 찾기: 샤프, 베타, 슬리피지 …', 'aria-label': '용어 찾기', autocomplete: 'off', oninput: (e) => later(e.target.value) });
  draw('');
  return [h('div', { class: 'row' }, box, count), list, note('다른 보기에서 점선 밑줄이 있는 이름표에 마우스를 올리거나 손가락으로 누르면 같은 풀이가 나옵니다. 누르면 정렬되는 머리글은 손가락으로 누를 때 정렬과 함께 풀이가 나옵니다.')];
}

// ---------------------------------------------------------------- 내 자료
function myDataCard() {
  const have = h('div', { class: 'pill-list' }), last = h('span', { class: 'muted' }), panel = h('div', { class: 'col' });
  const texts = () => readTexts(localStorage, store.keys()), now = () => parseAll(texts()), amount = (rows) => rows.map((r) => `${r.kind.label} ${fmt.int(r.n)}${r.kind.unit}`);
  const when = (ms) => fmt.at(ms / 1000);
  const draw = () => {
    const rows = tally(now().data), at = (store.get('backup', null) || {}).savedAt;
    mount(have, rows.length ? amount(rows).map((t) => h('span', { class: 'tag' }, t)) : h('span', { class: 'muted' }, '아직 남긴 자료가 없습니다'));
    mount(last, at > 0 ? `마지막으로 내려받은 때: ${when(at)}` : '아직 내려받은 적이 없습니다');
  };
  const save = () => {
    const ms = Date.now(), text = makeBackup(texts(), ms); download(`주식대시보드_내자료_${fmt.at(ms / 1000, '', false)}.json`, text, 'application/json');
    if (new Blob([text]).size > MAX_BYTES) { toast('자료가 4MB를 넘어, 내려받은 파일을 이 화면에서 다시 불러올 수 없습니다. 쓰지 않는 모의 운용이나 그린 선을 지운 뒤 다시 내려받아 주세요.', { sticky: true }); return; }
    store.set('backup', { ...(store.get('backup', null) || {}), savedAt: ms }); window.dispatchEvent(new Event('sd:backup')); draw(); toast('파일로 만들었습니다. 내려받기 폴더에 있는지 확인해 주세요.');
  };
  // 쓰고 바로 새로 고친다: 열려 있는 화면들이 들고 있던 옛 목록이 다시 저장되지 않게
  const write = (changes, done, after = () => {}) => {
    const r = applyAll(localStorage, changes);
    if (!r.ok) { draw(); mount(panel, h('div', { class: 'error', role: 'alert' }, h('b', null, '저장하지 못했습니다. '), r.lost.length ? `다음 항목은 되돌리지도 못했습니다: ${r.lost.join(', ')}. 파일을 지우지 말고 저장 공간을 비운 뒤 다시 불러와 주세요.` : '저장 공간이 모자랄 수 있습니다. 자료는 처음 상태로 되돌려 놓았습니다.')); return; }
    after(); try { sessionStorage.setItem('sd:done', done); } catch (e) { /* 알림 글만 못 남긴다 */ }
    location.reload();
  };
  const back = button('그만두기', () => { mount(panel); }, 'ghost');

  // 고른 뒤의 초점: 처음에는 새로 나온 제목으로, 방법을 바꿨을 때는 누른 단추로
  const show = (title, rest, onSeg = false) => { const t = h('h4', { tabindex: -1 }, title); mount(panel, t, rest); const b = onSeg && panel.querySelector('.seg button.on'); (b || t).focus(); };
  const preview = (file, mode = 'merge', again = false) => {
    const plan = planRestore(now().data, file, mode), say = (r) => (!r.changed && !r.kept && !r.over ? '그대로' : mode === 'replace' ? (r.file ? (r.now ? '파일 것으로 바뀜' : '새로 들어감') : '파일에 없어 지워짐')
      : [r.added && `새로 ${fmt.int(r.added)}`, r.swapped && `파일 것이 더 새로워 바꿈 ${fmt.int(r.swapped)}`, r.kept && `서로 달라 지금 것을 둠 ${fmt.int(r.kept)}`, r.over && `한도를 넘어 넣지 못함 ${fmt.int(r.over)}`].filter(Boolean).join(' · ') || '그대로');
    const bad = file.bad.length ? warn(`모양이 맞지 않아 쓰지 않는 것: ${file.bad.map((b) => `${b.label} ${fmt.int(b.n)}개`).join(', ')}. 나머지는 불러올 수 있습니다.`) : null;
    const more = [file.other.length ? '이 판이 모르는 항목도 빼지 않고 그대로 넣습니다.' : null, file.skipped.includes('notify') ? '브라우저 알림은 브라우저마다 허락이 따로 필요해 옮기지 않습니다.' : null, file.unreadable ? `파일을 만들 때 이미 읽을 수 없던 자료가 ${file.unreadable}개 있습니다. 이것은 불러오지 않습니다.` : null].filter(Boolean);
    const run = () => { const mine = now().data, p = planRestore(mine, file, mode), at = savedAfter(mine, file, p.changes), meta = store.get('backup', null) || {};
      write(p.changes, mode === 'replace' ? '파일의 자료로 바꿨습니다' : '파일의 자료를 합쳤습니다', () => { if (at) store.set('backup', { ...meta, savedAt: Math.max(at, meta.savedAt || 0) }); }); };
    show(`고른 파일${file.savedAt ? `: ${when(file.savedAt)}에 내려받은 것` : ''}`, [
      h('div', { class: 'row' }, segmented([['merge', '합치기'], ['replace', '바꾸기']], mode, (m) => preview(file, m, true), '불러오는 방법'),
        h('span', { class: 'muted' }, mode === 'merge' ? '지금 자료에 파일의 것을 더합니다. 겹치는 설정·장부·그린 선은 지금 것을 둡니다.' : '지금 자료를 지우고 파일의 것으로 채웁니다.')),
      table({ rows: plan.rows, empty: '파일에 쓸 수 있는 자료가 없습니다', columns: [{ key: 'label', label: '종류' }, { key: 'now', label: '지금', align: 'r', render: (r) => `${fmt.int(r.now)}${r.unit}` }, { key: 'file', label: '파일', align: 'r', render: (r) => `${fmt.int(r.file)}${r.unit}` },
        { key: 'after', label: '불러온 뒤', align: 'r', render: (r) => h('b', null, `${fmt.int(r.after)}${r.unit}`) }, { key: 'say', label: '바뀌는 것', render: (r) => h('span', { class: 'muted' }, say(r)) }] }),
      bad, more.length ? note(more.join(' ')) : null,
      !plan.changes.size ? h('div', { class: 'row' }, h('span', null, plan.rows.some((r) => r.kept || r.over) ? `합쳐도 바뀌는 것이 없습니다. 서로 다른 것은 지금 것을 둡니다. 파일 것으로 되돌리려면 '바꾸기'를 고르세요.` : '이미 같은 자료라 바뀌는 것이 없습니다.'), back)
        : [note('다른 탭에도 대시보드가 열려 있으면 먼저 닫아 주세요. 불러오면 화면이 새로 열립니다.'), mode === 'replace' ? warn('바꾸고 나면 지금 자료는 되돌릴 수 없습니다. 먼저 내려받아 두세요.') : null,
          h('div', { class: 'row' }, mode === 'replace' ? button('지금 자료 먼저 내려받기', save) : null, button(mode === 'replace' ? '지금 자료를 지우고 바꾸기' : '합치기 실행', run, 'primary'), back)]], again);
  };
  const pick = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const f = pick.files && pick.files[0]; pick.value = ''; if (!f) return;
    const refuse = (why) => mount(panel, h('div', { class: 'error', role: 'alert' }, h('b', null, '불러올 수 없습니다. '), why));
    if (f.size > MAX_BYTES) { refuse('파일이 4MB보다 큽니다. 이 대시보드에서 내려받은 백업 파일인지 확인해 주세요.'); return; }
    let text; try { text = await f.text(); } catch (e) { refuse('파일을 읽지 못했습니다.'); return; }
    const file = readBackup(text); if (file.error) refuse(`${file.error}.`); else preview(file);
  } });
  const wipe = () => {
    const rows = tally(now().data); if (!store.keys().length) { mount(panel, note('지울 자료가 없습니다.')); return; }
    show('정말 모두 지울까요?', [h('p', null, `지워지는 것: ${amount(rows).join(', ') || '화면 설정'}.`), warn('지운 자료는 되돌릴 수 없습니다. 관심 종목과 설정은 처음 상태로 돌아갑니다. 다른 탭에도 대시보드가 열려 있으면 먼저 닫아 주세요.'),
      h('div', { class: 'row' }, button('먼저 내려받기', save), button('모두 지우기', () => write(new Map(store.keys().map((k) => [k, null])), '자료를 모두 지웠습니다'), 'danger'), back)]);
  };
  draw();
  return [h('p', null, '관심 종목, 매매 일지, 조건 알림, 모의 운용 같은 자료는 어디로도 보내지 않고 이 브라우저에만 둡니다. 브라우저 자료를 지우면 함께 사라지니 가끔 파일로 내려받아 두세요.'),
    have, h('div', { class: 'row' }, button('모두 내려받기', save, 'primary'), button('불러오기', () => pick.click()), button('자료 모두 지우기', wipe, 'ghost'), last, pick), panel,
    note(`자료는 지금 주소(${location.host || '이 컴퓨터'})와 이 브라우저에 묶여 있습니다. 다른 브라우저로 열거나 주소의 숫자가 바뀌면 비어 보입니다. 그럴 때는 내려받아 둔 파일을 불러오세요.`),
    note('파일에는 매매 기록과 적어 둔 자금이 그대로 들어 있습니다. 다른 사람에게 보내지 마세요. 저장하지 않은 일지 항목은 파일에 들어가지 않습니다.')];
}

export default {
  id: 'guide', title: '안내', uses: [],
  async render(root, ctx) {
    const statusBox = h('div'), flat = FEATURES.flatMap(([view, rows]) => rows.map(([name, state, ...memo]) => ({ name, state, view, memo }))), tbl = h('div', { class: 'guide-tbl' });
    const count = (k) => flat.filter((f) => f.state === k).length, at = {};
    // 이름표(h3)를 자리로 삼는다. 옮겨 가면 초점도 그리로 보내 화면 읽기 프로그램이 이어 읽게 한다
    const head = (id, sub = null) => h('div', { class: 'row', style: { width: '100%' } }, (at[id] = h('h3', { class: 'jump', tabindex: -1 }, SECTIONS.find((s) => s[0] === id)[1])), sub ? h('span', { class: 'sub' }, sub) : null);
    const jump = (id) => { const el = at[id]; if (!el || el.isConnected === false) return; if (el.scrollIntoView) el.scrollIntoView({ block: 'start' }); el.focus({ preventScroll: true }); };
    const fromHash = () => { const id = location.hash.split('/')[3]; if (id && at[id]) setTimeout(() => jump(id), 0); };   // 앱이 보기 제목으로 초점을 보낸 뒤에
    const stateTag = (k) => h('span', { class: `status ${STATE[k][0]}` }, h('i', { 'aria-hidden': 'true' }, STATE[k][1]), STATE[k][2]);
    const drawFeatures = (only) => mount(tbl, table({ rows: flat.filter((f) => only === 'all' || f.state === only), maxHeight: 620, columns: [
      { key: 'name', label: '기능', render: (r) => r.name }, { key: 'state', label: '상태', value: (r) => ['no', 'part', 'ok'].indexOf(r.state), render: (r) => stateTag(r.state) },
      { key: 'view', label: '보기', render: (r) => h('a', { href: `#/${r.view}/${encodeURIComponent(ctx.state.symbol)}`, dataset: { go: r.view } }, VIEW_NAME[r.view]) }, { key: 'memo', label: '비고', render: (r) => lines(r.memo) }] }));
    drawFeatures('all');

    root.append(h('div', { class: 'view-h' }, h('h2', null, '안내'), h('span', { class: 'sub' }, '쓰는 법, 용어 풀이, 내 자료, 자료의 출처와 한계')), note(TRIAL),
      h('div', { class: 'toolbar', role: 'group', 'aria-label': '안내의 칸으로 옮겨 가기' }, SECTIONS.map(([id, label]) => button(label, () => jump(id), 'sm'))),
      h('div', { class: 'grid g2' },
        card(head('start'), h('ol', { class: 'says' }, [
          '위쪽 찾기 칸에 이름이나 기호를 넣습니다. 예: 삼성전자, 005930, NVDA, 7203.T(일본), 0700.HK(홍콩), BTC-USD. 위아래 화살표로 고르고 Enter로 엽니다. 결과가 오기 전에 Enter를 누르면 기다렸다가 첫 종목을 엽니다. 글자를 쓰고 있지 않을 때 / 글쇠를 누르면 찾기 칸으로 갑니다.',
          '봉 간격(1분~월)과 기간을 고릅니다. 색은 한국식(상승 빨강)과 미국식(상승 초록) 가운데 고를 수 있습니다.',
          '왼쪽(좁은 화면에서는 위쪽) 메뉴에서 보기를 고릅니다. 종목을 바꾸면 지금 보기가 그 종목으로 다시 그려집니다. 브라우저의 뒤로 단추를 누르면 앞 보기에서 보던 자리로 돌아갑니다.',
          '차트에서는 휠로 확대·축소하고 끌어서 옮깁니다. 두 번 누르면 최근 구간(일봉 이상은 200봉, 분봉은 160봉까지)으로 돌아갑니다. 차트 보기의 \'전체\' 단추는 받은 기간을 화면 너비에 들어가는 만큼 넓게 보여 줍니다.',
          '다른 보기 안의 작은 차트는 한 번 누른 뒤에 휠이 듣습니다. 그림 위에 마우스를 올리면 값이 뜹니다.',
          '차트를 누른 뒤 왼쪽·오른쪽 방향키를 누르면 한 봉씩 값을 읽습니다. Shift와 함께 누르면 화면이 옮겨 가고, +와 - 글쇠는 확대·축소입니다. Esc를 누르면 고른 봉이 풀립니다.',
          '그린 선은 눌러서 고르고, 끌어서 옮기거나 Delete 글쇠로 지웁니다.',
          '그림마다 있는 \'표로 보기\'를 누르면 같은 값을 표로 볼 수 있습니다. 색 격자와 히트맵은 Tab으로 들어가 화살표로 칸을 옮깁니다.',
          '관심 종목은 위쪽 ★ 단추나 브리핑·스캐너 보기에서 넣고 뺍니다.',
          '위쪽 시세는 1분쯤마다 새로 받습니다. 탭이 가려져 있는 동안은 쉬고, 다시 보이면 바로 받습니다.'].map((x) => h('li', null, x))), note(h('a', { href: 'csv.html' }, '내 일봉 CSV 분석'), '에서는 증권사 등에서 받은 한 종목의 파일을 외부 전송 없이 확인할 수 있습니다.')),
        card('이 도구가 하지 않는 것', items('특정 종목을 사라거나 팔라고 권하지 않습니다. 근거와 계산을 보여 줄 뿐이고 판단은 쓰는 사람의 몫입니다.',
          '실제 주문을 보내지 않습니다. 증권사·거래소 계정, 비밀번호, 인증키(API 키)를 받지 않습니다.', '지난 자료로 계산한 결과가 앞으로도 맞는다고 보장하지 않습니다.', 'AI가 글을 써 주는 기능은 없습니다. 모든 문장은 정해진 규칙과 계산에서 나옵니다.'),
        h('div', { class: 'muted', style: { marginTop: '6px' } }, '보안'), h('div', { class: 'guide-kv' }, kv([['접속 범위', '이 컴퓨터 안에서만(127.0.0.1)'], ['바깥으로 나가는 요청', '아래 표의 출처 주소로만, 읽기 전용'], ['보내는 정보', '종목 기호와 검색어뿐. 개인 정보 없음'],
          ['내 기록과 설정', '이 브라우저에만 저장'], ['받은 자료', '재무·공시·수급·통계 자료는 대시보드 폴더의 .cache에 잠시 보관. 지워도 됨']])))),
      h('div', { class: 'col', style: { gap: '12px', marginTop: '12px' } },
        card(head('terms', '화면에 나오는 말의 뜻'), termsCard()),
        card(head('mydata', '내려받기 · 불러오기 · 지우기'), myDataCard()),
        card(head('features', `됨 ${count('ok')} · 일부만 됨 ${count('part')} · 안 됨 ${count('no')}`), segmented([['all', '모두'], ['ok', '됨'], ['part', '일부만 됨'], ['no', '안 됨']], 'all', drawFeatures, '상태로 고르기'), tbl),
        card(head('sources'), h('div', { class: 'guide-tbl guide-src' }, table({ rows: SOURCES.map(([what, src, delay, limit]) => ({ what, src, delay, limit })), columns: [
          { key: 'what', label: '자료' }, { key: 'src', label: '출처', render: (r) => lines([r.src]) }, { key: 'delay', label: '갱신·지연', render: (r) => lines(r.delay) }, { key: 'limit', label: '한계', render: (r) => lines(r.limit) }] })),
          note('위쪽 시세 줄의 \'마지막 체결\' 시각이 지금과 얼마나 떨어져 있는지로 지연을 직접 확인할 수 있습니다. 장중 한국 종목은 \'시세 시각\'이라고 적습니다. 네이버가 값을 새로 찍은 때라서, 거래가 드문 종목은 실제 마지막 체결이 그보다 앞설 수 있습니다. 모든 출처는 계정·인증키·결제 없이 쓰는 공개 주소이며, 제공처 사정으로 언제든 바뀌거나 막힐 수 있습니다.')),
        h('div', { class: 'grid g2' },
          card(head('check', '다른 사이트와 견줄 때'), items('같은 날짜의 종가인지 먼저 보세요. 한국 종목은 사이트에 따라 시간외 거래 뒤 가격을 종가 자리에 보여 주기도 합니다.',
            'RSI·이동평균·MACD·볼린저 밴드는 널리 쓰는 계산 방식을 따릅니다. 값이 조금 다르면 첫 값을 정하는 방식이나 수정주가 여부가 다른 경우가 많습니다.',
            '백테스트는 신호가 난 봉의 다음 봉 시가에 체결하고, 사고팔 때마다 수수료와 슬리피지를 뺍니다.',
            '옵션의 내재 변동성은 출처가 준 값이 아니라 호가에서 직접 계산한 값이라 다른 사이트와 조금씩 다릅니다.'),
          h('details', null, h('summary', null, '지금까지 견줘 본 것'), items(
            '지표 계산식은 TA-Lib이 자기 검사에 쓰는 기준값 1,117건 가운데 830건(56개 함수)과 맞춰 보았습니다. 422건은 기준표의 허용 오차 0.01 안에서, 408건은 10억분의 1 수준 안에서 같았습니다. 나머지 287건은 시작 방식이나 매개변수가 달라 견주지 않았습니다.',
            '일봉 지표 26가지를 2026년 12월 7일 종가로 TradingView 화면과 견줬습니다. 반올림 범위에서 같은 것은 SAP·지멘스 26가지, 엔비디아·삼성전자 22가지, SK하이닉스 20가지, 셸(런던) 17가지였습니다. 다른 것도 0.2% 안쪽입니다.',
            '같은 날 종가로 barchart.com 화면의 지표 45가지와 견줘 애플은 43가지, JP모건은 39가지가 같았습니다. 다른 것은 주로 100일처럼 긴 기간의 지표였습니다.',
            '일본·홍콩·네덜란드 종목은 견줄 곳을 찾지 못했습니다.',
            '기관 보유·내부자 거래·실적 값은 애플 한 종목으로 나스닥 사이트 화면과 같음을 확인했습니다.',
            '미국 소비자물가 전년 대비는 노동통계국 지수로 계산한 값과 국제결제은행 값이 겹치는 104달 모두 소수 둘째 자리까지 같았습니다.'))),
          card('이 탭의 자료 연결 상태', statusBox))));
    fill(statusBox, async () => { const s = await getStatus();
      const ms = (s.recent || []).filter((r) => r.status).map((r) => r.ms).sort((a, b) => a - b);
      return [kv([['켜진 지', `${Math.round(s.uptimeSec / 60)}분`], ['바깥 요청', `${fmt.int(s.upstreamCalls)}회`], ['저장해 둔 값으로 대신한 횟수', `${fmt.int(s.cacheHits)}회`], ['실패', `${fmt.int(s.errors)}회`],
        ['최근 응답 시간', ms.length ? `중앙값 ${fmt.int(ms[Math.floor(ms.length / 2)])}ms · 가장 느린 것 ${fmt.int(ms[ms.length - 1])}ms (최근 ${ms.length}건)` : '아직 없음']]),
        h('div', { class: 'muted', style: { marginTop: '6px' } }, '출처별 요청 수'), kv(Object.entries(s.byHost || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, `${fmt.int(v)}회`])),
        note(s.mode === 'browser' ? '이 탭에서 실제로 보낸 공급처 요청만 센 수치입니다. 새로 고치면 초기화되며 현재 장애 여부를 보장하지 않습니다.' : `요청할 때 밝히는 이름: ${s.userAgent}`)]; });
    fromHash(); window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  },
};
