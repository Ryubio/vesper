import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, resolveApiKey } from './store.js';
import { commandLine, execFileAsync, findBin, listListeners, runCli } from './platform.js';
import { missingTools, preparedCount, refreshPath } from './setup.js';
import { loginState } from './login.js';
import { CLI_CATALOG } from './cli-catalog.js';
import {
  SERVICE_IDS,
  findComfyDir,
  findDesktopApp,
  findInstalls,
  isHealthy,
  serviceStatus,
  setRuntimeEndpoint,
  withEffectiveEndpoints
} from './services.js';

const CLOUD_CATALOG = {
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    accent: 'sky',
    models: [
      { id: 'gpt-4.1', name: 'GPT-4.1', family: 'GPT-4.1', variant: 'Full', desc: 'Güçlü genel ve kodlama modeli' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini', family: 'GPT-4.1', variant: 'Mini', desc: 'Düşük maliyetli, çok hızlı' },
      { id: 'gpt-4.1-nano', name: 'GPT-4.1 Nano', family: 'GPT-4.1', variant: 'Nano', desc: 'Ultra hafif ve anlık' },
      { id: 'gpt-4o', name: 'GPT-4o', family: 'GPT-4o', variant: 'Full', desc: 'Hızlı multimodal amiral gemisi' },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', family: 'GPT-4o', variant: 'Mini', desc: 'Ekonomik multimodal' },
      { id: 'o3', name: 'o3', family: 'OpenAI o-Serisi', variant: 'o3', desc: 'En derin akıl yürütme' },
      { id: 'o4-mini', name: 'o4-mini', family: 'OpenAI o-Serisi', variant: 'o4-mini', desc: 'Hızlı akıl yürütme ve kod' },
      { id: 'o3-mini', name: 'o3-mini', family: 'OpenAI o-Serisi', variant: 'o3-mini', desc: 'Kompakt akıl yürütme' }
    ]
  },
  anthropic: {
    name: 'Anthropic API',
    baseUrl: 'https://api.anthropic.com/v1',
    accent: 'orange',
    models: [
      { id: 'claude-opus-4-20250514', name: 'Claude Opus 4', family: 'Claude 4 API', variant: 'Opus 4', desc: 'En derin analiz ve kodlama' },
      { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', family: 'Claude 4 API', variant: 'Sonnet 4', desc: 'Dengeli hız ve yüksek zeka' },
      { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet', family: 'Claude 3.x API', variant: '3.7 Sonnet', desc: 'Hibrit akıl yürütme' },
      { id: 'claude-3-5-sonnet-latest', name: 'Claude 3.5 Sonnet', family: 'Claude 3.x API', variant: '3.5 Sonnet', desc: 'Klasik hızlı kodlayıcı' },
      { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku', family: 'Claude 3.x API', variant: '3.5 Haiku', desc: 'Ultra hızlı yanıtlar' }
    ]
  },
  gemini: {
    name: 'Google Gemini API',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    accent: 'blue',
    models: [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', family: 'Gemini 2.5 API', variant: 'Pro', desc: 'Derin akıl yürütme ve dev bağlam' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', family: 'Gemini 2.5 API', variant: 'Flash', desc: 'Çok hızlı ve güçlü' },
      { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash Lite', family: 'Gemini 2.5 API', variant: 'Flash Lite', desc: 'Ultra düşük gecikme' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', family: 'Gemini 2.0 API', variant: 'Flash', desc: 'Ekonomik ve seri' },
      { id: 'gemini-2.0-flash-lite', name: 'Gemini 2.0 Flash Lite', family: 'Gemini 2.0 API', variant: 'Lite', desc: 'En ekonomik 2.0' }
    ]
  },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    accent: 'purple',
    models: [
      { id: 'anthropic/claude-opus-4', name: 'Claude Opus 4 (OR)', family: 'OpenRouter', variant: 'Opus 4', desc: 'OpenRouter üzerinden' },
      { id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4 (OR)', family: 'OpenRouter', variant: 'Sonnet 4', desc: 'OpenRouter üzerinden' },
      { id: 'openai/gpt-4.1', name: 'GPT-4.1 (OR)', family: 'OpenRouter', variant: 'GPT-4.1', desc: 'OpenRouter üzerinden' },
      { id: 'openai/o3', name: 'OpenAI o3 (OR)', family: 'OpenRouter', variant: 'o3', desc: 'OpenRouter üzerinden' },
      { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro (OR)', family: 'OpenRouter', variant: '2.5 Pro', desc: 'OpenRouter üzerinden' },
      { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash (OR)', family: 'OpenRouter', variant: '2.5 Flash', desc: 'OpenRouter üzerinden' },
      { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1 (OR)', family: 'OpenRouter', variant: 'R1', desc: 'Açık akıl yürütme modeli' },
      { id: 'deepseek/deepseek-chat-v3-0324', name: 'DeepSeek V3 (OR)', family: 'OpenRouter', variant: 'V3', desc: 'Hızlı genel/kod modeli' },
      { id: 'meta-llama/llama-4-maverick', name: 'Llama 4 Maverick (OR)', family: 'OpenRouter', variant: 'Llama 4', desc: 'Meta amiral gemisi' },
      { id: 'qwen/qwen3-235b-a22b', name: 'Qwen3 235B (OR)', family: 'OpenRouter', variant: 'Qwen3 235B', desc: 'Büyük MoE model' }
    ]
  },
  groq: {
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    accent: 'teal',
    models: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B', family: 'Groq', variant: 'Llama 70B', desc: 'Anlık hızda çok yönlü model' },
      { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', family: 'Groq', variant: 'Llama 8B', desc: 'En yüksek hız' },
      { id: 'qwen-qwq-32b', name: 'Qwen QwQ 32B', family: 'Groq', variant: 'QwQ 32B', desc: 'Hızlı akıl yürütme' },
      { id: 'deepseek-r1-distill-llama-70b', name: 'DeepSeek R1 70B', family: 'Groq', variant: 'R1 70B', desc: 'Groq hızında R1' }
    ]
  },
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    accent: 'indigo',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat (V3)', family: 'DeepSeek', variant: 'V3 Chat', desc: 'Yüksek verimli sohbet ve kod' },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner (R1)', family: 'DeepSeek', variant: 'R1 Reasoner', desc: 'Adım adım düşünme modeli' }
    ]
  },
  mistral: {
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    accent: 'amber',
    models: [
      { id: 'mistral-large-latest', name: 'Mistral Large', family: 'Mistral', variant: 'Large', desc: 'Amiral gemisi Avrupa modeli' },
      { id: 'mistral-medium-latest', name: 'Mistral Medium', family: 'Mistral', variant: 'Medium', desc: 'Dengeli Mistral' },
      { id: 'mistral-small-latest', name: 'Mistral Small', family: 'Mistral', variant: 'Small', desc: 'Hızlı & hafif' },
      { id: 'codestral-latest', name: 'Codestral', family: 'Mistral', variant: 'Codestral', desc: 'Kodlama uzmanı' }
    ]
  },
  xai: {
    name: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    accent: 'zinc',
    models: [
      { id: 'grok-3', name: 'Grok 3', family: 'Grok 3', variant: 'Full', desc: 'xAI amiral gemisi' },
      { id: 'grok-3-fast', name: 'Grok 3 Fast', family: 'Grok 3', variant: 'Fast', desc: 'Hızlı Grok 3' },
      { id: 'grok-3-mini', name: 'Grok 3 Mini', family: 'Grok 3', variant: 'Mini', desc: 'Hızlı akıl yürütme' },
      { id: 'grok-3-mini-fast', name: 'Grok 3 Mini Fast', family: 'Grok 3', variant: 'Mini Fast', desc: 'En hızlı Grok' }
    ]
  }
};

export const LOCAL_OAI_PRESETS = [
  { id: 'llamacpp', name: 'llama.cpp Server', baseUrl: 'http://127.0.0.1:8080', accent: 'teal', desc: 'Yerel llama.cpp / llama-server' },
  { id: 'jan', name: 'Jan AI', baseUrl: 'http://127.0.0.1:1337', accent: 'sky', desc: 'Jan yerel AI sunucusu' },
  { id: 'gpt4all', name: 'GPT4All', baseUrl: 'http://127.0.0.1:4891', accent: 'emerald', desc: 'GPT4All yerel API sunucusu' },
  { id: 'vllm', name: 'vLLM', baseUrl: 'http://127.0.0.1:8000', accent: 'indigo', desc: 'Yüksek performanslı vLLM sunucusu' },
  { id: 'koboldcpp', name: 'KoboldCpp', baseUrl: 'http://127.0.0.1:5001', accent: 'amber', desc: 'KoboldCpp yerel GGUF sunucusu' },
  { id: 'oobabooga', name: 'TextGen WebUI', baseUrl: 'http://127.0.0.1:5000', accent: 'purple', desc: 'Oobabooga / TabbyAPI yerel sunucusu' },
  { id: 'localai', name: 'LocalAI', baseUrl: 'http://127.0.0.1:8081', accent: 'cyan', desc: 'LocalAI yerel sunucusu' },
  { id: 'docker', name: 'Docker Model Runner', baseUrl: 'http://127.0.0.1:12434/engines', accent: 'sky', desc: 'Docker Desktop yerel modelleri' }
];

/** Keşfedilen yerel sunucunun adresi: bilinen program ya da `p<port>` biçiminde rastgele port. */
export function resolveLocalServer(presetId) {
  const preset = LOCAL_OAI_PRESETS.find((p) => p.id === presetId);
  if (preset) return preset;
  const port = presetId.match(/^p(\d+)$/)?.[1];
  return port ? { id: presetId, name: `Yerel AI (:${port})`, baseUrl: `http://127.0.0.1:${port}` } : null;
}

export { CLOUD_CATALOG };

let cliProbeCache = { ts: 0, data: null };

async function fetchJsonTimeout(url, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function formatBytes(bytes) {
  if (!bytes || Number.isNaN(bytes)) return '';
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 ** 2);
  return `${Math.round(mb)} MB`;
}

async function discoverOllama(baseUrl) {
  const provider = {
    id: 'ollama',
    name: 'Ollama',
    category: 'local',
    accent: 'emerald',
    status: 'offline',
    endpoint: baseUrl,
    description: 'Yerel LLM sunucusu (PC üzerinde anlık çalışır)',
    modelsCount: 0,
    loadedModels: []
  };
  const models = [];
  try {
    const [tags, ps] = await Promise.all([
      fetchJsonTimeout(`${baseUrl}/api/tags`, 2000),
      fetchJsonTimeout(`${baseUrl}/api/ps`, 1500).catch(() => ({ models: [] }))
    ]);
    provider.status = 'online';
    const loadedMap = new Map();
    for (const m of ps.models || []) {
      loadedMap.set(m.name, {
        sizeVram: m.size_vram || 0,
        expiresAt: m.expires_at
      });
    }
    provider.loadedModels = Array.from(loadedMap.keys());

    for (const m of tags.models || []) {
      const loaded = loadedMap.get(m.name);
      const isCoder = /coder|code|starcoder|deepseek-coder/i.test(m.name);
      // Ollama'nın kendi yetenek listesi varsa ona bak; eski sürümlerde addan tahmin et.
      if (m.capabilities?.length && !m.capabilities.includes('completion')) continue; // gömme (embedding) modelleri sohbet edemez
      const isVision = m.capabilities?.length ? m.capabilities.includes('vision') : /llava|vision|vl|moondream|minicpm-v/i.test(m.name);
      models.push({
        id: `ollama::${m.name}`,
        providerId: 'ollama',
        providerName: 'Ollama',
        modelKey: m.name,
        displayName: m.name.replace(/:latest$/, ''),
        category: 'local',
        accent: 'emerald',
        status: 'online',
        inVram: Boolean(loaded),
        vramText: loaded ? formatBytes(loaded.sizeVram) : '',
        sizeText: formatBytes(m.size),
        meta: [
          m.details?.parameter_size,
          m.details?.quantization_level,
          formatBytes(m.size)
        ].filter(Boolean).join(' · '),
        capabilities: ['chat', 'code', ...(isVision ? ['vision'] : [])],
        tags: [
          'Yerel',
          ...(isCoder ? ['Kod Uzmanı'] : []),
          ...(loaded ? ['VRAM Aktif'] : [])
        ]
      });
    }
    provider.modelsCount = models.length;
  } catch {
    // Kapalıyken de indirilen modelleri göster; biri seçilip çalıştırılınca Ollama kendiliğinden açılır.
    for (const name of scanOllamaDiskModels()) {
      models.push({
        id: `ollama::${name}`,
        providerId: 'ollama',
        providerName: 'Ollama',
        modelKey: name,
        displayName: name.replace(/:latest$/, ''),
        category: 'local',
        accent: 'emerald',
        status: 'stopped',
        meta: 'Seçince Ollama otomatik açılır',
        capabilities: ['chat', 'code'],
        tags: ['Yerel', ...(/coder|code/i.test(name) ? ['Kod Uzmanı'] : [])]
      });
    }
    provider.modelsCount = models.length;
  }
  return { provider, models };
}

/** manifests/<kayıt>/<kullanıcı>/<model>/<etiket> dosyalarından model adlarını çıkarır. */
function scanOllamaDiskModels() {
  const roots = [process.env.OLLAMA_MODELS, path.join(os.homedir(), '.ollama', 'models'), '/usr/share/ollama/.ollama/models'];
  const names = new Set();
  for (const root of roots.filter(Boolean)) {
    try {
      const base = path.join(root, 'manifests');
      for (const rel of fs.readdirSync(base, { recursive: true })) {
        const parts = String(rel).split(path.sep);
        if (parts.length !== 4 || parts[3].startsWith('.') || /embed|bge/i.test(parts[2])) continue;
        const [registry, user, model, tag] = parts;
        const prefix = registry !== 'registry.ollama.ai' ? `${registry}/${user}/` : user === 'library' ? '' : `${user}/`;
        names.add(`${prefix}${model}:${tag}`);
      }
    } catch {}
  }
  return Array.from(names);
}

function scanLmStudioDiskModels() {
  const roots = [
    path.join(os.homedir(), '.lmstudio', 'models'),
    path.join(os.homedir(), '.cache', 'lm-studio', 'models')
  ];
  const found = [];
  const seenKeys = new Set();
  function walk(modelsRoot, dir, depth = 0) {
    if (depth > 4) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(modelsRoot, full, depth + 1);
      } else if (e.isFile() && /\.(gguf|mlx|safetensors)$/i.test(e.name)) {
        if (/mmproj|-0000[2-9]-of-|-000[1-9]\d-of-/i.test(e.name)) continue; // görüntü eki / bölünmüş dosyanın devamı
        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue; // kırık kısayol
        }
        const rel = path.relative(modelsRoot, full);
        const parts = rel.split(path.sep);
        const cleanName = parts.length >= 2 ? parts[1] : e.name.replace(/\.gguf$/i, '');
        const isEmbedding = /embed|bge|nomic/i.test(cleanName);
        const key = cleanName.toLowerCase().replace(/-gguf$/i, '');
        if (!isEmbedding && !seenKeys.has(key)) {
          seenKeys.add(key);
          found.push({
            key,
            displayName: cleanName.replace(/-GGUF$/i, ''),
            size: stat.size,
            filePath: full
          });
        }
      }
    }
  }
  for (const r of roots) walk(r, r);
  return found;
}

