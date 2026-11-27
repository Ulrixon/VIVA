import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import './GradeApprovalPanel.css'
import GradeExportControls from './GradeExportControls'
import type { GradeExportApi } from '../lib/gradeExport'
import { approvalErrorMessage, canApprove, gradeApprovalCounts } from '../lib/gradeApproval'
import type { GradeApprovalApi, GradeApprovalRow, GradeApprovalState } from '../lib/gradeApproval'
import { REVIEW_STATUS_LABELS } from '../lib/submissionReview'

type Loaded = { examId: string; attempt: number; state: { status: 'error' } | { status: 'ready'; value: GradeApprovalState } }

const name = (row: { fullName: string | null; email: string }) => row.fullName ?? row.email
const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`
function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

/**
 * Task 12.4: the instructor approves an exam's final grades once every submission is fully scored,
 * then sees the locked result. The server decides; this panel shows what it returns.
 */
export default function GradeApprovalPanel({ examId, api, exportApi, disabled = false, onApproved, onReview, initial }: {
  examId: string
  api: GradeApprovalApi
  /** GET /ExportGrades (task 15.3); the approved view offers downloads only with it. */
  exportApi?: GradeExportApi
  disabled?: boolean
  /** Called after an approval attempt, so the class list can show the new statuses. */
  onApproved?: () => void
  onReview?: (submissionId: string) => void
  /** A state to show before the first read finishes (tests and server rendering). */
  initial?: GradeApprovalState
}) {
  const prefix = useId()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(() => initial ? { examId, attempt: 0, state: { status: 'ready', value: initial } } : null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ examId: string; kind: 'done' | 'error'; text: string } | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    api.read(examId, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setLoaded({ examId, attempt, state: { status: 'ready', value } }) },
      () => { if (!controller.signal.aborted) setLoaded({ examId, attempt, state: { status: 'error' } }) },
    )
    return () => controller.abort()
  }, [api, examId, attempt])
  useEffect(() => { if (confirming) cancelRef.current?.focus() }, [confirming])

  const current = loaded?.examId === examId && loaded.attempt === attempt ? loaded.state : null
  const notice = message?.examId === examId ? message : null
  const reload = () => { setConfirming(false); setAttempt((value) => value + 1) }

  async function approve() {
    setBusy(true)
    try {
      const value = await api.approve(examId)
      setLoaded({ examId, attempt, state: { status: 'ready', value } })
      setMessage({ examId, kind: 'done', text: `Final grades approved for ${plural(value.submissions.length, 'student')}. They are now locked.` })
    } catch (error) {
      setMessage({ examId, kind: 'error', text: approvalErrorMessage(error) })
      // Whatever happened, show what the server has now rather than guess.
      setAttempt((value) => value + 1)
    } finally {
      setBusy(false)
      setConfirming(false)
      onApproved?.()
    }
  }

  return <section className="grade-approval" aria-labelledby={`${prefix}-title`} aria-busy={current === null || busy}>
    <div className="grade-approval__head">
      <h3 id={`${prefix}-title`}>Final grades</h3>
      {current?.status === 'ready' && <span className={`grade-approval__badge${current.value.approval ? ' grade-approval__badge--approved' : ''}`}>
        {current.value.approval ? 'Approved' : 'Not approved'}</span>}
    </div>
    {notice && <p className={`grade-approval__${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</p>}
    {current === null && <p role="status">Loading final grades…</p>}
    {current?.status === 'error' && <div className="grade-approval__failed" role="alert">
      <p>The final grades could not be loaded. Nothing has been approved from this page.</p>
      <button type="button" disabled={disabled} onClick={reload}>Retry final grades</button></div>}
    {current?.status === 'ready' && <GradeApprovalSummary state={current.value} prefix={prefix} disabled={disabled || busy} confirming={confirming}
      busy={busy} cancelRef={cancelRef} onAsk={() => setConfirming(true)} onCancel={() => setConfirming(false)}
      onConfirm={() => { void approve() }} onReload={reload} onReview={onReview}
      exportControls={exportApi && <GradeExportControls examId={examId} api={exportApi} disabled={disabled} />} />}
  </section>
}

