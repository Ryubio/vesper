import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Columns2, GitBranch, Loader2, MessageSquare, Play, Plus, Power, Trash2, Zap } from 'lucide-react';
import { deleteMacroApi, deleteScheduleApi, runScheduleNowApi, saveMacroApi, saveScheduleApi, toggleScheduleApi } from '../api';
import { AiSelect } from './EffortMenu';
import { aiLabel, defaultTextModel, isImageAiId, isImageModel, withEffort } from '../utils/models';
import { LANG, tr } from '../utils/i18n';
import type { AIModel, ExecutionMode, SavedMacro, ScheduledTask, TaskProfile } from '../types';
import { btn, field, Modal } from './ui';

interface MacrosSchedulesViewProps {
  macros: SavedMacro[];
  schedules: ScheduledTask[];
  models: AIModel[];
  tasks: TaskProfile[];
  onMacrosChange: (next: SavedMacro[]) => void;
  onSchedulesChange: (next: ScheduledTask[]) => void;
  onRunMacro: (m: SavedMacro, executeImmediately: boolean) => void;
  onOpenSessionId: (sessionId: string) => void;
}

const MODE_ICON = { single: MessageSquare, compare: Columns2, pipeline: GitBranch };
const label = 'mb-1 block text-[12px] text-zinc-400';

function NewTemplate({ models, tasks, onClose, onSave }: { models: AIModel[]; tasks: TaskProfile[]; onClose: () => void; onSave: (t: Partial<SavedMacro> & Partial<ScheduledTask>, timed: boolean) => Promise<void> }) {
  const best = defaultTextModel(models.filter((m) => m.status === 'online' && !isImageModel(m))) || models[0];
  const other = models.find((m) => m.status === 'online' && !isImageModel(m) && m.providerId !== best?.providerId) || best;
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<ExecutionMode>('single');
  const [ai, setAi] = useState(best ? withEffort(best) : '');
  const [ai2, setAi2] = useState(other ? withEffort(other) : '');
  const [taskId, setTaskId] = useState('chat');
  const [timed, setTimed] = useState(false);
  const [every, setEvery] = useState<'daily' | 'interval'>('daily');
  const [time, setTime] = useState('09:00');
  const [minutes, setMinutes] = useState(60);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Kendiliğinden çalışırken kimse başında değildir: tek AI, görsel değil
  const multi = !timed && mode !== 'single';

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave(
        timed
          ? { name, aiId: ai, taskId, prompt, scheduleType: every, dailyTime: time, intervalMinutes: Math.max(5, minutes || 60), enabled: true, useMemory: true, useKnowledge: false }
          : {
              name,
              description: prompt.replace(/\s+/g, ' ').slice(0, 120),
              mode,
              aiIds: mode === 'compare' ? [ai, ai2] : [ai],
              taskId,
              promptTemplate: prompt,
              useMemory: true,
              useKnowledge: false,
              pipelineSteps:
                mode === 'pipeline'
                  ? [
                      { id: 's1', aiId: ai, taskId, instruction: 'İlk çıktıyı oluştur.' },
                      { id: 's2', aiId: ai2, taskId: 'debug', instruction: 'Önceki adımı geliştir ve kontrol et.' }
                    ]
                  : []
            },
        timed
      );
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Yeni şablon"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.ghost} onClick={onClose}>Vazgeç</button>
          <button type="button" className={btn.primary} disabled={saving || !name.trim() || !ai || (timed && !prompt.trim())} onClick={save}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Kaydet
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block"><span className={label}>Adı</span><input autoFocus className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn. Sabah özeti" /></label>
        <label className="block">
          <span className={label}>{timed ? 'Ne yapsın?' : 'Ne yapsın? (boş bırakırsan yalnızca AI seçimini hatırlar)'}</span>
          <textarea rows={3} className={`${field} resize-none`} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Her seferinde aynı yazdığın istek" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {!timed && (
            <label className="block"><span className={label}>Kim yapsın?</span>
              <select className={field} value={mode} onChange={(e) => setMode(e.target.value as ExecutionMode)}>
                <option value="single">Tek AI</option>
                <option value="compare">İki AI, yan yana</option>
                <option value="pipeline">İki AI, sırayla</option>
              </select>
            </label>
          )}
          <label className="block"><span className={label}>Görev</span>
            <select className={field} value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              {tasks.filter((t) => !timed || t.id !== 'image').map((t) => <option key={t.id} value={t.id}>{tr(t.label)}</option>)}
            </select>
          </label>
          <div><span className={label}>{multi ? 'Birinci AI' : 'AI'}</span><AiSelect value={ai} models={timed ? models.filter((m) => !isImageModel(m)) : models} onChange={setAi} /></div>
          {multi && <div><span className={label}>İkinci AI</span><AiSelect value={ai2} models={models} onChange={setAi2} /></div>}
        </div>
        <label className="flex cursor-pointer items-center gap-2 border-t border-white/[0.07] pt-3 text-[13px] text-zinc-200">
          <input
            type="checkbox"
            className="accent-violet-500"
            checked={timed}
            onChange={(e) => {
              setTimed(e.target.checked);
              if (e.target.checked && isImageAiId(ai)) setAi(best ? withEffort(best) : '');
              if (e.target.checked && taskId === 'image') setTaskId('chat');
            }}
          />
          Kendiliğinden çalışsın
        </label>
        {timed && (
          <div className="flex flex-wrap items-center gap-2">
            <select className={`${field} !w-auto`} value={every} aria-label="Ne sıklıkla?" onChange={(e) => setEvery(e.target.value as 'daily' | 'interval')}>
              <option value="daily">Her gün</option>
              <option value="interval">Belirli aralıklarla</option>
            </select>
            {every === 'daily' ? (
              <input type="time" aria-label="Saat" className={`${field} !w-auto`} value={time} onChange={(e) => setTime(e.target.value)} />
            ) : (
              <label className="flex items-center gap-2 text-[12.5px] text-zinc-300"><input type="number" min={5} className={`${field} !w-20`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /> dakikada bir</label>
            )}
            <span className="text-[12px] text-zinc-400">Vesper açıkken çalışır; sonucu sohbetlerinde bulursun.</span>
          </div>
        )}
        {error && <div role="alert" className="text-[12.5px] text-rose-300">{error}</div>}
      </div>
    </Modal>
  );
}

