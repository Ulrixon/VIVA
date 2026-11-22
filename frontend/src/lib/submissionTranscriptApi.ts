import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedUploadClient } from './authenticatedApiClient'
import { isSubmissionId } from './submissionPlaybackApi'
import { dueAtToLocalInput } from './examSettings'

/** Transcript reads, grader corrections and the legacy recording-wide swap. */
export type TranscriptSpeaker = 'examiner' | 'student' | 'unknown'
export interface SpeakerRole {
  readonly rawSpeaker: string
  readonly speaker: TranscriptSpeaker
  readonly speechMs: number
}
export interface SpeakerMapping {
  readonly submissionId: string
  readonly speakersSwapped: boolean
  readonly speakers: readonly SpeakerRole[]
}
export interface TranscriptSegment {
  readonly segmentId: string
  readonly segmentNo: number
  readonly startMs: number
  readonly endMs: number
  readonly speaker: TranscriptSpeaker
  /** Present only while this segment differs from its saved baseline mapping. */
  readonly originalSpeaker?: TranscriptSpeaker
  readonly rawSpeaker: string
  readonly text: string
}
export interface SubmissionTranscript extends SpeakerMapping {
  readonly speakerRevision?: number
  readonly canCorrectSpeakers?: boolean
  readonly speechModel: string
  readonly completedAt: string
  readonly segments: readonly TranscriptSegment[]
}
export type SpeakerCorrection = { scope: 'all_student' } | { scope: 'segment'; segmentId: string; speaker: TranscriptSpeaker }
export interface SubmissionTranscriptApi {
  load(submissionId: string, signal?: AbortSignal): Promise<SubmissionTranscript>
  correct(submissionId: string, revision: number, correction: SpeakerCorrection, signal?: AbortSignal): Promise<SubmissionTranscript>
  /** The state wanted, not a toggle: a repeated request cannot undo itself. */
  swap(submissionId: string, speakersSwapped: boolean, signal?: AbortSignal): Promise<SpeakerMapping>
}

export type TranscriptApiErrorKind = 'unauthorized' | 'forbidden' | 'not-found' | 'not-ready' | 'locked' | 'conflict' | 'unavailable' | 'invalid'

/** Fixed messages only: never expose the response body. */
export class TranscriptApiError extends Error {
  readonly status: number
  readonly kind: TranscriptApiErrorKind
  constructor(status: number, kind: TranscriptApiErrorKind, message: string) {
    super(message)
    this.name = 'TranscriptApiError'
    this.status = status
    this.kind = kind
  }
}

const SPEAKERS: readonly string[] = ['examiner', 'student', 'unknown']
const MAX_INT = 2_147_483_647

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function keys(value: Record<string, unknown>, names: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === names.length && names.every((name) => own.includes(name))
}
function count(value: unknown, min = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}
function rawSpeaker(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 10 && !/[\p{Cc}\p{Cs}]/u.test(value)
}
// Spoken text: tabs and line breaks are allowed, other control characters are not.
function spoken(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 20_000 && !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\t\n\r]/g, ''))
}
function timestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value !== value.trim()) return false
  try { dueAtToLocalInput(value); return true } catch { return false }
}

function invalid(): never {
  throw new TranscriptApiError(503, 'invalid', 'The transcript response could not be verified. Reload the transcript.')
}

function speakerRoles(value: unknown): SpeakerRole[] {
  if (!Array.isArray(value)) return invalid()
  const roles = value.map((entry: unknown): SpeakerRole => {
    if (!record(entry) || !keys(entry, ['raw_speaker', 'speaker', 'speech_ms']) || !rawSpeaker(entry.raw_speaker) ||
        typeof entry.speaker !== 'string' || !SPEAKERS.includes(entry.speaker) || !count(entry.speech_ms)) return invalid()
    return Object.freeze({ rawSpeaker: entry.raw_speaker, speaker: entry.speaker as TranscriptSpeaker, speechMs: entry.speech_ms })
  })
  if (new Set(roles.map((role) => role.rawSpeaker)).size !== roles.length) return invalid()
  return roles
}

export function parseSpeakerMapping(value: unknown, submissionId: string, speakersSwapped: boolean): SpeakerMapping {
  if (!record(value) || !keys(value, ['submission_id', 'speakers_swapped', 'speakers']) ||
      value.submission_id !== submissionId || value.speakers_swapped !== speakersSwapped) return invalid()
  return Object.freeze({ submissionId, speakersSwapped, speakers: Object.freeze(speakerRoles(value.speakers)) })
}

