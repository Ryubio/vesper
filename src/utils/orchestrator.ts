import type { AIModel, PipelineStep } from '../types';
import { aiLabel, withEffort } from './models';

export interface OrchestrationPlan {
  kind: 'pipeline' | 'compare';
  label: string;
  steps?: PipelineStep[];
  compareIds?: string[];
  taskId?: string;
}

function normalizeTr(s: string): string {
  return s
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function inferTaskId(clause: string, model: AIModel): string {
  if (model.category === 'image' || model.capabilities?.includes('image')) return 'image';
  const c = normalizeTr(clause);
  if (/(sdxl|gorsel prompt|prompta cevir|prompt yaz)/i.test(c)) return 'sdxl-prompt';
  if (/(incele|denetle|duzelt|hata|debug|fix|iyilestir|kontrol et|revize|gozden gecir)/i.test(c)) return 'debug';
  if (/(calistir|dosya|klasor|projeyi|duzenle|olustur|kur|agent)/i.test(c)) return 'agent';
  if (/(kod|script|python|javascript|typescript|react|html|css|hesap makinesi|fonksiyon|uygulama|yazsin|yaz)/i.test(c)) return 'code';
  if (/(cevir|turkceye|ingilizceye|translate|redaksiyon)/i.test(c)) return 'translate';
  if (/(ozetle|ozet|kisalt|madde madde|analiz)/i.test(c)) return 'summarize';
  return 'chat';
}

/** "opus 5.6 high" → Opus modeli, efor high. Efor söylenmezse modelin son kullanılan eforu. */
function applyEffort(model: AIModel, clauseNorm: string): AIModel {
  const efforts = model.efforts || [];
  if (efforts.length === 0) return model;
  const wanted: [RegExp, string[]][] = [
    [/\bmax\b|\ben guclu\b/, ['max', 'ultra', 'xhigh', 'high']],
    [/\b(extra|xhigh|derin)\b/, ['xhigh', 'max', 'high']],
    [/\b(high|yuksek)\b/, ['high']],
    [/\b(medium|mid|orta|dengeli)\b/, ['medium']],
    [/\b(low|dusuk|hizli|fast)\b/, ['low', 'minimal']]
  ];
  const hit = wanted.find(([re]) => re.test(clauseNorm))?.[1].find((e) => efforts.includes(e));
  const id = withEffort(model, hit);
  return { ...model, id, displayName: aiLabel([model], id) };
}

export function matchModelInClause(clause: string, models: AIModel[]): AIModel | null {
  const c = normalizeTr(clause);
  const online = models.filter((m) => m.status === 'online');
  const pool = online.length > 0 ? online : models;
  if (pool.length === 0) return null;

  const findPool = (pred: (m: AIModel) => boolean) => {
    const matches = pool.filter(pred);
    if (matches.length === 0) return null;
    // Genel "claude/gemini" ifadesi en pahalı modele gitmesin
    const pick = matches.find((m) => !/fable|haiku|lite|nano|mini/i.test(m.modelKey)) || matches[0];
    return applyEffort(pick, c);
  };

  // Ordered from most specific to most general
  const rules: { pattern: RegExp; pred: (m: AIModel) => boolean }[] = [
    { pattern: /\b(gemini\s*neon|neon)\b/, pred: (m) => /neon/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(gemini\s*carbon|carbon)\b/, pred: (m) => /carbon/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(gemini\s*helium|helium)\b/, pred: (m) => /helium/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(gemini\s*hydrogen|hydrogen)\b/, pred: (m) => /hydrogen/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(orchestrator|orkestrator)\b/, pred: (m) => /orchestrator/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(claude\s*opus|opus)\b/, pred: (m) => /opus/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(claude\s*sonnet|sonnet)\b/, pred: (m) => /sonnet/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(claude\s*haiku|haiku)\b/, pred: (m) => /haiku/i.test(m.modelKey + m.displayName) },
    { pattern: /\bfable\b/, pred: (m) => /fable/i.test(m.modelKey + m.displayName) },
    { pattern: /\bcodex\b/, pred: (m) => m.providerId === 'codex-cli' || /codex/i.test(m.modelKey) },
    { pattern: /\bclaude\b/, pred: (m) => m.providerId === 'claude-cli' || /claude/i.test(m.displayName) },
    { pattern: /\bantigravity\b/, pred: (m) => m.providerId.startsWith('antigravity') },
    { pattern: /\bgemini\b/, pred: (m) => /gemini/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(comfyui|comfy|sdxl|a1111|forge)\b/, pred: (m) => m.category === 'image' },
    { pattern: /\b(qwen.*coder|coder)\b/, pred: (m) => m.category === 'local' && /coder|code/i.test(m.modelKey) },
    { pattern: /\bqwen\b/, pred: (m) => /qwen/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(ollama|yerel|local\s*llm)\b/, pred: (m) => m.providerId === 'ollama' || m.category === 'local' },
    { pattern: /\b(lm\s*studio|lmstudio)\b/, pred: (m) => m.providerId === 'lmstudio' },
    { pattern: /\baider\b/, pred: (m) => m.providerId === 'aider-cli' },
    { pattern: /\b(deepseek)\b/, pred: (m) => /deepseek/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(gpt|openai|chatgpt)\b/, pred: (m) => m.providerId === 'openai' || /gpt/i.test(m.modelKey) },
    { pattern: /\b(grok)\b/, pred: (m) => m.providerId === 'xai' || /grok/i.test(m.modelKey) },
    { pattern: /\b(llama)\b/, pred: (m) => /llama/i.test(m.modelKey + m.displayName) },
    { pattern: /\b(mistral|codestral)\b/, pred: (m) => /mistral|codestral/i.test(m.modelKey + m.displayName) }
  ];

  for (const r of rules) {
    if (r.pattern.test(c)) {
      const hit = findPool(r.pred);
      if (hit) return hit;
    }
  }

  // Fallback: direct match on any discovered model's short name on this PC
  for (const m of pool) {
    const shortKey = normalizeTr(m.modelKey.split(':')[0]);
    if (shortKey.length >= 4 && c.includes(shortKey)) {
      return applyEffort(m, c);
    }
  }

  return null;
}

export function parseNaturalOrchestration(prompt: string, models: AIModel[]): OrchestrationPlan | null {
  const text = prompt.trim();
  if (text.length < 12 || models.length === 0) return null;

  const norm = normalizeTr(text);

  // 1. Parallel compare detection: "hem X hem Y ...", "X ve Y karsilastir / kiyasla / ayni anda"
  const wantsCompare =
    /\b(karsilastir|kiyasla|ayni anda|yan yana|ikisine de|ikisi de)\b/.test(norm) ||
    (/\bhem\b/.test(norm) && (norm.match(/\bhem\b/g)?.length || 0) >= 2);

  if (wantsCompare && !/\b(sonra|ardindan|pesinden|daha sonra|sonrasinda)\b/.test(norm)) {
    const parts = text.split(/\b(?:ve|ile|hem|,)\b/i).filter((p) => p.trim().length > 1);
    const matchedIds: string[] = [];
    const matchedNames: string[] = [];
    for (const part of parts) {
      const m = matchModelInClause(part, models);
      if (m && !matchedIds.includes(m.id)) {
        matchedIds.push(m.id);
        matchedNames.push(m.displayName);
      }
    }
    if (matchedIds.length >= 2) {
      return {
        kind: 'compare',
        label: matchedNames.join(' vs '),
        compareIds: matchedIds.slice(0, 4),
        taskId: 'chat'
      };
    }
  }

  // 2. Sequential pipeline detection:
  // "önce ... sonra ...", "ilk ... ardından ...", "... -> ...", "1. ... 2. ..."
  const hasSeqSignal =
    /\b(sonra|ardindan|daha sonra|pesinden|sonrasinda|en son|ardindan da)\b/.test(norm) ||
    /->|→/.test(text) ||
    (/\b1\.\s+/.test(text) && /\b2\.\s+/.test(text));

  if (!hasSeqSignal) return null;

  let rawClauses: string[] = [];
  if (/->|→/.test(text)) {
    rawClauses = text.split(/\s*(?:->|→)\s*/);
  } else if (/\b1\.\s+/.test(text) && /\b2\.\s+/.test(text)) {
    rawClauses = text.split(/(?:^|\s+)\d+\.\s+/).filter((s) => s.trim());
  } else {
    rawClauses = text.split(
      /(?:,\s*|\s+)(?:daha\s+sonra|sonras[ıi]nda|ard[ıi]ndan\s+da|ard[ıi]ndan|pe[şs]inden|en\s+son|sonra)\b/i
    );
  }

  rawClauses = rawClauses.map((s) => s.trim()).filter((s) => s.length >= 4);
  if (rawClauses.length < 2) return null;

  const steps: PipelineStep[] = [];
  const names: string[] = [];

  for (let i = 0; i < rawClauses.length; i++) {
    const clause = rawClauses[i].replace(/^(?:önce|once|ilk\s+olarak|ilk|ve|sonra)\s+/i, '').trim();
    const model = matchModelInClause(clause, models);
    if (!model) continue;

    const taskId = inferTaskId(clause, model);
    steps.push({
      id: `auto-step-${i + 1}`,
      aiId: model.id,
      taskId,
      instruction: clause
    });
    names.push(model.displayName);
  }

  if (steps.length >= 2) {
    return {
      kind: 'pipeline',
      label: names.join(' → '),
      steps
    };
  }

  return null;
}
