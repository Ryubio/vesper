import React, { createContext, useContext, useEffect, useState } from 'react';
import { ExternalLink, Monitor, RefreshCw, Smartphone, X } from 'lucide-react';

export interface PreviewTarget {
  key: string;
  title: string;
  html?: string;
  url?: string;
}

const Ctx = createContext<{ activeKey: string; open: (t: PreviewTarget) => void }>({ activeKey: '', open: () => {} });
export const PreviewProvider = Ctx.Provider;
export const usePreview = () => useContext(Ctx);

// Yalıtılmış sayfada tarayıcı deposu kapalıdır; sayfa çökmesin diye geçici bir depo verilir (server/preview.js ile aynı).
const SHIM =
  "<script>try{localStorage}catch(e){for(const n of['localStorage','sessionStorage']){const d=new Map();Object.defineProperty(window,n,{value:{getItem:k=>d.has(''+k)?d.get(''+k):null,setItem:(k,v)=>void d.set(''+k,''+v),removeItem:k=>void d.delete(''+k),clear:()=>d.clear(),key:i=>[...d.keys()][i]??null,get length(){return d.size}}})}}</" + 'script>';

export function wrapHtml(code: string): string {
  const head = /<head[^>]*>/i.exec(code);
  if (head) return code.slice(0, head.index + head[0].length) + SHIM + code.slice(head.index + head[0].length);
  if (/^\s*<svg/i.test(code)) return `<!doctype html><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff">${code}`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(code)?.[0] || '<!doctype html>';
  return doctype + SHIM + code.replace(/^\s*<!doctype[^>]*>/i, '');
}

export function PreviewPanel({ target, onClose }: { target: PreviewTarget; onClose: () => void }) {
  const [phone, setPhone] = useState(false);
  const [tick, setTick] = useState(0);
  const [html, setHtml] = useState(target.html);

  // Yanıt akarken her harfte değil, kısa aralıklarla yenile
  useEffect(() => {
    const t = setTimeout(() => setHtml(target.html), 500);
    return () => clearTimeout(t);
  }, [target.html]);
  useEffect(() => setHtml(target.html), [target.key]);

  const openOutside = () => {
    if (target.url) return void window.open(target.url, '_blank', 'noopener');
    // Dışarıda da yalıtılmış kalsın: sayfa, sandbox'lı bir çerçevenin içinde açılır
    const doc = `<!doctype html><title>${target.title.replace(/[<&]/g, '')}</title><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block}</style><iframe sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock allow-popups" srcdoc="${wrapHtml(html || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe>`;
    window.open(URL.createObjectURL(new Blob([doc], { type: 'text/html' })), '_blank', 'noopener');
  };

  const tool = 'rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white';
  return (
    <section aria-label="Canlı önizleme" className="fixed inset-0 z-40 flex flex-col border-l border-white/10 bg-panel lg:static lg:z-auto lg:w-[44%] lg:min-w-[340px]">
      <div className="flex items-center gap-1 border-b border-white/[0.08] px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-white">{target.title}</span>
        <button type="button" className={tool} title={phone ? 'Bilgisayar genişliği' : 'Telefon genişliği'} onClick={() => setPhone((v) => !v)}>
          {phone ? <Monitor className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
        </button>
        <button type="button" className={tool} title="Yenile" onClick={() => setTick((t) => t + 1)}><RefreshCw className="h-4 w-4" /></button>
        <button type="button" className={tool} title="Yeni sekmede aç" onClick={openOutside}><ExternalLink className="h-4 w-4" /></button>
        <button type="button" className={tool} title="Önizlemeyi kapat" onClick={onClose}><X className="h-4 w-4" /></button>
      </div>
      <div className="flex min-h-0 flex-1 justify-center bg-black/40">
        <iframe
          key={`${target.key}-${tick}`}
          title={target.title}
          sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads"
          className={`h-full border-0 bg-white ${phone ? 'w-[390px] max-w-full' : 'w-full'}`}
          {...(target.url ? { src: target.url } : { srcDoc: wrapHtml(html || '') })}
        />
      </div>
    </section>
  );
}