async function discoverLmStudio(baseUrl) {
  const lmsBin = findBin('lms');
  const provider = {
    id: 'lmstudio',
    name: 'LM Studio',
    category: 'local',
    accent: 'violet',
    status: 'offline',
    endpoint: baseUrl,
    hasCli: Boolean(lmsBin),
    canStartStop: Boolean(lmsBin),
    description: 'LM Studio yerel GGUF/MoE model sunucusu',
    modelsCount: 0
  };
  const models = [];
  const seen = new Set();

  // Check if HTTP server is live (also auto-detect dynamic port via `lms server status` if default port fails)
  let activeUrl = baseUrl;
  const tryFetchLm = async (url) => {
    const data = await fetchJsonTimeout(`${url}/v1/models`, 1500);
    provider.status = 'online';
    provider.endpoint = url;
    for (const m of data.data || []) {
      if (/embed|nomic/i.test(m.id)) continue;
      seen.add(m.id.toLowerCase());
      models.push({
        id: `lmstudio::${m.id}`,
        providerId: 'lmstudio',
        providerName: 'LM Studio',
        modelKey: m.id,
        displayName: m.id,
        category: 'local',
        accent: 'violet',
        status: 'online',
        meta: `LM Studio Live API (${new URL(url).port || '1234'})`,
        capabilities: ['chat', 'code'],
        tags: ['Yerel', 'Sunucu Açık']
      });
    }
    return true;
  };

  try {
    await tryFetchLm(activeUrl);
  } catch {
    let detected = false;
    if (lmsBin) {
      try {
        const { stdout, stderr } = await execFileAsync(lmsBin, ['server', 'status'], { timeout: 2000 });
        const out = `${stdout || ''}\n${stderr || ''}`;
        const mPort = out.match(/port[:\s]+(\d+)/i);
        if (mPort && mPort[1]) {
          activeUrl = `http://127.0.0.1:${mPort[1]}`;
          if (activeUrl !== baseUrl) {
            detected = await tryFetchLm(activeUrl).catch(() => false);
          }
        }
      } catch {}
    }
    if (!detected) {
      provider.status = lmsBin ? 'stopped' : 'offline';
    }
  }

  // Also discover on-disk downloaded models so user sees them even while server is stopped
  const diskModels = scanLmStudioDiskModels();
  for (const dm of diskModels) {
    const already = Array.from(seen).some((s) => s.includes(dm.key.slice(0, 14)) || dm.key.includes(s.slice(0, 14)));
    if (!already) {
      models.push({
        id: `lmstudio::${dm.key}`,
        providerId: 'lmstudio',
        providerName: 'LM Studio',
        modelKey: dm.key,
        displayName: dm.displayName,
        category: 'local',
        accent: 'violet',
        status: provider.status === 'online' ? 'online' : 'stopped',
        sizeText: formatBytes(dm.size),
        meta: `GGUF · ${formatBytes(dm.size)}`,
        capabilities: ['chat', 'code'],
        tags: ['Yerel', provider.status === 'online' ? 'Hazır' : 'Sunucu Kapalı']
      });
    }
  }

  provider.modelsCount = models.length;
  return { provider, models };
}

