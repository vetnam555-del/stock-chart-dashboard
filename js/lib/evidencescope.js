// 웹 체험판의 입력 자료를 이름이 아니라 자료 제공 경로가 붙인 종류로 구분한다.
// 같은 거시 관점 안에 거래소·공식 통계와 예시가 섞일 수 있으므로 각 근거를 나눈 뒤 점수를 계산한다.
import { debate, lensScore } from './analysis.js';

export function scopeEvidence(lenses, subject, stale = false) {
  const options = { stale };
  if (!subject) return { lenses, debate: debate(lenses, options), scope: null }; // 설치판은 원래 자료와 규칙을 그대로 쓴다.
  if (subject === 'example') return { lenses, debate: debate(lenses, options), scope: { mode: 'example' } };
  if (subject !== 'observed') return { lenses: [], debate: debate([], options), scope: { mode: 'unknown' } };
  const examples = [], unknown = [], observed = [], exercise = [];
  for (const L of lenses) {
    const real = [], both = [];
    for (const it of L.items) {
      const kind = it.evidenceKind || L.evidenceKind;
      if (kind === 'example') { examples.push({ ...it, lens: L.name }); both.push(it); }
      else if (kind === 'observed' || (it.dir === null && it.why === 'fail')) { real.push(it); both.push(it); }
      else unknown.push(it); // 출처 종류를 확인할 수 없는 숫자는 체험용 비교에도 포함하지 않는다.
    }
    const withItems = (items) => {
      if (items.length === L.items.length) return L;
      const dates = items.flatMap(x => String(x.asOf || '').match(/\d{4}-\d{2}-\d{2}/g) || []).sort(), span = !dates.length ? '' : dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]}~${dates[dates.length - 1]}`;
      return { ...L, items, score: lensScore(items), source: [...new Set(items.map(x => x.src).filter(Boolean))].join(', '), asOf: span ? `${span} 종가까지` : '' };
    };
    if (real.length) observed.push(withItems(real));
    if (both.length) exercise.push(withItems(both));
  }
  // 종목 자신의 기술·재무 근거가 전부 빠졌다면 거시 근거만으로 등락 방향을 만들지 않는다.
  const own = observed.some(L => ['기술 지표', '재무'].includes(L.name) && L.items.some(i => i.dir !== null));
  const d = debate(observed, options);
  if (!own && !stale) Object.assign(d, { thin: true, bullShare: NaN, agreement: NaN, verdict: '근거 부족' });
  return { lenses: observed, debate: d, scope: { mode: 'observed', examples, unknown: unknown.length, combined: examples.length ? debate(exercise, options) : null } };
}
