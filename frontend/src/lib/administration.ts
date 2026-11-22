import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedUploadClient } from './authenticatedApiClient'

/** Accounts, courses and course staff (docs/api/administration-contract.md). */
export type AccountRole = 'student' | 'instructor' | 'admin'
export interface Account {
  readonly userId: string
  readonly email: string
  readonly fullName: string | null
  readonly role: AccountRole
  readonly isActive: boolean
  readonly createdAt: string
}
export interface Course {
  readonly courseId: string
  readonly code: string
  readonly title: string
  readonly term: string
  readonly section: string
}
export interface Person { readonly userId: string; readonly email: string; readonly fullName: string | null }
export interface AdminCourse extends Course { readonly instructors: readonly Person[] }
export type StaffRole = 'instructor' | 'ta'
export interface StaffMember extends Person { readonly courseRole: StaffRole; readonly isActive: boolean }
export interface CourseStaff extends Course { readonly staff: readonly StaffMember[] }
export interface NewCourse { readonly code: string; readonly title: string; readonly term: string; readonly section: string }

export interface AdministrationApi {
  listUsers(signal?: AbortSignal): Promise<{ users: readonly Account[]; truncated: boolean }>
  updateRole(userId: string, role: AccountRole): Promise<Account>
  setActive(userId: string, active: boolean): Promise<Account>
  listCourses(signal?: AbortSignal): Promise<{ courses: readonly AdminCourse[]; truncated: boolean }>
  createCourse(course: NewCourse): Promise<Course>
  readStaff(courseId: string, signal?: AbortSignal): Promise<CourseStaff>
  updateStaff(courseId: string, email: string, courseRole: StaffRole, action: 'add' | 'remove'): Promise<CourseStaff>
}

const ID = /^[1-9][0-9]{0,18}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const UTC_SECONDS = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/
const MAX_ROWS = 1000
const ROLES: readonly string[] = ['student', 'instructor', 'admin']

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
const exact = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => key in value)
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const name = (value: unknown): value is string | null => value === null || text(value, 255)

function invalid(): never {
  throw new ApiClientError(503, 'The response could not be verified. Reload and try again.')
}

function person(value: unknown): Person {
  if (!record(value) || typeof value.user_id !== 'string' || !UUID.test(value.user_id) || !text(value.email, 320) || !name(value.full_name)) return invalid()
  return { userId: value.user_id, email: value.email, fullName: value.full_name }
}

export function parseAccount(value: unknown, userId?: string): Account {
  if (!record(value) || !exact(value, ['user_id', 'email', 'full_name', 'role', 'is_active', 'created_at']) ||
      typeof value.role !== 'string' || !ROLES.includes(value.role) || typeof value.is_active !== 'boolean' ||
      typeof value.created_at !== 'string' || !UTC_SECONDS.test(value.created_at)) return invalid()
  const base = person(value)
  if (userId !== undefined && base.userId !== userId) return invalid()
  return { ...base, role: value.role as AccountRole, isActive: value.is_active, createdAt: value.created_at }
}

function courseFields(value: Record<string, unknown>): Course {
  if (typeof value.course_id !== 'string' || !ID.test(value.course_id) || !text(value.code, 40) || !text(value.title, 255) ||
      !text(value.term, 40) || !text(value.section, 20)) return invalid()
  return { courseId: value.course_id, code: value.code, title: value.title, term: value.term, section: value.section }
}

export function parseCourse(value: unknown): Course {
  if (!record(value) || !exact(value, ['course_id', 'code', 'title', 'term', 'section'])) return invalid()
  return courseFields(value)
}

export function parseCourseStaff(value: unknown, courseId: string): CourseStaff {
  if (!record(value) || !exact(value, ['course_id', 'code', 'title', 'term', 'section', 'staff']) ||
      !Array.isArray(value.staff) || value.staff.length > MAX_ROWS) return invalid()
  const course = courseFields(value)
  const staff = value.staff.map((item): StaffMember => {
    if (!record(item) || !exact(item, ['user_id', 'email', 'full_name', 'course_role', 'is_active']) ||
        (item.course_role !== 'instructor' && item.course_role !== 'ta') || typeof item.is_active !== 'boolean') return invalid()
    return { ...person(item), courseRole: item.course_role, isActive: item.is_active }
  })
  if (course.courseId !== courseId || new Set(staff.map((member) => member.userId)).size !== staff.length) return invalid()
  return { ...course, staff }
}

