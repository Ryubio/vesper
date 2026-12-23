// Hesap girişi: aracın kendi giriş komutu penceresiz çalışır, tarayıcıyı açar ve onayı kendisi alır.
// Vesper şifre ya da anahtar görmez.
import { spawnCli } from './platform.js';

const WAIT_MS = 10 * 60_000;
/** Girişi tarayıcıda biten, terminal istemeyen araçlar */
export const BROWSER_LOGIN = new Set(['claude-cli', 'antigravity-cli', 'codex-cli']);

const state = {}; // id → { phase: 'waiting' | 'done' | 'failed', error }
const active = {};
export const loginState = () => state;

export function cancelLogin(id) {
  active[id]?.kill(); // yalnızca aracın kendisi; açtığı tarayıcıya dokunulmaz
  delete active[id];
  delete state[id];
}

export function startLogin(id, bin, args) {
  cancelLogin(id);
  const child = spawnCli(bin, args, { stdio: 'ignore' });
  active[id] = child;
  state[id] = { phase: 'waiting' };
  const timer = setTimeout(() => child.kill(), WAIT_MS);
  const end = (code) => {
    clearTimeout(timer);
    if (active[id] !== child) return; // yeniden başlatıldı ya da vazgeçildi
    delete active[id];
    state[id] = code === 0 ? { phase: 'done' } : { phase: 'failed', error: 'Giriş tamamlanmadı. Yeniden dene.' };
  };
  child.on('error', () => end(-1));
  child.on('exit', end); // 'close' değil: açılan tarayıcı çıktıyı açık tutabilir
}