/** extra_model_paths.yaml ile gösterilen ortak klasörler dahil modeller. */
function scanComfyDiskFiles(comfyDir, subDir) {
  const dirs = new Set([path.join(os.homedir(), 'ComfyUI-Shared', 'models', subDir)]);
  if (comfyDir) dirs.add(path.join(comfyDir, 'models', subDir));
  const found = new Set();
  for (const dir of dirs) {
    try {
      for (const name of fs.readdirSync(dir, { recursive: true })) {
        if (/\.(safetensors|ckpt|pt|gguf)$/i.test(name)) found.add(String(name));
      }
    } catch {}
  }
  return Array.from(found);
}

async function discoverComfyUI(config) {
  const baseUrl = config.endpoints.comfyui;
  const comfyDir = await findComfyDir(config);

  const provider = {
    id: 'comfyui',
    name: 'ComfyUI',
    category: 'image',
    accent: 'amber',
    status: 'offline',
    endpoint: baseUrl,
    description: 'Yerel SDXL / Diffusion görsel üretim motoru',
    modelsCount: 0,
    loras: []
  };
  const models = [];
  let ckpts = [];
  let loras = [];
  try {
    const [stats, ckptInfo, loraInfo] = await Promise.all([
      fetchJsonTimeout(`${baseUrl}/system_stats`, 2000),
      fetchJsonTimeout(`${baseUrl}/object_info/CheckpointLoaderSimple`, 2500),
      fetchJsonTimeout(`${baseUrl}/object_info/LoraLoader`, 2000).catch(() => null)
    ]);
    provider.status = 'online';
    provider.version = stats?.system?.comfyui_version || '';
    ckpts = ckptInfo?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
    loras = loraInfo?.LoraLoader?.input?.required?.lora_name?.[0] || [];
  } catch {
    provider.status = comfyDir ? 'stopped' : 'offline';
    ckpts = scanComfyDiskFiles(comfyDir, 'checkpoints');
    loras = scanComfyDiskFiles(comfyDir, 'loras');
  }
  provider.loras = Array.isArray(loras) ? loras : [];

  for (const ckpt of ckpts) {
    const clean = ckpt.split(/[\\/]/).pop().replace(/\.(safetensors|ckpt)$/i, '');
    const isAnime = /anime|animagine|pony|illustrious|waifu/i.test(clean);
    models.push({
      id: `comfyui::${ckpt}`,
      providerId: 'comfyui',
      providerName: 'ComfyUI',
      modelKey: ckpt,
      displayName: clean,
      category: 'image',
      accent: 'amber',
      status: provider.status === 'online' ? 'online' : 'stopped',
      meta: isAnime ? 'SDXL · Anime / İllüstrasyon' : 'SDXL · Fotogerçekçi / Genel',
      capabilities: ['image'],
      tags: [
        'Görsel AI',
        provider.status === 'online' ? 'Yerel GPU' : 'Sunucu Kapalı',
        isAnime ? 'Anime' : 'Realistik'
      ]
    });
  }
  provider.modelsCount = models.length;
  return { provider, models };
}

