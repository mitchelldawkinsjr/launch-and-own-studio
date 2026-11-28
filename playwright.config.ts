import { defineConfig } from '@playwright/test';

const port = Number(process.env.PORT ?? 3011);
const baseURL = process.env.BASE_URL ?? `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  use: {
    baseURL,
    headless: true,
  },
  webServer: {
    command: 'npm start',
    url: `${baseURL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: '/tmp/laos-e2e-pw',
      OBS_MOCK: 'true',
    },
  },
});
