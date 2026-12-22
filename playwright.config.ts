import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173/hssbpl-playground/'

export default defineConfig({
  testDir: 'tests',
  use: { baseURL },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --strictPort',
    url: baseURL,
  },
})
