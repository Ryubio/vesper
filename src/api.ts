import { LANG, tr } from './utils/i18n';
import type {
  AIModel,
  AnalyticsSummary,
  ChangeSet,
  GalleryItem,
  KnowledgeHit,
  KnowledgeSource,
  LibraryModel,
  MemoryItem,
  ModelPull,
  ProviderInfo,
  PublicConfig,
  RouteSuggestion,
  SavedMacro,
  ScheduledTask,
  Session,
  Limits,
  TaskProfile,
  Telemetry
} from './types';

export interface DiscoveryResponse {
  providers: ProviderInfo[];
  models: AIModel[];
  telemetry: Telemetry;
  tasks: TaskProfile[];
  defaultWorkDir: string;
  routerAiId: string;
  autoVramHandoff: boolean;
  favoriteAiIds: string[];
  macros: SavedMacro[];
  schedules: ScheduledTask[];
  memoryCount: number;
  knowledgeCount: number;
  galleryCount: number;
  theme?: unknown;
  packaged?: boolean;
  uiMode: 'simple' | 'full';
  limitFallback: 'ask' | 'auto';
  version: string;
  discoveredAt: string;
  /** Araçlar zamanında cevap veremedi; biraz sonra yeniden sorulmalı */
  slow?: boolean;
  /** Ayarlarda açık olan bağlantı (MCP) sayısı */
  connectorsOn?: number;
}

export async function fetchDiscovery(force = false): Promise<DiscoveryResponse> {
  const res = await fetch(`/api/discovery${force ? '?force=1' : ''}`);
  if (!res.ok) throw new Error('AI taraması başarısız oldu.');
  const data: DiscoveryResponse = await res.json();
  if (LANG === 'tr') return data;
  // Sunucudan Türkçe gelen etiketler tek yerde çevrilir
  return {
    ...data,
    tasks: data.tasks.map((t) => ({ ...t, label: tr(t.label), shortLabel: t.shortLabel && tr(t.shortLabel), description: tr(t.description) })),
    models: data.models.map((m) => ({ ...m, family: m.family && tr(m.family), providerName: tr(m.providerName), meta: tr(m.meta), tags: m.tags.map(tr) })),
    providers: data.providers.map((p) => ({ ...p, name: tr(p.name), description: p.description && tr(p.description) }))
  };
}

export async function fetchTelemetry(): Promise<Telemetry> {
  const res = await fetch('/api/telemetry');
  if (!res.ok) throw new Error('Telemetri alınamadı.');
  return res.json();
}

export async function fetchConfig(): Promise<PublicConfig> {
  const res = await fetch('/api/config');
  if (!res.ok) throw new Error('Ayarlar okunamadı.');
  return res.json();
}

export async function saveConfigApi(payload: Record<string, unknown>): Promise<{ ok: boolean; config: PublicConfig }> {
  const res = await fetch('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Ayarlar kaydedilemedi.');
  return data;
}

export async function testProviderApi(payload: {
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
}): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  const res = await fetch('/api/providers/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

async function postJson<T = { ok: boolean; output?: string }>(url: string, body?: unknown, method = 'POST'): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tr(data.error) || `İşlem başarısız (${res.status})`);
  return data;
}

export const controlServiceApi = (id: string, action: 'start' | 'stop') => postJson(`/api/services/${id}/${action}`);
export const setAutoStartApi = (id: string, enabled: boolean) =>
  postJson(`/api/services/${id}/autostart`, { enabled }, 'PUT');
export const launchAppApi = (providerId: string) => postJson(`/api/apps/${providerId}/launch`);
export const loginProviderApi = (providerId: string, terminal = false) => postJson(`/api/providers/${providerId}/login`, { terminal });
export const setupToolApi = (providerId: string, on: boolean) => postJson(`/api/setup/${providerId}`, undefined, on ? 'POST' : 'DELETE');
export const fetchSetup = () =>
  getJson<{ tools: Record<string, NonNullable<ProviderInfo['setup']>>; logins: Record<string, NonNullable<ProviderInfo['login']>> }>('/api/setup');
