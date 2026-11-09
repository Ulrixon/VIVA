import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import type { SavedCriterion } from './examBuilder'
import { parseSavedRubric } from './examBuilderApi'
import { isSubmissionId } from './submissionPlaybackApi'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'

export interface WorkspaceSegment {
  readonly segmentId: string
  readonly segmentNo: number
  readonly startMs: number
  readonly endMs: number
  readonly speaker: 'student' | 'examiner' | 'unknown'
  readonly text: string
}
export interface WorkspaceTranscript {
  readonly status: 'pending' | 'processing' | 'ready' | 'failed' | 'unavailable'
  readonly segments: readonly WorkspaceSegment[]
  readonly speakersSwapped: boolean
  readonly attempts: number
  readonly completedAt: string | null
}
export interface SubmissionWorkspaceDetail {
  readonly submissionId: string
  readonly examId: string
  readonly examTitle: string
  readonly status: string
  readonly rubric: readonly SavedCriterion[]
  readonly totalPoints: string
  readonly transcript: WorkspaceTranscript
}
export interface SubmissionWorkspaceApi {
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionWorkspaceDetail>
}

const TRANSCRIPT_STATES = ['pending', 'processing', 'ready', 'failed', 'unavailable'] as const
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function invalid(): never { throw new ApiClientError(503, 'The grading workspace response could not be verified. Retry loading the workspace.') }
function integer(value: unknown, min = 0): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= min }

/** Only stored, backend-mapped roles reach the view; no diarization or provider inference. */
export function parseSubmissionWorkspace(value: unknown, submissionId: string): SubmissionWorkspaceDetail {
  if (!isSubmissionId(submissionId) || !record(value) || value.submission_id !== submissionId || !isSubmissionId(value.exam_id) ||
      typeof value.exam_title !== 'string' || !value.exam_title.trim() ||
      typeof value.status !== 'string' || !(STUDENT_SUBMISSION_STATES as readonly string[]).includes(value.status) ||
      !record(value.rubric) || typeof value.rubric.total_points !== 'string' || !/^\d{1,5}\.\d{2}$/.test(value.rubric.total_points) ||
      !record(value.transcript)) return invalid()
  const rubric = parseSavedRubric(value.rubric.criteria, invalid)
  const transcript = value.transcript
  if (typeof transcript.status !== 'string' || !(TRANSCRIPT_STATES as readonly string[]).includes(transcript.status) ||
      typeof transcript.speakers_swapped !== 'boolean' || !integer(transcript.attempts) ||
      !(transcript.completed_at === null || typeof transcript.completed_at === 'string' && Number.isFinite(Date.parse(transcript.completed_at))) ||
      !Array.isArray(transcript.segments)) return invalid()
  const ids = new Set<string>()
  let previousNo = 0
  const segments = transcript.segments.map((segment: unknown): WorkspaceSegment => {
    if (!record(segment) || !isSubmissionId(segment.segment_id) || ids.has(segment.segment_id) ||
        !integer(segment.segment_no, 1) || segment.segment_no <= previousNo || !integer(segment.start_ms) ||
        !integer(segment.end_ms, 1) || segment.end_ms <= segment.start_ms ||
        !['student', 'examiner', 'unknown'].includes(segment.speaker as string) ||
        typeof segment.text !== 'string' || !segment.text.trim()) return invalid()
    ids.add(segment.segment_id); previousNo = segment.segment_no
    return Object.freeze({ segmentId: segment.segment_id, segmentNo: segment.segment_no, startMs: segment.start_ms,
      endMs: segment.end_ms, speaker: segment.speaker as WorkspaceSegment['speaker'], text: segment.text })
  })
  if (transcript.status !== 'ready' && segments.length) return invalid()
  return { submissionId, examId: value.exam_id, examTitle: value.exam_title, status: value.status,
    rubric, totalPoints: value.rubric.total_points, transcript: { status: transcript.status as WorkspaceTranscript['status'],
      segments, speakersSwapped: transcript.speakers_swapped, attempts: transcript.attempts, completedAt: transcript.completed_at as string | null } }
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
