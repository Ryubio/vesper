// Her yerden kısayol: seçili yazıyı alıp küçük pencereyi açar. Windows'ta kısayolu ikon süreci dinler (tray-windows.js),
// GNOME'da masaüstünün kendi kısayol ayarına bir satır eklenir. Kullanıcı açmadan hiçbir tuş alınmaz.
import crypto from 'node:crypto';
import path from 'node:path';
import { execFileAsync, findBin, openAppWindow } from './platform.js';
import { IS_PACKAGED, ROOT_DIR, loadConfig, saveConfig } from './store.js';

/** mods: Windows'un Alt=1, Ctrl=2, Shift=4 toplamı; vk: Windows tuş kodu */
export const QUICK_KEYS = {
  'ctrl+shift+space': { label: 'Ctrl+Shift+Boşluk', mods: 6, vk: 0x20, gnome: '<Control><Shift>space' },
  'ctrl+alt+v': { label: 'Ctrl+Alt+V', mods: 3, vk: 0x56, gnome: '<Control><Alt>v' },
  'alt+shift+v': { label: 'Alt+Shift+V', mods: 5, vk: 0x56, gnome: '<Alt><Shift>v' }
};

const KEEP_MS = 10 * 60_000;
const texts = new Map(); // id → { text, at }

function offerText(text) {
  for (const [id, t] of texts) if (Date.now() - t.at > KEEP_MS) texts.delete(id);
  const id = crypto.randomUUID();
  texts.set(id, { text: String(text || '').slice(0, 20_000), at: Date.now() });
  return id;
}

const openWindow = (base, id) => openAppWindow(`${base}/?hizli=${id}`, { width: 480, height: 620 });
/** Sunucunun kendisinden açmak için (Windows ikonu). */
export const openQuick = (base, text) => openWindow(base, offerText(text));

/** Fareyle seçili yazı. Yalnızca Linux: kısayol orada bu programı `--quick` ile ayrıca çalıştırır. */
async function selectedText() {
  const python = process.platform === 'linux' && findBin('python3');
  if (!python) return '';
  const code = "import gi,sys\ngi.require_version('Gtk','3.0')\nfrom gi.repository import Gtk,Gdk\nsys.stdout.write(Gtk.Clipboard.get(Gdk.SELECTION_PRIMARY).wait_for_text() or '')";
  return execFileAsync(python, ['-c', code], { timeout: 3000, maxBuffer: 5e6 }).then((r) => r.stdout, () => '');
}

/** Çalışan Vesper'a seçili yazıyı bırakıp küçük pencereyi açar. */
export async function askRunning(base) {
  const text = await selectedText();
  const res = await fetch(`${base}/api/quick`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000) });
  openWindow(base, (await res.json()).id);
}

const SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys';
const SLOT = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/vesper/';
const gsettings = (...args) => execFileAsync('gsettings', args, { timeout: 4000 }).then((r) => r.stdout.trim());

/** Kısayolun çalıştıracağı komut; GNOME dışında kullanıcı bunu kendi masaüstü ayarına ekleyebilir. */
const command = () => [process.execPath, ...(IS_PACKAGED ? [] : [path.join(ROOT_DIR, 'server', 'index.js')]), '--quick'].map((s) => (/[^\w/.:=-]/.test(s) ? `'${s.replace(/'/g, `'\\''`)}'` : s)).join(' ');

async function hasGnomeKeys() {
  if (process.platform !== 'linux') return false;
  let desktop = process.env.XDG_CURRENT_DESKTOP || '';
  // Servis olarak çalışırken masaüstünün adı yalnızca oturumun ortamında yazar
  if (!desktop) desktop = await execFileAsync('systemctl', ['--user', 'show-environment'], { timeout: 3000 }).then((r) => /^XDG_CURRENT_DESKTOP=(.*)$/m.exec(r.stdout)?.[1] || '', () => '');
  return /gnome|unity/i.test(desktop) && gsettings('get', SCHEMA, 'custom-keybindings').then(() => true, () => false);
}

async function setGnomeKey(key) {
  const list = [...(await gsettings('get', SCHEMA, 'custom-keybindings')).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const others = list.filter((p) => p !== SLOT);
  if (key) {
    // Kullanıcının başka bir kısayolu aynı tuştaysa üstüne yazma
    for (const p of others) {
      const taken = await gsettings('get', `${SCHEMA}.custom-keybinding:${p}`, 'binding').catch(() => '');
      if (taken.replace(/'/g, '').toLowerCase() === key.gnome.toLowerCase()) throw new Error('Bu kısayolu başka bir program kullanıyor; başka birini seç.');
    }
    const quote = (s) => `'${s.replace(/[\\']/g, '\\$&')}'`;
    for (const [name, value] of [['name', 'Vesper'], ['command', command()], ['binding', key.gnome]]) await gsettings('set', `${SCHEMA}.custom-keybinding:${SLOT}`, name, quote(value));
  }
  await gsettings('set', SCHEMA, 'custom-keybindings', `[${[...others, ...(key ? [SLOT] : [])].map((p) => `'${p}'`).join(', ')}]`);
  if (!key) await gsettings('reset-recursively', `${SCHEMA}.custom-keybinding:${SLOT}`);
}

let listener = null; // Windows'ta ikon süreci: tuşu değiştirir, alınamazsa hata verir
export function setKeyListener(fn) {
  listener = fn;
  if (fn) restoreQuickKey();
}

export async function applyQuickKey(name) {
  const key = QUICK_KEYS[name];
  if (process.platform === 'win32') {
    if (listener) await listener(key);
    else if (key) throw new Error('Saat yanındaki ikon açılamadığı için kısayol kullanılamıyor.');
  } else if (await hasGnomeKeys()) await setGnomeKey(key);
}

/** Kayıtlı kısayolu açılışta geri kurar; paketin yeri değiştiyse komutu da düzelir. */
export function restoreQuickKey() {
  const { quickKey } = loadConfig();
  if (quickKey) applyQuickKey(quickKey).catch((err) => console.warn(`Kısayol: ${err.message}`));
}

export function registerQuick(app) {
  const status = async () => ({
    key: loadConfig().quickKey,
    keys: Object.entries(QUICK_KEYS).map(([id, k]) => ({ id, label: k.label })),
    supported: process.platform === 'win32' ? Boolean(listener) : await hasGnomeKeys(),
    command: process.platform === 'linux' ? command() : ''
  });
  const reply = (res, work) => work().then((r) => res.json(r)).catch((err) => res.status(500).json({ error: err.message }));

  app.get('/api/quick', (_req, res) => reply(res, status));
  app.put('/api/quick', (req, res) =>
    reply(res, async () => {
      const key = Object.hasOwn(QUICK_KEYS, req.body?.key) ? req.body.key : '';
      await applyQuickKey(key);
      saveConfig({ ...loadConfig(), quickKey: key });
      return status();
    })
  );
  app.post('/api/quick', (req, res) => res.json({ id: offerText(req.body?.text) }));
  app.get('/api/quick/:id', (req, res) => res.json({ text: texts.get(req.params.id)?.text || '' }));
}
