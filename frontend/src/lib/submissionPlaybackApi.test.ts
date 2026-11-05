import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createSubmissionPlaybackApi, isSubmissionId, parseSubmissionPlayback, PlaybackApiError } from './submissionPlaybackApi'

function response(overrides: Record<string, unknown> = {}) {
  return { submission_id: '21', exam_id: '9007199254740993',
    student: { student_id: '11111111-1111-4111-8111-111111111111', email: 'synthetic.a@vt.edu', full_name: 'Synthetic A' },
    status: 'ready_for_grading', error_message: null, uploaded_at: '2026-10-20T14:00:00Z', duration_ms: 24500,
    has_report: false, is_active: true, video: { url: 'https://storage.example.invalid/video.mp4?synthetic-signature', expires_at: '2026-10-20T16:15:00Z' },
    report: null, ...overrides }
}

describe('submission playback response boundary', () => {
  it('keeps BIGINT strings and maps only playback fields, without retaining object keys/feedback', () => {
    const parsed = parseSubmissionPlayback(response({ video_r2_key: 'private-key', final_comment: 'private-comment',
      arbitrary: 'private-response-extra' }), '21')
    expect(parsed).toEqual({ submissionId: '21', examId: '9007199254740993', studentName: 'Synthetic A', status: 'ready_for_grading',
      durationMs: 24500, video: { url: 'https://storage.example.invalid/video.mp4?synthetic-signature', expiresAt: '2026-10-20T16:15:00Z' } })
    expect(Object.isFrozen(parsed)).toBe(true)
    expect(Object.isFrozen(parsed.video)).toBe(true)
    expect(JSON.stringify(parsed)).not.toContain('private')
  })
  it('supports missing video, unknown duration, null student name and report metadata', () => {
    const parsed = parseSubmissionPlayback(response({ video: null, duration_ms: null,
      student: { student_id: '11111111-1111-4111-8111-111111111111', email: 'synthetic.a@vt.edu', full_name: null },
      has_report: true, report: { url: 'https://storage.example.invalid/report.pdf?synthetic-signature', expires_at: '2026-10-20T16:15:00Z', mime_type: 'application/pdf' } }), '21')
    expect(parsed.video).toBeNull()
    expect(parsed.durationMs).toBeNull()
    expect(parsed.studentName).toBe('synthetic.a@vt.edu')
    expect(parsed).not.toHaveProperty('report')
  })
  it('accepts explicit safe MIME metadata and an already expired link for player-controlled renewal', () => {
    expect(parseSubmissionPlayback(response({ video: { url: 'https://storage.example.invalid/video.webm?synthetic', expires_at: '2020-01-01T00:00:00Z', mime_type: 'video/webm' } }), '21').video?.mimeType).toBe('video/webm')
  })
  it.each(['0', '-1', '01', '1.1', '1e3', '21\n', ' 21', '9223372036854775808', '9007199254740993x', '', '../21', '21?x'])('rejects invalid submission ID %j without a request', async (id) => {
    const get = vi.fn()
    expect(isSubmissionId(id)).toBe(false)
    await expect(createSubmissionPlaybackApi({ get }).load(id)).rejects.toMatchObject({ status: 400, kind: 'invalid' })
    expect(get).not.toHaveBeenCalled()
  })
  it.each(['1', '9007199254740993', '9223372036854775807'])('preserves valid submission ID %s', (id) => {
    expect(isSubmissionId(id)).toBe(true)
    expect(parseSubmissionPlayback(response({ submission_id: id }), id).submissionId).toBe(id)
  })
  it.each([
    { submission_id: '22' }, { submission_id: 21 }, { exam_id: '0' }, { exam_id: Number('9007199254740993') },
    { duration_ms: -1 }, { duration_ms: Infinity }, { duration_ms: 1.5 }, { duration_ms: '24' }, { duration_ms: undefined },
    { status: 'Submitted' }, { status: '' }, { is_active: 'true' }, { has_report: 'false' }, { has_report: true },
    { uploaded_at: '2026-02-30T00:00:00Z' }, { uploaded_at: '2026-10-20' }, { uploaded_at: null },
    { video: undefined }, { video: {} }, { report: undefined }, { error_message: {} },
    { student: { student_id: 'invalid', email: 'synthetic@vt.edu', full_name: 'Synthetic' } },
    { student: { student_id: '11111111-1111-4111-8111-111111111111\n', email: 'synthetic@vt.edu', full_name: 'Synthetic' } },
    { student: { student_id: '11111111-1111-4111-8111-111111111111', email: 'synthetic\n@vt.edu', full_name: 'Synthetic' } },
    { student: { student_id: '11111111-1111-4111-8111-111111111111', email: 'synthetic@vt.edu', full_name: '\u0000' } },
  ])('rejects malformed or cross-submission fields %j', (changes) => {
    expect(() => parseSubmissionPlayback(response(changes), '21')).toThrow(PlaybackApiError)
  })
  it.each(['http://storage.example.invalid/video.mp4', '//storage.example.invalid/video.mp4', 'javascript:alert(1)',
    'data:video/mp4,abc', 'blob:https://viva.invalid/example', 'https://user:password@storage.example.invalid/video.mp4',
    'https://storage.example.invalid/video.mp4#secret', 'https://storage.example.invalid/video.mp4\n',
    'https://storage.example.invalid\\video.mp4', ' https://storage.example.invalid/video.mp4',
  ])('rejects unsafe playback URL %j without reflecting it in errors', (url) => {
    try { parseSubmissionPlayback(response({ video: { url, expires_at: '2026-10-20T16:15:00Z' } }), '21'); throw new Error('Expected boundary rejection') }
    catch (failure) { expect(failure).toBeInstanceOf(PlaybackApiError); expect((failure as Error).message).not.toContain(url) }
  })
  it.each([{ expires_at: 'invalid' }, { expires_at: '2026-10-20T16:15:00' }, { mime_type: 'text/html' }, { mime_type: 'video/mp4;codecs=x' }])('rejects unusable link metadata %j', (metadata) => {
    expect(() => parseSubmissionPlayback(response({ video: { ...response().video, ...metadata } }), '21')).toThrow(PlaybackApiError)
  })
})

