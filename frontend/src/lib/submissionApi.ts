import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedUploadClient } from './authenticatedApiClient'
import { checkUploadCancellation, SubmissionUploadError, SUBMISSION_REPORT_MAX_BYTES, SUBMISSION_VIDEO_MAX_BYTES, uploadCancelled } from './submissionUpload'
import type { SubmissionUploadApi, SubmissionUploadReceipt, UploadFinalizationInput, UploadGrant, VerifiedUpload } from './submissionUpload'

export interface MockSubmissionUploadOptions {
  readonly delayMs?: number
  readonly failures?: { videoPut?: number; reportPut?: number; verify?: number; finalize?: number }
  readonly isOnline?: () => boolean
  readonly now?: () => Date
  readonly createSubmissionId?: () => string
  /** Await a local metadata-only receipt commit before claiming a confirmed demo submission. */
  readonly persistReceipt?: (receipt: SubmissionUploadReceipt, signal?: AbortSignal) => Promise<void>
}
const browserOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false
function online(check: () => boolean): void {
  if (!check()) throw new SubmissionUploadError('offline', 'You are offline. Your files and completed uploads are kept. Reconnect and retry.')
}
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  checkUploadCancellation(signal)
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(uploadCancelled()) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, ms)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/** Local-file transfer simulation, explicitly not R2 traffic. Progress counts bytes actually read. */
export function createMockSubmissionUploadApi({ delayMs = 70, failures = {}, isOnline = browserOnline,
  now = () => new Date(), createSubmissionId = () => `demo-submission-${crypto.randomUUID()}`, persistReceipt }: MockSubmissionUploadOptions = {}): SubmissionUploadApi {
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 5000 || Object.values(failures).some((count) => !Number.isInteger(count) || count! < 0 || count! > 100)) {
    throw new SubmissionUploadError('invalid', 'Use valid mock upload settings.', false)
  }
  const remaining = { videoPut: 0, reportPut: 0, verify: 0, finalize: 0, ...failures }
  const uploads = new Map<string, { kind: 'video' | 'report'; sizeBytes: number; contentType: string; complete: boolean; verified: VerifiedUpload | null }>()
  const receipts = new Map<string, SubmissionUploadReceipt>()
  let nextUpload = 0
  return {
    demo: true, supportsPerQuestion: true,
    async requestUpload(request, signal) {
      checkUploadCancellation(signal); online(isOnline); await wait(delayMs, signal); online(isOnline)
      const uploadId = `demo-upload-${++nextUpload}`
      uploads.set(uploadId, { kind: request.kind, sizeBytes: request.sizeBytes, contentType: request.contentType, complete: false, verified: null })
      return Object.freeze({ uploadId, uploadUrl: `https://mock-upload.invalid/${uploadId}`,
        requiredHeaders: Object.freeze({ 'Content-Type': request.contentType }),
        maxSizeBytes: request.kind === 'video' ? SUBMISSION_VIDEO_MAX_BYTES : SUBMISSION_REPORT_MAX_BYTES,
        expiresAt: new Date(now().getTime() + 30 * 60_000).toISOString() })
    },
    async put(grant, file, progress, signal) {
      checkUploadCancellation(signal); online(isOnline)
      const upload = uploads.get(grant.uploadId)
      if (!upload) throw new SubmissionUploadError('expired', 'The demo upload link expired. Retry for a new link.', true, true)
      const chunk = Math.max(1, Math.min(8 * 1024 * 1024, Math.ceil(file.size / 8)))
      const failure = upload.kind === 'video' ? 'videoPut' : 'reportPut'
      for (let offset = 0; offset < file.size; offset += chunk) {
        checkUploadCancellation(signal); online(isOnline)
        const bytes = await file.slice(offset, Math.min(file.size, offset + chunk)).arrayBuffer()
        await wait(delayMs, signal); checkUploadCancellation(signal); online(isOnline)
        progress(offset + bytes.byteLength)
        if (remaining[failure] > 0) {
          remaining[failure]--
          throw new SubmissionUploadError('unavailable', `The demo ${upload.kind} transfer was interrupted. Retry this file; completed uploads are kept.`)
        }
      }
      upload.complete = true
    },
    async verifyUpload(uploadId, signal) {
      checkUploadCancellation(signal); online(isOnline); await wait(delayMs, signal); online(isOnline)
      const upload = uploads.get(uploadId)
      if (!upload?.complete) throw new SubmissionUploadError('verification', 'This file has not finished transferring. Retry its upload.', true, true)
      if (remaining.verify > 0) { remaining.verify--; throw new SubmissionUploadError('verification', 'Demo verification failed. Retry verification; the file does not need another transfer.') }
      upload.verified ??= Object.freeze({ uploadId, submissionId: 'demo-active-submission', kind: upload.kind,
        status: 'verified', sizeBytes: upload.sizeBytes, contentType: upload.contentType, verifiedAt: now().toISOString() })
      return upload.verified
    },
    async finalize(input, signal) {
      checkUploadCancellation(signal); online(isOnline); await wait(delayMs, signal); online(isOnline)
      if (remaining.finalize > 0) { remaining.finalize--; throw new SubmissionUploadError('finalization', 'Demo submission confirmation failed. Retry Submit answers; verified files are kept.') }
      let receipt = receipts.get(input.operationId)
      if (!receipt) {
        receipt = Object.freeze({ demo: true, submissionId: createSubmissionId(),
          studentId: input.studentId, examId: input.examId, mode: input.mode, submittedAt: now().toISOString(), status: 'submitted',
          uploads: Object.freeze(input.uploads.map((upload) => Object.freeze({ ...upload }))) })
        receipts.set(input.operationId, receipt)
      }
      if (persistReceipt) await persistReceipt(receipt, signal)
      checkUploadCancellation(signal)
      return receipt
    },
  }
}

