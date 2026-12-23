import React, { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { fetchHealth, fetchUpdateState, installUpdateApi, type UpdateInfo, type UpdateState } from '../api';
import { tr } from '../utils/i18n';

const LATER = 'vesper-update-later'; // "1.2.0|<ne zamana kadar>"
const STARTED = 'vesper-update-started'; // kart iki yerde birden açık olabilir
const DAY = 24 * 3600_000;

const postponed = (version = '') => {
  const [v, until] = (localStorage.getItem(LATER) || '').split('|');
  return v === version && Date.now() < Number(until);
};

/** Yeni sürüm kartı: indirir, kurar ve yeni sürüm açılınca sayfayı yeniler. always: "Sonra" denmiş olsa da göster. */
export function UpdateCard({ info, always = false }: { info: UpdateInfo | null; always?: boolean }) {
  const [state, setState] = useState<UpdateState>({ phase: 'idle', percent: 0 });
  const [, redraw] = useState(0);
  const active = state.phase === 'downloading' || state.phase === 'restarting';
  const current = info?.version;

  useEffect(() => {
    const look = () => fetchUpdateState().then(setState, () => {});
    look();
    window.addEventListener(STARTED, look);
    return () => window.removeEventListener(STARTED, look);
  }, []);

  useEffect(() => {
    if (!active) return;
    let missed = 0;
    const timer = setInterval(async () => {
      try {
        const { version } = await fetchHealth();
        if (version && current && version !== current) return location.reload();
        setState(await fetchUpdateState());
        missed = 0;
      } catch {
        // Eski sürüm kapanıp yenisi açılırken sunucu kısa süre yanıt vermez
        if (++missed === 60) setState({ phase: 'failed', percent: 0, error: 'Vesper kendiliğinden açılmadı. Programı yeniden aç.' });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [active, current]);

  if (!info?.available || !info.latest || (!always && !active && postponed(info.latest))) return null;

  const install = async () => {
    setState({ phase: 'downloading', percent: 0, totalMb: info.sizeMb });
    try {
      await installUpdateApi();
      window.dispatchEvent(new Event(STARTED));
    } catch (err) {
      setState({ phase: 'failed', percent: 0, error: (err as Error).message });
    }
  };
  const later = () => {
    localStorage.setItem(LATER, `${info.latest}|${Date.now() + DAY}`);
    redraw((n) => n + 1);
  };

  const text =
    state.phase === 'downloading'
      ? `İndiriliyor, %${state.percent} (${state.totalMb || info.sizeMb || 0} MB)`
      : state.phase === 'restarting'
      ? 'Yeni sürüm açılıyor, bu sayfa kendiliğinden yenilenecek.'
      : state.phase === 'failed'
      ? tr(state.error || '')
      : info.installable
      ? 'Vesper indirip kendisi kurar. Sohbetlerin ve ayarların durur.'
      : 'İndirme sayfasından yeni sürümü alabilirsin.';
  const small = 'rounded-lg px-2 py-1 text-[11px] font-semibold transition';

  return (
    <div role="status" className="space-y-1.5 rounded-xl border border-violet-400/30 bg-violet-500/[0.08] p-2.5 text-left text-[11.5px] leading-snug">
      <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
        {active && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-300" />}
        {`Vesper ${info.latest} hazır`}
      </div>
      <div className="text-zinc-400">{text}</div>
      {state.phase === 'downloading' && (
        <div className="h-1 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-violet-400 transition-all" style={{ width: `${state.percent}%` }} />
        </div>
      )}
      {!active && (
        <div className="flex flex-wrap items-center gap-1.5">
          {info.installable && (
            <button type="button" className={`${small} inline-flex items-center gap-1 bg-violet-500 text-white hover:bg-violet-400`} onClick={install}>
              <Download className="h-3 w-3" /> {state.phase === 'failed' ? 'Yeniden dene' : 'Güncelle'}
            </button>
          )}
          <a className={`${small} border border-white/15 text-zinc-100 hover:bg-white/[0.08]`} href={info.url} target="_blank" rel="noreferrer">
            {info.installable && state.phase !== 'failed' ? 'Neler değişti?' : 'İndirme sayfası'}
          </a>
          {!always && (
            <button type="button" className={`${small} text-zinc-400 hover:text-white`} onClick={later}>Sonra</button>
          )}
        </div>
      )}
    </div>
  );
}
