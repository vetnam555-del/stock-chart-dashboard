// 기본 홈페이지는 주식, 이전 가상자산·예시 URL은 기존 앱으로 보낸다. 없는 종목을 기본 종목으로 바꾸지 않는다.
import { resolveEquity } from './equity-catalog.js';
// 목록 밖 주식은 사용자가 시장을 명시했을 때만 요청한다. 존재·이름을 확인한 것으로 표기하지 않는다.
export function directEquity(value) {
  if(typeof value!=='string'||value.length>32)return null;
  const s=value.trim().toUpperCase();if(resolveEquity(s))return null;
  const kr=/^(\d{6})\.(KS|KQ)$/.exec(s),us=/^(NASDAQ|NYSE|AMEX):([A-Z]{1,5}(?:[.\-][A-Z])?)$/.exec(s);
  if(kr){const [,ticker,board]=kr;if(resolveEquity(ticker)||/^(?:000[1-6]U0)$/.test(ticker))return null;return {name:ticker,symbol:s,market:'KR',exchange:'KRX',ticker,tv:'KRX:'+ticker,routeKey:s,unverified:true};}
  if(us){const [,exchange,t]=us,ticker=t.replace('-','.'),sym=t.replace('.','-');if(resolveEquity(sym)||/^(?:BTC|ETH|EXCHIP|EXSOFT|EXAUTO|EXPHON|EXNET|EXSHOP|EXBIO|EXFOOD)$/.test(sym))return null;return {name:sym,symbol:sym,market:'US',exchange,ticker,tv:exchange+':'+ticker,routeKey:exchange+':'+ticker,unverified:true};}
  return null;
}
export const deskEquity=q=>resolveEquity(q)||directEquity(q);
const LEGACY = new Set(['overview','chart','verdict','scanner','heatmap','backtest','signals','performance','valuation','targets','portfolio','options','orderbook','journal','macro','export','guide']);
const knownNonStock = s => /^(?:[A-Z\d]{2,14}-(?:USD|USDT|USDC|KRW|EUR|BTC|ETH)|EX[A-Z\d.]{1,12}|000[1-6]U0\.K[QS]|\^[A-Z\d]{1,13}|[A-Z\d.-]{1,14}=[A-Z]{1,2}|DX-Y\.NYB)$/.test(s) || /^(?:SPY|QQQ|TLT|IWM|DIA|XL[A-Z]|GLD|USO|ARKK|SOXX|SMH|EEM|EWY|VNQ|HYG|LQD|VTI|VEA|VWO|AGG|DBC|USO|KRE|XBI)$/.test(s);
export function deskRoute(hash, oldEntry=false) {
  const raw=String(hash||''); if(!raw||raw==='#')return {equity:resolveEquity('402340.KS'),view:'chart'};
  const fields=raw.split('/');if(fields[0]!=='#'||fields.length>4)return {missing:true};
  let symbol;try{symbol=decodeURIComponent(fields[2]||'').trim();}catch{return {missing:true};}
  const view=fields[1], stockView=new Map([['chart','chart'],['overview','technical'],['technical','technical'],['verdict','technical'],['signals','technical'],['backtest','backtest']]).get(view);
  if(fields.length===4){return !oldEntry&&LEGACY.has(view)&&knownNonStock(symbol.toUpperCase())&&/^[a-z][a-z0-9-]{0,63}$/i.test(fields[3])?{legacy:true}:{missing:true};}
  const equity=deskEquity(symbol);if(equity&&stockView)return {equity,view:stockView};
  if(!oldEntry&&LEGACY.has(view)&&(!symbol||knownNonStock(symbol.toUpperCase())))return {legacy:true};
  return {missing:true,term:symbol.length<=64?symbol:''};
}
export const deskHash=(sym,view='chart')=>`#/${['chart','technical','backtest'].includes(view)?view:'chart'}/${encodeURIComponent(sym)}`;
export const csvFor=e=>`csv.html?symbol=${encodeURIComponent(e.routeKey||e.symbol)}&name=${encodeURIComponent(e.name)}&market=${e.market}`;
export const deskCsvFor=(e,mode='dark')=>csvFor(e)+'&panel=desk&theme='+(mode==='light'?'light':'dark');
// 파일 내용 대신 고정 종류의 높이 메시지만 적용한다. 다른 프레임은 부모가 별도로 제외한다.
export function deskPanelHeight(m){return m&&m.type==='stockdesk:local-height:v1'&&Number.isSafeInteger(m.height)&&m.height>=100&&m.height<=20000?m.height:null;}
export const personalFor=e=>`personal.html?symbol=${encodeURIComponent(e.symbol)}`;
export const tvPage=(e,tech=false)=>`https://kr.tradingview.com/symbols/${encodeURIComponent(e.exchange)}-${encodeURIComponent(e.ticker)}/${tech?'technicals/':''}`;
export function queryView(q){return /(?:^|\s)(백테스트|backtest)\s*$/i.test(q)?'backtest':/(?:^|\s)(한눈에|overview|기술적\s*분석|분석|technical)\s*$/i.test(q)?'technical':'chart';}
export const stripView=q=>String(q||'').trim().replace(/\s+(?:차트|chart|백테스트|backtest|한눈에|overview|기술적\s*분석|분석|technical)\s*$/i,'').trim();
