// Yerel AI sunucularını (Ollama, LM Studio, ComfyUI, A1111/Forge) bulur, başlatır, onarır ve izler.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { DATA_DIR, loadConfig } from './store.js';
import {
  IS_MAC,
  IS_WIN,
  commandLine,
  execFileAsync,
  findBin,
  isAlive,
  joinDesktop,
  killTree,
  listListeners,
  runCli
} from './platform.js';

const HOME = os.homedir();
const LOG_DIR = path.join(DATA_DIR, 'logs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEFAULT_PORTS = { ollama: 11434, lmstudio: 1234, comfyui: 8188, a1111: 7860 };
export const SERVICE_IDS = Object.keys(DEFAULT_PORTS);

// Servis başka bir portta bulunursa / başlatılırsa burada tutulur; kayıtlı ayara dokunulmaz.
const runtimeEndpoints = {};
const state = Object.fromEntries(
  SERVICE_IDS.map((id) => [id, { phase: 'idle', error: '', pid: 0, userStopped: false, wasOnline: false, restarts: [] }])
);

export function setRuntimeEndpoint(id, url) {
  runtimeEndpoints[id] = url;
}

/** Ayarlardaki adresler + çalışma anında keşfedilen gerçek portlar. */
export function withEffectiveEndpoints(config) {
  const endpoints = { ...config.endpoints };
  const envHost = process.env.OLLAMA_HOST;
  if (envHost && endpoints.ollama === `http://127.0.0.1:${DEFAULT_PORTS.ollama}`) {
    const port = envHost.match(/:(\d+)\/?$/)?.[1] || DEFAULT_PORTS.ollama;
    const host = envHost.replace(/^https?:\/\//, '').replace(/:\d+\/?$/, '');
    endpoints.ollama = `http://${!host || host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`;
  }
  return { ...config, endpoints: { ...endpoints, ...runtimeEndpoints } };
}

async function getJson(url, timeoutMs = 1500) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const HEALTH = {
  ollama: async (base) => Boolean((await getJson(`${base}/api/version`)).version),
  lmstudio: async (base) => Array.isArray((await getJson(`${base}/v1/models`)).data),
  comfyui: async (base) => Boolean((await getJson(`${base}/system_stats`)).system),
  a1111: async (base) => Array.isArray(await getJson(`${base}/sdapi/v1/sd-models`))
};

export async function isHealthy(id, base) {
  try {
    return await HEALTH[id](base);
  } catch {
    return false;
  }
}

const portOf = (url) => Number(new URL(url).port) || 80;

function portBusy(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.setTimeout(700);
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('timeout', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });
}

async function freePortFrom(port) {
  for (let p = port; p < port + 20; p++) if (!(await portBusy(p))) return p;
  return port;
}

// ───────────────────────── Kurulum tespiti ─────────────────────────

const SKIP_DIRS = new Set([
  'node_modules', 'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData', '$Recycle.Bin',
  'System Volume Information', 'Library', 'AppData', 'Recovery', 'site-packages', '__pycache__', 'snap', 'proc', 'sys'
]);

function scanRoots() {
  const roots = [[HOME, 4]];
  if (IS_WIN) {
    for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
      if (fs.existsSync(`${letter}:\\`)) roots.push([`${letter}:\\`, 3]);
    }
    if (process.env.APPDATA) roots.push([path.join(process.env.APPDATA, 'StabilityMatrix'), 3]);
  } else {
    roots.push(['/opt', 2], ['/mnt', 4], ['/media', 5], ['/srv', 2]);
    if (IS_MAC) roots.push(['/Volumes', 4]);
  }
  return roots;
}

let installCache = null;
let installScan = null;

