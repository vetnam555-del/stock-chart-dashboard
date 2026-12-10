// 모든 화면이 같이 쓰는 부분의 검산: 봉의 날짜(서머타임), 값의 단위와 자릿수, 비교 지수, 나눠 묻기, 일부만 받은 답. 실행: jsc -m tests/base.mjs
import * as A from '../web/js/data/api.js';
import { fmt, inkOn, luminance, partialNote, josa, termOf } from '../web/js/ui/dom.js';
import * as E from '../web/js/lib/econcal.js';
import * as J from '../web/js/lib/journal.js';

const out = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0; const fails = [];
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); } };
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const day = (b, i) => fmt.date(b.t[i], b.gmtoffset), wd = (b, i) => new Date((b.t[i] + b.gmtoffset) * 1000).getUTCDay();

// ---- 가짜 서버
let calls = [], answer = null;
globalThis.fetch = (url) => { calls.push(url); let r; try { r = answer(url); } catch (e) { return Promise.reject(e); } const { status = 200, body } = r; return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) }); };
const q = (url) => Object.fromEntries((url.split('?')[1] || '').split('&').filter(Boolean).map((x) => x.split('=').map(decodeURIComponent)));
const utc = (y, m, d, hh = 0, mi = 0) => Date.UTC(y, m - 1, d, hh, mi) / 1000;
const bars = (symbol, t, meta, extra = {}) => { const n = t.length, f = (k) => Array.from({ length: n }, (_, i) => 100 + i + k); return { symbol, t, o: f(0), h: f(1), l: f(-1), c: f(0.5), v: f(0), adj: null, dividends: [], splits: [], meta: { symbol, ...meta }, ...extra }; };

