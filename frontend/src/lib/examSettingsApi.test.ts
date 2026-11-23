import { describe, expect, it, vi } from 'vitest'
import { createExamSettingsApi, ExamSettingsApiError } from './examSettingsApi'
import type { SavedExamSettings } from './examSettingsApi'
import { examSettingsFromSnapshot } from './examSettings'

const grader = '22222222-2222-4222-8222-222222222222'
const revision = '2026-10-12T14:00:00.123456Z'
const responseBody = { exam_id: '9007199254740993', course_id: '12', due_at: null, is_published: false, grader_ids: [grader], updated_at: revision }
const options = [{ id: grader, label: 'Synthetic TA', courseRole: 'ta' as const }]
const savedSettings: SavedExamSettings = {
  examId: responseBody.exam_id, courseId: responseBody.course_id, dueAt: null,
  isPublished: false, graderIds: [grader], updatedAt: revision,
}

describe('proposed settings API adapter', () => {
  it('loads decimal-string IDs and preserves the exact revision; one authenticated atomic save', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => Response.json(init?.method === 'PUT'
      ? { ...responseBody, is_published: true, updated_at: '2026-10-12T14:00:00.123457Z' } : responseBody))
    const api = createExamSettingsApi('https://api.example', fetcher)
    const saved = await api.load(responseBody.exam_id, 'session')
    expect(saved.examId).toBe('9007199254740993')
    expect(saved.updatedAt).toBe(revision)
    await api.save(saved.examId, 'session', { ...examSettingsFromSnapshot(saved), isPublished: true }, options, saved)
    expect(fetcher).toHaveBeenCalledTimes(2)
    const [url, init] = fetcher.mock.calls[1]
    expect(url).toBe(`https://api.example/exams/${saved.examId}/settings`)
    expect(init?.headers).toEqual({ Authorization: 'Bearer session', Accept: 'application/json', 'Content-Type': 'application/json' })
    expect(init?.credentials).toBe('omit')
    expect(init?.redirect).toBe('error')
    expect(init?.cache).toBe('no-store')
    expect(JSON.parse(init?.body as string)).toEqual({ due_at: null, is_published: true, grader_ids: [grader], expected_updated_at: revision })
  })

  it.each([
    { is_published: false }, { updated_at: revision }, { grader_ids: [] }, { due_at: '2026-10-12T14:10:00Z' },
  ])('does not confirm a well-formed 200 that misses the submitted change or its revision', async (change) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      ...responseBody, is_published: true, updated_at: '2026-10-12T14:00:00.123457Z', ...change,
    }))
    const value = { ...examSettingsFromSnapshot(savedSettings), isPublished: true }
    await expect(createExamSettingsApi('https://api.example', fetcher).save(savedSettings.examId, 'session', value, options, savedSettings))
      .rejects.toMatchObject({ outcome: 'unknown' })
  })

  it('maps course-scoped eligible graders', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([{ id: grader, label: 'Synthetic TA', course_role: 'ta' }])))
    expect(await createExamSettingsApi('http://localhost:8787', fetcher).graders('1', 'session')).toEqual(options)
  })

  it.each([{ result: [{ id: grader, label: 'TA', course_role: ['ta'] }] }, { result: [
    { id: grader, label: 'TA', course_role: 'ta' }, { id: grader, label: 'TA', course_role: 'ta' },
  ] }])('rejects invalid or duplicate grader options %j', async ({ result }) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(result))
    await expect(createExamSettingsApi('https://api.example', fetcher).graders('1', 'session')).rejects.toBeInstanceOf(ExamSettingsApiError)
  })

  it('rejects an already aborted read before networking', async () => {
    const controller = new AbortController()
    controller.abort()
    const abort = new DOMException('Aborted', 'AbortError')
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(abort)
    await expect(createExamSettingsApi('https://api.example', fetcher).load('1', 'session', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([401, 403, 404, 409, 422, 500, 503])('sanitizes error %s and does not retry a save', async (status) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('PRIVATE credentials', { status }))
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.load('1', 'session')).rejects.toMatchObject({ status })
    expect(fetcher).toHaveBeenCalledTimes(1)
    await expect(api.load('1', 'session')).rejects.not.toThrow('PRIVATE')
  })

  it('retains uncertainty after a network failure rather than asserting the save did not happen', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('private network message'))
    const api = createExamSettingsApi('https://api.example', fetcher)
    const saved = { examId: responseBody.exam_id, courseId: '12', dueAt: null, isPublished: false, graderIds: [grader], updatedAt: revision }
    await expect(api.save(saved.examId, 'session', examSettingsFromSnapshot(saved), options, saved)).rejects.toThrow('save result is unknown')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([
    { exam_id: 1 }, { exam_id: '2' }, { course_id: '0' }, { grader_ids: ['invalid'] },
    { grader_ids: [grader, grader] }, { due_at: '2026-02-30T00:00:00Z' },
    { updated_at: 'not a timestamp' }, { is_published: 'false' },
  ])('rejects malformed saved data %j', async (changes) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ...responseBody, ...changes })))
    await expect(createExamSettingsApi('https://api.example', fetcher).load(responseBody.exam_id, 'session')).rejects.toBeInstanceOf(ExamSettingsApiError)
  })

  it.each(['http://remote.example', 'https://user:password@api.example', 'https://api.example/path', 'https://api.example?token=x'])('rejects unsafe API origin %s', (origin) => {
    expect(() => createExamSettingsApi(origin)).toThrow()
  })

  it.each(['0', '01', 'abc', '9223372036854775808'])('rejects unsafe exam ID %s before networking', async (examId) => {
    const fetcher = vi.fn<typeof fetch>()
    await expect(createExamSettingsApi('https://api.example', fetcher).load(examId, 'session')).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('rejects missing sessions and mismatched saved exams without networking', async () => {
    const fetcher = vi.fn<typeof fetch>()
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.load('1', '')).rejects.toMatchObject({ status: 401 })
    await expect(api.save('2', 'session', { dueAtLocal: '', isPublished: false, graderIds: [] }, [], {
      examId: '1', courseId: '12', dueAt: null, isPublished: false, graderIds: [], updatedAt: revision,
    })).rejects.toThrow('Reload')
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('production settings transport and uncertain-write boundaries', () => {
  it('preserves the existing two-argument error constructor with rejected default', () => {
    expect(new ExamSettingsApiError(409, 'Reload')).toMatchObject({ status: 409, outcome: 'rejected' })
    expect(new ExamSettingsApiError(503, 'Unknown', 'unknown')).toMatchObject({ status: 503, outcome: 'unknown' })
  })

  it.each([400, 401, 403, 404, 409, 413, 415, 422, 429])('treats explicit HTTP%s as a confirmed rejection without reading private bodies or retrying', async (status) => {
    const json = vi.fn()
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue({ status, json } as unknown as Response)
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings))
      .rejects.toMatchObject({ status, outcome: 'rejected' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(json).not.toHaveBeenCalled()
  })

  it.each([408, 500, 502, 503, 504, 201, 202, 204, 205, 206, 299, 301, 302, 304, 307, 308])('keeps HTTP%s ambiguous after the server may already have committed', async (status) => {
    let committed = false
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
      committed = true
      return { status, json: async () => ({ ...responseBody }) } as Response
    })
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings))
      .rejects.toMatchObject({ status, outcome: 'unknown' })
    expect(committed).toBe(true)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('classifies a failed or aborted sent fetch as unknown even after a simulated commit', async () => {
    for (const aborted of [false, true]) {
      let committed = false
      const controller = new AbortController()
      const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
        committed = true
        if (aborted) controller.abort()
        throw new Error('PRIVATE transport detail')
      })
      const api = createExamSettingsApi('https://api.example', fetcher)
      const result = api.save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings, controller.signal)
      await expect(result).rejects.toMatchObject({ status: 503, outcome: 'unknown' })
      await expect(result).rejects.not.toThrow('PRIVATE')
      expect(committed).toBe(true)
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
  })

  it.each(['fetch', 'json'] as const)('keeps abort after %s ambiguous for a write but cancels a read', async (phase) => {
    for (const method of ['GET', 'PUT']) {
      const controller = new AbortController()
      const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
        if (phase === 'fetch') controller.abort()
        return { status: 200, json: async () => { if (phase === 'json') controller.abort(); return responseBody } } as Response
      })
      const api = createExamSettingsApi('https://api.example', fetcher)
      const result = method === 'GET'
        ? api.load(savedSettings.examId, 'session', controller.signal)
        : api.save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings, controller.signal)
      await expect(result).rejects.toMatchObject(method === 'GET' ? { name: 'AbortError' } : { outcome: 'unknown' })
      expect(fetcher).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects a pre-aborted write without dispatching it', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetcher = vi.fn<typeof fetch>()
    await expect(createExamSettingsApi('https://api.example', fetcher)
      .save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings, controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([
    { exam_id: '2' }, { course_id: '13' }, { grader_ids: [grader, grader.toUpperCase()] },
    { due_at: '2026-02-30T00:00:00Z' }, { updated_at: '2026-10-24T10:00:00Z\n' },
    { is_published: 'true' }, { extra: true }, { due_at: undefined },
  ])('does not acknowledge malformed or wrong-context PUT200 snapshots: %j', async (changes) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ...responseBody, ...changes }))
    await expect(createExamSettingsApi('https://api.example', fetcher)
      .save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings))
      .rejects.toMatchObject({ status: 503, outcome: 'unknown' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('does not acknowledge an unreadable PUT200 as a rejected save', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('PRIVATE not JSON'))
    const result = createExamSettingsApi('https://api.example', fetcher)
      .save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings)
    await expect(result).rejects.toMatchObject({ status: 503, outcome: 'unknown' })
    await expect(result).rejects.not.toThrow('PRIVATE')
  })

  it.each(['redirected', 'opaque'] as const)('refuses %s replies before decoding', async (mode) => {
    const json = vi.fn(async () => responseBody)
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => ({ status: 200,
      redirected: mode === 'redirected', type: mode === 'opaque' ? 'opaqueredirect' : 'basic', json,
    } as unknown as Response))
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.load(savedSettings.examId, 'session')).rejects.toMatchObject({ outcome: 'rejected' })
    await expect(api.save(savedSettings.examId, 'session', examSettingsFromSnapshot(savedSettings), options, savedSettings)).rejects.toMatchObject({ outcome: 'unknown' })
    expect(json).not.toHaveBeenCalled()
  })

  it.each(['', ' session', 'session ', 'session\n', 'session\r', 'session\u2028', 'session\u2029', 'session:bad'])('rejects malformed bearer %j before networking', async (token) => {
    const fetcher = vi.fn<typeof fetch>()
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.load('1', token)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    await expect(api.save(savedSettings.examId, token, examSettingsFromSnapshot(savedSettings), options, savedSettings)).rejects.toMatchObject({ status: 401, outcome: 'rejected' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each(['\n', '\r', '\u2028', '\u2029'])('rejects ID and UUID spellings with suffix %j', async (suffix) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ...responseBody, grader_ids: [grader + suffix] }))
    const api = createExamSettingsApi('https://api.example', fetcher)
    await expect(api.load(responseBody.exam_id + suffix, 'session')).rejects.toMatchObject({ status: 422 })
    expect(fetcher).not.toHaveBeenCalled()
    await expect(api.load(responseBody.exam_id, 'session')).rejects.toMatchObject({ status: 503 })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([
    [{ id: grader, label: '', course_role: 'ta' }], [{ id: grader, label: 'x'.repeat(256), course_role: 'ta' }],
    [{ id: grader, label: 'x\nTA', course_role: 'ta' }], [{ id: grader, label: '\ud800', course_role: 'ta' }],
    [{ id: grader, label: 'TA', course_role: 'admin' }], [{ id: grader, label: 'TA', course_role: 'ta', secret: true }],
    [{ id: grader, label: 'TA', course_role: 'ta' }, { id: grader.toUpperCase(), label: 'TA', course_role: 'ta' }],
  ].map((result) => ({ result })))('validates all eligible-grader labels and roles without leaking extras: %j', async ({ result }) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(result))
    await expect(createExamSettingsApi('https://api.example', fetcher).graders('1', 'session')).rejects.toMatchObject({ status: 503 })
  })

  it('returns copied grader arrays and normalizes UUID case', async () => {
    const source = { ...responseBody, grader_ids: [grader.toUpperCase()] }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue({ status: 200, json: async () => source } as Response)
    const result = await createExamSettingsApi('https://api.example', fetcher).load(responseBody.exam_id, 'session')
    source.grader_ids.length = 0
    expect(result.graderIds).toEqual([grader])
    expect(result.updatedAt).toBe(revision)
  })

  it.each([
    { isPublished: 'false' }, { graderIds: [grader, grader] }, { graderIds: ['33333333-3333-4333-8333-333333333333'] },
    { graderIds: [grader + '\n'] }, { dueAtLocal: '2026-02-30T12:00' }, { graderIds: Array.from({ length: 101 }, () => grader) },
  ])('validates draft fields before networking: %j', async (change) => {
    const fetcher = vi.fn<typeof fetch>()
    const value = { ...examSettingsFromSnapshot(savedSettings), ...change } as ReturnType<typeof examSettingsFromSnapshot>
    await expect(createExamSettingsApi('https://api.example', fetcher).save(savedSettings.examId, 'session', value, options, savedSettings))
      .rejects.toMatchObject({ status: 422, outcome: 'rejected' })
    expect(fetcher).not.toHaveBeenCalled()
  })
})
