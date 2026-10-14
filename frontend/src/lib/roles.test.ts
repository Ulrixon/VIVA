import { describe, expect, it } from 'vitest'
import { homePathFor, parseRole } from './roles'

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
