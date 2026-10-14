import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ExamSettingsPreview from './ExamSettingsPreview'

vi.mock('../lib/supabase', () => { throw new Error('The mock component preview must not import Supabase.') })
vi.mock('../lib/examSettingsApi', () => { throw new Error('The mock component preview must not import the real API adapter.') })

describe('dedicated exam settings preview', () => {
  it('labels mock data and reuses the real panel, not an invented Builder', () => {
    const html = renderToStaticMarkup(createElement(ExamSettingsPreview))
    expect(html).toContain('Component preview · mock data only')
    expect(html).toContain('data-node-id="10:149"')
    expect(html).toContain('Exam Settings &amp; Publish')
    expect(html).toContain('This is not the Exam Builder')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('type="password"')
    expect(html).not.toContain('Sign in')
  })

  it('provides discoverable scenario, roster, failure, and reset controls', () => {
    const html = renderToStaticMarkup(createElement(ExamSettingsPreview))
    expect(html).toContain('Saved exam scenario')
    expect(html).toContain('New, unsaved')
    expect(html).toContain('Grader roster state')
    expect(html).toContain('Load failed')
    expect(html).toContain('Simulate save failure')
    expect(html).toContain('Reset preview')
    expect(html).toContain('Preview Instructor')
    expect(html).toContain('Preview TA One')
    expect(html).toContain('Preview TA Two')
  })

  it('clearly distinguishes functional fidelity and mock revisions from production acceptance', () => {
    const html = renderToStaticMarkup(createElement(ExamSettingsPreview))
    expect(html).toContain('Functional adaptation, not pixel-perfect.')
    expect(html).toContain('Inter falls back to the system sans-serif')
    expect(html).toContain('intentionally omitted')
    expect(html).toContain('node-id=10-149')
    expect(html).toContain('No mock save yet.')
    expect(html).toContain('never sent to the proposed API')
    expect(html).toContain('not exam creation')
    expect(html).toContain('Reloading the browser resets everything.')
  })

  it('renders without network/authentication side effects', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    try {
      renderToStaticMarkup(createElement(ExamSettingsPreview))
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
