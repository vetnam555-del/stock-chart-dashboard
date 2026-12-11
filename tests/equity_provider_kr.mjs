// 네트워크·실제 키 없이 Mac JavaScriptCore로 실행: jsc -m tests/equity_provider_kr.mjs
import { fetchKrDaily } from '../demo/equity-provider-kr.js';
const endpoint = 'https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2';
const sk = { ticker:'402340', symbol:'402340.KS', name:'SK스퀘어', market:'KR' };
const key = 'MOCK+/=ONLY', marker = 'MOCK_PROVIDER_BODY', now = new Date('2026-12-11T15:05:00Z'); // 서울 12/12
let passed = 0, failed = 0;
function check(name, ok) { if (ok) passed++; else { failed++; print(`실패: ${name}`); } }
function equal(name, a, b) { check(name, JSON.stringify(a) === JSON.stringify(b)); }
const row = (basDt = '20261210', changes = {}) => ({ basDt,srtnCd:'402340',mrktCtg:'KOSPI',itmsNm:'과거 표시명',mkp:'100',hipr:'120',lopr:90,clpr:'110',trqu:'55',...changes });
const packet = (items, overrides = {}) => ({ response: { header:{ resultCode:'00',resultMsg:'NORMAL SERVICE.' },body:{ pageNo:1,numOfRows:100,totalCount:items.length,items:{item:items},...overrides } } });
const reply = (data, extras = {}) => ({ ok:true, status:200, text:async () => typeof data === 'string' ? data : JSON.stringify(data),...extras });
// URL / URLSearchParams, fetch, AbortController는 JSC에 없다. URL은 문자열로 직접 검증한다.
function fixture(responses) {
  const calls = [];
  const fetcher = async (url, options) => { calls.push({url,options}); const r = responses[calls.length-1]; if (!r) throw new Error(marker); return typeof r === 'function' ? r(url,options) : r; };
  return { calls, run:(extra = {}) => fetchKrDaily({ equity:sk, key, now, fetcher, ...extra }) };
}
function query(url) { return Object.fromEntries(url.split('?')[1].split('&').map(pair => { const p = pair.indexOf('='); return [pair.slice(0,p),decodeURIComponent(pair.slice(p+1))]; })); }
async function rejects(name, f, pattern) {
  let e; try { await f(); } catch (err) { e = err; }
  check(name, e instanceof Error && pattern.test(e.message) && ![key,encodeURIComponent(key),marker,endpoint,'serviceKey=','<xml'].some(v => e.message.includes(v)) && !e.cause);
  return e;
}
const rows = [row(),row('20261211'),row('20251212'),row(),row('20251211'),row('20261212'),row('20261213'),
  row('20261208',{mrktCtg:'KOSDAQ'}),row('20261208',{srtnCd:'1402340'}),row('20261208',{srtnCd:'000660',itmsNm:sk.name}),
  row('20261208',{mkp:0,hipr:0,lopr:0,clpr:0,trqu:0}),row('20261209',{mkp:0,hipr:0,lopr:0,clpr:110,trqu:0})];
