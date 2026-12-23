import React from 'react';
import { Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import type { ProviderInfo } from '../types';
import { SetupNotice, unfinishedProviders, type SetupActions } from './SetupNotice';

const OPTIONS = [
  { name: 'Ollama', url: 'https://ollama.com/download', note: 'Ücretsiz, internetsiz çalışır. Kurduktan sonra modeli buradan tek tıkla indirirsin.' },
  { name: 'Claude Code', url: 'https://claude.com/claude-code', note: 'Claude aboneliğinle çalışır, API anahtarı istemez.' },
  { name: 'Antigravity', url: 'https://antigravity.google/download', note: 'Google hesabınla çalışır, API anahtarı istemez.' },
  { name: 'Codex', url: 'https://github.com/openai/codex', note: 'ChatGPT aboneliğinle çalışır.' },
  { name: 'Gemini CLI', url: 'https://github.com/google-gemini/gemini-cli', note: 'Google hesabınla çalışır.' },
  { name: 'LM Studio', url: 'https://lmstudio.ai', note: 'Ücretsiz, modelleri kendi arayüzünden indirirsin.' },
  { name: 'ComfyUI', url: 'https://www.comfy.org/download', note: 'Görsel üretimi için; ekran kartı gerekir.' }
];

/** Hiç AI bulunamayan bilgisayarda ne yapılacağını gösterir. */
export function NoAiGuide({
  scanning,
  providers,
  onRescan,
  onOpenLibrary,
  ...actions
}: { scanning: boolean; providers: ProviderInfo[]; onRescan: () => void; onOpenLibrary: () => void } & SetupActions) {
  const almost = unfinishedProviders(providers).length > 0;
  if (scanning) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-24 text-center">
        <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
        <div className="text-[16px] font-semibold text-white">Bilgisayarındaki AI’lar aranıyor</div>
        <p className="text-[13px] text-zinc-400">İlk tarama birkaç saniye sürer.</p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5 py-10">
      <div className="space-y-2 text-center">
        <h1 className="text-2xl font-bold text-white">{almost ? 'AI’ların bulundu, son adım' : 'Bu bilgisayarda henüz AI bulunamadı'}</h1>
        {!almost && <p className="text-[13px] text-zinc-400">Aşağıdakilerden birini kur, sonra yeniden tara. Hiçbiri için API anahtarı gerekmez.</p>}
      </div>
      {almost && (
        <div className="mx-auto max-w-md space-y-2">
          <SetupNotice providers={providers} {...actions} />
        </div>
      )}
      {almost && <p className="text-center text-[13px] text-zinc-400">İstersen bunları da ekleyebilirsin:</p>}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {OPTIONS.map((o) => (
          <a
            key={o.name}
            href={o.url}
            target="_blank"
            rel="noreferrer"
            className="rounded-2xl border border-white/[0.08] bg-card/80 p-4 transition hover:border-violet-400/50"
          >
            <span className="flex items-center justify-between text-[14px] font-semibold text-white">
              {o.name} <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
            </span>
            <span className="mt-1 block text-[12px] text-zinc-400">{o.note}</span>
          </a>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-5 py-2.5 text-[13px] font-semibold text-zinc-200 hover:bg-white/[0.07]"
        >
          <Download className="h-4 w-4" /> Ücretsiz model indir
        </button>
        <button
          type="button"
          onClick={onRescan}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2.5 text-[13px] font-semibold text-white hover:bg-violet-500"
        >
          <RefreshCw className="h-4 w-4" /> Yeniden tara
        </button>
      </div>
    </div>
  );
}
