import { defineConfig } from 'vite'

const proxy = { '/api': { target: process.env.BRADYS_SCRAPER_API_TARGET || 'http://127.0.0.1:8000' } }
export default defineConfig({
  cacheDir: '.vite-cache',
  server: { host: '127.0.0.1', proxy },
  preview: { host: '127.0.0.1', proxy },
})

