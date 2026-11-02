import { ApiClientError } from './authenticatedApiClient'
import { parseStudentExamsResponse } from './studentExamsApi'
import type { StudentExamsApi } from './studentExamsTypes'

export const STUDENT_RECORDING_MOCK_NOTICE = 'Mock exam content—recordings stay local'

export interface StudentRecordingQuestion {
  /** Synthetic UI key, never a saved database question ID. */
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
  contentSource: 'mock'
  notice: typeof STUDENT_RECORDING_MOCK_NOTICE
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

/**
 * Student eligibility is real and rechecked for each load through the injected
 * authenticated GET /Exams adapter. Only instructions/questions are mocked.
 * This adapter has no fetch, upload, save, token, or fake-auth implementation.
 */
export function createStudentRecordingApi(studentId: string, eligibilityApi: StudentExamsApi,
  { delayMs = 120 }: StudentRecordingMockOptions = {}): StudentRecordingApi {
  // Reuse the canonical identity boundary without requesting or fabricating a
  // session. The real caller binds eligibilityApi to fresh Supabase credentials.
  parseStudentExamsResponse({ student_id: studentId, exams: [] }, studentId)
  requireDelay(delayMs)
  return {
    async load(examId, signal) {
      if (!isValidStudentRecordingExamId(examId)) throw new ApiClientError(400, 'Use a valid exam ID.')
      signal?.throwIfAborted()
      const listed = await eligibilityApi.list(studentId, signal)
      signal?.throwIfAborted()
      // Revalidate injected adapters too; unpublished/malformed entries are
      // rejected rather than filtered into an apparently authorized response.
      const exams = parseStudentExamsResponse({ student_id: studentId, exams: listed }, studentId)
      const selected = exams.find((exam) => exam.exam_id === examId)
      if (!selected) throw new ApiClientError(404, 'This exam is not available to your student account.')
      if (selected.submission !== null) {
        throw new ApiClientError(409, 'A response already exists for this exam. Return to My Exams to view its status.')
      }
      await delay(delayMs, signal)
      signal?.throwIfAborted()
      return {
        examId: selected.exam_id, courseId: selected.course_id, title: selected.title, dueAt: selected.due_at,
        instructions: 'These are synthetic practice instructions for the local recorder, not your instructor’s saved exam content. Explain your reasoning using the sample prompts. Recording does not upload or submit a response.',
        questions: questions(),
        contentSource: 'mock', notice: STUDENT_RECORDING_MOCK_NOTICE,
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
      }
    },
  }
}
