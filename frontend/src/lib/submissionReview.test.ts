import { describe, expect, it } from 'vitest'
import { buildSubmissionReviewRows, filterSubmissionReviewRows, parseSubmissionReviewFilter, submissionReviewCounts, submissionStatusCounts,
  validateReviewExams } from './submissionReview'
import type { ReviewExam, ReviewSubmission, SubmissionReviewRoster } from './submissionReview'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const examId = '9007199254740993'
const roster = (): SubmissionReviewRoster => ({ examId, students: [
  { studentId: a, fullName: 'Synthetic Amber', email: 'synthetic.amber@vt.edu' },
  { studentId: b, fullName: 'Synthetic Blake', email: 'synthetic.blake@vt.edu' },
], submissions: [{ submissionId: '21', studentId: a, status: 'uploaded', errorMessage: null, uploadedAt: '2026-11-02T12:00:00Z', durationMs: 24000, hasReport: true }] })

describe('instructor roster and active-submission reconciliation', () => {
  it('matches by student ID independent of input order or email spelling and preserves true missing work', () => {
    const value = roster()
    const rows = buildSubmissionReviewRows({ ...value, students: [...value.students].reverse() }, examId)
    expect(rows.map((row) => row.studentId)).toEqual([a, b])
    expect(rows[0].submission?.submissionId).toBe('21')
    expect(rows[1].submission).toBeNull()
    expect(submissionReviewCounts(rows)).toEqual({ total: 2, submitted: 1, notSubmitted: 1, needsAttention: 0 })
    expect(Object.isFrozen(rows)).toBe(true)
    expect(Object.isFrozen(rows[0])).toBe(true)
  })
  it('uses canonical UUID identity rather than treating differently cased IDs as missing', () => {
    const value = roster(), submission = value.submissions[0]
    const rows = buildSubmissionReviewRows({ ...value, submissions: [{ ...submission, studentId: a.toUpperCase() }] }, examId)
    expect(rows[0].submission?.submissionId).toBe('21')
  })
  it.each(STUDENT_SUBMISSION_STATES)('counts an active %s response as received instead of missing', (status) => {
    const value = roster()
    const rows = buildSubmissionReviewRows({ ...value, submissions: [{ ...value.submissions[0], status }] }, examId)
    expect(submissionReviewCounts(rows)).toMatchObject({ submitted: 1, notSubmitted: 1, needsAttention: status === 'error' ? 1 : 0 })
  })
  it('returns an honest empty roster only after a valid complete empty snapshot', () => {
    expect(buildSubmissionReviewRows({ examId, students: [], submissions: [] }, examId)).toEqual([])
  })
  it('does not retain unexpected signed links, comments or raw API fields', () => {
    const value = roster()
    const raw = { ...value.submissions[0], signedUrl: 'PRIVATE', final_comment: 'PRIVATE', objectKey: 'PRIVATE' }
    const rows = buildSubmissionReviewRows({ ...value, submissions: [raw] }, examId)
    expect(JSON.stringify(rows)).not.toContain('PRIVATE')
  })
  it.each([
    { examId: '42' }, { students: undefined }, { submissions: undefined }, { students: null }, { submissions: null },
    { students: [roster().students[0], roster().students[0]] },
    { submissions: [roster().submissions[0], roster().submissions[0]] },
    { submissions: [{ ...roster().submissions[0], studentId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }] },
    { submissions: [{ ...roster().submissions[0], submissionId: '0' }] },
    { submissions: [{ ...roster().submissions[0], status: 'not_submitted' }] },
    { submissions: [{ ...roster().submissions[0], uploadedAt: '2026-02-30T12:00:00Z' }] },
    { submissions: [{ ...roster().submissions[0], uploadedAt: null }] },
    { submissions: [{ ...roster().submissions[0], durationMs: -1 }] },
    { submissions: [{ ...roster().submissions[0], hasReport: 'true' }] },
    { submissions: [{ ...roster().submissions[0], errorMessage: 42 }] },
    { submissions: [{ ...roster().submissions[0], errorMessage: undefined }] },
  ])('rejects incomplete/duplicate/cross-exam data rather than inventing absence %j', (changes) => {
    expect(() => buildSubmissionReviewRows({ ...roster(), ...changes } as SubmissionReviewRoster, examId)).toThrow('could not be verified')
  })
  it('rejects two active submissions for one student and reused submission IDs across students', () => {
    const value = roster(), submission = value.submissions[0]
    expect(() => buildSubmissionReviewRows({ ...value, submissions: [submission, { ...submission, submissionId: '22' }] }, examId)).toThrow()
    expect(() => buildSubmissionReviewRows({ ...value, submissions: [submission, { ...submission, studentId: b }] }, examId)).toThrow()
  })
  it('supports name/email search and independent submitted/missing/attention filters', () => {
    const value = roster(), submission: ReviewSubmission = { ...value.submissions[0], status: 'error' }
    const rows = buildSubmissionReviewRows({ ...value, submissions: [submission] }, examId)
    expect(filterSubmissionReviewRows(rows, 'submitted', '').map((row) => row.studentId)).toEqual([a])
    expect(filterSubmissionReviewRows(rows, 'not-submitted', '').map((row) => row.studentId)).toEqual([b])
    expect(filterSubmissionReviewRows(rows, 'needs-attention', '').map((row) => row.studentId)).toEqual([a])
    expect(filterSubmissionReviewRows(rows, 'all', '  AMBER@VT.EDU  ').map((row) => row.studentId)).toEqual([a])
    expect(filterSubmissionReviewRows(rows, 'all', 'blake').map((row) => row.studentId)).toEqual([b])
    expect(filterSubmissionReviewRows(rows, 'submitted', 'blake')).toEqual([])
  })
  it('filters by each exact status and never matches students without a submission', () => {
    const value = roster()
    const rows = buildSubmissionReviewRows({ ...value, submissions: [{ ...value.submissions[0], status: 'transcribing' }] }, examId)
    expect(filterSubmissionReviewRows(rows, 'transcribing', '').map((row) => row.studentId)).toEqual([a])
    expect(filterSubmissionReviewRows(rows, 'uploaded', '')).toEqual([])
    expect(filterSubmissionReviewRows(rows, 'transcribing', 'blake')).toEqual([])
  })
  it('counts submissions per status without counting missing work', () => {
    const value = roster()
    const rows = buildSubmissionReviewRows({ ...value, submissions: [{ ...value.submissions[0], status: 'error' }] }, examId)
    expect(submissionStatusCounts(rows)).toEqual({ uploaded: 0, transcribing: 0, ready_for_grading: 0, error: 1, graded: 0, approved: 0 })
  })
  it('reads only known filters from the URL and falls back to all students', () => {
    expect(parseSubmissionReviewFilter('needs-attention')).toBe('needs-attention')
    expect(parseSubmissionReviewFilter('ready_for_grading')).toBe('ready_for_grading')
    expect(parseSubmissionReviewFilter(null)).toBe('all')
    expect(parseSubmissionReviewFilter('not_submitted')).toBe('all')
    expect(parseSubmissionReviewFilter('toString')).toBe('all')
  })
  it('keeps a displayable error message and drops one that is not safe to show', () => {
    const value = roster(), submission = { ...value.submissions[0], status: 'error' as const }
    expect(buildSubmissionReviewRows({ ...value, submissions: [{ ...submission, errorMessage: 'Transcription failed' }] }, examId)[0]
      .submission?.errorMessage).toBe('Transcription failed')
    expect(buildSubmissionReviewRows({ ...value, submissions: [{ ...submission, errorMessage: 'line 1\nline 2' }] }, examId)[0]
      .submission?.errorMessage).toBeNull()
    expect(buildSubmissionReviewRows({ ...value, submissions: [{ ...submission, errorMessage: '  ' }] }, examId)[0]
      .submission?.errorMessage).toBeNull()
  })
  it('validates exam identities without converting BIGINT IDs to numbers', () => {
    expect(validateReviewExams([{ examId, title: 'Synthetic oral exam', courseName: 'Synthetic course' }])[0].examId).toBe(examId)
    expect(() => validateReviewExams([{ examId: '0', title: 'Exam', courseName: 'Course' }])).toThrow()
    expect(() => validateReviewExams([{ examId, title: 'Exam', courseName: 'Course' }, { examId, title: 'Duplicate', courseName: 'Course' }])).toThrow()
    expect(() => validateReviewExams([{ examId, title: '\u0000', courseName: 'Course' }])).toThrow()
    expect(validateReviewExams([])).toEqual([])
  })
  it('rejects sparse exam arrays instead of allowing a missing default selection to crash the page', () => {
    expect(() => validateReviewExams(new Array<ReviewExam>(1))).toThrow('could not be verified')
    const exams = new Array<ReviewExam>(2)
    exams[1] = { examId, title: 'Synthetic oral exam', courseName: 'Synthetic course' }
    expect(() => validateReviewExams(exams)).toThrow('could not be verified')
  })
})
