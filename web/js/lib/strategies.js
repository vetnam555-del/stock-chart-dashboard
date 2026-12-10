// 전략 모음과 수식으로 쓰는 사용자 전략. (문장을 식으로 바꾸는 일은 lib/sentence.js 가 한다.)
import * as I from './indicators.js';
import { runVolatilityBreakout } from './backtest.js';
import { tradeDays } from './warmup.js';

const { isNum } = I;
const map = (b, fn) => b.c.map((_, i) => fn(i));
const P = (key, label, def, min, max, step = 1) => ({ key, label, def, min, max, step });

export const STRATEGIES = [
  {
    id: 'smaCross', name: '이동평균 교차', group: '추세',
    desc: '짧은 이동평균이 긴 이동평균보다 위에 있는 동안 보유합니다. 아래로 내려가면 팝니다.',
    params: [P('fast', '짧은 기간', 20, 2, 200), P('slow', '긴 기간', 60, 5, 400)], valid: (p) => p.fast < p.slow,
    grid: { fast: [5, 10, 20, 30, 50], slow: [20, 40, 60, 100, 150, 200] },
    signals(b, p) { const f = I.sma(b.c, p.fast), s = I.sma(b.c, p.slow); return { entry: map(b, (i) => f[i] > s[i]), exit: map(b, (i) => f[i] < s[i]), short: map(b, (i) => f[i] < s[i]), cover: map(b, (i) => f[i] > s[i]) }; },
  },
  {
    id: 'emaCross', name: '지수이동평균 교차', group: '추세',
    desc: '짧은 지수이동평균(EMA)이 긴 지수이동평균보다 위에 있는 동안 보유합니다. 아래로 내려가면 팝니다.',
    params: [P('fast', '짧은 기간', 12, 2, 200), P('slow', '긴 기간', 26, 5, 400)], valid: (p) => p.fast < p.slow,
    grid: { fast: [5, 8, 12, 20, 30], slow: [20, 26, 50, 100, 200] },
    signals(b, p) { const f = I.ema(b.c, p.fast), s = I.ema(b.c, p.slow); return { entry: map(b, (i) => f[i] > s[i]), exit: map(b, (i) => f[i] < s[i]), short: map(b, (i) => f[i] < s[i]), cover: map(b, (i) => f[i] > s[i]) }; },
  },
  {
    id: 'emaPullback', name: 'EMA 눌림목 매수', group: '추세',
    desc: '지수이동평균(EMA)이 오르는 중에, 저가가 EMA까지 내려왔다가 EMA 위에서 양봉으로 끝나면 삽니다. 이때 종가가 느린 EMA보다도 위여야 합니다. 종가가 느린 EMA 아래로 내려가면 팝니다.',
    params: [P('n', '눌림 기준 EMA', 20, 5, 100), P('slow', '청산 기준 EMA', 50, 10, 300), P('look', '추세 확인 봉 수', 10, 3, 60)], valid: (p) => p.n < p.slow,
    grid: { n: [10, 20, 30], slow: [40, 50, 60, 100], look: [5, 10, 20] },
    signals(b, p) {
      const e = I.ema(b.c, p.n), s = I.ema(b.c, p.slow);
      return { entry: map(b, (i) => i >= p.look && e[i] > e[i - p.look] && b.l[i] <= e[i] && b.c[i] > e[i] && b.c[i] > b.o[i] && b.c[i] > s[i]), exit: map(b, (i) => b.c[i] < s[i]) };
    },
  },
  {
    id: 'rsiReversion', name: 'RSI 과매도 반등', group: '되돌림',
    desc: 'RSI가 매수 기준 아래에 있으면 사고, 매도 기준 위에 있으면 팝니다.',
    params: [P('n', 'RSI 기간', 14, 2, 50), P('buy', '매수 기준(아래)', 30, 5, 50), P('sell', '매도 기준(위)', 60, 40, 95)], valid: (p) => p.buy < p.sell,
    grid: { n: [7, 14, 21], buy: [20, 25, 30, 35], sell: [50, 60, 70] },
    signals(b, p) { const r = I.rsi(b.c, p.n); return { entry: map(b, (i) => r[i] < p.buy), exit: map(b, (i) => r[i] > p.sell) }; },
  },
  {
    id: 'rsi2', name: '단기 RSI 되돌림(추세 필터)', group: '되돌림',
    desc: '종가가 장기 이동평균 위에 있고 2봉 RSI가 기준 아래면 삽니다. 종가가 짧은 청산 평균 위로 올라오면 팝니다.',
    params: [P('trend', '장기 평균 기간', 200, 50, 300), P('buy', 'RSI(2) 매수 기준', 10, 2, 30), P('exitMa', '청산 평균 기간', 5, 2, 20)],
    grid: { trend: [100, 150, 200], buy: [5, 10, 15, 20], exitMa: [3, 5, 10] },
    signals(b, p) { const r = I.rsi(b.c, 2), t = I.sma(b.c, p.trend), x = I.sma(b.c, p.exitMa); return { entry: map(b, (i) => b.c[i] > t[i] && r[i] < p.buy), exit: map(b, (i) => b.c[i] > x[i]) }; },
  },
  {
    id: 'macdCross', name: 'MACD 시그널 교차', group: '추세',
    desc: 'MACD가 시그널선 위에 있는 동안 보유합니다. 아래로 내려가면 팝니다.',
    params: [P('fast', '빠른 기간', 12, 3, 50), P('slow', '느린 기간', 26, 10, 100), P('signal', '시그널 기간', 9, 3, 30)], valid: (p) => p.fast < p.slow,
    grid: { fast: [8, 12, 16], slow: [21, 26, 35], signal: [5, 9, 12] },
    signals(b, p) { const m = I.macd(b.c, p.fast, p.slow, p.signal); return { entry: map(b, (i) => m.macd[i] > m.signal[i]), exit: map(b, (i) => m.macd[i] < m.signal[i]), short: map(b, (i) => m.macd[i] < m.signal[i]), cover: map(b, (i) => m.macd[i] > m.signal[i]) }; },
  },
  {
    id: 'bbReversion', name: '볼린저 하단 되돌림', group: '되돌림',
    desc: '종가가 볼린저 하단 아래로 내려가면 사고, 중심선 위로 올라오면 팝니다.',
    params: [P('n', '기간', 20, 5, 100), P('k', '표준편차 배수', 2, 1, 3.5, 0.1)],
    grid: { n: [10, 20, 30], k: [1.5, 2, 2.5, 3] },
    signals(b, p) { const bb = I.bollinger(b.c, p.n, p.k); return { entry: map(b, (i) => b.c[i] < bb.lower[i]), exit: map(b, (i) => b.c[i] > bb.mid[i]) }; },
  },
  {
    id: 'bbBreakout', name: '볼린저 상단 돌파', group: '돌파',
    desc: '종가가 볼린저 상단 위에서 끝나면 사고, 중심선 아래로 내려가면 팝니다.',
    params: [P('n', '기간', 20, 5, 100), P('k', '표준편차 배수', 2, 1, 3.5, 0.1)],
    grid: { n: [10, 20, 30, 50], k: [1.5, 2, 2.5] },
    signals(b, p) { const bb = I.bollinger(b.c, p.n, p.k); return { entry: map(b, (i) => b.c[i] > bb.upper[i]), exit: map(b, (i) => b.c[i] < bb.mid[i]) }; },
  },
  {
    id: 'donchian', name: '고가 돌파(터틀식)', group: '돌파',
    desc: '종가가 직전 N봉 최고가를 넘으면 사고, 직전 M봉 최저가 아래로 내려가면 팝니다.',
    params: [P('entryN', '돌파 기간 N', 20, 5, 200), P('exitN', '이탈 기간 M', 10, 3, 100)],
    grid: { entryN: [10, 20, 40, 55], exitN: [5, 10, 20] },
    signals(b, p) {
      const hh = I.highest(b.h, p.entryN), ll = I.lowest(b.l, p.exitN), hs = I.highest(b.h, p.exitN), ls = I.lowest(b.l, p.entryN);
      return { entry: map(b, (i) => i > 0 && b.c[i] > hh[i - 1]), exit: map(b, (i) => i > 0 && b.c[i] < ll[i - 1]),
        short: map(b, (i) => i > 0 && b.c[i] < ls[i - 1]), cover: map(b, (i) => i > 0 && b.c[i] > hs[i - 1]) };
    },
  },
  {
    id: 'momentum', name: '절대 모멘텀', group: '추세',
    desc: '종가가 N봉 전 종가보다 높으면 보유하고, 낮으면 팔아 현금으로 둡니다.',
    params: [P('n', '비교 기간', 126, 10, 300)], grid: { n: [20, 60, 126, 189, 252] },
    signals(b, p) { return { entry: map(b, (i) => i >= p.n && b.c[i] > b.c[i - p.n]), exit: map(b, (i) => i >= p.n && b.c[i] < b.c[i - p.n]) }; },
  },
  {
    id: 'supertrend', name: '슈퍼트렌드', group: '추세',
    desc: '슈퍼트렌드가 상승 추세인 동안 보유합니다. 하락 추세로 바뀌면 팝니다.',
    params: [P('n', 'ATR 기간', 10, 5, 50), P('m', 'ATR 배수', 3, 1, 6, 0.5)], grid: { n: [7, 10, 14, 20], m: [2, 3, 4] },
    signals(b, p) { const s = I.supertrend(b.h, b.l, b.c, p.n, p.m); return { entry: map(b, (i) => s.dir[i] === 1), exit: map(b, (i) => s.dir[i] === -1), short: map(b, (i) => s.dir[i] === -1), cover: map(b, (i) => s.dir[i] === 1) }; },
  },
  {
    id: 'ichimoku', name: '일목균형표 구름 돌파', group: '추세',
    desc: '종가가 구름 위에 있고 전환선이 기준선 위이면 삽니다. 종가가 기준선 아래로 내려가면 팝니다.',
    params: [P('conv', '전환선', 9, 5, 30), P('base', '기준선', 26, 10, 60), P('span', '선행스팬B', 52, 20, 120)], valid: (p) => p.conv < p.base && p.base < p.span,
    grid: { conv: [7, 9, 12], base: [22, 26, 30], span: [44, 52, 60] },
    signals(b, p) {
      const k = I.ichimoku(b.h, b.l, b.c, p.conv, p.base, p.span, p.base);
      return { entry: map(b, (i) => b.c[i] > Math.max(k.senkouA[i], k.senkouB[i]) && k.tenkan[i] > k.kijun[i]), exit: map(b, (i) => b.c[i] < k.kijun[i]) };
    },
  },
  {
    id: 'volBreakout', name: '변동성 돌파(당일 청산)', group: '돌파',
    desc: '목표가는 당일 시가에 전일 변동폭(고가 - 저가)의 k배를 더한 값입니다. 장중에 목표가에 닿으면 그 값에 사서 당일 종가에 팝니다. 일봉에서만 쓰고, 목표가에 바로 체결됐다고 가정합니다.',
    intervals: (iv) => iv === '1d', where: '일봉',
    params: [P('k', '돌파 계수 k', 0.5, 0.1, 1.5, 0.05), P('maFilter', '이동평균 필터(0=끔)', 0, 0, 200)],
    grid: { k: [0.3, 0.4, 0.5, 0.6, 0.7, 0.8], maFilter: [0, 5, 20] },
    custom(bars, p, opts) { return runVolatilityBreakout(bars, { ...opts, k: p.k, maFilter: p.maFilter }, opts); },
  },
  {
    id: 'timeWindow', name: '정해진 시간 창 매매', group: '시간',
    desc: '정해진 구간 안에서만 사고팝니다. 일봉: 고른 요일 종가에 사서 고른 요일 종가에 팝니다. 일봉에서 파는 요일이 휴장이면 다음 주 그 요일까지 들고 가고, 사는 요일이 휴장이면 그 주는 사지 않습니다. 분봉: 그날 첫 봉에서 고른 시간이 지난 봉을 찾아, 그 봉이 끝날 때의 값(종가)에 사고팝니다. 봉에 적힌 시각은 시작 시각이라, 60분봉이면 실제 체결은 적힌 시각보다 한 시간 뒤입니다. 진입이 청산보다 이르면 그날 마지막 봉에서는 새로 사지 않고, 들고 있으면 반드시 팝니다. 진입이 청산보다 늦으면 다음 날까지 들고 갑니다. 그날 마지막 봉은 다음 봉을 보지 않고, 앞선 같은 요일들의 마지막 봉 시각으로 알아봅니다. 같은 요일이 세 번 쌓이기 전에는 최근 20일을 봅니다. 평소보다 일찍 끝나서 팔지 못했으면 다음에 열린 날 첫 봉에서 팝니다. 자료의 첫날은 장 중간부터 받았을 수 있어 사고팔지 않습니다. 주봉과 월봉에서는 쓰지 않습니다.',
    intervals: (iv) => iv !== '1wk' && iv !== '1mo', where: '일봉과 분봉',
    params: [P('enter', '진입(일봉: 요일 1=월~5=금 · 분봉: 첫 봉 뒤 몇 시간)', 1, 0, 23), P('exit', '청산(일봉: 요일 1=월~5=금 · 분봉: 첫 봉 뒤 몇 시간)', 5, 0, 23)], valid: (p) => p.enter !== p.exit,
    grid: { enter: [1, 2, 3, 4, 5], exit: [1, 2, 3, 4, 5] },
    forceOpts: () => ({ execution: 'close' }),
    signals(b, p) {
      const off = b.gmtoffset || 0, n = b.t.length;
      // 일봉·분봉은 앞쪽 봉 간격의 중앙값으로 가린다(자료가 금요일 마지막 봉 하나로 시작해도 흔들리지 않게)
      const steps = []; for (let i = 1; i < Math.min(n, 51); i++) steps.push(b.t[i] - b.t[i - 1]);
      steps.sort((x, y) => x - y);
      const intraday = steps.length > 0 && steps[Math.floor((steps.length - 1) / 2)] < 20 * 3600;
      if (!intraday) { const wd = b.t.map((t) => new Date((t + off) * 1000).getUTCDay()); return { entry: map(b, (i) => wd[i] === p.enter), exit: map(b, (i) => wd[i] === p.exit) }; }
      // 분봉: 그날 첫 봉에서 몇 시간이 지났는지로 센다(시차나 서머타임과 상관없이 장 시작 기준이 된다)
      //  - 자료의 첫날은 장 중간부터 시작했을 수 있어(그날 첫 봉이 장 시작인지 알 수 없음) 사고팔지 않는다.
      //  - "그날 마지막 봉"은 다음 봉을 보지 않고 정한다(그러면 미래를 본다). 끝까지 온 앞선 날들(최근 20일)에서 마지막 봉이 첫 봉 뒤
      //    몇 초에 왔는지의 중앙값(lastOff)에 닿으면 그날 마지막 봉으로 본다. 하루 이틀 평소보다 늦거나 이른 봉이 있어도 흔들리지 않는다.
      //    요일마다 장이 끝나는 시각이 다른 시장이 있어(금 선물과 환율은 금요일에 일찍 닫는다) 같은 요일이 세 번 쌓이면 그 요일만의 중앙값(최근 8번)을 쓴다.
      //    이것으로도 알아보지 못해 전날 산 것을 들고 새 날을 맞으면 첫 봉에서 판다. 당일에 닫는 설정인데 며칠씩 들고 가지 않게 하려는 것이다.
      //    첫날은 그다음 날 첫 봉보다 늦게(30분 넘게) 시작했으면 장 중간부터 받은 날로 보고 셈에서 뺀다.
      //    날은 거래일로 가른다(선물은 전날 저녁에 연다).
      const late = (first, next) => { const x = (((first - next) % 86400) + 86400) % 86400; return x > 1800 && x < 82800; };   // 다음 날 첫 봉의 시각보다 얼마나 늦은지
      const day = tradeDays(b), hr = new Array(n), lastOfDay = new Array(n), dayNo = new Array(n), offs = [], byDay = new Map();
      const middle = (list) => { const so = list.slice().sort((x, y) => x - y); return so.length ? so[Math.floor((so.length - 1) / 2)] : Infinity; };
      let open = b.t[0], lastOff = Infinity, prevOff = -1, dn = 0;
      for (let i = 0; i < n; i++) {
        if (i && day[i] !== day[i - 1]) {
          if (dn > 0 || !late(open, b.t[i])) {
            const wd = day[i - 1] % 7, own = byDay.get(wd) || []; own.push(prevOff); if (own.length > 8) own.shift(); byDay.set(wd, own);
            offs.push(prevOff); if (offs.length > 20) offs.shift();
          }
          const own = byDay.get(day[i] % 7) || []; lastOff = middle(own.length >= 3 ? own : offs);
          open = b.t[i]; dn++;
        }
        dayNo[i] = dn; prevOff = b.t[i] - open; hr[i] = Math.floor(prevOff / 3600); lastOfDay[i] = prevOff >= lastOff;
      }
      const same = (i) => i > 0 && day[i] === day[i - 1], sameDay = p.enter < p.exit, entry = new Array(n), exit = new Array(n);
      let held = false;   // 사는 신호 뒤에 파는 신호가 아직 없었는지
      for (let i = 0; i < n; i++) {
        const on = dayNo[i] > 0;
        exit[i] = on && (hr[i] === p.exit || (sameDay && (lastOfDay[i] || (held && !same(i)))));
        if (exit[i]) held = false;
        entry[i] = on && hr[i] === p.enter && !(same(i) && hr[i - 1] === p.enter) && !(sameDay && lastOfDay[i]);
        if (entry[i]) held = true;
      }
      return { entry, exit };
    },
  },
  {
    id: 'buyHold', name: '사서 보유(비교용)', group: '기준',
    desc: '처음에 사서 끝까지 보유합니다. 다른 전략과 견주는 기준입니다.',
    params: [], grid: {},
    signals(b) { return { entry: map(b, () => true), exit: map(b, () => false) }; },
  },
];
for (const s of STRATEGIES) s.defaults = Object.fromEntries(s.params.map((p) => [p.key, p.def]));
// 그 봉 간격에서 쓸 수 있는 전략인지. 간격을 가리지 않는 전략과 직접 쓴 수식은 늘 된다.
// 봉 사이의 시간이 아니라 고른 간격으로 본다: 봉이 빠진 자료에서는 시간만 보고 일봉과 주봉을 헷갈릴 수 있다.
export const fitsInterval = (strat, interval) => !strat.intervals || strat.intervals(interval);
export const strategyById = (id) => STRATEGIES.find((s) => s.id === id);

