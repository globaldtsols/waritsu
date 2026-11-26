import { defineConfig } from '@playwright/test';

const e2eDatabaseUrl = process.env.E2E_DATABASE_URL;
if (!e2eDatabaseUrl) throw new Error('E2E_DATABASE_URL was not configured');

const baseURL = 'http://127.0.0.1:3100';
const serverEnvironment = {
  DATABASE_URL: e2eDatabaseUrl.toString(),
  MOCK_AUTH_ENABLED: 'true',
};

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 12000 },
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    // 環境変数でシステムインストールのChrome等を使用できる（Playwright同梱Chromiumがダウンロードできない環境の回避策）
    ...(process.env.E2E_BROWSER_CHANNEL ? { channel: process.env.E2E_BROWSER_CHANNEL } : {}),
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node --import tsx node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3100',
      url: `${baseURL}/api/v1/dashboard`,
      reuseExistingServer: false,
      timeout: 120000,
      env: serverEnvironment,
    },
    {
      command: 'node --import tsx worker/index.ts',
      url: 'http://127.0.0.1:3101/health',
      reuseExistingServer: false,
      timeout: 30000,
      env: { ...serverEnvironment, WORKER_HEALTH_PORT: '3101' },
    },
  ],
});
