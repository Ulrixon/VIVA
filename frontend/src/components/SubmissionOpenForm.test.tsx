import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SubmissionOpenForm from './SubmissionOpenForm'

describe('submission ID picker', () => {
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
})