export function parseSubmissionTranscript(value: unknown, submissionId: string): SubmissionTranscript {
  if (!record(value)) return invalid()
  const annotated = 'speaker_revision' in value
  const metadata = annotated ? ['speaker_revision', 'can_correct_speakers'] : []
  if (!keys(value, ['submission_id', 'speakers_swapped', 'speakers', 'speech_model', 'completed_at', 'segments', ...metadata]) ||
      (annotated && (!count(value.speaker_revision) || value.speaker_revision > MAX_INT || typeof value.can_correct_speakers !== 'boolean')) ||
      value.submission_id !== submissionId || typeof value.speakers_swapped !== 'boolean' ||
      typeof value.speech_model !== 'string' || value.speech_model.trim() === '' || value.speech_model.length > 60 ||
      !timestamp(value.completed_at) || !Array.isArray(value.segments) || value.segments.length === 0) return invalid()
  const speakers = speakerRoles(value.speakers)
  const roles = new Map(speakers.map((role) => [role.rawSpeaker, role.speaker]))
  const segments = value.segments.map((entry: unknown, index): TranscriptSegment => {
    if (!record(entry)) return invalid()
    const corrected = 'original_speaker' in entry
    if (!keys(entry, ['segment_id', 'segment_no', 'start_ms', 'end_ms', 'speaker', 'raw_speaker', 'text', ...(corrected ? ['original_speaker'] : [])]) ||
        !isSubmissionId(entry.segment_id) || entry.segment_no !== index + 1 ||
        !count(entry.start_ms) || !count(entry.end_ms, 1) || entry.end_ms > MAX_INT || entry.end_ms <= entry.start_ms ||
        !rawSpeaker(entry.raw_speaker) || !roles.has(entry.raw_speaker) || typeof entry.speaker !== 'string' || !SPEAKERS.includes(entry.speaker) ||
        roles.get(entry.raw_speaker) !== (corrected ? entry.original_speaker : entry.speaker) ||
        entry.original_speaker === entry.speaker || !spoken(entry.text)) return invalid()
    return Object.freeze({ segmentId: entry.segment_id, segmentNo: entry.segment_no, startMs: entry.start_ms, endMs: entry.end_ms,
      ...(corrected ? { originalSpeaker: entry.original_speaker as TranscriptSpeaker } : {}),
      speaker: entry.speaker as TranscriptSpeaker, rawSpeaker: entry.raw_speaker, text: entry.text })
  })
  if (new Set(segments.map((segment) => segment.segmentId)).size !== segments.length) return invalid()
  return Object.freeze({ submissionId, speakersSwapped: value.speakers_swapped, speakers: Object.freeze(speakers),
    ...(annotated ? { speakerRevision: value.speaker_revision as number, canCorrectSpeakers: value.can_correct_speakers as boolean } : {}),
    speechModel: value.speech_model, completedAt: value.completed_at, segments: Object.freeze(segments) })
}

/** The swap reply names each raw speaker's role; relabel the segments already shown from it. */
export function applySpeakerMapping(transcript: SubmissionTranscript, mapping: SpeakerMapping): SubmissionTranscript {
  if (mapping.submissionId !== transcript.submissionId) return invalid()
  const roles = new Map(mapping.speakers.map((role) => [role.rawSpeaker, role.speaker]))
  const segments = transcript.segments.map((segment) => {
    const speaker = roles.get(segment.rawSpeaker)
    if (!speaker) return invalid()
    if (segment.originalSpeaker) {
      const effective = transcript.speakersSwapped === mapping.speakersSwapped ? segment.speaker : flipSpeaker(segment.speaker)
      return Object.freeze({ ...segment, originalSpeaker: speaker, speaker: effective })
    }
    return speaker === segment.speaker ? segment : Object.freeze({ ...segment, speaker })
  })
  return Object.freeze({ ...transcript, speakersSwapped: mapping.speakersSwapped, speakers: mapping.speakers, segments: Object.freeze(segments) })
}

export function flipSpeaker(speaker: TranscriptSpeaker): TranscriptSpeaker {
  return speaker === 'student' ? 'examiner' : speaker === 'examiner' ? 'student' : 'unknown'
}

