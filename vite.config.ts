import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // относительные пути, чтобы собранная игра открывалась из файла внутри Electron
  base: './',
  plugins: [vue(), tailwindcss()],
  server: { port: 5173, strictPort: true },
})
