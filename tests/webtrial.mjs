// 웹 체험판의 서버 대역(demo/server.js): 지어낸 예시 값이 앞뒤가 맞는지, 실제 종목을 지어내 보여 주지 않는지
import { EXAMPLES, exampleChart, daily, fundamentals, search, answer } from '../demo/server.js';
let ok = 0, bad = 0; const t = (name, c) => { if (c) ok++; else { bad++; print(`✗ 실패: ${name}`); } }, near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(a), Math.abs(b));
for (const [s, x] of Object.entries(EXAMPLES)) {
  const d = exampleChart(s, '1d', 'max'); t(`${s} 이름에 예시`, x.name.includes('예시')); t(`${s} 봉이 앞뒤가 맞음`, d.c.length > 2500 && d.c.every((c, i) => d.l[i] > 0 && d.l[i] <= Math.min(d.o[i], c) && d.h[i] >= Math.max(d.o[i], c) && (!i || d.t[i] > d.t[i - 1])));
  t(`${s} 수정 종가`, d.adj.length === d.c.length && d.adj.every((a, i) => a > 0 && a <= d.c[i] + 1e-9) && near(d.adj[d.adj.length - 1], d.c[d.c.length - 1], 0.02));
  const w = exampleChart(s, '1wk', 'max'); t(`${s} 주봉의 고저가 일봉과 같음`, near(Math.max(...w.h), Math.max(...d.h)) && near(Math.min(...w.l), Math.min(...d.l)) && near(w.v.reduce((a, b) => a + b, 0), d.v.reduce((a, b) => a + b, 0)));
  if (!x.vix) { const m = exampleChart(s, '5m', '5d'), full = daily(s).slice(-5); for (const b of full) { const k = m.t.map((q, i) => i).filter((i) => m.t[i] >= b.t && m.t[i] < b.t + 43200); t(`${s} 5분봉을 모으면 일봉`, near(Math.max(...k.map((i) => m.h[i])), b.h) && near(Math.min(...k.map((i) => m.l[i])), b.l) && near(m.c[k[k.length - 1]], b.c) && near(m.o[k[0]], b.o)); } }
  if (x.type === 'EQUITY') { const f = fundamentals(s), v = (box, k) => f[box][k][f[box][k].length - 1].value; for (const box of ['annual', 'quarterly']) { t(`${s} 매출 - 원가 = 총이익`, near(v(box, 'TotalRevenue') - v(box, 'CostOfRevenue'), v(box, 'GrossProfit'))); t(`${s} 세전 - 세금 = 순이익`, near(v(box, 'PretaxIncome') - v(box, 'TaxProvision'), v(box, 'NetIncome'))); t(`${s} 자산 - 부채 = 자본`, near(v(box, 'TotalAssets') - v(box, 'TotalLiabilitiesNetMinorityInterest'), v(box, 'StockholdersEquity'))); t(`${s} 영업현금 + 투자 = 잉여현금`, near(v(box, 'OperatingCashFlow') + v(box, 'CapitalExpenditure'), v(box, 'FreeCashFlow'))); } t(`${s} 최근 12개월 = 네 분기`, near(f.quarterly.NetIncome.slice(-4).reduce((a, q) => a + q.value, 0), v('trailing', 'NetIncome'))); }
}
t('삼성전자는 실제 주식 화면으로', search('삼성전자').items[0]?.desk === true); t('NVDA 는 실제 주식 화면으로', search('NVDA').items[0]?.desk === true); t('비트코인은 찾음', search('비트코인').items[0].symbol === 'BTC-USD');
for (const s of ['NVDA', 'AAPL', '005930.KS', '7203.T']) { const [code, body] = await answer('chart', { symbol: s, interval: '1d', range: '1y' }); t(`${s} 시세를 지어내지 않음`, code === 404 && /체험판/.test(body.error.message)); }
{ const [code, o] = await answer('options', { symbol: 'EXCHIP' }); t('옵션', code === 200 && o.expiries.length === 11 && o.rows.every((r) => r.c[1] <= r.c[2] && r.p[1] <= r.p[2])); }
{ const [code] = await answer('news', { q: 'x' }); t('뉴스는 없다고 답함', code === 404); }
print(`통과 ${ok}건, 실패 ${bad}건`); if (bad) throw new Error('실패');
