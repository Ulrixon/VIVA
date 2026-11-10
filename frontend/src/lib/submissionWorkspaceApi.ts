import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import type { SavedCriterion } from './examBuilder'
import { parseSavedRubric } from './examBuilderApi'
import { isSubmissionId } from './submissionPlaybackApi'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'

export interface SubmissionWorkspaceDetail {
  readonly submissionId: string
  readonly examId: string
  readonly examTitle: string
  readonly status: string
  readonly rubric: readonly SavedCriterion[]
  readonly totalPoints: string
}
export interface SubmissionWorkspaceApi {
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionWorkspaceDetail>
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function invalid(): never { throw new ApiClientError(503, 'The grading workspace response could not be verified. Retry loading the workspace.') }

/** Grader-only rubric/context. GET /Transcript owns transcript reads and swaps. */
export function parseSubmissionWorkspace(value: unknown, submissionId: string): SubmissionWorkspaceDetail {
  if (!isSubmissionId(submissionId) || !record(value) || value.submission_id !== submissionId || !isSubmissionId(value.exam_id) ||
      typeof value.exam_title !== 'string' || !value.exam_title.trim() ||
      typeof value.status !== 'string' || !(STUDENT_SUBMISSION_STATES as readonly string[]).includes(value.status) ||
      !record(value.rubric) || typeof value.rubric.total_points !== 'string' || !/^\d{1,5}\.\d{2}$/.test(value.rubric.total_points)) return invalid()
  const rubric = parseSavedRubric(value.rubric.criteria, invalid)
  return { submissionId, examId: value.exam_id, examTitle: value.exam_title, status: value.status,
    rubric, totalPoints: value.rubric.total_points }
}

export function workspaceErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to open the grading workspace.'
  if (status === 403) return 'You do not have permission to grade this submission. Ask the instructor to check your assignment.'
  if (status === 404) return 'This submission or its grading workspace is unavailable. Return to the submissions list.'
  return 'The grading workspace could not be loaded. Check your connection and retry.'
}

/** No mock fallback. The verified actor token is supplied by the existing API client. */
export function createSubmissionWorkspaceApi(client: Pick<AuthenticatedApiClient, 'get'>): SubmissionWorkspaceApi {
  return { async load(submissionId, signal) {
    if (!isSubmissionId(submissionId)) throw new ApiClientError(400, 'Use a valid submission ID.')
    signal?.throwIfAborted()
    const response = await client.get('/SubmissionWorkspace', signal, { submission_id: submissionId })
    signal?.throwIfAborted()
    return parseSubmissionWorkspace(response, submissionId)
  } }
}
