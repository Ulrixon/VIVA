/** Task 7.5 mock contract only. Rahil must approve/replace it before production integration. */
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

export interface StudentRosterEntry extends StudentListEntry {
  status: 'active' | 'invited'
}

export interface StudentListUploadPayload {
  exam_id: string
  students: StudentListEntry[]
}

export interface StudentListUploadResult {
  exam_id: string
  roster: StudentRosterEntry[]
  added: number
  invited: number
  skipped: number
}

export interface StudentListRowError {
  rowNumber: number
  message: string
}

export interface StudentListApi {
  upload: (examId: string, preview: StudentListPreview, signal?: AbortSignal) => Promise<StudentListUploadResult>
}

export type StudentListFileParser = (file: File) => Promise<StudentListPreview>