/** ComfyUI ve A1111/Forge klasörlerini ada göre değil, içindeki dosyalara göre bulur. */
async function scanInstalls() {
  const found = { comfyui: [], a1111: [] };
  const visited = new Set();
  let budget = 12000;
  for (const [root, maxDepth] of scanRoots()) {
    let level = [root];
    for (let depth = 0; depth <= maxDepth && level.length && budget > 0; depth++) {
      const next = [];
      for (const dir of level) {
        if (budget-- <= 0) break;
        if (visited.has(dir)) continue;
        visited.add(dir);
        let entries;
        try {
          entries = await fs.promises.readdir(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        const names = new Set(entries.map((e) => e.name));
        if (names.has('main.py') && names.has('folder_paths.py') && names.has('comfy')) {
          found.comfyui.push(dir);
          continue;
        }
        if (names.has('launch.py') && names.has('webui.py') && names.has('modules')) {
          found.a1111.push(dir);
          continue;
        }
        for (const e of entries) {
          if (!e.isDirectory() || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
          next.push(path.join(dir, e.name));
        }
      }
      level = next;
    }
  }
  return found;
}

export async function findInstalls(force = false) {
  if (installCache && !force) return installCache;
  installScan ||= scanInstalls().finally(() => (installScan = null));
  installCache = await installScan;
  return installCache;
}

async function installDirs(id, config) {
  const manual = id === 'comfyui'
    ? [config.comfyuiDir, process.env.COMFYUI_DIR, process.env.COMFYUI_PATH]
    : [config.a1111Dir];
  const fixed = manual.filter((d) => d && fs.existsSync(path.join(d, id === 'comfyui' ? 'main.py' : 'launch.py')));
  const scanned = (await findInstalls())[id];
  // Sanal ortamı olan kurulum, yarım kalmış kopyalardan önce gelsin.
  const ranked = [...scanned].sort((a, b) => Number(Boolean(localPython(b))) - Number(Boolean(localPython(a))));
  return Array.from(new Set([...fixed, ...ranked]));
}

export async function findComfyDir(config) {
  return (await installDirs('comfyui', config))[0] || null;
}

function localPython(dir) {
  const rel = IS_WIN ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  const parent = path.dirname(dir);
  return [
    ...['venv', '.venv', 'env'].flatMap((v) => [path.join(dir, v, ...rel), path.join(parent, v, ...rel)]),
    path.join(parent, 'python_embeded', 'python.exe'),
    path.join(parent, 'python_embedded', 'python.exe')
  ].find((p) => fs.existsSync(p));
}

/** ComfyUI / LM Studio gibi masaüstü uygulamalarının çalıştırılabilir dosyası. */
const APP_PATHS = {
  comfyui: {
    win: ['Programs\\@comfyorgcomfyui-electron\\ComfyUI.exe', 'Programs\\ComfyUI\\ComfyUI.exe'],
    mac: ['ComfyUI.app']
  },
  lmstudio: { win: ['Programs\\LM Studio\\LM Studio.exe', 'Programs\\lm-studio\\LM Studio.exe'], mac: ['LM Studio.app'] },
  ollama: { win: ['Programs\\Ollama\\ollama app.exe'], mac: ['Ollama.app'] }
};

/** Başka bir diske ya da klasöre kurulan uygulamayı Başlat menüsündeki kısayolundan bulur. */
function startMenuLink(pattern) {
  if (!pattern) return null;
  for (const root of [process.env.APPDATA, process.env.ProgramData].filter(Boolean)) {
    const dir = path.join(root, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    try {
      const hit = fs.readdirSync(dir, { recursive: true }).find((f) => /\.lnk$/i.test(f) && pattern.test(path.basename(f)));
      if (hit) return path.join(dir, hit);
    } catch {}
  }
  return null;
}

export function findDesktopApp(paths) {
  if (!paths) return null;
  if (IS_WIN) {
    const roots = [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean);
    return (paths.win || []).flatMap((rel) => roots.map((r) => path.join(r, rel))).find((p) => fs.existsSync(p)) || startMenuLink(paths.menu);
  }
  if (IS_MAC) {
    return (paths.mac || []).flatMap((n) => [`/Applications/${n}`, path.join(HOME, 'Applications', n)]).find((p) => fs.existsSync(p)) || null;
  }
  const bin = findBin(...(paths.linux || []));
  if (bin) return bin;
  for (const dir of ['Applications', 'Downloads', '.local/share/applications', 'İndirilenler', 'Masaüstü', 'Desktop']) {
    try {
      const hit = fs.readdirSync(path.join(HOME, dir)).find((f) => /\.appimage$/i.test(f) && paths.appimage?.test(f));
      if (hit) return path.join(HOME, dir, hit);
    } catch {}
  }
  return null;
}

export function launchDesktopApp(appPath) {
  const child = IS_MAC
    ? spawn('open', ['-a', appPath], { detached: true, stdio: 'ignore' })
    : /\.lnk$/i.test(appPath)
    ? spawn('explorer.exe', [appPath], { detached: true, stdio: 'ignore' })
    : spawn(appPath, [], { detached: true, stdio: 'ignore', cwd: path.dirname(appPath) });
  child.on('error', () => {});
  child.unref();
}

// ───────────────────────── Başlatma yöntemleri ─────────────────────────

const logPath = (id) => path.join(LOG_DIR, `${id}.log`);

export function readLogTail(id, bytes = 6000) {
  try {
    const buf = fs.readFileSync(logPath(id));
    return buf.subarray(Math.max(0, buf.length - bytes)).toString('utf8');
  } catch {
    return '';
  }
}

function spawnService(id, cmd, args, { cwd, env } = {}) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const fd = fs.openSync(logPath(id), 'w');
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, PYTHONUNBUFFERED: '1', ...env },
    // Windows'ta ayrık süreç konsolsuz kalır ve başlattığı her program (git, model çalıştırıcı) yeni bir pencere açar
    detached: !IS_WIN,
    windowsHide: true,
    stdio: ['ignore', fd, fd]
  });
  fs.closeSync(fd);
  const handle = { pid: child.pid, exited: false };
  child.on('error', (err) => {
    handle.exited = true;
    fs.appendFileSync(logPath(id), `\n${err.message}\n`);
  });
  child.on('exit', () => (handle.exited = true));
  child.unref();
  state[id].pid = child.pid || 0;
  return handle;
}