/** The loaded state: what is left to grade and the approve control, or the approved result. */
export function GradeApprovalSummary({ state, prefix, disabled, confirming, busy, cancelRef, onAsk, onCancel, onConfirm, onReload, onReview, exportControls }: {
  state: GradeApprovalState
  prefix: string
  disabled: boolean
  confirming: boolean
  busy: boolean
  cancelRef: React.RefObject<HTMLButtonElement | null>
  onAsk: () => void
  onCancel: () => void
  onConfirm: () => void
  onReload: () => void
  onReview?: (submissionId: string) => void
  /** Shown with the approved result (task 15.3). */
  exportControls?: ReactNode
}) {
  const counts = gradeApprovalCounts(state)
  const ready = canApprove(state)
  const incomplete = state.submissions.filter((item) => !item.complete)
  const { approval } = state

  if (approval) return <>
    <p className="grade-approval__summary">Approved {formatTime(approval.approvedAt)}
      {approval.approvedBy ? ` by ${name(approval.approvedBy)}` : ''}. {plural(state.submissions.length, 'student')} received a final grade;
      scores can no longer change and students can no longer submit.
      {counts.notSubmitted > 0 && ` ${plural(counts.notSubmitted, 'rostered student')} did not submit and ${counts.notSubmitted === 1 ? 'has' : 'have'} no grade.`}</p>
    <ScoreTable state={state} prefix={prefix} />
    {exportControls}
  </>

  return <>
    <p className="grade-approval__summary"><strong>{counts.complete} of {plural(counts.submitted, 'submission')}</strong> fully scored
      {state.criteriaCount > 0 && ` on ${plural(state.criteriaCount, 'criterion', 'criteria')}`}
      {counts.notSubmitted > 0 && ` · ${plural(counts.notSubmitted, 'rostered student')} without a submission`}.</p>
    {state.criteriaCount === 0 ? <p className="grade-approval__hint">This exam has no rubric yet, so there are no grades to approve.</p>
      : counts.submitted === 0 ? <p className="grade-approval__hint">No student has submitted yet, so there are no grades to approve.</p>
        : incomplete.length > 0 && <>
          <p className="grade-approval__hint">You can approve once every submission is fully scored by its grader. Still to finish:</p>
          <ul className="grade-approval__todo">{incomplete.map((item) => <li key={item.submissionId}>
            <span><strong>{name(item)}</strong> · {REVIEW_STATUS_LABELS[item.status]} · {item.score === null ? 'not scored yet'
              : `${item.scored} of ${plural(state.criteriaCount, 'criterion', 'criteria')} scored`}</span>
            {onReview && <button type="button" disabled={disabled} onClick={() => onReview(item.submissionId)}
              aria-label={`Grade submission for ${name(item)}`}>Grade submission</button>}
          </li>)}</ul></>}
    {counts.submitted > 0 && <ScoreTable state={state} prefix={prefix} />}
    {exportControls && <p className="grade-approval__hint">Export to Canvas becomes available after you approve the final grades.</p>}
    {confirming ? <div className="grade-approval__confirm" role="group" aria-labelledby={`${prefix}-confirm`}>
      <p id={`${prefix}-confirm`}><strong>Approve final grades for {plural(state.submissions.length, 'student')} in {state.title}?</strong></p>
      <ul>
        <li>Grades are locked: no grader can change a score afterwards. This cannot be undone here.</li>
        <li>Students can no longer submit or replace their work.</li>
        {counts.notSubmitted > 0 && <li>{plural(counts.notSubmitted, 'rostered student')} without a submission will get no grade.</li>}
      </ul>
      <div className="grade-approval__actions">
        <button ref={cancelRef} type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="button" className="grade-approval__primary" disabled={disabled} onClick={onConfirm}>
          {busy ? 'Approving…' : 'Approve final grades'}</button>
      </div>
    </div> : <div className="grade-approval__actions">
      <button type="button" disabled={disabled} onClick={onReload}>Reload final grades</button>
      <button type="button" className="grade-approval__primary" disabled={disabled || !ready} onClick={onAsk}>Approve final grades…</button>
    </div>}
  </>
}

function ScoreTable({ state, prefix }: { state: GradeApprovalState; prefix: string }) {
  const score = (item: GradeApprovalRow) => item.score === null ? '—' : `${item.score} / ${state.pointsPossible}`
  return <details className="grade-approval__scores" open={state.approval !== null || undefined}>
    <summary id={`${prefix}-scores`}>{state.approval ? 'Final scores' : 'Scores so far'} ({state.submissions.length})</summary>
    <div className="grade-approval__table-wrap"><table aria-labelledby={`${prefix}-scores`}>
      <thead><tr><th scope="col">Student</th><th scope="col">Criteria scored</th><th scope="col">Total</th></tr></thead>
      <tbody>{state.submissions.map((item) => <tr key={item.submissionId}>
        <th scope="row"><span>{name(item)}</span>{item.fullName && <small>{item.email}</small>}</th>
        <td>{item.scored} / {state.criteriaCount}</td>
        <td className={item.complete ? undefined : 'grade-approval__partial'}>{score(item)}{!item.complete && item.score !== null && ' (incomplete)'}</td>
      </tr>)}</tbody>
    </table></div>
  </details>
}
