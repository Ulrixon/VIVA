/** Reviewed roster API contract: docs/api/student-list-contract.md. */
export const STUDENT_LIST_MAX_BYTES = 1024 * 1024
export const STUDENT_LIST_MAX_ROWS = 1000

export interface StudentListEntry {
  email: string
  full_name?: string
  sis_user_id?: string
}

export interface StudentListPreviewRow {
  /** Physical CSV line where this record begins, including the header as line 1. */
  rowNumber: number
  student: StudentListEntry
  errors: string[]
}

export interface StudentListPreview {
  fileName: string
  rows: StudentListPreviewRow[]
  errors: string[]
}

export interface StudentRosterEntry {
  email: string
  full_name: string | null
  status: 'active' | 'invited'
}

export interface StudentListUploadPayload {
  exam_id: string
  students: StudentListEntry[]
}

export interface StudentRosterSnapshot {
  exam_id: string
  /** Opaque server revision; compare only for equality. */
  revision: string
  roster: StudentRosterEntry[]
}

export type StudentListRejectionCode = 'invalid_email' | 'duplicate_email' | 'ineligible_student'
export interface StudentListRejectedRow {
  /** Zero-based index in the submitted students array, not a CSV line. */
  index: number
  code: StudentListRejectionCode
}

export interface StudentListUploadResult extends StudentRosterSnapshot {
  added: number
  invited: number
  skipped: number
  rejected: StudentListRejectedRow[]
}

export interface StudentListRowError {
  rowNumber: number
  message: string
}

export interface StudentListApi {
  upload: (examId: string, preview: StudentListPreview, signal?: AbortSignal) => Promise<StudentListUploadResult>
}

export interface StudentRosterApi extends StudentListApi {
  load: (examId: string, signal?: AbortSignal) => Promise<StudentRosterSnapshot>
}

export type StudentListFileParser = (file: File) => Promise<StudentListPreview>
