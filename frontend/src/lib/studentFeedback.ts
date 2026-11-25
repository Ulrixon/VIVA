import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { ApiClientError } from './authenticatedApiClient'
import type { StudentExamsApi } from './studentExamsTypes'
import { isSubmissionId, parseSignedViewingLink } from './submissionPlaybackApi'
import type { SubmissionPlayback } from './submissionPlaybackApi'

export interface FeedbackCriterion {
  id: string
  name: string
  score: string
  maxPoints: string
  comment: string | null
  startMs: number | null
}
export type StudentFeedback = { state: 'pending'; title: string } | {
  state: 'approved'; title: string; criteria: FeedbackCriterion[]; playback: SubmissionPlayback
}
export type FeedbackReader = (examId: string, signal?: AbortSignal) => Promise<StudentFeedback>
const record = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item)
const points = (v: unknown): v is string => typeof v === 'string' && /^\d{1,3}(\.\d{1,2})?$/.test(v)
const invalid = (): never => { throw new ApiClientError(503, 'Feedback could not be verified.') }

// GET /Feedback is designated in Roles and Permissions. Keep the proposed 16.1 wire shape at this boundary.
export function readFeedback(raw: unknown, studentId: string, examId: string, submissionId: string, title: string): StudentFeedback {
  if (!record(raw) || raw.student_id !== studentId || raw.exam_id !== examId || raw.submission_id !== submissionId) return invalid()
  if (raw.approved === false) return { state: 'pending', title }
  if (raw.approved !== true || !Array.isArray(raw.criteria) || raw.criteria.length > 20) return invalid()
  const ids = new Set<string>()
  const criteria = raw.criteria.map((item: unknown): FeedbackCriterion => {
    if (!record(item) || !isSubmissionId(item.criterion_id) || ids.has(item.criterion_id) ||
        typeof item.name !== 'string' || !item.name.trim() || !points(item.score) || !points(item.max_points) ||
        Number(item.score) > Number(item.max_points) || (item.comment !== null && typeof item.comment !== 'string')) return invalid()
    ids.add(item.criterion_id)
    const ms = item.evidence_start_ms
    if (ms != null && !(typeof ms === 'number' && Number.isSafeInteger(ms) && ms >= 0)) return invalid()
    return { id: item.criterion_id, name: item.name, score: item.score, maxPoints: item.max_points,
      comment: item.comment, startMs: typeof ms === 'number' ? ms : null }
  })
  return { state: 'approved', title, criteria, playback: { submissionId, examId, status: 'approved', durationMs: null,
    studentName: 'Your response', video: raw.video === null ? null : parseSignedViewingLink(raw.video) } }
}

export function createFeedbackReader(studentId: string, exams: StudentExamsApi, client: Pick<AuthenticatedApiClient, 'get'>): FeedbackReader {
  return async (examId, signal) => {
    if (!isSubmissionId(examId)) throw new ApiClientError(404, 'Exam unavailable.')
    const exam = (await exams.list(studentId, signal)).find(row => row.exam_id === examId)
    if (!exam?.submission) throw new ApiClientError(404, 'Exam unavailable.')
    if (exam.submission.status !== 'approved') return { state: 'pending', title: exam.title }
    const id = exam.submission.submission_id
    const raw = await client.get('/Feedback', signal, { submission_id: id })
    signal?.throwIfAborted()
    return readFeedback(raw, studentId, examId, id, exam.title)
  }
}
