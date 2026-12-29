import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { CLOUD_CATALOG, aiderModel, rememberClaudeModel, resolveLocalServer } from './discovery.js';
import { finishSnapshot, takeSnapshot, walkFiles } from './changes.js';
import { projectBrief, rememberProject } from './projects.js';
import { refreshPath } from './setup.js';
import { DATA_DIR, OUTPUTS_DIR, UPLOADS_DIR, getEnvApiKey, migrateAiId, resolveApiKey, splitEffort } from './store.js';
import { IS_WIN, execFileAsync, findBin, killTree, runCli, spawnCli } from './platform.js';
import { ensureService, withEffectiveEndpoints } from './services.js';
import { CLI_CATALOG } from './cli-catalog.js';
import { formatActiveMemoryPrompt, buildKnowledgeContext, relevantParts } from './knowledge.js';
import { loadTexts } from './documents.js';
import { webContext } from './websearch.js';
import { addGalleryItem, recordRunMetric } from './analytics.js';
import { HELPER_TASK, connectorSetup, helperNote, noteStatus, permissionDesk } from './connectors.js';
import { comfyParts, inpaintGraph, upscaleGraph } from './comfy-edit.js';

/** Program bulunamazsa kullanıcıya ne yapacağını söyleyen bir hata verir. */
function requireBin(label, ...names) {
  let bin = findBin(...names);
  if (!bin) {
    refreshPath(); // uygulama güncellenince içindeki aracın klasörü değişir
    bin = findBin(...names);
  }
  if (!bin) throw new Error(`${label} bu bilgisayarda bulunamadı.`);
  return bin;
}

/**
 * Abonelikle giriş yapılmış CLI'lar ortamda API anahtarı görürse ücretli API'ye geçer.
 * Anahtarları alt sürecin ortamından çıkarıyoruz ki istek hesabın üzerinden gitsin.
 */
function subscriptionEnv(...apiVars) {
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
  for (const name of [...apiVars, 'CLAUDECODE']) delete env[name];
  return env;
}

/** Durdur'a basılınca CLI'ı nazikçe, kapanmazsa zorla kapatır. */
function stopChild(child) {
  if (IS_WIN) return killTree(child.pid);
  child.kill('SIGTERM');
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }, 1500).unref();
}

export function parseAiId(aiId) {
  const idx = String(aiId || '').indexOf('::');
  if (idx === -1) return { providerId: '', modelKey: aiId || '' };
  return {
    providerId: aiId.slice(0, idx),
    modelKey: aiId.slice(idx + 2)
  };
}

export async function freeOllamaVram(config) {
  try {
    const r = await fetch(`${config.endpoints.ollama}/api/ps`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return [];
    const data = await r.json();
    const unloaded = [];
    for (const m of data.models || []) {
      await fetch(`${config.endpoints.ollama}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: m.name, keep_alive: 0 }),
        signal: AbortSignal.timeout(3000)
      }).catch(() => {});
      unloaded.push(m.name);
    }
    return unloaded;
  } catch {
    return [];
  }
}

export async function freeComfyVram(config) {
  try {
    const r = await fetch(`${config.endpoints.comfyui}/free`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
      signal: AbortSignal.timeout(2500)
    });
    return r.ok;
  } catch {
    return false;
  }
}

export async function freeLmStudioVram() {
  const lms = findBin('lms');
  return Boolean(lms) && (await runCli(lms, ['unload', '--all'], { timeout: 6000 })).code === 0;
}

// Dosya aracı olmayan modeller yapmadıkları işi "düzelttim, test ettim" diye anlatabiliyor
const NO_TOOLS_NOTE =
  'Kullanıcının dosyalarına ve terminaline erişimin yok. Dosya okuduğunu, değiştirdiğini, kod çalıştırdığını ya da test ettiğini asla söyleme. ' +
  'Kullanıcı senden böyle bir iş isterse ilk cümlede bunu yapamadığını, yalnızca öneri yazabildiğini belirt. Başka isteklerde bu konuyu açma.';
const NOTE_TASKS = new Set(['chat', 'code', 'debug', 'agent', 'plan', 'custom']);

function buildEffectiveSystemPrompt(task, customSystemPrompt, extraBlocks = []) {
  const parts = [];
  if (task?.systemPrompt) parts.push(task.systemPrompt.trim());
  if (customSystemPrompt?.trim()) parts.push(customSystemPrompt.trim());
  for (const b of extraBlocks) {
    if (b && b.trim()) parts.push(b.trim());
  }
  return parts.join('\n\n');
}

function saveImageAttachmentsToDisk(attachments = []) {
  const images = (attachments || []).filter((a) => a.kind === 'image' && a.base64);
  if (images.length === 0) return [];
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const saved = [];
  for (const img of images) {
    const match = String(img.base64).match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!match) continue;
    const ext = match[1].replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'png';
    const safeBase = path.basename(img.name || 'image', path.extname(img.name || '')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'image';
    const filename = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}_${safeBase}.${ext}`;
    const fullPath = path.join(UPLOADS_DIR, filename);
    fs.writeFileSync(fullPath, Buffer.from(match[2], 'base64'));
    saved.push({ name: img.name || filename, path: fullPath });
  }
  return saved;
}

/** Ekli metinlerden bu AI'ın kaldırabileceği kadarı; sığmayan belgeden soruyla ilgili bölümler seçilir. */
function fitTexts(attachments, prompt, budget, onEvent) {
  const texts = attachments.filter((a) => a.kind === 'text' && a.content);
  const total = texts.reduce((n, a) => n + a.content.length, 0);
  if (total <= budget) return attachments;
  // Kısa dosyalar bütün girsin, kalan yer uzunlara bölünsün
  let room = budget;
  let left = texts.length;
  const share = new Map();
  for (const a of [...texts].sort((x, y) => x.content.length - y.content.length)) {
    share.set(a, Math.min(a.content.length, Math.max(1500, Math.floor(room / left--))));
    room -= share.get(a);
  }
  onEvent({ type: 'trimmed', names: texts.filter((a) => share.get(a) < a.content.length).map((a) => a.name) });
  return attachments.map((a) => (share.has(a) && share.get(a) < a.content.length ? { ...a, partial: true, content: relevantParts(a.content, prompt, share.get(a)) } : a));
}

const INLINE_TEXT = 20_000;
/** Antigravity isteği komut satırından alır; uzun belge oraya sığmaz, dosyanın yeri söylenir. */
const pointToFiles = (attachments) =>
  attachments.filter((a) => a.kind === 'text').reduce((n, a) => n + a.content.length, 0) <= INLINE_TEXT ? attachments : attachments.map((a) => (a.path ? { ...a, onDisk: true } : a));

function textBlock(f) {
  const title = `\n\n--- ${f.earlier ? 'Bu sohbette daha önce eklenen dosya' : 'Ekli Dosya'}: ${f.name} ---\n`;
  if (f.onDisk) return `${title}Dosyanın metni burada: ${f.path}\nYanıtlamadan önce bu dosyayı oku. Yanıtında ondan yalnızca “${f.name}” diye söz et, bu yolu yazma.`;
  const fence = f.content.includes('```') ? '~~~~' : '```';
  return `${title}${f.partial ? '(Dosya uzun olduğu için yalnızca istekle ilgili bölümleri var; atlanan yerler […] ile gösterildi. Yanıtın burada yoksa bunu söyle.)\n' : ''}${fence}\n${f.content}\n${fence}`;
}

function buildUserContentWithAttachments(prompt, attachments = [], { includeImagePaths = false } = {}) {
  let text = prompt || '';
  text += (attachments || []).filter((a) => a.kind === 'text' && (a.content || a.onDisk)).map(textBlock).join('');
  if (includeImagePaths) {
    const savedImages = saveImageAttachmentsToDisk(attachments);
    if (savedImages.length > 0) {
      const imgLines = savedImages.map((s) => `- ${s.name}: ${s.path}`).join('\n');
      text += `\n\n--- Ekli Görseller (Disk Yolu) ---\n${imgLines}`;
    }
  }
  return text;
}

function normalizeChatHistory(history = [], currentPrompt, attachments = []) {
  const msgs = [];
  for (const m of history) {
    if (!m || !m.role || !m.content) continue;
    if (m.role === 'user' || m.role === 'assistant') {
      msgs.push({ role: m.role, content: String(m.content) });
    }
  }
  const finalUser = buildUserContentWithAttachments(currentPrompt, attachments);
  msgs.push({ role: 'user', content: finalUser });
  return msgs;
}

/** Ollama varsayılan 4096 jetonu aşan sohbetin başını sessizce atar; gerekiyorsa pencereyi büyüt. */
function contextWindow(messages) {
  const chars = messages.reduce((n, m) => n + m.content.length, 0);
  const need = chars / 3 + messages.reduce((n, m) => n + (m.images?.length || 0) * 1000, 0) + 1500;
  if (need <= 4096) return {};
  return { num_ctx: [8192, 16384, 32768].find((n) => n >= need) || 32768 };
}

async function runOllama({ config, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const baseUrl = await ensureService('ollama', { config, signal, onStatus: (text) => onEvent({ type: 'status', text }) });
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);
  const messages = [];
  if (sysPrompt) messages.push({ role: 'system', content: sysPrompt });
  const chatMsgs = normalizeChatHistory(history, prompt, options.attachments);

  const imageAttachments = (options.attachments || [])
    .filter((a) => a.kind === 'image' && a.base64)
    .map((a) => a.base64.replace(/^data:image\/[^;]+;base64,/, ''));

  for (let i = 0; i < chatMsgs.length; i++) {
    const m = { ...chatMsgs[i] };
    if (i === chatMsgs.length - 1 && imageAttachments.length > 0) {
      m.images = imageAttachments;
    }
    messages.push(m);
  }

  onEvent({ type: 'status', text: `Ollama (${modelKey}) yanıt hazırlıyor...` });

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelKey,
      messages,
      stream: true,
      options: {
        temperature: typeof options.temperature === 'number' ? options.temperature : 0.7,
        ...(options.maxTokens ? { num_predict: options.maxTokens } : {}),
        ...contextWindow(messages)
      }
    }),
    signal
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama hatası (${res.status}): ${body || res.statusText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let evalCount = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let chunk;
      try {
        chunk = JSON.parse(line);
      } catch {
        continue;
      }
      if (chunk.error) throw new Error(chunk.error);
      if (chunk.message?.thinking) {
        onEvent({ type: 'thinking', delta: chunk.message.thinking });
      }
      if (chunk.message?.content) {
        fullText += chunk.message.content;
        onEvent({ type: 'token', delta: chunk.message.content });
      }
      if (chunk.done) {
        evalCount = chunk.eval_count || 0;
      }
    }
  }

  const stats = {
    durationMs: Date.now() - start,
    chars: fullText.length,
    tokens: evalCount,
    provider: 'Ollama',
    model: modelKey
  };
  onEvent({ type: 'done', stats });
  return { text: fullText, stats };
}

