import { describe, expect, it } from 'vitest'
import { validateRecordingDraft } from './recordingDraft'
const context = { studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', examId: 'practice', questionIds: ['q1'] }
const empty = { ...context, mode: 'whole-exam', answers: [], savedAt: '2026-10-28T12:00:00.000Z' }
describe('upload selections in recording drafts', () => {
  it('retains original report/video File bytes and explicit source selection', () => {
    const report = new File(['%PDF-1.7 synthetic'], 'report.pdf', { type: 'application/pdf' })
    const externalVideo = new File(['synthetic media'], 'answer.webm', { type: 'video/webm' })
    const result = validateRecordingDraft({ ...empty, uploadSelection: { report, externalVideo, videoSource: 'file', signedUrl: 'never-persist' } }, context)
    expect(result.uploadSelection).toEqual({ report, externalVideo, videoSource: 'file' })
    expect(result.uploadSelection?.report).toBe(report)
    expect(result.uploadSelection?.externalVideo).toBe(externalVideo)
  })
  it('keeps old drafts compatible without fabricating an upload selection', () => {
    expect(validateRecordingDraft(empty, context).uploadSelection).toBeUndefined()
  })
  it.each([
    { report: new File(['bad'], 'bad.txt', { type: 'text/plain' }), externalVideo: null, videoSource: 'recording' },
    { report: null, externalVideo: new File([''], 'empty.mp4', { type: 'video/mp4' }), videoSource: 'file' },
    { report: null, externalVideo: null, videoSource: 'unknown' },
  ])('rejects invalid file/source metadata before overwriting a saved draft', (uploadSelection) => {
    expect(() => validateRecordingDraft({ ...empty, uploadSelection }, context)).toThrow()
  })
})