const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODEL_NAMES_PATH = path.join(DATA_DIR, 'claude-models.json');

/** `opus` takma adının hangi sürüme denk geldiğini CLI ilk çalıştırmada söyler; adını buradan gösteririz. */
export function rememberClaudeModel(alias, fullId) {
  const m = String(fullId || '').match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?![\d])/);
  if (!m || m[1] !== alias) return;
  try {
    const names = readClaudeNames();
    const version = m[3] ? `${m[2]}.${m[3]}` : m[2];
    if (names[alias] === version) return;
    fs.writeFileSync(MODEL_NAMES_PATH, JSON.stringify({ ...names, [alias]: version }), 'utf8');
  } catch {}
}

function readClaudeNames() {
  try {
    return JSON.parse(fs.readFileSync(MODEL_NAMES_PATH, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * `agy models` çıktısı her eforu ayrı satır verir (`gemini-4-neon-high  Gemini Neon (High)`).
 * Aynı modelin satırlarını tek modelde toplar.
 */
export function groupAntigravityModels(stdout) {
  const groups = new Map();
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^([a-z0-9][\w.-]*)(?:\t+| {2,})(.+)$/i);
    if (!m) continue;
    const [, key, label] = m;
    const effort = key.match(/-(low|medium|high|xhigh|max)$/)?.[1] || '';
    const base = effort ? key.slice(0, -effort.length - 1) : key;
    const g = groups.get(base) || { key: base, name: effort ? label.replace(/\s*\([^)]*\)\s*$/, '') : label, efforts: [] };
    if (effort) g.efforts.push(effort);
    groups.set(base, g);
  }
  for (const g of groups.values()) g.efforts.sort((a, b) => EFFORT_ORDER.indexOf(a) - EFFORT_ORDER.indexOf(b));
  return Array.from(groups.values());
}

let cliProbeInFlight = null;

async function probeCliTools(force = false) {
  // Tarama birkaç süreç başlattığı için sonucu 5 dakika sakla; "Yeniden tara" önbelleği atlar.
  const fresh = cliProbeCache.data?.slow ? 5_000 : 300_000;
  if (!force && cliProbeCache.data && cliProbeCache.count === preparedCount() && Date.now() - cliProbeCache.ts < fresh) return cliProbeCache.data;
  const count = preparedCount(); // tarama sürerken araç hazırlanırsa bu sonuç eski sayılır
  cliProbeInFlight ||= runCliProbes()
    .then((data) => (cliProbeCache = { ts: Date.now(), data, count }))
    .finally(() => (cliProbeInFlight = null));
  return (await cliProbeInFlight).data;
}

const PATIENCE_MS = 10_000;
const LATE = Symbol('geç');
const late = new Map();
/** İlk açılışta (virüs taraması gibi) geç kalan araç kapatılmaz; tarama beklemeyi bırakır, sonraki tarama aynı yanıtı alır. */
async function patient(key, work) {
  const answer = late.get(key) || work();
  const out = await Promise.race([answer, new Promise((r) => setTimeout(r, PATIENCE_MS, LATE).unref())]);
  if (out === LATE) late.set(key, answer);
  else late.delete(key);
  return out;
}
const lastLine = (text) => text.trim().split(/\r?\n/).pop().slice(0, 200);

async function runCliProbes() {
  refreshPath(); // Vesper açıldıktan sonra kurulan araçların klasörleri
  const claudeBin = findBin('claude');
  const agyBin = findBin('agy');

  const probeClaude = async () => {
    if (!claudeBin) return null;
    const r = await runCli(claudeBin, ['auth', 'status'], { timeout: 90_000 });
    try {
      return JSON.parse(r.stdout);
    } catch {
      return { loggedIn: false, error: `Claude aracı yanıt vermedi: ${lastLine(r.stderr || r.stdout) || `kod ${r.code}`}` };
    }
  };
  const probeAgy = async () => {
    if (!agyBin) return null;
    const opts = { timeout: 90_000, env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } }; // yalnızca sorarken güncellemeye kalkmasın
    const r = await runCli(agyBin, ['models'], opts);
    const models = groupAntigravityModels(r.stdout);
    if (models.length > 0) return { models };
    const signedIn = (await runCli(agyBin, ['login', '--status'], opts)).code === 0;
    return { models, error: signedIn ? `Giriş yapılmış ama model listesi alınamadı: ${lastLine(r.stderr || r.stdout) || `kod ${r.code}`}` : '' };
  };
  const probeCatalog = async (def) => {
    const bin = findBin(...def.bins);
    if (!bin || (def.verify && !(await def.verify(bin).catch(() => false)))) return null;
    const loggedIn = def.loggedIn ? await def.loggedIn(bin).catch(() => false) : true;
    let models = [];
    if (loggedIn && def.models) models = await def.models(bin).catch(() => []);
    if (models.length === 0) models = def.fallback || [{ key: 'default', name: def.name }];
    return { def, bin, loggedIn, models };
  };

  const [claudeAuth, agy, ...catalog] = await Promise.all([
    patient('claude', probeClaude),
    patient('agy', probeAgy),
    ...CLI_CATALOG.map(async (def) => {
      const found = await patient(def.id, () => probeCatalog(def));
      return found === LATE ? { def, bin: findBin(...def.bins), checking: true, models: [] } : found;
    })
  ]);
  return {
    slow: [claudeAuth, agy].includes(LATE) || catalog.some((c) => c?.checking), // arayüz birazdan yeniden sorar
    claudeBin,
    claudeAuth: claudeAuth === LATE ? { checking: true } : claudeAuth,
    agyBin,
    agy: agy === LATE ? { checking: true, models: [] } : agy,
    aiderBin: findBin('aider'),
    interpreterBin: findBin('interpreter'),
    catalog: catalog.filter(Boolean)
  };
}

