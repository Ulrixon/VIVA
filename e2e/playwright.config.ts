import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

// Local runs read a Git-ignored e2e/.env; CI passes the same names as secrets.
try { process.loadEnvFile(fileURLToPath(new URL('./.env', import.meta.url))) } catch { /* no .env: use the environment */ }

const { BASE_URL } = await import('./support/env')

// The spoken answer the fake microphone plays while the student records (synthetic text-to-speech).
const ANSWER_AUDIO = fileURLToPath(new URL('./fixtures/answer.wav', import.meta.url))

export default defineConfig({
  testDir: './tests',
  // One long scenario against shared hosted services: never run it in parallel or retry it blindly.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Transcription on the CS Launch worker dominates the run time.
  timeout: 30 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    screenshot: 'only-on-failure',
    // A trace records typed passwords and bearer tokens: local debugging only (E2E_TRACE=1), never in CI.
    trace: process.env.E2E_TRACE === '1' && !process.env.CI ? 'retain-on-failure' : 'off',
    video: 'retain-on-failure',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
  },
  projects: [{
    name: 'chromium',
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1366, height: 900 },
      permissions: ['camera', 'microphone'],
      launchOptions: {
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          `--use-file-for-fake-audio-capture=${ANSWER_AUDIO}`,
        ],
      },
    },
  }],
})
