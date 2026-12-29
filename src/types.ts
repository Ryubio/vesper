export type ExecutionMode = 'single' | 'compare' | 'pipeline';
export type StudioView = 'command' | 'gallery' | 'memory' | 'macros';

export type ProviderCategory = 'local' | 'cloud-cli' | 'agent-cli' | 'image' | 'cloud';

export interface ProviderInfo {
  id: string;
  name: string;
  category: ProviderCategory;
  accent: string;
  status: 'online' | 'stopped' | 'offline' | 'needs_key' | 'needs_auth';
  endpoint?: string;
  description: string;
  modelsCount: number;
  loadedModels?: string[];
  hasCli?: boolean;
  canStartStop?: boolean;
  canLogin?: boolean;
  canLaunch?: boolean;
  /** Araç bulundu ama ilk yanıtı henüz gelmedi */
  checking?: boolean;
  /** Tarayıcıda süren giriş */
  login?: { phase: 'waiting' | 'done' | 'failed'; error?: string };
  /** Uygulaması kurulu ama aracı eksik: Vesper kendisi hazırlıyor */
  setup?: { phase: 'waiting' | 'downloading' | 'failed' | 'ready' | 'off'; percent: number; totalMb?: number; error?: string };
  service?: {
    installed: boolean;
    location: string;
    phase: string;
    error: string;
    autoStart: boolean;
  };
  account?: string;
  version?: string;
  error?: string;
  loras?: string[];
}

export interface AIModel {
  id: string;
  providerId: string;
  providerName: string;
  modelKey: string;
  displayName: string;
  family?: string;
  variantLabel?: string;
  efforts?: string[];
  defaultEffort?: string;
  category: ProviderCategory;
  accent: string;
  status: 'online' | 'stopped' | 'offline';
  inVram?: boolean;
  vramText?: string;
  sizeText?: string;
  meta: string;
  capabilities: string[];
  /** Klasör işini kendisi değil, onunla konuşan Aider yapar; sohbette dosyalara dokunamaz */
  viaAider?: boolean;
  tags: string[];
}

export interface TaskProfile {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  color: string;
  description: string;
  systemPrompt: string;
  modeHint: 'text' | 'agent' | 'image';
  builtin?: boolean;
}

/** Abonelikte kalan hak; group boşsa bütün modeller için geçerli */
export interface LimitRow {
  group: string;
  window: string;
  left: number;
  resetsAt: string | null;
}
export type Limits = Record<string, { at: number; rows: LimitRow[] }>;

export interface Telemetry {
  gpu: {
    name: string;
    vramUsedMb: number;
    vramTotalMb: number;
    utilizationPct: number;
    tempC: number;
  } | null;
  ram: {
    usedGb: number;
    totalGb: number;
  };
  hostname: string;
  timestamp: string;
}

export interface ToolTrace {
  id: string;
  name: string;
  input?: unknown;
  resultPreview?: string;
  isError?: boolean;
}

export interface GeneratedImage {
  url: string;
  filename: string;
  meta?: {
    checkpoint?: string;
    width?: number;
    height?: number;
    steps?: number;
    cfg?: number;
    seed?: number;
    loraName?: string;
    loraStrength?: number;
    mode?: string;
    prompt?: string;
    negativePrompt?: string;
  };
}

export interface GalleryItem {
  filename: string;
  url: string;
  createdAt: string;
  meta: {
    checkpoint?: string;
    width?: number;
    height?: number;
    steps?: number;
    cfg?: number;
    seed?: number;
    loraName?: string;
    loraStrength?: number;
    mode?: string;
    prompt?: string;
    negativePrompt?: string;
  };
}

export interface MemoryItem {
  id: string;
  content: string;
  category: string;
  enabled: boolean;
  createdAt: string;
}

export interface KnowledgeSource {
  id: string;
  label: string;
  path: string;
  enabled: boolean;
  filesCount: number;
  chunksCount: number;
  indexedAt: string;
  /** Dosya bırakılarak eklendi; kopyası Vesper'da */
  uploaded?: boolean;
}

