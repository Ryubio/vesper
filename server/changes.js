// Ajan çalışmadan önce klasörün fotoğrafını çeker, bitince neyin değiştiğini çıkarır; tek tek ya da topluca geri aldırır.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './store.js';

const CHANGES_DIR = path.join(DATA_DIR, 'changes');
const SKIP_DIRS = new Set([
  '.git', 'node_modules', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.cache', '.godot', '.gradle', 'target', '$RECYCLE.BIN'
]);
const MAX_FILES = 8000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;
const MAX_WALK_MS = 5000;
const KEEP_SETS = 150;
const ID_RE = /^[\w-]{1,80}$/;

const sha = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
const isBinary = (buf) => buf.subarray(0, 8000).includes(0);
const toRel = (dir, full) => path.relative(dir, full).split(path.sep).join('/');

/** Klasörü gezer. Bağımlılık/önbellek klasörleri ve sembolik bağlar atlanır. */
export async function walkFiles(dir, { maxFiles = MAX_FILES } = {}) {
  const files = new Map();
  const dirs = new Set();
  const queue = [dir];
  const deadline = Date.now() + MAX_WALK_MS;
  let truncated = false;
  while (queue.length > 0) {
    const cur = queue.shift();
    let entries;
    try {
      entries = await fsp.readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || full === DATA_DIR) continue; // Vesper'ın kendi ayarları ve sohbetleri proje dosyası değildir
        dirs.add(toRel(dir, full));
        queue.push(full);
      } else if (e.isFile()) {
        if (files.size >= maxFiles || Date.now() > deadline) {
          truncated = true;
          queue.length = 0;
          break;
        }
        try {
          const st = await fsp.stat(full);
          files.set(toRel(dir, full), { size: st.size, mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs, mode: st.mode });
        } catch {}
      }
    }
  }
  return { files, dirs, truncated };
}

export async function takeSnapshot(dir) {
  const startedAt = Date.now();
  const { files, dirs, truncated } = await walkFiles(dir);
  let total = 0;
  const list = [...files];
  for (let i = 0; i < list.length; i += 32) {
    await Promise.all(
      list.slice(i, i + 32).map(async ([rel, info]) => {
        if (info.size > MAX_FILE_BYTES || total + info.size > MAX_TOTAL_BYTES) return;
        total += info.size;
        info.buf = await fsp.readFile(path.join(dir, rel)).catch(() => undefined);
      })
    );
  }
  return { dir, files, dirs, truncated, startedAt };
}

/** Myers satır farkı; çok büyük farklarda bütün bloğu değişmiş sayar. */
function lineOps(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const A = a.slice(start, endA);
  const B = b.slice(start, endB);
  const n = A.length;
  const m = B.length;
  let middle = null;
  const limit = Math.min(n + m, 1500);
  const trace = [];
  let v = new Int32Array(2 * limit + 3);
  const off = limit + 1;
  search: for (let d = 0; d <= limit; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && A[x] === B[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        middle = [];
        for (let dd = d, cx = n, cy = m; dd >= 0; dd--) {
          const pv = trace[dd];
          const kk = cx - cy;
          const pk = kk === -dd || (kk !== dd && pv[off + kk - 1] < pv[off + kk + 1]) ? kk + 1 : kk - 1;
          const px = dd === 0 ? 0 : pv[off + pk];
          const py = dd === 0 ? 0 : px - pk;
          while (cx > px && cy > py) {
            middle.push([' ', A[--cx]]);
            cy--;
          }
          if (dd > 0) middle.push(cx === px ? ['+', B[--cy]] : ['-', A[--cx]]);
        }
        middle.reverse();
        break search;
      }
    }
  }
  middle ||= [...A.map((s) => ['-', s]), ...B.map((s) => ['+', s])];
  return [...a.slice(0, start).map((s) => [' ', s]), ...middle, ...a.slice(endA).map((s) => [' ', s])];
}

const splitLines = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

