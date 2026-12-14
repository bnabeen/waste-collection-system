import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Fixed ports (see CLAUDE.md "Ports"): the portal is always 5173 and the API always 4000, so the backend's
// CORS_ORIGIN and the mobile app keep working. strictPort: fail if 5173 is taken instead of moving.
// /api goes to the SafaiRoute backend (backend/, port 4000) so the session cookie is same-origin.
const apiTarget = process.env.API_URL ?? 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': apiTarget } },
  preview: { port: 5173, strictPort: true },
});
