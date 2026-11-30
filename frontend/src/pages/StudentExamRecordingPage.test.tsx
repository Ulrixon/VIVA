import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { RecordingAnswers, StudentSubmittedWork } from './StudentExamRecordingPage'
import type { StudentRecordingExam } from '../lib/studentRecordingApi'
import type { SubmissionUploadApi } from '../lib/submissionUpload'

const studentId = '11111111-1111-4111-8111-111111111111'
const exam: StudentRecordingExam = { examId: '41', courseId: '12', title: 'Synthetic assigned exam', dueAt: null,
  instructions: 'Real saved instructions.', questions: [{ id: '71', prompt: 'Real saved question.' }], contentSource: 'api', notice: 'Saved content.',
  canSubmit: true, allowMultipleAttempts: false, submission: null }
function api(): SubmissionUploadApi {
  return { demo: false, supportsPerQuestion: true, requestUpload: vi.fn(), put: vi.fn(), verifyUpload: vi.fn(), finalize: vi.fn() }
}

describe('student cloud recording and confirmed preview presentation', () => {
  it('offers both recording modes for an assigned exam and performs no transfer while rendering', () => {
    const cloud = api()
    const html = renderToStaticMarkup(<MemoryRouter><RecordingAnswers studentId={studentId} exam={exam} cloudUploadApi={cloud} /></MemoryRouter>)
    expect(html).toContain('<h1>Synthetic assigned exam</h1>')
    expect(html).toContain('aria-current="step" aria-controls="response-prepare"')
    expect(html).toMatch(/id="response-upload"[^>]*hidden/)
    expect(html).toContain('Real saved question.')
    expect(html).toContain('Separate video for each question')
    expect(html).toContain('One video for the whole exam')
    expect(html).not.toContain('Practice submission.')
    expect(html).toContain('Upload and submit answers')
    expect(cloud.requestUpload).not.toHaveBeenCalled(); expect(cloud.finalize).not.toHaveBeenCalled()
  })
  it('fails closed when the real upload service is missing instead of claiming mock success', () => {
    const html = renderToStaticMarkup(<MemoryRouter><RecordingAnswers studentId={studentId} exam={exam} /></MemoryRouter>)
    expect(html).toContain('cloud upload service is not configured')
    expect(html).not.toContain('Submit answers</button>')
    expect(html).not.toContain('Submitted (demo)')
    expect(html).toContain('Save draft')
  })
  it('keeps separate-question mocks only on the explicit practice route', () => {
    const practice: StudentRecordingExam = { ...exam, examId: 'practice', courseId: 'practice', contentSource: 'mock' }
    const html = renderToStaticMarkup(<MemoryRouter><RecordingAnswers studentId={studentId} exam={practice} /></MemoryRouter>)
    expect(html).toContain('Practice submission.')
    expect(html).toContain('Separate video for each question')
  })
  it('shows confirmed backend status and reuses the authenticated media reader, without fabricating a viewing URL', () => {
    const loadWork = vi.fn()
    const submission = { submissionId: '99', status: 'transcribing' as const, submittedAt: '2026-11-11T12:00:00Z', hasReport: true }
    const html = renderToStaticMarkup(<MemoryRouter><StudentSubmittedWork exam={exam} submission={submission} reviewApi={{ loadWork }} /></MemoryRouter>)
    expect(html).toMatch(/<h1[^>]*tabIndex="-1"[^>]*>Submitted<\/h1>/i)
    expect(html).toContain('video and report have been recorded')
    expect(html).toContain('transcribing')
    expect(html).toContain('Student response video'); expect(html).toContain('Written report')
    expect(html).not.toContain('mock receipt'); expect(html).not.toContain('blob:')
    expect(loadWork).not.toHaveBeenCalled()
  })
  it('does not claim a historical video-only submission contains a saved report', () => {
    const submission = { submissionId: '99', status: 'uploaded' as const, submittedAt: '2026-11-11T12:00:00Z', hasReport: false }
    const html = renderToStaticMarkup(<MemoryRouter><StudentSubmittedWork exam={exam} submission={submission} reviewApi={null} /></MemoryRouter>)
    expect(html).toContain('Your video has been recorded')
    expect(html).not.toContain('and report have')
    expect(html).toContain('Your submission is saved, but its viewing service is unavailable')
  })
})
