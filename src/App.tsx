import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PanelLeftOpen,
  MessageSquare,
  Columns2,
  GitBranch,
  Split,
  Settings,
  Cpu,
  Cloud,
  Image as ImageIcon,
  Terminal,
  Sparkles,
  User,
  Paperclip,
  Zap,
  BookOpen,
  Scale,
  Download,
  Search,
  Pencil,
  Upload,
  RotateCcw,
  History
} from 'lucide-react';
import {
  cleanupAllVram,
  controlServiceApi,
  fetchDiscovery,
  fetchSessions,
  fetchTelemetry,
  fetchSetup,
  readFileApi,
  launchAppApi,
  loginProviderApi,
  openThreadApi,
  setupToolApi,
  fetchRuns,
  followRun,
  forgetRunApi,
  patchSessionApi,
  fetchLimits,
  persistSession,
  removeSessionApi,
  saveConfigApi,
  saveFavoritesApi,
  setAutoStartApi,
  shutdownApi,
  stopRunApi,
  suggestRoute,
  fetchUpdate,
  type UpdateInfo,
  unloadOllamaModel
} from './api';
import { parseNaturalOrchestration } from './utils/orchestrator';
import {
  aiLabel,
  baseAiId,
  findModel,
  isImageAiId,
  isImageModel,
  rememberEffort,
  resolveAiId,
  withEffort,
  defaultTextModel
} from './utils/models';
import { applyTheme, cachedTheme, cacheTheme, normalizeTheme, type ThemeSettings } from './utils/theme';
import { canNotify, notifyAsked, notifyDone, setNotify } from './utils/browser';
import { wantsFileWork } from './utils/filework';
import { tr } from './utils/i18n';
import {
  applyRunEvent,
  buildHistory,
  closeStale,
  fallbackModels,
  closeThreads,
  earlierFiles,
  makeRunId,
  makeSession,
  responseStub,
  openThread,
  parseRunId,
  resetRun,
  savedFiles,
  seesImages,
  settleRun,
  type RunKind
} from './utils/runs';
import { exportMarkdown } from './utils/exportChat';
import { ImageEditor, type EditRequest } from './components/ImageEditor';
import type {
  AIModel,
  Limits,
  GeneratedImage,
  Attachment,
  ChangeSet,
  ExecutionMode,
  GalleryItem,
  PipelineStep,
  ProjectChoice,
  ProviderInfo,
  ResponseItem,
  RouteSuggestion,
  RunOptions,
  RunTurn,
  SavedMacro,
  ScheduledTask,
  Session,
  StudioView,
  TaskProfile,
  Telemetry
} from './types';
import { Sidebar } from './components/Sidebar';
import { AiPickerModal } from './components/AiPickerModal';
import { ProjectModal } from './components/ProjectModal';
import { ModelLibrary } from './components/ModelLibrary';
import { PreviewPanel, PreviewProvider, type PreviewTarget } from './components/PreviewPanel';
import { SimpleHome } from './components/SimpleHome';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { PipelineBuilder } from './components/PipelineBuilder';
import { ResponseCardView } from './components/ResponseCardView';
import { CommandDock } from './components/CommandDock';
import { GalleryView } from './components/GalleryView';
import { MemoryKnowledgeView } from './components/MemoryKnowledgeView';
import { MacrosSchedulesView } from './components/MacrosSchedulesView';
import { CommandPalette } from './components/CommandPalette';
import { AiSelect } from './components/EffortMenu';
import { NoAiGuide } from './components/NoAiGuide';


/** Bir gönderimin bütün seçimleri; proje sorusu açılırsa cevaptan sonra aynen sürer. */
interface RunRequest {
  /** Boşsa açık olan sohbet */
  sessionId?: string;
  mode?: ExecutionMode;
  prompt?: string;
  aiId?: string;
  compareIds?: string[];
  taskId?: string;
  steps?: PipelineStep[];
  attachments?: Attachment[];
  options?: Partial<RunOptions>;
  project?: ProjectChoice;
}

const IMAGE_MAX = 12 * 1024 * 1024;
const FILE_MAX = 60 * 1024 * 1024;
const isPhone = () => window.innerWidth < 768;

