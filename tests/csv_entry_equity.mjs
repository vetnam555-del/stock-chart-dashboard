// 외부 시세가 아닌 검산용 값. 브라우저/Node/jsc에서 동일한 종목 검사와 파서를 실행한다.
import { analyzePriceCsv, checkEquityContext as match, equityContext, MAX_BYTES, parsePastedPriceTable as paste, parsePriceCsv } from '../web/js/lib/pricecsv.js';
const out = typeof print === 'function' ? print : console.log, failures = []; let count = 0;
function ok(label, b) { if (b) count++; else failures.push(label); }
function reject(label, fn, re) { try { fn(); failures.push(label+' (거부 안 됨)'); } catch(e) { ok(label+': '+e.message, re.test(e.message)); } }
const lookup = (o) => equityContext({ getAll: k => k in o ? Array.isArray(o[k]) ? o[k] : [o[k]] : [] });
const ctx = (symbol, market, name) => lookup({ symbol, market, ...(name === undefined ? {} : { name }) });
const kr = ctx('402340.KS','KR','SK스퀘어'), us = ctx('nasdaq:nvda','US','엔비디아');
ok('빈 쿼리로는 종목이나 시세를 추정하지 않음',lookup({}) === null);
ok('SK스퀘어 코스피·원화·서울', kr.name === 'SK스퀘어' && kr.symbol === '402340.KS' && kr.currency === 'KRW' && kr.zone === 'Asia/Seoul');
ok('미국 나스닥·달러·뉴욕', us.key === 'NVDA' && us.exchange === 'NASDAQ' && us.zone === 'America/New_York' && us.currency === 'USD');
ok('코스닥 접두사·국내 종목 앞자리 0 보존',ctx('KOSDAQ:012345','KR').symbol === '012345.KQ');
ok('시장 불명 KRX는 KS로 추정하지 않음',ctx('KRX:005930','KR').symbol === '005930');
ok('미국 클래스 대소문자, 하이픈 통일',ctx('NYSE:brk.b','US').key === ctx('BRK-B','US').key);
for(const [symbol,market] of [['NVDA','KR'],['402340.KS','US'],['402340','US'],['KRX:NVDA','US'],['NYSE:402340','KR'],['KOSPI:402340.KQ','KR'],['005930.JP','KR'],['AAPL.T','US'],['AAPL.L','US'],['BTC-USD','US'],['EURUSD=X','US'],['AAPL/US','US'],['<img>','US'],['NVDА','US'],['NVDA\u200B','US'],['NVDA','GB'],['','KR']]) ok('링크 식별자 차단 '+symbol+'/'+market,!!ctx(symbol,market).error);
for(const o of [{symbol:'AAPL'},{market:'US'},{name:'삼성전자'},{symbol:['AAPL','NVDA'],market:'US'},{symbol:'AAPL',market:['US','KR']},{symbol:'AAPL',market:'US',name:['a','b']}]) ok('누락·중복 쿼리 거부 '+JSON.stringify(o),!!lookup(o).error);
for(const name of ['<img src=x>', 'a\u202eb', 'a'.repeat(65), 'space\nline']) ok('HTML·제어·긴 이름 폐기',ctx('AAPL','US',name).name==='');
for(const ticker of ['402340','402340.KS','KOSPI:402340','KRX:402340','A402340',null]) ok('국내 동일 코드 '+ticker,match(kr,ticker,kr)===undefined);
for(const ticker of ['005930','402340.KQ','NYSE:NVDA','AAPL','']) reject('다른 종목·시장 '+ticker,()=>match(kr,ticker,kr),/일치하지 않습니다/);
ok('미국 소문자 코드 허용',match(us,'nvda',us)===undefined);
reject('명시된 미국 거래소 불일치',()=>match(us,'NYSE:NVDA',us),/일치하지 않습니다/);
reject('통화가 다르면 계산 금지',()=>match(kr,null,{...kr,currency:'USD'}),/통화/);
reject('시간대가 다르면 계산 금지',()=>match(us,null,{...us,zone:'Asia/Seoul'}),/시간대/);
reject('불완전한 링크에서는 분석 금지',()=>match(ctx('NVDA','KR'),null,kr),/링크/);
ok('일반 화면은 기존 통화와 시간대 유지',match(null,'QQQ',{currency:'CAD',zone:'other'})===undefined);
const header='거래일자\t시가\t고가\t저가\t종가\t거래량(주)\t종목코드';
const table=header+'\r\n2024.02.28\t1,000\t1,010\t990\t1,008\t2,000\t402340\r\n2024-02-29\t1,008\t1,015\t1,000\t1,010\t3,000\t402340\r\n';
const plain='date,open,high,low,close,volume,symbol\n2024-02-28,1000,1010,990,1008,2000,402340\n2024-02-29,1008,1015,1000,1010,3000,402340';
const tp=paste(table), cp=parsePriceCsv(plain), args={basis:'raw',currency:'KRW',zone:'Asia/Seoul',now:Date.UTC(2026,0,1)};
ok('TSV 한국어·쉼표 숫자·역할과 날짜 해석',tp.format==='TSV' && tp.symbol==='402340' && tp.rows[0].volume===2000 && tp.rows[1].close===1010);
ok('입력이 표/파일 중 무엇이든 동일한 분석',JSON.stringify(analyzePriceCsv(tp,args))===JSON.stringify(analyzePriceCsv(cp,args)));
ok('동일 CSV는 파일이나 붙여넣기 결과가 같음',JSON.stringify(paste(plain))===JSON.stringify(cp));
ok('탭 표의 따옴표로 감싼 숫자',paste(table.replace('1,000','"1,000"')).rows[0].open===1000);
for(const x of ['',null,{},'   \r\n']) reject('사용자 자료 없이 계산 금지',()=>paste(x),/붙여넣/);
reject('붙여넣기 UTF-8 바이트 제한',()=>paste('한'.repeat(Math.floor(MAX_BYTES/3)+1)),/2 MiB/);
reject('서로 다른 구분자의 헤더',()=>paste(table.replace('거래일자\t','일자,시가\t')),/구분자/);
reject('CSV에 TSV 행 혼합',()=>paste(plain.replace('1000,1010','1000\t1010')),/탭/);
reject('탭 표에서 마지막 빈 필드 누락으로 바꾸지 않음',()=>paste(header+'\n2024.02.28\t100\t100\t100\t100\t100\t'),/2행.*symbol/);
reject('중복 종목코드 없이는 안 됨',()=>paste(table.replace(/402340\r\n$/, '000660\r\n')),/여러 종목/);
reject('민감한 입력 열 금지',()=>paste(table.replace('종목코드','계좌번호')),/지원하지 않는 열/);
reject('붙여넣기 OHLC 범위 기존과 동일',()=>paste(table.replace('1,015','900')),/저가/);
// UI 상태 전이: Node에서는 실제 화면 모듈을 작은 DOM 대역에 연결한다. 네트워크나 파일 저장은 하지 않는다.
if (typeof process!=='undefined' && typeof URLSearchParams==='function') {
  class El {
    constructor(){this.children=[];this.value='';this.textContent='';this.files=[];this.handlers={};this.attrs={};}
    get options(){return this.children;} append(...v){this.children.push(...v);} replaceChildren(...v){this.children=[...v];} setAttribute(k,v){this.attrs[k]=v;}
    addEventListener(k,f){this.handlers[k]=f;} focus(){} contains(){return false;}
  }
  const els=new Map(), el=id=>{if(!els.has(id))els.set(id,new El());return els.get(id);};
  globalThis.document={getElementById:el,createElement:()=>new El(),createDocumentFragment:()=>new El()};
  globalThis.window={addEventListener(){}};globalThis.location={search:'?symbol=402340.KS&name=SK%EC%8A%A4%ED%80%98%EC%96%B4&market=KR'};
  await import('../web/js/csv.js'); const form=el('csv-form'), submit=()=>form.handlers.submit({preventDefault(){}});
  const input=id=>form.handlers.input({target:el(id)}); el('basis').value='raw';el('fee').value='0.05';el('slip').value='0.05';el('tax').value='0';
  ok('종목·시장 사전 채움, 가격 자동 입력 없음',el('selection-title').textContent.includes('SK스퀘어') && el('currency').value==='KRW' && el('zone').value==='Asia/Seoul' && !el('table-paste').value && !el('file').files.length);
  el('use-paste').checked=true;input('use-paste');ok('붙여넣기 전환 시 파일 필수 해제',el('file').disabled&&!el('file').required&&!el('table-paste').disabled&&el('table-paste').required);
  el('table-paste').value=table;input('table-paste');el('confirm').checked=true;await submit();
  ok('붙여넣기 성공에 실제 파서 결과·기준일·지연 안내',!el('result').hidden && el('identity').textContent.includes('자료의 종목코드 일치') && el('to').textContent==='2024-02-29' && el('notices').textContent.includes('현재 시세가 아닙니다'));
  el('table-paste').value=table.replaceAll('402340','005930');input('table-paste');ok('입력을 바꾸면 이전 결과와 확인 체크 지움',el('result').hidden && !el('confirm').checked && !el('identity').textContent && !el('line').attrs.points);
  el('confirm').checked=true;await submit();ok('다른 종목이면 결과 없이 오류만 표시',el('result').hidden&&el('error').textContent.includes('일치하지 않습니다'));
  el('use-paste').checked=false;input('use-file');ok('입력 방법 전환 시 원문·오류 지움',!el('table-paste').value && !el('error').textContent);
  let finish;el('file').files=[{name:'private.csv',size:plain.length,arrayBuffer:()=>new Promise(r=>{finish=r;})}];el('confirm').checked=true;const waiting=submit();
  el('use-paste').checked=true;input('use-paste');finish(new TextEncoder().encode(plain));await waiting;ok('이전 비동기 파일 읽기 결과 재등장 차단',el('result').hidden && !el('identity').textContent);
  el('table-paste').value=plain.split('\n').map(x=>x.slice(0,x.lastIndexOf(','))).join('\n');el('confirm').checked=true;await submit();ok('코드 없는 자료는 전산 검증으로 표시하지 않음',el('identity').textContent.includes('종목코드 열 없음, 사용자 확인'));
  form.handlers.invalid({target:el('file')});ok('브라우저 기본 검증 실패에도 이전 결과 제거',el('result').hidden && !el('identity').textContent);
}
out(`검산 결과: 통과 ${count}건, 실패 ${failures.length}건`); for(const s of failures) out('실패: '+s);if(failures.length)throw new Error('종목별 CSV 진입 검산 실패');
