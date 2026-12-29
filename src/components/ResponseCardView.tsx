import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  Brain,
  Terminal,
  Pencil,
  Search,
  Globe,
  FolderOpen,
  AlertCircle,
  Download,
  Forward,
  LogIn,
  Maximize2,
  X,
  Loader2,
  Clock,
  Volume2,
  VolumeX,
  FileText,
  Scale,
  Sparkles,
  Wrench,
  Brush
} from 'lucide-react';
import type { AIModel, ChangeSet, GeneratedImage, ResponseItem, TaskProfile, ToolTrace } from '../types';
import { copyText } from '../utils/browser';
import { LANG, tr } from '../utils/i18n';
import { ChangesCard } from './ChangesCard';
import { btn } from './ui';
import { AiSelect } from './EffortMenu';
import { withEffort } from '../utils/models';
import { AskBox, toolTitle } from './AskBox';
import { getAccent } from '../utils/accents';
import { MarkdownView } from './MarkdownView';

function parseToolPayload(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (obj.parameters && typeof obj.parameters === 'object') {
          return obj.parameters as Record<string, unknown>;
        }
        return obj;
      }
    } catch {
      return { raw };
    }
    return { raw };
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (obj.parameters && typeof obj.parameters === 'object') {
      return obj.parameters as Record<string, unknown>;
    }
    return obj;
  }
  return {};
}

function cleanStr(val: unknown): string {
  if (typeof val !== 'string') return '';
  let s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try {
      s = JSON.parse(s);
    } catch {
      s = s.slice(1, -1);
    }
  }
  return s;
}

function getBaseName(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}

function describeTool(tool: ToolTrace): {
  verb: string;
  target: string;
  subtext?: string;
  kind: 'read' | 'write' | 'cmd' | 'search' | 'web' | 'dir' | 'other';
} {
  const name = (tool.name || '').toLowerCase();
  const params = parseToolPayload(tool.input);
  const filePath = cleanStr(
    params.Path || params.path || params.file_path || params.TargetFile || params.AbsolutePath || ''
  );
  const cmd = cleanStr(params.CommandLine || params.command || params.cmd || '');
  const query = cleanStr(params.Query || params.query || params.pattern || params.Pattern || '');
  const dirPath = cleanStr(params.DirectoryPath || params.SearchPath || params.SearchDirectory || '');
  const url = cleanStr(params.Url || params.url || '');

  if (/read_file|view_file|^read$/.test(name)) {
    const startLine = params.StartLine || params.offset;
    const endLine = params.EndLine || params.limit;
    const range = startLine ? ` L${startLine}${endLine ? `-${endLine}` : ''}` : '';
    return {
      verb: 'Okundu',
      target: filePath ? `${getBaseName(filePath)}${range}` : 'Dosya',
      subtext: filePath && filePath.includes('/') ? filePath : undefined,
      kind: 'read'
    };
  }
  if (/write_file|write_to_file|^write$/.test(name)) {
    return {
      verb: 'Yazıldı',
      target: filePath ? getBaseName(filePath) : 'Dosya',
      subtext: filePath || undefined,
      kind: 'write'
    };
  }
  if (/edit_file|replace_file|multi_replace|^edit$|sed_file/.test(name)) {
    return {
      verb: 'Düzenlendi',
      target: filePath ? getBaseName(filePath) : 'Dosya',
      subtext: filePath || undefined,
      kind: 'write'
    };
  }
  if (/run_command|^bash$|shell|exec/.test(name)) {
    return {
      verb: 'Komut',
      target: cmd ? (cmd.length > 72 ? `${cmd.slice(0, 72)}…` : cmd) : 'Terminal komutu',
      kind: 'cmd'
    };
  }
  if (/grep|search_code|find_by_name|glob/.test(name)) {
    return {
      verb: 'Arandı',
      target: query || (dirPath ? getBaseName(dirPath) : 'Proje'),
      subtext: dirPath || undefined,
      kind: 'search'
    };
  }
  if (/list_dir/.test(name)) {
    return {
      verb: 'Listelendi',
      target: dirPath ? getBaseName(dirPath) : 'Klasör',
      subtext: dirPath || undefined,
      kind: 'dir'
    };
  }
  if (/web|url|browser/.test(name)) {
    return {
      verb: 'Web',
      target: query || url || tool.name,
      kind: 'web'
    };
  }
  return {
    verb: (tool.name || 'Araç').replace(/^mcp__(?:claude_ai_)?(.+?)__(.+)$/, (_, server, name) => `${server.replace(/_/g, ' ')}: ${toolTitle(name)}`),
    target: filePath ? getBaseName(filePath) : cmd || query || '',
    kind: 'other'
  };
}

