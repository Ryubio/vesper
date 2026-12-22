import React, { useState } from 'react';
import {
  Zap,
  Clock,
  Play,
  Plus,
  Trash2,
  Power,
  Loader2,
  GitBranch,
  Columns2,
  MessageSquare,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import {
  deleteMacroApi,
  deleteScheduleApi,
  runScheduleNowApi,
  saveMacroApi,
  saveScheduleApi,
  toggleScheduleApi
} from '../api';
import { AiSelect } from './EffortMenu';
import { aiLabel, isImageModel, withEffort } from '../utils/models';
import { tr } from '../utils/i18n';
import type { AIModel, ExecutionMode, SavedMacro, ScheduledTask, TaskProfile } from '../types';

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

export function MacrosSchedulesView({
  macros,
  schedules,
  models,
  tasks,
  onMacrosChange,
  onSchedulesChange,
  onRunMacro,
  onOpenSessionId
}: MacrosSchedulesViewProps) {
  // New Macro form
  const [mName, setMName] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mMode, setMMode] = useState<ExecutionMode>('single');
  const [mAi1, setMAi1] = useState(() => (models[0] ? withEffort(models[0]) : ''));
  const [mAi2, setMAi2] = useState(() => (models[1] || models[0] ? withEffort(models[1] || models[0]) : ''));
  const [mTask, setMTask] = useState('chat');
  const [mPrompt, setMPrompt] = useState('');

  // New Schedule form
  const [sName, setSName] = useState('');
  const [sAi, setSAi] = useState(() => (models[0] ? withEffort(models[0]) : ''));
  const [sTask, setSTask] = useState('summarize');
  const [sType, setSType] = useState<'interval' | 'daily'>('daily');
  const [sTime, setSTime] = useState('09:00');
  const [sInterval, setSInterval] = useState(60);
  const [sPrompt, setSPrompt] = useState('');
  const [runningSchedId, setRunningSchedId] = useState('');
  const [notice, setNotice] = useState('');

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const handleCreateMacro = async () => {
    if (!mName.trim()) return;
    const primaryAi = mAi1 || models[0]?.id || '';
    const secondAi = mAi2 || models[1]?.id || primaryAi;

    const next = await saveMacroApi({
      name: mName.trim(),
      description: mDesc.trim() || `${mMode.toUpperCase()} iş akışı`,
      mode: mMode,
      aiIds: mMode === 'compare' ? [primaryAi, secondAi] : [primaryAi],
      taskId: mTask,
      promptTemplate: mPrompt,
      useMemory: true,
      useKnowledge: false,
      pipelineSteps:
        mMode === 'pipeline'
          ? [
              { id: 's1', aiId: primaryAi, taskId: mTask, instruction: 'İlk çıktıyı oluştur.' },
              { id: 's2', aiId: secondAi, taskId: 'debug', instruction: 'Önceki adımı geliştir ve kontrol et.' }
            ]
          : []
    }, macros);
    onMacrosChange(next);
    setMName('');
    setMDesc('');
    setMPrompt('');
    flash('Makro kaydedildi!');
  };

  const handleDeleteMacro = async (id: string) => {
    const next = await deleteMacroApi(id, macros);
    onMacrosChange(next);
  };

  const handleCreateSchedule = async () => {
    if (!sName.trim() || !sPrompt.trim()) return;
    const aiId = sAi || models[0]?.id || '';
    const next = await saveScheduleApi({
      name: sName.trim(),
      aiId,
      taskId: sTask,
      prompt: sPrompt.trim(),
      scheduleType: sType,
      dailyTime: sTime,
      intervalMinutes: sInterval,
      enabled: true,
      useMemory: true,
      useKnowledge: true
    });
    onSchedulesChange(next);
    setSName('');
    setSPrompt('');
    flash('Zamanlanmış otomasyon oluşturuldu!');
  };

  const handleRunScheduleNow = async (id: string) => {
    setRunningSchedId(id);
    try {
      const res = await runScheduleNowApi(id);
      onSchedulesChange(res.schedules);
      flash(res.ok ? 'Zamanlı görev çalıştırıldı ve Geçmişe kaydedildi!' : `Hata: ${res.error}`);
    } catch (err: unknown) {
      flash(err instanceof Error ? err.message : 'Görev çalıştırılamadı');
    } finally {
      setRunningSchedId('');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white">
            <Zap className="h-5 w-5 text-sky-400" />
            Kayıtlı Makrolar & Zamanlanmış Otomasyonlar
          </h1>
          <p className="text-[12.5px] text-zinc-400">
            Tek tıkla çalıştıracağın çoklu AI iş akışları oluştur veya belirli saatlerde/aralıklarda otomatik çalışan AI görevleri planla.
          </p>
        </div>
        {notice && (
          <div className="rounded-xl border border-sky-500/35 bg-sky-500/15 px-3 py-1.5 text-[12px] text-sky-200">
            {notice}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* LEFT: Saved Macros */}
        <section className="rounded-2xl border border-white/[0.08] bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
              <Zap className="h-4 w-4 text-violet-400" />
              Tek Tık Makrolar ({macros.length})
            </h2>
          </div>

          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {macros.map((m) => (
              <div
                key={m.id}
                className="flex items-start justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 hover:border-violet-400/35"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {m.mode === 'pipeline' ? (
                      <GitBranch className="h-3.5 w-3.5 text-violet-400" />
                    ) : m.mode === 'compare' ? (
                      <Columns2 className="h-3.5 w-3.5 text-sky-400" />
                    ) : (
                      <MessageSquare className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    <span className="truncate text-[13px] font-semibold text-white">{tr(m.name)}</span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-zinc-400">{tr(m.description)}</p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onRunMacro(m, Boolean(m.promptTemplate))}
                    className="flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-violet-500"
                  >
                    <Play className="h-3 w-3" /> {m.promptTemplate ? 'Çalıştır' : 'Yükle'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMacro(m.id)}
                    className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Add Macro Form */}
          <div className="border-t border-white/[0.07] pt-3 space-y-2.5">
            <div className="text-[12px] font-semibold text-zinc-300">+ Yeni Makro Kaydet</div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Makro adı (örn. Godot Kod İncele)"
                className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none"
              />
              <select
                value={mMode}
                onChange={(e) => setMMode(e.target.value as ExecutionMode)}
                className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none"
              >
                <option value="single">Tek AI</option>
                <option value="compare">Karşılaştır (2 AI)</option>
                <option value="pipeline">Zincir (Adım 1 → Adım 2)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <AiSelect value={mAi1} models={models} onChange={setMAi1} />
              {mMode === 'single' ? (
                <select
                  value={mTask}
                  onChange={(e) => setMTask(e.target.value)}
                  className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11.5px] text-white outline-none"
                >
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              ) : (
                <AiSelect value={mAi2} models={models} onChange={setMAi2} />
              )}
            </div>
            <input
              value={mPrompt}
              onChange={(e) => setMPrompt(e.target.value)}
              placeholder="Hazır prompt şablonu (opsiyonel — boş bırakırsan sadece ayarları yükler)"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none"
            />
            <button
              type="button"
              onClick={handleCreateMacro}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-600/80 py-2 text-[12px] font-semibold text-white hover:bg-violet-500"
            >
              <Plus className="h-3.5 w-3.5" /> Makro Ekle
            </button>
          </div>
        </section>

        {/* RIGHT: Scheduled Automations */}
        <section className="rounded-2xl border border-white/[0.08] bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-white">
              <Clock className="h-4 w-4 text-emerald-400" />
              Zamanlanmış Otomasyonlar ({schedules.length})
            </h2>
          </div>

          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {schedules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 py-10 text-center text-[12px] text-zinc-500">
                Henüz zamanlı otomasyon yok. Aşağıdan günlük veya periyodik çalışan bir AI görevi planla (sonuçlar otomatik Geçmişe kaydedilir).
              </div>
            ) : (
              schedules.map((s) => (
                <div
                  key={s.id}
                  className={`rounded-xl border p-3 space-y-2 ${
                    s.enabled ? 'border-emerald-500/25 bg-emerald-500/[0.04]' : 'border-white/[0.06] bg-black/30 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-white">{s.name}</div>
                      <div className="text-[11px] text-zinc-400">
                        {s.scheduleType === 'daily'
                          ? `Her gün saat ${s.dailyTime}`
                          : `Her ${s.intervalMinutes} dakikada bir`}{' '}
                        · {aiLabel(models, s.aiId)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={runningSchedId === s.id}
                        onClick={() => handleRunScheduleNow(s.id)}
                        className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        {runningSchedId === s.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        Şimdi Çalıştır
                      </button>
                      <button
                        type="button"
                        onClick={async () => onSchedulesChange(await toggleScheduleApi(s.id, !s.enabled))}
                        title={s.enabled ? 'Duraklat' : 'Aktifleştir'}
                        className={`rounded-lg p-1.5 ${
                          s.enabled ? 'text-emerald-400 hover:bg-white/10' : 'text-zinc-500 hover:bg-white/10'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => onSchedulesChange(await deleteScheduleApi(s.id))}
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {s.lastRunAt && (
                    <div className="flex items-center justify-between border-t border-white/[0.06] pt-1.5 text-[10.5px] text-zinc-400">
                      <span className="flex items-center gap-1">
                        {s.lastStatus === 'ok' ? (
                          <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <AlertCircle className="h-3 w-3 text-rose-400" />
                        )}
                        Son çalışma: {new Date(s.lastRunAt).toLocaleString('tr-TR')}
                      </span>
                      {s.lastSessionId && (
                        <button
                          type="button"
                          onClick={() => onOpenSessionId(s.lastSessionId!)}
                          className="text-sky-400 hover:underline"
                        >
                          Sonucu Gör →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Add Schedule Form */}
          <div className="border-t border-white/[0.07] pt-3 space-y-2.5">
            <div className="text-[12px] font-semibold text-zinc-300">+ Yeni Zamanlı AI Görevi</div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="Görev adı (örn. Sabah Proje Özeti)"
                className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none"
              />
              <AiSelect value={sAi} models={models.filter((m) => !isImageModel(m))} onChange={setSAi} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={sType}
                onChange={(e) => setSType(e.target.value as 'daily' | 'interval')}
                className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11.5px] text-white outline-none"
              >
                <option value="daily">Her Gün Saat</option>
                <option value="interval">Dakika Aralığı</option>
              </select>
              {sType === 'daily' ? (
                <input
                  type="time"
                  value={sTime}
                  onChange={(e) => setSTime(e.target.value)}
                  className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[12px] text-white outline-none"
                />
              ) : (
                <input
                  type="number"
                  min={5}
                  value={sInterval}
                  onChange={(e) => setSInterval(Number(e.target.value))}
                  className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[12px] text-white outline-none"
                />
              )}
              <select
                value={sTask}
                onChange={(e) => setSTask(e.target.value)}
                className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-[11.5px] text-white outline-none"
              >
                {tasks.filter((t) => t.id !== 'image').map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>
            <input
              value={sPrompt}
              onChange={(e) => setSPrompt(e.target.value)}
              placeholder="Zamanı gelince AI’a verilecek talimat..."
              className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white outline-none"
            />
            <button
              type="button"
              onClick={handleCreateSchedule}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600/80 py-2 text-[12px] font-semibold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" /> Otomasyon Planla
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
