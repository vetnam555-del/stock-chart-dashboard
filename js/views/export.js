// AI 내보내기: 지금 종목의 봉 자료와 지표 값을 AI에 붙여 넣기 좋은 글자(요약 글·JSON·CSV)로 바꿔 준다.
// 이 화면은 글자를 만들어 줄 뿐 어떤 AI 서비스에도 보내지 않는다.
import { h, mount, fmt, card, note, fill, stat, button, segmented, checkbox, store, download, copyText, csv } from '../ui/dom.js';
import { tradeStop } from '../lib/analysis.js';
import { agentSnapshot } from '../lib/aiexport.js';
import { foldSnap } from '../lib/paper.js';
import { warmRange, splitPre } from '../lib/warmup.js';
import { symbolTitle, loadCore, stopPrice } from './common.js';
import { INTERVALS, RANGE_LABEL, isIntraday, tailNote, openVolumeNote, openPriceNote, UNIT_NAME } from '../data/api.js';

const head = (t, sub) => h('div', { class: 'row', style: { width: '100%' } }, h('h3', null, t), sub ? h('span', { class: 'sub' }, sub) : null);
const group = (label, control) => h('div', { class: 'field' }, h('span', { class: 'field-l' }, label), control);
const FORMS = [['text', '요약 글', 'txt', 'text/plain;charset=utf-8'], ['json', 'JSON', 'json', 'application/json'], ['csv', 'CSV', 'csv', 'text/csv;charset=utf-8']];
const FIELDS = [['time', '봉 시각(거래소 현지 시각)'], ['open·high·low·close', '시가·고가·저가·종가'], ['volume', '거래량'], ['sma20·sma60·sma200', '단순 이동평균'], ['ema20', '지수 이동평균'], ['rsi14', 'RSI(14)'], ['macd·macdSignal', 'MACD(12,26)와 시그널(9)'],
  ['bbUpper·bbLower', '볼린저 밴드(20, 2) 위·아래'], ['atr14', 'ATR(14)'], ['adx14', 'ADX(14)'], ['obv', 'OBV']];

// AI에게 붙여 넣을 때 쓸 질문 틀. 사라·팔라는 답을 요구하지 않도록 썼다.
const TEMPLATES = [
  ['추세 요약', (x) => `아래는 ${x.name}(${x.symbol})의 ${x.iv}봉 최근 ${x.n}개와 지표 값입니다.\n숫자에 근거해 다음 세 가지를 나눠 정리해 주세요.\n1. 지금 추세의 방향과 세기 (어느 행의 어떤 값에서 그렇게 봤는지 함께)\n2. 추세가 바뀌었다고 볼 만한 구체적인 조건 (가격이나 지표의 수치로)\n3. 이 자료만으로는 알 수 없는 것\n사거나 팔라는 권유는 하지 말고, 추측은 추측이라고 표시해 주세요.`],
  ['위험 요인 점검', (x) => `아래는 ${x.name}(${x.symbol})의 ${x.iv}봉 최근 ${x.n}개와 지표 값입니다.\n변동성, 낙폭, 거래량 변화, 지지 가격대 이탈 가능성 같은 위험 요인을 큰 것부터 나열해 주세요.\n요인마다 (가) 근거가 된 날짜와 값 (나) 그 위험이 현실이 됐는지 확인할 수 있는 관찰 지표를 적어 주세요.\n자료에 없는 사실(실적, 뉴스 등)은 지어내지 말고 "자료에 없음"이라고 적어 주세요.`],
  ['반대 근거 찾기', (x) => `제가 보는 종목은 ${x.name}(${x.symbol})이고, [강세 / 약세 중 하나를 적으세요]로 보고 있습니다.\n아래 자료에서 제 생각과 어긋나는 근거만 골라 주세요.\n근거마다 날짜와 값을 적고, 그 근거가 약할 수 있는 이유도 함께 적어 주세요.\n제 생각을 지지하는 근거는 적지 않아도 됩니다. 결론이나 매매 권유는 필요 없습니다.`],
  ['신호 뒤 움직임 계산', (x) => `아래 자료의 "신호" 목록에 있는 항목마다, 신호가 난 날 종가를 기준으로 5봉 뒤와 20봉 뒤 수익률을 표의 종가로 직접 계산해 표로 보여 주세요.\n계산할 수 없는 경우(뒤에 봉이 모자람)는 빈칸으로 두세요.\n표본이 몇 개인지 밝히고, 이 정도 표본으로는 일반화할 수 없다는 점을 분명히 적어 주세요. (${x.name} ${x.symbol}, ${x.iv}봉)`],
  ['자료 오류 찾기', (x) => `아래는 ${x.name}(${x.symbol})의 ${x.iv}봉 자료입니다.\n빠진 날짜, 고가가 저가보다 낮은 행, 앞뒤 봉에 비해 비정상적으로 큰 변동, 거래량이 0인 행처럼 자료 오류로 의심되는 곳을 찾아 날짜와 함께 알려 주세요.\n분석이나 전망은 하지 말고 자료 점검만 해 주세요.`],
];

