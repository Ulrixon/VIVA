import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import InstructorNavigation from './InstructorNavigation'

describe('instructor sidebar destinations', () => {
  it('links the exam workflow and separate student upload page with correct active state', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/instructor/students'] },
      createElement(InstructorNavigation)))
    expect(html).toContain('href="/instructor"')
    expect(html).toContain('href="/instructor/students"')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/instructor\/students"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  })
  it('removes pending-operation navigation from keyboard activation', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(InstructorNavigation, { disabled: true })))
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2)
    expect(html.match(/tabindex="-1"/g)).toHaveLength(2)
  })
})
