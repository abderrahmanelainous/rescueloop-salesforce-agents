import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5173';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 25_000,
  use: {
    baseURL,
    launchOptions: process.env.RESCUELOOP_CHROME ? { executablePath: process.env.RESCUELOOP_CHROME } : {},
  },
  webServer: {
    command: 'npm start',
    url: baseURL,
    reuseExistingServer: true,
  },
});