const run = async () => {
  // ---- 봉의 날짜
  const NY = { exchangeTimezoneName: 'America/New_York', gmtoffset: -18000, currency: 'USD', instrumentType: 'EQUITY' };
  const months = [utc(2026, 5, 1, 4), utc(2026, 6, 1, 4), utc(2026, 10, 1, 4), utc(2026, 11, 1, 4), utc(2026, 12, 1, 5)];
  answer = () => ({ body: bars('AAPL', months, NY, { interval: '1mo', dividends: [{ t: utc(2026, 5, 11, 13, 30), amount: 0.27 }] }) });
  let b = await A.getBars('AAPL', '1mo', '5y');
  eq('미국 월봉의 날짜는 그 달 1일(지금이 겨울이어도 여름 봉이 전달 말일로 밀리지 않음)', months.map((_, i) => day(b, i)), ['2026-05-01', '2026-06-01', '2026-10-01', '2026-11-01', '2026-12-01']);
  eq('받은 그대로의 시각은 tRaw 에 남음', b.tRaw, months);
  check('배당 시각도 같이 옮김(현지 09:30)', fmt.time(b.dividends[0].t, b.gmtoffset) === '09:30', fmt.time(b.dividends[0].t, b.gmtoffset));
  // 환율 일봉: 런던 0시로 찍혀 온다. 2026-10-19(월)~10-30(금) 은 서머타임이 끝나는 10-25 를 걸친다
  const days = []; for (let d = 19; d <= 30; d++) if (![24, 25].includes(d)) days.push(utc(2026, 10, d) - (d < 25 ? 3600 : 0));
  answer = () => ({ body: bars('KRW=X', days, { exchangeTimezoneName: 'Europe/London', gmtoffset: 0, currency: 'KRW', instrumentType: 'CURRENCY' }, { interval: '1d' }) });
  b = await A.getBars('KRW=X', '1d', '1y');
  eq('원/달러 일봉에 일요일 봉이 없고 금요일 봉이 있음', days.map((_, i) => wd(b, i)), [1, 2, 3, 4, 5, 1, 2, 3, 4, 5]);
  eq('환율의 단위는 원/달러, 돈으로 셈할 때는 원', [b.currency, b.money, b.tz], ['KRW/USD', 'KRW', 'Europe/London']);
  const seoul = [utc(2026, 6, 1), utc(2026, 12, 1)];
  answer = () => ({ body: bars('005930.KS', seoul, { exchangeTimezoneName: 'Asia/Seoul', gmtoffset: 32400, currency: 'KRW', instrumentType: 'EQUITY' }, { interval: '1d' }) });
  b = await A.getBars('005930.KS', '1d', '1y');
  check('서머타임이 없는 시장은 그대로', b.dstShifted === 0 && b.t === b.tRaw && day(b, 0) === '2026-06-01');
  // 바뀌는 날의 분봉: 뉴욕 2026-11-01 일요일 02시에 한 시간 늦춰진다. 선물은 그날 18시에 열린다
  const fut = [utc(2026, 10, 30, 20), utc(2026, 11, 1, 23), utc(2026, 11, 2, 0)];
  answer = () => ({ body: bars('GC=F', fut, { ...NY, instrumentType: 'FUTURE' }, { interval: '60m' }) });
  b = await A.getBars('GC=F', '60m', '1mo');
  eq('서머타임이 끝나는 날의 분봉도 봉마다 제 시각', fut.map((_, i) => fmt.bar(b.t[i], b.gmtoffset, true)), ['2026-10-30 16:00', '2026-11-01 18:00', '2026-11-01 19:00']);

  // ---- 값의 단위와 자릿수
  eq('단위: 지수·금리·환율·펜스', ['^KS11', '^TNX', 'EURUSD=X', 'JPY=X', 'SHEL.L', '2YY=F', 'DX-Y.NYB'].map((s) => A.priceUnit(s, { currency: { '^KS11': 'KRW', 'SHEL.L': 'GBp' }[s] || 'USD', instrumentType: s === 'DX-Y.NYB' ? 'INDEX' : 'EQUITY' })), ['pt', '%', 'USD/EUR', 'JPY/USD', 'GBp', '%', 'pt']);
  eq('큰 단위로', [A.majorUnit('GBp'), A.majorUnit('KRW'), A.majorUnit('USX')], [{ ccy: 'GBP', per: 100 }, { ccy: 'KRW', per: 1 }, { ccy: 'USD', per: 100 }]);
  eq('자릿수: 원화 주식은 정수, 코스피 지수와 환율은 소수 둘째', [fmt.price(71200, 'KRW'), fmt.price(5260.88, 'pt'), fmt.price(1318.859, 'KRW/USD'), fmt.price(161.234, 'JPY/USD'), fmt.price(1.08532, 'USD/EUR'), fmt.price(4.251, '%')], ['71,200', '5,260.88', '1,318.86', '161.23', '1.0853', '4.251']);
  eq('엔화 주식: 3,000엔 아래는 소수 첫째까지(0.5엔 단위가 있다)', [fmt.price(2345.5, 'JPY'), fmt.price(18210, 'JPY')], ['2,345.5', '18,210']);
  eq('아주 작은 값도 뜻있는 숫자 네 자리', [fmt.price(0.0000034012, 'USD'), fmt.price(0.0095, 'USD'), fmt.price(0.0504, 'USD'), fmt.price(0, 'USD'), fmt.price(0, 'KRW')], ['0.000003401', '0.009500', '0.0504', '0.00', '0']);
  eq('큰 수: 반올림해서 다음 단위가 되면 다음 단위로', [fmt.compact(99999999), fmt.compact(999999999999), fmt.compact(1e12), fmt.compact(12345), fmt.compact(-250000000), fmt.compact(99999)], ['1.0억', '1.00조', '1.00조', '1.2만', '-2.5억', '10.0만']);
  const now = Date.now() / 1000;
  eq('지난 시간', [now - 30, now - 3595, now - 86000, now - 3 * 86400].map(fmt.ago), ['방금', '1시간 전', '1일 전', '3일 전']);
  eq('기록의 시각은 그때 그곳의 시각으로', [fmt.at(utc(2026, 7, 1, 13, 30), 'America/New_York'), fmt.at(utc(2026, 12, 1, 14, 30), 'America/New_York'), fmt.at(utc(2026, 12, 1), 'Asia/Seoul', false)], ['2026-07-01 09:30', '2026-12-01 09:30', '2026-12-01']);
  const ratio = (a, c) => { const x = luminance(a) + 0.05, y = luminance(c) + 0.05; return Math.max(x, y) / Math.min(x, y); };
  let worst = 99; for (const bg of ['#e2493f', '#2f7de0', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#f2a600', '#777777', '#ffffff', '#000000']) worst = Math.min(worst, ratio(bg, inkOn(bg)));
  check('색 칸 위 글자의 대비가 4.1 보다 큼', worst > 4.1, String(worst));

  // ---- 시장 이름과 비교 지수
  const B = (s) => { const x = A.benchmarkFor(s); return [x.symbol, x.away, x.total]; };
  eq('비교 지수: 나라마다 제 지수', ['SAP.DE', 'SHEL.L', 'MC.PA', 'RY.TO', 'BHP.AX', 'RELIANCE.NS', '247540.KQ', '005930.KS', '002594.SZ', 'NVDA', 'BRK-B', 'BRK.B'].map((s) => B(s)[0]), ['^GDAXI', '^FTSE', '^FCHI', '^GSPTSE', '^AXJO', '^NSEI', '^KQ11', '^KS11', '399001.SZ', '^GSPC', '^GSPC', '^GSPC']);
  eq('독일 지수는 배당을 넣은 지수라고 알림', B('SAP.DE'), ['^GDAXI', false, true]);
  eq('다른 시간에 마감하는 지수를 S&P 500 과 견주면 away', ['^KS11', '^N225', '^GDAXI', '000001.SS', 'PTT.BK'].map((s) => B(s)), [['^GSPC', true, false], ['^GSPC', true, false], ['^GSPC', true, false], ['^GSPC', true, false], ['^GSPC', true, false]]);
  eq('뉴욕과 같은 시간에 거래하는 것은 away 가 아님', ['^IXIC', '^GSPC', 'GC=F', 'KRW=X', 'DX-Y.NYB', 'BTC-USD', 'ETH-USD'].map((s) => B(s)), [['^GSPC', false, false], ['^GSPC', false, false], ['^GSPC', false, false], ['^GSPC', false, false], ['^GSPC', false, false], ['^GSPC', false, false], ['BTC-USD', false, false]]);
  eq('시장 이름', ['SAP.DE', 'NVDA', '005930.KS', 'XYZ.QQ', 'DX-Y.NYB', 'CLF27.NYM'].map(A.marketName), ['독일', '미국', '한국', '기타', '지수', '선물']);
  eq('손으로 친 기호', ['brk.b', ' nvda ', 'sap.de', 'BF.A'].map(A.normalizeSymbol), ['BRK-B', 'NVDA', 'SAP.DE', 'BF-A']);
  eq('글자가 든 한국 종목코드', ['0193W0.KS', '00088K.KS', '005930.KS', 'AAPL', '12345.KS'].map(A.yahooToKrCode), ['0193W0', '00088K', '005930', null, null]);
  check('미국·한국 상장 가름', A.isUsListed('BRK-B') && !A.isUsListed('SAP.DE') && !A.isUsListed('BTC-USD') && A.isKrListed('0193W0.KS') && !A.isKrListed('NVDA'));

  // ---- 뉴스 검색어: 회사 이름 가운데는 건드리지 않음
  const N = { 'Cincinnati Financial Corporation': 'Cincinnati Financial', 'Principal Financial Group Inc': 'Principal Financial Group', 'Incyte Corp.': 'Incyte', 'QUALCOMM Incorporated': 'QUALCOMM', 'U.S. Bancorp': 'U.S. Bancorp', 'Merck & Co., Inc.': 'Merck & Co.', 'Samsung Electronics Co., Ltd.': 'Samsung Electronics', 'ASML Holding N.V.': 'ASML Holding', 'Banco Santander, S.A.': 'Banco Santander', 'Booking Holdings Inc.': 'Booking', 'Coca-Cola Co': 'Coca-Cola Co', 'Corpay, Inc.': 'Corpay' };
  eq('회사 이름의 꼬리만 덜기', Object.keys(N).map(A.plainName), Object.values(N));
  eq('이름이 꼬리뿐이면 기호로', A.newsQuery('XX', 'Inc.').q, 'XX XX stock');

  // ---- 조사와 용어 풀이
  eq('받침에 맞는 조사', [josa('애플', '을/를'), josa('삼성전자', '을/를'), josa('애플 (AAPL)', '이/가'), josa('NVDA', '은/는'), josa('20%', '으로/로'), josa('9.45', '과/와'), josa('코스닥', '으로/로'), josa('서울', '으로/로'), josa('S&P 500', '을/를'), josa('6', '으로/로')], ['애플을', '삼성전자를', '애플 (AAPL)이', 'NVDA는', '20%로', '9.45와', '코스닥으로', '서울로', 'S&P 500을', '6으로']);
  check('용어 풀이: 이름표 그대로일 때만, 자바스크립트가 원래 가진 이름에는 걸리지 않음', /순이익/.test(termOf('PER')) && termOf('없는 말') === null && termOf('constructor') === null && termOf(null) === null);

  // ---- 경제 일정의 이름
  const en = (e, c = 'United States') => { const x = E.econName(e, c); return [x.ko, x.level, x.kind]; };
  eq('경제 일정 이름', [en('Fed Interest Rate Decision'), en('Nonfarm Payrolls'), en('Core CPI'), en('CFTC Gold speculative net positions'), en('10-Year Note Auction'), en('United States - Christmas - Early close at 13:00'), en('German CPI', 'Germany'), en('HCOB Eurozone Manufacturing PMI', 'Euro Zone'), en('ECB President Lagarde Speaks', 'Euro Zone'), en('Fed Waller Speaks'), en('Something New')],
    [['연준 기준금리 결정', 3, 'rate'], ['비농업 취업자 수', 3, 'data'], ['근원 소비자물가(식품·에너지 뺌)', 3, 'data'], ['금 선물 투기적 순매수(CFTC)', 1, 'position'], ['10년 만기 국채 입찰', 2, 'auction'], ['증시 일찍 마감(현지 13:00)', 2, 'holiday'], ['소비자물가', 3, 'data'], ['제조업 구매관리자지수', 2, 'data'], ['유럽중앙은행 총재 연설(Lagarde)', 3, 'speech'], ['연준 인사 연설(Waller)', 1, 'speech'], ['Something New', 1, 'other']]);
  eq('나온 값과 예상', [E.econValue('3.7%'), E.econValue('215K'), E.econValue('-1.20M'), E.econValue('$-45.2B'), E.econValue('n/a')], [{ v: 3.7, unit: '%' }, { v: 215000, unit: '' }, { v: -1200000, unit: '' }, { v: -45200000000, unit: '' }, null]);
  eq('예상보다 높음·낮음·같음', [['3.8%', '3.7%'], ['200K', '0.215M'], ['0.2%', '0.20%'], ['1%', '5K'], [null, '1%']].map(([a, c]) => { const x = E.econSurprise({ actual: a, consensus: c }); return x && x.dir; }), [1, -1, 0, null, null]);
  const er = E.econRows({ days: [{ date: '2026-12-10', rows: [[1, 'United States', 'CPI', null, '0.3%', '0.2%'], [1, 'United States', 'CPI', null, '3.7%', '3.6%'], [2, 'Japan', 'PPI', null, null, null], [3, 'United States', 'Redbook', null, null, null]] }] }, { minLevel: 2 });
  check('펼치기: 정도로 거르고, 같은 이름이 두 번이면 알림', er.length === 3 && er[0].twin && er[1].twin && !er[2].twin && er[2].countryKo === '일본' && er[0].date === '2026-12-10', er);

  // ---- 일지 항목
  const je = (x) => J.cleanEntry({ id: 'a', date: '2026-12-10', symbol: 'vod.l', side: 'long', status: 'open', entry: 100, stop: 90, target: 130, qty: 50, currency: 'GBp', ...x });
  eq('일지: 펜스 표기는 대문자로 바꾸지 않음', [je().currency, je({ currency: 'usd' }).currency, je({ currency: 'KRW/USD' }).currency], ['GBp', 'USD', 'KRW/USD']);
  eq('일지: 펜스 손익은 파운드로', (() => { const r = J.entryResult(je({ status: 'closed', exit: 120 })); return [r.per, r.pnl, r.r, r.ret, r.ccy]; })(), [20, 10, 2, 0.2, 'GBP']);
  const op = J.openResult(je(), 110), os = J.openResult(je({ side: 'short', stop: 120, target: 80, currency: 'USD', symbol: 'AAPL' }), 125);
  eq('일지: 보유 중 손익', [op.per, op.pnl, op.r, op.lossAtStop, op.stopHit, op.targetHit], [10, 5, 1, -5, false, false]); check('손절까지 거리', Math.abs(op.toStop - (90 / 110 - 1)) < 1e-12);
  eq('일지: 숏의 손익과 손절 닿음', [os.per, os.pnl, os.r, os.lossAtStop, os.stopHit, os.ccy], [-25, -1250, -1.25, -1000, true, 'USD']);
  eq('일지: 차트에 그릴 선은 그 종목의 닫지 않은 것만', J.planLines([je(), je({ id: 'b', status: 'closed', exit: 1 }), je({ id: 'c', symbol: 'AAPL' }), je({ id: 'd', status: 'plan' }), je({ id: 'e', entry: null }), null], 'VOD.L').map((x) => x.id), ['a', 'd']);
  check('비교 지수 글', /시각이 달라/.test(A.benchmarkNotes(A.benchmarkFor('PTT.BK')).away) && A.benchmarkNotes(A.benchmarkFor('AAPL')).away === null && /다시 넣은/.test(A.benchmarkNotes(A.benchmarkFor('SAP.DE')).dividend));

  // ---- 나눠 묻기
  const many = Array.from({ length: 130 }, (_, i) => `S${i}`); calls = [];
  answer = (url) => { const l = q(url).symbols.split(','); if (l.includes('S60')) return { status: 502, body: { error: { message: '출처가 쉬는 중' } } }; return { body: { items: Object.fromEntries(l.map((s) => [s, { t: [1], c: [1] }])), cut: [], fetchedAt: 1 } }; };
  let r = await A.getSpark([...many, 'S1']);
  check('130개는 60개씩 세 번에 나눠 물음(겹친 것은 한 번)', calls.length === 3 && calls.every((u) => q(u).symbols.split(',').length <= 60), calls.length);
  check('한 묶음이 실패하면 나머지는 쓰고 무엇이 빠졌는지 알림', Object.keys(r.items).length === 70 && r.partial === true && Object.keys(r.errors).length === 60 && r.errors.S60 === '출처가 쉬는 중', [Object.keys(r.items).length, Object.keys(r.errors || {}).length]);
  answer = () => ({ status: 502, body: { error: { message: '출처가 쉬는 중' } } });
  let msg = ''; try { await A.getCaps(many.map((s) => `${s}X`)); } catch (e) { msg = e.message; }
  eq('모두 실패하면 까닭을 던짐', msg, '출처가 쉬는 중');

  // ---- 일부만 받은 답은 45초만 다시 씀
  const realNow = Date.now; let shift = 0; Date.now = () => realNow() + shift; let n = 0;
  answer = () => ({ body: n++ ? { v: n } : { v: 1, partial: true } });
  await A.apiGet('x1', {}, { ttl: 3600000 }); await A.apiGet('x1', {}, { ttl: 3600000 }); const n1 = n; shift = 50000; await A.apiGet('x1', {}, { ttl: 3600000 }); const n2 = n; shift = 100000; await A.apiGet('x1', {}, { ttl: 3600000 });
  eq('일부만 받은 답 → 50초 뒤 다시 물음 → 온전한 답은 그대로 씀', [n1, n2, n], [1, 2, 2]); Date.now = realNow;
  check('나라별 오류가 있는 답도 일부만 받은 것으로 봄', A.isPartial({ errors: { cpi: 'x' } }) && A.isPartial({ errors: ['x'] }) && A.isPartial({ stale: true }) && !A.isPartial({ errors: {} }) && !A.isPartial({ errors: [] }) && !A.isPartial({}));

  // ---- 오류 글
  const err = async (f) => { answer = f; try { await A.apiGet(`e${calls.length}`); } catch (e) { return e; } return null; };
  let e = await err(() => { throw new TypeError('Load failed'); });
  check('서버가 꺼지면 다시 켜는 방법을 알림(영어 원문은 보이지 않음)', /대시보드 열기\.command/.test(e.message) && !/Load failed/.test(e.message) && e.offline === true, e.message);
  e = await err(() => ({ status: 404, body: { error: { message: '이 종목 기호를 찾지 못했습니다', detail: { yahoo: { description: 'No data found, symbol may be delisted' } } } } }));
  check('출처의 영어 까닭은 우리말로', /다시 확인하거나/.test(e.message) && !/[A-Za-z]{4,}/.test(e.message) && e.status === 404 && /delisted/.test(e.detail), e.message);
  e = await err(() => ({ status: 502, body: { error: { message: '시세를 받지 못했습니다', detail: 'Something odd happened' } } }));
  eq('모르는 영어는 화면 글에 섞지 않음', [e.message, e.detail], ['시세를 받지 못했습니다', 'Something odd happened']);
};

// ---- 2차에서 더한 것: 가상자산의 쌍, 반올림된 종가, 지금 값, 거래량에 대한 글
eq('가상자산의 쌍과 주식의 꼬리', ['BTC-USD', 'BTC-EUR', 'BTC-USDC', 'ETH-BTC', 'BTC-CNY', 'BTC-INR', 'brk-b', 'BAC-PL', 'BF-A', 'NOVO-B.CO', 'NVDA'].map(A.marketOf), [...Array(6).fill('CRYPTO'), 'US', 'US', 'US', 'ETC', 'US']);
eq('유로로 산 비트코인은 비트코인과 견주고 SEC 를 부르지 않음', [A.benchmarkFor('BTC-EUR').symbol, A.isUsListed('BTC-EUR'), A.isUsListed('ETH-BTC'), A.isUsListed('BRK-B')], ['BTC-USD', false, false, true]);
eq('글자가 섞인 한국 코드', ['0126Z0.KS', '0039P0.KQ', '00680K.KS', '0126z0.ks', 'ABC123.KS'].map(A.yahooToKrCode), ['0126Z0', '0039P0', '00680K', '0126Z0', null]);
eq('가상자산 분봉의 거래량 글은 분봉에만', [['BTC-USD', '60m'], ['BTC-USD', '1d'], ['BTC-USD', '1mo'], ['NVDA', '60m']].map(([symbol, interval]) => A.cryptoVolumeNote({ symbol, interval })).map((x) => x && x.slice(0, 12)), ['가상자산의 분봉·시간봉', null, null, null]);
check('수익률을 셈할 수 없는 봉: 마이너스 값이 든 기간은 마지막 날짜를 적고, 보통 자료는 null', (() => { const b = { t: [1587340800, 1587427200, 1587513600], o: [18, 17.7, 10], h: [19, 17.9, 14], l: [17, -40.3, 9], c: [18.3, -37.6, 13.8], gmtoffset: 0 };
  return /2020-04-21/.test(A.noReturns(b)) && A.noReturns({ ...b, l: [17, 9, 9], c: [18.3, 10, 13.8] }) === null && A.noReturns({ ...b, rounded: true }) === A.ROUNDED_TEXT && A.noReturns(null) === null && A.noReturns(b, 2) === null; })());
check('자료가 없으면 글도 없음', A.cryptoVolumeNote(null) === null && A.openVolumeNote(null) === null && A.liveNote(null) === null && A.liveNote({}) === null);
{
  const d0 = Date.UTC(2026, 11, 7) / 1000, bars = (over = {}) => { const b = { symbol: '7203.T', interval: '60m', gmtoffset: 32400, meta: { currentTradingPeriod: { regular: { start: d0 + 3 * 86400, end: d0 + 3 * 86400 + 23400 } } }, openVolumeMissing: { days: 2, of: 3 }, t: [], o: [], h: [], l: [], c: [], v: [] };
    for (let d = 0; d < 3; d++) for (let k = 0; k < 5; k++) { b.t.push(d0 + d * 86400 + k * 3600); b.o.push(10); b.h.push(12); b.l.push(9); b.c.push(11); b.v.push(k === 0 && d !== 1 ? 0 : 100); } return { ...b, ...over }; };
  const b = bars(), cut = (x, a, z) => ({ ...x, ...Object.fromEntries(['t', 'o', 'h', 'l', 'c', 'v'].map((k) => [k, x[k].slice(a, z)])) });
  check('장 첫 봉의 거래량이 빈 날 수', /^받은 3일 가운데 2일은 장 첫 봉의 거래량이/.test(A.openVolumeNote(b)), A.openVolumeNote(b));
  check('잘라 낸 봉에서는 그 안의 날만 셈', /^받은 2일 가운데 1일은/.test(A.openVolumeNote(cut(b, 5))) && A.openVolumeNote(cut(b, 5, 10)) === null, A.openVolumeNote(cut(b, 5)));
  const q = (m) => bars({ interval: '15m', v: Array(15).fill(100), openVolumeMissing: { days: 0, of: 3, shortUnknown: false, ...m } }), s = q({ short: [d0, d0 + 2 * 86400] });
  check('첫 5분치만 빠진 날: 0 이 아니라 적다고 알림', /^받은 3일 가운데 2일은 장 첫 봉의 거래량에 처음 5분치가 빠져/.test(A.openVolumeNote(s)) && !/0으로/.test(A.openVolumeNote(s)), A.openVolumeNote(s));
  check('빈 날과 빠진 날이 함께 있으면 둘 다, 잘라 낸 봉에서는 그 안의 날만', /1일은 장 첫 봉의 거래량이 출처에 비어.*또 1일은 .*5분치/.test(A.openVolumeNote({ ...q({ short: [d0] }), v: s.v.map((x, i) => (i === 5 ? 0 : x)) })) && /^받은 2일 가운데 1일은/.test(A.openVolumeNote(cut(s, 5))) && A.openVolumeNote(cut(s, 5, 10)) === null);
  check('확인하지 못했으면 그렇다고 적고, 빠진 날이 없으면 글이 없음', /확인하지 못했습니다/.test(A.openVolumeNote(q({ short: [], shortUnknown: true }))) && A.openVolumeNote(q({ short: [] })) === null);
  const mid = bars(); mid.v[2] = 0;
  check('장 중간에서 잘렸으면 그 첫 봉은 장 첫 봉이 아님', /^받은 2일 가운데 1일은/.test(A.openVolumeNote(cut(mid, 2))), A.openVolumeNote(cut(mid, 2)));
  check('값이 움직이지 않은 봉, 서버가 알리지 않은 종목(지수·가상자산), 일봉은 글이 없음', A.openVolumeNote(bars({ o: Array(15).fill(5), h: Array(15).fill(5), l: Array(15).fill(5), c: Array(15).fill(5) })) === null && A.openVolumeNote(bars({ openVolumeMissing: null })) === null && A.openVolumeNote(bars({ interval: '1d' })) === null);
  check('거래량을 고친 봉이 있으면 장 끝 글에 이어 적음', /단일가.*거래량 오류 2봉을 고침/.test(A.tailNote({ ...b, volumeFixed: [1, 2] }).text) && A.tailNote({ ...b, symbol: 'AAPL', volumeFixed: [1] }).text === '거래량 오류 1봉을 고침' && A.tailNote({ ...b, symbol: 'AAPL', volumeFixed: [] }) === null);
}
const more = async () => {
  const n = 20, T = Array.from({ length: n }, (_, i) => 1795000000 + i * 86400), chart = (symbol, c, meta) => ({ body: { symbol, interval: '1d', t: T, o: c, h: c, l: c, c, v: c.map(() => 1), meta: { gmtoffset: 32400, regularMarketTime: T[n - 1], ...meta } } });
  answer = () => chart('SHIB-USD', T.map((_, i) => (i % 2 ? 3e-6 : 4e-6)), {}); const s = await A.getBars('SHIB-USD', '1d', '1y');
  answer = () => chart('000660.KS', T.map(() => 184700), { currency: 'KRW', liveTime: 1796865317, liveSource: '네이버 금융', delayedTime: 1796864141, regularMarketTime: 1796865317 }); const k = await A.getBars('000660.KS', '1d', '1y');
  check('아주 싼 코인의 반올림된 종가에는 rounded', s.rounded === true && !('rounded' in k) && s.live === null);
  eq('지금 값: 출처와 시각', [k.live, A.liveNote(k).text, k.lastTime], [{ source: '네이버 금융', time: 1796865317, delayedTime: 1796864141 }, '네이버 금융 10:15 값', 1796865317]);
};

// 화면 부품은 간단한 가짜 문서로 확인한다
class FakeNode { constructor(tag) { this.tagName = tag; this.childNodes = []; this.attrs = {}; this.style = {}; this.dataset = {}; this.listeners = {}; } append(...k) { this.childNodes.push(...k); } get firstChild() { return this.childNodes[0] || null; } removeChild(x) { this.childNodes = this.childNodes.filter((y) => y !== x); } setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k]; } addEventListener(k, f) { this.listeners[k] = f; } contains() { return false; } get text() { return this.childNodes.map((x) => (x.text != null ? x.text : String(x.data))).join(''); } }
globalThis.Node = FakeNode; globalThis.document = { createElement: (t) => new FakeNode(t), createTextNode: (d) => { const x = new FakeNode('#text'); x.data = d; Object.defineProperty(x, 'text', { value: d }); return x; }, activeElement: null };

