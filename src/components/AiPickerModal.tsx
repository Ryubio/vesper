import React, { useMemo, useState } from 'react';
import { X, Search, Check, Cpu, Cloud, Image as ImageIcon, Terminal, Flame, Star } from 'lucide-react';
import type { AIModel } from '../types';
import { getAccent } from '../utils/accents';
import { EffortHover } from './EffortMenu';
import { baseAiId } from '../utils/models';

interface AiPickerModalProps {
  open: boolean;
  multi?: boolean;
  title?: string;
  models: AIModel[];
  selectedIds: string[];
  favoriteIds?: string[];
  onToggleFavorite?: (aiId: string) => void;
  onClose: () => void;
  onPick: (model: AIModel, effort?: string) => void;
}

export function AiPickerModal({
  open,
  multi = false,
  title = 'Hangi AI Baksın?',
  models,
  selectedIds,
  favoriteIds = [],
  onToggleFavorite,
  onClose,
  onPick
}: AiPickerModalProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<
    'all' | 'subscription' | 'local' | 'image' | 'agent' | 'cloud-api'
  >('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (filter === 'subscription' && m.category !== 'cloud-cli') return false;
      if (filter === 'local' && m.category !== 'local') return false;
      if (filter === 'image' && m.category !== 'image') return false;
      if (filter === 'agent' && m.category !== 'agent-cli' && !m.capabilities.includes('agent')) return false;
      if (filter === 'cloud-api' && m.category !== 'cloud') return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        (m.family || '').toLowerCase().includes(q) ||
        (m.variantLabel || '').toLowerCase().includes(q) ||
        m.providerName.toLowerCase().includes(q) ||
        m.meta.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [models, query, filter]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-white">{title}</h2>
            <p className="text-[12px] text-zinc-400">
              {multi
                ? 'Aynı anda karşılaştırmak istediğin 2 veya daha fazla AI seç.'
                : 'PC’ndeki yerel veya bulut AI modellerinden birini seç.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 border-b border-white/[0.07] p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Model, sağlayıcı veya yetenek ara (örn. claude, qwen, comfy, coder)..."
              className="w-full rounded-xl border border-white/10 bg-black/40 py-2.5 pl-9 pr-3 text-[13px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/60"
            />
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11.5px]">
            {[
              { id: 'all', label: `Tümü (${models.length})`, icon: null },
              { id: 'subscription', label: 'Abonelik (API’siz)', icon: <Cloud className="h-3.5 w-3.5 text-orange-400" /> },
              { id: 'local', label: 'Yerel LLM', icon: <Cpu className="h-3.5 w-3.5 text-emerald-400" /> },
              { id: 'image', label: 'Görsel', icon: <ImageIcon className="h-3.5 w-3.5 text-amber-400" /> },
              { id: 'agent', label: 'Ajanlar', icon: <Terminal className="h-3.5 w-3.5 text-rose-400" /> },
              { id: 'cloud-api', label: 'Bulut API', icon: <Cloud className="h-3.5 w-3.5 text-sky-400" /> }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id as typeof filter)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
                  filter === f.id
                    ? 'border-violet-400/50 bg-violet-500/20 text-violet-100'
                    : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white'
                }`}
              >
                {f.icon}
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-zinc-500">
              Eşleşen AI modeli bulunamadı.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {filtered.map((m) => {
                const accent = getAccent(m.accent);
                const selected = selectedIds.some((id) => baseAiId(id) === m.id);
                const isFav = favoriteIds.some((id) => baseAiId(id) === m.id);
                const pick = (effort?: string) => {
                  onPick(m, effort);
                  if (!multi) onClose();
                };
                return (
                  <EffortHover key={m.id} model={m} selectedIds={selectedIds} onPick={pick}>
                  {(badge) => (
                  <div
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        pick();
                      }
                    }}
                    onClick={() => pick()}
                    className={`flex h-full cursor-pointer flex-col items-start rounded-xl border p-3 text-left transition ${
                      selected
                        ? `${accent.border} ${accent.softBg} ring-1 ${accent.ring}`
                        : 'border-white/[0.08] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            m.status === 'online' ? accent.dot : 'bg-amber-400/70'
                          }`}
                        />
                        <span className="truncate text-[13.5px] font-semibold text-white">
                          {m.displayName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {badge}
                        {onToggleFavorite && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(m.id);
                            }}
                            title={isFav ? 'Favoriden çıkar' : 'Favorilere sabitle'}
                            className="rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-amber-300"
                          >
                            <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`} />
                          </button>
                        )}
                        {selected && (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-500 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-1 text-[11.5px] text-zinc-400">{m.providerName}</div>
                    <div className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">{m.meta}</div>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {m.tags.map((tag) => (
                        <span
                          key={tag}
                          className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] ${accent.badge}`}
                        >
                          {tag === 'VRAM Aktif' && <Flame className="h-2.5 w-2.5" />}
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                  )}
                  </EffortHover>
                );
              })}
            </div>
          )}
        </div>

        {multi && (
          <div className="flex items-center justify-between border-t border-white/[0.08] bg-black/30 px-5 py-3">
            <span className="text-[12px] text-zinc-400">
              Seçili: <strong className="text-white">{selectedIds.length}</strong> AI
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-violet-600 px-4 py-1.5 text-[13px] font-medium text-white transition hover:bg-violet-500"
            >
              Tamam
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
