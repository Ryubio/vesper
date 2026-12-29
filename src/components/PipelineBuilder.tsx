import React from 'react';
import { Plus, Trash2, ArrowRight, Sparkles, GitBranch } from 'lucide-react';
import type { AIModel, PipelineStep, TaskProfile } from '../types';
import { getAccent } from '../utils/accents';
import { AiSelect } from './EffortMenu';
import { baseAiId, isImageAiId, withEffort } from '../utils/models';

interface PipelineBuilderProps {
  steps: PipelineStep[];
  models: AIModel[];
  tasks: TaskProfile[];
  onChange: (steps: PipelineStep[]) => void;
}

export function PipelineBuilder({ steps, models, tasks, onChange }: PipelineBuilderProps) {
  const findFirst = (predicate: (m: AIModel) => boolean) => {
    const hit = models.find(predicate);
    return hit ? withEffort(hit) : '';
  };

  const applyPreset = (kind: 'code-review' | 'idea-to-image' | 'deep-summary') => {
    const isImage = (m: AIModel) => m.category === 'image' || m.capabilities?.includes('image');
    const localCoder =
      findFirst((m) => m.category === 'local' && !isImage(m) && /coder|code/i.test(m.modelKey)) ||
      findFirst((m) => m.category === 'local' && !isImage(m));
    const localGeneral =
      findFirst((m) => m.category === 'local' && !isImage(m) && !/coder/i.test(m.modelKey)) ||
      findFirst((m) => !isImage(m));
    const cloudFlagship =
      findFirst((m) => (m.category === 'cloud-cli' || m.category === 'cloud') && !isImage(m)) ||
      findFirst((m) => !isImage(m) && m.id !== localCoder) ||
      localGeneral;
    const comfyReal =
      findFirst((m) => isImage(m) && !/anime|animag/i.test(m.modelKey)) ||
      findFirst((m) => isImage(m));

    if (kind === 'code-review') {
      onChange([
        {
          id: 'p1',
          aiId: localCoder,
          taskId: 'code',
          instruction: 'İsteğe uygun ilk çalışan kod taslağını hızlıca yaz.'
        },
        {
          id: 'p2',
          aiId: cloudFlagship,
          taskId: 'debug',
          instruction: 'Önceki adımdaki kodu incele, hataları ve eksikleri düzeltip üretim kalitesine çıkar.'
        }
      ]);
    } else if (kind === 'idea-to-image') {
      onChange([
        {
          id: 'p1',
          aiId: localGeneral,
          taskId: 'sdxl-prompt',
          instruction: 'Kullanıcının Türkçe fikrini ComfyUI SDXL için yüksek detaylı İngilizce prompta çevir.'
        },
        {
          id: 'p2',
          aiId: comfyReal,
          taskId: 'image',
          instruction: ''
        }
      ]);
    } else {
      onChange([
        {
          id: 'p1',
          aiId: cloudFlagship,
          taskId: 'plan',
          instruction: 'Konuyu kapsamlı ve derinlemesine analiz edip çözüm planı çıkar.'
        },
        {
          id: 'p2',
          aiId: localGeneral,
          taskId: 'summarize',
          instruction: 'Bu analizi hızlıca okunabilir kısa aksiyon maddelerine dönüştür.'
        }
      ]);
    }
  };

  const addStep = () => {
    const nextModel = models[steps.length % Math.max(1, models.length)];
    const nextAi = nextModel ? withEffort(nextModel) : '';
    onChange([
      ...steps,
      {
        id: `step-${Date.now()}`,
        aiId: nextAi,
        taskId: 'chat',
        instruction: ''
      }
    ]);
  };

  const updateStep = (idx: number, patch: Partial<PipelineStep>) => {
    const next = steps.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onChange(next);
  };

  const removeStep = (idx: number) => {
    if (steps.length <= 1) return;
    onChange(steps.filter((_, i) => i !== idx));
  };

  return (
    <div className="mb-4 rounded-2xl border border-violet-500/25 bg-panel/95 p-4 shadow-xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300">
            <GitBranch className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-[13.5px] font-semibold text-white">Sırayla çalışacak AI’lar</h3>
            <p className="text-[11px] text-zinc-400">
              Adım 1’in çıktısı otomatik olarak Adım 2’ye aktarılır (isteğe bağlı <code className="text-violet-300">{'{{prev}}'}</code> kullanabilirsin).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-zinc-500 mr-1">Hazır Şablon:</span>
          <button
            type="button"
            onClick={() => applyPreset('code-review')}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 hover:bg-emerald-500/20"
          >
            <Sparkles className="h-3 w-3" /> Yerel Kodla → Bulut İncele
          </button>
          <button
            type="button"
            onClick={() => applyPreset('idea-to-image')}
            className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-200 hover:bg-amber-500/20"
          >
            <Sparkles className="h-3 w-3" /> Prompt Yaz → ComfyUI Çiz
          </button>
          <button
            type="button"
            onClick={() => applyPreset('deep-summary')}
            className="flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-sky-200 hover:bg-sky-500/20"
          >
            <Sparkles className="h-3 w-3" /> Analiz → Kısa Özet
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-stretch lg:overflow-x-auto pb-1">
        {steps.map((step, idx) => {
          const model = models.find((m) => m.id === baseAiId(step.aiId));
          const accent = getAccent(model?.accent);
          return (
            <React.Fragment key={step.id}>
              <div className="flex min-w-[240px] flex-1 flex-col gap-2 rounded-xl border border-white/10 bg-black/35 p-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-violet-500/30 font-mono text-[11px] font-bold text-violet-200">
                      {idx + 1}
                    </span>
                    <span className={`h-2 w-2 rounded-full ${accent.dot}`} />
                    <span className="text-[11.5px] font-semibold text-zinc-200">Adım {idx + 1}</span>
                  </div>
                  {steps.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      className="rounded p-1 text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300"
                      title="Adımı sil"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10.5px] text-zinc-500">Hangi AI?</label>
                  <AiSelect
                    value={step.aiId}
                    models={models}
                    showProvider
                    onChange={(nextId) => {
                      const autoTask = isImageAiId(nextId) ? 'image' : step.taskId === 'image' ? 'chat' : step.taskId;
                      updateStep(idx, { aiId: nextId, taskId: autoTask });
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10.5px] text-zinc-500">Ne Yapacak?</label>
                  <select
                    value={step.taskId}
                    onChange={(e) => updateStep(idx, { taskId: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-panel px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-violet-400/60"
                  >
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10.5px] text-zinc-500">Ek Talimat (opsiyonel)</label>
                  <input
                    value={step.instruction}
                    onChange={(e) => updateStep(idx, { instruction: e.target.value })}
                    placeholder={idx === 0 ? 'Örn: İlk taslağı oluştur...' : 'Örn: Önceki adımı düzelt...'}
                    className="w-full rounded-lg border border-white/[0.08] bg-black/40 px-2.5 py-1.5 text-[11.5px] text-zinc-200 placeholder-zinc-600 outline-none focus:border-violet-400/50"
                  />
                </div>
              </div>

              {idx < steps.length - 1 && (
                <div className="flex items-center justify-center text-violet-400/70">
                  <ArrowRight className="h-4 w-4 rotate-90 lg:rotate-0" />
                </div>
              )}
            </React.Fragment>
          );
        })}

        {steps.length < 5 && (
          <button
            type="button"
            onClick={addStep}
            className="flex min-w-[110px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-3 text-[12px] text-zinc-400 transition hover:border-violet-400/50 hover:bg-violet-500/10 hover:text-violet-200"
          >
            <Plus className="h-4 w-4" />
            <span>Adım Ekle</span>
          </button>
        )}
      </div>
    </div>
  );
}
