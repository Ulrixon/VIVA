import { isValidStudentListEmail, studentListPayload } from './studentListCsv'
import type {
  StudentListApi,
  StudentListPreview,
  StudentListRowError,
  StudentListUploadPayload,
  StudentListUploadResult,
  StudentRosterEntry,
} from './studentListTypes'

export class StudentListApiError extends Error {
  readonly status: number
  readonly outcome: 'rejected' | 'unknown'
  readonly rowErrors: StudentListRowError[]

  constructor(status: number, message: string, outcome: 'rejected' | 'unknown', rowErrors: StudentListRowError[] = []) {
    super(message)
    this.name = 'StudentListApiError'
    this.status = status
    this.outcome = outcome
    this.rowErrors = rowErrors.map((error) => ({ ...error }))
  }
}

const UNKNOWN_IMPORT = 'The import result is unknown. Reload the roster before retrying; keep your edits.'
const REJECTIONS: Readonly<Record<number, string>> = {
  401: 'Your session has expired. Sign in again before importing students.',
  403: 'You do not have permission to update this exam’s roster.',
  404: 'The saved exam was not found. Reload the exam before importing.',
  409: 'The roster changed. Reload it before importing again.',
  422: 'The student list was rejected. Review its rows before importing again.',
}
const ROW_MESSAGES: Readonly<Record<string, string>> = {
  invalid_email: 'Use a valid vt.edu email address.',
  duplicate_email: 'This email appears more than once in the student list.',
  ineligible_student: 'This student cannot be added to the exam roster.',
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function keysAllowed(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key))
}

function optionalText(value: unknown, limit: number): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > limit * 2 || value.trim() !== value) return false
  let length = 0
  for (const character of value) {
    if (++length > limit) return false
    const code = character.codePointAt(0)!
    if (code < 32 || (code >= 127 && code <= 159) || (code >= 0xd800 && code <= 0xdfff)) return false
  }
  return true
}

function unknownImport(status: number): never {
  throw new StudentListApiError(status, UNKNOWN_IMPORT, 'unknown')
}

function canonicalResult(value: unknown, payload: StudentListUploadPayload, status: number): StudentListUploadResult {
  if (!record(value) || !keysAllowed(value, ['exam_id', 'roster', 'added', 'invited', 'skipped']) ||
      value.exam_id !== payload.exam_id || !Array.isArray(value.roster)) return unknownImport(status)

  const counters = [value.added, value.invited, value.skipped]
  if (counters.some((count) => typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > payload.students.length) ||
      (value.added as number) + (value.invited as number) + (value.skipped as number) !== payload.students.length) return unknownImport(status)

  const roster: StudentRosterEntry[] = []
  const byEmail = new Map<string, StudentRosterEntry>()
  for (const entry of value.roster) {
    if (!record(entry) || !keysAllowed(entry, ['email', 'full_name', 'sis_user_id', 'status']) ||
        !isValidStudentListEmail(entry.email) || byEmail.has(entry.email) ||
        (entry.status !== 'active' && entry.status !== 'invited') ||
        ('full_name' in entry && !optionalText(entry.full_name, 255)) ||
        ('sis_user_id' in entry && !optionalText(entry.sis_user_id, 64))) return unknownImport(status)
    const student: StudentRosterEntry = {
      email: entry.email,
      status: entry.status,
      ...('full_name' in entry ? { full_name: entry.full_name as string } : {}),
      ...('sis_user_id' in entry ? { sis_user_id: entry.sis_user_id as string } : {}),
    }
    roster.push(student)
    byEmail.set(student.email, student)
  }
  if (payload.students.some((student) => !byEmail.has(student.email))) return unknownImport(status)
  const imported = payload.students.map((student) => byEmail.get(student.email)!)
  if ((value.added as number) > imported.filter((student) => student.status === 'active').length ||
      (value.invited as number) > imported.filter((student) => student.status === 'invited').length) return unknownImport(status)

  return { exam_id: payload.exam_id, roster, added: value.added as number, invited: value.invited as number, skipped: value.skipped as number }
}

async function rejectedRows(response: Response, lines: ReadonlySet<number>): Promise<StudentListRowError[]> {
  let body: unknown
  try { body = await response.json() } catch { return [] }
  if (!record(body) || !Array.isArray(body.errors)) return []
  const result: StudentListRowError[] = []
  const seen = new Set<string>()
  for (const error of body.errors.slice(0, lines.size * 3)) {
    if (!record(error) || typeof error.row_number !== 'number' || !Number.isSafeInteger(error.row_number) ||
        !lines.has(error.row_number) || typeof error.code !== 'string' || !Object.hasOwn(ROW_MESSAGES, error.code)) continue
    const key = `${error.row_number}:${error.code}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ rowNumber: error.row_number, message: ROW_MESSAGES[error.code] })
  }
  return result
}

/** Proposed MOCK contract. No default project URL/auth wiring; Rahil must approve it before integration. */
export function createStudentListApi(
  baseUrl: string,
  getAccessToken: () => Promise<string | null>,
  fetcher: typeof fetch = fetch,
): StudentListApi {
  const input = baseUrl.trim()
  let base: URL
  try {
    if (!/^https?:\/\/[^\s/?#@\\]+\/?$/i.test(input)) throw new Error()
    base = new URL(input)
    if (base.pathname !== '/' || base.search || base.hash || base.username || base.password ||
        (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(base.hostname)))) throw new Error()
  } catch {
    throw new Error('Use an HTTPS API origin, or localhost/127.0.0.1 for development.')
  }

  return {
    async upload(examId: string, preview: StudentListPreview, signal?: AbortSignal): Promise<StudentListUploadResult> {
      let payload: StudentListUploadPayload
      try { payload = studentListPayload(examId, preview) } catch {
        throw new StudentListApiError(422, 'Fix the preview errors and select a saved exam before importing students.', 'rejected')
      }
      // Serialize and capture physical row numbers before awaiting authentication.
      // Later edits to the supplied preview cannot change this request or error mapping.
      const body = JSON.stringify(payload)
      const lines = new Set(preview.rows.map((row) => row.rowNumber))
      if (signal?.aborted) throw new StudentListApiError(0, 'The import was cancelled before sending.', 'rejected')
      let token: string | null
      try { token = await getAccessToken() } catch {
        throw new StudentListApiError(401, 'Your session could not be checked. Sign in again before importing.', 'rejected')
      }
      if (typeof token !== 'string' || !token.trim() || Array.from(token).some((character) => {
        const code = character.codePointAt(0)!
        return code <= 32 || (code >= 127 && code <= 159)
      })) {
        throw new StudentListApiError(401, 'Sign in before importing students.', 'rejected')
      }
      if (signal?.aborted) throw new StudentListApiError(0, 'The import was cancelled before sending.', 'rejected')

      let response: Response
      try {
        response = await fetcher(`${base.origin}/UploadStudentList`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body, signal, credentials: 'omit', redirect: 'error',
        })
      } catch {
        // An aborted/failed fetch may already have committed a write remotely.
        return unknownImport(0)
      }
      if (response.redirected || response.type === 'opaqueredirect') return unknownImport(response.status)
      if (Object.hasOwn(REJECTIONS, response.status)) {
        const rowErrors = response.status === 422 ? await rejectedRows(response, lines) : []
        throw new StudentListApiError(response.status, REJECTIONS[response.status], 'rejected', rowErrors)
      }
      if (response.status !== 200 && response.status !== 201) return unknownImport(response.status)
      let value: unknown
      try { value = await response.json() } catch { return unknownImport(response.status) }
      return canonicalResult(value, payload, response.status)
    },
  }
}
