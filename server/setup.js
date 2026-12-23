// Kimse bir şey kurmak zorunda kalmasın: Vesper, abonelik uygulamalarının komut satırı aracını önce bilgisayarda
// arar (uygulamanın ya da editör eklentisinin içinde), yoksa üreticisinden kendi klasörüne indirir.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DATA_DIR, loadConfig, saveConfig } from './store.js';
import { HOME, IS_MAC, IS_WIN, execFileAsync, extendPath, findBin, runCli } from './platform.js';
import { findDesktopApp } from './services.js';
import { loginState } from './login.js';
import { ANTIGRAVITY_APP } from './threads.js';

const TOOLS_DIR = path.join(DATA_DIR, 'tools');
const EXE = IS_WIN ? '.exe' : '';
const REFRESH_MS = 45 * 24 * 3600_000;
const ls = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

// ───────────────────────── Bilgisayarda zaten olanlar ─────────────────────────

/** dir altında adı verilen programların bulunduğu klasörler (en yenisi önce). */
function dirsWith(dir, names, depth = 7) {
  const hits = [];
  const walk = (d, left) => {
    for (const e of ls(d)) {
      if (e.name === 'node_modules') continue;
      if (e.isDirectory()) left > 0 && walk(path.join(d, e.name), left - 1);
      else if (names.includes(e.name)) hits.push(d);
    }
  };
  walk(dir, depth);
  const age = (d) => fs.statSync(d).mtimeMs;
  return hits.sort((a, b) => age(b) - age(a));
}

function windowsPackages(prefix) {
  if (!IS_WIN) return [];
  const root = path.join(process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local'), 'Packages');
  return ls(root).filter((e) => e.name.startsWith(prefix)).map((e) => path.join(root, e.name));
}

function bundledDirs() {
  // Claude'un masaüstü uygulaması Claude Code'u kendi veri klasöründe taşır
  const claudeData = IS_WIN
    ? [path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'Claude'), ...windowsPackages('Claude_').map((d) => path.join(d, 'LocalCache', 'Roaming', 'Claude'))]
    : [IS_MAC ? path.join(HOME, 'Library', 'Application Support', 'Claude') : path.join(HOME, '.config', 'Claude')];
  const dirs = claudeData.flatMap((d) => dirsWith(path.join(d, 'claude-code'), [`claude${EXE}`]));
  for (const editor of ['.vscode', '.vscode-insiders', '.vscode-oss', '.cursor', '.windsurf', '.antigravity']) {
    const root = path.join(HOME, editor, 'extensions');
    for (const e of ls(root)) {
      if (/^(anthropic\.claude-code|openai\.chatgpt)-/i.test(e.name)) dirs.push(...dirsWith(path.join(root, e.name), [`claude${EXE}`, `codex${EXE}`], 5));
    }
  }
  if (IS_MAC) {
    for (const app of ['Codex.app', 'ChatGPT.app']) {
      const res = path.join('/Applications', app, 'Contents', 'Resources');
      if (fs.existsSync(path.join(res, 'codex'))) dirs.push(res);
    }
  }
  return dirs;
}

/** Kullanıcının kendi kurduğu araç her zaman önce gelir; uygulama içindekiler ve bizim indirdiklerimiz en sonda. */
export const refreshPath = () => extendPath([...bundledDirs(), TOOLS_DIR]);

// ───────────────────────── Üreticisinden indirme ─────────────────────────

const OS = { win32: 'win32', darwin: 'darwin', linux: 'linux' }[process.platform];
const get = async (url, type) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r[type]();
};

