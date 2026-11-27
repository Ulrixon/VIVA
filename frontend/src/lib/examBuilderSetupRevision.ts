import { dueAtToLocalInput, examTimestampMicros } from './examSettings'
import type { SavedExam } from './examBuilder'

export interface ExamSetupRevision {
  examId: string
  /** Present only for a confirmed PUT. A later GET may include another editor's changes. */
  expectedRevision?: string
  updatedAt: string
  isPublished?: boolean
}

interface SavedRevision {
  exam_id: string
  updated_at: string
  is_published: boolean
}

function validRevision(value: string): boolean {
  if (typeof value !== 'string' || value !== value.trim()) return false
  try { dueAtToLocalInput(value); return true } catch { return false }
}

/** Carry only a verified settings revision/publication change, never replace content or a draft. */
export function rebaseExamAfterSettings<T extends SavedRevision>(exam: T, handoff: ExamSetupRevision): {
  status: 'unrelated' | 'applied' | 'unchanged' | 'stale'
  exam: T
} {
  if (exam.exam_id !== handoff.examId) return { status: 'unrelated', exam }
  if (!validRevision(exam.updated_at) || !validRevision(handoff.updatedAt) ||
      (handoff.expectedRevision !== undefined && !validRevision(handoff.expectedRevision)) ||
      (handoff.isPublished !== undefined && typeof handoff.isPublished !== 'boolean')) return { status: 'stale', exam }
  const current = examTimestampMicros(exam.updated_at)
  const unchanged = current === examTimestampMicros(handoff.updatedAt)
  if (!unchanged && (!handoff.expectedRevision || current !== examTimestampMicros(handoff.expectedRevision))) return { status: 'stale', exam }
  const next = { ...exam, updated_at: handoff.updatedAt,
    ...(handoff.isPublished === undefined ? {} : { is_published: handoff.isPublished }) }
  return { status: unchanged ? 'unchanged' : 'applied', exam: next }
}

/** The content API parser returns questions and rubric in canonical field and display order. */
export function sameEditableContent(a: SavedExam, b: SavedExam): boolean {
  return a.exam_id === b.exam_id && a.course_id === b.course_id && a.content_locked === b.content_locked &&
    a.title === b.title && a.instructions === b.instructions &&
    JSON.stringify(a.questions) === JSON.stringify(b.questions) && JSON.stringify(a.rubric) === JSON.stringify(b.rubric)
}

/** A first submission can change content_locked without changing updated_at. */
export function sameExamContentBaseline(
  editing: { exam_id: string; course_id: string; updated_at: string; content_locked: boolean },
  fresh: { exam_id: string; course_id: string; updated_at: string; content_locked: boolean },
): boolean {
  return editing.exam_id === fresh.exam_id && editing.course_id === fresh.course_id &&
    editing.updated_at === fresh.updated_at && typeof editing.content_locked === 'boolean' &&
    typeof fresh.content_locked === 'boolean' && editing.content_locked === fresh.content_locked
}
