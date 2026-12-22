import { loadConfig, saveConfig, upsertSession } from './store.js';
import { findTask } from './tasks.js';
import { runSingleAI } from './runners.js';

let timerHandle = null;
const runningIds = new Set();

export async function executeScheduleNow(scheduleId) {
  const cfg = loadConfig();
  const sched = (cfg.schedules || []).find((s) => s.id === scheduleId);
  if (!sched) throw new Error('Zamanlanmış görev bulunamadı.');
  if (runningIds.has(scheduleId)) throw new Error('Bu görev zaten çalışıyor.');

  runningIds.add(scheduleId);
  const startedAt = new Date().toISOString();
  let outputText = '';
  let errorMsg = '';
  let stats = null;

  try {
    const task = findTask(cfg, sched.taskId || 'chat');
    const res = await runSingleAI({
      config: cfg,
      aiId: sched.aiId,
      prompt: sched.prompt,
      history: [],
      task,
      options: {
        useMemory: Boolean(sched.useMemory),
        useKnowledge: Boolean(sched.useKnowledge),
        workDir: sched.workDir || cfg.defaultWorkDir,
        permissionMode: 'plan'
      },
      onEvent: (evt) => {
        if (evt.type === 'token') outputText += evt.delta || '';
        if (evt.type === 'done') stats = evt.stats;
      }
    });
    outputText = res?.text || outputText;
  } catch (err) {
    errorMsg = err.message || 'Çalıştırma hatası';
  } finally {
    runningIds.delete(scheduleId);
  }

  // Save result into sessions history so user can read it anytime!
  const sessionId = `sched-${scheduleId}-${Date.now()}`;
  upsertSession({
    id: sessionId,
    title: `⏰ ${sched.name}`,
    mode: 'single',
    turns: [
      {
        id: `turn-${Date.now()}`,
        mode: 'single',
        prompt: sched.prompt,
        createdAt: startedAt,
        responses: [
          {
            id: `resp-${Date.now()}`,
            aiId: sched.aiId,
            aiLabel: stats?.model || sched.aiId,
            providerName: stats?.provider || 'Otomasyon',
            accent: 'violet',
            taskId: sched.taskId || 'chat',
            taskLabel: 'Otomasyon',
            status: errorMsg ? 'error' : 'done',
            content: outputText,
            thinking: '',
            tools: [],
            images: [],
            error: errorMsg || undefined,
            stats: stats || undefined
          }
        ]
      }
    ]
  });

  // Update schedule lastRunAt / lastStatus
  const freshCfg = loadConfig();
  freshCfg.schedules = (freshCfg.schedules || []).map((s) =>
    s.id === scheduleId
      ? {
          ...s,
          lastRunAt: new Date().toISOString(),
          lastStatus: errorMsg ? 'error' : 'ok',
          lastSessionId: sessionId,
          lastPreview: (errorMsg || outputText).slice(0, 180)
        }
      : s
  );
  saveConfig(freshCfg);
  return { ok: !errorMsg, sessionId, outputText, error: errorMsg };
}

function isScheduleDue(sched, now) {
  if (!sched.enabled) return false;
  if (runningIds.has(sched.id)) return false;

  const lastMs = sched.lastRunAt ? new Date(sched.lastRunAt).getTime() : 0;
  const nowMs = now.getTime();

  if (sched.scheduleType === 'interval') {
    const mins = Math.max(5, Number(sched.intervalMinutes) || 60);
    return !lastMs || nowMs - lastMs >= mins * 60 * 1000;
  }

  if (sched.scheduleType === 'daily' && sched.dailyTime) {
    const [hh, mm] = String(sched.dailyTime).split(':').map(Number);
    if (Number.isNaN(hh) || Number.isNaN(mm)) return false;
    if (now.getHours() === hh && now.getMinutes() === mm) {
      // Only fire once per day
      if (!lastMs) return true;
      const lastDate = new Date(lastMs);
      return (
        lastDate.getFullYear() !== now.getFullYear() ||
        lastDate.getMonth() !== now.getMonth() ||
        lastDate.getDate() !== now.getDate()
      );
    }
  }
  return false;
}

export function startSchedulerLoop() {
  if (timerHandle) return;
  timerHandle = setInterval(() => {
    try {
      const cfg = loadConfig();
      const now = new Date();
      for (const sched of cfg.schedules || []) {
        if (isScheduleDue(sched, now)) {
          executeScheduleNow(sched.id).catch(() => {});
        }
      }
    } catch {}
  }, 30_000);
}
