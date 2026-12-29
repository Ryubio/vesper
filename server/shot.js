// Ekranın bir yerini seçtirip resmini alır. Seçimi işletim sisteminin kendi aracı yaptırır; Windows'ta ikon yardımcısı (tray-windows.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IS_MAC, IS_WIN, execFileAsync, findBin, joinDesktop } from './platform.js';

const WAIT_MS = 3 * 60_000; // kullanıcı seçimini yaparken

// Masaüstünün kendi ekran görüntüsü penceresi (GNOME, KDE ve diğerleri; X11 ve Wayland)
const PORTAL = String.raw`
import os, sys
from gi.repository import Gio, GLib
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
loop = GLib.MainLoop()
result = {'code': 3}
token = 'vesper%d' % os.getpid()
handle = '/org/freedesktop/portal/desktop/request/%s/%s' % (bus.get_unique_name()[1:].replace('.', '_'), token)
def answer(con, sender, path, iface, signal, args):
    code, data = args.unpack()
    result['code'] = code
    if code == 0: print(data.get('uri', ''), flush=True)
    loop.quit()
bus.signal_subscribe('org.freedesktop.portal.Desktop', 'org.freedesktop.portal.Request', 'Response', handle, None, 0, answer)
opts = {'handle_token': GLib.Variant('s', token), 'interactive': GLib.Variant('b', True)}
bus.call_sync('org.freedesktop.portal.Desktop', '/org/freedesktop/portal/desktop', 'org.freedesktop.portal.Screenshot', 'Screenshot', GLib.Variant('(sa{sv})', ('', opts)), None, 0, 8000, None)
GLib.timeout_add_seconds(170, loop.quit)
loop.run()
sys.exit({0: 0, 1: 7}.get(result['code'], 9))
`;

/** Resmi okuyup dosyayı siler: kullanıcı bir kayıt istemedi. */
function take(file) {
  const data = fs.readFileSync(file);
  fs.rmSync(file, { force: true });
  return data.length ? `data:image/png;base64,${data.toString('base64')}` : '';
}

/** PNG (data URL); kullanıcı vazgeçerse boş. */
export async function captureArea() {
  if (IS_WIN) throw new Error('Windows’ta ekran görüntüsünü saat yanındaki ikon alır.');
  const file = path.join(os.tmpdir(), `vesper-${crypto.randomUUID()}.png`);
  const run = (bin, args) => execFileAsync(bin, args, { timeout: WAIT_MS });
  if (IS_MAC) {
    await run('/usr/sbin/screencapture', ['-i', '-x', file]).catch(() => {});
    return fs.existsSync(file) ? take(file) : '';
  }
  await joinDesktop();
  const python = findBin('python3');
  if (python) {
    try {
      const { stdout } = await run(python, ['-c', PORTAL]);
      return take(fileURLToPath(stdout.trim()));
    } catch (err) {
      if (err.code === 7) return ''; // kullanıcı vazgeçti
    }
  }
  const slurp = process.env.WAYLAND_DISPLAY && findBin('grim') && findBin('slurp');
  if (slurp) {
    const area = await run(slurp, []).then((r) => r.stdout.trim(), () => '');
    if (!area) return '';
    await run(findBin('grim'), ['-g', area, file]);
    return take(file);
  }
  for (const [name, args] of [['spectacle', ['-r', '-b', '-n', '-o', file]], ['gnome-screenshot', ['-a', '-f', file]], ['maim', ['-s', file]], ['import', [file]]]) {
    const bin = findBin(name);
    if (!bin) continue;
    await run(bin, args).catch(() => {});
    return fs.existsSync(file) ? take(file) : '';
  }
  throw new Error('Bu masaüstünde ekran görüntüsü alınamadı.');
}
