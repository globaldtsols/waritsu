import { defineConfig } from '@playwright/test';

const e2eDatabaseUrl = process.env.E2E_DATABASE_URL;
if (!e2eDatabaseUrl) throw new Error('E2E_DATABASE_URL was not configured');

const baseURL = 'http://127.0.0.1:3100';
// Issue #48: E2E 用の OIDC 連携設定（偽 IdP は scripts/fake-oidc-server.ts が 3200 で提供する）。
// next dev は route handler の request.url を localhost 正規化するため、Origin からの導出
// redirect_uri が baseURL のホス (127.0.0.1) とずれる。コールバックで flow Cookie が
// 送信されないため、E2E では明示的に redirect_uri を指定する（本番でも明示設定を推奨）。
const oidcServerEnvironment = {
  DATABASE_URL: e2eDatabaseUrl.toString(),
  MOCK_AUTH_ENABLED: 'true',
  // テスト専用固定値。実環境の秘密値ではない（CI の .env.local にも無いためここで供給する）。
  AGENTSTACK_SESSION_SECRET: 'e2e-only-session-secret-0123456789abcdef0123456789abcdef',
  AGENTSTACK_OIDC_ISSUER: 'http://127.0.0.1:3200',
  AGENTSTACK_OIDC_CLIENT_ID: 'agentstack-e2e',
  AGENTSTACK_OIDC_REDIRECT_URI: `${baseURL}/api/v1/auth/oidc/callback`,
};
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
      env: oidcServerEnvironment,
    },
    {
      command: 'node --import tsx scripts/fake-oidc-server.ts',
      url: 'http://127.0.0.1:3200/.well-known/openid-configuration',
      reuseExistingServer: false,
      timeout: 30000,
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
