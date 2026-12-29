// Üst çubuktaki (Windows'ta saat yanındaki) durum ikonu: Vesper arka planda mı, ne yapıyor, buradan tamamen kapat.
// İkon sunucunun alt sürecidir; sunucu nasıl kapanırsa kapansın onunla birlikte kaybolur.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { IS_MAC, IS_WIN, execFileAsync, findBin, joinDesktop, openAppWindow } from './platform.js';
import { openQuick, setKeyListener } from './quick.js';
import { captureArea } from './shot.js';
import { spawnMacTray } from './tray-mac.js';
import { spawnWindowsTray } from './tray-windows.js';

const POLL_MS = 3000;
const base = () => `http://127.0.0.1:${process.env.PORT}`;
const api = (url, method = 'GET', body) =>
  fetch(base() + url, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(4000)
  }).then((r) => r.json());

/** Şu an süren işler: model indirmeleri, araç indirmeleri, AI yanıtları. */
export async function currentWork() {
  const [lib, setup, runs] = await Promise.all(
    ['/api/library/pulls', '/api/setup', '/api/runs'].map((u) => api(u).catch(() => ({})))
  );
  return {
    pulls: (lib.pulls || []).filter((p) => !p.finished),
    tools: Object.entries(setup.tools || {}).filter(([, t]) => ['waiting', 'downloading'].includes(t.phase)),
    runs: (runs.runs || []).filter((r) => !r.done)
  };
}

function describe({ pulls, tools, runs }) {
  const parts = [
    ...pulls.map((p) => `${p.name} iniyor${p.total ? ` %${Math.floor((p.done / p.total) * 100)}` : ''}`),
    ...tools.map(([id, t]) => `${id} iniyor %${t.percent || 0}`)
  ];
  if (runs.length) parts.push(`${runs.length} AI işi sürüyor`);
  return {
    status: parts.join(' · ') || 'Arka planda açık, iş yok',
    busy: parts.length > 0,
    downloading: pulls.length + tools.length > 0
  };
}

const stopPulls = (pulls) => Promise.allSettled(pulls.map((p) => api('/api/library/cancel', 'POST', { name: p.name })));

async function stopDownloads() {
  const { pulls, tools } = await currentWork();
  await Promise.allSettled([stopPulls(pulls), ...tools.map(([id]) => api(`/api/setup/${id}`, 'DELETE'))]);
}

/** Bu süreç bir systemd servisinin ana süreciyse servisin adı. */
export async function ownUnit() {
  if (process.platform !== 'linux') return null;
  try {
    const unit = fs.readFileSync('/proc/self/cgroup', 'utf8').trim().match(/\/([^/]+\.service)$/)?.[1];
    if (!unit) return null;
    const { stdout } = await execFileAsync('systemctl', ['--user', 'show', '-p', 'MainPID', '--value', unit], { timeout: 3000 });
    return Number(stdout) === process.pid ? unit : null;
  } catch {
    return null;
  }
}

/** Süren her şeyi durdurup Vesper'ı tamamen kapatır. */
export async function quitVesper() {
  const { pulls, runs } = await currentWork();
  await Promise.allSettled([stopPulls(pulls), ...runs.map((r) => api(`/api/runs/${r.runId}/stop`, 'POST'))]);
  // Restart=always olan servis yalnızca çıkarsak geri açılır; systemd'ye durdurmasını söylemek gerekir.
  const unit = await ownUnit();
  if (unit) {
    try {
      await execFileAsync('systemctl', ['--user', 'stop', '--no-block', unit], { timeout: 5000 });
      return;
    } catch {}
  }
  setTimeout(() => process.exit(0), runs.length ? 1800 : 0); // alt süreçlere kapanma payı
}

/** Pencereyi bu süreç açar; servisin içinden açılan tarayıcı servisle birlikte öleceği için orada ayrı bir kapsamda açılır. */
async function outside(flag, here) {
  if (!(await ownUnit())) return here();
  await joinDesktop();
  const child = spawn('systemd-run', ['--user', '--scope', '--collect', '--quiet', process.execPath, process.argv[1], flag], { detached: true, stdio: 'ignore' });
  child.on('error', here);
  child.unref();
}
const openWindow = () => outside('--open', () => openAppWindow(base()));
const askAnything = () => outside('--quick', () => openQuick(base(), {}));
const askScreen = () =>
  outside('--shot', async () => {
    const image = await captureArea();
    if (image) openQuick(base(), { image });
  });

let trayProblem = '';
/** Tanı raporu için: ikon neden yok? */
export const trayReport = () => trayProblem;

