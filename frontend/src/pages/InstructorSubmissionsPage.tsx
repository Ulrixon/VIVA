import DisagreementsPanel from '../components/DisagreementsPanel'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import GradeApprovalPanel from '../components/GradeApprovalPanel'
import TaDriftPanel from '../components/TaDriftPanel'
import PreGradeClassPanel from '../components/PreGradeClassPanel'
import GradingWorkspace from '../components/GradingWorkspace'
import SubmissionOpenForm from '../components/SubmissionOpenForm'
import { isSubmissionId } from '../lib/submissionPlaybackApi'
import { createMockSubmissionReviewApi } from '../lib/submissionReviewApi'
import type { ReviewExam, SubmissionReviewApi, SubmissionReviewFilter, SubmissionReviewRow } from '../lib/submissionReview'
import { buildSubmissionReviewRows, filterSubmissionReviewRows, parseSubmissionReviewFilter, REVIEW_GROUP_LABELS, REVIEW_STATUS_LABELS,
  submissionReviewCounts, submissionStatusCounts, validateReviewExams } from '../lib/submissionReview'
import { STUDENT_SUBMISSION_STATES } from '../lib/studentExamsTypes'
import type { SubmissionWorkApi, SubmissionWorkDetail } from '../lib/submissionWorkApi'
import type { SubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'
import { createWorkspaceEvidenceApi } from '../lib/submissionWorkspaceApi'
import type { SubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import './InstructorSubmissionsPage.css'

type ExamsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; exams: readonly ReviewExam[] }
export type ReviewListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; rows: readonly SubmissionReviewRow[]; invited?: number }

/** Carries the exam, filter and search between the list and a student's work. */
function listQuery(examId: string, filter: SubmissionReviewFilter, search: string) {
  const query = new URLSearchParams()
  if (isSubmissionId(examId)) query.set('exam', examId)
  if (filter !== 'all') query.set('status', filter)
  if (search) query.set('q', search)
  return query.size ? `?${query}` : ''
}

interface InstructorSubmissionsPageProps {
  actorId: string
  submissionId?: string
  /** TAs review at /grader/submissions; links stay under the page's own path. */
  basePath?: '/instructor/submissions' | '/grader/submissions'
  disabled?: boolean
  /** Normal sign-in injects the real service; omission is only for the isolated mock preview. */
  api?: SubmissionReviewApi
  workspaceApi?: SubmissionWorkspaceApi | null
  workApi?: SubmissionWorkApi & { transcript?: SubmissionTranscriptApi }
}

