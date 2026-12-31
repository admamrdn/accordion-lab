import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev`      -> HTTPS with a self-signed cert, exposed on your LAN (needed for phone sensors)
// `npm run dev:http` -> plain HTTP (fine for desktop testing on localhost)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'http' ? [] : [basicSsl()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  // Two pages: the instrument (phone) and the Strum Camera (laptop webcam).
  build: { rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), camera: resolve(import.meta.dirname, 'camera.html') } } },
}));
