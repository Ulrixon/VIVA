import fixtureA from '../assets/submission-review/demo-response-a.mp4'
import fixtureB from '../assets/submission-review/demo-response-b.mp4'
import { isSubmissionId, PlaybackApiError } from './submissionPlaybackApi'
import type { ReviewExam, ReviewStudent, SubmissionReviewApi, SubmissionReviewRoster } from './submissionReview'
import { parseSubmissionTranscript, TranscriptApiError } from './submissionTranscriptApi'
import type { SubmissionTranscript } from './submissionTranscriptApi'
import type { SubmissionWorkDetail } from './submissionWorkApi'
import { parseSubmissionWorkspace } from './submissionWorkspaceApi'
import type { GradingJob, SubmissionWorkspaceApi } from './submissionWorkspaceApi'
import { ApiClientError } from './authenticatedApiClient'
import { parseScoreResponse } from './gradingScores'
import type { ScoreRequest } from './gradingScores'

const EXAMS: readonly ReviewExam[] = Object.freeze([
  { examId: '501', title: 'Algorithms oral exam', courseName: 'Demo CS Course' },
  { examId: '502', title: 'Practice oral exam', courseName: 'Demo CS Course' },
  { examId: '503', title: 'Empty roster exam', courseName: 'Demo Seminar' },
])
const STUDENTS: readonly ReviewStudent[] = Object.freeze(Array.from({ length: 8 }, (_, index) => ({
  studentId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  fullName: `Synthetic Student ${String(index + 1).padStart(2, '0')}`,
  email: `student${String(index + 1).padStart(2, '0')}@example.test`,
})))
const STATES = ['uploaded', 'transcribing', 'ready_for_grading', 'graded', 'approved', 'error'] as const
const UPLOADED_AT = '2026-11-02T12:00:00Z'
// Synthetic exchange in the contract's reply shape; SPEAKER_00 talks most, so it starts as the student.
const DEMO_SEGMENTS = Object.freeze([
  ['SPEAKER_01', 0, 4_000, 'Tell me how a stack differs from a queue.'],
  ['SPEAKER_00', 4_000, 12_500, 'A stack is last in, first out, so the newest item leaves first. A queue is first in, first out.'],
  ['SPEAKER_01', 12_500, 15_000, 'Where would you use a stack?'],
  ['SPEAKER_00', 15_000, 22_000, 'For function calls, or for undo, because the most recent action is reversed first.'],
] as const)

// Synthetic rubric for the demo grading workspace, in the /SubmissionWorkspace reply shape.
const DEMO_RUBRIC = Object.freeze([
  { name: 'Explains the data structure', description: 'States how the structure orders items and why.', max_points: '10.00', levels: [
    ['Complete', '10.00', 'Correct order and a clear reason.'], ['Partial', '5.00', 'Correct order, no reason.'], ['Missing', '0.00', 'Order is wrong or absent.']] },
  { name: 'Gives a fitting example', description: 'Names a real use and links it to the structure.', max_points: '5.00', levels: [
    ['Strong', '5.00', 'Use is correct and explained.'], ['Weak', '2.00', 'Use named without a link.'], ['None', '0.00', 'No example.']] },
] as const)

// Task 12.3: a synthetic AI suggestion on the first criterion only, so the demo shows Accept both enabled and disabled.
const DEMO_SUGGESTION = Object.freeze({ criterion: 0, points: '10.00',
  rationale: 'Says a stack is last in, first out and a queue first in, first out, and why the newest item leaves first.' })
const DEMO_SCORES_KEY = 'viva:demo-scores:v1:'
type DemoScoreRow = { criterion_id: string; points: string; decision: string; comment: string | null; ai_suggestion_id: string | null; updated_at: string }

/** Demo scores stay in this browser so a reload shows them, as the real /SubmissionWorkspace read does. */
function demoScores(actorId: string): Record<string, DemoScoreRow[]> {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(DEMO_SCORES_KEY + actorId) ?? '{}')
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, DemoScoreRow[]> : {}
  } catch { return {} }
}
function saveDemoScores(actorId: string, scores: Record<string, DemoScoreRow[]>) {
  try { globalThis.localStorage?.setItem(DEMO_SCORES_KEY + actorId, JSON.stringify(scores)) } catch { /* the demo keeps working without storage */ }
}

