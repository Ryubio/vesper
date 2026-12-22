import React, { useEffect, useState } from 'react';
import {
  Brain,
  Database,
  Plus,
  Trash2,
  FolderPlus,
  RefreshCw,
  Search,
  CheckCircle2,
  Circle,
  FileText,
  Loader2
} from 'lucide-react';
import {
  addMemoryApi,
  deleteKnowledgeApi,
  deleteMemoryApi,
  fetchKnowledgeApi,
  fetchMemoriesApi,
  indexKnowledgeApi,
  searchKnowledgeApi,
  toggleKnowledgeApi,
  updateMemoryApi
} from '../api';
import type { KnowledgeHit, KnowledgeSource, MemoryItem } from '../types';
import { FolderPickerModal } from './FolderPickerModal';

interface MemoryKnowledgeViewProps {
  defaultWorkDir: string;
  onCountsChanged: () => void;
}

export function MemoryKnowledgeView({ defaultWorkDir, onCountsChanged }: MemoryKnowledgeViewProps) {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memInput, setMemInput] = useState('');
  const [memCat, setMemCat] = useState('Tercih');

  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [indexing, setIndexing] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [customPath, setCustomPath] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<KnowledgeHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState('');

  const loadAll = async () => {
    const [mems, kb] = await Promise.all([fetchMemoriesApi(), fetchKnowledgeApi()]);
    setMemories(mems);
    setSources(kb.sources || []);
    setTotalChunks(kb.totalChunks || 0);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  const handleAddMemory = async () => {
    if (!memInput.trim()) return;
    const item = await addMemoryApi(memInput.trim(), memCat);
    setMemories((prev) => [item, ...prev]);
    setMemInput('');
    onCountsChanged();
    flash('Kalıcı hafızaya eklendi — artık tüm AI’lar bunu bilecek.');
  };

  const handleToggleMemory = async (m: MemoryItem) => {
    await updateMemoryApi(m.id, { enabled: !m.enabled });
    setMemories((prev) => prev.map((x) => (x.id === m.id ? { ...x, enabled: !x.enabled } : x)));
    onCountsChanged();
  };

  const handleDeleteMemory = async (id: string) => {
    await deleteMemoryApi(id);
    setMemories((prev) => prev.filter((x) => x.id !== id));
    onCountsChanged();
  };

  const handleIndexPath = async (targetPath: string, label?: string) => {
    if (!targetPath.trim()) return;
    setIndexing(true);
    try {
      const res = await indexKnowledgeApi(targetPath.trim(), label);
      setSources(res.summary.sources);
      setTotalChunks(res.summary.totalChunks);
      setCustomPath('');
      onCountsChanged();
      flash(`"${res.source.label}" indekslendi (${res.source.filesCount} dosya, ${res.source.chunksCount} parça).`);
    } catch (err: unknown) {
      flash(err instanceof Error ? err.message : 'İndeksleme hatası');
    } finally {
      setIndexing(false);
    }
  };

  const handleToggleSource = async (s: KnowledgeSource) => {
    await toggleKnowledgeApi(s.id, !s.enabled);
    setSources((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)));
    onCountsChanged();
  };

  const handleDeleteSource = async (id: string) => {
    await deleteKnowledgeApi(id);
    await loadAll();
    onCountsChanged();
  };

  const handleTestSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      setSearchHits(await searchKnowledgeApi(searchQuery));
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white">
            <Brain className="h-5 w-5 text-violet-400" />
            Ortak Hafıza & Yerel Bilgi Bankası (RAG)
          </h1>
          <p className="text-[12.5px] text-zinc-400">
            Buraya eklediğin hafızalar ve indekslediğin klasörler (Obsidian kasası, proje notları, kodlar) Antigravity, Claude, Ollama ve LM Studio’nun tamamıyla paylaşılır.
          </p>
        </div>
        {notice && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-[12px] text-emerald-200">
            {notice}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* LEFT: Shared Persistent Memory */}
        <section className="flex flex-col rounded-2xl border border-white/[0.08] bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Brain className="h-4 w-4 text-violet-400" />
              <h2 className="text-[15px] font-semibold text-white">Ortak Kişisel & Proje Hafızası</h2>
            </div>
            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300">
              {memories.filter((m) => m.enabled).length} Aktif
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex gap-2">
              <select
                value={memCat}
                onChange={(e) => setMemCat(e.target.value)}
                className="rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 text-[12px] text-white outline-none"
              >
                <option value="Tercih">Tercih</option>
                <option value="Proje">Proje</option>
                <option value="Sistem">Sistem</option>
                <option value="Kural">Kural</option>
              </select>
              <input
                value={memInput}
                onChange={(e) => setMemInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddMemory()}
                placeholder="Örn: Godot 4.3 + GDScript kullanıyorum, hep Türkçe kısa yanıt ver..."
                className="flex-1 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-[12.5px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/60"
              />
              <button
                type="button"
                onClick={handleAddMemory}
                className="flex items-center gap-1 rounded-xl bg-violet-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-violet-500"
              >
                <Plus className="h-4 w-4" /> Ekle
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {memories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-10 text-center text-[12px] text-zinc-500">
                Henüz hafıza eklenmedi. Eklediğin her kural tüm AI’lara ortak bağlam olarak aktarılır.
              </div>
            ) : (
              memories.map((m) => (
                <div
                  key={m.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 transition ${
                    m.enabled
                      ? 'border-violet-500/25 bg-violet-500/[0.05]'
                      : 'border-white/[0.05] bg-black/25 opacity-55'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleMemory(m)}
                    className="mt-0.5 shrink-0 text-violet-400 hover:text-violet-300"
                  >
                    {m.enabled ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4 text-zinc-600" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <span className="mr-2 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                      {m.category}
                    </span>
                    <span className="text-[12.5px] text-zinc-200">{m.content}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteMemory(m.id)}
                    className="rounded p-1 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* RIGHT: Local Knowledge Base (RAG — Obsidian, Docs, Codebases) */}
        <section className="flex flex-col rounded-2xl border border-white/[0.08] bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-emerald-400" />
              <h2 className="text-[15px] font-semibold text-white">Yerel Bilgi Bankası (Obsidian / Klasör RAG)</h2>
            </div>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
              {totalChunks} Parça
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={indexing}
              onClick={() => setFolderOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-[12.5px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {indexing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderPlus className="h-4 w-4" />}
              Klasör / Obsidian Ekle
            </button>
            <input
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleIndexPath(customPath)}
              placeholder="veya doğrudan dosya/klasör yolu yapıştırıp Enter..."
              className="flex-1 min-w-[180px] rounded-xl border border-white/10 bg-black/40 px-3 py-2 font-mono text-[11.5px] text-white placeholder-zinc-500 outline-none focus:border-emerald-400/60"
            />
          </div>

          <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
            {sources.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-[12px] text-zinc-500">
                Henüz indekslenmiş klasör yok. Bir Obsidian kasası veya proje klasörü eklediğinde tüm `.md`, `.txt`, kod ve not dosyaları anında aranabilir olur.
              </div>
            ) : (
              sources.map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                    s.enabled ? 'border-emerald-500/25 bg-emerald-500/[0.05]' : 'border-white/[0.05] bg-black/25 opacity-55'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSource(s)}
                    className="shrink-0 text-emerald-400"
                  >
                    {s.enabled ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4 text-zinc-600" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-white">{s.label}</div>
                    <div className="truncate font-mono text-[10.5px] text-zinc-500">{s.path}</div>
                    <div className="mt-0.5 text-[10.5px] text-emerald-300/80">
                      {s.filesCount} dosya · {s.chunksCount} parça
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleIndexPath(s.path, s.label)}
                    title="Yeniden indeksle"
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSource(s.id)}
                    title="Kaldır"
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Live RAG Search Tester */}
          <div className="border-t border-white/[0.07] pt-3 space-y-2">
            <div className="text-[11.5px] font-semibold text-zinc-400">Bilgi Bankası Canlı Arama Testi</div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTestSearch()}
                  placeholder="İndekslenen dosyalarda test araması yap..."
                  className="w-full rounded-xl border border-white/10 bg-black/40 py-2 pl-8 pr-3 text-[12px] text-white outline-none focus:border-emerald-400/50"
                />
              </div>
              <button
                type="button"
                disabled={searching}
                onClick={handleTestSearch}
                className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2 text-[12px] font-medium text-emerald-200 hover:bg-emerald-500/25"
              >
                Ara
              </button>
            </div>
            {searchHits.length > 0 && (
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {searchHits.map((h, i) => (
                  <div key={i} className="rounded-xl border border-white/[0.07] bg-black/40 p-2.5 text-[11.5px]">
                    <div className="flex items-center justify-between text-emerald-300 font-mono">
                      <span className="flex items-center gap-1 truncate">
                        <FileText className="h-3 w-3 shrink-0" /> {h.file}
                      </span>
                      <span className="text-[10px] text-zinc-500">skor {h.score}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-zinc-400">{h.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <FolderPickerModal
        open={folderOpen}
        initialPath={defaultWorkDir}
        onClose={() => setFolderOpen(false)}
        onSelect={(p) => handleIndexPath(p)}
      />
    </div>
  );
}
