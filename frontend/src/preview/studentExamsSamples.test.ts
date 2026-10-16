import { describe, expect, it, vi } from 'vitest'
import { parseStudentExamsResponse } from '../lib/studentExamsApi'
import { STUDENT_SUBMISSION_STATES } from '../lib/studentExamsTypes'
import { STUDENT_EXAM_SAMPLE_ACCOUNTS, studentExamsSampleResponse } from './studentExamsSamples'

const [A, B, EMPTY] = STUDENT_EXAM_SAMPLE_ACCOUNTS.map((account) => account.id)
const SHARED = '9007199254740993'

describe('proposed synthetic student-exam server response', () => {
  it('labels the three stable preview identities as synthetic, not Auth fixtures', () => {
    expect(STUDENT_EXAM_SAMPLE_ACCOUNTS).toEqual([
      { id: '11111111-1111-4111-8111-111111111111', label: 'Synthetic Student A' },
      { id: '22222222-2222-4222-8222-222222222222', label: 'Synthetic Student B' },
      { id: '33333333-3333-4333-8333-333333333333', label: 'Synthetic Student — no exams' },
    ])
    expect(Object.isFrozen(STUDENT_EXAM_SAMPLE_ACCOUNTS)).toBe(true)
    expect(STUDENT_EXAM_SAMPLE_ACCOUNTS.every(Object.isFrozen)).toBe(true)
  })

  it('returns different assigned exam lists for students A and B', () => {
    const a = studentExamsSampleResponse(A)
    const b = studentExamsSampleResponse(B)
    expect(a.student_id).toBe(A)
    expect(b.student_id).toBe(B)
    expect(a.exams.map((exam) => exam.exam_id)).toEqual([SHARED, '2', '3', '4'])
    expect(b.exams.map((exam) => exam.exam_id)).toEqual([SHARED, '5', '6', '7'])
  })

  it('returns the caller’s own active submission for the shared exam, never another student’s or a superseded attempt', () => {
    const a = studentExamsSampleResponse(A).exams.find((exam) => exam.exam_id === SHARED)
    const b = studentExamsSampleResponse(B).exams.find((exam) => exam.exam_id === SHARED)
    expect(a?.submission).toEqual({ submission_id: '9007199254741001', status: 'uploaded' })
    expect(b?.submission).toEqual({ submission_id: '9007199254741002', status: 'ready_for_grading' })
    expect(a?.submission).not.toEqual(b?.submission)
    expect(studentExamsSampleResponse(A).exams.find((exam) => exam.exam_id === '2')?.submission).toBeNull()
    expect(studentExamsSampleResponse(B).exams.find((exam) => exam.exam_id === '7')?.submission).toBeNull()
  })

  it('covers all six actual submission statuses without inventing a not-submitted DB status', () => {
    const exams = [...studentExamsSampleResponse(A).exams, ...studentExamsSampleResponse(B).exams]
    const states = exams.flatMap((exam) => exam.submission ? [exam.submission.status] : [])
    expect(new Set(states)).toEqual(new Set(STUDENT_SUBMISSION_STATES))
    expect(exams.some((exam) => exam.submission === null)).toBe(true)
  })

  it('keeps published null/past deadlines and precise positive BIGINT IDs', () => {
    const exams = studentExamsSampleResponse(A).exams
    expect(exams.some((exam) => exam.due_at === null)).toBe(true)
    expect(exams.find((exam) => exam.exam_id === '3')?.due_at).toBe('2026-09-01T21:00:00Z')
    expect(exams.find((exam) => exam.exam_id === SHARED)?.due_at).toBe('2026-10-31T21:00:00.123456Z')
    expect(exams.every((exam) => typeof exam.exam_id === 'string' && typeof exam.course_id === 'string')).toBe(true)
    expect(BigInt(SHARED)).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER))
  })

  it('returns an empty assigned list for an active course student with no exam roster entries', () => {
    expect(studentExamsSampleResponse(EMPTY)).toEqual({ student_id: EMPTY, exams: [] })
  })

  it.each([
    ['90', 'unpublished despite course membership and active roster'],
    ['91', 'removed exam roster'],
    ['92', 'active exam roster without course enrollment'],
    ['94', 'TA rather than student course enrollment'],
    ['95', 'course enrollment without active exam roster'],
  ])('excludes fixture %s: %s', (examId) => {
    for (const account of STUDENT_EXAM_SAMPLE_ACCOUNTS) {
      const response = studentExamsSampleResponse(account.id)
      expect(response.exams.every((exam) => exam.is_published === true)).toBe(true)
      expect(response.exams.some((exam) => exam.exam_id === examId)).toBe(false)
    }
  })

  it.each(['44444444-4444-4444-8444-444444444444',
    '55555555-5555-4555-8555-555555555555', '', '__proto__', 'constructor', 'not-an-account'])('rejects an inactive or unknown profile instead of returning records: %s', (studentId) => {
    expect(() => studentExamsSampleResponse(studentId)).toThrow('known active synthetic preview student')
  })

  it.each(STUDENT_EXAM_SAMPLE_ACCOUNTS)('is compatible with the proposed strict decoder for $label', ({ id }) => {
    const response = studentExamsSampleResponse(id)
    expect(parseStudentExamsResponse(response, id)).toEqual(response.exams)
  })

  it('rejects decoding a sample response under another caller’s identity', () => {
    expect(() => parseStudentExamsResponse(studentExamsSampleResponse(A), B)).toThrow()
  })

  it('defensively copies rows and submissions on every response and never mutates the fixture', () => {
    const baselineA = studentExamsSampleResponse(A)
    const baselineB = studentExamsSampleResponse(B)
    const result = studentExamsSampleResponse(A)
    expect(result.exams).not.toBe(baselineA.exams)
    expect(result.exams[0]).not.toBe(baselineA.exams[0])
    expect(result.exams[0].submission).not.toBe(baselineA.exams[0].submission)
    result.student_id = B
    result.exams[0].title = 'Edited local response'
    result.exams[0].due_at = null
    result.exams[0].submission!.status = 'approved'
    result.exams.splice(1)
    expect(studentExamsSampleResponse(A)).toEqual(baselineA)
    expect(studentExamsSampleResponse(B)).toEqual(baselineB)
  })

  it('does not call fetch or use browser storage when generating synthetic responses', () => {
    const fetcher = vi.fn()
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() }
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('sessionStorage', storage)
    try {
      for (const account of STUDENT_EXAM_SAMPLE_ACCOUNTS) studentExamsSampleResponse(account.id)
      expect(fetcher).not.toHaveBeenCalled()
      expect(storage.getItem).not.toHaveBeenCalled()
      expect(storage.setItem).not.toHaveBeenCalled()
      expect(storage.removeItem).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
