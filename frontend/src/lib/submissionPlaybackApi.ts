import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { dueAtToLocalInput } from './examSettings'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'

export interface SubmissionPlayback {
  readonly submissionId: string
  readonly examId: string
  readonly studentName: string
  readonly status: string
  readonly durationMs: number | null
  readonly hasQuestionVideos?: boolean
  readonly video: { readonly url: string; readonly expiresAt: string; readonly mimeType?: string } | null
}

export type SubmissionPlaybackLoader = (submissionId: string, signal?: AbortSignal) => Promise<SubmissionPlayback>
export type PlaybackApiErrorKind = 'unauthorized' | 'forbidden' | 'not-found' | 'unavailable' | 'invalid'

/** Fixed messages only: never expose the response body or a signed viewing URL. */
export class PlaybackApiError extends Error {
  readonly status: number
  readonly kind: PlaybackApiErrorKind
  constructor(status: number, kind: PlaybackApiErrorKind, message: string) {
    super(message)
    this.name = 'PlaybackApiError'
    this.status = status
    this.kind = kind
  }
}

const ID = /^[1-9][0-9]{0,18}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isSubmissionId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const match = ID.exec(value)
  return match !== null && match[0] === value && BigInt(value) <= 9223372036854775807n
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeText(value: unknown, max = 255): value is string {
  return typeof value === 'string' && value.length <= max * 2 && value.trim().length > 0 &&
    Array.from(value).length <= max && !/[\p{Cc}\p{Cs}]/u.test(value)
}

function timestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value !== value.trim()) return false
  try { dueAtToLocalInput(value); return true } catch { return false }
}

function invalidResponse(): never {
  throw new PlaybackApiError(503, 'invalid', 'The submission response could not be verified. Try again or contact the project maintainer.')
}

export function viewLink(value: unknown, report = false): NonNullable<SubmissionPlayback['video']> {
  if (!record(value) || typeof value.url !== 'string' || value.url.length > 8192 ||
      !/^https:\/\/[^/?#\\\s]+\//i.test(value.url) || /[\p{Cc}\s\\]/u.test(value.url) || !timestamp(value.expires_at)) return invalidResponse()
  let url: URL
  try { url = new URL(value.url) } catch { return invalidResponse() }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !url.hostname) return invalidResponse()
  if (value.mime_type !== undefined && (report ? value.mime_type !== 'application/pdf'
    : value.mime_type !== 'video/mp4' && value.mime_type !== 'video/webm')) return invalidResponse()
  return Object.freeze({ url: value.url, expiresAt: value.expires_at,
    ...(value.mime_type ? { mimeType: value.mime_type as string } : {}) })
}

/** Map only the playback fields; signed URLs remain transient in the player. */
export function parseSubmissionPlayback(value: unknown, submissionId: string): SubmissionPlayback {
  if (!isSubmissionId(submissionId)) throw new PlaybackApiError(400, 'invalid', 'Enter a valid submission ID.')
  if (!record(value) || value.submission_id !== submissionId || !isSubmissionId(value.exam_id) ||
      !record(value.student) || typeof value.student.student_id !== 'string' || UUID.exec(value.student.student_id)?.[0] !== value.student.student_id ||
      !safeText(value.student.email, 320) || !value.student.email.includes('@') ||
      (value.student.full_name !== null && !safeText(value.student.full_name)) ||
      typeof value.status !== 'string' || !(STUDENT_SUBMISSION_STATES as readonly string[]).includes(value.status) ||
      (value.duration_ms !== null && (typeof value.duration_ms !== 'number' || !Number.isSafeInteger(value.duration_ms) || value.duration_ms < 0)) ||
      !timestamp(value.uploaded_at) || typeof value.is_active !== 'boolean' || typeof value.has_report !== 'boolean' ||
      (value.error_message !== null && !safeText(value.error_message, 2000))) return invalidResponse()
  const video = value.video === null ? null : viewLink(value.video)
  if (value.has_report !== (value.report !== null)) return invalidResponse()
  if (value.report !== null) viewLink(value.report, true)
  return Object.freeze({ submissionId, examId: value.exam_id, studentName: (value.student.full_name ?? value.student.email) as string,
    status: value.status, durationMs: value.duration_ms as number | null, video,
    ...(Array.isArray(value.question_videos) && value.question_videos.length ? { hasQuestionVideos: true } : {}) })
}

function apiError(failure: unknown): PlaybackApiError {
  if (failure instanceof PlaybackApiError) return failure
  const status = failure instanceof ApiClientError ? failure.status : 503
  if (status === 401) return new PlaybackApiError(401, 'unauthorized', 'Your session has expired or your account is inactive. Sign in again.')
  if (status === 403) return new PlaybackApiError(403, 'forbidden', 'You do not have permission to view this submission. Ask the instructor to check your assignment.')
  if (status === 404) return new PlaybackApiError(404, 'not-found', 'The submission was not found, or the submission service is not available yet.')
  return new PlaybackApiError(status, 'unavailable', 'The video information could not be loaded. Check your connection and try again.')
}

/** Initial reads and signed-link refreshes use the same authenticated endpoint. */
export function createSubmissionPlaybackApi(client: Pick<AuthenticatedApiClient, 'get'>): { load: SubmissionPlaybackLoader } {
  return {
    async load(submissionId, signal) {
      signal?.throwIfAborted()
      if (!isSubmissionId(submissionId)) throw new PlaybackApiError(400, 'invalid', 'Enter a valid submission ID.')
      try {
        const response = await client.get('/IndividualSubmission', signal, { submission_id: submissionId })
        signal?.throwIfAborted()
        const playback = parseSubmissionPlayback(response, submissionId)
        signal?.throwIfAborted()
        return playback
      } catch (failure) {
        signal?.throwIfAborted()
        throw apiError(failure)
      }
    },
  }
}
