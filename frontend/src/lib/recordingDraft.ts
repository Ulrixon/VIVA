import { RECORDING_TRANSCRIPT_MAX_LENGTH, snapshotRecordingFile, snapshotRecordingSubmissionContext } from './recordingSubmission'
import type { RecordingFile, RecordingMode, RecordingSubmissionContext } from './recordingSubmission'

export interface RecordingDraftAnswer {
  readonly questionId: string | null
  readonly take: RecordingFile | null
  readonly transcript: string
}
export interface RecordingDraftUploadSelection {
  readonly report: File | null
  readonly externalVideo: File | null
  readonly videoSource: 'recording' | 'file'
  readonly questionFiles?: Readonly<Record<string, File>>
}
export interface RecordingDraft extends RecordingSubmissionContext {
  readonly mode: RecordingMode
  readonly answers: readonly RecordingDraftAnswer[]
  readonly savedAt: string
  readonly uploadSelection?: RecordingDraftUploadSelection
}
export interface RecordingDraftStore {
  load(signal?: AbortSignal): Promise<RecordingDraft | null>
  save(draft: RecordingDraft, signal?: AbortSignal): Promise<RecordingDraft>
  remove(signal?: AbortSignal): Promise<void>
}
export interface RecordingDraftStoreOptions {
  readonly factory?: IDBFactory | null
  readonly databaseName?: string
}
export class RecordingDraftError extends Error {
  readonly code: 'invalid' | 'context' | 'unavailable' | 'quota' | 'storage'
  constructor(code: RecordingDraftError['code'], message: string) {
    super(message)
    this.name = 'RecordingDraftError'
    this.code = code
  }
}

const DATABASE = 'viva-recording-drafts-v1'
const STORE = 'drafts'
function invalid(): never { throw new RecordingDraftError('invalid', 'The draft could not be verified. Your current answers have not been changed.') }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) }
function cancelled(): DOMException { return new DOMException('Draft operation cancelled.', 'AbortError') }
function storageError(error: unknown): RecordingDraftError {
  if (error instanceof RecordingDraftError) return error
  const name = record(error) ? error.name : ''
  if (name === 'QuotaExceededError') return new RecordingDraftError('quota', 'There is not enough browser storage for this draft. Download your recordings or free space, then try again. The previous saved draft is unchanged.')
  if (name === 'SecurityError' || name === 'NotAllowedError') return new RecordingDraftError('unavailable', 'Draft storage is blocked in this browser. Allow site storage or download your recordings before leaving.')
  return new RecordingDraftError('storage', 'The draft operation failed. Keep this page open or download your recordings, then try again.')
}

/** Incomplete answers and both recording modes may coexist in a local draft. */
export function validateRecordingDraft(value: unknown, context: RecordingSubmissionContext): RecordingDraft {
  const bound = snapshotRecordingSubmissionContext(context)
  if (!record(value)) return invalid()
  if (value.studentId !== bound.studentId || value.examId !== bound.examId || !Array.isArray(value.questionIds) ||
      value.questionIds.length !== bound.questionIds.length || value.questionIds.some((id, index) => id !== bound.questionIds[index])) {
    throw new RecordingDraftError('context', 'This draft belongs to another student, exam, or question list. Your current answers have not been changed.')
  }
  if ((value.mode !== 'whole-exam' && value.mode !== 'per-question') || !Array.isArray(value.answers) ||
      value.answers.length > bound.questionIds.length + 1 || typeof value.savedAt !== 'string' ||
      !Number.isFinite(Date.parse(value.savedAt)) || new Date(value.savedAt).toISOString() !== value.savedAt) return invalid()
  const keys = new Set<string | null>()
  const answers: RecordingDraftAnswer[] = []
  for (const answer of value.answers) {
    if (!record(answer) || (answer.questionId !== null && (typeof answer.questionId !== 'string' || !bound.questionIds.includes(answer.questionId))) ||
        keys.has(answer.questionId as string | null) || typeof answer.transcript !== 'string' || answer.transcript.length > RECORDING_TRANSCRIPT_MAX_LENGTH) return invalid()
    let take: RecordingFile | null = null
    if (answer.take !== null) {
      try { take = snapshotRecordingFile(answer.take as RecordingFile) }
      catch { return invalid() }
    }
    const questionId = answer.questionId as string | null
    keys.add(questionId)
    // Explicit fields strip transient preview URLs and any unrelated input data.
    answers.push(Object.freeze({ questionId, take, transcript: answer.transcript }))
  }
  answers.sort((left, right) => left.questionId === null ? -1 : right.questionId === null ? 1 :
    bound.questionIds.indexOf(left.questionId) - bound.questionIds.indexOf(right.questionId))
  let uploadSelection: RecordingDraftUploadSelection | undefined
  if (value.uploadSelection !== undefined) {
    const selection = value.uploadSelection
    if (!record(selection) || (selection.videoSource !== 'recording' && selection.videoSource !== 'file')) return invalid()
    const valid = (file: unknown, kind: 'video' | 'report') => file === null || (typeof File !== 'undefined' && file instanceof File && file.size > 0 &&
      file.size <= (kind === 'video' ? 524_288_000 : 26_214_400) && (kind === 'video' ? /^video\/(webm|mp4)(;|$)/.test(file.type)
        : file.type === 'application/pdf' || (file.type === '' && /\.pdf$/i.test(file.name))))
    if (!valid(selection.report, 'report') || !valid(selection.externalVideo, 'video')) return invalid()
    const questionFiles: Record<string, File> = {}
    if (selection.questionFiles !== undefined) {
      if (!record(selection.questionFiles)) return invalid()
      for (const [id, file] of Object.entries(selection.questionFiles)) {
        if (!bound.questionIds.includes(id) || !file || !valid(file, 'video')) return invalid()
        questionFiles[id] = file as File
      }
    }
    uploadSelection = Object.freeze({ report: selection.report as File | null, externalVideo: selection.externalVideo as File | null,
      videoSource: selection.videoSource, ...(selection.questionFiles ? { questionFiles: Object.freeze(questionFiles) } : {}) })
  }
  return Object.freeze({ ...bound, mode: value.mode, answers: Object.freeze(answers), savedAt: value.savedAt,
    ...(uploadSelection ? { uploadSelection } : {}) })
}

