import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ExamBuilderPreview from './ExamBuilderPreview'
import { examBuilderMockResponse, mockCreatedExam } from './examBuilderMockApi'
import { parseCreatedExam } from '../lib/examBuilderApi'
import type { CreateExamPayload } from '../lib/examBuilder'

const payload: CreateExamPayload = {
  course_id: '2', title: 'Synthetic exam', instructions: null,
  questions: [{ question_number: 1, prompt: 'First?', sample_answer: null }, { question_number: 2, prompt: 'Second?', sample_answer: null }],
}

describe('Exam Builder mock preview', () => {
  it('reuses the real form, labels itself mock-only and lists synthetic courses', () => {
    const html = renderToStaticMarkup(createElement(ExamBuilderPreview))
    expect(html).toContain('Task 6.5 · mock-only Exam Builder preview')
    expect(html).toContain('Create Oral Exam')
    expect(html).toContain('CS 4520 – Synthetic Data Structures')
    expect(html).toContain('in-memory API responses')
    expect(html).toContain('Exam Settings &amp; Publish')
    expect(html).toContain('Student list upload')
    expect(html).toContain('No mock request yet.')
  })

  it('returns a stored exam the real adapter accepts', async () => {
    const response = examBuilderMockResponse(payload, 'success', 42)
    expect(response.status).toBe(201)
    expect(parseCreatedExam(await response.json(), payload)).toEqual(mockCreatedExam(payload, 42))
  })

  it('provides rejection, network and malformed outcomes', async () => {
    expect(examBuilderMockResponse(payload, 'invalid', 1).status).toBe(422)
    expect(examBuilderMockResponse(payload, 'forbidden', 1).status).toBe(403)
    expect(() => examBuilderMockResponse(payload, 'network', 1)).toThrow(TypeError)
    expect(() => parseCreatedExam({ exam_id: '1' }, payload)).toThrow()
  })
})
