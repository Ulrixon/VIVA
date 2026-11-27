import { useEffect, useId, useState } from 'react'
import './TaDriftPanel.css'
import { driftErrorMessage, percent, shortPoints, signedGap } from '../lib/taDrift'
import type { DriftCriterion, DriftRow, DriftTa, TaDrift, TaDriftApi } from '../lib/taDrift'

type Loaded = { examId: string; attempt: number; state: { status: 'error'; message: string } | { status: 'ready'; value: TaDrift } }

const name = (ta: { fullName: string | null; email: string }) => ta.fullName ?? ta.email
const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`
const points = (value: string) => `${shortPoints(value)} ${value === '1' ? 'point' : 'points'}`

/** "8.33, 2 points higher than the instructors' 6.33" */
function comparison(row: DriftRow, criterion: DriftCriterion): string {
  const gap = Number(row.gap)
  const size = points(String(Math.abs(gap)))
  return `${shortPoints(row.mean ?? '0')}, ${size} ${gap > 0 ? 'higher' : 'lower'} than the instructors' ${shortPoints(criterion.instructors.mean ?? '0')}`
}

function statusLabel(row: DriftRow, drift: TaDrift, criterion: DriftCriterion): string {
  if (row.status === 'alert') return 'Alert'
  if (row.status === 'ok') return `Within ${percent(drift.thresholdRatio)}`
  const missing = [row.scores < drift.minScores && 'TA', criterion.instructors.scores < drift.minScores && 'instructors'].filter(Boolean)
  return `Needs ${drift.minScores} scores (${missing.join(' and ')})`
}

function DriftTable({ ta, drift, caption }: { ta: DriftTa; drift: TaDrift; caption: string }) {
  const byId = new Map(drift.criteria.map((criterion) => [criterion.id, criterion]))
  return <div className="ta-drift__table-wrap" role="region" aria-label={caption} tabIndex={0}>
    <table>
      <caption className="ta-drift__sr">{caption}</caption>
      <thead><tr><th scope="col">Criterion</th><th scope="col">{drift.viewerRole === 'ta' ? 'You' : 'TA'}</th>
        <th scope="col">Instructors</th><th scope="col">Gap</th><th scope="col">Status</th></tr></thead>
      <tbody>{ta.criteria.map((row) => {
        const criterion = byId.get(row.criterionId)!
        return <tr key={row.criterionId} className={row.status === 'alert' ? 'ta-drift__row--alert' : undefined}>
          <th scope="row">{criterion.name}<small>Max {shortPoints(criterion.maxPoints)} · alert above ±{shortPoints(criterion.threshold)}</small></th>
          <td>{row.mean === null ? '—' : shortPoints(row.mean)} <small>({plural(row.scores, 'score')})</small></td>
          <td>{criterion.instructors.mean === null ? '—' : shortPoints(criterion.instructors.mean)} <small>({plural(criterion.instructors.scores, 'score')})</small></td>
          <td>{row.gap === null ? '—' : signedGap(row.gap)}</td>
          <td><span className={`ta-drift__status ta-drift__status--${row.status}`}>{statusLabel(row, drift, criterion)}</span></td>
        </tr>
      })}</tbody>
    </table>
  </div>
}

/**
 * Task 20.6: each TA's average per criterion against the course instructors'. Instructors see every TA;
 * a TA sees only their own, so they can correct early. The server decides what is an alert.
 */
export default function TaDriftPanel({ examId, api, initial }: {
  examId: string
  api: TaDriftApi
  /** A state to show before the first read finishes (tests and server rendering). */
  initial?: TaDrift
}) {
  const prefix = useId()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(() => initial ? { examId, attempt: 0, state: { status: 'ready', value: initial } } : null)

  useEffect(() => {
    const controller = new AbortController()
    api.read(examId, controller.signal).then(
      (value) => { if (!controller.signal.aborted) setLoaded({ examId, attempt, state: { status: 'ready', value } }) },
      (error) => { if (!controller.signal.aborted) setLoaded({ examId, attempt, state: { status: 'error', message: driftErrorMessage(error) } }) },
    )
    return () => controller.abort()
  }, [api, examId, attempt])

  const current = loaded?.examId === examId && loaded.attempt === attempt ? loaded.state : null
  const drift = current?.status === 'ready' ? current.value : null
  const own = drift?.viewerRole === 'ta'
  const alerts = drift ? drift.tas.flatMap((ta) => ta.criteria.filter((row) => row.status === 'alert').map((row) => ({ ta, row }))) : []
  const byId = new Map(drift?.criteria.map((criterion) => [criterion.id, criterion]) ?? [])

  return <section className="ta-drift" aria-labelledby={`${prefix}-title`} aria-busy={current === null}>
    <div className="ta-drift__head">
      <h3 id={`${prefix}-title`}>{own ? 'Your grading compared with the instructors' : 'TA grading drift'}</h3>
      {drift && <span className={`ta-drift__badge${alerts.length ? ' ta-drift__badge--alert' : ''}`}>
        {alerts.length ? plural(alerts.length, 'alert') : 'No drift'}</span>}
      <button type="button" className="ta-drift__refresh" disabled={current === null} onClick={() => setAttempt((value) => value + 1)}>Refresh</button>
    </div>
    {current === null && <p role="status">Checking TA drift…</p>}
    {current?.status === 'error' && <p className="ta-drift__error" role="alert">{current.message}</p>}
    {drift && <>
      <p className="ta-drift__hint">{own ? 'Your average' : 'Each TA\'s average'} on a criterion is compared with the course instructors' average.
        An alert means they differ by more than {percent(drift.thresholdRatio)} of the criterion's points, once each side has at least {drift.minScores} scores.</p>
      {!own && drift.tas.length === 0 && <p>No TA grades this exam yet.</p>}
      {drift.tas.length > 0 && (alerts.length ? <ul className="ta-drift__alerts" aria-label="Drift alerts">
        {alerts.map(({ ta, row }) => {
          const criterion = byId.get(row.criterionId)!
          return <li key={`${ta.id}:${row.criterionId}`}>
            <strong>{own ? criterion.name : `${name(ta)} · ${criterion.name}`}</strong>
            <span>{own ? 'Your' : 'Their'} average is {comparison(row, criterion)}.
              {own ? ' Check your recent scores against the rubric levels.' : ''}</span>
          </li>
        })}
      </ul> : <p className="ta-drift__ok" role="status">{own ? 'Your averages are' : 'Every TA\'s averages are'} within {percent(drift.thresholdRatio)} of
        the instructors' on every criterion with enough scores.</p>)}
      {own && drift.tas[0] ? <DriftTable ta={drift.tas[0]} drift={drift} caption="Your averages per criterion" />
        : drift.tas.map((ta) => <details key={ta.id} className="ta-drift__ta" open={ta.alerts > 0}>
          <summary>{name(ta)}{ta.fullName && <small> {ta.email}</small>} <span>{ta.alerts ? plural(ta.alerts, 'alert') : 'No alerts'}</span></summary>
          <DriftTable ta={ta} drift={drift} caption={`${name(ta)}'s averages per criterion`} />
        </details>)}
    </>}
  </section>
}
