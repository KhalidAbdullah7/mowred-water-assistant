import { defineConfig } from '@playwright/test';

const url = 'http://127.0.0.1:4173/mowred-water-assistant/';
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.mjs',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: url, browserName: 'chromium', reducedMotion: 'reduce' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
  webServer: { command: 'node scripts/serve.mjs 4173', url, reuseExistingServer: false },
});
