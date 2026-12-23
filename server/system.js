// Yedekleme/taşıma, güncelleme bildirimi ve tanı raporu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { discoverAll } from './discovery.js';
import { SERVICE_IDS, readLogTail } from './services.js';
import { toolReport } from './setup.js';
import { DATA_DIR, IS_PACKAGED, OUTPUTS_DIR, ROOT_DIR, loadConfig, loadSessions, saveConfig, saveSessions } from './store.js';
import { loadMemories, saveMemories } from './knowledge.js';
import { loadGallery, saveGallery } from './analytics.js';

const pkg = typeof VESPER_PKG !== 'undefined' ? VESPER_PKG : JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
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

export const newer = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).replace(/^v/, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

let updateCache = { repo: '', at: 0, result: null };
async function checkUpdate(repo, force) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) return { configured: false, version: VERSION };
  if (!force && updateCache.repo === repo && Date.now() - updateCache.at < 6 * 3600_000) return updateCache.result;
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Vesper' },
    signal: AbortSignal.timeout(8000)
  }).catch(() => {
    throw new Error('Güncelleme bilgisi alınamadı. İnternet bağlantını denetle.');
  });
  if (r.status === 404) return { configured: true, version: VERSION, available: false, note: 'Bu depoda yayınlanmış sürüm yok.' };
  if (!r.ok) throw new Error(`Güncelleme bilgisi alınamadı (HTTP ${r.status}).`);
  const data = await r.json();
  const result = {
    configured: true,
    version: VERSION,
    latest: String(data.tag_name || '').replace(/^v/, ''),
    available: newer(data.tag_name, VERSION),
    url: /^https:\/\/github\.com\//.test(data.html_url || '') ? data.html_url : `https://github.com/${repo}/releases`,
    notes: String(data.body || '').slice(0, 1200)
  };
  updateCache = { repo, at: Date.now(), result };
  return result;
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
    ...toolReport()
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
      let data;
      try {
        data = JSON.parse(zlib.gunzipSync(req.body, { maxOutputLength: 1.5e9 }));
      } catch {
        throw new Error('Dosya okunamadı; bozuk ya da Vesper yedeği değil.');
      }
      res.json({ ok: true, ...restoreBackup(data) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
  app.get('/api/update', async (req, res) => {
    try {
      res.json(await checkUpdate(loadConfig().updateRepo || pkg.vesper?.updateRepo, req.query.force === '1'));
    } catch (err) {
      res.json({ configured: true, version: VERSION, available: false, note: err.message });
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
