import { existsSync, readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

function standardLibrary(name: string) {
  const dir = 'public/' + name
  if (!existsSync(dir + '/sbpl.wasm') || !existsSync(dir + '/std')) {
    throw new Error(`Missing ${name} assets. Run ./build-wasm.sh before starting Vite.`)
  }
  return readdirSync(dir + '/std').filter(file => file.endsWith('.sbpl'))
}

export default defineConfig({
  base: '/sbpl-playground/',
  define: {
    __STDLIB__: JSON.stringify({
      hssbpl: standardLibrary('hssbpl'),
      sbplsbpl: standardLibrary('sbplsbpl'),
    }),
  },
})
