// İşletim sistemi farklarını tek yerde toplar: PATH, program bulma, süreç başlatma, port dinleyicileri.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn as nodeSpawn } from 'node:child_process';
import { promisify } from 'node:util';
import { spawn as crossSpawn } from 'cross-spawn';

const execFilePromise = promisify(execFile);
/** Windows'ta her çağrı siyah bir pencere açmasın diye gizli çalışır. */
export const execFileAsync = (bin, args, opts) => execFilePromise(bin, args, { windowsHide: true, ...opts });

const HAD_SCREEN = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
/**
 * Bilgisayarla birlikte başlayan servis oturumdan önce açılır ve ekranı bilmez; pencereli uygulamalar
 * (LM Studio gibi) o ortamda çöker. Oturumun ekran bilgisini alır; yeniden oturum açılınca değişebildiği için saklanmaz.
 */
export async function joinDesktop() {
  if (process.platform !== 'linux' || HAD_SCREEN) return;
  try {
    const { stdout } = await execFileAsync('systemctl', ['--user', 'show-environment'], { timeout: 3000 });
    for (const [, k, v] of stdout.matchAll(/^(DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_CURRENT_DESKTOP|XDG_SESSION_TYPE)=(.+)$/gm)) process.env[k] = v;
  } catch {}
}
export const IS_WIN = process.platform === 'win32';
export const IS_MAC = process.platform === 'darwin';
export const HOME = os.homedir();

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** dir altındaki her klasör için `dir/<ad>/sub` döndürür (nvm, conda, Python sürümleri...). */
function childDirs(dir, sub = '') {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() || e.isSymbolicLink())
      .map((e) => path.join(dir, e.name, sub));
  } catch {
    return [];
  }
}

function knownBinDirs() {
  const h = (...p) => path.join(HOME, ...p);
  const common = [
    h('.local', 'bin'),
    h('bin'),
    h('.lmstudio', 'bin'),
    h('.cache', 'lm-studio', 'bin'),
    h('.ollama', 'bin'),
    h('.claude', 'local'),
    h('.opencode', 'bin'),
    h('.bun', 'bin'),
    h('.deno', 'bin'),
    h('.cargo', 'bin'),
    h('go', 'bin'),
    h('.volta', 'bin'),
    h('.npm-global', 'bin'),
    h('.yarn', 'bin')
  ];
  if (IS_WIN) {
    const local = process.env.LOCALAPPDATA || h('AppData', 'Local');
    const roaming = process.env.APPDATA || h('AppData', 'Roaming');
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    return [
      ...common,
      path.join(roaming, 'npm'),
      path.join(local, 'pnpm'),
      path.join(local, 'agy', 'bin'), // Antigravity'nin komut satırı aracı
      path.join(local, 'Microsoft', 'WinGet', 'Links'),
      path.join(local, 'Programs', 'Ollama'),
      path.join(pf, 'Ollama'),
      path.join(pf, 'nodejs'),
      h('scoop', 'shims'),
      'C:\\ProgramData\\chocolatey\\bin',
      ...childDirs(path.join(local, 'Programs')),
      ...childDirs(path.join(local, 'Programs', 'Python'), 'Scripts'),
      ...childDirs(path.join(roaming, 'Python'), 'Scripts')
    ];
  }
  return [
    ...common,
    ...childDirs(h('.nvm', 'versions', 'node'), 'bin').reverse(),
    ...childDirs(h('.local', 'share', 'fnm', 'node-versions'), 'installation/bin'),
    h('.local', 'share', 'pnpm'),
    h('Library', 'pnpm'),
    ...childDirs(h('Library', 'Python'), 'bin'),
    h('miniconda3', 'bin'),
    h('anaconda3', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/home/linuxbrew/.linuxbrew/bin',
    '/usr/bin',
    '/bin',
    '/snap/bin',
    '/var/lib/flatpak/exports/bin',
    '/Applications/Ollama.app/Contents/Resources'
  ];
}

/**
 * Masaüstünden çift tıklayınca PATH neredeyse boş gelir (özellikle macOS ve nvm).
 * Bilinen klasörleri sona ekliyoruz ki hem taramamız hem de alt süreçler (npm CLI'larının
 * `#!/usr/bin/env node` satırı) çalışsın. Kullanıcının kendi PATH sırası korunur.
 */
export function extendPath(extra = []) {
  const current = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const seen = new Set(current);
  for (const dir of [...knownBinDirs(), ...extra]) {
    if (!seen.has(dir) && isDir(dir)) {
      seen.add(dir);
      current.push(dir);
    }
  }
  process.env.PATH = current.join(path.delimiter);
}

const WIN_EXTS = ['.exe', '.cmd', '.bat'];

/** Masaüstü uygulamasının aynı adlı programı (claude.exe gibi) komut satırı aracı değildir. */
const isDesktopApp = (file) =>
  IS_WIN && (/\\(WindowsApps|AnthropicClaude)\\claude\.exe$/i.test(file) || fs.existsSync(path.join(path.dirname(file), 'resources', 'app.asar')));

/** Programı PATH üzerinde arar; bulamazsa null. */
export function findBin(...names) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      for (const ext of IS_WIN ? WIN_EXTS : ['']) {
        const full = path.join(dir, name + ext);
        try {
          fs.accessSync(full, IS_WIN ? fs.constants.F_OK : fs.constants.X_OK);
          if (fs.statSync(full).isFile() && !isDesktopApp(full)) return full;
        } catch {}
      }
    }
  }
  return null;
}

