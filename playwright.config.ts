import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  // A test that passes only on a second try hides a real fault.
  retries: 0,
  workers: process.env['CI'] ? 1 : undefined,
  // In CI: annotations on the failing lines and one log line per test, so a failure is named
  // in the run log; the HTML report is the uploaded artifact.
  reporter: process.env['CI']
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ],
  webServer: {
    command: 'npm run preview -- --no-port-switching',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env['CI']
  }
})