// ---------------------------------------------------------------- 수식 해석기
// 이름은 우리가 적어 둔 것만 본다(constructor 같은 자바스크립트 내장 이름이 걸리지 않게)
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const ALIASES = { 종가: 'close', 시가: 'open', 고가: 'high', 저가: 'low', 거래량: 'volume', 이평: 'sma', 지수이평: 'ema', 교차: 'cross',
  하향교차: 'crossdown', 최고: 'highest', 최저: 'lowest', 이전: 'ref', 그리고: 'and', 또는: 'or', 아니다: 'not', c: 'close', o: 'open', h: 'high', l: 'low', v: 'volume' };

// 너무 긴 식·너무 깊은 괄호는 실행기의 영어 오류(stack) 대신 우리말로 막는다
const MAX_TOKENS = 2000, MAX_DEPTH = 60;
function tokenize(src) {
  if (!src) throw new Error('수식이 비어 있습니다');
  const re = /\s*(\d+\.?\d*|[A-Za-z_가-힣][A-Za-z0-9_가-힣]*|>=|<=|==|!=|&&|\|\||[-+*/(),<>!])/y;
  const out = []; let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) throw new Error(`수식을 읽을 수 없는 곳: "${src.slice(pos, pos + 12)}"`);
    let tok = m[1];
    if (/^\d/.test(tok)) out.push({ t: 'num', v: parseFloat(tok) });
    else if (/^[A-Za-z_가-힣]/.test(tok)) { const low = tok.toLowerCase(); out.push({ t: 'id', v: own(ALIASES, tok) ? ALIASES[tok] : own(ALIASES, low) ? ALIASES[low] : low }); }
    else out.push({ t: 'op', v: tok === '&&' ? 'and' : tok === '||' ? 'or' : tok });
    if (out.length > MAX_TOKENS) throw new Error(`수식이 너무 깁니다. 이름·숫자·기호를 합쳐 ${MAX_TOKENS.toLocaleString('en-US')}개까지 받습니다`);
    pos = re.lastIndex;
  }
  return out;
}

