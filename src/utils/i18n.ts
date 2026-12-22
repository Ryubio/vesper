import en from '../i18n/en.json';

export type Lang = 'tr' | 'en';
const KEY = 'vesper-lang';
const DICT = en as Record<string, string>;

function initial(): Lang {
  const saved = localStorage.getItem(KEY);
  if (saved === 'tr' || saved === 'en') return saved;
  return /^tr\b/i.test(navigator.language || 'tr') ? 'tr' : 'en';
}

export const LANG: Lang = initial();
document.documentElement.lang = LANG;

/** Metinler dosyalar yüklenirken çevrildiği için dil değişince sayfa yenilenir. */
export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  if (lang !== LANG) location.reload();
}

/**
 * Kaynakta Türkçe duran arayüz metinlerini çevirir. Çağrıları elle yazmaya gerek yok:
 * scripts/i18n-plugin.mjs derleme sırasında sözlükte bulunan metinleri __t(...) ile sarar.
 */
export function __t(key: string, ...args: unknown[]): string {
  const text = LANG === 'en' ? DICT[key] ?? key : key;
  return args.length === 0 ? text : text.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ''));
}

let patterns: [RegExp, string][] | null = null;

/** Sunucudan çalışma anında gelen Türkçe iletiler ({0} yer tutuculu kalıplarla eşleşir). */
export function tr(text: string): string {
  if (LANG !== 'en' || !text) return text;
  if (DICT[text]) return DICT[text];
  patterns ||= Object.entries(DICT)
    .filter(([k]) => k.includes('{0}') && k.replace(/\{\d\}/g, '').trim().length > 5)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([k, v]) => [new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '([\\s\\S]*?)')}$`), v]);
  for (const [re, out] of patterns) {
    const hit = re.exec(text);
    if (hit) return out.replace(/\{(\d)\}/g, (_, i) => tr(hit[Number(i) + 1] ?? ''));
  }
  // "Claude Code (pro) · En hızlı yanıt" gibi parçalı etiketler
  return text.includes(' · ') ? text.split(' · ').map(tr).join(' · ') : text;
}
