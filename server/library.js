// Uygulama içinden Ollama modeli indirme. İndirme sunucuda yürür: pencere kapansa da sürer.
import fs from 'node:fs';
import os from 'node:os';
import { getSystemTelemetry } from './discovery.js';
import { ensureService, isHealthy, serviceStatus, withEffectiveEndpoints } from './services.js';
import { loadConfig } from './store.js';

// Boyutlar registry.ollama.ai manifestlerinden alındı (Aralık 2026).
const LIBRARY = [
  { name: 'gemma3:1b', gb: 0.8, use: 'chat', note: 'En hafif seçenek, eski bilgisayarlarda bile çalışır.' },
  { name: 'qwen3:1.7b', gb: 1.4, use: 'chat', note: 'Hafif, düşünerek yanıtlar.' },
  { name: 'qwen2.5-coder:3b', gb: 1.9, use: 'code', note: 'Küçük kod işleri için hızlı.' },
  { name: 'llama3.2:3b', gb: 2.0, use: 'chat', note: 'Hızlı günlük sohbet.' },
  { name: 'qwen3.5:4b', gb: 3.3, use: 'vision', note: 'Görsel de anlayan küçük genel model.' },
  { name: 'gemma3:4b', gb: 3.4, use: 'vision', note: 'Türkçesi iyi, görsel anlar.' },
  { name: 'qwen2.5:7b', gb: 4.7, use: 'chat', note: 'Dengeli genel model.' },
  { name: 'qwen2.5-coder:7b', gb: 4.7, use: 'code', note: 'Bu boyutta kod için güçlü seçenek.' },
  { name: 'deepseek-r1:8b', gb: 5.2, use: 'think', note: 'Adım adım düşünür; matematik ve mantık.' },
  { name: 'qwen3:8b', gb: 5.2, use: 'think', note: 'Düşünen genel model.' },
  { name: 'gemma4:e4b', gb: 6.6, use: 'vision', note: 'Yeni nesil Gemma, görsel anlar.' },
  { name: 'qwen3.5:9b', gb: 6.6, use: 'vision', note: 'Genel kullanım ve görsel anlama.' },
  { name: 'gemma4:12b', gb: 8.0, use: 'vision', note: 'Orta boy, kaliteli genel model.' },
  { name: 'qwen2.5-coder:14b', gb: 9.0, use: 'code', note: 'Daha büyük projelerde kod.' },
  { name: 'qwen3:14b', gb: 9.3, use: 'think', note: 'Güçlü düşünme.' },
  { name: 'gpt-oss:20b', gb: 13.8, use: 'think', note: 'OpenAI’nin açık modeli.' },
  { name: 'devstral:24b', gb: 14.3, use: 'code', note: 'Ajan gibi kod düzenleme.' },
  { name: 'qwen3-coder:30b', gb: 18.6, use: 'code', note: 'Büyük ekran kartları için kod.' },
  { name: 'qwen3.6:35b', gb: 22.6, use: 'vision', note: 'En kaliteli, 24 GB ekran kartı ister.' }
];
const NAME_RE = /^[a-z0-9][\w.-]*(\/[\w.-]+){0,2}(:[\w.-]+)?$/i;

const pulls = new Map(); // ad → { name, status, done, total, error, finished, controller }
const publicPull = ({ controller, ...p }) => p;
const fullName = (n) => (n.includes(':') ? n : `${n}:latest`);

/** Bağlam ve sistem için ~1.2 GB pay bırakır. */
function fit(gb, vramGb, ramGb) {
  if (vramGb && gb + 1.2 <= vramGb) return 'gpu';
  if (gb + 4 <= ramGb) return vramGb >= gb * 0.5 ? 'mixed' : 'cpu';
  return 'no';
}

function recommend(models) {
  const best = {};
  for (const m of models) {
    const ok = m.fit === 'gpu' || (m.fit === 'cpu' && m.gb <= 3.5);
    if (ok && (!best[m.use] || m.gb > best[m.use].gb)) best[m.use] = m;
  }
  return new Set(Object.values(best).map((m) => m.name));
}

async function freeDiskGb() {
  try {
    const st = await fs.promises.statfs(process.env.OLLAMA_MODELS || os.homedir());
    return Math.round((st.bavail * st.bsize) / 1e9);
  } catch {
    return null;
  }
}

