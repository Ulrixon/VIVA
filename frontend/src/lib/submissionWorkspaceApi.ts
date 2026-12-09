import { summaryApi } from './summaryReview'
import type { SummaryApi } from './summaryReview'
import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient, AuthenticatedUploadClient } from './authenticatedApiClient'
import type { CriterionEvidenceApi } from './criterionEvidence'
import type { SavedCriterion } from './examBuilder'
import { parseSavedRubric } from './examBuilderApi'
import type { AiSuggestion, SavedScore, ScoreRequest } from './gradingScores'
import { parseScoreResponse, parseWorkspaceScores } from './gradingScores'
import { isSubmissionId } from './submissionPlaybackApi'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'

export interface SubmissionWorkspaceDetail {
  readonly submissionId: string
  readonly examId: string
  readonly examTitle: string
  readonly status: string
  readonly rubric: readonly SavedCriterion[]
  readonly totalPoints: string
  /** Task 12.3: the caller's own saved scores and the offered AI suggestions; empty before the backend has them. */
  readonly suggestionVerdicts?: readonly { criterionId: string; status: 'unsupported' | 'failed' }[]
  readonly myScores: readonly SavedScore[]
  readonly aiSuggestions: readonly AiSuggestion[]
}
/** Task 13.2: the job states of schema section 29 (docs/api/grading-jobs-contract.md). */
export type GradingJobState = 'queued' | 'running' | 'done' | 'failed'
export interface GradingJob {
  readonly jobId: string
  readonly state: GradingJobState
  /** A reason code when failed (slice A codes such as `arc_timeout`, or a reply-check code); otherwise null. */
  readonly reason: string | null
  /** When the job was queued (ISO time); the banner flags a job left waiting. Absent only in demo data. */
  readonly requestedAt?: string
}
export interface SubmissionWorkspaceApi {
  readonly summaries?: SummaryApi
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionWorkspaceDetail>
  /** Task 12.3: POST /SubmitScore. Absent when the client cannot write; the score controls are then hidden. */
  submitScore?(request: ScoreRequest, signal?: AbortSignal): Promise<SavedScore>
  /** Task 13.2: start ARC preliminary grading; a duplicate start returns the existing job. Absent until slice B; the button is then hidden. */
  startGrading?(submissionId: string, signal?: AbortSignal): Promise<GradingJob>
  /** Task 13.2: the submission's latest grading job, or null when none was started. */
  gradingStatus?(submissionId: string, signal?: AbortSignal): Promise<GradingJob | null>
  /** Task 19.2: queue an ARC draft feedback summary for 19.3's review; a duplicate start returns the existing job. */
  startSummary?(submissionId: string, signal?: AbortSignal): Promise<GradingJob>
  /** Task 19.2: the submission's latest draft summary job, or null when none was started. */
  summaryStatus?(submissionId: string, signal?: AbortSignal): Promise<GradingJob | null>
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
  const scores = parseWorkspaceScores(value, rubric, invalid)
  const raw = value.suggestion_verdicts ?? []
  const seen = new Set(scores.aiSuggestions.map(item => item.criterionId))
  if (!Array.isArray(raw) || raw.length > rubric.length) return invalid()
  const verdicts = raw.map(item => {
    if (!record(item) || !isSubmissionId(item.criterion_id) || seen.has(item.criterion_id) ||
        !rubric.some(c => c.criterion_id === item.criterion_id) || (item.status !== 'unsupported' && item.status !== 'failed')) return invalid()
    seen.add(item.criterion_id)
    return { criterionId: item.criterion_id, status: item.status as 'unsupported' | 'failed' }
  })
  return { submissionId, examId: value.exam_id, examTitle: value.exam_title, status: value.status,
    rubric, totalPoints: value.rubric.total_points, ...scores, ...(verdicts.length ? {suggestionVerdicts: verdicts} : {}) }
}

const GRADING_STATES: readonly string[] = ['queued', 'running', 'done', 'failed']
/** One job from POST /StartPreliminaryGrading or GET /PreliminaryGrading (task 13.2 slice B). */
export function parseGradingJob(value: unknown, submissionId: string): GradingJob {
  const fail = () => { throw new ApiClientError(503, 'The preliminary grading response could not be verified.') }
  if (!record(value) || !isSubmissionId(value.job_id) || value.submission_id !== submissionId ||
      typeof value.state !== 'string' || !GRADING_STATES.includes(value.state)) return fail()
  const reason = value.reason
  if (value.state === 'failed' ? typeof reason !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(reason) : reason !== null) return fail()
  if (typeof value.requested_at !== 'string' || !Number.isFinite(Date.parse(value.requested_at))) return fail()
  return { jobId: value.job_id as string, state: value.state as GradingJobState, reason: reason as string | null, requestedAt: value.requested_at }
}

