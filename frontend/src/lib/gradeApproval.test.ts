import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { approvalErrorMessage, canApprove, createGradeApprovalApi, gradeApprovalCounts, parseGradeApproval } from './gradeApproval'

const EXAM = '9007199254740993'
const A = { submission_id: '21', student_id: '00000000-0000-4000-8000-000000000011', full_name: 'Aaron Synthetic',
  email: 'aaron@vt.edu', status: 'graded', scored: 2, score: '14.5', complete: true }
const B = { submission_id: '22', student_id: '00000000-0000-4000-8000-000000000012', full_name: null,
  email: 'beth@vt.edu', status: 'transcribing', scored: 0, score: null, complete: false }
const STATE = { exam_id: EXAM, title: 'Oral exam 1', criteria_count: 2, points_possible: '17.5', rostered: 3, approval: null, submissions: [A, B] }
const APPROVAL = { approved_at: '2026-11-20T15:04:05Z', approved_by: { full_name: 'Synthetic Instructor', email: 'prof@vt.edu' } }
const APPROVED = { ...STATE, approval: APPROVAL, submissions: [{ ...A, status: 'approved' }] }

describe('grade approval reply', () => {
  it('reads the state', () => {
    const state = parseGradeApproval(STATE, EXAM)
    expect(state).toEqual({ examId: EXAM, title: 'Oral exam 1', criteriaCount: 2, pointsPossible: '17.5', rostered: 3, approval: null,
      submissions: [
        { submissionId: '21', studentId: A.student_id, fullName: 'Aaron Synthetic', email: 'aaron@vt.edu', status: 'graded', scored: 2, score: '14.5', complete: true },
        { submissionId: '22', studentId: B.student_id, fullName: null, email: 'beth@vt.edu', status: 'transcribing', scored: 0, score: null, complete: false },
      ] })
    expect(gradeApprovalCounts(state)).toEqual({ submitted: 2, complete: 1, incomplete: 1, notSubmitted: 1 })
    expect(canApprove(state)).toBe(false)
  })

  it('reads an approval, with or without the approver', () => {
    expect(parseGradeApproval(APPROVED, EXAM).approval).toEqual({ approvedAt: APPROVAL.approved_at,
      approvedBy: { fullName: 'Synthetic Instructor', email: 'prof@vt.edu' } })
    expect(parseGradeApproval({ ...APPROVED, approval: { ...APPROVAL, approved_by: null } }, EXAM).approval?.approvedBy).toBeNull()
  })

  it('allows approval only when every submission is complete', () => {
    expect(canApprove(parseGradeApproval({ ...STATE, submissions: [A] }, EXAM))).toBe(true)
    expect(canApprove(parseGradeApproval({ ...STATE, submissions: [] }, EXAM))).toBe(false)
    expect(canApprove(parseGradeApproval(APPROVED, EXAM))).toBe(false)
    expect(canApprove(parseGradeApproval({ ...STATE, criteria_count: 0, submissions: [{ ...B, status: 'graded' }] }, EXAM))).toBe(false)
  })

  it.each([
    ['another exam', { ...STATE, exam_id: '42' }],
    ['a duplicate submission', { ...STATE, submissions: [A, A] }],
    ['more criteria scored than exist', { ...STATE, submissions: [{ ...A, scored: 3 }] }],
    ['a complete flag that does not add up', { ...STATE, submissions: [{ ...A, complete: false }] }],
    ['an incomplete row marked complete', { ...STATE, submissions: [{ ...B, complete: true }] }],
    ['a padded score', { ...STATE, submissions: [{ ...A, score: '14.50' }] }],
    ['an unknown status', { ...STATE, submissions: [{ ...A, status: 'done' }] }],
    ['a bad time', { ...STATE, approval: { ...APPROVAL, approved_at: 'yesterday' } }],
    ['an approved exam with an unapproved submission', { ...APPROVED, submissions: [A] }],
    ['a number for points', { ...STATE, points_possible: 17.5 }],
    ['a list', [STATE]],
  ])('refuses %s', (_, reply) => {
    expect(() => parseGradeApproval(reply, EXAM)).toThrow(ApiClientError)
  })
})

describe('grade approval API', () => {
  it('reads with GET /GradeApproval and approves with POST /ApproveGrades', async () => {
    const client = { get: vi.fn().mockResolvedValue(STATE), post200: vi.fn().mockResolvedValue(APPROVED) }
    const api = createGradeApprovalApi(client)
    const signal = new AbortController().signal
    expect((await api.read(EXAM, signal)).submissions).toHaveLength(2)
    expect(client.get).toHaveBeenCalledWith('/GradeApproval', signal, { exam_id: EXAM })
    expect((await api.approve(EXAM)).approval).not.toBeNull()
    expect(client.post200).toHaveBeenCalledWith('/ApproveGrades', { exam_id: EXAM })
  })

  it('treats an approval reply without an approval as unknown', async () => {
    const api = createGradeApprovalApi({ get: vi.fn(), post200: vi.fn().mockResolvedValue({ ...STATE, submissions: [A] }) })
    await expect(api.approve(EXAM)).rejects.toMatchObject({ status: 503 })
  })

  it('never sends a bad exam ID', async () => {
    const client = { get: vi.fn(), post200: vi.fn() }
    const api = createGradeApprovalApi(client)
    await expect(api.read('0')).rejects.toThrow()
    await expect(api.approve('x')).rejects.toThrow()
    expect(client.get).not.toHaveBeenCalled(); expect(client.post200).not.toHaveBeenCalled()
  })

  it('explains failures without guessing the result', () => {
    expect(approvalErrorMessage(new ApiClientError(403, 'x'))).toContain('Only an instructor')
    expect(approvalErrorMessage(new ApiClientError(409, 'x'))).toContain('Not approved')
    expect(approvalErrorMessage(new ApiClientError(503, 'x'))).toContain('The result is unknown')
    expect(approvalErrorMessage(new TypeError('offline'))).toContain('The result is unknown')
  })
})
