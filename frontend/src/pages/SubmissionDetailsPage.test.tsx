import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
vi.mock('../lib/supabase', () => ({ supabase: { auth: { getSession: vi.fn() } } }))
import SubmissionDetailsPage, { SubmissionOpenForm } from './SubmissionDetailsPage'

describe('submission navigation boundary', () => {
  it('provides a labelled numeric submission picker rather than invented student data', () => {
    const onOpen = vi.fn()
    const html = renderToStaticMarkup(createElement(SubmissionOpenForm, { onOpen }))
    expect(html).toContain('Submission ID')
    expect(html).toContain('inputMode="numeric"')
    expect(html).toContain('Open submission')
    expect(onOpen).not.toHaveBeenCalled()
  })
  it('locks submission switching during an existing instructor write', () => {
    const html = renderToStaticMarkup(createElement(SubmissionOpenForm, { onOpen: vi.fn(), disabled: true }))
    expect(html.match(/disabled=""/g)).toHaveLength(2)
  })
  it('opens with no student request or fabricated video until an ID is selected', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SubmissionDetailsPage, {
      actorId: '11111111-1111-4111-8111-111111111111', basePath: '/instructor/submissions',
    })))
    expect(html).toContain('Open a submission')
    expect(html).toContain('Class-list navigation is a separate feature')
    expect(html).not.toContain('<video')
  })
  it('rejects invalid path IDs without instantiating a player', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SubmissionDetailsPage, {
      actorId: '11111111-1111-4111-8111-111111111111', basePath: '/grader/submissions', submissionId: '21invalid',
    })))
    expect(html).toContain('This submission ID is invalid')
    expect(html).toContain('href="/grader/submissions"')
    expect(html).not.toContain('<video')
  })
})
