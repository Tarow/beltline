import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const SYNC_PORT = 4174;
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } };
const phone = devices['Pixel 7'];
/** Those that need no server. */
const PLAIN = [
  'move.spec.ts',
  'navigation.spec.ts',
  'overlays.spec.ts',
  'planner.spec.ts',
  'save.spec.ts',
  'width.spec.ts',
  'worlds.spec.ts',
];
const reuseExistingServer = !process.env.CI;

/** Runs against the built app, the way people get it: once as plain files, and once with its server. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${PORT}/`, trace: 'retain-on-failure', actionTimeout: 10_000 },
  projects: [
    { name: 'desktop', testMatch: PLAIN, use: desktop },
    { name: 'phone', testMatch: PLAIN, use: phone },
    { name: 'shared', testMatch: 'shared.spec.ts', use: { ...desktop, baseURL: `http://localhost:${SYNC_PORT}/` } },
    { name: 'shared-phone', testMatch: 'shared.spec.ts', use: { ...phone, baseURL: `http://localhost:${SYNC_PORT}/` } },
  ],
  webServer: [
    {
      command: `npm run build:static && npm run preview -- --port ${PORT} --strictPort`,
      port: PORT,
      reuseExistingServer,
    },
    {
      command: 'npm run build:sync && npm start',
      env: {
        PORT: String(SYNC_PORT),
        SHARE_PASSWORD: 'only for tests',
        DATA_DIR: mkdtempSync(join(tmpdir(), 'planner-')),
      },
      port: SYNC_PORT,
      reuseExistingServer,
    },
  ],
});
