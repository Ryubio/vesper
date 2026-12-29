import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// Tek dosyalık (derlenmiş) sürümde import.meta.url yoktur; VESPER_PACKAGED derleme sırasında gömülür.
export const IS_PACKAGED = typeof VESPER_PACKAGED !== 'undefined' && VESPER_PACKAGED;
const HERE = IS_PACKAGED ? path.dirname(process.execPath) : path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = IS_PACKAGED ? HERE : path.resolve(HERE, '..');

/** Kaynaktan çalışırken proje içindeki data/, paketlenmiş sürümde kullanıcının uygulama verisi klasörü. */
function resolveDataDir() {
  if (process.env.VESPER_DATA_DIR) return path.resolve(process.env.VESPER_DATA_DIR);
  if (!IS_PACKAGED) return path.join(ROOT_DIR, 'data');
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Vesper');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Vesper');
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'vesper');
}
export const DATA_DIR = resolveDataDir();
const DEFAULT_WORK_DIR = IS_PACKAGED ? os.homedir() : ROOT_DIR;
export const OUTPUTS_DIR = path.join(DATA_DIR, 'outputs');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const SESSIONS_PATH = path.join(DATA_DIR, 'sessions.json');

export function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(OUTPUTS_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function buildDynamicDefaults(models = []) {
  const online = models.filter((m) => m.status === 'online');
  const pool = online.length > 0 ? online : models;

  const isImage = (m) => m.category === 'image' || m.capabilities?.includes('image');
  const isText = (m) => !isImage(m);
  const isLocalText = (m) => m.category === 'local' && isText(m);
  const isCloudOrCli = (m) => (m.category === 'cloud-cli' || m.category === 'cloud') && isText(m);
  const isCoder = (m) => isText(m) && (/coder|code|codestral|deepseek/i.test(m.modelKey) || m.tags?.includes('Kod Uzmanı'));
  const isAgent = (m) => m.capabilities?.includes('agent') || m.category === 'agent-cli';

  const bestPrimary =
    pool.find((m) => isCloudOrCli(m)) ||
    pool.find((m) => isLocalText(m) && !isCoder(m)) ||
    pool.find((m) => isText(m));
  const bestSecondary =
    // En pahalı modeller kendiliğinden seçilmesin
    pool.find((m) => isText(m) && m.providerId !== bestPrimary?.providerId && m.category !== 'agent-cli' && !/fable|opus/i.test(m.modelKey)) ||
    pool.find((m) => isText(m) && m.id !== bestPrimary?.id && m.providerId !== bestPrimary?.providerId) ||
    pool.find((m) => isText(m) && m.id !== bestPrimary?.id);
  const bestLocalCoder =
    pool.find((m) => isLocalText(m) && isCoder(m)) ||
    pool.find((m) => isLocalText(m)) ||
    bestPrimary;
  const bestLocalGeneral =
    pool.find((m) => isLocalText(m) && !isCoder(m)) ||
    pool.find((m) => isLocalText(m)) ||
    bestPrimary;
  const bestImage = models.find((m) => isImage(m));
  const bestAgent = pool.find((m) => isAgent(m)) || bestPrimary;

  const favoriteAiIds = Array.from(
    new Set(
      [bestPrimary?.id, bestSecondary?.id, bestLocalCoder?.id, bestImage?.id].filter(Boolean)
    )
  ).slice(0, 6);

  const macros = [];

  if (bestLocalCoder && bestPrimary && bestLocalCoder.id !== bestPrimary.id) {
    macros.push({
      id: 'macro-auto-draft-review',
      name: 'Hızlı Taslak → Derin Denetim',
      description: `Önce ${bestLocalCoder.displayName} ilk taslağı yazar, ardından ${bestPrimary.displayName} inceleyip geliştirir.`,
      icon: 'GitBranch',
      color: 'violet',
      mode: 'pipeline',
      aiIds: [],
      taskId: 'code',
      promptTemplate: '',
      useMemory: true,
      useKnowledge: false,
      pipelineSteps: [
        { id: 'ms-1', aiId: bestLocalCoder.id, taskId: 'code', instruction: 'Hızlı, temiz ilk kod taslağını yaz.' },
        { id: 'ms-2', aiId: bestPrimary.id, taskId: 'debug', instruction: 'Kodu derinlemesine incele, hataları düzelt ve üretim kalitesine çıkar.' }
      ]
    });
  }

  const arenaIds = Array.from(
    new Set([bestPrimary?.id, bestSecondary?.id, bestLocalGeneral?.id].filter(Boolean))
  ).slice(0, 3);
  if (arenaIds.length >= 2) {
    macros.push({
      id: 'macro-auto-arena',
      name: `Model Arenası (${arenaIds.length}’lü)`,
      description: 'Bu PC’de aktif bulunan farklı AI modellerine aynı anda sorup yan yana kıyaslar.',
      icon: 'Columns2',
      color: 'sky',
      mode: 'compare',
      aiIds: arenaIds,
      taskId: 'chat',
      promptTemplate: '',
      useMemory: true,
      useKnowledge: false,
      pipelineSteps: []
    });
  }

  if (bestLocalGeneral && bestImage) {
    macros.push({
      id: 'macro-auto-art',
      name: 'Fikir → Görsel Üretim',
      description: `Fikrini ${bestLocalGeneral.displayName} ile detaylı İngilizce görsel promptuna çevirir, ${bestImage.displayName} ile çizer.`,
      icon: 'Image',
      color: 'amber',
      mode: 'pipeline',
      aiIds: [],
      taskId: 'image',
      promptTemplate: '',
      useMemory: false,
      useKnowledge: false,
      pipelineSteps: [
        { id: 'ms-1', aiId: bestLocalGeneral.id, taskId: 'sdxl-prompt', instruction: 'Fikri zengin İngilizce görsel üretim promptuna dönüştür.' },
        { id: 'ms-2', aiId: bestImage.id, taskId: 'image', instruction: '' }
      ]
    });
  }

  if (bestAgent) {
    macros.push({
      id: 'macro-auto-arch',
      name: 'Proje Mimarisi İncele',
      description: `Seçili proje klasörünü ${bestAgent.displayName} ile analiz edip özetler.`,
      icon: 'Terminal',
      color: 'orange',
      mode: 'single',
      aiIds: [bestAgent.id],
      taskId: 'agent',
      promptTemplate: 'Bu klasördeki projenin mimarisini, güçlü/zayıf yönlerini ve iyileştirme önerilerini çıkar.',
      useMemory: true,
      useKnowledge: true,
      pipelineSteps: []
    });
  }

  return { favoriteAiIds, macros };
}

export const DEFAULT_CONFIG = {
  endpoints: {
    ollama: 'http://127.0.0.1:11434',
    lmstudio: 'http://127.0.0.1:1234',
    comfyui: 'http://127.0.0.1:8188',
    a1111: 'http://127.0.0.1:7860'
  },
  cloudKeys: {
    openai: '',
    anthropic: '',
    gemini: '',
    openrouter: '',
    groq: '',
    deepseek: '',
    mistral: '',
    xai: ''
  },
  customProviders: [],
  customTasks: [],
  defaultWorkDir: DEFAULT_WORK_DIR,
  routerAiId: '',
  autoVramHandoff: true,
  favoriteAiIds: [],
  macros: null,
  schedules: [],
  // Vesper açılırken başlatılacak servisler. Listede kapalı olanlar da modeli seçilince kendiliğinden açılır.
  autoStart: { ollama: true, lmstudio: false, comfyui: false, a1111: false },
  toolSetupOff: [],
  comfyuiDir: '',
  comfyuiArgs: '',
  theme: null,
  // Yeni kurulumda sade görünüm; eskiden beri kullananlarda alan yoktur ve gelişmiş görünüm kalır.
  uiMode: 'simple',
  recentProjects: [],
  limitFallback: 'ask',
  quitWithWindow: false,
  quickKey: '',
  connectors: { on: [], known: [], added: [] },
  updateRepo: '',
  remote: { enabled: false, port: 4390, devices: [] }
};

const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'];

/**
 * Eski sürümde her efor ayrı modeldi (`gemini-4-neon-high`). Artık model tek, efor `@high` ekidir.
 * Kayıtlı favori/makro/zamanlama kimliklerini yeni biçime çevirir.
 */
/** Eskiden Aider ve Open Interpreter her modeli ayrıca listelerdi; artık modelin kendisi seçilir. */
const VIA_AGENT = /^(?:aider|interpreter)-cli::(?:(ollama|lmstudio|anthropic|gemini|deepseek|openrouter|openai)(?:_chat)?\/)?(.+)$/;

export function migrateAiId(aiId) {
  const via = VIA_AGENT.exec(String(aiId || ''));
  if (via) return `${via[1] || 'openai'}::${via[2]}`;
  const m = String(aiId || '').match(/^(antigravity(?:-cli)?::.+?)(?:-tiered)?-(low|medium|high|xhigh)$/);
  const id = m ? `${m[1]}@${m[2]}` : String(aiId || '');
  return id.replace(/^antigravity::/, 'antigravity-cli::');
}

/** `claude-cli::opus@high` → { id: 'claude-cli::opus', effort: 'high' } */
export function splitEffort(aiId) {
  const at = String(aiId || '').lastIndexOf('@');
  const effort = at > 0 ? aiId.slice(at + 1) : '';
  return EFFORTS.includes(effort) ? { id: aiId.slice(0, at), effort } : { id: aiId, effort: '' };
}

const migrateMacro = (m) => ({
  ...m,
  aiIds: (m.aiIds || []).map(migrateAiId),
  pipelineSteps: (m.pipelineSteps || []).map((s) => ({ ...s, aiId: migrateAiId(s.aiId) }))
});

/** Dosyadan okunan ya da kaydedilecek ham ayarı eksiksiz ve doğru tiplerde hale getirir. */
function normalizeConfig(raw) {
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    endpoints: { ...DEFAULT_CONFIG.endpoints, ...(raw.endpoints || {}) },
    cloudKeys: { ...DEFAULT_CONFIG.cloudKeys, ...(raw.cloudKeys || {}) },
    customProviders: list(raw.customProviders),
    customTasks: list(raw.customTasks),
    defaultWorkDir: raw.defaultWorkDir || DEFAULT_WORK_DIR,
    routerAiId: migrateAiId(raw.routerAiId || ''),
    autoVramHandoff: raw.autoVramHandoff !== false,
    favoriteAiIds: Array.from(new Set(list(raw.favoriteAiIds).map(migrateAiId))),
    macros: Array.isArray(raw.macros) ? raw.macros.map(migrateMacro) : null,
    schedules: list(raw.schedules).map((s) => ({ ...s, aiId: migrateAiId(s.aiId) })),
    autoStart: { ...DEFAULT_CONFIG.autoStart, ...(raw.autoStart || {}) },
    comfyuiDir: String(raw.comfyuiDir || ''),
    comfyuiArgs: String(raw.comfyuiArgs || ''),
    theme: raw.theme && typeof raw.theme === 'object' ? raw.theme : null,
    uiMode: raw.uiMode === 'simple' ? 'simple' : 'full',
    recentProjects: list(raw.recentProjects).filter((p) => p?.path),
    limitFallback: raw.limitFallback === 'auto' ? 'auto' : 'ask',
    quitWithWindow: raw.quitWithWindow === true, // son pencere kapanınca Vesper da kapansın
    quickKey: String(raw.quickKey || ''), // her yerden açan kısayol; boşsa kapalı
    shotKey: String(raw.shotKey || ''), // ekranın bir yerini sorduran kısayol
    autoBackup: { on: raw.autoBackup?.on !== false, dir: String(raw.autoBackup?.dir || '') }, // dir: ikinci kopyanın gideceği klasör
    connectors: { on: list(raw.connectors?.on).map(String), known: list(raw.connectors?.known).map(String), added: list(raw.connectors?.added).map(String) }, // MCP: kullanılanlar, bilinenler, Vesper'dan eklenenler
    toolSetupOff: list(raw.toolSetupOff), // kullanıcının indirmekten vazgeçtiği araçlar
    updateRepo: String(raw.updateRepo || ''),
    remote: {
      enabled: Boolean(raw.remote?.enabled),
      port: Number(raw.remote?.port) || DEFAULT_CONFIG.remote.port,
      devices: list(raw.remote?.devices)
    }
  };
}

