// Yeni sürümü haber verir ve tek tıkla kurar: indir, özetini doğrula, yerine koy, yenisini aç.
// Eski sürüm, yenisi açılıp yerini alana kadar (bkz. index.js replaceOld) çalışmayı sürdürür; açılmazsa geri alınır.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { downloadError, fetchVerified, move, unpack } from './download.js';
import { IS_MAC, IS_WIN } from './platform.js';
import { IS_PACKAGED, ROOT_DIR, loadConfig } from './store.js';
import { VERSION, pkg } from './system.js';
import { currentWork, ownUnit } from './tray.js';

const REPO = pkg.vesper?.updateRepo || '';
const FRESH_MS = 3600_000;
const START_MS = 180_000; // ilk açılışta virüs taraması uzun sürebilir

export const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

// ───────────────────────── Yerine konacak dosya ─────────────────────────

/** Windows ve Linux'ta programın kendisi, macOS'ta Vesper.app; değiştirilemiyorsa null. */
function installTarget() {
  if (!IS_PACKAGED) return null;
  const target = IS_MAC ? path.resolve(ROOT_DIR, '..', '..') : process.execPath;
  // macOS, İndirilenler'den açılan uygulamayı salt okunur geçici bir yerden çalıştırabilir
  if (IS_MAC && (!target.endsWith('.app') || target.includes('/AppTranslocation/'))) return null;
  try {
    fs.accessSync(path.dirname(target), fs.constants.W_OK);
    return target;
  } catch {
    return null;
  }
}

function pickAsset(release, version) {
  const name = {
    'win32-x64': 'Vesper.exe',
    'linux-x64': `Vesper-${version}-linux-x64.tar.gz`,
    'darwin-arm64': `Vesper-${version}-mac-apple-silicon.tar.gz`,
    'darwin-x64': `Vesper-${version}-mac-intel.tar.gz`
  }[`${process.platform}-${process.arch}`];
  const a = (release.assets || []).find((x) => x.name === name);
  const hash = /^sha256:([a-f0-9]{64})$/.exec(a?.digest || '')?.[1];
  if (!hash || !a.browser_download_url?.startsWith(`https://github.com/${REPO}/releases/download/`)) return null;
  return { name, url: a.browser_download_url, hash, sizeMb: Math.round(a.size / 1e6) };
}

// ───────────────────────── Denetim ─────────────────────────

let cache = { repo: '', at: 0, result: null, asset: null };
async function checkUpdate(force) {
  const repo = loadConfig().updateRepo || REPO;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return { configured: false, version: VERSION };
  if (!force && cache.repo === repo && Date.now() - cache.at < FRESH_MS) return cache.result;
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Vesper' },
    signal: AbortSignal.timeout(8000)
  }).catch(() => {
    throw new Error('Güncelleme bilgisi alınamadı. İnternet bağlantını denetle.');
  });
  if (r.status === 404) return { configured: true, version: VERSION, available: false, note: 'Bu depoda yayınlanmış sürüm yok.' };
  if (!r.ok) throw new Error(`Güncelleme bilgisi alınamadı (HTTP ${r.status}).`);
  const data = await r.json();
  const latest = String(data.tag_name || '').replace(/^v/, '');
  const available = newer(latest, VERSION);
  // Yalnızca pakete gömülü depodan kurulur; ayarlardan değiştirilen depo sadece haber verir
  const asset = available && repo === REPO && installTarget() ? pickAsset(data, latest) : null;
  const result = {
    configured: true,
    version: VERSION,
    latest,
    available,
    installable: Boolean(asset),
    sizeMb: asset?.sizeMb,
    url: /^https:\/\/github\.com\//.test(data.html_url || '') ? data.html_url : `https://github.com/${repo}/releases`,
    notes: String(data.body || '').slice(0, 1200)
  };
  cache = { repo, at: Date.now(), result, asset };
  return result;
}

// ───────────────────────── Kurma ─────────────────────────

let state = { phase: 'idle', percent: 0 }; // idle | downloading | restarting | failed
const busy = () => ['downloading', 'restarting'].includes(state.phase);
const workDir = (target) => path.join(path.dirname(target), '.vesper-guncelleme'); // aynı diskte: yerine koymak tek adım
const backupOf = (target) => `${target}.eski`;
const remove = (p) => fs.promises.rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {});

