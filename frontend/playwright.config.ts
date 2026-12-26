import { defineConfig } from '@playwright/test'

/**
 * Browser tests (`pnpm test:e2e`). PostgreSQL must be running; Playwright starts the rest:
 * the API with stand-ins for the AI and the paper catalogues (backend/tests/e2e_server.py), and
 * the production build of this app. Their own ports and database, so `pnpm dev` can stay open.
 */
const API = 'http://localhost:8001'
const WEB = 'http://localhost:5174'
const OUT = 'node_modules/.tmp/e2e' // git-ignored with node_modules

export default defineConfig({
  testDir: 'e2e',
  outputDir: `${OUT}/results`,
  fullyParallel: true,
  // Each worker is another Edge, about 1.5 to 4 GB. With four, a 16 GB computer ran out of
  // memory and sign-up failed (Argon2 couldn't get its 64 MiB).
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: WEB,
    // The Edge that Windows already has, so there is no browser to download.
    channel: 'msedge',
    // Animations fade text in, and half-faded text fails a contrast check.
    contextOptions: { reducedMotion: 'reduce' },
    // `--trace on` records every step of a test when a failure is hard to understand.
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'sign in', testMatch: 'accounts.setup.ts' },
    { name: 'edge', dependencies: ['sign in'] },
  ],
  webServer: [
    { command: 'uv run python -m tests.e2e_server', cwd: '../backend', url: `${API}/api/v1/health`, timeout: 120_000 },
    {
      command: `pnpm exec vite build --outDir ${OUT}/dist --logLevel error && pnpm exec vite preview --outDir ${OUT}/dist --port 5174 --strictPort`,
      env: { VITE_API_BASE_URL: API },
      url: WEB,
      timeout: 120_000,
    },
  ],
})
