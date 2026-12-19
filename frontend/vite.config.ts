import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Vite configuration.
// - Dev server runs on http://localhost:5173
// - `/api` requests are proxied to the Spring Boot backend on http://localhost:8080
// - Relative asset URLs (base './') let the same build run from the jar root and
//   from the Android WebView's virtual https://appassets.androidplatform.net host.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
    },
  },
})
