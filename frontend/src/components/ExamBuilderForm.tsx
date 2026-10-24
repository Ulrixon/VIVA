import { useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { ApiClientError } from '../lib/authenticatedApiClient'
import {
  addCriterion, addLevel, criterionFieldId, emptyExamDraft, examDraftFieldOrder, examDraftToPayload, examDraftToUpdate,
  INSTRUCTIONS_MAX, levelFieldId, MAX_CRITERIA, MAX_LEVELS, MAX_QUESTIONS, newQuestion, questionFieldId, removeCriterion,
  removeLevel, rubricTotalPoints, savedExamToDraft, updateCriterion, updateLevel, validateExamDraft,
} from '../lib/examBuilder'
import type { CourseOption, CriterionDraft, ExamDraft, ExamDraftErrors, SavedExam } from '../lib/examBuilder'
import type { ExamBuilderApi } from '../lib/examBuilderApi'
import './ExamBuilderForm.css'

// Layout follows the "01 Exam Builder" design: Basic Information, Questions
// (with sample answers) and Rubric in the main column, actions in the right
// column. Settings/publish (task 6.7) use the saved-exam settings API.

export type CoursesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; courses: readonly CourseOption[] }

export type SubmitState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'error'; message: string }
  | { status: 'saved'; exam: SavedExam; courseLabel: string; updated: boolean }

export interface ExamBuilderFormProps {
  courses: CoursesState
  onRetryCourses: (() => void) | null
  api: ExamBuilderApi | null
  /** Open this saved exam for editing instead of creating a new one. */
  exam?: SavedExam
  /** Leave the builder, e.g. back to the exam list. */
  onDone?: () => void
  /** Injectable for deterministic tests and previews. */
  newKey?: () => string
}

const fieldId = (field: string) => `exam-builder-${field}`
const defaultKey = () => crypto.randomUUID()
// Still editable after a student submits (contract D11).
const UNLOCKED_FIELDS = new Set(['title', 'courseId', 'instructions'])

/** Stateful Exam Builder: owns the draft and the single create or update request. */
export default function ExamBuilderForm({ courses, onRetryCourses, api, exam, onDone, newKey = defaultKey }: ExamBuilderFormProps) {
  const [editing, setEditing] = useState<SavedExam | null>(exam ?? null)
  const [draft, setDraft] = useState<ExamDraft>(() => exam ? savedExamToDraft(exam, newKey) : emptyExamDraft(newKey()))
  const [showErrors, setShowErrors] = useState(false)
  const [submit, setSubmit] = useState<SubmitState>({ status: 'idle' })
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  // A newly added question, criterion or level takes focus once it has rendered.
  const [focusField, setFocusField] = useState<string | null>(null)
  useEffect(() => {
    if (focusField) document.getElementById(fieldId(focusField))?.focus()
  }, [focusField])

  const courseOptions = courses.status === 'ready' ? courses.courses : []
  function validate(value: ExamDraft): ExamDraftErrors {
    const found = validateExamDraft(value, courseOptions)
    if (!editing?.content_locked) return found
    return Object.fromEntries(Object.entries(found).filter(([field]) => UNLOCKED_FIELDS.has(field)))
  }
  const errors = showErrors ? validate(draft) : {}

  function update(change: Partial<ExamDraft>, focus?: string) {
    setDraft((current) => ({ ...current, ...change }))
    if (submit.status === 'error') setSubmit({ status: 'idle' })
    if (focus) setFocusField(focus)
  }

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!api || submit.status === 'saving') return
    const found = validate(draft)
    setShowErrors(true)
    const firstInvalid = examDraftFieldOrder(draft).find((field) => found[field])
    if (firstInvalid) {
      document.getElementById(fieldId(firstInvalid))?.focus()
      return
    }
    const courseLabel = courseOptions.find((course) => course.id === draft.courseId)?.label ?? ''
    const controller = new AbortController()
    request.current = controller
    setSubmit({ status: 'saving' })
    try {
      const saved = editing
        ? await api.update(examDraftToUpdate(draft, editing), controller.signal)
        : await api.create(examDraftToPayload(draft), controller.signal)
      if (controller.signal.aborted) return
      // The next update needs the new updated_at.
      if (editing) setEditing(saved)
      setSubmit({ status: 'saved', exam: saved, courseLabel, updated: editing !== null })
    } catch (failure) {
      if (controller.signal.aborted) return
      setSubmit({ status: 'error', message: failure instanceof ApiClientError ? failure.message
        : 'The exam could not be saved. Your form is kept; try again.' })
    }
  }

  function startOver() {
    setEditing(null)
    setDraft(emptyExamDraft(newKey()))
    setShowErrors(false)
    setSubmit({ status: 'idle' })
  }

  function editSaved(saved: SavedExam) {
    setEditing(saved)
    setDraft(savedExamToDraft(saved, newKey))
    setShowErrors(false)
    setSubmit({ status: 'idle' })
  }

  return <ExamBuilderView
    draft={draft} errors={errors} courses={courses} submit={submit} apiReady={api !== null}
    editing={editing !== null} locked={editing?.content_locked ?? false} newKey={newKey}
    onRetryCourses={onRetryCourses} onSubmit={onSubmit} onStartOver={startOver} onEdit={editSaved} onDone={onDone ?? null}
    onTitle={(title) => update({ title })} onCourse={(courseId) => update({ courseId })}
    onInstructions={(instructions) => update({ instructions })}
    onPrompt={(key, prompt) => update({ questions: draft.questions.map((question) => question.key === key ? { ...question, prompt } : question) })}
    onSampleAnswer={(key, sampleAnswer) => update({
      questions: draft.questions.map((question) => question.key === key ? { ...question, sampleAnswer } : question),
    })}
    onAddQuestion={() => {
      const question = newQuestion(newKey())
      update({ questions: [...draft.questions, question] }, questionFieldId(question.key, 'prompt'))
    }}
    onRemoveQuestion={(key) => update({ questions: draft.questions.filter((question) => question.key !== key) })}
    onRubric={(rubric, focus) => update({ rubric }, focus)}
  />
}

