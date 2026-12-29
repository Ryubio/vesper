import { Console } from 'node:console';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import {
  ROOT_DIR,
  DATA_DIR,
  IS_PACKAGED,
  OUTPUTS_DIR,
  ensureDataDirs,
  loadConfig,
  saveConfig,
  getPublicConfig,
  loadSessions,
  upsertSession,
  patchSession,
  deleteSession,
  buildDynamicDefaults,
  resolveApiKey,
  splitEffort
} from './store.js';
import { getAllTasks, findTask } from './tasks.js';
import { DESKTOP_APPS, discoverAll, getSystemTelemetry, CLOUD_CATALOG } from './discovery.js';
import { CLI_CATALOG } from './cli-catalog.js';
import {
  LABELS,
  SERVICE_IDS,
  ensureService,
  findDesktopApp,
  launchDesktopApp,
  readLogTail,
  startServiceSupervisor,
  stopService,
  withEffectiveEndpoints
} from './services.js';
import { registerThreads, threadLost, usableThread } from './threads.js';
import { registerSetup } from './setup.js';
import { registerLimits } from './limits.js';
import { registerConnectors } from './connectors.js';
import { MAX_BYTES, registerDocuments } from './documents.js';
import { BROWSER_LOGIN, cancelLogin, startLogin } from './login.js';
import { execFileAsync, findBin, openAppWindow, openTerminal } from './platform.js';
import { serveFrontend } from './frontend.js';
import { quitVesper, startTray } from './tray.js';
import { refreshLoginPath, registerStartup, userUnit } from './startup.js';
import { askRunning, registerQuick, restoreQuickKey } from './quick.js';
import { errorKind, runSingleAI, freeOllamaVram, freeComfyVram, freeLmStudioVram } from './runners.js';
import { registerChanges } from './changes.js';
import { registerProjects } from './projects.js';
import { registerLibrary } from './library.js';
import { SANDBOX_CSP, isSensitiveLocalPath, registerPreview, servePreview } from './preview.js';
import { registerRuns, runJob } from './runs.js';
import { registerRemote, remoteGuard, remoteRunGuard, isRemote, startRemoteIfEnabled } from './remote.js';
import { VERSION, registerSystem, startAutoBackup } from './system.js';
import { cleanAfterUpdate, newer, registerUpdate } from './update.js';
import { compactHistory, memoPrompt } from './history.js';
import {
  loadMemories,
  addMemory,
  updateMemory,
  deleteMemory,
  getKnowledgeSummary,
  indexKnowledgeSource,
  toggleKnowledgeSource,
  deleteKnowledgeSource,
  shelveDocument,
  searchKnowledge
} from './knowledge.js';
import {
  getAnalyticsSummary,
  clearAnalytics,
  loadGallery,
  deleteGalleryItem
} from './analytics.js';
import { executeScheduleNow, startSchedulerLoop } from './scheduler.js';

ensureDataDirs();

// Paketli sürüm konsol penceresi olmadan çalışır (Windows'ta stdout hiç olmayabilir): günlük dosyaya yazılır.
if (IS_PACKAGED) {
  const logDir = path.join(DATA_DIR, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  globalThis.console = new Console(fs.createWriteStream(path.join(logDir, 'vesper.log')));
}

const app = express();
const PREFERRED_PORT = Number(process.env.PORT) || 4321;
const SHOT = process.argv.includes('--shot'); // ekranın bir yerini sorduran kısayol
const QUICK = SHOT || process.argv.includes('--quick'); // masaüstü kısayolundan çağrıldı
const OPEN_WINDOW = process.argv.includes('--open') || (IS_PACKAGED && !process.argv.includes('--no-open'));

// DNS rebinding koruması: dışarıdaki bir site kendi alan adını 127.0.0.1'e yönlendirip bu API'ye erişemesin.
app.use(remoteGuard);
app.use((req, res, next) => {
  if (isRemote(req) || /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '')) return next();
  res.status(403).send('Yalnızca yerel bağlantılara izin verilir.');
});

const ALLOWED_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
servePreview(app);
app.use(
  cors((req, cb) => {
    const { origin } = req.headers;
    const ok = !origin || origin === `http://${req.headers.host}` || (!isRemote(req) && ALLOWED_ORIGIN_RE.test(origin));
    cb(ok ? null : new Error('CORS: Yalnızca yerel bağlantılara izin verilir.'), { origin: ok });
  })
);
app.use(express.json({ limit: '60mb' }));
app.use('/api/run', remoteRunGuard);
app.use('/outputs', express.static(OUTPUTS_DIR));

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'Vesper', version: VERSION, time: new Date().toISOString() });
});

