import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import StudentExamsPage, { StudentExamsContent } from './StudentExamsPage'
import type { StudentExamsViewState } from './StudentExamsPage'
import { STUDENT_SUBMISSION_STATES } from '../lib/studentExamsTypes'
import type { StudentExam } from '../lib/studentExamsTypes'

const exam: StudentExam = {
  exam_id: '9007199254740993', course_id: '12', title: 'Synthetic oral exam', due_at: '2026-11-01T20:00:00Z', is_published: true, submission: null,
}
const render = (state: StudentExamsViewState, retry: (() => void) | null = vi.fn()) => renderToStaticMarkup(createElement(StudentExamsContent, {
  state, onRetry: retry, now: Date.parse('2026-10-14T00:00:00Z'),
}))
describe('student My Exams state rendering', () => {
  it('links a submitted exam to its authenticated feedback without adding navigation to a status-only list', () => {
    const submitted: StudentExam = { ...exam, submission: { submission_id: '21', status: 'approved' } }
    const content = (item: StudentExam, onRecordExam?: (id: string) => void) =>
      <MemoryRouter><StudentExamsContent state={{ status: 'ready', exams: [item] }} onRetry={null} onRecordExam={onRecordExam} /></MemoryRouter>
    const href = `href="/student/exams/${exam.exam_id}/feedback"`
    expect(renderToStaticMarkup(content(submitted, vi.fn()))).toContain(href)
    expect(renderToStaticMarkup(content(exam, vi.fn()))).not.toContain(href)
    expect(renderToStaticMarkup(content(submitted))).not.toContain(href)
  })
  it('shows an accessible loading state rather than claiming the list is empty', () => {
    const html = render({ status: 'loading' })
    expect(html).toContain('My Exams')
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Loading your exams')
    expect(html).not.toContain('No exams available')
  })
  it('shows a clear empty state only after a successful empty response', () => {
    const html = render({ status: 'ready', exams: [] })
    expect(html).toContain('No exams available')
    expect(html).toContain('no published exams assigned to you right now')
    expect(html).toContain('contact your instructor')
    expect(html).toContain('Refresh exams')
    expect(html).not.toContain('Unable to load exams')
  })
  it('has an explicit retry button for a failed response, not an empty-list message', () => {
    const html = render({ status: 'error', message: 'The exam endpoint is not available yet.' })
    expect(html).toContain('role="alert"')
    expect(html).toContain('Unable to load exams')
    expect(html).toContain('The exam endpoint is not available yet.')
    expect(html).toMatch(/type="button"[^>]*class="student-exams__primary"/)
    expect(html).toContain('Try again')
    expect(html).not.toContain('No exams available')
  })
  it('renders titles, dates and absent submissions without inventing a DB status', () => {
    const html = render({ status: 'ready', exams: [exam] })
    expect(html).toContain('Synthetic oral exam')
    expect(html).toContain('data-exam-id="9007199254740993"')
    expect(html).toMatch(/datetime="2026-11-01T20:00:00Z"/i)
    expect(html).toContain('Not submitted')
    expect(html).toContain('deadlines shown in')
  })
  it('represents a nullable deadline explicitly', () => {
    expect(render({ status: 'ready', exams: [{ ...exam, due_at: null }] })).toContain('No due date')
  })
  it('keeps a past-due published exam visible without promising it can be submitted', () => {
    const html = render({ status: 'ready', exams: [{ ...exam, due_at: '2026-10-01T00:00:00Z' }] })
    expect(html).toContain('Synthetic oral exam')
    expect(html).toContain('Deadline has passed')
    expect(html).toContain('determined by the exam service')
  })
  it('does not turn processing failure into a claim that nothing was submitted', () => {
    const html = render({ status: 'ready', exams: [{ ...exam, submission: { submission_id: '20', status: 'error' } }] })
    expect(html).toContain('Processing failed')
    expect(html).toContain('this status does not prove final submission failed')
  })
  it('does not invent exam-start or grade-feedback routes and permissions', () => {
    const html = render({ status: 'ready', exams: [{ ...exam, submission: { submission_id: '20', status: 'graded' } }] })
    expect(html).toContain('Graded')
    expect(html).toContain('approved feedback access are separate features')
    expect(html).not.toContain('<a')
    expect(html).not.toContain('Start exam')
  })
  it('escapes titles and error text instead of executing markup', () => {
    expect(render({ status: 'ready', exams: [{ ...exam, title: '<script>synthetic()</script>' }] })).toContain('&lt;script&gt;')
    expect(render({ status: 'error', message: '<img src=x>' })).toContain('&lt;img src=x&gt;')
  })
  it('makes no request during SSR; the browser lifecycle owns loading', () => {
    const list = vi.fn()
    const html = renderToStaticMarkup(createElement(StudentExamsPage, { studentId: '11111111-1111-4111-8111-111111111111', api: { list } }))
    expect(html).toContain('Loading your exams')
    expect(list).not.toHaveBeenCalled()
  })
  it('shows a configuration issue instead of fabricating a sample list in the real page', () => {
    const html = renderToStaticMarkup(createElement(StudentExamsPage, { studentId: '11111111-1111-4111-8111-111111111111', api: null }))
    expect(html).toContain('VITE_API_BASE_URL')
    expect(html).not.toContain('Synthetic oral exam')
    expect(html).not.toContain('Try again')
  })
  it('requires a student identity even when an adapter is supplied', () => {
    const list = vi.fn()
    const html = renderToStaticMarkup(createElement(StudentExamsPage, { studentId: null, api: { list } }))
    expect(html).toContain('Sign in with a student account')
    expect(list).not.toHaveBeenCalled()
  })
  it.each([
    { status: 'loading' }, { status: 'ready', exams: [] }, { status: 'error', message: 'Try again.' },
  ] as const)('keeps one practice guide available when the exam list is $status', (state) => {
    const html = renderToStaticMarkup(<StudentExamsContent state={state} onRetry={null} practiceHref="/student/recording-demo" />)
    expect(html.match(/How to submit an exam/g)).toHaveLength(1)
    expect(html).toContain('href="/student/recording-demo"')
    expect(html.indexOf('Open your exam')).toBeLessThan(html.indexOf('Upload your files'))
    expect(html.indexOf('Upload your files')).toBeLessThan(html.indexOf('Confirm your answers'))
    expect(html).toContain('<b>Submitted</b>')
  })
  it('opens the assigned exam for either recording or an existing file', () => {
    const onRecordExam = vi.fn()
    const html = renderToStaticMarkup(createElement(StudentExamsContent, {
      state: { status: 'ready', exams: [exam] }, onRetry: null, onRecordExam,
    }))
    expect(html).toContain('aria-label="Open exam for Synthetic oral exam"')
    expect(html).toContain('Open exam</button>')
    expect(html).not.toContain('mock exam content')
    expect(onRecordExam).not.toHaveBeenCalled()
    expect(render({ status: 'ready', exams: [exam] })).not.toContain('Open exam</button>')
  })
  it.each(STUDENT_SUBMISSION_STATES)('does not offer another recording for an existing %s response', (status) => {
    const html = renderToStaticMarkup(createElement(StudentExamsContent, {
      state: { status: 'ready', exams: [{ ...exam, submission: { submission_id: '20', status } }] },
      onRetry: null, onRecordExam: vi.fn(),
    }))
    expect(html).not.toContain('Open exam</button>')
    expect(html).toContain('Review submission</button>')
  })
  it('does not remove the local recorder entry based on a client-side deadline calculation', () => {
    const html = renderToStaticMarkup(createElement(StudentExamsContent, {
      state: { status: 'ready', exams: [{ ...exam, due_at: '2026-10-01T00:00:00Z' }] },
      onRetry: null, onRecordExam: vi.fn(), now: Date.parse('2026-10-26T00:00:00Z'),
    }))
    expect(html).toContain('Deadline has passed')
    expect(html).toContain('Open exam</button>')
  })
})
