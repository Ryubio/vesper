import React, { useEffect, useRef, useState } from 'react';
import { Brush, Eraser, Loader2, Maximize, RotateCcw, Sparkles, Undo2 } from 'lucide-react';
import type { ImageEdit } from '../types';
import { Modal, btn, field } from './ui';

export interface EditRequest {
  prompt: string;
  denoise: number;
  edit: ImageEdit;
}

interface ImageEditorProps {
  /** Görselin adresi (galeri) ya da kendisi (ek) */
  url: string;
  prompt?: string;
  onClose: () => void;
  onRun: (req: EditRequest) => void;
}

const MASK_MAX = 768; // maske yumuşatılarak büyütülür; küçük tutmak sohbet kaydını şişirmez

/** Boyanan yerin çevresinden pay bırakıp kırpılacak alanı bulur; modelin çevreyi görmesi gerekir. */
function regionOf(ctx: CanvasRenderingContext2D, scale: number, size: { width: number; height: number }) {
  const { width: w, height: h } = ctx.canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 40) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const span = (from: number, to: number, max: number) => {
    const len = (to - from + 1) / scale;
    const want = Math.min(max, Math.max(512, len * 1.8));
    const start = Math.min(max - want, Math.max(0, (from + to + 1) / 2 / scale - want / 2));
    return [Math.floor(start), Math.floor(want)];
  };
  const [x, width] = span(x0, x1, size.width);
  const [y, height] = span(y0, y1, size.height);
  return { x, y, width, height };
}

export function ImageEditor({ url, prompt = '', onClose, onRun }: ImageEditorProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [wish, setWish] = useState('');
  const [brush, setBrush] = useState(9);
  const [erase, setErase] = useState(false);
  const [denoise, setDenoise] = useState(0.85);
  const [painted, setPainted] = useState(false);
  const undo = useRef<ImageData[]>([]);
  const last = useRef<{ x: number; y: number } | null>(null);

  const scale = size ? Math.min(1, MASK_MAX / Math.max(size.width, size.height)) : 1;
  const context = () => canvas.current!.getContext('2d', { willReadFrequently: true })!;

  useEffect(() => {
    if (!size || !canvas.current) return;
    canvas.current.width = Math.round(size.width * scale);
    canvas.current.height = Math.round(size.height * scale);
  }, [size, scale]);

  const at = (e: React.PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * canvas.current!.width, y: ((e.clientY - box.top) / box.height) * canvas.current!.height };
  };
  const stroke = (to: { x: number; y: number }) => {
    const ctx = context();
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    ctx.strokeStyle = '#a78bfa';
    ctx.lineCap = 'round';
    ctx.lineWidth = (brush / 100) * Math.max(ctx.canvas.width, ctx.canvas.height);
    ctx.beginPath();
    ctx.moveTo((last.current || to).x, (last.current || to).y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    last.current = to;
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || !size) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { width, height } = canvas.current!;
    undo.current = [...undo.current.slice(-14), context().getImageData(0, 0, width, height)];
    last.current = null;
    stroke(at(e));
    setPainted(true);
  };
  const up = () => {
    last.current = null;
    if (size) setPainted(Boolean(regionOf(context(), scale, size)));
  };
  const back = () => {
    const before = undo.current.pop();
    if (before) context().putImageData(before, 0, 0);
    up();
  };
  const clear = () => {
    context().clearRect(0, 0, canvas.current!.width, canvas.current!.height);
    undo.current = [];
    setPainted(false);
  };

  const change = () => {
    if (!size) return;
    const region = regionOf(context(), scale, size);
    if (!region || !wish.trim()) return;
    const out = document.createElement('canvas');
    out.width = canvas.current!.width;
    out.height = canvas.current!.height;
    const ctx = out.getContext('2d')!;
    // Beyaz: değişecek yer, siyah: kalacak yer
    ctx.drawImage(canvas.current!, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, out.width, out.height);
    onRun({ prompt: wish.trim(), denoise, edit: { op: 'inpaint', mask: out.toDataURL('image/png'), size, region } });
  };
  const enlarge = () =>
    size && onRun({ prompt: 'Görseli 2 kat büyüt', denoise, edit: { op: 'upscale', factor: 2, size, prompt: prompt || 'highly detailed, sharp, high quality' } });

  const tool = (on: boolean) => `${btn.small} ${on ? '!border-violet-400/60 !bg-violet-500/20 !text-white' : ''}`;
  return (
    <Modal
      wide
      title="Görseli düzenle"
      subtitle="Değişmesini istediğin yeri boya, oraya ne geleceğini yaz. Boyanmayan yerler olduğu gibi kalır."
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.ghost} disabled={!size || size.width * size.height > 6e6} title="Bütün görseli ayrıntı ekleyerek 2 kat büyütür" onClick={enlarge}><Maximize className="h-4 w-4" /> 2 kat büyüt</button>
          <button type="button" className={btn.primary} disabled={!painted || !wish.trim()} onClick={change}><Sparkles className="h-4 w-4" /> Boyanan yeri değiştir</button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={tool(!erase)} aria-pressed={!erase} onClick={() => setErase(false)}><Brush className="h-3.5 w-3.5" /> Boya</button>
          <button type="button" className={tool(erase)} aria-pressed={erase} onClick={() => setErase(true)}><Eraser className="h-3.5 w-3.5" /> Sil</button>
          <button type="button" className={btn.small} onClick={back}><Undo2 className="h-3.5 w-3.5" /> Geri al</button>
          <button type="button" className={btn.small} onClick={clear}><RotateCcw className="h-3.5 w-3.5" /> Temizle</button>
          <label className="ml-auto flex items-center gap-2 text-[12px] text-zinc-300">Fırça <input type="range" min={2} max={30} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="w-28 accent-violet-500" /></label>
        </div>
        <div className="flex justify-center rounded-xl bg-black/40 p-2">
          {failed ? (
            <div role="alert" className="p-8 text-[12.5px] text-rose-300">Görsel açılamadı; silinmiş olabilir.</div>
          ) : (
            <div className="relative">
              <img
                src={url}
                alt=""
                draggable={false}
                onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
                onError={() => setFailed(true)}
                className="block max-h-[38vh] max-w-full select-none"
              />
              <canvas ref={canvas} aria-label="Boyama alanı" onPointerDown={down} onPointerMove={(e) => e.buttons === 1 && last.current && stroke(at(e))} onPointerUp={up} className="absolute inset-0 h-full w-full cursor-crosshair touch-none opacity-60" />
              {!size && <Loader2 className="absolute inset-0 m-auto h-6 w-6 animate-spin text-zinc-400" />}
            </div>
          )}
        </div>
        <input value={wish} onChange={(e) => setWish(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && change()} placeholder="Boyadığın yere ne gelsin? Örn: yeşil bir armut" aria-label="Boyanan yere ne gelsin" className={field} />
        <label className="flex items-center gap-3 text-[12px] text-zinc-300">
          <span className="shrink-0">Az değişsin</span>
          <input type="range" min={0.4} max={1} step={0.05} value={denoise} aria-label="Ne kadar değişsin" onChange={(e) => setDenoise(Number(e.target.value))} className="min-w-0 flex-1 accent-violet-500" />
          <span className="shrink-0">Tamamen yeni</span>
        </label>
      </div>
    </Modal>
  );
}
