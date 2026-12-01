import { describe, expect, it, vi } from 'vitest'
import { buildSubmissionReviewRows } from './submissionReview'
import { CLASS_SUBMISSIONS_PAGE, createSubmissionReviewApi, loadClassSubmissions, unavailableSubmissionReviewApi } from './submissionReviewLiveApi'

const examId = '9007199254740993'
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const email = (n: number) => `synthetic.${String(n).padStart(4, '0')}@vt.edu`
// Every third student has not submitted; every fifth submission failed.
const submitted = (n: number) => n % 3 !== 2
const entry = (n: number) => ({
  student: { student_id: uuid(n), email: email(n), full_name: `Synthetic ${n}` },
  submission: submitted(n) ? {
    submission_id: String(1000 + n), status: n % 5 === 0 ? 'error' : 'uploaded', error_message: null,
    uploaded_at: '2026-11-02T12:00:00Z', duration_ms: null, has_report: n % 2 === 0,
  } : null,
})
const countsFor = (total: number, invited = 0) => {
  const all = Array.from({ length: total }, (_, n) => entry(n))
  return {
    rostered: total, submitted: all.filter((e) => e.submission).length,
    needs_attention: all.filter((e) => e.submission?.status === 'error').length, invited,
  }
}

type Body = Record<string, unknown>
/** A fake GET /ClassSubmissions that pages `total` rostered students like the backend. */
function pagedClient(total: number, invited = 0, overrides: (page: number, body: Body) => Body = (_, body) => body) {
  const calls: Record<string, string>[] = []
  const get = vi.fn(async (path: string, _signal?: AbortSignal, query: Record<string, string> = {}) => {
    expect(path).toBe('/ClassSubmissions')
    calls.push({ ...query })
    const start = query.cursor ? Number(query.cursor.replace('after-', '')) : 0
    const size = Number(query.limit)
    const students = Array.from({ length: Math.max(0, Math.min(size, total - start)) }, (_, i) => entry(start + i))
    const next = start + size < total ? `after-${start + size}` : null
    return overrides(calls.length - 1, { exam_id: examId, counts: countsFor(total, invited), students, next_cursor: next })
  })
  return { client: { get }, calls }
}

