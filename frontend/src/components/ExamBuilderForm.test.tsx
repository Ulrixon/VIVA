import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ExamBuilderForm, { ExamBuilderView } from './ExamBuilderForm'
import type { ExamBuilderViewProps } from './ExamBuilderForm'
import { validateExamDraft } from '../lib/examBuilder'
import type { CriterionDraft, SavedExam } from '../lib/examBuilder'

const courses = [
  { id: '2', label: 'CS 4520 – Synthetic course (Fall 2026, section 001)' },
  { id: '5', label: 'MATH 2114 – Synthetic algebra (Fall 2026, section 002)' },
]
const props = (overrides: Partial<ExamBuilderViewProps> = {}): ExamBuilderViewProps => ({
  draft: { title: '', courseId: '', instructions: '', questions: [{ key: 'q1', prompt: '', sampleAnswer: '' }], rubric: [] },
  errors: {}, courses: { status: 'ready', courses }, submit: { status: 'idle' }, apiReady: true,
  editing: false, locked: false, newKey: () => 'k',
  onRetryCourses: vi.fn(), onSubmit: vi.fn(), onStartOver: vi.fn(), onEdit: vi.fn(), onDone: null, onTitle: vi.fn(), onCourse: vi.fn(),
  onInstructions: vi.fn(), onPrompt: vi.fn(), onSampleAnswer: vi.fn(), onAddQuestion: vi.fn(), onRemoveQuestion: vi.fn(), onRubric: vi.fn(),
  ...overrides,
})
const render = (overrides: Partial<ExamBuilderViewProps> = {}) => renderToStaticMarkup(createElement(ExamBuilderView, props(overrides)))
const rubric: CriterionDraft[] = [
  { key: 'c1', name: 'Conceptual accuracy', description: '', maxPoints: '10', levels: [
    { key: 'l1', label: 'Proficient', points: '10', description: 'Correct and complete.' },
    { key: 'l2', label: 'Developing', points: '5', description: '' },
  ] },
  { key: 'c2', name: 'Complexity', description: '', maxPoints: '4', levels: [{ key: 'l3', label: 'Correct', points: '4', description: '' }] },
  { key: 'c3', name: 'Communication', description: 'Clear and ordered.', maxPoints: '2.5', levels: [{ key: 'l4', label: 'Clear', points: '2.5', description: '' }] },
]
const savedExam: SavedExam = {
  exam_id: '42', course_id: '2', title: 'Synthetic exam', instructions: 'Answer aloud.', is_published: false,
  total_points: '10.00', updated_at: '2026-10-21T12:00:00Z', content_locked: false,
  questions: [
    { question_id: '1', question_number: 1, prompt: 'First?', sample_answer: null },
    { question_id: '2', question_number: 2, prompt: 'Second?', sample_answer: null },
  ],
  rubric: [{ criterion_id: '3', position: 1, name: 'Accuracy', description: null, max_points: '10.00', levels: [
    { level_id: '4', label: 'Proficient', points: '10.00', description: null }, { level_id: '5', label: 'Beginning', points: '0.00', description: null },
  ] }],
}