export default function App({ remote = false }: { remote?: boolean }) {
  const [sidebarOpen, setSidebarOpen] = useState(!isPhone());
  const [view, setView] = useState<StudioView>('command');
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [models, setModels] = useState<AIModel[]>([]);
  const [tasks, setTasks] = useState<TaskProfile[]>([]);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [discovering, setDiscovering] = useState(true);

  const [autoVramHandoff, setAutoVramHandoff] = useState(true);
  const [connectorsOn, setConnectorsOn] = useState(0);
  const [favoriteAiIds, setFavoriteAiIds] = useState<string[]>([]);
  const [macros, setMacros] = useState<SavedMacro[]>([]);
  const [schedules, setSchedules] = useState<ScheduledTask[]>([]);
  const [memoryCount, setMemoryCount] = useState(0);
  const [knowledgeCount, setKnowledgeCount] = useState(0);
  const [galleryCount, setGalleryCount] = useState(0);

  // Oturumların tek doğru kaynağı ref'tir; akan yanıtlar ekrana kısa aralıklarla topluca yansıtılır.
  const sessionsRef = useRef<Session[]>([]);
  const flushTimer = useRef(0);
  const [sessions, setSessions] = useState<Session[]>(() => (sessionsRef.current = [makeSession()]));
  const [activeId, setActiveId] = useState(() => sessionsRef.current[0].id);
  const activeSession = sessions.find((s) => s.id === activeId) || sessions[0];
  const branchParent = activeSession?.branchOf && sessions.find((s) => s.id === activeSession.branchOf?.id);
  const [mode, setMode] = useState<ExecutionMode>('single');
  /** Düzenleme ekranında açık görsel: galerideki dosya ya da eklenen resim */
  const [editing, setEditing] = useState<{ url: string; filename?: string; attachment?: Attachment; meta?: GalleryItem['meta'] } | null>(null);

  const [selectedAiId, setSelectedAiId] = useState('');
  const [compareAiIds, setCompareAiIds] = useState<string[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState('chat');
  const [pipelineSteps, setPipelineSteps] = useState<PipelineStep[]>([]);
  const [judgeAiId, setJudgeAiId] = useState('');

  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [options, setOptions] = useState<RunOptions>({
    temperature: 0.7,
    systemPrompt: '',
    workDir: '',
    permissionMode: 'plan',
    enableTools: false,
    useMemory: true,
    useKnowledge: false,
    imageWidth: 1024,
    imageHeight: 1024,
    imageSteps: 24,
    imageCfg: 6.5,
    imageSeed: '',
    imageDenoise: 0.65,
    loraName: '',
    loraStrength: 0.8,
    initImageFilename: '',
    negativePrompt:
      'lowres, bad anatomy, bad hands, blurry, watermark, signature, text, cropped, worst quality, low quality',
    enhancePrompt: true,
    enhancerAiId: '',
    useConnectors: true,
    linkHelper: false,
    useWeb: false
  });

  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Oturum başına bir iş; başka sohbete geçmek süren işi etkilemez
  const runsRef = useRef<Record<string, { runId: string; controller: AbortController }>>({});
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const running = runningIds.includes(activeSession.id);
  const attachmentsByTurn = useRef(new Map<string, Attachment[]>());
  const lastSessionLoad = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);

  const [aiPickerOpen, setAiPickerOpen] = useState(false);
  const [projectAsk, setProjectAsk] = useState<{ req: RunRequest | null; aiId: string } | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [uiMode, setUiMode] = useState<'simple' | 'full'>('full');
  const [limitFallback, setLimitFallback] = useState<'ask' | 'auto'>('ask');
  const limitFallbackRef = useRef(limitFallback);
  limitFallbackRef.current = limitFallback;
  const simple = uiMode === 'simple';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const openSettings = (tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [suggestion, setSuggestion] = useState<RouteSuggestion | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [shareMultiHistory, setShareMultiHistory] = useState(true);
  const [toast, setToast] = useState('');
  const [theme, setTheme] = useState<ThemeSettings>(cachedTheme);
  const themeSaveTimer = useRef(0);
  const themeTouched = useRef(false);

  const handleThemeChange = useCallback((next: ThemeSettings) => {
    themeTouched.current = true;
    setTheme(next);
    applyTheme(next);
    cacheTheme(next);
    window.clearTimeout(themeSaveTimer.current);
    themeSaveTimer.current = window.setTimeout(() => saveConfigApi({ theme: next }).catch(() => {}), 500);
  }, []);

  const [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null);
  const showToast = useCallback((msg: string, action?: { label: string; run: () => void }) => {
    setToast(tr(msg));
    setToastAction(action || null);
    setTimeout(() => setToast((cur) => (cur === tr(msg) ? '' : cur)), action ? 12000 : 3800);
  }, []);


  const slowRetries = useRef(0);
  const autoPicked = useRef(''); // kullanıcı değil Vesper seçtiyse o AI
  const loadDiscovery = useCallback(async (force = false) => {
    setDiscovering(true);
    try {
      const data = await fetchDiscovery(force);
      setProviders(data.providers);
      setModels(data.models);
      setTasks(data.tasks);
      setTelemetry(data.telemetry);
      setAutoVramHandoff(data.autoVramHandoff !== false);
      setConnectorsOn(data.connectorsOn || 0);
      setFavoriteAiIds(data.favoriteAiIds || []);
      setMacros(data.macros || []);
      setSchedules(data.schedules || []);
      setMemoryCount(data.memoryCount || 0);
      setKnowledgeCount(data.knowledgeCount || 0);
      setGalleryCount(data.galleryCount || 0);
      // Araçlar ilk açılışta geç cevap verebilir (virüs taraması gibi); kullanıcı "Yeniden tara"ya basmak zorunda kalmasın
      if (data.slow && slowRetries.current++ < 15) setTimeout(() => loadDiscovery(false), 6000);
      setUiMode(data.uiMode === 'simple' ? 'simple' : 'full');
      setLimitFallback(data.limitFallback === 'auto' ? 'auto' : 'ask');
      if (data.theme && !themeTouched.current) {
        const saved = normalizeTheme(data.theme);
        setTheme(saved);
        applyTheme(saved);
        cacheTheme(saved);
      }

      const onlineText = data.models.filter((m) => m.status === 'online' && !isImageModel(m));
      const allText = data.models.filter((m) => !isImageModel(m));
      const textPool = onlineText.length > 0 ? onlineText : allText;
      const primaryText = defaultTextModel(textPool) || data.models[0];
      const secondaryText =
        textPool.find(
          (m) => m.providerId !== primaryText?.providerId && m.category !== 'agent-cli' && !/fable|opus/i.test(m.modelKey)
        ) ||
        textPool.find((m) => m.id !== primaryText?.id && m.providerId !== primaryText?.providerId) ||
        textPool.find((m) => m.id !== primaryText?.id);
      const localGeneral =
        textPool.find((m) => m.category === 'local' && !/coder/i.test(m.modelKey)) ||
        textPool.find((m) => m.category === 'local') ||
        primaryText;
      const localCoder =
        textPool.find((m) => m.category === 'local' && /coder|code/i.test(m.modelKey)) ||
        localGeneral;

      const idOf = (m?: AIModel) => (m ? withEffort(m) : '');

      setOptions((prev) => ({
        ...prev,
        workDir: prev.workDir || data.defaultWorkDir,
        enhancerAiId: resolveAiId(data.models, prev.enhancerAiId) || idOf(localGeneral)
      }));

      // Kendiliğinden seçilen AI görsel modeliyse ya da kapalıysa, sohbet edebilen bir AI hazır olunca ona geçilir
      const chosen = findModel(data.models, autoPicked.current);
      const upgrade = onlineText.length > 0 && (!chosen || isImageModel(chosen) || chosen.status !== 'online');
      const auto = idOf(primaryText);
      const before = autoPicked.current;
      setSelectedAiId((prev) => (upgrade && prev === before ? auto : resolveAiId(data.models, prev) || auto));
      if (!before || upgrade) {
        autoPicked.current = auto;
        if (isImageModel(primaryText)) setSelectedTaskId('image');
        else if (isImageModel(chosen)) setSelectedTaskId((prev) => (prev === 'image' ? 'chat' : prev));
      }

      setJudgeAiId((prev) => {
        return resolveAiId(data.models, prev) || idOf(primaryText);
      });

      setCompareAiIds((prev) => {
        const valid = prev.map((id) => resolveAiId(data.models, id)).filter(Boolean);
        if (valid.length > 0) return Array.from(new Set(valid));
        return Array.from(
          new Set([idOf(primaryText), idOf(secondaryText), idOf(localGeneral)].filter(Boolean))
        ).slice(0, 2);
      });

      setPipelineSteps((prev) => {
        if (prev.length > 0) return prev;
        const step1Ai = idOf(localCoder) || idOf(primaryText);
        const step2Ai =
          (primaryText && primaryText.id !== localCoder?.id ? idOf(primaryText) : idOf(secondaryText)) || step1Ai;
        return [
          {
            id: 'step-1',
            aiId: step1Ai,
            taskId: 'code',
            instruction: 'İsteğe uygun ilk çözümü/taslağı hızlıca üret.'
          },
          {
            id: 'step-2',
            aiId: step2Ai,
            taskId: 'debug',
            instruction: 'İlk adımın çıktısını incele, eksiklerini gider ve mükemmel hale getir.'
          }
        ];
      });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'AI taraması başarısız');
    } finally {
      setDiscovering(false);
    }
  }, [showToast]);

  const commit = useCallback((next: Session[], now = false) => {
    sessionsRef.current = next;
    if (now) {
      window.clearTimeout(flushTimer.current);
      flushTimer.current = 0;
      setSessions(next);
    } else if (!flushTimer.current) {
      flushTimer.current = window.setTimeout(() => {
        flushTimer.current = 0;
        setSessions(sessionsRef.current);
      }, 50);
    }
  }, []);

  const mutate = useCallback(
    (id: string, fn: (s: Session) => Session, now = false): Session | undefined => {
      let out: Session | undefined;
      const next = sessionsRef.current.map((s) => (s.id === id ? (out = fn(s)) : s));
      if (out) commit(next, now);
      return out;
    },
    [commit]
  );

  /** Boş taslaklar birikmesin; yeni sohbet her zaman listedeki tek boş oturumdur. */
  const openNewSession = () => {
    const fresh = { ...makeSession(mode), project: undefined };
    commit([fresh, ...sessionsRef.current.filter((s) => s.turns.length > 0 || runsRef.current[s.id])], true);
    setActiveId(fresh.id);
    setView('command');
    setSuggestion(null);
    setPreview(null);
    if (isPhone()) setSidebarOpen(false);
  };

  const openSession = (s: Session) => {
    setActiveId(s.id);
    setView('command');
    setPreview(null);
    autoScrollRef.current = true;
    if (!simple) setMode(s.mode);
    const last = s.turns[s.turns.length - 1];
    const lastResp = last?.mode === 'single' ? last.responses[last.responses.length - 1] : undefined;
    // Tarama henüz bitmediyse kimliği olduğu gibi al; tarama bitince doğrulanır
    const aiId = lastResp && (models.length > 0 ? resolveAiId(models, lastResp.aiId) : lastResp.aiId);
    if (lastResp && aiId) {
      setSelectedAiId(aiId);
      setSelectedTaskId(lastResp.taskId);
    }
    if (isPhone()) setSidebarOpen(false);
  };

  /** Sunucudaki işi izler: yeni başlatır ya da sürmekte olana bağlanır. Bittiğinde oturumu kaydeder. */
  const follow = useCallback(
    async (sessionId: string, turnId: string, runId: string, start: { url: string; body: Record<string, unknown> } | null) => {
      const { kind, target } = parseRunId(runId);
      const controller = new AbortController();
      runsRef.current[sessionId] = { runId, controller };
      setRunningIds(Object.keys(runsRef.current));
      const began = Date.now();
      let failure = '';
      try {
        await followRun(
          runId,
          start && { url: start.url, body: { ...start.body, runId, sessionId, turnId } },
          controller.signal,
          (evt) => {
            const s = mutate(sessionId, (prev) => applyRunEvent(prev, turnId, kind, target, evt));
            if (evt.type === 'ask') notifyDone('İznin bekleniyor', s?.title || '');
          }
        );
      } catch (err: unknown) {
        if (!controller.signal.aborted) failure = err instanceof Error ? err.message : 'Bağlantı kesildi';
      }
      delete runsRef.current[sessionId];
      setRunningIds(Object.keys(runsRef.current));
      const final = mutate(sessionId, (s) => settleRun(s, turnId, kind, target, failure), true);
      if (final) persistSession(final).then(() => forgetRunApi(runId)).catch(() => {});

      const turn = final?.turns.find((t) => t.id === turnId);
      const resp = kind === 'judge' ? turn?.judgeResponse : turn?.responses.find((r) => r.id === target) || turn?.responses[turn.responses.length - 1];
      const seconds = (Date.now() - began) / 1000;
      if (resp && seconds > 6) notifyDone(resp.status === 'error' ? 'İş hata verdi' : 'Yanıt hazır', final?.title || '');
      if (seconds > 20 && canNotify() && !notifyAsked()) {
        showToast('Uzun işler bitince masaüstünde haber vereyim mi?', { label: 'Aç', run: () => setNotify(true) });
      }
      fetchTelemetry().then(setTelemetry).catch(() => {});
      return turn;
    },
    [mutate, showToast]
  );

  const loadSessions = useCallback(async () => {
    lastSessionLoad.current = Date.now();
    const [list, runs] = await Promise.all([fetchSessions(), fetchRuns()]);
    const waiting = runs.filter((r) => !runsRef.current[r.sessionId] && list.some((s) => s.id === r.sessionId && s.turns.some((t) => t.id === r.turnId)));
    const known = new Set(list.map((s) => s.id));
    const mine = sessionsRef.current.filter((s) => runsRef.current[s.id] || (!known.has(s.id) && s.turns.length === 0));
    const mineIds = new Set(mine.map((s) => s.id));
    const fromServer = list
      .filter((s) => !mineIds.has(s.id))
      .map((s) => {
        const run = waiting.find((r) => r.sessionId === s.id);
        if (!run) return closeStale(s);
        const { kind, target } = parseRunId(run.runId);
        return resetRun(s, run.turnId, kind, target);
      });
    commit([...mine, ...fromServer], true);
    for (const r of waiting) if (!runsRef.current[r.sessionId]) follow(r.sessionId, r.turnId, r.runId, null);
  }, [commit, follow]);

  useEffect(() => {
    loadDiscovery(false);
    loadSessions()
      .then(() => {
        // Küçük pencereden "Vesper'da sürdür" ile gelindi
        const wanted = sessionsRef.current.find((s) => s.id === new URLSearchParams(location.search).get('sohbet'));
        if (wanted) openSession(wanted);
        // Ekran görüntüsüyle geldiyse sonraki sorularda da görünsün
        const shot = sessionStorage.getItem('vesper-shot');
        if (wanted && shot) setAttachments([{ id: `att-${Date.now()}`, name: 'ekran.png', kind: 'image', size: shot.length, base64: shot }]);
        sessionStorage.removeItem('vesper-shot');
        if (location.search) history.replaceState(null, '', location.pathname);
      })
      .catch(() => {});
    // Telefonda ya da başka pencerede yazılanlar geri dönünce görünsün
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastSessionLoad.current > 20_000) loadSessions().catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadDiscovery, loadSessions]);

  // Eksik araç hazırlanırken ya da tarayıcıda giriş sürerken durumu izle, bitince modellerini getir
  const finished = useRef(new Set<string>()); // her bitiş için tek tarama
  const preparing = providers.some((p) => p.setup?.phase === 'waiting' || p.setup?.phase === 'downloading' || p.login?.phase === 'waiting');
  useEffect(() => {
    if (!preparing) return;
    const timer = setInterval(async () => {
      const now = await fetchSetup().catch(() => null);
      if (!now) return;
      const done = [
        ...Object.keys(now.tools).filter((id) => now.tools[id].phase === 'ready').map((id) => `araç:${id}`),
        ...Object.keys(now.logins).filter((id) => now.logins[id].phase === 'done').map((id) => `giriş:${id}`)
      ].filter((key) => !finished.current.has(key));
      done.forEach((key) => finished.current.add(key));
      if (done.length > 0) loadDiscovery(true);
      setProviders((prev) =>
        prev.map((p) => (p.setup && now.tools[p.id] ? { ...p, setup: now.tools[p.id] } : p.login && now.logins[p.id] ? { ...p, login: now.logins[p.id] } : p))
      );
    }, 2000);
    return () => clearInterval(timer);
  }, [preparing, loadDiscovery]);

  const [limits, setLimits] = useState<Limits>({});
  const loadLimits = useCallback((fresh = false) => void fetchLimits(fresh).then(setLimits, () => {}), []);
  useEffect(() => {
    const timer = setInterval(() => !document.hidden && loadLimits(), 5 * 60_000);
    return () => clearInterval(timer);
  }, [loadLimits]);
  useEffect(() => {
    if (runningIds.length === 0) loadLimits(true); // iş bitti: hak azalmış olabilir
  }, [runningIds.length === 0, loadLimits]);

  // Yeni sürüm kartı kenar çubuğunda durur; çubuk kapalıysa her sürüm için bir kez haber ver
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    if (remote) return;
    const look = () => fetchUpdate().then(setUpdate, () => {});
    const first = setTimeout(look, 3000);
    const timer = setInterval(look, 3600_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [remote]);
  useEffect(() => {
    if (!update?.available || !update.latest || sidebarOpen || localStorage.getItem('vesper-update-seen') === update.latest) return;
    localStorage.setItem('vesper-update-seen', update.latest);
    showToast(`Vesper ${update.latest} yayınlandı.`, { label: 'Göster', run: () => setSidebarOpen(true) });
  }, [update, sidebarOpen, showToast]);

  // Global Ctrl+K Command Palette Shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Refresh GPU/RAM telemetry every 12 seconds
  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return;
      fetchTelemetry()
        .then(setTelemetry)
        .catch(() => {});
    }, 12000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (view === 'command' && scrollRef.current && autoScrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeSession.turns, view]);

  const handleToggleFavorite = async (aiId: string) => {
    const next = favoriteAiIds.includes(aiId)
      ? favoriteAiIds.filter((x) => x !== aiId)
      : [aiId, ...favoriteAiIds];
    setFavoriteAiIds(next);
    await saveFavoritesApi(next).catch(() => {});
  };

  const handleCleanupAllVram = async () => {
    try {
      const res = await cleanupAllVram();
      const beforeGb = res.beforeGpu ? (res.beforeGpu.vramUsedMb / 1024).toFixed(1) : '?';
      const afterGb = res.afterGpu ? (res.afterGpu.vramUsedMb / 1024).toFixed(1) : '?';
      showToast(`⚡ VRAM Temizlendi: ${beforeGb} GB → ${afterGb} GB`);
      await loadDiscovery(false);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'VRAM temizlenemedi');
    }
  };

  const handleSelectAiSingle = (aiId: string) => {
    const model = findModel(models, aiId);
    rememberEffort(aiId);
    setSelectedAiId(resolveAiId(models, aiId) || aiId);
    if (isImageModel(model)) {
      setSelectedTaskId('image');
    } else if (model?.category === 'agent-cli') {
      setSelectedTaskId('agent');
    } else if (selectedTaskId === 'image') {
      setSelectedTaskId('chat');
    }
  };

  /** Efor verilirse tam o sürüm, verilmezse modelin kendisi eklenir/çıkarılır. */
  const toggleCompareAi = (model: AIModel, effort?: string) => {
    const id = withEffort(model, effort);
    rememberEffort(id);
    setCompareAiIds((prev) => {
      const present = effort ? prev.includes(id) : prev.some((x) => baseAiId(x) === model.id);
      if (!present) return [...prev, id];
      const rest = effort ? prev.filter((x) => x !== id) : prev.filter((x) => baseAiId(x) !== model.id);
      return rest.length > 0 ? rest : prev;
    });
  };

  const handlePickAi = (model: AIModel, effort?: string) => {
    if (mode === 'compare') return toggleCompareAi(model, effort);
    if (mode === 'pipeline') setMode('single');
    handleSelectAiSingle(withEffort(model, effort));
    if (isPhone()) setSidebarOpen(false);
  };

  const handleSidebarPickAi = (model: AIModel, effort?: string) => {
    setView('command');
    handlePickAi(model, effort);
  };

  const handleSelectTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    if (taskId === 'image' && !isImageModel(findModel(models, selectedAiId))) {
      const painter = models.find((m) => m.providerId === 'comfyui') || models.find((m) => m.category === 'image');
      if (painter) setSelectedAiId(painter.id);
    } else if (taskId !== 'image' && isImageModel(findModel(models, selectedAiId))) {
      const llm =
        models.find((m) => !isImageModel(m) && m.category === 'cloud-cli' && m.status === 'online') ||
        models.find((m) => !isImageModel(m) && m.status === 'online');
      if (llm) setSelectedAiId(withEffort(llm));
    }
  };

  const handleAddAttachments = async (files: File[]) => {
    const skipped: string[] = [];
    for (const file of files) {
      const isImage = /^image\/(png|jpe?g|webp|gif|bmp)$/.test(file.type);
      if (file.size > (isImage ? IMAGE_MAX : FILE_MAX)) {
        skipped.push(`${file.name} çok büyük`);
        continue;
      }
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      try {
        if (isImage) {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          });
          setAttachments((prev) => [...prev, { id, name: file.name || 'görsel.png', kind: 'image', size: file.size, base64 }]);
          continue;
        }
        await file.slice(0, 1).arrayBuffer(); // klasör bırakıldığında tarayıcı dosyayı okuyamaz
        setAttachments((prev) => [...prev, { id, name: file.name, kind: 'text', size: file.size, reading: true }]);
        const { ref, pages } = await readFileApi(file);
        setAttachments((prev) => prev.map((a) => (a.id === id ? { ...a, ref, pages, reading: false } : a)));
      } catch (err) {
        setAttachments((prev) => prev.filter((a) => a.id !== id));
        skipped.push(err instanceof DOMException ? `${file.name} okunamadı` : `${file.name}: ${(err as Error).message}`);
      }
    }
    if (skipped.length > 0) showToast(`Eklenmedi: ${skipped.join(', ')}`);
  };

  const createResponseStub = (aiId: string, taskId: string, stepIndex?: number) => responseStub(models, tasks, aiId, taskId, stepIndex);

  const worksInFolder = (aiId: string, taskId: string) => taskId === 'agent' || findModel(models, aiId)?.category === 'agent-cli';

  const runOptions = (inFolder: boolean, project: ProjectChoice | undefined, turnId: string, files: Attachment[], patch?: Partial<RunOptions>) => ({
    ...optionsRef.current,
    ...patch,
    workDir: project?.workDir || patch?.workDir || optionsRef.current.workDir,
    permissionMode: inFolder && project ? (remote && project.permission === 'bypassPermissions' ? 'acceptEdits' : project.permission) : 'plan',
    ...(inFolder && project ? { project: { start: project.start, files: project.files } } : {}),
    changeId: `chg-${turnId}`,
    attachments: files
  });

  const startRun = async (req: RunRequest = {}) => {
    const session = sessionsRef.current.find((s) => s.id === (req.sessionId || activeId)) || sessionsRef.current[0];
    const runPrompt = (req.prompt ?? prompt).trim();
    if (!runPrompt || runsRef.current[session.id]) return;
    if (!req.prompt && attachments.some((a) => a.reading)) return showToast('Dosya okunuyor, bitince gönderebilirsin.');

    let runMode = req.mode || mode;
    const runAiId = req.aiId || selectedAiId;
    let runCompareIds = req.compareIds || compareAiIds;
    let runTaskId = req.taskId || selectedTaskId;
    let runSteps = req.steps || pipelineSteps;

    // "önce gemini neon ... sonra claude opus ..." gibi doğal dille zincir kurma
    if (!req.mode && runMode === 'single' && !simple) {
      const autoPlan = parseNaturalOrchestration(runPrompt, models);
      if (autoPlan?.kind === 'pipeline' && autoPlan.steps && autoPlan.steps.length >= 2) {
        runMode = 'pipeline';
        runSteps = autoPlan.steps;
        showToast(`Sırayla çalışacaklar: ${autoPlan.label}`);
      } else if (autoPlan?.kind === 'compare' && autoPlan.compareIds && autoPlan.compareIds.length >= 2) {
        runMode = 'compare';
        runCompareIds = autoPlan.compareIds;
        if (autoPlan.taskId) runTaskId = autoPlan.taskId;
        showToast(`Yan yana yanıtlayacaklar: ${autoPlan.label}`);
      }
    }

    if (runMode === 'single' && !runAiId) return showToast('Önce bir AI modeli seçin.');
    if (runMode === 'compare' && runCompareIds.length === 0) return showToast('En az bir AI seçin.');
    if (runMode === 'pipeline' && runSteps.length === 0) return showToast('Sırayla çalışmak için en az bir adım ekle.');

    // Dosyalara dokunacak bir iş, nerede ve nasıl çalışacağı seçilmeden başlamaz
    const folderAi =
      runMode === 'pipeline'
        ? runSteps.find((s) => worksInFolder(s.aiId, s.taskId))?.aiId
        : (runMode === 'compare' ? runCompareIds : [runAiId]).find((id) => worksInFolder(id, runTaskId));
    const project = req.project || session.project;
    if (folderAi && !project) {
      setProjectAsk({ req: { ...req, mode: runMode, aiId: runAiId, compareIds: runCompareIds, taskId: runTaskId, steps: runSteps }, aiId: folderAi });
      return;
    }

    setView('command');
    setSuggestion(null);
    const files = req.attachments ?? (req.prompt ? [] : attachments);
    if (!req.prompt) {
      setPrompt('');
      setAttachments([]);
    }

    const responses =
      runMode === 'single'
        ? [createResponseStub(runAiId, runTaskId)]
        : runMode === 'compare'
        ? runCompareIds.map((id) => createResponseStub(id, runTaskId))
        : runSteps.map((s, idx) => createResponseStub(s.aiId, s.taskId, idx));
    const turnId = `turn-${Date.now()}`;
    const turn: RunTurn = {
      id: turnId,
      mode: runMode,
      prompt: runPrompt,
      createdAt: new Date().toISOString(),
      attachments: files.map((a) => ({ name: a.name, kind: a.kind, ref: a.ref })),
      ...(runMode === 'pipeline' ? { steps: runSteps } : {}),
      ...(req.options?.imageEdit ? { edit: req.options } : {}),
      responses
    };
    if (files.length > 0) attachmentsByTurn.current.set(turnId, files);

    const wantsHistory = runMode === 'single' ? !isImageAiId(runAiId) : shareMultiHistory;
    const history = wantsHistory ? buildHistory(session.turns) : [];
    const memo = wantsHistory ? session.memo : undefined;
    const thread = runMode === 'single' ? openThread(session.turns, runAiId) : undefined;
    const sent = wantsHistory ? [...earlierFiles(session.turns, thread, files), ...files] : files;
    autoScrollRef.current = true;
    const next = mutate(
      session.id,
      (s) => ({
        ...s,
        title: s.turns.length === 0 && !s.renamed ? runPrompt.slice(0, 44) + (runPrompt.length > 44 ? '…' : '') : s.title,
        mode: runMode,
        // "Sıfırdan" yalnızca ilk iş için geçerli; sonrakiler aynı projeye devam eder
        ...(project ? { project: { ...project, start: 'continue' as const } } : {}),
        turns: [...s.turns, turn],
        updatedAt: new Date().toISOString()
      }),
      true
    )!;
    // Pencere hemen kapansa bile iş geri bulunabilsin
    await persistSession(next).catch(() => {});

    const body: Record<string, unknown> = { prompt: runPrompt, history, memo, options: { ...runOptions(Boolean(folderAi), project, turnId, sent, req.options), ...(runMode === 'single' ? {} : { useConnectors: false, linkHelper: false }) } };
    const target = runMode === 'single' ? responses[0].id : turnId;
    if (runMode === 'single') Object.assign(body, { aiId: runAiId, taskId: runTaskId, keepThread: true, thread });
    else if (runMode === 'compare') body.targets = responses.map((r) => ({ targetKey: r.id, aiId: r.aiId, taskId: runTaskId }));
    else body.steps = runSteps.map((s, i) => ({ id: responses[i].id, aiId: s.aiId, taskId: s.taskId, instruction: s.instruction }));

    const done = await follow(session.id, turnId, makeRunId(runMode, target), { url: `/api/run/${runMode}`, body });
    if (responses.some((r) => isImageAiId(r.aiId) || findModel(models, r.aiId)?.status !== 'online')) loadDiscovery(false);
    if (runMode === 'single') autoFallback(session.id, done);
  };

  const filesOf = (turn: RunTurn) => attachmentsByTurn.current.get(turn.id) || savedFiles(turn);

  /** Limiti dolan AI'ın bıraktığı yerden başka bir AI sürdürür; sohbet ve ekler onunla gider. */
  const continueWith = async (sessionId: string, turn: RunTurn, failed: ResponseItem, aiId: string) => {
    if (runsRef.current[sessionId]) return;
    const files = filesOf(turn);
    if (turn.mode === 'pipeline' && turn.steps) {
      const steps = turn.steps.map((s, i) => (i === failed.stepIndex ? { ...s, aiId } : s));
      mutate(sessionId, (s) => ({ ...s, turns: s.turns.filter((t) => t.id !== turn.id) }), true);
      return startRun({ mode: 'pipeline', prompt: turn.prompt, steps, attachments: files });
    }
    const session = sessionsRef.current.find((s) => s.id === sessionId);
    if (!session) return;
    if (turn.judgeResponse?.id === failed.id) return runJudgeForTurn(turn, aiId);

    const stub = createResponseStub(aiId, failed.taskId);
    autoScrollRef.current = true;
    const next = mutate(
      sessionId,
      (s) => ({
        ...s,
        turns: s.turns.map((t) =>
          t.id !== turn.id
            ? t
            : { ...t, responses: t.mode === 'compare' ? t.responses.map((r) => (r.id === failed.id ? stub : r)) : [...t.responses, stub] }
        )
      }),
      true
    )!;
    await persistSession(next).catch(() => {});
    if (turn.mode === 'single') setSelectedAiId(aiId);
    const before = session.turns.slice(0, session.turns.findIndex((t) => t.id === turn.id));
    const thread = turn.mode === 'single' ? openThread(before, aiId) : undefined;
    const inFolder = worksInFolder(aiId, failed.taskId);
    const handover = failed.content.trim()
      ? `\n\n[Bu işe başka bir AI başladı ama yarıda kaldı. Şu ana kadar yazdıkları:\n${failed.content.slice(-8000)}\n]\nKaldığı yerden devam et.`
      : '';
    const done = await follow(sessionId, turn.id, makeRunId('single', stub.id), {
      url: '/api/run/single',
      body: {
        aiId,
        taskId: failed.taskId,
        prompt: turn.prompt + handover,
        history: buildHistory(before),
        memo: session.memo,
        ...(turn.mode === 'single' ? { keepThread: true, thread } : {}),
        options: {
          ...runOptions(inFolder, session.project, turn.id, [...earlierFiles(before, thread, files), ...files]),
          changeId: `chg-${stub.id}`,
          ...(turn.mode === 'compare' ? { permissionMode: 'plan' } : {})
        }
      }
    });
    autoFallback(sessionId, done);
  };

  const autoFallback = (sessionId: string, turn?: RunTurn) => {
    const failed = turn?.responses[turn.responses.length - 1];
    if (!turn || turn.mode !== 'single' || failed?.errorKind !== 'limit' || limitFallbackRef.current !== 'auto') return;
    const next = fallbackModels(models, turn, failed)[0];
    if (!next) return;
    showToast(`${failed.aiLabel} limiti doldu, ${next.displayName} ile devam ediliyor.`);
    continueWith(sessionId, turn, failed, next.id);
  };

  const updateChanges = (respId: string, changes: ChangeSet) => {
    const next = mutate(
      activeSession.id,
      (s) => ({ ...s, turns: s.turns.map((t) => ({ ...t, responses: t.responses.map((r) => (r.id === respId ? { ...r, changes } : r)) })) }),
      true
    );
    if (next && !runsRef.current[next.id]) persistSession(next).catch(() => {});
  };

  const patchSession = (id: string, patch: { title?: string; pinned?: boolean; folder?: string }) => {
    mutate(id, (s) => ({ ...s, ...patch, ...(patch.title ? { renamed: true } : {}), ...(patch.folder === '' ? { folder: undefined } : {}) }), true);
    patchSessionApi(id, patch).catch((err) => showToast(err.message));
  };

  const confirmProject = (project: ProjectChoice) => {
    const req = projectAsk?.req;
    setProjectAsk(null);
    if (req) return startRun({ ...req, project });
    const next = mutate(activeSession.id, (s) => ({ ...s, project }), true);
    if (next && next.turns.length > 0) persistSession(next).catch(() => {});
  };

  /** İlk `count` turu yeni bir sohbete kopyalar; bu sohbet olduğu gibi kalır. */
  const branchTurns = (count: number): Session => {
    const now = new Date().toISOString();
    const turns = closeThreads(activeSession.turns.slice(0, count));
    const forked: Session = {
      ...makeSession(activeSession.mode),
      title: `${activeSession.title.replace(/ \(Dal\)$/, '')} (Dal)`,
      renamed: true,
      folder: activeSession.folder,
      branchOf: { id: activeSession.id, title: activeSession.title },
      project: activeSession.project,
      memo: turns.some((t) => t.id === activeSession.memo?.turnId) ? activeSession.memo : undefined,
      turns,
      createdAt: now,
      updatedAt: now
    };
    commit([forked, ...sessionsRef.current], true);
    setActiveId(forked.id);
    persistSession(forked).catch(() => {});
    return forked;
  };
  const handleForkFromTurn = (turnIndex: number) => {
    branchTurns(turnIndex + 1);
    showToast('Buradan yeni bir sohbet açıldı.');
  };

  /**
   * Turun öncesine döner. Arkasında başka mesajlar varsa onlar silinmez: devamı yeni bir dalda sürer.
   * Özet kaldırılan kısmı da kapsıyorsa artık geçersizdir. Sürülecek sohbetin kimliğini döner.
   */
  const cutBefore = (turnIndex: number): string => {
    if (turnIndex < activeSession.turns.length - 1) return branchTurns(turnIndex).id;
    mutate(
      activeSession.id,
      (s) => {
        const turns = closeThreads(s.turns.slice(0, turnIndex));
        return { ...s, turns, memo: turns.some((t) => t.id === s.memo?.turnId) ? s.memo : undefined };
      },
      true
    );
    return activeSession.id;
  };

  const handleEditTurn = (turnIndex: number) => {
    const target = activeSession.turns[turnIndex];
    if (running || !target) return;
    const branched = cutBefore(turnIndex) !== activeSession.id;
    setPrompt(target.prompt);
    setAttachments(filesOf(target));
    showToast(branched ? 'Mesaj yeni bir dalda düzenleniyor; ilk hali eski sohbette duruyor.' : 'Mesaj düzenlemen için giriş kutusuna alındı.');
  };

  const handleRegenerateTurn = (turnIndex: number) => {
    const target = activeSession.turns[turnIndex];
    if (running || !target) return;
    const files = filesOf(target);
    if ((target.attachments?.length || 0) > files.length) {
      handleEditTurn(turnIndex);
      return showToast('Eklenen görseller pencere kapanınca saklanmaz; yeniden ekleyip gönder.');
    }
    const sessionId = cutBefore(turnIndex);
    if (sessionId !== activeSession.id) showToast('Yeni yanıt ayrı bir dalda üretiliyor; ilk hali eski sohbette duruyor.');
    const first = target.responses[target.responses.length - 1];
    startRun({
      sessionId,
      prompt: target.prompt,
      mode: target.mode,
      attachments: files,
      steps: target.steps,
      options: target.edit,
      aiId: target.mode === 'single' ? first?.aiId : undefined,
      taskId: target.mode === 'pipeline' ? undefined : first?.taskId,
      compareIds: target.mode === 'compare' ? target.responses.map((r) => r.aiId) : undefined
    });
  };

  /** Karşılaştırılan yanıtları puanlayıp tek yanıtta birleştirir. */
  const runJudgeForTurn = async (turn: RunTurn, chosenJudgeId: string) => {
    const sessionId = activeSession.id;
    if (runsRef.current[sessionId] || !chosenJudgeId) return;
    const validResps = turn.responses.filter((r) => r.content?.trim());
    if (validResps.length < 2) return showToast('Jüri sentezi için en az 2 tamamlanmış AI yanıtı olmalı.');
    const stub: ResponseItem = {
      ...createResponseStub(chosenJudgeId, 'judge'),
      taskLabel: 'Hakem Sentezi',
      accent: 'amber',
      statusText: 'Jüri tüm yanıtları puanlıyor ve sentezliyor...'
    };
    autoScrollRef.current = true;
    const next = mutate(sessionId, (s) => ({ ...s, turns: s.turns.map((t) => (t.id === turn.id ? { ...t, judgeResponse: stub } : t)) }), true)!;
    await persistSession(next).catch(() => {});
    await follow(sessionId, turn.id, makeRunId('judge' as RunKind, turn.id), {
      url: '/api/run/judge',
      body: {
        judgeAiId: chosenJudgeId,
        prompt: turn.prompt,
        responses: validResps.map((r) => ({ aiLabel: r.aiLabel, providerName: r.providerName, content: r.content })),
        options: { temperature: 0.4 }
      }
    });
  };

  const handleRunMacro = (m: SavedMacro, executeImmediately = false) => {
    setView('command');
    setMode(m.mode);
    const patch = { useMemory: m.useMemory, useKnowledge: m.useKnowledge };
    setOptions((p) => ({ ...p, ...patch }));
    // Şablonun kayıtlı klasörü varsa bu sohbetin projesi olur
    const project: ProjectChoice | undefined = m.workDir
      ? { workDir: m.workDir, start: 'continue', files: [], permission: activeSession.project?.permission || 'plan' }
      : activeSession.project;
    if (m.workDir) mutate(activeSession.id, (s) => ({ ...s, project }), true);
    setSelectedTaskId(m.taskId || 'chat');

    // Kayıtlı model bu bilgisayarda yoksa aynı adlı modele, o da yoksa seçili AI'a düş
    const resolveId = (rawId: string) => {
      const exact = resolveAiId(models, rawId);
      if (exact) return exact;
      const suffix = baseAiId(rawId).split('::')[1];
      const twin = models.find((x) => x.modelKey === suffix);
      return twin ? withEffort(twin) : selectedAiId || rawId;
    };

    if (m.mode === 'single' && m.aiIds[0]) {
      const id = resolveId(m.aiIds[0]);
      setSelectedAiId(id);
      if (m.promptTemplate) {
        if (executeImmediately) {
          startRun({ mode: 'single', aiId: id, taskId: m.taskId, prompt: m.promptTemplate, options: patch, project });
          return;
        }
        setPrompt(m.promptTemplate);
      }
    } else if (m.mode === 'compare' && m.aiIds.length > 0) {
      const ids = m.aiIds.map(resolveId);
      setCompareAiIds(ids);
      if (m.promptTemplate) {
        if (executeImmediately) {
          startRun({ mode: 'compare', compareIds: ids, taskId: m.taskId, prompt: m.promptTemplate, options: patch, project });
          return;
        }
        setPrompt(m.promptTemplate);
      }
    } else if (m.mode === 'pipeline' && m.pipelineSteps.length > 0) {
      const steps = m.pipelineSteps.map((s) => ({ ...s, aiId: resolveId(s.aiId) }));
      setPipelineSteps(steps);
      if (m.promptTemplate) {
        if (executeImmediately) {
          startRun({ mode: 'pipeline', steps, prompt: m.promptTemplate, options: patch, project });
          return;
        }
        setPrompt(m.promptTemplate);
      }
    }
    showToast(`Şablon hazır: ${tr(m.name)}`);
  };

  const handleReuseGalleryImage = (item: GalleryItem, action: 'txt2img' | 'img2img' | 'lock-seed') => {
    const comfyModel =
      models.find((m) => m.providerId === 'comfyui' && m.modelKey === item.meta?.checkpoint) ||
      models.find((m) => m.providerId === 'comfyui') ||
      models.find((m) => m.category === 'image');
    setView('command');
    setMode('single');
    if (comfyModel) setSelectedAiId(comfyModel.id);
    setSelectedTaskId('image');
    setOptions((prev) => ({
      ...prev,
      imageWidth: item.meta?.width || prev.imageWidth,
      imageHeight: item.meta?.height || prev.imageHeight,
      imageSteps: item.meta?.steps || prev.imageSteps,
      imageCfg: item.meta?.cfg || prev.imageCfg,
      imageSeed: action === 'lock-seed' && item.meta?.seed ? String(item.meta.seed) : '',
      loraName: item.meta?.loraName || '',
      initImageFilename: action === 'img2img' ? item.filename : '',
      enhancePrompt: false
    }));
    setPrompt(item.meta?.prompt || '');
    showToast(
      action === 'img2img'
        ? `Img2Img referansı yüklendi: ${item.filename}`
        : action === 'lock-seed'
        ? `Seed kilitlendi (${item.meta?.seed})`
        : 'Görsel ayarları yüklendi'
    );
  };

  const comfyFor = (checkpoint?: string) =>
    models.find((m) => m.providerId === 'comfyui' && m.modelKey === checkpoint) || models.find((m) => m.providerId === 'comfyui' && m.id === selectedAiId) || models.find((m) => m.providerId === 'comfyui');
  const canEditImages = models.some((m) => m.providerId === 'comfyui');
  const runEdit = ({ prompt: wish, denoise, edit }: EditRequest) => {
    const from = editing;
    const model = comfyFor(from?.meta?.checkpoint);
    setEditing(null);
    if (!from || !model) return;
    if (from.attachment) setAttachments((list) => list.filter((a) => a.id !== from.attachment!.id));
    startRun({
      mode: 'single',
      aiId: withEffort(model),
      taskId: 'image',
      prompt: wish,
      attachments: from.attachment ? [from.attachment] : [],
      options: { imageEdit: edit, imageDenoise: denoise, initImageFilename: from.filename || '', imageSeed: '', loraName: '' }
    });
  };

  /** İşi sunucuda durdurur; o ana kadar değişen dosyalar yine de listelensin diye akış kapanana kadar okunur. */
  const handleStop = () => {
    const run = runsRef.current[activeSession.id];
    if (run) stopRunApi(run.runId).catch(() => run.controller.abort());
  };

  const handleRequestSuggest = async () => {
    if (!prompt.trim()) return;
    setSuggesting(true);
    try {
      setSuggestion(await suggestRoute(prompt));
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Öneri alınamadı');
    } finally {
      setSuggesting(false);
    }
  };

  const handleApplySuggestion = (andRun: boolean) => {
    if (!suggestion) return;
    const aiId = resolveAiId(models, suggestion.recommendedAiId) || suggestion.recommendedAiId;
    const taskId = suggestion.recommendedTaskId;
    setSelectedAiId(aiId);
    setSelectedTaskId(taskId);
    setSuggestion(null);
    if (andRun) startRun({ mode: 'single', aiId, taskId });
  };

  const handleHandoff = (content: string, targetAiId: string, targetTaskId: string) => {
    setMode('single');
    setSelectedAiId(targetAiId);
    setSelectedTaskId(targetTaskId);
    const handoffPrompt = isImageAiId(targetAiId)
      ? content
      : `Önceki AI çıktısını görev profiline göre işle:\n\n${content}`;
    startRun({ mode: 'single', prompt: handoffPrompt, aiId: targetAiId, taskId: targetTaskId });
  };

  const runProviderAction = async (action: () => Promise<{ output?: string }>, fallback: string) => {
    try {
      const res = await action();
      showToast(res.output || fallback);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'İşlem başarısız');
    }
    await loadDiscovery(false);
  };

  /** Tarayıcıda biten giriş izlenir; terminaldekinin bittiğini bilemeyiz, kullanıcı Vesper'e dönünce yeniden taranır. */
  const loginTool = (id: string, terminal = false) => {
    finished.current.delete(`giriş:${id}`);
    if (terminal || !['claude-cli', 'antigravity-cli', 'codex-cli'].includes(id)) window.addEventListener('focus', () => loadDiscovery(true), { once: true });
    return runProviderAction(() => loginProviderApi(id, terminal), 'Giriş ekranı açıldı.');
  };
  const setupTool = (id: string, on: boolean) => {
    finished.current.delete(`araç:${id}`);
    return runProviderAction(() => setupToolApi(id, on), on ? 'Hazırlanıyor.' : 'Vazgeçildi.');
  };

  const handleControlService = (id: string, action: 'start' | 'stop') =>
    runProviderAction(() => controlServiceApi(id, action), action === 'start' ? 'Servis açıldı.' : 'Servis durduruldu.');

  const handleToggleAutoStart = (id: string, enabled: boolean) =>
    runProviderAction(
      () => setAutoStartApi(id, enabled),
      enabled ? 'Vesper açılınca otomatik başlayacak.' : 'Otomatik başlatma kapatıldı.'
    );

  const handleShutdown = async () => {
    await shutdownApi().catch(() => {});
    document.body.textContent = 'Vesper kapatıldı. Bu pencereyi kapatabilirsin.';
    window.close();
  };

  const handleUnloadOllama = async (modelKey: string) => {
    try {
      await unloadOllamaModel(modelKey);
      showToast(`${modelKey} VRAM’den boşaltıldı.`);
      await loadDiscovery(false);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Boşaltma başarısız');
    }
  };

  const handleDeleteSession = async (id: string) => {
    await removeSessionApi(id);
    const run = runsRef.current[id];
    if (run) {
      stopRunApi(run.runId).catch(() => {});
      run.controller.abort();
    }
    commit(sessionsRef.current.filter((s) => s.id !== id), true);
    if (activeSession.id === id) openNewSession();
  };

  const comfyLoras = providers.find((p) => p.id === 'comfyui')?.loras || [];
  const llmJudgeCandidates = models.filter((m) => m.status === 'online' && !isImageModel(m));
  const missingFor: Record<string, string> = {
    ...(llmJudgeCandidates.length === 0 ? { chat: 'Önce bir model indir', code: 'Önce bir model indir' } : {}),
    ...(models.some((m) => m.capabilities.includes('agent')) ? {} : { agent: 'Dosyalarla çalışabilen bir AI bulunamadı' }),
    ...(models.some(isImageModel) ? {} : { image: 'ComfyUI kurulu değil' })
  };
  const blindToImages = attachments.some((a) => a.kind === 'image') && mode === 'single' && !seesImages(findModel(models, selectedAiId));

  /** Dosya aracı olmayan bir model dosya işi istenince "yaptım" diyebilir; yanıtın altında gerçeği söyle. */
  const onlyAdvice = (turn: RunTurn, resp: ResponseItem) => {
    const model = findModel(models, resp.aiId);
    if (!model || isImageModel(model) || (model.viaAider ? resp.taskId === 'agent' : model.capabilities.includes('agent')) || resp.status !== 'done' || turn.attachments?.length) return false;
    const at = activeSession.turns.indexOf(turn);
    return wantsFileWork(turn.prompt, activeSession.turns.slice(0, Math.max(at, 0)).map((t) => t.prompt));
  };

  const cardProps = (turn: RunTurn, resp: ResponseItem) => ({
    onlyAdvice: onlyAdvice(turn, resp),
    onWorkInFolder: folderAgent
      ? () => {
          setMode('single');
          setPrompt(turn.prompt);
          workInFolder(findModel(models, resp.aiId));
        }
      : undefined,
    // Tek AI'da başka biri devraldıysa düğme artık gereksiz
    fallbacks: resp.errorKind && (turn.mode !== 'single' || turn.responses.at(-1) === resp) ? fallbackModels(models, turn, resp) : [],
    onFallback: (aiId: string) => continueWith(activeSession.id, turn, resp, aiId),
    autoSwitch: limitFallback === 'auto',
    onAutoSwitch: remote ? undefined : (on: boolean) => changeLimitFallback(on ? 'auto' : 'ask'),
    onLogin: remote ? undefined : () => loginTool(baseAiId(resp.aiId).split('::')[0]),
    onOpenThread:
      // Aynı sohbetin yalnızca son yanıtında göster
      remote || !resp.thread || activeSession.turns.slice(activeSession.turns.indexOf(turn) + 1).some((t) => t.responses.some((r) => r.thread?.id === resp.thread!.id))
        ? undefined
        : (where: 'app' | 'terminal') => runProviderAction(() => openThreadApi(baseAiId(resp.aiId).split('::')[0], resp.thread!, where), 'Sohbet açılıyor.'),
    onChangesUpdate: (changes: ChangeSet) => updateChanges(resp.id, changes),
    onEditImage: canEditImages ? (img: GeneratedImage) => setEditing(img) : undefined
  });

  /** Sade ekrandaki kart görevi seçer; görev için uygun AI seçili değilse uygun olana geçer. */
  const selectedModel = findModel(models, selectedAiId);
  const anyAgent = models.find((m) => m.status === 'online' && m.category === 'cloud-cli' && m.capabilities.includes('agent')) || models.find((m) => m.capabilities.includes('agent'));
  const folderAgent = selectedModel?.capabilities.includes('agent') ? selectedModel : anyAgent;
  /** Dosyalarla çalışabilen bir AI'a geçer, klasör seçilmemişse sorar. */
  const workInFolder = (wanted = selectedModel) => {
    const able = wanted?.capabilities.includes('agent') ? wanted : anyAgent;
    const aiId = !able || able === selectedModel ? selectedAiId : withEffort(able);
    setSelectedAiId(aiId);
    setSelectedTaskId('agent');
    if (!activeSession.project) setProjectAsk({ req: null, aiId });
  };
  const pickSimpleTask = (taskId: string) => (taskId === 'agent' ? workInFolder() : handleSelectTask(taskId));

  // Sohbetteki model dosyalara dokunamaz; istek dosya işine benziyorsa göndermeden önce söyle
  const fileWork =
    mode === 'single' &&
    selectedModel &&
    folderAgent &&
    !isImageModel(selectedModel) &&
    attachments.length === 0 &&
    !worksInFolder(selectedAiId, selectedTaskId) &&
    wantsFileWork(prompt, activeSession.turns.map((t) => t.prompt))
      ? {
          note: folderAgent === selectedModel ? 'Sohbette dosyaların değişmez, yalnızca öneri yazar.' : `${selectedModel.displayName} dosyalarına erişemez, yalnızca öneri yazar.`,
          label: folderAgent === selectedModel ? 'Klasörümde çalışsın' : `${folderAgent.displayName} klasörümde yapsın`,
          run: () => workInFolder()
        }
      : null;

  // Bu gönderimde yanıt verecek AI'lar; düğmeler yalnızca işe yaradıkları yerde görünür
  const answering = mode === 'pipeline' ? pipelineSteps.map((s) => [s.aiId, s.taskId]) : (mode === 'compare' ? compareAiIds : [selectedAiId]).map((id) => [id, selectedTaskId]);
  const canSearchWeb = answering.some(([id, task]) => {
    const m = findModel(models, id);
    return m && task !== 'agent' && !isImageModel(m) && (['local', 'cloud'].includes(m.category) || m.providerId === 'claude-cli');
  });
  const links =
    connectorsOn === 0 || mode !== 'single' || !selectedModel || selectedTaskId === 'agent' || isImageModel(selectedModel) || selectedModel.category === 'agent-cli'
      ? null
      : selectedModel.providerId === 'claude-cli'
      ? ('own' as const)
      : models.some((m) => m.providerId === 'claude-cli' && m.status === 'online')
      ? ('helper' as const)
      : null;

  const switchUiMode = (next: 'simple' | 'full') => {
    setUiMode(next);
    if (next === 'simple') {
      setMode('single');
      setView('command');
    }
    if (!remote) saveConfigApi({ uiMode: next }).catch((err) => showToast(err.message));
  };
  const changeLimitFallback = (next: 'ask' | 'auto') => {
    setLimitFallback(next);
    if (!remote) saveConfigApi({ limitFallback: next }).catch((err) => showToast(err.message));
  };

  return (
    <PreviewProvider value={{ activeKey: preview?.key || '', open: setPreview }}>
    <div className="vesper-bg relative flex overflow-hidden text-zinc-100">
      {sidebarOpen && <div className="absolute inset-0 z-30 bg-black/60 md:hidden" onClick={() => setSidebarOpen(false)} />}
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        providers={providers}
        models={models}
        telemetry={telemetry}
        sessions={sessions.filter((s) => s.turns.length > 0)}
        activeSessionId={activeSession.id}
        runningIds={runningIds}
        simple={simple}
        remote={remote}
        onPatchSession={patchSession}
        onOpenLibrary={() => setLibraryOpen(true)}
        onUiMode={switchUiMode}
        mode={mode}
        selectedAiId={selectedAiId}
        compareAiIds={compareAiIds}
        discovering={discovering}
        onRefreshDiscovery={() => loadDiscovery(true)}
        onNewSession={openNewSession}
        onSelectSession={openSession}
        limits={limits}
        onDeleteSession={handleDeleteSession}
        onPickAi={handleSidebarPickAi}
        onOpenSettings={() => openSettings()}
        onControlService={handleControlService}
        onToggleAutoStart={handleToggleAutoStart}
        onLogin={loginTool}
        onLaunchApp={(id) => runProviderAction(() => launchAppApi(id), 'Uygulama açılıyor.')}
        onSetup={setupTool}
        update={update}
        onShutdown={handleShutdown}
        onUnloadOllama={handleUnloadOllama}
        onCleanupAllVram={handleCleanupAllVram}
        favoriteAiIds={favoriteAiIds}
        onToggleFavorite={handleToggleFavorite}
        autoVramHandoff={autoVramHandoff}
      />

      {/* Main Column */}
      <main
        className="relative flex min-w-0 flex-1 flex-col"
        onDragEnter={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          dragDepth.current = 0;
          setDragging(false);
          if (e.dataTransfer.files.length === 0) return;
          e.preventDefault();
          setView('command');
          handleAddAttachments(Array.from(e.dataTransfer.files));
        }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-violet-400/70 bg-canvas/85 backdrop-blur-sm">
            <Upload className="h-7 w-7 text-violet-300" />
            <div className="text-[16px] font-semibold text-white">Bırak, mesaja ekleyeyim</div>
            <div className="text-[12.5px] text-zinc-400">Görsel, PDF, Word, Excel, sunum, metin ya da kod</div>
          </div>
        )}
        {/* Top Studio Navigation & Mode Bar */}
        <header className="@container flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-canvas/85 px-3 py-2 backdrop-blur-xl sm:px-4 sm:py-2.5">
          <div className="contents min-w-0 flex-wrap items-center gap-2 @3xl:flex">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 hover:bg-white/10"
                title="Kenar çubuğunu aç"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}

            {/* Studio View Switcher */}
            <nav className="mr-auto flex shrink-0 items-center rounded-xl border border-white/[0.08] bg-black/45 p-1 text-[12px]">
              {[
                { id: 'command', label: 'Sohbet', icon: <MessageSquare className="h-3.5 w-3.5 text-sky-400" />, count: 0 },
                { id: 'gallery', label: 'Galeri', icon: <ImageIcon className="h-3.5 w-3.5 text-amber-400" />, count: galleryCount },
                { id: 'memory', label: 'Belgelerim', icon: <BookOpen className="h-3.5 w-3.5 text-emerald-400" />, count: knowledgeCount },
                { id: 'macros', label: 'Şablonlar', icon: <Zap className="h-3.5 w-3.5 text-cyan-400" />, count: 0 }
              ].filter((t) => !simple || t.id === 'command' || t.id === 'gallery').map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setView(tabItem.id as StudioView)}
                  title={tabItem.label}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition ${
                    view === tabItem.id ? 'bg-white/12 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tabItem.icon}
                  <span className={`whitespace-nowrap ${simple ? "" : "hidden @2xl:inline"}`}>{tabItem.label}</span>
                  {tabItem.count > 0 && (
                    <span className="rounded bg-white/10 px-1 text-[10px] font-mono text-zinc-300">
                      {tabItem.count}
                    </span>
                  )}
                </button>
              ))}
            </nav>

            {/* Execution Mode Pills (inside Command view) */}
            {/* Dar yerde kendi satırına iner; ayarlar ilk satırda kalır */}
            {view === 'command' && !simple && (
            <div className="order-last flex w-full items-center gap-2 @3xl:order-none @3xl:w-auto">
              <div className="flex items-center rounded-xl border border-white/[0.07] bg-white/[0.02] p-0.5 text-[11.5px]">
                {[
                  { id: 'single', label: 'Tek AI', icon: <MessageSquare className="h-3 w-3 text-sky-400" /> },
                  { id: 'compare', label: 'Birden çok AI', icon: <Columns2 className="h-3 w-3 text-emerald-400" /> }
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={(m.id === 'single') === (mode === 'single')}
                    onClick={() => (m.id === 'single' ? setMode('single') : mode === 'single' && setMode('compare'))}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                      (m.id === 'single') === (mode === 'single') ? 'bg-violet-500/25 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {m.icon}
                    {m.label}
                  </button>
                ))}
              </div>
              {mode !== 'single' && (
              <select
                value={mode}
                aria-label="AI’lar nasıl çalışsın?"
                onChange={(e) => setMode(e.target.value as ExecutionMode)}
                className="rounded-xl border border-white/[0.07] bg-panel px-2 py-1.5 text-[11.5px] font-medium text-white outline-none"
              >
                <option value="compare">Yan yana yanıtlasınlar</option>
                <option value="pipeline">Sırayla çalışsınlar</option>
              </select>
              )}
            </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {view === 'command' && activeSession.turns.length > 0 && (
              <button
                type="button"
                onClick={() => exportMarkdown(activeSession)}
                title="Bu sohbeti metin (.md) olarak kaydet"
                className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11.5px] text-zinc-300 hover:bg-white/10"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">.md</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Hızlı Komut Paleti (Ctrl+K)"
              className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11.5px] text-zinc-300 hover:bg-white/10 md:flex"
            >
              <Search className="h-3.5 w-3.5 text-violet-400" />
              <kbd className="font-mono text-[10px] text-zinc-400">Ctrl+K</kbd>
            </button>

            {!remote && (
              <button
                type="button"
                onClick={() => openSettings()}
                title="Ayarlar"
                className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:bg-white/10"
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Ayarlar</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Content Switcher */}
        {view === 'gallery' ? (
          <div className="flex-1 overflow-y-auto px-5 py-6">
            <GalleryView
              onReusePrompt={handleReuseGalleryImage}
              onEdit={canEditImages ? setEditing : undefined}
              onStartNewImage={() => {
                const comfy = models.find((m) => m.category === 'image');
                setView('command');
                setMode('single');
                if (comfy) handleSelectAiSingle(comfy.id);
                setSelectedTaskId('image');
              }}
            />
          </div>
        ) : view === 'memory' ? (
          <div className="flex-1 overflow-y-auto px-5 py-6">
            <MemoryKnowledgeView
              defaultWorkDir={options.workDir || ''}
              remote={remote}
              onCountsChanged={() => loadDiscovery(false)}
              onAsk={() => {
                openNewSession();
                setMode('single');
                if (isImageModel(selectedModel)) handleSelectTask('chat');
                setOptions((prev) => ({ ...prev, useKnowledge: true }));
              }}
            />
          </div>
        ) : view === 'macros' ? (
          <div className="flex-1 overflow-y-auto px-5 py-6">
            <MacrosSchedulesView
              macros={macros}
              schedules={schedules}
              models={models}
              tasks={tasks}
              onMacrosChange={setMacros}
              onSchedulesChange={setSchedules}
              onRunMacro={handleRunMacro}
              onOpenSessionId={async (sid) => {
                await loadSessions();
                const target = sessionsRef.current.find((s) => s.id === sid);
                if (target) openSession(target);
              }}
            />
          </div>
        ) : (
          /* COMMAND VIEW */
          <>
            <div
              ref={scrollRef}
              onScroll={() => {
                const el = scrollRef.current;
                if (!el) return;
                const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
                autoScrollRef.current = distFromBottom < 120;
              }}
              className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 sm:py-5"
            >
              <div className="mx-auto max-w-5xl">
                {mode === 'pipeline' && (
                  <PipelineBuilder
                    steps={pipelineSteps}
                    models={models}
                    tasks={tasks}
                    onChange={setPipelineSteps}
                  />
                )}

                {models.length === 0 && activeSession.turns.length === 0 ? (
                  <NoAiGuide
                    scanning={discovering && !preparing}
                    providers={remote ? [] : providers}
                    onLogin={loginTool}
                    onSetup={setupTool}
                   onRescan={() => loadDiscovery(true)} onOpenLibrary={() => setLibraryOpen(true)} />
                ) : activeSession.turns.length === 0 && simple ? (
                  <SimpleHome taskId={selectedTaskId} missing={missingFor} onPick={pickSimpleTask} />
                ) : activeSession.turns.length === 0 ? (
                  <div className="mx-auto max-w-3xl py-5 space-y-6">
                    <div className="text-center space-y-2">
                      <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3.5 py-1 text-[12px] font-medium text-violet-200">
                        <Zap className="h-3.5 w-3.5 text-sky-400" />
                        Vesper · Tüm Yerel & Bulut AI İşletim Merkezin
                      </div>
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                        Ne yapmak istiyorsun, hangi AI baksın?
                      </h1>
                      <p className="mx-auto max-w-xl text-[13px] text-zinc-400">
                        Tek bir AI seç ya da birden çok AI’ı yan yana veya sırayla çalıştır. Ctrl+K ile her şeye ulaşırsın.
                      </p>
                    </div>

                    {/* Live PC Capabilities Grid */}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {[
                        {
                          title: 'Bulut & Abonelik',
                          icon: <Cloud className="h-4 w-4 text-blue-400" />,
                          items: models.filter((m) => m.category === 'cloud-cli' || m.category === 'cloud'),
                          onClick: () => setAiPickerOpen(true)
                        },
                        {
                          title: 'Yerel LLM',
                          icon: <Cpu className="h-4 w-4 text-emerald-400" />,
                          items: models.filter((m) => m.category === 'local'),
                          onClick: () => {
                            const first = models.find((m) => m.category === 'local');
                            if (first) handlePickAi(first);
                          }
                        },
                        {
                          title: 'Görsel Stüdyo',
                          icon: <ImageIcon className="h-4 w-4 text-amber-400" />,
                          items: models.filter((m) => m.category === 'image'),
                          onClick: () => setView('gallery')
                        },
                        {
                          title: 'Belgelerim',
                          icon: <BookOpen className="h-4 w-4 text-emerald-400" />,
                          items: Array(knowledgeCount).fill(null),
                          customSub: knowledgeCount > 0 ? 'Belgelerine soru sor' : 'PDF, Word, not ve klasör ekle',
                          onClick: () => setView('memory')
                        }
                      ].map((card) => (
                        <button
                          key={card.title}
                          type="button"
                          onClick={card.onClick}
                          className="flex flex-col items-start rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
                        >
                          <div className="flex w-full items-center justify-between">
                            {card.icon}
                            <span className="font-mono text-[11px] font-semibold text-zinc-400">
                              {card.items.length}
                            </span>
                          </div>
                          <div className="mt-2.5 text-[13px] font-semibold text-white">{card.title}</div>
                          <div className="mt-1 line-clamp-1 text-[11px] text-zinc-500">
                            {card.customSub ||
                              (card.items.length > 0
                                ? (card.items as AIModel[]).map((x) => x.displayName).slice(0, 2).join(', ')
                                : 'Hazır')}
                          </div>
                        </button>
                      ))}
                    </div>

                    {/* 1-Click Saved Macros Strip */}
                    {macros.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-zinc-500">
                            Şablonlar
                          </span>
                          <button
                            type="button"
                            onClick={() => setView('macros')}
                            className="text-[11.5px] text-violet-400 hover:underline"
                          >
                            Hepsini gör →
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {macros.slice(0, 4).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => handleRunMacro(m, false)}
                              className="flex items-start gap-3 rounded-2xl border border-white/[0.08] bg-card/80 p-3.5 text-left transition hover:border-violet-400/40 hover:bg-violet-500/[0.06]"
                            >
                              {m.mode === 'pipeline' ? (
                                <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" />
                              ) : m.mode === 'compare' ? (
                                <Columns2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                              ) : m.taskId === 'agent' ? (
                                <Terminal className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
                              ) : (
                                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-[13px] font-semibold text-white">{tr(m.name)}</div>
                                <div className="mt-0.5 line-clamp-2 text-[11.5px] text-zinc-400">
                                  {tr(m.description)}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-6 pb-4">
                    {branchParent && (
                      <button
                        type="button"
                        onClick={() => setActiveId(branchParent.id)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-zinc-400 transition hover:border-white/25 hover:text-white"
                      >
                        <Split className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                        <span className="truncate">İlk sohbete dön: {branchParent.title}</span>
                      </button>
                    )}
                    {activeSession.turns.map((turn, turnIndex) => {
                      const canJudge =
                        turn.mode === 'compare' &&
                        turn.responses.filter((r) => r.status === 'done' && r.content).length >= 2;
                      return (
                        <div key={turn.id} className="space-y-3">
                          {/* User Prompt */}
                          <div className="flex items-start gap-3">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-zinc-200">
                              <User className="h-4 w-4" />
                            </div>
                            <div className="group min-w-0 flex-1 rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-3">
                              <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                                <span className="font-semibold text-zinc-300">Sen</span>
                                <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">
                                  {turn.mode === 'compare'
                                    ? `Yan yana (${turn.responses.length} AI)`
                                    : turn.mode === 'pipeline'
                                    ? `Sırayla (${turn.responses.length} adım)`
                                    : 'Tek AI'}
                                </span>
                                <span>
                                  {new Date(turn.createdAt).toLocaleTimeString('tr-TR', {
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}
                                </span>
                                <div className="ml-auto flex items-center gap-1 opacity-70 transition group-hover:opacity-100">
                                  {turn.mode !== 'single' && (
                                    <button
                                      type="button"
                                      onClick={() => setShareMultiHistory((v) => !v)}
                                      title="Birden çok AI’a sorarken önceki konuşmayı da aktar"
                                      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] transition ${
                                        shareMultiHistory
                                          ? 'bg-emerald-500/15 text-emerald-300'
                                          : 'bg-white/[0.05] text-zinc-400 hover:text-zinc-200'
                                      }`}
                                    >
                                      <History className="h-3 w-3" />
                                      Geçmiş {shareMultiHistory ? 'Açık' : 'Kapalı'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={running}
                                    onClick={() => handleEditTurn(turnIndex)}
                                    title="Mesajı düzenle ve buradan devam et; sonraki mesajlar varsa eski sohbette kalır"
                                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Düzenle
                                  </button>
                                  <button
                                    type="button"
                                    disabled={running}
                                    onClick={() => handleRegenerateTurn(turnIndex)}
                                    title="Bu turu yeniden üret"
                                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Yeniden Üret
                                  </button>
                                  <button
                                    type="button"
                                    disabled={running}
                                    onClick={() => handleForkFromTurn(turnIndex)}
                                    title="Buradan yeni bir sohbet aç; bu sohbet olduğu gibi kalır"
                                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-zinc-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                                  >
                                    <GitBranch className="h-3 w-3" />
                                    Dallandır
                                  </button>
                                </div>
                              </div>
                              <div className="whitespace-pre-wrap text-[14px] leading-relaxed text-zinc-100">
                                {turn.prompt}
                              </div>
                              {turn.attachments && turn.attachments.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {turn.attachments.map((a, i) => (
                                    <span
                                      key={i}
                                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/30 px-2 py-0.5 text-[11px] text-zinc-300"
                                    >
                                      <Paperclip className="h-3 w-3 text-sky-400" />
                                      {a.name}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Responses */}
                          {turn.mode === 'compare' ? (
                            <div className="space-y-3">
                              <div
                                className={`grid grid-cols-1 gap-3 ${
                                  turn.responses.length >= 3 ? 'xl:grid-cols-3 md:grid-cols-2' : 'md:grid-cols-2'
                                }`}
                              >
                                {turn.responses.map((resp) => (
                                  <ResponseCardView
                                    key={resp.id}
                                    item={resp}
                                    models={models}
                                    tasks={tasks}
                                    compact
                                    onHandoff={handleHandoff}
                                    {...cardProps(turn, resp)}
                                  />
                                ))}
                              </div>

                              {/* AI Judge / Jury Synthesis Bar */}
                              {canJudge && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-2.5 text-[12px]">
                                  <div className="flex items-center gap-2 text-amber-200">
                                    <Scale className="h-4 w-4 text-amber-400" />
                                    <span className="font-semibold">AI Jüri / Hakem Modu:</span>
                                    <span className="hidden sm:inline text-zinc-300">
                                      Tüm yanıtları puanla ve en iyi tek cevapta birleştir
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <AiSelect
                                      value={judgeAiId}
                                      models={llmJudgeCandidates}
                                      onChange={setJudgeAiId}
                                      prefix="Hakem: "
                                    />
                                    <button
                                      type="button"
                                      disabled={running}
                                      onClick={() => runJudgeForTurn(turn, judgeAiId)}
                                      className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-[12px] font-semibold text-black hover:bg-amber-400 disabled:opacity-45"
                                    >
                                      <Scale className="h-3.5 w-3.5" />
                                      Puanla & Sentezle
                                    </button>
                                  </div>
                                </div>
                              )}

                              {turn.judgeResponse && (
                                <ResponseCardView
                                  item={turn.judgeResponse}
                                  models={models}
                                  tasks={tasks}
                                  isJudge
                                  onHandoff={handleHandoff}
                                  {...cardProps(turn, turn.judgeResponse)}
                                />
                              )}
                            </div>
                          ) : (
                            <div className="space-y-3 pl-0 sm:pl-11">
                              {turn.responses.map((resp) => (
                                <ResponseCardView
                                  key={resp.id}
                                  item={resp}
                                  models={models}
                                  tasks={tasks}
                                  onHandoff={handleHandoff}
                                  {...cardProps(turn, resp)}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <CommandDock
              connectorsOn={connectorsOn}
              links={links}
              canSearchWeb={canSearchWeb}
              onEditImage={canEditImages ? (a) => setEditing({ url: a.base64!, attachment: a }) : undefined}
              limits={limits}
              mode={mode}
              prompt={prompt}
              onPromptChange={setPrompt}
              models={models}
              tasks={tasks}
              selectedAiId={selectedAiId}
              compareAiIds={compareAiIds}
              selectedTaskId={selectedTaskId}
              onSelectTask={handleSelectTask}
              onOpenAiPicker={() => setAiPickerOpen(true)}
              onPickEffort={handlePickAi}
              onRemoveCompareAi={(id) =>
                setCompareAiIds((prev) => (prev.length > 1 ? prev.filter((x) => x !== id) : prev))
              }
              options={options}
              onOptionsChange={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
              simple={simple}
              project={activeSession.project}
              folderNeeded={mode !== 'pipeline' && [mode === 'compare' ? compareAiIds : [selectedAiId]].flat().some((id) => worksInFolder(id, selectedTaskId))}
              onOpenProject={() => setProjectAsk({ req: null, aiId: mode === 'compare' ? compareAiIds[0] : selectedAiId })}
              blindToImages={blindToImages}
              fileWork={fileWork}
              attachments={attachments}
              onAddAttachments={handleAddAttachments}
              onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
              running={running}
              onSubmit={() => startRun()}
              onStop={handleStop}
              suggestion={suggestion}
              suggesting={suggesting}
              onRequestSuggest={handleRequestSuggest}
              onApplySuggestion={handleApplySuggestion}
              onDismissSuggestion={() => setSuggestion(null)}
              comfyLoras={comfyLoras}
              memoryCount={memoryCount}
              knowledgeCount={knowledgeCount}
            />
          </>
        )}
      </main>

      {preview && <PreviewPanel target={preview} onClose={() => setPreview(null)} />}

      {/* Modals & Spotlight Palette */}
      <AiPickerModal
        open={aiPickerOpen}
        multi={mode === 'compare'}
        title={mode === 'compare' ? 'Karşılaştırılacak AI’ları Seç' : 'Hangi AI Baksın?'}
        models={models}
        selectedIds={mode === 'compare' ? compareAiIds : [selectedAiId]}
        favoriteIds={favoriteAiIds}
        onToggleFavorite={handleToggleFavorite}
        onClose={() => setAiPickerOpen(false)}
        onPick={handlePickAi}
      />

      {editing && <ImageEditor url={editing.url} prompt={editing.meta?.prompt} onClose={() => setEditing(null)} onRun={runEdit} />}
      {projectAsk && (
        <ProjectModal
          initial={
            activeSession.project || {
              workDir: options.workDir,
              start: 'continue',
              files: [],
              permission: 'acceptEdits'
            }
          }
          aiName={aiLabel(models, projectAsk.aiId) || 'AI'}
          willRun={projectAsk.req !== null}
          allowFull={!remote}
          onClose={() => setProjectAsk(null)}
          onConfirm={confirmProject}
        />
      )}

      {libraryOpen && <ModelLibrary onClose={() => setLibraryOpen(false)} onChanged={() => loadDiscovery(true)} />}

      <SettingsModal
        open={settingsOpen}
        startTab={settingsTab}
        models={models}
        theme={theme}
        onThemeChange={handleThemeChange}
        uiMode={uiMode}
        onUiMode={switchUiMode}
        limitFallback={limitFallback}
        onLimitFallback={changeLimitFallback}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => loadDiscovery(true)}
        onConnectors={() => loadDiscovery()}
      />

      <CommandPalette
        open={paletteOpen}
        models={models}
        macros={macros}
        onClose={() => setPaletteOpen(false)}
        onSelectModel={(id) => {
          setMode('single');
          handleSelectAiSingle(id);
        }}
        onSelectView={setView}
        onRunMacro={(m) => handleRunMacro(m, false)}
        onCleanupVram={handleCleanupAllVram}
        onNewSession={openNewSession}
        onOpenSettings={remote ? undefined : openSettings}
      />

      {toast && (
        <div role="status" className="fixed bottom-24 right-5 z-[60] flex max-w-[90%] items-center gap-3 rounded-xl border border-white/15 bg-raised px-4 py-2.5 text-[12.5px] font-medium text-white shadow-2xl">
          {toast}
          {toastAction && (
            <button
              type="button"
              onClick={() => {
                toastAction.run();
                setToast('');
              }}
              className="rounded-lg bg-violet-600 px-2.5 py-1 text-white hover:bg-violet-500"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
    </PreviewProvider>
  );
}