/** Yazma yarıda kesilirse dosya bozulmasın diye önce geçici dosyaya yazar. */
function writeJsonAtomic(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode });
  fs.renameSync(tmp, file);
}

export function loadConfig() {
  ensureDataDirs();
  if (!fs.existsSync(CONFIG_PATH)) {
    saveConfig(DEFAULT_CONFIG);
    return structuredClone(DEFAULT_CONFIG);
  }
  try {
    return normalizeConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
  } catch {
    // Bozuk ayar dosyasının üzerine yazmadan önce bir kopyasını sakla (API anahtarları içinde olabilir).
    try {
      fs.copyFileSync(CONFIG_PATH, `${CONFIG_PATH}.bozuk`);
    } catch {}
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveConfig(cfg) {
  ensureDataDirs();
  const merged = normalizeConfig(cfg);
  writeJsonAtomic(CONFIG_PATH, merged, 0o600);
  return merged;
}

export function maskSecret(value) {
  if (!value || typeof value !== 'string') return '';
  if (value.length <= 8) return '••••••••';
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}

export function getPublicConfig() {
  const cfg = loadConfig();
  const cloudKeyStatus = {};
  for (const [k, v] of Object.entries(cfg.cloudKeys)) {
    const envKey = getEnvApiKey(k);
    const effective = v || envKey;
    cloudKeyStatus[k] = {
      configured: Boolean(effective),
      source: v ? 'saved' : envKey ? 'env' : 'none',
      masked: effective ? maskSecret(effective) : ''
    };
  }
  return {
    endpoints: cfg.endpoints,
    cloudKeyStatus,
    customProviders: cfg.customProviders.map((p) => ({
      ...p,
      hasKey: Boolean(p.apiKey),
      apiKeyMasked: p.apiKey ? maskSecret(p.apiKey) : '',
      apiKey: undefined
    })),
    customTasks: cfg.customTasks,
    defaultWorkDir: cfg.defaultWorkDir,
    routerAiId: cfg.routerAiId,
    autoVramHandoff: cfg.autoVramHandoff,
    favoriteAiIds: cfg.favoriteAiIds,
    macros: cfg.macros,
    schedules: cfg.schedules,
    autoStart: cfg.autoStart,
    comfyuiDir: cfg.comfyuiDir,
    comfyuiArgs: cfg.comfyuiArgs,
    theme: cfg.theme,
    uiMode: cfg.uiMode,
    limitFallback: cfg.limitFallback,
    updateRepo: cfg.updateRepo,
    dataDir: DATA_DIR,
    homeDir: os.homedir()
  };
}

export function getEnvApiKey(providerId) {
  const map = {
    openai: ['OPENAI_API_KEY'],
    anthropic: ['ANTHROPIC_API_KEY'],
    gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    openrouter: ['OPENROUTER_API_KEY'],
    groq: ['GROQ_API_KEY'],
    deepseek: ['DEEPSEEK_API_KEY'],
    mistral: ['MISTRAL_API_KEY'],
    xai: ['XAI_API_KEY']
  };
  const vars = map[providerId] || [];
  for (const name of vars) {
    if (process.env[name]) return process.env[name];
  }
  return '';
}

export function resolveApiKey(cfg, providerId) {
  return cfg.cloudKeys?.[providerId] || getEnvApiKey(providerId) || '';
}

export function loadSessions() {
  ensureDataDirs();
  if (!fs.existsSync(SESSIONS_PATH)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(SESSIONS_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function saveSessions(sessions) {
  ensureDataDirs();
  // Sabitlenen ya da klasöre konan sohbet hiç silinmez; diğerlerinden en yeni 300'ü tutulur.
  let loose = 0;
  const trimmed = sessions.filter((s) => s.pinned || s.folder || ++loose <= 300);
  writeJsonAtomic(SESSIONS_PATH, trimmed);
  return trimmed;
}

export function upsertSession(session) {
  const sessions = loadSessions();
  const idx = sessions.findIndex((s) => s.id === session.id);
  const now = new Date().toISOString();
  const old = sessions[idx];
  const updated = {
    ...session,
    // Ad ya da sabitleme bu arada başka pencerede değişmiş olabilir
    ...(old ? { pinned: old.pinned, folder: old.folder, renamed: old.renamed, title: old.renamed ? old.title : session.title } : {}),
    updatedAt: now,
    createdAt: session.createdAt || now
  };
  if (idx >= 0) {
    sessions[idx] = updated;
  } else {
    sessions.unshift(updated);
  }
  sessions.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  saveSessions(sessions);
  return updated;
}

/** Ad / sabitleme gibi küçük değişiklikler; sohbetin sırasını değiştirmez. */
export function patchSession(id, patch) {
  const sessions = loadSessions();
  const target = sessions.find((s) => s.id === id);
  if (!target) return null;
  if (typeof patch.title === 'string' && patch.title.trim()) Object.assign(target, { title: patch.title.trim().slice(0, 120), renamed: true });
  if (typeof patch.pinned === 'boolean') target.pinned = patch.pinned;
  if (typeof patch.folder === 'string') target.folder = patch.folder.trim().slice(0, 40) || undefined;
  saveSessions(sessions);
  return target;
}

export function deleteSession(id) {
  const sessions = loadSessions().filter((s) => s.id !== id);
  saveSessions(sessions);
  return true;
}
