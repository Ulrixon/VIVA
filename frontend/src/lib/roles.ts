// Account roles from the Supabase app_metadata.role claim. TA is not an
// account role; it is a per-course role in enrollments.
export type Role = 'student' | 'instructor' | 'admin'

const HOME_PATHS: Record<Role, string> = {
  student: '/student',
  instructor: '/instructor',
  admin: '/admin',
}

// The claim comes from the session token, so check it before trusting it.
// A missing role means student, as in the backend: signup only sets the role
// in public.users, not app_metadata. Returns null for an unknown role.
export function parseRole(value: unknown): Role | null {
  if (value === undefined || value === null || value === '') return 'student'
  if (value === 'student' || value === 'instructor' || value === 'admin') {
    return value
  }
  return null
}

export function homePathFor(role: Role): string {
  return HOME_PATHS[role]
}

/**
 * Start page once the account's course roles are known. A student account
 * that is a TA but takes no course starts on Grading, not an empty My Exams.
 */
export function startPathFor(role: Role, courseRoles: { ta: boolean; student: boolean } | null): string {
  return role === 'student' && courseRoles?.ta && !courseRoles.student ? '/grader/submissions' : homePathFor(role)
}
