// Her yerden iki kısayol: biri seçili yazıyı, öteki ekranın seçilen yerini alıp küçük pencereyi açar. Windows'ta kısayolu ikon süreci dinler (tray-windows.js),
// GNOME'da masaüstünün kendi kısayol ayarına bir satır eklenir. Kullanıcı açmadan hiçbir tuş alınmaz.
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileAsync, findBin, openAppWindow } from './platform.js';
import { captureArea } from './shot.js';
import { IS_PACKAGED, ROOT_DIR, loadConfig, saveConfig } from './store.js';

/** mods: Windows'un Alt=1, Ctrl=2, Shift=4 toplamı; vk: Windows tuş kodu */
export const QUICK_KEYS = {
  'ctrl+shift+space': { label: 'Ctrl+Shift+Boşluk', mods: 6, vk: 0x20, gnome: '<Control><Shift>space' },
  'ctrl+alt+v': { label: 'Ctrl+Alt+V', mods: 3, vk: 0x56, gnome: '<Control><Alt>v' },
  'alt+shift+v': { label: 'Alt+Shift+V', mods: 5, vk: 0x56, gnome: '<Alt><Shift>v' }
};
export const SHOT_KEYS = {
  'ctrl+alt+s': { label: 'Ctrl+Alt+S', mods: 3, vk: 0x53, gnome: '<Control><Alt>s' },
  'alt+shift+s': { label: 'Alt+Shift+S', mods: 5, vk: 0x53, gnome: '<Alt><Shift>s' },
  'ctrl+shift+f9': { label: 'Ctrl+Shift+F9', mods: 6, vk: 0x78, gnome: '<Control><Shift>F9' }
};
/** Ayardaki adı, çalıştıracağı seçenek ve GNOME'daki yeri. */
const KINDS = {
  quick: { field: 'quickKey', keys: QUICK_KEYS, flag: '--quick', slot: 'vesper', title: 'Vesper' },
  shot: { field: 'shotKey', keys: SHOT_KEYS, flag: '--shot', slot: 'vesper-ekran', title: 'Vesper ekrandan sor' }
};

const KEEP_MS = 10 * 60_000;
const offers = new Map(); // id → { text, image, at }

function offer({ text = '', image = '' }) {
  for (const [id, t] of offers) if (Date.now() - t.at > KEEP_MS) offers.delete(id);
  const id = crypto.randomUUID();
  offers.set(id, { text: String(text).slice(0, 20_000), image: /^data:image\/png;base64,/.test(image) ? image : '', at: Date.now() });
  return id;
}

const openWindow = (base, id) => openAppWindow(`${base}/?hizli=${id}`, { width: 480, height: 620 });
/** Sunucunun kendisinden açmak için (Windows ikonu). */
export const openQuick = (base, what) => openWindow(base, offer(what));

/** Fareyle seçili yazı. Yalnızca Linux: kısayol orada bu programı `--quick` ile ayrıca çalıştırır. */
async function selectedText() {
  const python = process.platform === 'linux' && findBin('python3');
  if (!python) return '';
  const code = "import gi,sys\ngi.require_version('Gtk','3.0')\nfrom gi.repository import Gtk,Gdk\nsys.stdout.write(Gtk.Clipboard.get(Gdk.SELECTION_PRIMARY).wait_for_text() or '')";
  return execFileAsync(python, ['-c', code], { timeout: 3000, maxBuffer: 5e6 }).then((r) => r.stdout, () => '');
}

/** Çalışan Vesper'a seçili yazıyı ya da ekran görüntüsünü bırakıp küçük pencereyi açar. */
export async function askRunning(base, shot) {
  const what = shot ? { image: await captureArea() } : { text: await selectedText() };
  if (shot && !what.image) return; // seçimden vazgeçti
  const res = await fetch(`${base}/api/quick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what), signal: AbortSignal.timeout(15_000) });
  openWindow(base, (await res.json()).id);
}

const SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys';
const slotOf = (kind) => `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/${KINDS[kind].slot}/`;
const gsettings = (...args) => execFileAsync('gsettings', args, { timeout: 4000 }).then((r) => r.stdout.trim());

/** Kısayolun çalıştıracağı komut; GNOME dışında kullanıcı bunu kendi masaüstü ayarına ekleyebilir. */
const command = (kind) => [process.execPath, ...(IS_PACKAGED ? [] : [path.join(ROOT_DIR, 'server', 'index.js')]), KINDS[kind].flag].map((s) => (/[^\w/.:=-]/.test(s) ? `'${s.replace(/'/g, `'\\''`)}'` : s)).join(' ');

