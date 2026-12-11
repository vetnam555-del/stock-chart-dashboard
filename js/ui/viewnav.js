// 같은 링크를 PC와 모바일에서 함께 쓴다. 모바일은 첫 세 보기 옆에서 나머지 보기를 펼친다.
import { h, mount } from './dom.js';

const QUICK = new Set(['overview', 'chart', 'verdict']);
export function buildViewNav(nav, views, links) {
  const extra = h('div', { id: 'other-views', class: 'nav-extra' });
  const toggle = h('button', { type: 'button', class: 'nav-more', 'aria-controls': 'other-views', 'aria-expanded': 'false' }, '전체 보기');
  let opened = false, current = null;
  function expand(value) {
    opened = value; toggle.setAttribute('aria-expanded', String(value)); nav.dataset.expanded = String(value);
  }
  toggle.addEventListener('click', () => expand(!opened));
  nav.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && opened) { e.preventDefault(); expand(false); toggle.focus(); }
  });
  document.addEventListener('pointerdown', (e) => { if (opened && !nav.contains(e.target)) expand(false); });
  nav.addEventListener('focusout', (e) => { if (opened && e.relatedTarget && !nav.contains(e.relatedTarget)) expand(false); });
  const direct = [];
  for (const v of views) {
    if (!v) { extra.append(h('span', { class: 'nav-sep', 'aria-hidden': 'true' })); continue; }
    const [id, label] = v, b = h('span'), a = h('a', null, label, b);
    a.addEventListener('click', (e) => {
      if (!opened || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      expand(false); if (id === current && !QUICK.has(id)) toggle.focus();
    });
    links.set(id, { a, b }); if (QUICK.has(id)) direct.push(a); else extra.append(a);
  }
  mount(nav, direct, toggle, extra); expand(false);
  return { select(id, label) {
    if (current !== id && opened) expand(false);
    current = id; const nested = !QUICK.has(id);
    toggle.dataset.current = String(nested); toggle.setAttribute('aria-label', nested ? `전체 보기, 현재 ${label}` : '전체 보기');
    toggle.setAttribute('title', nested ? `현재 보기: ${label}` : '다른 보기 고르기');
  } };
}
