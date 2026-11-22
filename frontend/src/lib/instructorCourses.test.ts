import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { COURSES_UNAVAILABLE, INSTRUCTOR_COURSES_SELECT, loadInstructorCourses, loadStudentCourses, loadTaCourses, parseInstructorCourses } from './instructorCourses'

const row = (id: string, code: string) => ({ course: { id, code, title: 'Synthetic course', term: 'Fall 2026', section: '001' } })

function fakeClient(result: { data: unknown; error: unknown }) {
  const calls: unknown[][] = []
  const builder = {
    select: vi.fn((...args: unknown[]) => { calls.push(['select', ...args]); return builder }),
    eq: vi.fn((...args: unknown[]) => { calls.push(['eq', ...args]); return builder }),
    abortSignal: vi.fn(async () => result),
  }
  const client = { from: vi.fn((table: string) => { calls.push(['from', table]); return builder }) }
  return { client: client as unknown as SupabaseClient, calls }
}

describe('instructor course list', () => {
  it('queries only the caller\'s instructor enrollments, with BIGINT ids as text', async () => {
    const { client, calls } = fakeClient({ data: [row('2', 'CS 4520')], error: null })
    const courses = await loadInstructorCourses(client, 'user-1', new AbortController().signal)
    expect(calls).toEqual([
      ['from', 'enrollments'], ['select', INSTRUCTOR_COURSES_SELECT],
      ['eq', 'user_id', 'user-1'], ['eq', 'course_role', 'instructor'],
    ])
    expect(INSTRUCTOR_COURSES_SELECT).toContain('id::text')
    expect(courses).toEqual([{ id: '2', label: 'CS 4520 – Synthetic course (Fall 2026, section 001)' }])
  })

  it('lists TA courses from the caller\'s TA enrollments only', async () => {
    const { client, calls } = fakeClient({ data: [row('3', 'CS 5934')], error: null })
    const courses = await loadTaCourses(client, 'user-1', new AbortController().signal)
    expect(calls).toEqual([
      ['from', 'enrollments'], ['select', INSTRUCTOR_COURSES_SELECT],
      ['eq', 'user_id', 'user-1'], ['eq', 'course_role', 'ta'],
    ])
    expect(courses.map((course) => course.id)).toEqual(['3'])
  })

  it('lists student courses from the caller\'s student enrollments only', async () => {
    const { client, calls } = fakeClient({ data: [], error: null })
    expect(await loadStudentCourses(client, 'user-1', new AbortController().signal)).toEqual([])
    expect(calls.at(-1)).toEqual(['eq', 'course_role', 'student'])
  })

  it('sorts courses by label and removes duplicates', () => {
    const courses = parseInstructorCourses({ data: [row('5', 'MATH 2114'), row('2', 'CS 4520'), row('2', 'CS 4520')], error: null })
    expect(courses.map((course) => course.id)).toEqual(['2', '5'])
  })

  it('returns an empty list for an instructor with no courses', () => {
    expect(parseInstructorCourses({ data: [], error: null })).toEqual([])
  })

  it.each([
    ['a query error', { data: null, error: { message: 'PRIVATE' } }],
    ['a numeric id', { data: [{ course: { ...row('2', 'CS').course, id: 2 } }], error: null }],
    ['a missing course', { data: [{ course: null }], error: null }],
    ['a non-array', { data: {}, error: null }],
  ])('fails the whole list on %s instead of hiding a course', (_name, result) => {
    expect(() => parseInstructorCourses(result)).toThrow(COURSES_UNAVAILABLE)
  })

  it('reports cancellation instead of a load error', async () => {
    const { client } = fakeClient({ data: [], error: null })
    const controller = new AbortController()
    controller.abort()
    await expect(loadInstructorCourses(client, 'user-1', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
