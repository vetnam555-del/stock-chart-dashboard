import { stockIntent, localStockHref } from './lib/stockentry.js';
const showRequest = () => {
  const { term, view } = stockIntent(location.hash), box = document.querySelector('#request'); box.hidden = !term; if (!term) return;
  const a = document.querySelector('#requested-link'), href = localStockHref(term, view), label = { chart: '차트', overview: '한눈에', backtest: '백테스트' }[view];
  document.querySelector('#requested-text').textContent = `찾던 종목: ${term}`;
  a.textContent = href.includes('//find/') ? `설치판에서 ${term} 검색 후 ${label} 열기` : `설치판에서 ${term} ${label} 열기`; a.href = href;
};
showRequest(); window.addEventListener('hashchange', showRequest);
