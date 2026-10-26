import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import StudentListUploadPreview from './StudentListUploadPreview'

describe('student-list mock review entry', () => {
  it('reuses the real control and clearly labels contract/Builder limitations', () => {
    const html = renderToStaticMarkup(createElement(StudentListUploadPreview))
    expect(html).toContain('mock-only exam setup preview')
    expect(html).toContain('not the real Exam Builder')
    expect(html).toContain('reviewed roster API contract')
    expect(html).toContain('Student list upload')
    expect(html).toContain('synthetic.existing@vt.edu')
    expect(html).toContain('synthetic.pending@vt.edu')
    expect(html).toContain('No mock request yet.')
  })
  it('offers synthetic samples, saved-exam switching and failure/recovery scenarios', () => {
    const html = renderToStaticMarkup(createElement(StudentListUploadPreview))
    expect(html).toContain('Valid sample CSV')
    expect(html).toContain('Invalid sample CSV')
    expect(html).toContain('Mock upload response')
    expect(html).toContain('403 · permission denied')
    expect(html).toContain('200 · partial row rejection')
    expect(html).toContain('422 · malformed request rejected')
    expect(html).toContain('Reload mock roster')
    expect(html).toContain('Network · outcome unknown')
    expect(html).toContain('Unsaved exam')
    expect(html).toContain('Reset mock preview')
  })
})