export function startTray() {
  const python = process.platform === 'linux' && process.env.DBUS_SESSION_BUS_ADDRESS && findBin('python3');
  if (!python && !IS_WIN && !IS_MAC) return;
  let child;
  try {
    child = python ? spawn(python, ['-c', HELPER], { stdio: ['pipe', 'pipe', 'pipe'] }) : IS_MAC ? spawnMacTray() : spawnWindowsTray();
  } catch (err) {
    trayProblem = err.message;
    return;
  }
  let last = '';
  let stderr = '';
  let ready = !IS_WIN; // Windows yardımcısı açılınca haber verir
  const push = async () => {
    const now = describe(await currentWork());
    const line = IS_WIN ? `S\t${Number(now.busy)}\t${Number(now.downloading)}\t${now.status.replace(/\s+/g, ' ')}` : JSON.stringify(now);
    if (line !== last && child.stdin.writable) child.stdin.write(`${(last = line)}\n`);
  };
  const timer = setInterval(() => push().catch(() => {}), POLL_MS);
  push().catch(() => {});
  child.stdin.on('error', () => {});
  child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-500)));
  child.on('error', (err) => {
    clearInterval(timer);
    trayProblem = err.message;
  });
  child.on('exit', (code) => {
    clearInterval(timer);
    setKeyListener(null);
    if (code || !ready) console.warn(`Durum ikonu açılamadı: ${(trayProblem = stderr.trim().replace(/\s+/g, ' ') || `kod ${code}`)}`);
  });
  let keyDone = null;
  const windowsKey = (kind, key) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('İkon yanıt vermedi.')), 5000);
      keyDone = (ok) => {
        clearTimeout(timeout);
        ok ? resolve() : reject(new Error('Bu kısayolu başka bir program kullanıyor; başka birini seç.'));
      };
      child.stdin.write(`K\t${key?.mods || 0}\t${key?.vk || 0}\t${key?.label || ''}\t${kind === 'shot' ? 2 : 1}\n`);
    });
  const actions = { open: openWindow, ask: askAnything, screen: askScreen, stop: () => stopDownloads().then(push), quit: quitVesper };
  createInterface({ input: child.stdout }).on('line', (line) => {
    const [name, arg = ''] = line.trim().split(' ');
    if (name === 'ready') {
      ready = true;
      if (IS_WIN) setKeyListener(windowsKey);
    }
    else if (name === 'key') keyDone?.(arg === 'ok');
    else if (name === 'quick') openQuick(base(), { text: Buffer.from(arg, 'base64').toString('utf8') });
    else if (name === 'shot') openQuick(base(), { image: `data:image/png;base64,${arg}` });
    else actions[name]?.().catch((err) => console.warn(`İkon menüsü: ${err.message}`));
  });
}

