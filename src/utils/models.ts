import type { AIModel } from '../types';

export const EFFORT_LABELS: Record<string, string> = {
  none: 'Kapalı',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent'
};

export const EFFORT_HINTS: Record<string, string> = {
  none: 'Düşünmeden yanıtlar',
  minimal: 'En kısa düşünme',
  low: 'Hızlı, az düşünür',
  medium: 'Dengeli',
  high: 'Daha derin düşünür',
  xhigh: 'Çok derin, yavaş',
  max: 'En derin, en yavaş',
  ultra: 'En derin, en yavaş',
  persistent: 'Uzun süre çalışır'
};

const EFFORT_RE = /@(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/;
const STORE_KEY = 'vesper-efforts';

export const effortLabel = (effort: string) => EFFORT_LABELS[effort] || effort;

/** "claude-cli::opus@high" → { base: "claude-cli::opus", effort: "high" } */
export function splitAiId(id: string): { base: string; effort: string } {
  const hit = EFFORT_RE.exec(id || '');
  return hit ? { base: id.slice(0, hit.index), effort: hit[1] } : { base: id || '', effort: '' };
}

export const baseAiId = (id: string) => splitAiId(id).base;

export function findModel(models: AIModel[], id: string): AIModel | undefined {
  return models.find((m) => m.id === id) || models.find((m) => m.id === baseAiId(id));
}

function rememberedEfforts(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

export function rememberEffort(id: string) {
  const { base, effort } = splitAiId(id);
  if (!effort) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...rememberedEfforts(), [base]: effort }));
  } catch {}
}

/** Modelin geçerli eforu: id'deki > son kullanılan > varsayılan. */
export function effortOf(model: AIModel | undefined, id = ''): string {
  if (!model?.efforts?.length) return '';
  const candidates = [splitAiId(id).effort, rememberedEfforts()[model.id], model.defaultEffort || ''];
  return candidates.find((e) => e && model.efforts!.includes(e)) || model.efforts[0];
}

export function withEffort(model: AIModel, effort?: string): string {
  if (!model.efforts?.length) return model.id;
  const chosen = effort && model.efforts.includes(effort) ? effort : effortOf(model);
  return `${model.id}@${chosen}`;
}

/** Kayıtlı bir id'yi bugünkü model listesine oturtur; model yoksa boş döner. */
export function resolveAiId(models: AIModel[], id: string): string {
  const model = findModel(models, id);
  return model ? withEffort(model, splitAiId(id).effort) : '';
}

export function aiLabel(models: AIModel[], id: string): string {
  const model = findModel(models, id);
  if (!model) return id;
  const effort = model.efforts?.length ? effortOf(model, id) : '';
  return effort ? `${model.displayName} · ${effortLabel(effort)}` : model.displayName;
}

/** Varsayılan: aboneliğin orta seviye modeli; en pahalı modeli kendiliğinden seçme */
export const defaultTextModel = (pool: AIModel[]): AIModel | undefined =>
  pool.find((m) => m.category === 'cloud-cli' && /sonnet|flash|neon|codex|mini/i.test(m.modelKey)) ||
  pool.find((m) => m.category === 'cloud-cli' && !/fable|opus|max|pro/i.test(m.modelKey)) ||
  pool.find((m) => m.category === 'cloud-cli' || m.category === 'cloud') ||
  pool.find((m) => m.category === 'local' && !/coder/i.test(m.modelKey)) ||
  pool[0];

export const isImageModel = (m?: AIModel) => Boolean(m && (m.category === 'image' || m.capabilities?.includes('image')));
export const isImageAiId = (id: string) => /^(comfyui|a1111)::/.test(id);
