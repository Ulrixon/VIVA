export const MAX_EXAM_DOCUMENT_BYTES = 10 * 1024 * 1024

export interface ExamDocumentAttachment {
  id: string
  exam_id: string
  r2_object_key: string
  file_name: string
  content_type: 'application/pdf'
  size_bytes: number
}

export function isValidExamId(examId: string | null | undefined): examId is string {
  return (
    typeof examId === 'string' &&
    /^[1-9]\d*$/.test(examId) &&
    BigInt(examId) <= 9223372036854775807n
  )
}

export function validateExamDocument(file: Pick<File, 'name' | 'size' | 'type'>): string | null {
  if (!/\.pdf$/i.test(file.name) || (file.type !== '' && file.type !== 'application/pdf')) {
    return 'Select a PDF document (.pdf).'
  }
  if (file.size === 0) return 'The PDF is empty. Select a different document.'
  if (file.size > MAX_EXAM_DOCUMENT_BYTES) return 'The PDF must be 10 MiB or smaller.'
  return null
}

function uploadError(status: number): string {
  switch (status) {
    case 401:
      return 'Your session has expired. Sign in again before uploading.'
    case 403:
      return 'You do not have permission to attach documents to this exam.'
    case 404:
      return 'This exam was not found. Check that it has been saved.'
    case 409:
      return 'Upload status could not be confirmed. Check the exam before retrying.'
    case 413:
      return 'The PDF must be 10 MiB or smaller.'
    case 400:
    case 415:
    case 422:
      return 'The upload was rejected. Select a valid PDF document.'
    case 429:
      return 'Too many uploads. Wait a moment before trying again.'
    case 503:
      return 'The upload service is unavailable. Try again later.'
    default:
      return 'The document could not be uploaded. Try again.'
  }
}

function attachmentResponse(value: unknown, examId: string): value is ExamDocumentAttachment {
  if (typeof value !== 'object' || value === null) return false
  const attachment = value as Partial<ExamDocumentAttachment>
  return (
    isValidExamId(attachment.id) &&
    attachment.exam_id === examId &&
    typeof attachment.r2_object_key === 'string' &&
    attachment.r2_object_key.length > 0 &&
    typeof attachment.file_name === 'string' &&
    attachment.file_name.length > 0 &&
    attachment.content_type === 'application/pdf' &&
    typeof attachment.size_bytes === 'number' &&
    Number.isInteger(attachment.size_bytes) &&
    attachment.size_bytes > 0 &&
    attachment.size_bytes <= MAX_EXAM_DOCUMENT_BYTES
  )
}

export async function uploadExamDocument(
  file: File,
  options: { examId: string; apiBaseUrl: string; accessToken: string; signal?: AbortSignal },
): Promise<ExamDocumentAttachment> {
  const validationError = validateExamDocument(file)
  if (validationError) throw new Error(validationError)
  if (!isValidExamId(options.examId)) throw new Error('Save an exam before attaching a document.')
  if (!options.accessToken) throw new Error('Sign in before uploading a document.')

  let apiUrl: URL
  try {
    apiUrl = new URL(options.apiBaseUrl.trim())
    if (
      !['https:', 'http:'].includes(apiUrl.protocol) ||
      (apiUrl.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(apiUrl.hostname)) ||
      apiUrl.username ||
      apiUrl.password ||
      apiUrl.search ||
      apiUrl.hash
    ) {
      throw new Error('Invalid API URL')
    }
  } catch {
    throw new Error('The upload API is not configured. Ask the project maintainer.')
  }

  let response: Response
  try {
    response = await fetch(
      `${apiUrl.toString().replace(/\/$/, '')}/exams/${options.examId}/documents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.accessToken}`,
          'Content-Type': 'application/pdf',
          'X-Filename': encodeURIComponent(file.name),
        },
        body: file,
        credentials: 'omit',
        redirect: 'error',
        signal: options.signal,
      },
    )
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new Error('Upload status could not be confirmed. Check the exam before retrying.')
  }

  if (!response.ok) throw new Error(uploadError(response.status))

  let attachment: unknown
  try {
    attachment = await response.json()
  } catch {
    throw new Error('The upload response could not be verified. Check the exam before retrying.')
  }
  if (!attachmentResponse(attachment, options.examId)) {
    throw new Error('The upload response could not be verified. Check the exam before retrying.')
  }
  return attachment
}
