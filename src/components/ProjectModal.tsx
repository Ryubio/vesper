import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Eye, FilePlus2, FolderClock, FolderOpen, Pencil, Search, Unlock } from 'lucide-react';
import { createProjectApi, fetchProjectInfo, fetchProjects, type ProjectInfo } from '../api';
import type { PermissionMode, ProjectChoice } from '../types';
import { tr } from '../utils/i18n';
import { FolderPickerModal } from './FolderPickerModal';
import { Modal, btn, field } from './ui';

const PERMISSIONS: { id: PermissionMode; title: string; note: string; icon: React.ReactNode }[] = [
  { id: 'plan', title: 'Yalnızca incele', note: 'Dosyaları okur, hiçbir şeyi değiştirmez.', icon: <Eye className="h-4 w-4 text-sky-300" /> },
  { id: 'acceptEdits', title: 'Dosyaları düzenlesin', note: 'Ne değiştiğini görürsün, tek tuşla geri alırsın.', icon: <Pencil className="h-4 w-4 text-emerald-300" /> },
  { id: 'bypassPermissions', title: 'Tam yetki', note: 'Sormadan komut da çalıştırır. Komutların etkisi geri alınamaz.', icon: <Unlock className="h-4 w-4 text-rose-300" /> }
];

export const permissionTitle = (p: PermissionMode) => PERMISSIONS.find((x) => x.id === p)!.title;

interface ProjectModalProps {
  initial: ProjectChoice;
  aiName: string;
  /** Gönder'e basıldığı için açıldıysa onaydan sonra iş hemen başlar */
  willRun: boolean;
  allowFull: boolean;
  onClose: () => void;
  onConfirm: (project: ProjectChoice) => void;
}