export interface KnowledgeHit {
  score: number;
  file: string;
  fullPath: string;
  sourceId: string;
  text: string;
}

export interface SavedMacro {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  mode: ExecutionMode;
  aiIds: string[];
  taskId: string;
  promptTemplate: string;
  workDir?: string;
  useMemory: boolean;
  useKnowledge: boolean;
  pipelineSteps: PipelineStep[];
}

export interface ScheduledTask {
  id: string;
  name: string;
  aiId: string;
  taskId: string;
  prompt: string;
  scheduleType: 'interval' | 'daily';
  intervalMinutes: number;
  dailyTime: string;
  enabled: boolean;
  useMemory: boolean;
  useKnowledge: boolean;
  workDir: string;
  lastRunAt?: string | null;
  lastStatus?: 'ok' | 'error' | null;
  lastSessionId?: string;
  lastPreview?: string;
}

export interface AnalyticsSummary {
  totalRuns: number;
  localRuns: number;
  cloudRuns: number;
  totalChars: number;
  totalTokens: number;
  avgDurationMs: number;
  leaderboard: {
    aiId: string;
    provider: string;
    model: string;
    isLocal: boolean;
    runs: number;
    avgDurationMs: number;
    avgCharsPerSec: number;
    avgTokensPerSec: number;
    totalTokens: number;
  }[];
  recent: {
    id: string;
    timestamp: string;
    aiId: string;
    provider: string;
    model: string;
    taskId: string;
    mode: string;
    isLocal: boolean;
    durationMs: number;
    chars: number;
    tokens: number;
    charsPerSec: number;
    tokensPerSec: number;
    ok: boolean;
  }[];
}

export interface RunStats {
  durationMs: number;
  chars: number;
  tokens: number;
  provider: string;
  model: string;
  aborted?: boolean;
}

export interface ResponseItem {
  id: string;
  aiId: string;
  aiLabel: string;
  providerName: string;
  accent: string;
  taskId: string;
  taskLabel: string;
  stepIndex?: number;
  status: 'pending' | 'streaming' | 'done' | 'error';
  statusText?: string;
  content: string;
  thinking: string;
  tools: ToolTrace[];
  images: GeneratedImage[];
  sources?: { file: string; score: number }[];
  /** Yanıttan önce internette arananlar */
  web?: { query: string; links: { title: string; url: string }[] };
  /** Bütünü sığmadığı için yalnızca ilgili bölümleri okunan dosyalar */
  trimmed?: string[];
  notice?: string;
  error?: string;
  errorKind?: '' | 'limit' | 'auth';
  changes?: ChangeSet;
  stats?: RunStats;
  /** Claude/Antigravity'nin kendi kaydındaki sohbet. closed: açılabilir ama Vesper artık onu sürdürmez */
  thread?: { id: string; workDir: string; closed?: boolean };
  /** Seçili olduğu halde açılamayan bağlantılar */
  unlinked?: string[];
  /** AI'ın bağlı bir yerde değişiklik yapmadan önce sorduğu izinler */
  asks?: { id: string; server: string; tool: string; input: string; answer?: 'once' | 'run' | 'deny' }[];
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  added: number;
  removed: number;
  binary: boolean;
  undoable: boolean;
  state: 'pending' | 'accepted' | 'reverted';
}

export interface ChangeSet {
  id: string;
  dir: string;
  truncated: boolean;
  files: ChangedFile[];
}

export type PermissionMode = 'plan' | 'acceptEdits' | 'bypassPermissions';

/** Ajanın nerede, neyin üzerinde ve hangi yetkiyle çalışacağı. Her sohbetin kendi projesi vardır. */
export interface ProjectChoice {
  workDir: string;
  start: 'new' | 'continue';
  files: string[];
  permission: PermissionMode;
}

export interface LibraryModel {
  name: string;
  gb: number;
  use: 'chat' | 'code' | 'vision' | 'think';
  note: string;
  fit: 'gpu' | 'mixed' | 'cpu' | 'no';
  installed: boolean;
  recommended: boolean;
}

