import { dueAtToLocalInput } from './examSettings'

export interface ExamSetupRevision {
  examId: string
  expectedRevision: string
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
  if (!validRevision(handoff.expectedRevision) || !validRevision(handoff.updatedAt) ||
      (handoff.isPublished !== undefined && typeof handoff.isPublished !== 'boolean')) return { status: 'stale', exam }
  if (exam.updated_at !== handoff.expectedRevision && exam.updated_at !== handoff.updatedAt) return { status: 'stale', exam }
  const next = { ...exam, updated_at: handoff.updatedAt,
    ...(handoff.isPublished === undefined ? {} : { is_published: handoff.isPublished }) }
  return { status: exam.updated_at === handoff.updatedAt ? 'unchanged' : 'applied', exam: next }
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
