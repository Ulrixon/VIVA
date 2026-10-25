import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import InstructorExamSetup from './InstructorExamSetup'

describe('mounted saved-exam setup surface', () => {
  it('renders both real controls before creating an exam, with write actions disabled', () => {
    const html = renderToStaticMarkup(createElement(InstructorExamSetup, {
      courses: { status: 'ready', courses: [{ id: '1', label: 'Synthetic course' }] }, api: null, rosterApi: null,
    }))
    expect(html).toContain('Exam Settings &amp; Publish')
    expect(html).toContain('Student list upload')
    expect(html).toContain('Create or open a saved exam to enable these controls.')
    expect(html).toContain('Open selected exam')
    expect(html).toContain('Reload saved settings (discard edits)')
    expect(html).toContain('Reload current roster')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('mock-only')
    expect(html).not.toContain('synthetic-preview-session')
    expect(html).toMatch(/disabled=""[^>]*>Update Exam/)
    expect(html).toMatch(/disabled=""[^>]*>Confirm student list/)
  })
  it('does not treat URL IDs as authorized server data or auto-save from rendering', () => {
    const html = renderToStaticMarkup(createElement(InstructorExamSetup, {
      courses: { status: 'loading' }, api: null, rosterApi: null,
      initialSelection: { courseId: '1', examId: '9007199254740993' },
    }))
    expect(html).not.toContain('Active setup:')
    expect(html).toContain('Create or open a saved exam')
  })
  it('binds Builder settings without a second exam picker or CSV surface', () => {
    const html = renderToStaticMarkup(createElement(InstructorExamSetup, {
      mode: 'settings', targetExam: null, courses: { status: 'ready', courses: [] }, api: null, rosterApi: null,
    }))
    expect(html).toContain('Exam Settings &amp; Publish')
    expect(html).toContain('Create the exam first.')
    expect(html).not.toContain('Open selected exam')
    expect(html).not.toContain('Student list upload')
    expect(html).not.toContain('Student list CSV')
    expect(html).toMatch(/disabled=""[^>]*>Update Exam/)
  })
  it('keeps the separate roster page focused on selecting an exam and importing students', () => {
    const html = renderToStaticMarkup(createElement(InstructorExamSetup, {
      mode: 'roster', courses: { status: 'ready', courses: [{ id: '1', label: 'Synthetic course' }] }, api: null, rosterApi: null,
    }))
    expect(html).toContain('Open selected exam')
    expect(html).toContain('Student list upload')
    expect(html).toContain('Reload current roster')
    expect(html).not.toContain('Exam Settings &amp; Publish')
    expect(html).not.toContain('Reload saved settings')
  })
})