function parse(tokens) {
  let p = 0, depth = 0;
  const deeper = (f) => { if (++depth > MAX_DEPTH) throw new Error(`괄호나 not 이 너무 여러 겹입니다. ${MAX_DEPTH}겹까지 받습니다`); const v = f(); depth--; return v; };
  const peek = () => tokens[p], eat = (v) => { const k = tokens[p]; if (k && k.v === v) { p++; return true; } return false; };
  const expect = (v) => { if (!eat(v)) throw new Error(`"${v}" 기호가 빠졌습니다`); };
  const orE = () => { let a = andE(); while (eat('or')) a = { op: 'or', a, b: andE() }; return a; };
  const andE = () => { let a = notE(); while (eat('and')) a = { op: 'and', a, b: notE() }; return a; };
  const notE = () => (eat('not') || eat('!') ? { op: 'not', a: deeper(notE) } : cmp());
  const cmp = () => { const a = add(); const k = peek(); if (k && k.t === 'op' && ['>', '<', '>=', '<=', '==', '!='].includes(k.v)) { p++; return { op: k.v, a, b: add() }; } return a; };
  const add = () => { let a = mul(); for (;;) { if (eat('+')) a = { op: '+', a, b: mul() }; else if (eat('-')) a = { op: '-', a, b: mul() }; else return a; } };
  const mul = () => { let a = unary(); for (;;) { if (eat('*')) a = { op: '*', a, b: unary() }; else if (eat('/')) a = { op: '/', a, b: unary() }; else return a; } };
  const unary = () => (eat('-') ? { op: 'neg', a: deeper(unary) } : primary());
  const primary = () => {
    const k = tokens[p++];
    if (!k) throw new Error('수식이 중간에 끝났습니다');
    if (k.t === 'num') return { num: k.v };
    if (k.t === 'id') {
      if (eat('(')) { const args = []; if (!eat(')')) { do args.push(deeper(orE)); while (eat(',')); expect(')'); } return { fn: k.v, args }; }
      return { id: k.v };
    }
    if (k.v === '(') { const e = deeper(orE); expect(')'); return e; }
    throw new Error(`예상하지 못한 기호 "${k.v}"`);
  };
  const tree = orE();
  if (p < tokens.length) throw new Error(tokens[p].v === ',' ? '쉼표는 함수의 괄호 안에서만 씁니다. 숫자 1,000은 쉼표 없이 1000으로 적습니다' : `남는 부분이 있습니다: "${tokens[p].v}"`);
  return tree;
}

