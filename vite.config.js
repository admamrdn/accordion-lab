import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev`      -> HTTPS with a self-signed cert, exposed on your LAN (needed for phone sensors)
// `npm run dev:http` -> plain HTTP (fine for desktop testing on localhost)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'http' ? [] : [basicSsl()],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
}));
