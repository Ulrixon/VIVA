import { describe, expect, it, vi } from 'vitest'
import { createMockSubmissionUploadApi } from './submissionApi'
import { createSubmissionUploadController, SubmissionUploadError, SUBMISSION_REPORT_MAX_BYTES, SUBMISSION_VIDEO_MAX_BYTES,
  validateSubmissionFile, validateSubmissionReport, validateSubmissionVideo } from './submissionUpload'
import type { SubmissionUploadApi, SubmissionUploadInput, SubmissionUploadReceipt, UploadFinalizationInput } from './submissionUpload'

const context = { studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', examId: '41', questionIds: ['question-1', 'question-2'] }
const video = (name = 'exam.webm') => new File(['synthetic video bytes'], name, { type: 'video/webm;codecs=vp9,opus' })
const report = (name = 'report.pdf') => new File(['%PDF-1.4\nsynthetic report bytes'], name, { type: 'application/pdf' })
function input(): SubmissionUploadInput {
  return { ...context, mode: 'whole-exam', videos: [{ id: 'whole', questionId: null, file: video(), transcript: 'Typed or recognized words', durationMs: 15_000 }], report: report() }
}
function setup(options: Parameters<typeof createMockSubmissionUploadApi>[0] = {}) {
  const base = createMockSubmissionUploadApi({ delayMs: 0, ...options })
  const api: SubmissionUploadApi = { ...base, requestUpload: vi.fn(base.requestUpload), put: vi.fn(base.put), verifyUpload: vi.fn(base.verifyUpload), finalize: vi.fn(base.finalize) }
  let operation = 0
  const controller = createSubmissionUploadController({ context, api, createOperationId: () => `operation-${++operation}` })
  return { api, controller }
}
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
async function until(check: () => boolean) {
  for (let count = 0; count < 1000; count++) { if (check()) return; await new Promise((resolve) => setTimeout(resolve, 1)) }
  throw new Error('Condition not reached')
}

describe('submission file validation', () => {
  it('uses the agreed 500 MiB video and 25 MiB PDF limits', () => {
    expect(SUBMISSION_VIDEO_MAX_BYTES).toBe(524_288_000)
    expect(SUBMISSION_REPORT_MAX_BYTES).toBe(26_214_400)
    expect(() => validateSubmissionVideo(video())).not.toThrow()
    expect(() => validateSubmissionVideo(new File(['x'], 'selected.mp4', { type: 'video/mp4' }))).not.toThrow()
  })
  it.each([new File([], 'empty.webm', { type: 'video/webm' }), new File(['x'], 'bad.mov', { type: 'video/quicktime' }),
    new File(['x'], 'fake.webm', { type: 'text/plain' })])('refuses empty/unsupported video', (file) => {
    expect(() => validateSubmissionVideo(file)).toThrow('MP4 or WebM')
  })
  it('checks actual PDF bytes, including when the platform omits the MIME type', async () => {
    await expect(validateSubmissionReport(report())).resolves.toBeUndefined()
    await expect(validateSubmissionReport(new File(['%PDF-1.7\n'], 'REPORT.PDF'))).resolves.toBeUndefined()
    await expect(validateSubmissionReport(new File(['not a PDF'], 'report.pdf', { type: 'application/pdf' }))).rejects.toThrow('valid PDF header')
    await expect(validateSubmissionReport(new File(['%PDF-1.7'], 'report.txt', { type: 'text/plain' }))).rejects.toThrow('PDF report')
  })
  it('checks size before reading any huge PDF/video bytes', async () => {
    const pdf = report(), movie = video()
    Object.defineProperty(pdf, 'size', { value: SUBMISSION_REPORT_MAX_BYTES + 1 })
    Object.defineProperty(movie, 'size', { value: SUBMISSION_VIDEO_MAX_BYTES + 1 })
    await expect(validateSubmissionFile(pdf, 'report')).rejects.toThrow('25 MiB')
    await expect(validateSubmissionFile(movie, 'video')).rejects.toThrow('500 MiB')
  })
  it('honors cancellation and sanitizes read failures', async () => {
    const aborted = new AbortController(); aborted.abort(new Error('PRIVATE abort'))
    await expect(validateSubmissionReport(report(), aborted.signal)).rejects.toMatchObject({ name: 'AbortError', message: 'Upload operation cancelled.' })
    const unreadable = report()
    vi.spyOn(unreadable, 'slice').mockImplementation(() => { throw new Error('PRIVATE disk error') })
    await expect(validateSubmissionReport(unreadable)).rejects.toThrow('could not be read')
  })
})

describe('upload, verification and explicit submission', () => {
  it('shows actual byte-read progress for each file and never finalizes merely because uploads reach 100%', async () => {
    const { controller, api } = setup()
    const states: ReturnType<typeof controller.getSnapshot>[] = []
    const unsubscribe = controller.subscribe(() => states.push(controller.getSnapshot()))
    await controller.upload(input())
    expect(controller.getSnapshot()).toMatchObject({ status: 'uploaded', receipt: null, error: null })
    expect(controller.getSnapshot().assets.every((asset) => asset.phase === 'verified' && asset.loadedBytes === asset.totalBytes)).toBe(true)
    expect(states.some((state) => state.assets.some((asset) => asset.loadedBytes > 0 && asset.loadedBytes < asset.totalBytes))).toBe(true)
    expect(api.finalize).not.toHaveBeenCalled()
    const receipt = await controller.finalize()
    expect(receipt).toMatchObject({ demo: true, studentId: context.studentId, examId: '41', status: 'submitted' })
    expect(controller.getSnapshot()).toMatchObject({ status: 'submitted', receipt })
    expect(receipt.uploads).toHaveLength(2)
    expect(Object.isFrozen(controller.getSnapshot())).toBe(true)
    expect(JSON.stringify(controller.getSnapshot())).not.toContain('mock-upload.invalid')
    unsubscribe()
  })
  it('keeps successful video verification when report transfer fails and retries only the report', async () => {
    const { controller, api } = setup({ failures: { reportPut: 1 } })
    const original = input()
    await expect(controller.upload(original)).rejects.toMatchObject({ code: 'unavailable' })
    expect(controller.getSnapshot().assets).toMatchObject([{ id: 'whole', phase: 'verified' }, { id: 'report', phase: 'error' }])
    expect(controller.getSnapshot().receipt).toBe(null)
    await expect(controller.finalize()).rejects.toThrow('verify every required')
    await controller.retry()
    expect(vi.mocked(api.put).mock.calls.filter((call) => call[1] === original.videos[0].file)).toHaveLength(1)
    expect(vi.mocked(api.put).mock.calls.filter((call) => call[1] === original.report)).toHaveLength(2)
    expect(controller.getSnapshot().status).toBe('uploaded')
    expect(api.finalize).not.toHaveBeenCalled()
  })
  it('retries verification after a lost failure without transferring the same file again', async () => {
    const { controller, api } = setup({ failures: { verify: 1 } })
    const original = input()
    await expect(controller.upload(original)).rejects.toMatchObject({ code: 'verification' })
    expect(controller.getSnapshot().assets[0]).toMatchObject({ loadedBytes: original.videos[0].file.size, phase: 'error' })
    await controller.retry()
    expect(vi.mocked(api.put).mock.calls.filter((call) => call[1] === original.videos[0].file)).toHaveLength(1)
    expect(api.verifyUpload).toHaveBeenCalledTimes(3)
  })
  it('does not show Submitted after finalization failure and retries only confirmation', async () => {
    const { controller, api } = setup({ failures: { finalize: 1 } })
    await controller.upload(input())
    const putCalls = vi.mocked(api.put).mock.calls.length
    await expect(controller.finalize()).rejects.toMatchObject({ code: 'finalization' })
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', errorStage: 'finalization', receipt: null })
    expect(controller.getSnapshot().assets.every((asset) => asset.phase === 'verified')).toBe(true)
    const receipt = await controller.finalize()
    expect(receipt.demo).toBe(true)
    expect(api.put).toHaveBeenCalledTimes(putCalls)
    expect(api.finalize).toHaveBeenCalledTimes(2)
    const first = vi.mocked(api.finalize).mock.calls[0][0], second = vi.mocked(api.finalize).mock.calls[1][0]
    expect(first.operationId).toBe(second.operationId)
  })
  it('awaits local receipt persistence and reuses the candidate receipt when persistence fails', async () => {
    const saved: string[] = []
    const persistReceipt = vi.fn(async (receipt) => { if (!saved.length) { saved.push(receipt.submissionId); throw new Error('PRIVATE IndexedDB error') }; saved.push(receipt.submissionId) })
    const { controller, api } = setup({ persistReceipt })
    await controller.upload(input())
    await expect(controller.finalize()).rejects.toThrow('Submission is not confirmed')
    expect(controller.getSnapshot().receipt).toBe(null)
    const receipt = await controller.finalize()
    expect(saved).toEqual([receipt.submissionId, receipt.submissionId])
    expect(api.put).toHaveBeenCalledTimes(2)
  })
  it('joins duplicate in-flight actions and caches successful final confirmation', async () => {
    const { controller, api } = setup()
    const original = input()
    const first = controller.upload(original), duplicate = controller.upload(original)
    expect(duplicate).toBe(first)
    await expect(controller.upload({ ...original, report: report('other.pdf') })).rejects.toMatchObject({ code: 'busy' })
    await expect(controller.finalize()).rejects.toMatchObject({ code: 'busy' })
    await first
    const final = controller.finalize(), doubleFinal = controller.finalize()
    expect(doubleFinal).toBe(final)
    const receipt = await final
    expect(await controller.finalize()).toBe(receipt)
    expect(api.requestUpload).toHaveBeenCalledTimes(2)
    expect(api.finalize).toHaveBeenCalledTimes(1)
  })
  it('keeps selected files through offline failure and resumes after reconnect', async () => {
    let connected = true
    const { controller, api } = setup({ isOnline: () => connected })
    const original = input(), basePut = api.put
    api.put = vi.fn((grant, file, progress, signal) => basePut(grant, file, (bytes) => { progress(bytes); if (file === original.report) connected = false }, signal))
    await expect(controller.upload(original)).rejects.toMatchObject({ code: 'offline' })
    expect(controller.getSnapshot().assets[0].phase).toBe('verified')
    connected = true
    api.put = vi.fn(basePut)
    await controller.retry()
    expect(vi.mocked(api.put).mock.calls.every((call) => call[1] === original.report)).toBe(true)
    expect(original.report!.size).toBeGreaterThan(0)
  })
  it('refreshes a rejected signed URL explicitly, preserving previously verified files', async () => {
    const { controller, api } = setup()
    const base = api.put
    let expire = true
    api.put = vi.fn(async (grant, file, progress, signal) => {
      if (expire) { expire = false; throw new SubmissionUploadError('expired', 'Retry for a new link.', true, true) }
      return base(grant, file, progress, signal)
    })
    await expect(controller.upload(input())).rejects.toMatchObject({ code: 'expired' })
    const old = vi.mocked(api.put).mock.calls[0][0].uploadId
    await controller.retry()
    expect(vi.mocked(api.put).mock.calls[1][0].uploadId).not.toBe(old)
    expect(api.requestUpload).toHaveBeenCalledTimes(3)
  })
  it('rejects malformed verification metadata while retaining the transferred file for retry', async () => {
    const { controller, api } = setup()
    const verify = api.verifyUpload
    api.verifyUpload = vi.fn(async (uploadId, signal) => ({ ...await verify(uploadId, signal), sizeBytes: 123_456 }))
    await expect(controller.upload(input())).rejects.toMatchObject({ code: 'verification' })
    expect(controller.getSnapshot().receipt).toBe(null)
    api.verifyUpload = vi.fn(verify)
    await controller.retry()
    expect(api.put).toHaveBeenCalledTimes(2)
  })
  it('cannot accept a finalizer confirmation for another student or a missing report', async () => {
    const { controller, api } = setup()
    await controller.upload(input())
    const finalize = api.finalize
    api.finalize = vi.fn(async (value, signal) => ({ ...await finalize(value, signal), studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }))
    await expect(controller.finalize()).rejects.toMatchObject({ code: 'finalization' })
    api.finalize = vi.fn(async (value, signal) => ({ ...await finalize(value, signal), uploads: value.uploads.slice(0, 1) }))
    await expect(controller.finalize()).rejects.toMatchObject({ code: 'finalization' })
    expect(controller.getSnapshot().receipt).toBe(null)
  })
  it('safely wraps a synchronous finalizer failure without leaving its controls busy', async () => {
    const { controller, api } = setup()
    await controller.upload(input())
    api.finalize = () => { throw new Error('PRIVATE finalizer error') }
    await expect(controller.finalize()).rejects.toThrow('Submission is not confirmed')
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', errorStage: 'finalization', receipt: null })
  })
  it('supports recorded per-question videos only through the explicit mock extension', async () => {
    const { controller } = setup()
    const original = input()
    await controller.upload({ ...original, mode: 'per-question', videos: context.questionIds.map((questionId) => ({
      id: questionId, questionId, file: video(questionId + '.webm'), transcript: 'Per-question words', durationMs: 2000,
    })) })
    expect(controller.getSnapshot().assets).toHaveLength(3)
    const receipt = await controller.finalize()
    expect(receipt.mode).toBe('per-question')
    expect(receipt.uploads.filter((upload) => upload.kind === 'video').map((upload) => upload.questionId)).toEqual(context.questionIds)
  })
  it('allows a selected device video with unknown duration', async () => {
    const { controller } = setup()
    const original = input()
    await expect(controller.upload({ ...original, videos: [{ ...original.videos[0], durationMs: null }] })).resolves.toBeUndefined()
  })
  it('reuses the verified video when only the report changes, and reuploads the report when video changes', async () => {
    const { controller, api } = setup()
    const first = input()
    await controller.upload(first)
    const changedReport = { ...first, report: report('replacement.pdf') }
    await controller.upload(changedReport)
    expect(vi.mocked(api.put).mock.calls.filter((call) => call[1] === first.videos[0].file)).toHaveLength(1)
    const changedVideo = { ...changedReport, videos: [{ ...first.videos[0], file: video('replacement.webm') }] }
    await controller.upload(changedVideo)
    expect(vi.mocked(api.put).mock.calls.filter((call) => call[1] === changedReport.report)).toHaveLength(2)
    expect(controller.getSnapshot().status).toBe('uploaded')
  })
  it('invalidates only final confirmation on transcript edits while retaining verified files', async () => {
    const { controller, api } = setup()
    const first = input()
    await controller.upload(first); const firstReceipt = await controller.finalize()
    await controller.upload({ ...first, videos: [{ ...first.videos[0], transcript: 'Corrected transcript' }] })
    expect(controller.getSnapshot().receipt).toBe(null)
    const secondReceipt = await controller.finalize()
    expect(secondReceipt.submissionId).not.toBe(firstReceipt.submissionId)
    expect(api.put).toHaveBeenCalledTimes(2)
  })
  it('cannot finalize a previous valid selection after a new input fails validation', async () => {
    const { controller, api } = setup()
    const original = input()
    await controller.upload(original)
    expect(controller.matchesAsset('whole', original.videos[0].file)).toBe(true)
    expect(controller.matchesAsset('whole', video('new.webm'))).toBe(false)
    await expect(controller.upload({ ...original, report: null })).rejects.toThrow('PDF format')
    await expect(controller.finalize()).rejects.toThrow('verify every required')
    await expect(controller.retry()).rejects.toThrow('Select your video and report')
    expect(api.finalize).not.toHaveBeenCalled()
    await controller.upload(original)
    await expect(controller.finalize()).resolves.toMatchObject({ demo: true })
    expect(api.put).toHaveBeenCalledTimes(2)
  })
  it('cancels a current transfer, preserves previous verification and retries only unfinished work', async () => {
    const { controller, api } = setup()
    const put = api.put, active = deferred<void>(), original = input()
    api.put = vi.fn(async (grant, file, progress, signal) => {
      if (file === original.report) {
        active.resolve(); await new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }))
      } else await put(grant, file, progress, signal)
    })
    const pending = controller.upload(original)
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await active.promise; controller.cancel(); await assertion
    expect(controller.getSnapshot()).toMatchObject({ status: 'cancelled', receipt: null })
    expect(controller.getSnapshot().assets[0].phase).toBe('verified')
    api.put = vi.fn(put)
    await controller.retry()
    expect(vi.mocked(api.put).mock.calls.every((call) => call[1] === original.report)).toBe(true)
  })
  it('reset cancels old work and ignores late progress/completion', async () => {
    const { controller, api } = setup()
    const waiting = deferred<void>()
    let progress!: (bytes: number) => void
    api.put = vi.fn(async (_grant, _file, onProgress) => { progress = onProgress; await waiting.promise })
    const pending = controller.upload(input())
    const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await until(() => !!progress)
    controller.reset(); progress(12345); waiting.resolve(); await assertion
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', assets: [], receipt: null })
  })
  it.each(['actor', 'exam', 'questions', 'mode', 'missing-report', 'missing-video', 'duplicate-question-file'] as const)('refuses invalid%s input without requesting an upload URL', async (change) => {
    const { controller, api } = setup(), original = input()
    const changed = change === 'actor' ? { ...original, studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }
      : change === 'exam' ? { ...original, examId: '42' }
      : change === 'questions' ? { ...original, questionIds: ['other'] }
      : change === 'mode' ? { ...original, mode: 'wrong' }
      : change === 'missing-report' ? { ...original, report: null }
      : change === 'missing-video' ? { ...original, videos: [] }
      : { ...original, mode: 'per-question', videos: context.questionIds.map((questionId) => ({ ...original.videos[0], id: questionId, questionId })) }
    await expect(controller.upload(changed as SubmissionUploadInput)).rejects.toBeInstanceOf(SubmissionUploadError)
    expect(api.requestUpload).not.toHaveBeenCalled()
  })
  it('refuses mock per-question/practice shapes through a real-mode adapter', async () => {
    const { api } = setup(); Object.assign(api, { demo: false, supportsPerQuestion: false })
    const controller = createSubmissionUploadController({ context, api }), original = input()
    await expect(controller.upload({ ...original, mode: 'per-question' })).rejects.toThrow('accepts one whole-exam video')
    const practiceContext = { ...context, examId: 'practice' }
    const practice = createSubmissionUploadController({ context: practiceContext, api })
    await expect(practice.upload({ ...original, examId: 'practice' })).rejects.toThrow('Practice recordings')
    expect(api.requestUpload).not.toHaveBeenCalled()
  })
  it('accepts nonmutating verification without a submission ID, then binds both receipt assets only to the confirmed real row', async () => {
    const base = createMockSubmissionUploadApi({ delayMs: 0 })
    const api: SubmissionUploadApi = { ...base, demo: false, supportsPerQuestion: false,
      verifyUpload: async (id, signal) => {
        const { submissionId: _unused, ...verified } = await base.verifyUpload(id, signal)
        return verified
      },
      finalize: vi.fn(async (value: UploadFinalizationInput): Promise<SubmissionUploadReceipt> => ({ demo: false, studentId: value.studentId, examId: value.examId, mode: value.mode,
        submissionId: '1187', submittedAt: '2026-11-11T12:00:00Z', status: 'submitted',
        uploads: value.uploads.map((upload) => ({ ...upload, submissionId: '1187' })) })),
    }
    const controller = createSubmissionUploadController({ context, api })
    await controller.upload(input())
    expect(controller.getSnapshot()).toMatchObject({ status: 'uploaded', receipt: null })
    const receipt = await controller.finalize()
    expect(receipt.demo).toBe(false)
    expect(receipt.uploads.every((upload) => upload.submissionId === '1187')).toBe(true)
    expect(api.finalize).toHaveBeenCalledOnce()
  })
  it('recovers expired finalization tokens by requesting fresh uploads while keeping the same selected Files', async () => {
    const { api, controller } = setup(), selected = input()
    await controller.upload(selected)
    vi.mocked(api.finalize).mockRejectedValueOnce(new SubmissionUploadError('expired', 'The completion window expired.', true, true))
    await expect(controller.finalize()).rejects.toMatchObject({ code: 'expired' })
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', errorStage: 'upload', receipt: null })
    expect(controller.getSnapshot().assets.every((asset) => asset.phase === 'error' && asset.retryable)).toBe(true)
    await controller.retry()
    const receipt = await controller.finalize()
    expect(receipt.status).toBe('submitted')
    expect(vi.mocked(api.put).mock.calls.map((call) => call[1])).toEqual([selected.videos[0].file, selected.report, selected.videos[0].file, selected.report])
  })

})