export interface ExamBuilderViewProps {
  draft: ExamDraft
  errors: ExamDraftErrors
  courses: CoursesState
  submit: SubmitState
  apiReady: boolean
  /** Editing a saved exam: the course is fixed and saving sends an update. */
  editing: boolean
  /** A student has submitted: questions and rubric are read-only. */
  locked: boolean
  newKey: () => string
  onRetryCourses: (() => void) | null
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
  onStartOver: () => void
  onEdit: (exam: SavedExam) => void
  onDone: (() => void) | null
  onTitle: (value: string) => void
  onCourse: (value: string) => void
  onInstructions: (value: string) => void
  onPrompt: (key: string, value: string) => void
  onSampleAnswer: (key: string, value: string) => void
  onAddQuestion: () => void
  onRemoveQuestion: (key: string) => void
  /** The whole new rubric, plus a field to focus once it renders. */
  onRubric: (rubric: CriterionDraft[], focus?: string) => void
}

function FieldError({ field, errors }: { field: string; errors: ExamDraftErrors }) {
  return errors[field] ? <p className="exam-builder__error" id={`${fieldId(field)}-error`}>{errors[field]}</p> : null
}

function invalidProps(field: string, errors: ExamDraftErrors) {
  return errors[field] ? { 'aria-invalid': true, 'aria-describedby': `${fieldId(field)}-error` } : {}
}

