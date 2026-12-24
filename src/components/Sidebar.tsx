import React, { useMemo, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Settings,
  Cpu,
  Cloud,
  Image as ImageIcon,
  Terminal,
  Power,
  HardDrive,
  PanelLeftClose,
  Zap,
  Flame,
  Search,
  ChevronDown,
  ChevronRight,
  Star,
  Download,
  Sparkles
} from 'lucide-react';
import type { AIModel, ExecutionMode, Limits, ProviderInfo, Session, Telemetry } from '../types';
import { getAccent } from '../utils/accents';
import { EffortHover } from './EffortMenu';
import { ServicePanel } from './ServicePanel';
import { SetupNotice, type SetupActions } from './SetupNotice';
import { UpdateCard } from './UpdateCard';
import type { UpdateInfo } from '../api';
import { LimitBars } from './LimitView';
import { HistoryList } from './HistoryList';
import { aiLabel, baseAiId, effortOf, findModel, splitAiId } from '../utils/models';

interface SidebarProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderInfo[];
  models: AIModel[];
  telemetry: Telemetry | null;
  sessions: Session[];
  limits: Limits;
  runningIds: string[];
  simple: boolean;
  remote: boolean;
  onPatchSession: (id: string, patch: { title?: string; pinned?: boolean; folder?: string }) => void;
  onOpenLibrary: () => void;
  onUiMode: (mode: 'simple' | 'full') => void;
  activeSessionId: string;
  mode: ExecutionMode;
  selectedAiId: string;
  compareAiIds: string[];
  discovering: boolean;
  onRefreshDiscovery: () => void;
  onNewSession: () => void;
  onSelectSession: (s: Session) => void;
  onDeleteSession: (id: string) => void;
  onPickAi: (model: AIModel, effort?: string) => void;
  onOpenSettings: () => void;
  onControlService: (id: string, action: 'start' | 'stop') => Promise<void>;
  onToggleAutoStart: (id: string, enabled: boolean) => Promise<void>;
  onLogin: (providerId: string) => Promise<void>;
  onLaunchApp: (providerId: string) => Promise<void>;
  onSetup: SetupActions['onSetup'];
  update: UpdateInfo | null;
  onShutdown?: () => void;
  onUnloadOllama: (modelKey: string) => Promise<void>;
  onCleanupAllVram: () => Promise<void>;
  favoriteAiIds: string[];
  onToggleFavorite: (aiId: string) => void;
  autoVramHandoff: boolean;
}

interface FamilyGroup {
  familyName: string;
  providerName: string;
  accent: string;
  items: AIModel[];
}

interface ProviderSection {
  key: string;
  title: string;
  icon: React.ReactNode;
  models: AIModel[];
  families: FamilyGroup[];
}