const ensureLmStudioRunning = (config, onEvent, signal) =>
  ensureService('lmstudio', { config, signal, onStatus: (text) => onEvent({ type: 'status', text }) });

async function runOpenAICompat({
  baseUrl,
  apiKey,
  providerLabel,
  modelKey,
  prompt,
  history,
  task,
  options,
  signal,
  onEvent,
  extraHeaders = {}
}) {
  const start = Date.now();
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);
  const messages = [];
  if (sysPrompt) messages.push({ role: 'system', content: sysPrompt });

  const chatMsgs = normalizeChatHistory(history, prompt, options.attachments);
  const imageAttachments = (options.attachments || []).filter((a) => a.kind === 'image' && a.base64);

  for (let i = 0; i < chatMsgs.length; i++) {
    const m = chatMsgs[i];
    if (i === chatMsgs.length - 1 && imageAttachments.length > 0) {
      messages.push({
        role: 'user',
        content: [
          { type: 'text', text: m.content },
          ...imageAttachments.map((img) => ({
            type: 'image_url',
            image_url: { url: img.base64 }
          }))
        ]
      });
    } else {
      messages.push(m);
    }
  }

  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  onEvent({ type: 'status', text: `${providerLabel} (${modelKey}) yanıt akışı bekleniyor...` });

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${cleanBase}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: modelKey,
      messages,
      stream: true,
      // OpenAI'nin akıl yürütme modelleri sıcaklık ayarını reddeder.
      ...(/^(o\d|gpt-[5-9])/i.test(modelKey)
        ? options.maxTokens ? { max_completion_tokens: options.maxTokens } : {}
        : {
            temperature: typeof options.temperature === 'number' ? options.temperature : 0.7,
            ...(options.maxTokens ? { max_tokens: options.maxTokens } : {})
          })
    }),
    signal
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${providerLabel} API hatası (${res.status}): ${body.slice(0, 400) || res.statusText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let usageTokens = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      if (chunk.error?.message) throw new Error(chunk.error.message);
      const delta = chunk.choices?.[0]?.delta;
      if (delta?.reasoning_content || delta?.reasoning) {
        onEvent({ type: 'thinking', delta: delta.reasoning_content || delta.reasoning });
      }
      if (delta?.content) {
        fullText += delta.content;
        onEvent({ type: 'token', delta: delta.content });
      }
      if (chunk.usage?.total_tokens) {
        usageTokens = chunk.usage.total_tokens;
      }
    }
  }

  const stats = {
    durationMs: Date.now() - start,
    chars: fullText.length,
    tokens: usageTokens,
    provider: providerLabel,
    model: modelKey
  };
  onEvent({ type: 'done', stats });
  return { text: fullText, stats };
}

async function runAnthropicApi({ apiKey, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);
  const chatMsgs = normalizeChatHistory(history, prompt, options.attachments);
  const imageAttachments = (options.attachments || []).filter((a) => a.kind === 'image' && a.base64);
  if (imageAttachments.length > 0 && chatMsgs.length > 0) {
    const last = chatMsgs[chatMsgs.length - 1];
    const blocks = [];
    for (const img of imageAttachments) {
      const match = String(img.base64).match(/^data:(image\/[^;]+);base64,(.+)$/);
      if (match) {
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: match[1], data: match[2] }
        });
      }
    }
    blocks.push({ type: 'text', text: String(last.content || '') });
    last.content = blocks;
  }

  onEvent({ type: 'status', text: `Anthropic API (${modelKey}) yanıt veriyor...` });

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: modelKey,
      max_tokens: options.maxTokens || 4096,
      temperature: typeof options.temperature === 'number' ? options.temperature : 0.7,
      ...(sysPrompt ? { system: sysPrompt } : {}),
      messages: chatMsgs,
      stream: true
    }),
    signal
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Anthropic API hatası (${res.status}): ${body.slice(0, 400)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let outputTokens = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      if (chunk.type === 'content_block_delta') {
        if (chunk.delta?.type === 'thinking_delta' && chunk.delta.thinking) {
          onEvent({ type: 'thinking', delta: chunk.delta.thinking });
        }
        if (chunk.delta?.type === 'text_delta' && chunk.delta.text) {
          fullText += chunk.delta.text;
          onEvent({ type: 'token', delta: chunk.delta.text });
        }
      }
      if (chunk.type === 'message_delta' && chunk.usage?.output_tokens) {
        outputTokens = chunk.usage.output_tokens;
      }
      if (chunk.type === 'error') {
        throw new Error(chunk.error?.message || 'Anthropic akış hatası');
      }
    }
  }

  const stats = {
    durationMs: Date.now() - start,
    chars: fullText.length,
    tokens: outputTokens,
    provider: 'Anthropic API',
    model: modelKey
  };
  onEvent({ type: 'done', stats });
  return { text: fullText, stats };
}

async function runGeminiApi({ apiKey, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);
  const chatMsgs = normalizeChatHistory(history, prompt, options.attachments);
  const imageAttachments = (options.attachments || []).filter((a) => a.kind === 'image' && a.base64);

  const contents = chatMsgs.map((m, idx) => {
    const parts = [{ text: m.content }];
    if (idx === chatMsgs.length - 1 && imageAttachments.length > 0) {
      for (const img of imageAttachments) {
        const match = img.base64.match(/^data:(image\/[^;]+);base64,(.+)$/);
        if (match) {
          parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
        }
      }
    }
    return {
      role: m.role === 'assistant' ? 'model' : 'user',
      parts
    };
  });

  onEvent({ type: 'status', text: `Google Gemini (${modelKey}) yanıt veriyor...` });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelKey
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents,
      ...(sysPrompt ? { systemInstruction: { parts: [{ text: sysPrompt }] } } : {}),
      generationConfig: {
        temperature: typeof options.temperature === 'number' ? options.temperature : 0.7,
        ...(options.maxTokens ? { maxOutputTokens: options.maxTokens } : {})
      }
    }),
    signal
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Gemini API hatası (${res.status}): ${body.slice(0, 400)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let totalTokens = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      let chunk;
      try {
        chunk = JSON.parse(payload);
      } catch {
        continue;
      }
      const parts = chunk.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part.thought && part.text) {
          onEvent({ type: 'thinking', delta: part.text });
        } else if (part.text) {
          fullText += part.text;
          onEvent({ type: 'token', delta: part.text });
        }
      }
      if (chunk.usageMetadata?.totalTokenCount) {
        totalTokens = chunk.usageMetadata.totalTokenCount;
      }
    }
  }

  const stats = {
    durationMs: Date.now() - start,
    chars: fullText.length,
    tokens: totalTokens,
    provider: 'Google Gemini',
    model: modelKey
  };
  onEvent({ type: 'done', stats });
  return { text: fullText, stats };
}

function formatPromptWithHistory(history, prompt, attachments) {
  const current = buildUserContentWithAttachments(prompt, attachments, { includeImagePaths: true });
  // Sığdırma işi history.js'te yapıldı; burada kırpma yok.
  const recent = history || [];
  if (recent.length === 0) return current;
  const transcript = recent
    .map((m) => `${m.role === 'user' ? 'Kullanıcı' : 'Asistan'}: ${m.content}`)
    .join('\n\n');
  return `Önceki konuşma bağlamı:\n${transcript}\n\nYeni istek:\n${current}`;
}