const isArr = Array.isArray;
const bin = (a, b, f) => (isArr(a) ? a.map((x, i) => f(x, isArr(b) ? b[i] : b)) : isArr(b) ? b.map((y) => f(a, y)) : f(a, b));
// 참·거짓·모름. 지표가 아직 계산되지 않은 봉(NaN)이나 빈 값과의 비교는 '거짓'이 아니라 '모름'(NaN)이다.
// 거짓으로 두면 not 이 그것을 참으로 뒤집어, not (close > sma(close, 200)) 이 처음 199봉에서 늘 참이 된다.
// 모름은 not 을 거쳐도 모름이고, and 는 한쪽이 거짓이면 거짓, or 는 한쪽이 참이면 참이다. evalFormula 가 마지막에 모름을 거짓으로 센다.
const unk = (x) => x == null || x !== x;
const T = (x) => x === true || (typeof x === 'number' && x !== 0 && !Number.isNaN(x));
const known = (f) => (x, y) => (unk(x) || unk(y) ? NaN : f(x, y));
const and3 = (x, y) => { const a = unk(x), b = unk(y); return (!a && !T(x)) || (!b && !T(y)) ? false : a || b ? NaN : true; };
const or3 = (x, y) => (T(x) || T(y) ? true : unk(x) || unk(y) ? NaN : false);
const not3 = (x) => (unk(x) ? NaN : !T(x));
const crossing = (x, y, f) => x.map((_, i) => (i > 0 && isNum(x[i]) && isNum(y[i]) && isNum(x[i - 1]) && isNum(y[i - 1]) ? f(x, y, i) : NaN));

