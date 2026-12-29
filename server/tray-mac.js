// Mac menü çubuğu ikonu. Mac'in kendi betik dili (osascript) çizer, ayrı bir program indirilmez.
// Betik boru okuyamadığı için durumu sunucunun ona verdiği dosyadan izler; sunucu kapanınca (boru kopunca) kendini kapatır.
import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { spawn } from 'node:child_process';
import { DATA_DIR } from './store.js';

export function spawnMacTray() {
  const file = path.join(DATA_DIR, 'vesper-ikon.json');
  fs.writeFileSync(file, '{}');
  const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SOURCE, file, String(process.pid)], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.on('exit', () => fs.rmSync(file, { force: true }));
  // Öteki sistemlerle aynı kullanılsın: yazılan son satır dosyaya geçer
  child.stdin = new Writable({
    write(chunk, _enc, done) {
      fs.writeFile(file, String(chunk).trim().split('\n').pop(), done);
    }
  });
  return child;
}

const SOURCE = String.raw`
ObjC.import('Cocoa');
ObjC.import('signal');
ObjC.import('stdlib');
function run(argv) {
  const [file, server] = argv;
  const say = (word) => $.NSFileHandle.fileHandleWithStandardOutput.writeData($(word + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const item = $.NSStatusBar.systemStatusBar.statusItemWithLength($.NSVariableStatusItemLength);
  const menu = $.NSMenu.alloc.init;
  menu.autoenablesItems = false;
  const words = {};
  let last = '';

  function look() {
    if ($.kill(Number(server), 0) !== 0) return $.exit(0);
    const text = ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError($(file), $.NSUTF8StringEncoding, null)) || '';
    if (!text || text === last) return;
    let now;
    try { now = JSON.parse(last = text); } catch (e) { return; }
    status.title = $(now.status || 'Vesper');
    stop.hidden = !now.downloading;
    item.button.title = $(now.busy ? 'V•' : 'V');
  }
  ObjC.registerSubclass({
    name: 'VesperMenu',
    methods: {
      'click:': { types: ['void', ['id']], implementation: (sender) => say(words[ObjC.unwrap(sender.title)]) },
      'look:': { types: ['void', ['id']], implementation: look }
    }
  });
  const target = $.VesperMenu.alloc.init;
  function add(title, word) {
    const row = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent($(title), word ? 'click:' : null, $(''));
    if (word) { row.target = target; words[title] = word; }
    row.enabled = Boolean(word);
    menu.addItem(row);
    return row;
  }
  const status = add('Vesper');
  add("Vesper'ı aç", 'open');
  add('Hızlı soru', 'ask');
  add('Ekrandan sor', 'screen');
  const stop = add('İndirmeleri durdur', 'stop');
  stop.hidden = true;
  menu.addItem($.NSMenuItem.separatorItem);
  add('Tamamen kapat', 'quit');
  item.button.title = $('V');
  item.menu = menu;
  $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(2, target, 'look:', null, true);
  say('ready');
  app.run;
}
`;
