import React from 'react';
import { Code2, FolderOpen, Image as ImageIcon, MessageSquare } from 'lucide-react';

const CARDS = [
  { id: 'chat', title: 'Sohbet et', note: 'Soru sor, fikir al, metin yazdır', icon: <MessageSquare className="h-5 w-5 text-sky-300" /> },
  { id: 'code', title: 'Kod yazdır', note: 'Kısa kod, sayfa ya da betik', icon: <Code2 className="h-5 w-5 text-emerald-300" /> },
  { id: 'agent', title: 'Projemde çalış', note: 'Bilgisayarındaki dosyaları düzenler', icon: <FolderOpen className="h-5 w-5 text-amber-300" /> },
  { id: 'image', title: 'Görsel çiz', note: 'Türkçe tarif et, çizsin', icon: <ImageIcon className="h-5 w-5 text-fuchsia-300" /> }
];

export function SimpleHome({ taskId, missing, onPick }: { taskId: string; missing: Record<string, string>; onPick: (taskId: string) => void }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-8 sm:py-14">
      <h1 className="text-center text-[24px] font-bold tracking-tight text-white sm:text-[28px]">Bugün ne yapalım?</h1>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        {CARDS.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={Boolean(missing[c.id])}
            aria-pressed={taskId === c.id}
            onClick={() => onPick(c.id)}
            className={`rounded-2xl border p-4 text-left transition disabled:opacity-50 ${taskId === c.id ? 'border-violet-400/60 bg-violet-500/15' : 'border-white/[0.08] bg-card/80 hover:border-white/25'}`}
          >
            {c.icon}
            <span className="mt-2.5 block text-[14px] font-semibold text-white">{c.title}</span>
            <span className="text-[12px] text-zinc-400">{missing[c.id] || c.note}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
