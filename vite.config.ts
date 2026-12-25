import { existsSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

const publicDir = 'public/sbplsbpl'
if (['sbpl.wasm', 'compiler.wasm', 'std/stdio.sbpl'].some(path => !existsSync(publicDir + '/' + path))) {
  throw new Error('Missing sbplsbpl assets. Run ./build-wasm.sh before starting Vite.')
}

const library = readdirSync(publicDir + '/std', { recursive: true, encoding: 'utf8' })
  .filter(path => path.endsWith('.sbpl'))

export default defineConfig({
  base: '/sbpl-playground/',
  publicDir,
  worker: { format: 'es' },
  define: { __STDLIB__: JSON.stringify(library) },
})
