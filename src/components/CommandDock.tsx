import React, { useRef, useState } from 'react';
import {
  Send,
  Square,
  Sparkles,
  Paperclip,
  X,
  FolderOpen,
  SlidersHorizontal,
  ChevronDown,
  Image as ImageIcon,
  Plus,
  Wand2,
  Loader2,
  Mic,
  MicOff,
  Brain,
  BookOpen,
  Globe,
  Gauge,
  Brush,
  Plug,
  GitBranch,
  type LucideIcon
} from 'lucide-react';
import type {
  AIModel,
  Attachment,
  ExecutionMode,
  ProjectChoice,
  RouteSuggestion,
  RunOptions,
  TaskProfile,
  Limits
} from '../types';
import { LimitChip, limitsFor } from './LimitView';
import { getAccent } from '../utils/accents';
import { LANG, tr } from '../utils/i18n';
import { permissionTitle } from './ProjectModal';
import { parseNaturalOrchestration } from '../utils/orchestrator';
import { EffortHover, AiSelect } from './EffortMenu';
import { aiLabel, findModel, isImageModel } from '../utils/models';

interface CommandDockProps {
  /** Ayarlarda açık olan bağlantı sayısı */
  connectorsOn: number;
  /** Bağlantıları seçili AI kendisi mi kullanır (own), Claude mu getirir (helper) */
  links: 'own' | 'helper' | null;
  canSearchWeb: boolean;
  onEditImage?: (a: Attachment) => void;
  limits: Limits;
  mode: ExecutionMode;
  prompt: string;
  onPromptChange: (v: string) => void;
  models: AIModel[];
  tasks: TaskProfile[];
  selectedAiId: string;
  compareAiIds: string[];
  selectedTaskId: string;
  onSelectTask: (taskId: string) => void;
  onOpenAiPicker: () => void;
  onPickEffort: (model: AIModel, effort: string) => void;
  onRemoveCompareAi: (id: string) => void;
  options: RunOptions;
  onOptionsChange: (patch: Partial<RunOptions>) => void;
  simple: boolean;
  project?: ProjectChoice;
  folderNeeded: boolean;
  onOpenProject: () => void;
  blindToImages: boolean;
  fileWork: { note: string; label: string; run: () => void } | null;
  attachments: Attachment[];
  onAddAttachments: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  running: boolean;
  onSubmit: () => void;
  onStop: () => void;
  suggestion: RouteSuggestion | null;
  suggesting: boolean;
  onRequestSuggest: () => void;
  onApplySuggestion: (andRun: boolean) => void;
  onDismissSuggestion: () => void;
  comfyLoras: string[];
  memoryCount: number;
  knowledgeCount: number;
}

/** Mesaj kutusunun üstündeki açılıp kapanan düğmeler */
function Toggle({ on, onClick, title, color, icon: Icon, children }: { on: boolean; onClick: () => void; title: string; color: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={title}
      className={`flex items-center gap-1 rounded-xl border px-2 py-1 text-[11px] transition ${on ? color : 'border-white/10 bg-white/[0.03] text-zinc-500 hover:text-zinc-200'}`}
    >
      <Icon className="h-3 w-3" />
      {children}
    </button>
  );
}