/** Pure view so every state can be rendered in tests without a browser. */
export function ExamBuilderView(props: ExamBuilderViewProps) {
  const { draft, errors, courses, submit, editing, locked } = props
  const saving = submit.status === 'saving'
  const noCourses = courses.status === 'ready' && courses.courses.length === 0
  const canSubmit = props.apiReady && courses.status === 'ready' && !noCourses && !saving
  const errorCount = Object.keys(errors).length
  const heading = editing ? 'Edit Oral Exam' : 'Create Oral Exam'

  return (
    <section className="exam-builder" aria-labelledby="exam-builder-heading">
      <nav className="exam-builder__breadcrumb" aria-label="Breadcrumb">
        {props.onDone
          ? <button type="button" className="exam-builder__link" onClick={props.onDone}>Exams</button>
          : <span>Exams</span>}
        <span aria-hidden="true">›</span><span aria-current="page">{heading}</span>
      </nav>
      <h1 id="exam-builder-heading">{heading}</h1>
      <p className="exam-builder__description">Design a voice-based assessment that measures understanding, not just memorization.</p>

      {submit.status === 'saved'
        ? <ExamSaved exam={submit.exam} courseLabel={submit.courseLabel} updated={submit.updated}
          onEdit={props.onEdit} onStartOver={props.onStartOver} onDone={props.onDone} />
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
                  {editing && <p className="exam-builder__hint">The course can't change after the exam is created.</p>}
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

            {locked && <p className="exam-builder__notice" role="note">
              A student has already submitted this exam, so its questions and rubric can't change. You can still edit the title and instructions.</p>}

            <QuestionsCard {...props} disabled={saving || locked} />
            <RubricCard {...props} disabled={saving || locked} />
          </div>

          <aside className="exam-builder__card exam-builder__side" aria-label={editing ? 'Save changes' : 'Create exam'}>
            <h2>Save Exam</h2>
            <p className="exam-builder__hint">{editing
              ? 'Saving replaces the questions and rubric with what you see here.'
              : 'The exam is saved as an unpublished draft. Due date, graders and publishing are set after it is created.'}</p>
            <dl className="exam-builder__summary">
              <div><dt>Number of Questions</dt><dd>{draft.questions.length}</dd></div>
              <div><dt>Rubric Criteria</dt><dd>{draft.rubric.length}</dd></div>
              <div><dt>Total Points</dt><dd>{rubricTotalPoints(draft.rubric)}</dd></div>
            </dl>
            {!props.apiReady && <p className="exam-builder__alert" role="alert">
              The exam service is not configured. Ask the project maintainer to configure VITE_API_BASE_URL.</p>}
            {errorCount > 0 && <p className="exam-builder__alert" role="alert">
              Fix {errorCount === 1 ? '1 field' : `${errorCount} fields`} before {editing ? 'saving' : 'creating'} the exam.</p>}
            {submit.status === 'error' && <p className="exam-builder__alert" role="alert">{submit.message}</p>}
            <button type="submit" className="exam-builder__primary" disabled={!canSubmit}>
              {editing ? (saving ? 'Saving Changes…' : 'Save Changes') : (saving ? 'Creating Exam…' : 'Create Exam')}</button>
            {saving && <p className="exam-builder__hint" role="status">Saving the exam…</p>}
          </aside>
        </form>}
    </section>
  )
}

function QuestionsCard({ draft, errors, disabled, ...props }: ExamBuilderViewProps & { disabled: boolean }) {
  return (
    <fieldset className="exam-builder__card exam-builder__card--add" disabled={disabled}>
      <legend>Questions</legend>
      <button type="button" className="exam-builder__secondary exam-builder__add" onClick={props.onAddQuestion}
        disabled={draft.questions.length >= MAX_QUESTIONS}>+ Add Question</button>
      <FieldError field="questions" errors={errors} />
      <ol className="exam-builder__questions">
        {draft.questions.map((question, index) => {
          const prompt = questionFieldId(question.key, 'prompt')
          const sample = questionFieldId(question.key, 'sampleAnswer')
          return <li key={question.key} className="exam-builder__question">
            <div className={`exam-builder__question-row${errors[prompt] ? ' exam-builder__question-row--invalid' : ''}`}>
              <span className="exam-builder__question-number" aria-hidden="true">{index + 1}</span>
              <textarea id={fieldId(prompt)} rows={1} value={question.prompt} aria-label={`Question ${index + 1}`}
                placeholder="Type the question students will answer aloud" {...invalidProps(prompt, errors)}
                onChange={(event) => props.onPrompt(question.key, event.target.value)} />
              <button type="button" className="exam-builder__remove" onClick={() => props.onRemoveQuestion(question.key)}
                disabled={draft.questions.length === 1} aria-label={`Remove question ${index + 1}`}>×</button>
            </div>
            <FieldError field={prompt} errors={errors} />
            <div className="exam-builder__field exam-builder__sample">
              <label htmlFor={fieldId(sample)}>Sample answer <span className="exam-builder__optional">(optional)</span>
                <span className="exam-builder__visually-hidden"> for question {index + 1}</span></label>
              <textarea id={fieldId(sample)} rows={2} value={question.sampleAnswer} {...invalidProps(sample, errors)}
                placeholder="What a strong answer covers. Graders and the AI assistant see it; students never do."
                onChange={(event) => props.onSampleAnswer(question.key, event.target.value)} />
              <FieldError field={sample} errors={errors} />
            </div>
          </li>
        })}
      </ol>
      {draft.questions.length >= MAX_QUESTIONS && <p className="exam-builder__hint">An exam can have at most {MAX_QUESTIONS} questions.</p>}
    </fieldset>
  )
}

function RubricCard({ draft, errors, disabled, newKey, onRubric }: ExamBuilderViewProps & { disabled: boolean }) {
  const rubric = draft.rubric
  function onAddCriterion() {
    const key = newKey()
    onRubric(addCriterion(rubric, key, newKey()), criterionFieldId(key, 'name'))
  }
  return (
    <fieldset className="exam-builder__card exam-builder__card--add" disabled={disabled}>
      <legend>Rubric</legend>
      <button type="button" className="exam-builder__secondary exam-builder__add" onClick={onAddCriterion}
        disabled={rubric.length >= MAX_CRITERIA}>+ Add Criterion</button>
      <FieldError field="rubric" errors={errors} />
      {rubric.length === 0
        ? <p className="exam-builder__hint">No criteria yet. Add criteria with score levels so graders know how to score each answer. You can also add the rubric later.</p>
        : <ol className="exam-builder__criteria">
          {rubric.map((criterion, index) => <CriterionEditor key={criterion.key} criterion={criterion} number={index + 1}
            errors={errors} rubric={rubric} newKey={newKey} onRubric={onRubric} />)}
        </ol>}
      {rubric.length >= MAX_CRITERIA && <p className="exam-builder__hint">A rubric can have at most {MAX_CRITERIA} criteria.</p>}
    </fieldset>
  )
}

interface CriterionEditorProps {
  criterion: CriterionDraft
  number: number
  errors: ExamDraftErrors
  rubric: CriterionDraft[]
  newKey: () => string
  onRubric: ExamBuilderViewProps['onRubric']
}

function CriterionEditor({ criterion, number, errors, rubric, newKey, onRubric }: CriterionEditorProps) {
  const id = (field: Parameters<typeof criterionFieldId>[1]) => criterionFieldId(criterion.key, field)
  const change = (value: Parameters<typeof updateCriterion>[2]) => onRubric(updateCriterion(rubric, criterion.key, value))
  function onAddLevel() {
    const key = newKey()
    onRubric(addLevel(rubric, criterion.key, key), levelFieldId(key, 'label'))
  }
  return (
    <li className="exam-builder__criterion" aria-labelledby={`${fieldId(id('name'))}-heading`}>
      <div className="exam-builder__criterion-header">
        <h3 id={`${fieldId(id('name'))}-heading`}>Criterion {number}</h3>
        <button type="button" className="exam-builder__remove" aria-label={`Remove criterion ${number}`}
          onClick={() => onRubric(removeCriterion(rubric, criterion.key))}>×</button>
      </div>
      <div className="exam-builder__row exam-builder__row--criterion">
        <div className="exam-builder__field">
          <label htmlFor={fieldId(id('name'))}>Name <span aria-hidden="true">*</span></label>
          <input id={fieldId(id('name'))} type="text" value={criterion.name} autoComplete="off"
            placeholder="e.g. Conceptual accuracy" {...invalidProps(id('name'), errors)}
            onChange={(event) => change({ name: event.target.value })} />
          <FieldError field={id('name')} errors={errors} />
        </div>
        <div className="exam-builder__field">
          <label htmlFor={fieldId(id('maxPoints'))}>Max points <span aria-hidden="true">*</span></label>
          <input id={fieldId(id('maxPoints'))} type="text" inputMode="decimal" value={criterion.maxPoints} autoComplete="off"
            placeholder="10" {...invalidProps(id('maxPoints'), errors)}
            onChange={(event) => change({ maxPoints: event.target.value })} />
          <FieldError field={id('maxPoints')} errors={errors} />
        </div>
      </div>
      <div className="exam-builder__field">
        <label htmlFor={fieldId(id('description'))}>Description <span className="exam-builder__optional">(optional)</span></label>
        <textarea id={fieldId(id('description'))} rows={2} value={criterion.description}
          placeholder="What this criterion measures. Graders always see it." {...invalidProps(id('description'), errors)}
          onChange={(event) => change({ description: event.target.value })} />
        <FieldError field={id('description')} errors={errors} />
      </div>

      <div className="exam-builder__levels" role="group" aria-labelledby={`${fieldId(id('levels'))}-label`}>
        <div className="exam-builder__levels-header">
          <span className="exam-builder__levels-title" id={`${fieldId(id('levels'))}-label`}>Score levels</span>
          <button type="button" id={fieldId(id('levels'))} className="exam-builder__secondary" onClick={onAddLevel}
            disabled={criterion.levels.length >= MAX_LEVELS} {...invalidProps(id('levels'), errors)}>+ Add Level</button>
        </div>
        <FieldError field={id('levels')} errors={errors} />
        <ul className="exam-builder__level-list">
          {criterion.levels.map((level, index) => {
            const levelId = (field: Parameters<typeof levelFieldId>[1]) => levelFieldId(level.key, field)
            const name = `criterion ${number}, level ${index + 1}`
            const changeLevel = (value: Parameters<typeof updateLevel>[3]) => onRubric(updateLevel(rubric, criterion.key, level.key, value))
            return <li key={level.key} className="exam-builder__level">
              <div className="exam-builder__level-fields">
                <input id={fieldId(levelId('label'))} type="text" value={level.label} autoComplete="off" aria-label={`Label for ${name}`}
                  placeholder="Label, e.g. Proficient" {...invalidProps(levelId('label'), errors)}
                  onChange={(event) => changeLevel({ label: event.target.value })} />
                <input id={fieldId(levelId('points'))} type="text" inputMode="decimal" value={level.points} autoComplete="off"
                  aria-label={`Points for ${name}`} placeholder="Points" {...invalidProps(levelId('points'), errors)}
                  onChange={(event) => changeLevel({ points: event.target.value })} />
                <input id={fieldId(levelId('description'))} type="text" value={level.description} autoComplete="off"
                  aria-label={`Description for ${name}`} placeholder="What earns this level (optional)"
                  {...invalidProps(levelId('description'), errors)} onChange={(event) => changeLevel({ description: event.target.value })} />
                <button type="button" className="exam-builder__remove" aria-label={`Remove ${name}`}
                  disabled={criterion.levels.length === 1} onClick={() => onRubric(removeLevel(rubric, criterion.key, level.key))}>×</button>
              </div>
              <FieldError field={levelId('label')} errors={errors} />
              <FieldError field={levelId('points')} errors={errors} />
              <FieldError field={levelId('description')} errors={errors} />
            </li>
          })}
        </ul>
      </div>
    </li>
  )
}

function CourseSelect({ draft, errors, courses, editing, onCourse, onRetryCourses }: ExamBuilderViewProps) {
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
  return <select id={fieldId('courseId')} value={draft.courseId} required disabled={editing} {...invalidProps('courseId', errors)}
    onChange={(event) => onCourse(event.target.value)}>
    <option value="">Choose a course</option>
    {courses.courses.map((course) => <option key={course.id} value={course.id}>{course.label}</option>)}
  </select>
}

interface ExamSavedProps {
  exam: SavedExam
  courseLabel: string
  updated: boolean
  onEdit: (exam: SavedExam) => void
  onStartOver: () => void
  onDone: (() => void) | null
}

function ExamSaved({ exam, courseLabel, updated, onEdit, onStartOver, onDone }: ExamSavedProps) {
  return (
    <div className="exam-builder__card exam-builder__created" role="status" aria-labelledby="exam-builder-created-heading">
      <p className="exam-builder__badge">{exam.is_published ? 'Published' : 'Draft · not published'}</p>
      <h2 id="exam-builder-created-heading">{updated ? 'Changes saved' : 'Exam created'}: {exam.title}</h2>
      <dl className="exam-builder__summary">
        <div><dt>Course</dt><dd>{courseLabel}</dd></div>
        <div><dt>Exam ID</dt><dd>{exam.exam_id}</dd></div>
        <div><dt>Number of Questions</dt><dd>{exam.questions.length}</dd></div>
        <div><dt>Total Points</dt><dd>{exam.total_points}</dd></div>
      </dl>
      {exam.instructions && <><h3>Instructions</h3><p className="exam-builder__created-text">{exam.instructions}</p></>}
      <h3>Questions</h3>
      <ol className="exam-builder__created-questions">
        {exam.questions.map((question) => <li key={question.question_id}>{question.prompt}</li>)}
      </ol>
      <h3>Rubric</h3>
      {exam.rubric.length === 0
        ? <p className="exam-builder__hint">No rubric yet.</p>
        : <ol className="exam-builder__created-questions">
          {exam.rubric.map((criterion) => <li key={criterion.criterion_id}>
            <strong>{criterion.name}</strong> · {criterion.max_points} points
            <ul className="exam-builder__created-levels">
              {criterion.levels.map((level) => <li key={level.level_id}>{level.label}: {level.points}</li>)}
            </ul>
          </li>)}
        </ol>}
      <div className="exam-builder__actions">
        <button type="button" className="exam-builder__primary" onClick={() => onEdit(exam)}>Edit Exam</button>
        {onDone
          ? <button type="button" className="exam-builder__secondary" onClick={onDone}>Back to Exams</button>
          : <button type="button" className="exam-builder__secondary" onClick={onStartOver}>Create Another Exam</button>}
      </div>
    </div>
  )
}
