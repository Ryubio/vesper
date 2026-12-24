import React, { useState } from 'react';
import { ShieldQuestion } from 'lucide-react';
import { answerAsk } from '../api';
import type { ResponseItem } from '../types';
import { btn } from './ui';

export const toolTitle = (tool: string) => tool.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();

/** Claude bağlı bir yerde değişiklik yapmadan önce çıkan izin kutusu. */
export function AskBox({ ask }: { ask: NonNullable<ResponseItem['asks']>[0] }) {
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const reply = (answer: 'once' | 'run' | 'deny') => {
    setSent(true);
    answerAsk(ask.id, answer).catch((err) => {
      setError(err.message);
      setSent(false);
    });
  };
  if (ask.answer) {
    return <div className="text-[11.5px] text-zinc-500">{`${ask.server} · ${toolTitle(ask.tool)}: ${ask.answer === 'deny' ? 'izin verilmedi' : 'izin verildi'}`}</div>;
  }
  return (
    <div role="alertdialog" aria-label="İzin isteği" className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[13px] text-zinc-100">
      <div className="flex items-start gap-2">
        <ShieldQuestion className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div>Claude izin istiyor: <strong>{`${ask.server} · ${toolTitle(ask.tool)}`}</strong></div>
      </div>
      {ask.input && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/30 p-2.5 font-mono text-[11.5px] text-zinc-300">{ask.input}</pre>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn.primary} disabled={sent} onClick={() => reply('once')}>İzin ver</button>
        <button type="button" className={btn.ghost} disabled={sent} onClick={() => reply('run')}>Bu yanıt boyunca izin ver</button>
        <button type="button" className={btn.ghost} disabled={sent} onClick={() => reply('deny')}>İzin verme</button>
      </div>
      {error && <div role="alert" className="text-[12px] text-rose-300">{error}</div>}
    </div>
  );
}
