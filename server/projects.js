// "Nerede çalışacak, sıfırdan mı başlayacak, hangi dosyalara dokunacak" bilgisi: klasör bilgisi, yeni proje açma, ajana verilecek not.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { walkFiles } from './changes.js';
import { DATA_DIR, loadConfig, saveConfig } from './store.js';

const KINDS = [
  ['project.godot', 'Godot'],
  ['package.json', 'Node.js / Web'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['Cargo.toml', 'Rust'],
  ['go.mod', 'Go'],
  ['pom.xml', 'Java'],
  ['build.gradle', 'Java / Android'],
  ['index.html', 'Web sayfası']
];

export const defaultProjectsDir = () => path.join(os.homedir(), 'Vesper');

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Ev klasörü ve disk kökü proje değildir: ajan bütün dosyalarını gezer, geri alma da eksik kalır. */
export const isTooBroad = (dir) => {
  const d = path.resolve(dir);
  return d === path.resolve(os.homedir()) || path.dirname(d) === d || d === path.dirname(os.homedir());
};

export function rememberProject(dir) {
  if (!dir || !isDir(dir) || isTooBroad(dir)) return;
  const cfg = loadConfig();
  const full = path.resolve(dir);
  if (cfg.recentProjects[0]?.path === full && Date.now() - Date.parse(cfg.recentProjects[0].lastUsed) < 60_000) return;
  cfg.recentProjects = [
    { path: full, lastUsed: new Date().toISOString() },
    ...cfg.recentProjects.filter((p) => p.path !== full)
  ].slice(0, 12);
  saveConfig(cfg);
}

/** Ajanın sistem talimatına eklenen proje notu. */
export function projectBrief(project, workDir) {
  if (!project) return '';
  const files = (Array.isArray(project.files) ? project.files : []).map(String).slice(0, 60);
  const lines = [`Çalışma klasörü: ${workDir}`];
  if (project.start === 'new') {
    lines.push(
      'Bu iş SIFIRDAN başlıyor: klasör yeni ya da boş. Gerekli klasör ve dosya yapısını kendin kur, bütün dosyaları bu klasörün içine yaz ve sonunda projenin nasıl çalıştırılacağını söyle.'
    );
  } else {
    lines.push(
      'Bu VAR OLAN bir proje: değiştirmeden önce ilgili dosyaları oku, mevcut yapıyı ve kod stilini koru, baştan yazma, istenmeyen dosyalara dokunma.'
    );
  }
  if (files.length > 0) {
    lines.push(`Yalnızca şu dosyalar üzerinde çalış; başka dosyayı ancak zorunluysa ve nedenini söyleyerek değiştir:\n${files.map((f) => `- ${f}`).join('\n')}`);
  }
  return `--- Proje ---\n${lines.join('\n')}`;
}

async function describe(dir) {
  const { files, truncated } = await walkFiles(dir, { maxFiles: 1500 });
  const names = [...files.keys()];
  const kind = KINDS.find(([marker]) => names.some((n) => n === marker || n.split('/').length === 2 && n.endsWith(`/${marker}`)));
  return {
    path: dir,
    name: path.basename(dir) || dir,
    kind: kind?.[1] || '',
    empty: names.length === 0,
    filesCount: names.length,
    truncated,
    tooBroad: isTooBroad(dir),
    writable: (() => {
      try {
        fs.accessSync(dir, fs.constants.W_OK);
        return true;
      } catch {
        return false;
      }
    })(),
    files: names
      .map((n) => ({ path: n, size: files.get(n).size, mtimeMs: files.get(n).mtimeMs }))
      .sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path, 'tr'))
  };
}

export function registerProjects(app) {
  app.get('/api/projects', (_req, res) => {
    const cfg = loadConfig();
    res.json({
      recent: cfg.recentProjects.filter((p) => isDir(p.path)).map((p) => ({ ...p, name: path.basename(p.path) })),
      newProjectsDir: defaultProjectsDir(),
      home: os.homedir()
    });
  });

  app.get('/api/projects/info', async (req, res) => {
    const dir = path.resolve(String(req.query.path || ''));
    if (!req.query.path || !isDir(dir)) return res.status(400).json({ error: 'Klasör bulunamadı.' });
    if (dir === DATA_DIR || dir.startsWith(DATA_DIR + path.sep)) return res.status(400).json({ error: 'Vesper’in kendi veri klasöründe çalışılamaz.' });
    res.json(await describe(dir));
  });

  app.post('/api/projects/create', (req, res) => {
    const name = String(req.body?.name || '').trim();
    const parent = path.resolve(String(req.body?.parent || defaultProjectsDir()));
    if (!name || name.length > 80 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /^\.+$/.test(name) || /[. ]$/.test(name)) {
      return res.status(400).json({ error: 'Proje adında / \\ : * ? " < > | karakterleri olamaz.' });
    }
    if (parent !== defaultProjectsDir() && !isDir(parent)) return res.status(400).json({ error: 'Üst klasör bulunamadı.' });
    const dir = path.join(parent, name);
    try {
      if (fs.existsSync(dir) && (!isDir(dir) || fs.readdirSync(dir).length > 0)) {
        return res.status(409).json({ error: 'Bu adda dolu bir klasör zaten var. Başka ad ver ya da "Var olana devam et"i seç.' });
      }
      fs.mkdirSync(dir, { recursive: true });
      rememberProject(dir);
      res.json({ ok: true, path: dir });
    } catch (err) {
      res.status(500).json({ error: `Klasör açılamadı: ${err.message}` });
    }
  });
}
