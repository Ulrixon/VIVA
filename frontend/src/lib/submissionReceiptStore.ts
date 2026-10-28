import { snapshotRecordingSubmissionContext } from './recordingSubmission'
import type { RecordingSubmissionContext } from './recordingSubmission'
import type { SubmissionUploadReceipt, VerifiedSubmissionAsset } from './submissionUpload'

const STORE = 'receipts'
const DATABASE = 'viva-demo-submission-receipts-v1'
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,160}$/.test(value)
const timestamp = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
const invalid = (): never => { throw new Error('The saved demo submission could not be verified.') }

/** Metadata only. Never persist signed URLs, credentials, video bytes or arbitrary response fields here. */
export function validateDemoSubmissionReceipt(value: unknown, context: RecordingSubmissionContext): SubmissionUploadReceipt {
  const bound = snapshotRecordingSubmissionContext(context)
  if (!object(value) || value.demo !== true || value.studentId !== bound.studentId || value.examId !== bound.examId ||
      !identifier(value.submissionId) || (value.mode !== 'whole-exam' && value.mode !== 'per-question') ||
      !timestamp(value.submittedAt) || !['submitted', 'transcribing'].includes(String(value.status)) || !Array.isArray(value.uploads)) return invalid()
  const expectedVideos = value.mode === 'whole-exam' ? 1 : bound.questionIds.length
  if (value.uploads.length !== expectedVideos + 1) return invalid()
  const assets = new Set<string>(), questionIds = new Set<string | null>()
  const uploads: VerifiedSubmissionAsset[] = []
  let reportCount = 0
  for (const asset of value.uploads) {
    if (!object(asset) || !identifier(asset.assetId) || assets.has(asset.assetId) || !identifier(asset.uploadId) ||
        !identifier(asset.submissionId) || asset.status !== 'verified' || !timestamp(asset.verifiedAt) ||
        !Number.isSafeInteger(asset.sizeBytes) || (asset.sizeBytes as number) <= 0 ||
        (asset.kind !== 'video' && asset.kind !== 'report')) return invalid()
    if (asset.kind === 'report') {
      if (asset.questionId !== null || asset.contentType !== 'application/pdf' || (asset.sizeBytes as number) > 26_214_400) return invalid()
      reportCount++
    } else {
      if (!['video/webm', 'video/mp4'].includes(String(asset.contentType)) || (asset.sizeBytes as number) > 524_288_000 ||
          (value.mode === 'whole-exam' ? asset.questionId !== null : typeof asset.questionId !== 'string' || !bound.questionIds.includes(asset.questionId)) ||
          questionIds.has(asset.questionId as string | null)) return invalid()
      questionIds.add(asset.questionId as string | null)
    }
    assets.add(asset.assetId)
    uploads.push(Object.freeze({ assetId: asset.assetId, questionId: asset.questionId as string | null, uploadId: asset.uploadId,
      submissionId: asset.submissionId, kind: asset.kind, status: 'verified', sizeBytes: asset.sizeBytes as number,
      contentType: asset.contentType as string, verifiedAt: asset.verifiedAt }))
  }
  if (reportCount !== 1 || questionIds.size !== expectedVideos) return invalid()
  return Object.freeze({ demo: true, submissionId: value.submissionId, studentId: bound.studentId, examId: bound.examId,
    mode: value.mode, submittedAt: value.submittedAt, status: value.status as 'submitted' | 'transcribing', uploads: Object.freeze(uploads) })
}

/** A local mock-server receipt survives refresh, scoped to this student and exam. */
export function createDemoSubmissionReceiptStore(context: RecordingSubmissionContext) {
  const bound = snapshotRecordingSubmissionContext(context), key = `${bound.studentId}:${bound.examId}`
  async function operation<T>(mode: IDBTransactionMode, action: 'get' | 'put' | 'delete', receipt: SubmissionUploadReceipt | null,
    signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    return new Promise((resolve, reject) => {
      let database: IDBDatabase | null = null, transaction: IDBTransaction | null = null, settled = false, result: unknown = null
      const fail = (error: unknown) => {
        if (settled) return
        settled = true; signal?.removeEventListener('abort', abort); database?.close()
        reject(error)
      }
      const abort = () => {
        try { transaction?.abort() } catch { /* A committed transaction cannot be undone. */ }
        fail(new DOMException('Cancelled', 'AbortError'))
      }
      signal?.addEventListener('abort', abort, { once: true })
      let opening: IDBOpenDBRequest
      try { opening = indexedDB.open(DATABASE, 1) }
      catch { fail(new Error('Browser storage is unavailable. The demo submission has not been confirmed.')); return }
      opening.onblocked = () => fail(new Error('Close other VIVA tabs and retry storing the demo submission.'))
      opening.onerror = () => fail(new Error('The demo submission could not be stored on this device.'))
      opening.onupgradeneeded = () => {
        if (settled) { try { opening.transaction?.abort() } catch { /* Already retired. */ }; return }
        if (!opening.result.objectStoreNames.contains(STORE)) opening.result.createObjectStore(STORE, { keyPath: 'key' })
      }
      opening.onsuccess = () => {
        database = opening.result
        if (settled) { database.close(); return }
        database.onversionchange = () => database?.close()
        try {
          transaction = database.transaction(STORE, mode)
          const store = transaction.objectStore(STORE)
          const request = action === 'get' ? store.get(key) : action === 'delete' ? store.delete(key)
            : store.put({ key, questionIds: [...bound.questionIds], receipt })
          request.onsuccess = () => {
            if (action !== 'get' || request.result === undefined) { result = action === 'put' ? receipt : null; return }
            try {
              const row = request.result
              if (!object(row) || row.key !== key || !Array.isArray(row.questionIds) ||
                  row.questionIds.length !== bound.questionIds.length || row.questionIds.some((id, index) => id !== bound.questionIds[index])) return invalid()
              result = validateDemoSubmissionReceipt(row.receipt, bound)
            } catch (error) { try { transaction?.abort() } catch { /* Already finished. */ }; fail(error) }
          }
          request.onerror = () => fail(new Error('The demo submission could not be stored or loaded. Free browser storage and retry.'))
          transaction.onabort = () => fail(new Error('The demo submission storage operation was interrupted. Try again.'))
          transaction.oncomplete = () => {
            if (settled) return
            settled = true; signal?.removeEventListener('abort', abort); database?.close(); resolve(result as T)
          }
        } catch { fail(new Error('The demo submission could not be stored or loaded.')) }
      }
    })
  }
  return {
    load: (signal?: AbortSignal) => operation<SubmissionUploadReceipt | null>('readonly', 'get', null, signal),
    save: (receipt: SubmissionUploadReceipt, signal?: AbortSignal) => operation<SubmissionUploadReceipt>('readwrite', 'put', validateDemoSubmissionReceipt(receipt, bound), signal),
    remove: (signal?: AbortSignal) => operation<null>('readwrite', 'delete', null, signal),
  }
}
