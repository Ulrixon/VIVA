import { snapshotRecordingSubmissionContext, RECORDING_TRANSCRIPT_MAX_LENGTH } from './recordingSubmission'
import type { RecordingMode, RecordingSubmissionContext } from './recordingSubmission'

export const SUBMISSION_VIDEO_MAX_BYTES = 524_288_000
export const SUBMISSION_REPORT_MAX_BYTES = 26_214_400
export type SubmissionUploadContext = RecordingSubmissionContext
export type SubmissionFileKind = 'video' | 'report'
export interface SubmissionVideo {
  readonly id: string
  readonly questionId: string | null
  readonly file: File
  readonly transcript: string
  readonly durationMs: number | null
}
export interface SubmissionUploadInput extends SubmissionUploadContext {
  readonly mode: RecordingMode
  readonly videos: readonly SubmissionVideo[]
  readonly report: File | null
}
export interface UploadGrant {
  readonly uploadId: string
  readonly uploadUrl: string
  readonly requiredHeaders: Readonly<Record<string, string>>
  readonly maxSizeBytes: number
  readonly expiresAt: string
}
export interface VerifiedUpload {
  readonly questionReceipt?: string
  readonly uploadId: string
  readonly submissionId?: string
  readonly kind: SubmissionFileKind
  readonly status: 'verified'
  readonly sizeBytes: number
  readonly contentType: string
  readonly verifiedAt: string
}
export interface VerifiedSubmissionAsset extends VerifiedUpload {
  readonly assetId: string
  readonly questionId: string | null
}
export interface SubmissionUploadReceipt {
  readonly demo: boolean
  readonly submissionId: string
  readonly studentId: string
  readonly examId: string
  readonly mode: RecordingMode
  readonly submittedAt: string
  readonly status: 'submitted' | 'transcribing'
  readonly backendStatus?: 'uploaded' | 'transcribing' | 'ready_for_grading' | 'graded' | 'approved' | 'error'
  readonly uploads: readonly VerifiedSubmissionAsset[]
}
export interface UploadFinalizationInput extends SubmissionUploadContext {
  readonly mode: RecordingMode
  readonly operationId: string
  readonly uploads: readonly VerifiedSubmissionAsset[]
  readonly transcripts: readonly { readonly assetId: string; readonly questionId: string | null; readonly text: string; readonly durationMs: number | null }[]
}
export interface SubmissionUploadApi {
  readonly demo: boolean
  readonly supportsPerQuestion: boolean
  requestUpload(request: { examId: string; kind: SubmissionFileKind; contentType: string; sizeBytes: number; questionId?: string }, signal?: AbortSignal): Promise<UploadGrant>
  put(grant: UploadGrant, file: File, progress: (loadedBytes: number) => void, signal?: AbortSignal): Promise<void>
  verifyUpload(uploadId: string, signal?: AbortSignal): Promise<VerifiedUpload>
  finalize(input: UploadFinalizationInput, signal?: AbortSignal): Promise<SubmissionUploadReceipt>
}
export type UploadAssetPhase = 'idle' | 'requesting' | 'uploading' | 'verifying' | 'verified' | 'error'
export interface UploadAssetSnapshot {
  readonly id: string
  readonly kind: SubmissionFileKind
  readonly fileName: string
  readonly totalBytes: number
  readonly loadedBytes: number
  readonly phase: UploadAssetPhase
  readonly error: string | null
  readonly retryable: boolean
}
export interface SubmissionUploadSnapshot {
  readonly status: 'idle' | 'validating' | 'uploading' | 'uploaded' | 'finalizing' | 'submitted' | 'error' | 'cancelled'
  readonly assets: readonly UploadAssetSnapshot[]
  readonly error: string | null
  readonly errorStage: 'validation' | 'upload' | 'finalization' | null
  readonly receipt: SubmissionUploadReceipt | null
}
export interface SubmissionUploadController {
  getSnapshot(): SubmissionUploadSnapshot
  getServerSnapshot(): SubmissionUploadSnapshot
  subscribe(listener: () => void): () => void
  matchesAsset(id: string, file: File): boolean
  upload(input: SubmissionUploadInput): Promise<void>
  retry(): Promise<void>
  finalize(): Promise<SubmissionUploadReceipt>
  cancel(): void
  reset(): void
}
export class SubmissionUploadError extends Error {
  readonly code: 'invalid' | 'context' | 'busy' | 'offline' | 'expired' | 'denied' | 'unavailable' | 'verification' | 'finalization'
  readonly retryable: boolean
  readonly restartUpload: boolean
  constructor(code: SubmissionUploadError['code'], message: string, retryable = true, restartUpload = false) {
    super(message); this.name = 'SubmissionUploadError'; this.code = code; this.retryable = retryable; this.restartUpload = restartUpload
  }
}
const invalid = (message: string): never => { throw new SubmissionUploadError('invalid', message, false) }
export function submissionContentType(file: File, kind: SubmissionFileKind): string {
  const type = file.type.split(';', 1)[0].trim().toLowerCase()
  return kind === 'report' ? 'application/pdf' : type
}
export function validateSubmissionVideo(file: File): void {
  if (typeof File === 'undefined' || !(file instanceof File) || file.size <= 0 || file.size > SUBMISSION_VIDEO_MAX_BYTES ||
      !['video/webm', 'video/mp4'].includes(submissionContentType(file, 'video'))) {
    invalid('Choose a non-empty MP4 or WebM video no larger than 500 MiB.')
  }
}
export function uploadCancelled(): DOMException { return new DOMException('Upload operation cancelled.', 'AbortError') }
export function checkUploadCancellation(signal?: AbortSignal): void { if (signal?.aborted) throw uploadCancelled() }
export async function validateSubmissionReport(file: File, signal?: AbortSignal): Promise<void> {
  checkUploadCancellation(signal)
  if (typeof File === 'undefined' || !(file instanceof File) || file.size < 5 || file.size > SUBMISSION_REPORT_MAX_BYTES ||
      !(file.type.toLowerCase() === 'application/pdf' || (file.type === '' && /\.pdf$/i.test(file.name)))) {
    invalid('Choose a non-empty PDF report no larger than 25 MiB.')
  }
  let bytes: Uint8Array
  try { bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer()) }
  catch { checkUploadCancellation(signal); return invalid('The PDF report could not be read. Select it again.') }
  checkUploadCancellation(signal)
  if (String.fromCharCode(...bytes) !== '%PDF-') invalid('The report does not have a valid PDF header. Choose a PDF file.')
}
export async function validateSubmissionFile(file: File, kind: SubmissionFileKind, signal?: AbortSignal): Promise<void> {
  checkUploadCancellation(signal)
  if (kind === 'report') await validateSubmissionReport(file, signal)
  else validateSubmissionVideo(file)
}