/** Tek liste: elle çalıştırılanlar (macros) ile kendiliğinden çalışanlar (schedules) ayrı saklanır, birlikte görünür. */
export function MacrosSchedulesView({ macros, schedules, models, tasks, onMacrosChange, onSchedulesChange, onRunMacro, onOpenSessionId }: MacrosSchedulesViewProps) {
  const [adding, setAdding] = useState(false);
  const [runningId, setRunningId] = useState('');
  const [error, setError] = useState('');

  const runNow = async (id: string) => {
    setRunningId(id);
    setError('');
    try {
      const res = await runScheduleNowApi(id);
      onSchedulesChange(res.schedules);
      if (!res.ok) setError(tr(res.error || 'Görev çalıştırılamadı'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunningId('');
    }
  };

  const icon = 'rounded-lg p-1.5 text-zinc-500 transition hover:bg-white/10 hover:text-white';
  const row = 'flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-card p-3.5';
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white"><Zap className="h-5 w-5 text-cyan-400" /> Şablonlar</h1>
          <p className="text-[12.5px] text-zinc-400">Sık yaptığın işleri bir kez kaydet; tek tıkla ya da belirlediğin saatte kendiliğinden çalışsın.</p>
        </div>
        <button type="button" className={btn.primary} onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Yeni şablon</button>
      </div>
      {error && <div role="alert" className="text-[12.5px] text-rose-300">{error}</div>}

      <div className="space-y-2">
        {macros.length + schedules.length === 0 && <div className="rounded-2xl border border-dashed border-white/10 py-12 text-center text-[13px] text-zinc-500">Henüz şablon yok.</div>}
        {schedules.map((s) => (
          <div key={s.id} className={`${row} ${s.enabled ? '' : 'opacity-60'}`}>
            <Clock className="h-4 w-4 shrink-0 text-emerald-400" />
            <div className="min-w-[180px] flex-1">
              <div className="truncate text-[13.5px] font-semibold text-white">{s.name}</div>
              <div className="text-[12px] text-zinc-400">
                {s.enabled ? (s.scheduleType === 'daily' ? `Her gün ${s.dailyTime}` : `${s.intervalMinutes} dakikada bir`) : 'Durduruldu'} · {aiLabel(models, s.aiId)}
              </div>
              {s.lastRunAt && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-zinc-400">
                  {s.lastStatus === 'ok' ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <AlertCircle className="h-3 w-3 text-rose-400" />}
                  {`Son çalışma: ${new Date(s.lastRunAt).toLocaleString(LANG === 'en' ? 'en-US' : 'tr-TR')}`}
                  {s.lastSessionId && <button type="button" onClick={() => onOpenSessionId(s.lastSessionId!)} className="text-sky-400 hover:underline">Sonucu aç</button>}
                </div>
              )}
            </div>
            <button type="button" className={btn.small} disabled={runningId === s.id} onClick={() => runNow(s.id)}>{runningId === s.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Şimdi çalıştır</button>
            <button type="button" className={icon} title={s.enabled ? 'Durdur' : 'Yeniden başlat'} onClick={async () => onSchedulesChange(await toggleScheduleApi(s.id, !s.enabled))}><Power className={`h-3.5 w-3.5 ${s.enabled ? 'text-emerald-400' : ''}`} /></button>
            <button type="button" className={icon} title="Sil" onClick={async () => onSchedulesChange(await deleteScheduleApi(s.id))}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
        {macros.map((m) => {
          const Icon = MODE_ICON[m.mode] || MessageSquare;
          return (
            <div key={m.id} className={row}>
              <Icon className="h-4 w-4 shrink-0 text-violet-400" />
              <div className="min-w-[180px] flex-1">
                <div className="truncate text-[13.5px] font-semibold text-white">{tr(m.name)}</div>
                <div className="line-clamp-2 text-[12px] text-zinc-400">{tr(m.description)}</div>
              </div>
              <button type="button" className={btn.small} onClick={() => onRunMacro(m, Boolean(m.promptTemplate))}><Play className="h-3 w-3" /> {m.promptTemplate ? 'Çalıştır' : 'Kullan'}</button>
              <button type="button" className={icon} title="Sil" onClick={async () => onMacrosChange(await deleteMacroApi(m.id, macros))}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          );
        })}
      </div>

      {adding && (
        <NewTemplate
          models={models}
          tasks={tasks}
          onClose={() => setAdding(false)}
          onSave={async (t, timed) => {
            if (timed) onSchedulesChange(await saveScheduleApi({ ...t, name: t.name!.trim(), prompt: t.prompt!.trim() }));
            else onMacrosChange(await saveMacroApi({ ...t, name: t.name!.trim() }, macros));
          }}
        />
      )}
    </div>
  );
}
