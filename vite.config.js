import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Shown in Settings so it's clear which build is running (an old installed
  // desktop build caused the Oct 2026 Supabase overrun unnoticed).
  define: {
    __JARVIS_BUILD__: JSON.stringify(new Date().toISOString()),
  },
  // The desktop app (src-tauri/tauri.conf.json devUrl) expects exactly :5173.
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  clearScreen: false,
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: [],
    pool: 'vmThreads',
  },
})
