import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { StudentListApiError } from '../lib/studentListApi'
import { isValidStudentListExamId, readStudentListFile, studentListPayload } from '../lib/studentListCsv'
import { confirmedStudentListRoster, isStudentListPreviewForDisplay } from '../lib/studentListUploadState'
import type {
  StudentListApi, StudentListFileParser, StudentListPreview, StudentListRowError,
  StudentListUploadResult, StudentRosterEntry,
} from '../lib/studentListTypes'
import './StudentListUpload.css'

export interface StudentListUploadProps {
  examId: string | null
  /** Saved roster remains parent-owned; only a confirmed complete import can update it. */
  roster: readonly StudentRosterEntry[]
  rosterStatus: 'ready' | 'loading' | 'error'
  api: StudentListApi | null
  onUploaded: (result: StudentListUploadResult) => void
  parseFile?: StudentListFileParser
  disabled?: boolean
}

/** Reusable exam-setup section. Provisional mock contract; not mounted in the real Builder. */
export default function StudentListUpload(props: StudentListUploadProps) {
  const [blockedExams, setBlockedExams] = useState<ReadonlySet<string>>(() => new Set())
  const markUncertain = useCallback((examId: string) => {
    setBlockedExams((previous) => previous.has(examId) ? previous : new Set([...previous, examId]))
  }, [])
  return <StudentListUploadSession key={props.examId ?? 'unsaved'} {...props}
    uncertain={props.examId !== null && blockedExams.has(props.examId)}
    onUncertain={markUncertain} />
}