export function workspaceErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to open the grading workspace.'
  if (status === 403) return 'You do not have permission to grade this submission. Ask the instructor to check your assignment.'
  if (status === 404) return 'This submission or its grading workspace is unavailable. Return to the submissions list.'
  return 'The grading workspace could not be loaded. Check your connection and retry.'
}

/** No mock fallback. The verified actor token is supplied by the existing API client. */
export function createSubmissionWorkspaceApi(client: Pick<AuthenticatedApiClient, 'get'> & Partial<Pick<AuthenticatedUploadClient, 'post200'>>): SubmissionWorkspaceApi {
  const post200 = client.post200
  return { ...(post200 ? {summaries: summaryApi({ get: client.get.bind(client), post200: post200.bind(client) })} : {}), async load(submissionId, signal) {
    if (!isSubmissionId(submissionId)) throw new ApiClientError(400, 'Use a valid submission ID.')
    signal?.throwIfAborted()
    const response = await client.get('/SubmissionWorkspace', signal, { submission_id: submissionId })
    signal?.throwIfAborted()
    return parseSubmissionWorkspace(response, submissionId)
  },
  ...(post200 ? { async submitScore(request: ScoreRequest, signal?: AbortSignal) {
    if (!isSubmissionId(request.submission_id) || !isSubmissionId(request.criterion_id)) throw new ApiClientError(400, 'Use a valid submission ID.')
    // POST /SubmitScore returns 200 with the stored score (contract), not 201.
    return parseScoreResponse(await post200.call(client, '/SubmitScore', request, signal), request)
  },
  async startGrading(submissionId: string, signal?: AbortSignal) {
    if (!isSubmissionId(submissionId)) throw new ApiClientError(400, 'Use a valid submission ID.')
    // A duplicate start returns the existing job (started: false); either way the banner shows the job.
    const reply = await post200.call(client, '/StartPreliminaryGrading', { submission_id: submissionId }, signal)
    return parseGradingJob(record(reply) ? reply.job : null, submissionId)
  },
  async gradingStatus(submissionId: string, signal?: AbortSignal) {
    if (!isSubmissionId(submissionId)) throw new ApiClientError(400, 'Use a valid submission ID.')
    const reply = await client.get('/PreliminaryGrading', signal, { submission_id: submissionId })
    if (!record(reply) || !('job' in reply)) throw new ApiClientError(503, 'The preliminary grading response could not be verified.')
    return reply.job === null ? null : parseGradingJob(reply.job, submissionId)
  },
  async startSummary(submissionId: string, signal?: AbortSignal) {
    if (!isSubmissionId(submissionId)) throw new ApiClientError(400, 'Use a valid submission ID.')
    const reply = await post200.call(client, '/StartDraftSummary', { submission_id: submissionId }, signal)
    return parseGradingJob(record(reply) ? reply.job : null, submissionId)
  },
  async summaryStatus(submissionId: string, signal?: AbortSignal) {
    if (!isSubmissionId(submissionId)) throw new ApiClientError(400, 'Use a valid submission ID.')
    const reply = await client.get('/DraftSummary', signal, { submission_id: submissionId })
    if (!record(reply) || !('job' in reply)) throw new ApiClientError(503, 'The draft summary response could not be verified.')
    return reply.job === null ? null : parseGradingJob(reply.job, submissionId)
  } } : {}) }
}

/**
 * Cited evidence for the real grading page, from the same /SubmissionWorkspace read: the backend stores citations only
 * after the 13.3 checker accepted them, so each one is "accepted".
 * Unscored checker verdicts carry no navigable citations.
 */
export function createWorkspaceEvidenceApi(workspace: Pick<SubmissionWorkspaceApi, 'load'>): CriterionEvidenceApi {
  return { kind: 'backend', async load(submissionId, signal) {
    const { aiSuggestions, suggestionVerdicts = [] } = await workspace.load(submissionId, signal)
    return { submissionId, criteria: [...aiSuggestions.map((item) => ({ criterionId: item.criterionId, suggestionStatus: 'supported' as const,
      citations: item.segmentIds.map((segmentId) => ({ segmentId, validation: 'accepted' as const })) })), ...suggestionVerdicts.map(item => ({ criterionId: item.criterionId, suggestionStatus: item.status, citations: [] }))] }
  } }
}
