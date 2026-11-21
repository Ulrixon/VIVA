import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient, AuthenticatedUploadClient } from './authenticatedApiClient'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'
import type { StudentSubmissionState } from './studentExamsTypes'

/** Task 12.4: GET /GradeApproval and POST /ApproveGrades (docs/api/grade-approval-contract.md). */
export interface GradeApprovalRow {
  readonly submissionId: string
  readonly studentId: string
  readonly fullName: string | null
  readonly email: string
  readonly status: StudentSubmissionState
  /** Criteria the main grader has scored. */
  readonly scored: number
  /** The main grader's total as decimal text ("14.5"); null before anyone saves a main score. */
  readonly score: string | null
  readonly complete: boolean
}
export interface GradeApprovalState {
  readonly examId: string
  readonly title: string
  readonly criteriaCount: number
  readonly pointsPossible: string
  /** Actively rostered students, with or without a submission. */
  readonly rostered: number
  readonly approval: { readonly approvedAt: string; readonly approvedBy: { readonly fullName: string | null; readonly email: string } | null } | null
  readonly submissions: readonly GradeApprovalRow[]
}
export interface GradeApprovalApi {
  read(examId: string, signal?: AbortSignal): Promise<GradeApprovalState>
  approve(examId: string): Promise<GradeApprovalState>
}

const ID = /^[1-9][0-9]{0,18}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DECIMAL = /^(0|[1-9][0-9]{0,5})(\.[0-9]*[1-9])?$/
const UTC_SECONDS = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/
const MAX_SUBMISSIONS = 1000

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const optionalName = (value: unknown) => value === null || text(value, 255)

function invalid(): never {
  throw new ApiClientError(503, 'The final grades could not be verified. Reload to check them again.')
}

/** Strict reading of the reply: anything unexpected is an error, never a grade shown as final. */
export function parseGradeApproval(value: unknown, examId: string): GradeApprovalState {
  if (!record(value) || value.exam_id !== examId || !text(value.title, 255) || !count(value.criteria_count) ||
      typeof value.points_possible !== 'string' || !DECIMAL.test(value.points_possible) || !count(value.rostered) ||
      !Array.isArray(value.submissions) || value.submissions.length > MAX_SUBMISSIONS) return invalid()
  let approval: GradeApprovalState['approval'] = null
  if (value.approval !== null) {
    const raw = value.approval
    if (!record(raw) || typeof raw.approved_at !== 'string' || !UTC_SECONDS.test(raw.approved_at) ||
        (raw.approved_by !== null && (!record(raw.approved_by) || !optionalName(raw.approved_by.full_name) || !text(raw.approved_by.email, 320)))) return invalid()
    const by = raw.approved_by as Record<string, unknown> | null
    approval = { approvedAt: raw.approved_at, approvedBy: by && { fullName: by.full_name as string | null, email: by.email as string } }
  }
  const criteriaCount = value.criteria_count
  const seen = new Set<string>()
  const submissions = value.submissions.map((item: unknown): GradeApprovalRow => {
    if (!record(item) || typeof item.submission_id !== 'string' || !ID.test(item.submission_id) || seen.has(item.submission_id) ||
        typeof item.student_id !== 'string' || !UUID.test(item.student_id) || !optionalName(item.full_name) || !text(item.email, 320) ||
        !(STUDENT_SUBMISSION_STATES as readonly unknown[]).includes(item.status) || !count(item.scored) || item.scored > criteriaCount ||
        (item.score !== null && (typeof item.score !== 'string' || !DECIMAL.test(item.score))) || typeof item.complete !== 'boolean' ||
        item.complete !== (criteriaCount > 0 && item.score !== null && item.scored === criteriaCount)) return invalid()
    seen.add(item.submission_id)
    return { submissionId: item.submission_id, studentId: item.student_id, fullName: item.full_name as string | null, email: item.email,
      status: item.status as StudentSubmissionState, scored: item.scored, score: item.score as string | null, complete: item.complete }
  })
  if (approval && submissions.some((item) => item.status !== 'approved')) return invalid()
  return { examId, title: value.title, criteriaCount, pointsPossible: value.points_possible, rostered: value.rostered, approval, submissions }
}

export function gradeApprovalCounts(state: GradeApprovalState) {
  const complete = state.submissions.filter((item) => item.complete).length
  return { submitted: state.submissions.length, complete, incomplete: state.submissions.length - complete,
    notSubmitted: Math.max(0, state.rostered - state.submissions.length) }
}

/** Approval is all or nothing: every submission fully scored, and at least one submission. */
export function canApprove(state: GradeApprovalState): boolean {
  return state.approval === null && state.criteriaCount > 0 && state.submissions.length > 0 && state.submissions.every((item) => item.complete)
}

export function approvalErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again, then approve the grades.'
  if (status === 403) return 'Only an instructor of this course can approve its grades.'
  if (status === 404) return 'This exam no longer exists. Choose another exam.'
  if (status === 409) return 'Not approved: the grades changed, or they were already approved. The final grades below are reloaded.'
  return 'The result is unknown. The final grades below are reloaded; check them before trying again.'
}

export function createGradeApprovalApi(client: Pick<AuthenticatedApiClient, 'get'> & Pick<AuthenticatedUploadClient, 'post200'>): GradeApprovalApi {
  return {
    async read(examId, signal) {
      if (!ID.test(examId)) return invalid()
      return parseGradeApproval(await client.get('/GradeApproval', signal, { exam_id: examId }), examId)
    },
    async approve(examId) {
      if (!ID.test(examId)) return invalid()
      const state = parseGradeApproval(await client.post200('/ApproveGrades', { exam_id: examId }), examId)
      if (!state.approval || !state.submissions.length) return invalid()
      return state
    },
  }
}
