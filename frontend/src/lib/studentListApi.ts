import { isValidStudentListExamId, studentListPayload } from './studentListCsv'
import type {
  StudentListPreview, StudentListRowError, StudentListUploadPayload, StudentListUploadResult,
  StudentRosterApi, StudentRosterEntry, StudentRosterSnapshot, StudentListRejectedRow,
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
  422: 'The student list was rejected. Review its rows before importing again.',
}
const ROW_MESSAGES: Readonly<Record<string, string>> = {
  invalid_email: 'Use a valid vt.edu email address.',
  duplicate_email: 'This email appears more than once in the student list.',
  ineligible_student: 'This student cannot be added to the exam roster.',
}
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const keysAllowed = (value: Record<string, unknown>, allowed: readonly string[]) => Object.keys(value).every((key) => allowed.includes(key))

function safeString(value: unknown, limit: number, nonempty = false): value is string {
  if (typeof value !== 'string' || value.length > limit * 2 || (nonempty && value.trim().length === 0)) return false
  let length = 0
  for (const character of value) {
    const code = character.codePointAt(0)!
    if (++length > limit || code === 0 || (code >= 0xd800 && code <= 0xdfff)) return false
  }
  return true
}
function unknownImport(status: number): never { throw new StudentListApiError(status, UNKNOWN_IMPORT, 'unknown') }
function serverEmail(value: unknown): value is string {
  return safeString(value, 255, true) && value === value.toLowerCase() && /^[^@\s]+@vt\.edu$/.test(value)
}
function abortRead(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Roster loading was cancelled.', 'AbortError')
}
function readFailure(status: number): never {
  const message = status === 401 ? 'Your session has expired. Sign in again before loading the roster.'
    : status === 403 ? 'You do not have permission to view this exam’s roster.'
      : status === 404 ? 'The exam or roster endpoint was not found. Reload the exam before continuing.'
        : 'The current roster could not be verified. Reload it before importing students.'
  throw new StudentListApiError(status, message, 'rejected')
}

function rosterSnapshot(value: unknown, examId: string, allowedKeys: readonly string[], failure: () => never): StudentRosterSnapshot {
  if (!record(value) || !keysAllowed(value, allowedKeys) || value.exam_id !== examId ||
    !safeString(value.revision, 4096, true) || !Array.isArray(value.roster)) return failure()
  const roster: StudentRosterEntry[] = []
  const seen = new Set<string>()
  for (const entry of value.roster) {
    if (!record(entry) || !keysAllowed(entry, ['email', 'full_name', 'status']) || !serverEmail(entry.email) ||
      seen.has(entry.email) || (entry.status !== 'active' && entry.status !== 'invited') ||
      !Object.hasOwn(entry, 'full_name') || (entry.full_name !== null && !safeString(entry.full_name, 255)) ||
      (entry.status === 'invited' && entry.full_name !== null)) return failure()
    seen.add(entry.email)
    roster.push({ email: entry.email, full_name: entry.full_name as string | null, status: entry.status })
  }
  return { exam_id: examId, revision: value.revision, roster }
}

/** Validate the real partial-save DTO even for an injected/mock adapter. */
export function validateStudentListUploadResult(value: unknown, payload: StudentListUploadPayload, status = 200): StudentListUploadResult {
  const snapshot = rosterSnapshot(value, payload.exam_id,
    ['exam_id', 'revision', 'roster', 'added', 'invited', 'skipped', 'rejected'], () => unknownImport(status))
  const body = value as Record<string, unknown>
  if (!Array.isArray(body.rejected) || body.rejected.length > payload.students.length) return unknownImport(status)
  const rejected: StudentListRejectedRow[] = []
  const indices = new Set<number>()
  for (const item of body.rejected) {
    if (!record(item) || !keysAllowed(item, ['index', 'code']) || typeof item.index !== 'number' ||
      !Number.isSafeInteger(item.index) || item.index < 0 || item.index >= payload.students.length || indices.has(item.index) ||
      typeof item.code !== 'string' || !Object.hasOwn(ROW_MESSAGES, item.code)) return unknownImport(status)
    indices.add(item.index)
    rejected.push({ index: item.index, code: item.code as StudentListRejectedRow['code'] })
  }
  const accepted = payload.students.filter((_, index) => !indices.has(index))
  const counters = [body.added, body.invited, body.skipped]
  if (counters.some((count) => typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > accepted.length) ||
    (body.added as number) + (body.invited as number) + (body.skipped as number) !== accepted.length) return unknownImport(status)
  const byEmail = new Map(snapshot.roster.map((entry) => [entry.email, entry]))
  if (accepted.some((student) => !byEmail.has(student.email)) ||
    (body.added as number) > accepted.filter((student) => byEmail.get(student.email)?.status === 'active').length ||
    (body.invited as number) > accepted.filter((student) => byEmail.get(student.email)?.status === 'invited').length) return unknownImport(status)
  return { ...snapshot, added: body.added as number, invited: body.invited as number, skipped: body.skipped as number, rejected }
}

