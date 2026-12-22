import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import express from 'express';
import { IS_PACKAGED, ROOT_DIR } from './store.js';

const NO_BUILD = 'Arayüz henüz derlenmemiş. `npm run build` çalıştırın.';

/** Tek dosyalık sürümde arayüz çalıştırılabilir dosyanın içine gömülüdür. */
function embeddedAssets() {
  if (!IS_PACKAGED) return null;
  const sea = createRequire(process.execPath)('node:sea');
  return sea.isSea() ? sea : null;
}

export function serveFrontend(app) {
  const isApi = (p) => p.startsWith('/api/') || p.startsWith('/outputs/');
  const sea = embeddedAssets();
  if (sea) {
    app.get('/{*splat}', (req, res, next) => {
      if (isApi(req.path)) return next();
      const send = (key) => res.type(path.extname(key)).send(Buffer.from(sea.getRawAsset(key)));
      try {
        send(`dist${req.path === '/' ? '/index.html' : decodeURIComponent(req.path)}`);
      } catch {
        send('dist/index.html');
      }
    });
    return;
  }
  const dist = process.env.VESPER_DIST || path.join(ROOT_DIR, 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (req, res, next) => {
    if (isApi(req.path)) return next();
    const index = path.join(dist, 'index.html');
    if (fs.existsSync(index)) res.sendFile(index);
    else res.status(503).send(NO_BUILD);
  });
}
