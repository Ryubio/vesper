import React, { useEffect, useState } from 'react';
import { pairApi } from '../api';
import { btn, field } from './ui';

/** Eşleşmemiş telefonda gösterilen ilk ekran. */
export function PairScreen() {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pair = async (value: string) => {
    setBusy(true);
    setError('');
    try {
      await pairApi(value);
      history.replaceState(null, '', '/');
      location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  useEffect(() => {
    const fromQr = /#pair=([A-Z0-9]+)/i.exec(location.hash)?.[1];
    if (fromQr) pair(fromQr);
  }, []);

  return (
    <div className="vesper-bg flex items-center justify-center p-6 text-zinc-100">
      <form
        className="w-full max-w-sm space-y-4 text-center"
        onSubmit={(e) => {
          e.preventDefault();
          pair(code);
        }}
      >
        <h1 className="text-[22px] font-bold text-white">Vesper’e bağlan</h1>
        <p className="text-[13.5px] text-zinc-400">Bilgisayardaki Vesper’de Ayarlar → Telefon bölümünü aç ve orada görünen kodu yaz.</p>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" placeholder="ABCD 2345" aria-label="Eşleştirme kodu" className={`${field} py-3 text-center font-mono text-[20px] tracking-[0.2em]`} />
        {error && <div className="text-[13px] text-rose-300">{error}</div>}
        <button type="submit" disabled={busy || code.replace(/\W/g, '').length < 8} className={`${btn.primary} w-full py-3 text-[14px]`}>{busy ? 'Bağlanıyor...' : 'Bağlan'}</button>
      </form>
    </div>
  );
}
