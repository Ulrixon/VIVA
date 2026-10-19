import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { createStudentExamsApi, parseStudentExamsResponse } from './studentExamsApi'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'
import type { StudentExam, StudentExamsResponse } from './studentExamsTypes'

const studentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const anotherStudentId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const invalidMessage = 'The exam list response was invalid. Try again or contact your instructor.'

function exam(changes: Partial<StudentExam> = {}): StudentExam {
  return {
    exam_id: '9007199254740993', course_id: '3', title: 'Synthetic oral exam',
    due_at: '2026-10-30T23:59:00.123456-04:00', is_published: true,
    submission: { submission_id: '9007199254740994', status: 'uploaded' }, ...changes,
  }
}

function response(exams: StudentExam[] = [exam()]): StudentExamsResponse {
  return { student_id: studentId, exams }
}

function invalid(value: unknown): void {
  let caught: unknown
  try { parseStudentExamsResponse(value, studentId) } catch (error) { caught = error }
  expect(caught).toBeInstanceOf(ApiClientError)
  expect((caught as ApiClientError).status).toBe(503)
  expect((caught as ApiClientError).message).toBe(invalidMessage)
}

function clientReturning(value: unknown) {
  const get = vi.fn(async (_path: string, _signal?: AbortSignal) => value)
  return { client: { get } satisfies Pick<AuthenticatedApiClient, 'get'>, get }
}

