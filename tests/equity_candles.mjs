// 검산용 숫자만 메모리에서 만든다. 브라우저 배포물에는 tests/가 포함되지 않는다.
import { CANDLE_WINDOW, candleGeometry, clearCandles, renderCandles } from '../web/js/lib/ohlcplot.js';
import * as price from '../web/js/lib/pricecsv.js';
import { validateDaily, summarizeDaily } from '../demo/equity-personal.js';
const say = typeof print === 'function' ? print : console.log;
let pass = 0, fail = 0;
function check(name, yes) { if (yes) pass++; else { fail++; say('실패: '+name); } }
const near = (a,b) => Math.abs(a-b) < 1e-8;
const day = i => new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10);
const row = i => ({date:day(i), open:i+20, close:i+21, high:i+24, low:i+15, volume:i*2});
const rows = Object.freeze(Array.from({length:110},(_,i)=>Object.freeze(row(i))));
check('기본 기간 80봉', CANDLE_WINDOW===80);
check('빈 분석 결과에서 그림 없음', candleGeometry([])===null);
const m=candleGeometry(rows), first=m.bars[0], last=m.bars[m.bars.length-1];
check('확정 전체 수와 표시 수 구별', m.total===110 && m.bars.length===80);
check('정확한 시작과 끝', first.row.date===rows[30].date && last.row.date===rows[109].date);
check('전체 OHLCV 원자료 무변경', first.row===rows[30] && last.row===rows[109]);
check('저점과 고점으로 가격축 계산', m.min===rows[30].low && m.max===rows[109].high);
check('거래량 최고치 독립', m.volumeMax===rows[109].volume);
check('모든 봉 수평 순서·몸통 간격', m.bars.every((b,i)=>i===0 || b.x - m.bars[i-1].x > m.width));
check('위꼬리·아래꼬리와 시가/종가 좌표', first.high < first.close && first.close < first.open && first.open < first.low);
check('기본 모드에서 이동평균 없음', m.bars.every(b=>b.average===null && b.averageY===null));
const changedV=candleGeometry(rows.map(r=>({...r,volume:r.volume===last.row.volume?1:r.volume*7})));
check('거래량만 바꾸면 가격 좌표 불변', JSON.stringify(changedV.bars.map(b=>[b.high,b.close,b.open,b.low]))===JSON.stringify(m.bars.map(b=>[b.high,b.close,b.open,b.low])));
check('거래량 크기 비례', near(first.volumeHeight/last.volumeHeight, first.row.volume/last.row.volume));
const changedP=candleGeometry(rows.map(r=>({...r,high:r.high*10})));
check('가격만 바꾸면 거래량 막대 불변', changedP.bars.every((b,i)=>b.volumeHeight===m.bars[i].volumeHeight));
const single={date:day(0),open:7,high:7,low:7,close:7,volume:0};
const s=candleGeometry([single]), b=s.bars[0];
check('한 봉·단일 가격·0주에서도 유한 좌표', [b.x,b.high,b.low,b.open,b.close,b.volumeHeight].every(Number.isFinite));
check('시가=종가 보합, 거래량 0은 높이 0', b.direction==='flat' && b.high===b.low && b.volumeHeight===0 && s.volumeMax===0);
check('하락봉 시가가 종가 위', candleGeometry([{...row(5),open:27,close:26}]).bars[0].direction==='down' && first.direction==='up');
check('20봉 미만 이동평균 없음', candleGeometry(rows.slice(0,19),true).bars.every(x=>x.average===null));
const twenty=candleGeometry(rows.slice(0,20),true).bars;
check('20번째부터 20종가 평균', twenty.filter(x=>x.average!==null).length===1 && near(twenty[19].average,30.5));
const warm=candleGeometry(rows,true);
check('화면 시작일 평균도 앞선 19개 확정 종가 사용', near(warm.bars[0].average,rows.slice(11,31).reduce((sum,r)=>sum+r.close,0)/20));
check('마지막 봉은 과거와 자신의 종가만 사용', near(warm.bars[79].average,rows.slice(-20).reduce((sum,r)=>sum+r.close,0)/20));
check('평균선 범위가 가격축 밖으로 잘리지 않음', warm.min< m.min && warm.bars.every(x=>x.averageY>=27&&x.averageY<=195));
const flatDecimals=candleGeometry(rows.slice(0,20).map(r=>({...r,low:.01,high:.01,open:.01,close:.01})),true);
check('같은 소수 가격에서 가짜 가격 범위가 생기지 않음', flatDecimals.min===.01&&flatDecimals.max===.01&&flatDecimals.bars[19].average===.01);
const cutRows = [row(0),row(1),row(2)], now=Date.UTC(2024,0,3,0,0);
const parsed=price.parsePriceCsv('date,open,high,low,close,volume\n'+cutRows.map(r=>[r.date,r.open,r.high,r.low,r.close,r.volume].join(',')).join('\n'));
const ca=price.analyzePriceCsv(parsed,{zone:'Asia/Seoul',basis:'raw',currency:'KRW',now});
const kr={market:'KR',symbol:'000000.KS',ticker:'000000'};
const checked=validateDaily(kr,{source:'검산',currency:'KRW',basis:'raw',rows:cutRows.slice().reverse()});
const pa=summarizeDaily(kr,checked,price,now).a;
for(const [label,a] of [['CSV',ca],['금융위',pa]]) {
  const model=candleGeometry(a.rows);
  check(label+' 거래소 오늘 제외 상태에서만 차트 구성',a.excluded===1 && model.total===2 && model.bars[1].row.date===day(1));
  check(label+' 비용 분석 및 종가 선 그래프 경로 그대로', typeof a.feeBps==='number' && price.closePlot(a.rows).points.length>0);
}

