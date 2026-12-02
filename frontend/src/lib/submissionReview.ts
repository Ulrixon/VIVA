import type { DisagreementsReader } from './disagreements'
import type { GradeApprovalApi } from './gradeApproval'
import type { GradeExportApi } from './gradeExport'
import type { TaDriftApi } from './taDrift'
import type { PreGradeApi } from './preGradeClass'
import type { SubmissionTranscriptApi } from './submissionTranscriptApi'
import type { SubmissionPlaybackLoader } from './submissionPlaybackApi'
import { isSubmissionId } from './submissionPlaybackApi'
import type { SubmissionWorkDetail } from './submissionWorkApi'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'
import type { StudentSubmissionState } from './studentExamsTypes'
import { dueAtToLocalInput } from './examSettings'

export interface ReviewExam { readonly examId: string; readonly title: string; readonly courseName: string }
export interface ReviewStudent { readonly studentId: string; readonly fullName: string | null; readonly email: string }
export interface ReviewSubmission {
  readonly submissionId: string
  readonly studentId: string
  readonly status: StudentSubmissionState
  /** Processing failure reason from the API; null when absent or not displayable. */
  readonly errorMessage: string | null
  readonly uploadedAt: string
  readonly durationMs: number | null
  readonly hasReport: boolean
}
export interface SubmissionReviewRoster {
  readonly examId: string
  readonly students: readonly ReviewStudent[]
  /** Active submissions only; the API must complete both reads before returning. */
  readonly submissions: readonly ReviewSubmission[]
  /** Pending invites: counted only, never listed (they have no account or submission). */
  readonly invited?: number
}
export interface SubmissionReviewApi {
  disagreements?: DisagreementsReader
  listExams(signal?: AbortSignal): Promise<readonly ReviewExam[]>
  list(examId: string, signal?: AbortSignal): Promise<SubmissionReviewRoster>
  loadPlayback: SubmissionPlaybackLoader
  loadWork(submissionId: string, signal?: AbortSignal): Promise<SubmissionWorkDetail>
  /** Transcript reads and grader speaker corrections. */
  transcript?: SubmissionTranscriptApi
  /** GET /GradeApproval and POST /ApproveGrades (task 12.4); the page hides final grades without it. */
  approval?: GradeApprovalApi
  /** GET /ExportGrades as CSV files (task 15.3). */
  gradeExport?: GradeExportApi
  /** Task 19.1: instructors only; status and start per submission, for Pre-grade class. */
  preGrade?: PreGradeApi
  /** GET /TaDrift (task 20.6): instructors see every TA, a TA only themselves. */
  taDrift?: TaDriftApi
  dispose?(): void
}
export interface SubmissionReviewRow extends ReviewStudent { readonly submission: ReviewSubmission | null }
export type SubmissionReviewGroup = 'all' | 'submitted' | 'not-submitted' | 'needs-attention'
/** A roster-level group or one exact submission status. */
export type SubmissionReviewFilter = SubmissionReviewGroup | StudentSubmissionState

export const REVIEW_STATUS_LABELS: Readonly<Record<StudentSubmissionState, string>> = Object.freeze({
  uploaded: 'Uploaded', transcribing: 'Transcribing', ready_for_grading: 'Ready for review',
  error: 'Processing failed', graded: 'Graded', approved: 'Approved',
})
export const REVIEW_GROUP_LABELS: Readonly<Record<SubmissionReviewGroup, string>> = Object.freeze({
  all: 'All students', submitted: 'Submitted', 'not-submitted': 'Not submitted', 'needs-attention': 'Needs attention',
})
const FILTERS: readonly string[] = [...Object.keys(REVIEW_GROUP_LABELS), ...STUDENT_SUBMISSION_STATES]

/** Reads a filter from untrusted input such as the URL; anything unknown shows all students. */
export function parseSubmissionReviewFilter(value: string | null): SubmissionReviewFilter {
  return value !== null && FILTERS.includes(value) ? value as SubmissionReviewFilter : 'all'
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const text = (value: unknown, max = 255): value is string => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= max * 2 && Array.from(value).length <= max && !/[\p{Cc}\p{Cs}]/u.test(value)
const uuid = (value: unknown): value is string => typeof value === 'string' && UUID.exec(value)?.[0] === value
const invalid = (): never => { throw new Error('The roster and submission information could not be verified. Reload the list; no missing-submission status has been inferred.') }
function timestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value !== value.trim()) return false
  try { dueAtToLocalInput(value); return true } catch { return false }
}

