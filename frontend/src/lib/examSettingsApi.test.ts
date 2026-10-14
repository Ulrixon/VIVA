import { describe, expect, it, vi } from 'vitest'
import { createExamSettingsApi, ExamSettingsApiError } from './examSettingsApi'
import { examSettingsFromSnapshot } from './examSettings'

const grader = '22222222-2222-4222-8222-222222222222'
const revision = '2026-10-12T14:00:00.123456Z'
const responseBody = { exam_id: '9007199254740993', course_id: '12', due_at: null, is_published: false, grader_ids: [grader], updated_at: revision }
const options = [{ id: grader, label: 'Synthetic TA', courseRole: 'ta' as const }]

describe('proposed settings API adapter', () => {
  it('loads decimal-string IDs and preserves the exact revision; one authenticated atomic save', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json(responseBody))
    const api = createExamSettingsApi('https://api.example', fetcher)
    const saved = await api.load(responseBody.exam_id, 'session')
    expect(saved.examId).toBe('9007199254740993')
    expect(saved.updatedAt).toBe(revision)
    await api.save(saved.examId, 'session', { ...examSettingsFromSnapshot(saved), isPublished: true }, options, saved)
    expect(fetcher).toHaveBeenCalledTimes(2)
    const [url, init] = fetcher.mock.calls[1]
    expect(url).toBe(`https://api.example/exams/${saved.examId}/settings`)
    expect(init?.headers).toEqual({ Authorization: 'Bearer session', 'Content-Type': 'application/json' })
    expect(init?.credentials).toBe('omit')
    expect(init?.redirect).toBe('error')
    expect(JSON.parse(init?.body as string)).toEqual({ due_at: null, is_published: true, grader_ids: [grader], expected_updated_at: revision })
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

  it('passes through an explicit abort without retrying', async () => {
    const controller = new AbortController()
    controller.abort()
    const abort = new DOMException('Aborted', 'AbortError')
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(abort)
    await expect(createExamSettingsApi('https://api.example', fetcher).load('1', 'session', controller.signal)).rejects.toBe(abort)
    expect(fetcher).toHaveBeenCalledTimes(1)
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