/** "m:ss", or "h:mm:ss" from one hour. */
export function formatTranscriptTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600), minutes = Math.floor((total % 3600) / 60), seconds = total % 60
  const ss = String(seconds).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${ss}` : `${minutes}:${ss}`
}

export const SPEAKER_LABELS: Readonly<Record<TranscriptSpeaker, string>> = Object.freeze({
  examiner: 'Examiner', student: 'Student', unknown: 'Other speaker',
})

function failure(error: unknown, write: boolean): TranscriptApiError {
  if (error instanceof TranscriptApiError) return error
  const status = error instanceof ApiClientError ? error.status : 503
  if (status === 401) return new TranscriptApiError(401, 'unauthorized', 'Your session has expired or your account is inactive. Sign in again.')
  if (status === 403) return new TranscriptApiError(403, 'forbidden', write
    ? 'You do not have permission to change the speaker labels on this submission.'
    : 'You do not have permission to view this transcript.')
  if (status === 404) return new TranscriptApiError(404, 'not-found', 'The submission was not found, or the transcript service is not available yet.')
  if (write && status === 412) return new TranscriptApiError(412, 'conflict', 'Another grader changed the speaker labels. Reload the transcript before editing again.')
  if (write && status === 422) return new TranscriptApiError(422, 'invalid', 'This speaker correction could not be applied. Reload the transcript.')
  // Writes also conflict if approval or transcription readiness changed since the read.
  if (status === 409) return write
    ? new TranscriptApiError(409, 'locked', 'Speaker labels cannot be edited in the current grading or transcription state. Reload the transcript.')
    : new TranscriptApiError(409, 'not-ready', 'The transcript is not ready yet. It appears here once transcription finishes.')
  return new TranscriptApiError(status, 'unavailable', write
    ? 'The speaker correction may not have been saved. Reload the transcript to check before trying again.'
    : 'The transcript could not be loaded. Check your connection and retry.')
}

export function createSubmissionTranscriptApi(client: Pick<AuthenticatedUploadClient, 'get' | 'post200'>): SubmissionTranscriptApi {
  return {
    async load(submissionId, signal) {
      signal?.throwIfAborted()
      if (!isSubmissionId(submissionId)) throw new TranscriptApiError(400, 'invalid', 'Enter a valid submission ID.')
      try {
        const response = await client.get('/Transcript', signal, { submission_id: submissionId, annotations: 'true' })
        signal?.throwIfAborted()
        return parseSubmissionTranscript(response, submissionId)
      } catch (error) { signal?.throwIfAborted(); throw failure(error, false) }
    },
    async correct(submissionId, revision, correction, signal) {
      signal?.throwIfAborted()
      if (!isSubmissionId(submissionId) || !count(revision) || revision > MAX_INT) return invalid()
      if (correction.scope !== 'all_student' && (correction.scope !== 'segment' ||
          !isSubmissionId(correction.segmentId) || !SPEAKERS.includes(correction.speaker))) return invalid()
      const target = correction.scope === 'segment' ? { segment_id: correction.segmentId, speaker: correction.speaker } : {}
      try {
        const body = { submission_id: submissionId, expected_revision: revision, scope: correction.scope, ...target }
        const response = await client.post200('/Transcript/Speakers', body, signal)
        signal?.throwIfAborted()
        const saved = parseSubmissionTranscript(response, submissionId)
        if (saved.speakerRevision === undefined || saved.speakerRevision < revision ||
            (correction.scope === 'all_student' ? saved.segments.some(s => s.speaker !== 'student')
              : !saved.segments.some(s => s.segmentId === correction.segmentId && s.speaker === correction.speaker))) return invalid()
        return saved
      } catch (error) { signal?.throwIfAborted(); throw failure(error, true) }
    },
    async swap(submissionId, speakersSwapped, signal) {
      signal?.throwIfAborted()
      if (!isSubmissionId(submissionId) || typeof speakersSwapped !== 'boolean') throw new TranscriptApiError(400, 'invalid', 'Enter a valid submission ID.')
      try {
        const response = await client.post200('/SwapSpeakers', { submission_id: submissionId, speakers_swapped: speakersSwapped }, signal)
        signal?.throwIfAborted()
        return parseSpeakerMapping(response, submissionId, speakersSwapped)
      } catch (error) { signal?.throwIfAborted(); throw failure(error, true) }
    },
  }
}
