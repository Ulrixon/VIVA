import { centsToPoints, pointsToCents } from '../lib/examBuilder'
import type { CreateExamPayload, SavedExam, UpdateExamPayload } from '../lib/examBuilder'

export type ExamBuilderMockOutcome = 'success' | 'invalid' | 'forbidden' | 'conflict' | 'network' | 'malformed'

export const MOCK_API_ORIGIN = 'https://mock.viva.invalid'

/** Synthetic stored exam, not a backend implementation. Each version gets new question, criterion and level IDs, as a save does. */
export function mockSavedExam(payload: CreateExamPayload, examId: number, version = 0): SavedExam {
  let nextId = examId * 10000 + version * 1000
  const totalCents = payload.rubric.reduce((total, criterion) => total + pointsToCents(criterion.max_points)!, 0)
  return {
    exam_id: String(examId), course_id: payload.course_id, title: payload.title, instructions: payload.instructions,
    is_published: false, total_points: centsToPoints(totalCents), content_locked: false,
    updated_at: new Date(Date.UTC(2026, 9, 21, 12, 0, version)).toISOString(),
    questions: payload.questions.map((question) => ({ ...question, question_id: String(++nextId) })),
    rubric: payload.rubric.map((criterion) => ({
      ...criterion, criterion_id: String(++nextId),
      levels: criterion.levels.map((level) => ({ ...level, level_id: String(++nextId) })),
    })),
  }
}

function failure(outcome: ExamBuilderMockOutcome, examId: number): Response | null {
  if (outcome === 'network') throw new TypeError('Synthetic connection interruption')
  if (outcome === 'forbidden') return Response.json({ detail: 'Synthetic permission rejection' }, { status: 403 })
  if (outcome === 'conflict') return Response.json({ detail: 'Synthetic conflict', code: 'exam_changed' }, { status: 409 })
  if (outcome === 'invalid') return Response.json({ detail: [{ loc: ['body', 'title'], msg: 'Synthetic rejection', type: 'value_error' }] }, { status: 422 })
  if (outcome === 'malformed') return Response.json({ exam_id: String(examId) }, { status: 201 })
  return null
}

/** Answers POST /UploadAssignment in memory; never delegates to real fetch. */
export function examBuilderMockResponse(payload: CreateExamPayload, outcome: ExamBuilderMockOutcome, examId: number): Response {
  return failure(outcome, examId) ?? Response.json(mockSavedExam(payload, examId), { status: 201 })
}

/** Answers PUT /UpdateAssignment against the last saved version; fields left out keep their saved value. */
export function examBuilderMockUpdateResponse(previous: SavedExam, payload: UpdateExamPayload, outcome: ExamBuilderMockOutcome, version: number): Response {
  const examId = Number(previous.exam_id)
  const rejected = failure(outcome, examId)
  if (rejected) return outcome === 'malformed' ? Response.json({ exam_id: previous.exam_id }, { status: 200 }) : rejected
  if (payload.expected_updated_at !== previous.updated_at) {
    return Response.json({ detail: 'Exam changed; reload before saving your changes', code: 'exam_changed' }, { status: 409 })
  }
  const next = mockSavedExam({
    course_id: previous.course_id, title: payload.title, instructions: payload.instructions,
    questions: payload.questions ?? previous.questions.map(({ question_number, prompt, sample_answer }) => ({ question_number, prompt, sample_answer })),
    rubric: payload.rubric ?? previous.rubric.map(({ position, name, description, max_points, levels }) => ({
      position, name, description, max_points, levels: levels.map(({ label, points, description: text }) => ({ label, points, description: text })),
    })),
  }, examId, version)
  // Content updates do not publish/unpublish an exam or undo a submission lock.
  const updatedAt = new Date(Math.max(Date.parse(next.updated_at), Date.parse(previous.updated_at) + 1)).toISOString()
  return Response.json({ ...next, updated_at: updatedAt, is_published: previous.is_published, content_locked: previous.content_locked })
}