/**
 * npm'in Windows'ta ürettiği .cmd sarmalayıcısını çözer. cmd.exe satır sonu içeren
 * argümanları kırpar; bu yüzden asıl .js/.exe dosyasını doğrudan çalıştırıyoruz.
 */
function resolveCmdShim(bin) {
  if (!IS_WIN || !/\.(cmd|bat)$/i.test(bin)) return null;
  try {
    const targets = [...fs.readFileSync(bin, 'utf8').matchAll(/"%(?:~dp0|dp0%)\\?([^"]+\.(?:c?js|mjs|exe))"/gi)];
    const rel = targets.map((m) => m[1]).filter((r) => !/(^|\\)node\.exe$/i.test(r)).pop();
    if (!rel) return null;
    const target = path.join(path.dirname(bin), rel);
    if (!fs.existsSync(target)) return null;
    if (/\.exe$/i.test(target)) return { cmd: target, prefix: [] };
    const node = findBin('node');
    return node ? { cmd: node, prefix: [target] } : null;
  } catch {
    return null;
  }
}

/** Her platformda güvenli süreç başlatma (kabuk yok, konsol penceresi açılmaz). */
export function spawnCli(bin, args, opts = {}) {
  const shim = resolveCmdShim(bin);
  const options = { windowsHide: true, ...opts };
  if (shim) return nodeSpawn(shim.cmd, [...shim.prefix, ...args], options);
  return crossSpawn(bin, args, options);
}

export function runCli(bin, args, { timeout = 5000, env, cwd } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    };
    const child = spawnCli(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], env: env || process.env, cwd });
    const timer = setTimeout(() => {
      killTree(child.pid);
      finish(-1);
    }, timeout);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', () => finish(-1));
    child.on('close', finish);
  });
}

export function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** Süreci alt süreçleriyle birlikte kapatır. */
export function killTree(pid, signal = 'SIGTERM') {
  if (!pid) return;
  if (IS_WIN) {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {}
  }
}

