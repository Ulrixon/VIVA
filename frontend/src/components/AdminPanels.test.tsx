import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Account, AdminCourse, StaffMember } from '../lib/administration'
import AdminNavigation from './AdminNavigation'
import { CourseList } from './AdminCoursesPanel'
import { UsersTable } from './AdminUsersPanel'
import { StaffList } from './CourseStaffPanel'

const ADMIN = '11111111-1111-4111-8111-111111111111'
const user = (overrides: Partial<Account>): Account => ({
  userId: '22222222-2222-4222-8222-222222222222', email: 'synthetic.user@vt.edu', fullName: null, role: 'student',
  isActive: true, createdAt: '2026-11-22T10:00:00Z', ...overrides,
})
const staffMember = (overrides: Partial<StaffMember>): StaffMember => ({
  userId: ADMIN, email: 'synthetic.instructor@vt.edu', fullName: 'Fixture Instructor', courseRole: 'instructor', isActive: true, ...overrides,
})

describe('users table', () => {
  const render = (users: Account[]) => renderToStaticMarkup(<UsersTable users={users} actorId={ADMIN} pending={null} onRole={vi.fn()} onActive={vi.fn()} />)

  it('locks the admin\'s own row and offers deactivation for others', () => {
    const html = render([user({ userId: ADMIN, email: 'synthetic.admin@vt.edu', role: 'admin' }), user({})])
    expect(html).toContain('synthetic.admin@vt.edu (you)')
    expect(html).toMatch(/aria-label="Account role for synthetic.admin@vt.edu"[^>]*disabled=""/)
    expect(html).not.toMatch(/aria-label="Account role for synthetic.user@vt.edu"[^>]*disabled=""/)
    expect(html.match(/>Deactivate</g)).toHaveLength(1)
    expect(html).toContain('aria-label="Deactivate synthetic.user@vt.edu"')
  })

  it('offers reactivation for a deactivated account', () => {
    const html = render([user({ isActive: false })])
    expect(html).toContain('Deactivated')
    expect(html).toContain('aria-label="Reactivate synthetic.user@vt.edu"')
  })

  it('says when nothing matches', () => {
    expect(render([])).toContain('No accounts match.')
  })
})

describe('staff list', () => {
  const ta = staffMember({ userId: '22222222-2222-4222-8222-222222222222', email: 'synthetic.ta@vt.edu', fullName: null, courseRole: 'ta' })

  it('lets a course instructor remove TAs but not instructors', () => {
    const html = renderToStaticMarkup(<StaffList staff={[staffMember({}), ta]} manageRole="ta" onRemove={vi.fn()} />)
    expect(html).toContain('aria-label="Remove synthetic.ta@vt.edu"')
    expect(html).not.toContain('aria-label="Remove Fixture Instructor"')
  })

  it('never offers to remove a course\'s last instructor', () => {
    const one = renderToStaticMarkup(<StaffList staff={[staffMember({})]} manageRole="instructor" onRemove={vi.fn()} />)
    expect(one).not.toContain('>Remove<')
    const two = renderToStaticMarkup(<StaffList staff={[staffMember({}), staffMember({ userId: '33333333-3333-4333-8333-333333333333', email: 'synthetic.co@vt.edu', fullName: null })]}
      manageRole="instructor" onRemove={vi.fn()} />)
    expect(two.match(/>Remove</g)).toHaveLength(2)
  })
})

describe('admin courses and navigation', () => {
  it('lists courses with their instructors', () => {
    const course: AdminCourse = { courseId: '12', code: 'SYN 1', title: 'Synthetic', term: 'Fall 2026', section: '001',
      instructors: [{ userId: ADMIN, email: 'synthetic.instructor@vt.edu', fullName: 'Fixture Instructor' }] }
    const html = renderToStaticMarkup(<CourseList courses={[course, { ...course, courseId: '13', instructors: [] }]} selected="12" onSelect={vi.fn()} />)
    expect(html).toContain('SYN 1 – Synthetic (Fall 2026, section 001)')
    expect(html).toContain('Fixture Instructor')
    expect(html).toContain('No instructor')
    expect(html).toContain('aria-pressed="true"')
  })

  it('links Users and Courses, with one current page', () => {
    const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/admin/courses']}><AdminNavigation /></MemoryRouter>)
    expect(html).toContain('href="/admin"')
    expect(html).toMatch(/aria-current="page"[^>]*href="\/admin\/courses"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  })
})
