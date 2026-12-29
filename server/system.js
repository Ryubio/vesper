// Yedekleme/taşıma ve tanı raporu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { discoverAll } from './discovery.js';
import { SERVICE_IDS, readLogTail } from './services.js';
import { toolReport } from './setup.js';
import { trayReport } from './tray.js';
import { DATA_DIR, IS_PACKAGED, OUTPUTS_DIR, ROOT_DIR, loadConfig, loadSessions, saveConfig, saveSessions } from './store.js';
import { loadMemories, saveMemories } from './knowledge.js';
import { loadGallery, saveGallery } from './analytics.js';

export const pkg = typeof VESPER_PKG !== 'undefined' ? VESPER_PKG : JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
export const VERSION = pkg.version;
const IMAGE_RE = /^[\w.-]+\.(png|jpe?g|webp)$/i;

function buildBackup({ keys, images }) {
  const { remote, ...config } = loadConfig(); // eşleşmiş cihazlar başka bilgisayara taşınmaz
  if (!keys) {
    config.cloudKeys = {};
    config.customProviders = config.customProviders.map((p) => ({ ...p, apiKey: '' }));
  }
  const gallery = images ? loadGallery() : [];
  return {
    app: 'vesper',
    format: 1,
    version: VERSION,
    createdAt: new Date().toISOString(),
    config,
    sessions: loadSessions(),
    memories: loadMemories(),
    gallery: gallery.map((g) => {
      try {
        return { ...g, base64: fs.readFileSync(path.join(OUTPUTS_DIR, g.filename)).toString('base64') };
      } catch {
        return null;
      }
    }).filter(Boolean)
  };
}

// ---- Kendiliğinden yedek: günde bir, son yedisi durur ----
const AUTO_DIR = path.join(DATA_DIR, 'yedekler');
const AUTO_RE = /^vesper-\d{4}-\d{2}-\d{2}\.vesper$/;
const KEEP = 7;
let autoProblem = '';

const listAuto = (dir = AUTO_DIR) => {
  try {
    return fs.readdirSync(dir).filter((f) => AUTO_RE.test(f)).sort().reverse();
  } catch {
    return [];
  }
};

function writeAuto(dir, name, data) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Yarıda kalırsa sağlam yedeğin yerine bozuk dosya geçmesin
  fs.writeFileSync(path.join(dir, `${name}.yeni`), data, { mode: 0o600 });
  fs.renameSync(path.join(dir, `${name}.yeni`), path.join(dir, name));
  for (const old of listAuto(dir).slice(KEEP)) fs.rmSync(path.join(dir, old), { force: true });
}

function autoBackup() {
  const { on, dir } = loadConfig().autoBackup;
  const name = `vesper-${new Date().toLocaleDateString('sv-SE')}.vesper`;
  if (!on || loadSessions().length === 0) return;
  const wanted = [AUTO_DIR, ...(dir ? [dir] : [])].filter((d) => !fs.existsSync(path.join(d, name)));
  if (!wanted.length) return;
  const data = zlib.gzipSync(JSON.stringify(buildBackup({ keys: false, images: false })));
  autoProblem = '';
  for (const d of wanted) {
    try {
      if (d === dir && !fs.existsSync(d)) throw new Error('Klasör bulunamadı.'); // takılı olmayan disk
      writeAuto(d, name, data);
    } catch (err) {
      autoProblem = `${d}: ${err.message}`;
      console.warn(`Yedek alınamadı: ${autoProblem}`);
    }
  }
}

export function startAutoBackup() {
  const look = () => {
    try {
      autoBackup();
    } catch (err) {
      autoProblem = err.message;
    }
  };
  setTimeout(look, 60_000).unref();
  setInterval(look, 60 * 60_000).unref();
}

const autoStatus = () => ({
  ...loadConfig().autoBackup,
  error: autoProblem,
  list: listAuto().map((name) => ({ name, day: name.slice(7, 17), size: fs.statSync(path.join(AUTO_DIR, name)).size }))
});

const openBackup = (data) => {
  try {
    return JSON.parse(zlib.gunzipSync(data, { maxOutputLength: 1.5e9 }));
  } catch {
    throw new Error('Dosya okunamadı; bozuk ya da Vesper yedeği değil.');
  }
};

