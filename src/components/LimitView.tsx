import React from 'react';
import { LANG } from '../utils/i18n';
import type { AIModel, LimitRow, Limits } from '../types';

export const limitKey = (providerId: string) => (providerId.startsWith('antigravity') ? 'antigravity' : providerId);

const isGemini = (s: string) => /gemini/i.test(s);
/** Seçili modeli bağlayan satırlar: Antigravity'de model grubunun, Claude'da genel ve o modele özel olanlar. */
export function limitsFor(limits: Limits, model?: AIModel): LimitRow[] {
  const rows = (model && limits[limitKey(model.providerId)]?.rows) || [];
  if (!model) return [];
  if (limitKey(model.providerId) === 'antigravity') return rows.filter((r) => isGemini(r.group) === isGemini(model.modelKey));
  return rows.filter((r) => !r.group || model.displayName.toLowerCase().includes(r.group.toLowerCase().split(' ')[0]));
}

const windowName = (r: LimitRow) => (r.window === 'week' ? 'Haftalık' : r.window === '5h' ? '5 saatlik' : r.window);

function resetText(iso: string | null): string {
  if (!iso) return '';
  const at = new Date(iso);
  const mins = Math.round((at.getTime() - Date.now()) / 60_000);
  if (mins <= 0) return 'birazdan yenilenir';
  if (mins < 60) return `${mins} dk sonra yenilenir`;
  const locale = LANG === 'en' ? 'en-GB' : 'tr-TR';
  const time = at.toLocaleString(locale, { ...(mins < 24 * 60 ? {} : { weekday: 'long' }), hour: '2-digit', minute: '2-digit' });
  return `yenilenme: ${time}`;
}

const tone = (left: number) => (left <= 10 ? 'rose' : left <= 25 ? 'amber' : 'emerald');
const BAR = { rose: 'bg-rose-400', amber: 'bg-amber-400', emerald: 'bg-emerald-400' };
const CHIP = {
  rose: 'border-rose-500/35 bg-rose-500/10 text-rose-300',
  amber: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  emerald: 'border-white/10 bg-white/[0.03] text-zinc-400'
};

/** AI listesinde, hizmetin başlığının altındaki çubuklar. */
export function LimitBars({ rows: all }: { rows: LimitRow[] }) {
  if (!all.length) return null;
  // Hiç dokunulmamış sınırlar yer kaplamasın; hepsi doluysa biri yeter
  const used = all.filter((r) => r.left < 100);
  const rows = used.length ? used : all.slice(0, 1);
  const many = used.length > 0 && new Set(all.map((r) => r.group)).size > 1;
  return (
    <div className="space-y-1.5 rounded-xl bg-white/[0.025] px-2.5 py-2">
      {rows.map((r) => (
        <div key={`${r.group}-${r.window}`} className="text-[10.5px] text-zinc-400">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate">{[many && r.group, windowName(r)].filter(Boolean).join(' · ')}</span>
            <span className="shrink-0 font-semibold text-zinc-200">{`%${r.left} kaldı`}</span>
          </div>
          <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-white/10">
            <div className={`h-full rounded-full ${BAR[tone(r.left)]}`} style={{ width: `${r.left}%` }} />
          </div>
          {r.left < 100 && r.resetsAt && <div className="mt-0.5 text-zinc-500">{resetText(r.resetsAt)}</div>}
        </div>
      ))}
    </div>
  );
}

/** Yazı alanının yanındaki küçük gösterge: seçili modeli en çok sıkan sınır. */
export function LimitChip({ rows }: { rows: LimitRow[] }) {
  if (!rows.length) return null;
  const low = rows.reduce((a, b) => (b.left < a.left ? b : a));
  return (
    <span
      title={rows.map((r) => [`${windowName(r)}: %${r.left} kaldı`, r.left < 100 && resetText(r.resetsAt)].filter(Boolean).join(', ')).join('\n')}
      className={`inline-flex shrink-0 items-center rounded-lg border px-2 py-1 text-[11px] font-medium ${CHIP[tone(low.left)]}`}
    >
      {`%${low.left} kaldı`}
    </span>
  );
}
