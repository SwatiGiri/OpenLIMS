import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'design-dist',
    assetsInlineLimit: 1000000,
    rollupOptions: { input: 'prototypes.html' },
  },
})
