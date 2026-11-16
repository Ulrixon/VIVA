import { ApiClientError } from './authenticatedApiClient'
import { parseStudentExamsResponse } from './studentExamsApi'
import type { StudentExamsApi } from './studentExamsTypes'

export const STUDENT_RECORDING_MOCK_NOTICE = 'Mock exam content—recordings stay local'
export const STUDENT_RECORDING_EXAM_NOTICE = 'Your instructor’s exam questions'

export interface StudentRecordingQuestion {
  /** The saved question ID for exam content; a synthetic key for mock content. */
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
  contentSource: 'mock' | 'exam'
  notice: typeof STUDENT_RECORDING_MOCK_NOTICE | typeof STUDENT_RECORDING_EXAM_NOTICE
}

/** GET /StudentExam?exam_id= (schema section 26): the reply, unparsed. */
export type StudentExamContentLoader = (examId: string, signal?: AbortSignal) => Promise<unknown>

export interface StudentRecordingApi {
  load(examId: string, signal?: AbortSignal): Promise<StudentRecordingExam>
}

export interface StudentRecordingMockOptions {
  /** Local response latency only; no network, upload, or persistence request. */
  delayMs?: number
  /** The exam's real instructions and prompts. Without it, the questions are synthetic. */
  content?: StudentExamContentLoader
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

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const sameKeys = (value: Record<string, unknown>, names: readonly string[]) =>
  Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name))
// Instructor text: line breaks and tabs are allowed, other control characters are not.
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\t\n\r]/g, ''))

/** Strict check of the GET /StudentExam reply; it must be the exam asked for, in its course. */
export function parseStudentExamContent(value: unknown, examId: string, courseId: string): { instructions: string; questions: StudentRecordingQuestion[] } {
  const invalid = () => new ApiClientError(503, 'The exam questions could not be verified. Return to My Exams and try again.')
  if (!record(value) || !sameKeys(value, ['exam_id', 'course_id', 'title', 'instructions', 'due_at', 'questions']) ||
      value.exam_id !== examId || value.course_id !== courseId || !Array.isArray(value.questions) ||
      (value.instructions !== null && !text(value.instructions, 20_000))) throw invalid()
  const parsed = value.questions.map((entry: unknown, index) => {
    if (!record(entry) || !sameKeys(entry, ['question_id', 'question_number', 'prompt']) || !isValidStudentRecordingExamId(entry.question_id) ||
        entry.question_number !== index + 1 || !text(entry.prompt, 20_000) || !entry.prompt.trim()) throw invalid()
    return Object.freeze({ id: entry.question_id, prompt: entry.prompt })
  })
  if (new Set(parsed.map((question) => question.id)).size !== parsed.length || parsed.length > 1000) throw invalid()
  // Recording and drafts are keyed by question, so an exam needs at least one.
  if (!parsed.length) throw new ApiClientError(409, 'Your instructor has not added questions to this exam yet. Check back later.')
  return { instructions: (value.instructions as string | null) ?? '', questions: parsed }
}

/**
 * Student eligibility is real and rechecked for each load through the injected
 * authenticated GET /Exams adapter. With a content loader, the instructions and
 * questions are the exam's own (GET /StudentExam); without one they are mocked.
 * This adapter has no fetch, upload, save, token, or fake-auth implementation.
 */
export function createStudentRecordingApi(studentId: string, eligibilityApi: StudentExamsApi,
  { delayMs = 120, content }: StudentRecordingMockOptions = {}): StudentRecordingApi {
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
      if (content) {
        const saved = parseStudentExamContent(await content(examId, signal), selected.exam_id, selected.course_id)
        signal?.throwIfAborted()
        return { examId: selected.exam_id, courseId: selected.course_id, title: selected.title, dueAt: selected.due_at,
          ...saved, contentSource: 'exam', notice: STUDENT_RECORDING_EXAM_NOTICE }
      }
      await delay(delayMs, signal)
      signal?.throwIfAborted()
      return {
        examId: selected.exam_id, courseId: selected.course_id, title: selected.title, dueAt: selected.due_at,
        instructions: 'These are synthetic practice instructions for the local recorder, not your instructor’s saved exam content. Explain your reasoning using the sample prompts. Recording alone does not submit a response.',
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