// Serve local files linked from AI responses (e.g. HTML games, reports, code files)
app.get('/api/local-file', (req, res) => {
  try {
    let rawPath = String(req.query.path || '').trim();
    if (!rawPath) return res.status(400).send('Dosya yolu belirtilmedi.');
    rawPath = rawPath.replace(/^file:\/\//i, '');
    const hashIdx = rawPath.indexOf('#');
    if (hashIdx !== -1) rawPath = rawPath.slice(0, hashIdx);
    try {
      rawPath = decodeURIComponent(rawPath);
    } catch {}
    // Handle Windows-style /C:/... if ever passed
    if (process.platform === 'win32' && /^\/[a-zA-Z]:\//.test(rawPath)) {
      rawPath = rawPath.slice(1);
    }

    const config = loadConfig();
    const candidates = path.isAbsolute(rawPath)
      ? [rawPath]
      : [
          path.resolve(config.defaultWorkDir || ROOT_DIR, rawPath),
          path.resolve(ROOT_DIR, rawPath),
          path.resolve(os.homedir(), rawPath)
        ];

    const resolved = candidates.find((p) => {
      try {
        return fs.existsSync(p) && fs.statSync(p).isFile();
      } catch {
        return false;
      }
    });

    if (!resolved) {
      return res.status(404).send(`Dosya bulunamadı: ${rawPath}`);
    }
    if (isSensitiveLocalPath(resolved)) {
      return res.status(403).send('Güvenlik nedeniyle hassas sistem/kimlik dosyalarına erişim engellendi.');
    }
    // AI'ın yazdığı HTML Vesper'ın kendi adresinden açılıyor; yalıtılmazsa içindeki betik bütün API'yi kullanabilir.
    res.setHeader('Content-Security-Policy', SANDBOX_CSP);
    return res.sendFile(resolved, { dotfiles: 'allow' });
  } catch (err) {
    return res.status(500).send(`Dosya açılamadı: ${err.message}`);
  }
});

// Full PC AI Discovery
app.get('/api/discovery', async (req, res) => {
  try {
    const config = loadConfig();
    const force = req.query.force === '1' || req.query.force === 'true';
    const result = await discoverAll(config, force);
    const dynamic = buildDynamicDefaults(result.models);
    const validSavedFavs = (config.favoriteAiIds || []).filter((id) =>
      result.models.some((m) => m.id === splitEffort(id).id)
    );
    const effectiveFavs = validSavedFavs.length > 0 ? validSavedFavs : dynamic.favoriteAiIds;
    const effectiveMacros = Array.isArray(config.macros) ? config.macros : dynamic.macros;
    res.json({
      ...result,
      theme: config.theme,
      uiMode: config.uiMode,
      limitFallback: config.limitFallback,
      connectorsOn: config.connectors.on.length,
      version: VERSION,
      packaged: IS_PACKAGED,
      tasks: getAllTasks(config),
      defaultWorkDir: config.defaultWorkDir,
      routerAiId: config.routerAiId,
      autoVramHandoff: config.autoVramHandoff,
      favoriteAiIds: effectiveFavs,
      macros: effectiveMacros,
      schedules: config.schedules || [],
      memoryCount: loadMemories().filter((m) => m.enabled).length,
      knowledgeCount: getKnowledgeSummary().sources.filter((s) => s.enabled).length,
      galleryCount: loadGallery().length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Fast hardware telemetry
app.get('/api/telemetry', async (_req, res) => {
  try {
    res.json(await getSystemTelemetry());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Yerel servisleri aç / kapat (Ollama, LM Studio, ComfyUI, A1111)
app.post('/api/services/:id/:action', async (req, res, next) => {
  const { id, action } = req.params;
  if (!SERVICE_IDS.includes(id) || !['start', 'stop'].includes(action)) return next();
  try {
    if (action === 'stop') {
      await stopService(id);
      return res.json({ ok: true, output: `${LABELS[id]} durduruldu.` });
    }
    const url = await ensureService(id);
    res.json({ ok: true, output: `${LABELS[id]} hazır (${new URL(url).port}).` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/services/:id/log', (req, res) => {
  if (!SERVICE_IDS.includes(req.params.id)) return res.status(404).json({ error: 'Bilinmeyen servis.' });
  res.json({ log: readLogTail(req.params.id) });
});

app.put('/api/services/:id/autostart', (req, res) => {
  if (!SERVICE_IDS.includes(req.params.id)) return res.status(404).json({ error: 'Bilinmeyen servis.' });
  const cfg = loadConfig();
  cfg.autoStart[req.params.id] = Boolean(req.body?.enabled);
  saveConfig(cfg);
  res.json({ ok: true, autoStart: cfg.autoStart });
});

// Kurulu masaüstü uygulamasını aç (Jan, GPT4All...)
app.post('/api/apps/:id/launch', (req, res) => {
  const def = DESKTOP_APPS.find((a) => `app-${a.id}` === req.params.id);
  const location = def && findDesktopApp(def);
  if (!location) return res.status(404).json({ error: 'Uygulama bulunamadı.' });
  launchDesktopApp(location);
  res.json({ ok: true, output: `${def.name} açılıyor.` });
});

registerThreads(app);
registerSetup(app);
registerLimits(app);
registerConnectors(app);
registerDocuments(app);

// Hesap girişi: aracın kendi girişi tarayıcıda (gerekirse terminalde) açılır. Vesper şifre görmez.
app.post('/api/providers/:id/login', (req, res) => {
  const logins = {
    'claude-cli': { bins: ['claude'], login: ['auth', 'login'] },
    'antigravity-cli': { bins: ['agy'], login: ['login'] },
    ...Object.fromEntries(CLI_CATALOG.map((d) => [d.id, d]))
  };
  const def = logins[req.params.id];
  const bin = def && findBin(...def.bins);
  if (!bin) return res.status(404).json({ error: 'Program bulunamadı.' });
  if (BROWSER_LOGIN.has(req.params.id) && !req.body?.terminal) {
    startLogin(req.params.id, bin, def.login);
    return res.json({ ok: true, output: 'Tarayıcıda açılan sayfada izin ver, Vesper kendiliğinden bağlanır.' });
  }
  cancelLogin(req.params.id);
  if (!openTerminal(bin, def.login)) {
    return res.status(500).json({ error: `Terminal açılamadı. Elle çalıştırın: ${[def.bins[0], ...def.login].join(' ')}` });
  }
  res.json({ ok: true, output: 'Giriş ekranı terminalde açıldı. Bitince "Yeniden tara"ya basın.' });
});

// Pencere kapansa da Vesper arka planda sürer; arayüzden ve üst çubuk ikonundan tamamen kapatılabilsin.
app.post('/api/shutdown', (_req, res) => {
  res.json({ ok: true });
  setTimeout(quitVesper, 300);
});

app.post('/api/services/ollama/unload', async (req, res) => {
  const { model } = req.body || {};
  if (!model) return res.status(400).json({ error: 'Model adı gerekli.' });
  const config = withEffectiveEndpoints(loadConfig());
  try {
    const r = await fetch(`${config.endpoints.ollama}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 })
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    res.json({ ok: true, model });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1-Click Full VRAM Cleanup across Ollama, ComfyUI, and LM Studio
app.post('/api/services/vram/cleanup', async (_req, res) => {
  try {
    const config = withEffectiveEndpoints(loadConfig());
    const before = await getSystemTelemetry();
    const [unloadedOllama, freedComfy, freedLm] = await Promise.all([
      freeOllamaVram(config),
      freeComfyVram(config),
      freeLmStudioVram()
    ]);
    await new Promise((r) => setTimeout(r, 600));
    const after = await getSystemTelemetry();
    res.json({
      ok: true,
      unloadedOllama,
      freedComfy,
      freedLm,
      beforeGpu: before.gpu,
      afterGpu: after.gpu
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Favorites Quick Update
app.put('/api/favorites', (req, res) => {
  const { favoriteAiIds } = req.body || {};
  if (!Array.isArray(favoriteAiIds)) return res.status(400).json({ error: 'Liste gerekli.' });
  const cfg = loadConfig();
  cfg.favoriteAiIds = favoriteAiIds.slice(0, 24);
  saveConfig(cfg);
  res.json({ ok: true, favoriteAiIds: cfg.favoriteAiIds });
});

// Shared Memory CRUD
app.get('/api/memory', (_req, res) => {
  res.json({ memories: loadMemories() });
});

app.post('/api/memory', (req, res) => {
  const { content, category, enabled } = req.body || {};
  if (!content?.trim()) return res.status(400).json({ error: 'Hafıza içeriği boş olamaz.' });
  res.json({ ok: true, memory: addMemory({ content, category, enabled: enabled !== false }) });
});

app.put('/api/memory/:id', (req, res) => {
  const updated = updateMemory(req.params.id, req.body || {});
  res.json({ ok: true, memory: updated });
});

app.delete('/api/memory/:id', (req, res) => {
  deleteMemory(req.params.id);
  res.json({ ok: true });
});

// Local Knowledge Base / RAG (Obsidian, Project Docs)
app.get('/api/knowledge', (_req, res) => {
  res.json(getKnowledgeSummary());
});

app.post('/api/knowledge/index', (req, res) => {
  try {
    const { path: targetPath, label } = req.body || {};
    if (!targetPath?.trim()) return res.status(400).json({ error: 'Klasör veya dosya yolu gerekli.' });
    const source = indexKnowledgeSource({ targetPath, label });
    res.json({ ok: true, source, summary: getKnowledgeSummary() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/knowledge/upload', express.raw({ type: () => true, limit: MAX_BYTES }), (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Error('Dosya boş.');
    const source = shelveDocument(String(req.query.name || ''), req.body);
    res.json({ ok: true, source, summary: getKnowledgeSummary() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/knowledge/:id', (req, res) => {
  const source = toggleKnowledgeSource(req.params.id, req.body?.enabled);
  res.json({ ok: true, source });
});

app.delete('/api/knowledge/:id', (req, res) => {
  deleteKnowledgeSource(req.params.id);
  res.json({ ok: true, summary: getKnowledgeSummary() });
});

app.post('/api/knowledge/search', (req, res) => {
  const { query, topK } = req.body || {};
  res.json({ hits: searchKnowledge(query || '', Number(topK) || 6) });
});

// ComfyUI Gallery
app.get('/api/gallery', (_req, res) => {
  res.json({ items: loadGallery() });
});

app.delete('/api/gallery/:filename', (req, res) => {
  deleteGalleryItem(req.params.filename);
  res.json({ ok: true });
});

// Usage & Speed Analytics
app.get('/api/analytics', (_req, res) => {
  res.json(getAnalyticsSummary());
});

app.delete('/api/analytics', (_req, res) => {
  clearAnalytics();
  res.json({ ok: true });
});

// Saved Macros CRUD
app.get('/api/macros', (_req, res) => {
  res.json({ macros: loadConfig().macros || [] });
});

app.post('/api/macros', (req, res) => {
  const cfg = loadConfig();
  const body = req.body || {};
  // Hazır makrolar henüz kaydedilmemişse yeni makro onları silmesin.
  if (!Array.isArray(cfg.macros)) cfg.macros = Array.isArray(body.existing) ? body.existing : [];
  const macro = {
    id: body.id || `macro-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    name: String(body.name || 'Yeni şablon').trim(),
    description: String(body.description || '').trim(),
    icon: body.icon || 'Sparkles',
    color: body.color || 'violet',
    mode: body.mode || 'single',
    aiIds: Array.isArray(body.aiIds) ? body.aiIds : [],
    taskId: body.taskId || 'chat',
    promptTemplate: String(body.promptTemplate || ''),
    workDir: String(body.workDir || ''),
    useMemory: Boolean(body.useMemory),
    useKnowledge: Boolean(body.useKnowledge),
    pipelineSteps: Array.isArray(body.pipelineSteps) ? body.pipelineSteps : []
  };
  cfg.macros = [macro, ...(cfg.macros || []).filter((m) => m.id !== macro.id)];
  saveConfig(cfg);
  res.json({ ok: true, macro, macros: cfg.macros });
});

app.delete('/api/macros/:id', (req, res) => {
  const cfg = loadConfig();
  const base = Array.isArray(cfg.macros) ? cfg.macros : Array.isArray(req.body?.existing) ? req.body.existing : [];
  cfg.macros = base.filter((m) => m.id !== req.params.id);
  saveConfig(cfg);
  res.json({ ok: true, macros: cfg.macros });
});

// Scheduled Automations CRUD + Run Now
app.get('/api/schedules', (_req, res) => {
  res.json({ schedules: loadConfig().schedules || [] });
});

app.post('/api/schedules', (req, res) => {
  const cfg = loadConfig();
  const body = req.body || {};
  const sched = {
    id: body.id || `sched-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    name: String(body.name || 'Zamanlı Görev').trim(),
    aiId: String(body.aiId || ''),
    taskId: String(body.taskId || 'chat'),
    prompt: String(body.prompt || '').trim(),
    scheduleType: body.scheduleType === 'daily' ? 'daily' : 'interval',
    intervalMinutes: Math.max(5, Number(body.intervalMinutes) || 60),
    dailyTime: String(body.dailyTime || '09:00'),
    enabled: body.enabled !== false,
    useMemory: Boolean(body.useMemory),
    useKnowledge: Boolean(body.useKnowledge),
    workDir: String(body.workDir || cfg.defaultWorkDir),
    lastRunAt: body.lastRunAt || null,
    lastStatus: body.lastStatus || null,
    lastPreview: body.lastPreview || ''
  };
  if (!sched.aiId || !sched.prompt) {
    return res.status(400).json({ error: 'AI ve görev metni gerekli.' });
  }
  cfg.schedules = [sched, ...(cfg.schedules || []).filter((s) => s.id !== sched.id)];
  saveConfig(cfg);
  res.json({ ok: true, schedule: sched, schedules: cfg.schedules });
});

app.put('/api/schedules/:id', (req, res) => {
  const cfg = loadConfig();
  cfg.schedules = (cfg.schedules || []).map((s) =>
    s.id === req.params.id ? { ...s, ...(req.body || {}) } : s
  );
  saveConfig(cfg);
  res.json({ ok: true, schedules: cfg.schedules });
});

app.delete('/api/schedules/:id', (req, res) => {
  const cfg = loadConfig();
  cfg.schedules = (cfg.schedules || []).filter((s) => s.id !== req.params.id);
  saveConfig(cfg);
  res.json({ ok: true, schedules: cfg.schedules });
});

app.post('/api/schedules/:id/run', async (req, res) => {
  try {
    const result = await executeScheduleNow(req.params.id);
    res.json({ ...result, schedules: loadConfig().schedules || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Config & Cloud Keys Management
app.get('/api/config', (_req, res) => {
  res.json(getPublicConfig());
});

app.put('/api/config', (req, res) => {
  try {
    const current = loadConfig();
    const body = req.body || {};

    const next = {
      ...current,
      endpoints: { ...current.endpoints, ...(body.endpoints || {}) },
      defaultWorkDir: body.defaultWorkDir || current.defaultWorkDir,
      routerAiId: typeof body.routerAiId === 'string' ? body.routerAiId : current.routerAiId,
      autoVramHandoff:
        typeof body.autoVramHandoff === 'boolean' ? body.autoVramHandoff : current.autoVramHandoff,
      autoStart: { ...current.autoStart, ...(body.autoStart || {}) },
      comfyuiDir: typeof body.comfyuiDir === 'string' ? body.comfyuiDir.trim() : current.comfyuiDir,
      comfyuiArgs: typeof body.comfyuiArgs === 'string' ? body.comfyuiArgs.trim() : current.comfyuiArgs,
      theme: body.theme && typeof body.theme === 'object' ? body.theme : current.theme,
      uiMode: ['simple', 'full'].includes(body.uiMode) ? body.uiMode : current.uiMode,
      limitFallback: ['ask', 'auto'].includes(body.limitFallback) ? body.limitFallback : current.limitFallback,
      updateRepo: typeof body.updateRepo === 'string' ? body.updateRepo.trim() : current.updateRepo
    };

    if (body.cloudKeys && typeof body.cloudKeys === 'object') {
      next.cloudKeys = { ...current.cloudKeys };
      for (const [k, v] of Object.entries(body.cloudKeys)) {
        if (typeof v === 'string') {
          if (v === '__CLEAR__') {
            next.cloudKeys[k] = '';
          } else if (v.trim() !== '') {
            next.cloudKeys[k] = v.trim();
          }
        }
      }
    }

    if (Array.isArray(body.customProviders)) {
      next.customProviders = body.customProviders.map((cp) => {
        const existing = current.customProviders.find((e) => e.id === cp.id);
        return {
          id: cp.id || crypto.randomBytes(4).toString('hex'),
          name: String(cp.name || 'Özel AI').trim(),
          baseUrl: String(cp.baseUrl || '').trim(),
          apiKey:
            cp.apiKey === '__CLEAR__'
              ? ''
              : typeof cp.apiKey === 'string' && cp.apiKey.trim()
              ? cp.apiKey.trim()
              : existing?.apiKey || '',
          models: Array.isArray(cp.models)
            ? cp.models.map((m) => String(m).trim()).filter(Boolean)
            : String(cp.models || '')
                .split(',')
                .map((m) => m.trim())
                .filter(Boolean)
        };
      });
    }

    if (Array.isArray(body.customTasks)) {
      next.customTasks = body.customTasks.map((t) => ({
        id: t.id || `custom-${crypto.randomBytes(4).toString('hex')}`,
        label: String(t.label || 'Özel Görev').trim(),
        shortLabel: String(t.shortLabel || t.label || 'Özel').trim().slice(0, 14),
        icon: t.icon || 'Sparkles',
        color: t.color || 'violet',
        description: String(t.description || '').trim(),
        systemPrompt: String(t.systemPrompt || '').trim(),
        modeHint: 'text'
      }));
    }

    saveConfig(next);
    res.json({ ok: true, config: getPublicConfig() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Test Cloud API or Custom Endpoint and fetch available models
app.post('/api/providers/test', async (req, res) => {
  const { providerId, baseUrl, apiKey } = req.body || {};
  const config = loadConfig();
  const effectiveKey =
    apiKey && apiKey.trim()
      ? apiKey.trim()
      : resolveApiKey(config, providerId) || config.customProviders.find((p) => p.id === providerId)?.apiKey || '';
  const targetBase = (baseUrl || CLOUD_CATALOG[providerId]?.baseUrl || '').replace(/\/+$/, '');

  try {
    if (providerId === 'gemini') {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(effectiveKey)}`,
        { signal: AbortSignal.timeout(6000) }
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      const models = (data.models || []).slice(0, 12).map((m) => m.name.replace(/^models\//, ''));
      return res.json({ ok: true, models });
    }
    if (providerId === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/models', {
        headers: { 'x-api-key': effectiveKey, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(6000)
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      const models = (data.data || []).slice(0, 12).map((m) => m.id);
      return res.json({ ok: true, models });
    }
    const headers = effectiveKey ? { Authorization: `Bearer ${effectiveKey}` } : {};
    const r = await fetch(`${targetBase}/models`, { headers, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    const models = (data.data || []).slice(0, 20).map((m) => m.id);
    return res.json({ ok: true, models });
  } catch (err) {
    res.status(400).json({ ok: false, error: `Bağlantı başarısız: ${err.message}` });
  }
});

// Safe Directory Browser (for selecting workspace folder for Claude Code / Aider)
app.get('/api/fs/list', (req, res) => {
  try {
    const home = os.homedir();
    const requested = req.query.path ? path.resolve(String(req.query.path)) : home;
    if (!fs.existsSync(requested) || !fs.statSync(requested).isDirectory()) {
      return res.status(400).json({ error: 'Geçerli bir klasör değil.' });
    }
    const entries = fs
      .readdirSync(requested, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
      .slice(0, 100)
      .map((e) => ({
        name: e.name,
        path: path.join(requested, e.name)
      }));

    res.json({
      current: requested,
      parent: path.dirname(requested) !== requested ? path.dirname(requested) : null,
      home,
      entries
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Persistent Sessions
app.get('/api/sessions', (_req, res) => {
  res.json({ sessions: loadSessions() });
});

app.post('/api/sessions', (req, res) => {
  try {
    const session = req.body;
    if (!session?.id) return res.status(400).json({ error: 'Oturum ID gerekli.' });
    const saved = upsertSession(session);
    res.json({ ok: true, session: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/sessions/:id', (req, res) => {
  const session = patchSession(req.params.id, req.body || {});
  if (!session) return res.status(404).json({ error: 'Sohbet bulunamadı.' });
  res.json({ ok: true });
});

app.delete('/api/sessions/:id', (req, res) => {
  deleteSession(req.params.id);
  res.json({ ok: true });
});

// Smart AI Router Suggestion ("Hangi AI bakmalı, ne yapmalı?" önerisi)
app.post('/api/route-suggest', async (req, res) => {
  try {
    const { prompt, routerAiId } = req.body || {};
    if (!prompt?.trim()) return res.status(400).json({ error: 'Prompt boş olamaz.' });
    const config = loadConfig();
    const disc = await discoverAll(config, false);
    const onlineModels = disc.models.filter((m) => m.status === 'online');
    const tasks = getAllTasks(config);

    // Heuristic baseline (always instant and reliable)
    const lower = prompt.toLowerCase();
    const isImageReq =
      /(çiz|görsel|resim|fotoğraf|illüstrasyon|anime|poster|logo|wallpaper|kapak|render|draw|image|generate.*picture)/i.test(
        lower
      );
    const isAnimeReq = /(anime|manga|waifu|chibi|cel.?shad|2d karakter)/i.test(lower);
    const isAgentReq =
      /(klasör|proje.*düzenle|dosya.*oluştur|dosyaları.*incele|repo|git |kodları.*düzelt|refactor.*project)/i.test(
        lower
      );
    const isCodeReq =
      /(kod|script|python|javascript|typescript|react|css|html|sql|godot|gdscript|c#|fonksiyon|bug|hata|api|algorithm)/i.test(
        lower
      );
    const isTranslateReq = /(çevir|translate|ingilizceye|türkçeye|redaksiyon)/i.test(lower);
    const isSummarizeReq = /(özetle|özet çıkar|analiz et|madde madde|summarize)/i.test(lower);

    const isImageModel = (m) => m.category === 'image' || m.capabilities?.includes('image');
    const isTextModel = (m) => !isImageModel(m);
    const isLocalText = (m) => m.category === 'local' && isTextModel(m);

    let fallbackAi =
      onlineModels.find((m) => (m.category === 'cloud-cli' || m.category === 'cloud') && isTextModel(m)) ||
      onlineModels.find((m) => isLocalText(m) && !/coder/i.test(m.modelKey)) ||
      onlineModels.find((m) => isTextModel(m)) ||
      onlineModels[0];
    let fallbackTask = 'chat';
    let fallbackReason = 'Genel soru ve sohbet için bu PC’deki en dengeli model seçildi.';
    let suggestedPipeline = null;

    if (isImageReq) {
      const imgModel =
        disc.models.find((m) => isImageModel(m) && (isAnimeReq ? /anime|animag|pony|waifu/i.test(m.modelKey) : !/anime|animag|pony|waifu/i.test(m.modelKey))) ||
        disc.models.find((m) => isImageModel(m));
      if (imgModel) {
        fallbackAi = imgModel;
        fallbackTask = 'image';
        const stoppedNote = imgModel.status !== 'online' ? ' (Sunucu kapalı — çalıştırınca otomatik açılır)' : '';
        fallbackReason = isAnimeReq
          ? `Anime/illüstrasyon isteği algılandı → ${imgModel.displayName} seçildi.${stoppedNote}`
          : `Görsel üretim isteği algılandı → ${imgModel.displayName} seçildi.${stoppedNote}`;
        const promptLlm =
          onlineModels.find((m) => isLocalText(m) && !/coder/i.test(m.modelKey)) ||
          onlineModels.find((m) => isTextModel(m));
        if (promptLlm) {
          suggestedPipeline = [
            { aiId: promptLlm.id, taskId: 'sdxl-prompt', note: 'Promptu İngilizce görsel üretim formatına çevir' },
            { aiId: imgModel.id, taskId: 'image', note: `${imgModel.providerName} ile görseli üret` }
          ];
        }
      }
    } else if (isAgentReq) {
      fallbackAi =
        onlineModels.find((m) => m.capabilities?.includes('agent')) ||
        fallbackAi;
      fallbackTask = 'agent';
      fallbackReason = 'Proje/dosya üzerinde doğrudan işlem algılandı → Agent yetkili AI seçildi.';
    } else if (isCodeReq) {
      fallbackAi =
        onlineModels.find((m) => isTextModel(m) && (/coder|code|codestral|deepseek/i.test(m.modelKey) || m.tags?.includes('Kod Uzmanı'))) ||
        onlineModels.find((m) => (m.category === 'cloud-cli' || m.category === 'cloud') && isTextModel(m)) ||
        fallbackAi;
      fallbackTask = /(hata|bug|debug|fix|çalışmıyor|incele)/i.test(lower) ? 'debug' : 'code';
      fallbackReason = 'Kodlama / teknik analiz isteği algılandı → Bu PC’deki en uygun kod modeli seçildi.';
    } else if (isTranslateReq) {
      fallbackTask = 'translate';
      fallbackReason = 'Çeviri / metin düzenleme isteği algılandı.';
    } else if (isSummarizeReq) {
      fallbackTask = 'summarize';
      fallbackReason = 'Özetleme / analiz isteği algılandı.';
    }

    // Optional fast LLM refinement if a fast local Ollama model is online (and user asked)
    const fastRouterId =
      routerAiId ||
      config.routerAiId ||
      onlineModels.find((m) => m.providerId === 'ollama' && m.inVram)?.id;

    if (fastRouterId && onlineModels.some((m) => m.id === splitEffort(fastRouterId).id && m.category !== 'image')) {
      try {
        const routableModels = disc.models.filter((m) => m.status === 'online' || m.status === 'stopped');
        const modelMenu = routableModels
          .map((m) => `- ${m.id} (${m.displayName} | ${m.providerName} | durum: ${m.status} | yetenekler: ${m.capabilities.join(',')})`)
          .join('\n');
        const taskMenu = tasks.map((t) => `- ${t.id}: ${t.label}`).join('\n');

        let rawOut = '';
        await runSingleAI({
          config,
          aiId: fastRouterId,
          prompt: `Kullanıcı isteği: "${prompt}"\n\nMevcut AI modelleri:\n${modelMenu}\n\nGörev profilleri:\n${taskMenu}\n\nKurallar: Görsel/çizim isteği ise mutlaka yeteneklerinde "image" olan bir comfyui modeli ve taskId="image" seç. Sadece geçerli JSON döndür: {"aiId":"...","taskId":"...","reason":"Kısa Türkçe açıklama (tek cümle)"}`,
          history: [],
          task: {
            id: 'router',
            systemPrompt:
              'Sen bir AI yönlendiricisisin. Verilen listeden en uygun aiId ve taskId seçimini yapıp YALNIZCA tek bir JSON objesi döndür.'
          },
          options: { temperature: 0.1, maxTokens: 200 },
          signal: AbortSignal.timeout(8000),
          onEvent: (e) => {
            if (e.type === 'token') rawOut += e.delta;
          }
        });

        const jsonMatch = rawOut.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          const validAi = routableModels.find((m) => m.id === parsed.aiId);
          const validTask = tasks.find((t) => t.id === parsed.taskId);
          const imageMismatch = (validTask?.id === 'image') !== (validAi?.category === 'image');
          if (validAi && validTask && !imageMismatch) {
            return res.json({
              recommendedAiId: validAi.id,
              recommendedTaskId: validTask.id,
              reason: parsed.reason || fallbackReason,
              suggestedPipeline,
              routedBy: fastRouterId
            });
          }
        }
      } catch {
        // Silently fall back to instant heuristic
      }
    }

    res.json({
      recommendedAiId: fallbackAi?.id || '',
      recommendedTaskId: fallbackTask,
      reason: fallbackReason,
      suggestedPipeline,
      routedBy: 'heuristic'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Uzun geçmişi sığdırır; özet yenilendiyse arayüze saklaması için geri yollar. */
async function withHistory({ body, aiIds, config, signal, emit }) {
  const { history, memoText, memo } = await compactHistory({
    history: body.history,
    memo: body.memo,
    aiIds,
    config,
    signal,
    onStatus: (text) => emit({ type: 'status', text })
  });
  if (memo) emit({ type: 'memo', memo });
  return { history, options: { ...(body.options || {}), memoText: memoPrompt(memoText) } };
}

const failure = (err, extra = {}) => ({ type: 'error', message: err.message || 'Bilinmeyen hata', kind: errorKind(err.message), ...extra });

// 1. Single AI Streaming Execution
app.post('/api/run/single', (req, res) =>
  runJob(req, res, async ({ signal, emit }) => {
    const { aiId, taskId = 'chat', prompt } = req.body;
    const config = loadConfig();
    try {
      const keepThread = Boolean(req.body.keepThread);
      const run = async (body, extra) => {
        const { history, options } = await withHistory({ body, aiIds: [aiId], config, signal, emit: extra.resumeId ? (e) => e.type !== 'memo' && emit(e) : emit });
        await runSingleAI({ config, aiId, prompt, history, task: findTask(config, taskId), options: { ...options, ...extra }, signal, onEvent: emit });
      };
      const thread = keepThread && usableThread(req.body.thread, req.body.history, req.body.options?.workDir || config.defaultWorkDir);
      if (thread) {
        try {
          return await run({ ...req.body, history: thread.missed, memo: undefined }, { keepThread, resumeId: thread.id });
        } catch (err) {
          if (signal.aborted || !threadLost(err.message)) throw err;
          emit({ type: 'status', text: 'Önceki sohbet bulunamadı, geçmiş yeniden aktarılıyor...' });
        }
      }
      try {
        await run(req.body, { keepThread });
      } catch (err) {
        // Eski araç sürümü sohbet saklama seçeneğini tanımıyorsa eskisi gibi çalış
        if (!keepThread || signal.aborted || !threadLost(err.message)) throw err;
        await run(req.body, { keepThread: false });
      }
    } catch (err) {
      if (!signal.aborted) emit(failure(err));
    }
  })
);

// 2. Parallel Multi-AI Comparison ("Çoklu / Karşılaştır")
app.post('/api/run/compare', (req, res) =>
  runJob(req, res, async ({ signal, emit }) => {
    const { targets = [], prompt } = req.body;
    if (!Array.isArray(targets) || targets.length === 0) throw new Error('En az bir AI seçmelisiniz.');
    const config = loadConfig();
    const first = targets[0].targetKey || targets[0].aiId;
    const { history, options } = await withHistory({
      body: req.body, aiIds: targets.map((t) => t.aiId), config, signal,
      emit: (evt) => emit({ ...evt, targetKey: first })
    });
    await Promise.all(
      targets.map(async (target) => {
        const targetKey = target.targetKey || target.aiId;
        try {
          await runSingleAI({
            config,
            aiId: target.aiId,
            prompt,
            history,
            task: findTask(config, target.taskId || 'chat'),
            // Aynı klasörde aynı anda birden çok AI dosya değiştirmesin
            options: { ...options, ...(target.options || {}), permissionMode: 'plan' },
            signal,
            onEvent: (evt) => emit({ ...evt, targetKey, aiId: target.aiId })
          });
        } catch (err) {
          if (!signal.aborted) emit(failure(err, { targetKey, aiId: target.aiId }));
        }
      })
    );
    emit({ type: 'all_done' });
  })
);

// 3. Multi-AI Sequential Pipeline ("Zincir / Görev Akışı")
app.post('/api/run/pipeline', (req, res) =>
  runJob(req, res, async ({ signal, emit }) => {
    const { steps = [], prompt } = req.body;
    if (!Array.isArray(steps) || steps.length === 0) throw new Error('Sırayla çalışmak için en az bir adım ekle.');
    const config = loadConfig();
    const firstId = steps[0].id || 'step-0';
    const { history, options } = await withHistory({
      body: req.body, aiIds: [steps[0].aiId], config, signal,
      emit: (evt) => emit({ ...evt, stepId: firstId })
    });
    let prevOutput = prompt;

    for (let i = 0; i < steps.length; i++) {
      if (signal.aborted) break;
      const step = steps[i];
      const stepId = step.id || `step-${i}`;
      const task = findTask(config, step.taskId || 'chat');

      let stepPrompt;
      if (i === 0) {
        stepPrompt = step.instruction ? `${step.instruction}\n\nKullanıcı Girdisi:\n${prompt}` : prompt;
      } else if (step.instruction && step.instruction.includes('{{prev}}')) {
        stepPrompt = step.instruction.replaceAll('{{prev}}', prevOutput).replaceAll('{{input}}', prompt);
      } else if (step.aiId?.startsWith('comfyui::') || step.aiId?.startsWith('a1111::')) {
        // When handing off to ComfyUI/A1111, pass the previous step output cleanly as the visual prompt
        stepPrompt = step.instruction ? `${step.instruction}, ${prevOutput}` : prevOutput;
      } else {
        stepPrompt = `${step.instruction || 'Önceki adımın çıktısını kendi görev profiline göre işle ve geliştir.'}\n\n--- İlk İstek ---\n${prompt}\n\n--- Önceki Adım Çıktısı ---\n${prevOutput}`;
      }

      emit({ type: 'step_start', stepIndex: i, stepId, aiId: step.aiId, taskId: task.id });
      try {
        const result = await runSingleAI({
          config,
          aiId: step.aiId,
          prompt: stepPrompt,
          history: i === 0 ? history : [],
          task,
          options: { ...options, ...(step.options || {}), ...(options.changeId ? { changeId: `${options.changeId}-${i}` } : {}) },
          signal,
          onEvent: (evt) => emit({ ...evt, stepIndex: i, stepId, aiId: step.aiId })
        });
        prevOutput = result?.text || prevOutput;
        emit({ type: 'step_done', stepIndex: i, stepId });
      } catch (err) {
        if (!signal.aborted) emit(failure(err, { stepIndex: i, stepId, aiId: step.aiId }));
        break;
      }
    }
    emit({ type: 'pipeline_done' });
  })
);

// 4. AI Judge / Jury Synthesis ("Hakem Modu" — compares & synthesizes multi-AI responses!)
app.post('/api/run/judge', (req, res) =>
  runJob(req, res, async ({ signal, emit }) => {
    const { judgeAiId, prompt, responses = [], options = {} } = req.body;
    if (!judgeAiId || !Array.isArray(responses) || responses.length < 2) {
      throw new Error('Hakem sentezi için en az 2 AI yanıtı ve 1 Hakem AI gerekli.');
    }
    const formattedCandidates = responses
      .map((r, i) => `### Aday ${i + 1}: ${r.aiLabel} (${r.providerName || 'AI'})\n${String(r.content || '').slice(0, 12000)}`)
      .join('\n\n---\n\n');
    const judgePrompt = `Kullanıcının Orijinal İsteği:\n${prompt}\n\nAşağıda farklı yapay zeka modellerinin bu isteğe verdiği yanıtlar yer alıyor:\n\n${formattedCandidates}\n\nGörevin:\n1. Kısa bir **Karşılaştırma & Puan Tablosu** çıkar (Model | Puan /10 | Güçlü Yönü | Eksik/Risk).\n2. Tüm modellerin en doğru, en temiz ve en güçlü kısımlarını birleştirerek **Nihai Sentez Yanıt** bölümünü üret (varsa hataları düzelt).`;
    try {
      await runSingleAI({
        config: loadConfig(),
        aiId: judgeAiId,
        prompt: judgePrompt,
        history: [],
        task: {
          id: 'judge',
          systemPrompt:
            'Sen tarafsız, titiz ve uzman bir AI Jüri Başkanısın. Farklı modellerin yanıtlarını objektif şekilde puanlayıp eksiklerini yakalar, ardından hepsinden daha iyi tek bir nihai sentez yanıtı oluşturursun. Kullanıcının isteğini yazdığı dilde yanıt ver.'
        },
        options: { ...options, _mode: 'judge' },
        signal,
        onEvent: emit
      });
    } catch (err) {
      if (!signal.aborted) emit(failure(err));
    }
  })
);

registerRuns(app);
registerChanges(app);
registerProjects(app);
registerLibrary(app);
registerPreview(app);
registerSystem(app);
registerUpdate(app);
registerStartup(app);
registerQuick(app);
registerRemote(app);

serveFrontend(app);

// Beklenmeyen tek bir hata bütün sunucuyu (ve zamanlanmış görevleri) düşürmesin.
process.on('unhandledRejection', (err) => console.error('Beklenmeyen hata:', err));

const ask = async (port, route, method = 'GET') => {
  const r = await fetch(`http://127.0.0.1:${port}${route}`, { method, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

async function runningVesper(port) {
  try {
    const info = await ask(port, '/api/health');
    return info.name === 'Vesper' ? info : null;
  } catch {
    return null;
  }
}

/** Yeni indirilen paket, arka planda açık kalmış eski sürümün yerine geçer; süren iş varsa dokunmaz. */
async function replaceOld(port, running) {
  if (!IS_PACKAGED || !newer(VERSION, running.version || '0')) return false; // 1.1.1 ve öncesi sürümünü söylemez
  try {
    if ((await ask(port, '/api/runs')).runs.some((r) => !r.done)) return false;
    await ask(port, '/api/shutdown', 'POST');
  } catch {
    return false;
  }
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 300));
    if (!(await runningVesper(port))) return true;
  }
  return false;
}

const openWindow = async (base) => {
  if (QUICK) await askRunning(base, SHOT).catch((err) => console.error(`Hızlı pencere: ${err.message}`));
  else if (OPEN_WINDOW) openAppWindow(base);
};

/** Kısayoldan çağrılınca: çalışan Vesper'da küçük pencereyi açıp çıkar; çalışmıyorsa önce başlatır. */
async function quickStart() {
  const base = `http://127.0.0.1:${PREFERRED_PORT}`;
  let running = await runningVesper(PREFERRED_PORT);
  const unit = !running && userUnit();
  if (unit) {
    await execFileAsync('systemctl', ['--user', 'start', unit], { timeout: 8000 }).catch(() => {});
    for (let i = 0; i < 40 && !running; i++) {
      await new Promise((r) => setTimeout(r, 250));
      running = await runningVesper(PREFERRED_PORT);
    }
  }
  if (!running) return listen(PREFERRED_PORT, 10);
  await openWindow(base);
  setTimeout(() => process.exit(0), 300);
}

function listen(port, attemptsLeft) {
  const server = app.listen(port, '127.0.0.1');
  server.once('listening', () => {
    process.env.PORT = String(port);
    const url = `http://127.0.0.1:${port}`;
    console.log(`Vesper sunucusu aktif → ${url}`);
    startSchedulerLoop();
    startServiceSupervisor();
    startTray();
    startRemoteIfEnabled(app);
    cleanAfterUpdate();
    discoverAll(loadConfig()).catch(() => {}); // pencere açılana kadar ilk tarama ısınsın
    refreshLoginPath();
    startAutoBackup();
    if (process.platform === 'linux') restoreQuickKey(); // Windows'ta ikon süreci hazır olunca
    openWindow(url);
  });
  server.once('error', async (err) => {
    if (err.code !== 'EADDRINUSE') throw err;
    const running = await runningVesper(port);
    if (running && (await replaceOld(port, running))) return listen(port, attemptsLeft);
    if (running) {
      console.log(`Vesper zaten açık → http://127.0.0.1:${port}`);
      await openWindow(`http://127.0.0.1:${port}`);
      setTimeout(() => process.exit(0), 500);
    } else if (attemptsLeft > 0) {
      listen(port + 1, attemptsLeft - 1);
    } else {
      console.error(`${PREFERRED_PORT}-${port} arasında boş port bulunamadı.`);
      process.exit(1);
    }
  });
}
if (QUICK) quickStart();
else listen(PREFERRED_PORT, 10);
