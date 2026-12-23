// Vesper ne zaman açılır ve kapanır: oturum açılınca başlama, son pencere kapanınca tamamen kapanma.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileAsync } from './platform.js';
import { IS_PACKAGED, ROOT_DIR, loadConfig, saveConfig } from './store.js';
import { quitVesper } from './tray.js';

const CLOSE_GRACE_MS = 8000; // sayfa yenilenince de bağlantı bir an kopar
const CONFIG_HOME = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const DESKTOP_FILE = path.join(CONFIG_HOME, 'autostart', 'vesper.desktop');
const SCRIPT = path.join(ROOT_DIR, 'server', 'index.js');

/** Vesper'ı çalıştıran, kullanıcının kurduğu systemd servisi (varsa). */
function userUnit() {
  if (IS_PACKAGED) return null;
  const dir = path.join(CONFIG_HOME, 'systemd', 'user');
  try {
    return fs.readdirSync(dir).find((f) => f.endsWith('.service') && fs.readFileSync(path.join(dir, f), 'utf8').includes(SCRIPT)) || null;
  } catch {
    return null;
  }
}

/** true / false; bu sistemde ayarlanamıyorsa null. */
async function startsAtLogin() {
  if (process.platform !== 'linux') return null;
  if (fs.existsSync(DESKTOP_FILE)) return true;
  const unit = userUnit();
  if (!unit) return false;
  // Kapalı servis için komut hata koduyla döner ama yanıtı yine yazar
  const out = await execFileAsync('systemctl', ['--user', 'is-enabled', unit], { timeout: 4000 }).catch((err) => err);
  return String(out.stdout || '').trim() === 'enabled';
}

async function setStartAtLogin(on) {
  if (process.platform !== 'linux') throw new Error('Bu ayar şimdilik yalnızca Linux’ta var.');
  const unit = userUnit();
  if (unit) await execFileAsync('systemctl', ['--user', on ? 'enable' : 'disable', unit], { timeout: 8000 });
  if (unit || !on) return fs.rmSync(DESKTOP_FILE, { force: true });
  const quote = (s) => `"${s.replace(/(["`$\\])/g, '\\$1').replace(/%/g, '%%')}"`;
  const exec = [process.execPath, ...(IS_PACKAGED ? [] : [SCRIPT])].map(quote).join(' ');
  fs.mkdirSync(path.dirname(DESKTOP_FILE), { recursive: true });
  fs.writeFileSync(DESKTOP_FILE, `[Desktop Entry]\nType=Application\nName=Vesper\nExec=${exec} --no-open\nTerminal=false\n`);
}

const windows = new Set();
let closeTimer;

export function registerStartup(app) {
  const status = async () => ({ login: await startsAtLogin(), quitWithWindow: loadConfig().quitWithWindow });
  const reply = (res, work) => work().then((r) => res.json(r)).catch((err) => res.status(500).json({ error: err.message }));

  app.get('/api/startup', (_req, res) => reply(res, status));
  app.put('/api/startup', (req, res) =>
    reply(res, async () => {
      const { login, quitWithWindow } = req.body || {};
      if (typeof login === 'boolean') await setStartAtLogin(login);
      if (typeof quitWithWindow === 'boolean') saveConfig({ ...loadConfig(), quitWithWindow });
      return status();
    })
  );

  // Açık her pencere bu bağlantıyı tutar; sonuncusu kopup geri gelmezse pencere kapanmıştır.
  app.get('/api/window', (_req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }).write(': açık\n\n');
    clearTimeout(closeTimer);
    windows.add(res);
    res.on('close', () => {
      windows.delete(res);
      if (windows.size) return;
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => !windows.size && loadConfig().quitWithWindow && quitVesper(), CLOSE_GRACE_MS);
    });
  });
}
