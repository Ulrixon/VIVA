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
    expect(html).toContain('href="/instructor/submissions"')
    expect(html).toContain('href="/instructor/courses"')
    expect(html).toContain('href="/instructor/dashboard"')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/instructor\/students"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  })
  it('removes pending-operation navigation from keyboard activation', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(InstructorNavigation, { disabled: true })))
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(5)
    expect(html.match(/tabindex="-1"/g)).toHaveLength(5)
  })
  it('keeps a vertical layout, compact visible labels and full accessible link names at every width', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(InstructorNavigation)))
    expect(html).toContain('<ul class="flex flex-col gap-1">')
    expect(html).not.toContain('flex-wrap')
    expect(html).toContain('aria-label="Exams" title="Exams"')
    expect(html).toContain('aria-label="Student List Upload" title="Student List Upload"')
    expect(html).toContain('<span class="md:hidden" aria-hidden="true">Students</span>')
    expect(html).toContain('<span class="hidden md:inline" aria-hidden="true">Student List Upload</span>')
    expect(html.match(/<svg aria-hidden="true" focusable="false"/g)).toHaveLength(5)
    expect(html).toContain('aria-label="Courses" title="Courses"')
    expect(html).not.toContain('<img')
    expect(html).toContain('min-h-14')
    expect(html).toContain('focus-visible:outline-sky-700')
  })
  it.each(['/instructor', '/instructor/students', '/instructor/students?setup_exam=42'])(
    'retains exactly one current destination at%s', (path) => {
      const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(InstructorNavigation)))
      expect(html.match(/aria-current="page"/g)).toHaveLength(1)
      const target = path.startsWith('/instructor/students') ? '/instructor/students' : '/instructor'
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*href="${target}"`))
      expect(html).not.toContain('aria-disabled="true"')
      expect(html).not.toContain('tabindex="-1"')
    },
  )
  it.each(['/instructor/submissions', '/instructor/submissions/21'])(
    'keeps the submission destination active at%s', (path) => {
      const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(InstructorNavigation)))
      expect(html.match(/aria-current="page"/g)).toHaveLength(1)
      expect(html).toMatch(/aria-current="page"[^>]*href="\/instructor\/submissions"/)
    },
  )
  it('links the class dashboard (task 17.3) and marks it current there', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/instructor/dashboard?exam=7'] }, createElement(InstructorNavigation)))
    expect(html).toContain('aria-label="Dashboard" title="Dashboard"')
    expect(html).toContain('<span class="md:hidden" aria-hidden="true">Stats</span>')
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).toMatch(/aria-current="page"[^>]*href="\/instructor\/dashboard"/)
  })
  it('adds Grading only for an instructor who is a TA elsewhere', () => {
    const plain = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(InstructorNavigation)))
    expect(plain).not.toContain('/grader/submissions')
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/grader/submissions/21'] },
      createElement(InstructorNavigation, { grading: true })))
    expect(html).toContain('aria-label="Grading (TA)" title="Grading (TA)"')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/grader\/submissions"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  })
})
