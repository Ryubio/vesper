export interface ThemeSettings {
  preset: string;
  accent: string;
  base: string;
  light: boolean;
  wallpaper: string;
  dim: number;
  fontScale: number;
  radius: number;
}

export interface ThemePreset {
  id: string;
  name: string;
  accent: string;
  base: string;
  light?: boolean;
  wallpaper?: string;
  dim?: number;
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: 'vesper', name: 'Vesper', accent: '#8b5cf6', base: '#080a0f' },
  { id: 'oled', name: 'Tam Siyah', accent: '#38bdf8', base: '#000000' },
  { id: 'grafit', name: 'Grafit', accent: '#f59e0b', base: '#17181b' },
  { id: 'zumrut', name: 'Zümrüt', accent: '#10b981', base: '#07110e' },
  { id: 'kiraz', name: 'Kiraz', accent: '#f43f5e', base: '#12080c' },
  { id: 'gunduz', name: 'Gündüz', accent: '#6d4aff', base: '#f3f4f7', light: true },
  { id: 'krem', name: 'Krem', accent: '#c2571a', base: '#f6f0e6', light: true },
  { id: 'aurora', name: 'Aurora', accent: '#2dd4bf', base: '#060d14', wallpaper: '/themes/aurora.webp', dim: 45 },
  { id: 'okyanus', name: 'Okyanus', accent: '#38bdf8', base: '#04101c', wallpaper: '/themes/okyanus.webp', dim: 35 },
  { id: 'gunbatimi', name: 'Gün Batımı', accent: '#fb7185', base: '#150a14', wallpaper: '/themes/gunbatimi.webp', dim: 62 },
  { id: 'orman', name: 'Orman', accent: '#4ade80', base: '#08110e', wallpaper: '/themes/orman.webp', dim: 62 },
  { id: 'sakura', name: 'Sakura', accent: '#db2777', base: '#fdf1f3', light: true, wallpaper: '/themes/sakura.webp', dim: 62 }
];

export const presetToTheme = (p: ThemePreset, keep?: ThemeSettings): ThemeSettings => ({
  preset: p.id,
  accent: p.accent,
  base: p.base,
  light: Boolean(p.light),
  wallpaper: p.wallpaper || '',
  dim: p.dim ?? 50,
  fontScale: keep?.fontScale ?? 1,
  radius: keep?.radius ?? 1
});

export const DEFAULT_THEME = presetToTheme(THEME_PRESETS[0]);

const CACHE_KEY = 'vesper-theme';
const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export function normalizeTheme(raw: unknown): ThemeSettings {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Partial<ThemeSettings>;
  const wallpaper = String(t.wallpaper || '');
  return {
    preset: String(t.preset || DEFAULT_THEME.preset),
    accent: HEX.test(String(t.accent)) ? String(t.accent) : DEFAULT_THEME.accent,
    base: HEX.test(String(t.base)) ? String(t.base) : DEFAULT_THEME.base,
    light: Boolean(t.light),
    // Yalnızca uygulamanın kendi görselleri veya kullanıcının yüklediği (gömülü) görsel
    wallpaper: /^(\/themes\/|\/outputs\/|data:image\/)[^"\\\n]*$/.test(wallpaper) ? wallpaper : '',
    dim: clamp(t.dim, 0, 95, 50),
    fontScale: clamp(t.fontScale, 0.85, 1.3, 1),
    radius: clamp(t.radius, 0, 1.6, 1)
  };
}

const PALETTE_500: Record<string, string> = {
  red: '#ef4444', orange: '#f97316', amber: '#d97706', yellow: '#ca8a04', emerald: '#10b981', green: '#22c55e',
  teal: '#14b8a6', cyan: '#06b6d4', sky: '#0ea5e9', blue: '#3b82f6', indigo: '#6366f1', purple: '#a855f7',
  fuchsia: '#d946ef', pink: '#ec4899', rose: '#f43f5e'
};
const ZINC = ['#fafafa', '#f4f4f5', '#e4e4e7', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#3f3f46', '#27272a', '#18181b', '#09090b'];
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const RADII: Record<string, number> = { xs: 0.125, sm: 0.25, md: 0.375, lg: 0.5, xl: 0.75, '2xl': 1, '3xl': 1.5 };

const mix = (a: string, pct: number, b: string) => `color-mix(in oklab, ${a} ${pct}%, ${b})`;

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Tema seçimini Tailwind'in renk/yarıçap değişkenlerini ezerek tüm uygulamaya yayar. */
export function applyTheme(theme: ThemeSettings) {
  const vars: Record<string, string> = {};
  const { accent, base, light } = theme;
  const lift = light ? '#ffffff' : 'white';

  vars['--color-canvas'] = base;
  vars['--color-panel'] = mix(base, light ? 55 : 96.5, lift);
  vars['--color-card'] = mix(base, light ? 25 : 95, lift);
  vars['--color-raised'] = mix(base, light ? 5 : 92, lift);

  const tint = (hex: string) => {
    const target = light ? 'black' : 'white';
    const [s100, s200, s300, s400] = light ? [42, 52, 64, 82] : [22, 40, 62, 82];
    return { 100: mix(hex, s100, target), 200: mix(hex, s200, target), 300: mix(hex, s300, target), 400: mix(hex, s400, target) };
  };
  Object.entries({ ...tint(accent), 500: accent, 600: mix(accent, 86, 'black'), 700: mix(accent, 72, 'black') }).forEach(
    ([shade, value]) => (vars[`--color-violet-${shade}`] = value)
  );

  if (light) {
    vars['--color-white'] = '#15161a';
    vars['--color-black'] = '#ffffff';
    SHADES.forEach((shade, i) => (vars[`--color-zinc-${shade}`] = ZINC[ZINC.length - 1 - i]));
    // Açık zeminde soluk griler okunmaz: ikincil metni bir tık koyulaştır
    vars['--color-zinc-400'] = '#4b4b55';
    vars['--color-zinc-500'] = '#63636e';
    for (const [name, hex] of Object.entries(PALETTE_500)) {
      Object.entries(tint(hex)).forEach(([shade, value]) => (vars[`--color-${name}-${shade}`] = value));
    }
  }
  for (const [name, rem] of Object.entries(RADII)) vars[`--radius-${name}`] = `${(rem * theme.radius).toFixed(3)}rem`;
  vars['--on-accent'] = luminance(accent) > 0.45 ? '#111114' : '#ffffff';
  vars['--ui-zoom'] = String(theme.fontScale);
  vars['--wallpaper-dim'] = `${theme.dim}%`;
  if (theme.wallpaper) vars['--wallpaper'] = `url("${theme.wallpaper}")`;

  let style = document.getElementById('vesper-theme') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'vesper-theme';
    document.head.appendChild(style);
  }
  style.textContent = `:root:root{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}`;
  const root = document.documentElement;
  root.classList.toggle('dark', !light);
  root.classList.toggle('light', light);
  root.classList.toggle('has-wallpaper', Boolean(theme.wallpaper));
}

export function cachedTheme(): ThemeSettings {
  try {
    return normalizeTheme(JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'));
  } catch {
    return DEFAULT_THEME;
  }
}

export function cacheTheme(theme: ThemeSettings) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(theme));
  } catch {}
}

/** Yüklenen görseli ayar dosyasını şişirmeyecek boyuta küçültür. */
export async function fileToWallpaper(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}
