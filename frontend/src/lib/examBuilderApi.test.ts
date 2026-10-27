import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createExamBuilderApi, parseCreatedExam, parseExamList, parseSavedExam, parseUpdatedExam } from './examBuilderApi'
import type { CreateExamPayload, UpdateExamPayload } from './examBuilder'

const payload: CreateExamPayload = {
  course_id: '2', title: 'Synthetic exam', instructions: 'Answer aloud.',
  questions: [
    { question_number: 1, prompt: 'First?', sample_answer: null },
    { question_number: 2, prompt: 'Second?', sample_answer: 'Because.' },
  ],
  rubric: [
    { position: 1, name: 'Accuracy', description: null, max_points: '4.00', levels: [
      { label: 'Correct', points: '4.00', description: null }, { label: 'Partial', points: '2.00', description: null },
    ] },
  ],
}
const saved = {
  exam_id: '9007199254740993', course_id: '2', title: 'Synthetic exam', instructions: 'Answer aloud.', is_published: false,
  total_points: '4.00', updated_at: '2026-10-21T12:00:00.123456Z', content_locked: false,
  questions: [
    { question_id: '11', question_number: 1, prompt: 'First?', sample_answer: null },
    { question_id: '12', question_number: 2, prompt: 'Second?', sample_answer: 'Because.' },
  ],
  rubric: [
    { criterion_id: '21', position: 1, name: 'Accuracy', description: null, max_points: '4.00', levels: [
      { level_id: '31', label: 'Correct', points: '4.00', description: null },
      { level_id: '32', label: 'Partial', points: '2.00', description: null },
    ] },
  ],
}
const update: UpdateExamPayload = {
  exam_id: saved.exam_id, expected_updated_at: '2026-10-21T11:00:00Z', title: 'Synthetic exam', instructions: 'Answer aloud.',
  rubric: payload.rubric,
}
const client = () => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() })

