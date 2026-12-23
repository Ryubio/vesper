// Claude ve Antigravity sohbeti kendi kaydında da tutar: Vesper aynı sohbeti sürdürür, kullanıcı da onu kendi uygulamasında açabilir.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { IS_MAC, IS_WIN, findBin, openTerminal } from './platform.js';
import { findDesktopApp, launchDesktopApp } from './services.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const ANTIGRAVITY_APP = {
  win: ['Programs\\Antigravity\\Antigravity.exe', 'Antigravity\\Antigravity.exe', 'Programs\\Antigravity IDE\\Antigravity IDE.exe'],
  menu: /^(google )?antigravity/i,
  mac: ['Antigravity.app'],
  linux: ['antigravity'],
  appimage: /^antigravity/i
};

const TOOLS = {
  'claude-cli': { name: 'Claude', bin: 'claude', resume: (id) => ['--resume', id], url: (id) => `claude://resume?session=${id}`, app: { mac: ['Claude.app'], linux: ['claude-desktop'] } },
  'antigravity-cli': { name: 'Antigravity', bin: 'agy', resume: (id) => ['--conversation', id], app: ANTIGRAVITY_APP }
};

/** Adresi işletim sistemine açtırır; adres her zaman bizim ürettiğimiz sabit biçimdedir. */
function openUrl(url) {
  const [cmd, args] = IS_WIN ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : IS_MAC ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** Önceki sohbet bu klasörde ve kimliği düzgünse sürdürülebilir; değilse null. */
export function usableThread(thread, history, workDir) {
  if (!UUID.test(thread?.id || '') || thread.workDir !== workDir) return null;
  const at = (history || []).findLastIndex((m) => m.turnId === thread.turnId);
  // Arada başka bir AI cevap verdiyse yalnızca o kısım aktarılır
  return at < 0 ? null : { id: thread.id, missed: history.slice(at + 1) };
}

/** Sohbet silinmiş ya da araç sürümü bu özelliği tanımıyorsa baştan başlanır. */
export const threadLost = (message = '') =>
  /no conversation found|conversation \S* ?not found|session .{0,60}not found|unknown option|unknown flag|flag provided but not defined/i.test(message);

export function registerThreads(app) {
  app.post('/api/threads/open', (req, res) => {
    const { provider, id, workDir, where } = req.body || {};
    const tool = TOOLS[provider];
    if (!tool || !UUID.test(String(id || ''))) return res.status(400).json({ error: 'Bu sohbet dışarıda açılamıyor.' });
    if (where === 'terminal') {
      const bin = findBin(tool.bin);
      if (!bin) return res.status(404).json({ error: 'Program bulunamadı.' });
      if (!fs.existsSync(String(workDir || ''))) return res.status(404).json({ error: 'Sohbetin çalıştığı klasör artık yok.' });
      if (!openTerminal(bin, tool.resume(id), { cwd: workDir })) {
        return res.status(500).json({ error: `Terminal açılamadı. Elle çalıştırın: ${[tool.bin, ...tool.resume(id)].join(' ')}` });
      }
      return res.json({ ok: true, output: 'Sohbet terminalde açılıyor.' });
    }
    const location = findDesktopApp(tool.app);
    // Windows'ta Claude mağaza paketi olarak da kurulabildiği için yolu aranmaz; bağlantıyı Windows yönlendirir
    if (!location && !(IS_WIN && tool.url)) {
      return res.status(404).json({ error: `${tool.name} uygulaması bulunamadı. Sohbeti terminalde açabilirsin.` });
    }
    if (tool.url) openUrl(tool.url(id));
    else launchDesktopApp(location);
    res.json({ ok: true, output: tool.url ? `Sohbet ${tool.name} uygulamasında açılıyor.` : `${tool.name} açılıyor. Sohbeti listenin üstünde bulursun.` });
  });
}
