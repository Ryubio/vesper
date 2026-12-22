import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Eye, FileDiff as DiffIcon, RotateCcw, RotateCw } from 'lucide-react';
import { changeActionApi, fetchDiff, previewFileApi, type FileDiff } from '../api';
import type { ChangeSet, ChangedFile } from '../types';
import { tr } from '../utils/i18n';
import { usePreview } from './PreviewPanel';
import { btn } from './ui';

const STATUS: Record<ChangedFile['status'], [string, string]> = {
  added: ['Yeni', 'text-emerald-300 bg-emerald-500/15'],
  modified: ['Değişti', 'text-sky-300 bg-sky-500/15'],
  deleted: ['Silindi', 'text-rose-300 bg-rose-500/15']
};

function DiffView({ diff }: { diff: FileDiff }) {
  if (diff.note || diff.hunks.length === 0) return <div className="p-3 text-[12px] text-zinc-400">{tr(diff.note || '') || 'Metin farkı yok.'}</div>;
  return (
    <div className="max-h-96 overflow-auto font-mono text-[11.5px] leading-relaxed">
      <div className="w-max min-w-full">
        {diff.hunks.map((h, i) => (
          <div key={i}>
            <div className="bg-white/[0.04] px-3 py-0.5 text-zinc-500">satır {h.newStart}</div>
            {h.lines.map(([t, s], j) => (
              <div key={j} className={`whitespace-pre px-3 ${t === '+' ? 'bg-emerald-500/15 text-emerald-200' : t === '-' ? 'bg-rose-500/15 text-rose-200' : 'text-zinc-400'}`}>
                {t} {s}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Ajanın değiştirdiği dosyalar: farkı göster, kabul et ya da geri al. */
export function ChangesCard({ changes, onChange }: { changes: ChangeSet; onChange: (next: ChangeSet) => void }) {
  const preview = usePreview();
  const [open, setOpen] = useState('');
  const [diffs, setDiffs] = useState<Record<string, FileDiff>>({});
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const act = async (action: 'accept' | 'revert' | 'reapply', paths?: string[], force = false) => {
    setBusy(true);
    setError('');
    try {
      const res = await changeActionApi(changes.id, action, paths, force);
      onChange(res.set);
      setConflicts(res.conflicts);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (path: string) => {
    setOpen((cur) => (cur === path ? '' : path));
    if (!diffs[path]) {
      try {
        const diff = await fetchDiff(changes.id, path);
        setDiffs((d) => ({ ...d, [path]: diff }));
      } catch (err) {
        setError((err as Error).message);
        setOpen('');
      }
    }
  };

  const pending = changes.files.filter((f) => f.state === 'pending');
  const undoable = changes.files.filter((f) => f.state !== 'reverted' && f.undoable);
  const reverted = changes.files.filter((f) => f.state === 'reverted');

  return (
    <div className="overflow-hidden rounded-xl border border-white/10 bg-black/20">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-3 py-2">
        <DiffIcon className="h-4 w-4 text-emerald-300" />
        <span className="text-[12.5px] font-semibold text-white">{changes.files.length} dosya değişti</span>
        <span className="min-w-0 truncate font-mono text-[11px] text-zinc-500" title={changes.dir}>{changes.dir}</span>
        <span className="ml-auto flex gap-1.5">
          {pending.length > 0 && (
            <button type="button" className={btn.small} disabled={busy} onClick={() => act('accept')}>
              <Check className="h-3.5 w-3.5 text-emerald-300" /> Kabul et
            </button>
          )}
          {undoable.length > 0 && (
            <button type="button" className={btn.small} disabled={busy} onClick={() => act('revert')}>
              <RotateCcw className="h-3.5 w-3.5 text-amber-300" /> Hepsini geri al
            </button>
          )}
          {undoable.length === 0 && reverted.length > 0 && (
            <button type="button" className={btn.small} disabled={busy} onClick={() => act('reapply')}>
              <RotateCw className="h-3.5 w-3.5 text-sky-300" /> Yeniden uygula
            </button>
          )}
        </span>
      </div>

      {changes.files.map((f) => {
        const [label, tone] = STATUS[f.status];
        return (
          <div key={f.path} className="border-b border-white/[0.05] last:border-0">
            <div className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
              <button type="button" onClick={() => toggle(f.path)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                {open === f.path ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />}
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${tone}`}>{label}</span>
                <span className={`truncate font-mono ${f.state === 'reverted' ? 'text-zinc-500 line-through' : 'text-zinc-200'}`} title={f.path}>{f.path}</span>
              </button>
              {!f.binary && (
                <span className="shrink-0 font-mono text-[11px]">
                  <span className="text-emerald-300">+{f.added}</span> <span className="text-rose-300">−{f.removed}</span>
                </span>
              )}
              {f.state === 'accepted' && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-label="Kabul edildi" />}
              {/\.html?$/i.test(f.path) && f.status !== 'deleted' && f.state !== 'reverted' && (
                <button
                  type="button"
                  className={btn.small}
                  onClick={() =>
                    previewFileApi(changes.dir, f.path).then(
                      ({ url }) => preview.open({ key: `${changes.dir}/${f.path}`, title: f.path, url }),
                      (err) => setError(err.message)
                    )
                  }
                >
                  <Eye className="h-3 w-3" /> Önizle
                </button>
              )}
              {f.undoable && (
                <button type="button" className={btn.small} disabled={busy} onClick={() => act(f.state === 'reverted' ? 'reapply' : 'revert', [f.path])}>
                  {f.state === 'reverted' ? 'Yeniden uygula' : 'Geri al'}
                </button>
              )}
            </div>
            {open === f.path && diffs[f.path] && <DiffView diff={diffs[f.path]} />}
          </div>
        );
      })}

      {conflicts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-200">
          <span className="min-w-0 flex-1">
            Şu dosyalar sonradan değişmiş, dokunmadım: <span className="font-mono">{conflicts.join(', ')}</span>. Geri alırsan sonraki değişiklikler de kaybolur.
          </span>
          <button type="button" className={btn.small} onClick={() => act('revert', conflicts, true)}>Yine de geri al</button>
        </div>
      )}
      {changes.truncated && <div className="px-3 py-2 text-[11.5px] text-zinc-500">Klasör çok büyük olduğu için dosyaların yalnızca bir kısmı izlendi.</div>}
      {error && <div className="px-3 py-2 text-[12px] text-rose-300">{error}</div>}
    </div>
  );
}
