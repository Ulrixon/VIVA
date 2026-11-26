import { createExamSettingsApi, ExamSettingsApiError } from './examSettingsApi'
import type { SavedExamSettings } from './examSettingsApi'
import { dueAtToLocalInput } from './examSettings'
import type { ExamSettingsValue, GraderOption } from './examSettings'

export interface InstructorExamReference {
  examId: string
  courseId: string
  title: string
}
export interface SavedExamReference extends InstructorExamReference {
  updatedAt: string
}

export interface InstructorExamSetupApi {
  listExams(courseId: string, signal?: AbortSignal): Promise<InstructorExamReference[]>
  loadSettings(examId: string, signal?: AbortSignal): Promise<SavedExamSettings>
  loadGraders(examId: string, signal?: AbortSignal): Promise<GraderOption[]>
  saveSettings(examId: string, value: ExamSettingsValue, options: readonly GraderOption[], saved: SavedExamSettings, signal?: AbortSignal): Promise<SavedExamSettings>
}

const ID = /^[1-9][0-9]{0,18}$/
const UNAVAILABLE = 'The saved exam list is unavailable. Try loading again.'

function id(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ID.exec(value)
  return match !== null && match[0] === value && BigInt(value) <= 9223372036854775807n
}

function requireId(value: string): void {
  if (!id(value)) throw new ExamSettingsApiError(422, 'Use a saved course or exam ID as a positive BIGINT string.')
}

function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError')
}

function invalidList(): never {
  throw new ExamSettingsApiError(503, 'The saved exam list response was invalid. Reload before selecting an exam.')
}

function safeText(value: unknown, max: number, multiline = false): value is string {
  if (typeof value !== 'string' || value.length > max * 2 || Array.from(value).length > max) return false
  for (const character of value) {
    const code = character.codePointAt(0)!
    if (multiline && [9, 10, 13].includes(code)) continue
    if (code < 32 || (code >= 127 && code <= 159) || (code >= 0xd800 && code <= 0xdfff)) return false
  }
  return true
}

/** Current instructor identity is checked by the parent-owned fresh-token callback. */
export function createInstructorExamSetupApi(
  baseUrl: string,
  getAccessToken: () => Promise<string | null>,
  fetcher: typeof fetch = fetch,
): InstructorExamSetupApi {
  const settings = createExamSettingsApi(baseUrl, fetcher)
  const origin = new URL(baseUrl).origin

  async function token(signal?: AbortSignal): Promise<string> {
    cancelled(signal)
    let result: string | null
    try { result = await getAccessToken() } catch {
      cancelled(signal)
      throw new ExamSettingsApiError(401, 'Your session could not be verified. Sign in again before loading or saving exam setup.')
    }
    cancelled(signal)
    const match = typeof result === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.exec(result)
    if (!match || match[0] !== result) throw new ExamSettingsApiError(401, 'Sign in before loading or saving exam setup.')
    return result as string
  }

  return {
    async listExams(courseId, signal) {
      requireId(courseId)
      const bearer = await token(signal)
      let response: Response
      try {
        response = await fetcher(`${origin}/exams?course_id=${courseId}`, {
          method: 'GET', headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json' },
          credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
        })
      } catch {
        cancelled(signal)
        throw new ExamSettingsApiError(503, UNAVAILABLE)
      }
      cancelled(signal)
      if (response.redirected || response.type === 'opaqueredirect' || response.status !== 200) {
        const messages: Record<number, string> = {
          401: 'Your session has expired or your account is inactive. Sign in again.',
          403: 'You do not have permission to view exams for this course.',
          404: 'This course no longer exists.',
        }
        throw new ExamSettingsApiError(response.status, messages[response.status] ?? UNAVAILABLE)
      }
      let value: unknown
      try { value = await response.json() } catch { cancelled(signal); return invalidList() }
      cancelled(signal)
      if (!Array.isArray(value) || value.length > 1000) return invalidList()
      const ids = new Set<string>()
      const references = value.map((item: unknown) => {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) return invalidList()
        const row = item as Record<string, unknown>
        const fields = ['exam_id', 'course_id', 'title', 'instructions', 'due_at', 'is_published']
        if (Object.keys(row).length !== fields.length || Object.keys(row).some((key) => !fields.includes(key)) ||
            !id(row.exam_id) || row.course_id !== courseId || ids.has(row.exam_id) ||
            !safeText(row.title, 255) || !row.title.trim() || typeof row.is_published !== 'boolean' ||
            (row.instructions !== null && !safeText(row.instructions, 10000, true)) ||
            (row.due_at !== null && (typeof row.due_at !== 'string' || row.due_at !== row.due_at.trim()))) return invalidList()
        try { dueAtToLocalInput(row.due_at as string | null) } catch { return invalidList() }
        ids.add(row.exam_id)
        return { examId: row.exam_id, courseId, title: row.title.trim() }
      })
      cancelled(signal)
      return references
    },
    async loadSettings(examId, signal) {
      requireId(examId)
      return settings.load(examId, await token(signal), signal)
    },
    async loadGraders(examId, signal) {
      requireId(examId)
      return settings.graders(examId, await token(signal), signal)
    },
    async saveSettings(examId, value, options, saved, signal) {
      requireId(examId)
      // Capture the exact submitted draft before awaiting a session lookup.
      // Later edits cannot silently change the target or grader assignments.
      let capturedValue: ExamSettingsValue
      let capturedOptions: GraderOption[]
      let capturedSaved: SavedExamSettings
      try {
        capturedValue = { ...value, graderIds: [...value.graderIds] }
        capturedOptions = options.map((option) => ({ ...option }))
        capturedSaved = { ...saved, graderIds: [...saved.graderIds] }
      } catch {
        throw new ExamSettingsApiError(422, 'Reload this exam and check the settings before saving.')
      }
      return settings.save(examId, await token(signal), capturedValue, capturedOptions, capturedSaved, signal)
    },
  }
}
