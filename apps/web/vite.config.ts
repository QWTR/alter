import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

// Dev: `npm run dev -w @alter/web` with Alter core running on :7420.
// the extension slot: empty in the standard build; ALTTER_PRIVATE=1 plugs in src/private (never published)
const priv = process.env.ALTTER_PRIVATE === '1' && existsSync(new URL('./src/private/index.tsx', import.meta.url));
const ext = new URL(priv ? './src/private/index.tsx' : './src/ext-none.tsx', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@ext': ext } },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:7420', changeOrigin: false }, '/preview': { target: 'http://localhost:7420' }, '/_alter': { target: 'http://localhost:7420' } },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
});
