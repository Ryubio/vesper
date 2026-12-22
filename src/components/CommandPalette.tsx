import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Zap,
  Image as ImageIcon,
  Brain,
  BarChart3,
  Settings,
  Plus,
  Flame,
  MessageSquare,
  X
} from 'lucide-react';
import { tr } from '../utils/i18n';
import type { AIModel, SavedMacro, StudioView } from '../types';
import { getAccent } from '../utils/accents';

interface CommandPaletteProps {
  open: boolean;
  models: AIModel[];
  macros: SavedMacro[];
  onClose: () => void;
  onSelectModel: (id: string) => void;
  onSelectView: (v: StudioView) => void;
  onRunMacro: (m: SavedMacro) => void;
  onCleanupVram: () => void;
  onNewSession: () => void;
  onOpenSettings: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  sub: string;
  accent?: string;
  icon: React.ReactNode;
  run: () => void;
}

export function CommandPalette({
  open,
  models,
  macros,
  onClose,
  onSelectModel,
  onSelectView,
  onRunMacro,
  onCleanupVram,
  onNewSession,
  onOpenSettings
}: CommandPaletteProps) {
  const [q, setQ] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQ('');
      setActiveIdx(0);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'act-new',
        group: 'Hızlı Eylemler',
        label: 'Yeni Görev / Oturum Başlat',
        sub: 'Temiz çalışma ekranı aç',
        icon: <Plus className="h-4 w-4 text-sky-400" />,
        run: () => onNewSession()
      },
      {
        id: 'act-vram',
        group: 'Hızlı Eylemler',
        label: 'Tüm GPU VRAM’i Temizle',
        sub: 'Ollama, ComfyUI ve LM Studio önbelleklerini boşalt',
        icon: <Flame className="h-4 w-4 text-rose-400" />,
        run: () => onCleanupVram()
      },
      {
        id: 'view-cmd',
        group: 'Stüdyo Sekmeleri',
        label: 'Komuta Merkezi',
        sub: 'Tek AI, Karşılaştır, Zincir ve Jüri ekranı',
        icon: <MessageSquare className="h-4 w-4 text-sky-400" />,
        run: () => onSelectView('command')
      },
      {
        id: 'view-gal',
        group: 'Stüdyo Sekmeleri',
        label: 'ComfyUI Görsel Galerisi',
        sub: 'Üretilen görseller, Img2Img ve Seed kilidi',
        icon: <ImageIcon className="h-4 w-4 text-amber-400" />,
        run: () => onSelectView('gallery')
      },
      {
        id: 'view-mem',
        group: 'Stüdyo Sekmeleri',
        label: 'Ortak Hafıza & Bilgi Bankası (RAG)',
        sub: 'Kalıcı tercihler ve Obsidian / klasör indeksi',
        icon: <Brain className="h-4 w-4 text-violet-400" />,
        run: () => onSelectView('memory')
      },
      {
        id: 'view-mac',
        group: 'Stüdyo Sekmeleri',
        label: 'Makrolar & Zamanlanmış Otomasyonlar',
        sub: 'Tek tık iş akışları ve zamanlı AI görevleri',
        icon: <Zap className="h-4 w-4 text-sky-400" />,
        run: () => onSelectView('macros')
      },
      {
        id: 'view-ana',
        group: 'Stüdyo Sekmeleri',
        label: 'Hız & Benchmark Analitik Panosu',
        sub: 'Model süreleri ve canlı hız yarışı',
        icon: <BarChart3 className="h-4 w-4 text-emerald-400" />,
        run: () => onSelectView('analytics')
      },
      {
        id: 'act-set',
        group: 'Hızlı Eylemler',
        label: 'Sağlayıcılar & Bulut API Ayarları',
        sub: 'API anahtarları, özel uç noktalar ve görev profilleri',
        icon: <Settings className="h-4 w-4 text-zinc-400" />,
        run: () => onOpenSettings()
      }
    ];

    const macroItems: PaletteItem[] = macros.map((m) => ({
      id: `mac-${m.id}`,
      group: 'Kayıtlı Makrolar',
      label: tr(m.name),
      sub: tr(m.description),
      icon: <Zap className="h-4 w-4 text-violet-400" />,
      run: () => onRunMacro(m)
    }));

    const modelItems: PaletteItem[] = models.map((m) => {
      const a = getAccent(m.accent);
      return {
        id: `mod-${m.id}`,
        group: `AI Seç (${m.providerName})`,
        label: m.displayName,
        sub: `${m.providerName} · ${m.meta}`,
        accent: m.accent,
        icon: <span className={`h-2.5 w-2.5 rounded-full ${a.dot}`} />,
        run: () => {
          onSelectView('command');
          onSelectModel(m.id);
        }
      };
    });

    const all = [...actions, ...macroItems, ...modelItems];
    const term = q.trim().toLowerCase();
    if (!term) return all.slice(0, 18);
    return all
      .filter(
        (x) =>
          x.label.toLowerCase().includes(term) ||
          x.sub.toLowerCase().includes(term) ||
          x.group.toLowerCase().includes(term)
      )
      .slice(0, 22);
  }, [models, macros, q, onNewSession, onCleanupVram, onSelectView, onOpenSettings, onRunMacro, onSelectModel]);

  useEffect(() => {
    setActiveIdx(0);
  }, [q]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && items[activeIdx]) {
      e.preventDefault();
      items[activeIdx].run();
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-[10vh] p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/15 bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 text-violet-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="AI modeli, makro, VRAM temizliği veya stüdyo sekmesi ara... (↑↓ Enter)"
            className="flex-1 bg-transparent text-[13.5px] text-white placeholder-zinc-500 outline-none"
          />
          <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">ESC</kbd>
          <button type="button" onClick={onClose} className="text-zinc-500 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-zinc-500">Eşleşen komut veya AI yok.</div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  idx === activeIdx ? 'bg-violet-500/20 text-white' : 'text-zinc-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]">
                  {item.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{item.label}</div>
                  <div className="truncate text-[11px] text-zinc-500">{item.sub}</div>
                </div>
                <span className="shrink-0 text-[10px] text-zinc-500">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
