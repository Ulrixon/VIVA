import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedFileClient } from './authenticatedApiClient'

/** Task 15.3: download GET /ExportGrades (docs/api/grade-export-contract.md) as a file. */
export type ExportFormat = 'canvas' | 'comments'
export interface GradeExportApi {
  download(examId: string, format: ExportFormat, signal?: AbortSignal): Promise<Blob>
}

const ID = /^[1-9][0-9]{0,18}$/
// The first line of each layout (docs/api/canvas-gradebook-csv.md); Canvas adds the exam title after "Section,".
const HEADERS: Readonly<Record<ExportFormat, string>> = {
  canvas: 'Student,ID,SIS User ID,SIS Login ID,Section,',
  comments: 'Student,Email,SIS User ID,SIS Login ID,Score,Points Possible,Comment',
}
// 1,000 students with long comments stay far below this.
const MAX_BYTES = 5 * 1024 * 1024

/** The backend names the file, but CORS does not expose Content-Disposition, so the page names it the same way. */
export function exportFilename(examId: string, format: ExportFormat): string {
  return `viva-exam-${examId}-${format}.csv`
}

function unverified(): never {
  throw new ApiClientError(503, 'The downloaded file could not be verified. Try again later.')
}

/** Checks size and header line before the file is offered to the user. */
export async function checkExport(file: Blob, format: ExportFormat): Promise<Blob> {
  if (file.size === 0 || file.size > MAX_BYTES) return unverified()
  // text() drops a leading byte order mark; the saved file keeps it.
  const first = (await file.slice(0, 4096).text()).split(/\r?\n/, 1)[0]
  if (!first.startsWith(HEADERS[format])) return unverified()
  return file
}

export function createGradeExportApi(client: Pick<AuthenticatedFileClient, 'getCsv'>): GradeExportApi {
  return {
    async download(examId, format, signal) {
      if (!ID.test(examId)) return unverified()
      return checkExport(await client.getCsv('/ExportGrades', signal, { exam_id: examId, format }), format)
    },
  }
}

/** Saves the file through a temporary link; the object URL is released afterwards. */
export function saveFile(file: Blob, filename: string, doc: Document = document): void {
  const url = URL.createObjectURL(file)
  const link = doc.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  doc.body.append(link)
  try { link.click() } finally {
    link.remove()
    // Some browsers start the download after click() returns.
    setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
}

export function exportErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again, then export.'
  if (status === 403) return 'Only an instructor of this course can export its grades.'
  if (status === 404) return 'This exam no longer exists. Choose another exam.'
  if (status === 409) return 'Not exported: the grades are not approved, or an approved grade is incomplete. Reload the final grades to check.'
  if (error instanceof ApiClientError && error.status === 503 && error.message.includes('verified')) return error.message
  return 'The file could not be downloaded. Check your connection and try again.'
}