const LOG_RULES = [
  [/out of memory|OutOfMemoryError/i, 'Ekran kartı belleği (VRAM) yetmedi.', ['--lowvram']],
  [/not compiled with CUDA|no NVIDIA driver|Found no NVIDIA|CUDA unknown error|No CUDA GPUs|driver on your system is too old/i,
    'Ekran kartı sürücüsüne ulaşılamadı; işlemci (CPU) moduyla deneniyor. Bilgisayar uykudan yeni kalktıysa yeniden başlatmak GPU’yu geri getirir.', ['--cpu']],
  [/ModuleNotFoundError: No module named '([^']+)'/i, 'Eksik Python paketi: $1. Kurulum klasöründe `pip install -r requirements.txt` çalıştırın.', ['--disable-all-custom-nodes']],
  [/address already in use|WinError 10048|Errno 98/i, 'Port başka bir program tarafından kullanılıyor.', []],
  [/No space left on device/i, 'Diskte boş yer kalmamış.', null]
];

function diagnose(id) {
  const log = readLogTail(id, 20000);
  for (const [re, message, fix] of LOG_RULES) {
    const m = log.match(re);
    if (m) return { message: message.replace('$1', m[1] || ''), fix };
  }
  const last = log.trim().split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 300);
  return { message: last || 'Program bir hata mesajı bırakmadan kapandı.', fix: ['--disable-all-custom-nodes'] };
}

/** Sağlıklı olana kadar bekler. handle verilirse sürecin erken kapanmasını da yakalar. */
async function waitHealthy(id, base, { timeoutMs, handle, signal, notify }) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (signal?.aborted) throw new Error('Başlatma iptal edildi.');
    if (await isHealthy(id, base)) return true;
    if (handle?.exited) return false;
    const sec = Math.round((Date.now() - started) / 1000);
    if (sec > 0 && sec % 5 === 0) notify(`${LABELS[id]} açılıyor... (${sec} sn)`);
    await sleep(1000);
  }
  return false;
}

export const LABELS = { ollama: 'Ollama', lmstudio: 'LM Studio', comfyui: 'ComfyUI', a1111: 'A1111 / Forge' };

