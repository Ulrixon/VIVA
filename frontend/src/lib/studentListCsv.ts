import {
  STUDENT_LIST_MAX_BYTES,
  STUDENT_LIST_MAX_ROWS,
} from './studentListTypes'
import type {
  StudentListEntry,
  StudentListPreview,
  StudentListPreviewRow,
  StudentListUploadPayload,
} from './studentListTypes'

// Provisional mock-only format. Rahil must approve/replace it before integration.
const HEADERS = ['email', 'full_name', 'sis_user_id'] as const
const EMAIL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@vt\.edu$/
const CSV_TYPES = new Set(['', 'text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'])
const encoder = new TextEncoder()

interface CsvRecord {
  rowNumber: number
  fields: string[]
  columnCount: number
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function unsafeCharacters(value: string): boolean {
  for (const character of value) {
    const point = character.codePointAt(0)!
    if (point < 32 || (point >= 127 && point <= 159) || (point >= 0xd800 && point <= 0xdfff)) return true
  }
  return false
}

/** This helper accepts canonical email values, not untrimmed/mixed-case input. */
export function isValidStudentListEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && EMAIL.test(value)
}

export function isValidStudentListExamId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n
}

function failure(fileName: string, message: string): StudentListPreview {
  return { fileName, rows: [], errors: [message] }
}

function csvFileName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 255 &&
    !unsafeCharacters(value) && !/[\\/]/.test(value) && /\.csv$/i.test(value)
}

/** Bounded RFC-style tokenizer; quoted newlines count as physical CSV lines. */
function tokenize(text: string): { records: CsvRecord[]; errors: string[] } {
  const records: CsvRecord[] = []
  let fields: string[] = []
  let columnCount = 0
  let field = ''
  let line = 1
  let startLine = 1
  let state: 'unquoted' | 'quoted' | 'closed' = 'unquoted'
  let touched = false

  function finishField(): void {
    // Retain only supported cells while counting every column. A malformed-width
    // record remains visible, without allocating a million comma-separated cells.
    if (fields.length < HEADERS.length) fields.push(field)
    columnCount += 1
  }

  function finish(): string | null {
    finishField()
    // Ignore physically blank lines, but a quoted empty field is a real record.
    if (touched || columnCount > 1 || field.trim() !== '') {
      if (records.length >= STUDENT_LIST_MAX_ROWS + 1) {
        return `The CSV must contain ${STUDENT_LIST_MAX_ROWS} student rows or fewer.`
      }
      records.push({ rowNumber: startLine, fields, columnCount })
    }
    fields = []
    columnCount = 0
    field = ''
    state = 'unquoted'
    touched = false
    return null
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    const newline = character === '\r' || character === '\n'
    const lineEnding = character === '\r' && text[index + 1] === '\n' ? '\r\n' : character
    if (state === 'quoted') {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else state = 'closed'
      } else {
        field += newline ? lineEnding : character
        if (newline) {
          line += 1
          if (lineEnding === '\r\n') index += 1
        }
      }
      continue
    }
    if (newline) {
      const error = finish()
      if (error) return { records, errors: [error] }
      line += 1
      startLine = line
      if (lineEnding === '\r\n') index += 1
      continue
    }
    if (character === ',') {
      finishField()
      field = ''
      state = 'unquoted'
      touched = true
      continue
    }
    if (state === 'closed') {
      // Ordinary padding outside a closing quote is harmless; other text is not.
      if (character === ' ') continue
      return { records, errors: [`CSV line ${line} has unexpected text after a closing quote.`] }
    }
    if (character === '"') {
      if (field !== '') return { records, errors: [`CSV line ${line} has a quote inside an unquoted field.`] }
      state = 'quoted'
      touched = true
    } else {
      field += character
      if (character !== ' ') touched = true
    }
  }
  if (state === 'quoted') return { records, errors: [`CSV line ${startLine} has an unclosed quoted field.`] }
  if (touched || fields.length > 0 || field !== '') {
    const error = finish()
    if (error) return { records, errors: [error] }
  }
  return { records, errors: [] }
}

function normalizeEntry(value: Record<string, unknown>): { student: StudentListEntry; errors: string[] } {
  const errors: string[] = []
  const student: StudentListEntry = { email: '' }
  if (Object.keys(value).some((key) => !(HEADERS as readonly string[]).includes(key))) {
    errors.push('The student contains unsupported fields.')
  }
  for (const name of HEADERS) {
    const raw = value[name]
    if (raw === undefined && name !== 'email') continue
    if (typeof raw !== 'string') {
      errors.push(`${name} must be text.`)
      continue
    }
    if (unsafeCharacters(raw)) errors.push(`${name} must not contain control characters or invalid Unicode.`)
    const normalized = raw.trim()
    if (name === 'email') {
      student.email = normalized.toLowerCase()
      if (!isValidStudentListEmail(student.email)) errors.push('Enter a valid vt.edu email address (255 characters or fewer).')
    } else {
      const limit = name === 'full_name' ? 255 : 64
      if (Array.from(normalized).length > limit) errors.push(`${name} must be ${limit} characters or fewer.`)
      if (normalized !== '') student[name] = normalized
    }
  }
  return { student, errors }
}