export interface RealSubmissionUploadOptions {
  readonly client: Pick<AuthenticatedUploadClient, 'post200'>
  readonly allowedR2Hosts: readonly string[]
  /** Required approved finalization integration. This module invents no endpoint. */
  readonly finalize: (input: UploadFinalizationInput, signal?: AbortSignal) => Promise<SubmissionUploadReceipt>
  readonly xhrFactory?: () => XMLHttpRequest
  readonly isOnline?: () => boolean
}
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
function invalidReply(): never { throw new SubmissionUploadError('unavailable', 'The upload service response could not be verified. Keep your files and try again.') }
function backendError(error: unknown): SubmissionUploadError {
  if (error instanceof SubmissionUploadError) return error
  if (error instanceof ApiClientError) {
    if (error.status === 401) return new SubmissionUploadError('denied', 'Your session expired. Sign in again before uploading.', false)
    if (error.status === 403) return new SubmissionUploadError('denied', 'This account cannot upload or replace this exam response. Check the exam deadline and permissions.', false)
    // 409: one attempt already used, report before video, or approved grades.
    if (error.status === 409) return new SubmissionUploadError('denied', 'This exam no longer accepts this upload. Return to My Exams to check your submission.', false)
    if (error.status === 410) return new SubmissionUploadError('expired', 'The upload expired. Retry to request a new upload link.', true, true)
    if (error.status === 422) return new SubmissionUploadError('verification', 'The stored file could not be verified. Retry to start a new upload, or choose a corrected file.', true, true)
  }
  return new SubmissionUploadError('unavailable', 'The upload service is unavailable. Your selected files and verified uploads are kept; retry later.')
}
function safeId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(value)) return invalidReply()
  return value
}
function validSignedUrl(value: unknown, hosts: readonly string[]): string {
  try {
    if (typeof value !== 'string' || value.length > 16_384 || /[\s\\]/.test(value)) return invalidReply()
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.port || !hosts.includes(url.hostname) ||
        !/^[a-f0-9]{64}$/i.test(url.searchParams.get('X-Amz-Signature') ?? '')) return invalidReply()
    return value
  } catch { return invalidReply() }
}
function parseGrant(raw: unknown, request: { kind: 'video' | 'report'; contentType: string; sizeBytes: number }, hosts: readonly string[]): UploadGrant {
  if (!record(raw) || !record(raw.requiredHeaders) || !Number.isInteger(raw.maxSizeBytes) ||
      Number(raw.maxSizeBytes) < request.sizeBytes || Number(raw.maxSizeBytes) > (request.kind === 'video' ? SUBMISSION_VIDEO_MAX_BYTES : SUBMISSION_REPORT_MAX_BYTES) ||
      typeof raw.expiresAt !== 'string' || !Number.isFinite(Date.parse(raw.expiresAt))) return invalidReply()
  const entries = Object.entries(raw.requiredHeaders)
  if (entries.length !== 1 || entries[0][0].toLowerCase() !== 'content-type' || entries[0][1] !== request.contentType) return invalidReply()
  return Object.freeze({ uploadId: safeId(raw.uploadId), uploadUrl: validSignedUrl(raw.uploadUrl, hosts),
    requiredHeaders: Object.freeze({ 'Content-Type': request.contentType }), maxSizeBytes: Number(raw.maxSizeBytes), expiresAt: raw.expiresAt })
}
function parseVerified(raw: unknown, uploadId: string): VerifiedUpload {
  if (!record(raw) || raw.uploadId !== uploadId || !Number.isSafeInteger(raw.submissionId) || Number(raw.submissionId) <= 0 ||
      !['video', 'report'].includes(String(raw.kind)) || raw.status !== 'verified' || !Number.isInteger(raw.sizeBytes) || Number(raw.sizeBytes) <= 0 ||
      typeof raw.contentType !== 'string' || !['video/webm', 'video/mp4', 'application/pdf'].includes(raw.contentType) ||
      typeof raw.verifiedAt !== 'string' || !Number.isFinite(Date.parse(raw.verifiedAt))) return invalidReply()
  return Object.freeze({ uploadId, submissionId: String(raw.submissionId), kind: raw.kind as 'video' | 'report', status: 'verified',
    sizeBytes: Number(raw.sizeBytes), contentType: raw.contentType, verifiedAt: raw.verifiedAt })
}

