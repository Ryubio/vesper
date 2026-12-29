// Telefondan (aynı ağdan) kullanım. Kapalı gelir. Her cihaz bilgisayarda görünen tek kullanımlık kodla eşleşir.
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import { loadConfig, saveConfig } from './store.js';

const DEFAULT_PORT = 4390;
const CODE_MS = 5 * 60 * 1000;
const MAX_TRIES = 8;
const COOKIE = 'vesper_device';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // karışan harf/rakamlar yok

let server = null;
let lastError = '';
let pairing = null; // { code, expires, tries }

const hash = (v) => crypto.createHash('sha256').update(v).digest('hex');
export const isRemote = (req) => Boolean(req.socket.vesperRemote);

const PRIVATE_RE = /^(::ffff:)?(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^::1$/;
const VIRTUAL_RE = /^(docker|br-|veth|virbr|vmnet|vbox|vethernet|utun|zt|cni|flannel)/i;

function lanAddresses() {
  const rank = (a) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : 2);
  return Object.entries(os.networkInterfaces())
    .filter(([name]) => !VIRTUAL_RE.test(name))
    .flatMap(([, list]) => list || [])
    .filter((i) => i.family === 'IPv4' && !i.internal && PRIVATE_RE.test(i.address))
    .map((i) => i.address)
    .sort((a, b) => rank(a) - rank(b));
}

// Telefonun erişebildiği işler. Ayarlar, anahtarlar, yedek, terminal ve kapatma bilerek burada yok.
const ALLOWED = [
  ['GET', /^\/(outputs|preview)\//],
  ['GET', /^\/api\/(discovery|telemetry|limits|sessions|projects|projects\/info|fs\/list|library|library\/pulls|gallery|memory|knowledge|macros|schedules|analytics|runs)$/],
  ['GET', /^\/api\/(changes|runs)\/[\w-]+(\/(diff|events))?$/],
  ['POST', /^\/api\/(sessions|projects\/create|route-suggest|preview|memory|knowledge\/search|documents\/read)$/],
  ['POST', /^\/api\/run\/(single|compare|pipeline|judge)$/],
  ['POST', /^\/api\/runs\/[\w-]+\/stop$/],
  ['POST', /^\/api\/asks\/[\w-]+$/],
  ['POST', /^\/api\/changes\/[\w-]+\/(accept|revert|reapply)$/],
  ['POST', /^\/api\/services\/(ollama|lmstudio|comfyui|a1111)\/(start|stop)$/],
  ['POST', /^\/api\/services\/(vram\/cleanup|ollama\/unload)$/],
  ['PATCH', /^\/api\/sessions\/[\w-]+$/],
  ['DELETE', /^\/api\/(sessions|runs)\/[\w-]+$/],
  ['PUT', /^\/api\/favorites$/]
];

function deviceOf(req) {
  const token = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`))?.[1];
  if (!token) return null;
  const h = hash(token);
  return loadConfig().remote.devices.find((d) => d.tokenHash === h) || null;
}

/** Bütün isteklerin ilk kapısı. */
export function remoteGuard(req, res, next) {
  if (!isRemote(req)) return next();
  if (!PRIVATE_RE.test(req.socket.remoteAddress || '')) return res.status(403).end();
  const [host] = (req.headers.host || '').split(':');
  if (!lanAddresses().includes(host) && host !== '127.0.0.1') return res.status(403).send('Bu adres kabul edilmiyor.');
  if (!/^\/(api|outputs|preview)\//.test(req.path)) return next(); // arayüz dosyaları gizli değil
  if (/^\/api\/remote\/(me|pair)$/.test(req.path)) return next();
  if (req.method === 'GET' && req.path.startsWith('/preview/')) return next(); // jeton zaten anahtar
  const device = deviceOf(req);
  if (!device) return res.status(401).json({ error: 'Bu cihaz eşleşmemiş.' });
  if (!ALLOWED.some(([method, re]) => (method === req.method || (method === 'GET' && req.method === 'HEAD')) && re.test(req.path))) {
    return res.status(403).json({ error: 'Bu işlem yalnızca bilgisayardan yapılabilir.' });
  }
  if (Date.now() - Date.parse(device.lastSeen || 0) > 60_000) {
    const cfg = loadConfig();
    const d = cfg.remote.devices.find((x) => x.id === device.id);
    if (d) d.lastSeen = new Date().toISOString();
    saveConfig(cfg);
  }
  next();
}

/** Tam yetki komut çalıştırabilir; telefonu ele geçiren biri bunu yapamasın. */
export function remoteRunGuard(req, res, next) {
  if (isRemote(req)) {
    const wantsFull = (o) => o?.permissionMode === 'bypassPermissions';
    const { options, steps, targets } = req.body || {};
    if (wantsFull(options) || [...(steps || []), ...(targets || [])].some((s) => wantsFull(s?.options))) {
      return res.status(403).json({ error: 'Tam Yetki modu telefondan kullanılamaz. "Düzenleyebilir" seçeneğiyle dene.' });
    }
  }
  next();
}

function start(app, port) {
  return new Promise((resolve) => {
    const s = http.createServer(app);
    s.on('connection', (socket) => (socket.vesperRemote = true));
    s.once('error', (err) => {
      lastError = err.code === 'EADDRINUSE' ? `${port} portu başka bir programda.` : err.message;
      resolve(false);
    });
    s.listen(port, '0.0.0.0', () => {
      lastError = '';
      server = s;
      resolve(true);
    });
  });
}

function stop() {
  pairing = null;
  server?.close();
  server?.closeAllConnections();
  server = null;
}

function newCode() {
  const pick = () => ALPHABET[crypto.randomInt(ALPHABET.length)];
  pairing = { code: Array.from({ length: 8 }, pick).join(''), expires: Date.now() + CODE_MS, tries: 0 };
}

const status = () => {
  const { remote } = loadConfig();
  if (pairing && pairing.expires < Date.now()) pairing = null;
  const port = server?.address()?.port;
  return {
    enabled: Boolean(server),
    error: lastError,
    urls: server ? lanAddresses().map((ip) => `http://${ip}:${port}`) : [],
    code: pairing?.code || '',
    expiresAt: pairing?.expires || 0,
    devices: remote.devices.map(({ id, name, createdAt, lastSeen }) => ({ id, name, createdAt, lastSeen }))
  };
};

