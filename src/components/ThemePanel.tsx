import React, { useRef, useState } from 'react';
import { Check, ImagePlus, Moon, RotateCcw, Sun, X } from 'lucide-react';
import { DEFAULT_THEME, THEME_PRESETS, fileToWallpaper, presetToTheme, type ThemeSettings } from '../utils/theme';

const ACCENTS = ['#8b5cf6', '#38bdf8', '#2dd4bf', '#10b981', '#f59e0b', '#f97316', '#f43f5e', '#ec4899'];

export function ThemePanel({ theme, onChange }: { theme: ThemeSettings; onChange: (theme: ThemeSettings) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const patch = (p: Partial<ThemeSettings>) => onChange({ ...theme, preset: 'ozel', ...p });
  const label = 'mb-2 block text-[12px] font-semibold text-zinc-300';

  return (
    <div className="space-y-6">
      <div>
        <span className={label}>Hazır temalar</span>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {THEME_PRESETS.map((p) => {
            const active = theme.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(presetToTheme(p, theme))}
                className={`overflow-hidden rounded-xl border text-left transition ${
                  active ? 'border-violet-400 ring-2 ring-violet-500/40' : 'border-white/10 hover:border-white/30'
                }`}
              >
                <span
                  className="relative flex h-16 items-end gap-1.5 bg-cover bg-center p-2"
                  style={{ backgroundColor: p.base, backgroundImage: p.wallpaper ? `url("${p.wallpaper}")` : undefined }}
                >
                  <span className="h-2.5 w-9 rounded-full" style={{ backgroundColor: p.accent }} />
                  <span
                    className="h-2.5 w-5 rounded-full"
                    style={{ backgroundColor: p.light ? 'rgba(0,0,0,.28)' : 'rgba(255,255,255,.35)' }}
                  />
                </span>
                <span className="flex items-center justify-between px-2.5 py-1.5 text-[12px] font-medium text-white">
                  {p.name}
                  {active && <Check className="h-3.5 w-3.5 text-violet-300" />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div>
          <span className={label}>Vurgu rengi</span>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENTS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Vurgu rengi ${c}`}
                aria-pressed={theme.accent.toLowerCase() === c}
                onClick={() => patch({ accent: c })}
                style={{ backgroundColor: c }}
                className={`h-7 w-7 rounded-full transition hover:scale-110 ${
                  theme.accent.toLowerCase() === c ? 'ring-2 ring-white ring-offset-2 ring-offset-panel' : ''
                }`}
              />
            ))}
            <input
              type="color"
              aria-label="Özel vurgu rengi"
              value={theme.accent}
              onChange={(e) => patch({ accent: e.target.value })}
              className="h-7 w-10 cursor-pointer rounded border border-white/15 bg-transparent"
            />
          </div>
        </div>

        <div>
          <span className={label}>Zemin</span>
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {[
              { light: false, name: 'Koyu', icon: <Moon className="h-3.5 w-3.5" />, base: '#080a0f' },
              { light: true, name: 'Açık', icon: <Sun className="h-3.5 w-3.5" />, base: '#f3f4f7' }
            ].map((o) => (
              <button
                key={o.name}
                type="button"
                aria-pressed={theme.light === o.light}
                onClick={() => theme.light !== o.light && patch({ light: o.light, base: o.base })}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 ${
                  theme.light === o.light
                    ? 'border-violet-400/60 bg-violet-500/20 text-white'
                    : 'border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {o.icon} {o.name}
              </button>
            ))}
            <input
              type="color"
              aria-label="Özel zemin rengi"
              value={theme.base}
              onChange={(e) => {
                const hex = e.target.value;
                const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
                // Yazıların okunması için açık/koyu düzeni zeminin parlaklığı belirler
                patch({ base: hex, light: r * 0.299 + g * 0.587 + b * 0.114 > 140 });
              }}
              className="h-7 w-10 cursor-pointer rounded border border-white/15 bg-transparent"
            />
          </div>
        </div>
      </div>

      <div>
        <span className={label}>Arka plan görseli</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => patch({ wallpaper: '' })}
            aria-pressed={!theme.wallpaper}
            title="Görsel yok"
            className={`flex h-12 w-20 items-center justify-center rounded-lg border text-zinc-400 ${
              theme.wallpaper ? 'border-white/10' : 'border-violet-400'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
          {THEME_PRESETS.filter((p) => p.wallpaper).map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.name}
              aria-label={`Arka plan: ${p.name}`}
              aria-pressed={theme.wallpaper === p.wallpaper}
              onClick={() => patch({ wallpaper: p.wallpaper })}
              style={{ backgroundImage: `url("${p.wallpaper}")` }}
              className={`h-12 w-20 rounded-lg border bg-cover bg-center ${
                theme.wallpaper === p.wallpaper ? 'border-violet-400 ring-2 ring-violet-500/40' : 'border-white/10'
              }`}
            />
          ))}
          {theme.wallpaper.startsWith('data:') && (
            <span
              className="h-12 w-20 rounded-lg border border-violet-400 bg-cover bg-center ring-2 ring-violet-500/40"
              style={{ backgroundImage: `url("${theme.wallpaper}")` }}
            />
          )}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-12 items-center gap-1.5 rounded-lg border border-dashed border-white/20 px-3 text-[12px] text-zinc-300 hover:border-violet-400/60 hover:text-white"
          >
            <ImagePlus className="h-4 w-4" /> Kendi görselim
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setError('');
              try {
                patch({ wallpaper: await fileToWallpaper(file) });
              } catch {
                setError('Bu görsel açılamadı. JPG, PNG veya WebP dene.');
              }
            }}
          />
        </div>
        {error && <div className="mt-2 text-[12px] text-rose-300">{error}</div>}
      </div>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        {[
          { key: 'dim' as const, name: 'Görsel perdesi', min: 0, max: 95, step: 1, text: `%${theme.dim}`, off: !theme.wallpaper },
          { key: 'fontScale' as const, name: 'Arayüz boyutu', min: 0.85, max: 1.3, step: 0.05, text: `%${Math.round(theme.fontScale * 100)}` },
          { key: 'radius' as const, name: 'Köşe yuvarlaklığı', min: 0, max: 1.6, step: 0.1, text: `%${Math.round(theme.radius * 100)}` }
        ].map((s) => (
          <label key={s.key} className={`block text-[12px] text-zinc-300 ${s.off ? 'opacity-40' : ''}`}>
            <span className="mb-1.5 flex justify-between font-semibold">
              {s.name} <span className="font-mono font-normal text-zinc-400">{s.text}</span>
            </span>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              disabled={s.off}
              value={theme[s.key]}
              onChange={(e) => onChange({ ...theme, [s.key]: Number(e.target.value) })}
              className="w-full accent-violet-500"
            />
          </label>
        ))}
      </div>

      <button
        type="button"
        onClick={() => onChange(DEFAULT_THEME)}
        className="flex items-center gap-1.5 text-[12px] text-zinc-400 hover:text-white"
      >
        <RotateCcw className="h-3.5 w-3.5" /> Varsayılana dön
      </button>
    </div>
  );
}
