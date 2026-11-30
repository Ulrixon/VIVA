import { describe, it, expect, vi } from 'vitest'
import { createFeedbackReader, readFeedback } from './studentFeedback'
const one = { criterion_id: '4', name: 'Accuracy', score: '0', max_points: '5', comment: 'Explain the result.', evidence_start_ms: 0 }
const raw = { student_id: 'a', exam_id: '3', submission_id: '21', approved: true, video: null, criteria: [one] }
const parse = (value: unknown) => readFeedback(value, 'a', '3', '21', 'Oral exam')
describe('student-only feedback', () => {
  it('retains zero points and zero time and supports absent evidence', () => {
    expect(parse(raw)).toMatchObject({ criteria: [{ score: '0', startMs: 0 }] })
    expect(parse({ ...raw, criteria: [{ ...one, evidence_start_ms: null }] })).toMatchObject({ criteria: [{ startMs: null }] })
  })
  it('drops draft material before parsing or exposing it', () => {
    expect(parse({ ...raw, approved: false })).toEqual({ state: 'pending', title: 'Oral exam' })
  })
  it.each(['student_id', 'exam_id', 'submission_id'])('rejects mismatched %s', key => {
    expect(() => parse({ ...raw, [key]: '2' })).toThrow()
  })
  it('never calls the feedback or grader endpoints for an unapproved attempt', async () => {
    const get = vi.fn()
    const read = createFeedbackReader('a', { list: async () => [{ exam_id: '3', course_id: '2', title: 'Exam',
      due_at: null, is_published: true, submission: { submission_id: '21', status: 'graded' } }] }, { get })
    expect(await read('3')).toEqual({ state: 'pending', title: 'Exam' }); expect(get).not.toHaveBeenCalled()
  })
})
