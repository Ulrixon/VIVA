import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ExamBuilderForm, { ExamBuilderView } from './ExamBuilderForm'
import type { ExamBuilderViewProps } from './ExamBuilderForm'
import { validateExamDraft } from '../lib/examBuilder'

const courses = [
  { id: '2', label: 'CS 4520 – Synthetic course (Fall 2026, section 001)' },
  { id: '5', label: 'MATH 2114 – Synthetic algebra (Fall 2026, section 002)' },
]
const props = (overrides: Partial<ExamBuilderViewProps> = {}): ExamBuilderViewProps => ({
  draft: { title: '', courseId: '', instructions: '', questions: [{ key: 'q1', prompt: '', sampleAnswer: '' }] },
  errors: {}, courses: { status: 'ready', courses }, submit: { status: 'idle' }, apiReady: true,
  onRetryCourses: vi.fn(), onSubmit: vi.fn(), onStartOver: vi.fn(), onTitle: vi.fn(), onCourse: vi.fn(),
  onInstructions: vi.fn(), onPrompt: vi.fn(), onAddQuestion: vi.fn(), onRemoveQuestion: vi.fn(),
  ...overrides,
})
const render = (overrides: Partial<ExamBuilderViewProps> = {}) => renderToStaticMarkup(createElement(ExamBuilderView, props(overrides)))

describe('Exam Builder form', () => {
  it('follows the design: Basic Information, Questions and a create action', () => {
    const html = render()
    expect(html).toContain('Create Oral Exam')
    expect(html).toContain('<legend>Basic Information</legend>')
    expect(html).toMatch(/<label for="exam-builder-title">Exam Title <span aria-hidden="true">\*<\/span><\/label>/)
    expect(html).toMatch(/<label for="exam-builder-courseId">Course/)
    expect(html).toContain('<label for="exam-builder-instructions">Instructions</label>')
    expect(html).toContain('<legend>Questions</legend>')
    expect(html).toContain('+ Add Question')
    expect(html).toMatch(/<button type="submit" class="exam-builder__primary">Create Exam<\/button>/)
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
    expect(html).toContain('<dd>2</dd>')
  })

  it('does not let the last question be removed', () => {
    expect(render()).toMatch(/disabled="" aria-label="Remove question 1"/)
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
    expect(html.match(/<fieldset[^>]*disabled=""/g)).toHaveLength(2)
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

  it('confirms the created exam as an unpublished draft', () => {
    const html = render({ submit: { status: 'created', courseLabel: courses[0].label, exam: {
      exam_id: '42', course_id: '2', title: 'Synthetic exam', instructions: 'Answer aloud.', is_published: false,
      questions: [
        { question_id: '1', question_number: 1, prompt: 'First?', sample_answer: null },
        { question_id: '2', question_number: 2, prompt: 'Second?', sample_answer: null },
      ],
    } } })
    expect(html).toContain('Exam created: Synthetic exam')
    expect(html).toContain('Draft · not published')
    expect(html).toContain('<dd>42</dd>')
    expect(html).toContain('<li>First?</li><li>Second?</li>')
    expect(html).toContain('Create Another Exam')
    expect(html).not.toContain('<form')
  })

  it('escapes user text', () => {
    expect(render({ draft: { ...props().draft, title: '<script>x()</script>' } })).toContain('&lt;script&gt;')
  })

  it('makes no request while rendering', () => {
    const create = vi.fn()
    const html = renderToStaticMarkup(createElement(ExamBuilderForm, {
      courses: { status: 'ready', courses }, onRetryCourses: null, api: { create }, newKey: () => 'k',
    }))
    expect(html).toContain('Create Oral Exam')
    expect(create).not.toHaveBeenCalled()
  })
})
