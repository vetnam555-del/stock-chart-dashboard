// 문장 → 조건식 변환기(web/js/lib/sentence.js) 검산.
// 실행(stock_dashboard 폴더에서): jsc -m tests/sentence.mjs
// 기대값은 문장마다 사람이 읽고 "이 식이어야 한다"고 손으로 적은 것이다(변환기를 돌려 얻은 값을 베낀 것이 아니다).
// 식마다 수식 해석기(evalFormula)에 실제로 넣어 봉 수만큼의 참/거짓이 나오는지도 본다.
import { parseSentence, sentenceHints, SENTENCE_EXAMPLES } from '../web/js/lib/sentence.js';
import { evalFormula } from '../web/js/lib/strategies.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${detail}`); } };

// 만든 봉 400개(정해진 씨앗의 난수 걸음)
let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const bars = { t: [], o: [], h: [], l: [], c: [], v: [], gmtoffset: 0 };
{ let p = 100; for (let i = 0; i < 400; i++) { const o = p, c = Math.max(5, p * (1 + (rnd() - 0.48) * 0.05)), h = Math.max(o, c) * (1 + rnd() * 0.01), l = Math.min(o, c) * (1 - rnd() * 0.01);
  bars.t.push(1767225600 + i * 86400); bars.o.push(o); bars.h.push(h); bars.l.push(l); bars.c.push(c); bars.v.push(1000 + Math.round(rnd() * 4000)); p = c; } }
const runs = (f) => { try { const a = evalFormula(f, bars); return Array.isArray(a) && a.length === 400 && a.every((x) => x === true || x === false); } catch (e) { return false; } };