export const openThreadApi = (provider: string, thread: { id: string; workDir: string }, where: 'app' | 'terminal') =>
  postJson('/api/threads/open', { provider, id: thread.id, workDir: thread.workDir, where });
export const shutdownApi = () => postJson('/api/shutdown');
/** login: null ise bu sistemde ayarlanamıyor. */
/** Bağlantı (MCP): Claude'un kullanabildiği dış yer */
export interface Connector {
  name: string;
  label: string;
  address: string;
  status: 'ready' | 'auth' | 'failed';
  owner: 'account' | 'plugin' | 'mine';
  removable: boolean;
  login: { phase: 'waiting' | 'done' | 'failed'; error?: string } | null;
}
export interface ConnectorInfo { on: string[]; list: Connector[] }
const connectorUrl = (name = '', rest = '') => `/api/connectors${name && `/${encodeURIComponent(name)}`}${rest}`;
export const fetchConnectors = (fresh = false) => getJson<ConnectorInfo>(connectorUrl() + (fresh ? '?fresh=1' : ''));
export const chooseConnectors = (on: string[]) => postJson<ConnectorInfo>(connectorUrl(), { on }, 'PUT');
export const addConnector = (name: string, address: string) => postJson<ConnectorInfo>(connectorUrl(), { name, address });
export const removeConnector = (name: string) => postJson<ConnectorInfo>(connectorUrl(name), {}, 'DELETE');
export const loginConnector = (name: string) => postJson<ConnectorInfo>(connectorUrl(name, '/login'));
export const answerAsk = (id: string, answer: 'once' | 'run' | 'deny') => postJson(`/api/asks/${id}`, { answer });

/** Her yerden açan kısayollar: seçili yazı ve ekranın bir yeri. command: masaüstü desteklenmiyorsa elle eklenecek komut */
interface QuickKey { key: string; keys: { id: string; label: string }[]; command: string }
export interface QuickInfo { quick: QuickKey; shot: QuickKey; supported: boolean }
export const fetchQuick = () => getJson<QuickInfo>('/api/quick');
export const saveQuickApi = (kind: 'quick' | 'shot', key: string) => postJson<QuickInfo>('/api/quick', { kind, key }, 'PUT');
export const fetchQuickOffer = (id: string) => getJson<{ text: string; image: string }>(`/api/quick/${encodeURIComponent(id)}`);

export interface AutoBackup { on: boolean; dir: string; error: string; list: { name: string; day: string; size: number }[] }
export const fetchAutoBackup = () => getJson<AutoBackup>('/api/backup/auto');
export const saveAutoBackup = (patch: { on?: boolean; dir?: string }) => postJson<AutoBackup>('/api/backup/auto', patch, 'PUT');
export const restoreAutoBackup = (name: string) => postJson<{ sessions: number; memories: number; images: number }>(`/api/backup/auto/${encodeURIComponent(name)}/restore`);