export default {
  id: 'export', title: 'AI 내보내기', uses: ['symbol', 'interval'],
  async render(root, ctx) {
    const S = ctx.state, sym = S.symbol, ivName = (INTERVALS.find((x) => x[0] === S.interval) || [0, S.interval])[1];
    let n = +store.get('export:n', 120); if (![60, 120, 250].includes(n)) n = 120;
    let form = store.get('export:form', 'text'); if (!FORMS.some((f) => f[0] === form)) form = 'text';
    let pretty = false, b = null, pre = null, preNote = '', snap = null, alive = true, core = null;
    const el = { ctl: h('div', { class: 'row' }), out: h('div', { class: 'col' }), raw: h('div', { class: 'col' }), tpl: h('div', { class: 'col' }) };
    const current = () => (form === 'text' ? snap.text : form === 'csv' ? snap.csv : pretty ? JSON.stringify(JSON.parse(snap.json), null, 1) : snap.json);
    const info = () => ({ name: S.name, symbol: sym, iv: ivName, n: snap.summary.bars });
    const size = (t) => `${fmt.int(t.length)}자 · 대략 ${fmt.int(Math.round(t.length / 4))}~${fmt.int(Math.round(t.length / 2))} 토큰`;

    const drawOut = () => {
      if (!alive) return;
      const halt = (core && core.stop) || tradeStop(b), tn = tailNote(b), notes = [UNIT_NAME[b.currency] && `값의 단위 ${b.currency}: ${UNIT_NAME[b.currency]}.`, tn && `${tn.text}.`, openPriceNote(b), openVolumeNote(b), b.gapBeforeLast && '마지막 봉의 바로 앞 거래일은 값이 비어 있어 빠졌습니다.', b.droppedBars && `값이 빠진 봉 ${b.droppedBars}개는 뺐습니다.`, preNote, halt && `이 종목은 마지막 거래가 ${fmt.date(halt.t, b.gmtoffset)}로 ${halt.days}일 전입니다. 아래의 지표와 위험 값은 지금의 시장을 말해 주지 않습니다.${core ? stopPrice(core) : ''}`].filter(Boolean);
      snap = agentSnapshot(b, { bars: n, symbol: sym, name: S.name, interval: S.interval, currency: b.currency, pre, notes });
      const t = current(), f = FORMS.find((x) => x[0] === form), sm = snap.summary;
      mount(el.out, h('div', { class: 'stats' }, stat('담은 봉', `${sm.bars}개`, `${ivName}봉 · 마지막 ${sm.lastTime}`), stat('글자 수', `${fmt.int(t.length)}자`, `${fmt.int(t.split('\n').length)}줄`), stat('대략의 토큰 수', `${fmt.int(Math.round(t.length / 4))}~${fmt.int(Math.round(t.length / 2))}`, '글자 수 ÷ 4 ~ ÷ 2로 어림'),
        stat('마지막 종가', fmt.price(sm.lastClose, b.currency), `${b.currency} · 직전 봉 대비 ${fmt.spct(sm.changePct / 100, 2)}`), stat('신호·캔들 모양', `${sm.eventsTotal != null ? sm.eventsTotal : sm.events.length} · ${sm.candlePatterns.length}건`, '담은 구간에서 찾은 것')),
        h('div', { class: 'row' }, button('복사', () => copyText(t), 'primary'), button(`내려받기 (.${f[2]})`, () => download(`${sym}_${S.interval}_최근${sm.bars}봉.${f[2]}`, t, f[3])), form === 'json' ? checkbox('들여쓰기 해서 보기(글자 수가 늘어남)', pretty, (v) => { pretty = v; drawOut(); }) : null),
        h('pre', { class: 'code', tabindex: 0, 'aria-label': '내보낼 글자' }, t),
        note(sm.bars < n ? `이 기간에 받은 봉이 ${b.c.length}개뿐이라 모두 담았습니다. ` : '', [halt && `마지막 거래가 ${fmt.date(halt.t, b.gmtoffset)}로 ${halt.days}일 전인 종목입니다. 지표와 위험 값은 지금의 시장을 말해 주지 않습니다.${core ? stopPrice(core) : ''}`, preNote, snap.barNote, snap.blankNote].filter(Boolean).map((x) => `${x} `), '토큰 수는 AI마다 세는 법이 달라 어림값입니다(한글이 많으면 위쪽, 숫자·영문이 많으면 아래쪽에 가깝습니다).'));
      drawTpl();
    };
    const drawCtl = () => mount(el.ctl, group('담을 최근 봉 수', segmented([[60, '60'], [120, '120'], [250, '250']], n, (v) => { n = +v; store.set('export:n', n); drawOut(); }, '담을 최근 봉 수')), group('꼴', segmented(FORMS.map((f) => [f[0], f[1]]), form, (v) => { form = v; store.set('export:form', v); drawOut(); }, '꼴')),
      h('span', { class: 'muted' }, `${S.name} (${sym}) · ${ivName}봉 · 기간 ${RANGE_LABEL[S.range] || S.range} · 받은 봉 ${b.c.length}개. 봉 간격과 기간은 화면 위쪽 단추를 따릅니다.`));
    const drawRaw = () => {
      const intraday = isIntraday(S.interval), hasAdj = Array.isArray(b.adj) && b.adj.length === b.c.length, rows = [['time', 'open', 'high', 'low', 'close', 'volume', ...(hasAdj ? ['adjclose'] : [])]];
      for (let i = 0; i < b.c.length; i++) rows.push([fmt.bar(b.t[i], b.gmtoffset, intraday), b.o[i], b.h[i], b.l[i], b.c[i], b.v[i], ...(hasAdj ? [b.adj[i]] : [])]);
      const text = csv(rows);
      mount(el.raw, h('div', { class: 'row' }, button(`원자료 CSV 내려받기 (${fmt.int(b.c.length)}행)`, () => download(`${sym}_${S.interval}_${S.range}_ohlcv.csv`, text, 'text/csv;charset=utf-8')), button('복사', () => copyText(text)), h('span', { class: 'muted' }, size(text))),
        note(`받은 봉 전체(${fmt.bar(b.t[0], b.gmtoffset, intraday)} ~ ${fmt.bar(b.t[b.t.length - 1], b.gmtoffset, intraday)})의 시가·고가·저가·종가·거래량입니다. 시각은 거래소 현지 시각입니다. 가격은 액면분할만 반영한 값이고, `,
          hasAdj ? 'adjclose 열은 배당까지 반영한 수정 종가입니다.' : '이 봉 간격에는 배당까지 반영한 수정 종가(adjclose)가 없어 넣지 않았습니다.', b.droppedBars ? ` 값이 빠진 봉 ${b.droppedBars}개는 뺐습니다.` : '', b.snapFolded ? ' 출처가 마지막에 덧붙인 현재 값 한 줄은 마지막 봉에 합쳤습니다(차트와 같음).' : '', ' 출처: 웹 체험판(가상자산은 바이낸스·빗썸의 실제 시세, 예시 종목은 지어낸 값).'));
    };
    const drawTpl = () => mount(el.tpl, TEMPLATES.map(([title, make]) => { const q = make(info()), all = `${q}\n\n--- 자료 (${FORMS.find((x) => x[0] === form)[1]}) ---\n${form === 'csv' ? `${snap.summary.about.join('\n')}\n\n` : ''}${current()}`;
      return h('div', { class: 'step' }, h('h4', null, title), h('pre', { class: 'code', style: { whiteSpace: 'pre-wrap', maxHeight: '150px' } }, q),
        h('div', { class: 'row', style: { marginTop: '4px' } }, button('틀만 복사', () => copyText(q), 'sm'), button('틀 + 자료 복사', () => copyText(all), 'sm'), h('span', { class: 'muted' }, `틀 + 자료: ${size(all)}`))); }),
      note("'틀 + 자료 복사'는 위에서 고른 꼴(요약 글·JSON·CSV)과 봉 수 그대로 붙입니다. 틀은 근거가 된 날짜와 값을 함께 적게 하고, 매매 권유를 요구하지 않도록 썼습니다. AI의 답은 틀릴 수 있으니 숫자는 화면의 값과 직접 견줘 보세요."));

    root.append(h('div', { class: 'view-h' }, h('h2', null, 'AI 내보내기'), h('span', { class: 'sub' }, `${symbolTitle(S)}의 봉 자료와 지표를 AI가 읽기 좋은 글자로`)),
      h('section', { class: 'card' }, h('div', { class: 'card-b' }, h('p', { style: { fontWeight: '700', margin: '0' } }, '이 화면은 글자를 만들어 줄 뿐 어떤 AI 서비스에도 보내지 않습니다.'),
        note('복사하거나 내려받은 글자를 어디에 붙여 넣을지는 직접 정합니다. 붙여 넣는 서비스의 이용 약관과 자료 처리 방식은 따로 확인해 주세요.'))),
      h('div', { class: 'grid g2', style: { marginTop: '12px' } },
        h('div', { class: 'col', style: { gap: '12px' } }, card(head('숫자 요약', '지표 값과 신호를 함께 담음'), el.ctl, el.out),
          card(head('원자료', '받은 봉 전체'), el.raw)),
        h('div', { class: 'col', style: { gap: '12px' } }, card(head('질문 틀', 'AI에게 붙여 넣을 때'), el.tpl),
          card(head('담기는 값'), h('dl', { class: 'kv' }, FIELDS.map(([k, v]) => [h('dt', null, k), h('dd', { style: { textAlign: 'left' } }, v)])),
            note('요약에는 이 밖에 기술 근거 점수(-1 약세 ~ +1 강세), 연 변동성, 최대 낙폭, 지지·저항 가격대, 담은 구간의 신호와 캔들 모양이 들어갑니다. 연 변동성과 최대 낙폭은 담은 구간이 아니라 약 1년 치로 잰 값이며, 잰 날짜를 함께 적습니다. 모두 화면의 차트·신호와 같은 계산입니다.')))));
    fill(el.out, async () => {
      // 차트 보기처럼 고른 기간보다 앞선 봉을 더 받아 지표를 계산한다. 앞선 봉을 못 받으면 빈칸이 남고 그 사실을 적는다
      const wr = warmRange(S.interval, S.range), long = wr ? ctx.bars(S.interval, wr).catch(() => null) : null;
      b = foldSnap(await ctx.bars(), S.interval); if (b.c.length < 3) throw new Error('봉이 너무 적어 요약을 만들 수 없습니다');
      const got = await long; if (!alive) return null; pre = splitPre(got, b);
      // 고른 기간이 자료의 처음이라 앞선 봉이 본래 없는 종목은 차트도 같은 봉으로 셈하므로 적지 않는다
      preNote = wr && !pre && !(got && got.t.length && got.t[0] >= b.t[0]) ? '앞선 봉을 받지 못해 고른 기간의 봉만으로 계산했습니다. 기간 첫머리의 지표와 신호는 차트와 다를 수 있습니다.' : '';
      drawCtl(); drawRaw(); setTimeout(drawOut, 0);
      loadCore(ctx).then((a) => { if (alive && a.symbol === sym && a.stop) { core = a; drawOut(); } }).catch(() => {});   // 종합 판단과 같은 기준으로 본 '멈춘 종목'
      return null;
    });
    return () => { alive = false; };
  },
};
