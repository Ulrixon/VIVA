// Task 6.5 Exam Builder draft, validation and the proposed POST /UploadAssignment
// body. Field limits follow database/viva_schema.sql where the schema has one
// (exams.title VARCHAR(255)); the text and question-count caps are provisional
// client limits until task 6.4's pydantic model is agreed with Anil.

export const TITLE_MAX = 255
export const INSTRUCTIONS_MAX = 10000
export const PROMPT_MAX = 5000
export const SAMPLE_ANSWER_MAX = 5000
export const MAX_QUESTIONS = 20

export interface CourseOption {
  id: string
  label: string
}

export interface QuestionDraft {
  /** Client-only React key; never sent to the server. */
  key: string
  prompt: string
  sampleAnswer: string
}

export interface ExamDraft {
  title: string
  courseId: string
  instructions: string
  questions: QuestionDraft[]
}

export interface ExamQuestionPayload {
  question_number: number
  prompt: string
  sample_answer: string | null
}

/** Proposed request body; see docs/api/exam-builder-contract.md. */
export interface CreateExamPayload {
  course_id: string
  title: string
  instructions: string | null
  questions: ExamQuestionPayload[]
}

export interface CreatedExam {
  exam_id: string
  course_id: string
  title: string
  instructions: string | null
  is_published: boolean
  questions: (ExamQuestionPayload & { question_id: string })[]
}

/** Field id → message. Question fields use `question-<key>-prompt` / `-sampleAnswer`. */
export type ExamDraftErrors = Record<string, string>

export function newQuestion(key: string): QuestionDraft {
  return { key, prompt: '', sampleAnswer: '' }
}

export function emptyExamDraft(firstQuestionKey: string): ExamDraft {
  return { title: '', courseId: '', instructions: '', questions: [newQuestion(firstQuestionKey)] }
}

export const questionFieldId = (key: string, field: 'prompt' | 'sampleAnswer') => `question-${key}-${field}`

// VARCHAR/TEXT limits count characters, not UTF-16 units.
const length = (value: string) => Array.from(value).length

// Tabs and line breaks are normal in multi-line text; other control characters are not.
function hasControlCharacters(value: string, multiline: boolean): boolean {
  for (const character of value) {
    const point = character.codePointAt(0)!
    if (multiline && (point === 9 || point === 10 || point === 13)) continue
    if (point < 32 || (point >= 127 && point <= 159)) return true
  }
  return false
}

interface TextRule {
  /** Message for an empty required field; omit for optional fields. */
  missing?: string
  /** Sentence subject, e.g. "The exam title". */
  name: string
  max: number
  multiline: boolean
}

function textError(value: string, rule: TextRule): string | null {
  const trimmed = value.trim()
  if (!trimmed) return rule.missing ?? null
  if (length(trimmed) > rule.max) return `${rule.name} must be ${rule.max.toLocaleString('en-US')} characters or fewer.`
  if (hasControlCharacters(trimmed, rule.multiline)) return `${rule.name} contains unsupported control characters.`
  return null
}

export function validateExamDraft(draft: ExamDraft, courses: readonly CourseOption[]): ExamDraftErrors {
  const errors: ExamDraftErrors = {}
  const title = textError(draft.title, { missing: 'Enter an exam title.', name: 'The exam title', max: TITLE_MAX, multiline: false })
  if (title) errors.title = title
  if (!draft.courseId) errors.courseId = 'Choose a course.'
  else if (!courses.some((course) => course.id === draft.courseId)) errors.courseId = 'Choose one of your courses.'
  const instructions = textError(draft.instructions, { name: 'The instructions', max: INSTRUCTIONS_MAX, multiline: true })
  if (instructions) errors.instructions = instructions
  if (draft.questions.length === 0) errors.questions = 'Add at least one question.'
  else if (draft.questions.length > MAX_QUESTIONS) errors.questions = `An exam can have at most ${MAX_QUESTIONS} questions.`
  for (const question of draft.questions) {
    const prompt = textError(question.prompt, { missing: 'Enter the question prompt.', name: 'The question prompt', max: PROMPT_MAX, multiline: true })
    if (prompt) errors[questionFieldId(question.key, 'prompt')] = prompt
    const sample = textError(question.sampleAnswer, { name: 'The sample answer', max: SAMPLE_ANSWER_MAX, multiline: true })
    if (sample) errors[questionFieldId(question.key, 'sampleAnswer')] = sample
  }
  return errors
}

/** Field ids in display order, used to focus the first invalid field. */
export function examDraftFieldOrder(draft: ExamDraft): string[] {
  return ['title', 'courseId', 'instructions', 'questions', ...draft.questions.flatMap((question) => [
    questionFieldId(question.key, 'prompt'), questionFieldId(question.key, 'sampleAnswer'),
  ])]
}

/** Call only after validateExamDraft returns no errors. Questions are numbered from 1 in display order. */
export function examDraftToPayload(draft: ExamDraft): CreateExamPayload {
  const optional = (value: string) => value.trim() || null
  return {
    course_id: draft.courseId,
    title: draft.title.trim(),
    instructions: optional(draft.instructions),
    questions: draft.questions.map((question, index) => ({
      question_number: index + 1, prompt: question.prompt.trim(), sample_answer: optional(question.sampleAnswer),
    })),
  }
}
