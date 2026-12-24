import React, { useEffect, useState } from 'react';
import { Loader2, Plug, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { addConnector, chooseConnectors, fetchConnectors, loginConnector, removeConnector, type Connector, type ConnectorInfo } from '../api';
import { btn, field } from './ui';

/** Claude'un bağlanabildiği yerler (MCP): hangileri kullanılsın, yenisi nasıl eklenir. */
export function ConnectorsPanel({ onChanged }: { onChanged: () => void }) {
  const [info, setInfo] = useState<ConnectorInfo | null>(null);
  const [busy, setBusy] = useState('load');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [waiting, setWaiting] = useState(''); // tarayıcıda izin verilen bağlantı

  const work = async (key: string, fn: () => Promise<ConnectorInfo>) => {
    setBusy(key);
    setError('');
    try {
      setInfo(await fn());
      onChanged();
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  };
  useEffect(() => void work('load', () => fetchConnectors()), []);

  // Tarayıcıda izin verilince kendiliğinden "hazır" olsun
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = setInterval(async () => {
      const now = await fetchConnectors(true).catch(() => null);
      if (now) setInfo(now);
      if (++tries >= 20 || now?.list.find((c) => c.name === waiting)?.status === 'ready') setWaiting('');
    }, 8000);
    return () => clearInterval(timer);
  }, [waiting]);

  const list = (info?.list || []).filter((c) => c.owner !== 'plugin');
  const ready = list.filter((c) => c.status === 'ready');
  const rest = list.filter((c) => c.status !== 'ready');
  const toggle = (c: Connector) => {
    const on = info!.on.includes(c.name) ? info!.on.filter((n) => n !== c.name) : [...info!.on, c.name];
    setInfo({ ...info!, on });
    work('', () => chooseConnectors(on));
  };
  const bin = (c: Connector) =>
    c.removable && (
      <button type="button" title={`${c.label} bağlantısını kaldır`} disabled={Boolean(busy)} onClick={() => work(c.name, () => removeConnector(c.name))} className="rounded-lg p-1.5 text-zinc-500 hover:bg-white/10 hover:text-rose-300"><Trash2 className="h-3.5 w-3.5" /></button>
    );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <p className="text-[12.5px] text-zinc-300">
          Claude, seçtiğin yerlerdeki bilgileri okuyup senin için iş yapabilir. Bir şey eklemeden, değiştirmeden, göndermeden ya da silmeden önce sana sorar.
          <span className="mt-1 block text-zinc-500">Yalnızca Claude modelleriyle, sohbet ederken çalışır. Seçtiğin her bağlantı Claude limitinden biraz daha fazla yer.</span>
        </p>
        <button type="button" className={btn.small} disabled={Boolean(busy)} onClick={() => work('load', () => fetchConnectors(true))}><RefreshCw className={`h-3.5 w-3.5 ${busy === 'load' ? 'animate-spin' : ''}`} /> Yenile</button>
      </div>

      {!info && busy === 'load' && <div className="flex items-center gap-2 text-[12.5px] text-zinc-400"><Loader2 className="h-4 w-4 animate-spin" /> Bağlantılar deneniyor, birkaç saniye sürebilir…</div>}
      {error && <div role="alert" className="text-[12.5px] text-rose-300">{error}</div>}

      {ready.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-[12px] font-semibold text-zinc-400">Kullanılabilenler</h3>
          <div className="grid gap-1.5 sm:grid-cols-2">
          {ready.map((c) => (
            <div key={c.name} className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2">
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-[13px] text-zinc-100">
                <input type="checkbox" className="h-4 w-4 accent-violet-500" checked={info!.on.includes(c.name)} onChange={() => toggle(c)} />
                <span className="truncate">{c.label}</span>
              </label>
              {bin(c)}
            </div>
          ))}
          </div>
        </section>
      )}

      {rest.length > 0 && (
        <details className="space-y-1.5" open={ready.length === 0 || rest.some((c) => info!.on.includes(c.name))}>
          <summary className="cursor-pointer text-[12px] font-semibold text-zinc-400 hover:text-white">{`Bağlı olmayanlar (${rest.length})`}</summary>
          {rest.map((c) => (
            <div key={c.name} className="flex items-center gap-2 rounded-xl border border-white/[0.07] px-3 py-2 text-[13px] text-zinc-300">
              <label className="flex min-w-0 flex-1 items-center gap-2.5">
                {info!.on.includes(c.name) && <input type="checkbox" className="h-4 w-4 accent-violet-500" checked onChange={() => toggle(c)} />}
                <span className="truncate">{c.label}</span>
              </label>
              {c.status === 'failed' ? (
                <span className="text-[11.5px] text-amber-300">Ulaşılamadı</span>
              ) : waiting === c.name ? (
                <span className="flex items-center gap-1.5 text-[11.5px] text-sky-300"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Tarayıcıda izin ver</span>
              ) : (
                <button type="button" className={btn.small} disabled={Boolean(busy)} onClick={async () => (await work(c.name, () => loginConnector(c.name))) && setWaiting(c.name)}><Plug className="h-3.5 w-3.5" /> Bağla</button>
              )}
              {bin(c)}
            </div>
          ))}
        </details>
      )}

      {info && (
        <form
          className="space-y-2 border-t border-white/[0.07] pt-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await work('add', () => addConnector(name.trim(), address.trim()))) {
              setName('');
              setAddress('');
            }
          }}
        >
          <h3 className="text-[13px] font-semibold text-white">Yeni bağlantı ekle</h3>
          <p className="text-[12px] text-zinc-400">Bağlanacağın yerin verdiği MCP adresini (https://…) ya da komutunu yapıştır. Yalnızca güvendiğin kaynakları ekle: komutlar bilgisayarında çalışır.</p>
          <div className="flex flex-wrap gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ad (örn: notlarim)" aria-label="Bağlantının adı" className={`${field} !w-44`} />
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://…/mcp ya da npx -y paket-adi" aria-label="Adres ya da komut" className={`${field} min-w-[220px] !w-auto flex-1 font-mono`} />
            <button type="submit" className={btn.primary} disabled={!name.trim() || !address.trim() || Boolean(busy)}>{busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Ekle</button>
          </div>
        </form>
      )}
    </div>
  );
}
