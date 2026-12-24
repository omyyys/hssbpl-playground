import { existsSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

const publicDir = 'public/sbplsbpl'
if (!existsSync(publicDir + '/sbpl.wasm') || !existsSync(publicDir + '/std/stdio.sbpl')) {
  throw new Error('Missing sbplsbpl assets. Run ./build-wasm.sh before starting Vite.')
}

const library = readdirSync(publicDir + '/std', { recursive: true, encoding: 'utf8' })
  .filter(path => path.endsWith('.sbpl'))

export default defineConfig({
  base: '/sbpl-playground/',
  publicDir,
  define: { __STDLIB__: JSON.stringify(library) },
})
