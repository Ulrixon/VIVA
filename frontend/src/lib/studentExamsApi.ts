import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { dueAtToLocalInput } from './examSettings'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'
import type { StudentExam, StudentExamsApi, StudentSubmissionState } from './studentExamsTypes'

// Provisional task-8.4 response boundary; Rahil/Anil must approve the actual DTO.
// This cap is a mock client safeguard, not an agreed pagination contract.
const MAX_EXAMS = 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const ID = /^[1-9][0-9]{0,18}$/
const INVALID_RESPONSE = 'The exam list response was invalid. Try again or contact your instructor.'

function invalidResponse(): never {
  throw new ApiClientError(503, INVALID_RESPONSE)
}

function authenticatedStudentId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = UUID.exec(value)
  return match !== null && match[0] === value
}

function requireStudentIdentity(studentId: unknown): asserts studentId is string {
  if (!authenticatedStudentId(studentId)) {
    throw new ApiClientError(401, 'Sign in with a valid student account before loading your exams.')
  }
}

function id(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ID.exec(value)
  return match !== null && match[0] === value && BigInt(value) <= 9223372036854775807n
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const ownKeys = Object.keys(value)
  return ownKeys.length === keys.length && ownKeys.every((key) => keys.includes(key))
}

function title(value: unknown): string {
  // VARCHAR(255) counts Unicode characters, so a supplementary character may
  // use two UTF-16 units. Bound before walking or allocating a character array.
  if (typeof value !== 'string' || value.length > 510) return invalidResponse()
  for (const character of value) {
    const point = character.codePointAt(0)!
    if (point < 32 || (point >= 127 && point <= 159) || (point >= 0xd800 && point <= 0xdfff)) return invalidResponse()
  }
  if (Array.from(value).length > 255 || value.trim() === '') return invalidResponse()
  return value.trim()
}

function deadline(value: unknown): string | null {
  if (value !== null && typeof value !== 'string') return invalidResponse()
  // The existing helper checks calendar dates, seconds and an explicit offset;
  // keep the exact server instant/microseconds instead of rewriting it locally.
  try { dueAtToLocalInput(value) } catch { return invalidResponse() }
  return value
}

/** Validate, do not silently filter a response that leaks unpublished exams. */
export function parseStudentExamsResponse(value: unknown, studentId: string): StudentExam[] {
  requireStudentIdentity(studentId)
  if (!record(value) || !exactKeys(value, ['student_id', 'exams']) ||
      value.student_id !== studentId || !Array.isArray(value.exams) || value.exams.length > MAX_EXAMS) {
    return invalidResponse()
  }
  const examIds = new Set<string>()
  const submissionIds = new Set<string>()
  const exams: StudentExam[] = []
  for (const item of value.exams) {
    if (!record(item) || !exactKeys(item, ['exam_id', 'course_id', 'title', 'due_at', 'is_published', 'submission']) ||
        !id(item.exam_id) || !id(item.course_id) || item.is_published !== true || examIds.has(item.exam_id)) {
      return invalidResponse()
    }
    examIds.add(item.exam_id)
    let submission: StudentExam['submission'] = null
    if (item.submission !== null) {
      if (!record(item.submission) || !exactKeys(item.submission, ['submission_id', 'status']) ||
          !id(item.submission.submission_id) || typeof item.submission.status !== 'string' ||
          !(STUDENT_SUBMISSION_STATES as readonly string[]).includes(item.submission.status) ||
          submissionIds.has(item.submission.submission_id)) {
        return invalidResponse()
      }
      submissionIds.add(item.submission.submission_id)
      submission = { submission_id: item.submission.submission_id, status: item.submission.status as StudentSubmissionState }
    }
    exams.push({
      exam_id: item.exam_id, course_id: item.course_id, title: title(item.title),
      due_at: deadline(item.due_at), is_published: true, submission,
    })
  }
  return exams
}

/** Uses the authenticated transport; identity never enters the request URL/body. */
export function createStudentExamsApi(client: Pick<AuthenticatedApiClient, 'get'>): StudentExamsApi {
  return {
    async list(studentId: string, signal?: AbortSignal): Promise<StudentExam[]> {
      requireStudentIdentity(studentId)
      signal?.throwIfAborted()
      const response = await client.get('/Exams', signal)
      signal?.throwIfAborted()
      const exams = parseStudentExamsResponse(response, studentId)
      // A logout/context cancellation must not publish a parsed former-user list.
      signal?.throwIfAborted()
      return exams
    },
  }
}
