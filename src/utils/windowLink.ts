import { fetchStartup } from '../api';

// "Pencere kapanınca tamamen kapan" açıkken sunucu, pencerenin durduğunu bu bağlantıdan anlar.
let link: EventSource | null = null;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('vesper-window') : null;

function apply(on: boolean) {
  if (on) link ||= new EventSource('/api/window');
  else {
    link?.close();
    link = null;
  }
}

/** Ayar değişince açık olan bütün Vesper pencereleri uyar. */
export function setWindowLink(on: boolean) {
  apply(on);
  channel?.postMessage(on);
}

export function startWindowLink() {
  if (channel) channel.onmessage = (e) => apply(Boolean(e.data));
  fetchStartup().then((s) => apply(s.quitWithWindow), () => {});
}
