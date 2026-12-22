import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-[12.5px] font-semibold text-white transition hover:bg-violet-500 disabled:opacity-45',
  ghost:
    'inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-[12.5px] text-zinc-300 transition hover:bg-white/[0.07] disabled:opacity-45',
  small:
    'inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-[11.5px] font-medium text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-45'
};

export const field =
  'w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-[12.5px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/50';

export function Modal({
  title,
  subtitle,
  onClose,
  footer,
  wide = false,
  children
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  footer?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="vesper-modal fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} className={`flex max-h-[90%] w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-panel shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-xl'}`}>
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-white">{title}</h2>
            {subtitle && <div className="mt-0.5 text-[12px] text-zinc-400">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.08] bg-black/25 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.getElementById('root')!
  );
}
