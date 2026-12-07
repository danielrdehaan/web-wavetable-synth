import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The app lives in app/; web/ (the WASM engine, its worklet and client, fonts, the plain demo page, the
// built manual) is served as-is at the site root. Two pages: the synth (/) and its manual (/manual/).
export default defineConfig({
  root: 'app',
  publicDir: '../web',
  plugins: [react()],
  // The built manual (web/manual/manual.json) is fetched fresh by its page: rebuilding it needn't reload every open page.
  server: { port: 5291, strictPort: true, watch: { ignored: ['**/web/manual/**'] } },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'app/index.html'), manual: resolve(import.meta.dirname, 'app/manual/index.html') } },
  },
})
