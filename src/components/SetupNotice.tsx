import React from 'react';
import { Download, Loader2, LogIn } from 'lucide-react';
import type { ProviderInfo } from '../types';
import { tr } from '../utils/i18n';

export interface SetupActions {
  onLogin: (providerId: string, terminal?: boolean) => Promise<void>;
  onSetup: (providerId: string, on: boolean) => Promise<void>;
}

const isPreparing = (p: ProviderInfo) => p.setup?.phase === 'waiting' || p.setup?.phase === 'downloading';
/** Kullanıma hazır olmasına bir şey kalan abonelik araçları */
export const unfinishedProviders = (providers: ProviderInfo[]) =>
  providers.filter((p) => p.category === 'cloud-cli' && (p.setup || p.checking || (p.canLogin && p.status === 'needs_auth')));

function noticeText(p: ProviderInfo) {
  if (p.setup) {
    if (p.setup.phase === 'downloading') return `Kendiliğinden hazırlanıyor, %${p.setup.percent} (${p.setup.totalMb || 0} MB)`;
    if (isPreparing(p)) return 'Kendiliğinden hazırlanacak, sırada bekliyor.';
    return tr(p.setup.error || '') || 'Uygulaman kurulu. Vesper’in kullanabilmesi için ek bir araç indirmesi gerekiyor.';
  }
  if (p.checking) return 'Bulundu, denetleniyor. İlk açılışta birkaç dakika sürebilir.';
  if (p.login?.phase === 'waiting') return 'Tarayıcıda açılan sayfada izin ver, gerisi kendiliğinden olur. Sayfa açılmadıysa terminalde dene.';
  if (p.login?.error || p.error) return tr(p.login?.error || p.error || '');
  if (p.id === 'claude-cli') return 'Bulundu. Claude, uygulamasındaki girişi başka programlarla paylaşmıyor; tarayıcıda bir kez izin vermen yeterli.';
  return 'Bulundu. Hesabınla bir kez giriş yapman yeterli.';
}

/** Kendiliğinden hazırlanan ya da yalnızca giriş bekleyen AI'ları listenin başında gösterir. */
export function SetupNotice({ providers, onLogin, onSetup }: { providers: ProviderInfo[] } & SetupActions) {
  const button =
    'inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-[11px] font-semibold text-zinc-100 transition hover:bg-white/[0.08]';
  return (
    <>
      {unfinishedProviders(providers).map((p) => {
        const preparing = isPreparing(p);
        const waiting = p.login?.phase === 'waiting';
        return (
          <div key={p.id} className="space-y-1.5 rounded-xl border border-sky-400/25 bg-sky-500/[0.06] p-2.5 text-left text-[11.5px] leading-snug">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 font-semibold text-zinc-100">
                {(preparing || waiting || p.checking) && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-300" />}
                <span className="truncate">{p.name}</span>
              </span>
              {p.checking ? null : !p.setup ? (
                <button type="button" className={button} onClick={() => onLogin(p.id, waiting)}>
                  <LogIn className="h-3 w-3" /> {waiting ? 'Terminalde aç' : 'Giriş yap'}
                </button>
              ) : preparing ? (
                <button type="button" className={button} onClick={() => onSetup(p.id, false)}>Vazgeç</button>
              ) : (
                <button type="button" className={button} onClick={() => onSetup(p.id, true)}>
                  <Download className="h-3 w-3" /> Hazırla
                </button>
              )}
            </div>
            <div className="text-zinc-400">
              {noticeText(p)}
            </div>
            {p.setup?.phase === 'downloading' && (
              <div className="h-1 overflow-hidden rounded-full bg-white/10">
                <div className="h-full rounded-full bg-sky-400 transition-all" style={{ width: `${p.setup.percent}%` }} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
