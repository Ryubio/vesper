import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, FileCode2, FileText, Folder, FolderPlus, FolderX, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import type { Session } from '../types';
import { exportHtml, exportMarkdown } from '../utils/exportChat';

interface ChatMenuProps {
  session: Session;
  folders: string[];
  at: { x: number; y: number };
  onClose: () => void;
  onRename: () => void;
  onDelete: () => void;
  onPatch: (patch: { pinned?: boolean; folder?: string }) => void;
}

/** Sohbet satırındaki ⋯ menüsü. Kaydırılan listenin içinde kesilmesin diye sayfanın üstünde durur. */
export function ChatMenu({ session, folders, at, onClose, onRename, onDelete, onPatch }: ChatMenuProps) {
  const [step, setStep] = useState<'main' | 'folder'>('main');
  const [name, setName] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(at.y);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    const h = box.current?.offsetHeight || 0;
    setTop(Math.max(8, Math.min(at.y, window.innerHeight - h - 8)));
    box.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [step, at.y]);

  const run = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const item = 'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-zinc-200 transition hover:bg-white/10';
  const line = <div className="my-1 border-t border-white/[0.07]" />;
  const icon = 'h-3.5 w-3.5 shrink-0 text-zinc-400';

  return createPortal(
    <div className="fixed inset-0 z-50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="menu" style={{ top, left: Math.min(at.x, window.innerWidth - 236) }} className="absolute max-h-[80vh] w-56 overflow-y-auto rounded-xl border border-white/10 bg-panel p-1.5 shadow-2xl">
        {step === 'main' ? (
          <>
            <button type="button" role="menuitem" className={item} onClick={run(() => onPatch({ pinned: !session.pinned }))}>
              {session.pinned ? <PinOff className={icon} /> : <Pin className={icon} />} {session.pinned ? 'Sabitlemeyi kaldır' : 'Üste sabitle'}
            </button>
            <button type="button" role="menuitem" className={item} onClick={() => setStep('folder')}>
              <Folder className={icon} /> Klasöre taşı
            </button>
            <button type="button" role="menuitem" className={item} onClick={run(onRename)}>
              <Pencil className={icon} /> Yeniden adlandır
            </button>
            {line}
            <button type="button" role="menuitem" className={item} title="Görseller içinde; tarayıcıdan PDF olarak yazdırılabilir" onClick={run(() => exportHtml(session))}>
              <FileCode2 className={icon} /> Sayfa olarak kaydet
            </button>
            <button type="button" role="menuitem" className={item} onClick={run(() => exportMarkdown(session))}>
              <FileText className={icon} /> Metin olarak kaydet (.md)
            </button>
            {line}
            <button type="button" role="menuitem" className={`${item} hover:text-rose-300`} onClick={run(onDelete)}>
              <Trash2 className={icon} /> Sil
            </button>
          </>
        ) : (
          <>
            <form
              className="flex items-center gap-1 px-1 pb-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) run(() => onPatch({ folder: name.trim() }))();
              }}
            >
              <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Yeni klasör adı" aria-label="Yeni klasör adı" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[12px] text-white outline-none focus:border-violet-400/50" />
              <button type="submit" disabled={!name.trim()} title="Klasörü oluştur" className="rounded-lg p-1.5 text-violet-300 hover:bg-white/10 disabled:opacity-40"><FolderPlus className="h-4 w-4" /></button>
            </form>
            {folders.map((f) => (
              <button key={f} type="button" role="menuitem" className={item} onClick={run(() => onPatch({ folder: f }))}>
                <Folder className={icon} /> <span className="min-w-0 flex-1 truncate">{f}</span> {session.folder === f && <Check className="h-3.5 w-3.5 text-violet-300" />}
              </button>
            ))}
            {session.folder && (
              <button type="button" role="menuitem" className={item} onClick={run(() => onPatch({ folder: '' }))}>
                <FolderX className={icon} /> Klasörden çıkar
              </button>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
