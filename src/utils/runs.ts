import type { AIModel, Attachment, ChangeSet, ExecutionMode, ResponseItem, RunTurn, Session, TaskProfile } from '../types';
import { aiLabel, findModel, isImageModel, splitAiId, withEffort } from './models';

export type RunKind = 'single' | 'compare' | 'pipeline' | 'judge';
type Evt = Record<string, unknown>;

// İşin türü ve hedef kartı kimliğinde taşınır; pencere yeniden açılınca sunucudaki iş doğru karta bağlanır.
export const makeRunId = (kind: RunKind, target: string) => `${kind}_${target}_${Math.random().toString(36).slice(2, 8)}`;
export function parseRunId(id: string): { kind: RunKind; target: string } {
  const [kind, target] = id.split('_');
  return { kind: kind as RunKind, target };
}

export function makeSession(mode: ExecutionMode = 'single'): Session {
  const now = new Date().toISOString();
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'Yeni sohbet',
    mode,
    turns: [],
    createdAt: now,
    updatedAt: now
  };
}

/** Yanıtı beklenen kart */
export function responseStub(models: AIModel[], tasks: TaskProfile[], aiId: string, taskId: string, stepIndex?: number): ResponseItem {
  const model = findModel(models, aiId);
  const task = tasks.find((t) => t.id === taskId);
  return {
    id: `resp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    aiId,
    aiLabel: aiLabel(models, aiId),
    providerName: model?.providerName || 'AI',
    accent: model?.accent || 'sky',
    taskId,
    taskLabel: task?.shortLabel || task?.label || taskId,
    stepIndex,
    status: typeof stepIndex === 'number' && stepIndex > 0 ? 'pending' : 'streaming',
    statusText: 'Bağlanıyor...',
    content: '',
    thinking: '',
    tools: [],
    images: []
  };
}

const unfinished = (r: ResponseItem) => r.status === 'streaming' || r.status === 'pending';
const closeThread = (r: ResponseItem): ResponseItem => (r.thread ? { ...r, thread: { ...r.thread, closed: true } } : r);

/** Kalan turlardaki sohbet kayıtlarını kapatır: aynı kayıt silinen ya da ayrılan mesajları da içeriyor. */
export const closeThreads = (turns: RunTurn[]): RunTurn[] => turns.map((t) => ({ ...t, responses: t.responses.map(closeThread) }));

/** Bu AI'ın kendi kaydındaki sohbet sürdürülebiliyorsa onu ve kapsadığı son turu döndürür. */
export function openThread(turns: RunTurn[], aiId: string) {
  const provider = splitAiId(aiId).base.split('::')[0];
  for (const turn of [...turns].reverse()) {
    if (turn.mode !== 'single') continue;
    const last = [...turn.responses].reverse().find((r) => splitAiId(r.aiId).base.split('::')[0] === provider);
    if (last) return last.thread && !last.thread.closed && last.status === 'done' ? { ...last.thread, turnId: turn.id } : undefined;
  }
  return undefined;
}

function applyEvent(resp: ResponseItem, evt: Evt): ResponseItem {
  switch (evt.type) {
    case 'step_start':
      return { ...resp, status: 'streaming', statusText: 'Adım başlatıldı...' };
    case 'status':
      return { ...resp, status: 'streaming', statusText: String(evt.text || '') };
    case 'sources':
      return { ...resp, sources: evt.sources as ResponseItem['sources'] };
    case 'token':
      return { ...resp, status: 'streaming', content: resp.content + String(evt.delta || '') };
    case 'thinking':
      return { ...resp, status: 'streaming', thinking: resp.thinking + String(evt.delta || '') };
    case 'tool':
      return {
        ...resp,
        status: 'streaming',
        statusText: `Araç çalışıyor: ${String(evt.name || '')}`,
        tools: [...resp.tools, { id: String(evt.id || resp.tools.length), name: String(evt.name || 'Tool'), input: evt.input }]
      };
    case 'tool_result':
      return {
        ...resp,
        tools: resp.tools.map((t) =>
          t.id === String(evt.toolUseId || '') ? { ...t, resultPreview: String(evt.preview || ''), isError: Boolean(evt.isError) } : t
        )
      };
    case 'image':
      return {
        ...resp,
        images: [
          ...resp.images,
          { url: String(evt.url || ''), filename: String(evt.filename || 'image.png'), meta: evt.meta as ResponseItem['images'][0]['meta'] }
        ]
      };
    case 'changes':
      return { ...resp, changes: evt.changes as ChangeSet };
    case 'unlinked':
      return { ...resp, unlinked: evt.names as string[] };
    case 'web':
      return { ...resp, web: { query: String(evt.query || ''), links: evt.links as NonNullable<ResponseItem['web']>['links'] } };
    case 'trimmed':
      return { ...resp, trimmed: evt.names as string[] };
    case 'notice':
      return { ...resp, notice: String(evt.text || '') };
    case 'ask':
      return { ...resp, status: 'streaming', statusText: 'İznin bekleniyor', asks: [...(resp.asks || []), evt.ask as NonNullable<ResponseItem['asks']>[0]] };
    case 'ask_done':
      return { ...resp, statusText: 'Çalışıyor...', asks: resp.asks?.map((a) => (a.id === evt.id ? { ...a, answer: evt.answer as 'once' } : a)) };
    case 'thread':
      return { ...resp, thread: evt.thread as ResponseItem['thread'] };
    case 'done':
      return { ...resp, status: 'done', statusText: '', stats: evt.stats as ResponseItem['stats'] };
    case 'error':
      return {
        ...resp,
        // CLI hatayı bir de yanıt gibi yazmışsa iki kez gösterme, devralan AI'a da aktarma
        content: resp.content.trim() && String(evt.message).includes(resp.content.trim()) ? '' : resp.content,
        status: 'error',
        statusText: '',
        error: String(evt.message || 'Bilinmeyen hata'),
        errorKind: (evt.kind as ResponseItem['errorKind']) || ''
      };
    case 'aborted':
      return { ...closeThread(resp), ...(unfinished(resp) ? { status: 'done' as const, statusText: 'Durduruldu' } : {}) };
    default:
      return resp;
  }
}

function mapTargets(turn: RunTurn, kind: RunKind, target: string, key: string, fn: (r: ResponseItem) => ResponseItem): RunTurn {
  if (kind === 'judge') return turn.judgeResponse ? { ...turn, judgeResponse: fn(turn.judgeResponse) } : turn;
  const id = key || (kind === 'single' ? target : '');
  return { ...turn, responses: turn.responses.map((r) => ((id ? r.id === id : r.status === 'streaming' || r.status === 'pending') ? fn(r) : r)) };
}

const mapTurn = (s: Session, turnId: string, fn: (t: RunTurn) => RunTurn): Session => ({
  ...s,
  turns: s.turns.map((t) => (t.id === turnId ? fn(t) : t))
});

export function applyRunEvent(s: Session, turnId: string, kind: RunKind, target: string, evt: Evt): Session {
  if (evt.type === 'noop') return s;
  if (evt.type === 'memo') return { ...s, memo: evt.memo as Session['memo'] };
  const key = String(evt.targetKey || evt.stepId || '');
  // Genel durum iletisi, sırasını bekleyen adımları "çalışıyor" göstermesin
  const skip = (r: ResponseItem) => evt.type === 'status' && !key && r.status === 'pending';
  return mapTurn(s, turnId, (t) => mapTargets(t, kind, target, key, (r) => (skip(r) ? r : applyEvent(r, evt))));
}

/** Akış bittiğinde hiçbir kart "çalışıyor" halinde kalmasın. */
export function settleRun(s: Session, turnId: string, kind: RunKind, target: string, error?: string): Session {
  return {
    ...mapTurn(s, turnId, (t) =>
      mapTargets(t, kind, target, '', (r) => {
        if (!unfinished(r)) return r;
        return error ? applyEvent(r, { type: 'error', message: error }) : { ...r, status: 'done', statusText: r.content ? '' : 'Tamamlandı' };
      })
    ),
    updatedAt: new Date().toISOString()
  };
}

/** Sürmekte olan işe yeniden bağlanırken kart boşaltılır; olaylar baştan oynatılır. */
export function resetRun(s: Session, turnId: string, kind: RunKind, target: string): Session {
  const blank = (r: ResponseItem): ResponseItem => ({
    ...r,
    status: r.stepIndex ? 'pending' : 'streaming',
    statusText: 'Bağlanıyor...',
    content: '',
    thinking: '',
    tools: [],
    images: [],
    sources: undefined,
    changes: undefined,
    thread: undefined,
    asks: undefined,
    unlinked: undefined,
    web: undefined,
    trimmed: undefined,
    notice: undefined,
    error: undefined,
    errorKind: undefined,
    stats: undefined
  });
  return mapTurn(s, turnId, (t) =>
    kind === 'compare' || kind === 'pipeline' ? { ...t, responses: t.responses.map(blank) } : mapTargets(t, kind, target, '', blank)
  );
}

/** Pencere kapanırken yarım kalmış ve sunucuda da sürmeyen kartları kapatır. */
export function closeStale(s: Session): Session {
  const close = (r: ResponseItem): ResponseItem => (unfinished(r) ? { ...closeThread(r), status: 'done', statusText: 'Durduruldu' } : r);
  return {
    ...s,
    turns: (s.turns || []).map((t) => ({
      ...t,
      responses: (t.responses || []).map(close),
      judgeResponse: t.judgeResponse && close(t.judgeResponse)
    }))
  };
}

/** Turun sunucuda metni duran dosyaları; görseller saklanmaz. */
export const savedFiles = (turn: RunTurn): Attachment[] =>
  (turn.attachments || []).flatMap((a, i) => (a.ref ? [{ id: `${turn.id}-${i}`, name: a.name, kind: 'text' as const, size: 0, ref: a.ref }] : []));

/** Bu AI'ın daha görmediği, sohbette önceden eklenmiş dosyalar. Kendi kaydı süren AI onları hatırlar. */
export function earlierFiles(turns: RunTurn[], thread: { turnId: string } | undefined, now: Attachment[]): Attachment[] {
  const seen = new Set(now.map((a) => a.ref));
  return turns
    .slice(thread ? turns.findIndex((t) => t.id === thread.turnId) + 1 : 0)
    .flatMap(savedFiles)
    .reverse()
    .filter((a) => !seen.has(a.ref) && seen.add(a.ref))
    .slice(0, 5)
    .reverse()
    .map((a) => ({ ...a, earlier: true }));
}

/** Sohbetin tamamı; sığmayan eski kısmı sunucu özetler. */
export function buildHistory(turns: RunTurn[]): { role: 'user' | 'assistant'; content: string; turnId: string }[] {
  return turns.flatMap((t) => {
    const ok = t.responses.filter((r) => r.content);
    const done = ok.filter((r) => r.status === 'done');
    const best =
      t.mode === 'compare' ? (t.judgeResponse?.content ? t.judgeResponse : done[0] || ok[0]) : done[done.length - 1] || ok[ok.length - 1];
    const user = { role: 'user' as const, content: t.prompt, turnId: t.id };
    return best?.content ? [user, { role: 'assistant' as const, content: best.content, turnId: t.id }] : [user];
  });
}

const maker = (aiId: string) => splitAiId(aiId).base.split('::')[0].replace(/^antigravity.*/, 'antigravity');

/** Limiti dolan AI'ın yerine geçebilecekler: her sağlayıcıdan bir model, abonelikler önce. */
export function fallbackModels(models: AIModel[], turn: RunTurn, failed: ResponseItem): AIModel[] {
  const tried = new Set([maker(failed.aiId), ...turn.responses.filter((r) => r.status === 'error').map((r) => maker(r.aiId))]);
  const order = ['cloud-cli', 'cloud', 'local', 'agent-cli'];
  const usable = models.filter(
    (m) =>
      m.status === 'online' &&
      !isImageModel(m) &&
      !tried.has(maker(m.id)) &&
      (failed.taskId !== 'agent' || m.capabilities.includes('agent'))
  );
  const score = (m: AIModel) => (/sonnet|flash|neon|codex|mini/i.test(m.modelKey) ? 0 : /fable|opus|max|pro/i.test(m.modelKey) ? 2 : 1);
  usable.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || score(a) - score(b));
  const seen = new Set<string>();
  return usable
    .filter((m) => !seen.has(maker(m.id)) && seen.add(maker(m.id)))
    .slice(0, 3)
    .map((m) => ({ ...m, id: withEffort(m) }));
}

/** Eklenen görseli gerçekten görebilen modeller. */
export function seesImages(m?: AIModel): boolean {
  if (!m) return true;
  return isImageModel(m) || m.capabilities.includes('vision') || m.category === 'cloud' || /^(claude-cli|antigravity|codex)/.test(m.providerId);
}