function ToolStepRow({
  tool,
  isRunning
}: {
  tool: ToolTrace;
  isRunning: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const info = describeTool(tool);

  const icon =
    info.kind === 'read' ? (
      <FileText className="h-3.5 w-3.5 text-sky-400" />
    ) : info.kind === 'write' ? (
      <Pencil className="h-3.5 w-3.5 text-emerald-400" />
    ) : info.kind === 'cmd' ? (
      <Terminal className="h-3.5 w-3.5 text-amber-400" />
    ) : info.kind === 'search' ? (
      <Search className="h-3.5 w-3.5 text-violet-400" />
    ) : info.kind === 'dir' ? (
      <FolderOpen className="h-3.5 w-3.5 text-sky-300" />
    ) : info.kind === 'web' ? (
      <Globe className="h-3.5 w-3.5 text-cyan-400" />
    ) : (
      <Wrench className="h-3.5 w-3.5 text-zinc-400" />
    );

  const formattedInput = (() => {
    if (!tool.input) return '';
    if (typeof tool.input === 'string') {
      try {
        return JSON.stringify(JSON.parse(tool.input), null, 2);
      } catch {
        return tool.input;
      }
    }
    return JSON.stringify(tool.input, null, 2);
  })();

  return (
    <div className="overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.02] transition hover:border-white/[0.11]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px] transition hover:bg-white/[0.03]"
      >
        <span className="shrink-0">{icon}</span>
        <span className="shrink-0 font-medium text-zinc-300">{info.verb}</span>
        {info.target && (
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-zinc-400">
            {info.target}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {tool.isError ? (
            <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
          ) : isRunning && !tool.resultPreview ? (
            <Loader2 className="h-3 w-3 animate-spin text-sky-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500/80" />
          )}
          {expanded ? (
            <ChevronDown className="h-3 w-3 text-zinc-500" />
          ) : (
            <ChevronRight className="h-3 w-3 text-zinc-500" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="space-y-1.5 border-t border-white/[0.06] bg-black/30 px-3 py-2 text-[11px]">
          {info.subtext && (
            <div className="truncate font-mono text-[10.5px] text-zinc-500">{info.subtext}</div>
          )}
          {formattedInput && (
            <pre className="max-h-36 overflow-auto rounded-md bg-black/40 p-2 font-mono text-[10.5px] leading-relaxed text-zinc-300">
              {formattedInput}
            </pre>
          )}
          {tool.resultPreview && (
            <pre
              className={`max-h-36 overflow-auto rounded-md p-2 font-mono text-[10.5px] leading-relaxed ${
                tool.isError ? 'bg-rose-500/10 text-rose-300' : 'bg-black/40 text-zinc-400'
              }`}
            >
              {tool.resultPreview}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

interface ResponseCardViewProps {
  item: ResponseItem;
  models: AIModel[];
  tasks: TaskProfile[];
  compact?: boolean;
  isJudge?: boolean;
  onHandoff: (content: string, targetAiId: string, targetTaskId: string) => void;
  /** Limit dolduysa sürdürebilecek AI'lar */
  fallbacks: AIModel[];
  onlyAdvice?: boolean;
  /** Aynı isteği klasörde çalışabilen bir AI'a hazırlar */
  onWorkInFolder?: () => void;
  onFallback: (aiId: string) => void;
  autoSwitch: boolean;
  onAutoSwitch?: (on: boolean) => void;
  onLogin?: () => void;
  /** Bu yanıtın sohbetini Claude ya da Antigravity'nin kendisinde açar */
  onOpenThread?: (where: 'app' | 'terminal') => void;
  onChangesUpdate: (changes: ChangeSet) => void;
  onEditImage?: (img: GeneratedImage) => void;
}

function stripMarkdownForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' kod bloğu ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[#*_>~\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ResponseCardView({
  item,
  models,
  tasks,
  compact = false,
  isJudge = false,
  onHandoff,
  fallbacks,
  onlyAdvice = false,
  onWorkInFolder,
  onFallback,
  autoSwitch,
  onAutoSwitch,
  onLogin,
  onOpenThread,
  onChangesUpdate,
  onEditImage
}: ResponseCardViewProps) {
  const accent = getAccent(item.accent);
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [showThinking, setShowThinking] = useState(false);
  const [showTools, setShowTools] = useState(true);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffAi, setHandoffAi] = useState(models[0]?.id || '');
  const [handoffTask, setHandoffTask] = useState('chat');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const handleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(stripMarkdownForSpeech(item.content || ''));
    const voices = window.speechSynthesis.getVoices();
    const trVoice = voices.find((v) => v.lang.toLowerCase().startsWith(LANG));
    if (trVoice) utter.voice = trVoice;
    utter.lang = LANG === 'en' ? 'en-US' : 'tr-TR';
    utter.rate = 1.05;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const handleCopy = () => {
    copyText(item.content || '').then((ok) => {
      setCopied(ok);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const durationText = item.stats?.durationMs
    ? item.stats.durationMs >= 1000
      ? `${(item.stats.durationMs / 1000).toFixed(1)} sn`
      : `${item.stats.durationMs} ms`
    : '';

  return (
    <div
      className={`flex flex-col rounded-2xl border bg-card/90 backdrop-blur-sm transition ${
        item.status === 'error'
          ? 'border-rose-500/35'
          : isJudge
          ? 'border-amber-400/45 bg-gradient-to-b from-amber-500/[0.07] to-card shadow-lg shadow-amber-500/10'
          : item.status === 'streaming'
          ? `${accent.border} shadow-lg`
          : 'border-white/[0.08]'
      }`}
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {isJudge && (
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[10.5px] font-bold text-amber-300">
              <Scale className="h-3 w-3" /> JÜRİ SENTEZİ
            </span>
          )}
          {typeof item.stepIndex === 'number' && (
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-500/25 font-mono text-[11px] font-bold text-violet-200">
              {item.stepIndex + 1}
            </span>
          )}
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${accent.dot} ${
              item.status === 'streaming' ? 'animate-pulse' : ''
            }`}
          />
          <span className="truncate text-[13.5px] font-semibold text-white">{item.aiLabel}</span>
          <span className="hidden min-w-0 truncate sm:inline text-[11.5px] text-zinc-500">· {item.providerName}</span>
          <span className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium ${accent.badge}`}>
            {tr(item.taskLabel)}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
          {item.status === 'streaming' && (
            <span className="flex items-center gap-1.5 text-sky-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span className="max-w-[240px] truncate">{tr(item.statusText || '') || 'Üretiliyor...'}</span>
            </span>
          )}
          {item.status === 'pending' && <span className="text-zinc-500">Sırada bekliyor...</span>}
          {durationText && (
            <span className="flex items-center gap-1 font-mono text-zinc-500">
              <Clock className="h-3 w-3" />
              {durationText}
            </span>
          )}
          {item.stats?.tokens ? (
            <span className="font-mono text-zinc-500">{item.stats.tokens} tok</span>
          ) : null}
        </div>
      </div>

      {/* Card Body */}
      <div className={`flex-1 space-y-3 ${compact ? 'p-3.5' : 'p-4'}`}>
        {/* Yanıtta kullanılan belgeler ve sayfalar */}
        {item.sources && item.sources.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.05] px-3 py-1.5 text-[11px] text-emerald-200">
            <span className="font-semibold text-emerald-300">Belgelerin:</span>
            {item.sources.map((src, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-black/30 px-1.5 py-0.5 font-mono text-[10.5px]"
              >
                <FileText className="h-2.5 w-2.5" />
                {src.file}
              </span>
            ))}
          </div>
        )}

        {item.web && item.web.links.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-cyan-500/20 bg-cyan-500/[0.05] px-3 py-1.5 text-[11px] text-cyan-200">
            <span className="inline-flex items-center gap-1 font-semibold text-cyan-300"><Globe className="h-3 w-3" /> {`“${item.web.query}” için bakılanlar:`}</span>
            {item.web.links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" title={l.url} className="max-w-[220px] truncate rounded-md border border-cyan-500/25 bg-black/30 px-1.5 py-0.5 hover:border-cyan-400/60">
                {l.title}
              </a>
            ))}
          </div>
        )}
        {item.trimmed && <div className="text-[12px] text-amber-300">{`${item.trimmed.join(', ')} bu AI’a bütün olarak sığmadı; soruyla ilgili bölümleri okundu.`}</div>}
        {item.notice && <div className="text-[12px] text-amber-300">{tr(item.notice)}</div>}

        {/* Thinking Accordion — Minimal Claude/Antigravity style */}
        {item.thinking && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setShowThinking((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-200"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-400/80" />
              <span>
                {item.status === 'streaming' && !item.content
                  ? 'Düşünüyor...'
                  : 'Düşünme süreci'}
              </span>
              {showThinking ? (
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              ) : (
                <ChevronRight className="h-3 w-3 text-zinc-500" />
              )}
            </button>
            {showThinking && (
              <div className="max-h-56 overflow-y-auto border-l-2 border-violet-500/35 pl-3 text-[12px] leading-relaxed whitespace-pre-wrap text-zinc-400">
                {item.thinking}
              </div>
            )}
          </div>
        )}

        {/* Agent Tool Calls — Clean Claude/Antigravity Timeline */}
        {item.tools.length > 0 && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setShowTools((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-200"
            >
              <Brain className="h-3.5 w-3.5 text-sky-400/80" />
              <span>
                {item.tools.length === 1
                  ? '1 araç adımı'
                  : `${item.tools.length} araç adımı`}
              </span>
              {showTools ? (
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              ) : (
                <ChevronRight className="h-3 w-3 text-zinc-500" />
              )}
            </button>
            {showTools && (
              <div className="space-y-1.5">
                {item.tools.map((tool, i) => (
                  <ToolStepRow
                    key={tool.id || i}
                    tool={tool}
                    isRunning={item.status === 'streaming' && i === item.tools.length - 1}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Generated Images (ComfyUI) */}
        {item.unlinked && (
          <div className="text-[12px] text-amber-300">{`${item.unlinked.join(', ')} açılamadı; yeniden izin istiyor. Ayarlar > Bağlantılar’dan “Bağla”ya bas.`}</div>
        )}

        {item.asks?.map((a) => (a.answer || item.status === 'streaming') && <AskBox key={a.id} ask={a} />)}

        {item.images.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {item.images.map((img) => (
              <div
                key={img.filename}
                className="group relative overflow-hidden rounded-xl border border-amber-500/25 bg-black/50"
              >
                <img
                  src={img.url}
                  alt={img.meta?.prompt || 'Üretilen görsel'}
                  onClick={() => setLightboxUrl(img.url)}
                  className="max-h-[420px] w-full cursor-zoom-in object-contain bg-black/40"
                />
                <div className="flex items-center justify-between border-t border-white/[0.08] bg-black/60 px-3 py-2 text-[11px] text-zinc-300">
                  <span className="truncate font-mono text-zinc-400">
                    {img.meta?.width}×{img.meta?.height} · {img.meta?.steps} adım
                  </span>
                  <div className="flex items-center gap-1.5">
                    {onEditImage && (
                      <button type="button" onClick={() => onEditImage(img)} title="Bir yerini değiştir ya da büyüt" className="flex items-center gap-1 rounded-md bg-violet-500/20 px-2 py-1 text-violet-200 hover:bg-violet-500/30">
                        <Brush className="h-3 w-3" /> Düzenle
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(img.url)}
                      className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                      title="Büyüt"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={img.url}
                      download={img.filename}
                      className="flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-1 text-amber-200 hover:bg-amber-500/30"
                    >
                      <Download className="h-3 w-3" />
                      İndir
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error Box */}
        {item.error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-[13px] text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="whitespace-pre-wrap break-words">{tr(item.error)}</div>
              {item.errorKind && (
                <div className="flex flex-wrap items-center gap-2">
                  {item.errorKind === 'auth' && onLogin && (
                    <button type="button" className={btn.small} onClick={onLogin}><LogIn className="h-3.5 w-3.5" /> Giriş yap</button>
                  )}
                  {fallbacks.map((m) => (
                    <button key={m.id} type="button" className={btn.small} onClick={() => onFallback(m.id)}>
                      <Forward className="h-3.5 w-3.5 text-violet-300" /> {`${m.displayName} ile devam et`}
                    </button>
                  ))}
                  {item.errorKind === 'limit' && fallbacks.length > 0 && onAutoSwitch && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] text-zinc-300">
                      <input type="checkbox" className="accent-violet-500" checked={autoSwitch} onChange={(e) => onAutoSwitch(e.target.checked)} /> Bundan sonra kendiliğinden geç
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Streamed / Final Text */}
        {item.content ? (
          <MarkdownView content={item.content} />
        ) : item.status === 'streaming' ? (
          <div className="flex items-center gap-2 py-2 text-[13px] text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
            <span>{tr(item.statusText || '') || 'AI düşünüyor...'}</span>
          </div>
        ) : null}

        {onlyAdvice && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2 text-[12px] text-amber-200">
            <span>Sohbette dosyalarına dokunulmaz. Yukarıdakiler yalnızca öneri, dosyalarında hiçbir şey değişmedi.</span>
            {onWorkInFolder && <button type="button" className={btn.small} onClick={onWorkInFolder}><FolderOpen className="h-3.5 w-3.5 text-amber-300" /> Klasörümde yapsın</button>}
          </div>
        )}
        {item.changes && <ChangesCard changes={item.changes} onChange={onChangesUpdate} />}
        {item.status === 'done' && item.statusText && <div className="text-[12px] text-zinc-500">{tr(item.statusText)}</div>}
      </div>

      {/* Action Footer */}
      {item.status === 'done' && item.content && (
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-black/20 px-3.5 py-2 text-[11.5px]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Kopyalandı' : 'Kopyala'}
            </button>

            <button
              type="button"
              onClick={handleSpeak}
              className={`flex items-center gap-1 rounded-lg px-2 py-1 transition ${
                speaking
                  ? 'bg-sky-500/20 text-sky-200'
                  : 'text-zinc-400 hover:bg-white/[0.07] hover:text-zinc-100'
              }`}
              title="Sesli oku (TTS)"
            >
              {speaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              {speaking ? 'Sustur' : 'Dinle'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!handoffAi && models[0]) setHandoffAi(withEffort(models[0]));
                setHandoffOpen((v) => !v);
              }}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-zinc-400 transition hover:bg-violet-500/15 hover:text-violet-200"
            >
              <Forward className="h-3.5 w-3.5" />
              Başka AI’a Devret
            </button>
            {onOpenThread && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenThread('app')}
                  title="Bu sohbeti kendi uygulamasında sürdür"
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-zinc-400 transition hover:bg-sky-500/15 hover:text-sky-200"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {item.aiId.startsWith('claude-cli') ? 'Claude’da aç' : 'Antigravity’de aç'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenThread('terminal')}
                  title="Bu sohbeti terminalde sürdür"
                  aria-label="Bu sohbeti terminalde sürdür"
                  className="flex items-center rounded-lg px-1.5 py-1 text-zinc-400 transition hover:bg-sky-500/15 hover:text-sky-200"
                >
                  <Terminal className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {handoffOpen && (
            <div className="mt-1 flex w-full flex-wrap items-center gap-2 rounded-xl border border-violet-500/30 bg-raised p-2.5">
              <span className="text-[11px] font-medium text-violet-300">Bu çıktıyı şuna aktar:</span>
              <AiSelect value={handoffAi} models={models} onChange={setHandoffAi} showProvider />
              <select
                value={handoffTask}
                onChange={(e) => setHandoffTask(e.target.value)}
                className="rounded-lg border border-white/10 bg-black/50 px-2 py-1 text-[11.5px] text-white outline-none"
              >
                {tasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {tr(t.label)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setHandoffOpen(false);
                  onHandoff(item.content, handoffAi, handoffTask);
                }}
                className="rounded-lg bg-violet-600 px-3 py-1 text-[11.5px] font-medium text-white hover:bg-violet-500"
              >
                Gönder
              </button>
            </div>
          )}
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-5 top-5 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Tam ekran görsel"
            className="max-h-[90vh] max-w-[92vw] rounded-2xl border border-white/15 shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
