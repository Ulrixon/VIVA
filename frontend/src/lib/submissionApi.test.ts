import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { confirmVerifiedUploads, createHostedSubmissionUploadApi, createRealSubmissionUploadApi, r2UploadHosts } from './submissionApi'
import type { RealSubmissionUploadOptions } from './submissionApi'
import type { SubmissionUploadReceipt, UploadFinalizationInput, UploadGrant } from './submissionUpload'

const host = 'a'.repeat(32) + '.r2.cloudflarestorage.com'
const url = `https://${host}/private/object?X-Amz-Signature=${'b'.repeat(64)}`
const request = { examId: '41', kind: 'video' as const, contentType: 'video/webm', sizeBytes: 5 }
function grant(): UploadGrant { return { uploadId: 'upload-1', uploadUrl: url, requiredHeaders: { 'Content-Type': 'video/webm' }, maxSizeBytes: 524_288_000, expiresAt: '2030-10-28T12:00:00Z' } }
const movie = () => new File(['12345'], 'video.webm', { type: 'video/webm;codecs=vp9,opus' })
class Xhr {
  status = 0
  responseURL = url
  withCredentials = true
  timeout = 0
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  ontimeout: (() => void) | null = null
  upload = { onprogress: null as ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null }
  open = vi.fn()
  setRequestHeader = vi.fn()
  send = vi.fn()
  abort = vi.fn(() => this.onabort?.())
  native() { return this as unknown as XMLHttpRequest }
}
function setup(options: Partial<RealSubmissionUploadOptions> = {}) {
  const xhr = new Xhr()
  const client = { post200: vi.fn(async (_path: string, _body: unknown, _signal?: AbortSignal): Promise<unknown> => grant()) }
  const finalize = vi.fn(async (_input: UploadFinalizationInput, _signal?: AbortSignal): Promise<SubmissionUploadReceipt> => { throw new Error('No finalization expected') })
  const xhrFactory = vi.fn(() => xhr.native())
  const api = createRealSubmissionUploadApi({ client, finalize, allowedR2Hosts: [host], xhrFactory, isOnline: () => true, ...options })
  return { api, xhr, client, finalize, xhrFactory }
}

