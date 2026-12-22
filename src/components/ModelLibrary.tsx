import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, Star, Trash2, X } from 'lucide-react';
import { cancelPullApi, deleteModelApi, fetchLibrary, fetchPulls, pullModelApi, type LibraryInfo } from '../api';
import type { LibraryModel, ModelPull } from '../types';
import { tr } from '../utils/i18n';
import { Modal, btn, field } from './ui';

const USES: Record<string, string> = { chat: 'Sohbet', code: 'Kod', vision: 'Görsel anlama', think: 'Derin düşünme' };
const FITS: Record<LibraryModel['fit'], [string, string]> = {
  gpu: ['Ekran kartına sığar, hızlı', 'text-emerald-300'],
  mixed: ['Kısmen sığar, yavaş', 'text-amber-300'],
  cpu: ['İşlemcide çalışır, yavaş', 'text-amber-300'],
  no: ['Bu bilgisayara büyük', 'text-rose-300']
};
const gb = (bytes: number) => (bytes / 1e9).toFixed(1);

function PullBar({ pull, onCancel }: { pull: ModelPull; onCancel: () => void }) {
  const pct = pull.total ? Math.round((pull.done / pull.total) * 100) : 0;
  return (
    <div className="w-full space-y-1">
      <div className="flex items-center justify-between text-[11.5px] text-zinc-300">
        <span className={pull.error ? 'text-rose-300' : ''}>{tr(pull.error) || (pull.total ? `${tr(pull.status)} · ${gb(pull.done)}/${gb(pull.total)} GB` : tr(pull.status))}</span>
        <button type="button" onClick={onCancel} title={pull.finished ? 'Kapat' : 'Durdur'} className="rounded p-0.5 text-zinc-400 hover:text-white"><X className="h-3.5 w-3.5" /></button>
      </div>
      {!pull.finished && (
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-violet-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

export function ModelLibrary({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [info, setInfo] = useState<LibraryInfo | null>(null);
  const [pulls, setPulls] = useState<ModelPull[]>([]);
  const [use, setUse] = useState('');
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState('');
  const seenDone = useRef(new Set<string>());

  const load = useCallback(() => {
    fetchLibrary().then(
      (d) => {
        d.pulls.filter((p) => p.finished).forEach((p) => seenDone.current.add(p.name));
        setInfo(d);
        setPulls(d.pulls);
      },
      (err) => setError(err.message)
    );
  }, []);
  useEffect(load, [load]);

  const active = pulls.some((p) => !p.finished);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(async () => {
      const next = (await fetchPulls().catch(() => null))?.pulls;
      if (!next) return;
      setPulls(next);
      const fresh = next.filter((p) => p.finished && !p.error && !seenDone.current.has(p.name));
      if (fresh.length > 0) {
        fresh.forEach((p) => seenDone.current.add(p.name));
        load();
        onChanged();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [active, load, onChanged]);

  const act = async (action: () => Promise<unknown>) => {
    setError('');
    try {
      await action();
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const start = (name: string) => {
    seenDone.current.delete(name);
    return act(() => pullModelApi(name));
  };

  const models = (info?.models || [])
    .filter((m) => !use || m.use === use)
    .sort((a, b) => Number(b.recommended) - Number(a.recommended) || Number(a.fit === 'no') - Number(b.fit === 'no') || a.gb - b.gb);
  const extra = pulls.filter((p) => (!p.finished || p.error) && !info?.models.some((m) => m.name === p.name));

  return (
    <Modal
      wide
      title="Model indir"
      subtitle={
        info
          ? [info.gpu ? `${info.gpu.name} (${info.gpu.vramGb} GB)` : 'Ekran kartı bulunamadı, küçük modeller önerilir', `RAM ${Math.round(info.ramGb)} GB`, info.diskGb !== null ? `Boş disk ${info.diskGb} GB` : '']
              .filter(Boolean)
              .join(' · ')
          : 'Bilgisayarına bakılıyor...'
      }
      onClose={onClose}
    >
      {!info ? (
        <div className="flex justify-center py-10">{error ? <span className="text-rose-300">{error}</span> : <Loader2 className="h-5 w-5 animate-spin text-violet-400" />}</div>
      ) : !info.ollama.installed ? (
        <div className="space-y-3 text-center">
          <p className="text-[13px] text-zinc-300">Modelleri çalıştırmak için önce Ollama gerekiyor. Ücretsizdir, kurulumu birkaç dakika sürer.</p>
          <div className="flex justify-center gap-2">
            <a href="https://ollama.com/download" target="_blank" rel="noreferrer" className={btn.primary}><ExternalLink className="h-3.5 w-3.5" /> Ollama’yı indir</a>
            <button type="button" className={btn.ghost} onClick={load}>Kurdum, yeniden bak</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {['', ...Object.keys(USES)].map((u) => (
              <button key={u} type="button" onClick={() => setUse(u)} className={`rounded-lg border px-2.5 py-1 text-[12px] ${use === u ? 'border-violet-400/60 bg-violet-500/20 text-white' : 'border-white/10 text-zinc-400 hover:text-white'}`}>
                {u ? USES[u] : 'Hepsi'}
              </button>
            ))}
          </div>
          {error && <div className="text-[12px] text-rose-300">{error}</div>}
          <div className="space-y-1.5">
            {models.map((m) => {
              const pull = pulls.find((p) => p.name === m.name && (!p.finished || p.error));
              const noRoom = info.diskGb !== null && info.diskGb < m.gb + 2;
              const [fitText, tone] = FITS[m.fit];
              return (
                <div key={m.name} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-3 py-2.5 ${m.recommended ? 'border-violet-400/35 bg-violet-500/[0.07]' : 'border-white/[0.07] bg-white/[0.02]'}`}>
                  <div className="min-w-[180px] flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-white">
                      {m.name}
                      <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10.5px] font-normal text-zinc-300">{USES[m.use]}</span>
                      {m.recommended && <span className="flex items-center gap-1 text-[11px] font-medium text-violet-300"><Star className="h-3 w-3 fill-current" /> Sana uygun</span>}
                    </div>
                    <div className="text-[11.5px] text-zinc-400">{tr(m.note)} <span className={tone}>{fitText}</span></div>
                  </div>
                  <span className="font-mono text-[11.5px] text-zinc-500">{m.gb} GB</span>
                  {m.installed ? (
                    confirming === m.name ? (
                      <button type="button" className={`${btn.small} text-rose-300`} onClick={() => act(() => deleteModelApi(m.name)).then(() => { setConfirming(''); onChanged(); })}>Evet, sil</button>
                    ) : (
                      <span className="flex items-center gap-2 text-[12px] text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" /> Kurulu
                        <button type="button" title="Modeli diskten sil" onClick={() => setConfirming(m.name)} className="rounded p-1 text-zinc-500 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
                      </span>
                    )
                  ) : !pull ? (
                    <button type="button" className={btn.small} disabled={noRoom || m.fit === 'no'} title={noRoom ? 'Diskte yeterli yer yok' : undefined} onClick={() => start(m.name)}>
                      <Download className="h-3.5 w-3.5" /> {noRoom ? 'Disk dolu' : 'İndir'}
                    </button>
                  ) : null}
                  {pull && <PullBar pull={pull} onCancel={() => act(() => cancelPullApi(m.name))} />}
                </div>
              );
            })}
            {extra.map((p) => (
              <div key={p.name} className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                <div className="text-[13px] font-semibold text-white">{p.name}</div>
                <PullBar pull={p} onCancel={() => act(() => cancelPullApi(p.name))} />
              </div>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (custom.trim()) start(custom.trim().replace(/^ollama (pull|run) /, '')).then(() => setCustom(''));
            }}
          >
            <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Başka bir model adı (ollama.com/library)" className={field} />
            <button type="submit" className={btn.ghost} disabled={!custom.trim()}>İndir</button>
          </form>
        </>
      )}
    </Modal>
  );
}
