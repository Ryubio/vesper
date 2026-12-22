import React, { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Loader2, Smartphone, Trash2 } from 'lucide-react';
import { enableRemoteApi, fetchRemote, newRemoteCodeApi, removeDeviceApi, type RemoteStatus } from '../api';
import { tr } from '../utils/i18n';
import { btn } from './ui';

function Qr({ text }: { text: string }) {
  const { path, size } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
    return { path: d, size: n + 6 };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Telefonla okutulacak kare kod" className="h-44 w-44 shrink-0 rounded-xl" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

export function RemotePanel() {
  const [st, setSt] = useState<RemoteStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const load = () => fetchRemote().then(setSt, (e) => setError(e.message));
    load();
    const t = setInterval(() => {
      setNow(Date.now());
      load();
    }, 2000);
    return () => clearInterval(t);
  }, []);

  const act = async (fn: () => Promise<RemoteStatus>) => {
    setBusy(true);
    setError('');
    try {
      setSt(await fn());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!st) return error ? <div className="text-rose-300">{error}</div> : <Loader2 className="h-5 w-5 animate-spin text-violet-400" />;
  const url = st.urls[0] || '';
  const left = Math.max(0, Math.ceil((st.expiresAt - now) / 1000));

  return (
    <div className="space-y-4 text-[13px] text-zinc-300">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-violet-500" checked={st.enabled} disabled={busy} onChange={(e) => act(() => enableRemoteApi(e.target.checked))} />
        <span>
          <span className="block text-[14px] font-semibold text-white">Telefondan kullan</span>
          Telefonun bilgisayarla aynı Wi-Fi’da olmalı. AI’lar yine bu bilgisayarda çalışır.
        </span>
      </label>
      {(error || st.error) && <div className="text-rose-300">{error || tr(st.error)}</div>}

      {st.enabled && !url && <div className="text-amber-200">Bilgisayar bir ağa bağlı görünmüyor.</div>}
      {st.enabled && url && (
        <div className="flex flex-wrap items-center gap-5 rounded-xl border border-white/10 bg-white/[0.02] p-4">
          {st.code ? (
            <>
              <Qr text={`${url}/#pair=${st.code}`} />
              <div className="min-w-[220px] flex-1 space-y-2">
                <div>Telefonun kamerasıyla kare kodu okut ya da tarayıcıda şu adresi açıp kodu yaz:</div>
                <div className="font-mono text-[14px] text-white">{url}</div>
                <div className="font-mono text-[22px] font-bold tracking-[0.2em] text-violet-300">{st.code.slice(0, 4)} {st.code.slice(4)}</div>
                <div className="text-[12px] text-zinc-500">Kod tek kullanımlık, {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} geçerli.</div>
              </div>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <span>Yeni bir telefon bağlamak için kod oluştur.</span>
              <button type="button" className={btn.primary} disabled={busy} onClick={() => act(newRemoteCodeApi)}>Kod oluştur</button>
            </div>
          )}
        </div>
      )}

      {st.devices.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[12px] font-semibold text-zinc-400">Bağlı cihazlar</div>
          {st.devices.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-xl border border-white/[0.07] px-3 py-2">
              <Smartphone className="h-4 w-4 text-sky-300" />
              <span className="flex-1">
                {d.name} <span className="text-[11.5px] text-zinc-500">son görülme {new Date(d.lastSeen).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}</span>
              </span>
              <button type="button" className={btn.small} onClick={() => act(() => removeDeviceApi(d.id))}><Trash2 className="h-3.5 w-3.5" /> Kaldır</button>
            </div>
          ))}
        </div>
      )}

      <ul className="list-disc space-y-1 pl-5 text-[12px] text-zinc-500">
        <li>Bağlantı şifrelenmez; yalnızca güvendiğin ev ya da iş ağında aç.</li>
        <li>Telefondan ayarlara, API anahtarlarına ve “Tam yetki” moduna erişilemez.</li>
        <li>Bağlanamıyorsan güvenlik duvarında 4390 portuna izin ver.</li>
      </ul>
    </div>
  );
}