export function CommandDock({
  connectorsOn,
  links,
  canSearchWeb,
  onEditImage,
  limits,
  mode,
  prompt,
  onPromptChange,
  models,
  tasks,
  selectedAiId,
  compareAiIds,
  selectedTaskId,
  onSelectTask,
  onOpenAiPicker,
  onPickEffort,
  onRemoveCompareAi,
  options,
  onOptionsChange,
  simple,
  project,
  folderNeeded,
  onOpenProject,
  blindToImages,
  fileWork,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  running,
  onSubmit,
  onStop,
  suggestion,
  suggesting,
  onRequestSuggest,
  onApplySuggestion,
  onDismissSuggestion,
  comfyLoras,
  memoryCount,
  knowledgeCount
}: CommandDockProps) {
  const [showParams, setShowParams] = useState(false);
  const [showImageOpts, setShowImageOpts] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toggleVoiceInput = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      alert('Bu tarayıcıda Web Speech API ses tanıma desteklenmiyor (Chrome/Edge önerilir).');
      return;
    }
    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }
    const rec = new Rec();
    rec.lang = LANG === 'en' ? 'en-US' : 'tr-TR';
    rec.continuous = true;
    rec.interimResults = true;
    const baseText = prompt ? `${prompt.trim()} ` : '';
    rec.onresult = (ev) => {
      let spoken = '';
      for (let i = 0; i < ev.results.length; i++) {
        spoken += ev.results[i][0].transcript;
      }
      onPromptChange((baseText + spoken).trimStart());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const selectedModel = findModel(models, selectedAiId);
  const selectedTask = tasks.find((t) => t.id === selectedTaskId);
  const accent = getAccent(selectedModel?.accent);

  const isImageSelected =
    mode === 'single' && (isImageModel(selectedModel) || selectedTaskId === 'image');

  const llmModels = models.filter((m) => !isImageModel(m) && m.status === 'online');
  const detectedPlan = mode === 'single' && !simple ? parseNaturalOrchestration(prompt, models) : null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Telefonda Enter yeni satır açar, gönderme düğmesi gönderir
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) {
      e.preventDefault();
      if (!running && prompt.trim()) onSubmit();
    }
  };

  const canDictate = window.isSecureContext && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
  const visibleTasks = simple ? tasks.filter((t) => ['chat', 'code', 'agent', 'image', selectedTaskId].includes(t.id)) : tasks;
  return (
    <div className="vesper-dock border-t border-white/[0.07] bg-canvas/95 px-2.5 pb-2.5 pt-2 backdrop-blur-xl sm:px-4 sm:pb-4 sm:pt-3">
      <div className="mx-auto max-w-4xl space-y-2.5">
        {/* Auto Multi-AI Orchestration Live Preview */}
        {detectedPlan && (
          <div className="flex items-center gap-2 rounded-xl border border-sky-400/35 bg-sky-500/10 px-3.5 py-2 text-[12px] text-sky-100">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            <span className="font-medium text-sky-200">
              {detectedPlan.kind === 'pipeline' ? 'Sırayla çalışacaklar:' : 'Yan yana yanıtlayacaklar:'}
            </span>
            <span className="truncate font-semibold text-white">{detectedPlan.label}</span>
          </div>
        )}

        {/* Smart Route Suggestion Banner */}
        {suggestion && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3.5 py-2.5 text-[12px]">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <Wand2 className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
              <div className="min-w-0">
                <div className="font-medium text-violet-100">
                  Öneri:{' '}
                  <span className="text-white font-semibold">
                    {aiLabel(models, suggestion.recommendedAiId)}
                  </span>{' '}
                  ·{' '}
                  <span className="text-sky-300">
                    {tr(tasks.find((t) => t.id === suggestion.recommendedTaskId)?.label || suggestion.recommendedTaskId)}
                  </span>
                </div>
                <div className="text-[11.5px] text-zinc-300">{tr(suggestion.reason)}</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onApplySuggestion(false)}
                className="rounded-lg border border-violet-400/30 bg-violet-500/20 px-2.5 py-1 text-violet-100 hover:bg-violet-500/30"
              >
                Seçimi Uygula
              </button>
              <button
                type="button"
                onClick={() => onApplySuggestion(true)}
                className="rounded-lg bg-violet-600 px-2.5 py-1 font-medium text-white hover:bg-violet-500"
              >
                Uygula & Çalıştır
              </button>
              <button
                type="button"
                onClick={onDismissSuggestion}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Contextual Parameters Drawer */}
        {showParams && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-card p-3.5 text-[12px] sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between text-zinc-300">
                <span>Yaratıcılık (Temperature)</span>
                <span className="font-mono text-sky-300">{options.temperature.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={options.temperature}
                onChange={(e) => onOptionsChange({ temperature: Number(e.target.value) })}
                className="w-full accent-violet-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-zinc-300">Ek Sistem Talimatı (Rol / Kural)</label>
              <input
                value={options.systemPrompt}
                onChange={(e) => onOptionsChange({ systemPrompt: e.target.value })}
                placeholder="Örn: Kısa ve maddeli cevap ver, sadece Python 3.12 kullan..."
                className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/50"
              />
            </div>
          </div>
        )}

        {/* ComfyUI Image Controls Drawer */}
        {isImageSelected && showImageOpts && (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-amber-500/25 bg-card p-3.5 text-[12px] sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Çözünürlük</label>
              <select
                value={`${options.imageWidth}x${options.imageHeight}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number);
                  onOptionsChange({ imageWidth: w, imageHeight: h });
                }}
                className="w-full rounded-lg border border-white/10 bg-black/50 px-2 py-1.5 text-white outline-none"
              >
                <option value="1024x1024">1024×1024 (Kare)</option>
                <option value="832x1216">832×1216 (Portre)</option>
                <option value="1216x832">1216×832 (Yatay)</option>
                <option value="768x768">768×768 (Hızlı)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Adım (Steps): {options.imageSteps}</label>
              <input
                type="range"
                min={12}
                max={45}
                value={options.imageSteps}
                onChange={(e) => onOptionsChange({ imageSteps: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">CFG: {options.imageCfg}</label>
              <input
                type="range"
                min={2}
                max={12}
                step={0.5}
                value={options.imageCfg}
                onChange={(e) => onOptionsChange({ imageCfg: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Prompt Geliştirici LLM</label>
              <AiSelect
                value={options.enhancerAiId}
                models={llmModels}
                onChange={(id) => onOptionsChange({ enhancerAiId: id })}
                disabled={!options.enhancePrompt}
              />
            </div>
            <div className="col-span-2 sm:col-span-2">
              <label className="mb-1 block text-[11px] text-zinc-400">LoRA Modeli</label>
              <select
                value={options.loraName}
                onChange={(e) => onOptionsChange({ loraName: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-black/50 px-2 py-1.5 text-white outline-none"
              >
                <option value="">LoRA Yok</option>
                {comfyLoras.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">
                LoRA Gücü: {options.loraStrength.toFixed(1)}
              </label>
              <input
                type="range"
                min={0.1}
                max={1.4}
                step={0.1}
                disabled={!options.loraName}
                value={options.loraStrength}
                onChange={(e) => onOptionsChange({ loraStrength: Number(e.target.value) })}
                className="w-full accent-amber-500 disabled:opacity-40"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Seed (Boş = Rastgele)</label>
              <input
                value={options.imageSeed}
                onChange={(e) => onOptionsChange({ imageSeed: e.target.value.replace(/[^0-9]/g, '') })}
                placeholder="Rastgele"
                className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 font-mono text-[11.5px] text-white outline-none"
              />
            </div>
            {(options.initImageFilename || attachments.some((a) => a.kind === 'image')) && (
              <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-[11.5px] text-violet-200">
                <span>
                  Img2Img Aktif: <strong>{options.initImageFilename || 'Ekli Görsel'}</strong> (Denoise: {options.imageDenoise.toFixed(2)})
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0.25}
                    max={0.95}
                    step={0.05}
                    value={options.imageDenoise}
                    onChange={(e) => onOptionsChange({ imageDenoise: Number(e.target.value) })}
                    className="w-24 accent-violet-400"
                  />
                  {options.initImageFilename && (
                    <button
                      type="button"
                      onClick={() => onOptionsChange({ initImageFilename: '' })}
                      className="rounded bg-black/40 px-1.5 py-0.5 text-[10.5px] hover:text-rose-300"
                    >
                      Temizle
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="col-span-2 sm:col-span-4">
              <label className="mb-1 block text-[11px] text-zinc-400">Negatif Prompt (İstenmeyenler)</label>
              <input
                value={options.negativePrompt}
                onChange={(e) => onOptionsChange({ negativePrompt: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-black/50 px-2.5 py-1.5 text-[11.5px] text-zinc-200 outline-none"
              />
            </div>
          </div>
        )}

        {/* Main Unified Composer Card */}
        <div className="rounded-2xl border border-white/12 bg-card shadow-2xl transition focus-within:border-violet-400/50">
          {/* Top Control Bar: WHICH AI + WHAT TASK + CONTEXT */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-3 py-2 text-[12px]">
            {/* WHICH AI selector */}
            {mode === 'single' && (
              <button
                type="button"
                onClick={onOpenAiPicker}
                className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 font-medium transition hover:brightness-110 ${accent.badge}`}
              >
                <span className={`h-2 w-2 rounded-full ${accent.dot}`} />
                <span className="max-w-[180px] truncate">
                  {selectedModel ? selectedModel.displayName : 'AI Seç'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </button>
            )}

            {/* Düşünme eforu: seçili modelin kendi seviyeleri */}
            {mode === 'single' && selectedModel?.efforts?.length ? (
              <EffortHover
                model={selectedModel}
                selectedIds={[selectedAiId]}
                onPick={(effort) => onPickEffort(selectedModel, effort)}
              >
                {(badge) => (
                  <span className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/35 py-1 pl-2 pr-1 text-[11px] text-zinc-400">
                    <Gauge className="h-3.5 w-3.5 text-violet-300" /> Efor {badge}
                  </span>
                )}
              </EffortHover>
            ) : null}

            {mode === 'compare' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {compareAiIds.map((id) => {
                  const m = findModel(models, id);
                  const a = getAccent(m?.accent);
                  return (
                    <span
                      key={id}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2 py-1 text-[11.5px] font-medium ${a.badge}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${a.dot}`} />
                      {aiLabel(models, id)}
                      {compareAiIds.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemoveCompareAi(id)}
                          className="opacity-70 hover:opacity-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
                <button
                  type="button"
                  onClick={onOpenAiPicker}
                  className="inline-flex items-center gap-1 rounded-xl border border-dashed border-white/20 bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-zinc-300 hover:border-violet-400/50 hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" /> AI Seç / Ekle
                </button>
              </div>
            )}

            {mode === 'pipeline' && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/30 bg-violet-500/15 px-2.5 py-1 text-[11.5px] font-medium text-violet-200">
                Yukarıdaki adımlar sırayla çalışacak
              </span>
            )}

            {/* WHAT TASK selector (for Single & Compare) */}
            {mode !== 'pipeline' && (
              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/35 px-2 py-1">
                <span className="hidden text-[11px] text-zinc-500 sm:inline">Görev:</span>
                <select
                  value={selectedTaskId}
                  onChange={(e) => onSelectTask(e.target.value)}
                  className="bg-transparent text-[12px] font-medium text-zinc-100 outline-none cursor-pointer"
                >
                  {visibleTasks.map((t) => (
                    <option key={t.id} value={t.id} className="bg-panel text-white">
                      {tr(t.label)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Nerede, sıfırdan mı, hangi yetkiyle? */}
            {(folderNeeded || project) && (
              <button
                type="button"
                onClick={onOpenProject}
                title={project ? project.workDir : 'Nerede çalışacağını seç'}
                className="flex items-center gap-1.5 rounded-xl border border-orange-500/25 bg-orange-500/10 px-2.5 py-1 text-[11.5px] text-orange-200 hover:bg-orange-500/20"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                {project ? (
                  <>
                    <span className="max-w-[150px] truncate font-semibold">{project.workDir.split(/[\\/]/).filter(Boolean).pop()}</span>
                    <span className="opacity-80">
                      {project.start === 'new' ? 'sıfırdan' : project.files.length > 0 ? `${project.files.length} dosya` : 'bütün proje'}
                    </span>
                    <span className="hidden opacity-80 sm:inline">· {permissionTitle(project.permission)}</span>
                  </>
                ) : (
                  <span>Nerede çalışsın?</span>
                )}
              </button>
            )}

            {/* Image Quick Pills */}
            {isImageSelected && (
              <>
                <button
                  type="button"
                  onClick={() => onOptionsChange({ enhancePrompt: !options.enhancePrompt })}
                  className={`flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11.5px] transition ${
                    options.enhancePrompt
                      ? 'border-amber-400/50 bg-amber-500/20 text-amber-100'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  LLM Prompt İyileştir
                </button>
                <button
                  type="button"
                  onClick={() => setShowImageOpts((v) => !v)}
                  className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11.5px] text-zinc-300 hover:bg-white/[0.08]"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-amber-300" />
                  {options.imageWidth}×{options.imageHeight}
                </button>
              </>
            )}

            {canSearchWeb && (
              <Toggle
                on={options.useWeb}
                onClick={() => onOptionsChange({ useWeb: !options.useWeb })}
                title="Yanıttan önce internette arar ve bulduğu sayfaları okur. Sorundan çıkan arama cümlesi arama sitesine gider."
                color="border-cyan-400/45 bg-cyan-500/15 text-cyan-200"
                icon={Globe}
              >
                İnternet
              </Toggle>
            )}
            {links && (
              <Toggle
                on={links === 'own' ? options.useConnectors : options.linkHelper}
                onClick={() => onOptionsChange(links === 'own' ? { useConnectors: !options.useConnectors } : { linkHelper: !options.linkHelper })}
                title={
                  links === 'own'
                    ? 'Claude, Ayarlar > Bağlantılar’da seçtiğin yerleri kullanabilsin'
                    : 'Takvim ve dosyalar gibi bağlı yerlerdeki bilgiyi Claude getirir, yanıtı seçtiğin AI yazar. Claude hakkından biraz kullanır.'
                }
                color="border-sky-400/45 bg-sky-500/15 text-sky-200"
                icon={Plug}
              >
                {`Bağlantılar (${connectorsOn})`}
              </Toggle>
            )}

            {!isImageSelected && !simple && (
              <>
                <Toggle on={options.useMemory} onClick={() => onOptionsChange({ useMemory: !options.useMemory })} title="Belgelerim sayfasındaki notların bu AI’a da verilsin" color="border-violet-400/45 bg-violet-500/15 text-violet-200" icon={Brain}>
                  Hafıza{memoryCount > 0 ? ` (${memoryCount})` : ''}
                </Toggle>
                <Toggle on={options.useKnowledge} onClick={() => onOptionsChange({ useKnowledge: !options.useKnowledge })} title="Eklediğin belgelerde soruyla ilgili yerleri bulup yanıtta kullanır" color="border-emerald-400/45 bg-emerald-500/15 text-emerald-200" icon={BookOpen}>
                  Belgelerim{knowledgeCount > 0 ? ` (${knowledgeCount})` : ''}
                </Toggle>
              </>
            )}

            <div className="ml-auto flex items-center gap-1">
              {mode === 'single' && <LimitChip rows={limitsFor(limits, selectedModel)} />}
              {mode === 'single' && !simple && (
                <button
                  type="button"
                  disabled={!prompt.trim() || suggesting}
                  onClick={onRequestSuggest}
                  title="Yazdığın isteğe göre hangi AI ve görevin en iyi olduğunu öner"
                  className="flex items-center gap-1 rounded-xl border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-[11.5px] font-medium text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-40"
                >
                  {suggesting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  AI Öner
                </button>
              )}

              {!simple && <button
                type="button"
                onClick={() => setShowParams((v) => !v)}
                className={`rounded-xl border p-1.5 transition ${
                  showParams
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                }`}
                title="Sıcaklık ve Özel Sistem Promptu"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>}
            </div>
          </div>

          {/* Attached Files Chips */}
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-b border-white/[0.05] px-3 py-2">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11.5px] text-zinc-200"
                >
                  {att.base64 ? (
                    <img src={att.base64} alt="" className="h-7 w-7 rounded object-cover" />
                  ) : att.reading ? (
                    <Loader2 className="h-3 w-3 animate-spin text-sky-400" />
                  ) : (
                    <Paperclip className="h-3 w-3 text-sky-400" />
                  )}
                  <span className="max-w-[160px] truncate">{att.name}</span>
                  {att.reading ? <span className="text-zinc-400">okunuyor…</span> : att.pages ? <span className="text-zinc-400">{`${att.pages} sayfa`}</span> : null}
                  {att.base64 && onEditImage && (
                    <button type="button" onClick={() => onEditImage(att)} title="Bu resmin bir yerini değiştir ya da büyüt" className="text-zinc-400 hover:text-violet-300">
                      <Brush className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveAttachment(att.id)}
                    title="Eki kaldır"
                    className="text-zinc-400 hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {blindToImages && (
                <span className="self-center text-[11.5px] text-amber-300">Seçili model görselleri göremez; başka bir model seç.</span>
              )}
            </div>
          )}

          {fileWork && (
            <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-white/[0.05] px-3 py-2 text-[12px] text-amber-300">
              <span>{fileWork.note}</span>
              <button
                type="button"
                onClick={fileWork.run}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 font-medium text-amber-200 transition hover:bg-amber-500/20"
              >
                <FolderOpen className="h-3.5 w-3.5" /> {fileWork.label}
              </button>
            </div>
          )}

          {/* Prompt Textarea + Send/Stop */}
          <div className="flex items-end gap-2 p-2.5">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onAddAttachments(Array.from(e.target.files));
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Dosya ekle: PDF, Word, Excel, sunum, metin, kod ya da görsel"
              className="mb-0.5 rounded-xl p-2 text-zinc-400 transition hover:bg-white/[0.07] hover:text-white"
            >
              <Paperclip className="h-4 w-4" />
            </button>

            {canDictate && <button
              type="button"
              onClick={toggleVoiceInput}
              title={listening ? 'Ses kaydını durdur' : 'Mikrofonla dikte et'}
              className={`mb-0.5 rounded-xl p-2 transition ${
                listening
                  ? 'animate-pulse bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/50'
                  : 'text-zinc-400 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>}

            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files);
                if (files.length === 0) return;
                e.preventDefault();
                onAddAttachments(files);
              }}
              placeholder={
                isImageSelected
                  ? 'Ne çizmesini istiyorsun? (Türkçe veya İngilizce yazabilirsin)...'
                  : mode === 'compare'
                  ? 'Seçtiğin tüm AI’lara aynı anda soracağın soruyu veya görevi yaz...'
                  : mode === 'pipeline'
                  ? 'İlk adıma verilecek isteği yaz...'
                  : simple || window.innerWidth < 640
                  ? 'Mesajını yaz...'
                  : `${selectedModel ? aiLabel(models, selectedAiId) : 'Seçili AI'} ile "${tr(selectedTask?.label || 'Sohbet')}" için isteğini yaz... (Enter: Gönder, Shift+Enter: Yeni satır)`
              }
              className="max-h-44 min-h-[44px] flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-relaxed text-white placeholder-zinc-500 outline-none"
            />

            {running ? (
              <button
                type="button"
                onClick={onStop}
                className="mb-0.5 flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-[13px] font-semibold text-white shadow-lg shadow-rose-600/25 transition hover:bg-rose-500"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Durdur
              </button>
            ) : (
              <button
                type="button"
                disabled={!prompt.trim()}
                onClick={onSubmit}
                className="mb-0.5 flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-violet-500 to-fuchsia-500 px-4 py-2.5 text-[13px] font-semibold text-white shadow-lg shadow-violet-500/25 transition hover:brightness-110 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Gönder</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