export interface ModelPull {
  name: string;
  status: string;
  done: number;
  total: number;
  error: string;
  finished: boolean;
}

export interface Attachment {
  id: string;
  name: string;
  kind: 'text' | 'image';
  size: number;
  /** Metni sunucuda duran dosyanın numarası */
  ref?: string;
  pages?: number;
  reading?: boolean;
  /** Sohbette daha önce eklenmişti */
  earlier?: boolean;
  base64?: string;
}

export interface RunTurn {
  id: string;
  mode: ExecutionMode;
  prompt: string;
  createdAt: string;
  attachments?: { name: string; kind: 'text' | 'image'; ref?: string }[];
  responses: ResponseItem[];
  judgeResponse?: ResponseItem | null;
  /** Zincirin adımları; yeniden üretirken aynı adımlar kullanılır */
  steps?: PipelineStep[];
  /** Görsel düzenleme bilgisi; yeniden üretirken aynı yer değişsin */
  edit?: Partial<RunOptions>;
}

export interface Session {
  id: string;
  title: string;
  mode: ExecutionMode;
  turns: RunTurn[];
  createdAt: string;
  updatedAt: string;
  pinned?: boolean;
  renamed?: boolean;
  /** Kullanıcının koyduğu klasörün adı */
  folder?: string;
  /** Dallandığı sohbet */
  branchOf?: { id: string; title: string };
  project?: ProjectChoice;
  /** Eski turların özeti; turnId özetin kapsadığı son tur */
  memo?: { turnId: string; text: string };
}

export interface PipelineStep {
  id: string;
  aiId: string;
  taskId: string;
  instruction: string;
}

export interface RouteSuggestion {
  recommendedAiId: string;
  recommendedTaskId: string;
  reason: string;
  suggestedPipeline?: { aiId: string; taskId: string; note: string }[] | null;
  routedBy: string;
}

export interface PublicConfig {
  endpoints: {
    ollama: string;
    lmstudio: string;
    comfyui: string;
    a1111?: string;
  };
  cloudKeyStatus: Record<
    string,
    { configured: boolean; source: 'saved' | 'env' | 'none'; masked: string }
  >;
  customProviders: {
    id: string;
    name: string;
    baseUrl: string;
    hasKey: boolean;
    apiKeyMasked: string;
    models: string[];
  }[];
  customTasks: TaskProfile[];
  defaultWorkDir: string;
  routerAiId: string;
  autoVramHandoff: boolean;
  favoriteAiIds: string[];
  macros: SavedMacro[];
  schedules: ScheduledTask[];
  homeDir: string;
  autoStart: Record<string, boolean>;
  comfyuiDir: string;
  comfyuiArgs: string;
  dataDir: string;
  uiMode: 'simple' | 'full';
  limitFallback: 'ask' | 'auto';
  updateRepo: string;
}

/** Var olan görseli düzenleme; mask: beyaz yerler değişir */
export interface ImageEdit {
  op: 'inpaint' | 'upscale';
  size: { width: number; height: number };
  mask?: string;
  region?: { x: number; y: number; width: number; height: number };
  factor?: number;
  prompt?: string;
}

export interface RunOptions {
  temperature: number;
  systemPrompt: string;
  workDir: string;
  permissionMode: PermissionMode;
  enableTools: boolean;
  useMemory: boolean;
  useKnowledge: boolean;
  imageWidth: number;
  imageHeight: number;
  imageSteps: number;
  imageCfg: number;
  imageSeed: string;
  imageDenoise: number;
  loraName: string;
  loraStrength: number;
  initImageFilename: string;
  imageEdit?: ImageEdit;
  negativePrompt: string;
  enhancePrompt: boolean;
  enhancerAiId: string;
  useConnectors: boolean;
  /** Claude dışındaki AI'a bağlantılardaki bilgiyi Claude getirir */
  linkHelper: boolean;
  useWeb: boolean;
}
