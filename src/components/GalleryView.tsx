import { copyText } from '../utils/browser';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Image as ImageIcon,
  Search,
  Download,
  Trash2,
  RefreshCw,
  Wand2,
  Copy,
  Check,
  Maximize2,
  X,
  Lock,
  Brush,
  Sparkles
} from 'lucide-react';
import { deleteGalleryApi, fetchGalleryApi } from '../api';
import type { GalleryItem } from '../types';

interface GalleryViewProps {
  onReusePrompt: (item: GalleryItem, mode: 'txt2img' | 'img2img' | 'lock-seed') => void;
  onStartNewImage: () => void;
  onEdit?: (item: GalleryItem) => void;
}

export function GalleryView({ onReusePrompt, onStartNewImage, onEdit }: GalleryViewProps) {
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [lightbox, setLightbox] = useState<GalleryItem | null>(null);
  const [copiedFile, setCopiedFile] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setItems(await fetchGalleryApi());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        (it.meta?.prompt || '').toLowerCase().includes(q) ||
        (it.meta?.checkpoint || '').toLowerCase().includes(q) ||
        String(it.meta?.seed || '').includes(q)
    );
  }, [items, query]);

  const handleDelete = async (filename: string) => {
    await deleteGalleryApi(filename);
    setItems((prev) => prev.filter((x) => x.filename !== filename));
    if (lightbox?.filename === filename) setLightbox(null);
  };

  const handleCopyPrompt = (it: GalleryItem) => {
    copyText(it.meta?.prompt || '');
    setCopiedFile(it.filename);
    setTimeout(() => setCopiedFile(''), 1500);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-white">
            <ImageIcon className="h-5 w-5 text-amber-400" />
            ComfyUI Görsel Stüdyosu & Galeri
          </h1>
          <p className="text-[12.5px] text-zinc-400">
            Ürettiğin tüm görseller prompt, seed, model ve LoRA bilgileriyle burada saklanır.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Prompt, model veya seed ara..."
              className="w-56 rounded-xl border border-white/10 bg-black/40 py-2 pl-8 pr-3 text-[12px] text-white placeholder-zinc-500 outline-none focus:border-amber-400/50"
            />
          </div>
          <button
            type="button"
            onClick={load}
            className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-zinc-300 hover:bg-white/10"
            title="Galeriyi yenile"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onStartNewImage}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-[12.5px] font-semibold text-black hover:bg-amber-400"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Yeni Görsel Üret
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-16 text-center text-[13px] text-zinc-500">Galeri yükleniyor...</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.02] py-16 text-center space-y-3">
          <ImageIcon className="mx-auto h-10 w-10 text-amber-400/50" />
          <div className="text-[14px] font-medium text-zinc-300">Henüz kayıtlı görsel yok</div>
          <p className="mx-auto max-w-md text-[12.5px] text-zinc-500">
            Komuta ekranında yerel bir görsel üretim modeli (ComfyUI veya Automatic1111/Forge) seçip görsel ürettiğinde otomatik olarak buraya düşer.
          </p>
          <button
            type="button"
            onClick={onStartNewImage}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 px-4 py-2 text-[12.5px] font-medium text-amber-200 hover:bg-amber-500/30"
          >
            <Sparkles className="h-3.5 w-3.5" /> İlk Görselini Üret
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <div
              key={item.filename}
              className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-card shadow-lg transition hover:border-amber-500/35"
            >
              <div className="relative aspect-square overflow-hidden bg-black/50">
                <img
                  src={item.url}
                  alt={item.meta?.prompt || item.filename}
                  onClick={() => setLightbox(item)}
                  className="h-full w-full cursor-zoom-in object-cover transition duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => setLightbox(item)}
                    className="rounded-lg bg-black/75 p-1.5 text-white hover:bg-black"
                    title="Büyüt"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  <a
                    href={item.url}
                    download={item.filename}
                    className="rounded-lg bg-black/75 p-1.5 text-amber-300 hover:bg-black"
                    title="İndir"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.filename)}
                    className="rounded-lg bg-black/75 p-1.5 text-rose-400 hover:bg-rose-600 hover:text-white"
                    title="Sil"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {(item.meta?.mode === 'inpaint' || item.meta?.mode === 'upscale') && (
                  <span className="absolute left-2 top-2 rounded-md bg-violet-600/90 px-2 py-0.5 text-[10px] font-semibold text-white">{item.meta.mode === 'inpaint' ? 'Düzenlendi' : 'Büyütüldü'}</span>
                )}
                {item.meta?.mode === 'img2img' && (
                  <span className="absolute left-2 top-2 rounded-md bg-violet-600/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                    Img2Img
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between p-3.5 space-y-2.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-medium text-amber-300">
                      {(item.meta?.checkpoint || 'SDXL').replace(/\.(safetensors|ckpt)$/i, '')}
                    </span>
                    {item.meta?.width && (
                      <span className="font-mono text-zinc-500">
                        {item.meta.width}×{item.meta.height}
                      </span>
                    )}
                    {item.meta?.seed && (
                      <span className="font-mono text-zinc-500">Seed: {item.meta.seed}</span>
                    )}
                  </div>
                  <p className="line-clamp-2 text-[12px] text-zinc-300">
                    {item.meta?.prompt || '(Prompt kaydı yok)'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 border-t border-white/[0.06] pt-2.5 text-[11px]">
                  {onEdit && (
                    <button type="button" onClick={() => onEdit(item)} className="flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/15 px-2 py-1 text-violet-200 hover:bg-violet-500/25">
                      <Brush className="h-3 w-3" /> Düzenle
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onReusePrompt(item, 'img2img')}
                    className="flex items-center gap-1 rounded-lg border border-violet-500/30 bg-violet-500/15 px-2 py-1 text-violet-200 hover:bg-violet-500/25"
                  >
                    <Wand2 className="h-3 w-3" /> Img2Img Varyasyon
                  </button>
                  <button
                    type="button"
                    onClick={() => onReusePrompt(item, 'lock-seed')}
                    className="flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-amber-200 hover:bg-amber-500/20"
                  >
                    <Lock className="h-3 w-3" /> Seed Kilitle
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyPrompt(item)}
                    className="ml-auto flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-zinc-300 hover:bg-white/10"
                  >
                    {copiedFile === item.filename ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
          onClick={() => setLightbox(null)}
        >
          <div
            className="flex max-h-[90vh] max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-panel lg:flex-row"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-1 items-center justify-center bg-black p-3">
              <img src={lightbox.url} alt="" className="max-h-[82vh] max-w-full object-contain rounded-lg" />
            </div>
            <div className="flex w-full flex-col justify-between border-t border-white/10 p-5 lg:w-80 lg:border-l lg:border-t-0">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-white">Görsel Bilgileri</span>
                  <button type="button" onClick={() => setLightbox(null)} className="text-zinc-400 hover:text-white">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-1.5 text-[12px] text-zinc-400">
                  <div>Model: <span className="text-amber-300">{lightbox.meta?.checkpoint}</span></div>
                  <div>Boyut: <span className="font-mono text-zinc-200">{lightbox.meta?.width}×{lightbox.meta?.height}</span></div>
                  <div>Adım / CFG: <span className="font-mono text-zinc-200">{lightbox.meta?.steps} / {lightbox.meta?.cfg}</span></div>
                  <div>Seed: <span className="font-mono text-zinc-200">{lightbox.meta?.seed}</span></div>
                  {lightbox.meta?.loraName && (
                    <div>LoRA: <span className="text-violet-300">{lightbox.meta.loraName} ({lightbox.meta.loraStrength})</span></div>
                  )}
                </div>
                <div className="rounded-xl border border-white/10 bg-black/40 p-3 text-[12px] text-zinc-200 max-h-48 overflow-y-auto">
                  {lightbox.meta?.prompt || '(Prompt yok)'}
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                {onEdit && (
                  <button type="button" onClick={() => { onEdit(lightbox); setLightbox(null); }} className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] py-2 text-[12.5px] font-medium text-white hover:bg-white/10">
                    <Brush className="h-3.5 w-3.5" /> Bir yerini değiştir ya da büyüt
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onReusePrompt(lightbox, 'img2img');
                    setLightbox(null);
                  }}
                  className="w-full rounded-xl bg-violet-600 py-2 text-[12.5px] font-semibold text-white hover:bg-violet-500"
                >
                  Bu Görselden Varyasyon (Img2Img)
                </button>
                <a
                  href={lightbox.url}
                  download={lightbox.filename}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] py-2 text-[12.5px] font-medium text-white hover:bg-white/10"
                >
                  <Download className="h-3.5 w-3.5" /> PNG İndir
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
