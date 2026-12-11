// 외부 통신 없이 브라우저의 공급처 응답과 시계만 대체한다. jsc -m tests/feedguard.mjs / node tests/feedguard.mjs
import { install, answer } from '../demo/server.js';
const log = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0;
const eq = (name, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; log(`실패 ${name}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); } };
const day = Date.UTC(2026, 11, 11), H = 3600000, D = 24 * H, original = [Date.now, globalThis.setTimeout, globalThis.clearTimeout, globalThis.AbortController];
let clock = day + 12 * H, tid = 0, reply; const timers = new Map(), calls = [];
Date.now = () => clock; globalThis.setTimeout = (fn, ms) => { timers.set(++tid, { at: clock + ms, fn }); return tid; }; globalThis.clearTimeout = (id) => timers.delete(id);
const flush = async () => { for (let i = 0; i < 24; i++) await Promise.resolve(); };
const tick = async (ms) => { clock += ms; for (const [id, q] of [...timers]) if (q.at <= clock) { timers.delete(id); q.fn(); await flush(); } };
const deferred = () => { let yes, no; const p = new Promise((y, n) => { yes = y; no = n; }); return { p, yes, no }; };
install({ fetch: (u, opts) => { calls.push([u, opts]); return reply(u, opts); } });
const ok = (value) => ({ status: 200, ok: true, json: async () => value }), bn = (ms = day) => [ms, '10', '13', '9', '12', '3', ms + D - 1, '35.50'], iso = (ms) => new Date(ms).toISOString().slice(0, 19), bh = (ms = day) => ({ market: 'KRW-THIN', candle_date_time_utc: iso(ms), timestamp: ms + 12345, opening_price: 30, high_price: 35, low_price: 29, trade_price: 33, candle_acc_trade_price: 0 });
const chart = (symbol, interval = '1d', range = '1y') => answer('chart', { symbol, interval, range });
const rejects = async (symbol, value, pattern) => { reply = () => ok(value); const [code, b] = await chart(symbol); eq(`${symbol} 오류 응답과 계산 차단`, [code, pattern.test(b.error?.message), b.c, b.meta], [502, true, undefined, undefined]); };
try {
  reply = () => ok([bn(day - D), bn()]); const [s, a] = await chart('GOOD-USD');
  eq('바이낸스 UTC 봉·실제 OHLC·호가 통화의 대금·전일 종가', [s, a.t, a.o, a.h, a.l, a.c, a.v, a.meta.marketPair, a.meta.chartPreviousClose], [200, [(day-D)/1000, day/1000], [10,10],[13,13],[9,9],[12,12],[35.5,35.5],'GOOD/USDT',12]);
  eq('봉 종료가 체결시각은 아님, 원래 수신 시각', [a.meta.regularMarketTime, a.fetchedAt], [undefined, clock/1000]);
  const n = calls.length; await tick(4000); const [, cached] = await chart('GOOD-USD'); eq('기존 응답 수신시각 유지', [calls.length, cached.meta.quoteReceivedAt], [n, a.fetchedAt]);
  reply = () => ok([bh(day-D*2), bh(day-D*10)]); const [ks, thin] = await chart('THIN-KRW'); eq('드문 체결 사이를 채우지 않음·거래대금 0 허용·오래된 일봉을 오늘이라고 하지 않음', [ks,thin.t,thin.v,thin.meta.regularMarketTime,thin.meta.regularMarketDayHigh,thin.meta.previousClose], [200,[(day-D*10)/1000,(day-D*2)/1000],[0,0],undefined,null,null]);
  for (const [i,v] of [[1,null],[1,' '],[3,'0'],[4,'NaN'],[1,true],[4,'2e999'],[2,'11'],[3,11],[7,-1],[7,''],[7,[]],[0,day/1000],[0,day+D],[0,day+50]]) { const row = bn(); row[i]=v; await rejects('BAD-USD',[bn(day-D),row],/봉의/); }
  await rejects('BAD-USD',[bn(),bn()],/순서/); await rejects('BAD-USD',{ price:12 },/형식/);
  for (const [k,v] of [['market','KRW-OTHER'],['market',null],['candle_date_time_utc','2026-02-30T00:00:00'],['candle_date_time_utc',null],['candle_acc_trade_price',' '],['trade_price',false],['low_price',34]]) await rejects('THIN2-KRW',[{...bh(), market:'KRW-THIN2',[k]:v}],/봉의/);
  reply=()=>ok([]); for(const symbol of ['EMPTY-USD','EMPTY-KRW']) { const [code,b]=await chart(symbol);eq('빈 자료 차단 '+symbol,[code,/받은 봉이 없어/.test(b.error?.message),b.c],[404,true,undefined]); }
  reply=()=>ok([bn()]); eq('같은 주소의 잘못된 자료는 캐시에서 제거', (await chart('BAD-USD'))[0],200);
  reply=(url)=>url.includes('interval=5m')?ok([bn(day+11*H)]):ok({error:'no daily data'}); const [pc,part]=await chart('PART-USD','5m','1d'), m=part.meta;
  eq('실제 분봉은 살리고 없는 일봉·52주·전일 대비값은 비움',[pc,part.partial,!!part.errors.daily,part.c,m.fiftyTwoWeekHigh,m.fiftyTwoWeekLow,m.regularMarketDayLow,m.regularMarketDayHigh,m.regularMarketVolume,m.previousClose,m.chartPreviousClose],[200,true,true,[12],null,null,null,null,null,null,null]);
  for (const phase of ['headers','body']) {
    globalThis.AbortController = phase === 'headers' ? undefined : class { constructor() { this.signal={aborted:false}; } abort(){this.signal.aborted=true;} };
    const gate=deferred(); reply=()=>phase==='headers'?gate.p:{ok:true,status:200,json:()=>gate.p}; const symbol=phase.toUpperCase()+'-USD', pending=chart(symbol); await flush(); const opts=calls[calls.length-1][1]; await tick(15000); const [code,b]=await pending;
    eq(phase+' 응답 제한', [code,/시간이 초과/.test(b.error.message),opts.signal?.aborted],[504,true,phase==='body'?true:undefined]); reply=()=>ok([bn()]); eq(phase+' 뒤 다시 받기',(await chart(symbol))[0],200); gate.yes(phase==='headers'?ok([bn()]):[bn()]); await flush();
  }
  const delayed=deferred();reply=()=>delayed.p;const old=chart('RACE-USD');await flush();clock+=15100;reply=()=>ok([bn()]);const fresh=await chart('RACE-USD');const prior=calls.length;delayed.no(Error('old connection'));eq('이전 요청은 실패', (await old)[0],502);eq('이전 실패가 교체된 캐시를 지우지 않음',[(await chart('RACE-USD'))[0],calls.length,fresh[0]],[200,prior,200]);
  reply=()=>({ok:false,status:429,headers:{get:()=> '2'}}); const before=calls.length; const batch=await Promise.all(Array.from({length:10},(_,i)=>chart('CAP'+i+'-USD')));eq('429가 들어오면 대기열까지 차단', [batch.every(([c])=>c===503),calls.length-before],[true,3]);
  reply=()=>ok([bn()]);eq('같은 공급처 다른 거래쌍도 즉시 재요청하지 않음',[(await chart('WAIT-USD'))[0],calls.length-before],[503,3]);
  reply=()=>ok([{...bh(),market:'KRW-FREE'}]);eq('다른 거래소는 사용 가능',(await chart('FREE-KRW'))[0],200);await tick(2000);reply=()=>ok([bn()]);eq('Retry-After 이후 회복',(await chart('WAIT-USD'))[0],200);
  reply=()=>({ok:true,status:200,json:async()=>{throw SyntaxError('bad JSON');}});const badjson=await chart('JSON-USD');eq('JSON 본문 오류',[badjson[0],/본문/.test(badjson[1].error.message)],[502,true]);
  reply=()=>ok([bn()]); eq('빈 최신 페이지를 즉시 재조회', (await chart('EMPTY-USD'))[0],200);
  const start=calls.length, oldest=day-199*D;
  reply=(u)=>ok((u.includes('&to=')?[oldest-3*D]:Array.from({length:200},(_,i)=>day-i*D)).map((ms)=>({...bh(ms),market:'KRW-PAGED'})));
  const [pageCode,paged]=await chart('PAGED-KRW');eq('빗썸은 200개 뒤 실제 마지막 봉보다 앞쪽으로 1회만 이어받음', [pageCode,calls.length-start,calls[start+1][0].includes('&to='+iso(oldest+9*H)),paged.t.length,paged.t[0],paged.t[200]], [200,2,true,201,(oldest-3*D)/1000,day/1000]);
  reply=()=>({ok:false,status:418,headers:{get:()=>null}}); const blocked=await chart('BAN-USD');eq('Retry-After가 없으면 공급처에 30초 대기',[blocked[0],/30초/.test(blocked[1].error.message)],[503,true]); await tick(30000);reply=()=>ok([bn()]);eq('기본 대기시간 이후 회복',(await chart('BAN-USD'))[0],200);
  const [,state]=await answer('status',{});eq('실제 외부 요청·본문/제한 실패·캐시만 집계', [state.mode,state.upstreamCalls===calls.length,state.errors>0,state.cacheHits>0,Object.values(state.byHost).reduce((a,b)=>a+b,0)===calls.length],['browser',true,true,true,true]);
  eq('최근 연결은 종목·주소·요청 내용을 보관하지 않음',state.recent.every(r=>Object.keys(r).sort().join(',')==='host,ms,status'),true);
  eq('정리된 타이머',timers.size,0);
} finally { [Date.now,globalThis.setTimeout,globalThis.clearTimeout,globalThis.AbortController]=original; }
log(`통과 ${pass}건, 실패 ${fail}건`); if (fail) throw Error('공급처 검증 실패');
