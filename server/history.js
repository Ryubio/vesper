// Uzun sohbetler: sığan son kısım olduğu gibi, daha eskisi özet olarak AI'a gider. Hiçbir şey sessizce unutulmaz.
import { runSingleAI } from './runners.js';

const LOCAL = /^(ollama|lmstudio|local-oai-)/;
const isLocalAi = (id) => LOCAL.test(id) || /^(aider-cli|interpreter-cli)::(ollama|lmstudio)/.test(id);
const LOCAL_BUDGET = 14_000;
const CLOUD_BUDGET = 60_000;
const MAX_MESSAGE = 12_000;
const MAX_MEMO = 5000;

/** Çok uzun tek mesajın başını ve sonunu korur. */
export const clip = (text, max = MAX_MESSAGE) =>
  text.length <= max ? text : `${text.slice(0, max * 0.7)}\n\n[… ${text.length - max} karakter atlandı …]\n\n${text.slice(-max * 0.3)}`;

const transcript = (msgs, max) =>
  msgs.map((m) => `${m.role === 'user' ? 'Kullanıcı' : 'Asistan'}: ${clip(m.content, max)}`).join('\n\n');

/** Özetleyen AI yoksa ya da hata verirse: her mesajın başından kısa alıntı. */
function extractiveMemo(prev, msgs) {
  const lines = msgs.map((m) => `- ${m.role === 'user' ? 'Kullanıcı' : 'Asistan'}: ${m.content.replace(/\s+/g, ' ').slice(0, 220)}`);
  return [prev, ...lines].filter(Boolean).join('\n').slice(-MAX_MEMO);
}

/**
 * history: [{ role, content, turnId }], memo: { turnId, text } → önceki özetin kapsadığı son tur.
 * Dönüş: { history, memoText, memo } (memo yalnızca yenilendiyse dolu).
 */
export async function compactHistory({ history = [], memo, aiIds, config, signal, onStatus }) {
  const msgs = (Array.isArray(history) ? history : [])
    .filter((m) => m?.content && ['user', 'assistant'].includes(m.role))
    .map((m) => ({ ...m, content: String(m.content) }));
  const budget = aiIds.some(isLocalAi) ? LOCAL_BUDGET : CLOUD_BUDGET;

  const covered = memo?.text ? msgs.findLastIndex((m) => m.turnId === memo.turnId) : -1;
  const memoText = covered >= 0 ? String(memo.text) : '';
  const rest = msgs.slice(covered + 1);
  const size = (list) => list.reduce((n, m) => n + Math.min(m.content.length, MAX_MESSAGE), 0);
  const strip = (list) => list.map((m) => ({ role: m.role, content: clip(m.content, Math.min(MAX_MESSAGE, budget / 2)) }));
  if (size(rest) <= budget) return { history: strip(rest), memoText, memo: null };

  // Bütçenin yarısı kadar yeni mesaj kalsın; böylece özet her turda yeniden çıkarılmaz.
  let cut = rest.length;
  let used = 0;
  while (cut > 0 && used + Math.min(rest[cut - 1].content.length, MAX_MESSAGE) <= budget / 2) used += Math.min(rest[--cut].content.length, MAX_MESSAGE);
  while (cut < rest.length && rest[cut].role !== 'user') cut++;
  const old = rest.slice(0, cut);
  const recent = rest.slice(cut);
  if (old.length === 0) return { history: strip(recent), memoText, memo: null };

  onStatus?.(`Sohbetin eski kısmı özetleniyor (${old.filter((m) => m.role === 'user').length} tur)...`);
  let text = '';
  try {
    const worker = aiIds.find((id) => !/^(comfyui|a1111|aider-cli|interpreter-cli)::/.test(id));
    if (worker) {
      const res = await runSingleAI({
        config,
        aiId: worker.replace(/@\w+$/, '@low'),
        prompt: `${memoText ? `Şimdiye kadarki özet:\n${memoText}\n\n` : ''}Özete eklenecek konuşma:\n${transcript(old, budget / 8).slice(0, budget)}`,
        history: [],
        task: {
          id: 'memo',
          systemPrompt:
            'Sohbet özeti çıkarıyorsun. Konuşmayı, devam edecek bir asistanın ihtiyaç duyacağı biçimde en fazla 350 kelimeyle özetle: kullanıcının isteği ve tercihleri, alınan kararlar, adlar/sayılar/dosya yolları, yapılanlar, açık kalan işler. Konuşmanın dilinde yaz. Yalnızca özeti döndür.'
        },
        options: { temperature: 0.2, skipAnalytics: true, permissionMode: 'plan' },
        signal,
        onEvent: () => {}
      });
      text = String(res?.text || '').trim();
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  text = text ? text.slice(0, MAX_MEMO) : extractiveMemo(memoText, old);
  return { history: strip(recent), memoText: text, memo: { turnId: old[old.length - 1].turnId, text } };
}

export const memoPrompt = (text) =>
  text ? `--- Bu sohbetin daha önceki kısmının özeti ---\n${text}\n(Kullanıcı eski bir ayrıntı sorarsa buradan yararlan.)` : '';