async function hasGnomeKeys() {
  if (process.platform !== 'linux') return false;
  let desktop = process.env.XDG_CURRENT_DESKTOP || '';
  // Servis olarak çalışırken masaüstünün adı yalnızca oturumun ortamında yazar
  if (!desktop) desktop = await execFileAsync('systemctl', ['--user', 'show-environment'], { timeout: 3000 }).then((r) => /^XDG_CURRENT_DESKTOP=(.*)$/m.exec(r.stdout)?.[1] || '', () => '');
  return /gnome|unity/i.test(desktop) && gsettings('get', SCHEMA, 'custom-keybindings').then(() => true, () => false);
}

async function setGnomeKey(kind, key) {
  const slot = slotOf(kind);
  const list = [...(await gsettings('get', SCHEMA, 'custom-keybindings')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const others = list.filter((p) => p !== slot);
  if (key) {
    // Kullanıcının başka bir kısayolu aynı tuştaysa üstüne yazma
    for (const p of others) {
      const taken = await gsettings('get', `${SCHEMA}.custom-keybinding:${p}`, 'binding').catch(() => '');
      if (taken.replace(/'/g, '').toLowerCase() === key.gnome.toLowerCase()) throw new Error('Bu kısayolu başka bir program kullanıyor; başka birini seç.');
    }
    const quote = (s) => `'${s.replace(/[\\']/g, '\\$&')}'`;
    for (const [name, value] of [['name', KINDS[kind].title], ['command', command(kind)], ['binding', key.gnome]]) await gsettings('set', `${SCHEMA}.custom-keybinding:${slot}`, name, quote(value));
  }
  await gsettings('set', SCHEMA, 'custom-keybindings', `[${[...others, ...(key ? [slot] : [])].map((p) => `'${p}'`).join(', ')}]`);
  if (!key) await gsettings('reset-recursively', `${SCHEMA}.custom-keybinding:${slot}`);
}

let listener = null; // Windows'ta ikon süreci: tuşu değiştirir, alınamazsa hata verir
export function setKeyListener(fn) {
  listener = fn;
  if (fn) restoreQuickKey();
}

async function applyKey(kind, name) {
  const key = KINDS[kind].keys[name];
  if (process.platform === 'win32') {
    if (listener) await listener(kind, key);
    else if (key) throw new Error('Saat yanındaki ikon açılamadığı için kısayol kullanılamıyor.');
  } else if (await hasGnomeKeys()) await setGnomeKey(kind, key);
}

/** Kayıtlı kısayolları açılışta geri kurar; paketin yeri değiştiyse komutu da düzelir. */
export async function restoreQuickKey() {
  const cfg = loadConfig();
  // Sırayla: ikisi de aynı GNOME listesini değiştirir
  for (const kind of Object.keys(KINDS)) if (cfg[KINDS[kind].field]) await applyKey(kind, cfg[KINDS[kind].field]).catch((err) => console.warn(`Kısayol: ${err.message}`));
}

export function registerQuick(app) {
  const status = async () => {
    const cfg = loadConfig();
    const kind = (k) => ({ key: cfg[KINDS[k].field], keys: Object.entries(KINDS[k].keys).map(([id, v]) => ({ id, label: v.label })), command: process.platform === 'linux' ? command(k) : '' });
    return { quick: kind('quick'), shot: kind('shot'), supported: process.platform === 'win32' ? Boolean(listener) : await hasGnomeKeys() };
  };
  const reply = (res, work) => work().then((r) => res.json(r)).catch((err) => res.status(500).json({ error: err.message }));

  app.get('/api/quick', (_req, res) => reply(res, status));
  app.put('/api/quick', (req, res) =>
    reply(res, async () => {
      const kind = req.body?.kind === 'shot' ? 'shot' : 'quick';
      const key = Object.hasOwn(KINDS[kind].keys, req.body?.key) ? req.body.key : '';
      await applyKey(kind, key);
      saveConfig({ ...loadConfig(), [KINDS[kind].field]: key });
      return status();
    })
  );
  app.post('/api/quick', (req, res) => res.json({ id: offer(req.body || {}) }));
  app.get('/api/quick/:id', (req, res) => {
    const { text = '', image = '' } = offers.get(req.params.id) || {};
    res.json({ text, image });
  });
}