// 함수마다 [적어도 몇 개, 많아도 몇 개, 바르게 쓴 예]. 모자라거나 남는 값을 말없이 넘기지 않고 오류로 알린다.
export const FORMULA_SIG = {
  sma: [0, 2, 'sma(close, 20)'], ema: [0, 2, 'ema(close, 20)'], wma: [0, 2, 'wma(close, 20)'], hma: [0, 2, 'hma(close, 20)'], rsi: [0, 2, 'rsi(14)'], roc: [0, 2, 'roc(10)'], mom: [0, 2, 'mom(10)'],
  stdev: [0, 2, 'stdev(20)'], zscore: [0, 2, 'zscore(20)'], highest: [0, 2, 'highest(high, 20)'], lowest: [0, 2, 'lowest(low, 20)'],
  macd: [0, 3, 'macd(12, 26, 9)'], macdsignal: [0, 3, 'macdsignal(12, 26, 9)'], macdhist: [0, 3, 'macdhist(12, 26, 9)'], stochk: [0, 3, 'stochk(14, 3, 3)'], stochd: [0, 3, 'stochd(14, 3, 3)'],
  bbupper: [0, 2, 'bbupper(20, 2)'], bbmid: [0, 2, 'bbmid(20)'], bblower: [0, 2, 'bblower(20, 2)'], sar: [0, 2, 'sar(0.02, 0.2)'], supertrend: [0, 2, 'supertrend(10, 3)'],
  atr: [0, 1, 'atr(14)'], adx: [0, 1, 'adx(14)'], pdi: [0, 1, 'pdi(14)'], mdi: [0, 1, 'mdi(14)'], cci: [0, 1, 'cci(20)'], willr: [0, 1, 'willr(14)'], mfi: [0, 1, 'mfi(14)'],
  obv: [0, 0, 'obv()'], vwap: [0, 0, 'vwap()'], dayofweek: [0, 0, 'dayofweek()'], hour: [0, 0, 'hour()'],
  ref: [1, 2, 'ref(close, 1)'], change: [1, 2, 'change(close, 1)'], pct: [1, 2, 'pct(close, 20)'],
  cross: [2, 2, 'cross(close, sma(close, 20))'], crossdown: [2, 2, 'crossdown(close, sma(close, 20))'],
  abs: [1, 1, 'abs(close - open)'], max: [2, Infinity, 'max(open, close)'], min: [2, Infinity, 'min(open, close)'],
};
// 앞에 계열(close 같은 봉마다의 값)을 적어도 되고 빼도 되는 함수. 빼면 종가로 본다: sma(20) = sma(close, 20)
const SRC_FN = new Set(['sma', 'ema', 'wma', 'hma', 'rsi', 'roc', 'mom', 'stdev', 'zscore', 'highest', 'lowest']);
function call(name, args, env) {
  const [lo, hi, ex] = FORMULA_SIG[name], n = args.length;
  if (n < lo) throw new Error(`${name}에는 값이 ${hi === lo ? '' : '적어도 '}${lo}개 필요합니다(지금 ${n}개). 예: ${ex}`);
  if (n > hi) throw new Error(hi ? `${name}에는 값을 ${hi}개까지만 적습니다(지금 ${n}개). 예: ${ex}` : `${name}의 괄호 안에는 아무것도 적지 않습니다. 예: ${ex}`);
  if ((SRC_FN.has(name) && n === 2 && !isArr(args[0])) || (/^(?:ref|change|pct)$/.test(name) && !isArr(args[0]))) throw new Error(`${name}의 첫 자리에는 close 같은 값을 적고, 봉 수는 둘째 자리에 적습니다(지금 첫 자리 ${args[0]}). 예: ${ex.includes(',') ? ex : ex.replace('(', '(close, ')}`);
  if (/^cross/.test(name) && !isArr(args[0]) && !isArr(args[1])) throw new Error(`${name}에 숫자만 두 개 적으면 넘어가는 봉이 생기지 않습니다. 20일선과 60일선이라면 ${name}(sma(close, 20), sma(close, 60))처럼 적습니다`);
  return env.fns[name](args);
}
// 봉 수를 받는 자리(기간·몇 봉 전)는 정수만 받는다.
//  - 음수는 앞으로 올 봉(미래)을 읽는다: ref(close, -1) 은 다음 봉의 종가다. 그래서 막는다.
//  - 0·소수는 지표가 말없이 빈 값(NaN)이나 엉뚱한 값을 내므로 막는다. ref 만 0(지금 봉)을 받는다.
const MAX_BARS = 5000;
function per(x, fn, def = null, min = 1) {
  if (x == null) { if (def == null) throw new Error(`${fn}에는 기간(봉 수)을 적어야 합니다. 예: ${FORMULA_SIG[fn][2]}`); return def; }
  if (isArr(x)) throw new Error(`${fn}의 기간 자리에는 숫자를 써야 합니다. 예: ${FORMULA_SIG[fn][2]}`);
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${fn}의 기간 자리에 숫자가 아닌 값이 있습니다`);
  if (x < 0) throw new Error(/^(?:ref|change|pct)$/.test(fn) ? `${fn}의 봉 수에 음수(${x})는 쓸 수 없습니다. 음수는 앞으로 올 봉(미래)의 값을 읽게 됩니다. n봉 전 값은 ${fn}(close, n)처럼 양수로 적습니다.`
    : `${fn}의 기간에 음수(${x})는 쓸 수 없습니다. 기간은 1 이상의 정수(봉 수)입니다.`);
  if (!Number.isInteger(x)) throw new Error(`${fn}의 기간은 봉 수라서 정수로 적어야 합니다(지금 ${x}).`);
  if (x < min) throw new Error(`${fn}의 기간은 ${min} 이상이어야 합니다(지금 ${x}).`);
  if (x > MAX_BARS) throw new Error(`${fn}의 기간이 너무 깁니다(${x}). ${MAX_BARS}봉까지 받습니다.`);
  return x;
}
// 배수·가속 계수처럼 소수를 받는 자리: 0보다 큰 수만
function posNum(x, fn, def, max = Infinity) {
  if (x == null) return def;
  if (isArr(x) || typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${fn}의 배수 자리에는 숫자를 써야 합니다`);
  if (!(x > 0) || x > max) throw new Error(`${fn}의 배수(계수)는 0보다 ${max === Infinity ? '큰' : `크고 ${max} 이하인`} 수여야 합니다(지금 ${x}).`);
  return x;
}

