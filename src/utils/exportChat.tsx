import type { ResponseItem, Session } from '../types';

const when = (iso: string) => new Date(iso).toLocaleString();
const fileName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'sohbet'}.${ext}`;

function save(name: string, type: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const answers = (t: Session['turns'][number]): ResponseItem[] => [...t.responses, ...(t.judgeResponse ? [t.judgeResponse] : [])].filter((r) => r.content?.trim() || r.images?.length);

export function exportMarkdown(s: Session) {
  const parts = [`# ${s.title}`, `_Vesper · ${when(s.createdAt)}_`];
  for (const t of s.turns) {
    parts.push(`## Sen\n\n${t.prompt}`);
    if (t.attachments?.length) parts.push(`_Ekler: ${t.attachments.map((a) => a.name).join(', ')}_`);
    for (const r of answers(t)) parts.push([`## ${r.aiLabel}`, r.content?.trim(), ...(r.images || []).map((i) => `_Görsel: ${i.filename}_`)].filter(Boolean).join('\n\n'));
  }
  save(fileName(s.title, 'md'), 'text/markdown;charset=utf-8', `${parts.join('\n\n')}\n`);
}

const asDataUrl = async (url: string) => {
  const blob = await fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))));
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
};

const CSS = `:root{color-scheme:light dark}body{max-width:760px;margin:40px auto;padding:0 20px;font:16px/1.65 system-ui,sans-serif}h1{font-size:1.6em;margin-bottom:0}.info{opacity:.6;font-size:.85em}
section{margin:28px 0}.who{font-weight:700;font-size:.85em;opacity:.7;margin-bottom:4px}.me{background:#8881;border-radius:12px;padding:12px 16px;white-space:pre-wrap}
pre{background:#8882;padding:14px;border-radius:10px;overflow:auto;white-space:pre-wrap}code{font-family:ui-monospace,monospace;font-size:.92em}img{max-width:100%;border-radius:10px}table{border-collapse:collapse}td,th{border:1px solid #8885;padding:5px 10px}
@media print{body{margin:0}section{break-inside:avoid-page}}`;

/** Tek dosyalık sayfa: görseller içine gömülür, tarayıcıdan PDF olarak da yazdırılabilir. */
export async function exportHtml(s: Session) {
  const [{ renderToStaticMarkup }, { default: ReactMarkdown }, { default: remarkGfm }] = await Promise.all([import('react-dom/server'), import('react-markdown'), import('remark-gfm')]);
  const images = new Map<string, string>();
  for (const i of s.turns.flatMap((t) => answers(t).flatMap((r) => r.images || []))) {
    await asDataUrl(i.url).then((d) => images.set(i.url, d), () => {}); // silinmiş görsel atlanır
  }
  const body = renderToStaticMarkup(
    <>
      <h1>{s.title}</h1>
      <div className="info">{`Vesper · ${when(s.createdAt)}`}</div>
      {s.turns.map((t) => (
        <div key={t.id}>
          <section>
            <div className="who">Sen</div>
            <div className="me">{t.prompt}</div>
          </section>
          {answers(t).map((r) => (
            <section key={r.id}>
              <div className="who">{r.aiLabel}</div>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{r.content || ''}</ReactMarkdown>
              {(r.images || []).filter((i) => images.has(i.url)).map((i) => <img key={i.url} src={images.get(i.url)} alt="" />)}
            </section>
          ))}
        </div>
      ))}
    </>
  );
  const title = s.title.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  save(fileName(s.title, 'html'), 'text/html;charset=utf-8', `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>${CSS}</style></head><body>${body}</body></html>`);
}