export function diffText(before, after) {
  const ops = lineOps(splitLines(before), splitLines(after));
  const keep = new Uint8Array(ops.length);
  ops.forEach(([t], i) => {
    if (t !== ' ') for (let j = Math.max(0, i - 3); j <= Math.min(ops.length - 1, i + 3); j++) keep[j] = 1;
  });
  const hunks = [];
  let oldNo = 1;
  let newNo = 1;
  let cur = null;
  let added = 0;
  let removed = 0;
  ops.forEach(([t, s], i) => {
    if (keep[i]) {
      if (!cur) hunks.push((cur = { oldStart: oldNo, newStart: newNo, lines: [] }));
      cur.lines.push([t, s.length > 600 ? `${s.slice(0, 600)}…` : s]);
    } else cur = null;
    if (t !== '+') oldNo++;
    if (t !== '-') newNo++;
    if (t === '+') added++;
    if (t === '-') removed++;
  });
  return { hunks, added, removed };
}

const setDir = (id) => {
  if (!ID_RE.test(id || '')) throw new Error('Geçersiz değişiklik kimliği.');
  return path.join(CHANGES_DIR, id);
};
const manifestPath = (id) => path.join(setDir(id), 'manifest.json');

export function loadChangeSet(id) {
  try {
    return JSON.parse(fs.readFileSync(manifestPath(id), 'utf8'));
  } catch {
    return null;
  }
}

const saveManifest = (set) => fs.writeFileSync(manifestPath(set.id), JSON.stringify(set, null, 2));
const blob = (id, side, i) => path.join(setDir(id), `${side}-${i}`);
const readBlob = (id, side, i) => {
  try {
    return fs.readFileSync(blob(id, side, i));
  } catch {
    return null;
  }
};

/** Çalışma sonrası farkı hesaplar ve kaydeder; değişiklik yoksa null. */
export async function finishSnapshot(snap, { id, aiId }) {
  const { dir } = snap;
  const now = await walkFiles(dir);
  const files = [];
  const blobs = [];
  const push = (entry, before, after) => {
    const i = files.length;
    let counts = { added: 0, removed: 0 };
    const binary = Boolean((before && isBinary(before)) || (after && isBinary(after)));
    if (!binary && (before || entry.status === 'added') && (after || entry.status === 'deleted')) {
      const d = diffText(before?.toString('utf8') || '', after?.toString('utf8') || '');
      counts = { added: d.added, removed: d.removed };
    }
    files.push({ ...entry, ...counts, binary, state: 'pending' });
    if (before) blobs.push(['before', i, before]);
    if (after) blobs.push(['after', i, after]);
  };
  const read = async (rel, size) => (size > MAX_FILE_BYTES ? null : fsp.readFile(path.join(dir, rel)).catch(() => null));

  for (const [rel, info] of now.files) {
    const old = snap.files.get(rel);
    if (old) {
      if (old.size === info.size && old.mtimeMs === info.mtimeMs) continue;
      const after = await read(rel, info.size);
      if (old.buf && after && old.buf.equals(after)) continue;
      push({ path: rel, status: 'modified', undoable: Boolean(old.buf && after), afterHash: after ? sha(after) : '', mode: old.mode }, old.buf, after);
    } else {
      // Fotoğraf yarım kaldıysa bilinmeyen dosya yeni olmayabilir: yalnızca çalışma sırasında doğanları say.
      if (snap.truncated && info.birthtimeMs < snap.startedAt) continue;
      const after = await read(rel, info.size);
      push({ path: rel, status: 'added', undoable: Boolean(after), afterHash: after ? sha(after) : '', mode: info.mode }, null, after);
    }
  }
  for (const [rel, old] of snap.files) {
    if (now.files.has(rel) || fs.existsSync(path.join(dir, rel))) continue;
    push({ path: rel, status: 'deleted', undoable: Boolean(old.buf), afterHash: '', mode: old.mode }, old.buf, null);
  }
  if (files.length === 0) return null;

  const set = {
    id, dir, aiId,
    createdAt: new Date().toISOString(),
    truncated: snap.truncated || now.truncated,
    newDirs: [...now.dirs].filter((d) => !snap.dirs.has(d)),
    files
  };
  fs.mkdirSync(setDir(id), { recursive: true, mode: 0o700 });
  for (const [side, i, buf] of blobs) fs.writeFileSync(blob(id, side, i), buf, { mode: 0o600 });
  saveManifest(set);
  pruneChangeSets();
  return publicSet(set);
}

export const publicSet = (set) => ({
  id: set.id,
  dir: set.dir,
  truncated: set.truncated,
  files: set.files.map(({ path: p, status, added, removed, binary, undoable, state }) => ({ path: p, status, added, removed, binary, undoable, state }))
});

