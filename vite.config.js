import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Відносні шляхи: сайт працюватиме за адресою
  // https://<логін>.github.io/<будь-яка-назва-репозиторію>/
  base: './',
})
