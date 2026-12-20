import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig({
  root: 'site',
  publicDir: 'public',
  plugins: [react(), tailwindcss()],
  server: { fs: { allow: [resolve('.')] } },
  build: { outDir: resolve('site-dist'), emptyOutDir: true },
})