function pruneChangeSets() {
  try {
    const all = fs.readdirSync(CHANGES_DIR)
      .map((name) => ({ name, t: fs.statSync(path.join(CHANGES_DIR, name)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (const old of all.slice(KEEP_SETS)) fs.rmSync(path.join(CHANGES_DIR, old.name), { recursive: true, force: true });
  } catch {}
}

export function fileDiff(id, rel) {
  const set = loadChangeSet(id);
  const i = set ? set.files.findIndex((f) => f.path === rel) : -1;
  if (i < 0) return null;
  const file = set.files[i];
  if (file.binary || !file.undoable) return { path: rel, hunks: [], note: file.binary ? 'İkili dosya, içerik gösterilemiyor.' : 'Dosya çok büyük olduğu için içeriği saklanmadı.' };
  const d = diffText(readBlob(id, 'before', i)?.toString('utf8') || '', readBlob(id, 'after', i)?.toString('utf8') || '');
  return { path: rel, ...d };
}

/** Yol, klasör içindeki bir sembolik bağ üzerinden dışarı çıkıyorsa yazma. */
function safeTarget(dir, rel) {
  const target = path.join(dir, rel);
  const root = fs.realpathSync(dir);
  let parent = path.dirname(target);
  while (!fs.existsSync(parent)) parent = path.dirname(parent);
  const real = fs.realpathSync(parent);
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error(`Dosya çalışma klasörünün dışında: ${rel}`);
  return target;
}

/**
 * action: 'accept' | 'revert' | 'reapply'. paths boşsa bütün dosyalar.
 * Kullanıcı dosyayı sonradan elle değiştirdiyse üstüne yazmaz, `conflicts` içinde bildirir (force ile zorlanır).
 */
export function applyChangeAction(id, action, paths, force = false) {
  const set = loadChangeSet(id);
  if (!set) throw new Error('Bu değişiklik kaydı artık yok.');
  const wanted = Array.isArray(paths) && paths.length > 0 ? new Set(paths) : null;
  const conflicts = [];
  set.files.forEach((file, i) => {
    if (wanted && !wanted.has(file.path)) return;
    if (action === 'accept') {
      if (file.state === 'pending') file.state = 'accepted';
      return;
    }
    const undo = action === 'revert';
    if (!file.undoable || undo === (file.state === 'reverted')) return;
    const target = safeTarget(set.dir, file.path);
    const before = readBlob(id, 'before', i);
    const after = readBlob(id, 'after', i);
    const expected = undo ? after : before;
    const next = undo ? before : after;
    const current = fs.existsSync(target) ? fs.readFileSync(target) : null;
    const untouched = expected ? Boolean(current?.equals(expected)) : current === null;
    if (!untouched && !force) {
      conflicts.push(file.path);
      return;
    }
    if (next) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, next, current ? {} : { mode: file.mode });
    } else if (current) {
      fs.rmSync(target);
    }
    file.state = undo ? 'reverted' : 'pending';
  });
  if (action === 'revert') {
    // Ajanın açtığı klasörlerden boş kalanları temizle
    for (const d of [...(set.newDirs || [])].sort((a, b) => b.length - a.length)) {
      try {
        fs.rmdirSync(path.join(set.dir, d));
      } catch {}
    }
  }
  saveManifest(set);
  return { set: publicSet(set), conflicts };
}

export function registerChanges(app) {
  app.get('/api/changes/:id', (req, res) => {
    const set = loadChangeSet(req.params.id);
    res.json({ changes: set ? publicSet(set) : null });
  });
  app.get('/api/changes/:id/diff', (req, res) => {
    const diff = fileDiff(req.params.id, String(req.query.path || ''));
    if (!diff) return res.status(404).json({ error: 'Dosya bu değişiklikte yok.' });
    res.json(diff);
  });
  app.post('/api/changes/:id/:action', (req, res) => {
    const { id, action } = req.params;
    if (!['accept', 'revert', 'reapply'].includes(action)) return res.status(404).json({ error: 'Bilinmeyen işlem.' });
    try {
      res.json(applyChangeAction(id, action, req.body?.paths, Boolean(req.body?.force)));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });
}
