import { examSettingsToPayload, dueAtToLocalInput } from './examSettings'
import type { ExamSettingsSnapshot, ExamSettingsValue, GraderOption } from './examSettings'

export interface SavedExamSettings extends ExamSettingsSnapshot {
  examId: string
  courseId: string
  updatedAt: string
}

export class ExamSettingsApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ExamSettingsApiError'
    this.status = status
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID = /^[1-9][0-9]{0,18}$/

function id(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value) && BigInt(value) <= 9223372036854775807n
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalidResponse(): never {
  throw new ExamSettingsApiError(503, 'The settings response was invalid. Reload before saving.')
}

function snapshot(value: unknown, examId: string): SavedExamSettings {
  if (!record(value) || !id(value.exam_id) || value.exam_id !== examId || !id(value.course_id) ||
      typeof value.is_published !== 'boolean' || !Array.isArray(value.grader_ids) ||
      value.grader_ids.some((item) => typeof item !== 'string' || !UUID.test(item)) ||
      typeof value.updated_at !== 'string' || (value.due_at !== null && typeof value.due_at !== 'string')) {
    return invalidResponse()
  }
  try {
    dueAtToLocalInput(value.updated_at)
    dueAtToLocalInput(value.due_at as string | null)
  } catch {
    return invalidResponse()
  }
  const graderIds = (value.grader_ids as string[]).map((item) => item.toLowerCase())
  if (new Set(graderIds).size !== graderIds.length) return invalidResponse()
  return {
    examId: value.exam_id, courseId: value.course_id,
    dueAt: value.due_at as string | null, isPublished: value.is_published,
    graderIds, updatedAt: value.updated_at,
  }
}

/** Parent-owned adapter: never stores credentials, edits Builder state, or retries writes. */
export function createExamSettingsApi(baseUrl: string, fetcher: typeof fetch = fetch) {
  const base = new URL(baseUrl)
  if (base.username || base.password || base.search || base.hash || base.pathname !== '/' ||
      (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname)))) {
    throw new Error('Use an HTTPS API origin, or localhost for development.')
  }

  async function request(path: string, token: string, method: 'GET' | 'PUT', body?: unknown, signal?: AbortSignal) {
    if (!token.trim()) throw new ExamSettingsApiError(401, 'Sign in before loading or saving exam settings.')
    let response: Response
    try {
      response = await fetcher(`${base.origin}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body), signal, credentials: 'omit', redirect: 'error',
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new ExamSettingsApiError(503, method === 'PUT'
        ? 'The save result is unknown. Reload before retrying; your changes are still in the form.'
        : 'The settings service is unavailable. Try loading again.')
    }
    if (!response.ok) {
      const messages: Record<number, string> = {
        401: 'Your session has expired or your account is inactive. Sign in again.',
        403: 'You do not have permission to change this exam.',
        404: 'This exam no longer exists.',
        409: 'Someone changed this exam. Reload and compare before saving again.',
        422: 'A setting or grader assignment was rejected. Reload the eligible graders.',
      }
      throw new ExamSettingsApiError(response.status, messages[response.status] ?? 'The settings service is unavailable. Keep your edits and reload before retrying.')
    }
    try { return await response.json() as unknown } catch { return invalidResponse() }
  }

  function examPath(examId: string) {
    if (!id(examId)) throw new Error('Use the saved exam ID as a positive BIGINT string.')
    return `/exams/${examId}`
  }

  return {
    async load(examId: string, token: string, signal?: AbortSignal): Promise<SavedExamSettings> {
      return snapshot(await request(`${examPath(examId)}/settings`, token, 'GET', undefined, signal), examId)
    },
    async graders(examId: string, token: string, signal?: AbortSignal): Promise<GraderOption[]> {
      const result = await request(`${examPath(examId)}/graders`, token, 'GET', undefined, signal)
      if (!Array.isArray(result)) return invalidResponse()
      const options = result.map((item) => {
        if (!record(item) || typeof item.id !== 'string' || !UUID.test(item.id) ||
            typeof item.label !== 'string' || typeof item.course_role !== 'string' || !['instructor', 'ta'].includes(item.course_role)) return invalidResponse()
        return { id: item.id.toLowerCase(), label: item.label, courseRole: item.course_role as 'instructor' | 'ta' }
      })
      if (new Set(options.map((item) => item.id)).size !== options.length) return invalidResponse()
      return options
    },
    async save(examId: string, token: string, value: ExamSettingsValue, options: readonly GraderOption[], saved: SavedExamSettings, signal?: AbortSignal): Promise<SavedExamSettings> {
      if (saved.examId !== examId || !saved.updatedAt) throw new Error('Reload this exam before saving.')
      const body = examSettingsToPayload(value, options, saved)
      return snapshot(await request(`${examPath(examId)}/settings`, token, 'PUT', body, signal), examId)
    },
  }
}
