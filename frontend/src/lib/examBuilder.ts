// Exam Builder draft (tasks 6.5, 6.6): validation, rubric editing, and the
// POST /UploadAssignment and PUT /UpdateAssignment bodies. Limits follow
// docs/api/upload-assignment-contract.md; the question count and text caps
// below are stricter client limits, so every request the form sends is valid.

export const TITLE_MAX = 255
export const INSTRUCTIONS_MAX = 10000
export const PROMPT_MAX = 5000
export const SAMPLE_ANSWER_MAX = 5000
export const MAX_QUESTIONS = 20

export const MAX_CRITERIA = 20
export const MAX_LEVELS = 10
export const CRITERION_NAME_MAX = 255
export const CRITERION_DESCRIPTION_MAX = 5000
export const LEVEL_LABEL_MAX = 80
export const LEVEL_DESCRIPTION_MAX = 2000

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

export interface LevelDraft {
  /** Client-only React key; never sent to the server. */
  key: string
  label: string
  /** Text as typed, e.g. "10" or "7.5"; sent as "10.00". */
  points: string
  description: string
}

export interface CriterionDraft {
  /** Client-only React key; never sent to the server. */
  key: string
  name: string
  description: string
  /** Text as typed; sent as "10.00". */
  maxPoints: string
  levels: LevelDraft[]
}

export interface ExamDraft {
  title: string
  courseId: string
  instructions: string
  questions: QuestionDraft[]
  rubric: CriterionDraft[]
}

export interface ExamQuestionPayload {
  question_number: number
  prompt: string
  sample_answer: string | null
}

export interface RubricLevelPayload {
  label: string
  /** Decimal string with two places, e.g. "7.50". */
  points: string
  description: string | null
}

export interface RubricCriterionPayload {
  position: number
  name: string
  description: string | null
  /** Decimal string with two places, e.g. "10.00". */
  max_points: string
  levels: RubricLevelPayload[]
}

/** POST /UploadAssignment body; see docs/api/upload-assignment-contract.md. */
export interface CreateExamPayload {
  course_id: string
  title: string
  instructions: string | null
  questions: ExamQuestionPayload[]
  rubric: RubricCriterionPayload[]
}

/** PUT /UpdateAssignment body: fields left out stay unchanged (contract section 10). */
export interface UpdateExamPayload {
  exam_id: string
  expected_updated_at: string
  title: string
  instructions: string | null
  questions?: ExamQuestionPayload[]
  rubric?: RubricCriterionPayload[]
}

export interface SavedQuestion extends ExamQuestionPayload {
  question_id: string
}

export interface SavedLevel extends RubricLevelPayload {
  level_id: string
}

export interface SavedCriterion extends Omit<RubricCriterionPayload, 'levels'> {
  criterion_id: string
  levels: SavedLevel[]
}

/** The stored exam returned by create, update and GET /exams/{exam_id}/content. */
export interface SavedExam {
  exam_id: string
  course_id: string
  title: string
  instructions: string | null
  is_published: boolean
  total_points: string
  /** Pass back as expected_updated_at on the next save. */
  updated_at: string
  /** True once a student has submitted: questions and rubric can no longer change. */
  content_locked: boolean
  questions: SavedQuestion[]
  rubric: SavedCriterion[]
}

/** One row of GET /exams?course_id=. */
export interface ExamSummary {
  exam_id: string
  course_id: string
  title: string
  is_published: boolean
  due_at: string | null
}

/** Field id → message. Question fields use `question-<key>-prompt` / `-sampleAnswer`. */
export type ExamDraftErrors = Record<string, string>

export function newQuestion(key: string): QuestionDraft {
  return { key, prompt: '', sampleAnswer: '' }
}

export function newLevel(key: string): LevelDraft {
  return { key, label: '', points: '', description: '' }
}

export function newCriterion(key: string, firstLevelKey: string): CriterionDraft {
  return { key, name: '', description: '', maxPoints: '', levels: [newLevel(firstLevelKey)] }
}

export function emptyExamDraft(firstQuestionKey: string): ExamDraft {
  return { title: '', courseId: '', instructions: '', questions: [newQuestion(firstQuestionKey)], rubric: [] }
}

