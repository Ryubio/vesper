import React, { useEffect, useState } from 'react';
import { Copy, Download, Loader2, RefreshCw, Upload } from 'lucide-react';
import { fetchAutoBackup, fetchDiagnostics, fetchQuick, fetchStartup, fetchUpdate, restoreAutoBackup, restoreBackupApi, saveAutoBackup, saveConfigApi, saveQuickApi, saveStartupApi, type AutoBackup, type QuickInfo, type StartupInfo, type UpdateInfo } from '../api';
import { canNotify, copyText, notifyEnabled, setNotify } from '../utils/browser';
import { LANG, setLang, tr } from '../utils/i18n';
import { setWindowLink } from '../utils/windowLink';
import { FolderPickerModal } from './FolderPickerModal';
import { UpdateCard } from './UpdateCard';
import { btn, field } from './ui';

interface GeneralPanelProps {
  uiMode: 'simple' | 'full';
  onUiMode: (mode: 'simple' | 'full') => void;
  limitFallback: 'ask' | 'auto';
  onLimitFallback: (v: 'ask' | 'auto') => void;
  updateRepo: string;
}

function Row({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-white/[0.06] pb-4 last:border-0">
      <div className="min-w-[220px] flex-1">
        <div className="text-[13px] font-semibold text-white">{title}</div>
        {note && <div className="text-[12px] text-zinc-400">{note}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-xl border border-white/10 bg-black/30 p-0.5">
      {options.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`rounded-lg px-3 py-1.5 text-[12.5px] ${value === id ? 'bg-violet-500/30 font-semibold text-white' : 'text-zinc-400 hover:text-white'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function GeneralPanel({ uiMode, onUiMode, limitFallback, onLimitFallback, updateRepo }: GeneralPanelProps) {
  const [notify, setNotifyState] = useState(notifyEnabled());
  const [images, setImages] = useState(true);
  const [keys, setKeys] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [repo, setRepo] = useState(updateRepo);
  const [report, setReport] = useState('');
  const [startup, setStartup] = useState<StartupInfo | null>(null);
  const [quick, setQuick] = useState<QuickInfo | null>(null);
  const [auto, setAuto] = useState<AutoBackup | null>(null);
  const [pickDir, setPickDir] = useState(false);
  const [backupName, setBackupName] = useState('');

  useEffect(() => {
    fetchUpdate().then(setUpdate, () => {});
    fetchStartup().then(setStartup, () => {});
    fetchQuick().then(setQuick, () => {});
    fetchAutoBackup().then(setAuto, () => {});
  }, []);

  const work = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    setMsg('');
    try {
      await fn();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const restored = (r: { sessions: number; memories: number; images: number }) => {
    setMsg(`Yüklendi: ${r.sessions} sohbet, ${r.memories} hafıza, ${r.images} görsel. Sayfa yenileniyor...`);
    setTimeout(() => location.reload(), 1600);
  };
  const dayOf = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(LANG === 'en' ? 'en-US' : 'tr-TR', { day: 'numeric', month: 'long' });
  const shortcut = (kind: 'quick' | 'shot', title: string, note: string) => {
    if (!quick || !(quick.supported || quick[kind].command)) return null;
    return (
      <Row
        title={title}
        note={quick.supported ? note : <>Bu masaüstünde kısayolu Vesper kuramıyor. Klavye ayarlarından yeni bir kısayol ekleyip şu komutu ver: <code className="select-all break-all font-mono text-zinc-200">{quick[kind].command}</code></>}
      >
        {quick.supported && <Choice value={quick[kind].key} options={[['', 'Kapalı'], ...quick[kind].keys.map((k) => [k.id, tr(k.label)] as [string, string])]} onChange={(v) => work('quick', async () => setQuick(await saveQuickApi(kind, v)))} />}
      </Row>
    );
  };

  return (
    <div className="space-y-4">
      <Row title="Görünüm" note="Sade görünümde yalnızca sohbet, model seçimi ve galeri olur; belgeler ve şablonlar gizlenir.">
        <Choice value={uiMode} options={[['simple', 'Sade'], ['full', 'Gelişmiş']]} onChange={onUiMode} />
      </Row>
      <Row title="Dil / Language">
        <Choice value={LANG} options={[['tr', 'Türkçe'], ['en', 'English']]} onChange={setLang} />
      </Row>
      <Row title="İş bitince haber ver" note={canNotify() ? 'Pencere arkadayken uzun işler bitince masaüstü bildirimi gelir.' : 'Bu tarayıcı bildirim desteklemiyor.'}>
        <Choice value={notify ? 'on' : 'off'} options={[['on', 'Açık'], ['off', 'Kapalı']]} onChange={(v) => setNotify(v === 'on').then((ok) => { setNotifyState(ok); if (v === 'on' && !ok) setMsg('Bildirim izni tarayıcıda kapalı.'); })} />
      </Row>
      {startup && startup.login !== null && (
        <Row title="Bilgisayar açılınca başlat" note="Vesper pencere açmadan arka planda hazır bekler; saatin yanındaki ikonundan açılır.">
          <Choice value={startup.login ? 'on' : 'off'} options={[['on', 'Açık'], ['off', 'Kapalı']]} onChange={(v) => work('startup', async () => setStartup(await saveStartupApi({ login: v === 'on' })))} />
        </Row>
      )}
      {startup && (
        <Row title="Pencere kapanınca" note={startup.quitWithWindow ? 'Son pencere kapanınca indirmeler, süren işler ve zamanlanmış görevler de durur.' : 'İndirmeler, süren işler ve zamanlanmış görevler pencere kapalıyken de sürer.'}>
          <Choice
            value={startup.quitWithWindow ? 'quit' : 'stay'}
            options={[['stay', 'Arka planda sürsün'], ['quit', 'Tamamen kapansın']]}
            onChange={(v) => work('startup', async () => { const s = await saveStartupApi({ quitWithWindow: v === 'quit' }); setStartup(s); setWindowLink(s.quitWithWindow); })}
          />
        </Row>
      )}
      {shortcut('quick', 'Her yerden kısayol', 'Herhangi bir programda yazı seçip bu tuşlara bas: küçük bir Vesper penceresi açılır; sorar, çevirir, düzeltir ya da özetler.')}
      {shortcut('shot', 'Ekrandan sor', 'Bu tuşlara basıp ekranın bir yerini seç: resmi küçük pencerede açılır, “bu ne?” diye sorabilirsin. Saatin yanındaki ikonun menüsünde de var.')}
      <Row title="Bir AI’ın limiti dolunca" note="Sohbet kaybolmadan başka bir AI’a geçilir.">
        <Choice value={limitFallback} options={[['ask', 'Bana sor'], ['auto', 'Kendiliğinden geç']]} onChange={onLimitFallback} />
      </Row>
      {auto && (
        <Row
          title="Kendiliğinden yedek"
          note={
            <>
              Sohbetler, hafıza ve ayarlar günde bir yedeklenir, son 7 gün saklanır. Görseller ve API anahtarları girmez.
              {auto.on && auto.dir && <span className="block break-all">{`İkinci kopya: ${auto.dir}`} <button type="button" className="text-sky-400 hover:underline" onClick={() => work('auto', async () => setAuto(await saveAutoBackup({ dir: '' })))}>Kaldır</button></span>}
              {auto.error && <span className="block text-amber-300">{auto.error}</span>}
            </>
          }
        >
          <Choice value={auto.on ? 'on' : 'off'} options={[['on', 'Açık'], ['off', 'Kapalı']]} onChange={(v) => work('auto', async () => setAuto(await saveAutoBackup({ on: v === 'on' })))} />
          {auto.on && !auto.dir && <button type="button" className={btn.ghost} title="Başka bir diske ya da eşitlenen bir klasöre de kopyalansın" onClick={() => setPickDir(true)}>İkinci yer seç</button>}
          {auto.list.length > 0 && (
            <>
              <select value={backupName || auto.list[0].name} aria-label="Geri yüklenecek yedek" onChange={(e) => setBackupName(e.target.value)} className={`${field} !w-auto`}>
                {auto.list.map((b) => <option key={b.name} value={b.name}>{dayOf(b.day)}</option>)}
              </select>
              <button type="button" className={btn.ghost} disabled={busy === 'restore'} title="Mevcut sohbetlerin silinmez, eksikler geri gelir" onClick={() => work('restore', async () => restored(await restoreAutoBackup(backupName || auto.list[0].name)))}>Geri yükle</button>
            </>
          )}
        </Row>
      )}
      <Row title="Yedekle ve taşı" note="Sohbetler, hafıza, tema ve şablonlar tek dosyada. Yüklerken mevcutların silinmez, üstüne eklenir.">
        <label className="flex items-center gap-1.5 text-[12px] text-zinc-300"><input type="checkbox" className="accent-violet-500" checked={images} onChange={(e) => setImages(e.target.checked)} /> Görseller</label>
        <label className="flex items-center gap-1.5 text-[12px] text-zinc-300" title="Dosyayı alan herkes anahtarlarını kullanabilir"><input type="checkbox" className="accent-violet-500" checked={keys} onChange={(e) => setKeys(e.target.checked)} /> API anahtarları</label>
        <a className={btn.ghost} href={`/api/backup?images=${images ? 1 : 0}&keys=${keys ? 1 : 0}`} download><Download className="h-3.5 w-3.5" /> Yedeği indir</a>
        <label className={`${btn.ghost} cursor-pointer`}>
          {busy === 'restore' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Yedekten yükle
          <input
            type="file"
            accept=".vesper"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              work('restore', async () => {
                restored(await restoreBackupApi(file));
              });
            }}
          />
        </label>
      </Row>
      {keys && <div className="text-[12px] text-amber-200">Yedekte API anahtarların açık halde olacak. Bu dosyayı kimseyle paylaşma.</div>}
      <Row
        title={`Sürüm ${update?.version || ''}`}
        note={
          update?.available ? (
            `Yeni sürüm var: ${update.latest}`
          ) : update?.configured ? (
            update.note || 'En yeni sürümü kullanıyorsun.'
          ) : (
            'Güncelleme bildirimi için sürümlerin yayınlandığı GitHub deposunu yaz.'
          )
        }
      >
        {/* Depo pakete gömülüyse kullanıcıya sorma */}
        {(updateRepo || !update?.configured) && <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="kullanici/depo" aria-label="GitHub deposu" className={`${field} !w-44`} />}
        <button
          type="button"
          className={btn.ghost}
          disabled={busy === 'update'}
          onClick={() => work('update', async () => { await saveConfigApi({ updateRepo: repo.trim() }); setUpdate(await fetchUpdate(true)); })}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy === 'update' ? 'animate-spin' : ''}`} /> Denetle
        </button>
      </Row>
      <UpdateCard info={update} always />
      <Row title="Sorun bildir" note="Bulunan AI’ları ve hata günlüklerini tek metinde toplar. Adın, klasör yolların ve anahtarların çıkarılır.">
        <button type="button" className={btn.ghost} disabled={busy === 'report'} onClick={() => work('report', async () => setReport((await fetchDiagnostics()).text))}>
          {busy === 'report' && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Tanı raporu hazırla
        </button>
      </Row>
      {report && (
        <div className="space-y-2">
          <textarea readOnly value={report} rows={10} className={`${field} font-mono text-[11px]`} />
          <button type="button" className={btn.small} onClick={() => copyText(report).then((ok) => setMsg(ok ? 'Rapor kopyalandı.' : 'Kopyalanamadı.'))}><Copy className="h-3.5 w-3.5" /> Kopyala</button>
        </div>
      )}
      <FolderPickerModal open={pickDir} initialPath="" onClose={() => setPickDir(false)} onSelect={(dir) => work('auto', async () => setAuto(await saveAutoBackup({ dir })))} />
      {msg && <div role="status" className="text-[12.5px] text-violet-200">{msg}</div>}
    </div>
  );
}
