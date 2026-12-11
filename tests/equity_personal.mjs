// 공개 배포 시 모든 테스트용 일봉은 제외한다. 실제 공급자 증명이나 인증키를 대신하는 테스트가 아니다.
import {validateDaily,summarizeDaily,formatChange,requestedEquity,personalLinks,safeNotice} from '../demo/equity-personal.js';
import * as lib from '../web/js/lib/pricecsv.js';
const printLine=typeof print==='function'?print:console.log;
let ok=0,no=0;function test(n,v){if(v)ok++;else{no++;printLine('실패: '+n);}}function bad(n,f){try{f();test(n,false);}catch{test(n,true);}}
const kr={symbol:'402340.KS',ticker:'402340',market:'KR',name:'검산 종목',tv:'KRX:402340'},us={symbol:'DUMMY',ticker:'DUMMY',market:'US',name:'검산 미국',tv:'NASDAQ:DUMMY'};
const row=(date='2026-12-10')=>({date,open:100,high:120,low:80,close:102,volume:30});
const packet=(rows,currency='KRW')=>({currency,basis:'raw',source:'검산',rows});
const now=Date.parse('2026-12-11T16:00:00Z'); // 서울 12/12, 뉴욕 12/11
const run=(rows,cost={},e=kr)=>summarizeDaily(e,validateDaily(e,packet(rows,e.market==='KR'?'KRW':'USD')),lib,now,cost);
for(const rows of [[],null,[null],[{}],new Array(10001)])bad('빈·비정상 응답',()=>validateDaily(kr,packet(rows)));
for(const obj of [{currency:'USD'},{basis:'adjusted'},{source:''},{symbol:'005930.KS'},{symbol:'402340.KQ'},{ticker:'005930'},{market:'US'},{partial:true},{confirmed:false}])bad('응답 경계 '+JSON.stringify(obj),()=>validateDaily(kr,{...packet([row()]),...obj}));
for(const obj of [{date:'2026-02-29'},{date:'2026-12-31Z'},{date:'2026-2-02'},{date:20261201},{open:null},{close:'1'},{low:0},{high:Infinity},{close:NaN},{volume:-1},{volume:0.2},{volume:Number.MAX_SAFE_INTEGER+1},{high:98},{low:102},{high:1e12+1},{symbol:'NVDA'},{market:'US'},{currency:'USD'},{srtnCd:'005930'},{confirmed:false},{isFinal:false},{isClosed:false},{partial:true}])bad('행 검증 '+JSON.stringify(obj),()=>validateDaily(kr,packet([{...row(),...obj}])));
bad('숫자 종목 코드 캐스팅하지 않음',()=>validateDaily(kr,packet([{...row(),ticker:402340}])));
bad('날짜 중복',()=>validateDaily(kr,packet([row(),row()])));
const reverse=validateDaily(kr,packet([{...row('2026-12-11'),symbol:'402340.KS'},{...row(),ticker:'402340'}]));test('정렬은 실제 날짜순',reverse.rows[0].date==='2026-12-10'&&reverse.rows[1].date==='2026-12-11');
const one=run([row()]);test('봉 하나에서 잘못된 0% 표시하지 않음',one.a.change===null&&one.a.dd===null&&one.plot===null);test('봉 부족시 모의 결과 없음',!one.a.study&&one.a.reason.includes('일봉'));test('12/10은 서울 시각 2일 전',one.ageDays===2&&!one.old);
for(const v of [null,NaN,Infinity,'0'])test('퍼센트 미확정값',formatChange(v)==='계산하지 않음');test('원시 .125는 12.5%',formatChange(.125)==='12.5%');
const two=run([{...row('2026-12-08'),close:120},{...row('2026-12-09'),close:90}]);test('종가 하락률과 최대낙폭이 분율',two.a.change===-.25&&two.a.dd.mdd===-.25&&two.plot.points.length>0);
test('과거 7일부터 경고',run([row('2026-12-05')]).old&&!run([row('2026-12-06')]).old);
bad('미래 자료가 섞이면 모두 실패',()=>run([row(),row('2026-12-13')]));bad('거래소 오늘만 있으면 결과 없음',()=>run([row('2026-12-12')]));
const same=run([row('2026-12-11'),row('2026-12-12')]);test('서울 거래소 당일 봉 포함 안 함',same.a.excluded===1&&same.last.date==='2026-12-11');
const sameUs=run([row('2026-12-10'),row('2026-12-11')],{},us);test('미국 거래소 날짜 기준으로 당일 미사용',sameUs.a.excluded===1&&sameUs.last.date==='2026-12-10');
const fake=Array.from({length:70},(_,i)=>({...row(new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10)),...{open:100+i,close:101+i,high:103+i,low:98+i}}));const hist=run(fake);test('과거 검산 기간은 현재 신호가 아님',hist.old&&hist.first.date==='2026-01-01'&&hist.last.date===fake[69].date);test('준비기간과 차기 봉 체결',hist.a.study?.firstOpen===fake[50].date&&hist.a.study?.start===fake[49].date);
const charged=run(fake,{feePct:'1.00',slipPct:'1.00',taxPct:'0.1234'});test('비용을 실제 단순 보유 비교에 적용',charged.a.study.hold<hist.a.study.hold&&charged.a.feeBps===100&&charged.a.taxBps===12.34);
for(const c of [{feePct:'-0.1'},{slipPct:'55'},{taxPct:'.00001'},{feePct:''}])bad('비용 무효면 이전 값 대신 오류',()=>run(fake,c));
test('거래량 0일 때 체결 가정 미사용',!run(fake.map((r,i)=>i===1?{...r,volume:0}:r)).a.study);
const links=personalLinks(kr);test('같은 사이트 같은 종목 복귀',links.back==='./#/chart/402340.KS');test('CSV에 정확한 종목만 사전 입력',links.csv==='./csv.html?symbol=402340.KS&name='+encodeURIComponent(kr.name)+'&market=KR');
if(typeof URLSearchParams==='function'){
 const resolve=s=>s===kr.symbol||s===kr.ticker?kr:null;
 test('정확한 앱 심볼',requestedEquity('?symbol=402340.KS',resolve)===kr);
 for(const s of ['','?symbol=402340','?symbol=abc','?symbol=402340.KS&symbol=NVDA','?symbol=https://outside','?symbol=%3Cscript%3E'])test('잘못된 URL 종목',!requestedEquity(s,resolve));
}
for(const msg of ['401 https://bad.test/?api=do-not-show','500 secret do-not-show','429 too many do-not-show','종목 불일치 do-not-show','없습니다 do-not-show'])test('공급자 오류 키·URL 미노출',!safeNotice(new Error(msg)).includes('do-not-show')&&!safeNotice(new Error(msg)).includes('http'));
printLine(`통과 ${ok}건, 실패 ${no}건`);if(no)throw new Error('개인 일봉 검증 실패');
