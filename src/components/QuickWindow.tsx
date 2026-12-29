import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, Languages, Lightbulb, ListCollapse, Loader2, ScanText, Send, SpellCheck, Square, X } from 'lucide-react';
import { fetchDiscovery, fetchQuickOffer, followRun, forgetRunApi, persistSession, stopRunApi } from '../api';
import type { AIModel, RunTurn, Session } from '../types';
import { copyText } from '../utils/browser';
import { defaultTextModel, isImageModel, resolveAiId, withEffort } from '../utils/models';
import { applyRunEvent, buildHistory, makeRunId, makeSession, responseStub, seesImages, settleRun } from '../utils/runs';
import { MarkdownView } from './MarkdownView';

const MODEL_KEY = 'vesper-quick-ai';
const ACTIONS = [
  { label: 'Çevir', icon: Languages, ask: 'Aşağıdaki metni Türkçeye çevir; metin zaten Türkçeyse İngilizceye çevir. Yalnızca çeviriyi yaz.' },
  { label: 'Düzelt', icon: SpellCheck, ask: 'Aşağıdaki metnin yazım ve anlatım hatalarını düzelt; dilini, anlamını ve üslubunu değiştirme. Yalnızca düzeltilmiş metni yaz.' },
  { label: 'Özetle', icon: ListCollapse, ask: 'Aşağıdaki metni kısa ve anlaşılır biçimde Türkçe özetle.' },
  { label: 'Açıkla', icon: Lightbulb, ask: 'Aşağıdaki metni herkesin anlayacağı sade bir Türkçeyle açıkla.' }
];

const IMAGE_ACTIONS = [
  { label: 'Bu ne?', icon: Lightbulb, ask: 'Bu ekran görüntüsünde ne var? Kısa ve sade bir Türkçeyle açıkla; bir hata iletisiyse nasıl çözüleceğini de söyle.' },
  { label: 'Yazıyı al', icon: ScanText, ask: 'Bu ekran görüntüsündeki yazıyı olduğu gibi, satır düzenini koruyarak yaz. Başka bir şey ekleme.' },
  { label: 'Çevir', icon: Languages, ask: 'Bu ekran görüntüsündeki yazıyı Türkçeye çevir; zaten Türkçeyse İngilizceye çevir. Yalnızca çeviriyi yaz.' }
];