function markDuplicates(rows: StudentListPreviewRow[]): void {
  const emails = new Map<string, StudentListPreviewRow[]>()
  for (const row of rows) {
    if (!row.student.email) continue
    const previous = emails.get(row.student.email) ?? []
    previous.push(row)
    emails.set(row.student.email, previous)
  }
  for (const duplicates of emails.values()) {
    if (duplicates.length > 1) {
      for (const row of duplicates) row.errors.push('This email appears more than once in this file.')
    }
  }
}

export function parseStudentListCsv(text: string, fileName = 'student-list.csv'): StudentListPreview {
  if (!csvFileName(fileName)) return failure(typeof fileName === 'string' ? fileName : '', 'Select a CSV file (.csv) with a safe filename.')
  if (typeof text !== 'string') return failure(fileName, 'The CSV could not be read as text.')
  // UTF-8 cannot be shorter than its UTF-16 length; reject before allocating bytes.
  if (text.length > STUDENT_LIST_MAX_BYTES || encoder.encode(text).byteLength > STUDENT_LIST_MAX_BYTES) {
    return failure(fileName, 'The CSV must be 1 MiB or smaller.')
  }
  const { records, errors } = tokenize(text.replace(/^\uFEFF/, ''))
  const preview: StudentListPreview = { fileName, rows: [], errors: [...errors] }
  const header = records[0]
  if (!header) {
    preview.errors.push('Include an email header and at least one student row.')
    return preview
  }
  const headers = header.fields.map((field) => field.trim())
  if (header.fields.some(unsafeCharacters)) preview.errors.push('CSV headers must not contain control characters or invalid Unicode.')
  if (!headers.includes('email')) preview.errors.push('The required email header is missing (use exactly email).')
  if (new Set(headers).size !== headers.length) preview.errors.push('CSV headers must not be duplicated.')
  if (headers.some((field) => !(HEADERS as readonly string[]).includes(field))) {
    preview.errors.push('Use only email, full_name, and sis_user_id headers.')
  }
  if (header.columnCount > HEADERS.length) preview.errors.push('CSV headers must contain no more than three columns: email, full_name, and sis_user_id.')
  for (const record of records.slice(1)) {
    const values: Record<string, unknown> = {}
    headers.forEach((name, index) => {
      if ((HEADERS as readonly string[]).includes(name) && !(name in values)) values[name] = record.fields[index] ?? ''
    })
    const row = normalizeEntry(values)
    if (record.columnCount !== header.columnCount) row.errors.unshift(`Expected ${header.columnCount} columns, found ${record.columnCount}.`)
    preview.rows.push({ rowNumber: record.rowNumber, ...row })
  }
  markDuplicates(preview.rows)
  if (preview.rows.length === 0) preview.errors.push('Include at least one student row; an empty list cannot be confirmed.')
  return preview
}

export async function readStudentListFile(file: File): Promise<StudentListPreview> {
  const fileName = typeof file?.name === 'string' ? file.name : ''
  if (!csvFileName(fileName) || !CSV_TYPES.has(file.type)) return failure(fileName, 'Select a CSV file (.csv), not an Excel workbook or another file type.')
  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > STUDENT_LIST_MAX_BYTES) return failure(fileName, 'The CSV must be 1 MiB or smaller.')
  if (file.size === 0) return failure(fileName, 'The CSV is empty. Select a different file.')
  let bytes: ArrayBuffer
  try { bytes = await file.arrayBuffer() } catch { return failure(fileName, 'The CSV could not be read. Select the file again.') }
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== file.size) return failure(fileName, 'The CSV size could not be verified. Select the file again.')
  if (bytes.byteLength === 0 || bytes.byteLength > STUDENT_LIST_MAX_BYTES) return failure(fileName, 'The CSV must be nonempty and 1 MiB or smaller.')
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return failure(fileName, 'Save the CSV as UTF-8; this file contains invalid UTF-8 bytes.') }
  return parseStudentListCsv(text, fileName)
}

/** Revalidate mutable preview data and build fresh fields; never send table state directly. */
export function studentListPayload(examId: string, preview: StudentListPreview): StudentListUploadPayload {
  if (!isValidStudentListExamId(examId)) throw new Error('Use a saved exam ID as a positive BIGINT string before confirming.')
  if (!object(preview) || !Array.isArray(preview.errors) || preview.errors.length !== 0 ||
      !Array.isArray(preview.rows) || preview.rows.length === 0 || preview.rows.length > STUDENT_LIST_MAX_ROWS) {
    throw new Error('Review and fix all CSV errors before confirming a nonempty list of 1000 rows or fewer.')
  }
  const students: StudentListEntry[] = []
  const emails = new Set<string>()
  let previousLine = 1
  for (const row of preview.rows) {
    if (!object(row) || !Number.isSafeInteger(row.rowNumber) || (row.rowNumber as number) <= previousLine ||
        !Array.isArray(row.errors) || row.errors.length !== 0 || !object(row.student)) {
      throw new Error('Review and fix all CSV row errors before confirming.')
    }
    previousLine = row.rowNumber as number
    const normalized = normalizeEntry(row.student)
    if (normalized.errors.length > 0 || emails.has(normalized.student.email)) throw new Error('Review and fix invalid or duplicate student fields before confirming.')
    emails.add(normalized.student.email)
    students.push(normalized.student)
  }
  const payload: StudentListUploadPayload = { exam_id: examId, students }
  if (encoder.encode(JSON.stringify(payload)).byteLength > STUDENT_LIST_MAX_BYTES) throw new Error('The student list payload must be 1 MiB or smaller.')
  return payload
}
