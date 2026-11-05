import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SubmissionUpload, { SubmissionUploadView } from './SubmissionUpload'
import type { SubmissionUploadViewProps } from './SubmissionUpload'
import type { SubmissionUploadReceipt } from '../lib/submissionUpload'

const video = new File(['synthetic-video-only'], 'answer.webm', { type: 'video/webm;codecs=vp8,opus' })
const report = new File(['%PDF-1.7\nsynthetic-report'], 'report.pdf', { type: 'application/pdf' })
const context = { studentId: '11111111-1111-4111-8111-111111111111', examId: 'practice', questionIds: ['question-1'] }
function props(change: Partial<SubmissionUploadViewProps> = {}): SubmissionUploadViewProps {
  return { mode: 'whole-exam', demo: true, selection: { report, externalVideo: null, videoSource: 'recording' },
    assets: [{ id: 'whole', kind: 'video', file: video, phase: 'idle', loadedBytes: 0, error: null, retryable: false },
      { id: 'report', kind: 'report', file: report, phase: 'idle', loadedBytes: 0, error: null, retryable: false }],
    expectedVideos: 1, busy: false, disabled: false, error: '', notice: '', receipt: null, reviewed: false,
    canUpload: true, canRetry: false, canFinalize: false, canReview: false, canCancel: false,
    onVideoFile: vi.fn(), onReportFile: vi.fn(), onSource: vi.fn(), onRemoveVideo: vi.fn(), onRemoveReport: vi.fn(),
    onUpload: vi.fn(), onRetry: vi.fn(), onSubmit: vi.fn(), onCancel: vi.fn(), onReview: vi.fn(), ...change }
}
const render = (change: Partial<SubmissionUploadViewProps> = {}) => renderToStaticMarkup(createElement(SubmissionUploadView, props(change)))
const verified = () => props().assets.map((asset) => ({ ...asset, phase: 'verified', loadedBytes: asset.file.size }))

