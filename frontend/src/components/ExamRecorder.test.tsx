import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ExamRecorder from './ExamRecorder'
import type { ExamRecorderControls, RecordedExamTake } from '../hooks/useExamRecorder'
import { RecordingHandoff } from '../pages/StudentExamRecordingPage'

function controls(change: Partial<ExamRecorderControls> = {}): ExamRecorderControls {
  return { status: 'idle', stream: null, take: null, elapsedMs: 0, audioLevel: 0, microphoneMuted: false, error: null,
    start: vi.fn(() => true), stop: vi.fn(), reRecord: vi.fn(() => true), discard: vi.fn(), cancel: vi.fn(), ...change }
}
function take(name = 'response.webm', type = 'video/webm;codecs=vp8,opus'): RecordedExamTake {
  const file = new File(['synthetic-media-only'], name, { type })
  return { file, mimeType: file.type, sizeBytes: file.size, durationMs: 15600,
    recordedAt: '2026-10-26T12:00:00Z', previewUrl: 'blob:synthetic-latest-take' }
}

describe('exam recording controls', () => {
  it('starts with zero timer/meter and no active device or fake readiness', () => {
    const recorder = controls(), html = renderToStaticMarkup(createElement(ExamRecorder, { recorder }))
    expect(html).toContain('00:00')
    expect(html).toContain('aria-valuenow="0"')
    expect(html).toContain('Camera and microphone are off.')
    expect(html).toMatch(/<button[^>]*>Record<\/button>/)
    expect(html).toMatch(/disabled=""[^>]*>Stop/)
    expect(html).toMatch(/disabled=""[^>]*>Re-record/)
    expect(html).not.toContain('<video')
    expect(recorder.start).not.toHaveBeenCalled()
  })
  it('shows actual level/timer and a muted live preview while capturing', () => {
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'recording',
      stream: {} as MediaStream, elapsedMs: 62400, audioLevel: 0.4 }) }))
    expect(html).toContain('01:02')
    expect(html).toContain('aria-valuenow="40"')
    expect(html).toContain('Sound detected')
    expect(html).toContain('muted=""')
    expect(html).toContain('Live camera preview')
    expect(html).toMatch(/disabled=""[^>]*>Record/)
    expect(html).toMatch(/<button type="button">Stop/)
  })
  it('does not advertise sound when the microphone track is muted', () => {
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'recording',
      stream: {} as MediaStream, audioLevel: 0.8, microphoneMuted: true }) }))
    expect(html).toContain('Microphone interrupted')
    expect(html).toContain('Microphone is muted or unavailable')
    expect(html).not.toContain('>Sound detected<')
  })
  it('uses the latest real take URL for native audible playback and download', () => {
    const saved = take()
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'ready', take: saved, elapsedMs: saved.durationMs }) }))
    expect(html).toContain('src="blob:synthetic-latest-take"')
    expect(html).toContain('controls=""')
    expect(html).toContain('download="response.webm"')
    expect(html).not.toContain('muted=""')
    expect(html).not.toContain('autoPlay=""')
    expect(html).toContain('Camera and microphone are off.')
    expect(html).toMatch(/<button[^>]*>Re-record<\/button>/)
  })
  it.each(['requesting', 'stopping'] as const)('locks duplicate start and offers cancellation in %s', (status) => {
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status }) }))
    expect(html).toMatch(/disabled=""[^>]*>Record/)
    expect(html).toContain('Cancel recording')
    expect(html).not.toContain('Download recording')
  })
  it('renders permission failures and unsupported browsers without pretending capture is active', () => {
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'error', error: 'Camera or microphone permission was denied.' }) }))
    expect(html).toContain('role="alert"')
    expect(html).toContain('permission was denied')
    const unsupported = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'unsupported' }) }))
    expect(unsupported).toContain('Browser recording is unavailable')
    expect(unsupported).toMatch(/disabled=""[^>]*>Record/)
  })
  it('passes exact MIME/file size/duration to the selection view without an upload or Submitted claim', () => {
    const saved = take('latest.mp4', 'video/mp4;codecs=avc1.42e01e,mp4a.40.2')
    const html = renderToStaticMarkup(createElement(RecordingHandoff, { take: saved }))
    expect(html).toContain(saved.file.name)
    expect(html).toContain(saved.mimeType)
    expect(html).toContain('00:15')
    expect(html).toContain('Latest take selected · not submitted')
    expect(html).not.toContain('response.webm')
    expect(renderToStaticMarkup(createElement(RecordingHandoff, { take: null }))).toContain('No recording selected')
  })
  it('summarizes the selected question file even when an alternative recorded take exists', () => {
    const file = new File(['video'], 'selected-answer.mp4', { type: 'video/mp4' })
    const html = renderToStaticMarkup(createElement(RecordingHandoff, { take: take(), selectedFile: file, questionNumber: 2 }))
    expect(html).toContain('Your video for question 2')
    expect(html).toContain('selected-answer.mp4')
    expect(html).not.toContain('Latest take selected')
  })
  it('labels default source choices without requesting permission or losing an existing take', () => {
    const saved = take(), recorder = controls({ status: 'ready', take: saved })
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder }))
    expect(html).toContain('Camera and microphone sources')
    expect(html).toContain('Default camera'); expect(html).toContain('Default microphone')
    expect(html).toContain('Refresh devices')
    expect(html).toContain('changing a selection keeps your current take')
    expect(html).toContain('Speaker choices are not available')
    expect(html).toContain(saved.previewUrl)
    expect(recorder.start).not.toHaveBeenCalled(); expect(recorder.discard).not.toHaveBeenCalled()
  })
  it('locks new/discard actions when externally disabled while preserving Stop and cancellation cleanup', () => {
    const recording = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'recording', stream: {} as MediaStream }), disabled: true }))
    expect(recording).toMatch(/disabled=""[^>]*>Record/)
    expect(recording).toMatch(/<button type="button">Stop/)
    const ready = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'ready', take: take() }), disabled: true }))
    expect(ready).toMatch(/disabled=""[^>]*>Re-record/)
    expect(ready).toMatch(/disabled=""[^>]*>Discard recording/)
    const requesting = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls({ status: 'requesting' }), disabled: true }))
    expect(requesting).toMatch(/<button[^>]*class="exam-recorder__cancel"[^>]*>Cancel recording/)
  })
  it('accepts a question-specific description and does not fire transcript observers during SSR', () => {
    const onRecordingStart = vi.fn(), onRecordingStop = vi.fn()
    const html = renderToStaticMarkup(createElement(ExamRecorder, { recorder: controls(), description: 'Record only this question.', onRecordingStart, onRecordingStop }))
    expect(html).toContain('Record only this question.')
    expect(html).not.toContain('One video covers the whole exam')
    expect(onRecordingStart).not.toHaveBeenCalled(); expect(onRecordingStop).not.toHaveBeenCalled()
  })
})