/** Zero-based JSON indices refer to submitted rows, not physical CSV line numbers. */
export function studentListRejectedRows(result: StudentListUploadResult, preview: StudentListPreview): StudentListRowError[] {
  return result.rejected.map((entry) => ({ rowNumber: preview.rows[entry.index].rowNumber, message: ROW_MESSAGES[entry.code] }))
}

/** Authenticated reviewed GET/POST contract; credentials remain session-only. */
export function createStudentListApi(baseUrl: string, getAccessToken: () => Promise<string | null>, fetcher: typeof fetch = fetch): StudentRosterApi {
  const input = baseUrl.trim()
  let base: URL
  try {
    if (!/^https?:\/\/[^\s/?#@\\%]+\/?$/i.test(input)) throw new Error()
    base = new URL(input)
    if (base.pathname !== '/' || base.search || base.hash || base.username || base.password ||
      (base.protocol !== 'https:' && !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]+)?\/?$/i.test(input))) throw new Error()
  } catch { throw new Error('Use an HTTPS API origin, or localhost/127.0.0.1 for development.') }

  async function accessToken(signal: AbortSignal | undefined, write: boolean): Promise<string> {
    function cancelled() {
      if (!write) abortRead(signal)
      else if (signal?.aborted) throw new StudentListApiError(0, 'The import was cancelled before sending.', 'rejected')
    }
    cancelled()
    let token: unknown
    try { token = await getAccessToken() } catch {
      cancelled()
      throw new StudentListApiError(401, 'Your session could not be checked. Sign in again before continuing.', 'rejected')
    }
    cancelled()
    if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) {
      throw new StudentListApiError(401, 'Sign in before loading or importing students.', 'rejected')
    }
    return token
  }

  return {
    async load(examId, signal) {
      if (!isValidStudentListExamId(examId)) readFailure(422)
      const token = await accessToken(signal, false)
      let response: Response
      try {
        response = await fetcher(`${base.origin}/StudentList?exam_id=${encodeURIComponent(examId)}`, {
          method: 'GET', headers: { Authorization: `Bearer ${token}` }, signal,
          credentials: 'omit', redirect: 'error', cache: 'no-store',
        })
      } catch { abortRead(signal); return readFailure(0) }
      abortRead(signal)
      if (response.redirected || response.type === 'opaqueredirect' || response.status !== 200) return readFailure(response.status)
      let value: unknown
      try { value = await response.json() } catch { abortRead(signal); return readFailure(response.status) }
      abortRead(signal)
      return rosterSnapshot(value, examId, ['exam_id', 'revision', 'roster'], () => readFailure(response.status))
    },
    async upload(examId, preview, signal) {
      let payload: StudentListUploadPayload
      try { payload = studentListPayload(examId, preview) } catch {
        throw new StudentListApiError(422, 'Fix the preview errors and select a saved exam before importing students.', 'rejected')
      }
      const body = JSON.stringify(payload)
      const token = await accessToken(signal, true)
      let response: Response
      try {
        response = await fetcher(`${base.origin}/UploadStudentList`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body, signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
        })
      } catch { return unknownImport(0) }
      if (response.redirected || response.type === 'opaqueredirect') return unknownImport(response.status)
      if (Object.hasOwn(REJECTIONS, response.status)) {
        // POST 422 is a schema rejection, not PUT's invalid_rows row-error body.
        throw new StudentListApiError(response.status, REJECTIONS[response.status], 'rejected')
      }
      if (response.status !== 200) return unknownImport(response.status)
      let value: unknown
      try { value = await response.json() } catch { return unknownImport(response.status) }
      return validateStudentListUploadResult(value, payload, response.status)
    },
  }
}
