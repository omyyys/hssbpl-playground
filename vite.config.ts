import { readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/hssbpl-playground/',
  define: {
    __STDLIB__: JSON.stringify(readdirSync('public/std').filter(file => file.endsWith('.sbpl'))),
  },
})
