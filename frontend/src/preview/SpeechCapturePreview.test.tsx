import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import SpeechCapturePreview from './SpeechCapturePreview'

describe('speech capture local review surface', () => {
  it('provides editable keyboard notes and a score without requiring browser speech', () => {
    const html = renderToStaticMarkup(createElement(SpeechCapturePreview))
    expect(html).toContain('Grading notes (keyboard fallback)')
    expect(html).toContain('<textarea')
    expect(html).toContain('Sample rubric score (0–5)')
    expect(html).toContain('Save sample grade')
    expect(html).not.toMatch(/<textarea[^>]*disabled/)
    expect(html).not.toMatch(/<input[^>]*type="number"[^>]*disabled/)
  })

  it('states privacy, manual insertion, missing grader integration and local-only saving', () => {
    const html = renderToStaticMarkup(createElement(SpeechCapturePreview))
    expect(html).toContain('Use synthetic speech')
    expect(html).toContain('production grader interface is not on main')
    expect(html).toContain('Recognition never executes grading commands')
    expect(html).toContain('Only finalized words can be inserted')
    expect(html).toContain('no API, authentication, student record, browser storage or database write')
    expect(html).not.toContain('Sample saved locally')
  })
})