/** Bu AI'a eklerle birlikte kaç harflik metin verilebilir? */
async function textBudget({ providerId, modelKey, viaAider, cliDef, config, around, signal, onEvent }) {
  if (viaAider) return INLINE_TEXT;
  if (cliDef) return cliDef.stdin ? 150_000 : IS_WIN ? 12_000 : 80_000; // komut satırının uzunluk sınırı var
  if (providerId === 'ollama' || providerId.startsWith('local-oai-')) return Math.max(4000, 42_000 - around);
  if (providerId === 'lmstudio') {
    const tokens = await lmStudioContext(await ensureLmStudioRunning(config, onEvent, signal), modelKey, onEvent);
    return Math.max(2500, Math.floor((tokens - 1500) * 2.6) - around);
  }
  return 200_000;
}

const LM_CONTEXT = 16_384;
/** LM Studio modeli küçük bir bellekle (4096) açar; uzun metin gelecekse daha genişiyle açtırılır. Kaç jeton aldığını döner. */
async function lmStudioContext(base, modelKey, onEvent) {
  const read = async () => {
    const res = await fetch(`${base}/api/v0/models`, { signal: AbortSignal.timeout(4000) });
    return ((await res.json()).data || []).find((m) => m.id === modelKey) || {};
  };
  try {
    const now = await read();
    if (now.loaded_context_length) return now.loaded_context_length;
    const lms = findBin('lms');
    if (!lms) return 4096;
    onEvent({ type: 'status', text: 'Model uzun metin için açılıyor...' });
    const { code } = await runCli(lms, ['load', modelKey, '--context-length', String(Math.min(LM_CONTEXT, now.max_context_length || LM_CONTEXT)), '--ttl', '3600', '--yes'], { timeout: 180_000 });
    return (code === 0 && (await read()).loaded_context_length) || 4096;
  } catch {
    return 4096;
  }
}

const hasImages = (options) => (options.attachments || []).some((a) => a.kind === 'image' && a.base64);

function imageBlocks(options) {
  return (options.attachments || [])
    .map((a) => (a.kind === 'image' ? /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(a.base64 || '') : null))
    .filter(Boolean)
    .map(([, media_type, data]) => ({ type: 'image', source: { type: 'base64', media_type, data } }));
}

const LIMIT_RE =
  /(usage|session|weekly|daily|message|request|token|rate|spend\w*)[\s-]*limit|limit (reached|exceeded)|(hit|reached|exceeded) your .{0,20}(limit|quota)|quota|rate.?limit|too many requests|\b429\b|resource.?exhausted|insufficient.?(credit|balance|quota)|out of (credits|extra usage)/i;
const AUTH_RE = /not logged in|please (log|sign) ?in|\/login|unauthorized|\b401\b|invalid.{0,12}(api.?key|token)|authentication|oauth/i;
export const isLimitText = (text) => LIMIT_RE.test(text || '');

/** Arayüz hataya göre "şununla devam et" ya da "giriş yap" gösterebilsin. */
export function errorKind(message) {
  if (isLimitText(message)) return 'limit';
  if (AUTH_RE.test(message || '')) return 'auth';
  return '';
}

