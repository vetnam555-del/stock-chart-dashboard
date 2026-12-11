import { stockEntryHref, stockIntent, localStockHref, readLocalFind } from '../web/js/lib/stockentry.js';
import { search } from '../demo/server.js';
const log = typeof print === 'function' ? print : console.log; let ok = 0, no = 0;
const eq = (name, actual, expected) => { if (JSON.stringify(actual) === JSON.stringify(expected)) ok++; else { no++; log(`실패 ${name}: ${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`); } };
const local = 'http://127.0.0.1:8930/', through = (q, v) => stockIntent(stockEntryHref(q, v).replace('stocks.html', ''));
for (const [q, v, exp] of [['005930.KS','overview','005930.KS'], ['nvda','backtest','NVDA'], ['BRK.B','chart','BRK-B'], ['7203.T','chart','7203.T'], ['247540.KQ','backtest','247540.KQ']]) {const a = through(q, v);eq(q, a, {term:q,view:v});eq(q+' real',localStockHref(a.term,a.view),`${local}#/${v}/${exp}`);}
for (const [q, v] of [['삼성전자','chart'],['247540','backtest'],['NAVER','overview'],['apple','chart'],['삼성 전자','chart']]) { const a=through(q,v), url=localStockHref(a.term,a.view); eq(q+' 종목을 추측하지 않음',url,`${local}#/${v}//find/${encodeURIComponent(q)}`);eq(q+' 화면까지 유지',readLocalFind(url.slice(local.length)),q+' '+({chart:'차트',overview:'한눈에',backtest:'백테스트'}[v])); }
for(const q of ['', '<', '//elsewhere', '?secret', 'A'.repeat(65)]) { eq('잘못된 입력은 외부 주소로 만들지 않음: '+q,localStockHref(q,'what'),local); }
eq('적합한 보기만',through('NVDA','paper'),{term:'NVDA',view:'chart'});eq('깨진 인코딩 처리',stockIntent('#/chart/%').term,'');eq('임의의 다른 해시로 검색하지 않음',readLocalFind('#/guide//find/NVDA'),'');eq('추가 경로 거부',readLocalFind('#/chart//find/ABC/DEF'),'');
for(const [q,s] of [['NVDA','NVDA'],['삼성전자','005930.KS'],['005930.KS','005930.KS'],['SK스퀘어','402340.KS']]) { const r=search(q);eq(q+' 시세를 지어내지 않고 실주식 작업 공간으로 연결',[r.stockMissing,r.items[0]?.desk,r.items[0]?.symbol],[false,true,s]); }
for(const [q,sym] of [['BTCUSDT','BTC-USD'],['btc/usdt','BTC-USD'],['BTC-USDT','BTC-USD'],['KRW-BTC','BTC-KRW'],['btc/krw','BTC-KRW'],['ETHUSDC','ETH-USDC'],['ETH-BTC','ETH-BTC']]) { const r=search(q);eq(q+' 정확한 거래쌍만',r.items.map(x=>x.symbol),[sym]);eq(q+' 실시간 보장 표현을 쓰지 않음',r.items[0].exchange.includes('실시간'),false); }
eq('SPY 실제 기호와 겹치는 예시',search('SPY').exampleTicker,true);eq('분명한 예시 회사는 실제로 보내지 않음',search('EXCHIP').exampleTicker,false);
for(const q of ['^IRX','KRW=X','DX-Y.NYB']) { const r=search(q);eq(q+' 공식 기준 자료 찾기',[r.items[0].symbol,r.items[0].exchange,r.stockMissing],[q,'공식 기준 자료',false]); }
log(`통과 ${ok}건, 실패 ${no}건`);if(no)throw Error('실제 분석 진입 검사 실패');