/** A demo transcript, built and then checked by the same parser as the real reply. */
function demoTranscript(submissionId: string, swapped: boolean): SubmissionTranscript {
  const role = (raw: string) => (raw === 'SPEAKER_00') !== swapped ? 'student' : 'examiner'
  const speech = (raw: string) => DEMO_SEGMENTS.filter(([speaker]) => speaker === raw).reduce((sum, [, start, end]) => sum + end - start, 0)
  return parseSubmissionTranscript({
    submission_id: submissionId, speakers_swapped: swapped, speech_model: 'demo-synthetic', completed_at: UPLOADED_AT,
    speakers: ['SPEAKER_00', 'SPEAKER_01'].map((raw) => ({ raw_speaker: raw, speaker: role(raw), speech_ms: speech(raw) })),
    segments: DEMO_SEGMENTS.map(([raw, start, end, text], index) => ({ segment_id: String(Number(submissionId) * 100 + index + 1),
      segment_no: index + 1, start_ms: start, end_ms: end, speaker: role(raw), raw_speaker: raw, text })),
  }, submissionId)
}

export interface MockSubmissionReviewOptions {
  readonly delayMs?: number
  readonly fetcher?: typeof fetch
  readonly now?: () => number
  readonly isOnline?: () => boolean
  readonly failures?: { readonly exams?: number; readonly roster?: number; readonly work?: number }
}

/** A valid PDF generated locally; never derived from a real student report. */
export function createSyntheticSubmissionReport(submissionId: string): Blob {
  if (!isSubmissionId(submissionId)) throw new PlaybackApiError(400, 'invalid', 'Use a valid submission ID.')
  const content = `BT /F1 18 Tf 60 730 Td (Synthetic written report) Tj 0 -30 Td /F1 12 Tf (Submission ${submissionId} - demo content only.) Tj 0 -22 Td (No real student work or grading data.) Tj ET\n`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = pdf.length
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new Blob([pdf], { type: 'application/pdf' })
}