interface Asset {
  id: string; key: string; questionId: string | null; kind: SubmissionFileKind; file: File
  loadedBytes: number; phase: UploadAssetPhase; error: string | null; retryable: boolean
  grant: UploadGrant | null; uploadId: string | null; putComplete: boolean; verified: VerifiedUpload | null
}
const INITIAL: SubmissionUploadSnapshot = Object.freeze({ status: 'idle', assets: Object.freeze([]), error: null, errorStage: null, receipt: null })
function safeError(error: unknown, finalization = false): SubmissionUploadError {
  if (error instanceof SubmissionUploadError) return error
  return new SubmissionUploadError(finalization ? 'finalization' : 'unavailable', finalization
    ? 'Submission is not confirmed. Your uploads are verified; retry Submit answers without uploading them again.'
    : 'The upload could not finish. Your files and completed uploads are kept; retry the failed operation.')
}
const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

/** Separate upload/verification from explicit final submission; transferred bytes alone never submit. */
export function createSubmissionUploadController({ context, api, now = () => Date.now(),
  createOperationId = () => crypto.randomUUID() }: { context: SubmissionUploadContext; api: SubmissionUploadApi; now?: () => number; createOperationId?: () => string }): SubmissionUploadController {
  const bound = snapshotRecordingSubmissionContext(context)
  let snapshot = INITIAL, currentInput: SubmissionUploadInput | null = null
  let planKey = '', videoKey = '', operationId = '', nextFile = 0, serial = 0
  let selected: Asset[] = []
  let readyForFinalize = false
  const fileIds = new WeakMap<File, number>(), cache = new Map<string, Asset>(), listeners = new Set<() => void>()
  let pending: { kind: 'upload' | 'finalize'; key: string; controller: AbortController; serial: number; promise: Promise<unknown> } | null = null
  const idFor = (file: File) => { let id = fileIds.get(file); if (id === undefined) { fileIds.set(file, ++nextFile); id = nextFile }; return id }
  function update(change: Partial<SubmissionUploadSnapshot>) {
    snapshot = Object.freeze({ ...snapshot, ...change, assets: Object.freeze(selected.map((asset) => Object.freeze({
      id: asset.id, kind: asset.kind, fileName: asset.file.name, totalBytes: asset.file.size, loadedBytes: asset.loadedBytes,
      phase: asset.phase, error: asset.error, retryable: asset.retryable,
    }))) })
    for (const listener of listeners) listener()
  }
  function inputSnapshot(input: SubmissionUploadInput): SubmissionUploadInput {
    if (!input || typeof input !== 'object') return invalid('Choose your video and PDF report before uploading.')
    if (input.studentId !== bound.studentId || input.examId !== bound.examId || !Array.isArray(input.questionIds) ||
        input.questionIds.length !== bound.questionIds.length || input.questionIds.some((id, index) => id !== bound.questionIds[index])) {
      throw new SubmissionUploadError('context', 'These files belong to another student or exam. Reopen the correct exam.', false)
    }
    if (input.mode !== 'whole-exam' && input.mode !== 'per-question') return invalid('Choose how you are answering the exam.')
    if (!api.supportsPerQuestion && input.mode === 'per-question') return invalid('This upload service accepts one whole-exam video. Keep your saved question videos.')
    if (!api.demo && input.examId === 'practice') return invalid('Practice recordings cannot be submitted to the hosted exam API.')
    const count = input.mode === 'whole-exam' ? 1 : bound.questionIds.length
    if (!Array.isArray(input.videos) || input.videos.length !== count) return invalid('Select one whole-exam video or record a video for every question.')
    const ids = new Set<string>(), questions = new Set<string>(), files = new Set<File>()
    const videos = input.videos.map((video) => {
      if (!video || typeof video.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(video.id) || video.id === 'report' || ids.has(video.id)) return invalid('Each video needs its own answer selection.')
      if (input.mode === 'whole-exam' ? video.questionId !== null : typeof video.questionId !== 'string' || !bound.questionIds.includes(video.questionId) || questions.has(video.questionId)) return invalid('Record a separate video for every selected question.')
      validateSubmissionVideo(video.file)
      if (files.has(video.file)) return invalid('Use a separate video file for each question.')
      if (typeof video.transcript !== 'string' || video.transcript.length > RECORDING_TRANSCRIPT_MAX_LENGTH ||
          (video.durationMs !== null && (!Number.isFinite(video.durationMs) || video.durationMs <= 0))) return invalid('Review the video metadata and transcript before uploading.')
      ids.add(video.id); files.add(video.file); if (video.questionId !== null) questions.add(video.questionId)
      return Object.freeze({ ...video, transcript: video.transcript.trim() })
    })
    if (!(input.report instanceof File)) return invalid('Select a written report in PDF format before uploading.')
    if (input.mode === 'per-question') {
      if (videos.reduce((sum, item) => sum + item.file.size, 0) > SUBMISSION_VIDEO_MAX_BYTES) return invalid('The question videos together exceed the 500 MiB exam limit.')
      videos.sort((left, right) => bound.questionIds.indexOf(left.questionId!) - bound.questionIds.indexOf(right.questionId!))
    }
    return Object.freeze({ ...bound, mode: input.mode, videos: Object.freeze(videos), report: input.report })
  }
  function select(input: SubmissionUploadInput): string {
    const nextVideoKey = JSON.stringify([input.mode, input.videos.map((video) => [video.id, video.questionId, idFor(video.file)])])
    // A new video completion can replace the active submission. Its report must be re-associated.
    if (videoKey && nextVideoKey !== videoKey) for (const [key, asset] of cache) { if (asset.kind === 'report') cache.delete(key) }
    videoKey = nextVideoKey
    const descriptions = [...input.videos.map((video) => ({ id: video.id, questionId: video.questionId, file: video.file, kind: 'video' as const })),
      { id: 'report', questionId: null, file: input.report!, kind: 'report' as const }]
    selected = descriptions.map((description) => {
      const key = JSON.stringify([input.mode, description.id, description.questionId, idFor(description.file)])
      let asset = cache.get(key)
      if (!asset) {
        asset = { ...description, key, loadedBytes: 0, phase: 'idle', error: null, retryable: true, grant: null, uploadId: null, putComplete: false, verified: null }
        cache.set(key, asset)
      }
      return asset
    })
    const kept = new Set(selected.map((asset) => asset.key))
    for (const key of cache.keys()) if (!kept.has(key)) cache.delete(key)
    return JSON.stringify([videoKey, idFor(input.report!), input.videos.map((video) => [video.transcript, video.durationMs])])
  }
  function verifyReply(reply: VerifiedUpload, asset: Asset): VerifiedUpload {
    if (!reply || reply.uploadId !== asset.uploadId || reply.kind !== asset.kind || reply.status !== 'verified' ||
        reply.sizeBytes !== asset.file.size || reply.contentType !== submissionContentType(asset.file, asset.kind) ||
        (api.demo && (typeof reply.submissionId !== 'string' || !reply.submissionId)) ||
        (!api.demo && asset.questionId !== null && !reply.questionReceipt) || !Number.isFinite(Date.parse(reply.verifiedAt))) {
      throw new SubmissionUploadError('verification', 'The backend upload result could not be verified. Retry verification before submitting.')
    }
    return Object.freeze({ ...reply })
  }
  function upload(input: SubmissionUploadInput): Promise<void> {
    let value: SubmissionUploadInput
    try { value = inputSnapshot(input) } catch (error) {
      if (!pending) { currentInput = null; readyForFinalize = false; update({ status: 'error', error: safeError(error).message, errorStage: 'validation', receipt: null }) }
      return Promise.reject(error)
    }
    // Avoid mutating caches/selections while any earlier request owns them.
    const candidate = JSON.stringify([value.mode, value.videos.map((video) => [video.id, video.questionId, idFor(video.file), video.transcript, video.durationMs]), idFor(value.report!)])
    if (pending) return pending.kind === 'upload' && pending.key === candidate ? pending.promise as Promise<void>
      : Promise.reject(new SubmissionUploadError('busy', 'An upload or submission is already in progress. Wait for it to finish.', false))
    const nextKey = select(value)
    readyForFinalize = false
    if (nextKey !== planKey) { planKey = nextKey; operationId = createOperationId() }
    currentInput = value
    const controller = new AbortController(), runSerial = ++serial
    update({ status: 'validating', error: null, errorStage: null, receipt: null })
    const run = async () => {
      let asset: Asset | null = null
      try {
        await validateSubmissionReport(value.report!, controller.signal)
        checkUploadCancellation(controller.signal)
        update({ status: 'uploading' })
        for (const current of selected) {
          asset = current
          if (asset.verified) continue
          asset.error = null; asset.retryable = true
          if (!asset.putComplete) {
            if (asset.grant && Date.parse(asset.grant.expiresAt) <= now()) { asset.grant = null; asset.uploadId = null }
            if (!asset.grant) {
              asset.phase = 'requesting'; asset.loadedBytes = 0; update({})
              const grant = await api.requestUpload({ examId: value.examId, kind: asset.kind, ...(asset.questionId ? { questionId: asset.questionId } : {}),
                contentType: submissionContentType(asset.file, asset.kind), sizeBytes: asset.file.size }, controller.signal)
              checkUploadCancellation(controller.signal)
              if (!grant || typeof grant.uploadId !== 'string' || !grant.uploadId || !Number.isFinite(Date.parse(grant.expiresAt)) ||
                  !Number.isInteger(grant.maxSizeBytes) || grant.maxSizeBytes < asset.file.size) throw new SubmissionUploadError('unavailable', 'The upload link could not be verified. Request a new link and try again.')
              asset.grant = grant; asset.uploadId = grant.uploadId
            }
            if (Date.parse(asset.grant.expiresAt) <= now()) throw new SubmissionUploadError('expired', 'The upload link expired. Retry to request a new link.', true, true)
            asset.phase = 'uploading'; asset.loadedBytes = 0; update({})
            const transferring = asset
            await api.put(asset.grant, asset.file, (loadedBytes) => {
              if (serial === runSerial && !controller.signal.aborted && Number.isFinite(loadedBytes)) {
                transferring.loadedBytes = Math.max(transferring.loadedBytes, Math.max(0, Math.min(transferring.file.size, loadedBytes))); update({})
              }
            }, controller.signal)
            checkUploadCancellation(controller.signal)
            asset.putComplete = true; asset.loadedBytes = asset.file.size
          }
          asset.phase = 'verifying'; update({})
          const verified = await api.verifyUpload(asset.uploadId!, controller.signal)
          checkUploadCancellation(controller.signal)
          asset.verified = verifyReply(verified, asset); asset.grant = null; asset.phase = 'verified'; update({})
        }
        if (serial === runSerial) { readyForFinalize = true; update({ status: 'uploaded', error: null, errorStage: null }) }
      } catch (error) {
        if (serial !== runSerial) throw uploadCancelled()
        if (isAbort(error) || controller.signal.aborted) {
          if (asset && !asset.verified) { asset.phase = 'error'; asset.error = 'Upload cancelled. Retry restarts only this file or verification step.'; asset.retryable = true }
          update({ status: 'cancelled', error: 'Upload cancelled. Selected files and completed uploads are kept.', errorStage: 'upload' })
          throw uploadCancelled()
        }
        const failure = safeError(error)
        if (asset) {
          asset.phase = 'error'; asset.error = failure.message; asset.retryable = failure.retryable
          if (failure.restartUpload || failure.code === 'expired') { asset.grant = null; asset.uploadId = null; asset.putComplete = false; asset.loadedBytes = 0 }
        }
        update({ status: 'error', error: failure.message, errorStage: asset ? 'upload' : 'validation' })
        throw failure
      }
    }
    const promise = run().finally(() => { if (pending?.serial === runSerial) pending = null })
    pending = { kind: 'upload', key: candidate, controller, serial: runSerial, promise }
    return promise
  }
  function finalize(): Promise<SubmissionUploadReceipt> {
    if (pending) return pending.kind === 'finalize' ? pending.promise as Promise<SubmissionUploadReceipt>
      : Promise.reject(new SubmissionUploadError('busy', 'Wait for the uploads to finish before submitting.', false))
    if (snapshot.receipt) return Promise.resolve(snapshot.receipt)
    if (!readyForFinalize || !currentInput || !selected.length || selected.some((asset) => !asset.verified)) {
      return Promise.reject(new SubmissionUploadError('invalid', 'Upload and verify every required video and report before submitting.', false))
    }
    const value = currentInput, controller = new AbortController(), runSerial = ++serial
    const uploads = Object.freeze(selected.map((asset) => Object.freeze({ ...asset.verified!, assetId: asset.id, questionId: asset.questionId })))
    const finalization: UploadFinalizationInput = Object.freeze({ ...bound, mode: value.mode, operationId, uploads,
      transcripts: Object.freeze(value.videos.map((video) => Object.freeze({ assetId: video.id, questionId: video.questionId, text: video.transcript, durationMs: video.durationMs }))) })
    update({ status: 'finalizing', error: null, errorStage: null, receipt: null })
    const promise = Promise.resolve().then(() => api.finalize(finalization, controller.signal)).then((receipt) => {
      checkUploadCancellation(controller.signal)
      if (runSerial !== serial) throw uploadCancelled()
      if (!receipt || receipt.demo !== api.demo || receipt.studentId !== bound.studentId || receipt.examId !== bound.examId || receipt.mode !== value.mode ||
          !['submitted', 'transcribing'].includes(receipt.status) || typeof receipt.submissionId !== 'string' || !receipt.submissionId ||
          !Number.isFinite(Date.parse(receipt.submittedAt)) || !Array.isArray(receipt.uploads) || receipt.uploads.length !== uploads.length ||
          receipt.uploads.some((item, index) => item.assetId !== uploads[index].assetId || item.uploadId !== uploads[index].uploadId || item.submissionId !== (api.demo ? uploads[index].submissionId : receipt.submissionId) ||
            item.questionId !== uploads[index].questionId || item.kind !== uploads[index].kind || item.sizeBytes !== uploads[index].sizeBytes || item.contentType !== uploads[index].contentType)) {
        throw new SubmissionUploadError('finalization', 'The submission confirmation could not be verified. Your uploaded files are kept; retry Submit answers.')
      }
      const confirmedUploads = Object.freeze(uploads.map((upload) => Object.freeze({ ...upload, ...(!api.demo ? { submissionId: receipt.submissionId } : {}) })))
      const verifiedReceipt = Object.freeze({ ...receipt, uploads: confirmedUploads })
      update({ status: 'submitted', error: null, errorStage: null, receipt: verifiedReceipt })
      return verifiedReceipt
    }).catch((error: unknown) => {
      if (runSerial !== serial) throw uploadCancelled()
      if (isAbort(error) || controller.signal.aborted) { update({ status: 'cancelled', error: 'Submission confirmation was cancelled. Verified uploads are kept; retry Submit answers.', errorStage: 'finalization' }); throw uploadCancelled() }
      const failure = safeError(error, true)
      if (failure.restartUpload) {
        readyForFinalize = false
        for (const asset of selected) {
          asset.verified = null; asset.grant = null; asset.uploadId = null; asset.putComplete = false
          asset.loadedBytes = 0; asset.phase = 'error'; asset.error = failure.message; asset.retryable = true
        }
        update({ status: 'error', error: failure.message, errorStage: 'upload' })
      } else update({ status: 'error', error: failure.message, errorStage: 'finalization' })
      throw failure
    }).finally(() => { if (pending?.serial === runSerial) pending = null })
    pending = { kind: 'finalize', key: planKey, controller, serial: runSerial, promise }
    return promise
  }
  return {
    getSnapshot: () => snapshot, getServerSnapshot: () => INITIAL,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    matchesAsset: (id, file) => selected.some((asset) => asset.id === id && asset.file === file),
    upload, retry: () => currentInput ? upload(currentInput) : Promise.reject(new SubmissionUploadError('invalid', 'Select your video and report before uploading.', false)), finalize,
    cancel: () => { pending?.controller.abort() },
    reset: () => { pending?.controller.abort(); ++serial; pending = null; selected = []; cache.clear(); currentInput = null; readyForFinalize = false; planKey = ''; videoKey = ''; operationId = ''; update(INITIAL) },
  }
}
