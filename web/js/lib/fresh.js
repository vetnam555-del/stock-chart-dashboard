// 보기를 열어 둔 동안 본문의 값이 묵었는지 가린다. 위쪽 시세 줄은 1분마다 바뀌지만 본문은 열 때 받은 값 그대로라서,
// 언제 받은 값인지 적고, 오래됐거나 그사이 장이 열리고 닫혔으면 다시 계산할 단추를 내놓는 데 쓴다.
export const OLD_MS = 10 * 60000;

// at: 값을 받은 때(밀리초), bars: 그때 받은 시세들(장이 열리고 닫히는 시각을 여기서 읽는다)
// { old, why }. 고른 종목의 체결 시각이 바뀌었는지는 보지 않는다: 여러 시장을 함께 보여 주는 보기에서는 한 시장이 쉬어도 다른 시장의 값이 묵는다.
export function viewAge(at, now, bars = []) {
  const since = (sec) => at < sec * 1000 && now >= sec * 1000; let why = '';
  for (const b of bars) {
    const r = b && b.meta && b.meta.currentTradingPeriod && b.meta.currentTradingPeriod.regular; if (!r || !(r.end > r.start)) continue;
    const allDay = r.end - r.start >= 20 * 3600;   // 가상자산·환율: 하루가 끝나면 새 일봉이 생긴다
    if (since(r.end)) why = allDay ? '그 뒤로 날짜가 바뀌어 새 봉이 생겼습니다' : '그 뒤로 장이 끝났습니다'; else if (since(r.start) && !allDay && !why) why = '그 뒤로 장이 열렸습니다';
  }
  return { old: !!why || now - at >= OLD_MS, why: why || (now - at >= OLD_MS ? '10분 넘게 지났습니다' : '') };
}
