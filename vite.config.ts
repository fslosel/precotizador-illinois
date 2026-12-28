import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Publicado en https://fslosel.github.io/precotizador-illinois/
export default defineConfig({
  base: '/precotizador-illinois/',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
})
