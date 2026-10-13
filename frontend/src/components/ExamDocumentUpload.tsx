import { useId, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { isValidExamId, uploadExamDocument, validateExamDocument } from '../lib/examDocuments'
import type { ExamDocumentAttachment } from '../lib/examDocuments'

interface ExamDocumentUploadProps {
  examId: string | null | undefined
  apiBaseUrl?: string
  onUploaded?: (attachment: ExamDocumentAttachment) => void
}

/** Mount inside the Exam Builder for a saved exam; use key={exam.id} when switching exams. */
export default function ExamDocumentUpload({
  examId,
  apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '',
  onUploaded,
}: ExamDocumentUploadProps) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const inFlight = useRef(false)
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attachment, setAttachment] = useState<ExamDocumentAttachment | null>(null)
  const savedExam = isValidExamId(examId)
  const configured = apiBaseUrl.trim().length > 0
  const fileError = file ? validateExamDocument(file) : null

  async function handleUpload() {
    if (inFlight.current || !file || !savedExam) return
    const validationError = validateExamDocument(file)
    if (validationError) {
      setError(validationError)
      return
    }

    inFlight.current = true
    setUploading(true)
    setError(null)
    setAttachment(null)
    let result: ExamDocumentAttachment | null = null
    try {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (sessionError || !data.session?.access_token) {
        throw new Error('Sign in before uploading a document.')
      }
      result = await uploadExamDocument(file, {
        examId,
        apiBaseUrl,
        accessToken: data.session.access_token,
      })
      setAttachment(result)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
    } catch (uploadFailure) {
      setError(
        uploadFailure instanceof Error ? uploadFailure.message : 'The document could not be uploaded.',
      )
    } finally {
      inFlight.current = false
      setUploading(false)
    }
    if (result) onUploaded?.(result)
  }

  return (
    <section aria-label="Exam documents" className="space-y-3 rounded-lg border border-slate-200 p-4">
      <h2 className="text-lg font-semibold text-slate-800">Exam documents</h2>
      <p id={`${inputId}-help`} className="text-sm text-slate-600">
        Attach a PDF up to 10 MiB. The backend checks your exam permission and validates the file
        before saving the attachment privately.
      </p>
      {!savedExam && <p className="text-sm text-slate-600">Save an exam before attaching a document.</p>}
      {!configured && (
        <p className="text-sm text-slate-600">The upload API is not configured. Ask the project maintainer.</p>
      )}
      <div>
        <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-slate-700">
          PDF document
        </label>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept=".pdf,application/pdf"
          disabled={uploading || !savedExam || !configured}
          aria-describedby={`${inputId}-help${error ? ` ${inputId}-error` : ''}`}
          aria-invalid={!!fileError}
          onChange={(event) => {
            const selected = event.target.files?.[0] ?? null
            setFile(selected)
            setError(selected ? validateExamDocument(selected) : null)
            setAttachment(null)
          }}
          className="block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-3 file:py-2 disabled:opacity-60"
        />
      </div>
      <button
        type="button"
        disabled={uploading || !savedExam || !configured || !file || !!fileError}
        onClick={handleUpload}
        className="rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {uploading ? 'Uploading…' : 'Upload PDF'}
      </button>
      <p role="status" aria-live="polite" className="text-sm text-slate-700">
        {uploading ? 'Uploading the document…' : attachment ? `${attachment.file_name} is attached to this exam.` : ''}
      </p>
      {error && <p id={`${inputId}-error`} role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  )
}