function makeEnv(b) {
  const n = b.c.length, src = (a, rest) => (isArr(a[0]) ? [a[0], ...a.slice(1)] : [b.c, ...a]);
  const ser = (x) => (isArr(x) ? x : new Array(n).fill(x));
  const off = b.gmtoffset || 0;
  const mac = (a, fn) => I.macd(b.c, per(a[0], fn, 12), per(a[1], fn, 26), per(a[2], fn, 9));
  return {
    vars: { close: b.c, open: b.o, high: b.h, low: b.l, volume: b.v },
    fns: {
      sma: (a) => { const [s, k] = src(a); return I.sma(s, per(k, 'sma')); },
      ema: (a) => { const [s, k] = src(a); return I.ema(s, per(k, 'ema')); },
      wma: (a) => { const [s, k] = src(a); return I.wma(s, per(k, 'wma')); },
      hma: (a) => { const [s, k] = src(a); return I.hma(s, per(k, 'hma')); },
      rsi: (a) => { const [s, k] = src(a); return I.rsi(s, per(k, 'rsi', 14)); },
      roc: (a) => { const [s, k] = src(a); return I.roc(s, per(k, 'roc', 10)); },
      mom: (a) => { const [s, k] = src(a); return I.momentum(s, per(k, 'mom', 10)); },
      stdev: (a) => { const [s, k] = src(a); return I.stddev(s, per(k, 'stdev', 20, 2)); },
      zscore: (a) => { const [s, k] = src(a); return I.zscore(s, per(k, 'zscore', 20, 2)); },
      macd: (a) => mac(a, 'macd').macd,
      macdsignal: (a) => mac(a, 'macdsignal').signal,
      macdhist: (a) => mac(a, 'macdhist').hist,
      bbupper: (a) => I.bollinger(b.c, per(a[0], 'bbupper', 20, 2), posNum(a[1], 'bbupper', 2)).upper,
      bbmid: (a) => { posNum(a[1], 'bbmid', 2); return I.bollinger(b.c, per(a[0], 'bbmid', 20), 2).mid; },   // 배수는 중심선을 바꾸지 않는다. bbupper(20, 2) 와 짝을 맞춰 적을 수 있게 받는다
      bblower: (a) => I.bollinger(b.c, per(a[0], 'bblower', 20, 2), posNum(a[1], 'bblower', 2)).lower,
      atr: (a) => I.atr(b.h, b.l, b.c, per(a[0], 'atr', 14)),
      adx: (a) => I.dmi(b.h, b.l, b.c, per(a[0], 'adx', 14)).adx,
      pdi: (a) => I.dmi(b.h, b.l, b.c, per(a[0], 'pdi', 14)).plusDI,
      mdi: (a) => I.dmi(b.h, b.l, b.c, per(a[0], 'mdi', 14)).minusDI,
      stochk: (a) => I.stochastic(b.h, b.l, b.c, per(a[0], 'stochk', 14), per(a[1], 'stochk', 3), per(a[2], 'stochk', 3)).k,
      stochd: (a) => I.stochastic(b.h, b.l, b.c, per(a[0], 'stochd', 14), per(a[1], 'stochd', 3), per(a[2], 'stochd', 3)).d,
      cci: (a) => I.cci(b.h, b.l, b.c, per(a[0], 'cci', 20, 2)),
      willr: (a) => I.williamsR(b.h, b.l, b.c, per(a[0], 'willr', 14)),
      mfi: (a) => I.mfi(b.h, b.l, b.c, b.v, per(a[0], 'mfi', 14)),
      obv: () => I.obv(b.c, b.v),
      // 분봉이면 차트처럼 거래일마다 다시 쌓는다. 일봉 이상은 자료 처음부터 누적(차트와 같음).
      vwap: () => { const st = []; for (let i = 1; i < Math.min(b.t.length, 51); i++) st.push(b.t[i] - b.t[i - 1]); st.sort((x, y) => x - y);
        const intra = st.length > 0 && st[Math.floor((st.length - 1) / 2)] < 20 * 3600;
        return I.vwap(b.h, b.l, b.c, b.v, intra ? tradeDays(b) : null); },
      sar: (a) => { const af = posNum(a[0], 'sar', 0.02, 1), mx = posNum(a[1], 'sar', 0.2, 1); if (af > mx) throw new Error(`sar의 가속 계수(${af})가 최대값(${mx})보다 큽니다.`); return I.parabolicSar(b.h, b.l, af, mx); },
      supertrend: (a) => I.supertrend(b.h, b.l, b.c, per(a[0], 'supertrend', 10), posNum(a[1], 'supertrend', 3)).dir,
      highest: (a) => { const [s, k] = src(a); return I.highest(s, per(k, 'highest')); },
      lowest: (a) => { const [s, k] = src(a); return I.lowest(s, per(k, 'lowest')); },
      ref: (a) => { const s = ser(a[0]), k = per(a[1], 'ref', 1, 0); return s.map((_, i) => (i >= k ? s[i - k] : NaN)); },
      change: (a) => { const s = ser(a[0]), k = per(a[1], 'change', 1); return s.map((x, i) => (i >= k ? x - s[i - k] : NaN)); },
      pct: (a) => { const s = ser(a[0]), k = per(a[1], 'pct', 1); return s.map((x, i) => (i >= k ? (x / s[i - k] - 1) * 100 : NaN)); },
      cross: (a) => crossing(ser(a[0]), ser(a[1]), I.crossUp),
      crossdown: (a) => crossing(ser(a[0]), ser(a[1]), I.crossDown),
      abs: (a) => (isArr(a[0]) ? a[0].map(Math.abs) : Math.abs(a[0])),
      max: (a) => a.reduce((x, y) => bin(x, y, Math.max)), min: (a) => a.reduce((x, y) => bin(x, y, Math.min)),
      dayofweek: () => b.t.map((t) => new Date((t + off) * 1000).getUTCDay()),
      hour: () => b.t.map((t) => new Date((t + off) * 1000).getUTCHours()),
    },
  };
}

