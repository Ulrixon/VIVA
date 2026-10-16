/** Proposed task 8.4 response, not yet agreed with Rahil/Anil. */
export const STUDENT_SUBMISSION_STATES = [
  'uploaded', 'transcribing', 'ready_for_grading', 'error', 'graded', 'approved',
] as const
export type StudentSubmissionState = typeof STUDENT_SUBMISSION_STATES[number]

export interface StudentExam {
  exam_id: string
  course_id: string
  title: string
  due_at: string | null
  is_published: true
  /** Only this student's active submission. Null is no submission, not a DB state. */
  submission: { submission_id: string; status: StudentSubmissionState } | null
}

export interface StudentExamsResponse {
  student_id: string
  exams: StudentExam[]
}

export interface StudentExamsApi {
  list: (studentId: string, signal?: AbortSignal) => Promise<StudentExam[]>
}