export async function startRemoteIfEnabled(app) {
  const { remote } = loadConfig();
  if (remote.enabled) await start(app, remote.port || DEFAULT_PORT);
}

export function registerRemote(app) {
  app.get('/api/remote/me', (req, res) => res.json({ remote: isRemote(req), paired: !isRemote(req) || Boolean(deviceOf(req)) }));

  app.post('/api/remote/pair', (req, res) => {
    if (!isRemote(req)) return res.status(400).json({ error: 'Eşleştirme telefondan yapılır.' });
    const given = String(req.body?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!pairing || pairing.expires < Date.now()) return res.status(410).json({ error: 'Kodun süresi doldu. Bilgisayarda yeni kod oluştur.' });
    const ok = given.length === pairing.code.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(pairing.code));
    if (!ok) {
      if (++pairing.tries >= MAX_TRIES) pairing = null;
      return res.status(403).json({ error: 'Kod yanlış.' });
    }
    pairing = null;
    const token = crypto.randomBytes(32).toString('base64url');
    const cfg = loadConfig();
    const now = new Date().toISOString();
    const ua = req.headers['user-agent'] || '';
    const name = /iPhone|iPad/.exec(ua)?.[0] || (/Android/.test(ua) ? 'Android' : 'Tarayıcı');
    cfg.remote.devices = [...cfg.remote.devices, { id: crypto.randomBytes(4).toString('hex'), name, tokenHash: hash(token), createdAt: now, lastSeen: now }].slice(-10);
    saveConfig(cfg);
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${180 * 86400}`);
    res.json({ ok: true });
  });

  // Aşağıdakilere yalnızca bilgisayardan erişilir (remoteGuard izin listesinde yoklar)
  app.get('/api/remote', (_req, res) => res.json(status()));
  app.post('/api/remote/enable', async (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    if (enabled && !server) {
      const port = loadConfig().remote.port || DEFAULT_PORT;
      if (!(await start(app, port))) return res.status(500).json({ error: lastError });
      newCode();
    }
    if (!enabled) stop();
    const cfg = loadConfig();
    cfg.remote.enabled = enabled;
    saveConfig(cfg);
    res.json(status());
  });
  app.post('/api/remote/code', (_req, res) => {
    if (!server) return res.status(400).json({ error: 'Önce telefondan kullanımı aç.' });
    newCode();
    res.json(status());
  });
  app.delete('/api/remote/devices/:id', (req, res) => {
    const cfg = loadConfig();
    cfg.remote.devices = cfg.remote.devices.filter((d) => d.id !== req.params.id);
    saveConfig(cfg);
    res.json(status());
  });
}
