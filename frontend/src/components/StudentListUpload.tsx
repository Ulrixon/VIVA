import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { StudentListApiError, studentListRejectedRows, validateStudentListUploadResult } from '../lib/studentListApi'
import { isValidStudentListExamId, readStudentListFile, studentListPayload } from '../lib/studentListCsv'
import { confirmedStudentListRoster, createStudentListRecoveryTracker, isStudentListPreviewForDisplay } from '../lib/studentListUploadState'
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
  /** New epoch only after an authoritative same-exam GET settles with no POST pending. */
  reconciliationKey?: string | null
  uncertain?: boolean
  onUncertain?: (examId: string) => void
  /** Synchronous parent navigation/reload lock; throwing before send prevents dispatch. */
  onOperationChange?: (examId: string, pending: boolean) => void
}

/** Add-only roster control. Keep mounted across exams; recovery is never inferred from array identity. */
export default function StudentListUpload({
  examId, roster, rosterStatus, api, onUploaded, parseFile = readStudentListFile, disabled = false,
  reconciliationKey = null, uncertain: parentUncertain = false, onUncertain, onOperationChange,
}: StudentListUploadProps) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const request = useRef<{ controller: AbortController; examId: string } | null>(null)
  const serial = useRef(0)
  const busy = useRef(false)
  const currentRoster = useRef(roster)
  const previousExam = useRef(examId)
  const mounted = useRef(false)
  const callbacks = useRef({ onUncertain, onOperationChange })
  const [recovery] = useState(createStudentListRecoveryTracker)
  const [, refreshRecovery] = useState(0)
  const [preview, setPreview] = useState<StudentListPreview | null>(null)
  const [reading, setReading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<StudentListRowError[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [processed, setProcessed] = useState(false)
  const uncertain = parentUncertain || (examId !== null && recovery.isBlocked(examId))

  useLayoutEffect(() => { callbacks.current = { onUncertain, onOperationChange } })
  useLayoutEffect(() => { currentRoster.current = roster }, [roster])
  const markUncertain = useCallback((target: string) => {
    recovery.markUncertain(target)
    if (mounted.current) refreshRecovery((value) => value + 1)
    try { callbacks.current.onUncertain?.(target) } catch { /* The local recovery gate remains locked. */ }
  }, [recovery])
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      serial.current += 1
      if (request.current) { markUncertain(request.current.examId); request.current.controller.abort() }
    }
  }, [markUncertain])
  useLayoutEffect(() => {
    if (previousExam.current === examId) return
    previousExam.current = examId
    serial.current += 1
    if (request.current) { markUncertain(request.current.examId); request.current.controller.abort() }
    setPreview(null); setRowErrors([]); setError(null); setMessage(null); setReading(false); setProcessed(false)
    if (input.current) input.current.value = ''
  }, [examId, markUncertain])
  useLayoutEffect(() => {
    if (recovery.observe(examId, reconciliationKey, rosterStatus === 'ready')) {
      // Synchronize only an explicit, settled external GET with its local gate.
      // oxlint-disable-next-line react/set-state-in-effect
      refreshRecovery((value) => value + 1)
      setError(null)
      setMessage('The current roster was reloaded. Review your file and confirm explicitly before another import.')
    }
  }, [examId, reconciliationKey, rosterStatus, recovery])

  async function selectFile(file: File | undefined) {
    if (!file || busy.current || uncertain || disabled || rosterStatus !== 'ready') return
    const version = ++serial.current
    setPreview(null)
    setError(null)
    setRowErrors([])
    setMessage(null)
    setProcessed(false)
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
    if (busy.current || uncertain || processed || reading || disabled || !preview || !api || !examId || rosterStatus !== 'ready') return
    let submitted: StudentListPreview
    try {
      studentListPayload(examId, preview)
      submitted = structuredClone(preview)
    } catch {
      setError('Fix every validation error before confirming. The current roster is unchanged.')
      return
    }
    const version = ++serial.current
    const selectedExam = examId
    const baselineRoster = currentRoster.current.map((entry) => ({ ...entry }))
    const controller = new AbortController()
    if (!recovery.begin(selectedExam)) return
    busy.current = true
    try { callbacks.current.onOperationChange?.(selectedExam, true) } catch {
      recovery.finish(selectedExam)
      busy.current = false
      try { callbacks.current.onOperationChange?.(selectedExam, false) } catch { /* No write was dispatched. */ }
      setError('The screen could not lock this operation safely. No upload was sent; reload before trying again.')
      return
    }
    if (!mounted.current || version !== serial.current || previousExam.current !== selectedExam) {
      recovery.finish(selectedExam)
      busy.current = false
      try { callbacks.current.onOperationChange?.(selectedExam, false) } catch { /* No write was dispatched. */ }
      return
    }
    const operation = { controller, examId: selectedExam }
    request.current = operation
    setUploading(true)
    setError(null)
    setRowErrors([])
    setMessage(null)
    let confirmed: StudentListUploadResult | null = null
    try {
      const result = await api.upload(selectedExam, submitted, controller.signal)
      if (version !== serial.current) return
      const checked = validateStudentListUploadResult(result, studentListPayload(selectedExam, submitted))
      confirmedStudentListRoster(selectedExam, baselineRoster, submitted, checked)
      const saved = confirmedStudentListRoster(selectedExam, currentRoster.current, submitted, checked)
      confirmed = { ...checked, roster: saved }
    } catch (failure) {
      if (version !== serial.current) return
      const unknown = !(failure instanceof StudentListApiError) || failure.outcome === 'unknown'
      if (unknown) markUncertain(selectedExam)
      setError(failure instanceof StudentListApiError ? failure.message
        : 'The import result could not be verified. The displayed roster and draft are retained. Reload the roster before retrying.')
      if (failure instanceof StudentListApiError) setRowErrors(failure.rowErrors)
    } finally {
      if (request.current === operation) {
        busy.current = false
        recovery.finish(selectedExam)
        if (mounted.current) setUploading(false)
        request.current = null
        try { callbacks.current.onOperationChange?.(selectedExam, false) } catch {
          if (mounted.current) setError('The operation finished, but the screen could not unlock navigation. Reload the roster before continuing.')
        }
      }
    }
    if (confirmed && version === serial.current) {
      try {
        onUploaded(confirmed)
        setMessage(`Import confirmed: ${confirmed.added} added, ${confirmed.invited} invited, ${confirmed.skipped} already rostered, ${confirmed.rejected.length} rejected. No existing students were removed.`)
        setProcessed(true)
        setRowErrors(studentListRejectedRows(confirmed, submitted))
        if (confirmed.rejected.length === 0) setPreview(null)
        if (input.current) input.current.value = ''
      } catch {
        markUncertain(selectedExam)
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
      <p id={`${id}-help`}>UTF-8 CSV, up to 1 MiB and 1,000 students. Required column: <code>email</code>. Optional: <code>full_name</code>, <code>sis_user_id</code>. Only vt.edu emails. Review every row before Confirm.</p>
      <p className="student-list-upload__notice">Optional CSV names and SIS IDs are accepted but not stored; saved names come from student profiles. The server may save eligible rows and reject others.</p>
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
      {!api && <p>The student-list API is not configured. Ask a project administrator to check the API configuration.</p>}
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
            <table><caption>{processed ? 'Processed rows — rejected lines need correction before a new file is selected' : 'Draft rows — not yet uploaded'}</caption><thead><tr><th scope="col">Line</th><th scope="col">Email</th><th scope="col">Name</th><th scope="col">SIS ID</th><th scope="col">Validation</th></tr></thead>
              <tbody>{preview.rows.map((row) => {
                const issues = [...row.errors, ...rowErrors.filter((issue) => issue.rowNumber === row.rowNumber).map((issue) => issue.message)]
                return <tr key={row.rowNumber} className={issues.length ? 'student-list-upload__invalid' : undefined}>
                  <td>{row.rowNumber}</td><td>{row.student.email || 'Missing email'}</td><td>{row.student.full_name ?? '—'}</td><td>{row.student.sis_user_id ?? '—'}</td>
                  <td>{issues.length ? <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
                    : processed ? 'Processed · saved or already rostered' : currentEmails.has(row.student.email) ? 'Valid · already rostered, retained' : 'Valid · add or invite after confirmation'}</td>
                </tr>
              })}</tbody>
            </table>
          </div>
          <p className="student-list-upload__mobile-help">Scroll the table horizontally to see student details and validation messages.</p>
          {invalid && <p role="status">Fix all invalid rows and select the corrected file. No students will be imported from a partially invalid list.</p>}
          {processed && rowErrors.length > 0 && <p role="status">The eligible rows above were processed. Correct the rejected rows and select a new file to review; this processed file will not be submitted again automatically.</p>}
        </div>
      )}
      {error && <p className="student-list-upload__error" role="alert">{error}</p>}
      {uncertain && <p role="status">The outcome may already be committed. Importing again is disabled; reload the current roster before retrying. Do not remove existing students to recover.</p>}
      {message && <p className="student-list-upload__success" role="status">{message}</p>}
      <button type="button" className="student-list-upload__confirm" disabled={locked || reading || processed || invalid || rowErrors.length > 0 || !api} onClick={() => void confirm()}>
        {uploading ? 'Confirming…' : 'Confirm student list'}
      </button>
      <p className="student-list-upload__help">Imports add students or pending invitations; they never remove the current roster. Add/remove editing uses the separate PUT /UpdateStudentList contract.</p>
    </section>
  )
}
