import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Backend: `uv run uvicorn huose.main:app --reload` (port 8000)
    proxy: { '/api': `http://localhost:${process.env.HUOSE_API_PORT ?? '8000'}` },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
})