/** Kısayolla açılan küçük pencere. Buradaki sorular, kullanıcı "Vesper'da sürdür" demedikçe sohbetlere yazılmaz. */
export function QuickWindow({ id }: { id: string }) {
  const [text, setText] = useState('');
  const [image, setImage] = useState('');
  const [question, setQuestion] = useState('');
  const [models, setModels] = useState<AIModel[]>([]);
  const [aiId, setAiId] = useState('');
  const [chat, setChat] = useState<Session>(() => makeSession());
  const [runId, setRunId] = useState('');
  const [copied, setCopied] = useState('');
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const stop = useRef<AbortController | null>(null);

  useEffect(() => {
    document.title = 'Vesper';
    // Tarayıcı zaten açıksa pencere ölçüsünü yok sayabilir
    if (window.outerWidth > 700) window.resizeTo(480, 620);
    const offered = id ? fetchQuickOffer(id).catch(() => null) : Promise.resolve(null);
    offered.then((o) => {
      setText(o?.text || '');
      setImage(o?.image || '');
    });
    let tries = 0;
    const load = () =>
      Promise.all([fetchDiscovery(), offered]).then(([d, o]) => {
        const usable = d.models.filter((m) => m.status === 'online' && !isImageModel(m) && m.category !== 'agent-cli' && (!o?.image || seesImages(m)));
        setModels(usable);
        const best = defaultTextModel(usable);
        if (o?.image && !best && !d.slow) setError('Görselleri görebilen bir AI bulunamadı.');
        setAiId((now) => resolveAiId(usable, now || localStorage.getItem(MODEL_KEY) || '') || (best ? withEffort(best) : ''));
        if (d.slow && tries++ < 10) setTimeout(load, 4000);
      }, (err) => setError(err.message));
    load();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && window.close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [id]);
  useEffect(() => void end.current?.scrollIntoView({ block: 'end' }), [chat]);

  const ask = async (instruction: string) => {
    const wanted = instruction.trim();
    if (!wanted || !aiId || runId) return;
    // Seçili metin yalnızca ilk soruya eklenir; sonrakiler zaten geçmişten bilir
    const prompt = text && chat.turns.length === 0 ? `${wanted}\n\n"""\n${text}\n"""` : wanted;
    const resp = responseStub(models, [], aiId, 'chat');
    const turn: RunTurn = { id: `turn-${Date.now()}`, mode: 'single', prompt, createdAt: new Date().toISOString(), attachments: image ? [{ name: 'ekran.png', kind: 'image' }] : [], responses: [resp] };
    const run = makeRunId('single', resp.id);
    const history = buildHistory(chat.turns);
    setQuestion('');
    setError('');
    setRunId(run);
    setChat((c) => ({ ...c, title: c.turns.length ? c.title : (text || wanted).replace(/\s+/g, ' ').slice(0, 44), turns: [...c.turns, turn] }));
    stop.current = new AbortController();
    let failure = '';
    await followRun(
      run,
      { url: '/api/run/single', body: { runId: run, turnId: turn.id, prompt, history, aiId, taskId: 'chat', options: { permissionMode: 'plan', attachments: image ? [{ id: 'ekran', name: 'ekran.png', kind: 'image', size: image.length, base64: image }] : [] } } },
      stop.current.signal,
      (evt) => setChat((c) => applyRunEvent(c, turn.id, 'single', resp.id, evt))
    ).catch((err) => { if (!stop.current?.signal.aborted) failure = err.message; });
    setChat((c) => settleRun(c, turn.id, 'single', resp.id, failure));
    setRunId('');
    forgetRunApi(run).catch(() => {});
  };

  const openInVesper = async () => {
    try {
      await persistSession(chat);
      // Resim ana pencerede de ekli gelsin; yer yetmezse sohbet yine açılır
      try { if (image) sessionStorage.setItem('vesper-shot', image); } catch {}
      window.resizeTo(Math.min(1280, screen.availWidth), Math.min(860, screen.availHeight));
      location.href = `/?sohbet=${encodeURIComponent(chat.id)}`;
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const small = 'inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-40';
  return (
    <div className="vesper-bg flex h-full flex-col text-zinc-100">
      <header className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-2">
        <select
          value={aiId}
          aria-label="AI modeli"
          onChange={(e) => {
            setAiId(e.target.value);
            localStorage.setItem(MODEL_KEY, e.target.value);
          }}
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-panel px-2 py-1.5 text-[12px] text-white outline-none"
        >
          {models.length === 0 && <option value="">AI’lar aranıyor…</option>}
          {models.map((m) => <option key={m.id} value={resolveAiId([m], aiId) || withEffort(m)}>{`${m.displayName} · ${m.providerName}`}</option>)}
        </select>
        {chat.turns.length > 0 && <button type="button" className={small} disabled={Boolean(runId)} onClick={openInVesper}><ArrowUpRight className="h-3.5 w-3.5" /> Vesper’da sürdür</button>}
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {text && (
          <div className="relative rounded-xl border-l-2 border-violet-400/60 bg-white/[0.04] py-2 pl-3 pr-8 text-[12.5px] text-zinc-300">
            <div className="line-clamp-4 whitespace-pre-wrap break-words">{text}</div>
            {chat.turns.length === 0 && <button type="button" title="Seçili metni kaldır" onClick={() => setText('')} className="absolute right-1.5 top-1.5 rounded p-1 text-zinc-500 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>}
          </div>
        )}
        {image && <img src={image} alt="Seçtiğin ekran parçası" className="max-h-52 max-w-full rounded-xl border border-white/10 object-contain" />}
        {(text || image) && chat.turns.length === 0 && (
          <div className="flex flex-wrap gap-1.5">
            {(image ? IMAGE_ACTIONS : ACTIONS).map((a) => (
              <button key={a.label} type="button" className={small} disabled={!aiId} onClick={() => ask(a.ask)}><a.icon className="h-3.5 w-3.5 text-violet-300" /> {a.label}</button>
            ))}
          </div>
        )}
        {chat.turns.map((t, i) => {
          const r = t.responses[0];
          return (
            <div key={t.id} className="space-y-2">
              {i > 0 && <div className="text-[12.5px] font-semibold text-zinc-300">{t.prompt}</div>}
              {r.content ? <MarkdownView content={r.content} /> : r.status !== 'error' && <div className="flex items-center gap-2 text-[12.5px] text-zinc-400"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {r.statusText}</div>}
              {r.error && <div role="alert" className="text-[12.5px] text-rose-300">{r.error}</div>}
              {r.status === 'done' && r.content && (
                <button type="button" className={small} onClick={() => copyText(r.content).then((ok) => { setCopied(ok ? t.id : ''); setTimeout(() => setCopied(''), 1500); })}>
                  {copied === t.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />} {copied === t.id ? 'Kopyalandı' : 'Kopyala'}
                </button>
              )}
            </div>
          );
        })}
        {error && <div role="alert" className="text-[12.5px] text-rose-300">{error}</div>}
        <div ref={end} />
      </div>

      <form className="flex items-end gap-2 border-t border-white/[0.07] p-2.5" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
        <textarea
          autoFocus
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            ask(question);
          }}
          placeholder={image ? 'Bu resim hakkında sor…' : text ? 'Bu metin hakkında sor…' : 'Bir şey sor…'}
          className="min-w-0 flex-1 resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-[13px] text-white placeholder-zinc-500 outline-none focus:border-violet-400/50"
        />
        {runId ? (
          <button type="button" title="Durdur" onClick={() => { stopRunApi(runId).catch(() => {}); stop.current?.abort(); }} className="rounded-xl bg-rose-600 p-2.5 text-white hover:bg-rose-500"><Square className="h-4 w-4" /></button>
        ) : (
          <button type="submit" title="Gönder" disabled={!question.trim() || !aiId} className="rounded-xl bg-violet-600 p-2.5 text-white hover:bg-violet-500 disabled:opacity-40"><Send className="h-4 w-4" /></button>
        )}
      </form>
    </div>
  );
}
