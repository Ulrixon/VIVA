import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import InstructorExamList, { InstructorExamListView } from './InstructorExamList'
import type { InstructorExamListViewProps } from './InstructorExamList'

const course = { id: '2', label: 'CS 4520 – Synthetic course (Fall 2026, section 001)' }
const other = { id: '5', label: 'MATH 2114 – Synthetic algebra (Fall 2026, section 002)' }
const props = (overrides: Partial<InstructorExamListViewProps> = {}): InstructorExamListViewProps => ({
  courses: { status: 'ready', courses: [course, other] }, onRetryCourses: vi.fn(), api: null,
  onCreate: vi.fn(), onOpen: vi.fn(), opening: null, openError: null,
  state: { status: 'ready', groups: [
    { course, exams: [
      { exam_id: '42', course_id: '2', title: 'Synthetic BST oral exam', is_published: false, due_at: null },
      { exam_id: '43', course_id: '2', title: 'Synthetic heap oral exam', is_published: true, due_at: '2026-11-01T04:00:00Z' },
    ] },
    { course: other, exams: [] },
  ] },
  onRetry: vi.fn(),
  ...overrides,
})
const render = (overrides: Partial<InstructorExamListViewProps> = {}) => renderToStaticMarkup(createElement(InstructorExamListView, props(overrides)))

describe('instructor exam list', () => {
  it('lists each course\'s exams with an edit action and a new-exam action', () => {
    const html = render()
    expect(html).toContain('<h1 id="exam-list-heading">Your Exams</h1>')
    expect(html).toContain('>+ New Exam</button>')
    expect(html).toContain('<h2>CS 4520 – Synthetic course (Fall 2026, section 001)</h2>')
    expect(html).toContain('aria-label="Edit Synthetic BST oral exam">Edit</button>')
    expect(html).toContain('>Draft</span>')
    expect(html).toContain('>Published</span>')
    expect(html).toContain('No exams in this course yet.')
  })

  it('shows which exam is opening and blocks a second open', () => {
    const html = render({ opening: '42' })
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('>Opening…</button>')
    expect(html.match(/disabled="" aria-label="Edit /g)).toHaveLength(2)
  })

  it('shows loading, a load failure with retry, and an open failure', () => {
    expect(render({ state: { status: 'loading' } })).toContain('Loading your exams…')
    const failed = render({ state: { status: 'error', message: 'Your exams could not be loaded. Try again.' } })
    expect(failed).toContain('role="alert"><p>Your exams could not be loaded. Try again.</p>')
    expect(failed).toContain('>Retry</button>')
    expect(render({ openError: 'The exam could not be loaded. Try again later.' })).toContain('role="alert">The exam could not be loaded.')
  })

  it('explains an instructor without courses and disables creating', () => {
    const html = render({ courses: { status: 'ready', courses: [] }, state: { status: 'ready', groups: [] } })
    expect(html).toContain('You are not an instructor in any course yet.')
    expect(html).toMatch(/disabled="">\+ New Exam<\/button>/)
  })

  it('escapes exam titles', () => {
    const html = render({ state: { status: 'ready', groups: [{ course, exams: [
      { exam_id: '1', course_id: '2', title: '<img src=x>', is_published: false, due_at: null },
    ] }] } })
    expect(html).toContain('&lt;img src=x&gt;')
  })

  it('makes no request while rendering and explains a missing API configuration', () => {
    const api = { create: vi.fn(), update: vi.fn(), read: vi.fn(), list: vi.fn() }
    const loading = renderToStaticMarkup(createElement(InstructorExamList, { ...props(), api }))
    expect(loading).toContain('Loading your exams…')
    expect(api.list).not.toHaveBeenCalled()
    expect(renderToStaticMarkup(createElement(InstructorExamList, props()))).toContain('VITE_API_BASE_URL')
  })
})
