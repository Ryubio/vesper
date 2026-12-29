// Vesper ne zaman açılır ve kapanır: oturum açılınca başlama, son pencere kapanınca tamamen kapanma.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IS_MAC, IS_WIN, execFileAsync } from './platform.js';
import { IS_PACKAGED, ROOT_DIR, loadConfig, saveConfig } from './store.js';
import { quitVesper } from './tray.js';

const CLOSE_GRACE_MS = 8000; // sayfa yenilenince de bağlantı bir an kopar
const CONFIG_HOME = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
const DESKTOP_FILE = path.join(CONFIG_HOME, 'autostart', 'vesper.desktop');
const LAUNCH_AGENT = path.join(os.homedir(), 'Library', 'LaunchAgents', 'app.vesper.plist'); // Mac
const SCRIPT = path.join(ROOT_DIR, 'server', 'index.js');

/** Vesper'ı çalıştıran, kullanıcının kurduğu systemd servisi (varsa). */
export function userUnit() {
  if (IS_PACKAGED) return null;
  const dir = path.join(CONFIG_HOME, 'systemd', 'user');
  try {
    return fs.readdirSync(dir).find((f) => f.endsWith('.service') && fs.readFileSync(path.join(dir, f), 'utf8').includes(SCRIPT)) || null;
  } catch {
    return null;
  }
}

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
// Görev Yöneticisi'nin "Başlangıç" sekmesinden kapatılanlar burada durur; ilk bayt tekse kapalıdır
const APPROVED_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
const reg = (...args) => execFileAsync('reg.exe', args, { timeout: 5000 }).then((r) => r.stdout);
const winCommand = () => [process.execPath, ...(IS_PACKAGED ? [] : [SCRIPT])].map((s) => `"${s}"`).join(' ') + ' --no-open';
const runValue = () => reg('query', RUN_KEY, '/v', 'Vesper').then((out) => /REG_SZ\s+(.+?)\s*$/m.exec(out)?.[1] || '', () => '');

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const launchAgent = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>app.vesper</string>
<key>ProgramArguments</key><array>${[process.execPath, ...(IS_PACKAGED ? [] : [SCRIPT]), '--no-open'].map((s) => `<string>${xml(s)}</string>`).join('')}</array>
<key>RunAtLoad</key><true/>
</dict></plist>
`;

/** Dosya başka klasöre taşındıysa Windows'un ya da Mac'in açacağı yolu düzeltir. */
export async function refreshLoginPath() {
  if (!IS_PACKAGED) return;
  if (IS_MAC && fs.existsSync(LAUNCH_AGENT) && fs.readFileSync(LAUNCH_AGENT, 'utf8') !== launchAgent()) fs.writeFileSync(LAUNCH_AGENT, launchAgent());
  if (!IS_WIN) return;
  const now = await runValue();
  if (now && now !== winCommand()) await reg('add', RUN_KEY, '/v', 'Vesper', '/t', 'REG_SZ', '/d', winCommand(), '/f').catch(() => {});
}

/** true / false; bu sistemde ayarlanamıyorsa null. */
async function startsAtLogin() {
  if (IS_WIN) {
    if (!(await runValue())) return false;
    const approved = await reg('query', APPROVED_KEY, '/v', 'Vesper').catch(() => '');
    return !/REG_BINARY\s+[0-9A-F][13579BDF]/i.test(approved);
  }
  if (IS_MAC) return fs.existsSync(LAUNCH_AGENT);
  if (process.platform !== 'linux') return null;
  if (fs.existsSync(DESKTOP_FILE)) return true;
  const unit = userUnit();
  if (!unit) return false;
  // Kapalı servis için komut hata koduyla döner ama yanıtı yine yazar
  const out = await execFileAsync('systemctl', ['--user', 'is-enabled', unit], { timeout: 4000 }).catch((err) => err);
  return String(out.stdout || '').trim() === 'enabled';
}

async function setStartAtLogin(on) {
  if (IS_WIN) {
    await reg('delete', APPROVED_KEY, '/v', 'Vesper', '/f').catch(() => {});
    if (on) await reg('add', RUN_KEY, '/v', 'Vesper', '/t', 'REG_SZ', '/d', winCommand(), '/f');
    else if (await runValue()) await reg('delete', RUN_KEY, '/v', 'Vesper', '/f');
    return;
  }
  if (IS_MAC) {
    // Dosya bir sonraki oturumda okunur; şimdi yüklenirse ikinci bir Vesper açılırdı
    if (!on) return fs.rmSync(LAUNCH_AGENT, { force: true });
    fs.mkdirSync(path.dirname(LAUNCH_AGENT), { recursive: true });
    return fs.writeFileSync(LAUNCH_AGENT, launchAgent());
  }
  if (process.platform !== 'linux') throw new Error('Bu ayar bu sistemde yok.');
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
