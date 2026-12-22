import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Gauge } from 'lucide-react';
import type { AIModel } from '../types';
import { EFFORT_HINTS, baseAiId, effortLabel, effortOf } from '../utils/models';

interface EffortHoverProps {
  model: AIModel;
  /** Seçili AI id'leri (efor eki dahil) */
  selectedIds: string[];
  onPick: (effort: string) => void;
  className?: string;
  children: (badge: React.ReactNode) => React.ReactNode;
}

const MENU_WIDTH = 218;

/** Modelin üstüne gelince (ya da rozetine tıklayınca) efor menüsünü açar. */
export function EffortHover({ model, selectedIds, onPick, className, children }: EffortHoverProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number>(0);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const efforts = model.efforts || [];
  const enabled = efforts.length > 0;
  const picked = selectedIds.filter((id) => baseAiId(id) === model.id).map((id) => effortOf(model, id));
  const current = picked[0] || effortOf(model);

  const open = () => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const height = 44 + efforts.length * 34;
    const fitsRight = rect.right + 6 + MENU_WIDTH < window.innerWidth;
    setPos({
      left: fitsRight ? rect.right + 6 : Math.max(8, rect.right - MENU_WIDTH),
      top: fitsRight
        ? Math.max(8, Math.min(rect.top, window.innerHeight - height - 8))
        : rect.bottom + height < window.innerHeight
        ? rect.bottom + 4
        : Math.max(8, rect.top - height - 4)
    });
  };
  const schedule = (fn: () => void, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, ms);
  };
  const close = () => setPos(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!pos) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !anchorRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onScroll = (e: Event) => !menuRef.current?.contains(e.target as Node) && close();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [pos]);

  if (!enabled) return <div className={className}>{children(null)}</div>;

  const badge = (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={Boolean(pos)}
      title="Düşünme eforunu seç"
      onClick={(e) => {
        e.stopPropagation();
        window.clearTimeout(timer.current);
        if (pos) close();
        else open();
      }}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 transition hover:border-violet-400/50 hover:text-white"
    >
      {picked.length > 1 ? picked.map(effortLabel).join(' + ') : effortLabel(current)}
      <ChevronDown className="h-2.5 w-2.5 opacity-70" />
    </button>
  );

  return (
    <div
      ref={anchorRef}
      className={className}
      onPointerEnter={(e) => e.pointerType !== 'touch' && schedule(open, 140)}
      onPointerLeave={(e) => e.pointerType !== 'touch' && schedule(close, 220)}
    >
      {children(badge)}
      {pos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`${model.displayName} efor seçimi`}
            onPointerEnter={() => window.clearTimeout(timer.current)}
            onPointerLeave={(e) => e.pointerType !== 'touch' && schedule(close, 220)}
            onClick={(e) => e.stopPropagation()}
            style={{ left: pos.left, top: pos.top, width: MENU_WIDTH }}
            className="fixed z-[70] rounded-xl border border-white/15 bg-raised p-1.5 text-zinc-100 shadow-2xl"
          >
            <div className="flex items-center gap-1.5 px-2 pb-1.5 pt-1 text-[11px] font-semibold text-zinc-400">
              <Gauge className="h-3 w-3 text-violet-400" />
              <span className="truncate">{model.displayName}</span>
            </div>
            {efforts.map((effort) => {
              const active = picked.length > 0 ? picked.includes(effort) : effort === current;
              return (
                <button
                  key={effort}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onPick(effort);
                    close();
                  }}
                  className={`flex h-[34px] w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-[12px] transition ${
                    active ? 'bg-violet-500/20 text-white' : 'text-zinc-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <span className="font-semibold">{effortLabel(effort)}</span>
                  <span className="flex min-w-0 items-center gap-1 truncate text-[10.5px] text-zinc-400">
                    {EFFORT_HINTS[effort] || ''}
                    {active && <Check className="h-3 w-3 shrink-0 text-violet-300" />}
                  </span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

interface AiSelectProps {
  value: string;
  models: AIModel[];
  onChange: (id: string) => void;
  className?: string;
  prefix?: string;
  showProvider?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
}

/** Tek satırlık model + efor seçimi (makro, zincir, hakem ve devir formları için). */
export function AiSelect({ value, models, onChange, className = '', prefix = '', showProvider, emptyLabel, disabled }: AiSelectProps) {
  const model = models.find((m) => m.id === baseAiId(value)) || models.find((m) => m.id === value);
  const shape = 'rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11.5px] text-white outline-none disabled:opacity-40';
  return (
    <div className={`flex min-w-0 gap-1 ${className}`}>
      <select
        aria-label="AI modeli"
        value={model?.id || ''}
        disabled={disabled}
        onChange={(e) => {
          const next = models.find((m) => m.id === e.target.value);
          onChange(next?.efforts?.length ? `${next.id}@${effortOf(next)}` : e.target.value);
        }}
        className={`${shape} min-w-0 flex-1`}
      >
        {(emptyLabel || !model) && <option value="">{emptyLabel || 'AI seç…'}</option>}
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {prefix}
            {m.displayName}
            {showProvider ? ` (${m.providerName})` : ''}
          </option>
        ))}
      </select>
      {model?.efforts?.length ? (
        <select
          aria-label="Efor"
          title="Düşünme eforu"
          value={effortOf(model, value)}
          disabled={disabled}
          onChange={(e) => onChange(`${model.id}@${e.target.value}`)}
          className={shape}
        >
          {model.efforts.map((e) => (
            <option key={e} value={e}>
              {effortLabel(e)}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}
