import { useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiClientError } from '../lib/authenticatedApiClient'
import {
  emptyExamDraft, examDraftFieldOrder, examDraftToPayload, INSTRUCTIONS_MAX, MAX_QUESTIONS, newQuestion,
  questionFieldId, validateExamDraft,
} from '../lib/examBuilder'
import type { CourseOption, CreatedExam, ExamDraft, ExamDraftErrors } from '../lib/examBuilder'
import type { ExamBuilderApi } from '../lib/examBuilderApi'
import './ExamBuilderForm.css'

// Layout follows the "01 Exam Builder" design: Basic Information and Questions
// in the main column, actions in the right column. Rubrics and per-question
// sample answers are task 6.6; settings/publish (task 6.7) need a saved exam.

export type CoursesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; courses: readonly CourseOption[] }

export type SubmitState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'error'; message: string }
  | { status: 'created'; exam: CreatedExam; courseLabel: string }

export interface ExamBuilderFormProps {
  courses: CoursesState
  onRetryCourses: (() => void) | null
  api: ExamBuilderApi | null
  /** A verified create may open its saved-exam settings/roster owner. */
  onSaved?: (exam: Pick<CreatedExam, 'exam_id' | 'course_id' | 'title'>) => void
  /** Injectable for deterministic tests and previews. */
  newKey?: () => string
}

const fieldId = (field: string) => `exam-builder-${field}`
const defaultKey = () => crypto.randomUUID()

/** Stateful Exam Builder: owns the draft and the single create request. */
export default function ExamBuilderForm({ courses, onRetryCourses, api, onSaved, newKey = defaultKey }: ExamBuilderFormProps) {
  const [draft, setDraft] = useState<ExamDraft>(() => emptyExamDraft(newKey()))
  const [showErrors, setShowErrors] = useState(false)
  const [submit, setSubmit] = useState<SubmitState>({ status: 'idle' })
  const [setupError, setSetupError] = useState<string | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  // A newly added question takes focus once it has rendered.
  const [focusQuestion, setFocusQuestion] = useState<string | null>(null)
  useEffect(() => {
    if (focusQuestion) document.getElementById(fieldId(questionFieldId(focusQuestion, 'prompt')))?.focus()
  }, [focusQuestion])

  const courseOptions = courses.status === 'ready' ? courses.courses : []
  const errors = showErrors ? validateExamDraft(draft, courseOptions) : {}

  function update(change: Partial<ExamDraft>) {
    setDraft((current) => ({ ...current, ...change }))
    if (submit.status === 'error') setSubmit({ status: 'idle' })
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!api || submit.status === 'saving') return
    const found = validateExamDraft(draft, courseOptions)
    setShowErrors(true)
    const firstInvalid = examDraftFieldOrder(draft).find((field) => found[field])
    if (firstInvalid) {
      document.getElementById(fieldId(firstInvalid))?.focus()
      return
    }
    const payload = examDraftToPayload(draft)
    const courseLabel = courseOptions.find((course) => course.id === payload.course_id)?.label ?? ''
    const controller = new AbortController()
    request.current = controller
    setSetupError(null)
    setSubmit({ status: 'saving' })
    let exam: CreatedExam
    try {
      exam = await api.create(payload, controller.signal)
    } catch (failure) {
      if (controller.signal.aborted) return
      setSubmit({ status: 'error', message: failure instanceof ApiClientError ? failure.message
        : 'The exam could not be created. Your form is kept; try again.' })
      return
    }
    if (!controller.signal.aborted) {
      setSubmit({ status: 'created', exam, courseLabel })
      try { onSaved?.({ exam_id: exam.exam_id, course_id: exam.course_id, title: exam.title }) } catch {
        setSetupError('The exam was created, but its setup could not be opened. Select the saved exam below; do not create it again.')
      }
    }
  }

  function startOver() {
    setDraft(emptyExamDraft(newKey()))
    setShowErrors(false)
    setSubmit({ status: 'idle' })
    setSetupError(null)
  }

  return <><ExamBuilderView
    draft={draft} errors={errors} courses={courses} submit={submit} apiReady={api !== null}
    onRetryCourses={onRetryCourses} onSubmit={onSubmit} onStartOver={startOver}
    onTitle={(title) => update({ title })} onCourse={(courseId) => update({ courseId })}
    onInstructions={(instructions) => update({ instructions })}
    onPrompt={(key, prompt) => update({ questions: draft.questions.map((question) => question.key === key ? { ...question, prompt } : question) })}
    onAddQuestion={() => {
      const question = newQuestion(newKey())
      update({ questions: [...draft.questions, question] })
      setFocusQuestion(question.key)
    }}
    onRemoveQuestion={(key) => update({ questions: draft.questions.filter((question) => question.key !== key) })}
  />{setupError && <p role="alert">{setupError}</p>}</>
}