describe('opt-in real upload adapter', () => {
  it('uses authenticated HTTP200 routes with camelCase bodies and no caller-controlled identity or object key', async () => {
    const { api, client } = setup()
    const abort = new AbortController()
    const result = await api.requestUpload(request, abort.signal)
    expect(client.post200).toHaveBeenCalledExactlyOnceWith('/UploadUrl', { examId: 41, kind: 'video', contentType: 'video/webm', sizeBytes: 5 }, abort.signal)
    expect(result).toEqual(grant())
    expect(Object.isFrozen(result.requiredHeaders)).toBe(true)
    expect(api.demo).toBe(false)
    expect(api.supportsPerQuestion).toBe(false)
  })
  it('safely refuses exam integers that JSON cannot represent exactly', async () => {
    const { api, client } = setup()
    await expect(api.requestUpload({ ...request, examId: '9223372036854775807' })).rejects.toThrow('cannot be sent safely')
    await expect(api.requestUpload({ ...request, examId: 'practice' })).rejects.toThrow('cannot be sent safely')
    expect(client.post200).not.toHaveBeenCalled()
  })
  it.each([
    'http://' + host + '/object?X-Amz-Signature=' + 'b'.repeat(64),
    'https://other.example/object?X-Amz-Signature=' + 'b'.repeat(64),
    'https://' + host + '.evil.example/object?X-Amz-Signature=' + 'b'.repeat(64),
    'https://username:password@' + host + '/object?X-Amz-Signature=' + 'b'.repeat(64),
    'https://' + host + ':444/object?X-Amz-Signature=' + 'b'.repeat(64),
    'https://' + host + '/object?X-Amz-Signature=wrong', url + '#fragment',
  ])('rejects an unsafe signed destination without logging/exposing its URL', async (uploadUrl) => {
    const { api, client, xhrFactory } = setup()
    client.post200.mockResolvedValue({ ...grant(), uploadUrl })
    await expect(api.requestUpload(request)).rejects.toThrow('could not be verified')
    expect(xhrFactory).not.toHaveBeenCalled()
  })
  it.each([
    { Authorization: 'Bearer PRIVATE' }, { 'Content-Type': 'video/mp4' },
    { 'Content-Type': 'video/webm', 'Content-Length': '5' }, { 'Content-Type': 'video/webm', 'X-Other': 'PRIVATE' },
  ])('refuses unexpected signed headers', async (requiredHeaders) => {
    const { api, client } = setup()
    client.post200.mockResolvedValue({ ...grant(), requiredHeaders })
    await expect(api.requestUpload(request)).rejects.toThrow('could not be verified')
  })
  it('checks server maximum size and expiration field syntax', async () => {
    const { api, client } = setup()
    for (const invalid of [{ ...grant(), maxSizeBytes: 4 }, { ...grant(), maxSizeBytes: 524_288_001 }, { ...grant(), expiresAt: 'wrong' }, { ...grant(), uploadId: '' }]) {
      client.post200.mockResolvedValue(invalid)
      await expect(api.requestUpload(request)).rejects.toThrow('could not be verified')
    }
  })
  it('PUTs the original File with only signed Content-Type and native byte progress', async () => {
    const { api, xhr } = setup()
    const file = movie(), progress = vi.fn()
    const pending = api.put(grant(), file, progress)
    expect(xhr.open).toHaveBeenCalledExactlyOnceWith('PUT', url, true)
    expect(xhr.setRequestHeader).toHaveBeenCalledExactlyOnceWith('Content-Type', 'video/webm')
    expect(xhr.send).toHaveBeenCalledExactlyOnceWith(file)
    expect(xhr.withCredentials).toBe(false)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 5 })
    expect(progress).toHaveBeenLastCalledWith(3)
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 500, total: 5 })
    expect(progress).toHaveBeenLastCalledWith(5)
    let done = false; void pending.then(() => { done = true })
    await Promise.resolve()
    expect(done).toBe(false)
    xhr.status = 200; xhr.onload?.()
    await pending
    expect(xhr.upload.onprogress).toBe(null)
    expect(xhr.onload).toBe(null)
  })
  it('will not PUT a File that differs from its signed type or maximum', async () => {
    const { api, xhrFactory } = setup()
    await expect(api.put({ ...grant(), requiredHeaders: { 'Content-Type': 'video/mp4' } }, movie(), () => {})).rejects.toThrow('could not be verified')
    await expect(api.put({ ...grant(), maxSizeBytes: 1 }, movie(), () => {})).rejects.toThrow('could not be verified')
    expect(xhrFactory).not.toHaveBeenCalled()
  })
  it('treats signature rejection as explicit fresh-link recovery, not successful transfer', async () => {
    const { api, xhr } = setup()
    const pending = api.put(grant(), movie(), () => {})
    xhr.status = 403; xhr.onload?.()
    await expect(pending).rejects.toMatchObject({ code: 'expired', restartUpload: true })
  })
  it('treats a changed response origin as a failed upload', async () => {
    const { api, xhr } = setup()
    const pending = api.put(grant(), movie(), () => {})
    xhr.status = 200; xhr.responseURL = 'https://other.example/'; xhr.onload?.()
    await expect(pending).rejects.toThrow('destination changed')
  })
  it('reports network failures and timeouts without retaining raw server text or signed URLs', async () => {
    const first = setup()
    const failure = first.api.put(grant(), movie(), () => {})
    first.xhr.onerror?.()
    await expect(failure).rejects.toMatchObject({ code: 'unavailable' })
    const second = setup()
    const timeout = second.api.put(grant(), movie(), () => {})
    second.xhr.ontimeout?.()
    await expect(timeout).rejects.toThrow('timed out')
  })
  it('cancels the native XHR and detaches listeners; already aborted signals start no request', async () => {
    const first = setup(), controller = new AbortController()
    const pending = first.api.put(grant(), movie(), () => {}, controller.signal)
    controller.abort(new Error('PRIVATE reason'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError', message: 'Upload operation cancelled.' })
    expect(first.xhr.abort).toHaveBeenCalledTimes(1)
    expect(first.xhr.upload.onprogress).toBe(null)
    const second = setup()
    await expect(second.api.put(grant(), movie(), () => {}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(second.xhrFactory).not.toHaveBeenCalled()
  })
  it('sends only uploadId for completion and parses verified server metadata', async () => {
    const { api, client } = setup()
    const response = { uploadId: 'upload-1', submissionId: 1187, kind: 'video', status: 'verified', sizeBytes: 5, contentType: 'video/webm', verifiedAt: '2026-10-28T12:00:00Z' }
    client.post200.mockResolvedValue(response)
    const result = await api.verifyUpload('upload-1')
    expect(client.post200).toHaveBeenCalledExactlyOnceWith('/CompleteUpload', { uploadId: 'upload-1' }, undefined)
    expect(result).toEqual({ ...response, submissionId: '1187' })
    for (const invalid of [{ ...response, submissionId: 9007199254740992 }, { ...response, uploadId: 'other' }, { ...response, status: 'uploaded' }, { ...response, contentType: 'text/plain' }]) {
      client.post200.mockResolvedValue(invalid)
      await expect(api.verifyUpload('upload-1')).rejects.toThrow('could not be verified')
    }
  })
  it.each([[401, 'denied', false], [403, 'denied', false], [409, 'denied', false], [410, 'expired', true], [422, 'verification', true], [503, 'unavailable', true]] as const)(
    'maps HTTP%s failures to safe recovery', async (status, code, retryable) => {
      const { api, client } = setup()
      client.post200.mockRejectedValue(new ApiClientError(status, 'PRIVATE server details and URL'))
      await expect(api.verifyUpload('upload-1')).rejects.toMatchObject({ code, retryable, message: expect.not.stringContaining('PRIVATE') })
    },
  )
  it('requires an approved finalizer and R2 allowlist before a real adapter can be created', () => {
    const options = { client: { post200: vi.fn() }, allowedR2Hosts: [], finalize: vi.fn() }
    expect(() => createRealSubmissionUploadApi(options)).toThrow('configured R2 hosts')
    expect(() => createRealSubmissionUploadApi({ ...options, allowedR2Hosts: ['other.example'] })).toThrow('configured R2 hosts')
    expect(() => createRealSubmissionUploadApi({ ...options, allowedR2Hosts: [host], finalize: undefined } as unknown as RealSubmissionUploadOptions)).toThrow('approved final submission')
  })
  it('refuses per-question or practice finalization through the current one-video contract', async () => {
    const { api, finalize } = setup()
    const input = { studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', examId: '41', mode: 'per-question', questionIds: ['q1'], operationId: '1', uploads: [], transcripts: [] } as const
    await expect(api.finalize(input)).rejects.toThrow('one whole-exam video')
    await expect(api.finalize({ ...input, mode: 'whole-exam', examId: 'practice' })).rejects.toThrow('one whole-exam video')
    expect(finalize).not.toHaveBeenCalled()
  })
})

describe('hosted finalization', () => {
  const student = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const asset = (kind: 'video' | 'report', submissionId = '1187') => ({ uploadId: 'upload-' + kind, submissionId, kind, status: 'verified' as const,
    sizeBytes: 5, contentType: kind === 'video' ? 'video/webm' : 'application/pdf', verifiedAt: '2026-11-11T12:00:00Z', assetId: kind === 'video' ? 'whole' : 'report', questionId: null })
  const input = (uploads = [asset('video'), asset('report')], mode: 'whole-exam' | 'per-question' = 'whole-exam') =>
    ({ studentId: student, examId: '41', questionIds: ['q1'], mode, operationId: 'op-1', uploads, transcripts: [] })

  it('builds the receipt from the verified uploads, which CompleteUpload already linked', () => {
    const receipt = confirmVerifiedUploads(input(), () => new Date('2026-11-11T12:01:00Z'))
    expect(receipt).toEqual({ demo: false, submissionId: '1187', studentId: student, examId: '41', mode: 'whole-exam',
      submittedAt: '2026-11-11T12:01:00.000Z', status: 'submitted', uploads: [asset('video'), asset('report')] })
    expect(Object.isFrozen(receipt)).toBe(true)
  })
  it('refuses files linked to different submissions, no video, or per-question mode', () => {
    expect(() => confirmVerifiedUploads(input([asset('video'), asset('report', '1188')]))).toThrow('same submission')
    expect(() => confirmVerifiedUploads(input([asset('report')]))).toThrow('same submission')
    expect(() => confirmVerifiedUploads(input([asset('video'), asset('video')]))).toThrow('same submission')
    expect(() => confirmVerifiedUploads(input(undefined, 'per-question'))).toThrow('same submission')
  })
  it('reads the R2 host list and creates the real adapter only when one is configured', async () => {
    expect(r2UploadHosts(undefined)).toEqual([])
    expect(r2UploadHosts(` ${host} , ,${host.toUpperCase()}`)).toEqual([host, host.toUpperCase()])
    const client = { post200: vi.fn() }
    expect(createHostedSubmissionUploadApi(client, undefined)).toBeNull()
    expect(createHostedSubmissionUploadApi(client, ' ')).toBeNull()
    expect(() => createHostedSubmissionUploadApi(client, 'other.example')).toThrow('configured R2 hosts')
    const api = createHostedSubmissionUploadApi(client, host)!
    expect([api.demo, api.supportsPerQuestion]).toEqual([false, false])
    await expect(api.finalize(input())).resolves.toMatchObject({ demo: false, submissionId: '1187', status: 'submitted' })
    expect(client.post200).not.toHaveBeenCalled()
  })
})