async function runAntigravityCli({ config, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const agyBin = requireBin('Antigravity CLI (agy)', 'agy');
  const workDir = options.workDir && fs.existsSync(options.workDir) ? options.workDir : config.defaultWorkDir;
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);
  const basePrompt = formatPromptWithHistory(history, prompt, options.attachments);
  const permMode = options.permissionMode || 'plan';
  // Antigravity'de efor, model adının son ekidir (gemini-4-neon + high → gemini-4-neon-high).
  const effectiveModel = options.effort ? `${modelKey}-${options.effort}` : modelKey;
  const modeNote =
    permMode === 'plan'
      ? 'Not: Salt-Okunur (Plan) modundasın. Dosya okuma/arama araçlarını kullanabilirsin ancak `run_command` veya dosya değiştirme araçlarını çağırma.'
      : '';
  // İstek başta durur: Antigravity sohbetin adını ilk satırdan üretir
  const fullPrompt = [basePrompt, sysPrompt, modeNote].filter(Boolean).join('\n\n---\n');

  const args = ['-p', fullPrompt, '--output-format', 'stream-json', '--disable-slash-commands'];
  if (options.resumeId) args.push('--conversation', options.resumeId);
  if (effectiveModel && effectiveModel !== 'default') {
    args.push('--model', effectiveModel);
  }
  if (workDir) {
    args.push('--add-dir', workDir);
  }
  if (hasImages(options) || (options.attachments || []).some((a) => a.onDisk)) args.push('--add-dir', UPLOADS_DIR);
  if (permMode === 'bypassPermissions') {
    args.push('--dangerously-skip-permissions');
  } else if (permMode === 'acceptEdits') {
    args.push('--mode', 'accept-edits');
  } else {
    args.push('--mode', 'plan');
  }

  onEvent({ type: 'status', text: `Antigravity (${effectiveModel}) çalışıyor...` });

  return await new Promise((resolve, reject) => {
    const child = spawnCli(agyBin, args, {
      cwd: workDir,
      env: subscriptionEnv(),
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let buffer = '';
    let stderrText = '';
    let fullText = '';
    let totalTokens = 0;
    const seenToolIds = new Set();

    const processJsonLine = (line) => {
      if (!line.trim()) return;
      let evt;
      try {
        evt = JSON.parse(line);
      } catch {
        return;
      }
      if (evt.event === 'init' && evt.conversation_id && options.keepThread) {
        onEvent({ type: 'thread', thread: { id: evt.conversation_id, workDir } });
      } else if (evt.event === 'step_update' && evt.step_update) {
        const su = evt.step_update;
        if (su.step_type === 'agent_response') {
          const chunk = su.text_delta || su.text || su.content || '';
          if (chunk) {
            fullText += chunk;
            onEvent({ type: 'token', delta: chunk });
          }
        } else if (su.step_type === 'thinking' && (su.text_delta || su.text)) {
          onEvent({ type: 'thinking', delta: su.text_delta || su.text });
        } else if (su.step_type === 'tool' && su.tool_name) {
          const tid = String(su.step_index ?? `${su.tool_name}-${seenToolIds.size}`);
          if (!seenToolIds.has(tid)) {
            seenToolIds.add(tid);
            onEvent({
              type: 'tool',
              id: tid,
              name: su.tool_name,
              input: su.tool_info
            });
          } else if (su.tool_info) {
            const infoStr = typeof su.tool_info === 'string' ? su.tool_info : JSON.stringify(su.tool_info);
            onEvent({
              type: 'tool_result',
              toolUseId: tid,
              preview: infoStr.slice(0, 300),
              isError: /"error"\s*:/.test(infoStr)
            });
          }
        }
        if (su.usage?.total_tokens) totalTokens = Math.max(totalTokens, su.usage.total_tokens);
      } else if (evt.event === 'result' && evt.result) {
        if (evt.result.usage?.total_tokens) totalTokens = Math.max(totalTokens, evt.result.usage.total_tokens);
        const resText = evt.result.response || evt.result.text || evt.result.content || '';
        if (!fullText && resText) {
          fullText = resText;
          onEvent({ type: 'token', delta: resText });
        }
        if (evt.result.error) {
          stderrText += (stderrText ? '\n' : '') + (typeof evt.result.error === 'string' ? evt.result.error : JSON.stringify(evt.result.error));
        }
      }
    };

    const onAbort = () => {
      stopChild(child);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        processJsonLine(line);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrText += chunk;
    });

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Antigravity CLI başlatılamadı: ${err.message}`));
    });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (buffer.trim()) {
        processJsonLine(buffer);
        buffer = '';
      }
      if ((!fullText || isLimitText(stderrText)) && !signal?.aborted) {
        const detail = stderrText.trim().slice(-500);
        return reject(
          new Error(
            detail
              ? `Antigravity CLI hatası (${code ?? 0}): ${detail}`
              : 'Antigravity CLI araç adımından sonra metin yanıtı döndürmedi (alt çubuktan izin modunu "Tam Otomatik" seçerek tekrar deneyin).'
          )
        );
      }
      const stats = {
        durationMs: Date.now() - start,
        chars: fullText.length,
        tokens: totalTokens,
        provider: 'Antigravity CLI',
        model: modelKey
      };
      onEvent({ type: 'done', stats });
      resolve({ text: fullText, stats });
    });
  });
}

async function runClaudeCli({ config, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const claudeBin = requireBin('Claude Code', 'claude');

  const isAgentMode = task?.id === 'agent' || Boolean(options.enableTools);
  const workDir = options.workDir && fs.existsSync(options.workDir) ? options.workDir : config.defaultWorkDir;
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);

  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--model',
    modelKey || 'sonnet'
  ];
  // Yalnızca kullanıcının sohbeti Claude'un kaydına girer; hakem, özet, zamanlı iş gibi yan işler girmez
  if (!options.keepThread) args.push('--no-session-persistence');
  else if (options.resumeId) args.push('--resume', options.resumeId);
  else args.push('--name', prompt.replace(/\s+/g, ' ').trim().slice(0, 60));

  const effort = options.effort || 'medium';
  args.push('--effort', effort);

  if (isAgentMode) {
    args.push('--tools', 'default');
    const perm = options.permissionMode || 'plan';
    if (perm === 'bypassPermissions') {
      args.push('--permission-mode', 'bypassPermissions', '--allow-dangerously-skip-permissions');
    } else if (perm === 'acceptEdits') {
      args.push('--permission-mode', 'acceptEdits');
    } else {
      args.push('--permission-mode', 'plan');
    }
  } else if (options.useWeb) {
    // Bağlantılar açıkken sayfa açılmaz: bir sayfadaki gizli talimat, okunan özel bilgiyi adrese ekleyip dışarı taşıyabilir
    const tools = options.useConnectors && config.connectors.on.length ? 'WebSearch' : 'WebSearch,WebFetch';
    args.push('--tools', tools, '--allowedTools', tools);
  } else {
    args.push('--tools', '');
  }

  if (sysPrompt) {
    args.push('--append-system-prompt', sysPrompt);
  }
  const images = imageBlocks(options);
  const links = connectorSetup(config, options.useConnectors, isAgentMode);
  args.push(...links.args);
  const answer = links.allowed && permissionDesk(links.allowed, onEvent, signal);
  if (images.length > 0 || answer) args.push('--input-format', 'stream-json');

  onEvent({
    type: 'status',
    text: isAgentMode
      ? `Claude Code (${modelKey} · ${effort}) ajan modunda başlatıldı → ${workDir}`
      : `Claude Code (${modelKey} · ${effort}) yanıt veriyor...`
  });

  // Görseller dosya yolu olarak değil doğrudan verilir: sohbet modunda Claude'un dosya okuma aracı yok.
  const fullPrompt = formatPromptWithHistory(history, prompt, (options.attachments || []).filter((a) => a.kind !== 'image'));

  return await new Promise((resolve, reject) => {
    const child = spawnCli(claudeBin, args, {
      cwd: workDir,
      env: { ...subscriptionEnv('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'), ...links.env },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    const send = (msg) => child.stdin.writable && child.stdin.write(`${JSON.stringify(msg)}\n`);

    let buffer = '';
    let stderrText = '';
    let fullText = '';
    let streamedViaPartial = false;
    let resultError = '';
    let totalTokens = 0;

    const onAbort = () => {
      stopChild(child);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        let evt;
        try {
          evt = JSON.parse(line);
        } catch {
          continue;
        }

        if (evt.type === 'control_request' && answer && evt.request?.subtype === 'can_use_tool') {
          answer(evt.request).then((response) => send({ type: 'control_response', response: { subtype: 'success', request_id: evt.request_id, response } }));
        } else if (evt.type === 'system' && evt.subtype === 'init') {
          rememberClaudeModel(modelKey, evt.model);
          const unlinked = answer ? noteStatus(evt.mcp_servers) : [];
          if (unlinked.length) onEvent({ type: 'unlinked', names: unlinked });
          if (options.keepThread && evt.session_id) onEvent({ type: 'thread', thread: { id: evt.session_id, workDir } });
        } else if (evt.type === 'stream_event' && evt.event) {
          const e = evt.event;
          if (e.type === 'content_block_delta') {
            if (e.delta?.type === 'text_delta' && e.delta.text) {
              streamedViaPartial = true;
              fullText += e.delta.text;
              onEvent({ type: 'token', delta: e.delta.text });
            } else if (e.delta?.type === 'thinking_delta' && e.delta.thinking) {
              onEvent({ type: 'thinking', delta: e.delta.thinking });
            }
          }
        } else if (evt.type === 'assistant' && Array.isArray(evt.message?.content)) {
          for (const block of evt.message.content) {
            if (block.type === 'tool_use') {
              onEvent({
                type: 'tool',
                id: block.id,
                name: block.name,
                input: block.input
              });
            } else if (block.type === 'text' && block.text && !streamedViaPartial) {
              fullText += block.text;
              onEvent({ type: 'token', delta: block.text });
            }
          }
          // Reset per-turn partial flag for multi-turn agentic tool loops
          streamedViaPartial = false;
        } else if (evt.type === 'user' && Array.isArray(evt.message?.content)) {
          for (const block of evt.message.content) {
            if (block.type === 'tool_result') {
              const raw =
                typeof block.content === 'string'
                  ? block.content
                  : Array.isArray(block.content)
                  ? block.content.map((c) => c.text || '').join('\n')
                  : '';
              onEvent({
                type: 'tool_result',
                toolUseId: block.tool_use_id,
                preview: raw.slice(0, 600),
                isError: Boolean(block.is_error)
              });
            }
          }
        } else if (evt.type === 'result') {
          child.stdin.end(); // izin sorulabilsin diye açık tutuluyordu
          if (evt.usage) {
            totalTokens =
              (evt.usage.input_tokens || 0) +
              (evt.usage.output_tokens || 0) +
              (evt.usage.cache_read_input_tokens || 0);
          }
          if (evt.is_error) {
            resultError = String(evt.result || (evt.errors || []).join('\n') || evt.subtype || '');
          } else if (!fullText && typeof evt.result === 'string' && evt.result) {
            fullText = evt.result;
            onEvent({ type: 'token', delta: evt.result });
          }
        }
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrText += chunk;
    });

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Claude CLI çalıştırılamadı: ${err.message}`));
    });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) {
        const stats = {
          durationMs: Date.now() - start,
          chars: fullText.length,
          tokens: totalTokens,
          provider: 'Claude Code',
          model: modelKey,
          aborted: true
        };
        onEvent({ type: 'done', stats });
        return resolve({ text: fullText, stats });
      }
      if (resultError || (code !== 0 && !fullText)) {
        const detail = (resultError || stderrText).trim().slice(-500);
        return reject(new Error(`Claude Code hata ile sonlandı${code ? ` (kod ${code})` : ''}: ${detail}`));
      }
      const stats = {
        durationMs: Date.now() - start,
        chars: fullText.length,
        tokens: totalTokens,
        provider: 'Claude Code',
        model: modelKey
      };
      onEvent({ type: 'done', stats });
      resolve({ text: fullText, stats });
    });

    child.stdin.on('error', () => {}); // süreç erken kapanırsa EPIPE sunucuyu düşürmesin
    if (images.length === 0 && !answer) return child.stdin.end(fullPrompt);
    send({ type: 'user', message: { role: 'user', content: [...images, { type: 'text', text: fullPrompt }] } });
    if (!answer) child.stdin.end();
  });
}

const AIDER_BYTES = 48 * 1024; // yerel modelin bağlamına sığsın (~12 bin token)
/**
 * Aider yalnızca kendisine verilen dosyaları görür: seçilenler, yoksa istekte adı geçenler,
 * o da yoksa küçük projenin tamamı. Kalanını (git projesinde) Aider kendi haritasından ister.
 */
export async function aiderFiles(workDir, chosen = [], prompt = '') {
  const { files } = await walkFiles(workDir, { maxFiles: 3000 });
  const text = [...files].filter(([name, f]) => f.size <= 200_000 && !/\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|7z|exe|dll|so|bin|gguf|safetensors|mp[34]|wav|ogg|ttf|woff2?|sqlite|db|lock)$|(^|\/)package-lock\.json$/i.test(name));
  if (chosen.length) return text.map(([n]) => n).filter((n) => chosen.some((c) => n === c || n.startsWith(`${c.replace(/\/$/, '')}/`))).slice(0, 60);
  const words = new Set(prompt.toLowerCase().split(/[^\p{L}\p{N}_./-]+/u).map((w) => w.replace(/^\.\/|[.,]+$/g, '')));
  const named = text.map(([n]) => n).filter((n) => words.has(n.toLowerCase()) || words.has(path.posix.basename(n).toLowerCase()));
  if (named.length) return named.slice(0, 20);
  return text.length <= 25 && text.reduce((sum, [, f]) => sum + f.size, 0) <= AIDER_BYTES ? text.map(([n]) => n) : [];
}