describe('authenticated submission loading and renewal', () => {
  it('reads and refreshes through the agreed GET and submission_id query; no actor or token in query', async () => {
    const get = vi.fn(async () => response())
    const api = createSubmissionPlaybackApi({ get })
    const signal = new AbortController().signal
    await api.load('21', signal)
    await api.load('21', signal)
    expect(get).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenNthCalledWith(1, '/IndividualSubmission', signal, { submission_id: '21' })
    expect(get).toHaveBeenNthCalledWith(2, '/IndividualSubmission', signal, { submission_id: '21' })
  })
  it.each([[401, 'unauthorized'], [403, 'forbidden'], [404, 'not-found'], [429, 'unavailable'], [503, 'unavailable']])('maps HTTP%s to %s without retry or raw body leakage', async (status, kind) => {
    const get = vi.fn(async () => { throw new ApiClientError(status as number, 'RAW_SIGNED_URL_SECRET') })
    await expect(createSubmissionPlaybackApi({ get }).load('21')).rejects.toMatchObject({ status, kind })
    await expect(createSubmissionPlaybackApi({ get }).load('21')).rejects.not.toThrow('RAW_SIGNED_URL_SECRET')
    expect(get).toHaveBeenCalledTimes(2)
  })
  it('hides unknown network exceptions', async () => {
    const get = vi.fn(async () => { throw new Error('RAW_SIGNED_URL_SECRET') })
    await expect(createSubmissionPlaybackApi({ get }).load('21')).rejects.toMatchObject({ status: 503, kind: 'unavailable' })
  })
  it('does not send an already cancelled read', async () => {
    const get = vi.fn(), controller = new AbortController()
    controller.abort()
    await expect(createSubmissionPlaybackApi({ get }).load('21', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
  })
  it('rejects late previous-session data even when the transport ignores cancellation', async () => {
    const controller = new AbortController()
    const get = vi.fn(async () => { controller.abort(); return response() })
    await expect(createSubmissionPlaybackApi({ get }).load('21', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
