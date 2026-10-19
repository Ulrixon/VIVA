import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import type { CreateExamPayload, CreatedExam } from './examBuilder'

export interface ExamBuilderApi {
  create(payload: CreateExamPayload, signal?: AbortSignal): Promise<CreatedExam>
}

const ID = /^[1-9][0-9]{0,18}$/
// The POST reached the server and returned 201, so the exam probably exists.
const UNVERIFIED = 'The exam was created, but the response could not be verified. Check the exam before creating it again.'

function id(value: unknown): value is string {
  return typeof value === 'string' && ID.test(value) && BigInt(value) <= 9223372036854775807n
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

/** Accept only the stored version of what was sent: same course and questions, in order. */
export function parseCreatedExam(value: unknown, sent: CreateExamPayload): CreatedExam {
  if (!record(value) || !id(value.exam_id) || value.course_id !== sent.course_id ||
      typeof value.title !== 'string' || !nullableText(value.instructions) ||
      typeof value.is_published !== 'boolean' || !Array.isArray(value.questions) ||
      value.questions.length !== sent.questions.length) {
    throw new ApiClientError(503, UNVERIFIED)
  }
  const questionIds = new Set<string>()
  const questions = value.questions.map((item: unknown, index) => {
    if (!record(item) || !id(item.question_id) || questionIds.has(item.question_id) ||
        item.question_number !== index + 1 || typeof item.prompt !== 'string' || !nullableText(item.sample_answer)) {
      throw new ApiClientError(503, UNVERIFIED)
    }
    questionIds.add(item.question_id)
    return { question_id: item.question_id, question_number: index + 1, prompt: item.prompt, sample_answer: item.sample_answer }
  })
  return {
    exam_id: value.exam_id, course_id: sent.course_id, title: value.title,
    instructions: value.instructions, is_published: value.is_published, questions,
  }
}

/** Proposed task-6.4 endpoint; identity and course permission come from the token on the server. */
export function createExamBuilderApi(client: Pick<AuthenticatedApiClient, 'post'>): ExamBuilderApi {
  return {
    async create(payload, signal) {
      const response = await client.post('/UploadAssignment', payload, signal)
      return parseCreatedExam(response, payload)
    },
  }
}
