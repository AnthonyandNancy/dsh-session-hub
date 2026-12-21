import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 120000,
  expect: { timeout: 10000 },
  use: {
    headless: true,
    viewport: { width: 1280, height: 820 },
    locale: 'zh-CN',
  },
})