/** Ajan işe başlamadan: nerede, sıfırdan mı, hangi dosyalarda, hangi yetkiyle? */
export function ProjectModal({ initial, aiName, willRun, allowFull, onClose, onConfirm }: ProjectModalProps) {
  const [start, setStart] = useState<ProjectChoice['start']>(initial.start);
  const [dir, setDir] = useState('');
  const [info, setInfo] = useState<ProjectInfo | null>(null);
  const [recent, setRecent] = useState<{ path: string; name: string }[]>([]);
  const [parent, setParent] = useState('');
  const [name, setName] = useState('');
  const [onlySome, setOnlySome] = useState(initial.files.length > 0);
  const [files, setFiles] = useState<string[]>(initial.files);
  const [filter, setFilter] = useState('');
  const [permission, setPermission] = useState<PermissionMode>(initial.permission);
  const [picking, setPicking] = useState<'dir' | 'parent' | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const openDir = async (path: string, keepFiles = false) => {
    setDir(path);
    setInfo(null);
    setError('');
    if (!keepFiles) {
      setFiles([]);
      setOnlySome(false);
    }
    try {
      setInfo(await fetchProjectInfo(path));
    } catch (err) {
      setDir('');
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    fetchProjects()
      .then((p) => {
        setRecent(p.recent);
        setParent(p.newProjectsDir);
        // Ev klasörü gibi geniş bir varsayılan yerine son projeyi öner
        const usable = initial.workDir && initial.workDir !== p.home ? initial.workDir : p.recent[0]?.path || '';
        if (usable) openDir(usable, usable === initial.workDir);
        else setStart('new');
      })
      .catch((err) => setError(err.message));
  }, []);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = info?.files || [];
    return (q ? list.filter((f) => f.path.toLowerCase().includes(q)) : list).slice(0, 200);
  }, [info, filter]);

  const ready = start === 'new' ? Boolean(name.trim()) : Boolean(info && info.writable !== false && (!onlySome || files.length > 0));

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      const safePermission = start === 'new' && permission === 'plan' ? 'acceptEdits' : permission;
      const workDir = start === 'new' ? (await createProjectApi(name.trim(), parent)).path : dir;
      onConfirm({ workDir, start, files: start === 'continue' && onlySome ? files : [], permission: safePermission });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const card = (active: boolean) =>
    `flex items-start gap-3 rounded-xl border p-3 text-left transition ${
      active ? 'border-violet-400/60 bg-violet-500/15' : 'border-white/10 bg-white/[0.02] hover:border-white/25'
    }`;
  const heading = 'text-[12px] font-semibold text-zinc-300';

  return (
    <>
      <Modal
        title="Nerede çalışsın?"
        subtitle={<>{aiName} seçtiğin klasörün içinde çalışacak.</>}
        onClose={onClose}
        footer={
          <>
            {error && <span className="mr-auto text-[12px] text-rose-300">{error}</span>}
            <button type="button" className={btn.ghost} onClick={onClose}>Vazgeç</button>
            <button type="button" className={btn.primary} disabled={!ready || busy} onClick={confirm}>
              <Check className="h-3.5 w-3.5" /> {willRun ? 'Tamam, başla' : 'Kaydet'}
            </button>
          </>
        }
      >
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className={card(start === 'continue')} onClick={() => setStart('continue')}>
            <FolderClock className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <span>
              <span className="block text-[13.5px] font-semibold text-white">Var olana devam et</span>
              <span className="text-[11.5px] text-zinc-400">Önce dosyaları okur, yapıyı bozmadan ilerler.</span>
            </span>
          </button>
          <button type="button" className={card(start === 'new')} onClick={() => setStart('new')}>
            <FilePlus2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
            <span>
              <span className="block text-[13.5px] font-semibold text-white">Sıfırdan başla</span>
              <span className="text-[11.5px] text-zinc-400">Boş bir klasör açar, her şeyi baştan kurar.</span>
            </span>
          </button>
        </div>

        {start === 'new' ? (
          <div className="space-y-2">
            <label className={heading} htmlFor="project-name">Projenin adı</label>
            <input id="project-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn: tarif-sitesi" className={field} />
            <div className="flex items-center gap-2 text-[11.5px] text-zinc-400">
              <span className="min-w-0 flex-1 truncate font-mono" title={parent}>{parent}/{name.trim() || '…'}</span>
              <button type="button" className={btn.small} onClick={() => setPicking('parent')}>Yeri değiştir</button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2">
              <div className={heading}>Klasör</div>
              <div className="flex flex-wrap gap-1.5">
                {recent.slice(0, 6).map((p) => (
                  <button
                    key={p.path}
                    type="button"
                    title={p.path}
                    onClick={() => openDir(p.path)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[12px] ${dir === p.path ? 'border-violet-400/60 bg-violet-500/20 text-white' : 'border-white/10 text-zinc-300 hover:border-white/25'}`}
                  >
                    {p.name}
                  </button>
                ))}
                <button type="button" className={`${btn.small} px-2.5 py-1.5`} onClick={() => setPicking('dir')}>
                  <FolderOpen className="h-3.5 w-3.5 text-amber-300" /> Başka klasör
                </button>
              </div>
              {dir && (
                <div className="rounded-lg border border-white/[0.07] bg-black/30 px-3 py-2 text-[11.5px] text-zinc-400">
                  <div className="truncate font-mono text-zinc-200" title={dir}>{dir}</div>
                  {info ? (
                    <div>{[tr(info.kind), info.empty ? 'boş klasör' : `${info.filesCount}${info.truncated ? '+' : ''} dosya`].filter(Boolean).join(' · ')}</div>
                  ) : (
                    <div>Bakılıyor...</div>
                  )}
                </div>
              )}
              {info?.tooBroad && (
                <div className="flex gap-2 text-[12px] text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Bu klasör çok geniş; AI bütün dosyalarını görür ve geri alma eksik kalabilir. Projenin kendi klasörünü seçmen daha iyi.
                </div>
              )}
              {info && !info.writable && <div className="text-[12px] text-rose-300">Bu klasöre yazma izni yok.</div>}
            </div>

            {info && !info.empty && (
              <div className="space-y-2">
                <div className={heading}>Hangi dosyalarda çalışsın?</div>
                <div className="flex flex-wrap gap-4 text-[12.5px] text-zinc-200">
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="radio" className="accent-violet-500" checked={!onlySome} onChange={() => setOnlySome(false)} /> Bütün proje, AI karar versin
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input type="radio" className="accent-violet-500" checked={onlySome} onChange={() => setOnlySome(true)} /> Yalnızca seçtiklerim
                    {files.length > 0 && onlySome ? ` (${files.length})` : ''}
                  </label>
                </div>
                {onlySome && (
                  <div className="rounded-lg border border-white/[0.08] bg-black/25">
                    <div className="relative border-b border-white/[0.07]">
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Dosya ara..." className="w-full bg-transparent py-2 pl-8 pr-3 text-[12px] text-white outline-none" />
                    </div>
                    <div className="max-h-44 overflow-y-auto p-1.5">
                      {shown.map((f) => (
                        <label key={f.path} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 font-mono text-[11.5px] text-zinc-300 hover:bg-white/[0.05]">
                          <input
                            type="checkbox"
                            className="accent-violet-500"
                            checked={files.includes(f.path)}
                            onChange={(e) => setFiles((prev) => (e.target.checked ? [...prev, f.path] : prev.filter((x) => x !== f.path)))}
                          />
                          <span className="truncate">{f.path}</span>
                        </label>
                      ))}
                      {shown.length === 0 && <div className="p-3 text-center text-[12px] text-zinc-500">Eşleşen dosya yok</div>}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div className={heading}>Ne yapabilsin?</div>
          <div className="grid gap-2">
            {PERMISSIONS.filter((p) => (start === 'continue' || p.id !== 'plan') && (allowFull || p.id !== 'bypassPermissions')).map((p) => (
              <button
                key={p.id}
                type="button"
                className={card(p.id === (start === 'new' && permission === 'plan' ? 'acceptEdits' : permission))}
                onClick={() => setPermission(p.id)}
              >
                <span className="mt-0.5">{p.icon}</span>
                <span>
                  <span className="block text-[12.5px] font-semibold text-white">{p.title}</span>
                  <span className="text-[11.5px] text-zinc-400">{p.note}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </Modal>

      <FolderPickerModal
        open={picking !== null}
        initialPath={(picking === 'dir' && dir) || ''}
        onClose={() => setPicking(null)}
        onSelect={(p) => (picking === 'parent' ? setParent(p) : openDir(p))}
      />
    </>
  );
}