describe('proposed student /Exams response boundary', () => {
  it('preserves BIGINT strings and exact offset/microsecond precision', () => {
    const source = response([exam({ exam_id: '9223372036854775807', course_id: '9223372036854775807' })])
    expect(parseStudentExamsResponse(source, studentId)).toEqual(source.exams)
    expect(parseStudentExamsResponse(source, studentId)[0].due_at).toBe('2026-10-30T23:59:00.123456-04:00')
  })

  it('allows an eligible empty list, a null deadline, and no active submission', () => {
    expect(parseStudentExamsResponse(response([]), studentId)).toEqual([])
    expect(parseStudentExamsResponse(response([exam({ due_at: null, submission: null })]), studentId)).toEqual([
      exam({ due_at: null, submission: null }),
    ])
  })

  it('keeps past-due exams and does not invent a future-deadline eligibility rule', () => {
    const past = exam({ due_at: '2000-01-01T00:00:00Z' })
    expect(parseStudentExamsResponse(response([past]), studentId)).toEqual([past])
  })

  it.each(STUDENT_SUBMISSION_STATES)('accepts actual schema state %s without remapping it', (status) => {
    const source = exam({ submission: { submission_id: '42', status } })
    expect(parseStudentExamsResponse(response([source]), studentId)[0].submission).toEqual({ submission_id: '42', status })
  })

  it('makes independent array, exam, and nested-submission copies in both directions', () => {
    const source = response()
    const result = parseStudentExamsResponse(source, studentId)
    expect(result).not.toBe(source.exams)
    expect(result[0]).not.toBe(source.exams[0])
    expect(result[0].submission).not.toBe(source.exams[0].submission)
    source.exams[0].title = 'Changed source'
    source.exams[0].submission!.status = 'error'
    source.exams.push(exam({ exam_id: '99', submission: null }))
    expect(result).toHaveLength(1)
    expect(result[0].title).toBe('Synthetic oral exam')
    expect(result[0].submission!.status).toBe('uploaded')
    result[0].submission!.submission_id = '71'
    expect(source.exams[0].submission!.submission_id).toBe('9007199254740994')
  })

  it('accepts trimmed safe titles and the PostgreSQL 255-character Unicode boundary', () => {
    const rows = [
      exam({ title: ' Synthetic oral exam ' }),
      exam({ exam_id: '2', title: '🎓'.repeat(255), submission: null }),
      exam({ exam_id: '3', title: '<b>Synthetic exam</b>', submission: null }),
    ]
    const parsed = parseStudentExamsResponse(response(rows), studentId)
    expect(parsed.map((row) => row.title)).toEqual(['Synthetic oral exam', '🎓'.repeat(255), '<b>Synthetic exam</b>'])
  })

  it.each([
    { student_id: anotherStudentId, exams: [] },
    { student_id: studentId.toUpperCase(), exams: [] },
    { student_id: null, exams: [] },
    { student_id: 'not-a-uuid', exams: [] },
    { exams: [] },
    { student_id: studentId },
    { student_id: studentId, exams: null },
    { student_id: studentId, exams: {} },
    { student_id: studentId, exams: [], extra: true },
  ])('rejects mismatched/malformed envelopes #%# without leaking identities', (value) => {
    invalid(value)
  })

  it.each([null, undefined, 7, true, 'response', []].map((value) => [value]))('rejects nonscalar/envelope shape #%#', (value) => {
    invalid(value)
  })

  it.each([null, undefined, true, 'exam', []].map((item) => [item]))('rejects invalid list entries #%#', (item) => {
    invalid({ student_id: studentId, exams: [item] })
  })

  it('rejects sparse arrays instead of pretending they are empty or skipping entries', () => {
    invalid({ student_id: studentId, exams: Array(1) })
  })

  it.each(['exam_id', 'course_id', 'title', 'due_at', 'is_published', 'submission'])('requires explicit %s rather than assuming a default', (key) => {
    const value: Record<string, unknown> = { ...exam() }
    delete value[key]
    invalid({ student_id: studentId, exams: [value] })
  })

  it.each([false, undefined, null, 1, 'true'])('rejects unpublished/truthy publication #%# without silent filtering', (is_published) => {
    invalid({ student_id: studentId, exams: [exam(), { ...exam({ exam_id: '2', submission: null }), is_published }] })
  })

  it.each(['0', '-1', '01', '+1', '1.0', '1e2', ' 1', '1 ', '9223372036854775808', '1'.repeat(10000), '', 1, null])('rejects invalid exam/course BIGINT ID #%#', (value) => {
    invalid({ student_id: studentId, exams: [{ ...exam(), exam_id: value }] })
    invalid({ student_id: studentId, exams: [{ ...exam(), course_id: value }] })
    invalid({ student_id: studentId, exams: [{ ...exam(), submission: { submission_id: value, status: 'uploaded' } }] })
  })

  it('rejects duplicate exam IDs and duplicate active submission IDs', () => {
    invalid(response([exam(), exam({ submission: null })]))
    invalid(response([exam(), exam({ exam_id: '2' })]))
  })

  it.each(['\n', '\r', '\u2028', '\u2029'])('rejects trailing line terminators in every BIGINT field #%#', (suffix) => {
    invalid({ student_id: studentId, exams: [{ ...exam(), exam_id: `1${suffix}` }] })
    invalid({ student_id: studentId, exams: [{ ...exam(), course_id: `1${suffix}` }] })
    invalid({ student_id: studentId, exams: [{ ...exam(), submission: { submission_id: `1${suffix}`, status: 'uploaded' } }] })
  })

  it('allows multiple exams belonging to one course when exam/submission IDs are distinct', () => {
    const source = response([exam(), exam({ exam_id: '2', submission: { submission_id: '3', status: 'approved' } })])
    expect(parseStudentExamsResponse(source, studentId)).toEqual(source.exams)
  })

  it.each([
    undefined, [], 'uploaded', 1,
    { status: 'uploaded' },
    { submission_id: '42' },
    { submission_id: '42', status: null },
    { submission_id: '42', status: 'submitted' },
    { submission_id: '42', status: 'not_started' },
    { submission_id: '42', status: 'in_progress' },
    { submission_id: '42', status: 'READY_FOR_GRADING' },
    { submission_id: '42', status: ' approved' },
    { submission_id: '42', status: 'graded', score: 100 },
  ].map((submission) => [submission]))('rejects malformed/unknown active submission #%#', (submission) => {
    invalid({ student_id: studentId, exams: [{ ...exam(), submission }] })
  })

  it('rejects extra fields rather than accidentally exposing future staff-only metadata', () => {
    invalid({ student_id: studentId, exams: [{ ...exam(), graders: ['synthetic staff'] }] })
    invalid({ student_id: studentId, exams: [{ ...exam(), student_id: anotherStudentId }] })
  })

  it.each(['', ' ', 'N'.repeat(256), '🎓'.repeat(256), 'Synthetic\nexam', 'Synthetic\tExam', 'Synthetic\u0000Exam', 'Synthetic\u007fExam', 'Synthetic\u0085Exam', 'Synthetic\ud800', null, 7])('rejects unsafe/invalid title #%#', (value) => {
    invalid({ student_id: studentId, exams: [{ ...exam(), title: value }] })
  })

  it.each([
    '2026-02-30T12:00:00Z', '2026-02-29T12:00:00Z', '2026-04-31T12:00:00Z',
    '0000-01-01T12:00:00Z', '2026-13-01T12:00:00Z', '2026-01-00T12:00:00Z',
    '2026-01-01T24:00:00Z', '2026-01-01T12:60:00Z', '2026-01-01T12:00:60Z',
    '2026-01-01T12:00:00', '2026-01-01', '2026-01-01T12:00Z',
    '2026-01-01T12:00:00+24:00', '2026-01-01T12:00:00+00:60',
    '2026-01-01T12:00:00.1234567Z', ' 2026-01-01T12:00:00Z', 'not a date', '', 7, undefined,
  ])('rejects invalid or offset-free deadlines #%#', (value) => {
    invalid({ student_id: studentId, exams: [{ ...exam(), due_at: value }] })
  })

  it.each(['2024-02-29T12:00:00Z', '2026-10-31T01:30:00+05:30', '2026-11-01T01:30:00-05:00', '0001-01-01T00:00:00Z'])('accepts an explicit valid instant %s', (due_at) => {
    expect(parseStudentExamsResponse(response([exam({ due_at })]), studentId)[0].due_at).toBe(due_at)
  })

  it('accepts 1000 rows but rejects a larger list without truncation', () => {
    const rows = Array.from({ length: 1000 }, (_, index) => exam({ exam_id: String(index + 1), submission: null }))
    expect(parseStudentExamsResponse(response(rows), studentId)).toHaveLength(1000)
    invalid(response([...rows, exam({ exam_id: '1001', submission: null })]))
  })
})