const STARTERS = {
  async ollama({ base, notify, signal }) {
    const port = portOf(base);
    // Port dolu ama yanıt yoksa: takılı kalmış Ollama'yı yeniden başlat, yabancı programsa başka porta geç.
    if (await portBusy(port)) {
      if (await waitHealthy('ollama', base, { timeoutMs: 6000, signal, notify })) return base;
      const owner = (await listListeners()).find((l) => l.port === port);
      if (owner?.pid && /ollama/i.test(`${owner.name} ${await commandLine(owner.pid)}`)) {
        notify('Ollama yanıt vermiyor, yeniden başlatılıyor...');
        killTree(owner.pid);
        await sleep(1500);
      } else {
        base = `http://127.0.0.1:${await freePortFrom(port + 1)}`;
        notify(`${port} portu başka programda; Ollama ${portOf(base)} portunda açılıyor...`);
      }
    }
    const isDefaultPort = portOf(base) === DEFAULT_PORTS.ollama;
    if (process.platform === 'linux' && isDefaultPort) {
      for (const args of [['--user', 'restart', 'ollama'], ['--no-ask-password', 'restart', 'ollama']]) {
        try {
          await execFileAsync('systemctl', args, { timeout: 8000 });
          if (await waitHealthy('ollama', base, { timeoutMs: 15000, signal, notify })) return base;
        } catch {}
      }
    }
    const bin = findBin('ollama');
    if (!bin) {
      const app = findDesktopApp(APP_PATHS.ollama);
      if (!app) throw new Error('Ollama bu bilgisayarda kurulu değil (ollama.com/download).');
      launchDesktopApp(app);
      if (await waitHealthy('ollama', base, { timeoutMs: 40000, signal, notify })) return base;
      throw new Error('Ollama uygulaması açıldı ama yanıt vermedi.');
    }
    const env = { OLLAMA_HOST: `127.0.0.1:${portOf(base)}` };
    // Sistem servisiyle indirilen modeller ayrı klasördedir; okunabiliyorsa onu kullan.
    const systemModels = '/usr/share/ollama/.ollama/models';
    if (process.platform === 'linux' && !process.env.OLLAMA_MODELS && !fs.existsSync(path.join(HOME, '.ollama', 'models', 'manifests'))) {
      try {
        fs.accessSync(path.join(systemModels, 'manifests'), fs.constants.R_OK);
        env.OLLAMA_MODELS = systemModels;
      } catch {}
    }
    const handle = spawnService('ollama', bin, ['serve'], { env });
    if (await waitHealthy('ollama', base, { timeoutMs: 40000, handle, signal, notify })) return base;
    throw new Error(`Ollama başlatılamadı: ${diagnose('ollama').message}`);
  },

  async lmstudio({ base, notify, signal }) {
    const lms = findBin('lms');
    if (!lms) {
      const app = findDesktopApp(APP_PATHS.lmstudio);
      if (!app) throw new Error('LM Studio bu bilgisayarda kurulu değil (lmstudio.ai).');
      launchDesktopApp(app);
      if (await waitHealthy('lmstudio', base, { timeoutMs: 40000, signal, notify })) return base;
      throw new Error('LM Studio açıldı ama yerel sunucu kapalı. Uygulamada Developer → Start Server deyin.');
    }
    notify('LM Studio açılıyor, ilk açılış bir dakikayı bulabilir...');
    const res = await runCli(lms, ['server', 'start'], { timeout: 90000 });
    const status = await runCli(lms, ['server', 'status'], { timeout: 5000 });
    const port = `${status.stdout}\n${status.stderr}`.match(/port[:\s]+(\d+)/i)?.[1];
    if (port) base = `http://127.0.0.1:${port}`;
    if (await waitHealthy('lmstudio', base, { timeoutMs: 15000, signal, notify })) return base;
    throw new Error(`LM Studio sunucusu başlatılamadı: ${(res.stderr || res.stdout).trim().slice(0, 300)}`);
  },

  async comfyui({ base, config, notify, signal }) {
    const [dir] = await installDirs('comfyui', config);
    if (!dir) {
      const app = findDesktopApp(APP_PATHS.comfyui);
      if (!app) throw new Error('ComfyUI bulunamadı. Ayarlar → Yerel Sunucular bölümünden kurulum klasörünü gösterin.');
      launchDesktopApp(app);
      const desktopBase = 'http://127.0.0.1:8000'; // ComfyUI Desktop varsayılanı
      if (await waitHealthy('comfyui', desktopBase, { timeoutMs: 180000, signal, notify })) return desktopBase;
      throw new Error('ComfyUI Desktop açıldı ama sunucusu yanıt vermedi.');
    }
    const embedded = localPython(dir);
    const python = embedded || findBin('python3', 'python');
    if (!python) throw new Error(`ComfyUI bulundu (${dir}) ama Python ortamı yok.`);

    const extra = String(config.comfyuiArgs || '').split(/\s+/).filter(Boolean);
    let fixes = [];
    let lastError = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const port = await freePortFrom(portOf(base));
      const url = `http://127.0.0.1:${port}`;
      const args = [
        ...(/python_embed/i.test(python) ? ['-s'] : []),
        'main.py', '--listen', '127.0.0.1', '--port', String(port), '--disable-auto-launch',
        ...extra, ...fixes
      ];
      notify(attempt === 0 ? 'ComfyUI kapalı, otomatik açılıyor (ilk açılış 10-60 sn sürebilir)...' : `${lastError} Yeniden deneniyor: ${fixes.join(' ')}`);
      const handle = spawnService('comfyui', python, args, { cwd: dir });
      if (await waitHealthy('comfyui', url, { timeoutMs: 180000, handle, signal, notify })) return url;
      const { message, fix } = diagnose('comfyui');
      if (!handle.exited) {
        killTree(handle.pid);
        await sleep(1500);
        lastError = 'ComfyUI 3 dakika içinde yanıt vermedi.';
      } else {
        lastError = message;
      }
      const fresh = (fix || []).filter((f) => !fixes.includes(f));
      if (fix === null || (fresh.length === 0 && fix.length > 0)) break;
      fixes = [...fixes, ...fresh];
    }
    throw new Error(`ComfyUI başlatılamadı: ${lastError}`);
  },

  async a1111({ base, config, notify, signal }) {
    const [dir] = await installDirs('a1111', config);
    if (!dir) throw new Error('A1111 / Forge kurulumu bulunamadı.');
    const python = localPython(dir);
    if (!python) throw new Error(`A1111 / Forge ilk kurulumu tamamlanmamış: ${dir} içindeki webui betiğini bir kez elle çalıştırın.`);
    const port = await freePortFrom(portOf(base));
    const url = `http://127.0.0.1:${port}`;
    const handle = spawnService('a1111', python, ['launch.py', '--api', '--port', String(port), '--skip-prepare-environment'], { cwd: dir });
    if (await waitHealthy('a1111', url, { timeoutMs: 300000, handle, signal, notify })) return url;
    throw new Error(`A1111 / Forge başlatılamadı: ${diagnose('a1111').message}`);
  }
};

