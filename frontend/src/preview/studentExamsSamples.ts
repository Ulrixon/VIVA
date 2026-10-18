import type { StudentExamsResponse, StudentSubmissionState } from '../lib/studentExamsTypes'

/** Synthetic review identities, never real Auth accounts or an approved API DTO. */
export const STUDENT_EXAM_SAMPLE_ACCOUNTS = Object.freeze([
  Object.freeze({ id: '11111111-1111-4111-8111-111111111111', label: 'Synthetic Student A' }),
  Object.freeze({ id: '22222222-2222-4222-8222-222222222222', label: 'Synthetic Student B' }),
  Object.freeze({ id: '33333333-3333-4333-8333-333333333333', label: 'Synthetic Student — no exams' }),
])

const [A, B, EMPTY] = STUDENT_EXAM_SAMPLE_ACCOUNTS.map((account) => account.id)
const INACTIVE = '44444444-4444-4444-8444-444444444444'
const profiles: Readonly<Record<string, { readonly is_active: boolean }>> = {
  [A]: { is_active: true }, [B]: { is_active: true }, [EMPTY]: { is_active: true }, [INACTIVE]: { is_active: false },
}

interface SampleExam {
  readonly exam_id: string
  readonly course_id: string
  readonly title: string
  readonly due_at: string | null
  readonly is_published: boolean
}
interface SampleEnrollment {
  readonly user_id: string
  readonly course_id: string
  readonly course_role: 'student' | 'ta'
}
interface SampleAssignment {
  readonly student_id: string
  readonly exam_id: string
  readonly status: 'active' | 'removed'
}
interface SampleSubmission {
  readonly student_id: string
  readonly exam_id: string
  readonly submission_id: string
  readonly status: StudentSubmissionState
  readonly is_active: boolean
}

const exams: readonly SampleExam[] = [
  { exam_id: '9007199254740993', course_id: '1', title: 'Synthetic shared oral exam', due_at: '2026-10-31T21:00:00.123456Z', is_published: true },
  { exam_id: '2', course_id: '1', title: 'Synthetic literature oral exam', due_at: null, is_published: true },
  { exam_id: '3', course_id: '1', title: 'Synthetic practice presentation', due_at: '2026-09-01T21:00:00Z', is_published: true },
  { exam_id: '4', course_id: '2', title: 'Synthetic research discussion', due_at: '2026-11-02T17:30:00-05:00', is_published: true },
  { exam_id: '5', course_id: '1', title: 'Synthetic graded seminar', due_at: null, is_published: true },
  { exam_id: '6', course_id: '2', title: 'Synthetic approved defense', due_at: '2026-09-10T19:00:00Z', is_published: true },
  { exam_id: '7', course_id: '2', title: 'Synthetic upcoming discussion', due_at: '2026-11-05T19:00:00Z', is_published: true },
  // Server-side eligibility fixtures: these must never reach the list renderer.
  { exam_id: '90', course_id: '1', title: 'Synthetic unpublished fixture', due_at: null, is_published: false },
  { exam_id: '91', course_id: '1', title: 'Synthetic removed roster fixture', due_at: null, is_published: true },
  { exam_id: '92', course_id: '4', title: 'Synthetic missing enrollment fixture', due_at: null, is_published: true },
  { exam_id: '94', course_id: '3', title: 'Synthetic nonstudent enrollment fixture', due_at: null, is_published: true },
  { exam_id: '95', course_id: '1', title: 'Synthetic no roster fixture', due_at: null, is_published: true },
]

const enrollments: readonly SampleEnrollment[] = [
  // public.enrollments has user_id/course_role, but no active-state column.
  { user_id: A, course_id: '1', course_role: 'student' },
  { user_id: A, course_id: '2', course_role: 'student' },
  { user_id: A, course_id: '3', course_role: 'ta' },
  { user_id: B, course_id: '1', course_role: 'student' },
  { user_id: B, course_id: '2', course_role: 'student' },
  { user_id: EMPTY, course_id: '1', course_role: 'student' },
  { user_id: INACTIVE, course_id: '1', course_role: 'student' },
]

const assignments: readonly SampleAssignment[] = [
  { student_id: A, exam_id: '9007199254740993', status: 'active' },
  { student_id: B, exam_id: '9007199254740993', status: 'active' },
  { student_id: INACTIVE, exam_id: '9007199254740993', status: 'active' },
  ...['2', '3', '4', '90', '92', '94'].map((exam_id) => ({ student_id: A, exam_id, status: 'active' as const })),
  ...['5', '6', '7', '90'].map((exam_id) => ({ student_id: B, exam_id, status: 'active' as const })),
  { student_id: A, exam_id: '91', status: 'removed' },
]

const submissions: readonly SampleSubmission[] = [
  { student_id: A, exam_id: '9007199254740993', submission_id: '9007199254741001', status: 'uploaded', is_active: true },
  { student_id: B, exam_id: '9007199254740993', submission_id: '9007199254741002', status: 'ready_for_grading', is_active: true },
  { student_id: A, exam_id: '3', submission_id: '1003', status: 'transcribing', is_active: true },
  { student_id: A, exam_id: '4', submission_id: '1004', status: 'error', is_active: true },
  { student_id: B, exam_id: '5', submission_id: '1005', status: 'graded', is_active: true },
  { student_id: B, exam_id: '6', submission_id: '1006', status: 'approved', is_active: true },
  // Superseded attempts cannot replace the current student's active status.
  { student_id: A, exam_id: '9007199254740993', submission_id: '1010', status: 'approved', is_active: false },
  { student_id: B, exam_id: '9007199254740993', submission_id: '1011', status: 'error', is_active: false },
  { student_id: A, exam_id: '2', submission_id: '1012', status: 'graded', is_active: false },
  // A different student's active attempt is not the caller's submission.
  { student_id: B, exam_id: '2', submission_id: '1013', status: 'approved', is_active: true },
]

/**
 * Simulate only the proposed server response for an isolated mock GET preview.
 * These eligibility checks are not application-side authorization and prove
 * neither backend enforcement nor hosted accounts, schema or persistence.
 */
export function studentExamsSampleResponse(studentId: string): StudentExamsResponse {
  if (!Object.hasOwn(profiles, studentId) || !profiles[studentId].is_active) {
    throw new Error('Select a known active synthetic preview student.')
  }
  return {
    student_id: studentId,
    exams: exams.filter((exam) => exam.is_published &&
      enrollments.some((entry) => entry.user_id === studentId && entry.course_id === exam.course_id && entry.course_role === 'student') &&
      assignments.some((entry) => entry.student_id === studentId && entry.exam_id === exam.exam_id && entry.status === 'active'))
      .map((exam) => {
        const ownActive = submissions.filter((entry) => entry.student_id === studentId && entry.exam_id === exam.exam_id && entry.is_active)
        if (ownActive.length > 1) throw new Error('The synthetic active submission fixture is inconsistent.')
        return {
          ...exam, is_published: true,
          submission: ownActive.length === 0 ? null : { submission_id: ownActive[0].submission_id, status: ownActive[0].status },
        }
      }),
  }
}