/** Efor seviyesi olan bir modeli tek kayıt olarak üretir; seçilen efor kimliğe `@high` diye eklenir. */
function cliModel(provider, m, extra = {}) {
  const efforts = m.efforts || [];
  return {
    id: `${provider.id}::${m.key}`,
    providerId: provider.id,
    providerName: provider.name,
    modelKey: m.key,
    displayName: m.name,
    category: provider.category,
    accent: provider.accent,
    status: 'online',
    efforts,
    defaultEffort: efforts.includes(m.defaultEffort) ? m.defaultEffort : efforts.includes('medium') ? 'medium' : efforts[0] || '',
    capabilities: ['chat', 'code', 'agent'],
    ...extra
  };
}

/** Abonelik aracının listede görünen durumu */
const accountState = (id, { checking, loggedIn, error }) => ({
  status: checking ? 'offline' : loggedIn ? 'online' : 'needs_auth',
  checking: Boolean(checking),
  canLogin: !checking && !loggedIn,
  ...(error && !loggedIn && { error }),
  ...(loginState()[id] && !loggedIn && { login: loginState()[id] })
});
const accountText = ({ checking, loggedIn }, ok) => (checking ? 'Bulundu, denetleniyor' : loggedIn ? ok : 'Kurulu ama oturum kapalı');

async function discoverCliAgents(ollamaModels, lmModels = [], cloudModels = [], force = false) {
  const probes = await probeCliTools(force);
  const providers = [];
  const models = [];

  // 0. Google Antigravity (agy): modeller hesaptan canlı okunur
  if (probes.agyBin) {
    const account = { ...probes.agy, loggedIn: probes.agy.models.length > 0 };
    const provider = {
      id: 'antigravity-cli',
      name: 'Antigravity',
      category: 'cloud-cli',
      accent: 'blue',
      ...accountState('antigravity-cli', account),
      binary: probes.agyBin,
      description: accountText(account, 'Google hesabınla bağlı, API anahtarı gerekmez'),
      modelsCount: account.models.length
    };
    providers.push(provider);
    for (const m of account.models) {
      models.push(cliModel(provider, m, { meta: 'Antigravity · API anahtarı gerekmez', tags: ['Abonelik', 'Agent'] }));
    }
  }

  // 1. Claude Code
  if (probes.claudeBin) {
    const loggedIn = Boolean(probes.claudeAuth?.loggedIn);
    const plan = probes.claudeAuth?.subscriptionType;
    const names = readClaudeNames();
    const all = ['low', 'medium', 'high', 'xhigh', 'max'];
    const claudeModels = [
      { key: 'fable', efforts: all, desc: 'En güçlü model' },
      { key: 'opus', efforts: all, desc: 'Derin analiz ve kodlama' },
      { key: 'sonnet', efforts: all, desc: 'Hız ve zeka dengesi' },
      { key: 'haiku', efforts: ['low', 'medium', 'high'], desc: 'En hızlı yanıt' }
    ].map((m) => ({
      ...m,
      defaultEffort: 'medium',
      name: `Claude ${m.key[0].toUpperCase()}${m.key.slice(1)}${names[m.key] ? ` ${names[m.key]}` : ''}`
    }));
    const provider = {
      id: 'claude-cli',
      name: 'Claude Code',
      category: 'cloud-cli',
      accent: 'orange',
      ...accountState('claude-cli', { ...probes.claudeAuth, loggedIn }),
      description: accountText({ ...probes.claudeAuth, loggedIn }, `Claude hesabınla bağlı${plan ? ` (${plan})` : ''}, API anahtarı gerekmez`),
      binary: probes.claudeBin,
      modelsCount: loggedIn ? claudeModels.length : 0
    };
    providers.push(provider);
    if (loggedIn) {
      for (const m of claudeModels) {
        models.push(cliModel(provider, m, { meta: `Claude Code${plan ? ` (${plan})` : ''} · ${m.desc}`, tags: ['Abonelik', 'Agent'] }));
      }
    }
  }

  // Codex, Gemini, Qwen, Copilot, Cursor... (bkz. cli-catalog.js)
  for (const { def, bin, loggedIn, checking, models: found } of probes.catalog) {
    const provider = {
      id: def.id,
      name: def.name,
      category: def.category || 'cloud-cli',
      accent: def.accent,
      ...accountState(def.id, { checking, loggedIn }),
      canLogin: !checking && (!loggedIn || !def.loggedIn),
      binary: bin,
      description: accountText({ checking, loggedIn }, `${def.account} hesabınla çalışır, API anahtarı gerekmez`),
      modelsCount: loggedIn ? found.length : 0
    };
    providers.push(provider);
    if (!loggedIn) continue;
    for (const m of found) {
      models.push(
        cliModel(provider, m, {
          meta: `${def.name} · ${def.account} hesabı${def.needsFull ? ' · yalnızca Tam Yetki modunda' : ''}`,
          tags: ['Abonelik', 'Agent']
        })
      );
    }
  }

  // 2. Aider Coding CLI — Variants for Local Ollama, LM Studio, and Configured Cloud Models
  if (probes.aiderBin) {
    const aiderEntries = [];
    for (const m of ollamaModels) {
      const short = m.modelKey.replace(/:latest$/, '');
      aiderEntries.push({
        modelKey: `ollama_chat/${m.modelKey}`,
        short,
        meta: `Yerel Kodlama Ajanı · Ollama ${short}`,
        tags: ['Agent', 'Aider', 'Yerel']
      });
    }
    for (const m of lmModels) {
      const short = m.displayName || m.modelKey;
      aiderEntries.push({
        modelKey: `lmstudio/${m.modelKey}`,
        short: `LM · ${short}`,
        meta: `Yerel Kodlama Ajanı · LM Studio ${short}`,
        tags: ['Agent', 'Aider', 'LM Studio']
      });
    }
    const aiderCloudProviders = { openai: '', anthropic: 'anthropic/', gemini: 'gemini/', deepseek: 'deepseek/', openrouter: 'openrouter/' };
    for (const m of cloudModels) {
      if (m.status !== 'online' || !(m.providerId in aiderCloudProviders)) continue;
      const prefix = aiderCloudProviders[m.providerId];
      aiderEntries.push({
        modelKey: `${prefix}${m.modelKey}`,
        short: `${m.providerName} · ${m.displayName}`,
        meta: `Bulut Kodlama Ajanı · ${m.providerName} ${m.displayName}`,
        tags: ['Agent', 'Aider', 'Bulut']
      });
    }

    if (aiderEntries.length > 0) {
      providers.push({
        id: 'aider-cli',
        name: 'Aider Agent',
        category: 'agent-cli',
        accent: 'rose',
        status: 'online',
        binary: probes.aiderBin,
        description: 'Seçili proje klasöründe otonom kod düzenleyen CLI ajanı (Ollama, LM Studio & Bulut)',
        modelsCount: aiderEntries.length
      });

      for (const entry of aiderEntries) {
        models.push({
          id: `aider-cli::${entry.modelKey}`,
          providerId: 'aider-cli',
          providerName: 'Aider',
          modelKey: entry.modelKey,
          displayName: `Aider (${entry.short})`,
          family: 'Aider Kodlama Ajanı',
          variantLabel: entry.short,
          category: 'agent-cli',
          accent: 'rose',
          status: 'online',
          meta: entry.meta,
          capabilities: ['code', 'agent'],
          tags: entry.tags
        });
      }
    }
  }

  // 3. Open Interpreter CLI — Variants for Local Ollama, LM Studio, and Configured Cloud Models
  if (probes.interpreterBin) {
    const interpEntries = [];
    for (const m of ollamaModels) {
      const short = m.modelKey.replace(/:latest$/, '');
      interpEntries.push({
        modelKey: `ollama/${m.modelKey}`,
        short,
        meta: `Sistem & Kod Yürütücü · Ollama ${short}`,
        tags: ['Agent', 'Sistem', 'Yerel']
      });
    }
    for (const m of lmModels) {
      const short = m.displayName || m.modelKey;
      interpEntries.push({
        modelKey: `lmstudio/${m.modelKey}`,
        short: `LM · ${short}`,
        meta: `Sistem & Kod Yürütücü · LM Studio ${short}`,
        tags: ['Agent', 'Sistem', 'LM Studio']
      });
    }
    const interpCloudProviders = { openai: 'openai/', anthropic: 'anthropic/', gemini: 'gemini/', deepseek: 'deepseek/', openrouter: 'openrouter/' };
    for (const m of cloudModels) {
      if (m.status !== 'online' || !(m.providerId in interpCloudProviders)) continue;
      const prefix = interpCloudProviders[m.providerId];
      interpEntries.push({
        modelKey: `${prefix}${m.modelKey}`,
        short: `${m.providerName} · ${m.displayName}`,
        meta: `Bulut Sistem Yürütücü · ${m.providerName} ${m.displayName}`,
        tags: ['Agent', 'Sistem', 'Bulut']
      });
    }

    if (interpEntries.length > 0) {
      providers.push({
        id: 'interpreter-cli',
        name: 'Open Interpreter',
        category: 'agent-cli',
        accent: 'pink',
        status: 'online',
        binary: probes.interpreterBin,
        description: 'Python/Shell kodu çalıştırabilen sistem ajanı (Ollama, LM Studio & Bulut)',
        modelsCount: interpEntries.length
      });

      for (const entry of interpEntries) {
        models.push({
          id: `interpreter-cli::${entry.modelKey}`,
          providerId: 'interpreter-cli',
          providerName: 'Open Interpreter',
          modelKey: entry.modelKey,
          displayName: `Open Interpreter (${entry.short})`,
          family: 'Open Interpreter',
          variantLabel: entry.short,
          category: 'agent-cli',
          accent: 'pink',
          status: 'online',
          meta: entry.meta,
          capabilities: ['agent', 'code'],
          tags: entry.tags
        });
      }
    }
  }

  // Uygulaması kurulu ama aracı eksik olanlar: Vesper aracı kendisi hazırlar, bitince modelleri gelir
  for (const t of missingTools()) {
    providers.push({
      id: t.id,
      name: t.name,
      category: 'cloud-cli',
      accent: { 'claude-cli': 'orange', 'codex-cli': 'sky' }[t.id] || 'blue',
      status: 'offline',
      setup: t.setup,
      description: 'Uygulaman kurulu, Vesper için hazırlanıyor',
      modelsCount: 0
    });
  }

  return { providers, models, slow: probes.slow };
}

