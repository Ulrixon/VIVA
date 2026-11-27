import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createSubmissionWorkApi, parseSubmissionWorkDetail } from './submissionWorkApi'

function response(change: Record<string, unknown> = {}) {
  return { submission_id: '21', exam_id: '9007199254740993',
    student: { student_id: '11111111-1111-4111-8111-111111111111', email: 'synthetic@vt.edu', full_name: 'Synthetic Student' },
    status: 'ready_for_grading', error_message: null, uploaded_at: '2026-11-02T12:00:00Z', duration_ms: 24000,
    has_report: true, is_active: true, video: { url: 'https://storage.invalid/signed?synthetic-video', expires_at: '2026-11-02T12:15:00Z' },
    report: { url: 'https://storage.invalid/signed?synthetic-report', expires_at: '2026-11-02T12:15:00Z', mime_type: 'application/pdf' }, ...change }
}
describe('submission work read boundary', () => {
  it('validates individual question links while the combined player is processing', () => {
    const clip = { question_id: '71', url: 'https://media.invalid/clip.webm', expires_at: '2026-11-22T12:00:00Z' }
    const work = parseSubmissionWorkDetail(response({ video:null, question_videos:[clip, {...clip,question_id:'72'}] }), '21')
    expect(work.playback).toMatchObject({video:null,hasQuestionVideos:true})
    expect(work.questionVideos?.map(c=>c.questionId)).toEqual(['71','72'])
    for (const bad of [[clip,clip], [{...clip, url:'http://insecure.invalid/v'}], [{}]]) {
      expect(() => parseSubmissionWorkDetail(response({question_videos:bad}), '21')).toThrow()
    }
  })
  it('retains validated report metadata alongside existing playback without keys/raw payloads', () => {
    const work = parseSubmissionWorkDetail(response({ report_r2_key: 'PRIVATE report key', feedback: 'PRIVATE feedback', token: 'PRIVATE token' }), '21')
    expect(work.playback.examId).toBe('9007199254740993')
    expect(work.report).toEqual({ url: 'https://storage.invalid/signed?synthetic-report', expiresAt: '2026-11-02T12:15:00Z', filename: 'written-report.pdf' })
    expect(work.uploadedAt).toBe('2026-11-02T12:00:00Z'); expect(JSON.stringify(work)).not.toContain('PRIVATE')
    expect(Object.isFrozen(work)).toBe(true); expect(Object.isFrozen(work.report)).toBe(true)
  })
  it('accepts an optional missing report/video without inventing attachments', () => {
    const work = parseSubmissionWorkDetail(response({ report: null, has_report: false, video: null }), '21')
    expect(work.report).toBeNull(); expect(work.playback.video).toBeNull()
  })
  it.each([
    { submission_id: '22' }, { has_report: false },
    { report: { url: 'javascript:private', expires_at: '2026-11-02T12:15:00Z' } },
    { report: { url: 'https://storage.invalid/private', expires_at: 'yesterday' } },
    { report: { url: 'https://storage.invalid/private', expires_at: '2026-11-02T12:15:00Z', mime_type: 'text/html' } },
    { uploaded_at: null },
  ])('reuses the contract checks for unusable work metadata %o', (change) => {
    expect(() => parseSubmissionWorkDetail(response(change), '21')).toThrow('could not be verified')
  })
  it('reads and renews video/report together through the same existing endpoint', async () => {
    const get = vi.fn(async () => response()), api = createSubmissionWorkApi({ get }), signal = new AbortController().signal
    await api.loadWork('21', signal); await api.loadWork('21', signal)
    expect(get.mock.calls).toEqual([['/IndividualSubmission', signal, { submission_id: '21' }], ['/IndividualSubmission', signal, { submission_id: '21' }]])
  })
  it('does not fetch invalid IDs or an already cancelled context', async () => {
    const get = vi.fn(), api = createSubmissionWorkApi({ get }), abort = new AbortController(); abort.abort()
    await expect(api.loadWork('../21')).rejects.toMatchObject({ status: 400 })
    await expect(api.loadWork('21', abort.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(get).not.toHaveBeenCalled()
  })
  it.each([401, 403, 404, 503])('sanitizes API%s without exposing raw signed URLs', async (status) => {
    const get = vi.fn(async () => { throw new ApiClientError(status, 'PRIVATE https://storage.invalid?signature=secret') })
    await expect(createSubmissionWorkApi({ get }).loadWork('21')).rejects.toMatchObject({ status })
    try { await createSubmissionWorkApi({ get }).loadWork('21') } catch (error) { expect((error as Error).message).not.toMatch(/PRIVATE|signature|storage.invalid/) }
  })
  it('discards a success arriving after cancellation', async () => {
    const abort = new AbortController(), get = vi.fn(async () => { abort.abort(); return response() })
    await expect(createSubmissionWorkApi({ get }).loadWork('21', abort.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
