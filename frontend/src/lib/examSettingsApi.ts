import { examSettingsToPayload, dueAtToLocalInput, examTimestampMicros, settingsMatchPayload } from './examSettings'
import type { ExamSettingsSnapshot, ExamSettingsValue, GraderOption } from './examSettings'

export interface SavedExamSettings extends ExamSettingsSnapshot {
  examId: string
  courseId: string
  updatedAt: string
}

export class ExamSettingsApiError extends Error {
  readonly status: number
  readonly outcome: 'rejected' | 'unknown'
  constructor(status: number, message: string, outcome: 'rejected' | 'unknown' = 'rejected') {
    super(message)
    this.name = 'ExamSettingsApiError'
    this.status = status
    this.outcome = outcome
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID = /^[1-9][0-9]{0,18}$/
const UNKNOWN_SAVE = 'The save result is unknown. Check the latest settings before retrying.'

function id(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ID.exec(value)
  return match !== null && match[0] === value && BigInt(value) <= 9223372036854775807n
}

function uuid(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = UUID.exec(value)
  return match !== null && match[0] === value
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && own.every((key) => keys.includes(key))
}

function safeLabel(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 510 || Array.from(value).length > 255) return false
  for (const character of value) {
    const code = character.codePointAt(0)!
    if (code < 32 || (code >= 127 && code <= 159) || (code >= 0xd800 && code <= 0xdfff)) return false
  }
  return true
}

function timestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value !== value.trim()) return false
  try { dueAtToLocalInput(value); return true } catch { return false }
}

function cancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError')
}

function unknownSave(status = 503): never {
  throw new ExamSettingsApiError(status, UNKNOWN_SAVE, 'unknown')
}

function invalidResponse(write = false): never {
  if (write) return unknownSave()
  throw new ExamSettingsApiError(503, 'The saved settings could not be verified. Try checking again.')
}

function snapshot(value: unknown, examId: string, write = false): SavedExamSettings {
  if (!record(value) || !exactKeys(value, ['exam_id', 'course_id', 'due_at', 'is_published', 'grader_ids', 'updated_at']) ||
      !id(value.exam_id) || value.exam_id !== examId || !id(value.course_id) ||
      typeof value.is_published !== 'boolean' || !Array.isArray(value.grader_ids) || value.grader_ids.length > 1000 ||
      value.grader_ids.some((item) => !uuid(item)) || !timestamp(value.updated_at) ||
      (value.due_at !== null && !timestamp(value.due_at))) return invalidResponse(write)
  const graderIds = (value.grader_ids as string[]).map((item) => item.toLowerCase())
  if (new Set(graderIds).size !== graderIds.length) return invalidResponse(write)
  return {
    examId: value.exam_id, courseId: value.course_id,
    dueAt: value.due_at as string | null, isPublished: value.is_published,
    graderIds, updatedAt: value.updated_at,
  }
}

