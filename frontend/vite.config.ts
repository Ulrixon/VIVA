import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const includeSettingsPreview = process.env.VIVA_EXAM_SETTINGS_PREVIEW === 'true'
const reviewScreenshotPlugin: Plugin = {
  name: 'exam-settings-review-screenshots',
  apply: 'build',
  generateBundle() {
    // Publish synthetic UI evidence only with the review artifact. Keeping
    // screenshots outside public/ excludes them from ordinary main builds.
    for (const name of ['desktop', 'mobile', 'errors']) {
      this.emitFile({
        type: 'asset', fileName: `previews/exam-settings/screenshots/${name}.png`,
        source: readFileSync(new URL(`../docs/previews/exam-settings-${name}.png`, import.meta.url)),
      })
    }
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), ...(includeSettingsPreview ? [reviewScreenshotPlugin] : [])],
  build: {
    // Review/demo entry only. Normal production builds keep the login/app
    // entry unchanged and never emit the mock settings preview or its chunks.
    rolldownOptions: {
      input: includeSettingsPreview ? {
        app: fileURLToPath(new URL('./index.html', import.meta.url)),
        examSettings: fileURLToPath(new URL('./previews/exam-settings/index.html', import.meta.url)),
      } : undefined,
    },
  },
})
