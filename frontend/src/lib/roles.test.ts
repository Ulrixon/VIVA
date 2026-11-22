import { describe, expect, it } from 'vitest'
import { homePathFor, parseRole, startPathFor } from './roles'

describe('parseRole', () => {
  it.each(['student', 'instructor', 'admin'] as const)('accepts %s', (role) => {
    expect(parseRole(role)).toBe(role)
  })

  // Matches the backend: a missing claim means student.
  it.each([undefined, null, ''])('treats a missing role (%j) as student', (value) => {
    expect(parseRole(value)).toBe('student')
  })

  it.each(['ta', 'Admin', 'teacher', ' student', 1, {}])('rejects %j', (value) => {
    expect(parseRole(value)).toBeNull()
  })
})

describe('homePathFor', () => {
  it('sends each role to its own home', () => {
    expect(homePathFor('student')).toBe('/student')
    expect(homePathFor('instructor')).toBe('/instructor')
    expect(homePathFor('admin')).toBe('/admin')
  })
})

describe('startPathFor', () => {
  it('starts a TA who takes no course on Grading', () => {
    expect(startPathFor('student', { ta: true, student: false })).toBe('/grader/submissions')
  })
  it('keeps My Exams for a TA who is also a student elsewhere, and for plain students', () => {
    expect(startPathFor('student', { ta: true, student: true })).toBe('/student')
    expect(startPathFor('student', { ta: false, student: false })).toBe('/student')
    expect(startPathFor('student', null)).toBe('/student')
  })
  it('keeps the account home for instructors and admins', () => {
    expect(startPathFor('instructor', { ta: true, student: false })).toBe('/instructor')
    expect(startPathFor('admin', null)).toBe('/admin')
  })
})