export function parseAccounts(value: unknown) {
  if (!record(value) || !exact(value, ['users', 'truncated']) || !Array.isArray(value.users) || value.users.length > MAX_ROWS ||
      typeof value.truncated !== 'boolean') return invalid()
  const users = value.users.map((item) => parseAccount(item))
  if (new Set(users.map((user) => user.userId)).size !== users.length) return invalid()
  return { users, truncated: value.truncated }
}

export function parseAdminCourses(value: unknown) {
  if (!record(value) || !exact(value, ['courses', 'truncated']) || !Array.isArray(value.courses) || value.courses.length > MAX_ROWS ||
      typeof value.truncated !== 'boolean') return invalid()
  const courses = value.courses.map((item): AdminCourse => {
    if (!record(item) || !exact(item, ['course_id', 'code', 'title', 'term', 'section', 'instructors']) ||
        !Array.isArray(item.instructors) || item.instructors.length > MAX_ROWS) return invalid()
    return { ...courseFields(item), instructors: item.instructors.map(person) }
  })
  return { courses, truncated: value.truncated }
}

export function courseLabel(course: Course): string {
  return `${course.code} – ${course.title} (${course.term}, section ${course.section})`
}

// Plain-language messages for the API's contract codes; anything else keeps the client's own message.
const MESSAGES: Readonly<Record<string, string>> = {
  own_account: 'You cannot change your own account.',
  change_incomplete: 'The change did not finish. Try it again.',
  user_not_found: 'This account no longer exists. Reload the list.',
  course_not_found: 'This course no longer exists. Reload the list.',
  account_not_found: 'No active VIVA account uses this email. Ask them to sign up first, then try again.',
  staff_not_found: 'This person is not on the course staff. Reload the list.',
  course_exists: 'A course with this code, term and section already exists.',
  enrolled_as_student: 'This person is a student in this course, so they cannot be on its staff.',
  already_instructor: 'This person is already an instructor of this course.',
  needs_instructor_account: 'A co-instructor needs the instructor account role. An admin can change it under Users.',
  last_instructor: 'A course must keep at least one instructor.',
}

export function administrationError(error: unknown, fallback = 'The change was not saved. Try again later.'): string {
  if (error instanceof ApiClientError) return (error.code && MESSAGES[error.code]) || error.message
  return fallback
}

export function createAdministrationApi(client: Pick<AuthenticatedUploadClient, 'get' | 'putCoded' | 'postCoded'>): AdministrationApi {
  return {
    listUsers: async (signal) => parseAccounts(await client.get('/Users', signal)),
    updateRole: async (userId, role) => parseAccount(await client.putCoded('/UpdateUserRole', { user_id: userId, role }), userId),
    setActive: async (userId, active) =>
      parseAccount(await client.putCoded(active ? '/ReactivateUser' : '/DeactivateUser', { user_id: userId }), userId),
    listCourses: async (signal) => parseAdminCourses(await client.get('/Courses', signal)),
    createCourse: async (course) => parseCourse(await client.postCoded('/Courses', {
      code: course.code.trim(), title: course.title.trim(), term: course.term.trim(), section: course.section.trim() || null,
    })),
    readStaff: async (courseId, signal) => {
      if (!ID.test(courseId)) return invalid()
      return parseCourseStaff(await client.get('/CourseStaff', signal, { course_id: courseId }), courseId)
    },
    updateStaff: async (courseId, email, courseRole, action) => {
      if (!ID.test(courseId)) return invalid()
      return parseCourseStaff(await client.putCoded('/UpdateCourseStaff', {
        course_id: courseId, email: email.trim(), course_role: courseRole, action,
      }), courseId)
    },
  }
}
