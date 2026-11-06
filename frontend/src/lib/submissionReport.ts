import type { SubmissionReportLink } from './submissionWorkApi'

export const SUBMISSION_REPORT_LIMIT = 25 * 1024 * 1024
export class ReportDownloadError extends Error {
  readonly refreshRequired: boolean
  constructor(message: string, refreshRequired = false) { super(message); this.name = 'ReportDownloadError'; this.refreshRequired = refreshRequired }
}
export function reportFilename(value?: string): string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._ -]{0,120}\.pdf$/i.test(value) ? value : 'written-report.pdf'
}
export function reportLinkExpired(link: SubmissionReportLink, now = Date.now()): boolean {
  const expiry = Date.parse(link.expiresAt)
  return !Number.isFinite(expiry) || expiry <= now
}

/** Direct signed GET only; application tokens/cookies never go to storage. */
export async function fetchSubmissionReport(link: SubmissionReportLink, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Blob> {
  signal.throwIfAborted()
  if (reportLinkExpired(link)) throw new ReportDownloadError('The report link has expired. Refresh the report link before downloading.', true)
  let response: Response
  try { response = await fetcher(link.url, { method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal }) }
  catch { signal.throwIfAborted(); throw new ReportDownloadError('The report could not be downloaded. Check your connection and retry.') }
  function rejectResponse(error: Error): never {
    // A rejected streaming response must stop transferring immediately, even
    // when an injected fetcher does not connect its body to the AbortSignal.
    try { void response.body?.cancel().catch(() => {}) } catch { /* No response body remains to cancel. */ }
    throw error
  }
  if (signal.aborted) {
    try { signal.throwIfAborted() } catch (error) { rejectResponse(error as Error) }
  }
  if (response.status !== 200) rejectResponse(new ReportDownloadError('The report link could not be used. Refresh the report link to check access and try again.', true))
  const length = Number(response.headers.get('Content-Length'))
  if (Number.isFinite(length) && length > SUBMISSION_REPORT_LIMIT) rejectResponse(new ReportDownloadError('The report exceeds the 25 MiB download limit.'))
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (type && type !== 'application/pdf' && type !== 'application/octet-stream') rejectResponse(new ReportDownloadError('The report was not a valid PDF. Ask the instructor to check this submission.'))
  const chunks: ArrayBuffer[] = []
  let size = 0
  try {
    if (response.body) {
      const reader = response.body.getReader()
      const cancel = () => { void reader.cancel().catch(() => {}) }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        while (true) {
          signal.throwIfAborted()
          const result = await reader.read()
          signal.throwIfAborted()
          if (result.done) break
          size += result.value.byteLength
          if (size > SUBMISSION_REPORT_LIMIT) {
            void reader.cancel().catch(() => {})
            throw new ReportDownloadError('The report exceeds the 25 MiB download limit.')
          }
          chunks.push(new Uint8Array(result.value).buffer)
        }
      } finally { signal.removeEventListener('abort', cancel); reader.releaseLock() }
    } else {
      const bytes = await response.arrayBuffer(); size = bytes.byteLength
      if (size > SUBMISSION_REPORT_LIMIT) throw new ReportDownloadError('The report exceeds the 25 MiB download limit.')
      chunks.push(bytes)
    }
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof ReportDownloadError) throw error
    throw new ReportDownloadError('The report download was interrupted. Check your connection and retry.')
  }
  signal.throwIfAborted()
  const blob = new Blob(chunks, { type: 'application/pdf' })
  if (size < 5 || await blob.slice(0, 5).text() !== '%PDF-') throw new ReportDownloadError('The report was not a valid PDF. Ask the instructor to check this submission.')
  signal.throwIfAborted()
  return blob
}