const TOOLS = {
  'antigravity-cli': {
    name: 'Antigravity',
    bin: 'agy',
    hasApp: () => findDesktopApp(ANTIGRAVITY_APP) || ls(path.join(HOME, '.gemini')).some((e) => e.name.startsWith('antigravity')),
    from: 'https://storage.googleapis.com/antigravity-public/',
    source: async () => {
      // Sürüm listesinin adresi Google'ın kendi kurulum betiğinde yazar
      const base = /DOWNLOAD_BASE_URL="(https:\/\/[\w.-]+\.(?:run\.app|google|googleapis\.com))"/.exec(await get('https://antigravity.google/cli/install.sh', 'text'))?.[1];
      if (!base) throw new Error('Sürüm listesi okunamadı.');
      const m = await get(`${base}/manifests/${OS === 'win32' ? 'windows' : OS}_${process.arch === 'x64' ? 'amd64' : 'arm64'}.json`, 'json');
      return { url: m.url, algo: 'sha512', hash: m.sha512 };
    }
  },
  'claude-cli': {
    name: 'Claude',
    bin: 'claude',
    hasApp: () => findDesktopApp({ win: ['AnthropicClaude\\claude.exe'], menu: /^claude( desktop)?\.lnk$/i, mac: ['Claude.app'], linux: ['claude-desktop'] }) || windowsPackages('Claude_').length > 0,
    from: 'https://downloads.claude.ai/claude-code-releases/',
    source: async () => {
      const base = 'https://downloads.claude.ai/claude-code-releases';
      const version = (await get(`${base}/latest`, 'text')).trim();
      if (!/^\d+\.\d+\.\d+[\w.-]*$/.test(version)) throw new Error('Sürüm listesi okunamadı.');
      const key = `${OS}-${process.arch}`;
      const p = (await get(`${base}/${version}/manifest.json`, 'json')).platforms[key];
      return { url: `${base}/${version}/${key}/${p.binary}`, algo: 'sha256', hash: p.checksum };
    }
  },
  'codex-cli': {
    name: 'ChatGPT',
    bin: 'codex',
    hasApp: () => findDesktopApp({ win: ['Programs\\ChatGPT\\ChatGPT.exe'], menu: /^(chatgpt|codex)\.lnk$/i, mac: ['ChatGPT.app', 'Codex.app'] }) || windowsPackages('OpenAI.').length > 0,
    from: 'https://github.com/openai/codex/releases/download/',
    source: async () => {
      const target = `codex-${process.arch === 'x64' ? 'x86_64' : 'aarch64'}-${{ win32: 'pc-windows-msvc.exe', darwin: 'apple-darwin', linux: 'unknown-linux-musl' }[OS]}.tar.gz`;
      const asset = (await get('https://api.github.com/repos/openai/codex/releases/latest', 'json')).assets.find((a) => a.name === target);
      return { url: asset.browser_download_url, algo: 'sha256', hash: asset.digest?.replace(/^sha256:/, '') };
    }
  }
};

const state = {}; // id → { phase: 'waiting' | 'downloading' | 'failed' | 'ready', percent, error }
const controllers = {};
let prepared = 0;
/** Kaç araç hazırlandı; değişince eski tarama sonucu geçersizdir. */
export const preparedCount = () => prepared;
let queue = Promise.resolve();
const busy = (id) => ['waiting', 'downloading'].includes(state[id]?.phase);

