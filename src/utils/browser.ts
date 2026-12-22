/** Telefon gibi güvenli olmayan (http) bağlantılarda clipboard API'si yoktur; eski yönteme düşer. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

const NOTIFY_KEY = 'vesper-notify';

export const canNotify = () => 'Notification' in window && window.isSecureContext;
export const notifyEnabled = () => canNotify() && Notification.permission === 'granted' && localStorage.getItem(NOTIFY_KEY) !== 'off';
export const notifyAsked = () => !canNotify() || Notification.permission !== 'default' || localStorage.getItem(NOTIFY_KEY) !== null;

export async function setNotify(on: boolean): Promise<boolean> {
  localStorage.setItem(NOTIFY_KEY, on ? 'on' : 'off');
  if (on && canNotify() && Notification.permission === 'default') await Notification.requestPermission();
  return notifyEnabled();
}

const TITLE = document.title;
window.addEventListener('focus', () => (document.title = TITLE));

/** Pencere önde değilse haber verir: sekme başlığı her zaman, masaüstü bildirimi izin varsa. */
export function notifyDone(title: string, body: string) {
  if (document.hasFocus() && !document.hidden) return;
  document.title = `● ${title}`;
  if (!notifyEnabled()) return;
  const n = new Notification(title, { body: body.slice(0, 160), tag: 'vesper-done' });
  n.onclick = () => {
    window.focus();
    n.close();
  };
}