/** Full roster review: missing work appears only after both list reads succeed. */
export default function InstructorSubmissionsPage({ actorId, submissionId, basePath = '/instructor/submissions', disabled = false, api: suppliedApi, workspaceApi, workApi }: InstructorSubmissionsPageProps) {
  const defaultApi = useMemo(() => createMockSubmissionReviewApi(actorId), [actorId])
  const api = suppliedApi ?? defaultApi
  const evidenceApi = useMemo(() => workspaceApi ? createWorkspaceEvidenceApi(workspaceApi) : undefined, [workspaceApi])
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const selectedExam = params.get('exam') ?? ''
  const [examsAttempt, setExamsAttempt] = useState(0)
  const [rosterAttempt, setRosterAttempt] = useState(0)
  const [examsLoaded, setExamsLoaded] = useState<{ actorId: string; api: SubmissionReviewApi; attempt: number; state: ExamsState } | null>(null)
  const [rosterLoaded, setRosterLoaded] = useState<{ actorId: string; api: SubmissionReviewApi; examId: string; attempt: number; state: ReviewListState } | null>(null)
  // Filter and search live in the URL so they survive Review work → Back, reloads and shared links.
  const filter = parseSubmissionReviewFilter(params.get('status'))
  const search = params.get('q') ?? ''
  const setListParam = (name: 'status' | 'q', value: string, empty: string) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    if (value === empty) next.delete(name)
    else next.set(name, value)
    return next
  }, { replace: true })
  const [workContext, setWorkContext] = useState<{ actorId: string; submissionId: string; examId: string } | null>(null)
  const prefix = useId()
  useEffect(() => suppliedApi ? undefined : () => defaultApi.dispose?.(), [suppliedApi, defaultApi])

  const exams = useMemo<ExamsState>(() => examsLoaded?.actorId === actorId && examsLoaded.api === api && examsLoaded.attempt === examsAttempt
    ? examsLoaded.state : { status: 'loading' }, [actorId, api, examsLoaded, examsAttempt])
  const chosenExam = exams.status === 'ready' ? exams.exams.find((exam) => exam.examId === selectedExam) : undefined
  const rows: ReviewListState = rosterLoaded?.actorId === actorId && rosterLoaded.api === api && rosterLoaded.examId === selectedExam &&
    rosterLoaded.attempt === rosterAttempt ? rosterLoaded.state : { status: 'loading' }

  useEffect(() => {
    const controller = new AbortController()
    const publish = (state: ExamsState) => {
      if (!controller.signal.aborted) setExamsLoaded({ actorId, api, attempt: examsAttempt, state })
    }
    Promise.resolve().then(() => api.listExams(controller.signal)).then((value) => {
      if (controller.signal.aborted) return
      const validated = validateReviewExams(value)
      publish({ status: 'ready', exams: validated })
    }).catch(() => publish({ status: 'error' }))
    return () => controller.abort()
  }, [actorId, api, examsAttempt])

  useEffect(() => {
    if (submissionId !== undefined || exams.status !== 'ready' || !exams.exams.length || selectedExam) return
    setParams((previous) => {
      if (previous.has('exam')) return previous
      const next = new URLSearchParams(previous)
      next.set('exam', exams.exams[0].examId)
      return next
    }, { replace: true })
  }, [exams, selectedExam, submissionId, setParams])

  useEffect(() => {
    if (submissionId !== undefined || !chosenExam) return
    const controller = new AbortController()
    const publish = (state: ReviewListState) => {
      if (!controller.signal.aborted) setRosterLoaded({ actorId, api, examId: selectedExam, attempt: rosterAttempt, state })
    }
    Promise.resolve().then(() => api.list(selectedExam, controller.signal)).then((value) => {
      if (controller.signal.aborted) return
      publish({ status: 'ready', rows: buildSubmissionReviewRows(value, selectedExam), invited: value.invited ?? 0 })
    }).catch(() => publish({ status: 'error' }))
    return () => controller.abort()
  }, [actorId, api, chosenExam, selectedExam, rosterAttempt, submissionId])

  const authoritativeExam = workContext?.actorId === actorId && workContext.submissionId === submissionId ? workContext.examId : selectedExam
  const onWorkLoaded = useCallback((work: SubmissionWorkDetail) => {
    if (work.playback.submissionId !== submissionId || !isSubmissionId(work.playback.examId)) return
    const actualExamId = work.playback.examId
    setWorkContext({ actorId, submissionId, examId: actualExamId })
    setParams((previous) => {
      if (previous.get('exam') === actualExamId) return previous
      const next = new URLSearchParams(previous)
      next.set('exam', actualExamId)
      return next
    }, { replace: true })
  }, [actorId, submissionId, setParams])
  const backToRoster = basePath + listQuery(authoritativeExam, filter, search)
  const open = (id: string) => {
    if (disabled || !isSubmissionId(id)) return
    navigate(`${basePath}/${id}` + listQuery(selectedExam, filter, search))
  }
  return <section className="instructor-submissions" aria-labelledby={`${prefix}-title`}>
    <header className="instructor-submissions__header"><div><p className="instructor-submissions__eyebrow">{basePath === '/grader/submissions' ? 'Grader workspace' : 'Instructor workspace'}</p>
      <h1 id={`${prefix}-title`}>{submissionId === undefined ? 'Student submissions' : 'Grading workspace'}</h1>
      {submissionId === undefined && <p>Choose an exam, then select <strong>Grade submission</strong> beside a student to open their work and rubric.</p>}</div>
      {submissionId !== undefined && <Link to={backToRoster} aria-disabled={disabled || undefined}
        onClick={(event) => { if (disabled) event.preventDefault() }}>← Back to student submissions</Link>}
    </header>
    {!suppliedApi && <p className="instructor-submissions__demo" role="note"><strong>Demo backend.</strong> Exams, students and submission records below are synthetic. Video and PDF viewing work in this browser; no real student work, grades or hosted records are loaded or changed.</p>}
    {submissionId !== undefined ? <>
      {!isSubmissionId(submissionId) ? <p role="alert">This submission ID is invalid. Return to the list and choose a student’s work.</p>
        : workspaceApi || !suppliedApi ? <GradingWorkspace key={`work:${actorId}:${submissionId}`} actorId={actorId} submissionId={submissionId} workspaceApi={workspaceApi ?? defaultApi.workspace}
          evidenceApi={evidenceApi} reviewApi={workApi ?? api} onWorkLoaded={onWorkLoaded} />
          : <p role="alert">The grading workspace service is not configured. Return to the list or ask the project maintainer to check the API connection.</p>}
    </> : <>
      <section className="instructor-submissions__exam" aria-label="Select an exam">
        <div><label htmlFor={`${prefix}-exam`}>Exam</label>
          <select id={`${prefix}-exam`} value={selectedExam} disabled={disabled || exams.status !== 'ready' || exams.exams.length === 0}
            onChange={(event) => { if (disabled) return; const next = new URLSearchParams(params); next.set('exam', event.target.value); setParams(next) }}>
            <option value="">{exams.status === 'loading' ? 'Loading exams…' : 'Select an exam'}</option>
            {exams.status === 'ready' && exams.exams.map((exam) => <option key={exam.examId} value={exam.examId}>{exam.courseName} · {exam.title}</option>)}
          </select></div>
        {exams.status === 'ready' && <button type="button" disabled={disabled} onClick={() => setExamsAttempt((value) => value + 1)}>Refresh exams</button>}
      </section>
      {exams.status === 'loading' && <p role="status">Loading your exams…</p>}
      {exams.status === 'error' && <div className="instructor-submissions__error" role="alert"><h2>Unable to load exams</h2>
        <p>The exam list could not be loaded. No submission statuses have been inferred.</p>
        <button type="button" disabled={disabled} onClick={() => setExamsAttempt((value) => value + 1)}>Retry exams</button></div>}
      {exams.status === 'ready' && (exams.exams.length === 0 ? <div className="instructor-submissions__empty"><h2>No exams available</h2><p>There are no exams available for submission review.</p></div>
        : chosenExam ? <><div className="instructor-submissions__exam-heading"><div><h2>{chosenExam.title}</h2><p>{chosenExam.courseName}</p></div>
          <button type="button" disabled={disabled || rows.status === 'loading'} onClick={() => setRosterAttempt((value) => value + 1)}>Refresh submissions</button></div>
          {api.approval && <details key={`approval:${actorId}:${selectedExam}`} className="instructor-submissions__approval">
            <summary>Final grade approval for this exam</summary>
            <p>Once every submission is fully scored, approve the class’s final grades here to lock them.</p>
            <GradeApprovalPanel examId={selectedExam} api={api.approval} exportApi={api.gradeExport} disabled={disabled}
              onApproved={() => setRosterAttempt((value) => value + 1)} onReview={open} />
          </details>}
          {api.preGrade && rows.status === 'ready' && <PreGradeClassPanel key={`pregrade:${actorId}:${selectedExam}`} api={api.preGrade}
            submissionIds={rows.rows.flatMap((row) => row.submission ? [row.submission.submissionId] : [])} />}
          {api.taDrift && <TaDriftPanel key={`drift:${actorId}:${selectedExam}`} examId={selectedExam} api={api.taDrift} />}
          {api.disagreements && <DisagreementsPanel key={`disagreements:${actorId}:${selectedExam}`} examId={selectedExam} read={api.disagreements} playback={api.loadPlayback} />}
          <InstructorSubmissionsList state={rows} filter={filter} search={search} disabled={disabled}
            onFilterChange={(value) => setListParam('status', value, 'all')} onSearchChange={(value) => setListParam('q', value, '')} onReview={(row) => { if (row.submission) open(row.submission.submissionId) }}
            onRetry={() => setRosterAttempt((value) => value + 1)} />
        </> : <p role="alert">The selected exam is not available. Choose an exam from the list.</p>)}
      <details className="instructor-submissions__advanced"><summary>Open by submission ID</summary>
        <p>If your instructor or class list supplies an ID, you can open that submission directly.</p>
        <SubmissionOpenForm onOpen={open} disabled={disabled} />
      </details>
    </>}
  </section>
}

