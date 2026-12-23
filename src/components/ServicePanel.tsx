import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ExternalLink, FileText, Loader2, LogIn, Play, Square, X } from 'lucide-react';
import { fetchServiceLog } from '../api';
import type { ProviderInfo } from '../types';

interface ServicePanelProps {
  providers: ProviderInfo[];
  onControl: (id: string, action: 'start' | 'stop') => Promise<void>;
  onToggleAutoStart: (id: string, enabled: boolean) => Promise<void>;
  onLogin: (providerId: string) => Promise<void>;
  onLaunchApp: (providerId: string) => Promise<void>;
}

export function ServicePanel({ providers, onControl, onToggleAutoStart, onLogin, onLaunchApp }: ServicePanelProps) {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [log, setLog] = useState<{ name: string; text: string } | null>(null);

  const services = providers.filter((p) => p.service?.installed);
  const extras = providers.filter((p) => p.canLaunch); // giriş bekleyenler listenin başında (SetupNotice)
  if (services.length === 0 && extras.length === 0) return null;

  const run = async (id: string, action: () => Promise<void>) => {
    setBusy((b) => ({ ...b, [id]: true }));
    try {
      await action();
    } finally {
      setBusy((b) => ({ ...b, [id]: false }));
    }
  };

  const small =
    'inline-flex items-center gap-1 rounded-md border border-white/10 bg-black/30 px-1.5 py-1 text-[10.5px] font-medium text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-50';

  return (
    <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-white/[0.025] p-2.5">
      <div className="text-[11px] font-semibold text-zinc-400">Yerel motorlar</div>
      {services.map((p) => {
        const online = p.status === 'online';
        const working = busy[p.id] || p.service!.phase === 'starting';
        return (
          <div key={p.id} className="space-y-1 rounded-lg bg-black/20 p-2">
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span className="flex min-w-0 items-center gap-1.5 font-medium text-zinc-200">
                <span className={`h-2 w-2 shrink-0 rounded-full ${online ? 'bg-emerald-400' : 'bg-amber-400/70'}`} />
                <span className="truncate">{p.name}</span>
              </span>
              <span className={`text-[10.5px] ${online ? 'text-emerald-300' : 'text-zinc-500'}`}>
                {working ? 'Açılıyor…' : online ? 'Açık' : 'Kapalı'}
              </span>
            </div>
            {p.service!.error && !online && (
              <div className="flex items-start gap-1 text-[10.5px] leading-snug text-rose-300">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{p.service!.error}</span>
              </div>
            )}
            <div className="flex items-center gap-1">
              <button
                type="button"
                className={small}
                disabled={working || (online && !p.canStartStop)}
                onClick={() => run(p.id, () => onControl(p.id, online ? 'stop' : 'start'))}
              >
                {working ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : online ? (
                  <Square className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
                {online ? 'Durdur' : 'Başlat'}
              </button>
              <button
                type="button"
                className={small}
                title="Başlatma günlüğü"
                onClick={async () => setLog({ name: p.name, text: await fetchServiceLog(p.id).catch(() => 'Günlük okunamadı.') })}
              >
                <FileText className="h-3 w-3" /> Günlük
              </button>
              <label
                title="Vesper açılınca başlat, çökerse yeniden aç"
                className="ml-auto flex cursor-pointer items-center gap-1 text-[10.5px] text-zinc-400"
              >
                <input
                  type="checkbox"
                  checked={p.service!.autoStart}
                  onChange={(e) => onToggleAutoStart(p.id, e.target.checked)}
                  className="h-3 w-3 accent-violet-500"
                />
                Oto aç
              </label>
            </div>
          </div>
        );
      })}
      {extras.map((p) => (
        <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-black/20 p-2 text-[11.5px]">
          <div className="min-w-0">
            <div className="truncate font-medium text-zinc-200">{p.name}</div>
            <div className="truncate text-[10.5px] text-zinc-500">{p.canLogin ? 'Giriş yapılmamış' : 'Kurulu uygulama'}</div>
          </div>
          <button
            type="button"
            className={small}
            disabled={busy[p.id]}
            onClick={() => run(p.id, () => (p.canLogin ? onLogin(p.id) : onLaunchApp(p.id)))}
          >
            {p.canLogin ? <LogIn className="h-3 w-3" /> : <ExternalLink className="h-3 w-3" />}
            {p.canLogin ? 'Giriş yap' : 'Aç'}
          </button>
        </div>
      ))}

      {log && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setLog(null)}
        >
          <div
            className="flex max-h-[80vh] w-full max-w-3xl flex-col rounded-2xl border border-white/10 bg-panel"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3 text-[14px] font-semibold text-white">
              {log.name} günlüğü
              <button type="button" aria-label="Kapat" onClick={() => setLog(null)} className="rounded p-1 text-zinc-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <pre className="overflow-auto whitespace-pre-wrap p-4 text-[11.5px] text-zinc-300">{log.text}</pre>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