describe('authenticated exact-path student-list adapter', () => {
  it('requests only GET /Exams with the caller signal, never an identity query/body or lowercase fallback', async () => {
    const { client, get } = clientReturning(response())
    const controller = new AbortController()
    const result = await createStudentExamsApi(client).list(studentId, controller.signal)
    expect(result).toEqual(response().exams)
    expect(get).toHaveBeenCalledExactlyOnceWith('/Exams', controller.signal)
  })

  it.each(['', 'not-a-uuid', studentId.toUpperCase(), ' student', null, 1, {}])('rejects a noncanonical expected identity #%# before using transport', async (value) => {
    const { client, get } = clientReturning(response())
    await expect(createStudentExamsApi(client).list(value as string)).rejects.toMatchObject({ status: 401 })
    expect(get).not.toHaveBeenCalled()
  })

  it('binds each response to the expected authenticated account, not a fake server claim', async () => {
    const { client, get } = clientReturning({ student_id: anotherStudentId, exams: response().exams })
    await expect(createStudentExamsApi(client).list(studentId)).rejects.toMatchObject({ status: 503, message: invalidMessage })
    expect(get).toHaveBeenCalledExactlyOnceWith('/Exams', undefined)
  })

  it.each(['\n', '\r', '\u2028', '\u2029'])('rejects trailing line terminators in student identities before any GET #%#', async (suffix) => {
    const { client, get } = clientReturning(response())
    await expect(createStudentExamsApi(client).list(`${studentId}${suffix}`)).rejects.toMatchObject({ status: 401 })
    expect(get).not.toHaveBeenCalled()
    invalid({ student_id: `${studentId}${suffix}`, exams: [] })
  })

  it('rechecks every response and shares no mutable per-student cached list', async () => {
    const source = response()
    const { client, get } = clientReturning(source)
    const api = createStudentExamsApi(client)
    const first = await api.list(studentId)
    first[0].title = 'Changed output'
    first[0].submission!.status = 'error'
    expect(await api.list(studentId)).toEqual(source.exams)
    expect(get).toHaveBeenCalledTimes(2)
    expect(source.exams[0].title).toBe('Synthetic oral exam')
  })

  it.each([401, 403, 404, 429, 503])('preserves sanitized transport error %s without falling back or retrying', async (status) => {
    const error = new ApiClientError(status, 'Synthetic safe transport failure')
    const get = vi.fn(async () => { throw error })
    await expect(createStudentExamsApi({ get }).list(studentId)).rejects.toBe(error)
    expect(get).toHaveBeenCalledExactlyOnceWith('/Exams', undefined)
  })

  it('does not call transport after logout/cancellation before the request', async () => {
    const { client, get } = clientReturning(response())
    const controller = new AbortController()
    const reason = new DOMException('Synthetic logout', 'AbortError')
    controller.abort(reason)
    await expect(createStudentExamsApi(client).list(studentId, controller.signal)).rejects.toBe(reason)
    expect(get).not.toHaveBeenCalled()
  })

  it('discards a completed former-user response if its signal aborted while awaiting transport', async () => {
    let complete!: (value: unknown) => void
    const get = vi.fn(() => new Promise<unknown>((resolve) => { complete = resolve }))
    const controller = new AbortController()
    const pending = createStudentExamsApi({ get }).list(studentId, controller.signal)
    const reason = new DOMException('Synthetic account switch', 'AbortError')
    controller.abort(reason)
    complete(response())
    await expect(pending).rejects.toBe(reason)
    expect(get).toHaveBeenCalledExactlyOnceWith('/Exams', controller.signal)
  })

  it('checks cancellation again after parsing, before publishing any exam list', async () => {
    const controller = new AbortController()
    const reason = new DOMException('Synthetic logout during parsing', 'AbortError')
    const row = exam()
    Object.defineProperty(row, 'title', {
      enumerable: true,
      get() { controller.abort(reason); return 'Synthetic oral exam' },
    })
    const { client } = clientReturning(response([row]))
    await expect(createStudentExamsApi(client).list(studentId, controller.signal)).rejects.toBe(reason)
  })

  it('accepts separate valid caller identities without sending either one to the endpoint', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce(response([]))
      .mockResolvedValueOnce({ student_id: anotherStudentId, exams: [] })
    const api = createStudentExamsApi({ get })
    expect(await api.list(studentId)).toEqual([])
    expect(await api.list(anotherStudentId)).toEqual([])
    expect(get.mock.calls).toEqual([['/Exams', undefined], ['/Exams', undefined]])
  })
})
