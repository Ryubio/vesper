import React, { useEffect, useId, useMemo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Eye } from 'lucide-react';
import { copyText } from '../utils/browser';
import { highlight, type Kind } from '../utils/highlight';
import { usePreview } from './PreviewPanel';

// Bu tonlar açık temada kendiliğinden koyulaşır (utils/theme.ts)
const COLORS: Record<Kind, string> = {
  comment: 'text-zinc-500 italic',
  string: 'text-emerald-300',
  number: 'text-amber-300',
  keyword: 'text-violet-300',
  function: 'text-sky-300',
  type: 'text-cyan-300',
  attr: 'text-rose-300',
  added: 'text-emerald-300',
  removed: 'text-rose-300'
};

function CodeBlock({ className, children }: { className?: string; children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w+-]+)/.exec(className || '');
  const lang = langMatch?.[1] || 'code';
  const codeText = String(children ?? '').replace(/\n$/, '');

  const tokens = useMemo(() => highlight(codeText, lang), [codeText, lang]);

  const id = useId();
  const preview = usePreview();
  const previewable = /^(html|svg|xml)$/i.test(lang) && /<(!doctype|html|body|svg|div|canvas|script|style)/i.test(codeText);
  const title = /<title>([^<]+)<\/title>/i.exec(codeText)?.[1] || (/^\s*<svg/i.test(codeText) ? 'SVG çizimi' : 'Sayfa önizlemesi');
  const isOpen = preview.activeKey === id;
  // Açık önizleme, yanıt akarken kendini tazeler
  useEffect(() => {
    if (isOpen) preview.open({ key: id, title, html: codeText });
  }, [codeText, isOpen]);

  const handleCopy = () => {
    copyText(codeText).then((ok) => {
      setCopied(ok);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-white/10 bg-panel shadow-lg">
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.03] px-3.5 py-1.5 text-[11px] text-zinc-400">
        <span className="font-mono uppercase tracking-wider text-zinc-400">{lang}</span>
        {previewable && (
          <button
            type="button"
            onClick={() => preview.open({ key: id, title, html: codeText })}
            className="ml-auto flex items-center gap-1 rounded-md px-2 py-0.5 text-violet-300 transition hover:bg-white/10"
          >
            <Eye className="h-3.5 w-3.5" /> Önizle
          </button>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded-md px-2 py-0.5 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[12.5px] leading-relaxed text-zinc-100">
        <code className="font-mono">{tokens.map(([text, kind], i) => (kind ? <span key={i} className={COLORS[kind]}>{text}</span> : text))}</code>
      </pre>
    </div>
  );
}

function resolveMarkdownHref(rawHref?: string): string {
  if (!rawHref) return '#';
  const href = rawHref.trim();
  if (!href) return '#';
  if (/^https?:\/\//i.test(href) || /^mailto:/i.test(href) || href.startsWith('#')) {
    return href;
  }
  if (href.startsWith('/api/') || href.startsWith('/outputs/')) {
    return href;
  }
  // Local file:// URL, absolute path, or relative file path (e.g. neon-dodge.html)
  const cleaned = href.replace(/^file:\/\//i, '').split('#')[0];
  return `/api/local-file?path=${encodeURIComponent(cleaned)}`;
}

// Sabit olmalı: her çizimde yeniden kurulursa akan yanıttaki kod blokları durmadan baştan oluşur.
const COMPONENTS: Components = {
  a({ href, children, ...props }) {
    const targetHref = resolveMarkdownHref(href);
    return (
      <a
        href={targetHref}
        target="_blank"
        rel="noopener noreferrer"
        {...props}
      >
        {children}
      </a>
    );
  },
  code({ className, children, ...props }) {
    const isBlock = Boolean(className) || String(children).includes('\n');
    if (isBlock) {
      return <CodeBlock className={className}>{children}</CodeBlock>;
    }
    return (
      <code
        className="rounded-md border border-white/10 bg-white/[0.07] px-1.5 py-0.5 font-mono text-[12.5px] text-sky-200"
        {...props}
      >
        {children}
      </code>
    );
  },
  pre({ children }) {
    return <>{children}</>;
  }
};

export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="vesper-prose text-[14px] text-zinc-200 break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => url}
        components={COMPONENTS}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
