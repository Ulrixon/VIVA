import type { StudentExam, StudentSubmissionState } from './studentExamsTypes'

const STATUS_LABELS: Record<StudentSubmissionState, string> = {
  uploaded: 'Uploaded · awaiting processing',
  transcribing: 'Processing · transcribing',
  ready_for_grading: 'Awaiting grading',
  error: 'Processing failed',
  graded: 'Graded',
  approved: 'Grades approved',
}

export function studentSubmissionLabel(submission: StudentExam['submission']): string {
  return submission === null ? 'Not submitted' : STATUS_LABELS[submission.status]
}

export function studentExamDeadline(dueAt: string | null, timeZone?: string): string {
  if (dueAt === null) return 'No due date'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium', timeStyle: 'short', ...(timeZone ? { timeZone } : {}),
  }).format(new Date(dueAt))
}

export function studentExamTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local time zone'
}
