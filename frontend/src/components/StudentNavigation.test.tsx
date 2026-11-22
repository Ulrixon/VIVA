import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import StudentNavigation from './StudentNavigation'

const render = (path: string, grading?: boolean) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] },
  createElement(StudentNavigation, { grading })))

describe('student sidebar', () => {
  it('shows no grading link to a student who is not a TA', () => {
    const html = render('/student')
    expect(html).toContain('href="/student"')
    expect(html).not.toContain('/grader/submissions')
  })

  it('links a TA to their grading list, active on a submission too', () => {
    const html = render('/grader/submissions/21', true)
    expect(html).toContain('aria-label="Grading" title="Grading"')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/grader\/submissions"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  })
})