function evalNode(nd, env) {
  if ('num' in nd) return nd.num;
  if ('id' in nd) { if (own(env.vars, nd.id)) return env.vars[nd.id]; if (own(env.fns, nd.id)) return call(nd.id, [], env); throw new Error(`모르는 이름: ${nd.id}`); }
  if ('fn' in nd) {
    if (own(env.vars, nd.fn)) throw new Error(`${nd.fn} 뒤에는 괄호를 쓰지 않습니다. n봉 전 값은 ref(${nd.fn}, n)으로 적습니다`);
    if (!own(env.fns, nd.fn)) throw new Error(`모르는 함수: ${nd.fn}`);
    return call(nd.fn, nd.args.map((a) => evalNode(a, env)), env);
  }
  const a = evalNode(nd.a, env), b2 = nd.b ? evalNode(nd.b, env) : undefined;
  switch (nd.op) {
    case '+': return bin(a, b2, (x, y) => x + y); case '-': return bin(a, b2, (x, y) => x - y);
    case '*': return bin(a, b2, (x, y) => x * y); case '/': return bin(a, b2, (x, y) => x / y);
    case '>': return bin(a, b2, known((x, y) => x > y)); case '<': return bin(a, b2, known((x, y) => x < y));
    case '>=': return bin(a, b2, known((x, y) => x >= y)); case '<=': return bin(a, b2, known((x, y) => x <= y));
    case '==': return bin(a, b2, known((x, y) => x === y)); case '!=': return bin(a, b2, known((x, y) => x !== y));
    case 'and': return bin(a, b2, and3); case 'or': return bin(a, b2, or3);
    case 'not': return isArr(a) ? a.map(not3) : not3(a);
    case 'neg': return isArr(a) ? a.map((x) => -x) : -a;
    default: throw new Error('모르는 연산');
  }
}