export function InstructorSubmissionsList({ state, filter, search, disabled = false, onFilterChange, onSearchChange, onReview, onRetry }: {
  state: ReviewListState
  filter: SubmissionReviewFilter
  search: string
  disabled?: boolean
  onFilterChange: (filter: SubmissionReviewFilter) => void
  onSearchChange: (search: string) => void
  onReview: (row: SubmissionReviewRow) => void
  onRetry: () => void
}) {
  const prefix = useId()
  if (state.status === 'loading') return <p className="instructor-submissions__loading" role="status" aria-busy="true">Loading students and submissions…</p>
  if (state.status === 'error') return <div className="instructor-submissions__error" role="alert"><h3>Unable to load student submissions</h3>
    <p>The roster or submission list could not be verified. We cannot determine who has not submitted. Try loading both again.</p>
    <button type="button" disabled={disabled} onClick={onRetry}>Retry submissions</button></div>
  const counts = submissionReviewCounts(state.rows)
  const statusCounts = submissionStatusCounts(state.rows)
  const visible = filterSubmissionReviewRows(state.rows, filter, search)
  return <>
    <dl className="instructor-submissions__counts" aria-label="Submission summary">
      <div><dt>Students</dt><dd>{counts.total}</dd></div><div><dt>Submitted</dt><dd>{counts.submitted}</dd></div>
      <div><dt>Not submitted</dt><dd>{counts.notSubmitted}</dd></div><div><dt>Needs attention</dt><dd>{counts.needsAttention}</dd></div>
      {(state.invited ?? 0) > 0 && <div><dt>Invited, not signed up</dt><dd>{state.invited}</dd></div>}
    </dl>
    {state.rows.length === 0 ? <div className="instructor-submissions__empty"><h3>No students on this exam roster</h3><p>Add students to the exam before expecting submissions.</p></div> : <>
      <div className="instructor-submissions__filters"><div><label htmlFor={`${prefix}-search`}>Search students</label>
        <input id={`${prefix}-search`} type="search" value={search} maxLength={320} onChange={(event) => onSearchChange(event.target.value)} placeholder="Name or email" /></div>
        <div><label htmlFor={`${prefix}-filter`}>Submission status</label><select id={`${prefix}-filter`} value={filter}
          onChange={(event) => onFilterChange(event.target.value as SubmissionReviewFilter)}>
          {(Object.keys(REVIEW_GROUP_LABELS) as (keyof typeof REVIEW_GROUP_LABELS)[]).map((group) =>
            <option key={group} value={group}>{REVIEW_GROUP_LABELS[group]}</option>)}
          <optgroup label="By status">{STUDENT_SUBMISSION_STATES.map((status) =>
            <option key={status} value={status}>{REVIEW_STATUS_LABELS[status]} ({statusCounts[status]})</option>)}</optgroup>
        </select></div><p role="status">Showing {visible.length} of {state.rows.length} students</p></div>
      {visible.length === 0 ? <p className="instructor-submissions__empty">No students match these filters. Clear the search or choose All students.</p>
        : <div className="instructor-submissions__table-wrap"><table className="instructor-submissions__table"><caption className="sr-only">Students and their current active exam submissions</caption>
          <thead><tr><th scope="col">Student</th><th scope="col">Submission</th><th scope="col">Uploaded</th><th scope="col">Written report</th><th scope="col">Action</th></tr></thead>
          <tbody>{visible.map((row) => <tr key={row.studentId}>
            <th scope="row"><span className="instructor-submissions__name">{row.fullName ?? row.email}</span><span className="instructor-submissions__email">{row.email}</span></th>
            <td><span className={`instructor-submissions__status instructor-submissions__status--${row.submission ? row.submission.status : 'absent'}`}>
              {row.submission ? REVIEW_STATUS_LABELS[row.submission.status] : 'Not submitted'}</span>
              {row.submission?.errorMessage && <small className="instructor-submissions__error-message">{row.submission.errorMessage}</small>}
              {row.submission && <small>Submission {row.submission.submissionId}</small>}</td>
            <td>{row.submission ? <time dateTime={row.submission.uploadedAt}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.submission.uploadedAt))}</time> : '—'}</td>
            <td>{row.submission ? row.submission.hasReport ? 'PDF attached' : 'No report attached' : '—'}</td>
            <td>{row.submission ? <button type="button" disabled={disabled} onClick={() => onReview(row)}>
              {row.submission.status === 'approved' ? 'View approved work' : 'Grade submission'}<span className="sr-only"> for {row.fullName ?? row.email}</span></button>
              : <span className="instructor-submissions__awaiting">Awaiting submission</span>}</td>
          </tr>)}</tbody>
        </table></div>}
    </>}
  </>
}
