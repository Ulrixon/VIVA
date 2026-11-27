// Settings for the end-to-end run. Passwords come from the environment only
// (a Git-ignored e2e/.env locally, GitHub Actions secrets in CI); never commit them.

function required(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is not set. Copy e2e/.env.example to e2e/.env and fill it in.`)
  return value
}

function minutes(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number of minutes.`)
  return value * 60_000
}

export const BASE_URL = process.env.E2E_BASE_URL?.trim() || 'https://viva-dev.pages.dev'
export const API_URL = process.env.E2E_API_URL?.trim() || 'https://viva-dev-api.cchengshun.workers.dev'

export const env = {
  get instructor() { return { email: required('E2E_INSTRUCTOR_EMAIL'), password: required('E2E_INSTRUCTOR_PASSWORD') } },
  get student() { return { email: required('E2E_STUDENT_EMAIL').toLowerCase(), password: required('E2E_STUDENT_PASSWORD') } },
  /** Text that appears in the E2E course's label, e.g. "E2E 100". The instructor must teach this course. */
  get course() { return required('E2E_COURSE') },
  /** How long to wait for the WhisperX worker to finish (default 15 minutes). */
  get transcriptTimeout() { return minutes('E2E_TRANSCRIPT_TIMEOUT_MIN', 15) },
}
