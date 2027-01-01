import { createReadStream, existsSync, statSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// The new site lives at /next/ until it does everything the old page does. Models and pictures come from the
// site root. `npm run dev` reads them from public/, and borrows status and sounds from the containers on port 8080.
const rootFiles: Plugin = {
  name: 'root-files',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const name = /^\/([\w-]+\.(glb|png|jpg))(\?|$)/.exec(req.url ?? '')?.[1], file = `public/${name}`
      if (!name || !existsSync(file)) return next()
      res.setHeader('Content-Length', statSync(file).size)
      res.setHeader('Cache-Control', 'no-cache')
      createReadStream(file).pipe(res)
    })
  },
}

export default defineConfig({
  base: '/next/',
  publicDir: false,
  plugins: [tailwindcss(), rootFiles],
  build: { outDir: 'dist/next', emptyOutDir: true, chunkSizeWarningLimit: 1300 },
  server: { proxy: { '^/(data|sounds)/': 'http://localhost:8080' } },
  test: { include: ['src/**/*.test.ts'] },
})