describe('exam builder API adapter', () => {
  it('POSTs the payload to /UploadAssignment and returns the stored exam', async () => {
    const transport = client()
    transport.post.mockResolvedValue(saved)
    const controller = new AbortController()
    await expect(createExamBuilderApi(transport).create(payload, controller.signal)).resolves.toEqual(saved)
    expect(transport.post).toHaveBeenCalledWith('/UploadAssignment', payload, controller.signal)
  })

  it('PUTs an update to /UpdateAssignment and returns the new version', async () => {
    const transport = client()
    transport.put.mockResolvedValue(saved)
    await expect(createExamBuilderApi(transport).update(update)).resolves.toEqual(saved)
    expect(transport.put).toHaveBeenCalledWith('/UpdateAssignment', update, undefined)
  })

  it('reopens an exam from GET /exams/{exam_id}/content', async () => {
    const transport = client()
    transport.get.mockResolvedValue(saved)
    await expect(createExamBuilderApi(transport).read(saved.exam_id)).resolves.toEqual(saved)
    expect(transport.get).toHaveBeenCalledWith(`/exams/${saved.exam_id}/content`, undefined)
  })

  it('lists a course\'s exams with GET /exams?course_id=', async () => {
    const transport = client()
    const exams = [{ exam_id: '5', course_id: '2', title: 'Draft exam', instructions: null, due_at: null, is_published: false }]
    transport.get.mockResolvedValue(exams)
    await expect(createExamBuilderApi(transport).list('2')).resolves.toEqual([
      { exam_id: '5', course_id: '2', title: 'Draft exam', is_published: false, due_at: null },
    ])
    expect(transport.get).toHaveBeenCalledWith('/exams', undefined, { course_id: '2' })
  })

  it('refuses invalid IDs before sending anything', async () => {
    const transport = client()
    const api = createExamBuilderApi(transport)
    await expect(api.read('../1')).rejects.toMatchObject({ status: 400 })
    await expect(api.list('0')).rejects.toMatchObject({ status: 400 })
    expect(transport.get).not.toHaveBeenCalled()
  })

  it('passes transport errors through unchanged', async () => {
    const failure = new ApiClientError(403, 'You do not have permission to make this change.')
    const transport = client()
    transport.post.mockRejectedValue(failure)
    await expect(createExamBuilderApi(transport).create(payload)).rejects.toBe(failure)
  })

  it('drops unknown response fields', () => {
    expect(parseCreatedExam({ ...saved, created_by: 'someone', due_at: null, created_at: saved.updated_at }, payload)).toEqual(saved)
  })

  it.each([
    ['a non-object', null],
    ['a numeric exam id', { ...saved, exam_id: 7 }],
    ['an exam id of zero', { ...saved, exam_id: '0' }],
    ['an exam id above BIGINT', { ...saved, exam_id: '9223372036854775808' }],
    ['a different course', { ...saved, course_id: '3' }],
    ['a different title', { ...saved, title: 'Other' }],
    ['missing questions', { ...saved, questions: saved.questions.slice(0, 1) }],
    ['out-of-order question numbers', { ...saved, questions: [...saved.questions].reverse() }],
    ['duplicate question ids', { ...saved, questions: saved.questions.map((question) => ({ ...question, question_id: '11' })) }],
    ['a non-boolean publish flag', { ...saved, is_published: 'false' }],
    ['a missing rubric', { ...saved, rubric: undefined }],
    ['a missing criterion', { ...saved, rubric: [] }],
    ['a missing level', { ...saved, rubric: [{ ...saved.rubric[0], levels: saved.rubric[0].levels.slice(0, 1) }] }],
    ['points as a number', { ...saved, rubric: [{ ...saved.rubric[0], max_points: 4 }] }],
    ['points without two decimals', { ...saved, rubric: [{ ...saved.rubric[0], max_points: '4' }] }],
    ['a wrong criterion position', { ...saved, rubric: [{ ...saved.rubric[0], position: 2 }] }],
    ['duplicate level ids', { ...saved, rubric: [{ ...saved.rubric[0], levels: saved.rubric[0].levels.map((level) => ({ ...level, level_id: '31' })) }] }],
    ['a missing revision', { ...saved, updated_at: undefined }],
    ['a non-boolean lock flag', { ...saved, content_locked: 'false' }],
  ])('treats %s as an unverified save rather than a failure', (_name, response) => {
    expect(() => parseCreatedExam(response, payload)).toThrow(expect.objectContaining({
      status: 503, message: expect.stringContaining('response could not be verified'),
    }))
  })

  it('checks that an update answers for the same exam and the rubric that was sent', () => {
    expect(parseUpdatedExam(saved, update)).toEqual(saved)
    expect(() => parseUpdatedExam({ ...saved, exam_id: '8' }, update)).toThrow(ApiClientError)
    expect(() => parseUpdatedExam({ ...saved, rubric: [] }, update)).toThrow(ApiClientError)
    // Questions were not sent, so their count is not compared.
    expect(parseUpdatedExam({ ...saved, questions: saved.questions.slice(0, 1) }, update).questions).toHaveLength(1)
  })

  it('reports an unreadable exam as a load failure, not a save', () => {
    expect(() => parseSavedExam({ exam_id: '1' }, 'The exam could not be loaded. Try again later.')).toThrow('could not be loaded')
  })

  it('accepts only a list for the requested course', () => {
    expect(() => parseExamList([{ exam_id: '5', course_id: '3', title: 'x', is_published: false, due_at: null }], '2')).toThrow(ApiClientError)
    expect(() => parseExamList({}, '2')).toThrow(ApiClientError)
    expect(() => parseExamList([
      { exam_id: '5', course_id: '2', title: 'x', is_published: false, due_at: null },
      { exam_id: '5', course_id: '2', title: 'y', is_published: false, due_at: null },
    ], '2')).toThrow(ApiClientError)
  })
})