async function sendFile<T>(url: string, file: File): Promise<T> {
  const res = await fetch(`${url}?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tr(data.error || '') || (res.status === 413 ? 'Dosya çok büyük.' : 'Dosya okunamadı.'));
  return data;
}
/** Dosyanın metnini sunucu çıkarır; sohbet onu numarasıyla hatırlar. */
export const readFileApi = (file: File) => sendFile<{ ref: string; chars: number; pages: number }>('/api/documents/read', file);
export const shelveFileApi = (file: File) => sendFile<{ source: KnowledgeSource }>('/api/knowledge/upload', file);

export interface StartupInfo { login: boolean | null; quitWithWindow: boolean }
export const fetchStartup = () => getJson<StartupInfo>('/api/startup');
export const saveStartupApi = (patch: { login?: boolean; quitWithWindow?: boolean }) => postJson<StartupInfo>('/api/startup', patch, 'PUT');
export async function fetchServiceLog(id: string): Promise<string> {
  const data = await fetch(`/api/services/${id}/log`).then((r) => r.json());
  return data.log || 'Henüz günlük kaydı yok.';
}

export async function unloadOllamaModel(model: string): Promise<void> {
  const res = await fetch('/api/services/ollama/unload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model })
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(tr(data.error) || 'Model VRAM’den boşaltılamadı.');
  }
}

export async function cleanupAllVram(): Promise<{
  ok: boolean;
  unloadedOllama: string[];
  freedComfy: boolean;
  freedLm: boolean;
  beforeGpu: Telemetry['gpu'];
  afterGpu: Telemetry['gpu'];
}> {
  const res = await fetch('/api/services/vram/cleanup', { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'VRAM temizlenemedi.');
  return data;
}

export async function saveFavoritesApi(favoriteAiIds: string[]): Promise<string[]> {
  const res = await fetch('/api/favorites', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ favoriteAiIds })
  });
  const data = await res.json();
  return data.favoriteAiIds || favoriteAiIds;
}

export async function fetchMemoriesApi(): Promise<MemoryItem[]> {
  const res = await fetch('/api/memory');
  const data = await res.json();
  return data.memories || [];
}

export async function addMemoryApi(content: string, category: string): Promise<MemoryItem> {
  const res = await fetch('/api/memory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, category, enabled: true })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Hafıza eklenemedi.');
  return data.memory;
}

export async function updateMemoryApi(id: string, patch: Partial<MemoryItem>): Promise<void> {
  await fetch(`/api/memory/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
}

export async function deleteMemoryApi(id: string): Promise<void> {
  await fetch(`/api/memory/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchKnowledgeApi(): Promise<{ sources: KnowledgeSource[]; totalChunks: number }> {
  const res = await fetch('/api/knowledge');
  return res.json();
}

export async function indexKnowledgeApi(targetPath: string, label?: string): Promise<{ source: KnowledgeSource; summary: { sources: KnowledgeSource[]; totalChunks: number } }> {
  const res = await fetch('/api/knowledge/index', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: targetPath, label })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Klasör okunamadı.');
  return data;
}

export async function toggleKnowledgeApi(id: string, enabled: boolean): Promise<void> {
  await fetch(`/api/knowledge/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled })
  });
}

export async function deleteKnowledgeApi(id: string): Promise<void> {
  await fetch(`/api/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function searchKnowledgeApi(query: string): Promise<KnowledgeHit[]> {
  const res = await fetch('/api/knowledge/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, topK: 6 })
  });
  const data = await res.json();
  return data.hits || [];
}

export async function fetchGalleryApi(): Promise<GalleryItem[]> {
  const res = await fetch('/api/gallery');
  const data = await res.json();
  return data.items || [];
}

export async function deleteGalleryApi(filename: string): Promise<void> {
  await fetch(`/api/gallery/${encodeURIComponent(filename)}`, { method: 'DELETE' });
}

export async function fetchAnalyticsApi(): Promise<AnalyticsSummary> {
  const res = await fetch('/api/analytics');
  return res.json();
}

export async function clearAnalyticsApi(): Promise<void> {
  await fetch('/api/analytics', { method: 'DELETE' });
}

export async function saveMacroApi(macro: Partial<SavedMacro>, existing: SavedMacro[]): Promise<SavedMacro[]> {
  const res = await fetch('/api/macros', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...macro, existing })
  });
  const data = await res.json();
  return data.macros || [];
}

export async function deleteMacroApi(id: string, existing: SavedMacro[]): Promise<SavedMacro[]> {
  const res = await fetch(`/api/macros/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ existing })
  });
  const data = await res.json();
  return data.macros || [];
}

export async function saveScheduleApi(sched: Partial<ScheduledTask>): Promise<ScheduledTask[]> {
  const res = await fetch('/api/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sched)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Zamanlama kaydedilemedi.');
  return data.schedules || [];
}

