import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
// @ts-expect-error tür bildirimi olmayan yerel eklenti
import i18nPlugin, { loadDict } from './scripts/i18n-plugin.mjs';

export default defineConfig({
  // Arayüz metinleri sözlükten (src/i18n/en.json) çevrilebilir hale getirilir
  plugins: [react({ babel: { plugins: [[i18nPlugin, { dict: loadDict() }]] } }), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4321',
      '/outputs': 'http://127.0.0.1:4321',
      '/preview': 'http://127.0.0.1:4321'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
