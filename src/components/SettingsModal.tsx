import React, { useEffect, useState } from 'react';
import {
  X,
  BarChart3,
  Cloud,
  Server,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  KeyRound,
  Palette,
  Plug,
  SlidersHorizontal,
  Smartphone,
  Wrench,
  Loader2
} from 'lucide-react';
import { fetchConfig, saveConfigApi, testProviderApi } from '../api';
import type { AIModel, PublicConfig } from '../types';
import type { ThemeSettings } from '../utils/theme';
import { isImageModel } from '../utils/models';
import { AiSelect } from './EffortMenu';
import { ThemePanel } from './ThemePanel';
import { ConnectorsPanel } from './ConnectorsPanel';
import { GeneralPanel } from './GeneralPanel';
import { RemotePanel } from './RemotePanel';
import { AnalyticsView } from './AnalyticsView';

export type SettingsTab = 'general' | 'theme' | 'phone' | 'connectors' | 'usage' | 'local' | 'cloud' | 'custom' | 'tasks';
/** Çoğu kişinin hiç açmayacağı ayarlar tek başlık altında */
const ADVANCED: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'local', label: 'Yerel motorlar', icon: <Server className="h-3.5 w-3.5" /> },
  { id: 'cloud', label: 'API anahtarları', icon: <Cloud className="h-3.5 w-3.5" /> },
  { id: 'custom', label: 'Özel sunucu', icon: <KeyRound className="h-3.5 w-3.5" /> },
  { id: 'tasks', label: 'Görev profilleri', icon: <Sparkles className="h-3.5 w-3.5" /> }
];

interface SettingsModalProps {
  open: boolean;
  startTab: SettingsTab;
  models: AIModel[];
  theme: ThemeSettings;
  onThemeChange: (theme: ThemeSettings) => void;
  uiMode: 'simple' | 'full';
  onUiMode: (mode: 'simple' | 'full') => void;
  limitFallback: 'ask' | 'auto';
  onLimitFallback: (v: 'ask' | 'auto') => void;
  onClose: () => void;
  onSaved: () => void;
  onConnectors: () => void;
}

const CLOUD_LIST = [
  { id: 'openai', name: 'OpenAI', placeholder: 'sk-proj-...' },
  { id: 'anthropic', name: 'Anthropic API', placeholder: 'sk-ant-...' },
  { id: 'gemini', name: 'Google Gemini', placeholder: 'AIzaSy...' },
  { id: 'openrouter', name: 'OpenRouter (100+ Model)', placeholder: 'sk-or-v1-...' },
  { id: 'groq', name: 'Groq (Ultra Hızlı)', placeholder: 'gsk_...' },
  { id: 'deepseek', name: 'DeepSeek', placeholder: 'sk-...' },
  { id: 'mistral', name: 'Mistral AI', placeholder: '...' },
  { id: 'xai', name: 'xAI (Grok)', placeholder: 'xai-...' }
];

