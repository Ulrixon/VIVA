import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockSubmissionReviewApi, createSyntheticSubmissionReport } from './submissionReviewApi'
import { buildSubmissionReviewRows, submissionReviewCounts } from './submissionReview'
import type { SubmissionReviewApi } from './submissionReview'

const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const disposables: Array<SubmissionReviewApi & { dispose(): void }> = []
function create(options: Parameters<typeof createMockSubmissionReviewApi>[1] = {}) {
  const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'video/mp4' } }))
  const api = createMockSubmissionReviewApi(actor, { delayMs: 0, fetcher, ...options })
  disposables.push(api)
  return { api, fetcher }
}
afterEach(() => { for (const api of disposables.splice(0)) api.dispose(); vi.restoreAllMocks() })

describe('explicit instructor mock review backend', () => {
  it('demo approval: exam 501 has unfinished grading; exam 504 approves once and its work shows as approved', async () => {
    const { api } = create({ now: () => Date.UTC(2026, 10, 20, 15, 4, 5, 678) })
    const unfinished = await api.approval!.read('501')
    expect(unfinished.submissions.filter((item) => !item.complete).map((item) => item.submissionId)).toEqual(['21', '22', '23', '26'])
    await expect(api.approval!.approve('501')).rejects.toMatchObject({ status: 409 })
    const ready = await api.approval!.read('504')
    expect([ready.approval, ready.rostered, ready.submissions.map((item) => item.score)]).toEqual([null, 5, ['14', '11.5', '9', '15']])
    const approved = await api.approval!.approve('504')
    expect(approved.approval).toEqual({ approvedAt: '2026-11-20T15:04:05Z', approvedBy: { fullName: 'Demo Instructor', email: 'instructor@example.test' } })
    expect((await api.list('504')).submissions.map((submission) => submission.status)).toEqual(['approved', 'approved', 'approved', 'approved'])
    expect((await api.loadWork('31')).playback).toMatchObject({ examId: '504', status: 'approved' })
    await expect(api.approval!.approve('504')).rejects.toMatchObject({ status: 409 })
    expect((await api.approval!.read('502')).submissions).toEqual([])
  })
  it('demo TA drift: one TA with an alert, one without enough scores; none on the exam without a rubric', async () => {
    const { api } = create()
    const drift = await api.taDrift!.read('504')
    expect(drift.tas.map((ta) => [ta.fullName, ta.alerts, ta.criteria.map((row) => row.status)])).toEqual([
      ['Demo TA', 1, ['alert', 'ok']], ['Second Demo TA', 0, ['not_enough_scores', 'not_enough_scores']]])
    expect((await api.taDrift!.read('503')).tas).toEqual([])
    await expect(api.taDrift!.read('999')).rejects.toMatchObject({ status: 404 })
  })
  it('demo export: refused before approval, then both CSV layouts', async () => {
    const { api } = create()
    await expect(api.gradeExport!.download('504', 'canvas')).rejects.toMatchObject({ status: 409 })
    await api.approval!.approve('504')
    expect(await (await api.gradeExport!.download('504', 'canvas')).text()).toBe([
      'Student,ID,SIS User ID,SIS Login ID,Section,Graded oral exam', 'Points Possible,,,,,15',
      'Synthetic Student 01,,,student01,,14', 'Synthetic Student 02,,,student02,,11.5',
      'Synthetic Student 03,,,student03,,9', 'Synthetic Student 04,,,student04,,15', ''].join('\r\n'))
    const comments = new Uint8Array(await (await api.gradeExport!.download('504', 'comments')).arrayBuffer())
    expect([...comments.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  })
  it('lists every roster member and derives missing work only from complete successful reads', async () => {
    const { api, fetcher } = create()
    expect((await api.listExams()).map((exam) => exam.examId)).toEqual(['501', '502', '503', '504'])
    expect(submissionReviewCounts(buildSubmissionReviewRows(await api.list('501'), '501'))).toEqual({ total: 8, submitted: 6, notSubmitted: 2, needsAttention: 1 })
    expect(submissionReviewCounts(buildSubmissionReviewRows(await api.list('502'), '502'))).toEqual({ total: 8, submitted: 0, notSubmitted: 8, needsAttention: 0 })
    expect(buildSubmissionReviewRows(await api.list('503'), '503')).toEqual([])
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('returns independent snapshots; caller edits never change another read', async () => {
    const { api } = create()
    const roster = await api.list('501')
    ;(roster.students[0] as { fullName: string }).fullName = 'Changed result'
    ;(roster.submissions[0] as { status: string }).status = 'error'
    const next = await api.list('501')
    expect(next.students[0].fullName).toBe('Synthetic Student 01')
    expect(next.submissions[0].status).toBe('uploaded')
  })
  it('selects the correct student and original report, and renews owned video/report URLs without reloading fixture bytes', async () => {
    const { api, fetcher } = create({ now: () => Date.parse('2026-11-02T12:00:00Z') })
    const first = await api.loadWork('21')
    const refreshed = await api.loadWork('21')
    expect(first.playback).toMatchObject({ submissionId: '21', examId: '501', studentName: 'Synthetic Student 01', durationMs: 24_000 })
    expect(first.report?.filename).toBe('demo-submission-21-report.pdf')
    expect(first.playback.video?.expiresAt).toBe('2026-11-02T12:15:00.000Z')
    expect(refreshed.playback.video?.url).not.toBe(first.playback.video?.url)
    expect(refreshed.report?.url).not.toBe(first.report?.url)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]).toMatchObject([expect.any(String), { credentials: 'omit', redirect: 'error' }])
    expect(await (await fetch(first.report!.url)).text()).toContain('Submission 21 - demo content only.')
    const second = await api.loadWork('22')
    expect(second.playback).toMatchObject({ studentName: 'Synthetic Student 02', durationMs: 18_000 })
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect((await api.loadWork('23')).report).toBeNull()
  })
  it('never fabricates work for missing submission IDs or unknown exams', async () => {
    const { api, fetcher } = create()
    await expect(api.list('999')).rejects.toMatchObject({ status: 404 })
    for (const id of ['27', '0', '21\n', 'unknown']) await expect(api.loadWork(id)).rejects.toMatchObject({ status: 404 })
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('models offline/errors explicitly, then retries with the same complete roster', async () => {
    let online = false
    const { api } = create({ isOnline: () => online, failures: { roster: 1 } })
    await expect(api.listExams()).rejects.toMatchObject({ status: 503 })
    online = true
    await expect(api.list('501')).rejects.toMatchObject({ status: 503 })
    expect((await api.list('501')).students).toHaveLength(8)
  })
  it('does not read fixtures after cancellation or publish a late response after disposal', async () => {
    const abort = new AbortController(); abort.abort()
    const { api, fetcher } = create()
    await expect(api.loadWork('21', abort.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
    let finish!: (value: Response) => void
    const deferred = create({ fetcher: () => new Promise((resolve) => { finish = resolve }) })
    const pending = deferred.api.loadWork('21')
    await Promise.resolve(); await Promise.resolve()
    deferred.api.dispose()
    finish(new Response(new Uint8Array([1, 2, 3])))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
  it('revokes all local media on cleanup and remains reusable during StrictMode replay', async () => {
    const { api, fetcher } = create()
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    const work = await api.loadWork('21')
    api.dispose()
    expect(revoke).toHaveBeenCalledWith(work.playback.video!.url)
    expect(revoke).toHaveBeenCalledWith(work.report!.url)
    expect(await api.listExams()).toHaveLength(4)
    await api.loadWork('21')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('returns a useful retryable error if synthetic media cannot be read', async () => {
    const { api } = create({ fetcher: async () => new Response(null, { status: 503 }) })
    await expect(api.loadWork('21')).rejects.toMatchObject({ status: 503, kind: 'unavailable' })
  })
  it('generates a standalone PDF, rejecting malformed IDs before interpolation', async () => {
    const pdf = createSyntheticSubmissionReport('21')
    const text = await pdf.text()
    expect(pdf.type).toBe('application/pdf')
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    const xref = Number(/startxref\n([0-9]+)/.exec(text)![1])
    expect(text.slice(xref, xref + 4)).toBe('xref')
    expect(text).toContain('%%EOF')
    expect(() => createSyntheticSubmissionReport('21) /JS (')).toThrow()
    expect(() => createMockSubmissionReviewApi(actor + '\n')).toThrow()
  })
})

describe('mock transcript', () => {
  it('serves a transcript only once transcription has finished', async () => {
    const { api } = create()
    const transcript = await api.transcript!.load('23')
    expect(transcript.segments.map((s) => s.speaker)).toEqual(['examiner', 'student', 'examiner', 'student'])
    await expect(api.transcript!.load('21')).rejects.toMatchObject({ kind: 'not-ready' })
    await expect(api.transcript!.load('99')).rejects.toMatchObject({ kind: 'not-found' })
  })
  it('remembers a swap and refuses it after approval', async () => {
    const { api } = create()
    const mapping = await api.transcript!.swap('23', true)
    expect(mapping.speakers.map((s) => [s.rawSpeaker, s.speaker])).toEqual([['SPEAKER_00', 'examiner'], ['SPEAKER_01', 'student']])
    expect((await api.transcript!.load('23')).speakersSwapped).toBe(true)
    await expect(api.transcript!.swap('25', true)).rejects.toMatchObject({ kind: 'locked' })
  })
  it('keeps synthetic corrections across reads and rejects a conflicting simultaneous bulk edit', async () => {
    const service = create().api.transcript!
    const original = await service.load('23')
    const [single, bulk] = await Promise.allSettled([
      service.correct('23', 0, { scope: 'segment', segmentId: original.segments[0].segmentId, speaker: 'student' }),
      service.correct('23', 0, { scope: 'all_student' }),
    ])
    expect(single.status).toBe('fulfilled')
    expect(bulk).toMatchObject({ status: 'rejected', reason: { kind: 'conflict' } })
    const reloaded = await service.load('23')
    expect(reloaded.segments[0]).toMatchObject({ speaker: 'student', originalSpeaker: 'examiner' })
    expect(reloaded.segments[2]).toEqual(original.segments[2])
    expect((await service.correct('23', 1, { scope: 'all_student' })).segments.every(s => s.speaker === 'student')).toBe(true)
    expect((await service.load('24')).segments[0].speaker).toBe('examiner')
    await expect(service.correct('25', 0, { scope: 'all_student' })).rejects.toMatchObject({ kind: 'locked' })
  })
})

describe('mock grading workspace (tasks 11.5, 11.8 demo)', () => {
  it('returns a parsed synthetic rubric for a demo submission', async () => {
    const { api } = create()
    const workspace = await api.workspace.load('23')
    expect(workspace).toMatchObject({ submissionId: '23', examId: '501', status: 'ready_for_grading', totalPoints: '15.00' })
    expect(workspace.rubric.map((criterion) => criterion.criterion_id)).toEqual(['9001', '9002'])
    expect(workspace.rubric.every((criterion) => criterion.levels.length === 3)).toBe(true)
  })
  it('refuses a submission that is not in the demo roster', async () => {
    const { api } = create()
    await expect(api.workspace.load('99')).rejects.toMatchObject({ status: 404 })
  })
  it('offers one AI suggestion and keeps saved scores across a reload (task 12.3)', async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) } })
    try {
      const { api } = create()
      const first = await api.workspace.load('23')
      expect(first.aiSuggestions).toEqual([expect.objectContaining({ criterionId: '9001', suggestedPoints: '10.00' })])
      expect(first.myScores).toEqual([])
      const saved = await api.workspace.submitScore!({ submission_id: '23', criterion_id: '9002', points: '2.00', decision: 'overridden', comment: 'Weak link', ai_suggestion_id: null })
      expect(saved).toMatchObject({ criterionId: '9002', points: '2.00', comment: 'Weak link' })
      const reloaded = await create().api.workspace.load('23')
      expect(reloaded.myScores).toEqual([expect.objectContaining({ criterionId: '9002', points: '2.00', decision: 'overridden' })])
      await expect(api.workspace.submitScore!({ submission_id: '23', criterion_id: '9002', points: '6.00', decision: 'overridden', comment: null, ai_suggestion_id: null }))
        .rejects.toMatchObject({ status: 422 })
      await expect(api.workspace.submitScore!({ submission_id: '25', criterion_id: '9001', points: '1.00', decision: 'overridden', comment: null, ai_suggestion_id: null }))
        .rejects.toMatchObject({ status: 409 })
    } finally { vi.unstubAllGlobals() }
  })
})

describe('demo preliminary grading job (task 13.2 slice C)', () => {
  it('moves one job per submission from queued to running to done, and a duplicate start returns it', async () => {
    const { api } = create()
    const { startGrading, gradingStatus } = api.workspace
    await expect(gradingStatus!('23')).resolves.toBeNull()
    const job = await startGrading!('23')
    expect(job).toEqual({ jobId: expect.stringMatching(/^\d+$/), state: 'queued', reason: null })
    await expect(startGrading!('23')).resolves.toEqual(job)
    await expect(gradingStatus!('23')).resolves.toEqual({ ...job, state: 'running' })
    await expect(gradingStatus!('23')).resolves.toEqual({ ...job, state: 'done' })
    await expect(gradingStatus!('23')).resolves.toEqual({ ...job, state: 'done' })
    await expect(startGrading!('23')).resolves.toEqual({ ...job, state: 'done' })
  })
  it('fails Synthetic Student 04 with arc_timeout and lets a failed job restart as a new job', async () => {
    const { api } = create()
    const { startGrading, gradingStatus } = api.workspace
    const first = await startGrading!('24')
    await gradingStatus!('24')
    await expect(gradingStatus!('24')).resolves.toEqual({ jobId: first.jobId, state: 'failed', reason: 'arc_timeout' })
    const again = await startGrading!('24')
    expect(again).toMatchObject({ state: 'queued', reason: null })
    expect(again.jobId).not.toBe(first.jobId)
  })
  it('refuses unknown submissions', async () => {
    const { api } = create()
    await expect(api.workspace.startGrading!('99')).rejects.toMatchObject({ status: 404 })
    await expect(api.workspace.gradingStatus!('99')).rejects.toMatchObject({ status: 404 })
  })
})
