// 저장해 둔 테마와 오르내림 색을 화면을 그리기 전에 적용한다
(function () {
  try {
    var t = JSON.parse(localStorage.getItem('sd:theme') || 'null'), u = JSON.parse(localStorage.getItem('sd:updown') || 'null');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    if (u === 'us' || u === 'kr') document.documentElement.dataset.updown = u;
  } catch (e) { /* 저장값을 못 읽으면 기본값 그대로 */ }
})();