describe('Exam Builder form', () => {
  it('follows the design: Basic Information, Questions, Rubric and a create action', () => {
    const html = render()
    expect(html).toContain('Create Oral Exam')
    expect(html).toContain('<legend>Basic Information</legend>')
    expect(html).toMatch(/<label for="exam-builder-title">Exam Title <span aria-hidden="true">\*<\/span><\/label>/)
    expect(html).toMatch(/<label for="exam-builder-courseId">Course/)
    expect(html).toContain('<label for="exam-builder-instructions">Instructions</label>')
    expect(html).toContain('<legend>Questions</legend>')
    expect(html).toContain('+ Add Question')
    expect(html).toContain('<legend>Rubric</legend>')
    expect(html).toContain('+ Add Criterion')
    expect(html).toMatch(/<button type="submit" class="exam-builder__primary" form="[^"]+">Create Exam<\/button>/)
  })

  it('lists only the instructor\'s courses in the course menu', () => {
    const html = render()
    expect(html).toContain('<option value="" selected="">Choose a course</option>')
    expect(html).toContain('<option value="2">CS 4520 – Synthetic course (Fall 2026, section 001)</option>')
    expect(html).toContain('<option value="5">')
  })

  it('numbers questions and labels each one for screen readers', () => {
    const html = render({ draft: { ...props().draft, questions: [
      { key: 'q1', prompt: 'First?', sampleAnswer: '' }, { key: 'q2', prompt: 'Second?', sampleAnswer: '' },
    ] } })
    expect(html).toContain('aria-label="Question 1"')
    expect(html).toContain('aria-label="Question 2"')
    expect(html).toContain('aria-label="Remove question 2"')
    expect(html).toContain('<div><dt>Number of Questions</dt><dd>2</dd></div>')
  })

  it('gives each question an optional sample answer field labelled with its number', () => {
    const html = render({ draft: { ...props().draft, questions: [{ key: 'q1', prompt: 'First?', sampleAnswer: 'A stack is LIFO.' }] } })
    expect(html).toMatch(/<label for="exam-builder-question-q1-sampleAnswer">Sample answer <span class="exam-builder__optional">\(optional\)<\/span><span class="exam-builder__visually-hidden"> for question 1<\/span><\/label>/)
    expect(html).toMatch(/id="exam-builder-question-q1-sampleAnswer"[^>]*>A stack is LIFO.<\/textarea>/)
  })

  it('does not let the last question be removed', () => {
    expect(render()).toMatch(/disabled="" aria-label="Remove question 1"/)
  })

  it('explains an empty rubric and allows creating without one', () => {
    const html = render()
    expect(html).toContain('No criteria yet.')
    expect(html).toContain('<div><dt>Rubric Criteria</dt><dd>0</dd></div>')
  })

  it('shows a three-criterion rubric with score levels, labelled for screen readers, and its total', () => {
    const html = render({ draft: { ...props().draft, rubric } })
    expect(html).toContain('Criterion 1')
    expect(html).toContain('Criterion 3')
    expect(html).toContain('value="Conceptual accuracy"')
    expect(html).toMatch(/id="exam-builder-criterion-c1-maxPoints" type="text" inputMode="decimal"[^>]*value="10"/)
    expect(html).toContain('aria-label="Label for criterion 1, level 2"')
    expect(html).toContain('aria-label="Points for criterion 3, level 1"')
    expect(html).toContain('value="Correct and complete."')
    expect(html).toContain('aria-label="Remove criterion 2"')
    expect(html.match(/>\+ Add Level<\/button>/g)).toHaveLength(3)
    expect(html).toContain('<div><dt>Rubric Criteria</dt><dd>3</dd></div>')
    expect(html).toContain('<div><dt>Total Points</dt><dd>16.50</dd></div>')
  })

  it('does not let the last score level of a criterion be removed', () => {
    const html = render({ draft: { ...props().draft, rubric } })
    expect(html).toMatch(/aria-label="Remove criterion 2, level 1" disabled=""/)
    expect(html).not.toMatch(/aria-label="Remove criterion 1, level 1" disabled=""/)
  })

  it('shows field errors linked to their inputs, plus a summary', () => {
    const draft = props().draft
    const html = render({ errors: validateExamDraft(draft, courses) })
    expect(html).toContain('Fix 3 fields before creating the exam.')
    expect(html).toMatch(/id="exam-builder-title"[^>]*aria-invalid="true" aria-describedby="exam-builder-title-error"/)
    expect(html).toContain('<p class="exam-builder__error" id="exam-builder-title-error">Enter an exam title.</p>')
    expect(html).toContain('Choose a course.')
    expect(html).toContain('Enter the question prompt.')
  })

  it('links rubric errors to the criterion and level inputs', () => {
    const draft = { ...props().draft, rubric: [{ ...rubric[1], maxPoints: '', levels: [{ ...rubric[1].levels[0], points: '5' }] }] }
    const html = render({ draft, errors: validateExamDraft(draft, courses) })
    expect(html).toMatch(/id="exam-builder-criterion-c2-maxPoints"[^>]*aria-invalid="true" aria-describedby="exam-builder-criterion-c2-maxPoints-error"/)
    expect(html).toContain('Enter the maximum points.')
    const over = { ...props().draft, rubric: [{ ...rubric[1], levels: [{ ...rubric[1].levels[0], points: '5' }] }] }
    expect(render({ draft: over, errors: validateExamDraft(over, courses) })).toContain('Points can&#x27;t be more than the maximum (4).')
  })

  it('shows loading, error with retry, and empty course states, and blocks submit', () => {
    const loading = render({ courses: { status: 'loading' } })
    expect(loading).toContain('Loading your courses…')
    expect(loading).toMatch(/type="submit"[^>]*disabled=""/)

    const error = render({ courses: { status: 'error', message: 'Your courses could not be loaded. Try again.' } })
    expect(error).toContain('Your courses could not be loaded. Try again.')
    expect(error).toContain('>Retry</button>')
    expect(error).toMatch(/type="submit"[^>]*disabled=""/)

    const empty = render({ courses: { status: 'ready', courses: [] } })
    expect(empty).toContain('You are not an instructor in any course yet.')
    expect(empty).toMatch(/type="submit"[^>]*disabled=""/)
  })

  it('locks the form while saving', () => {
    const html = render({ submit: { status: 'saving' } })
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Creating Exam…')
    expect(html.match(/<fieldset[^>]*disabled=""/g)).toHaveLength(3)
  })

  it('keeps the draft and shows the save error', () => {
    const html = render({
      draft: { ...props().draft, title: 'Kept title' },
      submit: { status: 'error', message: 'You do not have permission to make this change.' },
    })
    expect(html).toContain('value="Kept title"')
    expect(html).toContain('role="alert">You do not have permission to make this change.</p>')
  })

  it('explains a missing API configuration instead of pretending to save', () => {
    const html = render({ apiReady: false })
    expect(html).toContain('VITE_API_BASE_URL')
    expect(html).toMatch(/type="submit"[^>]*disabled=""/)
  })

  it('confirms the created exam with its rubric and offers to edit it', () => {
    const html = render({ submit: { status: 'saved', courseLabel: courses[0].label, exam: savedExam, updated: false } })
    expect(html).toContain('Exam created: Synthetic exam')
    expect(html).toContain('Draft · not published')
    expect(html).toContain('<dd>42</dd>')
    expect(html).toContain('<li>First?</li><li>Second?</li>')
    expect(html).toContain('<strong>Accuracy</strong> · 10.00 points')
    expect(html).toContain('<li>Proficient: 10.00</li><li>Beginning: 0.00</li>')
    expect(html).toContain('>Edit Exam</button>')
    expect(html).toContain('Create Another Exam')
    expect(html).not.toContain('<form')
  })

  it('offers a way back to the exam list when it has one', () => {
    const html = render({ onDone: vi.fn(), submit: { status: 'saved', courseLabel: courses[0].label, exam: savedExam, updated: true } })
    expect(html).toContain('Changes saved: Synthetic exam')
    expect(html).toContain('>Back to Exams</button>')
    expect(html).not.toContain('Create Another Exam')
    expect(html).toContain('<button type="button" class="exam-builder__link">Exams</button>')
  })

  it('edits a saved exam: fixed course and a save action', () => {
    const html = render({ editing: true, draft: { ...props().draft, courseId: '2' } })
    expect(html).toContain('Edit Oral Exam')
    expect(html).toMatch(/<select id="exam-builder-courseId" required="" disabled=""/)
    expect(html).toContain('The course can&#x27;t change after the exam is created.')
    expect(html).toMatch(/<button type="submit" class="exam-builder__primary" form="[^"]+">Save Changes<\/button>/)
  })

  it('makes questions and rubric read-only once a student has submitted', () => {
    const html = render({ editing: true, locked: true, draft: { ...props().draft, rubric } })
    expect(html).toContain('A student has already submitted this exam')
    expect(html.match(/<fieldset[^>]*disabled=""/g)).toHaveLength(2)
    expect(html).toMatch(/<fieldset class="exam-builder__card">\s*<legend>Basic Information/)
  })

  it('escapes user text', () => {
    expect(render({ draft: { ...props().draft, title: '<script>x()</script>' } })).toContain('&lt;script&gt;')
    expect(render({ draft: { ...props().draft, rubric: [{ ...rubric[0], name: '<b>x</b>' }] } })).toContain('value="&lt;b&gt;x&lt;/b&gt;"')
  })

  it('makes no request while rendering', () => {
    const api = { create: vi.fn(), update: vi.fn(), read: vi.fn(), list: vi.fn() }
    const html = renderToStaticMarkup(createElement(ExamBuilderForm, {
      courses: { status: 'ready', courses }, onRetryCourses: null, api, newKey: () => 'k',
    }))
    expect(html).toContain('Create Oral Exam')
    expect(Object.values(api).some((call) => call.mock.calls.length > 0)).toBe(false)
  })

  it('opens a saved exam with its questions, sample answers and rubric filled in', () => {
    let key = 0
    const html = renderToStaticMarkup(createElement(ExamBuilderForm, {
      courses: { status: 'ready', courses }, onRetryCourses: null, newKey: () => `k${++key}`, exam: savedExam,
      api: { create: vi.fn(), update: vi.fn(), read: vi.fn(), list: vi.fn() },
    }))
    expect(html).toContain('Edit Oral Exam')
    expect(html).toContain('value="Synthetic exam"')
    expect(html).toContain('>Second?</textarea>')
    expect(html).toContain('value="Accuracy"')
    expect(html).toContain('value="10.00"')
    expect(html).toContain('value="Beginning"')
  })

  it('puts inline settings in a separate semantic right column, outside the content form', () => {
    const setup = createElement('section', { 'aria-label': 'Inline exam settings' },
      createElement('label', null, 'Independent due date', createElement('input', { type: 'datetime-local' })),
      createElement('button', { type: 'button' }, 'Save independent settings'),
    )
    const html = render({ setup })
    expect(html).toContain('<aside class="exam-builder__sidebar" aria-label="Exam actions and settings">')
    expect(html).toContain('<div class="exam-builder__setup"><section aria-label="Inline exam settings">')
    expect(html.indexOf('Inline exam settings')).toBeGreaterThan(html.indexOf('</form>'))
    expect(html.match(/<form\b/g)).toHaveLength(1)
    const contentForm = html.match(/<form id="([^"]+)" class="exam-builder__main"/)
    expect(contentForm).not.toBeNull()
    expect(html).toContain(`class="exam-builder__primary" form="${contentForm![1]}"`)
    expect(html.indexOf('Save independent settings')).toBeGreaterThan(html.indexOf('</form>'))
  })

  it.each([
    { editing: false, submit: { status: 'idle' as const } },
    { editing: true, submit: { status: 'idle' as const } },
    { editing: true, submit: { status: 'saving' as const } },
    { editing: true, submit: { status: 'error' as const, message: 'Safe sample error' } },
    { editing: true, submit: { status: 'saved' as const, courseLabel: courses[0].label, exam: savedExam, updated: true } },
  ])('retains one stable settings-slot ancestry for state %j', ({ editing, submit }) => {
    const html = render({ editing, submit, setup: createElement('div', { 'data-testid': 'settings-owner' }, 'Same settings owner') })
    expect(html.match(/class="exam-builder__layout"/g)).toHaveLength(1)
    expect(html.match(/class="exam-builder__sidebar"/g)).toHaveLength(1)
    expect(html.match(/class="exam-builder__setup"/g)).toHaveLength(1)
    expect(html).toMatch(/<aside class="exam-builder__sidebar"[^>]*>[\s\S]*<div class="exam-builder__setup"><div data-testid="settings-owner">Same settings owner<\/div><\/div><\/aside>/)
    expect(html.match(/data-testid="settings-owner"/g)).toHaveLength(1)
  })

  it('renders the setup slot beside a saved receipt without creating another content form', () => {
    const html = render({
      submit: { status: 'saved', courseLabel: courses[0].label, exam: savedExam, updated: false },
      setup: createElement('section', { 'aria-label': 'Saved exam settings' }, 'Settings for exam42'),
    })
    expect(html).toContain('Exam created: Synthetic exam')
    expect(html).toContain('Settings for exam42')
    expect(html).toContain('class="exam-builder__layout"')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('>Save Exam</h2>')
    expect(html.indexOf('Settings for exam42')).toBeGreaterThan(html.indexOf('Exam created: Synthetic exam'))
  })

  it('passes the parent setup slot without invoking new-draft/reset or persistence callbacks during render', () => {
    const onStartNew = vi.fn()
    const onSaved = vi.fn()
    const api = { create: vi.fn(), update: vi.fn(), read: vi.fn(), list: vi.fn() }
    const html = renderToStaticMarkup(createElement(ExamBuilderForm, {
      courses: { status: 'ready', courses }, onRetryCourses: null, api, newKey: () => 'k', onStartNew, onSaved,
      setup: createElement('section', { 'aria-label': 'Unsaved exam settings' }, 'Save this exam first'),
    }))
    expect(html).toContain('Save this exam first')
    expect(onStartNew).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(Object.values(api).some((call) => call.mock.calls.length > 0)).toBe(false)
  })
})
