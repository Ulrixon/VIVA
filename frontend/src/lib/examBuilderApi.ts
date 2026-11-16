import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import type {
  CreateExamPayload, ExamSummary, RubricCriterionPayload, SavedCriterion, SavedExam, SavedQuestion, UpdateExamPayload,
} from './examBuilder'

/** Instructor exam endpoints from docs/api/upload-assignment-contract.md; identity and course permission come from the token. */
export interface ExamBuilderApi {
  create(payload: CreateExamPayload, signal?: AbortSignal): Promise<SavedExam>
  update(payload: UpdateExamPayload, signal?: AbortSignal): Promise<SavedExam>
  read(examId: string, signal?: AbortSignal): Promise<SavedExam>
  list(courseId: string, signal?: AbortSignal): Promise<ExamSummary[]>
}

const ID = /^[1-9][0-9]{0,18}$/
const POINTS = /^[0-9]{1,3}\.[0-9]{2}$/
const TOTAL_POINTS = /^[0-9]{1,5}\.[0-9]{2}$/
// The write reached the server and returned success, so the exam probably changed.
const UNVERIFIED = 'The exam was saved, but the response could not be verified. Check the exam before saving it again.'
const UNREADABLE = 'The exam could not be loaded. Try again later.'

function id(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value) && BigInt(value) <= 9223372036854775807n
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function timestamp(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value))
}

/** Unique IDs within one response. */
function uniqueId(value: unknown, seen: Set<string>): value is string {
  if (!id(value) || seen.has(value)) return false
  seen.add(value)
  return true
}

function parseQuestions(value: unknown, fail: () => never): SavedQuestion[] {
  if (!Array.isArray(value)) fail()
  const seen = new Set<string>()
  return value.map((item: unknown, index) => {
    if (!record(item) || !uniqueId(item.question_id, seen) || item.question_number !== index + 1 ||
        typeof item.prompt !== 'string' || !nullableText(item.sample_answer)) fail()
    return { question_id: item.question_id, question_number: index + 1, prompt: item.prompt, sample_answer: item.sample_answer }
  })
}

export function parseSavedRubric(value: unknown, fail: () => never): SavedCriterion[] {
  if (!Array.isArray(value)) fail()
  const criterionIds = new Set<string>()
  const levelIds = new Set<string>()
  return value.map((item: unknown, index) => {
    if (!record(item) || !uniqueId(item.criterion_id, criterionIds) || item.position !== index + 1 ||
        typeof item.name !== 'string' || !nullableText(item.description) || typeof item.max_points !== 'string' ||
        !POINTS.test(item.max_points) || !Array.isArray(item.levels) || item.levels.length === 0) fail()
    const levels = item.levels.map((level: unknown) => {
      if (!record(level) || !uniqueId(level.level_id, levelIds) || typeof level.label !== 'string' ||
          typeof level.points !== 'string' || !POINTS.test(level.points) || !nullableText(level.description)) fail()
      return { level_id: level.level_id, label: level.label, points: level.points, description: level.description }
    })
    return {
      criterion_id: item.criterion_id, position: index + 1, name: item.name, description: item.description,
      max_points: item.max_points, levels,
    }
  })
}

/** Accept only a complete stored exam; unknown fields are dropped. */
export function parseSavedExam(value: unknown, message = UNVERIFIED): SavedExam {
  const fail = (): never => { throw new ApiClientError(503, message) }
  if (!record(value) || !id(value.exam_id) || !id(value.course_id) || typeof value.title !== 'string' ||
      !nullableText(value.instructions) || typeof value.is_published !== 'boolean' ||
      typeof value.total_points !== 'string' || !TOTAL_POINTS.test(value.total_points) || !timestamp(value.updated_at) ||
      typeof value.content_locked !== 'boolean') fail()
  const exam = value as Record<string, unknown> & Pick<SavedExam, 'exam_id' | 'course_id' | 'title' | 'instructions' |
    'is_published' | 'total_points' | 'updated_at' | 'content_locked'>
  return {
    exam_id: exam.exam_id, course_id: exam.course_id, title: exam.title, instructions: exam.instructions,
    is_published: exam.is_published, total_points: exam.total_points, updated_at: exam.updated_at,
    content_locked: exam.content_locked, questions: parseQuestions(exam.questions, fail), rubric: parseSavedRubric(exam.rubric, fail),
  }
}

/** The stored version of what was sent: same exam, course, title and the same number of questions and criteria. */
function matchesSent(exam: SavedExam, sent: { title: string; questions?: unknown[]; rubric?: RubricCriterionPayload[] }): boolean {
  return exam.title === sent.title &&
    (sent.questions === undefined || exam.questions.length === sent.questions.length) &&
    (sent.rubric === undefined || exam.rubric.length === sent.rubric.length &&
      exam.rubric.every((criterion, index) => criterion.levels.length === sent.rubric![index].levels.length))
}

export function parseCreatedExam(value: unknown, sent: CreateExamPayload): SavedExam {
  const exam = parseSavedExam(value)
  if (exam.course_id !== sent.course_id || !matchesSent(exam, sent)) throw new ApiClientError(503, UNVERIFIED)
  return exam
}

export function parseUpdatedExam(value: unknown, sent: UpdateExamPayload): SavedExam {
  const exam = parseSavedExam(value)
  if (exam.exam_id !== sent.exam_id || !matchesSent(exam, sent)) throw new ApiClientError(503, UNVERIFIED)
  return exam
}

export function parseExamList(value: unknown, courseId: string): ExamSummary[] {
  const fail = (): never => { throw new ApiClientError(503, 'Your exams could not be loaded. Try again later.') }
  if (!Array.isArray(value)) fail()
  const seen = new Set<string>()
  return (value as unknown[]).map((item) => {
    if (!record(item) || !uniqueId(item.exam_id, seen) || item.course_id !== courseId || typeof item.title !== 'string' ||
        typeof item.is_published !== 'boolean' || !(item.due_at === null || timestamp(item.due_at))) fail()
    const exam = item as Record<string, unknown> & ExamSummary
    return { exam_id: exam.exam_id, course_id: courseId, title: exam.title, is_published: exam.is_published, due_at: exam.due_at }
  })
}

export function createExamBuilderApi(client: Pick<AuthenticatedApiClient, 'get' | 'post' | 'put'>): ExamBuilderApi {
  return {
    async create(payload, signal) {
      return parseCreatedExam(await client.post('/UploadAssignment', payload, signal), payload)
    },
    async update(payload, signal) {
      return parseUpdatedExam(await client.put('/UpdateAssignment', payload, signal), payload)
    },
    async read(examId, signal) {
      if (!id(examId)) throw new ApiClientError(400, 'Use a valid exam ID.')
      const exam = parseSavedExam(await client.get(`/exams/${examId}/content`, signal), UNREADABLE)
      if (exam.exam_id !== examId) throw new ApiClientError(503, UNREADABLE)
      return exam
    },
    async list(courseId, signal) {
      if (!id(courseId)) throw new ApiClientError(400, 'Use a valid course ID.')
      return parseExamList(await client.get('/exams', signal, { course_id: courseId }), courseId)
    },
  }
}