/** Parent-owned adapter: never stores credentials, edits Builder state, or retries writes. */
export function createExamSettingsApi(baseUrl: string, fetcher: typeof fetch = fetch) {
  let base: URL
  try {
    const match = typeof baseUrl === 'string' && /^(https?):\/\/([^/?#\\\s]+)\/?$/i.exec(baseUrl)
    if (!match || match[0] !== baseUrl || /[\p{Cc}\s]/u.test(baseUrl) || match[2].includes('@')) throw new Error()
    base = new URL(baseUrl)
    if (base.username || base.password || base.search || base.hash || base.pathname !== '/' ||
        (base.protocol !== 'https:' && !(base.protocol === 'http:' && /^(localhost|127\.0\.0\.1)(:[0-9]+)?$/i.test(match[2])))) throw new Error()
  } catch {
    throw new Error('Use an HTTPS API origin, or localhost/127.0.0.1 for development.')
  }

  async function request(path: string, token: string, method: 'GET' | 'PUT', body?: unknown, signal?: AbortSignal) {
    cancelled(signal)
    const bearer = typeof token === 'string' && /^[A-Za-z0-9._~+/-]+=*$/.exec(token)
    if (!bearer || bearer[0] !== token) throw new ExamSettingsApiError(401, 'Sign in before loading or saving exam settings.')
    const write = method === 'PUT'
    const payload = body === undefined ? undefined : JSON.stringify(body)
    let response: Response
    try {
      response = await fetcher(`${base.origin}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: payload, signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
      })
    } catch {
      if (write) return unknownSave()
      cancelled(signal)
      throw new ExamSettingsApiError(503, 'The settings service is unavailable. Try loading again.')
    }
    if (signal?.aborted) { if (write) return unknownSave(); cancelled(signal) }
    if (response.redirected || response.type === 'opaqueredirect') return invalidResponse(write)
    if (response.status !== 200) {
      // Only an explicit non-timeout 4xx proves this write was rejected.
      if (write && (response.status < 400 || response.status >= 500 || response.status === 408)) return unknownSave(response.status)
      const messages: Record<number, string> = {
        401: 'Your session has expired or your account is inactive. Sign in again.',
        403: 'You do not have permission to change this exam.',
        404: 'This exam no longer exists.',
        409: 'This exam has a newer version. Check its saved settings before saving again.',
        422: 'A setting or grader assignment was rejected. Reload the eligible graders.',
      }
      throw new ExamSettingsApiError(response.status, messages[response.status] ?? 'The settings service is unavailable. Keep your edits and reload before retrying.')
    }
    let result: unknown
    try { result = await response.json() } catch {
      if (write) return unknownSave()
      cancelled(signal)
      return invalidResponse()
    }
    if (signal?.aborted) { if (write) return unknownSave(); cancelled(signal) }
    return result
  }

  function examPath(examId: string) {
    if (!id(examId)) throw new ExamSettingsApiError(422, 'Use the saved exam ID as a positive BIGINT string.')
    return `/exams/${examId}`
  }

  return {
    async load(examId: string, token: string, signal?: AbortSignal): Promise<SavedExamSettings> {
      return snapshot(await request(`${examPath(examId)}/settings`, token, 'GET', undefined, signal), examId)
    },
    async graders(examId: string, token: string, signal?: AbortSignal): Promise<GraderOption[]> {
      const result = await request(`${examPath(examId)}/graders`, token, 'GET', undefined, signal)
      if (!Array.isArray(result) || result.length > 1000) return invalidResponse()
      const options = result.map((item) => {
        if (!record(item) || !exactKeys(item, ['id', 'label', 'course_role']) || !uuid(item.id) ||
            !safeLabel(item.label) || !['instructor', 'ta'].includes(item.course_role as string)) return invalidResponse()
        return { id: item.id.toLowerCase(), label: item.label.trim(), courseRole: item.course_role as 'instructor' | 'ta' }
      })
      if (new Set(options.map((item) => item.id)).size !== options.length) return invalidResponse()
      return options
    },
    async save(examId: string, token: string, value: ExamSettingsValue, options: readonly GraderOption[], saved: SavedExamSettings, signal?: AbortSignal): Promise<SavedExamSettings> {
      const path = `${examPath(examId)}/settings`
      if (saved.examId !== examId || !id(saved.courseId) || !timestamp(saved.updatedAt)) {
        throw new ExamSettingsApiError(422, 'Reload this exam before saving.')
      }
      let body: ReturnType<typeof examSettingsToPayload>
      try {
        if (!value || typeof value.isPublished !== 'boolean' || typeof value.dueAtLocal !== 'string' ||
            !Array.isArray(value.graderIds) || value.graderIds.length > 100 || value.graderIds.some((item) => !uuid(item)) ||
            !Array.isArray(options) || options.length > 1000 || options.some((item) => !item || !uuid(item.id) ||
              !safeLabel(item.label) || !['instructor', 'ta'].includes(item.courseRole))) throw new Error()
        if (new Set(options.map((item) => item.id.toLowerCase())).size !== options.length) throw new Error()
        body = examSettingsToPayload(value, options, saved)
      } catch {
        throw new ExamSettingsApiError(422, 'Check the due date and eligible grader selections before saving.')
      }
      const result = snapshot(await request(path, token, 'PUT', body, signal), examId, true)
      const revision = examTimestampMicros(result.updatedAt), previous = examTimestampMicros(saved.updatedAt)
      if (result.courseId !== saved.courseId || !settingsMatchPayload(result, body) || revision < previous ||
          (revision === previous && !settingsMatchPayload(saved, body))) return invalidResponse(true)
      return result
    },
  }
}