// 수식 문자열을 봉마다의 참/거짓 배열로 바꾼다. 예: "close > sma(close, 20) and rsi(14) < 70"
export function evalFormula(text, bars) {
  const v = evalNode(parse(tokenize(String(text || '').trim())), makeEnv(bars));
  const arr = isArr(v) ? v : new Array(bars.c.length).fill(v);
  return arr.map(T);
}

// 끝난 봉(to 까지) 가운데 최근 span 개에서 식이 참이었던 횟수. { hit, of, kind }  kind: 'never' 한 번도 없음, 'often' 절반 넘게, '' 그 사이
// 뜻과 다르게 쓴 식은 대개 한 번도 참이 아니거나 거의 늘 참이다
export function trueCount(on, from, to, span = 252) {
  const a = Math.max(from, to - span + 1), of = Math.max(0, to - a + 1); let hit = 0; for (let i = a; i <= to; i++) if (on[i]) hit++;
  return { hit, of, kind: !of ? '' : !hit ? 'never' : hit > of / 2 ? 'often' : '' };
}

// 수식의 값을 숫자 그대로 받는다(지표 값을 차트에 그릴 때)
export function evalSeries(text, bars) {
  const v = evalNode(parse(tokenize(String(text || '').trim())), makeEnv(bars));
  return (isArr(v) ? v : new Array(bars.c.length).fill(v)).map((x) => (x === true ? 1 : x === false ? 0 : x));
}

// 거래량을 보는 식인지(한글 이름도 같은 것으로 본다). 읽을 수 없는 식이면 false: 그때는 오류 글이 따로 나온다
const VOLUME = ['volume', 'mfi', 'obv', 'vwap'];
export function usesVolume(src) { try { return tokenize(src).some((x) => x.t === 'id' && VOLUME.includes(x.v)); } catch (e) { return false; } }

export function formulaStrategy(entryText, exitText, shortText = '', coverText = '') {
  return {
    id: 'formula', name: '직접 쓴 수식 전략', params: [], defaults: {}, grid: {},
    signals(b) {
      const s = { entry: evalFormula(entryText, b), exit: evalFormula(exitText, b) };
      if (shortText && shortText.trim()) { s.short = evalFormula(shortText, b); s.cover = coverText && coverText.trim() ? evalFormula(coverText, b) : s.entry; }
      return s;
    },
  };
}

export const FORMULA_EXAMPLES = [
  { label: '60일선 위에서 RSI 눌림', entry: 'close > sma(close, 60) and rsi(14) < 40', exit: 'rsi(14) > 65 or close < sma(close, 60)' },
  { label: '20일 고가 돌파 + 거래량', entry: 'close > ref(highest(high, 20), 1) and volume > 1.5 * sma(volume, 20)', exit: 'close < sma(close, 20)' },
  { label: 'MACD 교차 + ADX 추세', entry: 'cross(macd(), macdsignal()) and adx(14) > 20', exit: 'crossdown(macd(), macdsignal())' },
  { label: '볼린저 하단 + 장기 상승', entry: 'close < bblower(20, 2) and close > sma(close, 200)', exit: 'close > bbmid(20)' },
  { label: '한글 이름으로 쓰기', entry: '종가 > 이평(종가, 20) 그리고 이평(종가, 20) > 이평(종가, 60)', exit: '종가 < 이평(종가, 20)' },
];
