import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

// The case brain serves the built twin at /twin/ on its own origin. In development Vite forwards /api to the
// case brain (CASE_BRAIN_URL, default http://127.0.0.1:8000), so the browser still talks to one origin.
const brain = process.env.CASE_BRAIN_URL ?? 'http://127.0.0.1:8000';

export default defineConfig({
  base: '/twin/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, '.') },
  },
  server: {
    proxy: { '/api': { target: brain, changeOrigin: true } },
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
  },
});