/** A saved exam as an editable draft. Server IDs are not kept: a save replaces questions and criteria. */
export function savedExamToDraft(exam: SavedExam, newKey: () => string): ExamDraft {
  return {
    title: exam.title,
    courseId: exam.course_id,
    instructions: exam.instructions ?? '',
    questions: exam.questions.map((question) => ({ key: newKey(), prompt: question.prompt, sampleAnswer: question.sample_answer ?? '' })),
    rubric: exam.rubric.map((criterion) => ({
      key: newKey(), name: criterion.name, description: criterion.description ?? '', maxPoints: criterion.max_points,
      levels: criterion.levels.map((level) => ({ key: newKey(), label: level.label, points: level.points, description: level.description ?? '' })),
    })),
  }
}

type CriterionChange = Partial<Pick<CriterionDraft, 'name' | 'description' | 'maxPoints'>>
type LevelChange = Partial<Pick<LevelDraft, 'label' | 'points' | 'description'>>

// Rubric edits return a new array and leave the old one unchanged, so React sees every change.
export function addCriterion(rubric: readonly CriterionDraft[], key: string, firstLevelKey: string): CriterionDraft[] {
  return [...rubric, newCriterion(key, firstLevelKey)]
}

export function updateCriterion(rubric: readonly CriterionDraft[], key: string, change: CriterionChange): CriterionDraft[] {
  return rubric.map((criterion) => criterion.key === key ? { ...criterion, ...change } : criterion)
}

export function removeCriterion(rubric: readonly CriterionDraft[], key: string): CriterionDraft[] {
  return rubric.filter((criterion) => criterion.key !== key)
}

export function addLevel(rubric: readonly CriterionDraft[], criterionKey: string, levelKey: string): CriterionDraft[] {
  return rubric.map((criterion) => criterion.key === criterionKey
    ? { ...criterion, levels: [...criterion.levels, newLevel(levelKey)] } : criterion)
}

export function updateLevel(rubric: readonly CriterionDraft[], criterionKey: string, levelKey: string, change: LevelChange): CriterionDraft[] {
  return rubric.map((criterion) => criterion.key === criterionKey
    ? { ...criterion, levels: criterion.levels.map((level) => level.key === levelKey ? { ...level, ...change } : level) }
    : criterion)
}

export function removeLevel(rubric: readonly CriterionDraft[], criterionKey: string, levelKey: string): CriterionDraft[] {
  return rubric.map((criterion) => criterion.key === criterionKey
    ? { ...criterion, levels: criterion.levels.filter((level) => level.key !== levelKey) } : criterion)
}

export const questionFieldId = (key: string, field: 'prompt' | 'sampleAnswer') => `question-${key}-${field}`
export const criterionFieldId = (key: string, field: 'name' | 'description' | 'maxPoints' | 'levels') => `criterion-${key}-${field}`
export const levelFieldId = (key: string, field: 'label' | 'points' | 'description') => `level-${key}-${field}`

// NUMERIC(5,2): up to 999.99, at most two decimal places, e.g. "7", "7.5" or "7.50".
const POINTS = /^\d{1,3}(\.\d{1,2})?$/
const POINTS_FORMAT = 'Enter a number from 0 to 999.99 with at most two decimal places.'