describe('GET /ClassSubmissions paging', () => {
  it('reads one page when the class fits, asking for 100 students', async () => {
    const { client, calls } = pagedClient(3, 2)
    const roster = await loadClassSubmissions(client, examId)
    expect(roster.students.map((s) => s.studentId)).toEqual([uuid(0), uuid(1), uuid(2)])
    expect(roster.submissions.map((s) => s.submissionId)).toEqual(['1000', '1001'])
    expect(roster.submissions[0]).toEqual({ submissionId: '1000', studentId: uuid(0), status: 'error', errorMessage: null,
      uploadedAt: '2026-11-02T12:00:00Z', durationMs: null, hasReport: true })
    expect(roster.invited).toBe(2)
    expect(calls).toEqual([{ exam_id: examId, limit: String(CLASS_SUBMISSIONS_PAGE) }])
  })

  it('follows next_cursor until the last page and builds the full review list', async () => {
    const { client, calls } = pagedClient(250, 7)
    const roster = await loadClassSubmissions(client, examId)
    expect(calls.map((q) => q.cursor)).toEqual([undefined, 'after-100', 'after-200'])
    const rows = buildSubmissionReviewRows(roster, examId)
    expect(rows).toHaveLength(250)
    expect(rows.filter((r) => r.submission === null)).toHaveLength(250 - countsFor(250).submitted)
    expect(roster.invited).toBe(7)
  })

  it('stops at 1000 students instead of paging forever', async () => {
    await expect(loadClassSubmissions(pagedClient(1001).client, examId)).rejects.toThrow('could not be verified')
    await expect(loadClassSubmissions(pagedClient(1000).client, examId)).resolves.toMatchObject({ examId })
  })

  it.each([
    ['a repeated cursor', (n: number, b: Body) => n === 1 ? { ...b, next_cursor: 'after-100' } : b],
    ['an empty page that still has a cursor', (n: number, b: Body) => n === 1 ? { ...b, students: [] } : b],
    ['counts that change between pages', (n: number, b: Body) => n === 1 ? { ...b, counts: countsFor(251) } : b],
    ['counts that disagree with the rows read', (_: number, b: Body) => ({ ...b, counts: { ...countsFor(250), rostered: 249 } })],
    ['a submitted count that disagrees with the rows', (_: number, b: Body) => ({ ...b, counts: { ...countsFor(250), submitted: 1 } })],
    ['another exam', (_: number, b: Body) => ({ ...b, exam_id: '42' })],
    ['more students than the page size', (_: number, b: Body) => ({ ...b, students: Array.from({ length: 101 }, (_, i) => entry(i)) })],
    ['missing counts', (_: number, b: Body) => ({ ...b, counts: undefined })],
    ['a negative count', (_: number, b: Body) => ({ ...b, counts: { ...countsFor(250), invited: -1 } })],
    ['an extra count', (_: number, b: Body) => ({ ...b, counts: { ...countsFor(250), graded: 1 } })],
    ['a missing next_cursor', (_: number, b: Body) => ({ exam_id: b.exam_id, counts: b.counts, students: b.students })],
    ['an empty-string cursor', (_: number, b: Body) => ({ ...b, next_cursor: '' })],
  ])('refuses %s', async (_, override) => {
    await expect(loadClassSubmissions(pagedClient(250, 0, override).client, examId)).rejects.toThrow('could not be verified')
  })

  it('passes API errors through so the page shows its retry state', async () => {
    const client = { get: vi.fn(async () => { throw new Error('403 Forbidden') }) }
    await expect(loadClassSubmissions(client, examId)).rejects.toThrow('403 Forbidden')
  })
})

