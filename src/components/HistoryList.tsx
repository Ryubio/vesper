import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Columns2, FolderOpen, Folder, FolderX, GitBranch, Loader2, MessageSquare, MoreHorizontal, Pencil, Search, Split } from 'lucide-react';
import type { Session } from '../types';
import { ChatMenu } from './ChatMenu';

interface HistoryListProps {
  sessions: Session[];
  activeId: string;
  runningIds: string[];
  onSelect: (s: Session) => void;
  onDelete: (id: string) => void;
  onPatch: (id: string, patch: { title?: string; pinned?: boolean; folder?: string }) => void;
}

const fold = (s: string) => s.toLocaleLowerCase('tr-TR');

/** Aranan söz başlıkta yoksa sohbetin içinde geçtiği yerden kısa bir parça döner. */
function match(s: Session, q: string): string | null {
  if (fold(s.title).includes(q)) return '';
  for (const t of s.turns) {
    for (const text of [t.prompt, ...t.responses.map((r) => r.content)]) {
      const at = fold(text || '').indexOf(q);
      if (at >= 0) return `…${text.slice(Math.max(0, at - 24), at + q.length + 40).replace(/\s+/g, ' ')}…`;
    }
  }
  return null;
}

const FOLDER = '\u0000'; // klasör adı tarih başlıklarıyla karışmasın
const CLOSED = 'vesper-folders-closed';
/** Sıra: sabitlenenler, klasörler (ada göre), sonra tarihler */
const rank = (s: Session) => (s.pinned ? 0 : s.folder ? 1 : 2);

function groupOf(s: Session): string {
  if (s.pinned) return 'Sabitlenenler';
  if (s.folder) return FOLDER + s.folder;
  const day = new Date(s.updatedAt);
  day.setHours(0, 0, 0, 0);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - day.getTime()) / 86_400_000);
  return days <= 0 ? 'Bugün' : days === 1 ? 'Dün' : days < 7 ? 'Son 7 gün' : 'Daha eski';
}

