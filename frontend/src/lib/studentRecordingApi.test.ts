import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createPracticeStudentRecordingApi, createStudentRecordingApi, isValidStudentRecordingExamId, parseStudentRecordingExam, STUDENT_RECORDING_MOCK_NOTICE } from './studentRecordingApi'

const actor = '11111111-1111-4111-8111-111111111111'
const response = () => ({ student_id: actor, exam_id: '41', course_id: '12', title: 'Synthetic assigned exam', due_at: null,
  instructions: 'Explain your answer.', allow_multiple_attempts: false, can_submit: true, submission: null,
  questions: [{ question_id: '71', prompt: 'What is a stack?' }, { question_id: '72', prompt: 'Give an example.' }] })
const fixture = () => {
  const get = vi.fn().mockResolvedValue(response())
  return { get, api: createStudentRecordingApi(actor, { get }) }
}

describe('student-safe real exam content', () => {
  it('uses the authenticated real content endpoint and stable saved question IDs', async () => {
    const { api, get } = fixture(), abort = new AbortController()
    const result = await api.load('41', abort.signal)
    expect(get).toHaveBeenCalledExactlyOnceWith('/StudentExamSubmission', abort.signal, { exam_id: '41' })
    expect(result).toMatchObject({ examId: '41', courseId: '12', title: 'Synthetic assigned exam', contentSource: 'api', canSubmit: true,
      questions: [{ id: '71', prompt: 'What is a stack?' }, { id: '72', prompt: 'Give an example.' }], submission: null })
    expect(result.instructions).not.toContain('synthetic practice')
    expect(Object.isFrozen(result.questions)).toBe(true)
  })
  it('returns saved submission state after a reload rather than replacing it with a mock success or blocking viewing', async () => {
    const raw = { ...response(), can_submit: false, submission: { submission_id: '99', status: 'transcribing', submitted_at: '2026-11-11T12:00:00Z', has_report: true } }
    expect(parseStudentRecordingExam(raw, actor, '41')).toMatchObject({ canSubmit: false,
      submission: { submissionId: '99', status: 'transcribing', hasReport: true } })
  })
  it('keeps an existing submission viewable when saved exam questions were later removed', () => {
    const raw = { ...response(), questions: [], can_submit: false, submission: { submission_id: '99', status: 'uploaded', submitted_at: '2026-11-11T12:00:00Z', has_report: true } }
    expect(parseStudentRecordingExam(raw, actor, '41')).toMatchObject({ questions: [], canSubmit: false, submission: { submissionId: '99' } })
  })
  it.each(['1', '9007199254740993', '9223372036854775807'])('preserves BIGINT IDs as strings: %s', async (id) => {
    const { api, get } = fixture()
    get.mockResolvedValue({ ...response(), exam_id: id })
    await expect(api.load(id)).resolves.toMatchObject({ examId: id })
    expect(get).toHaveBeenCalledWith('/StudentExamSubmission', undefined, { exam_id: id })
  })
  it.each(['', '0', '-1', '01', '1.0', '9223372036854775808', '1/record', '1?x=1', '1\n'])('refuses invalid ID %j before a request', async (id) => {
    const { api, get } = fixture()
    expect(isValidStudentRecordingExamId(id)).toBe(false)
    await expect(api.load(id)).rejects.toMatchObject({ status: 400 })
    expect(get).not.toHaveBeenCalled()
  })
  it.each([
    { student_id: '22222222-2222-4222-8222-222222222222' }, { exam_id: '42' }, { course_id: '0' }, { due_at: 'bad' },
    { instructions: null }, { questions: [] }, { questions: [{ question_id: '0', prompt: 'Bad ID' }] },
    { questions: [{ question_id: '71', prompt: 'x', sample_answer: 'PRIVATE' }] },
    { questions: [{ question_id: '71', prompt: 'x' }, { question_id: '71', prompt: 'y' }] },
    { rubric: 'PRIVATE' }, { can_submit: 'true' }, { allow_multiple_attempts: null },
    { submission: { submission_id: '99', status: 'made-up', submitted_at: '2026-11-11T12:00:00Z', has_report: true } },
    { submission: { submission_id: '99', status: 'uploaded', submitted_at: 'invalid', has_report: true } },
  ])('fails closed for invalid/private/mismatched response fields: %j', (change) => {
    expect(() => parseStudentRecordingExam({ ...response(), ...change }, actor, '41')).toThrow(ApiClientError)
  })
  it.each([401, 403, 404, 503])('preserves HTTP%s failure without falling back to practice or revealing server text', async (status) => {
    const { api, get } = fixture()
    get.mockRejectedValue(new ApiClientError(status, 'PRIVATE server response'))
    await expect(api.load('41')).rejects.toMatchObject({ status, message: expect.not.stringContaining('PRIVATE') })
    expect(get).toHaveBeenCalledOnce()
  })
  it('rechecks the API on every load and respects cancellation before and after a late response', async () => {
    const { api, get } = fixture(), abort = new AbortController()
    abort.abort()
    await expect(api.load('41', abort.signal)).rejects.toMatchObject({ name: 'AbortError' }); expect(get).not.toHaveBeenCalled()
    let resolve!: (value: unknown) => void
    get.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
    const late = new AbortController(), pending = api.load('41', late.signal)
    late.abort(); resolve(response())
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await api.load('41'); expect(get).toHaveBeenCalledTimes(2)
  })
  it('requires the current student identity without manufacturing Auth', () => {
    expect(() => createStudentRecordingApi('not-a-student', { get: vi.fn() })).toThrow(ApiClientError)
  })
})

describe('explicit practice only', () => {
  it('serves clearly synthetic practice without network or a real exam ID', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch')
    try {
      const api = createPracticeStudentRecordingApi(actor, { delayMs: 0 })
      expect(await api.load('practice')).toMatchObject({ examId: 'practice', contentSource: 'mock', notice: STUDENT_RECORDING_MOCK_NOTICE, submission: null })
      await expect(api.load('41')).rejects.toMatchObject({ status: 400 })
      expect(fetcher).not.toHaveBeenCalled()
    } finally { fetcher.mockRestore() }
  })
  it('cancels pending practice and validates identity/delay', async () => {
    expect(() => createPracticeStudentRecordingApi('bad')).toThrow()
    expect(() => createPracticeStudentRecordingApi(actor, { delayMs: -1 })).toThrow()
    const api = createPracticeStudentRecordingApi(actor, { delayMs: 1 }), abort = new AbortController()
    const pending = api.load('practice', abort.signal); abort.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