/** Yeni sürümü başlatır. Yerimizi alırsa bu süreç kapanır; söz yalnızca yeni sürüm açılamazsa sonuçlanır. */
async function startNew() {
  const args = [...(IS_MAC ? [path.join(ROOT_DIR, 'server.cjs')] : []), '--no-open'];
  // Oturum servisi olarak açıldıysak alt süreç bizimle birlikte ölür; ayrı bir kapsamda başlat
  const [cmd, list] = (await ownUnit())
    ? ['systemd-run', ['--user', '--scope', '--collect', '--quiet', process.execPath, ...args]]
    : [process.execPath, args];
  let child;
  try {
    child = spawn(cmd, list, { detached: true, stdio: 'ignore', cwd: path.dirname(process.execPath) });
  } catch {
    return; // Windows çalıştıramadığı dosyada hemen hata fırlatır
  }
  await new Promise((resolve) => {
    child.on('error', resolve);
    child.on('exit', resolve);
    setTimeout(resolve, START_MS);
  });
  child.kill();
}

async function install(asset, target) {
  const tmp = workDir(target);
  const backup = backupOf(target);
  await remove(tmp);
  try {
    fs.mkdirSync(tmp);
    const file = path.join(tmp, 'paket');
    const archive = asset.name.endsWith('.tar.gz');
    await fetchVerified(asset.url, file, {
      algo: 'sha256',
      hash: asset.hash,
      needs: archive ? 5 : 1.2,
      onProgress: (p) => (state = { phase: 'downloading', ...p })
    });
    let fresh = file;
    if (archive) {
      await unpack(file, path.join(tmp, 'icerik'));
      fresh = path.join(tmp, 'icerik', ...(IS_MAC ? ['Vesper.app'] : ['Vesper-linux', 'vesper']));
    }
    if (!fs.existsSync(fresh)) throw new Error('İndirilen dosya bozuk, kullanılmadı.');
    if (!IS_MAC && !IS_WIN) fs.chmodSync(fresh, 0o755);

    if ((await currentWork()).runs.length > 0) throw new Error('Süren bir iş ya da indirme var. Bitince güncelleyebilirsin.');
    state = { phase: 'restarting', percent: 100 };
    await remove(backup);
    await move(target, backup); // çalışan program Windows'ta da yeniden adlandırılabilir
    try {
      await move(fresh, target);
      await startNew();
    } finally {
      // Buraya gelindiyse yeni sürüm yerimizi almadı
      if (fs.existsSync(target)) await move(target, path.join(tmp, 'acilmayan'));
      await move(backup, target);
    }
    throw new Error('Yeni sürüm açılamadı. Eski sürümle devam ediyorsun.');
  } catch (err) {
    console.warn(`Güncelleme kurulamadı: ${err.message}`);
    const denied = ['EACCES', 'EPERM', 'EROFS'].includes(err.code);
    state = { phase: 'failed', percent: 0, error: denied ? 'Vesper’in bulunduğu klasöre yazılamıyor. Yeni sürümü elle indir.' : downloadError(err) };
  } finally {
    await remove(tmp);
  }
}

/** Güncelleme sonrası ilk açılışta eski sürümün dosyasını siler. */
export function cleanAfterUpdate() {
  const target = installTarget();
  if (!target) return;
  setTimeout(() => {
    if (busy()) return;
    remove(backupOf(target));
    remove(workDir(target));
  }, 5000).unref();
}

export function registerUpdate(app) {
  app.get('/api/update', async (req, res) => {
    try {
      res.json(await checkUpdate(req.query.force === '1'));
    } catch (err) {
      res.json({ configured: true, version: VERSION, available: false, note: err.message });
    }
  });
  app.get('/api/update/status', (_req, res) => res.json(state));
  app.post('/api/update/install', async (_req, res) => {
    if (busy()) return res.json({ ok: true });
    try {
      const { available } = await checkUpdate(false);
      const target = installTarget();
      if (!available || !cache.asset || !target) return res.status(400).json({ error: 'Bu sürüm kendiliğinden kurulamıyor. İndirme sayfasını aç.' });
      const { pulls, runs } = await currentWork();
      if (pulls.length + runs.length > 0) return res.status(409).json({ error: 'Süren bir iş ya da indirme var. Bitince güncelleyebilirsin.' });
      if (!busy()) {
        state = { phase: 'downloading', percent: 0, totalMb: cache.asset.sizeMb };
        install(cache.asset, target);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
