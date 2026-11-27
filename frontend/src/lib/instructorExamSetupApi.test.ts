import { describe, expect, it, vi } from 'vitest'
import { createInstructorExamSetupApi } from './instructorExamSetupApi'
import { ExamSettingsApiError } from './examSettingsApi'
import type { SavedExamSettings } from './examSettingsApi'
import { examSettingsFromSnapshot } from './examSettings'

const examId = '9007199254740993'
const courseId = '9007199254740994'
const graderId = '22222222-2222-4222-8222-222222222222'
const revision = '2026-10-12T14:00:00.123456Z'
const wire = { exam_id: examId, course_id: courseId, due_at: null, is_published: false, grader_ids: [graderId], updated_at: revision }
const saved: SavedExamSettings = { examId, courseId, dueAt: null, isPublished: false, graderIds: [graderId], updatedAt: revision }
const graders = [{ id: graderId, label: 'Synthetic TA', courseRole: 'ta' as const }]
const row = { exam_id: examId, course_id: courseId, title: 'Synthetic saved exam', instructions: null, due_at: null, is_published: false }

function setup(value: unknown = [row]) {
  const token = vi.fn(async () => 'synthetic-session')
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(value))
  return { token, fetcher, api: createInstructorExamSetupApi('https://api.example', token, fetcher) }
}

