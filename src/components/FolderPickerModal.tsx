import React, { useEffect, useState } from 'react';
import { Folder, FolderOpen, ArrowUp, Home, X, Check } from 'lucide-react';
import { listDirectory } from '../api';

interface FolderPickerModalProps {
  open: boolean;
  initialPath: string;
  onClose: () => void;
  onSelect: (path: string) => void;
}

export function FolderPickerModal({ open, initialPath, onClose, onSelect }: FolderPickerModalProps) {
  const [current, setCurrent] = useState(initialPath);
  const [parent, setParent] = useState<string | null>(null);
  const [home, setHome] = useState('');
  const [entries, setEntries] = useState<{ name: string; path: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = async (target?: string) => {
    setLoading(true);
    setError('');
    try {
      const data = await listDirectory(target);
      setCurrent(data.current);
      setParent(data.parent);
      setHome(data.home);
      setEntries(data.entries);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Klasör açılamadı');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load(initialPath);
  }, [open, initialPath]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[75vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3.5">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-orange-400" />
            <h3 className="text-[14.5px] font-semibold text-white">Çalışma Klasörü Seç</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 border-b border-white/[0.07] bg-black/30 px-3 py-2">
          <button
            type="button"
            disabled={!parent}
            onClick={() => parent && load(parent)}
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 transition hover:bg-white/10 disabled:opacity-35"
            title="Üst klasör"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => home && load(home)}
            className="rounded-lg border border-white/10 bg-white/[0.04] p-1.5 text-zinc-300 transition hover:bg-white/10"
            title="Ana klasör"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <div className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.07] bg-black/40 px-2.5 py-1 font-mono text-[11.5px] text-zinc-300">
            {current}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {error && <div className="mb-2 rounded-lg bg-rose-500/15 p-2 text-[12px] text-rose-300">{error}</div>}
          {loading ? (
            <div className="py-8 text-center text-[12.5px] text-zinc-500">Yükleniyor...</div>
          ) : entries.length === 0 ? (
            <div className="py-8 text-center text-[12.5px] text-zinc-500">Alt klasör yok</div>
          ) : (
            <div className="space-y-1">
              {entries.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => load(entry.path)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-zinc-200 transition hover:bg-white/[0.06]"
                >
                  <Folder className="h-4 w-4 shrink-0 text-amber-400/80" />
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] bg-black/30 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[12.5px] text-zinc-300 hover:bg-white/[0.06]"
          >
            İptal
          </button>
          <button
            type="button"
            onClick={() => {
              onSelect(current);
              onClose();
            }}
            className="flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-orange-400"
          >
            <Check className="h-3.5 w-3.5" />
            Bu Klasörü Seç
          </button>
        </div>
      </div>
    </div>
  );
}
