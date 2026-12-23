// İnternetten program indirme: özet denetimi, donan bağlantı, disk yeri ve Windows'ta kilitli dosya.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { IS_WIN, execFileAsync } from './platform.js';

/** Dosyayı indirir; özeti tutmazsa hata verir. needs: gereken boş yer, dosya boyutunun katı olarak. */
export async function fetchVerified(url, file, { algo, hash, needs = 1.2, signal, onProgress }) {
  const stall = new AbortController(); // bağlantı donarsa sonsuza dek bekleme
  let timer;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stall.abort(new Error('İndirme yanıt vermiyor.')), 60_000);
  };
  alive();
  const sum = crypto.createHash(algo);
  try {
    const r = await fetch(url, { signal: signal ? AbortSignal.any([signal, stall.signal]) : stall.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const total = Number(r.headers.get('content-length')) || 0;
    const { bavail, bsize } = await fs.promises.statfs(path.dirname(file));
    if (bavail * bsize < total * needs) throw new Error('Diskte yeterli yer yok.');
    let got = 0;
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        alive();
        sum.update(chunk);
        got += chunk.length;
        onProgress?.({ percent: total ? Math.floor((got / total) * 100) : 0, totalMb: Math.round(total / 1e6) });
        cb(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(r.body), meter, fs.createWriteStream(file));
  } finally {
    clearTimeout(timer);
  }
  if (sum.digest('hex') !== hash) throw new Error('İndirilen dosya bozuk, kullanılmadı.');
}

export async function unpack(archive, dir) {
  fs.mkdirSync(dir);
  const tar = IS_WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await execFileAsync(tar, ['-xzf', archive, '--no-same-owner', '-C', dir], { timeout: 180_000 });
}

/** Windows'ta virüs tarayıcısı yeni inen dosyayı birkaç saniye kilitleyebilir. */
export async function move(from, to) {
  for (let left = 30; ; left--) {
    try {
      return fs.renameSync(from, to);
    } catch (err) {
      if (!IS_WIN || !left || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

export const downloadError = (err) =>
  /fetch failed|HTTP|aborted|timeout|terminated/i.test(err.message) ? 'İndirilemedi. İnternet bağlantını denetle.' : err.message;
