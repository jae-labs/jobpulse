import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const origin = 'http://127.0.0.1:4181';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.pw.ts',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,
    viewport: { width: 390, height: 760 },
    reducedMotion: 'reduce',
    locale: 'en-US',
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'pnpm exec vite --host 127.0.0.1 --port 4181 --strictPort',
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: origin + '/tests/browser/fixtures/opportunity-inspector/',
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_PUBLISHABLE_KEY: '',
      VITE_SUPABASE_ANON_KEY: '',
    },
  },
});