const dom = async () => {
  const D = await import('../web/js/ui/dom.js');
  const picked = [], seg = D.segmented([['a', '가'], ['b', '나']], 'a', (v) => picked.push(v), '봉 간격'), [x, y] = seg.childNodes;
  y.listeners.click();
  check('단추 묶음: 고른 뒤에도 같은 단추가 남아 자판 초점이 사라지지 않음', seg.childNodes[0] === x && seg.childNodes[1] === y && y.attrs['aria-pressed'] === 'true' && x.attrs['aria-pressed'] === 'false' && picked[0] === 'b' && seg.attrs['aria-label'] === '봉 간격');
  const t = D.table({ columns: [{ key: 'a', label: '값', value: (r) => r.a }, { key: 'b', label: '이름' }], rows: [{ a: 1, b: '하나' }, { a: 3, b: '셋' }, { a: 2, b: '둘' }], sort: { key: 'a', dir: -1 } });
  const tb = t.childNodes[0], head = () => tb.childNodes[0].childNodes[0].childNodes, first = () => tb.childNodes[1].childNodes[0].childNodes[1].text;
  check('표 제목: 정렬되는 열은 단추이고 정렬 방향을 알림', head()[0].attrs['aria-sort'] === 'descending' && head()[0].childNodes[0].tagName === 'button' && head()[1].attrs['aria-sort'] == null && first() === '셋');
  head()[0].childNodes[0].listeners.click();
  check('단추를 누르면 거꾸로 정렬', head()[0].attrs['aria-sort'] === 'ascending' && first() === '하나');
  check('일부만 받은 답의 알림', /물가/.test(partialNote({ errors: { cpi: 'x' } }, { cpi: '물가' }).text) && /전에 받아 둔 값/.test(partialNote({ stale: true }).text) && partialNote({ errors: [] }) === null);
};

await run().then(more).then(dom).catch((e) => { fail++; fails.push(`예외 ${e && e.message} ${e && e.stack}`); }).then(() => {
  fails.forEach((f) => out(`  실패: ${f}`)); out(`결과: 통과 ${pass}건, 실패 ${fail}건`);
});
if (fail) throw new Error(`실패 ${fail}건`);   // 맨 바깥에서 던져야 끝내는 값이 0 이 아니다(약속 안에서 던지거나 quit(1) 을 부르면 jsc 는 0 으로 끝낸다)