/** Points in hundredths ("7.5" → 750), or null when the text is not a valid amount. Whole numbers avoid float rounding. */
export function pointsToCents(value: string): number | null {
  const trimmed = value.trim()
  if (!POINTS.test(trimmed)) return null
  const [whole, fraction = ''] = trimmed.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

/** Hundredths back to the API's two-decimal string: 750 → "7.50". */
export function centsToPoints(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

/** Sum of the criteria's maximum points that are valid so far, e.g. "16.50". */
export function rubricTotalPoints(rubric: readonly CriterionDraft[]): string {
  return centsToPoints(rubric.reduce((total, criterion) => total + (pointsToCents(criterion.maxPoints) ?? 0), 0))
}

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
  validateRubric(draft.rubric, errors)
  return errors
}

// The server compares names and labels ignoring case (D4).
const fold = (value: string) => value.trim().toLowerCase()

function validateRubric(rubric: readonly CriterionDraft[], errors: ExamDraftErrors) {
  if (rubric.length > MAX_CRITERIA) errors.rubric = `A rubric can have at most ${MAX_CRITERIA} criteria.`
  const names = new Set<string>()
  for (const criterion of rubric) {
    const nameId = criterionFieldId(criterion.key, 'name')
    const name = textError(criterion.name, { missing: 'Enter the criterion name.', name: 'The criterion name', max: CRITERION_NAME_MAX, multiline: false })
    if (name) errors[nameId] = name
    else if (names.has(fold(criterion.name))) errors[nameId] = 'Another criterion already has this name.'
    names.add(fold(criterion.name))

    const description = textError(criterion.description, { name: 'The criterion description', max: CRITERION_DESCRIPTION_MAX, multiline: true })
    if (description) errors[criterionFieldId(criterion.key, 'description')] = description

    const maxId = criterionFieldId(criterion.key, 'maxPoints')
    const max = pointsToCents(criterion.maxPoints)
    if (!criterion.maxPoints.trim()) errors[maxId] = 'Enter the maximum points.'
    else if (max === null) errors[maxId] = POINTS_FORMAT
    else if (max === 0) errors[maxId] = 'Maximum points must be greater than 0.'

    const levelsId = criterionFieldId(criterion.key, 'levels')
    if (criterion.levels.length === 0) errors[levelsId] = 'Add at least one score level.'
    else if (criterion.levels.length > MAX_LEVELS) errors[levelsId] = `A criterion can have at most ${MAX_LEVELS} score levels.`

    const labels = new Set<string>()
    for (const level of criterion.levels) {
      const labelId = levelFieldId(level.key, 'label')
      const label = textError(level.label, { missing: 'Enter the level label.', name: 'The level label', max: LEVEL_LABEL_MAX, multiline: false })
      if (label) errors[labelId] = label
      else if (labels.has(fold(level.label))) errors[labelId] = 'Another level in this criterion already has this label.'
      labels.add(fold(level.label))

      const pointsId = levelFieldId(level.key, 'points')
      const points = pointsToCents(level.points)
      if (!level.points.trim()) errors[pointsId] = 'Enter the points.'
      else if (points === null) errors[pointsId] = POINTS_FORMAT
      else if (max && points > max) errors[pointsId] = `Points can't be more than the maximum (${criterion.maxPoints.trim()}).`

      const levelDescription = textError(level.description, { name: 'The level description', max: LEVEL_DESCRIPTION_MAX, multiline: true })
      if (levelDescription) errors[levelFieldId(level.key, 'description')] = levelDescription
    }
  }
}

/** Field ids in display order, used to focus the first invalid field. */
export function examDraftFieldOrder(draft: ExamDraft): string[] {
  return ['title', 'courseId', 'instructions', 'questions', ...draft.questions.flatMap((question) => [
    questionFieldId(question.key, 'prompt'), questionFieldId(question.key, 'sampleAnswer'),
  ]), 'rubric', ...draft.rubric.flatMap((criterion) => [
    criterionFieldId(criterion.key, 'name'), criterionFieldId(criterion.key, 'description'),
    criterionFieldId(criterion.key, 'maxPoints'), criterionFieldId(criterion.key, 'levels'),
    ...criterion.levels.flatMap((level) => [
      levelFieldId(level.key, 'label'), levelFieldId(level.key, 'points'), levelFieldId(level.key, 'description'),
    ]),
  ])]
}

/** Call only after validateExamDraft returns no errors. Questions and criteria are numbered from 1 in display order. */
export function examDraftToPayload(draft: ExamDraft): CreateExamPayload {
  const optional = (value: string) => value.trim() || null
  return {
    course_id: draft.courseId,
    title: draft.title.trim(),
    instructions: optional(draft.instructions),
    questions: draft.questions.map((question, index) => ({
      question_number: index + 1, prompt: question.prompt.trim(), sample_answer: optional(question.sampleAnswer),
    })),
    rubric: draft.rubric.map((criterion, index) => ({
      position: index + 1,
      name: criterion.name.trim(),
      description: optional(criterion.description),
      max_points: centsToPoints(pointsToCents(criterion.maxPoints)!),
      levels: criterion.levels.map((level) => ({
        label: level.label.trim(),
        points: centsToPoints(pointsToCents(level.points)!),
        description: optional(level.description),
      })),
    })),
  }
}

/**
 * Call only after validateExamDraft returns no errors. The course can't change on update. A locked
 * exam sends only title and instructions, which stay editable after submissions (D11).
 */
export function examDraftToUpdate(draft: ExamDraft, exam: SavedExam): UpdateExamPayload {
  const { title, instructions, questions, rubric } = examDraftToPayload(draft)
  const base = { exam_id: exam.exam_id, expected_updated_at: exam.updated_at, title, instructions }
  return exam.content_locked ? base : { ...base, questions, rubric }
}