/** Keyed by exam so a context switch resets draft state and aborts the old session. */
function StudentListUploadSession({
  examId, roster, rosterStatus, api, onUploaded, parseFile = readStudentListFile, disabled = false,
  uncertain, onUncertain,
}: StudentListUploadProps & { uncertain: boolean; onUncertain: (examId: string) => void }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const serial = useRef(0)
  const busy = useRef(false)
  const currentRoster = useRef(roster)
  const [preview, setPreview] = useState<StudentListPreview | null>(null)
  const [reading, setReading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<StudentListRowError[]>([])
  const [message, setMessage] = useState<string | null>(null)

  useLayoutEffect(() => { currentRoster.current = roster }, [roster])
  useLayoutEffect(() => () => {
    serial.current += 1
    // Cancelling an in-flight write is not proof of rollback. Preserve the
    // old exam's reconciliation gate if the user switches away and back.
    if (request.current && busy.current && examId) onUncertain(examId)
    request.current?.abort()
  }, [examId, onUncertain])

  async function selectFile(file: File | undefined) {
    if (!file || busy.current || uncertain) return
    const version = ++serial.current
    setPreview(null)
    setError(null)
    setRowErrors([])
    setMessage(null)
    setReading(true)
    try {
      const parsed = await parseFile(file)
      if (!isStudentListPreviewForDisplay(parsed)) throw new Error('Invalid parser view model')
      if (version === serial.current) setPreview(parsed)
    } catch {
      if (version === serial.current) {
        setError('The file could not be read as UTF-8 CSV. Choose a supported file; the current roster is unchanged.')
      }
    } finally {
      if (version === serial.current) setReading(false)
    }
  }

  async function confirm() {
    if (busy.current || uncertain || reading || disabled || !preview || !api || !examId || rosterStatus !== 'ready') return
    try { studentListPayload(examId, preview) } catch {
      setError('Fix every validation error before confirming. The current roster is unchanged.')
      return
    }
    const version = ++serial.current
    const selectedExam = examId
    const controller = new AbortController()
    request.current = controller
    busy.current = true
    setUploading(true)
    setError(null)
    setRowErrors([])
    setMessage(null)
    let confirmed: StudentListUploadResult | null = null
    try {
      const result = await api.upload(selectedExam, preview, controller.signal)
      if (version !== serial.current) return
      const saved = confirmedStudentListRoster(selectedExam, currentRoster.current, preview, result)
      confirmed = { ...result, roster: saved }
    } catch (failure) {
      if (version !== serial.current) return
      const unknown = !(failure instanceof StudentListApiError) || failure.outcome === 'unknown'
      if (unknown) onUncertain(selectedExam)
      setError(failure instanceof StudentListApiError ? failure.message
        : 'The import result could not be verified. The displayed roster and draft are retained. Reload the roster before retrying.')
      if (failure instanceof StudentListApiError) setRowErrors(failure.rowErrors)
    } finally {
      if (version === serial.current) {
        busy.current = false
        setUploading(false)
        request.current = null
      }
    }
    if (confirmed && version === serial.current) {
      try {
        onUploaded(confirmed)
        setMessage(`Import confirmed: ${confirmed.added} added, ${confirmed.invited} invited, ${confirmed.skipped} already rostered. No existing students were removed.`)
        setPreview(null)
        if (input.current) input.current.value = ''
      } catch {
        onUncertain(selectedExam)
        setError('The import was confirmed, but the screen could not refresh its roster. Reload before retrying.')
      }
    }
  }

  const savedExam = examId !== null && isValidStudentListExamId(examId)
  const locked = disabled || uploading || uncertain || !savedExam || rosterStatus !== 'ready'
  const invalid = !preview || preview.errors.length > 0 || preview.rows.length === 0 || preview.rows.some((row) => row.errors.length > 0)
  const currentEmails = new Set(roster.map((entry) => entry.email.toLowerCase()))

  return (
    <section className="student-list-upload" aria-labelledby={`${id}-heading`} aria-busy={uploading || reading}>
      <h2 id={`${id}-heading`}>Student list upload</h2>
      <p className="student-list-upload__notice">Provisional mock contract — confirm format and API behavior with Rahil before production integration.</p>
      <p id={`${id}-help`}>UTF-8 CSV, up to 1 MiB and 1,000 students. Required column: <code>email</code>. Optional: <code>full_name</code>, <code>sis_user_id</code>. Only vt.edu emails. Review every row before Confirm.</p>
      <div className="student-list-upload__roster" aria-labelledby={`${id}-roster`}>
        <h3 id={`${id}-roster`}>Current roster <span>({roster.length})</span></h3>
        {roster.length > 0 ? (
          <div className="student-list-upload__scroll" tabIndex={0} role="region" aria-label="Current roster table">
            <table><caption>Saved students — unchanged until a confirmed import</caption><thead><tr><th scope="col">Email</th><th scope="col">Name</th><th scope="col">Status</th></tr></thead>
              <tbody>{roster.map((entry) => <tr key={entry.email}><td>{entry.email}</td><td>{entry.full_name ?? '—'}</td><td>{entry.status === 'invited' ? 'Pending signup' : 'Active'}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p>{rosterStatus === 'ready' ? 'No students are currently rostered.' : 'The roster is not available yet.'}</p>}
        {roster.length > 0 && <p className="student-list-upload__mobile-help">Scroll the table horizontally to see every column.</p>}
        {rosterStatus === 'loading' && <p role="status">Loading the current roster. Previously loaded students remain visible.</p>}
        {rosterStatus === 'error' && <p role="alert">The roster could not be loaded. Previously loaded students remain visible; reload before importing.</p>}
      </div>
      {!savedExam && <p>Save or select an exam before uploading its student list.</p>}
      {!api && <p>The student-list API is not configured. A mock adapter is required for this preview.</p>}
      <label className="student-list-upload__file-label" htmlFor={`${id}-file`}>Student list CSV</label>
      <input id={`${id}-file`} ref={input} type="file" accept=".csv,text/csv" disabled={locked}
        aria-describedby={`${id}-help`} onChange={(event) => void selectFile(event.target.files?.[0])} />
      {reading && <p role="status">Reading and validating the list… No roster changes have been made.</p>}
      {preview && (
        <div className="student-list-upload__draft">
          <h3>Import preview</h3>
          <p className="student-list-upload__filename">{preview.fileName} · {preview.rows.length} rows</p>
          {preview.errors.map((issue, index) => <p key={index} role="alert" className="student-list-upload__error">{issue}</p>)}
          <div className="student-list-upload__scroll" tabIndex={0} role="region" aria-label="Import preview table">
            <table><caption>Draft rows — not yet uploaded</caption><thead><tr><th scope="col">Line</th><th scope="col">Email</th><th scope="col">Name</th><th scope="col">SIS ID</th><th scope="col">Validation</th></tr></thead>
              <tbody>{preview.rows.map((row) => {
                const issues = [...row.errors, ...rowErrors.filter((issue) => issue.rowNumber === row.rowNumber).map((issue) => issue.message)]
                return <tr key={row.rowNumber} className={issues.length ? 'student-list-upload__invalid' : undefined}>
                  <td>{row.rowNumber}</td><td>{row.student.email || 'Missing email'}</td><td>{row.student.full_name ?? '—'}</td><td>{row.student.sis_user_id ?? '—'}</td>
                  <td>{issues.length ? <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
                    : currentEmails.has(row.student.email) ? 'Valid · already rostered, retained' : 'Valid · add or invite after confirmation'}</td>
                </tr>
              })}</tbody>
            </table>
          </div>
          <p className="student-list-upload__mobile-help">Scroll the table horizontally to see student details and validation messages.</p>
          {invalid && <p role="status">Fix all invalid rows and select the corrected file. No students will be imported from a partially invalid list.</p>}
        </div>
      )}
      {error && <p className="student-list-upload__error" role="alert">{error}</p>}
      {uncertain && <p role="status">The outcome may already be committed. Importing again is disabled; reload the current roster before retrying. Do not remove existing students to recover.</p>}
      {message && <p className="student-list-upload__success" role="status">{message}</p>}
      <button type="button" className="student-list-upload__confirm" disabled={locked || reading || invalid || rowErrors.length > 0 || !api} onClick={() => void confirm()}>
        {uploading ? 'Confirming…' : 'Confirm student list'}
      </button>
      <p className="student-list-upload__help">This mock flow adds students or pending invites; it never removes the current roster. Add/remove editing belongs to Rahil’s separate PUT /UpdateStudentList contract.</p>
    </section>
  )
}
