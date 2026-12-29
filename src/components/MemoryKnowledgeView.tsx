import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Brain, FileText, Folder, FolderPlus, Loader2, MessageSquare, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { addMemoryApi, deleteKnowledgeApi, deleteMemoryApi, fetchKnowledgeApi, fetchMemoriesApi, indexKnowledgeApi, shelveFileApi, toggleKnowledgeApi, updateMemoryApi } from '../api';
import type { KnowledgeSource, MemoryItem } from '../types';
import { FolderPickerModal } from './FolderPickerModal';
import { btn, field } from './ui';

interface MemoryKnowledgeViewProps {
  defaultWorkDir: string;
  /** Telefonda belge eklenmez, yalnızca bakılır */
  remote: boolean;
  onCountsChanged: () => void;
  /** Belgeler açık halde yeni sohbet başlatır */
  onAsk: () => void;
}

export function MemoryKnowledgeView({ defaultWorkDir, remote, onCountsChanged, onAsk }: MemoryKnowledgeViewProps) {
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [folderOpen, setFolderOpen] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const load = () =>
    Promise.all([fetchKnowledgeApi(), fetchMemoriesApi()]).then(([k, m]) => {
      setSources(k.sources || []);
      setMemories(m);
    }, (err) => setProblems([err.message]));
  useEffect(() => void load(), []);

  const work = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await fn();
    } catch (err) {
      setProblems((p) => [...p, name ? `${name}: ${(err as Error).message}` : (err as Error).message]);
    }
    setBusy('');
  };
  const addFiles = async (files: File[]) => {
    setProblems([]);
    for (const f of files) await work(f.name, () => shelveFileApi(f));
    await load();
    onCountsChanged();
  };
  const addFolder = async (path: string, label?: string) => {
    setProblems([]);
    await work(label || path.split(/[\\/]/).filter(Boolean).pop() || path, () => indexKnowledgeApi(path, label));
    await load();
    onCountsChanged();
  };
  const change = async (fn: () => Promise<unknown>) => {
    await work('', fn);
    await load();
    onCountsChanged();
  };
  const addNote = () => note.trim() && change(() => addMemoryApi(note.trim(), 'Tercih').then(() => setNote('')));

  const icon = 'rounded-lg p-1.5 text-zinc-500 transition hover:bg-white/10 hover:text-white disabled:opacity-40';
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-white"><BookOpen className="h-5 w-5 text-emerald-400" /> Belgelerim</h1>
            <p className="text-[12.5px] text-zinc-400">Eklediğin belgeler bu bilgisayarda kalır. Soru sorduğunda ilgili yerler bulunup seçtiğin AI’a verilir.</p>
          </div>
          <button type="button" className={btn.primary} disabled={!sources.some((s) => s.enabled)} onClick={onAsk}><MessageSquare className="h-4 w-4" /> Belgelerime sor</button>
        </div>

        {!remote && (
          <div
            onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOver(false);
              addFiles(Array.from(e.dataTransfer.files));
            }}
            className={`flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-dashed p-6 text-[13px] ${over ? 'border-emerald-400/70 bg-emerald-500/10' : 'border-white/15 bg-white/[0.02]'}`}
          >
            {busy ? (
              <span role="status" className="flex items-center gap-2 text-zinc-300"><Loader2 className="h-4 w-4 animate-spin text-emerald-400" /> {`${busy} okunuyor…`}</span>
            ) : (
              <>
                <span className="text-zinc-400">PDF, Word, Excel, sunum ya da not bırak</span>
                <button type="button" className={btn.ghost} onClick={() => picker.current?.click()}><Upload className="h-3.5 w-3.5" /> Dosya seç</button>
                <button type="button" className={btn.ghost} onClick={() => setFolderOpen(true)}><FolderPlus className="h-3.5 w-3.5" /> Klasör ekle</button>
              </>
            )}
            <input ref={picker} type="file" multiple className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) addFiles(files); }} />
          </div>
        )}
        {problems.map((p, i) => <div key={i} role="alert" className="text-[12.5px] text-rose-300">{p}</div>)}

        <div className="space-y-2">
          {sources.map((s) => (
            <div key={s.id} className={`flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-card p-3 ${s.enabled ? '' : 'opacity-60'}`}>
              <input type="checkbox" className="h-4 w-4 accent-emerald-500" checked={s.enabled} title="Sorularda kullanılsın" aria-label={`${s.label}: sorularda kullanılsın`} onChange={() => change(() => toggleKnowledgeApi(s.id, !s.enabled))} />
              {s.uploaded ? <FileText className="h-4 w-4 shrink-0 text-emerald-400" /> : <Folder className="h-4 w-4 shrink-0 text-emerald-400" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold text-white">{s.label}</div>
                <div className="truncate text-[12px] text-zinc-400" title={s.path}>{s.uploaded ? 'Vesper’daki kopyası' : `${s.filesCount} dosya · ${s.path}`}</div>
              </div>
              {!remote && !s.uploaded && <button type="button" className={icon} disabled={Boolean(busy)} title="Değişen dosyaları yeniden oku" onClick={() => addFolder(s.path, s.label)}><RefreshCw className="h-3.5 w-3.5" /></button>}
              {!remote && <button type="button" className={icon} title={s.uploaded ? 'Kaldır' : 'Listeden kaldır; klasöründeki dosyalar silinmez'} onClick={() => change(() => deleteKnowledgeApi(s.id))}><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="flex items-center gap-2 text-[16px] font-bold text-white"><Brain className="h-4 w-4 text-violet-400" /> Hafıza</h2>
          <p className="text-[12.5px] text-zinc-400">Buraya yazdıklarını bütün AI’lar her sohbette bilir.</p>
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addNote(); }}>
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Örn. Hep kısa ve Türkçe yanıt ver" />
          <button type="submit" className={btn.primary} disabled={!note.trim()}><Plus className="h-4 w-4" /> Ekle</button>
        </form>
        <div className="space-y-2">
          {memories.map((m) => (
            <div key={m.id} className={`flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-card p-3 ${m.enabled ? '' : 'opacity-60'}`}>
              <input type="checkbox" className="h-4 w-4 accent-violet-500" checked={m.enabled} title="AI’lar bilsin" aria-label={`${m.content}: AI’lar bilsin`} onChange={() => change(() => updateMemoryApi(m.id, { enabled: !m.enabled }))} />
              <div className="min-w-0 flex-1 break-words text-[13px] text-zinc-200">{m.content}</div>
              <button type="button" className={icon} title="Sil" onClick={() => change(() => deleteMemoryApi(m.id))}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      </section>

      <FolderPickerModal open={folderOpen} initialPath={defaultWorkDir} onClose={() => setFolderOpen(false)} onSelect={(p) => addFolder(p)} />
    </div>
  );
}
