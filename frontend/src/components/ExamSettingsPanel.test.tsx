import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ExamSettingsPanel from './ExamSettingsPanel'
import type { ExamSettingsPanelProps } from './ExamSettingsPanel'

const instructorId = '11111111-1111-4111-8111-111111111111'
const defaultProps: ExamSettingsPanelProps = {
  value: { dueAtLocal: '', isPublished: false, graderIds: [] },
  savedValue: { dueAt: null, isPublished: false, graderIds: [] },
  onChange: vi.fn(),
  onSave: vi.fn(),
  saving: false,
  dirty: true,
  graderOptions: [
    { id: instructorId, label: 'Test instructor', courseRole: 'instructor' },
    { id: '22222222-2222-4222-8222-222222222222', label: 'Test TA', courseRole: 'ta' },
  ],
  graderStatus: 'ready',
}

const render = (overrides: Partial<ExamSettingsPanelProps> = {}) =>
  renderToStaticMarkup(createElement(ExamSettingsPanel, { ...defaultProps, ...overrides }))

describe('ExamSettingsPanel controlled rendering', () => {
  it('renders only scoped interactive settings inside the Builder form', () => {
    const html = render()
    expect(html).toContain('Exam Settings &amp; Publish')
    expect(html).toContain('type="datetime-local"')
    expect(html).toContain('Publish Exam')
    expect(html).toContain('Assigned Graders')
    expect(html).toContain('Teaching assistant')
  })

  it('does not fabricate a Builder form, preview action, or additional settings', () => {
    const html = render()
    expect(html).not.toContain('<form')
    expect(html).not.toContain('Preview as Student')
    expect(html).not.toContain('Number of Questions')
    expect(html).not.toContain('Additional Settings')
    expect(html).toMatch(/type="button"[^>]*class="exam-settings-panel__save"/)
  })

  it('does not label an unsaved publish change as already published', () => {
    const html = render({ value: { ...defaultProps.value, isPublished: true } })
    expect(html).toContain('>Draft</span>')
    expect(html).not.toContain('>Published</span>')
    expect(html).toContain('Publishing will take effect after saving.')
    expect(html).toContain('Students cannot view or take this exam.')
  })

  it('keeps the saved Published badge until an unpublish save succeeds', () => {
    const html = render({ savedValue: { dueAt: null, isPublished: true, graderIds: [] } })
    expect(html).toContain('>Published</span>')
    expect(html).toContain('Unpublishing will take effect after saving.')
    expect(html).toContain('Rostered students can view and take this exam.')
  })

  it('distinguishes a new unsaved exam from a persisted draft', () => {
    const html = render({ savedValue: null })
    expect(html).toContain('>Not saved</span>')
    expect(html).toContain('This exam has not been saved.')
  })

  it('shows loading without clearing saved assignments or pretending the roster is empty', () => {
    const html = render({
      value: { ...defaultProps.value, graderIds: [instructorId] },
      graderOptions: [],
      graderStatus: 'loading',
    })
    expect(html).toContain('Loading graders…')
    expect(html).toContain('Existing assignments are retained.')
    expect(html).not.toContain('There are no eligible graders')
    expect(html).toMatch(/class="exam-settings-panel__save" disabled/)
  })

  it('shows an unavailable-roster error rather than treating it as an empty successful response', () => {
    const html = render({ graderOptions: [], graderStatus: 'error' })
    expect(html).toContain('Course graders could not be loaded.')
    expect(html).toContain('role="alert"')
    expect(html).not.toContain('There are no eligible graders')
    expect(html).toMatch(/class="exam-settings-panel__save" disabled/)
  })

  it('permits an explicitly empty selection when the loaded course has no eligible graders', () => {
    const html = render({ graderOptions: [] })
    expect(html).toContain('There are no eligible graders in this course.')
    expect(html).not.toMatch(/class="exam-settings-panel__save" disabled/)
  })

  it('retains unavailable assignments until the instructor explicitly removes them', () => {
    const html = render({ value: { ...defaultProps.value, graderIds: [instructorId] }, graderOptions: [] })
    expect(html).toContain('Unavailable grader')
    expect(html).toContain('uncheck to remove')
    expect(html).toContain('no longer available for this course')
    expect(html).toMatch(/class="exam-settings-panel__save" disabled/)
  })

  it('retains edited settings when the parent reports a failed save', () => {
    const html = render({
      value: { dueAtLocal: '2026-10-20T18:30', isPublished: true, graderIds: [instructorId] },
      error: 'The exam could not be saved. Your edits are still here.',
    })
    expect(html).toContain('value="2026-10-20T18:30"')
    expect(html).toContain('Test instructor')
    expect(html).toContain('The exam could not be saved. Your edits are still here.')
    expect(html).toContain('Publishing will take effect after saving.')
  })

  it('disables fields and shared save while saving, and disables a pristine save', () => {
    expect(render({ saving: true })).toContain('Saving…')
    expect(render({ saving: true })).toMatch(/class="exam-settings-panel__save" disabled/)
    expect(render({ dirty: false })).toMatch(/class="exam-settings-panel__save" disabled/)
  })

  it('blocks invalid due-date input and labels its error accessibly', () => {
    const html = render({ value: { ...defaultProps.value, dueAtLocal: '2026-02-30T18:30' } })
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('Choose a valid due date and time.')
    expect(html).toMatch(/class="exam-settings-panel__save" disabled/)
  })

  it('does not auto-save or auto-clear controlled values during rendering', () => {
    const onChange = vi.fn()
    const onSave = vi.fn()
    render({ onChange, onSave, graderOptions: [], graderStatus: 'error' })
    expect(onChange).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
  })
})
