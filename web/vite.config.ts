import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

// The new site lives at /next/ until it does everything the old page does. Models, sounds and status
// come from the site root, so `npm run dev` borrows them from the containers on port 8080.
export default defineConfig({
  base: '/next/',
  publicDir: false,
  plugins: [tailwindcss()],
  build: { outDir: 'dist/next', emptyOutDir: true, chunkSizeWarningLimit: 1300 },
  server: { proxy: { '^/(?!next/)': 'http://localhost:8080' } },
  test: { include: ['src/**/*.test.ts'] },
})
