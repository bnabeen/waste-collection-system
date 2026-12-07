import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// /api goes to the SafaiRoute backend (backend/, port 4000) so the session cookie is same-origin.
const apiTarget = process.env.API_URL ?? 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': apiTarget } },
});
