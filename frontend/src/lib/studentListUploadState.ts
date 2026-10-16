import { studentListPayload } from './studentListCsv'
import { STUDENT_LIST_MAX_BYTES, STUDENT_LIST_MAX_ROWS } from './studentListTypes'
import type { StudentListPreview, StudentListUploadResult, StudentRosterEntry } from './studentListTypes'

/** Accept invalid-row previews, but never render a broken injected parser view model. */
export function isStudentListPreviewForDisplay(value: unknown): value is StudentListPreview {
  const record = (item: unknown): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item)
  const messages = (items: unknown): items is string[] => Array.isArray(items) && items.length <= 32 && items.every((item) => typeof item === 'string' && item.length <= 500)
  if (!record(value) || typeof value.fileName !== 'string' || value.fileName.length > 255 ||
      !messages(value.errors) || !Array.isArray(value.rows) || value.rows.length > STUDENT_LIST_MAX_ROWS) return false
  let previousLine = 1
  for (const row of value.rows) {
    if (!record(row) || typeof row.rowNumber !== 'number' || !Number.isSafeInteger(row.rowNumber) || row.rowNumber <= previousLine ||
        !messages(row.errors) || !record(row.student) || typeof row.student.email !== 'string' ||
        (row.student.full_name !== undefined && typeof row.student.full_name !== 'string') ||
        (row.student.sis_user_id !== undefined && typeof row.student.sis_user_id !== 'string')) return false
    previousLine = row.rowNumber
  }
  try { return new TextEncoder().encode(JSON.stringify(value)).byteLength <= STUDENT_LIST_MAX_BYTES * 3 } catch { return false }
}

/** Mock imports add only. Never let an unexpected response replace/remove the saved roster. */
export function confirmedStudentListRoster(
  examId: string,
  existing: readonly StudentRosterEntry[],
  preview: StudentListPreview,
  result: StudentListUploadResult,
): StudentRosterEntry[] {
  const requested = studentListPayload(examId, preview).students
  if (result.exam_id !== examId || !Array.isArray(result.roster)) {
    throw new Error('The roster result does not match this exam. Reload before retrying.')
  }
  const next = new Map(result.roster.map((entry) => [entry.email, entry]))
  if (next.size !== result.roster.length || existing.some((entry) => {
    const updated = next.get(entry.email)
    return !updated || (entry.status === 'active' && updated.status !== 'active') ||
      (entry.full_name !== undefined && entry.full_name !== updated.full_name) ||
      (entry.sis_user_id !== undefined && entry.sis_user_id !== updated.sis_user_id)
  }) || requested.some((entry) => !next.has(entry.email))) {
    throw new Error('The import response did not preserve the complete roster. Reload before retrying.')
  }
  return result.roster.map((entry) => ({ ...entry }))
}