// StatusNotifierItem + dbusmenu. Ubuntu'da hazır gelen python3-gi dışında bir şey gerekmez.
const HELPER = String.raw`
import json, os, sys, threading
from gi.repository import Gio, GLib

V = GLib.Variant
ITEM, MENU = '/StatusNotifierItem', '/MenuBar'
state = {'status': 'Vesper', 'busy': False, 'downloading': False}
revision = 1
SNI = 'org.kde.StatusNotifierItem'
DBM = 'com.canonical.dbusmenu'

XML = '''<node>
<interface name="org.kde.StatusNotifierItem">
  <property name="Category" type="s" access="read"/><property name="Id" type="s" access="read"/>
  <property name="Title" type="s" access="read"/><property name="Status" type="s" access="read"/>
  <property name="IconName" type="s" access="read"/><property name="IconPixmap" type="a(iiay)" access="read"/>
  <property name="ToolTip" type="(sa(iiay)ss)" access="read"/>
  <property name="ItemIsMenu" type="b" access="read"/><property name="Menu" type="o" access="read"/>
  <method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
  <method name="SecondaryActivate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
  <method name="ContextMenu"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
  <method name="Scroll"><arg type="i" direction="in"/><arg type="s" direction="in"/></method>
  <signal name="NewIcon"/><signal name="NewToolTip"/>
</interface>
<interface name="com.canonical.dbusmenu">
  <property name="Version" type="u" access="read"/><property name="TextDirection" type="s" access="read"/>
  <property name="Status" type="s" access="read"/><property name="IconThemePath" type="as" access="read"/>
  <method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/>
    <arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method>
  <method name="GetGroupProperties"><arg type="ai" direction="in"/><arg type="as" direction="in"/><arg type="a(ia{sv})" direction="out"/></method>
  <method name="GetProperty"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method>
  <method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method>
  <method name="EventGroup"><arg type="a(isvu)" direction="in"/><arg type="ai" direction="out"/></method>
  <method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method>
  <method name="AboutToShowGroup"><arg type="ai" direction="in"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/></method>
  <signal name="LayoutUpdated"><arg type="u"/><arg type="i"/></signal>
  <signal name="ItemsPropertiesUpdated"><arg type="a(ia{sv})"/><arg type="a(ias)"/></signal>
</interface></node>'''

def icon(n, busy):
    # Logodaki V: diger ikonlar gibi beyaz; is surerken tepesindeki nokta yesil yanar
    def seg(x, y, ax, ay, bx, by):
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        return ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2) ** .5
    k, out = 92 / n, bytearray()
    for j in range(n):
        for i in range(n):
            x, y = 18 + (i + .5) * k, 16 + (j + .5) * k
            d = min(seg(x, y, 30, 36, 64, 96), seg(x, y, 64, 96, 98, 36)) - 8
            line = max(0, min(1, .5 - d / k))
            r = 14 if busy else 8
            dot = max(0, min(1, .5 - (((x - 64) ** 2 + (y - 34) ** 2) ** .5 - r) / k))
            rgb = (74, 222, 128) if busy and dot > line else (255, 255, 255)
            out += bytes((int(255 * max(line, dot)), *rgb))
    return (n, n, bytes(out))

ICONS = {b: [icon(n, b) for n in (22, 44)] for b in (False, True)}

def props(i):
    if i == 0: return {'children-display': V('s', 'submenu')}
    if i == 1: return {'label': V('s', state['status'].replace('_', '__')), 'enabled': V('b', False)}
    if i == 2: return {'label': V('s', "Vesper'ı aç")}
    if i == 3: return {'label': V('s', 'İndirmeleri durdur'), 'visible': V('b', state['downloading'])}
    if i == 4: return {'type': V('s', 'separator')}
    if i == 5: return {'label': V('s', 'Tamamen kapat')}
    if i == 6: return {'label': V('s', 'Hızlı soru')}
    if i == 7: return {'label': V('s', 'Ekrandan sor')}
    return {}

def click(i, event):
    if event == 'clicked' and i in (2, 3, 5, 6, 7):
        print({2: 'open', 3: 'stop', 5: 'quit', 6: 'ask', 7: 'screen'}[i], flush=True)

def call(con, sender, path, iface, method, args, inv):
    a, out = args.unpack(), None
    if iface == SNI:
        if method == 'Activate': click(2, 'clicked')
    elif method == 'GetLayout':
        kids = [V('(ia{sv}av)', (i, props(i), [])) for i in (1, 2, 6, 7, 3, 4, 5)] if a[0] == 0 else []
        out = V('(u(ia{sv}av))', (revision, (a[0], props(a[0]), kids)))
    elif method == 'GetGroupProperties':
        out = V('(a(ia{sv}))', ([(i, props(i)) for i in (a[0] or range(8))],))
    elif method == 'GetProperty':
        out = V('(v)', (props(a[0]).get(a[1], V('s', '')),))
    elif method == 'Event': click(a[0], a[1])
    elif method == 'EventGroup':
        for e in a[0]: click(e[0], e[1])
        out = V('(ai)', ([],))
    elif method == 'AboutToShow': out = V('(b)', (False,))
    elif method == 'AboutToShowGroup': out = V('(aiai)', ([], []))
    inv.return_value(out)

def get(con, sender, path, iface, name):
    pix = ICONS[state['busy']]
    if iface == DBM:
        return {'Version': V('u', 3), 'TextDirection': V('s', 'ltr'), 'Status': V('s', 'normal'), 'IconThemePath': V('as', [])}[name]
    return {
        'Category': V('s', 'ApplicationStatus'), 'Id': V('s', 'vesper'), 'Title': V('s', 'Vesper'),
        'Status': V('s', 'Active'), 'IconName': V('s', ''), 'IconPixmap': V('a(iiay)', pix),
        'ToolTip': V('(sa(iiay)ss)', ('', [], 'Vesper', state['status'])),
        'ItemIsMenu': V('b', False), 'Menu': V('o', MENU)}[name]

def update(new):
    global revision
    flipped = new['busy'] != state['busy']
    state.update(new)
    revision += 1
    if flipped: bus.emit_signal(None, ITEM, SNI, 'NewIcon', None)
    bus.emit_signal(None, ITEM, SNI, 'NewToolTip', None)
    bus.emit_signal(None, MENU, DBM, 'ItemsPropertiesUpdated', V('(a(ia{sv})a(ias))', ([(i, props(i)) for i in (1, 3)], [])))
    bus.emit_signal(None, MENU, DBM, 'LayoutUpdated', V('(ui)', (revision, 0)))

def read():
    for line in sys.stdin: GLib.idle_add(update, json.loads(line))
    os._exit(0)  # sunucu kapandi

def register(con, name, owner):
    con.call(name, '/StatusNotifierWatcher', name, 'RegisterStatusNotifierItem',
             V('(s)', (con.get_unique_name(),)), None, 0, -1, None, None)

bus = Gio.bus_get_sync(Gio.BusType.SESSION)
node = Gio.DBusNodeInfo.new_for_xml(XML)
bus.register_object(ITEM, node.interfaces[0], call, get, None)
bus.register_object(MENU, node.interfaces[1], call, get, None)
# Masaustu sonradan acilir ya da yeniden baslarsa ikon yeniden eklenir
Gio.bus_watch_name_on_connection(bus, 'org.kde.StatusNotifierWatcher', 0, register, None)
threading.Thread(target=read, daemon=True).start()
GLib.MainLoop().run()
`;
