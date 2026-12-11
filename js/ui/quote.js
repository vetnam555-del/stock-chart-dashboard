// 표시용 시각과 거래 가격은 구분한다. 캔들 수신 때, 거래소가 준 체결 때, 공식 기준일은 서로 다르다.
import { fmt } from './dom.js';
import { liveNote } from '../data/api.js';

const OLD = 180 * 86400, KST = 9 * 3600;
const valid = (t) => Number.isFinite(t) && t > 0;
const when = (t, offset) => Date.now() / 1000 - t > OLD ? fmt.date(t, offset) : fmt.dt(t, offset);
export function quoteStamp(b) {
  const m = b.meta || {}, off = b.gmtoffset || 0, t = b.lastTime;
  if (m.quoteTimeKind === 'reference') return { text: `자료 기준일 ${fmt.date(t, off)}`, title: '공식 자료의 기준일입니다. 체결 시각이 아닙니다.' };
  if (m.quoteTimeKind === 'example') return { text: `예시 기준 ${when(t, off)}`, title: '지어낸 시세의 기준 시각입니다. 실제 체결이 아닙니다.' };
  if (b.live) return { text: `시세 시각 ${when(t, off)}`, at: t, title: liveNote(b).title };
  if (valid(m.regularMarketTime)) return { text: `마지막 체결 ${when(m.regularMarketTime, off)}`, at: m.regularMarketTime, title: '시세 제공처가 알려 준 마지막 체결 시각(거래소 현지 시각)' };
  if (valid(m.quoteReceivedAt)) return { text: `최근 조회 ${when(m.quoteReceivedAt, KST)} KST`, at: m.quoteReceivedAt, title: '거래소의 캔들 응답을 받은 한국 시각입니다. 체결 시각은 제공되지 않습니다.' };
  return { text: valid(t) ? `마지막 봉 ${when(t, off)}` : '시세 시각 미제공', title: '체결 시각이 없어 마지막 봉의 기준 시각만 표시합니다.' };
}
