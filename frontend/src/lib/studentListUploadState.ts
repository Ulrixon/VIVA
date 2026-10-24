import { studentListPayload } from './studentListCsv'
import { validateStudentListUploadResult } from './studentListApi'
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

/** Uploads add only. Never union stale rows into an unexpected authoritative response. */
export function confirmedStudentListRoster(
  examId: string,
  existing: readonly StudentRosterEntry[],
  preview: StudentListPreview,
  result: StudentListUploadResult,
): StudentRosterEntry[] {
  const checked = validateStudentListUploadResult(result, studentListPayload(examId, preview))
  const next = new Map(checked.roster.map((entry) => [entry.email, entry]))
  if (existing.some((entry) => {
    const updated = next.get(entry.email)
    return !updated || (entry.status === 'active' && updated.status !== 'active')
  })) {
    throw new Error('The import response did not preserve the complete roster. Reload before retrying.')
  }
  return checked.roster.map((entry) => ({ ...entry }))
}

/** Mounted-owner gate. Parent retains its own per-exam gate across full remounts. */
export function createStudentListRecoveryTracker() {
  const blocked = new Set<string>()
  const epochs = new Map<string, string>()
  let pending: string | null = null
  return {
    isBlocked: (examId: string) => blocked.has(examId),
    markUncertain(examId: string) { blocked.add(examId) },
    begin(examId: string): boolean {
      if (pending !== null || blocked.has(examId)) return false
      pending = examId
      return true
    },
    finish(examId: string) { if (pending === examId) pending = null },
    observe(examId: string | null, key: string | null, ready: boolean): boolean {
      if (!examId || !key || epochs.get(examId) === key) return false
      // Consume epochs delivered during loading or overlapping any POST. Merely
      // becoming ready later must not turn an old GET into reconciliation.
      epochs.set(examId, key)
      return ready && pending === null ? blocked.delete(examId) : false
    },
  }
}
