// 거래량을 보는 식(volume, mfi, obv, vwap)을 분봉에 쓸 때 알려 줄 것: 시세 제공처가 거래량을 채우지 않는 봉이 있다.
// 백테스트의 결과와 조건 알림의 목록이 함께 쓴다.
import { isIntraday, cryptoVolumeNote, openVolumeNote } from '../data/api.js';
import { usesVolume } from './strategies.js';

// b: 받은 봉, src: 식. 돌려주는 값: 화면에 그대로 적을 문장들(없으면 빈 목록)
export function volumeNotes(b, src) {
  if (!b || !isIntraday(b.interval) || !usesVolume(src)) return [];
  return [b.krTail && b.krTail.closeOnly ? '종가만 붙인 날의 15:30 봉은 거래량을 알 수 없어 0으로 셉니다. 그 봉에서는 거래량이 늘었을 때를 찾는 조건이 참이 되지 않습니다.' : null, openVolumeNote(b), cryptoVolumeNote(b)].filter(Boolean);
}
