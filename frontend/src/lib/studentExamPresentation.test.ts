import { describe, expect, it } from 'vitest'
import { studentExamDeadline, studentSubmissionLabel } from './studentExamPresentation'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'

describe('student-facing deadline and submission labels', () => {
  it('distinguishes no active submission from the uploaded state', () => {
    expect(studentSubmissionLabel(null)).toBe('Not submitted')
    expect(studentSubmissionLabel({ submission_id: '1', status: 'uploaded' })).toBe('Uploaded · awaiting processing')
  })
  it.each(STUDENT_SUBMISSION_STATES)('has a useful label for schema status %s', (status) => {
    expect(studentSubmissionLabel({ submission_id: '1', status })).toBeTruthy()
  })
  it('formats a nullable deadline without inventing one', () => {
    expect(studentExamDeadline(null)).toBe('No due date')
  })
  it('formats equivalent offset instants identically in a chosen timezone', () => {
    expect(studentExamDeadline('2026-11-01T19:00:00-05:00', 'America/New_York')).toBe(studentExamDeadline('2026-11-02T00:00:00Z', 'America/New_York'))
  })
})