// 실제 렌더 함수에 최소 DOM을 주입한다. 브라우저 전역·파일·네트워크 API에 의존하지 않는다.
class Element {
  constructor(ownerDocument,tag,ns='') {this.ownerDocument=ownerDocument;this.tag=tag;this.ns=ns;this.children=[];this.attrs={};this.events={};this.textContent='';}
  append(...kids){this.children.push(...kids);}
  replaceChildren(...kids){this.children=kids;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  addEventListener(k,fn){this.events[k]=fn;}
}
const doc={createElement:t=>new Element(doc,t),createElementNS:(ns,t)=>new Element(doc,t,ns)};
const all=root=>[root,...root.children.flatMap(all)];
const tags=(root,t)=>all(root).filter(e=>e.tag===t);
const cls=(root,c)=>all(root).filter(e=>e.attrs.class===c);
const words=root=>all(root).map(e=>e.textContent).join(' ');
const host=doc.createElement('div');
renderCandles(host,rows,'USD');
check('접근 가능한 SVG 하나',!host.hidden&&tags(host,'svg').length===1&&tags(host,'svg')[0].attrs.role==='img');
check('SVG 네임스페이스와 설명', tags(host,'svg')[0].ns==='http://www.w3.org/2000/svg'&&tags(host,'desc').length===1);
check('표시 기간·통화·전체·표시 봉 수', ['전체 확정 110봉 중 최근 80봉',first.row.date,last.row.date,'가격 USD'].every(t=>words(host).includes(t)));
const actual=`시가 ${last.row.open}, 고가 ${last.row.high}, 저가 ${last.row.low}, 종가 ${last.row.close} (USD) · 거래량 ${last.row.volume}주`;
check('마지막 OHLCV 및 움직임 명시',words(host).includes('마지막 봉: '+last.row.date+' 상승 · '+actual));
check('상승·하락·보합 텍스트 및 형상 설명', ['빈 몸통','채운 몸통','가로선','고가와 저가'].every(t=>words(host).includes(t)));
check('거래일별 각각 한 캔들·거래량',tags(host,'g').length===80 && cls(host,'ohlc-body').length===80 && cls(host,'ohlc-volume').length===80);
check('거래일별 실제 OHLCV 툴팁', tags(host,'g').every((g,i)=>g.children[0].tag==='title'&&g.children[0].textContent.includes(m.bars[i].row.date)));
const toggle=tags(host,'input')[0];check('이동평균 기본 끔',!toggle.checked&&!toggle.disabled&&cls(host,'ohlc-average').length===0);
toggle.checked=true; toggle.events.change();
check('이동평균 켜기 점선용 좌표 80쌍',cls(host,'ohlc-average').length===1 && cls(host,'ohlc-average')[0].attrs.points.split(' ').length===80);
toggle.checked=false; toggle.events.change();
check('이동평균 끄기와 중복 SVG 방지',cls(host,'ohlc-average').length===0&&tags(host,'svg').length===1);
renderCandles(host,rows.slice(0,20),'KRW');
const t20=tags(host,'input')[0];t20.checked=true;t20.events.change();
check('20봉의 유일한 평균값은 점 하나',cls(host,'ohlc-average-dot').length===1);
renderCandles(host,[single,{...row(1),open:24,close:22}],'KRW');
check('상승·하락·보합 입력 바뀌면 전 결과와 통화 제거',!words(host).includes('USD')&&cls(host,'ohlc-down').length===1&&cls(host,'ohlc-flat').length===1);
check('보합선과 0주 막대 생략', cls(host,'ohlc-doji').length===1 && cls(host,'ohlc-volume').length===1);
renderCandles(host,[single],'KRW');
check('단일 봉도 캔들 표시, 평균 옵션만 비활성화',tags(host,'g').length===1&&tags(host,'input')[0].disabled);
check('거래량 모두 0 설명',words(host).includes('거래량은 모두 0주'));
check('스타일 속성 없는 유한 SVG',all(host).every(e=>!('style' in e.attrs)&&Object.values(e.attrs).every(v=>!/(?:NaN|Infinity)/.test(v))));
clearCandles(host);
check('직접 지우면 설명·시세·행·컨트롤까지 제거',host.hidden && host.children.length===0 && !words(host).trim());
renderCandles(host,rows,'USD');renderCandles(host,[],'USD');
check('빈 결과로 교체해도 과거 차트가 남지 않음',host.hidden&&host.children.length===0);
say(`통과 ${pass}건, 실패 ${fail}건`);if(fail)throw Error('일봉 캔들 검산 실패');
