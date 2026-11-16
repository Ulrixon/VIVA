import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createPracticeStudentRecordingApi, createStudentRecordingApi, isValidStudentRecordingExamId, parseStudentExamContent, STUDENT_RECORDING_EXAM_NOTICE, STUDENT_RECORDING_MOCK_NOTICE } from './studentRecordingApi'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'
import type { StudentExam } from './studentExamsTypes'

const actor = '11111111-1111-4111-8111-111111111111'
const exam: StudentExam = { exam_id: '9007199254740993', course_id: '12', title: 'Synthetic eligible exam',
  due_at: '2026-10-01T12:00:00Z', is_published: true, submission: null }
const fixture = (exams: StudentExam[] = [{ ...exam }], delayMs = 0) => {
  const list = vi.fn().mockResolvedValue(exams)
  return { list, api: createStudentRecordingApi(actor, { list }, { delayMs }) }
}

afterEach(() => vi.useRealTimers())

describe('student recording mock metadata boundary', () => {
  it('checks the exact student eligibility adapter before supplying explicitly synthetic content', async () => {
    const { list, api } = fixture()
    const controller = new AbortController()
    const result = await api.load(exam.exam_id, controller.signal)
    expect(list).toHaveBeenCalledExactlyOnceWith(actor, controller.signal)
    expect(result).toMatchObject({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title,
      dueAt: exam.due_at, contentSource: 'mock', notice: STUDENT_RECORDING_MOCK_NOTICE })
    expect(result.instructions).toContain('synthetic practice instructions')
    expect(result.instructions).toContain('does not submit')
    expect(result.questions).toHaveLength(3)
    expect(result.questions.map((question) => question.id)).toEqual(['mock-question-1', 'mock-question-2', 'mock-question-3'])
  })

  it('does not infer a deadline restriction for an otherwise eligible exam', async () => {
    const { api } = fixture()
    await expect(api.load(exam.exam_id)).resolves.toMatchObject({ dueAt: exam.due_at })
  })

  it('does not call a global fetch, upload or persistence service for mock content', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network access'))
    try {
      const { api } = fixture()
      await api.load(exam.exam_id)
      expect(fetcher).not.toHaveBeenCalled()
    } finally { fetcher.mockRestore() }
  })

  it('rechecks eligibility on every load and does not retain earlier authorization', async () => {
    const { list, api } = fixture()
    await api.load(exam.exam_id)
    list.mockResolvedValueOnce([])
    await expect(api.load(exam.exam_id)).rejects.toMatchObject({ status: 404 })
    expect(list).toHaveBeenCalledTimes(2)
  })

  it('returns only a generic unavailable error when a selected exam is absent', async () => {
    const { api } = fixture([])
    await expect(api.load('41')).rejects.toMatchObject({ status: 404, message: 'This exam is not available to your student account.' })
  })

  it.each(STUDENT_SUBMISSION_STATES)('blocks starting a new response for an existing %s submission', async (status) => {
    const { api } = fixture([{ ...exam, submission: { submission_id: '7', status } }])
    await expect(api.load(exam.exam_id)).rejects.toMatchObject({ status: 409 })
  })

  it.each([
    { label: 'unpublished', exams: [{ ...exam, is_published: false }] },
    { label: 'malformed course ID', exams: [{ ...exam, course_id: '12\n' }] },
    { label: 'unknown status', exams: [{ ...exam, submission: { submission_id: '7', status: 'unknown' } }] },
    { label: 'duplicate selected exam', exams: [{ ...exam }, { ...exam }] },
  ])('rejects $label eligibility rather than filtering it', async ({ exams }) => {
    const { api } = fixture(exams as StudentExam[])
    await expect(api.load(exam.exam_id)).rejects.toMatchObject({ status: 503 })
  })

  it('preserves fixed authenticated eligibility errors instead of replacing them with mock success', async () => {
    const { api, list } = fixture()
    const error = new ApiClientError(401, 'Sign in again.')
    list.mockRejectedValueOnce(error)
    await expect(api.load(exam.exam_id)).rejects.toBe(error)
  })

  it('returns defensive question copies and never mutates the supplied eligible row', async () => {
    const row = { ...exam }
    const { api } = fixture([row])
    const first = await api.load(exam.exam_id)
    first.questions[0].prompt = 'Changed only in this returned value'
    first.title = 'Changed title'
    const second = await api.load(exam.exam_id)
    expect(second.questions[0].prompt).not.toBe(first.questions[0].prompt)
    expect(second.title).toBe(exam.title)
    expect(row).toEqual(exam)
  })

  it('requires a canonical student identity before any eligibility request', () => {
    const list = vi.fn()
    expect(() => createStudentRecordingApi(actor + '\n', { list })).toThrow(ApiClientError)
    expect(list).not.toHaveBeenCalled()
  })

  it.each(['', '0', '-1', '01', '1.0', '9223372036854775808', '1/record', '1?x=1', '1\n', '1\r', '1\u2028', '1\u2029'])('rejects invalid selected ID %j before eligibility access', async (value) => {
    const { api, list } = fixture()
    expect(isValidStudentRecordingExamId(value)).toBe(false)
    await expect(api.load(value)).rejects.toMatchObject({ status: 400 })
    expect(list).not.toHaveBeenCalled()
  })

  it.each(['1', '9007199254740993', '9223372036854775807'])('preserves canonical BIGINT string %s', async (value) => {
    expect(isValidStudentRecordingExamId(value)).toBe(true)
    const { api } = fixture([{ ...exam, exam_id: value }])
    await expect(api.load(value)).resolves.toMatchObject({ examId: value })
  })

  it('makes no eligibility request for an already aborted load', async () => {
    const { api, list } = fixture()
    const controller = new AbortController(); controller.abort()
    await expect(api.load(exam.exam_id, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(list).not.toHaveBeenCalled()
  })

  it('cannot publish eligibility that arrives after cancellation', async () => {
    let resolve!: (value: StudentExam[]) => void
    const list = vi.fn().mockImplementation(() => new Promise<StudentExam[]>((done) => { resolve = done }))
    const api = createStudentRecordingApi(actor, { list }, { delayMs: 0 })
    const controller = new AbortController()
    const pending = api.load(exam.exam_id, controller.signal)
    controller.abort(); resolve([{ ...exam }])
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('cancels a pending mock response delay instead of publishing former-context content', async () => {
    vi.useFakeTimers()
    const { api } = fixture(undefined, 120)
    const controller = new AbortController()
    const pending = api.load(exam.exam_id, controller.signal)
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    await rejected
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([-1, 5001, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('bounds local response delay %j', (delayMs) => {
    expect(() => fixture(undefined, delayMs)).toThrow(RangeError)
  })
})

describe('separate signed-in recording practice fixture', () => {
  it('returns explicitly synthetic practice content without a network or eligibility adapter', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network access'))
    try {
      const api = createPracticeStudentRecordingApi(actor, { delayMs: 0 })
      const result = await api.load('practice')
      expect(result).toMatchObject({ examId: 'practice', courseId: 'practice', title: 'Practice oral exam',
        dueAt: null, contentSource: 'mock', notice: STUDENT_RECORDING_MOCK_NOTICE })
      expect(result.instructions).toContain('does not represent an assigned exam')
      expect(result.instructions).toContain('nothing is uploaded or submitted')
      expect(fetcher).not.toHaveBeenCalled()
    } finally { fetcher.mockRestore() }
  })

  it.each(['41', '9007199254740993', '', 'practice\n', '../practice'])('never impersonates a real exam or alternate route %j', async (value) => {
    const api = createPracticeStudentRecordingApi(actor, { delayMs: 0 })
    await expect(api.load(value)).rejects.toMatchObject({ status: 400 })
  })

  it('does not fall back to practice when actual exam eligibility fails', async () => {
    const { api } = fixture([])
    await expect(api.load(exam.exam_id)).rejects.toMatchObject({ status: 404 })
    await expect(api.load('practice')).rejects.toMatchObject({ status: 400 })
  })

  it('requires a canonical current student identity without creating an Auth session', () => {
    expect(() => createPracticeStudentRecordingApi('not-a-student')).toThrow(ApiClientError)
  })

  it('returns independent practice question objects for each load', async () => {
    const api = createPracticeStudentRecordingApi(actor, { delayMs: 0 })
    const first = await api.load('practice')
    first.questions[0].prompt = 'Changed local return'
    expect((await api.load('practice')).questions[0].prompt).not.toBe(first.questions[0].prompt)
  })

  it('cancels practice loading before publishing its local fixture', async () => {
    vi.useFakeTimers()
    const api = createPracticeStudentRecordingApi(actor, { delayMs: 120 })
    const controller = new AbortController()
    const pending = api.load('practice', controller.signal)
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    controller.abort()
    await rejected
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('saved exam content (GET /StudentExam)', () => {
  const reply = () => ({ exam_id: exam.exam_id, course_id: exam.course_id, title: exam.title, instructions: 'Explain your reasoning.\nUse examples.',
    due_at: '2026-10-01T12:00:00.000000Z', questions: [
      { question_id: '31', question_number: 1, prompt: 'Explain stacks.' }, { question_id: '32', question_number: 2, prompt: 'Explain queues.' }] })
  const withContent = (value: unknown = reply()) => {
    const list = vi.fn().mockResolvedValue([{ ...exam }])
    const content = vi.fn().mockResolvedValue(value)
    return { list, content, api: createStudentRecordingApi(actor, { list }, { delayMs: 0, content }) }
  }

  it('checks eligibility first, then returns the instructor’s instructions and questions', async () => {
    const { list, content, api } = withContent()
    const controller = new AbortController()
    const result = await api.load(exam.exam_id, controller.signal)
    expect(list).toHaveBeenCalledBefore(content)
    expect(content).toHaveBeenCalledExactlyOnceWith(exam.exam_id, controller.signal)
    expect(result).toEqual({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title, dueAt: exam.due_at,
      instructions: 'Explain your reasoning.\nUse examples.', questions: [{ id: '31', prompt: 'Explain stacks.' }, { id: '32', prompt: 'Explain queues.' }],
      contentSource: 'exam', notice: STUDENT_RECORDING_EXAM_NOTICE })
  })
  it('does not ask for content when the student may not take the exam or already submitted', async () => {
    const { content, api } = withContent()
    await expect(api.load('9007199254740995')).rejects.toMatchObject({ status: 404 })
    const list = vi.fn().mockResolvedValue([{ ...exam, submission: { submission_id: '21', status: 'uploaded' } }])
    await expect(createStudentRecordingApi(actor, { list }, { content }).load(exam.exam_id)).rejects.toMatchObject({ status: 409 })
    expect(content).not.toHaveBeenCalled()
  })
  it('accepts a null instruction text as empty', () => {
    expect(parseStudentExamContent({ ...reply(), instructions: null }, exam.exam_id, exam.course_id).instructions).toBe('')
  })
  it('says the exam is not ready when it has no questions', async () => {
    await expect(withContent({ ...reply(), questions: [] }).api.load(exam.exam_id)).rejects.toMatchObject({ status: 409, message: expect.stringContaining('not added questions') })
  })
  it.each([
    ['another exam', { ...reply(), exam_id: '9007199254740995' }],
    ['another course', { ...reply(), course_id: '13' }],
    ['a sample answer', { ...reply(), questions: [{ ...reply().questions[0], sample_answer: 'SECRET' }] }],
    ['an extra field', { ...reply(), rubric: [] }],
    ['questions out of order', { ...reply(), questions: [...reply().questions].reverse() }],
    ['a repeated question', { ...reply(), questions: [reply().questions[0], { ...reply().questions[0], question_number: 2 }] }],
    ['a blank prompt', { ...reply(), questions: [{ ...reply().questions[0], prompt: '  ' }] }],
    ['a control character', { ...reply(), instructions: 'bad\u0007' }],
    ['a list', [reply()]],
  ])('rejects a reply with %s', async (_name, value) => {
    await expect(withContent(value).api.load(exam.exam_id)).rejects.toMatchObject({ status: 503, message: expect.not.stringContaining('SECRET') })
  })
})