export interface ExamBuilderViewProps {
  draft: ExamDraft
  errors: ExamDraftErrors
  courses: CoursesState
  submit: SubmitState
  apiReady: boolean
  onRetryCourses: (() => void) | null
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
  onStartOver: () => void
  onTitle: (value: string) => void
  onCourse: (value: string) => void
  onInstructions: (value: string) => void
  onPrompt: (key: string, value: string) => void
  onAddQuestion: () => void
  onRemoveQuestion: (key: string) => void
}

function FieldError({ field, errors }: { field: string; errors: ExamDraftErrors }) {
  return errors[field] ? <p className="exam-builder__error" id={`${fieldId(field)}-error`}>{errors[field]}</p> : null
}

function invalidProps(field: string, errors: ExamDraftErrors) {
  return errors[field] ? { 'aria-invalid': true, 'aria-describedby': `${fieldId(field)}-error` } : {}
}

/** Pure view so every state can be rendered in tests without a browser. */
export function ExamBuilderView(props: ExamBuilderViewProps) {
  const { draft, errors, courses, submit } = props
  const saving = submit.status === 'saving'
  const noCourses = courses.status === 'ready' && courses.courses.length === 0
  const canSubmit = props.apiReady && courses.status === 'ready' && !noCourses && !saving
  const errorCount = Object.keys(errors).length

  return (
    <section className="exam-builder" aria-labelledby="exam-builder-heading">
      <nav className="exam-builder__breadcrumb" aria-label="Breadcrumb">
        <span>Exams</span><span aria-hidden="true">›</span><span aria-current="page">Create Oral Exam</span>
      </nav>
      <h1 id="exam-builder-heading">Create Oral Exam</h1>
      <p className="exam-builder__description">Design a voice-based assessment that measures understanding, not just memorization.</p>

      {submit.status === 'created'
        ? <ExamCreated exam={submit.exam} courseLabel={submit.courseLabel} onStartOver={props.onStartOver} />
        : <form className="exam-builder__layout" noValidate onSubmit={props.onSubmit} aria-busy={saving}>
          <div className="exam-builder__main">
            <fieldset className="exam-builder__card" disabled={saving}>
              <legend>Basic Information</legend>
              <div className="exam-builder__row">
                <div className="exam-builder__field">
                  <label htmlFor={fieldId('title')}>Exam Title <span aria-hidden="true">*</span></label>
                  <input id={fieldId('title')} type="text" value={draft.title} autoComplete="off" required
                    placeholder="e.g. Cardiovascular Physiology – Oral Exam 1" {...invalidProps('title', errors)}
                    onChange={(event) => props.onTitle(event.target.value)} />
                  <FieldError field="title" errors={errors} />
                </div>
                <div className="exam-builder__field">
                  <label htmlFor={fieldId('courseId')}>Course <span aria-hidden="true">*</span></label>
                  <CourseSelect {...props} />
                  <FieldError field="courseId" errors={errors} />
                </div>
              </div>
              <div className="exam-builder__field">
                <label htmlFor={fieldId('instructions')}>Instructions</label>
                <textarea id={fieldId('instructions')} rows={3} value={draft.instructions}
                  placeholder="e.g. Answer each question clearly and completely. You will have 2 minutes to prepare and up to 3 minutes to respond."
                  {...invalidProps('instructions', errors)} onChange={(event) => props.onInstructions(event.target.value)} />
                {Array.from(draft.instructions.trim()).length > INSTRUCTIONS_MAX * 0.9 && <p className="exam-builder__count">
                  {Array.from(draft.instructions.trim()).length.toLocaleString('en-US')} / {INSTRUCTIONS_MAX.toLocaleString('en-US')} characters</p>}
                <FieldError field="instructions" errors={errors} />
              </div>
            </fieldset>

            <fieldset className="exam-builder__card exam-builder__card--questions" disabled={saving}>
              <legend>Questions</legend>
              <button type="button" className="exam-builder__secondary exam-builder__add" onClick={props.onAddQuestion}
                disabled={draft.questions.length >= MAX_QUESTIONS}>+ Add Question</button>
              <FieldError field="questions" errors={errors} />
              <ol className="exam-builder__questions">
                {draft.questions.map((question, index) => {
                  const field = questionFieldId(question.key, 'prompt')
                  return <li key={question.key} className="exam-builder__question">
                    <div className={`exam-builder__question-row${errors[field] ? ' exam-builder__question-row--invalid' : ''}`}>
                      <span className="exam-builder__question-number" aria-hidden="true">{index + 1}</span>
                      <textarea id={fieldId(field)} rows={1} value={question.prompt} aria-label={`Question ${index + 1}`}
                        placeholder="Type the question students will answer aloud" {...invalidProps(field, errors)}
                        onChange={(event) => props.onPrompt(question.key, event.target.value)} />
                      <button type="button" className="exam-builder__remove" onClick={() => props.onRemoveQuestion(question.key)}
                        disabled={draft.questions.length === 1} aria-label={`Remove question ${index + 1}`}>×</button>
                    </div>
                    <FieldError field={field} errors={errors} />
                  </li>
                })}
              </ol>
              {draft.questions.length >= MAX_QUESTIONS && <p className="exam-builder__hint">An exam can have at most {MAX_QUESTIONS} questions.</p>}
            </fieldset>
          </div>

          <aside className="exam-builder__card exam-builder__side" aria-label="Create exam">
            <h2>Save Exam</h2>
            <p className="exam-builder__hint">The exam is saved as an unpublished draft. Due date, graders and publishing are set after it is created.</p>
            <dl className="exam-builder__summary">
              <div><dt>Number of Questions</dt><dd>{draft.questions.length}</dd></div>
            </dl>
            {!props.apiReady && <p className="exam-builder__alert" role="alert">
              The exam service is not configured. Ask the project maintainer to configure VITE_API_BASE_URL.</p>}
            {errorCount > 0 && <p className="exam-builder__alert" role="alert">
              Fix {errorCount === 1 ? '1 field' : `${errorCount} fields`} before creating the exam.</p>}
            {submit.status === 'error' && <p className="exam-builder__alert" role="alert">{submit.message}</p>}
            <button type="submit" className="exam-builder__primary" disabled={!canSubmit}>
              {saving ? 'Creating Exam…' : 'Create Exam'}</button>
            {saving && <p className="exam-builder__hint" role="status">Saving the exam…</p>}
          </aside>
        </form>}
    </section>
  )
}