async function runAiderCli({ config, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const aiderBin = requireBin('Aider', 'aider');
  const workDir = options.workDir && fs.existsSync(options.workDir) ? options.workDir : config.defaultWorkDir;
  const sysPrompt = buildEffectiveSystemPrompt(task, options.systemPrompt);
  const promptWithFiles = formatPromptWithHistory(history, prompt, options.attachments);
  const effectivePrompt = sysPrompt ? `${sysPrompt}\n\nGörev: ${promptWithFiles}` : promptWithFiles;

  onEvent({ type: 'status', text: `Aider (${modelKey}) çalıştırılıyor → ${workDir}` });

  const env = {
    ...process.env,
    OLLAMA_API_BASE: config.endpoints.ollama,
    NO_COLOR: '1',
    TERM: 'dumb'
  };
  for (const [k, envName] of [
    ['openai', 'OPENAI_API_KEY'],
    ['anthropic', 'ANTHROPIC_API_KEY'],
    ['gemini', 'GEMINI_API_KEY'],
    ['openrouter', 'OPENROUTER_API_KEY'],
    ['deepseek', 'DEEPSEEK_API_KEY']
  ]) {
    const val = resolveApiKey(config, k);
    if (val) env[envName] = val;
  }

  let effectiveModel = modelKey;
  if (modelKey.startsWith('lmstudio/')) {
    const lmBase = await ensureLmStudioRunning(config, onEvent, signal);
    env.OPENAI_API_BASE = `${lmBase}/v1`;
    env.OPENAI_API_KEY = 'lm-studio';
    effectiveModel = `openai/${modelKey.slice('lmstudio/'.length)}`;
  }

  if (modelKey.startsWith('ollama')) {
    env.OLLAMA_API_BASE = await ensureService('ollama', { config, signal, onStatus: (text) => onEvent({ type: 'status', text }) });
  }

  // Salt-Okunur modda Aider'ın dosya değiştirmesini gerçekten engelle.
  const readOnly = !['acceptEdits', 'bypassPermissions'].includes(options.permissionMode);
  const files = await aiderFiles(workDir, (options.project?.files || []).map(String), prompt);
  const inGit = await execFileAsync('git', ['-C', workDir, 'rev-parse', '--is-inside-work-tree'], { timeout: 5000 }).then((r) => r.stdout.trim() === 'true', () => false);
  // Aider git projesinde klasöre önbellek bırakır; önceden yoksa iş bitince silinir
  const mapCache = path.join(workDir, '.aider.tags.cache.v4');
  const hadCache = fs.existsSync(mapCache);
  const bigLocal = /^(lmstudio|ollama)/.test(modelKey) && Number(modelKey.match(/(\d+)b\b/i)?.[1]) >= 14;
  const args = [
    // Büyük yerel modeller yalnızca değişen satırları yazsın; küçükler bunu beceremez, dosyayı baştan yazar
    ...(readOnly ? ['--dry-run', '--chat-mode', 'ask'] : bigLocal ? ['--edit-format', 'diff'] : []),
    ...files.flatMap((f) => ['--file', path.join(workDir, f)]),
    '--model',
    effectiveModel,
    '--message',
    effectivePrompt,
    '--yes-always',
    '--no-auto-commits',
    '--no-pretty',
    '--no-suggest-shell-commands',
    // LM Studio modelleri dosya işinde dakikalarca düşünebiliyor; doğrudan düzeltmeyi yazsınlar
    ...(modelKey.startsWith('lmstudio/') ? ['--reasoning-effort', 'none', '--no-check-model-accepts-settings'] : []),
    '--no-show-model-warnings', // --yes-always ile belge sayfasını tarayıcıda açıyor
    '--no-detect-urls',
    '--no-analytics', // --yes-always istatistik iznini kullanıcı adına kabul ediyor
    ...(inGit ? ['--subtree-only', '--no-gitignore', '--no-dirty-commits'] : ['--no-git']),
    // Geçmiş dosyaları kullanıcının proje klasörüne saçılmasın
    '--chat-history-file',
    path.join(DATA_DIR, 'aider.chat.history.md'),
    '--input-history-file',
    path.join(DATA_DIR, 'aider.input.history')
  ];

  return await new Promise((resolve, reject) => {
    const child = spawnCli(aiderBin, args, {
      cwd: workDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let fullText = '';
    let stderrText = '';

    const onAbort = () => {
      stopChild(child);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    // Aider'ın açılış ve sayaç satırları yanıta karışmasın
    let pendingLine = '';
    const NOISE = /^(Detected dumb terminal|Aider v\d|Model: |Main model: |Weak model: |Git repo: |Repo-map: |Tokens: |reasoning none|Initial repo scan|Added .* to the chat\.?$|Restored previous conversation)/;
    let thinking = false;
    const pass = (text) => {
      if (/^► \*\*(THINKING|ANSWER)\*\*/.test(text)) {
        thinking = text.includes('THINKING');
        return;
      }
      if (!text || /^-{12,14}\s*$/.test(text) || NOISE.test(text.trim()) || (!fullText && !text.trim())) return;
      if (thinking) return onEvent({ type: 'thinking', delta: text });
      fullText += text;
      onEvent({ type: 'token', delta: text });
    };
    child.stdout.on('data', (chunk) => {
      const lines = (pendingLine + chunk).split(/(?<=\n)/);
      pendingLine = lines.length > 0 && !lines[lines.length - 1].endsWith('\n') ? lines.pop() : '';
      lines.forEach(pass);
    });
    child.stdout.on('end', () => pass(pendingLine));

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrText += chunk;
    });

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Aider başlatılamadı: ${err.message}`));
    });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (!hadCache) fs.rmSync(mapCache, { recursive: true, force: true });
      if (code !== 0 && !fullText) {
        return reject(new Error(`Aider hata verdi (${code}): ${stderrText.trim().slice(-500)}`));
      }
      const stats = {
        durationMs: Date.now() - start,
        chars: fullText.length,
        tokens: 0,
        provider: 'Aider',
        model: modelKey.replace(/^(ollama_chat|lmstudio|anthropic|gemini|deepseek|openrouter)\//, '')
      };
      onEvent({ type: 'done', stats });
      resolve({ text: fullText, stats });
    });
  });
}

async function runComfyUI({ config, modelKey, prompt, options, signal, onEvent }) {
  const start = Date.now();
  const edit = options.imageEdit?.op === 'inpaint' || options.imageEdit?.op === 'upscale' ? options.imageEdit : null;
  let finalPrompt = ((edit?.op === 'upscale' && edit.prompt) || prompt || '').trim();
  if (!finalPrompt) throw new Error('Görsel üretimi için bir açıklama (prompt) yazmalısınız.');
  const baseUrl = await ensureService('comfyui', { config, signal, onStatus: (text) => onEvent({ type: 'status', text }) });

  // Optional LLM prompt enhancement before ComfyUI
  if (options.enhancePrompt && options.enhancerAiId && edit?.op !== 'upscale') {
    onEvent({ type: 'status', text: 'Prompt seçili LLM ile SDXL formatına dönüştürülüyor...' });
    let enhanced = '';
    await runSingleAI({
      config,
      aiId: options.enhancerAiId,
      prompt: finalPrompt,
      history: [],
      task: {
        id: 'sdxl-prompt',
        systemPrompt: edit
          ? 'The user painted over a part of an image and says what should appear there. Rewrite it as a short, concrete English image prompt (a phrase, not a scene) describing only that content, with matching material and lighting. Return ONLY the English phrase.'
          : 'You are an expert SDXL prompt engineer. Rewrite the user request into a concise, vivid English SDXL image prompt with composition, lighting, style and quality tags. Return ONLY the raw English prompt string.'
      },
      options: { temperature: 0.6 },
      signal,
      onEvent: (evt) => {
        if (evt.type === 'token') enhanced += evt.delta;
      }
    });
    if (enhanced.trim()) {
      finalPrompt = enhanced.trim().replace(/^["']|["']$/g, '');
      onEvent({
        type: 'token',
        delta: `**Optimize Edilmiş SDXL Prompt:**\n> ${finalPrompt}\n\n`
      });
    }
    // İyileştirici LLM ekran kartında kalırsa çizim VRAM yetersizliğinden düşer.
    if (config.autoVramHandoff !== false) await Promise.all([freeOllamaVram(config), freeLmStudioVram()]);
  }

  let width = Number(options.imageWidth) || 1024;
  let height = Number(options.imageHeight) || 1024;
  const steps = Math.min(60, Math.max(8, Number(options.imageSteps) || 24));
  const cfgScale = Math.min(15, Math.max(1, Number(options.imageCfg) || 6.5));
  const seed = options.imageSeed ? Number(options.imageSeed) : Math.floor(Math.random() * 2 ** 32);
  const denoise = Math.min(1, Math.max(0.2, Number(options.imageDenoise) || 0.65));
  const loraName = (options.loraName || '').trim();
  const loraStrength = Math.min(1.5, Math.max(0.1, Number(options.loraStrength) || 0.8));
  const negativePrompt =
    options.negativePrompt ||
    'lowres, bad anatomy, bad hands, blurry, watermark, signature, text, cropped, worst quality, low quality, jpeg artifacts';

  // Optional Img2Img: either attached image or existing gallery image filename
  let uploadedImgName = '';
  const attachedImg = (options.attachments || []).find((a) => a.kind === 'image' && a.base64);
  let imgBuffer = null;
  let imgUploadFilename = `vesper_ref_${Date.now()}.png`;

  if (options.initImageFilename) {
    const safeName = path.basename(String(options.initImageFilename));
    const localRef = path.join(OUTPUTS_DIR, safeName);
    if (fs.existsSync(localRef)) {
      imgBuffer = fs.readFileSync(localRef);
      imgUploadFilename = safeName;
    }
  } else if (attachedImg?.base64) {
    const match = attachedImg.base64.match(/^data:image\/[^;]+;base64,(.+)$/);
    if (match) {
      imgBuffer = Buffer.from(match[1], 'base64');
      imgUploadFilename = attachedImg.name || imgUploadFilename;
    }
  }

  const upload = async (buffer, name) => {
    const form = new FormData();
    form.append('image', new Blob([buffer], { type: 'image/png' }), name);
    form.append('overwrite', 'true');
    const upRes = await fetch(`${baseUrl}/upload/image`, { method: 'POST', body: form, signal });
    return upRes.ok ? (await upRes.json()).name || name : '';
  };
  if (imgBuffer) {
    onEvent({ type: 'status', text: 'Referans görsel ComfyUI’ye yükleniyor (Img2Img)...' });
    uploadedImgName = await upload(imgBuffer, imgUploadFilename);
  }
  if (edit && !uploadedImgName) throw new Error('Düzenlenecek görsel bulunamadı; silinmiş olabilir.');

  const workflow = {
    '4': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: modelKey }
    },
    '6': {
      class_type: 'CLIPTextEncode',
      inputs: { text: finalPrompt, clip: loraName ? ['10', 1] : ['4', 1] }
    },
    '7': {
      class_type: 'CLIPTextEncode',
      inputs: { text: negativePrompt, clip: loraName ? ['10', 1] : ['4', 1] }
    },
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps,
        cfg: cfgScale,
        sampler_name: 'dpmpp_2m',
        scheduler: 'karras',
        denoise: uploadedImgName ? denoise : 1,
        model: loraName ? ['10', 0] : ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: uploadedImgName ? ['12', 0] : ['5', 0]
      }
    },
    '8': {
      class_type: 'VAEDecode',
      inputs: { samples: ['3', 0], vae: ['4', 2] }
    },
    '9': {
      class_type: 'SaveImage',
      inputs: { filename_prefix: 'Vesper', images: ['8', 0] }
    }
  };

  if (loraName) {
    workflow['10'] = {
      class_type: 'LoraLoader',
      inputs: {
        lora_name: loraName,
        strength_model: loraStrength,
        strength_clip: loraStrength,
        model: ['4', 0],
        clip: ['4', 1]
      }
    };
  }

  if (edit) {
    const parts = await comfyParts(baseUrl, signal);
    if (edit.op === 'inpaint') {
      const maskData = /^data:image\/png;base64,(.+)$/.exec(edit.mask || '')?.[1];
      if (!maskData) throw new Error('Önce değişecek yeri boyayın.');
      const mask = await upload(Buffer.from(maskData, 'base64'), `vesper_maske_${Date.now()}.png`);
      ({ width, height } = inpaintGraph(workflow, { image: uploadedImgName, mask, size: edit.size, region: edit.region, denoise, soft: parts.soft }));
    } else ({ width, height } = upscaleGraph(workflow, { image: uploadedImgName, size: edit.size, factor: edit.factor === 4 ? 4 : 2, upscaleModel: parts.upscaleModel }));
  } else if (uploadedImgName) {
    workflow['11'] = {
      class_type: 'LoadImage',
      inputs: { image: uploadedImgName }
    };
    workflow['12'] = {
      class_type: 'VAEEncode',
      inputs: { pixels: ['11', 0], vae: ['4', 2] }
    };
  } else {
    workflow['5'] = {
      class_type: 'EmptyLatentImage',
      inputs: { width, height, batch_size: 1 }
    };
  }

  onEvent({
    type: 'status',
    text: `ComfyUI kuyruğuna gönderildi (${modelKey.replace(/\.(safetensors|ckpt)$/i, '')}, ${width}×${height}, ${steps} adım)...`
  });

  const clientId = crypto.randomUUID();
  const qRes = await fetch(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: clientId }),
    signal
  });

  if (!qRes.ok) {
    const errBody = await qRes.text().catch(() => '');
    throw new Error(`ComfyUI kuyruk hatası (${qRes.status}): ${errBody.slice(0, 400)}`);
  }

  const qData = await qRes.json();
  const promptId = qData.prompt_id;
  if (!promptId) throw new Error('ComfyUI geçerli bir prompt_id döndürmedi.');

  // Poll history until image is ready
  let outputImg = null;
  const queuedAt = Date.now();
  const maxWaitMs = 10 * 60 * 1000;
  while (Date.now() - queuedAt < maxWaitMs) {
    if (signal?.aborted) {
      fetch(`${baseUrl}/interrupt`, { method: 'POST' }).catch(() => {});
      throw new Error('Görsel üretimi iptal edildi.');
    }

    await new Promise((r) => setTimeout(r, 1100));
    const elapsedSec = Math.round((Date.now() - queuedAt) / 1000);
    onEvent({
      type: 'status',
      text: `ComfyUI GPU üzerinde çiziyor... (${elapsedSec} sn · ${width}×${height} · ${steps} adım)`
    });

    const histRes = await fetch(`${baseUrl}/history/${promptId}`, { signal });
    if (!histRes.ok) continue;
    const hist = await histRes.json();
    const entry = hist[promptId];
    if (!entry) continue;

    if (entry.status?.status_str === 'error') {
      const detail = (entry.status.messages || []).find(([type]) => type === 'execution_error')?.[1]?.exception_message;
      throw new Error(
        /out of memory/i.test(detail || '')
          ? 'Ekran kartı belleği yetmedi. Çözünürlüğü düşürün ya da "VRAM Temizle" deyip yeniden deneyin.'
          : `ComfyUI hata verdi: ${String(detail || 'model uyumsuz olabilir').trim().slice(0, 300)}`
      );
    }

    const outputs = entry.outputs || {};
    for (const nodeOut of Object.values(outputs)) {
      if (Array.isArray(nodeOut.images) && nodeOut.images.length > 0) {
        outputImg = nodeOut.images[0];
        break;
      }
    }
    if (outputImg) break;
  }

  if (!outputImg) {
    throw new Error('ComfyUI görsel üretimi zaman aşımına uğradı.');
  }

  const viewUrl = `${baseUrl}/view?filename=${encodeURIComponent(outputImg.filename)}&subfolder=${encodeURIComponent(
    outputImg.subfolder || ''
  )}&type=${encodeURIComponent(outputImg.type || 'output')}`;

  const imgRes = await fetch(viewUrl, { signal });
  if (!imgRes.ok) throw new Error('Üretilen görsel ComfyUI sunucusundan indirilemedi.');

  const arrayBuf = await imgRes.arrayBuffer();
  const localFile = `comfy_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.png`;
  fs.writeFileSync(path.join(OUTPUTS_DIR, localFile), Buffer.from(arrayBuf));

  const meta = {
    checkpoint: modelKey,
    width,
    height,
    steps,
    cfg: cfgScale,
    seed,
    loraName: loraName || undefined,
    loraStrength: loraName ? loraStrength : undefined,
    mode: edit?.op || (uploadedImgName ? 'img2img' : 'txt2img'),
    prompt: finalPrompt,
    negativePrompt
  };

  addGalleryItem({ filename: localFile, url: `/outputs/${localFile}`, meta });

  onEvent({
    type: 'image',
    url: `/outputs/${localFile}`,
    filename: localFile,
    meta
  });

  const caption = edit?.op === 'upscale' ? `Görsel büyütüldü (${width}×${height}).` : `Görsel başarıyla üretildi (**${modelKey.replace(/\.(safetensors|ckpt)$/i, '')}** · ${width}×${height} · ${steps} adım · Seed \`${seed}\`).`;
  onEvent({ type: 'token', delta: caption });

  const stats = {
    durationMs: Date.now() - start,
    chars: caption.length,
    tokens: 0,
    provider: 'ComfyUI',
    model: modelKey
  };
  onEvent({ type: 'done', stats });
  return { text: caption, imageUrl: `/outputs/${localFile}`, stats };
}

/** cli-catalog.js içindeki araçları tek yoldan çalıştırır. */
async function runCatalogCli({ def, config, modelKey, prompt, history, task, options, signal, onEvent }) {
  const start = Date.now();
  const bin = requireBin(def.name, ...def.bins);
  const perm = options.permissionMode || 'plan';
  if (def.needsFull && perm !== 'bypassPermissions') {
    throw new Error(`${def.name} onay sormadan işlem yaptığı için yalnızca "Tam Yetki (Otonom)" izin modunda çalıştırılır.`);
  }
  const workDir = options.workDir && fs.existsSync(options.workDir) ? options.workDir : config.defaultWorkDir;
  const fullPrompt = [
    buildEffectiveSystemPrompt(task, options.systemPrompt),
    formatPromptWithHistory(history, prompt, options.attachments)
  ].filter(Boolean).join('\n\n---\n');
  const model = modelKey === 'default' ? '' : modelKey;
  const images = def.imageArgs ? saveImageAttachmentsToDisk(options.attachments).map((i) => i.path) : [];
  const args = def.args({ prompt: fullPrompt, model, effort: options.effort, perm, images });

  // Oturum yoksa ve kullanıcı Vesper'a anahtar girdiyse onu kullan; aksi halde hesapla çalış.
  const env = subscriptionEnv(...Object.keys(def.apiEnv || {}));
  if (def.apiEnv && !(def.loggedIn && (await def.loggedIn(bin)))) {
    for (const [name, providerId] of Object.entries(def.apiEnv)) {
      const key = def.loggedIn ? resolveApiKey(config, providerId) : getEnvApiKey(providerId);
      if (key) env[name] = key;
    }
  }

  onEvent({ type: 'status', text: `${def.name}${model ? ` (${model}${options.effort ? ` · ${options.effort}` : ''})` : ''} çalışıyor → ${workDir}` });
  return await new Promise((resolve, reject) => {
    const child = spawnCli(bin, args, { cwd: workDir, env, stdio: [def.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let fullText = '';
    let stderrText = '';
    const onAbort = () => stopChild(child);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const clean = chunk.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
      fullText += clean;
      onEvent({ type: 'token', delta: clean });
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => (stderrText += chunk));
    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`${def.name} başlatılamadı: ${err.message}`));
    });
    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (code !== 0 && !signal?.aborted && (!fullText.trim() || isLimitText(`${stderrText}\n${fullText.slice(-400)}`))) {
        const detail = (stderrText.trim() || fullText.trim()).slice(-500);
        const authHint = /login|log in|auth|credential|sign in|unauthor/i.test(detail) ? ' Kenar çubuğundaki "Giriş Yap" ile hesabınızı bağlayın.' : '';
        return reject(new Error(`${def.name} hata verdi (${code}): ${detail}${authHint}`));
      }
      const stats = { durationMs: Date.now() - start, chars: fullText.length, tokens: 0, provider: def.name, model: modelKey };
      onEvent({ type: 'done', stats });
      resolve({ text: fullText, stats });
    });
    if (def.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(fullPrompt);
    }
  });
}

async function runA1111({ config, modelKey, prompt, options, signal, onEvent }) {
  const start = Date.now();
  const baseUrl = await ensureService('a1111', { config, signal, onStatus: (text) => onEvent({ type: 'status', text }) });
  let finalPrompt = (prompt || '').trim();
  if (!finalPrompt) throw new Error('Görsel üretimi için bir açıklama (prompt) yazmalısınız.');

  // Optional LLM prompt enhancement before A1111/Forge
  if (options.enhancePrompt && options.enhancerAiId) {
    onEvent({ type: 'status', text: 'Prompt seçili LLM ile SDXL formatına dönüştürülüyor...' });
    let enhanced = '';
    await runSingleAI({
      config,
      aiId: options.enhancerAiId,
      prompt: finalPrompt,
      history: [],
      task: {
        id: 'sdxl-prompt',
        systemPrompt:
          'You are an expert Stable Diffusion / SDXL prompt engineer. Rewrite the user request into a concise, vivid English image prompt with composition, lighting, style and quality tags. Return ONLY the raw English prompt string.'
      },
      options: { temperature: 0.6, skipVramHandoff: true },
      signal,
      onEvent: (evt) => {
        if (evt.type === 'token') enhanced += evt.delta;
      }
    });
    if (enhanced.trim()) {
      finalPrompt = enhanced.trim().replace(/^["']|["']$/g, '');
      onEvent({
        type: 'token',
        delta: `**Optimize Edilmiş Prompt:**\n> ${finalPrompt}\n\n`
      });
    }
    if (config.autoVramHandoff !== false) await Promise.all([freeOllamaVram(config), freeLmStudioVram()]);
  }

  const width = Number(options.imageWidth || options.width) || 1024;
  const height = Number(options.imageHeight || options.height) || 1024;
  const steps = Math.min(60, Math.max(8, Number(options.imageSteps || options.steps) || 28));
  const cfgScale = Math.min(15, Math.max(1, Number(options.imageCfg || options.cfg) || 6.5));
  const seed = options.imageSeed ? Number(options.imageSeed) : Math.floor(Math.random() * 2 ** 32);
  const denoise = Math.min(1, Math.max(0.2, Number(options.imageDenoise) || 0.65));
  const negativePrompt =
    options.negativePrompt ||
    'lowres, bad anatomy, bad hands, blurry, watermark, signature, text, cropped, worst quality, low quality, jpeg artifacts';

  // Optional Img2Img: either gallery filename or attached image
  let initBase64 = '';
  const attachedImg = (options.attachments || []).find((a) => a.kind === 'image' && a.base64);
  if (options.initImageFilename) {
    const safeName = path.basename(String(options.initImageFilename));
    const localRef = path.join(OUTPUTS_DIR, safeName);
    if (fs.existsSync(localRef)) {
      initBase64 = fs.readFileSync(localRef).toString('base64');
    }
  } else if (attachedImg?.base64) {
    const match = String(attachedImg.base64).match(/^data:image\/[^;]+;base64,(.+)$/);
    if (match) initBase64 = match[1];
  }

  const isImg2Img = Boolean(initBase64);
  const endpoint = isImg2Img ? `${baseUrl}/sdapi/v1/img2img` : `${baseUrl}/sdapi/v1/txt2img`;
  onEvent({
    type: 'status',
    text: `Automatic1111 / Forge (${modelKey}) ${isImg2Img ? 'Img2Img' : 'Txt2Img'} üretiyor (${width}×${height}, ${steps} adım)...`
  });

  const payload = {
    prompt: finalPrompt,
    negative_prompt: negativePrompt,
    width,
    height,
    steps,
    cfg_scale: cfgScale,
    seed,
    override_settings: { sd_model_checkpoint: modelKey },
    ...(isImg2Img ? { init_images: [initBase64], denoising_strength: denoise } : {})
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`A1111/Forge hatası (${res.status}): ${body.slice(0, 200)}`);
  }
  const data = await res.json();
  const b64 = data.images?.[0];
  if (!b64) throw new Error('A1111/Forge görsel döndürmedi.');

  const filename = `a1111_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.png`;
  fs.writeFileSync(path.join(OUTPUTS_DIR, filename), Buffer.from(b64, 'base64'));
  const url = `/outputs/${filename}`;
  const meta = {
    checkpoint: modelKey,
    width,
    height,
    steps,
    cfg: cfgScale,
    seed,
    mode: isImg2Img ? 'img2img' : 'txt2img',
    prompt: finalPrompt,
    negativePrompt
  };

  addGalleryItem({ filename, url, meta });
  onEvent({ type: 'image', url, filename, meta });

  const caption = `Görsel başarıyla üretildi (**${modelKey.replace(/\.(safetensors|ckpt)$/i, '')}** · ${width}×${height} · ${steps} adım · Seed \`${seed}\`).`;
  onEvent({ type: 'token', delta: caption });

  const stats = {
    durationMs: Date.now() - start,
    chars: caption.length,
    tokens: 0,
    provider: 'A1111 / Forge',
    model: modelKey
  };
  onEvent({ type: 'done', stats });
  return { text: caption, imageUrl: url, stats };
}

export async function runSingleAI({ config: rawConfig, aiId: requestedId, prompt, history = [], task, options: rawOptions = {}, signal, onEvent }) {
  const config = withEffectiveEndpoints(rawConfig);
  const aiId = migrateAiId(requestedId);
  const { id, effort } = splitEffort(aiId);
  const { providerId, modelKey } = parseAiId(id);
  const options = { ...rawOptions, effort, attachments: loadTexts(rawOptions.attachments) };

  if (!providerId) {
    throw new Error(`Geçersiz AI seçimi: ${aiId}`);
  }

  const cliDef = CLI_CATALOG.find((d) => d.id === providerId);
  // Kendi dosya aracı olmayan model, klasör işini Aider üzerinden yapar
  const viaAider = task?.id === 'agent' && aiderModel(providerId, modelKey);
  const agentic =
    Boolean(cliDef || viaAider) ||
    ['antigravity-cli', 'antigravity'].includes(providerId) ||
    (providerId === 'claude-cli' && (task?.id === 'agent' || Boolean(options.enableTools)));
  const workDir = options.workDir || config.defaultWorkDir;
  const canEdit = agentic && ['acceptEdits', 'bypassPermissions'].includes(options.permissionMode);
  // Klasör silinmiş/taşınmışsa sessizce başka klasörde çalışma
  if (agentic && !fs.existsSync(workDir)) throw new Error(`Çalışma klasörü bulunamadı: ${workDir}`);

  const isLocal = ['ollama', 'lmstudio', 'comfyui', 'a1111'].includes(providerId) || providerId.startsWith('local-oai-');
  // 1. Smart Automatic VRAM Handoff for 8 GB GPUs!
  if (config.autoVramHandoff !== false && !options.skipVramHandoff) {
    if (providerId === 'comfyui' || providerId === 'a1111') {
      const [unloaded] = await Promise.all([freeOllamaVram(config), freeLmStudioVram()]);
      if (unloaded.length > 0) {
        onEvent({
          type: 'status',
          text: `⚡ Akıllı VRAM Devri: Ollama (${unloaded.join(', ')}) boşaltıldı → ${providerId === 'a1111' ? 'A1111/Forge' : 'ComfyUI'} hazırlanıyor...`
        });
      }
    } else if (providerId === 'ollama' || providerId === 'lmstudio') {
      const freed = await freeComfyVram(config);
      if (freed) {
        onEvent({
          type: 'status',
          text: '⚡ Akıllı VRAM Devri: ComfyUI önbelleği boşaltıldı → LLM yükleniyor...'
        });
      }
    }
  }

  // 2. Shared Memory + Local Knowledge Base (RAG) injection for non-image models
  let effectiveOptions = { ...options };
  if (providerId !== 'comfyui' && providerId !== 'a1111') {
    const contextAdditions = [];
    let linkNote = '';
    if (options.memoText) contextAdditions.push(options.memoText);
    if (agentic && options.project) contextAdditions.push(projectBrief(options.project, workDir));
    if (options.useMemory) {
      const memPrompt = formatActiveMemoryPrompt();
      if (memPrompt) contextAdditions.push(memPrompt);
    }
    if (options.useKnowledge) {
      const kb = buildKnowledgeContext(prompt, 4);
      if (kb.context) {
        contextAdditions.push(kb.context);
        onEvent({ type: 'sources', sources: kb.sources });
      }
    }
    // Bağlantılardaki bir belge dosyalara dokunabilen bir AI'ı yönlendiremesin diye klasör işinde kapalıdır
    if (options.linkHelper && providerId !== 'claude-cli' && task?.id !== 'agent' && config.connectors.on.length) {
      onEvent({ type: 'status', text: 'Claude bağlantılarına bakıyor...' });
      const found = await runClaudeCli({
        config,
        modelKey: 'haiku',
        prompt,
        history: history.slice(-4),
        task: HELPER_TASK,
        options: { useConnectors: true, effort: 'low', attachments: [] },
        signal,
        // Yardımcının yazdıkları yanıta karışmaz; izin soruları ve kullandığı araçlar görünür
        onEvent: (e) => ['ask', 'ask_done', 'unlinked', 'tool', 'tool_result'].includes(e.type) && onEvent(e)
      }).catch((err) => {
        if (signal?.aborted) throw err;
        onEvent({ type: 'notice', text: `Bağlantılara bakılamadı: ${err.message}` });
        return { text: '' };
      });
      linkNote = helperNote(found.text);
      if (linkNote) contextAdditions.push(linkNote);
    }
    if (!linkNote && !agentic && providerId !== 'claude-cli' && NOTE_TASKS.has(task?.id)) contextAdditions.unshift(NO_TOOLS_NOTE);
    // Klasör araçları ve Claude internete kendileri bakar; ötekiler için Vesper arar
    if (options.useWeb && !agentic && providerId !== 'claude-cli') {
      const web = await webContext({ prompt, history, budget: isLocal ? 9000 : 24_000, signal, onEvent });
      if (web) contextAdditions.push(web);
    }
    if (contextAdditions.length > 0) {
      effectiveOptions.systemPrompt = [options.systemPrompt, ...contextAdditions]
        .filter(Boolean)
        .join('\n\n');
    }
    if (options.attachments.some((a) => a.kind === 'text')) {
      const around = (effectiveOptions.systemPrompt || '').length + prompt.length + history.reduce((n, m) => n + String(m.content || '').length, 0);
      if (providerId.startsWith('antigravity') && !viaAider) effectiveOptions.attachments = pointToFiles(options.attachments);
      else effectiveOptions.attachments = fitTexts(options.attachments, prompt, await textBudget({ providerId, modelKey, viaAider, cliDef, config, around, signal, onEvent }), onEvent);
    }
  }

  const runStart = Date.now();
  let result;
  signal?.throwIfAborted(); // arama ya da bağlantı beklenirken durduruldu

  let snapshot = null;
  if (canEdit) {
    onEvent({ type: 'status', text: 'Geri alabilmen için dosyaların şimdiki hali kaydediliyor...' });
    snapshot = await takeSnapshot(workDir);
    rememberProject(workDir);
  }
  const reportChanges = async () => {
    if (!snapshot) return;
    const snap = snapshot;
    snapshot = null;
    try {
      const changes = await finishSnapshot(snap, { id: options.changeId || `chg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, aiId });
      if (changes) onEvent({ type: 'changes', changes });
    } catch (err) {
      console.warn('Dosya değişiklikleri çıkarılamadı:', err.message);
    }
  };

  try {
    if (viaAider) {
      result = await runAiderCli({ config, modelKey: viaAider, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'ollama') {
      result = await runOllama({ config, modelKey, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'lmstudio') {
      const lmBaseUrl = await ensureLmStudioRunning(config, onEvent, signal);
      result = await runOpenAICompat({
        baseUrl: `${lmBaseUrl}/v1`,
        apiKey: 'lm-studio',
        providerLabel: 'LM Studio',
        modelKey,
        prompt,
        history,
        task,
        options: effectiveOptions,
        signal,
        onEvent
      });
    } else if (providerId.startsWith('local-oai-')) {
      const presetId = providerId.slice('local-oai-'.length);
      const preset = resolveLocalServer(presetId);
      if (!preset) throw new Error(`Yerel AI sunucusu bulunamadı: ${providerId}`);
      result = await runOpenAICompat({
        baseUrl: `${preset.baseUrl}/v1`,
        apiKey: 'local',
        providerLabel: preset.name,
        modelKey,
        prompt,
        history,
        task,
        options: effectiveOptions,
        signal,
        onEvent
      });
    } else if (providerId === 'a1111') {
      result = await runA1111({ config, modelKey, prompt, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'comfyui') {
      result = await runComfyUI({ config, modelKey, prompt, options: effectiveOptions, signal, onEvent });
    } else if (cliDef) {
      result = await runCatalogCli({ def: cliDef, config, modelKey, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'antigravity-cli' || providerId === 'antigravity') {
      result = await runAntigravityCli({ config, modelKey, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'claude-cli') {
      result = await runClaudeCli({ config, modelKey, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'anthropic') {
      const apiKey = resolveApiKey(config, 'anthropic');
      if (!apiKey) throw new Error('Anthropic API anahtarı yapılandırılmamış. Ayarlar panelinden ekleyin.');
      result = await runAnthropicApi({ apiKey, modelKey, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (providerId === 'gemini') {
      const apiKey = resolveApiKey(config, 'gemini');
      if (!apiKey) throw new Error('Google Gemini API anahtarı yapılandırılmamış. Ayarlar panelinden ekleyin.');
      result = await runGeminiApi({ apiKey, modelKey, prompt, history, task, options: effectiveOptions, signal, onEvent });
    } else if (CLOUD_CATALOG[providerId]) {
      const spec = CLOUD_CATALOG[providerId];
      const apiKey = resolveApiKey(config, providerId);
      if (!apiKey) throw new Error(`${spec.name} API anahtarı yapılandırılmamış. Ayarlar panelinden ekleyin.`);
      const extraHeaders =
        providerId === 'openrouter'
          ? { 'HTTP-Referer': 'http://127.0.0.1:4321', 'X-Title': 'Vesper AI Hub' }
          : {};
      result = await runOpenAICompat({
        baseUrl: spec.baseUrl,
        apiKey,
        providerLabel: spec.name,
        modelKey,
        prompt,
        history,
        task,
        options: effectiveOptions,
        signal,
        onEvent,
        extraHeaders
      });
    } else if (providerId.startsWith('custom-')) {
      const rawId = providerId.slice('custom-'.length);
      const cp = (config.customProviders || []).find((p) => p.id === rawId);
      if (!cp) throw new Error(`Özel sağlayıcı bulunamadı: ${providerId}`);
      result = await runOpenAICompat({
        baseUrl: cp.baseUrl,
        apiKey: cp.apiKey || '',
        providerLabel: cp.name,
        modelKey,
        prompt,
        history,
        task,
        options: effectiveOptions,
        signal,
        onEvent
      });
    } else {
      throw new Error(`Desteklenmeyen sağlayıcı: ${providerId}`);
    }

    await reportChanges();

    if (!options.skipAnalytics) {
      recordRunMetric({
        aiId,
        provider: result?.stats?.provider || providerId,
        model: result?.stats?.model || modelKey,
        taskId: task?.id || 'chat',
        mode: options._mode || 'single',
        isLocal,
        durationMs: result?.stats?.durationMs || Date.now() - runStart,
        chars: result?.stats?.chars || result?.text?.length || 0,
        tokens: result?.stats?.tokens || 0,
        ok: true
      });
    }
    return result;
  } catch (err) {
    await reportChanges();
    if (!options.skipAnalytics && !signal?.aborted) {
      recordRunMetric({
        aiId,
        provider: providerId,
        model: modelKey,
        taskId: task?.id || 'chat',
        mode: options._mode || 'single',
        isLocal,
        durationMs: Date.now() - runStart,
        chars: 0,
        tokens: 0,
        ok: false
      });
    }
    throw err;
  }
}