/** User-requested mock backend for the instructor review flow; no cloud data reads. */
export function createMockSubmissionReviewApi(actorId: string, { delayMs = 160, fetcher = fetch,
  now = Date.now, isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false,
  failures = {} }: MockSubmissionReviewOptions = {}): SubmissionReviewApi & { workspace: SubmissionWorkspaceApi; dispose(): void } {
  if (typeof actorId !== 'string' || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.exec(actorId)?.[0] !== actorId) {
    throw new PlaybackApiError(401, 'unauthorized', 'Sign in before opening submission review.')
  }
  if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > 20_000) throw new Error('Use a valid mock response delay.')
  const remaining = { exams: 0, roster: 0, work: 0, ...failures }
  const swapped = new Map<string, boolean>()
  const gradingJobs = new Map<string, GradingJob>()
  let nextJobId = 7001
  const blobs = new Map<string, Blob>()
  const urls = new Set<string>()
  let generation = 0
  const check = (signal: AbortSignal | undefined, owner: number) => {
    signal?.throwIfAborted()
    if (owner !== generation) throw new DOMException('The review was closed.', 'AbortError')
  }
  async function delay(signal: AbortSignal | undefined, owner: number, stage: keyof typeof remaining) {
    check(signal, owner)
    if (!isOnline()) throw new PlaybackApiError(503, 'unavailable', 'The demo backend is offline. Reconnect and retry.')
    if (delayMs) await new Promise<void>((resolve, reject) => {
      const finish = () => { signal?.removeEventListener('abort', cancel); resolve() }
      const timer = setTimeout(finish, delayMs)
      const cancel = () => { clearTimeout(timer); reject(new DOMException('The request was cancelled.', 'AbortError')) }
      signal?.addEventListener('abort', cancel, { once: true })
    })
    check(signal, owner)
    if (!isOnline()) throw new PlaybackApiError(503, 'unavailable', 'The demo backend is offline. Reconnect and retry.')
    if (remaining[stage] > 0) { remaining[stage]--; throw new PlaybackApiError(503, 'unavailable', 'Demo submission information could not be loaded. Retry to recover.') }
  }
  function link(blob: Blob) {
    const url = URL.createObjectURL(blob)
    urls.add(url)
    return url
  }
  function roster(examId: string): SubmissionReviewRoster {
    if (!EXAMS.some((exam) => exam.examId === examId)) throw new PlaybackApiError(404, 'not-found', 'This demo exam was not found.')
    return {
      examId, students: examId === '503' ? [] : STUDENTS.map((student) => ({ ...student })),
      submissions: examId === '501' ? STATES.map((status, index) => ({
        submissionId: String(index + 21), studentId: STUDENTS[index].studentId, status,
        errorMessage: status === 'error' ? 'Transcription failed' : null, uploadedAt: UPLOADED_AT,
        durationMs: index % 2 ? 18_000 : 24_000, hasReport: [0, 1, 3, 4].includes(index),
      })) : [],
    }
  }
  async function loadWork(submissionId: string, signal?: AbortSignal): Promise<SubmissionWorkDetail> {
    const owner = generation
    await delay(signal, owner, 'work')
    const row = roster('501').submissions.find((submission) => submission.submissionId === submissionId)
    if (!row) throw new PlaybackApiError(404, 'not-found', 'This demo submission was not found. Students who have not submitted have no work to open.')
    const index = Number(submissionId) - 21
    const asset = index % 2 ? fixtureB : fixtureA
    let blob = blobs.get(asset)
    if (!blob) {
      let response: Response
      try { response = await fetcher(asset, { signal, credentials: 'omit', redirect: 'error' }) }
      catch { check(signal, owner); throw new PlaybackApiError(503, 'unavailable', 'The demo video could not be loaded. Check your connection and retry.') }
      if (!response.ok) throw new PlaybackApiError(503, 'unavailable', 'The demo video could not be loaded. Check your connection and retry.')
      blob = await response.blob()
      check(signal, owner)
      blobs.set(asset, blob)
    }
    check(signal, owner)
    const expiresAt = new Date(now() + 900_000).toISOString()
    return {
      playback: { submissionId, examId: '501', studentName: STUDENTS[index].fullName!, status: row.status,
        durationMs: row.durationMs, video: { url: link(blob), expiresAt, mimeType: 'video/mp4' } },
      uploadedAt: row.uploadedAt,
      report: row.hasReport ? { url: link(createSyntheticSubmissionReport(submissionId)), expiresAt,
        filename: `demo-submission-${submissionId}-report.pdf` } : null,
    }
  }
  return {
    async listExams(signal) {
      const owner = generation
      await delay(signal, owner, 'exams')
      return EXAMS.map((exam) => ({ ...exam }))
    },
    async list(examId, signal) {
      const owner = generation
      await delay(signal, owner, 'roster')
      return roster(examId)
    },
    loadWork,
    async loadPlayback(submissionId, signal) { return (await loadWork(submissionId, signal)).playback },
    workspace: {
      /** Demo rubric context, checked by the same parser as the real reply (tasks 11.5, 11.8). */
      async load(submissionId, signal) {
        const owner = generation
        await delay(signal, owner, 'work')
        const row = roster('501').submissions.find((submission) => submission.submissionId === submissionId)
        if (!row) throw new PlaybackApiError(404, 'not-found', 'This demo submission was not found.')
        const suggested = ['ready_for_grading', 'graded', 'approved'].includes(row.status)
        return parseSubmissionWorkspace({ submission_id: submissionId, exam_id: '501', exam_title: EXAMS[0].title, status: row.status,
          rubric: { total_points: '15.00', criteria: DEMO_RUBRIC.map((criterion, index) => ({
            criterion_id: String(9001 + index), position: index + 1, name: criterion.name, description: criterion.description,
            max_points: criterion.max_points, levels: criterion.levels.map(([label, points, description], level) => ({
              level_id: String(9101 + index * 10 + level), label, points, description })) })) },
          my_scores: demoScores(actorId)[submissionId] ?? [],
          ai_suggestions: suggested ? [{ suggestion_id: String(Number(submissionId) * 10 + 1), criterion_id: String(9001 + DEMO_SUGGESTION.criterion),
            suggested_points: DEMO_SUGGESTION.points, rationale: DEMO_SUGGESTION.rationale }] : [] }, submissionId)
      },
      /** Demo POST /SubmitScore with the contract's checks (task 12.3). */
      async submitScore(request: ScoreRequest, signal?: AbortSignal) {
        const owner = generation
        await delay(signal, owner, 'work')
        const row = roster('501').submissions.find((submission) => submission.submissionId === request.submission_id)
        if (!row) throw new ApiClientError(404, 'This demo submission was not found.')
        if (row.status === 'approved') throw new ApiClientError(409, 'Grades are approved.')
        const index = Number(request.criterion_id) - 9001
        const criterion = DEMO_RUBRIC[index]
        if (!criterion || Number(request.points) > Number(criterion.max_points)) throw new ApiClientError(422, 'The score does not fit this rubric.')
        const scores = demoScores(actorId)
        const stored: DemoScoreRow = { criterion_id: request.criterion_id, points: request.points, decision: request.decision,
          comment: request.comment, ai_suggestion_id: request.ai_suggestion_id, updated_at: new Date(now()).toISOString() }
        scores[request.submission_id] = [...(scores[request.submission_id] ?? []).filter((score) => score.criterion_id !== request.criterion_id), stored]
        saveDemoScores(actorId, scores)
        return parseScoreResponse({ ...stored, submission_id: request.submission_id }, request)
      },
      /** Demo grading job (task 13.2 slice C): each status read moves it one step; Synthetic Student 04 fails with arc_timeout. */
      async startGrading(submissionId: string, signal?: AbortSignal) {
        const owner = generation
        await delay(signal, owner, 'work')
        if (!roster('501').submissions.some((submission) => submission.submissionId === submissionId)) throw new ApiClientError(404, 'This demo submission was not found.')
        const existing = gradingJobs.get(submissionId)
        if (existing && existing.state !== 'failed') return existing
        const job: GradingJob = { jobId: String(nextJobId++), state: 'queued', reason: null }
        gradingJobs.set(submissionId, job)
        return job
      },
      async gradingStatus(submissionId: string, signal?: AbortSignal) {
        const owner = generation
        await delay(signal, owner, 'work')
        if (!roster('501').submissions.some((submission) => submission.submissionId === submissionId)) throw new ApiClientError(404, 'This demo submission was not found.')
        const job = gradingJobs.get(submissionId)
        if (!job || job.state === 'done' || job.state === 'failed') return job ?? null
        const next: GradingJob = job.state === 'queued' ? { ...job, state: 'running' }
          : submissionId === '24' ? { ...job, state: 'failed', reason: 'arc_timeout' } : { ...job, state: 'done' }
        gradingJobs.set(submissionId, next)
        return next
      },
    },
    transcript: {
      async load(submissionId, signal) {
        const owner = generation
        await delay(signal, owner, 'work')
        const row = roster('501').submissions.find((submission) => submission.submissionId === submissionId)
        if (!row) throw new TranscriptApiError(404, 'not-found', 'This demo submission was not found.')
        if (!['ready_for_grading', 'graded', 'approved'].includes(row.status)) {
          throw new TranscriptApiError(409, 'not-ready', 'The transcript is not ready yet. It appears here once transcription finishes.')
        }
        return demoTranscript(submissionId, swapped.get(submissionId) ?? false)
      },
      async swap(submissionId, speakersSwapped, signal) {
        const owner = generation
        await delay(signal, owner, 'work')
        const row = roster('501').submissions.find((submission) => submission.submissionId === submissionId)
        if (!row) throw new TranscriptApiError(404, 'not-found', 'This demo submission was not found.')
        if (row.status === 'approved') throw new TranscriptApiError(409, 'locked', 'Speaker labels can no longer be changed: this exam’s grades are approved. Reload to check.')
        swapped.set(submissionId, speakersSwapped)
        const { speakers } = demoTranscript(submissionId, speakersSwapped)
        return { submissionId, speakersSwapped, speakers }
      },
    },
    dispose() {
      generation++
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear(); blobs.clear(); swapped.clear()
    },
  }
}
