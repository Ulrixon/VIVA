import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import RequireRole from './RequireRole'
import type { Role } from '../lib/roles'

// Static rendering never runs effects, so the real <Navigate> would render
// nothing. Swap it for a marker that shows where it would redirect.
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router')>()),
  Navigate: ({ to }: { to: string }) => <output>redirect:{to}</output>,
}))

function renderAt(path: string, role: Role) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<RequireRole allow="student" role={role} />}>
          <Route path="/student" element={<h1>Student home</h1>} />
        </Route>
        <Route element={<RequireRole allow="instructor" role={role} />}>
          <Route path="/instructor" element={<h1>Instructor home</h1>} />
        </Route>
        <Route element={<RequireRole allow="admin" role={role} />}>
          <Route path="/admin" element={<h1>Admin home</h1>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireRole', () => {
  it.each([
    ['/student', 'student', 'Student home'],
    ['/instructor', 'instructor', 'Instructor home'],
    ['/admin', 'admin', 'Admin home'],
  ] as const)('shows %s to %s', (path, role, heading) => {
    expect(renderAt(path, role)).toBe(`<h1>${heading}</h1>`)
  })

  it('redirects a student who opens an instructor URL', () => {
    const html = renderAt('/instructor', 'student')
    expect(html).toBe('<output>redirect:/student</output>')
    expect(html).not.toContain('Instructor home')
  })

  it.each([
    ['/admin', 'student', '/student'],
    ['/student', 'instructor', '/instructor'],
    ['/admin', 'instructor', '/instructor'],
    ['/student', 'admin', '/admin'],
    ['/instructor', 'admin', '/admin'],
  ] as const)('redirects %s for %s to %s', (path, role, home) => {
    expect(renderAt(path, role)).toBe(`<output>redirect:${home}</output>`)
  })
})
