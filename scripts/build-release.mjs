// Dağıtılabilir paketleri üretir: npm run release [linux] [win] [mac]
// Alıcının Node.js kurmasına gerek yoktur. data/ klasörü (ayarlar, anahtarlar, sohbetler) pakete GİRMEZ.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import * as ResEdit from 'resedit';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'release');
const WORK = path.join(ROOT, 'node_modules', '.cache', 'vesper-release');
const ASSETS = path.join(ROOT, 'scripts', 'assets');
const V = process.version;
if (Number(V.slice(1).split('.')[0]) < 26) throw new Error('Paketleme için Node.js 26 veya üstü gerekli.');
const { version, vesper } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const picked = process.argv.slice(2);
const want = (t) => picked.length === 0 || picked.includes(t);
const run = (bin, args, opts = {}) => execFileSync(bin, args, { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], ...opts });

let sums;
/** Resmî Node çalıştırıcısını indirir ve SHA-256 özetini her seferinde doğrular. */
async function nodeFile(remote, local) {
  sums ||= await fetch(`https://nodejs.org/dist/${V}/SHASUMS256.txt`).then((r) => {
    if (!r.ok) throw new Error(`Node ${V} sağlama listesi alınamadı (HTTP ${r.status})`);
    return r.text();
  });
  const expected = sums.split('\n').find((l) => l.endsWith(`  ${remote}`))?.split(' ')[0];
  if (!expected) throw new Error(`${remote} için sağlama bulunamadı`);
  const file = path.join(WORK, local);
  if (!fs.existsSync(file)) {
    console.log(`  indiriliyor: ${remote}`);
    const res = await fetch(`https://nodejs.org/dist/${V}/${remote}`);
    if (!res.ok) throw new Error(`${remote} indirilemedi (HTTP ${res.status})`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const actual = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (actual !== expected) {
    fs.rmSync(file);
    throw new Error(`${remote} sağlaması tutmuyor, dosya silindi`);
  }
  return file;
}

async function unixNode(target) {
  const name = `node-${V}-${target}`;
  const archive = await nodeFile(`${name}.tar.xz`, `${name}.tar.xz`);
  run('tar', ['-xJf', archive, '-C', WORK, `${name}/bin/node`, `${name}/LICENSE`]);
  return path.join(WORK, name, 'bin', 'node');
}

function fresh(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const listFiles = (dir) =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name));

/** Sunucuyu ve arayüzü Node çalıştırıcısının içine gömer (Node 25.5+ --build-sea). */
function buildSea(executable, output) {
  const config = path.join(WORK, 'sea.json');
  // Yol pakete yazıldığı için görece verilir; yoksa derleyenin kullanıcı adı dışarı çıkar.
  fs.writeFileSync(config, JSON.stringify({
    main: path.basename(bundle),
    executable,
    output,
    disableExperimentalSEAWarning: true,
    assets: Object.fromEntries(listFiles(web).map((f) => [`dist/${path.relative(web, f).split(path.sep).join('/')}`, f]))
  }));
  run(process.execPath, ['--build-sea', config], { cwd: WORK });
}

fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

console.log('1) Arayüz derleniyor');
const web = path.join(WORK, 'dist');
run(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', web, '--emptyOutDir', '--logLevel', 'warn']);

console.log('2) Sunucu tek dosyaya toplanıyor');
const bundle = path.join(WORK, 'server.cjs');
await esbuild.build({
  entryPoints: [path.join(ROOT, 'server/index.js')],
  outfile: bundle,
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  define: { VESPER_PACKAGED: 'true', VESPER_PKG: JSON.stringify({ version, vesper }) },
  logOverride: { 'empty-import-meta': 'silent' }
});

if (want('linux')) {
  console.log('3) Linux paketi');
  const dir = fresh(path.join(WORK, 'Vesper-linux'));
  const bin = path.join(dir, 'vesper');
  buildSea(await unixNode('linux-x64'), bin);
  fs.chmodSync(bin, 0o755);
  fs.copyFileSync(path.join(ASSETS, 'icon.png'), path.join(dir, 'vesper.png'));
  fs.copyFileSync(path.join(ASSETS, 'kur.sh'), path.join(dir, 'kur.sh'));
  fs.chmodSync(path.join(dir, 'kur.sh'), 0o755);
  run('tar', ['-czf', path.join(OUT, `Vesper-${version}-linux-x64.tar.gz`), '-C', WORK, 'Vesper-linux']);
}

if (want('win')) {
  console.log('4) Windows paketi');
  const pe = ResEdit.NtExecutable.from(fs.readFileSync(await nodeFile('win-x64/node.exe', `node-${V}-win-x64.exe`)), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(pe);
  const icon = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(ASSETS, 'icon.ico')));
  const group = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0];
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group?.id ?? 1, group?.lang ?? 1033, icon.icons.map((i) => i.data));
  const info = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  if (info) {
    const [major, minor, patch] = version.split('.').map(Number);
    info.setFileVersion(major, minor, patch, 0, 1033);
    info.setProductVersion(major, minor, patch, 0, 1033);
    info.setStringValues({ lang: 1033, codepage: 1200 }, {
      ProductName: 'Vesper', FileDescription: 'Vesper', CompanyName: '', InternalName: 'Vesper', OriginalFilename: 'Vesper.exe'
    });
    info.outputToResourceEntries(res.entries);
  }
  res.outputResource(pe);
  pe.newHeader.optionalHeader.subsystem = 2; // GUI: arkada siyah konsol penceresi açılmaz
  const base = path.join(WORK, 'node-vesper.exe');
  fs.writeFileSync(base, Buffer.from(pe.generate()));
  buildSea(base, path.join(OUT, 'Vesper.exe'));
}