const flag = {aborted:false}, f = fixture([reply(packet(rows))]), out = await f.run({signal:flag});
equal('원주가·통화·출처·원천 일치 심볼', [out.basis,out.currency,out.symbol,/금융위원회/.test(out.source),/한국거래소/.test(out.source)],['raw','KRW',sk.symbol,true,true]);
equal('검증된 봉만 날짜 오름차순, 중복/범위밖/정지/타종목/타시장 제외',out.rows.map(x=>x.date),['2025-12-12','2026-12-10','2026-12-11']);
equal('시가·고가·저가·종가·거래량 매핑',out.rows[0],{date:'2025-12-12',open:100,high:120,low:90,close:110,volume:55});
const {url,options} = f.calls[0], q = query(url);
check('명세상의 단 하나의 HTTPS 주소',url.split('?')[0] === endpoint && f.calls.length === 1);
equal('문서의 정확한 필터와 365일 반개구간',q,{serviceKey:key,resultType:'json',likeSrtnCd:sk.ticker,mrktCls:'KOSPI',beginBasDt:'20251212',endBasDt:'20261212',numOfRows:'100',pageNo:'1'});
equal('GET 보안 옵션 전체',options,{method:'GET',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:flag});
check('전달받은 취소 신호 그대로',options.signal === flag);
for (const k of [key,encodeURIComponent(key),encodeURIComponent(key).toLowerCase().replace(/mock|only/g,x=>x.toUpperCase())]) {
  const m = fixture([reply(packet([row()]))]); await m.run({key:k});
  check('원본과 미리 인코딩된 키의 정규화',m.calls[0].url.includes('serviceKey=MOCK%2B%2F%3DONLY&') && !m.calls[0].url.includes('%25'));
}
for (const k of [null,'','  ',42,'bad%2','key%252F','key\ninside']) {
  const m = fixture([]); await rejects('잘못된 키',()=>m.run({key:k}),/인증키/); check('키 없이는 요청하지 않음',!m.calls.length);
}
for (const e of [null,{...sk,market:'US'},{...sk,ticker:'000660'},{...sk,ticker:402340},{...sk,symbol:'402340.KN'},{...sk,ticker:'A&B=99',symbol:'A&B=99.KS'}]) {
  const m = fixture([]); await rejects('잘못된 종목·시장 입력',()=>m.run({equity:e}),/한국 종목/); check('입력 오류면 호출 없음',!m.calls.length);
}
const kq = {ticker:'012340',symbol:'012340.KQ',market:'KR'}, m2 = fixture([reply(packet([row('20261203',{srtnCd:kq.ticker,mrktCtg:'KOSDAQ',clpr:115,trqu:0}),row('20261204',{srtnCd:kq.ticker})]))]);
const ko = await m2.run({equity:kq}); check('앞자리 0 유지, 코스닥만 정확히 허용',ko.symbol===kq.symbol && query(m2.calls[0].url).mrktCls==='KOSDAQ' && ko.rows.length===1 && ko.rows[0].close===115 && ko.rows[0].volume===0);
for (const change of [{basDt:'20260229'},{basDt:'20261301'},{basDt:'20261131'},{basDt:'2026-12-10'},{basDt:20261210},{mkp:''},{hipr:null},{lopr:true},{clpr:'110원'},{trqu:'1.5'},{trqu:-1},{trqu:'9007199254740992'},{trqu:'1e3'},{mkp:121},{clpr:89},{hipr:0},{lopr:0},{clpr:'0'},{mkp:0,lopr:0,hipr:0,clpr:0,trqu:12}]) {
  await rejects('날짜·OHLC·거래량 형식 및 범위 검증',()=>fixture([reply(packet([row('20261210',change)]))]).run(),/날짜, 가격 또는 거래량/);
}
const leap = fixture([reply(packet([row('20240229'),row('20240301')]))]);
check('윤년 실제 2월 29일, 한국 시간 당일 제외',(await leap.run({now:new Date('2024-02-29T15:01:00Z')})).rows.map(x=>x.date).join() === '2024-02-29');
const clock = fixture([]); await rejects('유효하지 않은 기준일',()=>clock.run({now:new Date(NaN)}),/날짜/); check('기준일 오류는 네트워크 호출 없음',!clock.calls.length);
const limited = fixture([reply(packet([row('20261211'),row('20261210')],{numOfRows:'2',pageNo:'1',totalCount:'3'})),reply(packet([],{numOfRows:'1',pageNo:'2',totalCount:'3',items:{item:row('20261209')}}))]);
equal('서버 실제 페이지 크기와 마지막 낱개 행', (await limited.run()).rows.map(x=>x.date),['2026-12-09','2026-12-10','2026-12-11']);
equal('누락 없이 페이지를 이어서 요청',limited.calls.map(c=>[query(c.url).pageNo,query(c.url).numOfRows]),[['1','100'],['2','2']]);
const p1 = packet([row('20261209'),row('20261210')],{numOfRows:2,totalCount:4});
for (const [name,second] of [ ['페이지 번호 불일치',{pageNo:1}],['전체 건수 변경',{totalCount:5}],['길이 불일치',{items:{item:[row()]}}],['페이지 크기 변경',{numOfRows:1}],['페이지 반복',{items:p1.response.body.items}] ]) {
  const p2 = packet([row('20261207'),row('20261208')],{pageNo:2,numOfRows:2,totalCount:4,...second});
  await rejects(name,()=>fixture([reply(p1),reply(p2)]).run(),/페이지/);
}
for (const override of [{totalCount:99999},{totalCount:41,numOfRows:1},{totalCount:3,numOfRows:0},{totalCount:0},{pageNo:'1x'},{numOfRows:101},{numOfRows:null},{totalCount:-1}]) await rejects('페이징 상한·수량 검증',()=>fixture([reply(packet([row()],override))]).run(),/페이지/);
const overlap = fixture([reply(p1),reply(packet([row('20261210'),row('20261211')],{pageNo:2,numOfRows:2,totalCount:4}))]);
check('페이지 경계의 동일 중복은 한 봉',(await overlap.run()).rows.length===3);
await rejects('중복 날짜의 값 충돌',()=>fixture([reply(packet([row(),row('20261210',{trqu:99})]))]).run(),/같은 거래일/);
for (const empty of [packet([],{items:''}),packet([],{numOfRows:0,items:null}),packet([row('20261212')]),packet([row('20261210',{mrktCtg:'KONEX'})])]) await rejects('빈 응답 또는 일치 자료 없음',()=>fixture([reply(empty)]).run(),/확정 일봉이 없습니다/);
for (const [status,match] of [[401,/인증/],[403,/인증/],[429,/한도/],[503,/정상 응답/]]) await rejects('HTTP 오류를 고정 안내로 변환',()=>fixture([reply(marker,{ok:false,status})]).run(),match);
for (const [code,match] of [['30',/인증/],['22',/한도/],['99',/정상 응답/]]) await rejects('JSON 서비스 오류를 고정 안내로 변환',()=>fixture([reply({response:{header:{resultCode:code,resultMsg:marker+key}}})]).run(),match);
for (const payload of [`<?xml version="1.0"?><OpenAPI_ServiceResponse>${marker}${key}</OpenAPI_ServiceResponse>`, `\ufeff <xml>${marker}</xml>`]) await rejects('XML 오류 원문·키 가림',()=>fixture([reply(payload)]).run(),/XML/);
for (const b of [marker+key,{}, {response:{body:{}}},packet([row()],{items:12})]) await rejects('손상 응답 원문 가림',()=>fixture([reply(b)]).run(),/형식/);
await rejects('본문 판독 오류 원문 가림',()=>fixture([reply('',{text:async()=>{throw new Error(marker+key);}})]).run(),/연결/);
await rejects('네트워크 오류 URL·키 가림',()=>fixture([url=>{throw new Error(url+marker);}]).run(),/연결/);
await rejects('리디렉션 결과 거부',()=>fixture([reply(packet([row()]),{redirected:true,url:'https://example.invalid/'})]).run(),/연결/);
await rejects('허용되지 않은 최종 주소 거부',()=>fixture([reply(packet([row()]),{url:'https://example.invalid/'})]).run(),/연결/);
const stop = fixture([]), abort = await rejects('조회 전 취소·reason 미노출',()=>stop.run({signal:{aborted:true,reason:key}}),/취소/);
check('취소로 구분하고 호출 없음',abort?.name==='AbortError' && !stop.calls.length);
const mid = {aborted:false}, abortedPage = fixture([()=>{mid.aborted=true;return reply(p1);}]); await rejects('다음 페이지 전 취소',()=>abortedPage.run({signal:mid}),/취소/); check('취소 후 추가 호출 없음',abortedPage.calls.length===1);
print(`통과 ${passed}건, 실패 ${failed}건`); if (failed) throw new Error('실패');