export async function toggleScheduleApi(id: string, enabled: boolean): Promise<ScheduledTask[]> {
  const res = await fetch(`/api/schedules/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled })
  });
  const data = await res.json();
  return data.schedules || [];
}

export async function deleteScheduleApi(id: string): Promise<ScheduledTask[]> {
  const res = await fetch(`/api/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const data = await res.json();
  return data.schedules || [];
}

export async function runScheduleNowApi(id: string): Promise<{ ok: boolean; sessionId?: string; schedules: ScheduledTask[]; error?: string }> {
  const res = await fetch(`/api/schedules/${encodeURIComponent(id)}/run`, { method: 'POST' });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Görev çalıştırılamadı.');
  return data;
}

export async function listDirectory(dirPath?: string): Promise<{
  current: string;
  parent: string | null;
  home: string;
  entries: { name: string; path: string }[];
}> {
  const q = dirPath ? `?path=${encodeURIComponent(dirPath)}` : '';
  const res = await fetch(`/api/fs/list${q}`);
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Klasör listelenemedi.');
  return data;
}

export async function fetchSessions(): Promise<Session[]> {
  const res = await fetch('/api/sessions');
  if (!res.ok) return [];
  const data = await res.json();
  return data.sessions || [];
}

export async function persistSession(session: Session): Promise<void> {
  await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session)
  });
}

