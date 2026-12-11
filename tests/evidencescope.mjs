// 출처 분류, 실제 점수의 분모와 가중치, 별도 체험 결과 및 설치판 호환.
import { debate, lensScore, macroLens } from '../web/js/lib/analysis.js';
import { scopeEvidence } from '../web/js/lib/evidencescope.js';
import { scoreScopeText } from '../web/js/views/evidence.js';
import { exampleChart, fundamentals } from '../demo/server.js';
const out = typeof print === 'function' ? print : console.log; let pass = 0, fail = 0;
function eq(name, actual, expected) { if (JSON.stringify(actual) === JSON.stringify(expected)) pass++; else { fail++; out(`실패: ${name}: ${JSON.stringify(actual)} / ${JSON.stringify(expected)}`); } }
const item = (label, dir, weight, evidenceKind) => ({ label, dir, weight, evidenceKind, src: evidenceKind, asOf: '2026-12-09' });
const lens = (name, items, evidenceKind) => ({ name, items, evidenceKind, score: lensScore(items), source: name });
const tech = lens('기술 지표', [item('실제 약세', -1, 2), item('실제 중립', 0, 1)], 'observed');
const real = item('거시 강세', 1, 1, 'observed');
const mixed = (dir, weight) => [tech, lens('거시·심리', [real, item('체험 지수', dir, weight, 'example'), item('출처 미확인', 1, 50)])];
const p = scopeEvidence(mixed(1, 9), 'observed'), flipped = scopeEvidence(mixed(-1, 100), 'observed');
eq('예시 부호와 가중치를 바꿔도 실제 점수가 불변', [p.debate.bullShare, flipped.debate.bullShare], [1 / 3, 1 / 3]);
eq('실제 근거·분모·관점 점수에서 미확인과 예시 배제', [p.debate.known, p.debate.total, p.lenses[1].score, p.lenses[1].source], [3, 3, 1, 'observed']);
eq('연습용 비교에만 예시 포함', [p.scope.combined.bullWeight, p.scope.combined.bearWeight, flipped.scope.combined.bearWeight], [10, 2, 102]);
eq('표시 개수는 중립을 포함하고 분리된 두 종류를 알림', [p.scope.examples.map(e => e.label), p.scope.unknown, scoreScopeText(p)], [['체험 지수'], 1, '실제 자료로 확인한 근거 3개 · 예시 1개 제외 · 출처 미확인 1개 제외']);
eq('기술·재무까지 전부 빠지면 거시만으로 방향을 만들지 않음', scopeEvidence([mixed(1, 9)[1]], 'observed').debate.verdict, '근거 부족');
eq('오래된 자료는 별도 비교에도 방향을 표시하지 않음', scopeEvidence(mixed(1, 9), 'observed', true).scope.combined.verdict, '자료가 오래됨');
eq('예시 종목의 원자료와 재무제표 식별', [exampleChart('EXCHIP', '1d', '1y').evidenceKind, fundamentals('EXCHIP').evidenceKind], ['example', 'example']);
eq('예시 종목은 실제 점수라고 부르지 않음', scoreScopeText(scopeEvidence(mixed(1, 9), 'example')).includes('실제 시장을 판단하는 점수가 아닙니다'), true);
eq('가려낼 수 없는 종목은 실제 점수를 붙이지 않음', scopeEvidence(mixed(1, 9), 'unknown').debate.known, 0);
eq('설치판에는 필터를 적용하지 않음', scopeEvidence(mixed(1, 9)).debate, debate(mixed(1, 9)));
const array = Array.from({length:220},(_,i)=>12+i/100), M = macroLens({vix:array, spx:array, tnx:array, at:{}, failed:[], sources:{vix:{src:'체험',evidenceKind:'example'},spx:{src:'체험',evidenceKind:'example'},tnx:{src:'미국 재무부',evidenceKind:'observed'}}});
eq('같은 거시 관점에서도 VIX·S&P와 공식 금리를 행별로 식별', [M.items.filter(i=>i.evidenceKind==='example').length, M.items.some(i=>i.evidenceKind==='observed'&&i.src==='미국 재무부')], [3,true]);
out(`통과 ${pass}건, 실패 ${fail}건`); if(fail) throw Error('근거 범위 검사 실패');
