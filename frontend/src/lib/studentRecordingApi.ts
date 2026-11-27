import { ApiClientError } from './authenticatedApiClient'
import { parseStudentExamsResponse } from './studentExamsApi'
import type { StudentSubmissionState } from './studentExamsTypes'
import type { AuthenticatedApiClient } from './authenticatedApiClient'

export const STUDENT_RECORDING_MOCK_NOTICE = 'Mock exam content—recordings stay local'

export interface StudentRecordingQuestion {
  /** Stable backend ID on real exams; clearly synthetic only in practice. */
  id: string
  prompt: string
}

export interface StudentRecordingExam {
  examId: string
  courseId: string
  title: string
  dueAt: string | null
  instructions: string
  questions: readonly StudentRecordingQuestion[]
  contentSource: 'api' | 'mock'
  notice: string
  allowMultipleAttempts: boolean
  canSubmit: boolean
  submission: { submissionId: string; status: StudentSubmissionState; submittedAt: string; hasReport: boolean } | null
}

export interface StudentRecordingApi {
  load(examId: string, signal?: AbortSignal): Promise<StudentRecordingExam>
}

export interface StudentRecordingMockOptions {
  /** Local response latency only; no network, upload, or persistence request. */
  delayMs?: number
}

const ID = /^[1-9][0-9]{0,18}$/
const SYNTHETIC_QUESTIONS = [
  'Explain how you would compare two possible approaches to a familiar problem.',
  'Describe a simple example that supports your reasoning.',
  'What limitation would you consider, and how would you address it?',
] as const

export function isValidStudentRecordingExamId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ID.exec(value)
  return match !== null && match[0] === value && BigInt(value) <= 9223372036854775807n
}

function delay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  if (milliseconds === 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    function abort() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, milliseconds)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

function requireDelay(delayMs: number) {
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 5000) {
    throw new RangeError('Use a local mock delay between 0 and 5000 milliseconds.')
  }
}

function questions(): StudentRecordingQuestion[] {
  return SYNTHETIC_QUESTIONS.map((prompt, index) => ({ id: 'mock-question-' + (index + 1), prompt }))
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function exact(value: Record<string, unknown>, fields: readonly string[]): boolean {
  return Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field))
}
function invalid(): never { throw new ApiClientError(503, 'The exam response could not be verified. Return to My Exams and try again.') }
function text(value: unknown, maximum: number, empty = false): value is string {
  return typeof value === 'string' && value.length <= maximum && (empty || value.trim().length > 0) &&
    !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\t\r\n]/g, ''))
}

/** Student-safe content only: no rubric, sample answers, upload credentials or provider fields. */
export function parseStudentRecordingExam(raw: unknown, studentId: string, examId: string): StudentRecordingExam {
  parseStudentExamsResponse({ student_id: studentId, exams: [] }, studentId)
  if (!record(raw) || !exact(raw, ['student_id', 'exam_id', 'course_id', 'title', 'due_at', 'instructions', 'questions',
      'allow_multiple_attempts', 'can_submit', 'submission']) || raw.student_id !== studentId || raw.exam_id !== examId ||
      typeof raw.allow_multiple_attempts !== 'boolean' || typeof raw.can_submit !== 'boolean' ||
      !text(raw.instructions, 100_000, true) || !Array.isArray(raw.questions) || raw.questions.length > 1000) return invalid()
  let saved: StudentRecordingExam['submission'] = null
  if (raw.submission !== null) {
    if (!record(raw.submission) || !exact(raw.submission, ['submission_id', 'status', 'submitted_at', 'has_report']) ||
        !isValidStudentRecordingExamId(raw.submission.submission_id) || typeof raw.submission.submitted_at !== 'string' ||
        !Number.isFinite(Date.parse(raw.submission.submitted_at)) || typeof raw.submission.has_report !== 'boolean') return invalid()
    saved = { submissionId: raw.submission.submission_id, status: raw.submission.status as StudentSubmissionState,
      submittedAt: raw.submission.submitted_at, hasReport: raw.submission.has_report }
  }
  if (raw.questions.length === 0 && saved === null) return invalid()
  const row = parseStudentExamsResponse({ student_id: studentId, exams: [{ exam_id: raw.exam_id, course_id: raw.course_id,
    title: raw.title, due_at: raw.due_at, is_published: true,
    submission: saved ? { submission_id: saved.submissionId, status: saved.status } : null }] }, studentId)[0]
  const ids = new Set<string>()
  const prompts = raw.questions.map((question: unknown): StudentRecordingQuestion => {
    if (!record(question) || !exact(question, ['question_id', 'prompt']) || !isValidStudentRecordingExamId(question.question_id) ||
        ids.has(question.question_id) || !text(question.prompt, 100_000)) return invalid()
    ids.add(question.question_id)
    return Object.freeze({ id: question.question_id, prompt: question.prompt })
  })
  return Object.freeze({ examId: row.exam_id, courseId: row.course_id, title: row.title, dueAt: row.due_at,
    instructions: raw.instructions, questions: Object.freeze(prompts), contentSource: 'api',
    notice: 'Submit one video for the whole exam or one per question, together with your PDF report.',
    allowMultipleAttempts: raw.allow_multiple_attempts, canSubmit: raw.can_submit, submission: saved ? Object.freeze(saved) : null })
}

/** Normal eligible exams always use the authenticated student-safe backend response. */
export function createStudentRecordingApi(studentId: string, client: Pick<AuthenticatedApiClient, 'get'>): StudentRecordingApi {
  parseStudentExamsResponse({ student_id: studentId, exams: [] }, studentId)
  return {
    async load(examId, signal) {
      if (!isValidStudentRecordingExamId(examId)) throw new ApiClientError(400, 'Use a valid exam ID.')
      signal?.throwIfAborted()
      try {
        const raw = await client.get('/StudentExamSubmission', signal, { exam_id: examId })
        signal?.throwIfAborted()
        return parseStudentRecordingExam(raw, studentId, examId)
      } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof ApiClientError) {
          if (error.status === 401) throw new ApiClientError(401, 'Your session expired. Sign in again to open this exam.')
          if (error.status === 403) throw new ApiClientError(403, 'You do not have permission to view this exam. Ask your instructor to check your roster.')
          if (error.status === 404) throw new ApiClientError(404, 'This exam is not available to your student account.')
        }
        throw new ApiClientError(503, 'The saved exam content could not be loaded or verified. Keep your draft and retry.')
      }
    },
  }
}

/**
 * Separate signed-in practice route, never a fallback for a denied real exam.
 * The real application still owns its Supabase role guard. No account,
 * enrollment, hosted exam, or existing submission is fabricated here.
 */
export function createPracticeStudentRecordingApi(studentId: string,
  { delayMs = 120 }: StudentRecordingMockOptions = {}): StudentRecordingApi {
  parseStudentExamsResponse({ student_id: studentId, exams: [] }, studentId)
  requireDelay(delayMs)
  return {
    async load(examId, signal) {
      if (examId !== 'practice') throw new ApiClientError(400, 'Use the separate practice recording route.')
      signal?.throwIfAborted()
      await delay(delayMs, signal)
      signal?.throwIfAborted()
      return {
        examId: 'practice', courseId: 'practice', title: 'Practice oral exam', dueAt: null,
        instructions: 'This separate practice screen uses synthetic questions only. It does not represent an assigned exam, enrollment, or saved submission. Record locally to try the controls; nothing is uploaded or submitted.',
        questions: questions(), contentSource: 'mock', notice: STUDENT_RECORDING_MOCK_NOTICE,
        allowMultipleAttempts: true, canSubmit: true, submission: null,
      }
    },
  }
}