/**
 * Finalization for the hosted upload contract. POST /CompleteUpload already linked each
 * verified file to the student's active submission (schema sections 19 and 25), so the
 * receipt is built from those replies; nothing else is sent.
 */
export function confirmVerifiedUploads(input: UploadFinalizationInput, now: () => Date = () => new Date()): SubmissionUploadReceipt {
  const videos = input.uploads.filter((upload) => upload.kind === 'video')
  const submissionId = videos[0]?.submissionId
  if (input.mode !== 'whole-exam' || videos.length !== 1 || input.uploads.some((upload) => upload.submissionId !== submissionId)) {
    throw new SubmissionUploadError('finalization', 'Your video and report were not linked to the same submission. Upload them again before submitting.', true)
  }
  return Object.freeze({ demo: false, submissionId, studentId: input.studentId, examId: input.examId, mode: input.mode,
    submittedAt: now().toISOString(), status: 'submitted', uploads: Object.freeze(input.uploads.map((upload) => Object.freeze({ ...upload }))) })
}

/** VITE_R2_UPLOAD_HOSTS: comma-separated R2 S3 hostnames the browser may PUT to. Not a secret. */
export function r2UploadHosts(setting: string | undefined): string[] {
  return (setting ?? '').split(',').map((host) => host.trim()).filter(Boolean)
}

/** The real adapter, or null when no R2 upload host is configured (the page then uses the demo adapter). */
export function createHostedSubmissionUploadApi(client: Pick<AuthenticatedUploadClient, 'post200'>, setting: string | undefined): SubmissionUploadApi | null {
  const allowedR2Hosts = r2UploadHosts(setting)
  if (!allowedR2Hosts.length) return null
  return createRealSubmissionUploadApi({ client, allowedR2Hosts, finalize: async (input) => confirmVerifiedUploads(input) })
}