if (want('mac')) {
  console.log('5) macOS paketleri');
  for (const arch of ['arm64', 'x64']) {
    const dir = fresh(path.join(WORK, `mac-${arch}`));
    const contents = path.join(dir, 'Vesper.app', 'Contents');
    const resources = path.join(contents, 'Resources');
    fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
    fs.mkdirSync(resources, { recursive: true });
    // Apple imzası bozulmasın diye Node olduğu gibi kopyalanır, uygulama yanında durur
    fs.copyFileSync(await unixNode(`darwin-${arch}`), path.join(resources, 'node'));
    fs.chmodSync(path.join(resources, 'node'), 0o755);
    fs.copyFileSync(bundle, path.join(resources, 'server.cjs'));
    fs.cpSync(web, path.join(resources, 'dist'), { recursive: true });
    fs.copyFileSync(path.join(ASSETS, 'icon.icns'), path.join(resources, 'icon.icns'));
    fs.writeFileSync(path.join(contents, 'MacOS', 'vesper'), '#!/bin/sh\nR="$(cd "$(dirname "$0")/../Resources" && pwd)"\nexec "$R/node" "$R/server.cjs"\n', { mode: 0o755 });
    fs.writeFileSync(path.join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Vesper</string>
<key>CFBundleIdentifier</key><string>app.vesper.local</string>
<key>CFBundleExecutable</key><string>vesper</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
<key>LSUIElement</key><true/>
</dict></plist>
`);
    run('tar', ['-czf', path.join(OUT, `Vesper-${version}-mac-${arch === 'arm64' ? 'apple-silicon' : 'intel'}.tar.gz`), '-C', dir, 'Vesper.app']);
  }
}

fs.copyFileSync(path.join(ASSETS, 'OKU-BENI.txt'), path.join(OUT, 'OKU-BENI.txt'));
// Yalnızca indirilen Node arşivleri kalsın; bir sonraki paketleme yeniden indirmesin.
for (const f of fs.readdirSync(WORK)) {
  if (!/^node-v.*(\.tar\.xz|win-x64\.exe)$/.test(f)) fs.rmSync(path.join(WORK, f), { recursive: true, force: true });
}
console.log('\nHazır:');
for (const f of listFiles(OUT)) console.log(`  ${path.relative(ROOT, f)}  ${(fs.statSync(f).size / 1048576).toFixed(1)} MB`);
