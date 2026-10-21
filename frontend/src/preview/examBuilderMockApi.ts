import type { CreateExamPayload, CreatedExam } from '../lib/examBuilder'

export type ExamBuilderMockOutcome = 'success' | 'invalid' | 'forbidden' | 'network' | 'malformed'

export const MOCK_API_ORIGIN = 'https://mock.viva.invalid'

/** Synthetic stored exam, not a backend implementation. */
export function mockCreatedExam(payload: CreateExamPayload, examId: number): CreatedExam {
  return {
    exam_id: String(examId), course_id: payload.course_id, title: payload.title,
    instructions: payload.instructions, is_published: false,
    questions: payload.questions.map((question, index) => ({ ...question, question_id: String(examId * 100 + index + 1) })),
  }
}

/** Answers the proposed POST in memory; never delegates to real fetch. */
export function examBuilderMockResponse(payload: CreateExamPayload, outcome: ExamBuilderMockOutcome, examId: number): Response {
  if (outcome === 'network') throw new TypeError('Synthetic connection interruption')
  if (outcome === 'forbidden') return Response.json({ detail: 'Synthetic permission rejection' }, { status: 403 })
  if (outcome === 'invalid') return Response.json({ detail: [{ loc: ['body', 'title'], msg: 'Synthetic rejection', type: 'value_error' }] }, { status: 422 })
  if (outcome === 'malformed') return Response.json({ exam_id: String(examId) }, { status: 201 })
  return Response.json(mockCreatedExam(payload, examId), { status: 201 })
}