describe('instructor saved-exam setup API', () => {
  it('lists exact lowercase per-course exams with string IDs and no caller identity in URL/body', async () => {
    const { api, fetcher, token } = setup()
    expect(await api.listExams(courseId)).toEqual([{ examId, courseId, title: row.title }])
    expect(token).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe(`https://api.example/exams?course_id=${courseId}`)
    expect(init).toMatchObject({ method: 'GET', headers: { Authorization: 'Bearer synthetic-session', Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error' })
    expect(init?.body).toBeUndefined()
  })

  it('keeps a valid empty list distinct from a failure', async () => {
    const { api } = setup([])
    expect(await api.listExams(courseId)).toEqual([])
  })

  it('loads settings and eligible graders through existing fixed endpoints', async () => {
    const { api, fetcher, token } = setup(wire)
    expect(await api.loadSettings(examId)).toEqual(saved)
    fetcher.mockImplementation(async () => Response.json([{ id: graderId, label: 'Synthetic TA', course_role: 'ta' }]))
    expect(await api.loadGraders(examId)).toEqual(graders)
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `https://api.example/exams/${examId}/settings`, `https://api.example/exams/${examId}/graders`,
    ])
    expect(token).toHaveBeenCalledTimes(2)
  })

  it('obtains a fresh token for every list/load/graders/save operation, never caches it', async () => {
    const { api, fetcher, token } = setup()
    token.mockImplementation(async () => `session-${token.mock.calls.length}`)
    await api.listExams(courseId)
    fetcher.mockImplementation(async () => Response.json(wire))
    await api.loadSettings(examId)
    fetcher.mockImplementation(async () => Response.json([]))
    await api.loadGraders(examId)
    fetcher.mockImplementation(async () => Response.json(wire))
    await api.saveSettings(examId, examSettingsFromSnapshot(saved), graders, saved)
    expect(token).toHaveBeenCalledTimes(4)
    expect(fetcher.mock.calls.map(([, init]) => new Headers(init?.headers).get('Authorization')))
      .toEqual(['Bearer session-1', 'Bearer session-2', 'Bearer session-3', 'Bearer session-4'])
  })

  it.each([null, '', ' ', ' session', 'session\n', 'session\r', 'session\u2028', 'session\u2029', 'session:invalid'])('rejects missing/unsafe token %j before any fetch', async (value) => {
    const { api, token, fetcher } = setup()
    token.mockResolvedValue(value as string)
    await expect(api.listExams(courseId)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    await expect(api.loadSettings(examId)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    await expect(api.loadGraders(examId)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    await expect(api.saveSettings(examId, examSettingsFromSnapshot(saved), graders, saved)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('sanitizes session lookup failures without echoing tokens/errors', async () => {
    const { api, token, fetcher } = setup()
    token.mockRejectedValue(new Error('PRIVATE session details'))
    await expect(api.listExams(courseId)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    await expect(api.listExams(courseId)).rejects.not.toThrow('PRIVATE')
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each(['0', '01', '-1', '1e3', '1/other', '1?actor=other', '9223372036854775808', '1\n', '1\r', '1\u2028', '1\u2029'])('rejects unsafe course/exam ID %j before token lookup', async (value) => {
    const { api, token, fetcher } = setup()
    for (const operation of [() => api.listExams(value), () => api.loadSettings(value), () => api.loadGraders(value), () => api.saveSettings(value, examSettingsFromSnapshot(saved), graders, saved)]) {
      await expect(operation()).rejects.toMatchObject({ status: 422 })
    }
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([
    null, {}, [null], [1], [{ ...row, course_id: '12' }], [{ ...row, exam_id: 1 }],
    [{ ...row, exam_id: '0' }], [{ ...row, exam_id: '9223372036854775808' }], [row, { ...row }],
    [{ ...row, exam_id: `${examId}\n` }], [{ ...row, course_id: `${courseId}\n` }],
    [{ ...row, title: '' }], [{ ...row, title: '   ' }], [{ ...row, title: 'x'.repeat(256) }],
    [{ ...row, title: 'x\nother' }], [{ ...row, title: 'x\u0000' }], [{ ...row, title: '\ud800' }],
    [{ ...row, instructions: 4 }], [{ ...row, instructions: 'x'.repeat(10001) }],
    [{ ...row, due_at: '2026-02-30T12:00:00Z' }], [{ ...row, due_at: '2026-10-24T12:00:00' }],
    [{ ...row, due_at: '2026-10-24T12:00:00Z\n' }], [{ ...row, is_published: 'false' }],
    [{ ...row, extra: true }], [{ exam_id: examId, course_id: courseId, title: row.title }],
  ].map((value) => ({ value })))('rejects malformed, cross-course or duplicate list rows rather than showing an empty list: %j', async ({ value }) => {
    const { api } = setup(value)
    await expect(api.listExams(courseId)).rejects.toMatchObject({ status: 503, outcome: 'rejected' })
  })

  it('accepts a bounded Unicode title, multiline instructions and timezone-aware due date', async () => {
    const { api } = setup([{ ...row, title: ` ${'🧪'.repeat(255)} `, instructions: 'Line 1\nLine 2\tmore', due_at: '2026-10-24T12:00:00.123456-04:00', is_published: true }])
    // Whitespace counts toward the backend VARCHAR limit; use a stored 255-character value.
    await expect(api.listExams(courseId)).rejects.toMatchObject({ status: 503 })
    const accepted = setup([{ ...row, title: '🧪'.repeat(255), instructions: 'Line 1\nLine 2\tmore', due_at: '2026-10-24T12:00:00.123456-04:00', is_published: true }])
    expect((await accepted.api.listExams(courseId))[0].title).toBe('🧪'.repeat(255))
  })

  it('returns copied minimal references, not mutable backend DTOs', async () => {
    const dto = { ...row }
    const { api, fetcher } = setup()
    fetcher.mockResolvedValue({ status: 200, redirected: false, json: async () => [dto] } as Response)
    const result = await api.listExams(courseId)
    dto.title = 'Later source mutation'
    expect(result).toEqual([{ examId, courseId, title: row.title }])
    expect(Object.keys(result[0])).toEqual(['examId', 'courseId', 'title'])
  })

  it('bounds the list to 1000 references without silently truncating', async () => {
    const thousand = Array.from({ length: 1000 }, (_, index) => ({ ...row, exam_id: String(index + 1) }))
    expect(await setup(thousand).api.listExams(courseId)).toHaveLength(1000)
    await expect(setup([...thousand, { ...row, exam_id: '1001' }]).api.listExams(courseId)).rejects.toMatchObject({ status: 503 })
  })

  it.each([201, 202, 204, 301, 401, 403, 404, 408, 429, 500, 503])('requires strict list HTTP200 and sanitizes status %s', async (status) => {
    const { api, fetcher } = setup()
    fetcher.mockResolvedValue(new Response(status === 204 ? null : 'PRIVATE server details', { status }))
    await expect(api.listExams(courseId)).rejects.toMatchObject({ status, outcome: 'rejected' })
    await expect(api.listExams(courseId)).rejects.not.toThrow('PRIVATE')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it.each(['network', 'malformed', 'redirected', 'opaque'] as const)('rejects unverifiable list response: %s', async (mode) => {
    const { api, fetcher } = setup()
    if (mode === 'network') fetcher.mockRejectedValue(new Error('PRIVATE network detail'))
    else if (mode === 'malformed') fetcher.mockResolvedValue(new Response('{'))
    else fetcher.mockResolvedValue({ status: 200, redirected: mode === 'redirected', type: mode === 'opaque' ? 'opaqueredirect' : 'basic', json: async () => [row] } as Response)
    await expect(api.listExams(courseId)).rejects.toBeInstanceOf(ExamSettingsApiError)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not look up a token or fetch when already cancelled', async () => {
    const { api, token, fetcher } = setup()
    const controller = new AbortController()
    controller.abort()
    await expect(api.listExams(courseId, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(api.saveSettings(examId, examSettingsFromSnapshot(saved), graders, saved, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('does not send a save if the caller leaves while awaiting authentication', async () => {
    const { api, token, fetcher } = setup()
    const controller = new AbortController()
    token.mockImplementation(async () => { controller.abort(); return 'session' })
    await expect(api.saveSettings(examId, examSettingsFromSnapshot(saved), graders, saved, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('discards a cancelled list during fetch or JSON reading', async () => {
    for (const phase of ['fetch', 'json']) {
      const { api, fetcher } = setup()
      const controller = new AbortController()
      fetcher.mockImplementation(async () => {
        if (phase === 'fetch') controller.abort()
        return { status: 200, json: async () => { if (phase === 'json') controller.abort(); return [row] } } as Response
      })
      await expect(api.listExams(courseId, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    }
  })

  it('captures submitted values/options/revision before authentication awaits', async () => {
    let completeToken!: (value: string) => void
    const token = vi.fn(() => new Promise<string>((resolve) => { completeToken = resolve }))
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      ...wire, is_published: true, updated_at: '2026-12-01T12:00:00Z',
    }))
    const api = createInstructorExamSetupApi('https://api.example', token, fetcher)
    const input = { ...examSettingsFromSnapshot(saved), isPublished: true }
    const savedInput = { ...saved, graderIds: [...saved.graderIds] }
    const inputOptions = graders.map((item) => ({ ...item }))
    const pending = api.saveSettings(examId, input, inputOptions, savedInput)
    input.isPublished = false
    input.graderIds.length = 0
    inputOptions.length = 0
    savedInput.updatedAt = '2026-10-24T12:00:00Z'
    completeToken('session')
    await pending
    const body = JSON.parse(fetcher.mock.calls[0][1]?.body as string)
    expect(body).toEqual({ due_at: null, is_published: true, grader_ids: [graderId], expected_updated_at: revision })
  })

  it.each(['http://remote.example', 'https://user:password@api.example', 'https://api.example/path', '//api.example', 'https://api.example?secret=x', 'https://api.example#fragment', ' https://api.example', 'https://api.example\n', 'http://127.1:8787', 'https://api.example\\path'])('rejects unsafe configuration %j before session/network access', (origin) => {
    const token = vi.fn(async () => 'session')
    const fetcher = vi.fn<typeof fetch>()
    expect(() => createInstructorExamSetupApi(origin, token, fetcher)).toThrow()
    expect(token).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })
})
