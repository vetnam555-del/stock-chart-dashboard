// 개인 분석 전용 페이지. 가격과 키를 저장하지 않으며 제3자 위젯/스크립트와 DOM을 공유하지 않는다.
const ENABLE_US = false; // 미국 원시 시세는 공개 사이트용 공급 조건이 확인되지 않아 지원하지 않는다.
const MARKETS = {
  KR: { zone:'Asia/Seoul', currency:'KRW', source:'금융위원회 주식시세정보 (원천: 한국거래소)', info:'금융위원회 시세는 영업일 하루 뒤 오후 1시 이후 갱신됩니다. 금요일 시세는 보통 다음 월요일 오후부터 제공됩니다. 공공데이터포털에서 이 API 활용 승인을 받은 본인의 키가 필요합니다. 공공누리 제4유형이며, 비영리 이용도 제3자 무단 제공·재배포는 허용되지 않습니다.', url:'https://www.data.go.kr/data/15094808/openapi.do' },
  US: { zone:'America/New_York', currency:'USD', source:'', info:'', url:'' },
};
const fail = (s) => { throw new StudyError(s); };
class StudyError extends Error {}
const DAY = 86400000;
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const goodDate = (value) => {
  if (typeof value !== 'string' || !/^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const t=Date.parse(value+'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0,10)===value;
};
const hasSymbol = (e,v) => typeof v==='string' && (v===e.symbol || v===e.ticker || v===e.tv);
const object = (x) => x!==null && typeof x==='object' && !Array.isArray(x);
function checkIdentity(e,o) {
  for (const field of ['symbol','ticker','providerSymbol','srtnCd']) if (own(o,field) && !hasSymbol(e,o[field])) fail('요청한 종목과 다른 데이터입니다. 어떤 값도 분석하지 않았습니다.');
  if (own(o,'market') && o.market!==e.market) fail('요청한 시장과 응답 시장이 다릅니다.');
  if (own(o,'currency') && o.currency!==MARKETS[e.market].currency) fail('종목의 통화와 응답 통화가 다릅니다.');
}
// 어댑터는 원본 응답에서 종목 식별자를 대조한 행만 내보낸다. 남아 있는 식별자도 이 경계에서 다시 대조한다.
export function validateDaily(e, data) {
  if (!object(e) || !own(MARKETS,e.market) || typeof e.symbol!=='string' || !e.symbol || typeof e.ticker!=='string' || !e.ticker) fail('분석할 시장과 종목을 확인하세요.');
  if (!object(data) || !Array.isArray(data.rows) || !data.rows.length) fail('공급처에서 일봉을 받지 못했습니다. 다른 종목이나 예시 데이터로 대체하지 않습니다.');
  if (data.rows.length>10000) fail('처리할 수 있는 일봉 수를 넘었습니다.');
  if (typeof data.source!=='string' || !data.source.trim() || data.basis!=='raw' || data.currency!==MARKETS[e.market].currency) fail('출처, 원주가 기준 또는 거래 통화를 확인할 수 없습니다.');
  checkIdentity(e,data);
  const provisional=o=>o.partial===true || o.isFinal===false || o.confirmed===false || o.isClosed===false;
  if(provisional(data)) fail('공급처가 미확정 또는 부분 응답으로 표시한 시세는 사용하지 않습니다.');
  const dates=new Set();
  const rows=data.rows.map((b,i)=>{
    if (!object(b)) fail('일봉 응답 형식이 올바르지 않습니다.');
    checkIdentity(e,b);
    if(provisional(b)) fail('미확정으로 표시된 일봉이 있어 전체 응답을 제외했습니다.');
    if (!goodDate(b.date)) fail('일봉에 올바르지 않은 거래일이 있습니다.');
    if (dates.has(b.date)) fail('같은 거래일이 중복됩니다. 어떤 봉도 임의로 선택하지 않았습니다.');
    dates.add(b.date);
    for (const k of ['open','high','low','close']) if (typeof b[k]!=='number' || !Number.isFinite(b[k]) || b[k]<=0 || b[k]>1e12) fail('일봉의 가격을 확인할 수 없습니다.');
    if (b.low>Math.min(b.open,b.close) || b.high<Math.max(b.open,b.close) || !Number.isSafeInteger(b.volume) || b.volume<0) fail('일봉의 고가·저가 범위나 거래량이 올바르지 않습니다.');
    return {date:b.date,t:Date.parse(b.date+'T00:00:00Z')/1000,open:b.open,high:b.high,low:b.low,close:b.close,volume:b.volume,line:i+1};
  }).sort((a,b)=>a.t-b.t);
  return {rows};
}
export function summarizeDaily(e,parsed,lib,rawNow=Date.now(),cost={}) {
  const now=rawNow instanceof Date?rawNow.getTime():rawNow;
  if (!Number.isFinite(now)) fail('기기의 기준 시각을 확인하세요.');
  const opt=MARKETS[e.market];
  const {cutoff,latest}=lib.marketDays(opt.zone,now);
  if (parsed.rows[parsed.rows.length-1].date>latest) fail('거래소 날짜보다 뒤의 봉이 있어 전체 응답을 제외했습니다.');
  if (!parsed.rows.some(b=>b.date<cutoff)) fail('당일 또는 미확정 일봉뿐이라 분석하지 않았습니다.');
  let a;
  try { a=lib.analyzePriceCsv(parsed,{currency:opt.currency,basis:'raw',zone:opt.zone,now,feePct:cost.feePct,slipPct:cost.slipPct,taxPct:cost.taxPct}); }
  catch { fail('수수료와 슬리피지는 0~5% 이내 소수 둘째 자리, 매도 거래세는 넷째 자리까지 입력하세요.'); }
  const first=a.rows[0],last=a.rows[a.rows.length-1];
  const ageDays=(Date.parse(cutoff+'T00:00:00Z')-last.t*1000)/DAY;
  const finite = (n)=>typeof n==='number' && Number.isFinite(n);
  if ((a.change!==null && !finite(a.change)) || (a.dd && !finite(a.dd.mdd)) || (a.study && (!finite(a.study.ret)||!finite(a.study.hold)))) fail('계산값이 정상 범위를 벗어나 결과를 표시하지 않았습니다.');
  return {a,first,last,ageDays,old:ageDays>=7,plot:lib.closePlot(a.rows)};
}
const num=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:8}), pct=new Intl.NumberFormat('ko-KR',{style:'percent',maximumFractionDigits:2});
export const formatChange=(v)=>typeof v==='number'&&Number.isFinite(v)?pct.format(v):'계산하지 않음';
export function safeNotice(err){
  if (err instanceof StudyError) return err.message;
  // 공급자 예외의 원문은 절대로 사용자에게 전달하지 않는다(키나 요청 주소를 담을 수 있음).
  const msg=typeof err?.message==='string'?err.message:'';
  if (/429|한도|쿼터|초과|요청량|호출량|limit/i.test(msg)) return '공급처의 호출 한도에 도달했습니다. 이용 한도를 확인하고 나중에 다시 조회하세요.';
  if (/401|403|권한|인증|승인|키|unauthoriz|forbidden/i.test(msg)) return '인증키 또는 이 API의 이용 권한을 확인하지 못했습니다. 공급처의 서비스 승인 상태를 확인하세요.';
  if (/불일치|다른 종목|일치하지|혼합|mismatch/i.test(msg)) return '응답이 요청한 종목과 일치하지 않아 분석하지 않았습니다.';
  if (/빈 |없습니다|데이터 없음|no data/i.test(msg)) return '확인할 수 있는 일봉이 없습니다. 조회한 종목과 공급처의 제공 기간을 확인하세요.';
  return '검증 가능한 일봉을 받지 못했습니다. 연결 상태와 공급처 안내를 확인한 뒤 다시 시도하세요.';
}
export function requestedEquity(search,resolve){
  const params=new URLSearchParams(search),s=params.get('symbol');
  if (params.getAll('symbol').length!==1 || typeof s!=='string' || !/^[A-Z0-9][A-Z0-9.\-]{0,20}$/.test(s)) return null;
  const e=resolve(s); return e&&e.symbol===s&&own(MARKETS,e.market)?e:null;
}
export function personalLinks(e){return {back:'./#/chart/'+encodeURIComponent(e.symbol),csv:'./csv.html?symbol='+encodeURIComponent(e.symbol)+'&name='+encodeURIComponent(e.name)+'&market='+encodeURIComponent(e.market)};}

