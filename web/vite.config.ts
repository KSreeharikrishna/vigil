import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API server runs on :8000. In development Vite proxies /api and /ws to it so the
// browser sees one origin (cookies, websockets and camera permissions all just work).
const api = process.env.VIGIL_API ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    allowedHosts: true,
    proxy: {
      '/api': { target: api, changeOrigin: false },
      '/ws': { target: api, ws: true, changeOrigin: false },
    },
  },
  build: { chunkSizeWarningLimit: 2000 },
})
