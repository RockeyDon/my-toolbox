import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: 'frontend',
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./frontend/src', import.meta.url)) } },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    target: 'safari14',
    rollupOptions: { output: { manualChunks: (id) => /node_modules\/(?:@codemirror|@lezer|codemirror)\//.test(id) ? 'editor' : undefined } },
  },
  test: { root: '.', include: ['tests/unit/frontend/**/*.test.ts'] },
});