export function Sidebar({
  open,
  onClose,
  providers,
  models,
  telemetry,
  sessions,
  runningIds,
  simple,
  remote,
  onPatchSession,
  limits,
  onOpenLibrary,
  onUiMode,
  activeSessionId,
  mode,
  selectedAiId,
  compareAiIds,
  discovering,
  onRefreshDiscovery,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  onPickAi,
  onOpenSettings,
  onControlService,
  onToggleAutoStart,
  onLogin,
  onLaunchApp,
  onSetup,
  update,
  onShutdown,
  onUnloadOllama,
  onCleanupAllVram,
  favoriteAiIds,
  onToggleFavorite,
  autoVramHandoff
}: SidebarProps) {
  const [picked, setTab] = useState<'radar' | 'history' | null>(null);
  // Sade görünümde önce sohbetler, gelişmişte önce AI listesi açılır
  const tab = picked || (simple ? 'history' : 'radar');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [vramBusy, setVramBusy] = useState(false);

  const favorites = useMemo(
    () =>
      favoriteAiIds.flatMap((id) => {
        const model = findModel(models, id);
        return model ? [{ id, model }] : [];
      }),
    [favoriteAiIds, models]
  );

  const selectedIds = mode === 'compare' ? compareAiIds : [selectedAiId];
  const isSelected = (id: string) => selectedIds.some((x) => baseAiId(x) === id);

  const sections = useMemo<ProviderSection[]>(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? models.filter(
          (m) =>
            m.displayName.toLowerCase().includes(q) ||
            (m.family || '').toLowerCase().includes(q) ||
            (m.variantLabel || '').toLowerCase().includes(q) ||
            m.providerName.toLowerCase().includes(q) ||
            m.tags.some((t) => t.toLowerCase().includes(q))
        )
      : models;

    const defs: { key: string; title: string; icon: React.ReactNode; match: (m: AIModel) => boolean }[] = [
      {
        key: 'antigravity',
        title: 'Google Antigravity',
        icon: <Cloud className="h-3.5 w-3.5 text-blue-400" />,
        match: (m) => m.providerId === 'antigravity' || m.providerId === 'antigravity-cli'
      },
      {
        key: 'claude-cli',
        title: 'Claude Code',
        icon: <Cloud className="h-3.5 w-3.5 text-orange-400" />,
        match: (m) => m.providerId === 'claude-cli'
      },
      {
        key: 'subscriptions',
        title: 'Diğer Abonelikler (API’siz)',
        icon: <Cloud className="h-3.5 w-3.5 text-teal-400" />,
        match: (m) =>
          m.category === 'cloud-cli' && !m.providerId.startsWith('antigravity') && m.providerId !== 'claude-cli'
      },
      {
        key: 'local-llm',
        title: 'Yerel LLM',
        icon: <Cpu className="h-3.5 w-3.5 text-emerald-400" />,
        match: (m) => m.category === 'local'
      },
      {
        key: 'image',
        title: 'Yerel Görsel AI',
        icon: <ImageIcon className="h-3.5 w-3.5 text-amber-400" />,
        match: (m) => m.category === 'image'
      },
      {
        key: 'agents',
        title: 'Kodlama & Sistem Ajanları',
        icon: <Terminal className="h-3.5 w-3.5 text-rose-400" />,
        match: (m) => m.category === 'agent-cli'
      },
      {
        key: 'cloud-api',
        title: 'Bulut API Sağlayıcıları',
        icon: <Cloud className="h-3.5 w-3.5 text-sky-400" />,
        match: (m) => m.category === 'cloud'
      }
    ];

    const out: ProviderSection[] = [];
    for (const d of defs) {
      const list = filtered.filter(d.match);
      if (list.length === 0) continue;

      const famMap = new Map<string, FamilyGroup>();
      for (const m of list) {
        const famKey = m.family || m.displayName;
        const existing = famMap.get(famKey);
        if (existing) {
          existing.items.push(m);
        } else {
          famMap.set(famKey, {
            familyName: famKey,
            providerName: m.providerName,
            accent: m.accent,
            items: [m]
          });
        }
      }

      out.push({
        key: d.key,
        title: d.title,
        icon: d.icon,
        models: list,
        families: Array.from(famMap.values())
      });
    }
    return out;
  }, [models, search]);

  if (!open) return null;

  const onlineCount = models.filter((m) => m.status === 'online').length;
  const cloudActiveCount = providers.filter(
    (p) => (p.category === 'cloud' || p.category === 'cloud-cli') && p.status === 'online'
  ).length;

  const toggleSection = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const gpuPct = telemetry?.gpu
    ? Math.min(100, Math.round((telemetry.gpu.vramUsedMb / Math.max(1, telemetry.gpu.vramTotalMb)) * 100))
    : 0;

  return (
    <aside className="absolute inset-y-0 left-0 z-30 flex h-full w-[308px] max-w-[88%] shrink-0 flex-col border-r border-white/[0.07] bg-panel backdrop-blur-xl md:static md:bg-panel/95">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-violet-500 to-emerald-400 shadow-lg shadow-violet-500/20">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 6.5L12 19L19 6.5" />
              <circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[15px] font-bold tracking-tight text-white">Vesper</span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-300">
                {`${onlineCount} Aktif`}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">Yerel & Bulut Komuta Merkezi</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Kenar çubuğunu gizle"
          className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
        >
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Action + Tabs */}
      <div className="space-y-2.5 border-b border-white/[0.06] p-3">
        <button
          type="button"
          onClick={onNewSession}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-[13px] font-medium text-white transition hover:border-violet-400/40 hover:bg-violet-500/15"
        >
          <Plus className="h-4 w-4" />
          Yeni sohbet
        </button>

        <div className="grid grid-cols-2 rounded-xl border border-white/[0.06] bg-black/30 p-1 text-[12px]">
          <button
            type="button"
            onClick={() => setTab('radar')}
            className={`rounded-lg py-1.5 font-medium transition ${
              tab === 'radar' ? 'bg-white/10 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {`AI’lar (${models.length})`}
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`rounded-lg py-1.5 font-medium transition ${
              tab === 'history' ? 'bg-white/10 text-white shadow' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {`Sohbetler (${sessions.length})`}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {/* Hangi sekme açık olursa olsun görünsün: yeni kullanıcı AI listesine hiç bakmayabilir */}
        {!remote && (
          <div className="mb-3 space-y-2 empty:hidden">
            <UpdateCard info={update} />
            <SetupNotice providers={providers} onLogin={onLogin} onSetup={onSetup} />
          </div>
        )}
        {tab === 'radar' ? (
          <div className="space-y-3">
            {/* Search + Refresh Row */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Model / varyant ara..."
                  className="w-full rounded-lg border border-white/[0.08] bg-black/35 py-1.5 pl-8 pr-2.5 text-[11.5px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/50"
                />
              </div>
              <button
                type="button"
                onClick={onRefreshDiscovery}
                disabled={discovering}
                title="Yeniden tara"
                className="flex items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${discovering ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Pinned Favorite Models Strip */}
            {!search && favorites.length > 0 && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-2 space-y-1.5">
                <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-amber-300/90">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> Favoriler
                </div>
                <div className="flex flex-wrap gap-1">
                  {favorites.map(({ id, model: m }) => {
                    const a = getAccent(m.accent);
                    const effort = splitAiId(id).effort;
                    const sel = effort
                      ? selectedIds.some((x) => baseAiId(x) === m.id && effortOf(m, x) === effort)
                      : isSelected(m.id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onPickAi(m, effort || undefined)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onToggleFavorite(id);
                        }}
                        title="Seç (Sağ tık: favoriden çıkar)"
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-medium transition ${
                          sel
                            ? `${a.badge} ring-1 ${a.ring}`
                            : 'border-white/10 bg-black/35 text-zinc-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${a.dot}`} />
                        <span className="max-w-[150px] truncate">{effort ? aiLabel(models, id) : m.displayName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {sections.map((section) => {
              const isCollapsed = !search && Boolean(collapsed[section.key]);
              return (
                <div key={section.key} className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => toggleSection(section.key)}
                    className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-[11px] font-semibold text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200"
                  >
                    <span className="flex items-center gap-1.5">
                      {isCollapsed ? (
                        <ChevronRight className="h-3 w-3 text-zinc-500" />
                      ) : (
                        <ChevronDown className="h-3 w-3 text-zinc-500" />
                      )}
                      {section.icon}
                      <span>{section.title}</span>
                    </span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.2 font-mono text-[10px] text-zinc-400">
                      {section.models.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="space-y-1.5">
                      {!search && <LimitBars rows={limits[section.key]?.rows || []} />}
                      {section.families.map((fam) => {
                        const accent = getAccent(fam.accent);
                        const hasMultipleVariants = fam.items.length > 1;
                        const anySelected = fam.items.some((m) => isSelected(m.id));

                        if (!hasMultipleVariants) {
                          const m = fam.items[0];
                          const selected = isSelected(m.id);
                          return (
                            <EffortHover
                              key={m.id}
                              model={m}
                              selectedIds={selectedIds}
                              onPick={(effort) => onPickAi(m, effort)}
                            >
                            {(badge) => (
                            <div
                              className={`group flex items-center justify-between rounded-xl border px-2.5 py-2 transition ${
                                selected
                                  ? `${accent.border} ${accent.softBg} text-white`
                                  : 'border-transparent bg-white/[0.025] text-zinc-300 hover:border-white/10 hover:bg-white/[0.05]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => onPickAi(m)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${
                                    m.status === 'online'
                                      ? accent.dot
                                      : m.status === 'stopped'
                                      ? 'bg-amber-400/70'
                                      : 'bg-zinc-600'
                                  }`}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[12px] font-medium leading-tight">
                                    {m.displayName}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-zinc-500">
                                    <span>{m.providerName}</span>
                                    {m.inVram && (
                                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1 text-[9.5px] text-emerald-300">
                                        <Flame className="h-2.5 w-2.5" />
                                        VRAM
                                      </span>
                                    )}
                                    {m.status === 'stopped' && (
                                      <span className="rounded bg-amber-500/15 px-1 text-[9.5px] text-amber-300">
                                        Kapalı
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              {m.providerId === 'ollama' && m.inVram && (
                                <button
                                  type="button"
                                  onClick={() => onUnloadOllama(m.modelKey)}
                                  title="VRAM’den boşalt"
                                  className="ml-1 rounded-md border border-white/10 bg-black/40 px-1.5 py-0.5 text-[10px] text-zinc-400 transition hover:border-rose-400/40 hover:text-rose-300"
                                >
                                  Boşalt
                                </button>
                              )}
                              {badge}
                            </div>
                            )}
                            </EffortHover>
                          );
                        }

                        // Multi-variant family card with 1-click variant pills!
                        return (
                          <div
                            key={`${section.key}-${fam.familyName}`}
                            className={`rounded-xl border px-2.5 py-2 transition ${
                              anySelected
                                ? `${accent.border} ${accent.softBg}`
                                : 'border-white/[0.05] bg-white/[0.025] hover:border-white/10'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${accent.dot}`} />
                                <span className="truncate text-[12px] font-semibold text-zinc-100">
                                  {fam.familyName}
                                </span>
                              </div>
                              <span className="text-[10px] text-zinc-500">{fam.items.length}</span>
                            </div>

                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {fam.items.map((m) => {
                                const sel = isSelected(m.id);
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => onPickAi(m)}
                                    title={`${m.displayName} — ${m.meta}`}
                                    className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium transition ${
                                      sel
                                        ? `${accent.badge} ring-1 ${accent.ring} font-semibold`
                                        : 'border-white/[0.08] bg-black/35 text-zinc-400 hover:border-white/20 hover:text-zinc-100'
                                    }`}
                                  >
                                    {m.variantLabel || m.displayName}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={onOpenLibrary}
              className="flex w-full items-center gap-2 rounded-xl border border-dashed border-emerald-400/30 bg-emerald-500/[0.05] px-3 py-2.5 text-left text-[12px] font-medium text-emerald-200 transition hover:bg-emerald-500/10"
            >
              <Download className="h-4 w-4" /> Ücretsiz model indir
            </button>

            <ServicePanel
              providers={providers}
              onControl={onControlService}
              onToggleAutoStart={onToggleAutoStart}
              onLogin={onLogin}
              onLaunchApp={onLaunchApp}
            />

            {/* Cloud Quick CTA */}
            {!remote && <button
              type="button"
              onClick={onOpenSettings}
              className="flex w-full items-center justify-between rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-3 py-2.5 text-left transition hover:border-sky-400/40 hover:bg-sky-500/[0.06]"
            >
              <div>
                <div className="text-[12px] font-medium text-zinc-200">+ Bulut API / Özel AI Ekle</div>
                <div className="text-[10.5px] text-zinc-500">
                  OpenAI, Gemini, OpenRouter, Groq, DeepSeek...
                </div>
              </div>
              <span className="rounded-md bg-white/[0.07] px-1.5 py-0.5 text-[10.5px] text-zinc-300">
                {cloudActiveCount}
              </span>
            </button>}
          </div>
        ) : (
          <HistoryList
            sessions={sessions}
            activeId={activeSessionId}
            runningIds={runningIds}
            onSelect={onSelectSession}
            onDelete={onDeleteSession}
            onPatch={onPatchSession}
          />
        )}
      </div>

      {/* Hardware Telemetry Footer + Smart VRAM Cleanup */}
      <div className="border-t border-white/[0.07] bg-black/30 p-3 space-y-2.5">
        {!simple && telemetry?.gpu && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1 text-[11px]">
              <span className="truncate font-medium text-zinc-300">
                {telemetry.gpu.name.replace('NVIDIA GeForce ', '')}
              </span>
              <span className="font-mono text-[10.5px] text-zinc-400">
                {(telemetry.gpu.vramUsedMb / 1024).toFixed(1)}/{(telemetry.gpu.vramTotalMb / 1024).toFixed(0)} GB
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  gpuPct > 85 ? 'bg-rose-500' : gpuPct > 65 ? 'bg-amber-400' : 'bg-emerald-400'
                }`}
                style={{ width: `${gpuPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              <span className="flex items-center gap-1 text-[10px] text-zinc-500">
                <Sparkles className={`h-2.5 w-2.5 ${autoVramHandoff ? 'text-emerald-400' : 'text-zinc-600'}`} />
                {autoVramHandoff ? 'Oto-VRAM Açık' : 'Oto-VRAM Kapalı'}
              </span>
              <button
                type="button"
                disabled={vramBusy}
                onClick={async () => {
                  setVramBusy(true);
                  try {
                    await onCleanupAllVram();
                  } finally {
                    setVramBusy(false);
                  }
                }}
                className="flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                <Flame className="h-2.5 w-2.5" />
                {vramBusy ? 'Temizleniyor...' : 'VRAM Temizle'}
              </button>
            </div>
          </div>
        )}

        {!simple && telemetry?.ram && (
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span className="flex items-center gap-1">
              <HardDrive className="h-3 w-3" /> RAM
            </span>
            <span className="font-mono">
              {telemetry.ram.usedGb} / {telemetry.ram.totalGb} GB
            </span>
          </div>
        )}

        <div className="flex gap-2">
          {!remote && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-2 text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.09]"
            >
              <Settings className="h-3.5 w-3.5" /> Ayarlar
            </button>
          )}
          <button
            type="button"
            onClick={() => onUiMode(simple ? 'full' : 'simple')}
            title={simple ? 'Zincir, karşılaştırma, hafıza ve makroları göster' : 'Yalnızca sohbet ve model seçimi kalsın'}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 py-2 text-[12.5px] text-zinc-400 transition hover:bg-white/[0.07] hover:text-white"
          >
            {simple ? 'Gelişmiş görünüm' : 'Sade görünüm'}
          </button>
        </div>
        {onShutdown && (
          <button
            type="button"
            onClick={onShutdown}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-1 text-[11.5px] text-zinc-500 transition hover:bg-rose-500/15 hover:text-rose-300"
          >
            <Power className="h-3 w-3" /> Vesper’i Kapat
          </button>
        )}
      </div>
    </aside>
  );
}
