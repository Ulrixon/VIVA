import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const includeSettingsPreview = process.env.VIVA_EXAM_SETTINGS_PREVIEW === 'true'
const includeStudentExamsPreview = process.env.VIVA_STUDENT_EXAMS_PREVIEW === 'true'
const includeStudentListPreview = process.env.VIVA_STUDENT_LIST_PREVIEW === 'true'
const includeSpeechPreview = process.env.VIVA_SPEECH_CAPTURE_PREVIEW === 'true'
const includeExamBuilderPreview = process.env.VIVA_EXAM_BUILDER_PREVIEW === 'true'
const includeSubmissionVideoPreview = process.env.VIVA_SUBMISSION_VIDEO_PREVIEW === 'true'
// Isolated review entries are included only in explicitly enabled PR artifacts.
const includeSprintReviews = process.env.VIVA_SPRINT5_PREVIEW === 'true'
const sprintReviewInputs = includeSprintReviews ? Object.fromEntries(
  readdirSync(new URL('./previews/sprint5/', import.meta.url), { withFileTypes: true })
    .filter(entry => entry.isDirectory()).map(entry => [
      'sprint5-' + entry.name, fileURLToPath(new URL('./previews/sprint5/' + entry.name + '/index.html', import.meta.url)),
    ]),
) : {}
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
const studentListSamplesPlugin: Plugin = {
  name: 'student-list-mock-samples',
  apply: 'build',
  generateBundle() {
    for (const name of ['valid', 'invalid']) {
      this.emitFile({
        type: 'asset', fileName: `previews/student-list/samples/${name}.csv`,
        source: readFileSync(new URL(`./previews/student-list/samples/${name}.csv`, import.meta.url)),
      })
    }
  },
}
const studentExamsScreenshotPlugin: Plugin = {
  name: 'student-exams-review-screenshots',
  apply: 'build',
  generateBundle() {
    // Synthetic review evidence is opt-in, never copied into main releases.
    for (const name of ['desktop', 'mobile', 'empty', 'error']) {
      this.emitFile({
        type: 'asset', fileName: `previews/student-exams/screenshots/${name}.png`,
        source: readFileSync(new URL(`../docs/previews/student-exams-${name}.png`, import.meta.url)),
      })
    }
  },
}
const speechScreenshotPlugin: Plugin = {
  name: 'speech-capture-review-screenshots',
  apply: 'build',
  generateBundle() {
    // Browser-captured synthetic evidence only; never part of main releases.
    for (const name of ['desktop', 'mobile', 'error']) {
      this.emitFile({
        type: 'asset', fileName: `previews/speech-capture/screenshots/${name}.png`,
        source: readFileSync(new URL(`../docs/previews/speech-capture-${name}.png`, import.meta.url)),
      })
    }
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), ...(includeSettingsPreview ? [reviewScreenshotPlugin] : []),
    ...(includeStudentListPreview ? [studentListSamplesPlugin] : []),
    ...(includeStudentExamsPreview ? [studentExamsScreenshotPlugin] : []),
    ...(includeSpeechPreview ? [speechScreenshotPlugin] : [])],
  build: {
    // Independent review entries. Normal production builds include only the
    // authenticated app, never synthetic preview pages or their providers.
    rolldownOptions: {
      input: includeSprintReviews || includeSettingsPreview || includeStudentExamsPreview || includeStudentListPreview || includeSpeechPreview || includeExamBuilderPreview || includeSubmissionVideoPreview ? {
        ...sprintReviewInputs,
        app: fileURLToPath(new URL('./index.html', import.meta.url)),
        ...(includeSettingsPreview ? { examSettings: fileURLToPath(new URL('./previews/exam-settings/index.html', import.meta.url)) } : {}),
        ...(includeStudentExamsPreview ? { studentExams: fileURLToPath(new URL('./previews/student-exams/index.html', import.meta.url)) } : {}),
        ...(includeStudentListPreview ? { studentList: fileURLToPath(new URL('./previews/student-list/index.html', import.meta.url)) } : {}),
        ...(includeSpeechPreview ? { speechCapture: fileURLToPath(new URL('./previews/speech-capture/index.html', import.meta.url)) } : {}),
        ...(includeExamBuilderPreview ? { examBuilder: fileURLToPath(new URL('./previews/exam-builder/index.html', import.meta.url)) } : {}),
        ...(includeSubmissionVideoPreview ? { submissionVideo: fileURLToPath(new URL('./previews/submission-video/index.html', import.meta.url)) } : {}),
      } : undefined,
    },
  },
})
