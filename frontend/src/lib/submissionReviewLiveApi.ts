import { disagreementReader } from './disagreements'
import type { AuthenticatedApiClient, AuthenticatedFileClient, AuthenticatedUploadClient } from './authenticatedApiClient'
import type { CourseOption } from './examBuilder'
import { createGradeApprovalApi } from './gradeApproval'
import { createGradeExportApi } from './gradeExport'
import { createTaDriftApi } from './taDrift'
import type { PreGradeApi } from './preGradeClass'
import { createSubmissionWorkspaceApi } from './submissionWorkspaceApi'
import type { InstructorExamSetupApi } from './instructorExamSetupApi'
import { isSubmissionId } from './submissionPlaybackApi'
import { createSubmissionPlaybackApi } from './submissionPlaybackApi'
import type { ReviewExam, ReviewStudent, ReviewSubmission, SubmissionReviewApi, SubmissionReviewRoster } from './submissionReview'
import { createSubmissionTranscriptApi } from './submissionTranscriptApi'
import { createSubmissionWorkApi } from './submissionWorkApi'

/** GET /ClassSubmissions pages hold at most 100 students (docs/api/submissions-contract.md). */
export const CLASS_SUBMISSIONS_PAGE = 100
// The review list holds at most 1000 students (buildSubmissionReviewRows), so 10 pages.
const MAX_PAGES = 10

export interface SubmissionReviewServices {
  /** post200 enables saved transcript speaker corrections; getCsv enables the grade export download (task 15.3). */
  readonly client: Pick<AuthenticatedApiClient, 'get'> & Partial<Pick<AuthenticatedUploadClient, 'post200'>> & Partial<AuthenticatedFileClient>
  readonly setup: Pick<InstructorExamSetupApi, 'listExams'>
  readonly courses: readonly CourseOption[]
  /** False for TAs: grade approval is instructor-only. Defaults to true. */
  readonly approval?: boolean
}

interface ClassCounts { rostered: number; submitted: number; needs_attention: number; invited: number }

function invalid(): never {
  throw new Error('The submission list response could not be verified. Reload the list; no missing-submission status has been inferred.')
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const COUNT_NAMES = ['rostered', 'submitted', 'needs_attention', 'invited'] as const

function counts(value: unknown): ClassCounts {
  if (!record(value) || Object.keys(value).length !== COUNT_NAMES.length) return invalid()
  for (const name of COUNT_NAMES) {
    const count = value[name]
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return invalid()
  }
  return value as unknown as ClassCounts
}

/** Shape checks only; buildSubmissionReviewRows validates every field. */
function page(value: unknown, examId: string) {
  if (!record(value) || value.exam_id !== examId || !Array.isArray(value.students) ||
      value.students.length > CLASS_SUBMISSIONS_PAGE ||
      (value.next_cursor !== null && (typeof value.next_cursor !== 'string' || value.next_cursor.length === 0))) return invalid()
  const students: ReviewStudent[] = []
  const submissions: ReviewSubmission[] = []
  for (const entry of value.students as unknown[]) {
    if (!record(entry) || !record(entry.student) || (entry.submission !== null && !record(entry.submission))) return invalid()
    const student = entry.student
    students.push({ studentId: student.student_id as string, fullName: student.full_name as string | null, email: student.email as string })
    if (entry.submission) {
      const s = entry.submission
      submissions.push({
        submissionId: s.submission_id as string, studentId: student.student_id as string,
        status: s.status as ReviewSubmission['status'], errorMessage: s.error_message as string | null,
        uploadedAt: s.uploaded_at as string,
        durationMs: s.duration_ms as number | null, hasReport: s.has_report as boolean,
      })
    }
  }
  return { counts: counts(value.counts), students, submissions, next: value.next_cursor as string | null }
}

/**
 * Every actively rostered student with their active submission, following
 * next_cursor until the last page. The counts must stay the same on every
 * page and match what was read; otherwise the roster changed while paging,
 * and the caller should reload rather than show a mixed snapshot.
 */
export async function loadClassSubmissions(client: Pick<AuthenticatedApiClient, 'get'>, examId: string, signal?: AbortSignal): Promise<SubmissionReviewRoster> {
  const students: ReviewStudent[] = []
  const submissions: ReviewSubmission[] = []
  const cursors = new Set<string>()
  let first: ClassCounts | null = null
  let cursor: string | null = null
  for (let n = 0; n < MAX_PAGES; n++) {
    const query: Record<string, string> = { exam_id: examId, limit: String(CLASS_SUBMISSIONS_PAGE) }
    if (cursor !== null) query.cursor = cursor
    const result = page(await client.get('/ClassSubmissions', signal, query), examId)
    signal?.throwIfAborted()
    if (first && COUNT_NAMES.some((name) => result.counts[name] !== first![name])) return invalid()
    first = result.counts
    students.push(...result.students)
    submissions.push(...result.submissions)
    if (result.next === null) {
      if (students.length !== first.rostered || submissions.length !== first.submitted) return invalid()
      return { examId, students, submissions, invited: first.invited }
    }
    // A repeated cursor would loop forever; an empty page with a cursor is a server fault.
    if (cursors.has(result.next) || result.students.length === 0) return invalid()
    cursors.add(result.next)
    cursor = result.next
  }
  return invalid()
}

/**
 * Stands in while the instructor's courses load (pending) or after they failed
 * (rejects), so the page shows its loading or retry state, never mock data.
 */
export function unavailableSubmissionReviewApi(pending: boolean): SubmissionReviewApi {
  const fail = (): never => { throw new Error('Submission review is unavailable. Reload your courses and try again.') }
  return {
    listExams: (signal) => pending ? new Promise<never>((_, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('The request was cancelled.', 'AbortError')), { once: true })
    }) : Promise.reject(new Error('Your courses could not be loaded. Retry courses, then refresh exams.')),
    list: async () => fail(),
    loadPlayback: async () => fail(),
    loadWork: async () => fail(),
  }
}

/** Real backend: the instructor's exams, the class list, IndividualSubmission for work, the transcript and grade approval. */
export function createSubmissionReviewApi({ client, setup, courses, approval = true }: SubmissionReviewServices): SubmissionReviewApi {
  const playback = createSubmissionPlaybackApi(client)
  const work = createSubmissionWorkApi(client)
  return {
    async listExams(signal) {
      const lists = await Promise.all(courses.map(async (course) => (await setup.listExams(course.id, signal))
        .map((exam): ReviewExam => ({ examId: exam.examId, title: exam.title, courseName: course.label }))))
      signal?.throwIfAborted()
      return lists.flat()
    },
    async list(examId, signal) {
      if (!isSubmissionId(examId)) return invalid()
      return loadClassSubmissions(client, examId, signal)
    },
    ...(approval ? { disagreements: disagreementReader(client) } : {}),
    loadPlayback: playback.load,
    loadWork: work.loadWork,
    ...(client.post200 ? {
      transcript: createSubmissionTranscriptApi(client as Pick<AuthenticatedUploadClient, 'get' | 'post200'>),
      ...(approval ? { approval: createGradeApprovalApi(client as Pick<AuthenticatedUploadClient, 'get' | 'post200'>),
        preGrade: createSubmissionWorkspaceApi(client) as PreGradeApi } : {}),
    } : {}),
    ...(client.getCsv ? { gradeExport: createGradeExportApi(client as AuthenticatedFileClient) } : {}),
    taDrift: createTaDriftApi(client),
  }
}
