import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { administrationError, courseLabel, createAdministrationApi, parseAccount, parseAccounts, parseCourseStaff } from './administration'

const USER = '22222222-2222-4222-8222-222222222222'
const account = (overrides: Record<string, unknown> = {}) => ({
  user_id: USER, email: 'synthetic.user@vt.edu', full_name: null, role: 'student', is_active: true,
  created_at: '2026-11-22T10:00:00Z', ...overrides,
})
const member = (overrides: Record<string, unknown> = {}) => ({
  user_id: '11111111-1111-4111-8111-111111111111', email: 'synthetic.instructor@vt.edu', full_name: 'Fixture Instructor',
  course_role: 'instructor', is_active: true, ...overrides,
})
const staff = (overrides: Record<string, unknown> = {}) => ({
  course_id: '12', code: 'SYN 1', title: 'Synthetic', term: 'Fall 2026', section: '001', staff: [member()], ...overrides,
})

function fakeClient(reply: unknown) {
  return { get: vi.fn(async () => reply), putCoded: vi.fn(async () => reply), postCoded: vi.fn(async () => reply) }
}

describe('administration replies', () => {
  it('reads an account and refuses anything unexpected', () => {
    expect(parseAccount(account())).toMatchObject({ userId: USER, role: 'student', isActive: true })
    for (const bad of [account({ role: 'ta' }), account({ password: 'never' }), account({ is_active: 'yes' }), account({ created_at: 'today' })]) {
      expect(() => parseAccount(bad)).toThrow(ApiClientError)
    }
    expect(() => parseAccount(account(), '33333333-3333-4333-8333-333333333333')).toThrow(ApiClientError)
  })

  it('refuses duplicate accounts in a list', () => {
    expect(parseAccounts({ users: [account()], truncated: false }).users).toHaveLength(1)
    expect(() => parseAccounts({ users: [account(), account()], truncated: false })).toThrow(ApiClientError)
  })

  it('reads course staff only for the course asked about', () => {
    const result = parseCourseStaff(staff({ staff: [member(), member({ user_id: USER, email: 'synthetic.ta@vt.edu', course_role: 'ta' })] }), '12')
    expect(result.staff.map((item) => item.courseRole)).toEqual(['instructor', 'ta'])
    expect(courseLabel(result)).toBe('SYN 1 – Synthetic (Fall 2026, section 001)')
    expect(() => parseCourseStaff(staff(), '13')).toThrow(ApiClientError)
    expect(() => parseCourseStaff(staff({ staff: [member({ course_role: 'student' })] }), '12')).toThrow(ApiClientError)
  })
})

describe('administration requests', () => {
  it('sends role, activation, course and staff changes to their routes', async () => {
    const client = fakeClient(account())
    const api = createAdministrationApi(client)
    await api.updateRole(USER, 'instructor')
    expect(client.putCoded).toHaveBeenLastCalledWith('/UpdateUserRole', { user_id: USER, role: 'instructor' })
    await api.setActive(USER, false)
    expect(client.putCoded).toHaveBeenLastCalledWith('/DeactivateUser', { user_id: USER })
    await api.setActive(USER, true)
    expect(client.putCoded).toHaveBeenLastCalledWith('/ReactivateUser', { user_id: USER })

    const courses = fakeClient({ course_id: '40', code: 'SYN 1', title: 'Synthetic', term: 'Fall 2026', section: '001' })
    await createAdministrationApi(courses).createCourse({ code: ' SYN 1 ', title: 'Synthetic', term: 'Fall 2026', section: ' ' })
    expect(courses.postCoded).toHaveBeenCalledWith('/Courses', { code: 'SYN 1', title: 'Synthetic', term: 'Fall 2026', section: null })

    const staffClient = fakeClient(staff())
    const staffApi = createAdministrationApi(staffClient)
    await staffApi.readStaff('12')
    expect(staffClient.get).toHaveBeenCalledWith('/CourseStaff', undefined, { course_id: '12' })
    await staffApi.updateStaff('12', ' synthetic.ta@vt.edu ', 'ta', 'add')
    expect(staffClient.putCoded).toHaveBeenCalledWith('/UpdateCourseStaff',
      { course_id: '12', email: 'synthetic.ta@vt.edu', course_role: 'ta', action: 'add' })
    await expect(staffApi.readStaff('0')).rejects.toThrow(ApiClientError)
  })

  it('explains contract codes in plain language and keeps other messages', () => {
    expect(administrationError(new ApiClientError(404, 'generic', 'account_not_found'))).toContain('Ask them to sign up first')
    expect(administrationError(new ApiClientError(409, 'generic', 'last_instructor'))).toBe('A course must keep at least one instructor.')
    expect(administrationError(new ApiClientError(403, 'You do not have permission'))).toBe('You do not have permission')
    expect(administrationError(new Error('PRIVATE'))).not.toContain('PRIVATE')
  })
})
