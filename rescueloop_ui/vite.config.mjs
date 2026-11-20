import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { evidenceMiddleware } from './server/evidence.mjs';

const proxy = { '/api/live/': { target: 'http://127.0.0.1:8000' } };

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'rescueloop-recorded-evidence',
      configureServer(server) { server.middlewares.use(evidenceMiddleware); },
      configurePreviewServer(server) { server.middlewares.use(evidenceMiddleware); },
    },
  ],
  publicDir: false,
  resolve: { preserveSymlinks: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy,
    fs: { allow: ['.'], deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/**'] },
  },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
});
