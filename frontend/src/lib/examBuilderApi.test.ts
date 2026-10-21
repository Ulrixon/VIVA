import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createExamBuilderApi, parseCreatedExam } from './examBuilderApi'
import type { CreateExamPayload } from './examBuilder'

const payload: CreateExamPayload = {
  course_id: '2', title: 'Synthetic exam', instructions: 'Answer aloud.',
  questions: [
    { question_number: 1, prompt: 'First?', sample_answer: null },
    { question_number: 2, prompt: 'Second?', sample_answer: 'Because.' },
  ],
}
const created = {
  exam_id: '9007199254740993', course_id: '2', title: 'Synthetic exam', instructions: 'Answer aloud.', is_published: false,
  questions: [
    { question_id: '11', question_number: 1, prompt: 'First?', sample_answer: null },
    { question_id: '12', question_number: 2, prompt: 'Second?', sample_answer: 'Because.' },
  ],
}

describe('exam builder API adapter', () => {
  it('POSTs the payload to /UploadAssignment and returns the stored exam', async () => {
    const post = vi.fn().mockResolvedValue(created)
    const controller = new AbortController()
    await expect(createExamBuilderApi({ post }).create(payload, controller.signal)).resolves.toEqual(created)
    expect(post).toHaveBeenCalledWith('/UploadAssignment', payload, controller.signal)
  })

  it('passes transport errors through unchanged', async () => {
    const failure = new ApiClientError(403, 'You do not have permission to make this change.')
    await expect(createExamBuilderApi({ post: vi.fn().mockRejectedValue(failure) }).create(payload)).rejects.toBe(failure)
  })

  it('drops unknown response fields', () => {
    expect(parseCreatedExam({ ...created, created_by: 'someone', extra: 1 }, payload)).toEqual(created)
  })

  it.each([
    ['a non-object', null],
    ['a numeric exam id', { ...created, exam_id: 7 }],
    ['an exam id of zero', { ...created, exam_id: '0' }],
    ['an exam id above BIGINT', { ...created, exam_id: '9223372036854775808' }],
    ['a different course', { ...created, course_id: '3' }],
    ['missing questions', { ...created, questions: created.questions.slice(0, 1) }],
    ['out-of-order question numbers', { ...created, questions: [...created.questions].reverse() }],
    ['duplicate question ids', { ...created, questions: created.questions.map((question) => ({ ...question, question_id: '11' })) }],
    ['a non-boolean publish flag', { ...created, is_published: 'false' }],
  ])('treats %s as an unverified result rather than a failure', (_name, response) => {
    expect(() => parseCreatedExam(response, payload)).toThrow(expect.objectContaining({
      status: 503, message: expect.stringContaining('response could not be verified'),
    }))
  })
})
