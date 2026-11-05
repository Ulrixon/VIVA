import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { isSubmissionId, parseSubmissionPlayback, PlaybackApiError } from './submissionPlaybackApi'
import type { SubmissionPlayback } from './submissionPlaybackApi'

export interface SubmissionReportLink {
  readonly url: string
  readonly expiresAt: string
  readonly filename?: string
}
export interface SubmissionWorkDetail {
  readonly playback: SubmissionPlayback
  readonly report: SubmissionReportLink | null
  readonly uploadedAt: string | null
}
export type SubmissionWorkLoader = (submissionId: string, signal?: AbortSignal) => Promise<SubmissionWorkDetail>
export interface SubmissionWorkApi { loadWork: SubmissionWorkLoader }

/** Reuse the same contract validator, retaining only report/view metadata. */
export function parseSubmissionWorkDetail(value: unknown, submissionId: string): SubmissionWorkDetail {
  const playback = parseSubmissionPlayback(value, submissionId)
  // parseSubmissionPlayback has already verified every report URL/timestamp.
  const response = value as { uploaded_at: string; report: { url: string; expires_at: string } | null }
  return Object.freeze({ playback, uploadedAt: response.uploaded_at,
    report: response.report === null ? null : Object.freeze({ url: response.report.url, expiresAt: response.report.expires_at, filename: 'written-report.pdf' }) })
}

function failure(error: unknown): PlaybackApiError {
  if (error instanceof PlaybackApiError) return error
  const status = error instanceof ApiClientError ? error.status : 503
  if (status === 401) return new PlaybackApiError(401, 'unauthorized', 'Your session has expired. Sign in again to view this submission.')
  if (status === 403) return new PlaybackApiError(403, 'forbidden', 'You do not have permission to view this submission.')
  if (status === 404) return new PlaybackApiError(404, 'not-found', 'The submission was not found, or the submission service is not available yet.')
  return new PlaybackApiError(status, 'unavailable', 'The submission could not be loaded. Check your connection and retry.')
}

/** Video and report renew through the existing GET /IndividualSubmission. */
export function createSubmissionWorkApi(client: Pick<AuthenticatedApiClient, 'get'>): SubmissionWorkApi {
  return {
    async loadWork(submissionId, signal) {
      signal?.throwIfAborted()
      if (!isSubmissionId(submissionId)) throw new PlaybackApiError(400, 'invalid', 'Enter a valid submission ID.')
      try {
        const response = await client.get('/IndividualSubmission', signal, { submission_id: submissionId })
        signal?.throwIfAborted()
        return parseSubmissionWorkDetail(response, submissionId)
      } catch (error) { signal?.throwIfAborted(); throw failure(error) }
    },
  }
}
