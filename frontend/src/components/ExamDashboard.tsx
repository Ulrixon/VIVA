import { useEffect, useId, useState } from 'react'
import './ExamDashboard.css'
import { duration, percentOf, statisticsErrorMessage } from '../lib/examStatistics'
import type { ExamStatistics, ExamStatisticsApi } from '../lib/examStatistics'
import { REVIEW_STATUS_LABELS } from '../lib/submissionReview'

type Loaded = { examId: string; attempt: number; state: { status: 'error'; message: string } | { status: 'ready'; value: ExamStatistics } }

const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`
const name = (student: { fullName: string | null; email: string }) => student.fullName ?? student.email

function Card({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="exam-dashboard__card"><dt>{label}</dt><dd><strong>{value}</strong>{detail && <span>{detail}</span>}</dd></div>
}

export function DashboardView({ stats, onOpen }: { stats: ExamStatistics; onOpen?: (submissionId: string) => void }) {
  const prefix = useId()
  const { summary, reviewTime, aiAssist } = stats
  const graded = summary.graded > 0
  const outOf = `/ ${stats.pointsPossible}`
  const meanPercent = percentOf(summary.mean, stats.pointsPossible)
  const tallest = Math.max(1, ...stats.distribution.map((band) => band.students))

  return <>
    <dl className="exam-dashboard__cards" aria-label="Summary">
      <Card label="Graded" value={`${summary.graded} of ${summary.submitted}`}
        detail={`${plural(summary.submitted, 'submission')} from ${plural(summary.rostered, 'rostered student')}`} />
      <Card label="Average score" value={graded ? `${summary.mean} ${outOf}` : '—'} detail={meanPercent ? `${meanPercent}%` : 'Nothing graded yet'} />
      <Card label="Median · range" value={graded ? `${summary.median}` : '—'}
        detail={graded ? `${summary.min}–${summary.max}, standard deviation ${summary.stdDev}` : undefined} />
      <Card label="Review time" value={duration(reviewTime.meanMs)}
        detail={reviewTime.submissions ? `Mean per graded submission (${plural(reviewTime.submissions, 'submission')} timed)` : 'No review time recorded'} />
      <Card label="AI assist" value={aiAssist.scores ? `${aiAssist.startedFromSuggestion} of ${aiAssist.scores}` : '—'}
        detail={aiAssist.scores ? `scores started from an AI suggestion: ${aiAssist.accepted} accepted, ${aiAssist.overridden} overridden, ${aiAssist.annotated} annotated${aiAssist.meanAbsDifference !== null ? `; mean change ${aiAssist.meanAbsDifference} points` : ''}` : 'No graded scores yet'} />
    </dl>

    {!graded && <p className="exam-dashboard__empty" role="status">No graded submissions yet. Statistics appear once a submission's main grader has scored every criterion.</p>}

    {graded && <div className="exam-dashboard__charts">
      <figure className="exam-dashboard__figure" aria-labelledby={`${prefix}-dist`}>
        <figcaption id={`${prefix}-dist`}><strong>Score distribution</strong><span>Graded students by total score, in percent of {stats.pointsPossible} points</span></figcaption>
        <ol className="exam-dashboard__bars" aria-hidden="true">
          {stats.distribution.map((band) => <li key={band.fromPercent}>
            <span className="exam-dashboard__count">{band.students || ''}</span>
            <span className="exam-dashboard__bar" style={{ height: `${(band.students / tallest) * 100}%` }} />
            <span className="exam-dashboard__band">{band.fromPercent}</span>
          </li>)}
        </ol>
        <p className="exam-dashboard__axis" aria-hidden="true">Percent of points (each bar is 10%; 100% counts in 90–100)</p>
        <table className="exam-dashboard__sr"><caption>Score distribution</caption>
          <thead><tr><th scope="col">Percent of points</th><th scope="col">Students</th></tr></thead>
          <tbody>{stats.distribution.map((band) => <tr key={band.fromPercent}><th scope="row">{band.fromPercent}–{band.toPercent}%</th><td>{band.students}</td></tr>)}</tbody>
        </table>
      </figure>

      <figure className="exam-dashboard__figure" aria-labelledby={`${prefix}-crit`}>
        <figcaption id={`${prefix}-crit`}><strong>Average per criterion</strong><span>Mean score as a percent of each criterion's points</span></figcaption>
        <ul className="exam-dashboard__criteria">
          {stats.criteria.map((criterion) => <li key={criterion.id}>
            <div className="exam-dashboard__criterion-label"><span>{criterion.position}. {criterion.name}</span>
              <strong>{criterion.mean === null ? '—' : `${criterion.mean} / ${criterion.maxPoints}`}</strong></div>
            <div className="exam-dashboard__track" aria-hidden="true"><span style={{ width: `${Math.min(100, Number(criterion.meanPercent ?? 0))}%` }} /></div>
            <small>{criterion.meanPercent === null ? 'Not graded yet' : `${criterion.meanPercent}% · range ${criterion.min}–${criterion.max} · ${plural(criterion.graded, 'student')}`}</small>
          </li>)}
        </ul>
      </figure>
    </div>}

    <section className="exam-dashboard__students" aria-labelledby={`${prefix}-students`}>
      <h3 id={`${prefix}-students`}>Students</h3>
      <div className="exam-dashboard__table-wrap" role="region" aria-labelledby={`${prefix}-students`} tabIndex={0}>
        <table>
          <thead className="exam-dashboard__head-row"><tr><th scope="col">Student</th><th scope="col">Status</th><th scope="col">Score</th><th scope="col"><span className="exam-dashboard__sr">Actions</span></th></tr></thead>
          <tbody>{stats.students.map((student) => <tr key={student.studentId}>
            <th scope="row">{name(student)}{student.fullName && <small>{student.email}</small>}</th>
            <td className="exam-dashboard__status">{student.status ? REVIEW_STATUS_LABELS[student.status] : 'Not submitted'}</td>
            <td className="exam-dashboard__score">{student.score === null ? '—' : `${student.score} ${outOf}`}</td>
            <td className="exam-dashboard__action">{student.submissionId && onOpen && <button type="button" onClick={() => onOpen(student.submissionId!)}
              aria-label={`Open ${name(student)}'s submission`}>Open</button>}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
  </>
}

