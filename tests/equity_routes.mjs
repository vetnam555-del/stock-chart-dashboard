import {deskEquity,directEquity,deskRoute,deskHash,csvFor,deskCsvFor,deskPanelHeight,personalFor,tvPage,queryView,stripView} from '../demo/equity-routes.js';
import {EQUITIES} from '../demo/equity-catalog.js';
let ok=0,bad=0;const log=typeof print==='function'?print:console.log;const check=(n,c)=>{if(c)ok++;else{bad++;log('실패: '+n);}};
for(const e of EQUITIES){for(const v of ['chart','technical','backtest']){const r=deskRoute(deskHash(e.symbol,v));check(e.symbol+v,r.equity?.symbol===e.symbol&&r.view===v);}check(e.symbol+' CSV',csvFor(e)==='csv.html?symbol='+encodeURIComponent(e.symbol)+'&name='+encodeURIComponent(e.name)+'&market='+e.market);check(e.symbol+' 개인',personalFor(e)==='personal.html?symbol='+encodeURIComponent(e.symbol));check(e.symbol+' 출처',tvPage(e).startsWith('https://kr.tradingview.com/symbols/'+e.exchange+'-'));}
for(const e of EQUITIES){check('종목별 인라인 '+e.symbol,deskCsvFor(e,'light')===csvFor(e)+'&panel=desk&theme=light');check('임의 테마 무시 '+e.symbol,deskCsvFor(e,'bad')===csvFor(e)+'&panel=desk&theme=dark');}
for(const h of [null,{},220,NaN,{height:200},{type:'other',height:300},...[99,20001,1.5,'200',Infinity].map(height=>({type:'stockdesk:local-height:v1',height}))])check('임의 높이 거부',deskPanelHeight(h)===null);
for(const height of [100,885,20000])check('앱 높이 제한',deskPanelHeight({type:'stockdesk:local-height:v1',height})===height);
check('첫 페이지에서 SK스퀘어',deskRoute('').equity?.symbol==='402340.KS');for(const h of ['#/chart/UNKNOWN123','#/chart/%','#/no/402340.KS','#/chart/%2Fexample.com','#/chart/402340.KS/x','#/guide/UNKNOWN'])check('없는 종목을 만들지 않음 '+h,deskRoute(h).missing===true);
for(const h of ['#/chart/BTC-USD','#/backtest/EXCHIP','#/macro','#/journal','#/chart/%5EGSPC','#/overview','#/chart/SPY','#/overview/BTC-USD/history'])check('기존 주소 '+h,deskRoute(h).legacy===true);
for(const [q,v,t]of [['sk스퀘어 차트','chart','sk스퀘어'],['nvda 백테스트','backtest','nvda'],['엔비디아 분석','technical','엔비디아'],['삼성전자 한눈에','technical','삼성전자']])check(q,queryView(q)===v&&stripView(q)===t);
for(const [q,mrk,t]of [['123456.KQ','KR','KRX:123456'],['NYSE:ZZZZZ','US','NYSE:ZZZZZ'],['nasdaq:abcd','US','NASDAQ:ABCD']]){const d=directEquity(q);check(q+' explicit only',d?.unverified===true&&d.market===mrk&&d.tv===t);check(q+' link',deskRoute(deskHash(d.routeKey,'chart')).equity?.tv===t);}
for(const q of ['123456','ZZZZZ','NASDAQ:402340','NYSE:NVDA','005930.KQ','NASDAQ:EXCHIP','https://elsewhere','NASDAQ:A/<X>'])check(q+' 추정하지 않음',!directEquity(q));
check('등록 종목은 그대로',!deskEquity('SK스퀘어').unverified);
log(`통과 ${ok}건, 실패 ${bad}건`);if(bad)throw Error('실제 주식 경로');