async function ollamaBase() {
  return withEffectiveEndpoints(loadConfig()).endpoints.ollama;
}

async function startPull(name) {
  const pull = { name, status: 'Hazırlanıyor', done: 0, total: 0, error: '', finished: false, controller: new AbortController() };
  pulls.set(name, pull);
  try {
    const base = await ensureService('ollama', { onStatus: (t) => (pull.status = t), signal: pull.controller.signal });
    const res = await fetch(`${base}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: name }),
      signal: pull.controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const layers = new Map();
    let buffer = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const evt = JSON.parse(line);
        if (evt.error) throw new Error(evt.error);
        if (evt.digest && evt.total) layers.set(evt.digest, [evt.completed || 0, evt.total]);
        pull.status = /pulling [0-9a-f]/.test(evt.status) ? 'İndiriliyor' : /verifying/.test(evt.status) ? 'Doğrulanıyor' : evt.status === 'success' ? 'Hazır' : pull.status;
        pull.done = [...layers.values()].reduce((n, [d]) => n + d, 0);
        pull.total = [...layers.values()].reduce((n, [, t]) => n + t, 0);
      }
    }
    if (pull.status !== 'Hazır') throw new Error('İndirme yarıda kesildi. Tekrar denersen kaldığı yerden sürer.');
  } catch (err) {
    pull.error = pull.controller.signal.aborted
      ? 'Durduruldu. Tekrar başlatırsan kaldığı yerden sürer.'
      : /file does not exist|not found/i.test(err.message)
      ? 'Bu adda bir model yok. Adı ollama.com/library sayfasından kontrol et.'
      : /no space/i.test(err.message)
      ? 'Diskte yer kalmadı.'
      : err.message;
  } finally {
    pull.finished = true;
  }
}

export function registerLibrary(app) {
  app.get('/api/library', async (_req, res) => {
    try {
      const base = await ollamaBase();
      const [running, telemetry, disk] = await Promise.all([isHealthy('ollama', base), getSystemTelemetry(), freeDiskGb()]);
      const { installed } = await serviceStatus('ollama', loadConfig(), running);
      const tags = running
        ? await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json()).catch(() => ({ models: [] }))
        : { models: [] };
      const owned = (tags.models || []).map((m) => ({ name: m.name, gb: Math.round(m.size / 1e8) / 10 }));
      const vramGb = (telemetry.gpu?.vramTotalMb || 0) / 1024;
      const models = LIBRARY.map((m) => ({ ...m, fit: fit(m.gb, vramGb, telemetry.ram.totalGb), installed: owned.some((o) => o.name === fullName(m.name)) }));
      const picks = recommend(models);
      res.json({
        ollama: { installed: Boolean(running || installed), running: Boolean(running) },
        gpu: telemetry.gpu ? { name: telemetry.gpu.name, vramGb: Math.round(vramGb * 10) / 10 } : null,
        ramGb: telemetry.ram.totalGb,
        diskGb: disk,
        models: models.map((m) => ({ ...m, recommended: picks.has(m.name) })),
        owned,
        pulls: [...pulls.values()].map(publicPull)
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/library/pulls', (_req, res) => res.json({ pulls: [...pulls.values()].map(publicPull) }));

  app.post('/api/library/pull', (req, res) => {
    const name = String(req.body?.name || '').trim().replace(/^ollama (pull|run) /, '');
    if (!NAME_RE.test(name)) return res.status(400).json({ error: 'Model adı geçersiz. Örnek: qwen2.5:7b' });
    if (pulls.has(name) && !pulls.get(name).finished) return res.json({ ok: true });
    startPull(name);
    res.json({ ok: true });
  });

  app.post('/api/library/cancel', (req, res) => {
    const pull = pulls.get(String(req.body?.name || ''));
    if (pull && !pull.finished) pull.controller.abort();
    else pulls.delete(String(req.body?.name || ''));
    res.json({ ok: true });
  });

  app.post('/api/library/delete', async (req, res) => {
    try {
      const r = await fetch(`${await ollamaBase()}/api/delete`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: String(req.body?.name || '') })
      });
      if (!r.ok) throw new Error(`Silinemedi (HTTP ${r.status})`);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}