// Veritabanı ve sistem servisleri: HTTP isteği göndermek günlüklerini kirletir (MySQL bizi engelleyebilir bile).
const SKIP_PORTS = new Set([3306, 33060, 5432, 6379, 27017, 27036, 9042, 5672, 11211, 1433, 1521, 2375, 3389, 5900, 6000]);
const probedPorts = new Map();

async function identifyPort(port) {
  const base = `http://127.0.0.1:${port}`;
  try {
    const data = await fetchJsonTimeout(`${base}/v1/models`, 900);
    if (Array.isArray(data?.data)) {
      if (await isHealthy('ollama', base)) return { kind: 'ollama', base };
      const lm = await fetchJsonTimeout(`${base}/api/v0/models`, 700).catch(() => null);
      return { kind: Array.isArray(lm?.data) ? 'lmstudio' : 'openai', base, list: data.data };
    }
  } catch (err) {
    // HTTP yanıtı geldiyse port web sunucusudur; diğer imzalara bakmaya değer.
    if (!/^HTTP \d+/.test(err.message)) return null;
  }
  if (await isHealthy('comfyui', base)) return { kind: 'comfyui', base };
  if (await isHealthy('a1111', base)) return { kind: 'a1111', base };
  return null;
}

/** Dinlenen bütün yerel portlarda AI sunucusu arar; bilinen programlar farklı portta olsa da bulunur. */
async function scanListeningServers(force) {
  if (force) probedPorts.clear();
  const self = Number(process.env.PORT) || 4321;
  const listeners = (await listListeners()).filter(
    (l) => l.port !== self && l.port >= 1024 && !SKIP_PORTS.has(l.port)
  );
  const results = await Promise.all(
    listeners.map(async (l) => {
      const key = `${l.port}:${l.pid}`;
      // AI olmadığı anlaşılan portu tekrar tekrar yoklama.
      if (probedPorts.get(key) === null) return null;
      let hit = await identifyPort(l.port).catch(() => null);
      // Ollama ve LM Studio modeli ayrı bir llama-server sürecinde çalıştırır; bunlar ayrı bir AI değildir.
      if (hit?.kind === 'openai' && probedPorts.get(key) !== true) {
        const worker =
          hit.list?.some((m) => /^sha256-[0-9a-f]{16,}/i.test(m?.id || '')) ||
          /[\\/]\.?(ollama|lmstudio|lm studio)[\\/]/i.test(await commandLine(l.pid));
        if (worker) hit = null;
      }
      probedPorts.set(key, hit ? true : null);
      return hit && { ...hit, port: l.port, process: l.name };
    })
  );
  return results.filter(Boolean);
}

const PROCESS_NAMES = [
  [/llama-server|llama\.cpp/i, 'llama.cpp'],
  [/kobold/i, 'KoboldCpp'],
  [/jan/i, 'Jan AI'],
  [/gpt4all/i, 'GPT4All'],
  [/lemonade/i, 'Lemonade'],
  [/foundry|inference\.service/i, 'Foundry Local'],
  [/llamafile/i, 'llamafile'],
  [/local-?ai/i, 'LocalAI']
];

