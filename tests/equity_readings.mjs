import {dailyReadings as calc,dailyMetricRows as facts} from '../web/js/lib/equityreadings.js';
let good=0,bad=0; const say=typeof print==='function'?print:console.log;
const test=(n,v)=>{if(v)good++;else{bad++;say('실패: '+n);}}; const near=(a,b)=>Math.abs(a-b)<1e-10;
const series=(n,c=i=>i+1,v=()=>100)=>Array.from({length:n},(_,i)=>({date:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10),close:c(i),volume:v(i)}));
for(const invalid of [null,{},[],[{date:'2024-01-01',close:0,volume:22}],[{date:'2024-01-01',close:25,volume:-1}],series(2).reverse(),[...series(1),...series(1)]]) {test('입력 거부',calc(invalid)===null&&facts(invalid,'KRW').length===0);}
for (let n=1;n<=81;n++) {const r=calc(series(n));test('준비 구간 '+n,(r.ma20!==null)===(n>=20)&&(r.ma60!==null)===(n>=60)&&(r.rsi14!==null)===(n>=15)&&(r.volumeRatio!==null)===(n>=21));if(n>=20)test('20봉 '+n,near(r.ma20,n-9.5));if(n>=60)test('60봉 '+n,near(r.ma60,n-29.5));if(n>=15)test('연속 상승 '+n,r.rsi14===100);if(n>1)test('직전 대비 '+n,near(r.change,n/(n-1)-1));}
const fall=calc(series(30,i=>100-i));test('하락한 RSI 0은 결측이 아님',fall.rsi14===0&&!fall.flat);
const flat=series(21,()=>100);test('전구간 보합',calc(flat).rsi14===null&&facts(flat,'KRW')[3][1]==='종가 변동 없음');
const mixed=series(15,i=>i%2?90:100);test('14회 등락 반반',near(calc(mixed).rsi14,50));
const v=series(21,()=>12,i=>i===20?230:100);test('기준일 자체를 분모에서 제외',near(calc(v).volumeRatio,2.3)&&facts(v,'USD')[4][1]==='2.3배');
const zero=series(21,()=>12,i=>i===20?200:0);test('이전 거래량 0은 무한 배수가 아님',calc(zero).volumeRatio===null&&facts(zero,'KRW')[4][1].includes('0주'));
const zeroLast=series(21,()=>12,i=>i===20?0:100);test('현재 거래량 0, 비교량 양수',calc(zeroLast).volumeRatio===0);
const a=series(61),orig=JSON.stringify(a);test('출력에는 날짜와 수만 표시',calc(a).date===a[60].date&&calc(a).count===61);test('입력 불변',JSON.stringify(a)===orig);test('기준 통화 유지',facts(a,'USD')[1][1].includes('USD'));test('붙이지 않는 임의 매매 의견',!facts(a,'USD').flat().join(' ').match(/매수|매도|확률/));
say(`통과 ${good}건, 실패 ${bad}건`);if(bad)throw Error('일봉 검산');