describe('explicit upload and finalization UI', () => {
  it('requires separate upload and reviewed submit actions without invoking either during render', () => {
    const value = props(), html = renderToStaticMarkup(createElement(SubmissionUploadView, value))
    expect(html).toContain('Upload files')
    expect(html).toContain('I reviewed the uploaded videos and report.')
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
    expect(html).toContain('Waiting to upload')
    expect(value.onUpload).not.toHaveBeenCalled(); expect(value.onSubmit).not.toHaveBeenCalled()
    expect(html).not.toContain('type="submit"')
  })
  it('retains recorded/file choices separately and names both PDF and video limits', () => {
    const html = render({ selection: { report, externalVideo: video, videoSource: 'recording' } })
    expect(html).toContain('Use current recording')
    expect(html).toContain('Use selected video file')
    expect(html).toContain('Selected video: answer.webm')
    expect(html).toContain('Selected report: report.pdf')
    expect(html).toContain('required · up to 25 MiB')
    expect(html).toContain('up to 500 MiB')
    expect(html).toContain('accept="application/pdf,.pdf"')
    expect(html).toContain('accept="video/mp4,video/webm,.mp4,.webm"')
  })
  it('shows missing prerequisites before upload or submit can begin', () => {
    const html = render({ assets: [], selection: { report: null, externalVideo: null, videoSource: 'recording' }, canUpload: false })
    expect(html).toContain('0 of 1 required videos selected')
    expect(html).toContain('Select a PDF report')
    expect(html).toMatch(/disabled=""[^>]*>Upload files/)
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
  })
  it('renders individual accessible progress from actual bytes while preserving verified rows on failure', () => {
    const html = render({ assets: [{ id: 'whole', kind: 'video', file: video, phase: 'verified', loadedBytes: video.size, error: null, retryable: false },
      { id: 'report', kind: 'report', file: report, phase: 'error', loadedBytes: 5, error: 'Connection interrupted. Retry this file.', retryable: true }], canRetry: true })
    expect(html).toContain('Uploaded and verified')
    expect(html).toContain('Upload failed')
    expect(html).toContain('Retry failed files')
    expect(html).toContain('aria-label="Upload progress for answer.webm"')
    expect(html).toContain('aria-label="Upload progress for report.pdf"')
    expect(html).toContain('value="5"')
    expect(html).toContain('Connection interrupted. Retry this file.')
    expect(html).not.toContain('Submission confirmed')
  })
  it('keeps finalization disabled after file verification until explicit review', () => {
    const html = render({ assets: verified(), canReview: true })
    expect(html).toContain('Selected files verified')
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
    const reviewed = render({ assets: verified(), reviewed: true, canReview: true, canFinalize: true })
    expect(reviewed).toMatch(/class="submission-upload__submit">Submit answers/)
  })
  it('locks changing files/source/review while busy and exposes explicit cancellation for uploads', () => {
    const html = render({ busy: true, canUpload: false, canCancel: true })
    expect(html).toContain('aria-busy="true"')
    expect(html.match(/<fieldset[^>]*disabled=""/g)).toHaveLength(2)
    expect(html).toContain('Cancel upload')
    expect(html).not.toMatch(/<button[^>]*>Retry failed files/)
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
  })
  it('clearly labels multi-video per-question uploads as a demo extension', () => {
    const html = render({ mode: 'per-question', expectedVideos: 2 })
    expect(html).toContain('Per-question uploads are a demo extension')
    expect(html).toContain('current hosted workflow accepts one exam video')
    expect(html).not.toContain('Existing video file')
    expect(html).not.toContain('Use selected video file')
    expect(html).toContain('PDF report')
  })
  it('disambiguates same-named question files using their canonical question numbers', () => {
    const html = render({ mode: 'per-question', expectedVideos: 3, assets: [
      { id: 'question-2', questionNumber: 2, kind: 'video', file: video, phase: 'uploading', loadedBytes: 5, error: null, retryable: false },
      { id: 'question-3', questionNumber: 3, kind: 'video', file: video, phase: 'verified', loadedBytes: video.size, error: null, retryable: false },
    ] })
    expect(html).toContain('Question 2 video')
    expect(html).toContain('Question 3 video')
    expect(html).toContain('Upload progress for question 2 video: answer.webm')
    expect(html).toContain('Upload progress for question 3 video: answer.webm')
  })
  it('shows a final receipt only from the supplied verified result and keeps mock scope explicit', () => {
    const receipt = { demo: true, submissionId: 'demo-1', studentId: context.studentId, examId: 'practice',
      mode: 'whole-exam', submittedAt: '2026-10-28T12:00:00Z', status: 'submitted', uploads: [] } as SubmissionUploadReceipt
    const html = render({ receipt, assets: verified(), reviewed: true, canUpload: false })
    expect(html).toContain('Demo submission confirmed')
    expect(html).toContain('demo-1')
    expect(html).toContain('hosted exam status is unchanged')
  })
  it('escapes filenames and error text as ordinary React text', () => {
    const injected = new File(['synthetic'], '<img src=x>.pdf', { type: 'application/pdf' })
    const html = render({ selection: { report: injected, externalVideo: null, videoSource: 'recording' }, error: '<script>invalid()</script>' })
    expect(html).toContain('&lt;img src=x&gt;.pdf')
    expect(html).toContain('&lt;script&gt;invalid()&lt;/script&gt;')
    expect(html).not.toContain('<script>')
  })
  it('uses unique label/heading IDs when rendered beside another upload form', () => {
    const html = renderToStaticMarkup(createElement('div', null, createElement(SubmissionUploadView, props()), createElement(SubmissionUploadView, props())))
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('renders restored file selections without automatic upload, callback, or mock receipt', () => {
    const onSelectionChange = vi.fn(), onBusyChange = vi.fn(), onSubmitted = vi.fn()
    const html = renderToStaticMarkup(createElement(SubmissionUpload, { context, mode: 'whole-exam', recordings: [],
      initialSelection: { report, externalVideo: video, videoSource: 'file' }, onSelectionChange, onBusyChange, onSubmitted }))
    expect(html).toContain('Selected report: report.pdf')
    expect(html).toContain('Selected video: answer.webm')
    expect(html).toContain('Waiting to upload')
    expect(html).not.toContain('Demo submission confirmed')
    expect(onSelectionChange).not.toHaveBeenCalled(); expect(onBusyChange).not.toHaveBeenCalled(); expect(onSubmitted).not.toHaveBeenCalled()
  })
})
