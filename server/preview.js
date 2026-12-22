// AI'ın yazdığı HTML sayfasını yanındaki css/js/görsellerle birlikte yalıtılmış olarak sunar.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, OUTPUTS_DIR } from './store.js';

const SENSITIVE_PATH_RE =
  /(?:^|[\\/])(\.ssh|\.gnupg|\.aws|\.kube|\.netrc|\.npmrc|\.env(?:\.[^\\/]+)?|id_rsa|id_ed25519|id_ecdsa|credentials\.json|secrets?\.json)(?:[\\/]|$)|^\/etc\/(shadow|passwd|sudoers)/i;

export function isSensitiveLocalPath(filePath) {
  const normalized = path.resolve(filePath);
  const inDataDir = normalized.startsWith(DATA_DIR + path.sep) && !normalized.startsWith(OUTPUTS_DIR + path.sep);
  return inDataDir || SENSITIVE_PATH_RE.test(normalized);
}

export const SANDBOX_CSP = 'sandbox allow-scripts allow-modals allow-forms allow-popups allow-pointer-lock allow-downloads';

// Yalıtılmış sayfada tarayıcı deposu kapalıdır; oyun/uygulama çökmesin diye geçici bir depo verilir.
export const STORAGE_SHIM =
  "<script>try{localStorage}catch(e){for(const n of['localStorage','sessionStorage']){const d=new Map();Object.defineProperty(window,n,{value:{getItem:k=>d.has(''+k)?d.get(''+k):null,setItem:(k,v)=>void d.set(''+k,''+v),removeItem:k=>void d.delete(''+k),clear:()=>d.clear(),key:i=>[...d.keys()][i]??null,get length(){return d.size}}})}}</script>";

const roots = new Map(); // jeton → klasör. Tahmin edilemeyen jeton, o klasör için erişim anahtarıdır.

/** Yalıtılmış sayfa "null" kökeninden istek atar; bu yüzden CORS katmanından önce takılır. */
export function servePreview(app) {
  app.get('/preview/:token/{*file}', (req, res) => {
    const root = roots.get(req.params.token);
    if (!root) return res.status(404).send('Önizleme bağlantısının süresi dolmuş.');
    const rel = [].concat(req.params.file || []).join('/') || 'index.html';
    let file = path.resolve(root, rel);
    try {
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      file = fs.realpathSync(file);
    } catch {
      return res.status(404).send('Dosya yok.');
    }
    const inside = path.relative(root, file);
    if (inside.startsWith('..') || path.isAbsolute(inside) || isSensitiveLocalPath(file)) return res.status(403).send('Bu dosya önizlenemez.');
    res.setHeader('Content-Security-Policy', SANDBOX_CSP);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    if (!/\.html?$/i.test(file)) return res.sendFile(file);
    const html = fs.readFileSync(file, 'utf8');
    const at = html.search(/<head[^>]*>/i);
    const cut = at >= 0 ? at + html.slice(at).indexOf('>') + 1 : (/^\s*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0);
    res.type('html').send(html.slice(0, cut) + STORAGE_SHIM + html.slice(cut));
  });
}

export function registerPreview(app) {
  app.post('/api/preview', (req, res) => {
    const dir = path.resolve(String(req.body?.dir || ''));
    const file = path.resolve(dir, String(req.body?.path || ''));
    const rel = path.relative(dir, file);
    if (!req.body?.dir || rel.startsWith('..') || path.isAbsolute(rel) || isSensitiveLocalPath(file) || !fs.existsSync(file)) {
      return res.status(400).json({ error: 'Dosya önizlenemiyor.' });
    }
    const root = fs.realpathSync(dir);
    let token = [...roots].find(([, d]) => d === root)?.[0];
    if (!token) roots.set((token = crypto.randomUUID()), root);
    res.json({ url: `/preview/${token}/${rel.split(path.sep).map(encodeURIComponent).join('/')}` });
  });
}