async function init(){
  const by=id=>document.getElementById(id), txt=(id,s)=>{by(id).textContent=s;};
  const form=by('key-form'),costForm=by('cost-form');
  let equity,lib,candles,parsed=null,when=null,active=null,version=0;
  function facts(id,kv){const frag=document.createDocumentFragment();for(const [k,v] of kv){const d=document.createElement('div'),term=document.createElement('dt'),val=document.createElement('dd');term.textContent=k;val.textContent=v;d.append(term,val);frag.append(d);}by(id).replaceChildren(frag);}
  function clearPlots(){candles?.clearCandles(by('candles'));by('figure').hidden=true;by('line').setAttribute('points','');for(const id of ['caption','plot-desc','from','to','onebar'])txt(id,'');}
  function hideStudy(){by('results').hidden=true;clearPlots();for (const id of ['asof','facts','daily-readings','table-caption','daily','notes','strategy','strategy-note']) txt(id,'');}
  function invalidate(){version++;active?.abort();active=null;parsed=null;when=null;by('get').disabled=false;hideStudy();txt('error','');txt('status','');}
  function discard(){invalidate();by('api-key').value='';costForm.reset();}
  function costInputs(){return {feePct:by('fee').value,slipPct:by('slip').value,taxPct:by('tax').value};}
  function showStrategy(a){
    if (!a.study){txt('strategy-note',a.reason||'이 기간에는 전략을 비교할 수 없습니다.');facts('strategy',[]);return;}
    const s=a.study;txt('strategy-note',`${s.start} ~ ${s.end}. 첫 체결 가능일 ${s.firstOpen}. 편도 수수료 ${num.format(a.feeBps/100)}%, 슬리피지 ${num.format(a.slipBps/100)}%, 매도 거래세 ${num.format(a.taxBps/100)}%를 적용했습니다.`);
    facts('strategy',[['전략 수익률',s.entries?formatChange(s.ret):'0% (진입 없음)'],['같은 기간 단순 보유',formatChange(s.hold)],['거래 내역',`청산 ${s.closed}건 · 마지막 보유 ${s.open?'있음':'없음'}`]]);
  }
  function render({a,first,last,ageDays,old,plot}){
    const currency=a.currency,px=v=>num.format(v)+' '+currency;
    txt('result-head',equity.name+' 일봉 분석');txt('asof',old?`오래된 자료: 분석 마지막 거래일은 ${last.date}로 거래소 오늘 기준 ${ageDays}일 전입니다. 아래는 이 과거 기간만의 결과입니다.`:`분석 마지막 거래일 ${last.date}. 조회 시각의 현재가가 아닙니다.`);by('asof').classList.toggle('old',old);
    facts('facts',[['기준일 종가',px(last.close)],['분석 기간',`${first.date} ~ ${last.date}`],['확정 일봉',`${a.rows.length}개`],['첫 종가 대비 마지막 종가',formatChange(a.change)],['종가 최대낙폭',formatChange(a.dd?.mdd)],['가격 기준','원주가 OHLC']]);
    facts('daily-readings',lib.dailyMetricRows(a.rows,currency));
    candles.renderCandles(by('candles'),a.rows,currency);
    if(plot){txt('caption','종가 범위 '+px(plot.min)+' ~ '+px(plot.max)+'. 가로축은 거래일 순서입니다.');txt('plot-desc',`${first.date} ${px(first.close)}에서 ${last.date} ${px(last.close)}까지의 확정 종가입니다.`);by('line').setAttribute('points',plot.points);txt('from',first.date);txt('to',last.date);by('figure').hidden=false;}else txt('onebar','확정 일봉 1개로는 종가 추이나 낙폭을 계산하지 않습니다.');
    const latest=a.rows.slice(-10).reverse(),frag=document.createDocumentFragment();txt('table-caption',`최근 ${latest.length}거래일, 최신순 · 가격 단위 ${currency}`);for(const r of latest){const tr=document.createElement('tr');for(const [i,x] of [r.date,r.open,r.high,r.low,r.close,r.volume].entries()){const td=document.createElement(i?'td':'th');if(!i)td.scope='row';td.textContent=i?num.format(x):x;tr.append(td);}frag.append(tr);}by('daily').replaceChildren(frag);
    const cautions=[`출처: ${MARKETS[equity.market].source}. 거래소 현지 ${a.cutoff} 당일 봉은 장 마감 후에도 제외합니다(제외 ${a.excluded}개). 휴장·거래정지·누락 여부를 단정하지 않으며 빈 날을 채우지 않습니다. 분할·배당 등 기업행동을 보정하지 않았습니다.`];if(a.rawStep)cautions.push(a.rawStep+' 원주가에서 큰 가격 단절이 있어 지표에 기업행동 영향이 포함될 수 있습니다.');if(a.gap)cautions.push(`가장 긴 간격: ${a.gap.from} ~ ${a.gap.to} (${a.gap.days}일).`);if(a.zeroVolume)cautions.push(`거래량 0인 일봉 ${a.zeroVolume}개.`);txt('notes',cautions.join(' '));showStrategy(a);by('results').hidden=false;by('result-head').focus();
  }
  function blocked(s){by('access').hidden=true;by('unavailable').hidden=false;txt('unavailable-text',s);}
  form.addEventListener('invalid',invalidate,true);
  form.addEventListener('reset',()=>{discard();txt('status','인증키와 이 탭의 조회 결과를 지웠습니다.');});
  window.addEventListener('pagehide',()=>{discard();by('terms').checked=false;});
  costForm.addEventListener('input',()=>{if(parsed){txt('strategy','');txt('strategy-note','바뀐 비용을 적용하려면 다시 계산을 누르세요.');}});
  costForm.addEventListener('invalid',()=>{if(parsed){clearPlots();txt('strategy','');txt('strategy-note','비용 입력값을 확인한 뒤 다시 계산하세요.');}},true);
  costForm.addEventListener('submit',e=>{e.preventDefault();if(!parsed)return;try{const summary=summarizeDaily(equity,parsed,lib,when,costInputs());if(by('candles').hidden)render(summary);else showStrategy(summary.a);}catch(err){clearPlots();txt('strategy','');txt('strategy-note',safeNotice(err));}});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!equity||!lib||by('access').hidden)return;
    let key=by('api-key').value.trim();const cons=by('terms').checked;discard();
    if(!cons||!key||key.length>512){txt('error','본인 키와 이용 조건 확인이 필요합니다.');return;}
    const mine=version,ctrl=new AbortController();active=ctrl;by('get').disabled=true;txt('status','선택한 종목의 일봉을 공급처에 요청하는 중입니다.');
    const timer=setTimeout(()=>ctrl.abort(),30000);
    try{
      if(equity.market!=='KR')throw new StudyError('미국 주식은 이 화면에서 시세를 조회하지 않습니다. 내 일봉 파일·표를 이용하세요.');
      const provider=(await import('./equity-provider-kr.js')).fetchKrDaily;
      if(mine!==version)return;if(ctrl.signal.aborted)throw new Error('timeout');
      const stamp=Date.now(),request=provider({equity,key,signal:ctrl.signal,now:new Date(stamp)});key='';
      const data=await request;if(mine!==version)return;if(ctrl.signal.aborted)throw new Error('timeout');
      const checked=validateDaily(equity,data),summary=summarizeDaily(equity,checked,lib,stamp,costInputs());
      parsed=checked;when=stamp;render(summary);txt('status',`${equity.name}(${equity.symbol})의 확정 일봉 ${summary.a.rows.length}개를 확인했습니다.`);
    }catch(err){if(mine===version){parsed=null;when=null;hideStudy();txt('status','');txt('error',ctrl.signal.aborted?'응답 대기 시간을 넘겼습니다. 이전 시세는 표시하지 않습니다.':safeNotice(err));}}
    finally{key='';clearTimeout(timer);if(mine===version){active=null;by('api-key').value='';by('get').disabled=false;}}
  });
  try{
    const cat=await import('./equity-routes.js');equity=requestedEquity(location.search,cat.deskEquity);
    if(!equity){txt('heading','분석할 종목을 선택하세요');blocked('대시보드에서 확인된 국내·미국 종목을 선택한 뒤 개인 일봉 분석을 여세요.');return;}
    txt('heading',equity.unverified?`${equity.symbol} (직접 입력, 상장 미확인)`:`${equity.name} (${equity.symbol})`);document.title=`${equity.name} 개인 일봉 분석 | 주식 차트 분석 대시보드`;
    const links=personalLinks(equity);by('back').href=links.back;by('csv').href=links.csv;
    const opts=MARKETS[equity.market];if(equity.market==='US' && (!ENABLE_US||!opts.source||!opts.url)){blocked('미국 주식은 이 화면에서 개인 키로 조회하지 않습니다. 종목 차트 또는 보유한 일봉 파일의 분석을 이용하세요.');return;}
    [lib,candles]=await Promise.all([import('../js/lib/pricecsv.js'),import('../js/lib/ohlcplot.js')]);txt('provider-info',opts.info);by('provider-link').href=opts.url;by('get').disabled=false;by('access').hidden=false;
  }catch{txt('heading','개인 일봉 분석');blocked('분석 프로그램을 불러오지 못했습니다. 새로고침하거나 일봉 파일 분석을 이용하세요.');}
}
if(typeof document!=='undefined')init();