export function SettingsModal({ open, startTab, models, theme, onThemeChange, uiMode, onUiMode, limitFallback, onLimitFallback, onClose, onSaved, onConnectors }: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [endpoints, setEndpoints] = useState({ ollama: '', lmstudio: '', comfyui: '', a1111: 'http://127.0.0.1:7860' });
  const [defaultWorkDir, setDefaultWorkDir] = useState('');
  const [comfyuiDir, setComfyuiDir] = useState('');
  const [comfyuiArgs, setComfyuiArgs] = useState('');
  const [routerAiId, setRouterAiId] = useState('');
  const [autoVramHandoff, setAutoVramHandoff] = useState(true);
  const [customProviders, setCustomProviders] = useState<
    { id: string; name: string; baseUrl: string; apiKey: string; modelsStr: string; hasKey?: boolean }[]
  >([]);
  const [customTasks, setCustomTasks] = useState<
    { id: string; label: string; description: string; systemPrompt: string }[]
  >([]);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [testingId, setTestingId] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setTab(startTab);
    setSavedNotice('');
    setTestResults({});
    fetchConfig().then((data) => {
      setCfg(data);
      setEndpoints({ a1111: 'http://127.0.0.1:7860', ...data.endpoints });
      setDefaultWorkDir(data.defaultWorkDir);
      setComfyuiDir(data.comfyuiDir || '');
      setComfyuiArgs(data.comfyuiArgs || '');
      setRouterAiId(data.routerAiId || '');
      setAutoVramHandoff(data.autoVramHandoff !== false);
      setKeyDrafts({});
      setCustomProviders(
        data.customProviders.map((cp) => ({
          id: cp.id,
          name: cp.name,
          baseUrl: cp.baseUrl,
          apiKey: '',
          modelsStr: (cp.models || []).join(', '),
          hasKey: cp.hasKey
        }))
      );
      setCustomTasks(
        (data.customTasks || []).map((t) => ({
          id: t.id,
          label: t.label,
          description: t.description,
          systemPrompt: t.systemPrompt
        }))
      );
    });
  }, [open]);

  if (!open || !cfg) return null;
  const instant = !ADVANCED.some((t) => t.id === tab);

  const handleTestCloud = async (providerId: string) => {
    setTestingId(providerId);
    try {
      const res = await testProviderApi({ providerId, apiKey: keyDrafts[providerId] });
      setTestResults((prev) => ({
        ...prev,
        [providerId]: res.ok
          ? { ok: true, msg: `Bağlantı başarılı (${res.models?.length || 0} model doğrulandı)` }
          : { ok: false, msg: res.error || 'Bağlantı hatası' }
      }));
    } finally {
      setTestingId('');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveConfigApi({
        endpoints,
        defaultWorkDir,
        comfyuiDir,
        comfyuiArgs,
        routerAiId,
        autoVramHandoff,
        cloudKeys: keyDrafts,
        customProviders: customProviders
          .filter((p) => p.name.trim() && p.baseUrl.trim())
          .map((p) => ({
            id: p.id,
            name: p.name,
            baseUrl: p.baseUrl,
            apiKey: p.apiKey,
            models: p.modelsStr
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          })),
        customTasks: customTasks
          .filter((t) => t.label.trim())
          .map((t) => ({
            id: t.id,
            label: t.label,
            description: t.description,
            systemPrompt: t.systemPrompt
          }))
      });
      setSavedNotice('Ayarlar kaydedildi ve tüm AI listesi güncellendi!');
      onSaved();
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err: unknown) {
      setSavedNotice(err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90%] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-panel shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-white">Ayarlar</h2>
            <p className="text-[12px] text-zinc-400">
              Tüm veriler yalnızca bu bilgisayarda saklanır: <code className="text-zinc-300">{cfg.dataDir}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/[0.07] bg-black/30 px-3 pt-2 text-[12.5px]">
          {[
            { id: 'general', label: 'Genel', icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
            { id: 'connectors', label: 'Bağlantılar', icon: <Plug className="h-3.5 w-3.5" /> },
            { id: 'theme', label: 'Tema', icon: <Palette className="h-3.5 w-3.5" /> },
            { id: 'phone', label: 'Telefon', icon: <Smartphone className="h-3.5 w-3.5" /> },
            { id: 'usage', label: 'Kullanım', icon: <BarChart3 className="h-3.5 w-3.5" /> },
            { id: 'local', label: 'Gelişmiş', icon: <Wrench className="h-3.5 w-3.5" /> }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-2.5 font-medium transition ${
                tab === t.id || (t.id === 'local' && !instant)
                  ? 'border-violet-400 text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!instant && (
            <div className="flex flex-wrap gap-1.5">
              {ADVANCED.map((t) => (
                <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12.5px] ${tab === t.id ? 'border-violet-400/50 bg-violet-500/20 text-white' : 'border-white/10 text-zinc-400 hover:text-white'}`}>
                  {t.icon} {t.label}
                </button>
              ))}
            </div>
          )}
          {tab === 'usage' && <AnalyticsView models={models} />}
          {tab === 'general' && (
            <GeneralPanel
              uiMode={uiMode}
              onUiMode={onUiMode}
              limitFallback={limitFallback}
              onLimitFallback={onLimitFallback}
              updateRepo={cfg.updateRepo}
            />
          )}
          {tab === 'connectors' && <ConnectorsPanel onChanged={onConnectors} />}
          {tab === 'phone' && <RemotePanel />}
          {tab === 'theme' && <ThemePanel theme={theme} onChange={onThemeChange} />}

          {tab === 'cloud' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.07] px-3.5 py-2.5 text-[12px] text-sky-100 space-y-1">
                <div>
                  <strong>API anahtarı şart değil.</strong> Bu bilgisayarda kurulu ve giriş yapılmış AI araçları (Claude Code, Codex, Gemini CLI, Antigravity, Copilot…) ve yerel modeller anahtarsız çalışır.
                </div>
                <div className="text-[11px] text-zinc-400">
                  Buraya yalnızca ayrıca ücretli bir API hesabın varsa anahtar gir.
                </div>
              </div>

              {CLOUD_LIST.map((item) => {
                const st = cfg.cloudKeyStatus[item.id];
                const testRes = testResults[item.id];
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-medium text-white">{item.name}</span>
                        {st?.configured ? (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] text-emerald-300">
                            Aktif ({st.masked})
                          </span>
                        ) : (
                          <span className="rounded-full bg-zinc-500/15 px-2 py-0.5 text-[10.5px] text-zinc-400">
                            Anahtar Yok
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={testingId === item.id || (!keyDrafts[item.id] && !st?.configured)}
                          onClick={() => handleTestCloud(item.id)}
                          className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11.5px] text-zinc-200 hover:bg-white/10 disabled:opacity-40"
                        >
                          {testingId === item.id && <Loader2 className="h-3 w-3 animate-spin" />}
                          Test Et
                        </button>
                        {st?.configured && (
                          <button
                            type="button"
                            onClick={() =>
                              setKeyDrafts((prev) => ({ ...prev, [item.id]: '__CLEAR__' }))
                            }
                            className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/20"
                          >
                            Sil
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="password"
                      value={keyDrafts[item.id] === '__CLEAR__' ? '' : keyDrafts[item.id] || ''}
                      onChange={(e) =>
                        setKeyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder={
                        keyDrafts[item.id] === '__CLEAR__'
                          ? 'Kaydedince silinecek...'
                          : st?.configured
                          ? 'Değiştirmek için yeni API anahtarını yapıştır...'
                          : item.placeholder
                      }
                      className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white placeholder-zinc-600 outline-none focus:border-violet-400/60"
                    />

                    {testRes && (
                      <div
                        className={`flex items-center gap-1.5 text-[11.5px] ${
                          testRes.ok ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {testRes.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5" />
                        )}
                        {testRes.msg}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'local' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[12px] text-zinc-300">Ollama URL</label>
                  <input
                    value={endpoints.ollama}
                    onChange={(e) => setEndpoints((p) => ({ ...p, ollama: e.target.value }))}
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-emerald-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] text-zinc-300">LM Studio URL</label>
                  <input
                    value={endpoints.lmstudio}
                    onChange={(e) => setEndpoints((p) => ({ ...p, lmstudio: e.target.value }))}
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-violet-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] text-zinc-300">ComfyUI URL</label>
                  <input
                    value={endpoints.comfyui}
                    onChange={(e) => setEndpoints((p) => ({ ...p, comfyui: e.target.value }))}
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-amber-400/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] text-zinc-300">A1111 / Forge URL</label>
                  <input
                    value={endpoints.a1111 || ''}
                    onChange={(e) => setEndpoints((p) => ({ ...p, a1111: e.target.value }))}
                    placeholder="http://127.0.0.1:7860"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-amber-400/60"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] text-zinc-300">
                  Ajanların varsayılan çalışma klasörü
                </label>
                <input
                  value={defaultWorkDir}
                  onChange={(e) => setDefaultWorkDir(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] text-zinc-300">ComfyUI klasörü</label>
                  <input
                    value={comfyuiDir}
                    onChange={(e) => setComfyuiDir(e.target.value)}
                    placeholder="Boş bırak: otomatik bulunur"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white placeholder-zinc-500 outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] text-zinc-300">ComfyUI ek parametreleri</label>
                  <input
                    value={comfyuiArgs}
                    onChange={(e) => setComfyuiArgs(e.target.value)}
                    placeholder="Örn: --lowvram"
                    className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-[12px] text-white placeholder-zinc-500 outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3 cursor-pointer">
                <div>
                  <div className="text-[13px] font-semibold text-white">Otomatik VRAM devri</div>
                  <div className="text-[11.5px] text-zinc-400">
                    ComfyUI başlatıldığında Ollama VRAM’ini, Ollama kullanıldığında ComfyUI önbelleğini otomatik boşaltır.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoVramHandoff}
                  onChange={(e) => setAutoVramHandoff(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              <div>
                <label className="mb-1 block text-[12px] text-zinc-300">
                  Akıllı Yönlendirici ("AI Öner") İçin Tercih Edilen Model
                </label>
                <AiSelect
                  value={routerAiId}
                  models={models.filter((m) => !isImageModel(m))}
                  onChange={setRouterAiId}
                  showProvider
                  emptyLabel="Otomatik (hızlı analiz + açık yerel model)"
                />
              </div>
            </div>
          )}

          {tab === 'custom' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[12px] text-zinc-400">
                  vLLM, llama.cpp, LiteLLM, KoboldCpp veya herhangi bir OpenAI-uyumlu yerel/bulut API ekle.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setCustomProviders((prev) => [
                      ...prev,
                      { id: `cp-${Date.now()}`, name: '', baseUrl: 'http://127.0.0.1:8080/v1', apiKey: '', modelsStr: '' }
                    ])
                  }
                  className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-violet-500"
                >
                  <Plus className="h-3.5 w-3.5" /> Endpoint Ekle
                </button>
              </div>

              {customProviders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 py-10 text-center text-[12.5px] text-zinc-500">
                  Henüz özel sağlayıcı eklenmedi.
                </div>
              ) : (
                customProviders.map((cp, idx) => (
                  <div key={cp.id} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.025] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        value={cp.name}
                        onChange={(e) =>
                          setCustomProviders((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                          )
                        }
                        placeholder="Sağlayıcı Adı (örn. LiteLLM veya vLLM)"
                        className="flex-1 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12.5px] text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setCustomProviders((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={cp.baseUrl}
                        onChange={(e) =>
                          setCustomProviders((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, baseUrl: e.target.value } : x))
                          )
                        }
                        placeholder="Base URL (örn. http://127.0.0.1:4000/v1)"
                        className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[12px] text-white outline-none"
                      />
                      <input
                        type="password"
                        value={cp.apiKey}
                        onChange={(e) =>
                          setCustomProviders((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, apiKey: e.target.value } : x))
                          )
                        }
                        placeholder={cp.hasKey ? 'Anahtar kayıtlı (değiştirmek için yaz)' : 'API Key (opsiyonel)'}
                        className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[12px] text-white outline-none"
                      />
                    </div>
                    <input
                      value={cp.modelsStr}
                      onChange={(e) =>
                        setCustomProviders((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, modelsStr: e.target.value } : x))
                        )
                      }
                      placeholder="Model isimleri (virgülle ayır: llama3, qwen2.5, gpt-4o)"
                      className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[12px] text-white outline-none"
                    />
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'tasks' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[12px] text-zinc-400">
                  Sık kullandığın "Ne Yapacak?" rollerini (örn. Godot GDScript Uzmanı, Sosyal Medya Metni, SQL Uzmanı) kaydet.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setCustomTasks((prev) => [
                      ...prev,
                      { id: `task-${Date.now()}`, label: '', description: '', systemPrompt: '' }
                    ])
                  }
                  className="flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-violet-500"
                >
                  <Plus className="h-3.5 w-3.5" /> Yeni Profil
                </button>
              </div>

              {customTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 py-10 text-center text-[12.5px] text-zinc-500">
                  Henüz özel görev profili eklenmedi.
                </div>
              ) : (
                customTasks.map((t, idx) => (
                  <div key={t.id} className="space-y-2 rounded-xl border border-white/10 bg-white/[0.025] p-3.5">
                    <div className="flex items-center gap-2">
                      <input
                        value={t.label}
                        onChange={(e) =>
                          setCustomTasks((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                          )
                        }
                        placeholder="Profil Adı (örn. Godot Oyun Geliştirici)"
                        className="flex-1 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12.5px] text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setCustomTasks((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={t.systemPrompt}
                      onChange={(e) =>
                        setCustomTasks((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, systemPrompt: e.target.value } : x))
                        )
                      }
                      placeholder="Bu profil seçildiğinde AI'a verilecek sistem talimatı..."
                      className="w-full rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] text-zinc-200 outline-none"
                    />
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-black/40 px-5 py-3.5">
          <div className="text-[12px] text-emerald-300">
            {instant ? 'Buradaki değişiklikler anında kaydedilir.' : savedNotice}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 px-4 py-2 text-[12.5px] text-zinc-300 hover:bg-white/[0.07]"
            >
              Kapat
            </button>
            {!instant && <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-5 py-2 text-[12.5px] font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Kaydet ve Uygula
            </button>}
          </div>
        </div>
      </div>
    </div>
  );
}