const S5 = 'sma(close, 5)', S20 = 'sma(close, 20)', S60 = 'sma(close, 60)';
// [문장, 진입 식, 청산 식, 위험 관리 설정(없으면 {}), 못 알아들은 조각 수(없으면 0)]
const CASES = [
  // --- 옛 변환기가 알아듣던 여섯 문형은 그대로 같은 식이 나와야 한다
  ['RSI(14)가 30 아래면 사고 70 위면 판다', 'rsi(14) < 30', 'rsi(14) > 70'],
  ['20일선이 60일선을 상향 돌파하면 매수', `cross(${S20}, ${S60})`, `crossdown(${S20}, ${S60})`],
  ['종가가 20일선 위에 있으면 매수', `close > ${S20}`, `close < ${S20}`],
  ['볼린저 하단에서 사고 상단에서 판다', 'close < bblower(20, 2)', 'close > bbupper(20, 2)'],
  ['MACD 골든크로스에 매수', 'cross(macd(), macdsignal())', 'crossdown(macd(), macdsignal())'],
  ['20일 신고가를 돌파하면 사고 10일 신저가에 판다', 'close > ref(highest(high, 20), 1)', 'close < ref(lowest(low, 10), 1)'],
  // --- 화면에 내놓는 예시 문장
  ['5일선이 20일선을 상향 돌파하면 매수, 하향 돌파하면 매도', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
  ['종가가 20일선 위에 있고 거래량이 평균의 2배 넘으면 매수, 20일선 아래로 내려가면 매도, 손절 5%', `close > ${S20} and volume > 2 * sma(volume, 20)`, `crossdown(close, ${S20})`, { stop: 5 }],
  ['20일 신고가를 돌파하면 사고 10일 신저가를 깨면 판다', 'close > ref(highest(high, 20), 1)', 'close < ref(lowest(low, 10), 1)'],
  ['MACD 골든크로스에 사고 데드크로스에 판다', 'cross(macd(), macdsignal())', 'crossdown(macd(), macdsignal())'],
  ['볼린저 하단 아래로 내려가면 사고 중심선 위로 올라오면 판다', 'close < bblower(20, 2)', 'cross(close, bbmid(20))'],
  ['3일 연속 하락하면 사고 5일 뒤에 판다', 'close < ref(close, 1) and ref(close, 1) < ref(close, 2) and ref(close, 2) < ref(close, 3)', '0', { maxHold: 5 }],
  ['하루에 5% 넘게 급락하면 매수, 익절 8%, 손절 4%', 'pct(close, 1) < -5', '0', { take: 8, stop: 4 }],
  ['정배열이고 RSI가 50 위면 매수, 60일선 아래로 내려가면 매도', `${S20} > ${S60} and ${S60} > sma(close, 120) and rsi(14) > 50`, `crossdown(close, ${S60})`],
  // --- 상태를 말하는 말과 넘어가는 순간을 말하는 말
  ['RSI가 30 아래로 내려가면 사고 70 위로 올라가면 판다', 'crossdown(rsi(14), 30)', 'cross(rsi(14), 70)'],
  ['RSI가 30 이하일 때 매수, 70 이상일 때 매도', 'rsi(14) <= 30', 'rsi(14) >= 70'],
  ['RSI가 30보다 작으면 매수, 70보다 크면 매도', 'rsi(14) < 30', 'rsi(14) > 70'],
  ['RSI가 30 밑으로 떨어지면 사고 70을 넘으면 판다', 'crossdown(rsi(14), 30)', 'rsi(14) > 70'],
  ['RSI가 30을 상향 돌파하면 매수, 70을 하향 돌파하면 매도', 'cross(rsi(14), 30)', 'crossdown(rsi(14), 70)'],
  ['20일선 위로 올라서면 매수, 아래로 내려가면 매도', `cross(close, ${S20})`, `crossdown(close, ${S20})`],
  ['종가가 20일선을 이탈하면 매도', '0', `crossdown(close, ${S20})`],
  // --- 기간을 적는 여러 꼴
  ['RSI 9가 20 아래면 매수, 80 위면 매도', 'rsi(9) < 20', 'rsi(9) > 80'],
  ['RSI9가 20 아래면 매수', 'rsi(9) < 20', '0'],
  ['RSI 14 30 아래', 'rsi(14) < 30', '0'],
  ['14일 RSI가 30 이하이고 종가가 200일선 위면 매수, RSI가 60 이상이면 매도', 'rsi(14) <= 30 and close > sma(close, 200)', 'rsi(14) >= 60'],
  ['RSI가 30 아래면 사고 70선 위면 판다', 'rsi(14) < 30', 'rsi(14) > 70'],
  ['RSI가 30에서 50 사이이고 종가가 60일선 위면 매수', `rsi(14) > 30 and rsi(14) < 50 and close > ${S60}`, `close < ${S60}`],
  ['RSI가 40 이상 60 이하면 매수', 'rsi(14) >= 40 and rsi(14) <= 60', '0'],
  // --- 과매수·과매도(그 안의 "매수·매도"를 사고파는 말로 잘못 읽으면 안 된다)
  ['RSI가 과매도면 사고 과매수면 판다', 'rsi(14) < 30', 'rsi(14) > 70'],
  ['RSI 과매도에 매수', 'rsi(14) < 30', 'rsi(14) > 70'],
  // --- 다른 지표
  ['스토캐스틱이 20 아래에서 골든크로스하면 매수, 80 위에서 데드크로스하면 매도', 'stochk() < 20 and cross(stochk(), stochd())', 'stochk() > 80 and crossdown(stochk(), stochd())'],
  ['스토캐스틱(14,3,3) %K가 20 아래면 매수', 'stochk(14, 3, 3) < 20', '0'],
  ['CCI가 -100 아래로 내려가면 매수, 100 위로 올라가면 매도', 'crossdown(cci(20), -100)', 'cross(cci(20), 100)'],
  ['윌리엄스 %R이 -80 아래면 매수, -20 위면 매도', 'willr(14) < -80', 'willr(14) > -20'],
  ['ADX가 25 이상이고 MACD가 0선 위면 매수, MACD가 시그널을 하향 돌파하면 매도', 'adx(14) >= 25 and macd() > 0', 'crossdown(macd(), macdsignal())'],
  ['MFI가 20 아래면 매수, 80 위면 매도', 'mfi(14) < 20', 'mfi(14) > 80'],
  ['20일 이격도가 95 아래면 매수, 105 위면 매도', 'close / sma(close, 20) * 100 < 95', 'close / sma(close, 20) * 100 > 105'],
  ['슈퍼트렌드가 상승이면 매수, 하락이면 매도', 'supertrend() > 0', 'supertrend() < 0'],
  ['MACD 히스토그램이 양수면 매수, 음수면 매도', 'macdhist() > 0', 'macdhist() < 0'],
  // --- 이동평균
  ['EMA 12가 EMA 26을 상향 돌파하면 매수, 하향 돌파하면 매도', 'cross(ema(close, 12), ema(close, 26))', 'crossdown(ema(close, 12), ema(close, 26))'],
  ['10일 지수이동평균이 30일 지수이동평균 위에 있으면 매수', 'ema(close, 10) > ema(close, 30)', 'ema(close, 10) < ema(close, 30)'],
  ['매수: 5일선이 20일선 위, 매도: 5일선이 20일선 아래', `${S5} > ${S20}`, `${S5} < ${S20}`],
  ['매수는 RSI가 40 아래일 때, 매도는 RSI가 60 위일 때', 'rsi(14) < 40', 'rsi(14) > 60'],
  ['골든크로스에 사고 데드크로스에 판다', `cross(${S20}, ${S60})`, `crossdown(${S20}, ${S60})`],
  ['5일선과 20일선이 골든크로스하고 거래량이 늘면 매수', `cross(${S5}, ${S20}) and volume > ref(volume, 1)`, `crossdown(${S5}, ${S20})`],
  ['20일선 위에서 거래량이 터지면 매수', `close > ${S20} and volume > 2 * sma(volume, 20)`, `close < ${S20}`],
  ['20주선 위에 있으면 매수', 'close > sma(close, 100)', 'close < sma(close, 100)'],
  // --- 고가·저가, 가격 수준
  ['52주 신고가를 돌파하면 매수, 20일선을 이탈하면 매도', 'close > ref(highest(high, 252), 1)', `crossdown(close, ${S20})`],
  ['신고가를 돌파하면 매수', 'close > ref(highest(high, 252), 1)', 'close < ref(lowest(low, 126), 1)'],
  ['전일 고가를 돌파하면 매수, 전일 저가를 이탈하면 매도', 'close > ref(high, 1)', 'close < ref(low, 1)'],
  ['주가가 70,000원 위로 올라서면 매수, 65,000원 아래로 내려가면 매도', 'cross(close, 70000)', 'crossdown(close, 65000)'],
  ['종가가 150 위면 매수, 140 아래면 매도', 'close > 150', 'close < 140'],
  // --- 거래량·봉 모양·등락률·요일
  ['거래량이 20일 평균의 3배 이상이고 양봉이면 매수', 'volume >= 3 * sma(volume, 20) and close > open', 'close < open'],
  ['거래량이 전일의 2배 넘으면 매수', 'volume > 2 * ref(volume, 1)', '0'],
  ['사흘 연속 양봉이면 매수, 음봉이 나오면 매도', 'close > open and ref(close, 1) > ref(open, 1) and ref(close, 2) > ref(open, 2)', 'close < open'],
  ['갭 상승하면 매수, 3일 뒤 매도', 'open > ref(high, 1)', '0', { maxHold: 3 }],
  ['5일 동안 10% 넘게 빠지면 매수, 10일 보유', 'pct(close, 5) < -10', '0', { maxHold: 10 }],
  ['일주일 동안 10% 오르면 매도', '0', 'pct(close, 5) > 10'],
  ['종가가 시가보다 높으면 매수', 'close > open', 'close < open'],
  ['월요일에 사고 금요일에 판다', 'dayofweek() == 1', 'dayofweek() == 5'],
  ['장대 양봉이 나오면 매수, 장대 음봉이 나오면 매도', '(close - open) > atr(14)', '(open - close) > atr(14)'],
  // --- 그리고 / 또는
  ['RSI가 30 아래면 매수하고 RSI가 70 위거나 20일선을 이탈하면 매도', 'rsi(14) < 30', `rsi(14) > 70 or crossdown(close, ${S20})`],
  ['RSI가 30 아래이거나 볼린저 하단 아래이면 매수, RSI가 70 위면 매도', 'rsi(14) < 30 or close < bblower(20, 2)', 'rsi(14) > 70'],
  // --- 위험 관리 말
  ['추적 손절 7%, 20일선 위에서 매수', `close > ${S20}`, '0', { trail: 7 }],
  ['RSI가 30 아래면 사고, 5% 오르면 익절하고 3% 내리면 손절한다', 'rsi(14) < 30', '0', { take: 5, stop: 3 }],
  ['매수가 대비 10% 오르면 익절, 5% 내리면 손절, RSI 30 아래에서 매수', 'rsi(14) < 30', '0', { take: 10, stop: 5 }],
  ['RSI 30 아래에서 매수하고 10% 오르면 매도', 'rsi(14) < 30', '0', { take: 10 }],
  ['20일선 위에서 매수하고 손절은 5%, 매도는 20일선 아래', `close > ${S20}`, `close < ${S20}`, { stop: 5 }],
  ['손절은 하지 않고 익절 10%, RSI 30 아래에서 매수', 'rsi(14) < 30', '0', { take: 10 }, 1],
  // --- 일부만 알아듣는 문장: 알아들은 것은 식으로, 못 알아들은 것은 따로 알려 준다
  ['RSI가 30 아래이고 외국인이 순매수하면 매수', 'rsi(14) < 30', '0', {}, 1],
  ['RSI가 30 아래면 사고 배당락일에 판다', 'rsi(14) < 30', '0', {}, 1],
  ['이평선 정배열일 때 눌림목에서 매수', `${S20} > ${S60} and ${S60} > sma(close, 120)`, `${S20} < ${S60}`, {}, 1],
  ['RSI가 30 미만이면 분할 매수', 'rsi(14) < 30', '0', {}, 1],
  // --- "…했다가 다시 …하면": 뒤쪽 말이 조건이다
  ['RSI가 30 아래로 떨어졌다가 다시 30 위로 올라오면 매수', 'cross(rsi(14), 30)', '0'],
  ['20일선 위에 있다가 아래로 내려가면 매도', '0', `crossdown(close, ${S20})`],
  // --- 기호, 긴 문장, 그 밖
  ['rsi < 30 이면 매수, rsi > 70 이면 매도', 'rsi(14) < 30', 'rsi(14) > 70'],
  ['종가 > 150 이면 매수', 'close > 150', 'close < 150'],
  ['주가가 20일 이동평균선 위에 있고, RSI가 50 이상이며, 거래량이 전일보다 증가하면 매수한다. RSI가 70 이상이면 매도한다.', `close > ${S20} and rsi(14) >= 50 and volume > ref(volume, 1)`, 'rsi(14) >= 70'],
  ['5일 이동평균선이 20일 이동평균선을 골든크로스 하면 매수하고 데드크로스 하면 매도한다.', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
  ['거래량 급증하고 장대양봉이면 매수, 5일선 깨면 매도', 'volume > 2 * sma(volume, 20) and (close - open) > atr(14)', `crossdown(close, ${S5})`],
  ['매수 조건: RSI 30 이하, 매도 조건: RSI 70 이상', 'rsi(14) <= 30', 'rsi(14) >= 70'],
  ['종가가 볼린저 밴드 상단을 돌파하면 매수하고 중심선을 이탈하면 매도', 'close > bbupper(20, 2)', 'crossdown(close, bbmid(20))'],
  ['볼린저(20,2.5) 하단 아래면 매수, 상단 위면 매도', 'close < bblower(20, 2.5)', 'close > bbupper(20, 2.5)'],
  ['5일선이 20일선 위에 있을 때만 매수, 손절 3%, 익절 10%, 최대 20일 보유', `${S5} > ${S20}`, '0', { stop: 3, take: 10, maxHold: 20 }],
  ['3% 이상 상승하고 거래량이 평균의 2배면 매수, 다음 날 매도', 'pct(close, 1) >= 3 and volume > 2 * sma(volume, 20)', '0', { maxHold: 1 }],
  ['20일선 위 매수 20일선 아래 매도', `close > ${S20}`, `close < ${S20}`],
  ['60분봉 RSI 30 아래 매수', 'rsi(14) < 30', '0'],
  // --- 점검 보고(A-17)의 네 문장: 옛 변환기는 뜻을 반대로 바꿨다. 문장 그대로의 뜻이어야 한다
  ['종가가 20일선을 하향 돌파하면 매수', `crossdown(close, ${S20})`, `cross(close, ${S20})`],            // 아래로 내려가는 봉에 산다(말 그대로)
  ['주가가 60일선을 넘지 못하면 매수', `close <= ${S60}`, `close > ${S60}`],                            // 넘지 못함 = 60일선 위가 아님
  ['볼린저 하단에서 매도하고 상단에서 매수', 'close > bbupper(20, 2)', 'close < bblower(20, 2)'],       // 상단에서 사고 하단에서 판다(말 그대로)
  ['RSI가 30 아래면 사지 말고 70 위면 판다', '0', 'rsi(14) > 70'],                                     // 사는 조건은 없다. "사지 말라"는 진입 식이 될 수 없다
  // --- 부정 표현: 반대로 알아듣지 않는다
  ['RSI가 70 위면 팔지 말고 30 아래면 산다', 'rsi(14) < 30', '0'],
  ['RSI 30 아래면 매수하지 말고 70 위면 매도', '0', 'rsi(14) > 70'],
  ['20일선 위에서 사고 RSI가 70 위면 사지 마', `(close > ${S20}) and not (rsi(14) > 70)`, `close < ${S20}`],
  ['종가가 20일선 위면 사고 RSI가 50 위면 팔지 않는다, 20일선 아래면 판다', `close > ${S20}`, `(close < ${S20}) and not (rsi(14) > 50)`],
  ['RSI가 30 아래가 아니면 매수', 'rsi(14) >= 30', 'rsi(14) < 30'],
  ['종가가 20일선 위에 있지 않으면 매수', `close <= ${S20}`, `close > ${S20}`],
  ['종가가 20일선 위가 아니면 매수', `close <= ${S20}`, `close > ${S20}`],
  ['종가가 20일선 아래로 내려가지 않으면 매수', `close >= ${S20}`, `close < ${S20}`],
  ['종가가 20일선을 못 넘으면 매수', `close <= ${S20}`, `close > ${S20}`],
  ['거래량이 늘지 않으면 매도', '0', 'volume <= ref(volume, 1)'],
  ['거래량이 20일 평균에 못 미치면 매도', '0', 'volume <= sma(volume, 20)'],
  ['MACD가 시그널을 넘지 못하면 매도', '0', 'macd() <= macdsignal()'],
  ['20일 신고가를 돌파하지 못하면 판다', '0', 'close <= ref(highest(high, 20), 1)'],
  ['양봉이 아니면 판다', '0', 'close <= open'],
  ['RSI가 50 위면 매수 금지', '0', '0'],
];

for (const [text, entry, exit, opts = {}, unknownN = 0] of CASES) {
  const r = parseSentence(text);
  if (!r) { check(text, false, '→ 알아듣지 못함(null)'); continue; }
  check(`${text} · 진입`, r.entry === entry, `→ ${r.entry}  (기대 ${entry})`);
  check(`${text} · 청산`, r.exit === exit, `→ ${r.exit}  (기대 ${exit})`);
  check(`${text} · 위험 관리`, JSON.stringify(r.opts) === JSON.stringify(opts) || Object.keys({ ...opts, ...r.opts }).every((k) => r.opts[k] === opts[k]), `→ ${JSON.stringify(r.opts)}  (기대 ${JSON.stringify(opts)})`);
  check(`${text} · 못 알아들은 조각 수`, r.unknown.length === unknownN, `→ ${JSON.stringify(r.unknown)}  (기대 ${unknownN}개)`);
  check(`${text} · 진입 식이 해석기에서 돈다`, runs(r.entry), r.entry);
  check(`${text} · 청산 식이 해석기에서 돈다`, runs(r.exit), r.exit);
  check(`${text} · 알아들은 조건 설명이 있다`, r.parts.length > 0 && r.parts.every((p) => typeof p === 'string' && p.length > 1));
}

// 하나도 알아듣지 못하면 null
for (const text of ['', '   ', '내일 비가 오면 우산을 챙긴다', '좋은 주식 추천해 줘', 'asdf qwer', 'PER이 10 이하면 매수', '외국인 순매수 3일 연속이면 매수', '공매도 잔고가 늘면 매도', '상한가 가면 매도']) check(`못 알아듣는 문장은 null: "${text}"`, parseSentence(text) === null, `→ ${JSON.stringify(parseSentence(text))}`);

// 화면 예시는 모두 못 알아들은 조각 없이 바뀌어야 한다
check('예시 문장은 좁은 화면에 들어가게 45자를 넘지 않는다', SENTENCE_EXAMPLES.every((t) => t.length <= 45));
for (const text of SENTENCE_EXAMPLES) { const r = parseSentence(text); check(`예시 문장: ${text}`, !!r && r.unknown.length === 0 && r.entry !== '0' && runs(r.entry) && runs(r.exit), r ? JSON.stringify(r.unknown) : 'null'); }

// 덧붙이는 말: 청산 문장이 없을 때 무엇을 했는지 알려 준다
{
  const a = parseSentence('종가가 20일선 위에 있으면 매수'); check('반대 식을 넣었다고 알린다', a.notes.some((t) => /반대/.test(t)));
  const b = parseSentence('RSI 14 30 아래'); check('청산 식을 비웠다고 알린다', b.notes.some((t) => /끝까지 들고/.test(t)));
  const c = parseSentence('3일 연속 하락하면 사고 5일 뒤에 판다'); check('위험 관리 설정으로만 나온다고 알린다', c.notes.some((t) => /보유 기간 설정으로만/.test(t)));
  const d = parseSentence('골든크로스에 사고 데드크로스에 판다'); check('기간을 정했다고 알린다', d.notes.some((t) => /20일선과 60일선/.test(t)));
  const e = parseSentence('RSI가 30 아래면 사고 배당락일에 판다'); check('파는 조건을 못 알아들었다고 알린다', e.notes.some((t) => /파는 조건을 알아듣지 못해/.test(t)) && e.unknown.length === 1);
  const f = parseSentence('종가가 20일선을 이탈하면 매도'); check('사는 조건이 없다고 알린다', f.notes.some((t) => /사는 조건/.test(t)));
  const g = parseSentence('매수: RSI 30 아래, 20일선 위, 매도: RSI 70 위'); check('쉼표로 이은 조건은 "모두 참"이라고 알린다', g.entry === `rsi(14) < 30 and close > ${S20}` && g.notes.some((t) => /쉼표/.test(t)), `${g.entry} / ${JSON.stringify(g.notes)}`);
}

// 부정을 어떻게 바꿨는지 알린다
{
  const a = parseSentence('주가가 60일선을 넘지 못하면 매수'); check('부정을 반대로 바꿨다고 알린다', a.notes.some((t) => /부정은 그 조건의 반대/.test(t)) && a.parts[0] === '종가: 60일선 이하', JSON.stringify(a));
  const b = parseSentence('RSI가 30 아래면 사지 말고 70 위면 판다');
  check('"사지 말라"만 있으면 식에 넣지 못했다고 알린다', b.noEntry === true && b.notes.some((t) => /사지 말라.*식에 넣지 못했습니다/.test(t)) && b.parts.some((p) => /^사지 않음: RSI\(14\): 30 아래$/.test(p)), JSON.stringify(b));
  const c = parseSentence('20일선 위에서 사고 RSI가 70 위면 사지 마'); check('"사지 말라"를 and not 으로 붙였다고 알린다', c.notes.some((t) => /and not/.test(t)));
  // 식이 뜻대로 도는지: 손으로 만든 봉. 종가 [100×20, 99, 101], 20일선은 끝 세 봉에서 100 → 99.95 → 100
  const closes = []; for (let i = 0; i < 20; i++) closes.push(100); closes.push(99, 101);
  const bb = { t: closes.map((_, i) => 1767225600 + i * 86400), o: closes.slice(), h: closes.map((x) => x + 1), l: closes.map((x) => x - 1), c: closes.slice(), v: closes.map(() => 1000), gmtoffset: 0 };
  const en = evalFormula(parseSentence('종가가 20일선을 못 넘으면 매수').entry, bb);
  check('넘지 못하면: 같음(100=100)·아래(99)에서 참, 위(101)에서 거짓', en[19] === true && en[20] === true && en[21] === false, JSON.stringify(en.slice(19)));
}

{ const r = parseSentence('60분봉 RSI 30 아래 매수'); check('봉 간격 말은 따로 알린다', r.notes.some((t) => /봉 간격은 문장으로 정하지 않습니다/.test(t))); }

// 봉 간격에 따른 "주": 주봉 차트에서는 1주 = 1봉
{
  const w = parseSentence('20주선 위에 있으면 매수', { interval: '1wk' }); check('주봉에서 20주선은 20봉', w.entry === 'close > sma(close, 20)', w.entry);
  const h = parseSentence('52주 신고가를 돌파하면 매수', { interval: '1wk' }); check('주봉에서 52주 신고가는 52봉', h.entry === 'close > ref(highest(high, 52), 1)', h.entry);
}

// "~지 않고"로 이은 조건과 하지 않겠다는 손절 말(독립 재점검 지적)
{
  const S20 = 'sma(close, 20)', S60 = 'sma(close, 60)';
  const a = parseSentence('종가가 20일선 아래로 내려가지 않고 RSI가 50 위면 매수');
  check('"내려가지 않고 … 면 매수": 두 조건 모두 남고 부정은 앞 조건에만', a.entry === `close >= ${S20} and rsi(14) > 50` && a.unknown.length === 0, JSON.stringify(a.entry));
  const b = parseSentence('RSI가 70을 넘지 않고 종가가 20일선 위면 매수');
  check('"넘지 않고 … 위면 매수": 20일선 조건이 사라지지 않음', b.entry === `rsi(14) <= 70 and close > ${S20}`, b.entry);
  const c = parseSentence('종가가 20일선 위에 있으면 사고, 손절하지 않고 60일선 이탈 시 매도');
  check('"손절하지 않고 60일선 이탈 시 매도": 청산은 이탈, 손절 말은 못 넣었다고 알림', c.exit === `crossdown(close, ${S60})` && c.unknown.includes('손절하지 않고') && c.opts.stopLossPct == null && c.opts.stop == null, JSON.stringify(c));
  const d = parseSentence('RSI 30 아래면 매수, 손절 5% 하지 않고 20일선 이탈하면 매도');
  check('"손절 5% 하지 않고": 손절을 설정하지 않음', Object.keys(d.opts).length === 0 && d.exit === `crossdown(close, ${S20})` && d.unknown.length === 1, JSON.stringify(d));
}

// 식이 뜻대로 도는지: 직접 만든 봉에서 손으로 따진 값
{
  const closes = []; for (let i = 0; i < 30; i++) closes.push(100); closes.push(99, 99, 103, 104);
  const b = { t: closes.map((_, i) => 1767225600 + i * 86400), o: closes.slice(), h: closes.map((c) => c + 1), l: closes.map((c) => c - 1), c: closes.slice(), v: closes.map(() => 1000), gmtoffset: 0 };
  const r = parseSentence('20일선 위로 올라서면 매수, 아래로 내려가면 매도');
  const en = evalFormula(r.entry, b), ex = evalFormula(r.exit, b);
  check('20일선 위로 올라선 봉(103)에서만 진입 참', en[32] === true && en[31] === false && en[33] === false);
  check('20일선 아래로 내려간 봉(99)에서만 청산 참', ex[30] === true && ex[31] === false && ex[29] === false);
}

// 지표가 아직 없는 앞쪽 봉에서는 부정하는 문장도 참이 되지 않는다(아래 봉은 200봉째부터 200일선이 있다)
{
  const c = bars.c, on = (f) => evalFormula(f, bars).indexOf(true), x = (t, f) => { const r = parseSentence(t); check(`준비 안 된 봉에서 사지 않음: ${t}`, r.entry.includes('not ') && on(r.entry) >= f && evalFormula(r.entry, bars).some(Boolean), `${r.entry} 첫 참 ${on(r.entry)}`); };
  // 정배열(20 > 60 > 120)의 반대: 60일선까지 있으면 '20 > 60 이 거짓'임을 알 수 있다
  x('정배열이 아니면 매수', 59); x('종가가 200일선을 돌파하면 사지 마, RSI가 60 아래면 매수', 14); x('종가가 1원 위면 매수, 20일선이 200일선을 돌파하면 사지 마', 200);
  check('시험 봉은 400개', c.length === 400);
}

// ---------------------------------------------------------------- 개인 투자자가 흔히 쓰는 말
// [문장, 진입, 청산, 설정, 못 알아들은 말(문장에 적힌 그대로)]. null 은 "하나도 못 알아들음". 기대값은 위와 같이 손으로 적었다
{
  const V20 = 'sma(volume, 20)', R = 'rsi(14) < 30', R7 = 'rsi(14) > 70', UP = `close > ${S20}`, DN = `close < ${S20}`, CU = `cross(close, ${S20})`, CD = `crossdown(close, ${S20})`;
  const GC = `cross(${S20}, ${S60})`, DC = `crossdown(${S20}, ${S60})`, MG = 'cross(macd(), macdsignal())', MD = 'crossdown(macd(), macdsignal())', S120 = 'sma(close, 120)', ARR = `${S20} > ${S60} and ${S60} > ${S120}`;
  const BL = 'bblower(20, 2)', BU = 'bbupper(20, 2)', BM = 'bbmid(20)', LATE = '3일 안에 안 오르';
  const Y1 = 'ref(close, 1) < ref(close, 2)', TU = 'close > ref(close, 1)', TD = 'close < ref(close, 1)', NF = 'not (dayofweek() == 5)', RARR = `${S20} < ${S60} and ${S60} < ${S120}`, R3 = `${R} and ref(rsi(14), 1) < 30 and ref(rsi(14), 2) < 30`;
  const T = [
    // 금액: 만·억·쉼표·소수·한글 숫자. 뒤에 붙은 조사 "만"은 금액이 아니다
    ['주가가 7만원 아래면 매수', 'close < 70000', 'close > 70000'],
    ['주가가 7만원 아래면 사고 8만원 위면 판다', 'close < 70000', 'close > 80000'],
    ['주가가 7만 5,500원 위로 올라서면 매수', 'cross(close, 75500)', 'crossdown(close, 75500)'],
    ['종가가 1만2500원 아래면 매수', 'close < 12500', 'close > 12500'],
    ['종가가 1억 5천만원 넘으면 매도', '0', 'close > 150000000'],
    ['주가가 3천5백원 아래면 매수', 'close < 3500', 'close > 3500'],
    ['주가가 1.5만원 위면 매수', 'close > 15000', 'close < 15000'],
    ['주가가 오만원 아래면 사고 칠만원 위면 팔아', 'close < 50000', 'close > 70000'],
    ['주가가 5~6만원 사이면 매수', 'close > 50000 and close < 60000', '0'],
    ['10만원에서 사고 12만원에서 팔아', 'close < 100000', 'close > 120000'],
    ['RSI가 50만 넘으면 매수', 'rsi(14) > 50', '0'],
    ['종가가 2600선 위면 매수', 'close > 2600', 'close < 2600'],
    // 잇는 말: -고, -며, -지만, -는데. "뚫고 내려가면"은 한 동작이다
    [`20일선보다 높고 거래량이 평균의 2배면 매수`, `${UP} and volume > 2 * ${V20}`, DN],
    ['RSI가 50보다 크고 종가가 20일선 위면 매수', `rsi(14) > 50 and ${UP}`, DN],
    ['RSI가 30 아래고 20일선 위면 매수', `${R} and ${UP}`, DN],
    ['RSI 30 이하지만 20일선 위면 매수', `rsi(14) <= 30 and ${UP}`, DN],
    ['20일선 위인데 RSI가 40 아래로 내려오면 매수', `${UP} and crossdown(rsi(14), 40)`, DN],
    ['RSI가 50을 상향돌파하면서 거래량이 2배 이상이면 매수', `cross(rsi(14), 50) and volume >= 2 * ${V20}`, '0'],
    ['20일선을 뚫고 내려가면 매도', '0', CD],
    ['20일선을 뚫고 올라가면 매수', CU, CD],
    ['20일선을 넘고 있지 않으면 매수', `close <= ${S20}`, UP],
    // 손절·익절: 숫자가 앞이든 뒤든
    ['RSI 30 아래면 매수, 5% 손절 10% 익절', R, '0', { stop: 5, take: 10 }],
    ['RSI 30 아래면 매수, 손절 5% 익절 10%', R, '0', { stop: 5, take: 10 }],
    ['RSI 30 아래면 매수, 손절 5%, 익절 10%', R, '0', { stop: 5, take: 10 }],
    ['RSI 30 아래면 매수 -3% 손절 5% 익절', R, '0', { stop: 3, take: 5 }],
    ['골든크로스 매수 익절 10 손절 5', GC, '0', { take: 10, stop: 5 }],
    ['RSI 30 아래면 매수, 손절은 5%로 하고 익절은 10%', R, '0', { stop: 5, take: 10 }],
    ['5% 급락 매수 손절 3% 익절 6%', 'pct(close, 1) < -5', '0', { stop: 3, take: 6 }],
    ['매수는 골든크로스, 매도는 데드크로스, 손절은 7%', GC, DC, { stop: 7 }],
    ['20일선 위면 매수, 손절 5% 또는 20일선 이탈', UP, CD, { stop: 5 }],
    ['RSI 30 아래면 매수, 손절 7만원', R, '0', {}, ['7만원']],
    // 산 뒤의 등락은 익절·손절, "하루에·N일 동안·전일 대비"는 등락률 조건
    ['RSI 30 아래면 사고 5% 오르면 판다', R, '0', { take: 5 }],
    ['골든크로스에 사서 10% 오르면 팔아', GC, '0', { take: 10 }],
    ['매수 후 5% 오르면 매도 3% 내리면 손절', '0', '0', { take: 5, stop: 3 }],
    ['5% 떨어지면 사고 5% 오르면 팔아', 'pct(close, 1) < -5', '0', { take: 5 }],
    ['매수가 대비 10% 오르면 익절, 5% 내리면 손절, RSI 30 아래에서 매수', R, '0', { take: 10, stop: 5 }],
    ['RSI 30 아래면 사고 수익률 20% 달성하면 매도', R, '0', { take: 20 }],
    ['RSI 30 아래면 매수 하루에 5% 오르면 매도', R, 'pct(close, 1) > 5'],
    ['RSI 30 아래면 매수, 5일 동안 10% 오르면 매도', R, 'pct(close, 5) > 10'],
    ['RSI 30 아래면 사고 전일 대비 5% 오르면 판다', R, 'pct(close, 1) > 5'],
    ['RSI 30 아래면 사고 5% 오르면 팔지 말고 70 위면 판다', R, R7, {}, ['5% 오르']],
    ['RSI 30 아래면 매수 5% 오르면 절반 매도', R, '0', { take: 5 }, ['절반']],
    // 익절 또는 손절
    ['RSI 30 아래에서 매수하고 10% 오르거나 5% 내리면 매도', R, '0', { take: 10, stop: 5 }],
    ['RSI 30 아래면 매수, 5% 하락 또는 10% 상승하면 매도', R, '0', { stop: 5, take: 10 }],
    ['RSI 30 아래면 매수, 10% 오르거나 5일 지나면 매도', R, '0', { take: 10, maxHold: 5 }],
    ['RSI 30 아래면 매수, 20일선 이탈하거나 5% 내리면 손절', R, CD, { stop: 5 }],
    // 고점·저점에 견준 폭
    ['52주 신고가 대비 20% 하락하면 매수', 'close < 0.8 * highest(high, 252)', 'close > 0.8 * highest(high, 252)'],
    ['52주 신고가보다 20% 낮으면 매수', 'close < 0.8 * highest(high, 252)', 'close > 0.8 * highest(high, 252)'],
    ['고점 대비 20% 하락하면 사고 10% 오르면 매도', 'close < 0.8 * highest(high, 252)', '0', { take: 10 }],
    ['52주 저점 대비 20% 오르면 매수', 'close > 1.2 * lowest(low, 252)', 'close < 1.2 * lowest(low, 252)'],
    ['52주 신고가 5% 이내면 매수', 'close > 0.95 * highest(high, 252)', 'close < 0.95 * highest(high, 252)'],
    ['RSI 30 아래면 매수, 20일 고가 대비 5% 하락하면 매도', R, 'close < 0.95 * highest(high, 20)'],
    ['RSI 30 아래면 매수, 20일 고가 아래면 매도', R, 'close < ref(highest(high, 20), 1)'],
    ['10일 신저가를 돌파하면 매도', '0', 'close < ref(lowest(low, 10), 1)'],
    ['전일 고점 대비 3% 하락하면 매도, RSI 30 아래면 매수', R, 'close < 0.97 * ref(high, 1)'],
    // 추적 손절: 산 뒤의 고점
    ['RSI 30 아래면 매수, 고점 대비 5% 빠지면 매도', R, '0', { trail: 5 }],
    ['RSI 30 아래면 매수하고 고점에서 5% 떨어지면 매도', R, '0', { trail: 5 }],
    ['7% 추적 손절, 20일선 위면 매수', UP, '0', { trail: 7 }],
    // 아래에서 위로: 넘어가는 봉 하나
    ['20일선 아래에서 위로 올라오면 매수', CU, CD],
    ['20일선 아래에 있다가 위로 올라오면 매수', CU, CD],
    ['RSI가 30 아래에 있다가 30 위로 올라오면 매수', 'cross(rsi(14), 30)', '0'],
    ['RSI가 30 아래로 떨어졌다가 다시 30 위로 올라오면 매수', 'cross(rsi(14), 30)', '0'],
    ['MACD 히스토그램이 0 아래에서 위로 올라오면 매수', 'cross(macdhist(), 0)', 'crossdown(macdhist(), 0)'],
    ['볼린저 하단 아래에서 위로 올라오면 매수', `cross(close, ${BL})`, `crossdown(close, ${BL})`],
    // 이동평균 여럿
    ['종가가 20일선과 60일선 위에 있으면 매수', `${UP} and close > ${S60}`, `${DN} or close < ${S60}`],
    ['종가가 20일선이나 60일선 위면 매수', `${UP} or close > ${S60}`, `${DN} and close < ${S60}`],
    ['종가가 20일선이나 60일선 위고 양봉이면 매수', `(${UP} or close > ${S60}) and close > open`, `${DN} and close < ${S60}`],
    ['5일선과 20일선이 골든크로스하면 매수', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['5일 20일 골든크로스면 매수', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['5일선 > 20일선 > 60일선이면 매수', `${S5} > ${S20} and ${S20} > ${S60}`, `${S5} < ${S20} or ${S20} < ${S60}`],
    ['5일선이 20일선보다 높고 60일선보다 낮으면 매수', `${S5} > ${S20} and ${S5} < ${S60}`, `${S5} < ${S20}`],
    // 이동평균에서 떨어진 폭
    ['20일선 아래면 매수, 종가가 20일선보다 5% 이상 높으면 익절', DN, `close >= 1.05 * ${S20}`],
    ['20일선보다 5% 낮으면 매수', `close < 0.95 * ${S20}`, `close > 0.95 * ${S20}`],
    ['20일선 대비 5% 이상 하락하면 매수', `close <= 0.95 * ${S20}`, `close > 0.95 * ${S20}`],
    ['20일선 3% 이상 돌파하면 매수', `cross(close, 1.03 * ${S20})`, `crossdown(close, 1.03 * ${S20})`],
    ['20일선보다 3% 이내로 높으면 매수', `${UP} and close < 1.03 * ${S20}`, '0'],
    ['20일선 3% 이내면 매수', `abs(close / ${S20} - 1) <= 0.03`, '0'],
    // 위·아래 두 값
    ['RSI가 30 이상이고 50 이하면 매수', 'rsi(14) >= 30 and rsi(14) <= 50', '0'],
    ['RSI가 50 넘고 70 안 넘으면 매수', 'rsi(14) > 50 and rsi(14) <= 70', R7],
    ['RSI 30 미만 70 초과면 매수', `${R} or ${R7}`, '0'],
    ['30 < RSI < 70 이면 매수', 'rsi(14) > 30 and rsi(14) < 70', '0'],
    // 거래량
    ['RSI 30 아래면 매수, 거래량이 평균의 2배 미만이면 매도', R, `volume < 2 * ${V20}`],
    ['거래량이 전일보다 50% 늘면 매수', 'volume > 1.5 * ref(volume, 1)', '0'],
    ['거래량이 평균의 150% 이상이면 매수', `volume >= 1.5 * ${V20}`, '0'],
    ['거래량이 평소의 두 배면 매수', `volume > 2 * ${V20}`, '0'],
    ['RSI 30 아래면 매수, 거래량이 평균의 절반으로 줄면 매도', R, `volume < 0.5 * ${V20}`],
    ['RSI 30 아래면 매수, 거래량이 전일 대비 30% 감소하면 매도', R, 'volume < 0.7 * ref(volume, 1)'],
    ['거래량이 20일 평균보다 적으면 매수', `volume < ${V20}`, '0'],
    ['거래량이 20일 평균보다 줄면 매수', `volume < ${V20}`, '0'],
    ['거래량이 20일 평균 아래면 매수', `volume < ${V20}`, '0'],
    ['거래량이 20일 평균보다 많으면 매수', `volume > ${V20}`, '0'],
    ['거래량 터진 양봉에 매수', `volume > 2 * ${V20} and close > open`, 'close < open'],
    ['하루 거래량이 평균의 2배 넘으면 매수', `volume > 2 * ${V20}`, '0'],
    // 짧은 입말. "사라지면"·"파라볼릭"은 사고파는 말이 아니다
    ['RSI 30 아래면 사 70 위면 팔아', R, R7],
    ['20일선 위면 사줘 아래면 팔아줘', UP, DN],
    ['골크 나면 사고 데크 나면 팔아', GC, DC],
    ['rsi 30이하 매수 rsi 70이상 매도', 'rsi(14) <= 30', 'rsi(14) >= 70'],
    ['20일선 깨지면 다 팔아', '0', CD],
    ['볼밴 하단 터치하면 매수', `low <= ${BL}`, '0'],   // 하단까지 내려온 것이다. 봉 전체가 하단 아래에 있는 날도 넣는다
    ['RSI 30에 사고 70에 팔아', R, R7],
    ['파라볼릭 SAR 위면 매수', 'close > sar()', 'close < sar()'],
    ['월요일이나 화요일에 매수', 'dayofweek() == 1 or dayofweek() == 2', '0'],
    ['월요일에 사서 금요일에 팔기', 'dayofweek() == 1', 'dayofweek() == 5'],
    // 개월·년·주
    ['3개월 동안 20% 오르면 매수', 'pct(close, 63) > 20', '0'],
    ['11개월 동안 20% 오르면 매수', 'pct(close, 231) > 20', '0'],
    ['1년 신고가면 매수', 'close > ref(highest(high, 252), 1)', 'close < ref(lowest(low, 126), 1)'],
    ['RSI 30 아래면 매수, 3개월 보유', R, '0', { maxHold: 63 }],
    ['RSI 30 아래면 매수, 2주 뒤 매도', R, '0', { maxHold: 10 }],
    ['RSI 30 아래면 매수, 한 달 보유', R, '0', { maxHold: 20 }],
    // 연속
    ['3일 연속 RSI가 30 아래면 매수', `${R} and ref(rsi(14), 1) < 30 and ref(rsi(14), 2) < 30`, '0'],
    ['RSI 30 아래면 매수, 2일 연속 20일선 아래면 매도', R, `${DN} and ref(close, 1) < ref(${S20}, 1)`],
    ['거래량이 3일 연속 증가하면 매수', 'volume > ref(volume, 1) and ref(volume, 1) > ref(volume, 2) and ref(volume, 2) > ref(volume, 3)', '0'],
    ['RSI 30 아래면 매수, 3일 연속 골든크로스면 매도', R, '0', {}, ['3일 연속 골든크로스']],
    // 나란히 붙은 조건, 앞뒤 순서
    ['RSI 30 아래 양봉이면 매수', `${R} and close > open`, 'close < open'],
    ['20일선 위 RSI 30 아래면 매수', `${UP} and ${R}`, DN],
    ['20일선 돌파하고 양봉에 거래량 2배면 매수', `${CU} and close > open and volume > 2 * ${V20}`, CD],
    ['20일선 돌파 후 거래량 늘면 매수', `${CU} and volume > ref(volume, 1)`, CD],
    ['CCI가 +100 위면 매수', 'cci(20) > 100', '0'],
    ['(20일선 위 또는 RSI 30 아래) 그리고 양봉이면 매수', `(${UP} or ${R}) and close > open`, 'close < open'],
    // 기울기·부호
    ['20일선이 우상향하고 종가가 20일선 위면 매수', `${S20} > ref(${S20}, 1) and ${UP}`, `${S20} < ref(${S20}, 1)`],
    ['MACD가 양수면 매수', 'macd() > 0', 'macd() < 0'],
    ['MACD가 음수일 때 골든크로스면 매수', `macd() < 0 and ${MG}`, MD],
    ['MACD 0선 아래 골든크로스면 매수', `macd() < 0 and ${MG}`, MD],
    ['MACD가 상승하면 매수', 'macd() > ref(macd(), 1)', 'macd() < ref(macd(), 1)'],
    ['MACD 히스토그램이 양수로 전환하면 매수', 'cross(macdhist(), 0)', 'crossdown(macdhist(), 0)'],
    // 시가·고가·저가가 주어
    ['시가가 전일 종가보다 높으면 매수', 'open > ref(close, 1)', '0'],
    ['어제 종가 위로 시작하면 매수', 'open > ref(close, 1)', '0'],
    ['시가가 전일 종가보다 높고 종가가 5일선 위면 매수', `open > ref(close, 1) and close > ${S5}`, `close < ${S5}`],
    ['시가 대비 3% 오르면 매수', 'close > 1.03 * open', 'close < 1.03 * open'],
    ['저가가 20일선에 닿으면 매수', `low <= ${S20}`, '0'],
    ['RSI 30 아래면 매수, 고가가 볼린저 상단을 넘으면 매도', R, `high > ${BU}`],
    // 볼린저, 배열
    ['볼린저 하단 위면 매수', `close > ${BL}`, `close < ${BL}`],
    ['볼린저 상단과 하단 사이면 매수', `close > ${BL} and close < ${BU}`, '0'],
    ['볼린저 하단 이탈 후 재진입하면 매수', `cross(close, ${BL})`, `close > ${BM}`],
    ['RSI 30 아래면 사고 볼린저 상단 아래로 내려가면 판다', R, `crossdown(close, ${BU})`],
    ['RSI 30 아래면 매수, 정배열이 깨지면 매도', R, `not (${ARR})`],
    ['RSI 30 아래면 매수, 정배열이 사라지면 매도', R, `not (${ARR})`],
    // 조건으로 하는 손절, 일반 말 "정리"
    ['RSI 30 아래면 매수, 20일선 이탈하면 손절', R, CD],
    ['20일선 돌파하면 매수, 이탈하면 손절', CU, CD],
    ['이평선이 정리되고 20일선 위면 매수', UP, DN, {}, ['이평선이 정리']],
    // 기한은 식이 될 수 없다
    [`RSI 30 아래면 사고 ${LATE}면 판다`, R, '0', {}, [LATE]],
    ['RSI 30 아래면 매수, 10일 안에 못 오르면 매도', R, '0', {}, ['10일 안에 못 오르']],
    // 터치·반등·근처·과매도 탈출·VWAP
    ['20일선 터치하면 매수', `low <= ${S20} and high >= ${S20}`, '0'],
    ['20일선 지지받으면 매수', `low <= ${S20} and ${UP}`, DN],
    ['20일선 근처에서 매수', `abs(close / ${S20} - 1) <= 0.01`, '0'],
    ['RSI 과매도 탈출하면 매수', 'cross(rsi(14), 30)', '0'],
    ['RSI가 70 넘으면 매도 VWAP 위면 매수', 'close > vwap()', R7],
    // 지수이동평균
    ['종가가 60일 지수이동평균 위면 매수', 'close > ema(close, 60)', 'close < ema(close, 60)'],
    ['5일 지수이동평균이 20일선을 상향 돌파하면 매수', `cross(ema(close, 5), ${S20})`, `crossdown(ema(close, 5), ${S20})`],
    // "기준의 몇 %"는 그 값이고, "몇 % 높으면·떨어지면"은 폭이다. 어느 쪽인지 모르면 묻는다
    ['20일선의 95% 아래면 매수', `close < 0.95 * ${S20}`, `close > 0.95 * ${S20}`],
    ['20일선의 120% 이상이면 매도', '0', `close >= 1.2 * ${S20}`],
    ['20일선의 110%를 돌파하면 매수', `cross(close, 1.1 * ${S20})`, `crossdown(close, 1.1 * ${S20})`],
    ['20일선 95%까지 떨어지면 매수', `close < 0.95 * ${S20}`, `close > 0.95 * ${S20}`],
    ['20일선의 5% 위면 매수', `close > 1.05 * ${S20}`, `close < 1.05 * ${S20}`],
    ['20일선보다 60% 이상 높으면 매도', '0', `close >= 1.6 * ${S20}`],
    ['52주 최고가의 80% 아래로 떨어지면 매수', 'close < 0.8 * highest(high, 252)', 'close > 0.8 * highest(high, 252)'],
    ['52주 최고가의 90% 이상이면 매수', 'close >= 0.9 * highest(high, 252)', 'close < 0.9 * highest(high, 252)'],
    ['52주 최고가 대비 60% 이상 하락하면 매수', 'close <= 0.4 * highest(high, 252)', 'close > 0.4 * highest(high, 252)'],
    ['52주 최저가의 150% 위면 매도', '0', 'close > 1.5 * lowest(low, 252)'],
    ['52주 저점 대비 80% 위면 매도', '0', 'close > 1.8 * lowest(low, 252)'],
    ['종가가 시가의 102% 이상이면 매수', 'close >= 1.02 * open', 'close < 1.02 * open'],
    ['전일 종가의 95% 이하면 매수', 'close <= 0.95 * ref(close, 1)', 'close > 0.95 * ref(close, 1)'],
    ['RSI 30 아래면 사고 매수가의 120% 되면 매도', R, '0', { take: 20 }],
    ['RSI 30 아래면 사고 산 값의 110% 이상이면 매도', R, '0', { take: 10 }],
    ['RSI 30 아래면 사고 매수가의 95% 아래로 내려가면 매도', R, '0', { stop: 5 }],
    ['RSI 30 아래면 사고 매수가 대비 10% 이상이면 익절', R, '0', { take: 10 }],
    ['RSI 30 아래면 사고 매수가 대비 90% 이하면 손절', R, '0', {}, ['매수가 대비 90% 이하']],
    ['RSI 30 아래면 매수, 20일선 대비 95% 아래면 매도', R, '0', {}, ['20일선 대비 95% 아래']],
    // "얼마 높으면"의 금액도 폭이다. 견주는 값이 아니다
    ['20일선보다 1만원 이상 높으면 매도', '0', `close >= ${S20} + 10000`],
    ['종가가 20일선보다 5천원 이상 낮으면 매수', `close <= ${S20} - 5000`, `close > ${S20} - 5000`],
    ['전일 종가보다 1000원 오르면 매수', 'close > ref(close, 1) + 1000', 'close < ref(close, 1) + 1000'],
    ['52주 최고가보다 2만원 낮으면 매수', 'close < highest(high, 252) - 20000', 'close > highest(high, 252) - 20000'],
    ['종가가 5만원보다 높으면 매수', 'close > 50000', 'close < 50000'],
    // 어제의 상태. "어제 거래량의 2배"는 견주는 값이다
    ['전날 음봉이고 오늘 양봉이면 매수', 'ref(close, 1) < ref(open, 1) and close > open', 'close < open'],
    ['어제 RSI가 30 아래였고 오늘 RSI가 30 위면 매수', 'ref(rsi(14), 1) < 30 and rsi(14) > 30', '0'],
    ['어제 거래량이 평균의 2배였고 오늘 양봉이면 매수', `ref(volume, 1) > ref(2 * ${V20}, 1) and close > open`, 'close < open'],
    ['이틀 전 장대양봉이고 종가가 20일선 위면 매수', `ref((close - open) > atr(14), 2) and ${UP}`, DN],
    ['어제 MACD가 골든크로스였으면 매수', `ref(${MG}, 1)`, '0'],
    ['어제 종가가 20일선 위였고 오늘 종가가 20일선 아래면 매도', '0', `ref(close, 1) > ref(${S20}, 1) and ${DN}`],
    ['어제 5일선이 20일선 위면 매수', `ref(${S5}, 1) > ref(${S20}, 1)`, '0'],
    ['어제 종가가 시가보다 높으면 매수', 'ref(close, 1) > ref(open, 1)', '0'],
    ['어제 종가보다 시가가 높으면 매수', 'open > ref(close, 1)', '0'],
    ['어제 종가가 오늘 시가보다 높으면 매수', 'ref(close, 1) > open', 'ref(close, 1) < open'],
    ['어제 20일선을 돌파했으면 매수', `ref(cross(close, ${S20}), 1)`, '0'],
    ['전일 거래량의 2배면 매수', 'volume > 2 * ref(volume, 1)', '0'],
    ['RSI 30 아래면 매수, 어제 거래량이 오늘보다 많으면 매도', R, '0', {}, ['어제 거래량이 오늘보다 많']],
    // 기간을 나란히 적은 배열
    ['5, 20, 60 정배열이면 매수', `${S5} > ${S20} and ${S20} > ${S60}`, `${S5} < ${S20}`],
    ['5-20-60 정배열이면 매수', `${S5} > ${S20} and ${S20} > ${S60}`, `${S5} < ${S20}`],
    ['5 20 60 역배열이면 매도', '0', `${S5} < ${S20} and ${S20} < ${S60}`],
    ['20일선이 상승 중이고 종가가 20일선 위면 매수', `${S20} > ref(${S20}, 1) and ${UP}`, `${S20} < ref(${S20}, 1)`],
    // "아니면 매도"는 사는 조건이 거짓일 때다
    ['20일선 위면 매수 아니면 매도', UP, 'close <= sma(close, 20)'],
    ['20일선 위면 매수, 아니면 매도', UP, 'close <= sma(close, 20)'],
    ['20일선 아래면 매도 아니면 매수', 'close >= sma(close, 20)', DN],
    ['골든크로스면 매수, 아니면 매도', `cross(${S20}, ${S60})`, `${S20} <= ${S60}`],
    ['20일선 위고 RSI 50 위면 매수, 그렇지 않으면 매도', `${UP} and rsi(14) > 50`, `not (${UP} and rsi(14) > 50)`],
    ['20일선 위고 RSI 50 위면 매수, 하나라도 깨지면 매도', `${UP} and rsi(14) > 50`, `not (${UP} and rsi(14) > 50)`],
    ['20일선 위면 매수 아니면 RSI 70 위면 매도', UP, 'rsi(14) > 70'],
    ['3일 연속 하나라도 음봉이면 매수', 'close < open and ref(close, 1) < ref(open, 1) and ref(close, 2) < ref(open, 2)', '0', {}, ['하나라도']],
    // "사는 조건: …, 파는 조건: …"
    ['사는 조건: RSI 30 아래, 파는 조건: RSI 70 위', R, 'rsi(14) > 70'],
    ['사는 시점은 RSI 30 아래일 때', R, '0'],
    // 이어받는 값: 볼린저는 다른 조건을 지나도 기억하고, 못 읽은 조건을 건너뛰어 엉뚱한 값을 잇지 않는다
    ['볼린저 밴드 상단을 뚫고 거래량이 두 배면 매수, 중심선 아래로 내려오면 매도', `close > bbupper(20, 2) and volume > 2 * ${V20}`, 'crossdown(close, bbmid(20))'],
    ['RSI가 30 아래로 내려갔다가 다시 올라오면 사고, RSI가 70을 찍고 내려오면 판다', 'cross(rsi(14), 30)', 'crossdown(rsi(14), 70)'],
    ['RSI 30 찍으면 사고 70 찍으면 판다', R, 'rsi(14) > 70'],
    ['RSI 30 아래면 사고, RSI가 이평선 위였다가 내려오면 판다', R, '0', {}, ['RSI가 이평선 위', '내려오']],
    // 고점·저점·앞 봉 값에 닿음, 근처
    ['52주 최고가 근처면 매수', 'close > 0.99 * highest(high, 252)', 'close < 0.99 * highest(high, 252)'],
    ['20일 고점 터치하면 매도', '0', 'high >= ref(highest(high, 20), 1)'],
    ['20일 저점 지지받으면 매수', 'low <= ref(lowest(low, 20), 1) and close > ref(lowest(low, 20), 1)', 'close < ref(lowest(low, 20), 1)'],
    ['전일 저가 터치하면 매수', 'low <= ref(low, 1) and high >= ref(low, 1)', '0'],
    ['전일 종가 근처면 매수', 'abs(close / ref(close, 1) - 1) <= 0.01', '0'],
    // 영어 이름, 스토캐스틱의 K·D
    ['RSI<30 and close>sma200 매수', `${R} and close > sma(close, 200)`, 'close < sma(close, 200)'],
    ['volume이 평균의 2배면 매수', `volume > 2 * ${V20}`, '0'],
    ['스토캐스틱 K가 D를 상향돌파하면 매수', 'cross(stochk(), stochd())', 'crossdown(stochk(), stochd())'],
    ['스토캐스틱 K 20 이하 매수 80 이상 매도', 'stochk() <= 20', 'stochk() >= 80'],
    ['CCI -100 아래서 매수 +100 위에서 매도', 'cci(20) < -100', 'cci(20) > 100'],
    ['금요일마다 사고 월요일마다 판다', 'dayofweek() == 5', 'dayofweek() == 1'],
    // "깨지 않"의 지는 깨지(다)가 아니라 부정의 것이다
    ['20일선을 깨지 않으면 매수', 'close >= sma(close, 20)', DN],
    ['RSI가 30을 깨지 않으면 매수', 'rsi(14) >= 30', R],
    ['전일 저가를 깨지 않으면 매수', 'close >= ref(low, 1)', 'close < ref(low, 1)'],
    ['볼린저 하단을 깨지 않으면 매수', `close >= ${BL}`, `close < ${BL}`],
    ['60일선을 깨지 않고 양봉이면 매수', `close >= ${S60} and close > open`, `close < ${S60}`],
    ['20일선 깨지 않으면 매수하고 깨지면 매도', 'close >= sma(close, 20)', CD],
    ['20일선 안깨지면 매수', 'close >= sma(close, 20)', DN],
    ['20일선이 깨지는 마감이면 매도', '0', CD],
    ['RSI가 30을 밑돌면 매수', R, '0'],
    ['RSI가 30을 밑돌고 종가가 전일보다 높으면 매수', `${R} and close > ref(close, 1)`, '0'],
    ['RSI가 30 밑으로 가면 매수', 'crossdown(rsi(14), 30)', '0'],
    ['20일선 아래로 가면 매도, 위로 가면 매수', CU, CD],
    ['종가가 20일선 밑으로 안 가면 매수', 'close >= sma(close, 20)', DN],
    // "5일 이상 보유"는 5일이 되기 전에 팔지 않는 것이지 5일이 되면 파는 것이 아니다
    ['RSI 30 아래면 매수, 5일 이상 보유 후 RSI 70 위면 매도', R, R7, {}, ['5일 이상']],
    ['RSI 30 아래면 매수, 10봉 이상 보유하고 매도', R, '0', {}, ['10봉 이상']],
    ['RSI 30 아래면 매수, 5일 넘게 보유', R, '0', {}, ['5일 넘게']],
    ['RSI 30 아래면 매수, 한 주 이상 보유', R, '0', {}, ['한 주 이상']],
    ['RSI 30 아래면 매수, 5일 보유 후 RSI 70 위면 매도', R, R7, {}, ['5일']],
    ['RSI 30 아래면 매수, 최대 5일 보유하고 RSI 70 위면 매도', R, R7, { maxHold: 5 }],
    ['RSI 30 아래면 매수, 5일 이상 보유했으면 매도', R, '0', { maxHold: 5 }],
    ['RSI 30 아래면 매수, 10일 이상 지나면 매도', R, '0', { maxHold: 10 }],
    ['RSI 30 아래면 매수, 10일 지나도 5% 못 오르면 매도', R, '0', {}, ['10일 지나도 5% 못 오르']],
    ['RSI 30 아래면 매수, 5일 지나도 안 오르면 매도', R, '0', {}, ['5일 지나도 안 오르']],
    ['RSI 30 아래면 매수, 10일 동안 5% 못 오르면 매도', R, '0', {}, ['10일 동안 5% 못 오르']],
    ['RSI 30 아래면 매수, 10일 지나고 5% 오르면 매도', R, '0', {}, ['10일 지나고 5% 오르']],
    ['RSI 30 아래면 매수, 10일 지나면 매도', R, '0', { maxHold: 10 }],
    ['거래량이 계속 늘면 매수', 'volume > ref(volume, 1)', '0', {}, ['계속']],
    // 앞에 적은 기간·기준·퍼센트는 뒤의 짝에도 걸린다
    ['RSI 30 아래면 매수, 하루에 5% 오르거나 3% 내리면 매도', R, 'pct(close, 1) > 5 or pct(close, 1) < -3'],
    ['RSI 30 아래면 매수, 하루에 5% 내리거나 10% 오르면 매도', R, 'pct(close, 1) < -5 or pct(close, 1) > 10'],
    ['RSI 30 아래면 매수, 전일 대비 5% 오르거나 3% 내리면 매도', R, 'pct(close, 1) > 5 or pct(close, 1) < -3'],
    ['RSI 30 아래면 매수, 5일 동안 10% 오르거나 5% 내리면 매도', R, 'pct(close, 5) > 10 or pct(close, 5) < -5'],
    ['5일 동안 10% 오르거나 5% 내리면 매수', 'pct(close, 5) > 10 or pct(close, 5) < -5', '0'],
    ['20일선보다 5% 높거나 3% 낮으면 매도', '0', `close > 1.05 * ${S20} or close < 0.97 * ${S20}`],
    ['20일선보다 5% 이상 높거나 낮으면 매도', '0', `close >= 1.05 * ${S20} or close <= 0.95 * ${S20}`],
    ['RSI 30 아래면 매수, 5% 오르거나 내리면 매도', R, '0', { take: 5, stop: 5 }],
    ['RSI 30 아래면 매수, 산 값보다 10% 오르거나 5% 내리면 매도', R, '0', { take: 10, stop: 5 }],
    ['RSI 30 아래면 매수, 고점 대비 5% 빠지거나 10% 오르면 매도', R, '0', { trail: 5, take: 10 }],
    ['RSI 30 아래면 매수, 하루에 5% 오르면 매도, 3% 내리면 손절', R, 'pct(close, 1) > 5', { stop: 3 }],
    // 당일·오늘은 그날의 움직임이다
    ['RSI 30 아래면 매수, 당일 5% 오르면 매도', R, 'pct(close, 1) > 5'],
    ['RSI 30 아래면 매수, 오늘 5% 오르거나 3% 내리면 매도', R, 'pct(close, 1) > 5 or pct(close, 1) < -3'],
    ['RSI 30 아래면 매수, 당일 3% 빠지면 손절', R, 'pct(close, 1) < -3'],
    ['RSI 30 아래면 매수, 당일 고점 대비 5% 빠지면 매도', R, 'close < 0.95 * high'],
    // "…했다가 …하면"의 뒤를 못 읽으면 앞도 넣지 않는다
    ['20일선 아래로 내려갔다가 3일 안에 회복하면 매수', null],
    ['20일선을 이탈했다가 며칠 안에 회복하면 매수', null],
    ['RSI 30 아래면 매수, RSI가 70 위로 올라갔다가 힘이 빠지면 매도', R, '0', {}, ['RSI가 70 위로 올라갔', '힘이 빠지']],
    ['양봉이고 20일선 위로 올라갔다가 눌림목이면 매수', 'close > open', 'close < open', {}, ['20일선 위로 올라갔', '눌림목']],
    ['RSI 30 아래면 매수, 하루에 5% 내렸다가 올라오면 매도', R, '0', {}, ['하루에 5% 내렸', '올라오']],
    // 사고파는 말 바로 뒤의 "못·안·그렇지 않으면"은 다음 조건의 것이다
    ['20일선 넘으면 매수 못 넘으면 매도', UP, 'close <= sma(close, 20)'],
    ['RSI 70 위면 매도 그렇지 않으면 RSI 30 아래면 매수', R, R7],
    ['RSI 70 위면 매수 안 한다, 20일선 위면 매수', `(${UP}) and not (rsi(14) > 70)`, DN],
    ['RSI 30 아래면 매수, RSI 70 위면 매도, 20일선 위면 보유 아니면 매도', R, `${R7} or close <= sma(close, 20)`],
    // "…면 보유, 아니면 매도"
    ['RSI 50 위면 보유 아니면 매도', 'rsi(14) > 50', 'rsi(14) <= 50'],
    ['RSI 50 위면 보유, 아니면 매도', 'rsi(14) > 50', 'rsi(14) <= 50'],
    ['RSI 50 위면 보유하고 아니면 전량 매도', 'rsi(14) > 50', 'rsi(14) <= 50'],
    ['RSI 50 위면 매수하고 아니면 매도', 'rsi(14) > 50', 'rsi(14) <= 50'],
    ['6개월 수익률이 0%보다 크면 보유 아니면 매도', 'pct(close, 126) > 0', 'pct(close, 126) <= 0'],
    ['거래량이 어제보다 많으면 보유 아니면 매도', 'volume > ref(volume, 1)', 'volume <= ref(volume, 1)'],
    ['RSI 30 아래면 매수, 20일선 위면 계속 보유, 아니면 매도', R, 'close <= sma(close, 20)'],
    ['20일선 위면 매수, RSI 50 보유, 아니면 매도', UP, '0', {}, ['RSI 50', '아니면 매도']],
    ['RSI 30 아래면 매수하고 오르면 팔기', R, '0', {}, ['오르']],
    // "1000원 오르면"은 1000원을 넘는 것이 아니라 1000원만큼 오르는 것이다
    ['RSI 30 아래면 사고 1000원 오르면 판다', R, '0', {}, ['1000원 오르']],
    ['RSI 30 아래면 매수, 하루에 1000원 넘게 떨어지면 매도', R, 'close < ref(close, 1) - 1000'],
    ['종가가 1000원 이상 오르면 매수', 'close >= ref(close, 1) + 1000', '0'],
    ['주가가 2만원 빠지면 매수', 'close < ref(close, 1) - 20000', '0'],
    ['주가가 3달러 오르면 매수', 'close > ref(close, 1) + 3', '0'],
    ['주가가 7만원 이하로 떨어지면 매수', 'crossdown(close, 70000)', 'cross(close, 70000)'],
    ['RSI가 10 이상 오르면 매수', null],
    ['RSI가 70 이상 오르면 매도', '0', 'cross(rsi(14), 70)'],
    ['RSI 50만 30 아래면 매수', null], ['20일선과 종가가 1000원 매수', null],
    ['거래량이 2배 줄면 매수', `volume < 0.5 * ${V20}`, '0'],
    ['거래량이 전일보다 4배 줄면 매수', 'volume < 0.25 * ref(volume, 1)', '0'],
    ['거래량이 평균보다 2배 적으면 매수', `volume < 0.5 * ${V20}`, '0'],
    ['거래량이 평균의 2배보다 적으면 매수', `volume < 2 * ${V20}`, '0'],
    // "5일 전보다"는 말하고 있는 그 선·지표의 5일 전 값이다
    ['20일선이 5일 전보다 높으면 매수', `${S20} > ref(${S20}, 5)`, '0'],
    ['20일선이 10일 전보다 낮으면 매도', '0', `${S20} < ref(${S20}, 10)`],
    ['20일선과 60일선이 5일 전보다 높으면 매수', `${S20} > ref(${S20}, 5) and ${S60} > ref(${S60}, 5)`, '0'],
    ['고가가 어제보다 높으면 매수', 'high > ref(high, 1)', '0'],
    ['RSI가 5일 전보다 높으면 매수', 'rsi(14) > ref(rsi(14), 5)', '0'],
    ['MACD 히스토그램이 어제보다 커지면 매수', 'macdhist() > ref(macdhist(), 1)', '0'],
    // 연속 뒤에 반대 조건이 오면 연속은 앞 봉까지다(같은 봉에서 음봉이면서 양봉일 수 없다)
    ['2일 연속 음봉 뒤 양봉이면 매수', 'ref(close, 1) < ref(open, 1) and ref(close, 2) < ref(open, 2) and close > open', 'close < open'],
    ['2일 이상 연속 상승하면 매도', '0', 'close > ref(close, 1) and ref(close, 1) > ref(close, 2)'],
    // 어제의 등락은 앞 봉의 것이다. "어제보다·전일 대비"는 지금 봉의 등락이다
    ['어제 하락하고 오늘 상승하면 매수', `${Y1} and ${TU}`, '0'],
    ['어제 빠지고 오늘 오르면 매수', `${Y1} and ${TU}`, '0'],
    ['전일 하락했고 오늘 양봉이면 매수', `${Y1} and close > open`, 'close < open'],
    ['전날 3% 넘게 빠졌으면 매수', 'ref(pct(close, 1), 1) < -3', '0'],
    ['어제 10% 넘게 급락했으면 매수', 'ref(pct(close, 1), 1) < -10', '0'],
    ['어제 급락했으면 매수', Y1, '0'],
    ['어제 종가가 5% 이상 올랐으면 매수', 'ref(pct(close, 1), 1) >= 5', '0'],
    ['그제 하락하고 어제 하락하고 오늘 상승하면 매수', `ref(close, 2) < ref(close, 3) and ${Y1} and ${TU}`, '0'],
    ['이틀 전 5% 넘게 급등했고 어제 하락했으면 매수', `ref(pct(close, 1), 2) > 5 and ${Y1}`, '0'],
    ['어제 하락 오늘 상승하면 매수', `${Y1} and ${TU}`, '0'],
    ['어제 하락했다가 오늘 오르면 매수', `${Y1} and ${TU}`, '0'],
    ['어제 5% 넘게 급락하고 오늘 반등하면 매수', `ref(pct(close, 1), 1) < -5 and ${TU}`, '0'],
    ['어제 오르지 않았고 오늘 양봉이면 매수', 'ref(close, 1) <= ref(close, 2) and close > open', 'close < open'],
    ['RSI 30 아래면 매수, 어제 5% 올랐으면 매도', R, 'ref(pct(close, 1), 1) > 5'],
    ['RSI 30 아래면 매수, 전날 5% 이상 올랐고 오늘 3% 이상 빠지면 매도', R, 'ref(pct(close, 1), 1) >= 5 and pct(close, 1) <= -3'],
    ['어제 3% 이상 5% 이하 상승했으면 매수', 'ref(pct(close, 1), 1) >= 3 and ref(pct(close, 1), 1) <= 5', '0'],
    ['어제까지 3일 연속 하락하고 오늘 상승하면 매수', `${Y1} and ref(close, 2) < ref(close, 3) and ref(close, 3) < ref(close, 4) and ${TU}`, '0'],
    ['어제 볼린저 하단 아래였고 오늘 양봉이면 매수', `ref(close, 1) < ref(${BL}, 1) and close > open`, 'close < open'],
    ['어제 오늘 하락하면 매수', `${TD} and ${Y1}`, '0'],
    ['어제보다 하락하면 매수', TD, '0'], ['전일 대비 3% 하락하면 매수', 'pct(close, 1) < -3', '0'],
    // 끝난 조건 둘을 잇는 "이나·나"는 또는이다. "-고·-면"보다 먼저 묶인다
    ['20일선 이탈이나 RSI 70 이상이면 매도', '0', `${CD} or rsi(14) >= 70`],
    ['MACD 데드크로스나 20일선 이탈 시 매도', '0', `${MD} or ${CD}`],
    ['음봉이나 5일선 아래면 매도', '0', `close < open or close < ${S5}`],
    ['RSI 30 아래나 MACD 골든크로스면 매수', `${R} or ${MG}`, MD],
    ['데드크로스나 RSI 70 이상이나 5일선 이탈이면 매도', '0', `${DC} or rsi(14) >= 70 or crossdown(close, ${S5})`],
    ['20일선 이탈이나, RSI 70 이상이면 매도', '0', `${CD} or rsi(14) >= 70`],
    ['RSI 70 위일 때나 20일선 이탈할 때 매도', '0', `${R7} or ${CD}`],
    ['20일 신고가나 거래량 급증이면 매수', `close > ref(highest(high, 20), 1) or volume > 2 * ${V20}`, 'close < ref(lowest(low, 10), 1)'],
    ['RSI 30 아래면 매수, 20일선 이탈이나 5% 하락 시 매도', R, CD, { stop: 5 }],
    ['RSI 30 아래면 매수, 10% 상승이나 5% 하락 시 매도', R, '0', { take: 10, stop: 5 }],
    ['양봉이고 RSI 30 아래나 MACD 골든크로스면 매수', `close > open and (${R} or ${MG})`, 'close < open'],
    ['RSI 30 아래나 20일선 위이고 양봉이면 매수', `(${R} or ${UP}) and close > open`, 'close < open'],
    ['금요일이나 음봉이 아니면 20일선 위에서 매수', `not (dayofweek() == 5 or close < open) and ${UP}`, 'dayofweek() == 5 or close < open'],
    ['RSI 30 이하이나 20일선 위면 매수', `rsi(14) <= 30 and ${UP}`, DN], ['20일선을 돌파했으나 거래량이 줄면 매도', '0', `${CU} and volume < ref(volume, 1)`],   // "그렇지만"
    ['월요일이나 화요일이고 20일선 위면 매수', `(dayofweek() == 1 or dayofweek() == 2) and ${UP}`, DN], ['거래량이 평균의 3배나 되면 매수', `volume > 3 * ${V20}`, '0'],
    ['RSI가 70이나 80 이상이면 매도', null],
    // "…만 아니면": 그 경우만 빼고
    ['역배열만 아니면 RSI 30 아래에서 매수', `not (${RARR}) and ${R}`, '0'],
    ['금요일만 아니면 20일선 위에서 매수', `${NF} and ${UP}`, DN],
    ['RSI 과매수만 아니면 20일선 돌파에 매수', `rsi(14) <= 70 and ${CU}`, CD],
    ['갭하락만 아니면 양봉에 매수', 'not (open < ref(low, 1)) and close > open', 'close < open'],
    ['데드크로스만 아니면 RSI 30 아래에서 매수', `${S20} >= ${S60} and ${R}`, '0'],
    ['역배열이나 음봉만 아니면 RSI 30 아래에서 매수', `not ((${RARR}) or close < open) and ${R}`, '0'],
    ['역배열 또는 음봉만 아니면 RSI 30 아래에서 매수', `not ((${RARR}) or close < open) and ${R}`, '0'],
    ['금요일만 아니면 20일선 위거나 RSI 30 아래일 때 매수', `(${NF} and ${UP}) or (${R} and ${NF})`, DN],
    ['RSI 30 아래면 매수, 정배열만 아니면 RSI 70 위에서 매도', R, `not (${ARR}) and ${R7}`],
    ['3일 연속 음봉만 아니면 20일선 위에서 매수', `not (close < open and ref(close, 1) < ref(open, 1) and ref(close, 2) < ref(open, 2)) and ${UP}`, DN],
    ['20일선 위이고 역배열만 아니면 매수', `${UP} and not (${RARR})`, DN], ['5일선 이탈 아니면 RSI 70 위면 매도', '0', `crossdown(close, ${S5}) or ${R7}`],
    // 나란히 적은 두 이동평균의 골든·데드크로스는 적은 순서와 상관없다. 조사가 주어를 밝히면 그대로다
    ['20일선과 5일선이 골든크로스면 매수 데드크로스면 매도', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['60일선과 20일선 데드크로스면 매도', '0', DC],
    ['20일선, 5일선 골든크로스면 매수', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['20일선이 5일선과 골든크로스하면 매수', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['20일 5일 골든크로스면 매수', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['EMA 26과 EMA 12가 골든크로스하면 매수', 'cross(ema(close, 12), ema(close, 26))', 'crossdown(ema(close, 12), ema(close, 26))'],
    ['20주선과 5일선이 골든크로스하면 매수', `cross(${S5}, sma(close, 100))`, `crossdown(${S5}, sma(close, 100))`],
    ['20일선을 5일선이 골든크로스하면 매수', `cross(${S5}, ${S20})`, `crossdown(${S5}, ${S20})`],
    ['20일선이 5일선을 골든크로스하면 매수', `cross(${S20}, ${S5})`, `crossdown(${S20}, ${S5})`],
    // 빼고·제외하고·말고·피하고. 무엇을 빼는지 다 알아듣지 못하면 그 조건을 넣지 않는다
    ['금요일 빼고 20일선 위면 매수', `${NF} and ${UP}`, DN],
    ['RSI 70 이상은 제외하고 20일선 위면 매수', `rsi(14) < 70 and ${UP}`, DN],
    ['금요일 말고 20일선 위에서 매수', `${NF} and ${UP}`, DN],
    ['역배열 제외, RSI 30 아래면 매수', `not (${RARR}) and ${R}`, '0'],
    ['역배열은 피하고 RSI 30 아래에서 매수', `not (${RARR}) and ${R}`, '0'],
    ['음봉은 빼고 20일선 위면 매수', `close >= open and ${UP}`, DN],
    ['역배열일 때는 빼고 RSI 30 아래면 매수', `not (${RARR}) and ${R}`, '0'],
    ['음봉과 금요일은 빼고 20일선 위면 매수', `not (close < open or dayofweek() == 5) and ${UP}`, DN],
    ['20일선 위이고 금요일은 제외하고 매수', `${UP} and ${NF}`, DN],
    ['어제 하락한 날은 빼고 20일선 위면 매수', `ref(close, 1) >= ref(close, 2) and ${UP}`, DN],
    ['RSI 30 아래면 매수, 금요일은 제외하고 RSI 70 위면 매도', R, `${NF} and ${R7}`],
    ['20일선 위에서 매수, 단 RSI 70 이상은 제외', `(${UP}) and not (rsi(14) >= 70)`, DN],
    ['RSI 30 아래면 매수, 금요일 제외, RSI 70 위면 매도', `(${R}) and not (dayofweek() == 5)`, R7],
    ['RSI 30 아래면 매수, RSI 70 위면 매도, 금요일은 제외', R, R7, {}, ['금요일은 제외']],
    ['배당락일은 제외하고 20일선 위면 매수', UP, DN, {}, ['배당락일은 제외하고']],
    ['우선주 양봉은 빼고 20일선 위면 매수', UP, DN, {}, ['우선주 양봉은 빼고']],
    ['음봉이고 거래량이 2배인 날은 제외하고 20일선 위면 매수', UP, DN, {}, ['음봉이고 거래량이 2배인 날은 제외하고']],
    ['역배열, 음봉 제외하고 20일선 위면 매수', UP, DN, {}, ['역배열, 음봉 제외하고']], ['역배열 제외, 음봉 제외하고 20일선 위면 매수', `not (${RARR}) and close >= open and ${UP}`, DN],
    ['20일선 위, 금요일 제외하고 매수', `${UP} and ${NF}`, DN], ['월요일, 금요일 제외하고 20일선 위면 매수', `not (dayofweek() == 1 or dayofweek() == 5) and ${UP}`, DN],
    ['양봉 외에 거래량이 늘면 매수', 'volume > ref(volume, 1)', '0', {}, ['양봉 외에']], ['금요일 금지, 20일선 위면 매수', UP, DN, {}, ['금요일 금지']],
    // "N일 동안·N일간·N일 내리"는 이어진 봉 수다. 바로 붙은 "3일 RSI"와 "14일 동안의 RSI"만 지표의 기간이다
    ['3일 동안 RSI가 30 아래면 매수', R3, '0'], ['3일간 RSI가 30 아래면 매수', R3, '0'], ['RSI가 3일 동안 30 아래면 매수', R3, '0'], ['RSI가 3일 내리 30 아래면 매수', R3, '0'],
    ['3일 RSI가 30 아래면 매수', 'rsi(3) < 30', '0'], ['최근 3일 RSI가 30 아래면 매수', 'rsi(3) < 30', '0'], ['14일 동안의 RSI가 30 아래면 매수', R, '0'],
    ['2일 동안 스토캐스틱이 20 아래면 매수', 'stochk() < 20 and ref(stochk(), 1) < 20', '0'],
    ['2일 동안 20일선 위면 매수', `${UP} and ref(close, 1) > ref(${S20}, 1)`, DN],
    ['3일 동안 RSI가 30 아래로 내려가면 매수', 'crossdown(rsi(14), 30)', '0', {}, ['3일']],
    ['30일 동안 RSI가 50 위면 매수', null],
    ['3일 내리 하락하면 매수', `${TD} and ${Y1} and ref(close, 2) < ref(close, 3)`, '0'], ['3일 내리 떨어지면 매수', `${TD} and ${Y1} and ref(close, 2) < ref(close, 3)`, '0'],
    ['3일 내리 오르면 매도', '0', 'close > ref(close, 1) and ref(close, 1) > ref(close, 2) and ref(close, 2) > ref(close, 3)'],
    ['2일 내리 음봉이면 매수', 'close < open and ref(close, 1) < ref(open, 1)', '0'],
    ['3일 내리면 매수', 'pct(close, 3) < 0', '0'], ['5일 동안 10% 오르면 매수', 'pct(close, 5) > 10', '0'], ['RSI 30 아래면 매수, 5일 동안 보유', R, '0', { maxHold: 5 }],
    // 목표 몇 %는 익절이다. 목표 가격은 넣을 설정이 없다
    ['RSI 30 아래면 매수, 목표 10%', R, '0', { take: 10 }], ['RSI 30 아래면 매수, 목표가 10%, 손절 5%', R, '0', { take: 10, stop: 5 }], ['RSI 30 아래면 매수, 목표 수익률 10%', R, '0', { take: 10 }],
    ['RSI 30 아래면 매수, 수익률이 10%에 도달하면 매도', R, '0', { take: 10 }], ['RSI 30 아래면 매수, 목표 수익률 10%에 도달하면 매도', R, '0', { take: 10 }],
    ['RSI 30 아래면 매수, 목표가 8만원', R, '0', {}, ['목표가 8만원']], ['RSI 30 아래면 매수, 등락률이 10%에 도달하면 매도', R, '0', {}, ['등락률이 10%에 도달']],
    // 모르는 말은 그대로 돌려준다
    ['RSI 30 아래면 매수, 거래량 없이 오르면 매도', R, '0', {}, ['거래량 없이 오르']],
    ['SK가 20일선 위면 매수', null],
    ['RSI 30에 사고 20일선 아래면 판다', '0', DN, {}, ['RSI 30']],
    ['RSI 70 위면 매도 5%', '0', R7, {}, ['5%']],
    ['20일선 위에서 눌렸을 때 매수', UP, DN, {}, ['눌렸']],
    ['RSI가 30 아래이고 외국인이 순매수하면 매수', R, '0', {}, ['외국인이 순매수']],
    ['RSI 30 MACD 골든크로스면 매수', MG, MD, {}, ['RSI 30']],
    ['RSI 30 매수', null], ['코스피가 20일선 위면 매수', null], ['3일 안에 안 오르면 팔아', null], ['3일 연속 골든크로스면 매수', null], ['상승세가 사라지면 매도', null], ['눌림목 매수', null], ['고가 돌파하면 매수', null],
  ];
  check('흔히 쓰는 문장이 120개 이상', T.length >= 120, String(T.length));
  for (const [text, entry, exit, opts = {}, miss = []] of T) {
    const r = parseSentence(text);
    if (entry === null || !r) { check(text, entry === null && !r, r ? `→ ${r.entry} / ${r.exit}` : '→ null'); continue; }
    check(`${text} · 진입`, r.entry === entry && runs(r.entry), `→ ${r.entry}  (기대 ${entry})`);
    check(`${text} · 청산`, r.exit === exit && runs(r.exit), `→ ${r.exit}  (기대 ${exit})`);
    check(`${text} · 설정`, Object.keys({ ...opts, ...r.opts }).every((k) => r.opts[k] === opts[k]), `→ ${JSON.stringify(r.opts)}  (기대 ${JSON.stringify(opts)})`);
    check(`${text} · 못 알아들은 말`, JSON.stringify(r.unknown) === JSON.stringify(miss), `→ ${JSON.stringify(r.unknown)}  (기대 ${JSON.stringify(miss)})`);
    check(`${text} · 못 알아들은 말의 자리`, r.unparsed.every((u) => r.text.slice(u.start, u.end) === u.text));
  }
  const says = (text, re) => { const r = parseSentence(text); check(`알림 ${re}: ${text}`, r.notes.some((n) => re.test(n)), JSON.stringify(r.notes)); };
  says('고점 대비 20% 하락하면 매수', /52주\(252봉\)로 봤습니다/); says('RSI 30 미만 70 초과면 매수', /"또는"으로 이었습니다/); says('RSI 30에 사고 70에 팔아', /30 아래에서 사고 70 위에서/);
  says(`RSI 30 아래면 사고 ${LATE}면 판다`, /기한은 식으로 바꾸지 못합니다/); says('20일선 돌파 후 거래량 늘면 매수', /순서는 식에 넣지 못해/); says('RSI 30 아래면 사고 5% 오르면 판다', /산 값과 견준 익절/); says('20일선 근처에서 매수', /위아래 1% 안/); says('RSI 30 아래면 매수, 20일선 대비 95% 아래면 매도', /알 수 없습니다/); says('RSI 30 아래면 사고 매수가 대비 90% 이하면 손절', /알 수 없습니다/); says('전일 저가 터치하면 매수', /앞 봉 저가가 들어온/); says('RSI가 40을 넘어 60까지 오르면 매도', /거의 나오지 않습니다/);
  says('RSI 30 아래면 매수, 5일 이상 보유', /최소 보유 기간/); says('RSI 30 아래면 매수, 10일 지나고 5% 오르면 매도', /최소 보유 기간/); says('RSI 30 아래면 사고 1000원 오르면 판다', /산 값에서 몇 원 오르면/); says('종가가 1000원 이상 오르면 매수', /그만큼 움직인 것/); says('거래량이 3배 줄면 매수', /3분의 1보다 적은/);
  says('52주 신고가 돌파하면 매수', /"종가가 앞선 126봉의 가장 낮은 값 아래"일 때 파는 식/); says('볼린저 하단 아래면 매수', /"종가가 볼린저 중심선 위"일 때 파는 식/);
  says('60일 신고가 돌파하면 매수', /"종가가 앞선 30봉의 가장 낮은 값 아래"일 때 파는 식/); says('6개월 수익률이 0%보다 크면 매수', /손절·익절·보유 기간도 0이면/);
  check('알아듣지 못한 문장도 이유를 말할 수 있다', sentenceHints('RSI가 10 이상 오르면 매수').some((n) => /알 수 없습니다/.test(n)) && sentenceHints('RSI 30 아래면 매수').length === 0);

  // 일봉이 아닌 차트: 날짜를 말하는 낱말은 봉으로 셌다고 알린다. 일봉에서는 알리지 않는다
  for (const [text, iv, re] of [['전일 고가를 돌파하면 매수, 전일 저가를 깨면 매도', '60m', /60분봉이라 "전일"을 .*바로 앞 봉/], ['어제보다 3% 오르면 매수', '60m', /"어제"를 .*바로 앞 봉/], ['RSI 30 아래면 매수, 다음날 매도', '60m', /"다음날"을 .*바로 다음 봉/], ['당일 5% 오르면 매수', '5m', /5분봉이라 "당일"을 .*지금 봉/],
    ['3개월 동안 20% 오르면 매수', '30m', /"3개월"을 63봉\(장이 열린 시간으로 약 31시간 30분\)으로 셌습니다\. 실제 3개월보다 훨씬 짧습니다/], ['RSI 30 아래면 매수, 2주 뒤 매도', '60m', /"2주"를 10봉\(장이 열린 시간으로 약 10시간\)으로/],
    ['20일선 위면 매수', '5m', /5분봉이라 "20일"을 날짜가 아니라 20봉\(장이 열린 시간으로 약 1시간 40분\)으로/], ['20일선 위면 매수', '1wk', /주봉이라 "20일"을 날짜가 아니라 20봉\(20주\)으로/], ['20일선 위면 매수', '1mo', /월봉이라 "20일"을 날짜가 아니라 20봉\(20개월\)으로/],
    ['RSI 30 아래면 매수, 3일 지나면 판다', '5m', /"3일"을 날짜가 아니라 3봉\(장이 열린 시간으로 약 15분\)으로/], ['하루에 5% 오르면 매수', '60m', /"하루"를 날짜가 아니라 1봉\(장이 열린 시간으로 약 1시간\)으로/], ['전일 고가를 돌파하면 매수', '1wk', /주봉이라 "전일"을/]]) {
    const r = parseSentence(text, { interval: iv }), d = parseSentence(text);
    check(`${iv}: ${text}`, re.test(r.notes[0]) && !d.notes.some((n) => /지금 차트는/.test(n)), JSON.stringify(r.notes));
  }
  // 이동평균은 실제로 센 대로 이름을 적는다. 봉 수는 바꾸지 않고, 일봉의 글은 그대로다
  for (const [text, iv, want] of [['20일선 위면 매수', '5m', '종가: 20봉 이동평균 위'], ['20일선 위면 매수', '1d', '종가: 20일선 위'], ['5일선이 20일선을 상향 돌파하면 매수', '1mo', '5봉 이동평균: 20봉 이동평균 위로 올라서는 봉'], ['골든크로스면 매수', '60m', '20봉 이동평균: 60봉 이동평균 위로 올라서는 봉'], ['20봉선 위면 매수', '1d', '종가: 20봉 이동평균 위']]) {
    const r = parseSentence(text, { interval: iv }); check(`${iv} 이동평균 이름: ${text}`, r && r.parts[0] === want && /20/.test(r.entry), JSON.stringify(r && r.parts));
  }
  // 분봉에서는 주·개월·년의 고점과 저점(기간 없는 신고가는 52주)을 봉 몇 개로 줄여 넣지 않고, 못 알아들은 말로 돌려주며 까닭을 적는다. 봉 개수로 적으면 된다
  for (const iv of ['5m', '60m']) for (const [word, why] of [['신고가', /"신고가"를 식으로 바꾸지 않았습니다\. 기간을 말하지 않으면 52주로 봅니다/], ['52주 신고가', /52주치 봉이 들어 있지 않아 "52주 신고가"를/], ['3개월 고점', /3개월치 봉이 들어 있지 않아 "3개월 고점"을/]]) {
    const r = parseSentence(`RSI 30 아래면 매수, ${word} 돌파하면 매도`, { interval: iv });
    check(`${iv}: ${word}는 식으로 바꾸지 않음`, r.entry === 'rsi(14) < 30' && r.exit === '0' && r.unknown.length === 1 && r.unknown[0].startsWith(word) && r.notes.some((n) => why.test(n)), JSON.stringify(r));
    check(`${iv}: ${word}만 적은 문장은 까닭을 알려 줌`, parseSentence(`${word} 돌파하면 매수`, { interval: iv }) === null && sentenceHints(`${word} 돌파하면 매수`, { interval: iv }).some((n) => why.test(n)));
  }
  check('분봉이라도 "200봉 신고가"와 "20일 신고가"는 봉 개수로 센다', ['200봉', '20일'].map((w) => parseSentence(`${w} 신고가 돌파하면 매수`, { interval: '5m' }).entry).join() === 'close > ref(highest(high, 200), 1),close > ref(highest(high, 20), 1)');
  check('주봉의 52주는 52봉, 월봉의 12개월은 12봉', parseSentence('52주 신고가 돌파하면 매수', { interval: '1wk' }).entry.includes('highest(high, 52)') && parseSentence('12개월 신고가 돌파하면 매수', { interval: '1mo' }).entry.includes('highest(high, 12)'));
  check('60분봉에서도 "앞 봉"은 그대로다', !parseSentence('앞 봉 고가를 돌파하면 매수', { interval: '60m' }).notes.some((n) => /지금 차트는/.test(n)));

  // 성질: 부정한 문장의 식이 부정하지 않은 문장의 식과 같으면 뜻이 뒤집힌 것이다. 동사와 부정 꼴을 모두 짝지어 본다
  const V = [['을 ', '깨면', '깨지 않으면', '깨지 못하면', '안 깨면', '안깨면', '못 깨면'], ['을 ', '깨지면', '깨지지 않으면', '안 깨지면'], ['을 ', '넘으면', '넘지 않으면', '넘지 못하면', '못 넘으면', '안 넘으면', '넘지 않을 때', '넘지 않고 있으면'], ['을 ', '돌파하면', '돌파하지 않으면', '돌파하지 못하면', '돌파 못하면', '돌파 안 하면', '못 돌파하면'], ['을 ', '이탈하면', '이탈하지 않으면', '이탈 안 하면'],
    ['을 ', '무너지면', '무너지지 않으면', '안 무너지면'], ['을 ', '뚫으면', '뚫지 못하면', '못 뚫으면', '뚫지 않으면'], ['을 ', '하회하면', '하회하지 않으면'], ['을 ', '상회하면', '상회하지 못하면'], ['을 ', '밑돌면', '밑돌지 않으면'], ['을 ', '웃돌면', '웃돌지 못하면'], [' ', '아래로 내려가면', '아래로 내려가지 않으면', '아래로 안 내려가면'], [' ', '위로 올라가면', '위로 올라가지 못하면', '위로 못 올라가면'],
    [' ', '아래로 떨어지면', '아래로 떨어지지 않으면', '아래로 안 떨어지면'], [' ', '밑으로 가면', '밑으로 가지 않으면', '밑으로 안 가면'], [' ', '위면', '위가 아니면', '위에 있지 않으면'], [' ', '아래면', '아래가 아니면', '아래가 아닐 때'], ['보다 ', '높으면', '높지 않으면', '안 높으면'], ['보다 ', '낮으면', '낮지 않으면']];
  const flipped = []; let pairs = 0;
  for (const s of ['20일선', '볼린저 하단', '전일 저가', '20일 저점', '종가가 7만원', 'RSI가 30', 'CCI가 100', 'MACD가 시그널', '5일선이 20일선']) for (const [j, yes, ...no] of V) {
    const y = parseSentence(`${s}${j}${yes} 매수`);
    for (const n of no) { const t = `${s}${j}${n} 매수`, r = parseSentence(t); pairs++; if (!y || !r || r.entry === y.entry || r.unknown.length || !/(?:<=|>=)/.test(r.entry)) flipped.push(`${t} → ${r && r.entry} ${r && r.unknown}`); }
  }
  check(`성질: 부정 ${pairs}가지가 모두 반대 상태의 식이 된다`, !flipped.length && pairs > 300, `${flipped.length}건. 예: ${flipped.slice(0, 5).join(' // ')}`);

  // 성질: 빼는 말은 "앞이 거짓이고 뒤가 참", "이나"는 "둘 중 하나가 참"인 봉과 하나도 어긋나지 않는다(따로 읽은 두 식을 봉마다 손으로 이어 견준다)
  {
    const at = (f) => evalFormula(f, bars).slice(130), alone = (t) => at(parseSentence(`${t}이면 매수`).entry), fin = (w) => (w.charCodeAt(w.length - 1) - 0xac00) % 28, odd = []; let n = 0;
    const X = ['역배열', '음봉', '금요일', 'RSI 60 이상', 'RSI 과매수', '20일선 아래', '갭 상승', '거래량이 평균의 2배 이상', '볼린저 하단 아래', '20일 신고가', '3일 연속 음봉', '어제 하락', '전일 3% 이상 상승', '3일 동안 RSI가 50 이상', '슈퍼트렌드 하락'].map((t) => [t, alone(t)]);
    const Y = ['MACD가 시그널 위', '거래량이 전일보다 증가', '볼린저 중심선 위', '월요일', '오늘 상승'].map((t) => [t, alone(t)]), EX = ['만 아니면 ', ' 빼고 ', '만 빼고 ', '@ 제외하고 ', ' 제외, ', ' 말고 ', '@ 피해서 ', '일 때는 빼고 '];
    const same = (t, f, want) => { n++; const r = parseSentence(t); if (!r || r.unknown.length || !at(f(r)).every((x, i) => x === want(i))) odd.push(`${t} → ${r && f(r)} ${r && r.unknown}`); };
    for (const [x, a] of X) for (const [y, b] of Y) {
      for (const e of EX) same(`${x}${e.replace('@', fin(x) ? '은' : '는')}${y}이면 매수`, (r) => r.entry, (i) => !a[i] && b[i]);
      same(`${x}${fin(x) ? '이나' : '나'} ${y}이면 매도`, (r) => r.exit, (i) => a[i] || b[i]); same(`${y}${fin(y) ? '이나' : '나'} ${x}일 때 매수`, (r) => r.entry, (i) => a[i] || b[i]);
      same(`양봉이고 ${x}${fin(x) ? '이나' : '나'} ${y}이면 매수`, (r) => r.entry, (i) => bars.c[i + 130] > bars.o[i + 130] && (a[i] || b[i]));
    }
    check(`성질: 빼는 말과 "이나" ${n}문장이 봉마다 맞다`, !odd.length && n > 800, `${odd.length}건. 예: ${odd.slice(0, 4).join(' // ')}`);
  }
  says('전날 3% 넘게 빠졌으면 매수', /앞 봉의 등락으로/); says('역배열 아니면 RSI 30 아래에서 매수', /"A 또는 B"로 봤습니다/); says('양봉은 빼고 양봉에 매수', /함께 참일 수 없어 신호가 나오지 않습니다/); says('어제 급락했으면 매수', /몇 %인지 말하지 않아/);

  // 봉 간격이 다르면 개월도 다르게 센다: 3개월은 주봉 13봉, 월봉 3봉
  const M3 = (interval) => parseSentence('RSI 30 아래면 매수, 3개월 보유', { interval }).opts.maxHold;
  check('3개월 = 주봉 13봉 · 월봉 3봉', M3('1wk') === 13 && M3('1mo') === 3, `${M3('1wk')} / ${M3('1mo')}`);
}

// ---------------------------------------------------------------- 성질: 조건을 아무렇게나 이어도 하나도 말없이 사라지지 않는다
// 조건마다 [문장 조각, 그 조건의 식]. 식이 '' 이면 모르는 말이라 unparsed 에 있어야 한다
{
  const C = [['RSI가 60 아래', 'rsi(14) < 60'], ['종가가 20일선 위', `close > ${S20}`], ['거래량이 평균의 2배 이상', 'volume >= 2 * sma(volume, 20)'], ['MACD가 시그널 위', 'macd() > macdsignal()'], ['ADX가 25 이상', 'adx(14) >= 25'],
    ['종가가 볼린저 중심선 위', 'close > bbmid(20)'], ['5일선이 60일선 위', `${S5} > ${S60}`], ['MFI가 40 위', 'mfi(14) > 40'], ['종가가 전일 고가보다 위', 'close > ref(high, 1)'], ['CCI가 -50 위', 'cci(20) > -50'], ['종가가 120일선보다 5% 이상 아래', 'close <= 0.95 * sma(close, 120)'],
    ['외국인 지분이 절반 이상', ''], ['배당이 3번 이상', ''], ['뉴스가 5건 이상', '']];
  const J = ['이고 ', '이며 ', '이고, ', '이면서 ', '이지만 ', ' 그리고 ', '인데 ', ', '], O = ['이거나 ', ' 또는 '];
  const bad = []; let seenMiss = 0, q = 20261210;
  const rnd = () => { q = (q + 0x6d2b79f5) | 0; let t = Math.imul(q ^ (q >>> 15), 1 | q); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let k = 0; k < 600; k++) {
    const pool = C.slice(), xs = []; for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) xs.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    let s = xs[0][0]; for (const x of xs.slice(1)) { const a = rnd() < 0.25 ? O : J; s += a[Math.floor(rnd() * a.length)] + x[0]; }
    const sell = rnd() < 0.3, r = parseSentence(`${s}${rnd() < 0.5 ? '이면 ' : '일 때 '}${sell ? '매도' : '매수'}`);
    if (xs.every((x) => !x[1])) { if (r) bad.push(`${s} → 아는 조건이 없는데 ${r.entry}`); continue; }
    if (!r) { bad.push(`${s} → null`); continue; }
    const f = sell ? r.exit : r.entry, lost = r.unknown.join(' | ');
    for (const [t, e] of xs) { if (e ? !f.includes(e) : !lost.includes(t.split(' ')[0].replace(/[이가]$/, ''))) bad.push(`"${t}" 가 사라짐: ${s} → ${f} / 못 알아들음 ${lost}`); if (!e) seenMiss++; }
    if (f.split(/ and | or /).length !== xs.filter((x) => x[1]).length) bad.push(`조건 수가 다름: ${s} → ${f}`);
  }
  check('성질: 600개 조합에서 조건이 식이나 못 알아들은 말 가운데 한쪽에 반드시 있다', !bad.length && seenMiss > 50, `${bad.length}건 어긋남. 예: ${bad.slice(0, 3).join(' // ')}`);

  // 풀이말 끝에 바로 붙는 "-고·-며·-면서"로 이은 것도 마찬가지다("거래량이 늘고"의 고를 낱말이 삼키면 뒤의 조건이 통째로 빠졌다)
  const V = [['거래량이 늘', 'volume > ref(volume, 1)'], ['거래량이 줄', 'volume < ref(volume, 1)'], ['거래량이 터지', 'volume > 2 * sma(volume, 20)'], ['20일선을 돌파하', `cross(close, ${S20})`], ['60일선을 깨', `crossdown(close, ${S60})`], ['전일보다 오르', 'close > ref(close, 1)'], ['시그널이 MACD보다 높', 'macdsignal() > macd()'], ['저가가 어제보다 높', 'low > ref(low, 1)'], ['120일선 위에 있', 'close > sma(close, 120)']];
  const lostV = []; for (const a of V) for (const b of V) if (a !== b && !(/거래량/.test(a[0]) && /거래량/.test(b[0]))) for (const j of ['고 ', '며 ', '고, ', '으면서 ']) {
    if (j === '으면서 ' && !/[높있]$/.test(a[0])) continue;
    const s = `${a[0]}${j}${b[0]}${/[높있]$/.test(b[0]) ? '으면' : '면'} 매수`, r = parseSentence(s); if (!r || r.unknown.length || r.entry !== `${a[1]} and ${b[1]}`) lostV.push(`${s} → ${r && r.entry} / ${r && r.unknown}`);
  }
  check('성질: 풀이말을 -고·-며로 이은 조건 둘이 모두 식에 있다', !lostV.length, `${lostV.length}건. 예: ${lostV.slice(0, 5).join(' // ')}`);

  // 위 문장들을 아무 데서나 잘라 이어 붙인 엉뚱한 문장: 멈추지 않아야 하고, 적힌 숫자는 식·설정·못 알아들은 말 가운데 어딘가에 남아야 한다
  const words = CASES.map((x) => x[0].split(' ')), odd = []; let read = 0;
  for (let k = 0; k < 3000; k++) {
    const a = words[Math.floor(rnd() * words.length)], b = words[Math.floor(rnd() * words.length)], s = [...a.slice(0, 1 + Math.floor(rnd() * a.length)), ...b.slice(Math.floor(rnd() * b.length))].join(' ');
    let r; try { r = parseSentence(s); } catch (e) { odd.push(`${s} → 멈춤 ${e.message}`); continue; }
    if (!r) continue; read++;
    if (!runs(r.entry) || !runs(r.exit)) odd.push(`${s} → 돌지 않는 식 ${r.entry} / ${r.exit}`);
    if (r.unparsed.some((u) => !u.text || s.slice(u.start, u.end) !== u.text)) odd.push(`${s} → 자리가 어긋남 ${JSON.stringify(r.unparsed)}`);
    const all = [r.entry, r.exit, JSON.stringify(r.opts), ...r.parts].join(' '), re = /((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?!\d|\s*(?:개월|달|년|주|만|천|억|분봉))/g;
    for (let m; (m = re.exec(s));) if (!all.includes(String(+m[1].replace(/,/g, ''))) && !r.unparsed.some((u) => m.index >= u.start && m.index < u.end)) odd.push(`${s} → ${m[1]} 이 사라짐: ${r.entry} / ${r.exit}`);
  }
  check('성질: 잘라 붙인 문장 3000개에서 멈추지 않고 숫자가 말없이 사라지지 않는다', !odd.length && read > 1000, `${odd.length}건 어긋남(읽은 문장 ${read}). 예: ${odd.slice(0, 4).join(' // ')}`);
}

// 2026-12-11 다른 점검에서 나온, 말없이 다른 식이 되던 문장들. 기대 식은 말뜻대로 손으로 적은 것이다
{
  const G = [
    ['거래량이 늘고 20일선을 돌파하면 매수', `volume > ref(volume, 1) and cross(close, ${S20})`], ['거래량이 늘고 전일보다 오르면 매수', 'volume > ref(volume, 1) and close > ref(close, 1)'],
    ['거래량 터진 날 20일선 돌파하면 매수', `volume > 2 * sma(volume, 20) and cross(close, ${S20})`], ['거래량 터진 날 전일보다 오르면 매수', 'volume > 2 * sma(volume, 20) and close > ref(close, 1)'],
    ['20일선 위에 있고 하락하면 매수', `close > ${S20} and close < ref(close, 1)`], ['20일선 위에 있고 상승하면 매수', `close > ${S20} and close > ref(close, 1)`], ['거래량이 20일 평균보다 많고 상승하면 매수', 'volume > sma(volume, 20) and close > ref(close, 1)'],
    ['5일선이 20일선 위고 상승하면 매수', `${S5} > ${S20} and ${S5} > ref(${S5}, 1)`], ['20일선 위에 있다가 하락하면 매수', `crossdown(close, ${S20})`],
    ['RSI가 30 아래면 매수, 120선 이탈하면 매도', 'rsi(14) < 30', 'crossdown(close, sma(close, 120))'], ['RSI가 30 아래고 20선 깨지면 매수', `rsi(14) < 30 and crossdown(close, ${S20})`], ['스토캐스틱이 20 아래면 매수, 60선 깨지면 매도', 'stochk() < 20', `crossdown(close, ${S60})`], ['CCI가 -100 아래면 매수, 60선 깨지면 매도', 'cci(20) < -100', `crossdown(close, ${S60})`],
    ['RSI가 30선 아래면 사고 70선 위면 판다', 'rsi(14) < 30', 'rsi(14) > 70'], ['RSI가 30 아래면 사고 70선 위면 판다', 'rsi(14) < 30', 'rsi(14) > 70'], ['RSI가 20 아래로 갔다가 20선 위로 올라오면 매수', 'cross(rsi(14), 20)'], ['RSI 20선 아래면 매수', 'rsi(14) < 20'],
    ['시그널이 MACD 위면 매수', 'macdsignal() > macd()', 'macdsignal() < macd()'], ['시그널선이 MACD를 상향 돌파하면 매수', 'cross(macdsignal(), macd())'], ['MACD보다 시그널이 높으면 매수', 'macdsignal() > macd()'], ['시그널을 MACD가 상향 돌파하면 매수', 'cross(macd(), macdsignal())'], ['시그널과 MACD가 골든크로스하면 매수', 'cross(macd(), macdsignal())'], ['MACD가 시그널 위면 매수', 'macd() > macdsignal()'],
    ['스토캐스틱 D선과 K선이 골든크로스하면 매수', 'cross(stochk(), stochd())'], ['스토캐스틱 D선이 K선 위면 매수', 'stochk() < stochd()'], ['스토캐스틱 K선보다 D선이 높으면 매수', 'stochk() < stochd()'], ['스토캐스틱 D선을 K선이 상향 돌파하면 매수', 'cross(stochk(), stochd())'],
    ['전일 대비 2% 이상 갭하락하면 매수', 'open <= 0.98 * ref(close, 1)'], ['전일 대비 2% 넘게 갭상승하면 매수', 'open > 1.02 * ref(close, 1)'], ['전일 종가 대비 2% 이상 갭상승하면 매수', 'open >= 1.02 * ref(close, 1)'], ['어제 2% 이상 갭상승했으면 매수', 'ref(open >= 1.02 * ref(close, 1), 1)'],
    ['20일 신저가나 3일 연속 하락하면 매수', 'close < ref(lowest(low, 20), 1) or close < ref(close, 1) and ref(close, 1) < ref(close, 2) and ref(close, 2) < ref(close, 3)'], ['20일 신저가나 5% 넘게 하락하면 매수', 'close < ref(lowest(low, 20), 1) or pct(close, 1) < -5'],
    ['볼린저 하단이나 2일 연속 하락하면 매수', 'close < bblower(20, 2) or close < ref(close, 1) and ref(close, 1) < ref(close, 2)'], ['거래량 2배나 2일 연속 상승하면 매수', 'volume > 2 * sma(volume, 20) or close > ref(close, 1) and ref(close, 1) > ref(close, 2)'], ['거래량이 2배나 늘면 매수', 'volume > 2 * sma(volume, 20)'],
    ['어제 하락했고 거래량이 줄었으면 매수', 'ref(close, 1) < ref(close, 2) and ref(volume, 1) < ref(volume, 2)'], ['어제 하락했고 오늘 거래량이 줄었으면 매수', 'ref(close, 1) < ref(close, 2) and volume < ref(volume, 1)'], ['어제 하락하고 거래량이 줄면 매수', 'ref(close, 1) < ref(close, 2) and volume < ref(volume, 1)'],
    ['어제보다 저가가 높으면 매수', 'low > ref(low, 1)'], ['어제보다 고가가 낮으면 매수', 'high < ref(high, 1)'], ['전일보다 시가가 높으면 매수', 'open > ref(close, 1)'], ['종가가 전일 저가보다 낮으면 매수', 'close < ref(low, 1)'],
    ['5일선이 20일선과 골든크로스 상태면 매수', `${S5} > ${S20}`, `${S5} < ${S20}`], ['MACD가 데드크로스 상태면 매도', '0', 'macd() < macdsignal()'], ['20일선을 돌파한 상태면 매수', `close > ${S20}`], ['5일선이 20일선과 골든크로스하면 매수', `cross(${S5}, ${S20})`],
    ['5일선 또는 10일선이 20일선 위면 매수', `${S5} > ${S20} or sma(close, 10) > ${S20}`], ['5일선과 10일선이 20일선 위면 매수', `${S5} > ${S20} and sma(close, 10) > ${S20}`],
    ['월요일부터 수요일까지 매수', 'dayofweek() == 1 or dayofweek() == 2 or dayofweek() == 3'], ['수요일부터 금요일까지 RSI가 30 아래면 매수', '(dayofweek() == 3 or dayofweek() == 4 or dayofweek() == 5) and rsi(14) < 30'], ['월요일과 수요일에 매수', 'dayofweek() == 1 or dayofweek() == 3'],
    ['그저께부터 5% 오르면 매수', 'pct(close, 2) > 5'], ['3일 전부터 10% 오르면 매수', 'pct(close, 3) > 10'], ['최근 14일간 RSI가 30 아래면 매수', 'rsi(14) < 30'], ['최근 3일 동안 RSI가 30 아래면 매수', 'rsi(14) < 30 and ref(rsi(14), 1) < 30 and ref(rsi(14), 2) < 30'],
    ['RSI가 30 이하면 매수, 70 이상이면 매도', 'rsi(14) <= 30', 'rsi(14) >= 70'], ['RSI가 30 미만이면 매수, 70 초과면 매도', 'rsi(14) < 30', 'rsi(14) > 70'], ['20일선 이상이면 매수', `close >= ${S20}`, `close < ${S20}`], ['5% 이하로 오르면 매수', 'pct(close, 1) > 0 and pct(close, 1) <= 5'], ['하루에 3% 이상 5% 미만 하락하면 매수', 'pct(close, 1) <= -3 and pct(close, 1) > -5'],
  ];
  for (const [s, e, x] of G) { const r = parseSentence(s) || {}; check(`넘겨받은 문장: ${s}`, r.entry === e && (x == null || r.exit === x) && !(r.unknown || []).length && runs(r.entry) && runs(r.exit), `→ ${r.entry} | ${r.exit} | ${r.unknown}`); check(`주의 글에 빈 값이 없음: ${s}`, !(r.notes || []).concat(r.parts || []).some((t) => /undefined|null|NaN/.test(t)), JSON.stringify(r.notes)); }
  const n = parseSentence('이틀 전 5% 이상 올랐으면 매수'); check('"이틀 전"이 주의 글에 그대로 나온다', n.entry === 'ref(pct(close, 1), 2) >= 5' && n.notes.some((t) => t.includes('"이틀 전 5%')), JSON.stringify(n.notes));
}

// 다 담지 못하고 읽는 말에는 주의 글이 붙는다
for (const [s, re, want] of [['어제 오늘 종가가 20일선 위면 매수', /두 날을 나란히/, true], ['어제 하락하고 오늘 상승하면 매수', /두 날을 나란히/, false], ['5일 동안 거래량이 평균보다 많으면 매수', /평균을 내는 기간/, true],
  ['3일 연속 거래량이 20일 평균보다 많으면 매수', /평균을 내는 기간/, false], ['3일 연속 음봉이 아니면 매수', /하루하루가 모두/, true], ['3일 연속 음봉만 아니면 매수', /하루하루가 모두/, false]])
  check(`주의 글 ${want ? '있음' : '없음'}: ${s}`, parseSentence(s).notes.some((x) => re.test(x)) === want, JSON.stringify(parseSentence(s).notes));
{ const r = parseSentence('3일 연속 거래량이 20일 평균보다 많으면 매수'); check('주의 글이 권하는 말은 그대로 읽힌다', r.entry.split(' and ').length === 3 && /sma\(volume, 20\)/.test(r.entry) && !r.unparsed.length, r.entry); }
{ const r = parseSentence('2일 연속 종가가 20일선 위면 매수'); check('"2일 연속"도 읽힌다', r.entry.split(' and ').length === 2 && !r.unparsed.length, r.entry); }

out(`검산 결과: 통과 ${pass}건, 실패 ${fail}건`);
for (const f of fails) out(`  실패: ${f}`);
if (fail) throw new Error(`실패 ${fail}건`);   // 실패가 있으면 끝내는 값이 0 이 아니게 한다(tests/run.py 가 본다)