export function HistoryList({ sessions, activeId, runningIds, onSelect, onDelete, onPatch }: HistoryListProps) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState('');
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState<{ s: Session; at: { x: number; y: number } } | null>(null);
  const [closed, setClosed] = useState<string[]>(() => JSON.parse(localStorage.getItem(CLOSED) || '[]'));
  const [editingFolder, setEditingFolder] = useState('');
  const folders = useMemo(() => [...new Set(sessions.map((s) => s.folder || '').filter(Boolean))].sort((a, b) => a.localeCompare(b)), [sessions]);

  const toggle = (folder: string) => {
    const next = closed.includes(folder) ? closed.filter((f) => f !== folder) : [...closed, folder];
    setClosed(next);
    localStorage.setItem(CLOSED, JSON.stringify(next));
  };
  /** Klasör ayrı bir kayıt değil, sohbetlerdeki addır; '' klasörü kaldırır, sohbetler kalır. */
  const renameFolder = (from: string, to: string) => {
    if (to.trim() !== from) for (const s of sessions) if (s.folder === from) onPatch(s.id, { folder: to.trim() });
    setEditingFolder('');
  };

  const groups = useMemo(() => {
    const q = fold(query.trim());
    const out = new Map<string, { s: Session; hit: string }[]>();
    const sorted = [...sessions].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? a.folder!.localeCompare(b.folder!) : 0) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    for (const s of sorted) {
      const hit = q ? match(s, q) : '';
      if (hit === null) continue;
      const g = groupOf(s);
      out.set(g, [...(out.get(g) || []), { s, hit }]);
    }
    return [...out];
  }, [sessions, query]);

  const save = (s: Session) => {
    if (draft.trim() && draft.trim() !== s.title) onPatch(s.id, { title: draft.trim() });
    setEditing('');
  };

  const icon = 'rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-white';
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Sohbetlerde ara..."
          className="w-full rounded-lg border border-white/[0.08] bg-black/35 py-1.5 pl-8 pr-2.5 text-[12px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/50"
        />
      </div>
      {groups.length === 0 && (
        <div className="p-4 text-center text-[12px] text-zinc-500">{query ? 'Eşleşen sohbet yok.' : 'Henüz sohbet yok. İlk mesajını yazınca burada saklanır.'}</div>
      )}
      {groups.map(([name, list]) => {
        const folder = name.startsWith(FOLDER) ? name.slice(1) : '';
        const hidden = Boolean(folder) && !query && closed.includes(folder);
        return (
        <div key={name} className="space-y-1">
          {!folder ? (
            <div className="px-1 text-[11px] font-semibold text-zinc-500">{name}</div>
          ) : editingFolder === folder ? (
            <input
              autoFocus
              defaultValue={folder}
              maxLength={40}
              aria-label="Klasörün adı"
              onBlur={(e) => renameFolder(folder, e.target.value.trim() || folder)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') setEditingFolder('');
              }}
              className="w-full rounded-md border border-violet-400/50 bg-black/40 px-2 py-1 text-[12px] text-white outline-none"
            />
          ) : (
            <div className="group flex items-center">
              <button type="button" aria-expanded={!hidden} onClick={() => toggle(folder)} className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-0.5 text-left text-[11.5px] font-semibold text-zinc-300 hover:text-white">
                {hidden ? <ChevronRight className="h-3 w-3 shrink-0" /> : <ChevronDown className="h-3 w-3 shrink-0" />}
                <Folder className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                <span className="truncate">{folder}</span>
                <span className="font-normal text-zinc-500">{list.length}</span>
              </button>
              <span className="vesper-row-tools flex shrink-0 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
                <button type="button" className={icon} title="Klasörü yeniden adlandır" onClick={() => setEditingFolder(folder)}><Pencil className="h-3 w-3" /></button>
                <button type="button" className={icon} title="Klasörü kaldır (sohbetler silinmez)" onClick={() => renameFolder(folder, '')}><FolderX className="h-3 w-3" /></button>
              </span>
            </div>
          )}
          {!hidden && list.map(({ s, hit }) => (
            <div
              key={s.id}
              className={`group flex items-center gap-1 rounded-xl border px-2.5 py-2 transition ${
                s.id === activeId ? 'border-violet-500/40 bg-violet-500/15 text-white' : 'border-transparent text-zinc-300 hover:border-white/10 hover:bg-white/[0.05]'
              }`}
            >
              {editing === s.id ? (
                <input
                  autoFocus
                  value={draft}
                  aria-label="Sohbetin adı"
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => save(s)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') save(s);
                    if (e.key === 'Escape') setEditing('');
                  }}
                  className="w-full rounded-md border border-violet-400/50 bg-black/40 px-2 py-1 text-[12.5px] text-white outline-none"
                />
              ) : (
                <>
                  <button type="button" onClick={() => onSelect(s)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                    {runningIds.includes(s.id) ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" aria-label="Sürüyor" />
                    ) : s.branchOf ? (
                      <Split className="h-3.5 w-3.5 shrink-0 text-violet-300" aria-label="Dal" />
                    ) : s.project ? (
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                    ) : s.mode === 'compare' ? (
                      <Columns2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    ) : s.mode === 'pipeline' ? (
                      <GitBranch className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                    ) : (
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium">{s.title}</span>
                      {hit && <span className="block truncate text-[10.5px] text-zinc-500">{hit}</span>}
                    </span>
                  </button>
                  <span className="vesper-row-tools flex shrink-0 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
                    <button
                      type="button"
                      className={icon}
                      title="Sohbet seçenekleri"
                      aria-haspopup="menu"
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu({ s, at: { x: r.left, y: r.bottom + 4 } });
                      }}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
        );
      })}
      {menu && (
        <ChatMenu
          session={menu.s}
          folders={folders}
          at={menu.at}
          onClose={() => setMenu(null)}
          onRename={() => { setDraft(menu.s.title); setEditing(menu.s.id); }}
          onDelete={() => onDelete(menu.s.id)}
          onPatch={(patch) => onPatch(menu.s.id, patch)}
        />
      )}
    </div>
  );
}
