import type { SupabaseClient } from '@supabase/supabase-js'
import type { CourseOption } from './examBuilder'

export const COURSES_UNAVAILABLE = 'Your courses could not be loaded. Try again.'
// ::text keeps BIGINT ids exact instead of JSON numbers.
export const INSTRUCTOR_COURSES_SELECT = 'course:courses(id::text,code,title,term,section)'

const ID = /^[1-9][0-9]{0,18}$/

function courseOption(row: unknown): CourseOption | null {
  if (typeof row !== 'object' || row === null) return null
  const course = (row as { course?: unknown }).course
  if (typeof course !== 'object' || course === null) return null
  const { id, code, title, term, section } = course as Record<string, unknown>
  if (typeof id !== 'string' || !ID.test(id) || typeof code !== 'string' || typeof title !== 'string' ||
      typeof term !== 'string' || typeof section !== 'string') return null
  return { id, label: `${code} – ${title} (${term}, section ${section})` }
}

/** Validates the enrollment rows; one malformed row fails the whole list rather than hiding a course. */
export function parseInstructorCourses(result: { data: unknown; error: unknown }): CourseOption[] {
  if (result.error || !Array.isArray(result.data)) throw new Error(COURSES_UNAVAILABLE)
  const courses: CourseOption[] = []
  for (const row of result.data) {
    const option = courseOption(row)
    if (!option) throw new Error(COURSES_UNAVAILABLE)
    if (!courses.some((course) => course.id === option.id)) courses.push(option)
  }
  return courses.sort((a, b) => a.label.localeCompare(b.label, 'en-US'))
}

async function loadCourses(client: SupabaseClient, userId: string, courseRole: 'instructor' | 'ta' | 'student', signal: AbortSignal): Promise<CourseOption[]> {
  let result: { data: unknown; error: unknown }
  try {
    result = await client.from('enrollments').select(INSTRUCTOR_COURSES_SELECT)
      .eq('user_id', userId).eq('course_role', courseRole).abortSignal(signal)
  } catch {
    signal.throwIfAborted()
    throw new Error(COURSES_UNAVAILABLE)
  }
  signal.throwIfAborted()
  return parseInstructorCourses(result)
}

/**
 * Courses where the signed-in user is enrolled as instructor. RLS
 * (enrollments_select_self, courses_select_enrolled) limits rows to the
 * caller's own enrollments; the user_id filter only narrows that further.
 * The server must still check the course role when the exam is created.
 */
export function loadInstructorCourses(client: SupabaseClient, userId: string, signal: AbortSignal): Promise<CourseOption[]> {
  return loadCourses(client, userId, 'instructor', signal)
}

/**
 * Courses where the signed-in user is a TA. TA is a course role, not an
 * account role, so any account may have some. GET /exams then lists only
 * the exams the TA is assigned to grade (exam_graders).
 */
export function loadTaCourses(client: SupabaseClient, userId: string, signal: AbortSignal): Promise<CourseOption[]> {
  return loadCourses(client, userId, 'ta', signal)
}

/** Courses where the signed-in user is a student (used to pick a TA's start page). */
export function loadStudentCourses(client: SupabaseClient, userId: string, signal: AbortSignal): Promise<CourseOption[]> {
  return loadCourses(client, userId, 'student', signal)
}