/** Real adapter. createHostedSubmissionUploadApi configures it for the student recording page. */
export function createRealSubmissionUploadApi({ client, allowedR2Hosts, finalize, xhrFactory = () => new XMLHttpRequest(),
  isOnline = browserOnline }: RealSubmissionUploadOptions): SubmissionUploadApi {
  const hosts = allowedR2Hosts.map((host) => host.toLowerCase())
  if (!hosts.length || hosts.some((host) => !/^[a-f0-9]{32}(?:\.[a-z0-9-]+)?\.r2\.cloudflarestorage\.com$/.test(host)) ||
      typeof client?.post200 !== 'function' || typeof finalize !== 'function') {
    throw new SubmissionUploadError('invalid', 'Real uploads need configured R2 hosts and an approved final submission integration.', false)
  }
  return {
    demo: false, supportsPerQuestion: false,
    async requestUpload(request, signal) {
      checkUploadCancellation(signal); online(isOnline)
      if (!/^[1-9][0-9]*$/.test(request.examId) || !Number.isSafeInteger(Number(request.examId))) {
        throw new SubmissionUploadError('invalid', 'This exam ID cannot be sent safely through the current upload contract.', false)
      }
      try { return parseGrant(await client.post200('/UploadUrl', { examId: Number(request.examId), kind: request.kind,
        contentType: request.contentType, sizeBytes: request.sizeBytes }, signal), request, hosts) }
      catch (error) { checkUploadCancellation(signal); throw backendError(error) }
    },
    put(grant, file, progress, signal) {
      try { checkUploadCancellation(signal); online(isOnline); validSignedUrl(grant.uploadUrl, hosts) }
      catch (error) { return Promise.reject(error) }
      const headers = Object.entries(grant.requiredHeaders)
      const fileType = file.type.split(';', 1)[0].trim().toLowerCase() || (file.type === '' && /\.pdf$/i.test(file.name) ? 'application/pdf' : '')
      if (headers.length !== 1 || headers[0][0].toLowerCase() !== 'content-type' ||
          !['video/webm', 'video/mp4', 'application/pdf'].includes(headers[0][1]) || headers[0][1] !== fileType || file.size <= 0 || file.size > grant.maxSizeBytes) {
        return Promise.reject(new SubmissionUploadError('invalid', 'The upload headers or file size could not be verified.', false))
      }
      return new Promise((resolve, reject) => {
        let xhr: XMLHttpRequest
        try { xhr = xhrFactory() } catch { reject(new SubmissionUploadError('unavailable', 'This browser cannot start the upload. Try another supported browser.')); return }
        let settled = false
        const cleanup = () => { signal?.removeEventListener('abort', abort); xhr.onload = xhr.onerror = xhr.onabort = xhr.ontimeout = null; xhr.upload.onprogress = null }
        const fail = (error: unknown) => { if (!settled) { settled = true; cleanup(); reject(error) } }
        const abort = () => { try { xhr.abort() } finally { fail(uploadCancelled()) } }
        signal?.addEventListener('abort', abort, { once: true })
        xhr.onload = () => {
          if (settled) return
          if (xhr.status === 403) { fail(new SubmissionUploadError('expired', 'The signed upload link expired or was rejected. Retry to request a new link.', true, true)); return }
          if (xhr.status < 200 || xhr.status >= 300) { fail(new SubmissionUploadError('unavailable', 'The file transfer failed. Retry this file; verified files are kept.')); return }
          if (xhr.responseURL) {
            try { if (new URL(xhr.responseURL).origin !== new URL(grant.uploadUrl).origin) return fail(new SubmissionUploadError('unavailable', 'The upload destination changed unexpectedly. Keep your file and try again.')) }
            catch { return fail(new SubmissionUploadError('unavailable', 'The upload destination could not be verified.')) }
          }
          settled = true; cleanup(); resolve()
        }
        xhr.onerror = () => fail(new SubmissionUploadError(isOnline() ? 'unavailable' : 'offline', 'The network interrupted this file. Reconnect and retry; completed uploads are kept.'))
        xhr.ontimeout = () => fail(new SubmissionUploadError('unavailable', 'This file transfer timed out. Retry while the upload link is valid.'))
        xhr.onabort = () => fail(uploadCancelled())
        xhr.upload.onprogress = (event) => { if (!settled && event.lengthComputable) progress(Math.min(file.size, Math.max(0, event.loaded))) }
        try {
          xhr.open('PUT', grant.uploadUrl, true); xhr.withCredentials = false; xhr.timeout = 30 * 60_000
          for (const [name, value] of headers) xhr.setRequestHeader(name, value)
          // No Authorization header: only the presigned URL authorizes R2.
          xhr.send(file)
        } catch { fail(new SubmissionUploadError('unavailable', 'The file transfer could not start. Keep the file and retry.')) }
      })
    },
    async verifyUpload(uploadId, signal) {
      checkUploadCancellation(signal); online(isOnline)
      try { return parseVerified(await client.post200('/CompleteUpload', { uploadId: safeId(uploadId) }, signal), uploadId) }
      catch (error) { checkUploadCancellation(signal); throw backendError(error) }
    },
    async finalize(input, signal) {
      checkUploadCancellation(signal); online(isOnline)
      if (input.mode !== 'whole-exam' || input.examId === 'practice') throw new SubmissionUploadError('invalid', 'The current cloud contract supports one whole-exam video only.', false)
      // The injected implementation must enforce authorization and durable idempotency.
      try { return await finalize(input, signal) }
      catch (error) { checkUploadCancellation(signal); if (error instanceof SubmissionUploadError) throw error; throw new SubmissionUploadError('finalization', 'Submission is not confirmed. Retry Submit answers; verified uploads are kept.') }
    },
  }
}
