import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ExamBuilderPreview from './ExamBuilderPreview'
import { examBuilderMockResponse, examBuilderMockUpdateResponse, mockSavedExam } from './examBuilderMockApi'
import { parseCreatedExam, parseUpdatedExam } from '../lib/examBuilderApi'
import type { CreateExamPayload, UpdateExamPayload } from '../lib/examBuilder'

const payload: CreateExamPayload = {
  course_id: '2', title: 'Synthetic exam', instructions: null,
  questions: [{ question_number: 1, prompt: 'First?', sample_answer: null }, { question_number: 2, prompt: 'Second?', sample_answer: null }],
  rubric: [
    { position: 1, name: 'Accuracy', description: null, max_points: '10.00', levels: [{ label: 'Proficient', points: '10.00', description: null }] },
    { position: 2, name: 'Communication', description: null, max_points: '2.50', levels: [{ label: 'Clear', points: '2.50', description: null }] },
  ],
}

describe('Exam Builder mock preview', () => {
  it('reuses the real form, labels itself mock-only and lists synthetic courses', () => {
    const html = renderToStaticMarkup(createElement(ExamBuilderPreview))
    expect(html).toContain('Task 6.5 · mock-only Exam Builder preview')
    expect(html).toContain('Create Oral Exam')
    expect(html).toContain('<legend>Rubric</legend>')
    expect(html).toContain('CS 4520 – Synthetic Data Structures')
    expect(html).toContain('in-memory API responses')
    expect(html).toContain('Exam Settings &amp; Publish')
    expect(html).toContain('Student list upload')
    expect(html).toContain('No mock request yet.')
  })

  it('returns a stored exam the real adapter accepts, with its total points', async () => {
    const response = examBuilderMockResponse(payload, 'success', 42)
    expect(response.status).toBe(201)
    const exam = parseCreatedExam(await response.json(), payload)
    expect(exam).toEqual(mockSavedExam(payload, 42))
    expect(exam.total_points).toBe('12.50')
  })

  it('answers an update against the saved version, keeping fields that were not sent', async () => {
    const previous = { ...mockSavedExam(payload, 42), is_published: true, content_locked: true }
    const update: UpdateExamPayload = {
      exam_id: '42', expected_updated_at: previous.updated_at, title: 'Renamed', instructions: null,
      rubric: [{ ...payload.rubric[0], levels: [...payload.rubric[0].levels, { label: 'Beginning', points: '0.00', description: null }] }],
    }
    const exam = parseUpdatedExam(await examBuilderMockUpdateResponse(previous, update, 'success', 1).json(), update)
    expect(exam.title).toBe('Renamed')
    expect(exam.questions.map((question) => question.prompt)).toEqual(['First?', 'Second?'])
    expect(exam.rubric[0].levels.map((level) => level.label)).toEqual(['Proficient', 'Beginning'])
    expect(exam.is_published).toBe(true)
    expect(exam.content_locked).toBe(true)
    expect(exam.updated_at).not.toBe(previous.updated_at)
    expect(examBuilderMockUpdateResponse(previous, { ...update, expected_updated_at: '2020-01-01T00:00:00Z' }, 'success', 1).status).toBe(409)
  })

  it('provides rejection, conflict, network and malformed outcomes', async () => {
    expect(examBuilderMockResponse(payload, 'invalid', 1).status).toBe(422)
    expect(examBuilderMockResponse(payload, 'forbidden', 1).status).toBe(403)
    expect(examBuilderMockResponse(payload, 'conflict', 1).status).toBe(409)
    expect(() => examBuilderMockResponse(payload, 'network', 1)).toThrow(TypeError)
    expect(() => parseCreatedExam({ exam_id: '1' }, payload)).toThrow()
  })
})
