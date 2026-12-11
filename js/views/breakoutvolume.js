import { h, fmt, table, note, warn } from '../ui/dom.js';
import { breakoutVolume } from '../lib/breakoutvolume.js';

export function volumeComparison(bars, idxs) {
  const { early, recent } = breakoutVolume(bars, idxs);
  const day = (i) => fmt.date(bars.t[i], bars.gmtoffset);
  function body(p) {
    if (p.end <= p.start) return note('이 기간에 마감된 봉이 없습니다.');
    const { low, high } = p, diff = high.median - low.median;
    return [note(`${day(p.start)} ~ ${day(p.end - 1)}`), table({ rows: [{ label: '2배 미만', ...low }, { label: '2배 이상', ...high }], columns: [
      { key: 'label', label: '돌파일 거래량' }, { key: 'n', label: '건수', align: 'r' }, { key: 'median', label: '5봉 뒤 중앙값', align: 'r', render: r => fmt.spct(r.median) }, { key: 'tail', label: '하위 10% 경계', align: 'r', render: r => fmt.spct(r.tail) }
    ] }), low.n && high.n ? note(Math.abs(diff) < .00005 ? '두 그룹의 중앙값 차이는 0.01%p 미만입니다.' : `2배 이상인 날의 중앙값은 2배 미만인 날보다 ${fmt.num(Math.abs(diff) * 100, 2)}%p ${diff > 0 ? '높았습니다.' : '낮았습니다.'}`) : note('두 그룹 모두 사례가 있어야 중앙값 차이를 비교할 수 있습니다.'),
    Math.min(low.n, high.n) < 30 ? warn('한쪽이 30건 미만입니다. 조건이 유리하다고 판단하기에는 사례가 적습니다.') : null,
    note(`제외: 거래량·가격 자료 부족 ${p.missing}건, 수익률 기간 겹침 ${p.overlap}건, 구간 끝에서 5봉 미경과 ${p.immature}건.`)];
  }
  return [h('p', null, '20일 고가를 종가로 돌파한 날 중 거래량이 직전 20봉 평균의 2배 이상이었던 날과 그 미만이었던 날을 비교합니다.'), h('h4', null, '최근 30% · 검증 구간'), body(recent),
    h('details', null, h('summary', null, '앞선 70% 결과와 비교'), body(early)), note('기간은 일봉 수로 나눕니다. 거래량 평균에는 돌파 당일을 넣지 않습니다. 같은 5봉을 공유하는 신호는 먼저 나온 것만 세고, 두 구간을 가로지르는 수익률은 뺐습니다. 하위 10% 경계는 수익률이 낮은 쪽 10%에 해당하는 값으로, 10건 미만이면 표시하지 않습니다.'), note('수익률은 돌파일 종가에서 5봉 뒤 종가까지의 변화입니다. 주문 비용을 뺀 매매 수익이나 거래량의 인과 효과를 뜻하지 않습니다.')];
}