async function discoverLocalOpenAIServers(config, servers) {
  const configured = new Set(
    [...Object.values(config.endpoints), ...(config.customProviders || []).map((p) => p.baseUrl)]
      .filter(Boolean)
      .map((u) => String(u).replace(/\/v1\/?$/, '').replace(/\/+$/, '').replace('localhost', '127.0.0.1'))
  );
  const targets = new Map();
  for (const s of servers) {
    if (s.kind !== 'openai' || configured.has(s.base)) continue;
    const known = PROCESS_NAMES.find(([re]) => re.test(s.process))?.[1];
    const preset = LOCAL_OAI_PRESETS.find((p) => p.baseUrl === s.base && (!known || p.name.startsWith(known)));
    targets.set(s.base, {
      id: preset?.id || `p${s.port}`,
      name: known || preset?.name || `Yerel AI (:${s.port})`,
      accent: preset?.accent || 'cyan',
      base: s.base,
      list: s.list
    });
  }
  // Port listesi okunamadıysa (izin, eksik araç) bilinen adresleri yine de dene.
  await Promise.all(
    LOCAL_OAI_PRESETS.filter((p) => !configured.has(p.baseUrl) && !targets.has(p.baseUrl)).map(async (p) => {
      if (servers.some((s) => s.base === p.baseUrl)) return;
      const data = await fetchJsonTimeout(`${p.baseUrl}/v1/models`, 900).catch(() => null);
      if (Array.isArray(data?.data)) targets.set(p.baseUrl, { ...p, base: p.baseUrl, list: data.data });
    })
  );

  const providers = [];
  const models = [];
  for (const t of targets.values()) {
    const usable = t.list.filter((m) => m?.id && !/embed|nomic|bge-/i.test(m.id));
    if (usable.length === 0) continue;
    const providerId = `local-oai-${t.id}`;
    providers.push({
      id: providerId,
      name: t.name,
      category: 'local',
      accent: t.accent,
      status: 'online',
      endpoint: t.base,
      description: 'Açık portlardan otomatik bulundu',
      modelsCount: usable.length
    });
    for (const m of usable) {
      const isCoder = /coder|code|starcoder/i.test(m.id);
      const isVision = /llava|vision|vl|moondream|minicpm-v/i.test(m.id);
      models.push({
        id: `${providerId}::${m.id}`,
        providerId,
        providerName: t.name,
        modelKey: m.id,
        displayName: String(m.id).split(/[\\/]/).pop().replace(/\.gguf$/i, ''),
        category: 'local',
        accent: t.accent,
        status: 'online',
        meta: `${t.name} · otomatik bulundu`,
        capabilities: ['chat', 'code', ...(isVision ? ['vision'] : [])],
        tags: ['Yerel', ...(isCoder ? ['Kod Uzmanı'] : [])]
      });
    }
  }
  return { providers, models };
}

/** Kurulu olup kendi penceresinden yönetilen uygulamalar: Vesper açabilir, sunucusunu bulunca modellerini listeler. */
export const DESKTOP_APPS = [
  { id: 'jan', name: 'Jan', match: 'local-oai-jan', win: ['Programs\\jan\\Jan.exe', 'Jan\\Jan.exe'], mac: ['Jan.app'], linux: ['jan', 'Jan'], appimage: /^jan/i, hint: 'Ayarlar → Local API Server → Start' },
  { id: 'gpt4all', name: 'GPT4All', match: 'local-oai-gpt4all', win: ['nomic.ai\\GPT4All\\bin\\chat.exe'], mac: ['GPT4All.app', 'gpt4all/bin/gpt4all.app'], linux: ['gpt4all'], appimage: /gpt4all/i, hint: 'Settings → Enable Local API Server' },
  { id: 'msty', name: 'Msty', win: ['Programs\\msty\\Msty.exe'], mac: ['Msty.app'], linux: ['msty'], appimage: /msty/i, hint: 'Yerel servisi uygulamadan açın' },
  { id: 'anythingllm', name: 'AnythingLLM', win: ['Programs\\anythingllm-desktop\\AnythingLLM.exe'], mac: ['AnythingLLM.app'], linux: ['anythingllm-desktop'], appimage: /anythingllm/i, hint: 'Kendi arayüzünden kullanılır' },
  { id: 'stabilitymatrix', name: 'Stability Matrix', win: ['Programs\\StabilityMatrix\\StabilityMatrix.exe'], mac: ['Stability Matrix.app'], linux: ['stabilitymatrix'], appimage: /stabilitymatrix/i, hint: 'İçindeki ComfyUI/Forge ayrıca taranır' },
  { id: 'pinokio', name: 'Pinokio', win: ['Programs\\Pinokio\\Pinokio.exe'], mac: ['Pinokio.app'], linux: ['pinokio'], appimage: /pinokio/i, hint: 'İçindeki ComfyUI/Forge ayrıca taranır' }
];

function discoverDesktopApps(activeProviders) {
  return DESKTOP_APPS.filter((a) => !activeProviders.some((p) => p.id === a.match))
    .map((a) => ({ app: a, location: findDesktopApp(a) }))
    .filter((x) => x.location)
    .map(({ app }) => ({
      id: `app-${app.id}`,
      name: app.name,
      category: 'local',
      accent: 'zinc',
      status: 'stopped',
      canLaunch: true,
      description: `Kurulu. Modellerini burada görmek için: ${app.hint}`,
      modelsCount: 0
    }));
}

async function discoverA1111(endpoint = 'http://127.0.0.1:7860') {
  const baseUrl = String(endpoint || 'http://127.0.0.1:7860').replace(/\/+$/, '');
  try {
    const list = await fetchJsonTimeout(`${baseUrl}/sdapi/v1/sd-models`, 1000);
    if (!Array.isArray(list) || list.length === 0) return { providers: [], models: [] };

    const provider = {
      id: 'a1111',
      name: 'Automatic1111 / Forge',
      category: 'image',
      accent: 'amber',
      status: 'online',
      endpoint: baseUrl,
      description: 'Yerel Stable Diffusion WebUI (Otomatik keşfedildi)',
      modelsCount: list.length
    };
    const models = list.map((m) => {
      const key = m.title || m.model_name;
      const clean = (m.model_name || key || '').replace(/\.(safetensors|ckpt)$/i, '');
      const isAnime = /anime|animagine|pony|illustrious|waifu/i.test(clean);
      return {
        id: `a1111::${key}`,
        providerId: 'a1111',
        providerName: 'A1111 / Forge',
        modelKey: key,
        displayName: clean || key,
        category: 'image',
        accent: 'amber',
        status: 'online',
        meta: isAnime ? 'SD WebUI · Anime / İllüstrasyon' : 'SD WebUI · Fotogerçekçi / Genel',
        capabilities: ['image'],
        tags: ['Görsel AI', 'Yerel GPU', 'A1111']
      };
    });
    return { providers: [provider], models };
  } catch {
    return { providers: [], models: [] };
  }
}

