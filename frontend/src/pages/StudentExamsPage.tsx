import { useEffect, useState } from 'react'
import { Link, useInRouterContext } from 'react-router'
import { ApiClientError } from '../lib/authenticatedApiClient'
import { studentExamDeadline, studentExamTimeZone, studentSubmissionLabel } from '../lib/studentExamPresentation'
import type { StudentExam, StudentExamsApi } from '../lib/studentExamsTypes'
import './StudentExamsPage.css'

function StudentFeedbackLink({ exam }: { exam: StudentExam }) {
  const inRouter = useInRouterContext()
  if (!inRouter) return null
  return <Link className="student-exams__secondary student-exams__feedback" to={`/student/exams/${exam.exam_id}/feedback`}
    aria-label={`View feedback for ${exam.title}`}>View feedback</Link>
}

export type StudentExamsViewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; exams: readonly StudentExam[] }

export interface StudentExamsPageProps {
  studentId: string | null
  api: StudentExamsApi | null
  /** Supplied by the real student route; sample previews need no router. */
  onRecordExam?: (examId: string) => void
}

/** Real UI; network/auth boundary injected so previews never need a real student session. */
export default function StudentExamsPage({ studentId, api, onRecordExam }: StudentExamsPageProps) {
  if (!studentId) return <StudentExamsContent state={{ status: 'error', message: 'Sign in with a student account to view My Exams.' }} onRetry={null} />
  if (!api) return <StudentExamsContent state={{ status: 'error', message: 'The exam service is not configured. Ask the project maintainer to configure VITE_API_BASE_URL.' }} onRetry={null} />
  // Account changes must remove the previous student's list immediately, before effects run.
  return <StudentExamsSession key={studentId} studentId={studentId} api={api} onRecordExam={onRecordExam} />
}

function StudentExamsSession({ studentId, api, onRecordExam }: { studentId: string; api: StudentExamsApi; onRecordExam?: (examId: string) => void }) {
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<{ api: StudentExamsApi; attempt: number; state: StudentExamsViewState; loadedAt: number } | null>(null)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function load() {
      try {
        const exams = await api.list(studentId, controller.signal)
        if (active && !controller.signal.aborted) setResponse({ api, attempt, state: { status: 'ready', exams }, loadedAt: Date.now() })
      } catch (failure) {
        if (active && !controller.signal.aborted) setResponse({ api, attempt, state: {
          status: 'error', message: failure instanceof ApiClientError ? failure.message
            : 'Your exam list could not be loaded. Try again; contact your instructor if the problem continues.',
        }, loadedAt: Date.now() })
      }
    }
    void load()
    return () => { active = false; controller.abort() }
  }, [studentId, api, attempt])

  // No stale list is displayed during retry/API-context changes or a failed refresh.
  const state: StudentExamsViewState = response?.api === api && response.attempt === attempt
    ? response.state : { status: 'loading' }
  return <StudentExamsContent state={state} now={response?.loadedAt} onRetry={() => setAttempt((value) => value + 1)} onRecordExam={onRecordExam} />
}

/** Pure view for state tests; it does not make requests or infer eligibility on the client. */
export function StudentExamsContent({ state, onRetry, now, onRecordExam }: {
  state: StudentExamsViewState; onRetry: (() => void) | null; now?: number; onRecordExam?: (examId: string) => void;
}) {
  return (
    <section className="student-exams" aria-labelledby="student-exams-heading" aria-busy={state.status === 'loading'}>
      <header className="student-exams__header">
        <div><p className="student-exams__eyebrow">Student workspace</p><h1 id="student-exams-heading">My Exams</h1></div>
        {onRetry && state.status === 'ready' && <button className="student-exams__secondary" type="button" onClick={onRetry}>Refresh exams</button>}
      </header>
      <p className="student-exams__description">Published exams available to your account, with your current submission state.</p>
      {state.status === 'loading' && <div className="student-exams__state" role="status"><span className="student-exams__spinner" aria-hidden="true" /><h2>Loading your exams…</h2><p>Checking the exams available to your student account.</p></div>}
      {state.status === 'error' && <div className="student-exams__state student-exams__state--error" role="alert"><h2>Unable to load exams</h2><p>{state.message}</p>{onRetry && <button type="button" className="student-exams__primary" onClick={onRetry}>Try again</button>}</div>}
      {state.status === 'ready' && state.exams.length === 0 && <div className="student-exams__state" role="status"><span className="student-exams__empty-icon" aria-hidden="true">—</span><h2>No exams available</h2><p>You have no published exams assigned to you right now. If you expected an exam, contact your instructor.</p></div>}
      {state.status === 'ready' && state.exams.length > 0 && <>
        <p className="student-exams__summary">{state.exams.length} {state.exams.length === 1 ? 'exam' : 'exams'} · deadlines shown in {studentExamTimeZone()}</p>
        <ul className="student-exams__list" aria-label="Your eligible exams">
          {state.exams.map((exam) => {
            const overdue = now !== undefined && exam.due_at !== null && Date.parse(exam.due_at) < now
            return <li key={exam.exam_id} className="student-exams__card" data-exam-id={exam.exam_id}>
              <h2>{exam.title}</h2>
              <dl><div><dt>Due date</dt><dd>{exam.due_at === null ? 'No due date' : <time dateTime={exam.due_at}>{studentExamDeadline(exam.due_at)}</time>}</dd></div>
                <div><dt>Submission</dt><dd><span className={`student-exams__badge${exam.submission?.status === 'error' ? ' student-exams__badge--error' : exam.submission === null ? ' student-exams__badge--pending' : ''}`}>{studentSubmissionLabel(exam.submission)}</span></dd></div></dl>
              {overdue && <p className="student-exams__past-due">Deadline has passed. Submission availability is determined by the exam service.</p>}
              {exam.submission?.status === 'error' && <p className="student-exams__processing-error">Your uploaded response could not be processed. Contact your instructor before re-uploading; this status does not prove final submission failed.</p>}
              {onRecordExam && exam.submission === null && <>
                <button type="button" className="student-exams__primary student-exams__record" aria-label={'Record response for ' + exam.title}
                  onClick={() => onRecordExam(exam.exam_id)}>Record response</button>
                <p className="student-exams__record-notice">Record or choose a video for each question, or one for the whole exam. Add your PDF report, review your files, then submit.</p>
              </>}
              {onRecordExam && exam.submission !== null && <button type="button" className="student-exams__secondary"
                aria-label={'Review submission for ' + exam.title} onClick={() => onRecordExam(exam.exam_id)}>Review submission</button>}
              {onRecordExam && exam.submission && <StudentFeedbackLink exam={exam} />}
            </li>
          })}
        </ul>
        <p className="student-exams__footnote">{onRecordExam
          ? 'Record response opens the assigned exam. Review submission opens your saved cloud video, report and current processing status.'
          : 'This page shows status only. Exam taking and approved feedback access are separate features.'}</p>
      </>}
    </section>
  )
}
