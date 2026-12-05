import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  workers: 2,
  reporter: [['list']],
  use: {
    // Permite correr la suite con un Chromium ya instalado (p. ej. OFDM_BROWSER_CHANNEL=msedge).
    channel: process.env.OFDM_BROWSER_CHANNEL || undefined,
    baseURL: 'http://127.0.0.1:4173/otras-formas-de-mirar/',
    timezoneId: 'America/Buenos_Aires',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'Android estrecho simulado', use: { ...devices['Galaxy S9+'], viewport: { width: 320, height: 640 }, defaultBrowserType: 'chromium' } },
    { name: 'Android Pixel simulado', use: { ...devices['Pixel 7'] } },
    { name: 'Chromium escritorio', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'node tools/serve.mjs',
    url: 'http://127.0.0.1:4173/otras-formas-de-mirar/',
    reuseExistingServer: false,
  },
});