export async function removeSessionApi(id: string): Promise<void> {
  await fetch(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function suggestRoute(prompt: string, routerAiId?: string): Promise<RouteSuggestion> {
  const res = await fetch('/api/route-suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, routerAiId })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(tr(data.error) || 'Öneri alınamadı.');
  return data;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tr(data.error) || `İşlem başarısız (${res.status})`);
  return data;
}

export const fetchLimits = (fresh = false) => getJson<{ limits: Limits }>(`/api/limits${fresh ? '?fresh=1' : ''}`).then((d) => d.limits);

export const patchSessionApi = (id: string, patch: { title?: string; pinned?: boolean; folder?: string }) =>
  postJson(`/api/sessions/${encodeURIComponent(id)}`, patch, 'PATCH');

// --- Projeler ---
export interface ProjectInfo {
  path: string;
  name: string;
  kind: string;
  empty: boolean;
  filesCount: number;
  truncated: boolean;
  tooBroad: boolean;
  writable: boolean;
  files: { path: string; size: number; mtimeMs: number }[];
}
export const fetchProjects = () =>
  getJson<{ recent: { path: string; name: string; lastUsed: string }[]; newProjectsDir: string; home: string }>('/api/projects');
export const fetchProjectInfo = (dir: string) => getJson<ProjectInfo>(`/api/projects/info?path=${encodeURIComponent(dir)}`);
export const createProjectApi = (name: string, parent: string) =>
  postJson<{ ok: boolean; path: string }>('/api/projects/create', { name, parent });

// --- Dosya değişiklikleri ---
export interface FileDiff {
  path: string;
  note?: string;
  hunks: { oldStart: number; newStart: number; lines: [' ' | '+' | '-', string][] }[];
}
export const fetchDiff = (id: string, path: string) => getJson<FileDiff>(`/api/changes/${id}/diff?path=${encodeURIComponent(path)}`);
export const changeActionApi = (id: string, action: 'accept' | 'revert' | 'reapply', paths?: string[], force = false) =>
  postJson<{ set: ChangeSet; conflicts: string[] }>(`/api/changes/${id}/${action}`, { paths, force });
export const previewFileApi = (dir: string, path: string) => postJson<{ url: string }>('/api/preview', { dir, path });

// --- Model kitaplığı ---
export interface LibraryInfo {
  ollama: { installed: boolean; running: boolean };
  gpu: { name: string; vramGb: number } | null;
  ramGb: number;
  diskGb: number | null;
  models: LibraryModel[];
  owned: { name: string; gb: number }[];
  pulls: ModelPull[];
}
export const fetchLibrary = () => getJson<LibraryInfo>('/api/library');
export const fetchPulls = () => getJson<{ pulls: ModelPull[] }>('/api/library/pulls');
export const pullModelApi = (name: string) => postJson('/api/library/pull', { name });
export const cancelPullApi = (name: string) => postJson('/api/library/cancel', { name });
export const deleteModelApi = (name: string) => postJson('/api/library/delete', { name });

// --- Telefon, yedek, güncelleme, tanı ---
export interface RemoteStatus {
  enabled: boolean;
  error: string;
  urls: string[];
  code: string;
  expiresAt: number;
  devices: { id: string; name: string; createdAt: string; lastSeen: string }[];
}
export const fetchRemote = () => getJson<RemoteStatus>('/api/remote');
export const enableRemoteApi = (enabled: boolean) => postJson<RemoteStatus>('/api/remote/enable', { enabled });
export const newRemoteCodeApi = () => postJson<RemoteStatus>('/api/remote/code');
export const removeDeviceApi = (id: string) => postJson<RemoteStatus>(`/api/remote/devices/${id}`, {}, 'DELETE');
export const fetchRemoteMe = () => getJson<{ remote: boolean; paired: boolean }>('/api/remote/me');
export const pairApi = (code: string) => postJson('/api/remote/pair', { code });

export interface UpdateInfo {
  configured: boolean;
  version: string;
  latest?: string;
  available?: boolean;
  /** Vesper kendisi indirip kurabilir */
  installable?: boolean;
  sizeMb?: number;
  url?: string;
  note?: string;
  notes?: string;
}
export interface UpdateState { phase: 'idle' | 'downloading' | 'restarting' | 'failed'; percent: number; totalMb?: number; error?: string }
export const fetchUpdateState = () => getJson<UpdateState>('/api/update/status');
export const installUpdateApi = () => postJson('/api/update/install');
export const fetchHealth = () => getJson<{ version?: string }>('/api/health');
export const fetchUpdate = (force = false) => getJson<UpdateInfo>(`/api/update${force ? '?force=1' : ''}`);
export const fetchDiagnostics = () => getJson<{ text: string }>('/api/diagnostics');
export async function restoreBackupApi(file: File): Promise<{ sessions: number; memories: number; images: number }> {
  const res = await fetch('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tr(data.error) || 'Yedek yüklenemedi.');
  return data;
}

// --- Çalışan işler ---
export interface ServerRun {
  runId: string;
  sessionId: string;
  turnId: string;
  done: boolean;
}
export const fetchRuns = () => getJson<{ runs: ServerRun[] }>('/api/runs').then((d) => d.runs, () => []);
export const stopRunApi = (runId: string) => postJson(`/api/runs/${runId}/stop`);
export const forgetRunApi = (runId: string) => postJson(`/api/runs/${runId}`, {}, 'DELETE').catch(() => {});

class HttpError extends Error {}

/** İşi başlatır (start) ya da sürmekte olana bağlanır. Bağlantı koparsa kaldığı yerden devam eder. */
export async function followRun(
  runId: string,
  start: { url: string; body: unknown } | null,
  signal: AbortSignal,
  onEvent: (event: Record<string, unknown>) => void
): Promise<void> {
  let next = 0;
  let fails = 0;
  let fresh = start;
  for (;;) {
    try {
      const track = (evt: Record<string, unknown>) => {
        next = Number(evt._i) + 1;
        fails = 0;
        onEvent(evt);
      };
      if (fresh) await streamSse(fresh.url, fresh.body, signal, track);
      else await streamSse(`/api/runs/${runId}/events?from=${next}`, null, signal, track);
      return;
    } catch (err) {
      if (signal.aborted || err instanceof HttpError) throw err;
      if (++fails > 60) throw new Error('Vesper’e bağlanılamıyor.');
      if (fresh && next === 0 && fails > 3) throw new Error('Vesper’e bağlanılamıyor.');
      if (next > 0) fresh = null;
      onEvent({ type: 'status', text: 'Bağlantı koptu, yeniden bağlanılıyor...' });
      await new Promise((r) => setTimeout(r, Math.min(500 * fails, 4000)));
    }
  }
}

export async function streamSse(
  url: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (event: Record<string, unknown>) => void
): Promise<void> {
  const res = await fetch(
    url,
    body === null
      ? { signal }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
  );

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    let message = text;
    try {
      message = JSON.parse(text).error || text;
    } catch {}
    throw new HttpError(tr(message) || `Sunucu hatası (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const flushParts = (parts: string[]) => {
    for (const part of parts) {
      const lines = part.split('\n');
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent(JSON.parse(raw));
        } catch {}
      }
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        if (buffer.trim()) flushParts([buffer]);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      flushParts(parts);
    }
  } finally {
    reader.releaseLock();
  }
}