function discoverCloudProviders(config) {
  const providers = [];
  const models = [];

  for (const [id, spec] of Object.entries(CLOUD_CATALOG)) {
    const key = resolveApiKey(config, id);
    const configured = Boolean(key);
    providers.push({
      id,
      name: spec.name,
      category: 'cloud',
      accent: spec.accent,
      status: configured ? 'online' : 'needs_key',
      endpoint: spec.baseUrl,
      description: configured ? 'Bulut API anahtarı aktif' : 'API anahtarı eklenerek aktif edilir',
      modelsCount: configured ? spec.models.length : 0
    });

    if (configured) {
      for (const m of spec.models) {
        models.push({
          id: `${id}::${m.id}`,
          providerId: id,
          providerName: spec.name,
          modelKey: m.id,
          displayName: m.name,
          family: m.family || spec.name,
          variantLabel: m.variant || m.name,
          category: 'cloud',
          accent: spec.accent,
          status: 'online',
          meta: m.desc,
          capabilities: ['chat', 'code'],
          tags: ['Bulut API', spec.name]
        });
      }
    }
  }

  // Custom OpenAI-compatible providers
  for (const cp of config.customProviders || []) {
    const cpId = `custom-${cp.id}`;
    const modelList = Array.isArray(cp.models) && cp.models.length > 0 ? cp.models : ['default'];
    providers.push({
      id: cpId,
      name: cp.name,
      category: cp.baseUrl?.includes('127.0.0.1') || cp.baseUrl?.includes('localhost') ? 'local' : 'cloud',
      accent: 'cyan',
      status: 'online',
      endpoint: cp.baseUrl,
      description: 'Özel OpenAI-uyumlu uç nokta',
      modelsCount: modelList.length
    });
    for (const modelKey of modelList) {
      models.push({
        id: `${cpId}::${modelKey}`,
        providerId: cpId,
        providerName: cp.name,
        modelKey,
        displayName: `${modelKey}`,
        category: cp.baseUrl?.includes('127.0.0.1') || cp.baseUrl?.includes('localhost') ? 'local' : 'cloud',
        accent: 'cyan',
        status: 'online',
        meta: `${cp.name} · Özel Endpoint`,
        capabilities: ['chat', 'code'],
        tags: ['Özel', cp.name]
      });
    }
  }

  return { providers, models };
}

/** NVIDIA olmayan Linux makinelerde AMD kartın belleğini çekirdekten okur. */
function readAmdGpu() {
  try {
    for (const card of fs.readdirSync('/sys/class/drm').filter((c) => /^card\d+$/.test(c))) {
      const read = (f) => Number(fs.readFileSync(`/sys/class/drm/${card}/device/${f}`, 'utf8'));
      try {
        const total = read('mem_info_vram_total');
        if (!total) continue;
        return {
          name: 'AMD Radeon',
          vramUsedMb: Math.round(read('mem_info_vram_used') / 1024 ** 2),
          vramTotalMb: Math.round(total / 1024 ** 2),
          utilizationPct: read('gpu_busy_percent') || 0,
          tempC: 0
        };
      } catch {}
    }
  } catch {}
  return null;
}

export async function getSystemTelemetry() {
  const totalRam = os.totalmem();
  const freeRam = os.freemem();
  const usedRam = totalRam - freeRam;

  let gpu = null;
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'],
      { timeout: 1500 }
    );
    const line = stdout.trim().split('\n')[0];
    if (line) {
      const [name, usedMb, totalMb, util, temp] = line.split(',').map((s) => s.trim());
      gpu = {
        name,
        vramUsedMb: Number(usedMb) || 0,
        vramTotalMb: Number(totalMb) || 0,
        utilizationPct: Number(util) || 0,
        tempC: Number(temp) || 0
      };
    }
  } catch {
    gpu = readAmdGpu();
  }

  return {
    gpu,
    ram: {
      usedGb: Number((usedRam / 1024 ** 3).toFixed(1)),
      totalGb: Number((totalRam / 1024 ** 3).toFixed(1))
    },
    hostname: os.hostname(),
    platform: process.platform,
    timestamp: new Date().toISOString()
  };
}

export async function discoverAll(rawConfig, force = false) {
  if (force) await findInstalls(true);

  // Ayardaki adreste yoksa aynı servisi açık portlarda ara ve gerçek adresini kullan.
  let config = withEffectiveEndpoints(rawConfig);
  const servers = await scanListeningServers(force);
  await Promise.all(
    SERVICE_IDS.map(async (id) => {
      const moved = servers.find((s) => s.kind === id);
      if (moved && moved.base !== config.endpoints[id] && !(await isHealthy(id, config.endpoints[id]))) {
        setRuntimeEndpoint(id, moved.base);
      }
    })
  );
  config = withEffectiveEndpoints(rawConfig);

  const [ollamaRes, lmRes, comfyRes, extraLocalRes, a1111Res, telemetry] = await Promise.all([
    discoverOllama(config.endpoints.ollama),
    discoverLmStudio(config.endpoints.lmstudio),
    discoverComfyUI(config),
    discoverLocalOpenAIServers(config, servers),
    discoverA1111(config.endpoints.a1111),
    getSystemTelemetry()
  ]);

  const cloudRes = discoverCloudProviders(config);
  const cliRes = await discoverCliAgents(ollamaRes.models, lmRes.models, cloudRes.models, force);

  const a1111Provider = a1111Res.providers[0] || {
    id: 'a1111',
    name: 'A1111 / Forge',
    category: 'image',
    accent: 'amber',
    status: 'offline',
    endpoint: config.endpoints.a1111,
    description: 'Stable Diffusion WebUI',
    modelsCount: 0
  };
  const serviceProviders = { ollama: ollamaRes.provider, lmstudio: lmRes.provider, comfyui: comfyRes.provider, a1111: a1111Provider };
  await Promise.all(
    SERVICE_IDS.map(async (id) => {
      const p = serviceProviders[id];
      const service = await serviceStatus(id, rawConfig, p.status === 'online');
      p.service = service;
      p.canStartStop = service.installed;
      if (p.status !== 'online') p.status = service.installed ? 'stopped' : 'offline';
      if (service.error) p.error = service.error;
    })
  );

  const providers = [
    ...cliRes.providers,
    ollamaRes.provider,
    lmRes.provider,
    ...extraLocalRes.providers,
    ...discoverDesktopApps(extraLocalRes.providers),
    comfyRes.provider,
    ...(a1111Provider.status === 'offline' ? [] : [a1111Provider]),
    ...cloudRes.providers
  ];

  const models = [
    ...cliRes.models,
    ...ollamaRes.models,
    ...lmRes.models,
    ...extraLocalRes.models,
    ...comfyRes.models,
    ...a1111Res.models,
    ...cloudRes.models
  ];

  return { providers, models, telemetry, slow: cliRes.slow, discoveredAt: new Date().toISOString() };
}