/**
 * Real IndexedDB persistence, scoped by authenticated student and exam.
 * File bytes use structured clone; preview URLs, sessions and credentials are never saved.
 * Each replacement/removal commits atomically. No in-memory fallback claims a saved draft.
 */
export function createBrowserRecordingDraftStore(context: RecordingSubmissionContext,
  options: RecordingDraftStoreOptions = {}): RecordingDraftStore {
  const bound = snapshotRecordingSubmissionContext(context)
  const key = `${bound.studentId}:${bound.examId}`
  const databaseName = options.databaseName ?? DATABASE
  let factory: IDBFactory | null = null
  try { factory = options.factory === undefined ? globalThis.indexedDB ?? null : options.factory }
  catch { /* Browser storage can be blocked even before opening it. */ }
  if (!databaseName || databaseName.length > 128) throw new RecordingDraftError('invalid', 'Use a valid draft storage name.')

  function open(signal?: AbortSignal): Promise<IDBDatabase> {
    if (signal?.aborted) return Promise.reject(cancelled())
    if (!factory) return Promise.reject(new RecordingDraftError('unavailable', 'Draft storage is unavailable in this browser. Download your recordings before leaving.'))
    return new Promise((resolve, reject) => {
      let settled = false
      const finishError = (error: unknown) => {
        if (settled) return
        settled = true
        signal?.removeEventListener('abort', abort)
        reject(error)
      }
      const abort = () => finishError(cancelled())
      let request: IDBOpenDBRequest
      try { request = factory!.open(databaseName, 1) }
      catch (error) { finishError(storageError(error)); return }
      signal?.addEventListener('abort', abort, { once: true })
      request.onupgradeneeded = () => {
        if (settled || signal?.aborted) { try { request.transaction?.abort() } catch { /* Already finished. */ }; return }
        try { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' }) }
        catch (error) { try { request.transaction?.abort() } catch { /* Still report failure. */ }; finishError(storageError(error)) }
      }
      request.onerror = () => finishError(storageError(request.error))
      request.onblocked = () => finishError(new RecordingDraftError('unavailable', 'Another tab is blocking draft storage. Close other VIVA tabs and try again.'))
      request.onsuccess = () => {
        const database = request.result
        database.onversionchange = () => database.close()
        if (settled || signal?.aborted) { database.close(); finishError(cancelled()); return }
        settled = true
        signal?.removeEventListener('abort', abort)
        resolve(database)
      }
    })
  }

  async function operation<T>(mode: IDBTransactionMode, requestFor: (store: IDBObjectStore) => IDBRequest,
    resultFor: (value: unknown) => T, signal?: AbortSignal): Promise<T> {
    const database = await open(signal)
    if (signal?.aborted) { database.close(); throw cancelled() }
    return new Promise((resolve, reject) => {
      let transaction: IDBTransaction
      try { transaction = database.transaction(STORE, mode) }
      catch (error) { database.close(); reject(storageError(error)); return }
      let result: T, failure: unknown = null, settled = false
      const cleanup = () => { signal?.removeEventListener('abort', abort); database.close() }
      const finishError = (error: unknown) => {
        if (settled) return
        settled = true; cleanup(); reject(error)
      }
      const abort = () => { try { transaction.abort() } catch { /* An already committed transaction cannot be undone. */ } }
      signal?.addEventListener('abort', abort, { once: true })
      transaction.onabort = () => finishError(signal?.aborted ? cancelled() : storageError(failure ?? transaction.error))
      transaction.onerror = () => { failure ??= transaction.error }
      transaction.oncomplete = () => { if (!settled) { settled = true; cleanup(); resolve(result) } }
      let request: IDBRequest
      try { request = requestFor(transaction.objectStore(STORE)) }
      catch (error) {
        failure = storageError(error)
        try { transaction.abort() } catch { finishError(failure) }
        return
      }
      request.onerror = () => { failure = request.error }
      request.onsuccess = () => {
        try { result = resultFor(request.result) }
        catch (error) { failure = error; try { transaction.abort() } catch { finishError(storageError(error)) } }
      }
    })
  }

  return {
    load(signal) {
      return operation('readonly', (store) => store.get(key), (value) => {
        if (value === undefined) return null
        if (!record(value) || value.key !== key) return invalid()
        return validateRecordingDraft(value.draft, bound)
      }, signal)
    },
    save(draft, signal) {
      let snapshot: RecordingDraft
      try { snapshot = validateRecordingDraft(draft, bound) }
      catch (error) { return Promise.reject(error) }
      return operation('readwrite', (store) => store.put({ key, draft: snapshot }), () => snapshot, signal)
    },
    remove(signal) { return operation('readwrite', (store) => store.delete(key), () => undefined, signal) },
  }
}