/** Yerel makinede dinlenen TCP portları: [{ port, pid, name }] */
export async function listListeners() {
  const out = new Map();
  const add = (addr, port, pid, name) => {
    const p = Number(port);
    if (!p || !/^(127\.|0\.0\.0\.0|\*|\[?::1?\]?$|\[::\]|::)/.test(addr)) return;
    if (!out.has(p) || (!out.get(p).pid && pid)) out.set(p, { port: p, pid: Number(pid) || 0, name: name || '' });
  };
  try {
    if (IS_WIN) {
      const { stdout } = await execFileAsync('netstat', ['-ano', '-p', 'TCP'], { timeout: 5000, windowsHide: true });
      const names = new Map();
      try {
        const t = await execFileAsync('tasklist', ['/fo', 'csv', '/nh'], { timeout: 6000, windowsHide: true });
        for (const line of t.stdout.split(/\r?\n/)) {
          const m = line.match(/^"([^"]+)","(\d+)"/);
          if (m) names.set(m[2], m[1]);
        }
      } catch {}
      // Durum sütunu Windows diline göre değişir; dinleyicinin uzak adresi her dilde 0.0.0.0:0'dır.
      for (const line of stdout.split(/\r?\n/)) {
        const m = line.trim().match(/^TCP\s+(\S+):(\d+)\s+0\.0\.0\.0:0\s+\S+\s+(\d+)$/i);
        if (m) add(m[1], m[2], m[3], names.get(m[3]));
      }
    } else if (IS_MAC) {
      const { stdout } = await execFileAsync('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], { timeout: 6000 });
      let pid = 0;
      let name = '';
      for (const line of stdout.split('\n')) {
        if (line[0] === 'p') pid = line.slice(1);
        else if (line[0] === 'c') name = line.slice(1);
        else if (line[0] === 'n') {
          const m = line.slice(1).match(/^(.*):(\d+)$/);
          if (m) add(m[1], m[2], pid, name);
        }
      }
    } else {
      const { stdout } = await execFileAsync('ss', ['-ltnpH'], { timeout: 4000 });
      for (const line of stdout.split('\n')) {
        const cols = line.trim().split(/\s+/);
        const m = cols[3]?.match(/^(.*):(\d+)$/);
        if (!m) continue;
        const proc = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
        add(m[1], m[2], proc?.[2], proc?.[1]);
      }
    }
  } catch {}
  return Array.from(out.values());
}

/** Programın tam komut satırı (doğru süreci kapattığımızdan emin olmak için). */
export async function commandLine(pid) {
  if (!pid) return '';
  try {
    if (IS_WIN) {
      const { stdout } = await execFileAsync(
        'powershell',
        ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`],
        { timeout: 6000, windowsHide: true }
      );
      return stdout.trim();
    }
    const { stdout } = await execFileAsync('ps', ['-o', 'args=', '-p', String(pid)], { timeout: 3000 });
    return stdout.trim();
  } catch {
    return '';
  }
}

/** Vesper'ı kendi penceresinde açar; Chromium tabanlı tarayıcı yoksa varsayılan tarayıcıya düşer. */
export function openAppWindow(url, size) {
  const launch = (cmd, args) => {
    const child = nodeSpawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  };
  const pf = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = IS_WIN
    ? ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe']
        .flatMap((rel) => pf.map((root) => path.join(root, rel)))
        .filter((p) => fs.existsSync(p))
    : IS_MAC
    ? ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium']
        .map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
        .filter((p) => fs.existsSync(p))
    : [findBin('google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser')].filter(Boolean);

  if (candidates[0]) return launch(candidates[0], [`--app=${url}`, '--class=Vesper', ...(size ? [`--window-size=${size.width},${size.height}`] : [])]);
  if (IS_WIN) return launch('explorer.exe', [url]);
  return launch(IS_MAC ? 'open' : 'xdg-open', [url]);
}

/** Giriş komutları (örn. `claude auth login`) için görünür bir terminal açar. */
export function openTerminal(bin, args = [], { cwd } = {}) {
  const detached = { detached: true, stdio: 'ignore', cwd };
  let child;
  if (IS_WIN) {
    child = crossSpawn('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', bin, ...args], { ...detached, windowsHide: false });
  } else {
    const quote = (a) => `'${String(a).replace(/'/g, `'\\''`)}'`;
    const quoted = [bin, ...args].map(quote).join(' ');
    if (IS_MAC) {
      child = nodeSpawn('osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(cwd ? `cd ${quote(cwd)} && ${quoted}` : quoted)}`, '-e', 'tell application "Terminal" to activate'], detached);
    } else {
      const hold = `${quoted}; echo; read -p "Pencereyi kapatmak için Enter..."`;
      const term = [
        ['x-terminal-emulator', ['-e']],
        ['gnome-terminal', ['--']],
        ['konsole', ['-e']],
        ['kitty', []],
        ['alacritty', ['-e']],
        ['xfce4-terminal', ['-x']],
        ['xterm', ['-e']]
      ].find(([name]) => findBin(name));
      if (!term) return false;
      child = nodeSpawn(findBin(term[0]), [...term[1], 'bash', '-c', hold], detached);
    }
  }
  child.on('error', () => {});
  child.unref();
  return true;
}

extendPath();
