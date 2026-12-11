// 이미 종목·시간대가 검증되고 당일 봉이 제외된 일봉만 전달받는다. I/O나 저장은 하지 않는다.
import { rsi } from './indicators.js';
const number = n => typeof n === 'number' && Number.isFinite(n);
export function dailyReadings(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 10000 || rows.some((r,i)=>!r || !number(r.close) || r.close<=0 || r.close>1e12 || !Number.isSafeInteger(r.volume) || r.volume<0 || typeof r.date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || (i && r.date<=rows[i-1].date))) return null;
  const c=rows.map(r=>r.close), n=c.length, last=c[n-1];
  const mean=(len)=>n<len?null:c.slice(-len).reduce((s,x)=>s+x,0)/len;
  const flat=n>=15 && c.every(v=>v===c[0]);
  // 전 20봉 평균에서 기준 봉은 제외. 기준량 0이면 n배라는 표현을 쓰지 않는다.
  const prior=n>=21?rows.slice(-21,-1).reduce((s,r)=>s+r.volume/20,0):null;
  const momentum=n>=15&&!flat?rsi(c,14)[n-1]:null;
  return {date:rows[n-1].date,count:n,last,change:n>=2?last/c[n-2]-1:null,ma20:mean(20),ma60:mean(60),rsi14:number(momentum)?momentum:null,flat,prior,volumeRatio:prior>0?rows[n-1].volume/prior:null};
}
const money = new Intl.NumberFormat('ko-KR',{maximumFractionDigits:8}), decimal=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}), percent=new Intl.NumberFormat('ko-KR',{style:'percent',maximumFractionDigits:2});
export function dailyMetricRows(rows,currency) {
  const a=dailyReadings(rows); if (!a) return [];
  const need=k=>`확정 ${k}봉 필요 (현재 ${a.count}봉)`;
  const signed=x=>(x>0?'+':'')+percent.format(x);
  const ma=(x,k)=> x===null?need(k):`${money.format(x)} ${currency} (종가 ${signed(a.last/x-1)})`;
  return [['직전 봉 대비 종가',a.change===null?need(2):signed(a.change)],['20봉 단순이동평균',ma(a.ma20,20)],['60봉 단순이동평균',ma(a.ma60,60)],['RSI (14봉, 와일더)',a.rsi14!==null?decimal.format(a.rsi14):a.flat?'종가 변동 없음':need(15)],['거래량 / 직전 20봉 평균',a.volumeRatio!==null?`${decimal.format(a.volumeRatio)}배`:a.prior===0?'비교할 평균 거래량이 0주':need(21)]];
}