const inFlight = new Map();

/**
 * Servisin çalıştığını garanti eder ve gerçek adresini döndürür. Aynı anda gelen istekler
 * tek başlatmayı paylaşır (iki karttan aynı anda iki ComfyUI açılmasın).
 */
export async function ensureService(id, { config = loadConfig(), onStatus, signal } = {}) {
  const base = withEffectiveEndpoints(config).endpoints[id].replace(/\/+$/, '');
  if (await isHealthy(id, base)) {
    state[id].phase = 'idle';
    state[id].error = '';
    return base;
  }
  // Uzak bir makineye yönlendirilmişse burada başlatacak bir şey yok.
  if (!/^https?:\/\/(127\.|localhost|\[::1\])/i.test(base)) {
    throw new Error(`${LABELS[id]} uzak adreste yanıt vermiyor: ${base}`);
  }

  let job = inFlight.get(id);
  if (!job) {
    const listeners = new Set();
    const notify = (text) => listeners.forEach((fn) => fn(text));
    Object.assign(state[id], { phase: 'starting', error: '', userStopped: false });
    const promise = joinDesktop()
      .then(() => STARTERS[id]({ base, config, notify }))
      .then((url) => {
        setRuntimeEndpoint(id, url);
        Object.assign(state[id], { phase: 'idle', wasOnline: true });
        notify(`${LABELS[id]} hazır (port ${portOf(url)}).`);
        return url;
      })
      .catch((err) => {
        Object.assign(state[id], { phase: 'failed', error: err.message });
        throw err;
      })
      .finally(() => inFlight.delete(id));
    job = { promise, listeners };
    inFlight.set(id, job);
  }
  if (onStatus) job.listeners.add(onStatus);
  if (!signal) return job.promise;
  // Durdur'a basan yalnızca kendi beklemesini bırakır; açılmakta olan servis yarıda kesilmez.
  return Promise.race([
    job.promise,
    new Promise((_, reject) => {
      const stop = () => reject(new Error('İptal edildi.'));
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    })
  ]);
}