export function validateReviewExams(exams: readonly ReviewExam[]): readonly ReviewExam[] {
  if (!Array.isArray(exams) || exams.length > 1000) return invalid()
  const seen = new Set<string>()
  const validated: ReviewExam[] = []
  for (const exam of exams) {
    if (!exam || !isSubmissionId(exam.examId) || !text(exam.title) || !text(exam.courseName) || seen.has(exam.examId)) return invalid()
    seen.add(exam.examId)
    validated.push(Object.freeze({ examId: exam.examId, title: exam.title, courseName: exam.courseName }))
  }
  return Object.freeze(validated)
}

/** A failed/partial roster read is an error, never a list of "not submitted" students. */
export function buildSubmissionReviewRows(roster: SubmissionReviewRoster, examId: string): readonly SubmissionReviewRow[] {
  if (!isSubmissionId(examId) || !roster || roster.examId !== examId || !Array.isArray(roster.students) ||
      !Array.isArray(roster.submissions) || roster.students.length > 1000 || roster.submissions.length > 1000) return invalid()
  const students = new Map<string, ReviewStudent>()
  for (const student of roster.students) {
    if (!student || !uuid(student.studentId) || !text(student.email, 320) || !student.email.includes('@') ||
        (student.fullName !== null && !text(student.fullName)) || students.has(student.studentId.toLowerCase())) return invalid()
    students.set(student.studentId.toLowerCase(), Object.freeze({ studentId: student.studentId, fullName: student.fullName, email: student.email }))
  }
  const submissions = new Map<string, ReviewSubmission>()
  const submissionIds = new Set<string>()
  for (const submission of roster.submissions) {
    if (!submission || !isSubmissionId(submission.submissionId) || !uuid(submission.studentId) ||
        !students.has(submission.studentId.toLowerCase()) || submissions.has(submission.studentId.toLowerCase()) ||
        submissionIds.has(submission.submissionId) || !(STUDENT_SUBMISSION_STATES as readonly unknown[]).includes(submission.status) ||
        (submission.errorMessage !== null && typeof submission.errorMessage !== 'string') ||
        typeof submission.hasReport !== 'boolean' || !timestamp(submission.uploadedAt) || (submission.durationMs !== null &&
          (typeof submission.durationMs !== 'number' || !Number.isSafeInteger(submission.durationMs) || submission.durationMs < 0))) return invalid()
    submissionIds.add(submission.submissionId)
    submissions.set(submission.studentId.toLowerCase(), Object.freeze({ submissionId: submission.submissionId,
      studentId: submission.studentId, status: submission.status,
      errorMessage: text(submission.errorMessage, 1000) ? submission.errorMessage : null, uploadedAt: submission.uploadedAt,
      durationMs: submission.durationMs, hasReport: submission.hasReport }))
  }
  return Object.freeze([...students.entries()].map(([id, student]) => Object.freeze({ ...student, submission: submissions.get(id) ?? null }))
    .sort((a, b) => (a.fullName ?? a.email).localeCompare(b.fullName ?? b.email) || a.email.localeCompare(b.email)))
}

export function submissionReviewCounts(rows: readonly SubmissionReviewRow[]) {
  const submitted = rows.filter((row) => row.submission !== null).length
  return { total: rows.length, submitted, notSubmitted: rows.length - submitted,
    needsAttention: rows.filter((row) => row.submission?.status === 'error').length }
}

export function submissionStatusCounts(rows: readonly SubmissionReviewRow[]): Readonly<Record<StudentSubmissionState, number>> {
  const counts = Object.fromEntries(STUDENT_SUBMISSION_STATES.map((status) => [status, 0])) as Record<StudentSubmissionState, number>
  for (const row of rows) if (row.submission) counts[row.submission.status]++
  return Object.freeze(counts)
}

export function filterSubmissionReviewRows(rows: readonly SubmissionReviewRow[], filter: SubmissionReviewFilter, search: string) {
  const query = search.trim().toLocaleLowerCase()
  return rows.filter((row) => (!query || `${row.fullName ?? ''} ${row.email}`.toLocaleLowerCase().includes(query)) &&
    (filter === 'all' || (filter === 'submitted' && row.submission !== null) ||
      (filter === 'not-submitted' && row.submission === null) || (filter === 'needs-attention' && row.submission?.status === 'error') ||
      row.submission?.status === filter))
}
