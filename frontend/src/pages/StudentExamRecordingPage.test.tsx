import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { RecordingAnswers } from './StudentExamRecordingPage'
import { STUDENT_RECORDING_EXAM_NOTICE, STUDENT_RECORDING_MOCK_NOTICE } from '../lib/studentRecordingApi'
import type { StudentRecordingExam } from '../lib/studentRecordingApi'
import type { SubmissionUploadApi } from '../lib/submissionUpload'

const student = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const exam: StudentRecordingExam = {
  examId: '41', courseId: '7', title: 'Synthetic exam', dueAt: null, instructions: 'Synthetic instructions.',
  questions: [{ id: 'mock-question-1', prompt: 'Explain stacks.' }], contentSource: 'mock', notice: STUDENT_RECORDING_MOCK_NOTICE,
}
const hosted: SubmissionUploadApi = { demo: false, supportsPerQuestion: false, requestUpload: vi.fn(), put: vi.fn(), verifyUpload: vi.fn(), finalize: vi.fn() }
const render = (uploads: SubmissionUploadApi | null) =>
  renderToStaticMarkup(<MemoryRouter><RecordingAnswers studentId={student} exam={exam} hostedUploads={uploads} /></MemoryRouter>)

describe('Take Your Oral Exam uploads', () => {
  it('says a hosted upload is a real submission and offers only one video for the whole exam', () => {
    const html = render(hosted)
    expect(html).toContain('Sample questions · real submission.')
    expect(html).not.toContain('mock submission')
    expect(html).toMatch(/<input(?=[^>]*value="per-question")(?=[^>]*disabled="")[^>]*>/)
    expect(html).toContain('separate videos per question are not available')
  })
  it('keeps the demo uploader, and says so, when no hosted uploader is configured', () => {
    const html = render(null)
    expect(html).toContain('Demo exam · mock submission.')
    expect(html).not.toMatch(/<input(?=[^>]*value="per-question")(?=[^>]*disabled="")[^>]*>/)
  })
  it('drops the sample-question wording when the exam has its saved questions', () => {
    const html = renderToStaticMarkup(<MemoryRouter><RecordingAnswers studentId={student} hostedUploads={hosted}
      exam={{ ...exam, questions: [{ id: '31', prompt: 'Saved prompt' }], contentSource: 'exam', notice: STUDENT_RECORDING_EXAM_NOTICE }} /></MemoryRouter>)
    expect(html).toContain('Real submission.')
    expect(html).not.toContain('sample')
    expect(html).toContain('Saved prompt')
  })
})