/** Yedek mevcut verinin ÜSTÜNE yazmaz, birleştirir; yine de önce bir kopya alınır. */
function restoreBackup(data) {
  if (data?.app !== 'vesper' || data.format !== 1) throw new Error('Bu dosya bir Vesper yedeği değil.');
  const safety = path.join(DATA_DIR, `yedek-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(safety, { recursive: true, mode: 0o700 });
  for (const f of fs.readdirSync(DATA_DIR)) if (f.endsWith('.json')) fs.copyFileSync(path.join(DATA_DIR, f), path.join(safety, f));

  const list = (v) => (Array.isArray(v) ? v : []);
  const union = (mine, theirs, key) => [...mine, ...list(theirs).filter((t) => t?.[key] && !mine.some((m) => m[key] === t[key]))];

  const sessions = new Map(loadSessions().map((s) => [s.id, s]));
  let addedSessions = 0;
  for (const s of list(data.sessions)) {
    if (!s?.id || !Array.isArray(s.turns)) continue;
    const mine = sessions.get(s.id);
    if (!mine) addedSessions++;
    if (!mine || Date.parse(s.updatedAt) > Date.parse(mine.updatedAt)) sessions.set(s.id, s);
  }
  saveSessions([...sessions.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));

  const memories = loadMemories();
  const merged = [...memories, ...list(data.memories).filter((m) => m?.content && !memories.some((x) => x.content === m.content))];
  saveMemories(merged);

  let addedImages = 0;
  const gallery = loadGallery();
  for (const g of list(data.gallery)) {
    if (!IMAGE_RE.test(g?.filename || '') || !g.base64 || gallery.some((x) => x.filename === g.filename)) continue;
    fs.writeFileSync(path.join(OUTPUTS_DIR, g.filename), Buffer.from(g.base64, 'base64'));
    const { base64, ...item } = g;
    gallery.push({ ...item, url: `/outputs/${g.filename}` });
    addedImages++;
  }
  if (addedImages) saveGallery(gallery);

  const mine = loadConfig();
  const from = data.config || {};
  const cloudKeys = { ...mine.cloudKeys };
  for (const [k, v] of Object.entries(from.cloudKeys || {})) if (v && !cloudKeys[k]) cloudKeys[k] = v;
  saveConfig({
    ...mine,
    cloudKeys,
    theme: from.theme || mine.theme,
    uiMode: from.uiMode || mine.uiMode,
    favoriteAiIds: Array.from(new Set([...mine.favoriteAiIds, ...list(from.favoriteAiIds)])),
    macros: from.macros ? union(mine.macros || [], from.macros, 'id') : mine.macros,
    // Zamanlanmış işler yeni bilgisayarda kendiliğinden çalışmaya başlamasın
    schedules: union(mine.schedules, list(from.schedules).map((s) => ({ ...s, enabled: false })), 'id'),
    customTasks: union(mine.customTasks, from.customTasks, 'id'),
    customProviders: union(mine.customProviders, from.customProviders, 'id')
  });
  return { sessions: addedSessions, memories: merged.length - memories.length, images: addedImages, safety };
}

/** Kullanıcı adı, ev klasörü ve bilgisayar adı rapora girmez. */
function redact(text) {
  const user = os.userInfo().username;
  let out = String(text).split(os.homedir()).join('~').split(os.hostname()).join('<bilgisayar>');
  if (user.length > 2) out = out.split(user).join('<kullanıcı>');
  return out.replace(/\b(sk|gsk|xai|AIza)[-\w]{12,}/g, '<anahtar>').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-posta>');
}

async function diagnostics() {
  const disc = await discoverAll(loadConfig(), true);
  const { gpu, ram } = disc.telemetry;
  const lines = [
    `Vesper ${VERSION} ${IS_PACKAGED ? '(paket)' : '(kaynak)'} · Node ${process.version}`,
    `Sistem: ${os.type()} ${os.release()} ${os.arch()} · ${os.cpus()[0]?.model || '?'} · RAM ${ram.totalGb} GB`,
    `Ekran kartı: ${gpu ? `${gpu.name} (${Math.round(gpu.vramTotalMb / 1024)} GB)` : 'bulunamadı'}`,
    '',
    'Bulunan AI’lar:',
    ...disc.providers
      .filter((p) => p.status !== 'needs_key')
      .map((p) => `- ${p.name}: ${p.status}, ${p.modelsCount} model${p.version ? `, ${p.version}` : ''}${p.error || p.setup?.error ? ` | HATA: ${p.error || p.setup.error}` : ''}`),
    '',
    'Abonelik araçları:',
    ...toolReport(),
    ...(trayReport() ? ['', `Durum ikonu açılamadı: ${trayReport()}`] : [])
  ];
  for (const id of SERVICE_IDS) {
    const log = readLogTail(id, 1800);
    if (log) lines.push('', `--- ${id} günlüğü ---`, log);
  }
  try {
    const own = fs.readFileSync(path.join(DATA_DIR, 'logs', 'vesper.log'), 'utf8').slice(-2500);
    if (own) lines.push('', '--- vesper günlüğü ---', own);
  } catch {}
  return redact(lines.join('\n'));
}

const fail = (res, err) => res.status(500).json({ error: err.message });

export function registerSystem(app) {
  app.get('/api/backup', (req, res) => {
    try {
      const body = zlib.gzipSync(JSON.stringify(buildBackup({ keys: req.query.keys === '1', images: req.query.images === '1' })));
      res.setHeader('Content-Disposition', `attachment; filename="vesper-yedek-${new Date().toLocaleDateString('sv-SE')}.vesper"`);
      res.type('application/octet-stream').send(body);
    } catch (err) {
      fail(res, err);
    }
  });
  app.post('/api/restore', express.raw({ type: 'application/octet-stream', limit: '600mb' }), (req, res) => {
    try {
      res.json({ ok: true, ...restoreBackup(openBackup(req.body)) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  app.get('/api/backup/auto', (_req, res) => res.json(autoStatus()));
  app.put('/api/backup/auto', (req, res) => {
    try {
      const cfg = loadConfig();
      const { on, dir } = req.body || {};
      if (dir && !fs.existsSync(dir)) throw new Error('Klasör bulunamadı.');
      saveConfig({ ...cfg, autoBackup: { on: typeof on === 'boolean' ? on : cfg.autoBackup.on, dir: typeof dir === 'string' ? dir : cfg.autoBackup.dir } });
      autoProblem = '';
      autoBackup();
      res.json(autoStatus());
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  app.post('/api/backup/auto/:name/restore', (req, res) => {
    try {
      if (!listAuto().includes(req.params.name)) throw new Error('Yedek bulunamadı.');
      res.json({ ok: true, ...restoreBackup(openBackup(fs.readFileSync(path.join(AUTO_DIR, req.params.name)))) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  app.get('/api/diagnostics', async (_req, res) => {
    try {
      res.json({ text: await diagnostics() });
    } catch (err) {
      fail(res, err);
    }
  });
}
