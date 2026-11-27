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
  it('fails closed instead of creating a demo submission for a real exam without a configured API', () => {
    const html = renderToStaticMarkup(createElement(SubmissionUpload, { context: { ...context, examId: '41' },
      mode: 'whole-exam', recordings: [], initialSelection: { report, externalVideo: video, videoSource: 'file' } }))
    expect(html).toContain('role="alert"'); expect(html).toContain('upload service is not configured')
    expect(html).not.toContain('Practice demo'); expect(html).not.toContain('Submit answers</button>')
    expect(html).not.toContain('type="file"'); expect(html).not.toContain('Demo submission confirmed')
  })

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
    expect(html).toContain('Choose Retry failed files in step 3. Files already verified will be kept.')
    expect(html).toContain('<summary>What if an upload fails?</summary>')
    expect(html).not.toContain('Submission confirmed')
  })
  it('keeps finalization disabled after file verification until explicit review', () => {
    const html = render({ assets: verified(), canReview: true })
    expect(html).toContain('Selected files verified')
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
    expect(html).toMatch(/disabled=""[^>]*>Files verified</)
    expect(html).not.toMatch(/>Upload files<\/button>/)
    const reviewed = render({ assets: verified(), reviewed: true, canReview: true, canFinalize: true })
    const button = reviewed.match(/<button\b([^>]*)>Submit answers<\/button>/)
    expect(button).not.toBeNull()
    expect(button![1]).not.toContain('disabled')
    expect(button![1]).toContain('aria-describedby=')
  })
  it('offers a source switch only when a recording and an alternative file are available', () => {
    const selection = { report, externalVideo: video, videoSource: 'file' as const }
    expect(render({ selection, hasRecording: false })).not.toContain('type="radio"')
    expect(render({ selection, hasRecording: true })).toContain('Use current recording')
    expect(render({ hasRecording: true })).toContain('Using your recording · answer.webm')
  })
  it('locks changing files/source/review while busy and exposes explicit cancellation for uploads', () => {
    const html = render({ busy: true, canUpload: false, canCancel: true })
    expect(html).toContain('aria-busy="true"')
    expect(html.match(/<fieldset[^>]*disabled=""/g)).toHaveLength(2)
    expect(html).toContain('Cancel upload')
    expect(html).not.toMatch(/<button[^>]*>Retry failed files/)
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
  })
  it('provides a separate file picker for each assigned question and retains the PDF', () => {
    const html = render({ demo: false, mode: 'per-question', questionIds: ['71', '72'], expectedVideos: 2 })
    expect(html).toContain('Choose video for question 1')
    expect(html).toContain('Choose video for question 2')
    expect(html).not.toContain('uploads are simulated')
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

describe('beginner submission guidance', () => {
  it('previews the final selected assets before review without previewing an unused alternative video', () => {
    const alternative = new File(['synthetic alternate'], 'unused-alternative.mp4', { type: 'video/mp4' })
    const html = render({ selection: { report, externalVideo: alternative, videoSource: 'recording' } })
    const previews = html.slice(html.indexOf('aria-label="Final selected files"'), html.indexOf('class="submission-upload__review"'))
    expect(previews).toContain('Final video preview'); expect(previews).toContain('answer.webm')
    expect(previews).toContain('Final PDF report preview'); expect(previews).toContain('report.pdf')
    expect(previews).not.toContain('unused-alternative.mp4')
    expect(html.indexOf('Final video preview')).toBeLessThan(html.indexOf('I reviewed the uploaded videos and report.'))
  })

  it('previews the current external video when it replaces a recording selection', () => {
    const external = new File(['synthetic selected'], 'selected-final.mp4', { type: 'video/mp4' })
    const html = render({ selection: { report, externalVideo: external, videoSource: 'file' }, assets: [
      { ...props().assets[0], file: external }, props().assets[1],
    ] })
    const previews = html.slice(html.indexOf('aria-label="Final selected files"'), html.indexOf('class="submission-upload__review"'))
    expect(previews).toContain('selected-final.mp4'); expect(previews).not.toContain('answer.webm')
    expect(previews.match(/data-preview-kind="video"/g)).toHaveLength(1)
  })

  it('keeps the exact preview files available through upload, verification and confirmed receipt views', () => {
    for (const change of [{ busy: true }, { assets: verified(), canReview: true },
      { assets: verified(), receipt: { demo: false, submissionId: '91', studentId: context.studentId, examId: '41',
        mode: 'whole-exam', submittedAt: '2026-11-11T12:00:00Z', status: 'submitted', uploads: [] } as SubmissionUploadReceipt }]) {
      const html = render(change)
      expect(html).toContain('Final video preview'); expect(html).toContain('Final PDF report preview')
      expect(html.match(/data-preview-kind="video"/g)).toHaveLength(1)
      expect(html.match(/data-preview-kind="report"/g)).toHaveLength(1)
    }
  })

  it('identifies every per-question practice preview and never invents a missing video', () => {
    const html = render({ mode: 'per-question', expectedVideos: 3, assets: [
      { ...props().assets[0], id: 'question-2', questionNumber: 2 }, props().assets[1],
    ] })
    expect(html).toContain('Final question 2 video preview')
    expect(html).not.toContain('Final question 1 video preview')
    expect(html).not.toContain('Final question 3 video preview')
    expect(html).toContain('Final PDF report preview')
  })

  it('explains how to reach previews when no final files are selected', () => {
    const html = render({ assets: [], selection: { report: null, externalVideo: null, videoSource: 'recording' }, canUpload: false })
    expect(html).toContain('Choose your video and PDF report to preview the final files here.')
    expect(html).not.toContain('data-preview-kind=')
  })

  it('explains the four steps in order and distinguishes choosing/saving from submitting', () => {
    const html = render()
    const labels = ['1. Choose your video', '2. Add your written report', '3. Upload your files', '4. Review and submit']
    const positions = labels.map((label) => html.indexOf(label))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(html.indexOf('Next step')).toBeLessThan(positions[0])
    expect(html).toContain('You need one video and a PDF report.')
    expect(html).toContain('Keep this page open until every file is uploaded and verified.')
  })

  it('provides explicit file-picker buttons with formats, limits, and empty selection feedback', () => {
    const html = render({ selection: { report: null, externalVideo: null, videoSource: 'recording' }, assets: [], canUpload: false })
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Choose video file<\/button>/)
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Choose PDF report<\/button>/)
    expect(html).toContain('MP4/WebM · up to 500 MiB')
    expect(html).toContain('PDF report (required · up to 25 MiB)')
    expect(html).toContain('No video selected yet.')
    expect(html).toContain('No PDF report selected yet.')
    expect(html).toMatch(/type="file"[^>]*hidden=""[^>]*aria-label="Existing video file"/)
    expect(html).toMatch(/type="file"[^>]*hidden=""[^>]*aria-label="PDF report"/)
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]))
    for (const attribute of html.matchAll(/aria-describedby="([^"]+)"/g)) {
      for (const id of attribute[1].split(' ')) expect(ids.has(id)).toBe(true)
    }
  })

  it('names selected files and offers replacement without implying both video sources will upload', () => {
    const html = render({ selection: { report, externalVideo: video, videoSource: 'recording' } })
    expect(html).toContain('Replace video file')
    expect(html).toContain('Replace PDF report')
    expect(html).toContain('Selected video: answer.webm')
    expect(html).toContain('Selected report: report.pdf')
    expect(html).toContain('Current recording selected for upload. This file is kept as an alternative.')
    expect(html).toContain('This PDF is selected for your submission.')
    const selectedFile = render({ selection: { report, externalVideo: video, videoSource: 'file' } })
    expect(selectedFile).toContain('This is the video selected for your submission.')
    expect(selectedFile).not.toContain('This file is kept as an alternative.')
  })

  it('first directs a missing-video student to record or choose a file', () => {
    const html = render({ assets: [{ id: 'report', kind: 'report', file: report, phase: 'idle', loadedBytes: 0, error: null, retryable: false }], canUpload: false })
    expect(html).toContain('Choose a video file below, or record in Prepare response.')
    expect(html).toMatch(/disabled=""[^>]*>Upload files/)
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
  })

  it('directs a student with a video but no report to the required PDF selection', () => {
    const html = render({ assets: [props().assets[0]], selection: { report: null, externalVideo: null, videoSource: 'recording' }, canUpload: false })
    expect(html).toContain('Choose your required PDF report in step 2 to continue.')
    expect(html).not.toContain('Your files are verified. Tick the review checkbox')
  })

  it('requires upload and verification after files are selected, before asking for the review checkbox', () => {
    const html = render()
    expect(html).toContain('Choose Upload files in step 3 and wait until every file says Uploaded and verified.')
    expect(html).toMatch(/type="checkbox"[^>]*disabled=""/)
    expect(html).not.toContain('You are ready. Choose Submit answers below')
  })

  it('asks for the review checkbox only after all selected files are verified', () => {
    const html = render({ assets: verified(), canReview: true })
    expect(html).toContain('Your files are verified. Tick the review checkbox in step 4 to enable Submit answers.')
    expect(html).not.toMatch(/type="checkbox"[^>]*disabled=""/)
    expect(html).toMatch(/disabled=""[^>]*>Submit answers/)
  })

  it('announces readiness after explicit review while keeping demo scope clear', () => {
    const html = render({ assets: verified(), canReview: true, reviewed: true, canFinalize: true })
    expect(html).toContain('You are ready. Choose Submit answers below, then wait for your confirmation receipt.')
    expect(html).toContain('Practice upload is simulated. Your receipt stays in this browser.')
  })

  it('shows how many recorded or selected question videos are still required', () => {
    const html = render({ mode: 'per-question', expectedVideos: 3, canUpload: false })
    expect(html).toContain('Choose a file for each unanswered question below, or record it in Prepare response (1 of 3 ready).')
    expect(html).toContain('1 of 3 videos are ready.')
    expect(html).toContain('Replace PDF report')
    expect(html).not.toContain('Choose video file</button>')
    expect(html).not.toContain('aria-label="Existing video file"')
  })

  it.each([
    [{ busy: true }, 'Please wait for the current step to finish. Keep this page open.'],
    [{ disabled: true }, 'Stop recording and finish the live transcript, or wait for draft saving to finish, before uploading.'],
  ] as const)('explains temporary locks without falsely asking for missing files', (change, expected) => {
    const html = render({ ...change, assets: [], selection: { report: null, externalVideo: null, videoSource: 'recording' }, canUpload: false })
    expect(html).toContain(expected)
    expect(html.match(/<fieldset[^>]*disabled=""/g)).toHaveLength(2)
    expect(html).not.toContain('Choose a video file below, or record in Prepare response.')
  })

  it('directs a failed final confirmation to Submit answers without asking for another upload', () => {
    const html = render({ assets: verified(), canReview: true, reviewed: true, canFinalize: true, error: 'Confirmation failed. Retry.' })
    expect(html).toContain('Your files are verified, but submission was not confirmed. Choose Submit answers to try again.')
    expect(html).not.toContain('Choose Upload files in step 3 and wait')
  })
  it('explains a closed exam even when a student already selected the required files', () => {
    const html = render({ disabled: true, canUpload: false, disabledReason: 'This exam is closed for new submissions.' })
    expect(html).toContain('This exam is closed for new submissions.')
    expect(html).not.toContain('Stop recording and finish the live transcript')
    expect(html).toMatch(/disabled=""[^>]*>Upload files/)
  })

  it('shows the confirmed receipt as the next step instead of prompting another submission', () => {
    const receipt = { demo: true, submissionId: 'demo-clarity', studentId: context.studentId, examId: 'practice',
      mode: 'whole-exam', submittedAt: '2026-11-09T12:00:00Z', status: 'submitted', uploads: [] } as SubmissionUploadReceipt
    const html = render({ receipt, assets: verified(), reviewed: true, canUpload: false })
    expect(html).toContain('Your submission is confirmed. Keep the receipt below.')
    expect(html).toContain('Demo submission confirmed')
    expect(html).not.toContain('You are ready. Choose Submit answers below')
  })
})
