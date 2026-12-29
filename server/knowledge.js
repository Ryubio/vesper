import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, ensureDataDirs } from './store.js';
import { DOC_EXTS, fileText } from './documents.js';

const MEMORY_PATH = path.join(DATA_DIR, 'memory.json');
const KNOWLEDGE_PATH = path.join(DATA_DIR, 'knowledge_index.json');
/** Ekrandan sürüklenen belgelerin kopyası burada durur; klasörden eklenenler yerinde kalır. */
const SHELF_DIR = path.join(DATA_DIR, 'belgeler');
const INDEX_VERSION = 2;
const MAX_CHUNKS = 4000;

const INDEXABLE_EXTS = new Set([
  ...DOC_EXTS,
  '.md', '.txt', '.json', '.yaml', '.yml', '.toml',
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs',
  '.py', '.gd', '.cs', '.rs', '.go', '.java', '.cpp', '.c', '.h',
  '.html', '.css', '.scss', '.sql', '.sh', '.bash'
]);

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'venv', '.venv',
  '__pycache__', '.godot', '.import', '.obsidian', 'target', 'bin', 'obj', 'data'
]);

// --- Shared Persistent Memory ---

export function loadMemories() {
  ensureDataDirs();
  if (!fs.existsSync(MEMORY_PATH)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(MEMORY_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function saveMemories(items) {
  ensureDataDirs();
  fs.writeFileSync(MEMORY_PATH, JSON.stringify(items, null, 2), 'utf8');
  return items;
}

export function addMemory({ content, category = 'Genel', enabled = true }) {
  const list = loadMemories();
  const item = {
    id: `mem-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    content: String(content || '').trim(),
    category: String(category || 'Genel').trim(),
    enabled: Boolean(enabled),
    createdAt: new Date().toISOString()
  };
  list.unshift(item);
  saveMemories(list);
  return item;
}

export function updateMemory(id, patch) {
  const list = loadMemories().map((m) => (m.id === id ? { ...m, ...patch } : m));
  saveMemories(list);
  return list.find((m) => m.id === id) || null;
}

export function deleteMemory(id) {
  const list = loadMemories().filter((m) => m.id !== id);
  saveMemories(list);
  return true;
}

export function formatActiveMemoryPrompt() {
  const active = loadMemories().filter((m) => m.enabled && m.content);
  if (active.length === 0) return '';
  const lines = active.map((m) => `- [${m.category}] ${m.content}`).join('\n');
  return `Kullanıcının Kalıcı Hafızası / Tercihleri (tüm yanıtlarında dikkate al):\n${lines}`;
}

// --- Belgelerim: eklenen dosya ve klasörlerde arama ---

/**
 * Kelimeler Türkçe karaktersiz ve ilk beş harfiyle karşılaştırılır: "ağaçların" araması "ağaç" geçen yeri bulsun.
 */
function tokenize(text) {
  return (String(text || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').match(/[\p{L}\p{N}_]{2,}/gu) || []).map((w) => w.slice(0, 5));
}
const STOP = new Set(tokenize('bir bu şu ve ile için de da mi mı ne nedir nasıl neden var yok olan olarak gibi daha çok en ama veya ya hangi kaç bana benim lütfen the and for with what how this that from are is'));

function countTerms(tokens) {
  const tf = Object.create(null);
  for (const t of tokens) tf[t] = (tf[t] || 0) + 1;
  return tf;
}

function chunkText(text, chunkSize = 1100, overlap = 180) {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    const end = Math.min(clean.length, start + chunkSize);
    chunks.push(clean.slice(start, end));
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

export function loadKnowledgeStore() {
  ensureDataDirs();
  if (!fs.existsSync(KNOWLEDGE_PATH)) {
    return { v: INDEX_VERSION, sources: [], chunks: [] };
  }
  try {
    const data = JSON.parse(fs.readFileSync(KNOWLEDGE_PATH, 'utf8'));
    const store = { v: INDEX_VERSION, sources: Array.isArray(data.sources) ? data.sources : [], chunks: Array.isArray(data.chunks) ? data.chunks : [] };
    // Eski sürümün kelime sayımı farklıydı; metinler duruyor, yeniden sayılır
    if (data.v !== INDEX_VERSION) {
      for (const c of store.chunks) Object.assign(c, { tf: countTerms(tokenize(`${c.file} ${c.text}`)) });
      if (store.chunks.length) saveKnowledgeStore(store);
    }
    return store;
  } catch {
    return { v: INDEX_VERSION, sources: [], chunks: [] };
  }
}

export function saveKnowledgeStore(store) {
  ensureDataDirs();
  fs.writeFileSync(KNOWLEDGE_PATH, JSON.stringify(store), 'utf8');
  return store;
}

export function getKnowledgeSummary() {
  const store = loadKnowledgeStore();
  return {
    sources: store.sources,
    totalChunks: store.chunks.length
  };
}

function collectFiles(targetPath, maxFiles = 250) {
  const files = [];
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) return [targetPath];

  function walk(dir, depth = 0) {
    if (depth > 6 || files.length >= maxFiles) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (files.length >= maxFiles) break;
      if (e.name.startsWith('.') && e.name !== '.env.example') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(full, depth + 1);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (INDEXABLE_EXTS.has(ext)) {
          try {
            const st = fs.statSync(full);
            if (st.size > 0 && st.size <= (DOC_EXTS.has(ext) ? 40 * 1024 * 1024 : 512 * 1024)) {
              files.push(full);
            }
          } catch {}
        }
      }
    }
  }
  walk(targetPath);
  return files;
}

export function indexKnowledgeSource({ targetPath, label }) {
  const resolved = path.resolve(String(targetPath || ''));
  if (!fs.existsSync(resolved)) {
    throw new Error(`Yol bulunamadı: ${resolved}`);
  }
  const store = loadKnowledgeStore();
  const existing = store.sources.find((s) => s.path === resolved);
  const sourceId = existing?.id || `src-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  // Remove old chunks for this source
  store.chunks = store.chunks.filter((c) => c.sourceId !== sourceId);

  const files = collectFiles(resolved, 250);
  let chunkCount = 0;
  let read = 0;
  let problem = '';

  for (const filePath of files) {
    let raw = '';
    try {
      raw = fileText(filePath);
    } catch (err) {
      problem = err.message;
      continue;
    }
    if (raw.includes('\u0000')) continue; // skip binary
    read++;
    const rel = path.relative(resolved, filePath) || path.basename(filePath);
    const parts = chunkText(raw);
    for (let i = 0; i < parts.length; i++) {
      const tokens = tokenize(`${rel} ${parts[i]}`);
      if (tokens.length === 0) continue;
      store.chunks.push({
        id: `${sourceId}-${chunkCount}`,
        sourceId,
        file: rel,
        fullPath: filePath,
        partIndex: i,
        text: parts[i],
        len: tokens.length,
        tf: countTerms(tokens)
      });
      chunkCount++;
      if (chunkCount >= MAX_CHUNKS) break;
    }
    if (chunkCount >= MAX_CHUNKS) break;
  }

  if (!read) throw new Error(problem || 'Burada okunabilecek bir belge bulunamadı.');

  const sourceObj = {
    id: sourceId,
    label: (label || path.basename(resolved)).trim(),
    path: resolved,
    enabled: existing ? existing.enabled : true,
    filesCount: read,
    uploaded: path.dirname(resolved) === SHELF_DIR,
    chunksCount: chunkCount,
    indexedAt: new Date().toISOString()
  };

  store.sources = [sourceObj, ...store.sources.filter((s) => s.id !== sourceId)];
  saveKnowledgeStore(store);
  return sourceObj;
}

/** Tarayıcıdan gelen belge: kopyası veri klasöründe saklanır, sonra diğerleri gibi okunur. */
export function shelveDocument(name, data) {
  const safe = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(-120);
  if (!safe || safe.startsWith('.')) throw new Error('Dosya adı geçersiz.');
  if (!INDEXABLE_EXTS.has(path.extname(safe).toLowerCase())) throw new Error('Bu dosya türü okunamıyor.');
  fs.mkdirSync(SHELF_DIR, { recursive: true });
  const target = path.join(SHELF_DIR, safe);
  const before = fs.existsSync(target) ? fs.readFileSync(target) : null;
  fs.writeFileSync(target, data);
  try {
    return indexKnowledgeSource({ targetPath: target, label: safe });
  } catch (err) {
    // Okunamayan belge rafta kalmasın, aynı adlı eskisini de ezmesin
    if (before) fs.writeFileSync(target, before);
    else fs.rmSync(target, { force: true });
    throw err;
  }
}

export function toggleKnowledgeSource(sourceId, enabled) {
  const store = loadKnowledgeStore();
  store.sources = store.sources.map((s) => (s.id === sourceId ? { ...s, enabled: Boolean(enabled) } : s));
  saveKnowledgeStore(store);
  return store.sources.find((s) => s.id === sourceId) || null;
}

export function deleteKnowledgeSource(sourceId) {
  const store = loadKnowledgeStore();
  const gone = store.sources.find((s) => s.id === sourceId);
  // Yalnızca Vesper'ın kendi kopyası silinir; klasörden eklenen dosyalara dokunulmaz
  if (gone && path.dirname(gone.path) === SHELF_DIR) fs.rmSync(gone.path, { force: true });
  store.sources = store.sources.filter((s) => s.id !== sourceId);
  store.chunks = store.chunks.filter((c) => c.sourceId !== sourceId);
  saveKnowledgeStore(store);
  return true;
}

/** BM25: aranan kelimelerin parçada ne kadar ayırt edici geçtiği. candidates: { text, tf, len, file? } */
function rank(candidates, query) {
  const all = Array.from(new Set(tokenize(query)));
  const useful = all.filter((t) => !STOP.has(t));
  const wanted = useful.length ? useful : all;
  if (!wanted.length || !candidates.length) return [];
  const N = candidates.length;
  const df = Object.fromEntries(wanted.map((t) => [t, candidates.filter((c) => c.tf[t]).length]));
  const avgLen = candidates.reduce((sum, c) => sum + (c.len || 1), 0) / N;
  const [k1, b] = [1.5, 0.75];
  const phrase = String(query || '').trim().toLocaleLowerCase('tr');

  return candidates.map((chunk) => {
    let score = 0;
    const inName = new Set(tokenize(chunk.file));
    for (const t of wanted) {
      const freq = chunk.tf[t] || 0;
      if (freq) score += (Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5)) * freq * (k1 + 1)) / (freq + k1 * (1 - b + (b * (chunk.len || 1)) / avgLen));
      if (inName.has(t)) score += 1.25;
    }
    if (phrase.length >= 4 && chunk.text.toLocaleLowerCase('tr').includes(phrase)) score += 3;
    return { chunk, score };
  });
}

export function searchKnowledge(query, topK = 5) {
  const store = loadKnowledgeStore();
  const enabledIds = new Set(store.sources.filter((s) => s.enabled).map((s) => s.id));
  return rank(store.chunks.filter((c) => enabledIds.has(c.sourceId)), query)
    .filter((r) => r.score > 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(({ chunk, score }) => ({ score: Number(score.toFixed(2)), file: chunk.file, fullPath: chunk.fullPath, sourceId: chunk.sourceId, text: chunk.text }));
}

/**
 * Modele sığmayan metinden soruyla ilgili bölümleri, belgedeki sırasıyla seçer.
 * "Özetle" gibi hiçbir bölüme uymayan isteklerde belgenin her yerinden eşit aralıkla örnek alır.
 */
export function relevantParts(text, query, budget) {
  if (text.length <= budget) return text;
  const size = Math.min(1100, Math.max(300, Math.floor(budget / 4)));
  const chunks = chunkText(text, size, 0).map((t, at) => {
    const tokens = tokenize(t);
    return { at, text: t, len: tokens.length, tf: countTerms(tokens) };
  });
  const room = Math.max(1, Math.floor(budget / (size + 6)));
  const best = rank(chunks, query).filter((r) => r.score > 0.4).sort((a, b) => b.score - a.score);
  const picked = new Set([0]); // başlık ve giriş her zaman girer
  for (const r of best) if (picked.size < room) picked.add(r.chunk.at);
  for (let step = 1; picked.size < room && step <= room * 2; step++) picked.add(Math.min(chunks.length - 1, Math.round((step * chunks.length) / (room * 2 + 1))));
  let last = -1;
  return [...picked]
    .sort((a, b) => a - b)
    .map((at) => {
      const gap = at > last + 1 ? '\n[…]\n' : '';
      last = at;
      return gap + chunks[at].text;
    })
    .join('');
}

export function buildKnowledgeContext(query, topK = 4) {
  const hits = searchKnowledge(query, topK);
  if (hits.length === 0) return { context: '', sources: [] };
  const blocks = hits.map(
    (h, i) => `[Kaynak ${i + 1}: ${h.file}]\n${h.text}`
  );
  return {
    context: `Kullanıcının belgelerinden bulunan ilgili bölümler (yanıtını bunlara dayandır, hangi belgeden aldığını söyle; cevap burada yoksa bunu belirt):\n\n${blocks.join('\n\n---\n\n')}`,
    sources: hits.map((h) => ({ file: h.file, score: h.score }))
  };
}
