import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, OUTPUTS_DIR, ensureDataDirs } from './store.js';

const ANALYTICS_PATH = path.join(DATA_DIR, 'analytics.json');
const GALLERY_PATH = path.join(DATA_DIR, 'gallery.json');

// --- Analytics & Benchmark History ---

export function loadAnalytics() {
  ensureDataDirs();
  if (!fs.existsSync(ANALYTICS_PATH)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(ANALYTICS_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function recordRunMetric(entry) {
  ensureDataDirs();
  const list = loadAnalytics();
  const durationSec = Math.max(0.05, (entry.durationMs || 0) / 1000);
  const charsPerSec = Number(((entry.chars || 0) / durationSec).toFixed(1));
  const tokensPerSec = entry.tokens ? Number((entry.tokens / durationSec).toFixed(1)) : 0;

  const item = {
    id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    timestamp: new Date().toISOString(),
    aiId: entry.aiId || '',
    provider: entry.provider || 'AI',
    model: entry.model || '',
    taskId: entry.taskId || 'chat',
    mode: entry.mode || 'single',
    isLocal: Boolean(entry.isLocal),
    durationMs: entry.durationMs || 0,
    chars: entry.chars || 0,
    tokens: entry.tokens || 0,
    charsPerSec,
    tokensPerSec,
    ok: entry.ok !== false
  };
  list.unshift(item);
  const trimmed = list.slice(0, 500);
  fs.writeFileSync(ANALYTICS_PATH, JSON.stringify(trimmed, null, 2), 'utf8');
  return item;
}

export function getAnalyticsSummary() {
  const list = loadAnalytics();
  const okRuns = list.filter((r) => r.ok);
  const totalRuns = list.length;
  const localRuns = list.filter((r) => r.isLocal).length;
  const cloudRuns = totalRuns - localRuns;
  const totalChars = okRuns.reduce((a, r) => a + (r.chars || 0), 0);
  const totalTokens = okRuns.reduce((a, r) => a + (r.tokens || 0), 0);
  const avgDurationMs =
    okRuns.length > 0
      ? Math.round(okRuns.reduce((a, r) => a + (r.durationMs || 0), 0) / okRuns.length)
      : 0;

  // Group by aiId
  const byModelMap = new Map();
  for (const r of okRuns) {
    const key = r.aiId || `${r.provider}::${r.model}`;
    const cur = byModelMap.get(key) || {
      aiId: key,
      provider: r.provider,
      model: r.model,
      isLocal: r.isLocal,
      runs: 0,
      totalMs: 0,
      totalChars: 0,
      totalTokens: 0
    };
    cur.runs += 1;
    cur.totalMs += r.durationMs || 0;
    cur.totalChars += r.chars || 0;
    cur.totalTokens += r.tokens || 0;
    byModelMap.set(key, cur);
  }

  const leaderboard = Array.from(byModelMap.values())
    .map((m) => ({
      ...m,
      avgDurationMs: Math.round(m.totalMs / Math.max(1, m.runs)),
      avgCharsPerSec: Number((m.totalChars / Math.max(0.1, m.totalMs / 1000)).toFixed(1)),
      avgTokensPerSec: Number((m.totalTokens / Math.max(0.1, m.totalMs / 1000)).toFixed(1))
    }))
    .sort((a, b) => b.runs - a.runs);

  return {
    totalRuns,
    localRuns,
    cloudRuns,
    totalChars,
    totalTokens,
    avgDurationMs,
    leaderboard,
    recent: list.slice(0, 30)
  };
}

export function clearAnalytics() {
  ensureDataDirs();
  fs.writeFileSync(ANALYTICS_PATH, '[]', 'utf8');
}

// --- ComfyUI Persistent Image Gallery ---

export function loadGallery() {
  ensureDataDirs();
  let items = [];
  if (fs.existsSync(GALLERY_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(GALLERY_PATH, 'utf8'));
      if (Array.isArray(parsed)) items = parsed;
    } catch {}
  }

  // Filter out files that no longer exist on disk & pick up untracked PNGs in OUTPUTS_DIR
  const existingSet = new Set();
  const clean = [];
  for (const it of items) {
    if (it.filename && fs.existsSync(path.join(OUTPUTS_DIR, it.filename))) {
      existingSet.add(it.filename);
      clean.push(it);
    }
  }

  try {
    for (const f of fs.readdirSync(OUTPUTS_DIR)) {
      if (/\.(png|jpg|jpeg|webp)$/i.test(f) && !existingSet.has(f)) {
        const st = fs.statSync(path.join(OUTPUTS_DIR, f));
        clean.push({
          filename: f,
          url: `/outputs/${f}`,
          createdAt: st.mtime.toISOString(),
          meta: { prompt: '', checkpoint: 'ComfyUI' }
        });
      }
    }
  } catch {}

  clean.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return clean;
}

export function saveGallery(items) {
  fs.writeFileSync(GALLERY_PATH, JSON.stringify(items, null, 2), 'utf8');
}

export function addGalleryItem({ filename, url, meta }) {
  ensureDataDirs();
  const list = loadGallery();
  const item = {
    filename,
    url,
    meta: meta || {},
    createdAt: new Date().toISOString()
  };
  const next = [item, ...list.filter((x) => x.filename !== filename)].slice(0, 200);
  fs.writeFileSync(GALLERY_PATH, JSON.stringify(next, null, 2), 'utf8');
  return item;
}

export function deleteGalleryItem(filename) {
  const safe = path.basename(String(filename || ''));
  const filePath = path.join(OUTPUTS_DIR, safe);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
  const list = loadGallery().filter((x) => x.filename !== safe);
  fs.writeFileSync(GALLERY_PATH, JSON.stringify(list, null, 2), 'utf8');
  return true;
}