/**
 * Task 17.3: the class dashboard for one exam (statistics from task 17.1 through the task 17.2 endpoint).
 * Instructors of the course only; the server decides.
 */
export default function ExamDashboard({ examId, api, onOpen, initial }: {
  examId: string
  api: ExamStatisticsApi
  onOpen?: (submissionId: string) => void
  /** A state to show before the first read finishes (tests and server rendering). */
  initial?: ExamStatistics
}) {
  const prefix = useId()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(() => initial ? { examId, attempt: 0, state: { status: 'ready', value: initial } } : null)
  useEffect(() => {
    const controller = new AbortController()
    api.read(examId, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setLoaded({ examId, attempt, state: { status: 'ready', value } }) },
      (error) => { if (!controller.signal.aborted) setLoaded({ examId, attempt, state: { status: 'error', message: statisticsErrorMessage(error) } }) },
    )
    return () => controller.abort()
  }, [api, examId, attempt])

  const current = loaded?.examId === examId && loaded.attempt === attempt ? loaded.state : null
  const stats = current?.status === 'ready' ? current.value : null
  return <section className="exam-dashboard" aria-labelledby={`${prefix}-title`} aria-busy={current === null}>
    <div className="exam-dashboard__head">
      <h2 id={`${prefix}-title`}>{stats ? stats.title : 'Class dashboard'}</h2>
      {stats && <span className={`exam-dashboard__badge${stats.summary.approved ? ' exam-dashboard__badge--approved' : ''}`}>
        {stats.summary.approved ? 'Grades approved' : 'Grades not approved'}</span>}
      <button type="button" className="exam-dashboard__refresh" disabled={current === null} onClick={() => setAttempt((value) => value + 1)}>Refresh</button>
    </div>
    {current === null && <p role="status">Loading class statistics…</p>}
    {current?.status === 'error' && <p className="exam-dashboard__error" role="alert">{current.message}</p>}
    {stats && <DashboardView stats={stats} onOpen={onOpen} />}
  </section>
}
