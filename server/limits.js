// Abonelikte kalan hak. İki aracın kendi "usage" komutu sorulur; bu sorgu model çalıştırmaz, hak harcamaz.
import { DATA_DIR } from './store.js';
import { findBin, runCli } from './platform.js';

const FRESH_MS = 3 * 60_000;
const cache = new Map(); // id → { at, rows }
let pending = null;
let claudeAsks = true;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Dec 25, 12:40am", "7am" gibi yerel saatler; yıl yazmaz, geçmişte kalıyorsa sonraki gün ya da yıldır. */
export function parseReset(text, now = new Date()) {
  const m = /(?:([a-z]{3})[a-z]* (\d{1,2}),? (?:at )?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text || '');
  if (!m) return null;
  const hour = (Number(m[3]) % 12) + (/pm/i.test(m[5]) ? 12 : 0);
  const d = new Date(now);
  if (m[1]) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    if (month < 0) return null;
    d.setMonth(month, Number(m[2]));
  }
  d.setHours(hour, Number(m[4]) || 0, 0, 0);
  if (d < now - 60_000) m[1] ? d.setFullYear(d.getFullYear() + 1) : d.setDate(d.getDate() + 1);
  return d.toISOString();
}

export function parseClaude(text) {
  return [...(text || '').matchAll(/^Current (session|week)(?: \(([^)]+)\))?: (\d+(?:\.\d+)?)% used(?:.*?resets ([^(\n]+))?/gim)].map((m) => ({
    group: !m[2] || /all models/i.test(m[2]) ? '' : m[2],
    window: m[1].toLowerCase() === 'week' ? 'week' : '5h',
    left: Math.max(0, Math.round(100 - Number(m[3]))),
    resetsAt: parseReset(m[4])
  }));
}

export function parseAntigravity(data) {
  return (data?.groups || []).flatMap((g) =>
    (g.buckets || [])
      .filter((b) => typeof b.remaining_fraction === 'number')
      .map((b) => ({ group: g.name.replace(/ models$/i, '').replace(' and ', ' / '), window: b.window === 'weekly' ? 'week' : b.window || '', left: Math.round(b.remaining_fraction * 100), resetsAt: b.reset_time || null }))
  );
}

const READERS = {
  async 'claude-cli'() {
    const bin = claudeAsks && findBin('claude');
    if (!bin) return [];
    const env = { ...process.env };
    for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE']) delete env[k];
    const { stdout } = await runCli(bin, ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config', '--tools', ''], { timeout: 30_000, env, cwd: DATA_DIR });
    const out = JSON.parse(stdout);
    if (out.num_turns > 0) claudeAsks = false; // eski sürüm bunu soru sanıp modele gönderdi: bir daha sorma
    return parseClaude(out.result);
  },
  async antigravity() {
    const bin = findBin('agy');
    if (!bin) return [];
    const { stdout } = await runCli(bin, ['usage', '--json'], { timeout: 20_000, cwd: DATA_DIR });
    return parseAntigravity(JSON.parse(stdout).command?.data);
  }
};

export function readLimits(force = false) {
  pending ||= Promise.all(
    Object.entries(READERS).map(async ([id, read]) => {
      const old = cache.get(id);
      if (old && Date.now() - old.at < (force ? 15_000 : FRESH_MS)) return;
      // Okunamazsa (giriş yok, internet yok, eski sürüm) gösterge gizlenir
      cache.set(id, { at: Date.now(), rows: await read().catch(() => []) });
    })
  ).finally(() => (pending = null));
  return pending.then(() => Object.fromEntries([...cache].filter(([, v]) => v.rows.length)));
}

export function registerLimits(app) {
  app.get('/api/limits', (req, res) => readLimits(req.query.fresh === '1').then((limits) => res.json({ limits })));
}
