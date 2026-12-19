import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Puerto fijo propio: el 5173 (el de Vite por defecto) lo usa Eventos.
  // strictPort: si el 5180 está ocupado, avisa en vez de saltar a otro puerto y confundir.
  server: { port: 5180, strictPort: true },
  preview: { port: 5180, strictPort: true },
})