describe('createSubmissionReviewApi', () => {
  const setup = { listExams: vi.fn(async (courseId: string) => courseId === '12'
    ? [{ examId: '501', courseId: '12', title: 'Oral exam 1' }, { examId: '502', courseId: '12', title: 'Oral exam 2' }]
    : [{ examId: '601', courseId: '13', title: 'Seminar exam' }]) }
  const courses = [{ id: '12', label: 'CS 4520 · Fall 2026' }, { id: '13', label: 'CS 5934 · Fall 2026' }]

  it('lists the exams of every course the instructor teaches', async () => {
    const api = createSubmissionReviewApi({ client: pagedClient(0).client, setup, courses })
    expect(await api.listExams()).toEqual([
      { examId: '501', title: 'Oral exam 1', courseName: 'CS 4520 · Fall 2026' },
      { examId: '502', title: 'Oral exam 2', courseName: 'CS 4520 · Fall 2026' },
      { examId: '601', title: 'Seminar exam', courseName: 'CS 5934 · Fall 2026' },
    ])
  })

  it('reads the class list from GET /ClassSubmissions alone', async () => {
    const { client } = pagedClient(4, 1)
    const api = createSubmissionReviewApi({ client, setup, courses })
    const roster = await api.list(examId)
    expect(client.get).toHaveBeenCalledTimes(1)
    expect(buildSubmissionReviewRows(roster, examId)).toHaveLength(4)
    expect(roster.invited).toBe(1)
  })

  it('offers the transcript only with a client that can post the swap', async () => {
    expect(createSubmissionReviewApi({ client: pagedClient(0).client, setup, courses }).transcript).toBeUndefined()
    const get = vi.fn(async () => { throw new Error('unused') })
    const post200 = vi.fn(async () => ({ submission_id: '21', speakers_swapped: true, speakers: [] }))
    const api = createSubmissionReviewApi({ client: { get, post200 }, setup, courses })
    expect((await api.transcript!.swap('21', true)).speakersSwapped).toBe(true)
    expect(post200).toHaveBeenCalledWith('/SwapSpeakers', { submission_id: '21', speakers_swapped: true }, undefined)
  })

  it('offers the grade export only with a client that can download CSV', () => {
    expect(createSubmissionReviewApi({ client: pagedClient(0).client, setup, courses }).gradeExport).toBeUndefined()
    expect(createSubmissionReviewApi({ client: { get: vi.fn(), getCsv: vi.fn() }, setup, courses }).gradeExport).toBeDefined()
  })

  it('offers the TA drift check to instructors and TAs alike (task 20.6)', async () => {
    const get = vi.fn().mockResolvedValue({ exam_id: '7', viewer_role: 'ta', threshold_ratio: '0.1', min_scores: 3, criteria: [],
      tas: [{ id: '00000000-0000-4000-8000-000000000003', full_name: null, email: 'ta@vt.edu', alerts: 0, criteria: [] }] })
    const api = createSubmissionReviewApi({ client: { get }, setup, courses, approval: false })
    expect((await api.taDrift!.read('7')).viewerRole).toBe('ta')
    expect(get).toHaveBeenCalledWith('/TaDrift', undefined, { exam_id: '7' })
  })

  it('offers grade approval only with a client that can post', () => {
    expect(createSubmissionReviewApi({ client: pagedClient(0).client, setup, courses }).approval).toBeUndefined()
    expect(createSubmissionReviewApi({ client: { get: vi.fn(), post200: vi.fn() }, setup, courses }).approval).toBeDefined()
  })

  it('leaves grade approval out for TAs but keeps the speaker swap', () => {
    const api = createSubmissionReviewApi({ client: { get: vi.fn(), post200: vi.fn() }, setup, courses, approval: false })
    expect(api.approval).toBeUndefined()
    expect(api.transcript).toBeDefined()
  })

  it('offers Pre-grade class to instructors only, with a client that can post (task 19.1)', async () => {
    const post200 = vi.fn(async () => ({ job: { job_id: '9', submission_id: '4', state: 'queued', reason: null, requested_at: '2026-12-09T15:00:00Z' } }))
    const instructor = createSubmissionReviewApi({ client: { get: vi.fn(), post200 }, setup, courses })
    expect((await instructor.preGrade!.startGrading('4')).state).toBe('queued')
    expect(post200).toHaveBeenCalledWith('/StartPreliminaryGrading', { submission_id: '4' }, undefined)
    expect(createSubmissionReviewApi({ client: { get: vi.fn(), post200 }, setup, courses, approval: false }).preGrade).toBeUndefined()
    expect(createSubmissionReviewApi({ client: pagedClient(0).client, setup, courses }).preGrade).toBeUndefined()
  })

  it('refuses an invalid exam ID without a request', async () => {
    const { client } = pagedClient(1)
    await expect(createSubmissionReviewApi({ client, setup, courses }).list('0')).rejects.toThrow('could not be verified')
    expect(client.get).not.toHaveBeenCalled()
  })

  it('opens work through GET /IndividualSubmission', async () => {
    const get = vi.fn(async () => { throw new Error('stop') })
    const api = createSubmissionReviewApi({ client: { get }, setup, courses })
    await expect(api.loadWork('21')).rejects.toThrow()
    expect(get).toHaveBeenCalledWith('/IndividualSubmission', undefined, { submission_id: '21' })
  })
})

describe('unavailableSubmissionReviewApi', () => {
  it('stays loading while courses load and cancels with the page', async () => {
    const controller = new AbortController()
    const pending = unavailableSubmissionReviewApi(true).listExams(controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow('cancelled')
  })

  it('rejects after courses failed, so the page offers a retry', async () => {
    await expect(unavailableSubmissionReviewApi(false).listExams()).rejects.toThrow('courses could not be loaded')
  })
})
