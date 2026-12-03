import { describe, expect, it } from 'vitest'
import { demoRoleFromPath, readDemoAccounts } from './demoLogin'

describe('demoRoleFromPath', () => {
  it.each([['/demo/instructor', 'instructor'], ['/demo/ta', 'ta'], ['/demo/student/', 'student']])('%s -> %s', (path, role) => {
    expect(demoRoleFromPath(path)).toBe(role)
  })
  it.each(['/demo', '/demo/', '/demo/admin', '/demo/Instructor'])('%s is an unknown demo link', (path) => {
    expect(demoRoleFromPath(path)).toBe('unknown')
  })
  it.each(['/', '/student', '/instructor/demo', '/demo/ta/extra', '/demonstration'])('%s is not a demo link', (path) => {
    expect(demoRoleFromPath(path)).toBeNull()
  })
})

describe('readDemoAccounts', () => {
  const full = {
    VITE_DEMO_LOGIN: 'true',
    VITE_DEMO_INSTRUCTOR_EMAIL: ' teach@example.test ', VITE_DEMO_INSTRUCTOR_PASSWORD: 'p1',
    VITE_DEMO_TA_EMAIL: 'ta@example.test', VITE_DEMO_TA_PASSWORD: 'p2',
    VITE_DEMO_STUDENT_EMAIL: 'learn@example.test', VITE_DEMO_STUDENT_PASSWORD: 'p3',
  }
  it('reads every role when the flag is on', () => {
    expect(readDemoAccounts(full)).toEqual({
      instructor: { email: 'teach@example.test', password: 'p1' },
      ta: { email: 'ta@example.test', password: 'p2' },
      student: { email: 'learn@example.test', password: 'p3' },
    })
  })
  it.each([undefined, 'false', 'TRUE', true])('is empty when the flag is %s', (flag) => {
    expect(readDemoAccounts({ ...full, VITE_DEMO_LOGIN: flag as string })).toEqual({})
  })
  it('leaves out a role without an email or a password', () => {
    expect(Object.keys(readDemoAccounts({ ...full, VITE_DEMO_TA_PASSWORD: '', VITE_DEMO_STUDENT_EMAIL: ' ' }))).toEqual(['instructor'])
  })
})