/** Windows'ta virüs tarayıcısı yeni inen dosyayı birkaç saniye kilitleyebilir. */
async function move(from, to) {
  for (let left = 30; ; left--) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (!left || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

async function download(id, signal) {
  const tool = TOOLS[id];
  const { url, algo, hash } = await tool.source();
  if (!url?.startsWith(tool.from) || !/^[a-f0-9]{64,128}$/.test(hash || '')) throw new Error('İndirme adresi doğrulanamadı.');
  const archive = /\.tar\.gz$/.test(new URL(url).pathname);
  const tmp = path.join(TOOLS_DIR, `.indirme-${tool.bin}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  try {
    const stall = new AbortController(); // bağlantı donarsa sonsuza dek bekleme
    let timer;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stall.abort(new Error('İndirme yanıt vermiyor.')), 60_000);
    };
    alive();
    const file = path.join(tmp, 'paket');
    const sum = crypto.createHash(algo);
    try {
      const r = await fetch(url, { signal: AbortSignal.any([signal, stall.signal]) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const total = Number(r.headers.get('content-length')) || 0;
      const { bavail, bsize } = await fs.promises.statfs(tmp);
      if (bavail * bsize < total * (archive ? 4 : 1.2)) throw new Error('Diskte yeterli yer yok.');
      let got = 0;
      const meter = new Transform({
        transform(chunk, _enc, cb) {
          alive();
          sum.update(chunk);
          got += chunk.length;
          if (!signal.aborted) state[id] = { phase: 'downloading', percent: total ? Math.floor((got / total) * 100) : 0, totalMb: Math.round(total / 1e6) };
          cb(null, chunk);
        }
      });
      await pipeline(Readable.fromWeb(r.body), meter, fs.createWriteStream(file));
    } finally {
      clearTimeout(timer);
    }
    if (sum.digest('hex') !== hash) throw new Error('İndirilen dosya bozuk, kullanılmadı.');
    let bin = file;
    if (archive) {
      const out = path.join(tmp, 'icerik');
      fs.mkdirSync(out);
      await execFileAsync(IS_WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xzf', file, '-C', out], { timeout: 180_000 });
      // Arşivde aracın yanında yardımcı dosya da olabilir; en büyüğü programın kendisidir
      bin = ls(out).filter((e) => e.isFile()).map((e) => path.join(out, e.name)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
    }
    const ready = path.join(tmp, tool.bin + EXE);
    await move(bin, ready);
    fs.chmodSync(ready, 0o755);
    if ((await runCli(ready, ['--version'], { timeout: 180_000 })).code !== 0) throw new Error('İndirilen araç bu bilgisayarda çalışmadı.');
    signal.throwIfAborted();
    await move(ready, path.join(TOOLS_DIR, tool.bin + EXE));
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {} // kilitli kalan geçici dosya hazırlanmış aracı başarısız saydırmasın
  }
}

/** Aracı sıraya alır (aynı anda tek indirme). İlerleme setupState() ile izlenir. */
function startSetup(id) {
  if (busy(id)) return;
  state[id] = { phase: 'waiting', percent: 0 };
  const { signal } = (controllers[id] = new AbortController());
  queue = queue.then(async () => {
    if (signal.aborted) return;
    try {
      await download(id, signal);
      refreshPath();
      prepared++;
      state[id] = { phase: 'ready', percent: 100 };
    } catch (err) {
      if (signal.aborted) return;
      console.warn(`[${id}] hazırlanamadı: ${err.message}`);
      state[id] = { phase: 'failed', percent: 0, error: /fetch failed|HTTP|aborted|timeout/i.test(err.message) ? 'İndirilemedi. İnternet bağlantını denetle.' : err.message };
    }
  });
}

/**
 * Uygulaması kurulu ama aracı eksik olanları döndürür ve kendiliğinden hazırlamaya başlar.
 * Kullanıcı vazgeçtiyse ya da bu açılışta başarısız olduysa kendi kendine yeniden denemez.
 */
export function missingTools() {
  if (!OS || !['x64', 'arm64'].includes(process.arch)) return [];
  const off = loadConfig().toolSetupOff;
  const list = [];
  for (const [id, tool] of Object.entries(TOOLS)) {
    const found = findBin(tool.bin);
    if (found) {
      // Bizim indirdiğimiz araç eskidiyse arka planda yenilenir; kullanıcının kurduğuna dokunulmaz
      if (path.dirname(found) === TOOLS_DIR && !state[id] && Date.now() - fs.statSync(found).mtimeMs > REFRESH_MS) startSetup(id);
      continue;
    }
    if (!tool.hasApp()) continue;
    if (!off.includes(id) && !state[id]) startSetup(id);
    list.push({ id, name: tool.name, setup: state[id] || { phase: 'off', percent: 0 } });
  }
  return list;
}

/** Tanı raporu için: hangi uygulama ve araç nerede bulundu, hazırlık ve giriş ne durumda. */
export const toolReport = () =>
  Object.entries(TOOLS).map(([id, t]) => {
    const app = t.hasApp();
    const setup = state[id] ? `${state[id].phase} %${state[id].percent}${state[id].error ? ` (${state[id].error})` : ''}` : loadConfig().toolSetupOff.includes(id) ? 'vazgeçildi' : 'gerekmedi';
    return `- ${t.name}: uygulama ${app === true ? 'var' : app || 'yok'} | araç ${findBin(t.bin) || 'yok'} | hazırlık ${setup} | giriş ${loginState()[id]?.phase || '-'}`;
  });

export function registerSetup(app) {
  app.get('/api/setup', (_req, res) => res.json({ tools: state, logins: loginState() }));
  const setOff = (id, off) => {
    const cfg = loadConfig();
    cfg.toolSetupOff = [...cfg.toolSetupOff.filter((x) => x !== id), ...(off ? [id] : [])];
    saveConfig(cfg);
  };
  app.post('/api/setup/:id', (req, res) => {
    if (!Object.hasOwn(TOOLS, req.params.id)) return res.status(404).json({ error: 'Program bulunamadı.' });
    setOff(req.params.id, false);
    startSetup(req.params.id);
    res.json({ ok: true, output: 'Hazırlanıyor, birkaç dakika sürebilir.' });
  });
  app.delete('/api/setup/:id', (req, res) => {
    if (!Object.hasOwn(TOOLS, req.params.id)) return res.status(404).json({ error: 'Program bulunamadı.' });
    setOff(req.params.id, true);
    controllers[req.params.id]?.abort();
    delete state[req.params.id];
    res.json({ ok: true, output: 'Vazgeçildi.' });
  });
}

refreshPath();
