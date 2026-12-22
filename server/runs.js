// Çalışan işler sunucuda yaşar: pencere kapansa ya da telefon uykuya geçse de iş sürer, geri gelen kaldığı yerden izler.
const jobs = new Map(); // runId → { events, subs, controller, done, sessionId, turnId, startedAt }
const KEEP_MS = 12 * 60 * 60 * 1000;
const KEEP_JOBS = 40;

function initSse(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

const write = (res, i, evt) => {
  if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify({ ...evt, _i: i })}\n\n`);
};

function subscribe(job, res, from = 0) {
  initSse(res);
  for (let i = from; i < job.events.length; i++) write(res, i, job.events[i]);
  if (job.done) return res.end();
  job.subs.add(res);
  const ping = setInterval(() => !res.destroyed && res.write(': ping\n\n'), 20_000); // bekleyen bağlantı kopmasın
  res.on('close', () => {
    clearInterval(ping);
    job.subs.delete(res);
  });
}

function prune() {
  const finished = [...jobs].filter(([, j]) => j.done).sort((a, b) => a[1].startedAt - b[1].startedAt);
  finished.forEach(([id, j], i) => {
    if (Date.now() - j.startedAt > KEEP_MS || finished.length - i > KEEP_JOBS) jobs.delete(id);
  });
}

/** work({ signal, emit }) bitene kadar olayları biriktirir ve isteği yapan pencereye akıtır. */
export async function runJob(req, res, work) {
  const { runId, sessionId = '', turnId = '' } = req.body || {};
  const id = String(runId || `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  if (jobs.has(id)) return subscribe(jobs.get(id), res);
  prune();
  const job = { events: [], subs: new Set(), controller: new AbortController(), done: false, sessionId, turnId, startedAt: Date.now() };
  jobs.set(id, job);
  const emit = (evt) => {
    const last = job.events[job.events.length - 1];
    const i = job.events.length;
    job.events.push(evt);
    // Ardışık durum satırları (ör. "çiziliyor… 12 sn") tekrar izlemede gereksiz yer tutmasın
    if (last?.type === 'status' && evt.type === 'status' && last.targetKey === evt.targetKey) job.events[i - 1] = { type: 'noop' };
    for (const sub of job.subs) write(sub, i, evt);
  };
  subscribe(job, res);
  // Kimliksiz (eski tarz) istekte geri dönüp izleyecek kimse yok: bağlantı kapanınca iş durur.
  if (!runId) res.on('close', () => !job.done && job.controller.abort());
  try {
    await work({ signal: job.controller.signal, emit });
  } catch (err) {
    if (!job.controller.signal.aborted) emit({ type: 'error', message: err.message || 'Bilinmeyen hata' });
  } finally {
    if (job.controller.signal.aborted) emit({ type: 'aborted' });
    job.done = true;
    for (const sub of job.subs) sub.end();
    if (!runId) jobs.delete(id);
  }
}

export function registerRuns(app) {
  app.get('/api/runs', (_req, res) =>
    res.json({ runs: [...jobs].map(([runId, j]) => ({ runId, sessionId: j.sessionId, turnId: j.turnId, done: j.done, startedAt: j.startedAt })) })
  );
  app.get('/api/runs/:id/events', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) return res.status(404).json({ error: 'Bu iş artık yok.' });
    subscribe(job, res, Math.max(0, Number(req.query.from) || 0));
  });
  app.post('/api/runs/:id/stop', (req, res) => {
    jobs.get(req.params.id)?.controller.abort();
    res.json({ ok: true });
  });
  /** Sonuç oturuma kaydedildi; artık saklamaya gerek yok. */
  app.delete('/api/runs/:id', (req, res) => {
    if (jobs.get(req.params.id)?.done) jobs.delete(req.params.id);
    res.json({ ok: true });
  });
}