const PROCESS_HINT = { ollama: /ollama/i, comfyui: /main\.py|comfyui/i, a1111: /launch\.py|webui/i };

export async function stopService(id, config = loadConfig()) {
  state[id].userStopped = true;
  state[id].phase = 'idle';
  state[id].wasOnline = false;
  if (id === 'lmstudio') {
    const lms = findBin('lms');
    if (!lms) throw new Error('LM Studio komut satırı aracı (lms) bulunamadı; sunucuyu uygulamadan kapatın.');
    // Sunucuyu durdurmak yüklü modeli bellekte bırakır; önce modeli boşalt.
    await runCli(lms, ['unload', '--all'], { timeout: 15000 });
    await runCli(lms, ['server', 'stop'], { timeout: 15000 });
    return;
  }
  const base = withEffectiveEndpoints(config).endpoints[id];
  const owner = (await listListeners()).find((l) => l.port === portOf(base));
  if (id === 'ollama' && process.platform === 'linux' && owner?.pid) {
    // systemd servisi yalnızca bu portun sahibiyse durdurulur; aksi halde systemd süreci hemen geri açar.
    const mainPid = await execFileAsync('systemctl', ['--user', 'show', '-p', 'MainPID', '--value', 'ollama'], { timeout: 3000 })
      .then((r) => Number(r.stdout.trim()), () => 0);
    if (mainPid === owner.pid) {
      await execFileAsync('systemctl', ['--user', 'stop', 'ollama'], { timeout: 10000 });
      return;
    }
  }
  const pid = owner?.pid || (isAlive(state[id].pid) ? state[id].pid : 0);
  if (!pid) return;
  // Aynı portta başka bir program varsa ona dokunma.
  if (!PROCESS_HINT[id].test(`${owner?.name || ''} ${await commandLine(pid)}`)) {
    throw new Error(`${portOf(base)} portundaki program ${LABELS[id]} değil; kapatılmadı.`);
  }
  killTree(pid);
  for (let i = 0; i < 10 && isAlive(pid); i++) await sleep(500);
  if (isAlive(pid)) killTree(pid, 'SIGKILL');
}

/** Arayüz için servis özeti. */
export async function serviceStatus(id, config, online) {
  const s = state[id];
  if (online) {
    s.wasOnline = true;
    if (s.phase === 'failed') Object.assign(s, { phase: 'idle', error: '' });
  }
  let installed = online;
  let location = '';
  if (id === 'ollama') {
    location = findBin('ollama') || findDesktopApp(APP_PATHS.ollama) || '';
  } else if (id === 'lmstudio') {
    location = findBin('lms') || findDesktopApp(APP_PATHS.lmstudio) || '';
  } else {
    location = (await installDirs(id, config))[0] || (id === 'comfyui' && findDesktopApp(APP_PATHS.comfyui)) || '';
  }
  installed ||= Boolean(location);
  return {
    installed,
    location,
    phase: s.phase,
    error: s.error,
    autoStart: Boolean(config.autoStart?.[id])
  };
}

/** Açılışta otomatik başlatma + çöken servisi geri kaldırma. */
export function startServiceSupervisor() {
  const tick = async (first) => {
    const config = loadConfig();
    for (const id of SERVICE_IDS) {
      const s = state[id];
      if (!config.autoStart?.[id] || s.userStopped || inFlight.has(id)) continue;
      const base = withEffectiveEndpoints(config).endpoints[id];
      if (await isHealthy(id, base)) {
        s.wasOnline = true;
        continue;
      }
      // Çalışırken çöktüyse geri kaldır; 10 dakikada en fazla 3 deneme.
      if (!first && !s.wasOnline) continue;
      s.restarts = s.restarts.filter((t) => Date.now() - t < 600_000);
      if (s.restarts.length >= 3) continue;
      if (!(await serviceStatus(id, config, false)).installed) continue;
      s.restarts.push(Date.now());
      ensureService(id, { config }).catch((err) => console.warn(`[${id}] ${err.message}`));
    }
  };
  tick(true).catch(() => {});
  setInterval(() => tick(false).catch(() => {}), 30_000).unref();
}
