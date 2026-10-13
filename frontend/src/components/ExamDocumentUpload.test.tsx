import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ExamDocumentUpload from './ExamDocumentUpload'
import {
  isValidExamId,
  MAX_EXAM_DOCUMENT_BYTES,
  uploadExamDocument,
  validateExamDocument,
} from '../lib/examDocuments'

vi.mock('../lib/supabase', () => ({
  supabase: { auth: { getSession: vi.fn() } },
}))

const pdf = () => new File(['%PDF-1.7\n%%EOF\n'], 'exam notes.pdf', { type: 'application/pdf' })
const options = {
  examId: '42',
  apiBaseUrl: 'https://api.example.test/',
  accessToken: 'test-session-token',
}
const attachment = {
  id: '9',
  exam_id: '42',
  r2_object_key: 'exams/42/documents/test-document.pdf',
  file_name: 'exam notes.pdf',
  content_type: 'application/pdf',
  size_bytes: pdf().size,
}

afterEach(() => vi.unstubAllGlobals())

describe('exam document client validation', () => {
  it('accepts PDF filenames case-insensitively and an absent browser MIME hint', () => {
    expect(validateExamDocument({ name: 'EXAM.PDF', type: 'application/pdf', size: 1 })).toBeNull()
    expect(validateExamDocument({ name: 'exam.pdf', type: '', size: 1 })).toBeNull()
  })

  it.each([
    { name: 'exam.txt', type: 'application/pdf', size: 1 },
    { name: 'exam.pdf', type: 'text/plain', size: 1 },
    { name: 'exam.pdf.exe', type: 'application/pdf', size: 1 },
  ])('rejects a non-PDF name or browser MIME hint: $name / $type', (file) => {
    expect(validateExamDocument(file)).toBe('Select a PDF document (.pdf).')
  })

  it('rejects an empty PDF and enforces the inclusive 10 MiB boundary', () => {
    expect(validateExamDocument({ name: 'exam.pdf', type: 'application/pdf', size: 0 })).toMatch(/empty/)
    expect(validateExamDocument({ name: 'exam.pdf', type: 'application/pdf', size: MAX_EXAM_DOCUMENT_BYTES })).toBeNull()
    expect(validateExamDocument({ name: 'exam.pdf', type: 'application/pdf', size: MAX_EXAM_DOCUMENT_BYTES + 1 })).toMatch(/10 MiB/)
  })

  it('preserves BIGINT exam IDs as strings without JavaScript number precision loss', () => {
    expect(isValidExamId('9007199254740993')).toBe(true)
    expect(isValidExamId('9223372036854775807')).toBe(true)
    expect(isValidExamId('9223372036854775808')).toBe(false)
  })

  it.each([undefined, null, '', '0', '-1', '1.5', '01', ' 42 ', 'abc', '42/documents']) (
    'rejects an invalid saved exam ID: %s',
    (examId) => expect(isValidExamId(examId)).toBe(false),
  )
})

describe('authenticated exam document request', () => {
  it('sends the raw PDF to the backend with a bearer token and encoded filename', async () => {
    const file = new File(['%PDF-1.7\n%%EOF\n'], 'Exam α #1.pdf', { type: 'application/pdf' })
    const savedAttachment = { ...attachment, file_name: file.name, size_bytes: file.size }
    const fetchMock = vi.fn().mockResolvedValue(Response.json(savedAttachment, { status: 201 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(uploadExamDocument(file, options)).resolves.toEqual(savedAttachment)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledWith('https://api.example.test/exams/42/documents', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-session-token',
        'Content-Type': 'application/pdf',
        'X-Filename': encodeURIComponent(file.name),
      },
      body: file,
      credentials: 'omit',
      redirect: 'error',
      signal: undefined,
    })
  })

  it('passes an optional abort signal and retains a configured API path prefix', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json(attachment))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    await uploadExamDocument(pdf(), {
      ...options,
      apiBaseUrl: 'http://localhost:8787/api/',
      signal: controller.signal,
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8787/api/exams/42/documents',
      expect.objectContaining({ signal: controller.signal }),
    )
  })

  it('does not send an invalid PDF, unsaved exam, or unauthenticated request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(uploadExamDocument(new File(['text'], 'notes.txt', { type: 'text/plain' }), options)).rejects.toThrow(/Select a PDF/)
    await expect(uploadExamDocument(pdf(), { ...options, examId: '0' })).rejects.toThrow(/Save an exam/)
    await expect(uploadExamDocument(pdf(), { ...options, accessToken: '' })).rejects.toThrow(/Sign in/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    '',
    'not-a-url',
    'file:///tmp/',
    'http://api.example.test',
    'http://localhost.example.test',
    'https://user:password@api.example.test',
    'https://api.example.test?secret=value',
    'https://api.example.test#fragment',
  ])(
    'does not send a request to an invalid API configuration: %s',
    async (apiBaseUrl) => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      await expect(uploadExamDocument(pdf(), { ...options, apiBaseUrl })).rejects.toThrow(/not configured/)
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it.each([
    [401, 'session has expired'],
    [403, 'permission'],
    [404, 'not found'],
    [409, 'Check the exam before retrying'],
    [413, '10 MiB'],
    [415, 'valid PDF'],
    [422, 'valid PDF'],
    [429, 'Too many uploads'],
    [503, 'unavailable'],
    [500, 'could not be uploaded'],
  ])('shows a safe message for HTTP %i without exposing backend details', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'internal sensitive detail' }, { status })))
    await expect(uploadExamDocument(pdf(), options)).rejects.toThrow(message)
  })

  it('does not report success when the response is malformed or belongs to a different exam', async () => {
    for (const invalid of [null, {}, { ...attachment, exam_id: '43' }, { ...attachment, size_bytes: 0 }]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(invalid)))
      await expect(uploadExamDocument(pdf(), options)).rejects.toThrow(/could not be verified/)
    }
  })

  it('does not report success for invalid JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not-json')))
    await expect(uploadExamDocument(pdf(), options)).rejects.toThrow(/could not be verified/)
  })

  it('does not blindly encourage retrying after an ambiguous network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(uploadExamDocument(pdf(), options)).rejects.toThrow(/Check the exam before retrying/)
  })
})

describe('ExamDocumentUpload initial rendering', () => {
  it('renders an accessible PDF control for a saved exam, without submitting a surrounding builder form', () => {
    const html = renderToStaticMarkup(createElement(ExamDocumentUpload, { examId: '42', apiBaseUrl: options.apiBaseUrl }))
    expect(html).toContain('aria-label="Exam documents"')
    expect(html).toContain('type="file"')
    expect(html).toContain('accept=".pdf,application/pdf"')
    expect(html).toContain('type="button"')
    expect(html).toContain('role="status"')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('Save an exam before')
  })

  it('disables uploads until an exam has been saved', () => {
    const html = renderToStaticMarkup(createElement(ExamDocumentUpload, { examId: null, apiBaseUrl: options.apiBaseUrl }))
    expect(html).toContain('Save an exam before attaching a document.')
    expect(html).toMatch(/type="file"[^>]*disabled/)
  })

  it('disables uploads when the backend URL is not configured', () => {
    const html = renderToStaticMarkup(createElement(ExamDocumentUpload, { examId: '42', apiBaseUrl: '' }))
    expect(html).toContain('The upload API is not configured.')
    expect(html).toMatch(/type="file"[^>]*disabled/)
  })
})
