// 알려 주는 방법 두 가지. 전략 모의 운용과 조건 알림이 같이 쓴다.
//  - 화면 안: 닫을 때까지 남는 알림 글 하나(종류마다)와 '아직 보지 않은 수'(아래 inbox).
//  - 브라우저 알림: 이 탭을 보고 있지 않을 때 알려 주는 것.
// 사용자가 단추를 눌러 켰을 때만 브라우저에 허락을 묻는다. 대시보드 탭이 열려 있는 동안에만 온다(탭을 닫으면 확인도 멈춘다).
import { store, toast, isNum } from '../ui/dom.js';

const KEY = 'notify';
export const NOTIFY_STORE_KEY = `sd:${KEY}`;
export const notifySupported = () => typeof Notification !== 'undefined';
export const notifyOn = () => !!store.get(KEY, false) && notifySupported() && Notification.permission === 'granted';

// 돌려주는 값: 'on' | 'off' | 'denied' | 'unsupported'
export async function setNotify(on) {
  if (!on) { store.set(KEY, false); return 'off'; }
  if (!notifySupported()) return 'unsupported';
  let p = Notification.permission;
  if (p === 'default') { try { p = await Notification.requestPermission(); } catch (e) { p = 'denied'; } }
  if (p !== 'granted') { store.set(KEY, false); return 'denied'; }
  return store.set(KEY, true) ? 'on' : 'unsaved';
}

// 이 창을 보면서 쓰고 있는가. 탭이 보이더라도 다른 앱을 쓰는 중이면 화면 안 알림 글은 눈에 띄지 않는다
const watching = () => document.visibilityState === 'visible' && (typeof document.hasFocus !== 'function' || document.hasFocus());
// 화면을 보고 있지 않을 때만 띄운다(보고 있으면 화면 안 알림 글로 충분하다). 누르면 이 탭으로 와서 onClick 을 부른다. 띄웠으면 true.
export function pushNote(title, body, tagId, onClick = null) {
  if (!notifyOn() || watching()) return false;
  try {
    const n = new Notification(title, { body, tag: tagId });
    n.onclick = () => { window.focus(); n.close(); if (onClick) onClick(); };
    return true;
  } catch (e) { return false; }   // 못 띄워도 기록은 남는다
}

// 새로 적힌 일을 놓치지 않게 하는 것. 종류(조건 알림, 모의 운용)마다 하나씩 만든다.
//  - 알림 글은 종류마다 하나만 두고, 새 일이 생기면 그 글을 바꿔 쓴다(밤새 수십 건이 쌓여도 화면을 덮지 않게). 닫거나 '보기'를 눌러야 사라진다.
//  - 어디까지 보았는지를 'sd:<이름>Seen' 에 적는다. 값은 마지막으로 본 기록의 적은 때(초). 그보다 뒤에 적힌 것이 '아직 보지 않은 것'이다.
//  key 저장 이름, view 그 칸이 있는 보기, noun 셀 때의 이름, title 브라우저 알림의 제목, times() 적어 둔 일마다의 적은 때, changed() 수가 달라지면 부른다
export function inbox({ key, view, noun, title, times, changed }) {
  const KEY = `${key}Seen`, latest = () => times().reduce((m, t) => Math.max(m, t), 0);
  let seen = store.get(KEY, null), shut = null, want = false;
  // 이 기능이 생기기 전에 적힌 것은 이미 본 것으로 친다
  if (!isNum(seen)) { seen = latest(); store.set(KEY, seen); }
  let since = seen;
  const unread = () => times().reduce((n, t) => n + (t > seen ? 1 : 0), 0);
  const here = () => location.hash.split('/')[1] === view;
  const drop = () => { if (shut) shut(); shut = null; };
  const open = () => { drop(); want = true; if (here()) changed(); else location.hash = `#/${view}/${location.hash.split('/')[2] || ''}`; };
  const show = (text) => { drop(); shut = toast(text, { sticky: true, action: { label: '보기', onClick: open } }); };
  return {
    unread, drop,
    // 본 것으로 친다. 알림 글은 그대로 둔다(칸이 열려 있어도 자리를 비웠을 수 있다)
    markRead() { if (!unread()) return; since = seen; seen = latest(); store.set(KEY, seen); changed(); },
    // 칸을 새로 열 때 부른다. 지난번에 이미 본 것에서는 '새로' 표시를 뗀다
    visit() { since = seen; },
    // 마지막으로 열어 보기 전에는 없던 것인가(목록에 '새로' 표시)
    isNew: (t) => t > since,
    // news: [{ text, tag }] 제때 또는 시세가 늦어 이제 알게 된 일. away: 닫아 두었거나 잠든 동안 지나간 일의 수. push: 브라우저 알림도 띄울지(다른 탭이 이미 띄운 일이면 끈다)
    tell(news, away = 0, push = true) {
      if (!news.length && !away) return;
      const left = unread() - away - (news.length ? 1 : 0), awayText = away ? `확인하지 못한 사이에(대시보드를 닫아 두었거나 컴퓨터가 잠든 동안) ${noun} ${away}건이 있었습니다.` : '';
      show([news.length ? news[news.length - 1].text : '', awayText, left > 0 ? `그 밖에 아직 보지 않은 것이 ${left}건 있습니다.` : ''].filter(Boolean).join(' '));
      if (!push) return;
      if (news.length <= 3) for (const x of news) pushNote(title, x.text, x.tag, open); else pushNote(title, `${noun} ${news.length}건이 새로 있습니다.`, `sd-${key}-many`, open);
      if (away) pushNote(title, awayText, `sd-${key}-away`, open);
    },
    // 대시보드를 다시 열었을 때: 지난번에 보지 않고 닫은 것이 있으면 알려 준다. 그 보기를 열어 둔 채여도 칸이 화면 밖일 수 있어 똑같이 알린다
    hello() { const n = unread(); if (n) show(`아직 보지 않은 ${noun} ${n}건이 있습니다.`); },
    // 칸이 그려질 때 한 번 묻는다: '보기'를 눌러서 온 것인가(그러면 그 칸까지 화면을 옮긴다)
    takeWant() { const w = want; want = false; return w; },
    // 다른 탭에서 보았으면 이 탭의 글도 거둔다
    onStorage(e) {
      if (e.key !== `sd:${KEY}`) return;
      const v = store.get(KEY, null); if (!isNum(v)) return;
      since = seen; seen = v; if (!unread()) drop(); changed();
    },
  };
}

export const NOTIFY_RESULT_TEXT = {
  on: '브라우저 알림을 켰습니다. 다른 탭이나 다른 앱을 쓰는 동안 알릴 일이 생기면 알려 줍니다.', off: '브라우저 알림을 껐습니다.',
  unsaved: '이 설정을 저장하지 못해 켜지 못했습니다(브라우저의 저장 공간이 가득 찼거나 막혀 있음).',
  unsupported: '이 브라우저는 알림을 지원하지 않습니다.', denied: '브라우저가 알림을 허락하지 않았습니다. 주소창의 사이트 설정에서 알림을 허용으로 바꾼 뒤 다시 눌러 주세요.',
};