function CourseSelect({ draft, errors, courses, onCourse, onRetryCourses }: ExamBuilderViewProps) {
  if (courses.status === 'loading') {
    return <select id={fieldId('courseId')} disabled value=""><option value="">Loading your courses…</option></select>
  }
  if (courses.status === 'error') {
    return <div className="exam-builder__inline-state" role="alert">
      <select id={fieldId('courseId')} disabled value=""><option value="">Courses unavailable</option></select>
      <p>{courses.message}</p>
      {onRetryCourses && <button type="button" className="exam-builder__secondary" onClick={onRetryCourses}>Retry</button>}
    </div>
  }
  if (courses.courses.length === 0) {
    return <div className="exam-builder__inline-state" role="status">
      <select id={fieldId('courseId')} disabled value=""><option value="">No courses</option></select>
      <p>You are not an instructor in any course yet. Ask an administrator to add you to a course.</p>
    </div>
  }
  return <select id={fieldId('courseId')} value={draft.courseId} required {...invalidProps('courseId', errors)}
    onChange={(event) => onCourse(event.target.value)}>
    <option value="">Choose a course</option>
    {courses.courses.map((course) => <option key={course.id} value={course.id}>{course.label}</option>)}
  </select>
}

function ExamCreated({ exam, courseLabel, onStartOver }: { exam: CreatedExam; courseLabel: string; onStartOver: () => void }) {
  return (
    <div className="exam-builder__card exam-builder__created" role="status" aria-labelledby="exam-builder-created-heading">
      <p className="exam-builder__badge">At creation: {exam.is_published ? 'Published' : 'Draft · not published'}</p>
      <p className="exam-builder__hint">This is the creation receipt. The active setup below shows the current saved settings.</p>
      <h2 id="exam-builder-created-heading">Exam created: {exam.title}</h2>
      <dl className="exam-builder__summary">
        <div><dt>Course</dt><dd>{courseLabel}</dd></div>
        <div><dt>Exam ID</dt><dd>{exam.exam_id}</dd></div>
        <div><dt>Number of Questions</dt><dd>{exam.questions.length}</dd></div>
      </dl>
      {exam.instructions && <><h3>Instructions</h3><p className="exam-builder__created-text">{exam.instructions}</p></>}
      <h3>Questions</h3>
      <ol className="exam-builder__created-questions">
        {exam.questions.map((question) => <li key={question.question_id}>{question.prompt}</li>)}
      </ol>
      <button type="button" className="exam-builder__primary" onClick={onStartOver}>Create Another Exam</button>
    </div>
  )
}
