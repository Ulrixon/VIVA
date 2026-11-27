import { useEffect, useId, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import ExamDashboard from '../components/ExamDashboard'
import type { ExamStatisticsApi } from '../lib/examStatistics'
import { validateReviewExams } from '../lib/submissionReview'
import type { ReviewExam, SubmissionReviewApi } from '../lib/submissionReview'

type ExamsState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; exams: readonly ReviewExam[] }

/**
 * Task 17.3: the class dashboard page. The exam comes from ?exam= (the first exam by default);
 * Open goes to that submission on the submissions page.
 */
export default function InstructorDashboardPage({ exams: examsApi, statistics }: {
  /** The same exam list as the submissions page. */
  exams: Pick<SubmissionReviewApi, 'listExams'>
  statistics: ExamStatisticsApi | null
}) {
  const prefix = useId()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const selectedExam = params.get('exam') ?? ''
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ api: typeof examsApi; attempt: number; state: ExamsState } | null>(null)
  const exams = useMemo<ExamsState>(() => loaded?.api === examsApi && loaded.attempt === attempt ? loaded.state : { status: 'loading' },
    [loaded, examsApi, attempt])

  useEffect(() => {
    const controller = new AbortController()
    const publish = (state: ExamsState) => { if (!controller.signal.aborted) setLoaded({ api: examsApi, attempt, state }) }
    Promise.resolve().then(() => examsApi.listExams(controller.signal))
      .then((value) => publish({ status: 'ready', exams: validateReviewExams(value) }))
      .catch(() => publish({ status: 'error' }))
    return () => controller.abort()
  }, [examsApi, attempt])

  useEffect(() => {
    if (exams.status !== 'ready' || !exams.exams.length || selectedExam) return
    setParams((previous) => {
      if (previous.has('exam')) return previous
      const next = new URLSearchParams(previous)
      next.set('exam', exams.exams[0].examId)
      return next
    }, { replace: true })
  }, [exams, selectedExam, setParams])

  const chosen = exams.status === 'ready' ? exams.exams.find((exam) => exam.examId === selectedExam) : undefined
  return <section className="instructor-dashboard" aria-labelledby={`${prefix}-title`}>
    <h1 id={`${prefix}-title`} className="text-2xl font-semibold">Class dashboard</h1>
    <p className="mt-2 text-slate-600">Results for one exam: graded scores, score distribution, averages per criterion, review time and AI assist.
      A submission counts as graded once its main grader has scored every criterion.</p>
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <div className="flex min-w-0 max-w-full flex-col gap-1">
        <label className="text-sm font-medium" htmlFor={`${prefix}-exam`}>Exam</label>
        <select id={`${prefix}-exam`} className="min-h-10 max-w-full rounded-md border border-slate-300 bg-white px-3" value={selectedExam}
          disabled={exams.status !== 'ready' || exams.exams.length === 0}
          onChange={(event) => { const next = new URLSearchParams(params); next.set('exam', event.target.value); setParams(next) }}>
          <option value="">{exams.status === 'loading' ? 'Loading exams…' : 'Select an exam'}</option>
          {exams.status === 'ready' && exams.exams.map((exam) => <option key={exam.examId} value={exam.examId}>{exam.courseName} · {exam.title}</option>)}
        </select>
      </div>
    </div>
    {exams.status === 'loading' && <p role="status" className="mt-4">Loading your exams…</p>}
    {exams.status === 'error' && <div role="alert" className="mt-4"><p>The exam list could not be loaded.</p>
      <button type="button" className="mt-2 min-h-10 rounded-md border border-slate-300 px-3" onClick={() => setAttempt((value) => value + 1)}>Retry exams</button></div>}
    {exams.status === 'ready' && exams.exams.length === 0 && <p className="mt-4">There are no exams to show yet.</p>}
    {exams.status === 'ready' && selectedExam && !chosen && <p role="alert" className="mt-4">The selected exam is not available. Choose an exam from the list.</p>}
    {chosen && (statistics ? <ExamDashboard key={chosen.examId} examId={chosen.examId} api={statistics}
      onOpen={(submissionId) => navigate(`/instructor/submissions/${encodeURIComponent(submissionId)}`)} />
      : <p role="alert" className="mt-4">The class dashboard service is not configured.</p>)}
  </section>
}
