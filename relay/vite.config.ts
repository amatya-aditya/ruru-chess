/** Friend's page (web/) → dist/, served by the Worker. Pieces and sounds from KnightBase's public/. */
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here('./web'),
  base: '/',
  publicDir: here('../public'),
  plugins: [react()],
  resolve: {
    // '../store.ts' in src/web/* (the board) → web/appStore.ts, without the app's /api/events connection
    alias: [{ find: /^\.\.\/store\.ts$/, replacement: here('./web/appStore.ts') }],
  },
  build: {
    outDir: here('./dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    // licenses of all bundled libraries; displayed at /licenses (web/licenses.tsx)
    license: { fileName: 'libraries.txt' },
  },
});
