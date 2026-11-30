import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import StudentExamsPreview from './StudentExamsPreview'

describe('student My Exams sample review entry', () => {
  it('reuses the actual page, labels synthetic accounts and avoids live-auth implications', () => {
    const html = renderToStaticMarkup(createElement(StudentExamsPreview))
    expect(html).toContain('synthetic student preview')
    expect(html).toContain('My Exams')
    expect(html).toContain('How to submit an exam')
    expect(html).toContain('href="#/student/recording-demo"')
    expect(html).toContain('Synthetic Student A')
    expect(html).toContain('Synthetic Student B')
    expect(html).toContain('Loading your exams')
    expect(html).not.toContain('<form')
  })
  it('provides account/empty/error/retry/isolation scenarios', () => {
    const html = renderToStaticMarkup(createElement(StudentExamsPreview))
    expect(html).toContain('Sample student account')
    expect(html).toContain('Sample API behavior')
    expect(html).toContain('Fail once · retry succeeds')
    expect(html).toContain('another student response')
    expect(html).toContain('unpublished exam response')
    expect(html).toContain('Reset student preview')
  })
})
