// SPDX-License-Identifier: GPL-3.0-or-later
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Dependencies only workers import: the dev server does not scan workers, and
  // finding one late re-optimizes and reloads every open page (e2e: random failures).
  // CodeMirror: reached through lazy windows only, pre-bundled the same way.
  optimizeDeps: {
    include: [
      'saxes',
      'codemirror',
      '@codemirror/lang-javascript',
      '@codemirror/state',
      '@codemirror/view',
      // Hosted raster tiles (map/cog.worker.ts).
      'geotiff',
      '@fxi/zartigl/engine',
      // 4D cube views and their widgets, loaded lazily (zartigl/runtime.ts, components/line-chart.tsx).
      '@fxi/zartigl',
      '@fxi/zartigl/catalog',
      'd3-scale',
      'd3-shape',
    ],
  },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  // Login and roles on the app origin, as nginx does in the stack
  // (docs/auth.md): /api/auth, /api/projects and /api/search only. MAPX_API_PROXY: the API
  // it reaches (default: the stack API).
  server: {
    proxy: {
      // Map assets proxy (/s3) for local Vite dev without Docker nginx.
      '^/s3([/?]|$)': {
        target: process.env.MAPX_API_PROXY ?? 'http://api.mapx.rs',
        changeOrigin: true,
      },
      // A key starting with ^ is a regular expression (Vite).
      '^/api/(auth|projects|search|users|epsg)([/?]|$)': {
        target: process.env.MAPX_API_PROXY ?? 'http://api.mapx.rs',
        changeOrigin: true,
        ws: true,
        rewrite: (p: string) => p.replace(/^\/api/, ''),
        configure: (proxy) => {
          const ignoreClosed = (err: NodeJS.ErrnoException) => {
            if (err.code === 'EPIPE' || err.code === 'ECONNRESET') return;
          };
          proxy.on('error', ignoreClosed);
          proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
            socket.on('error', ignoreClosed);
          });
        },
      },
    },
  },
  build: {
    // The lazy map chunk is MapLibre itself (~1.1 MB, ~300 kB gzip); the
    // entry chunk stays far below this.
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // The MapLibre worker ships as .mjs; servers that only map .js to a
        // JavaScript type (nginx's default mime.types) would make the browser
        // refuse the module worker. Emit it as .js.
        assetFileNames: (asset) =>
          asset.names.some((n) => n.endsWith('.mjs'))
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    // Playwright specs run with `npm run e2e`, not vitest.
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
