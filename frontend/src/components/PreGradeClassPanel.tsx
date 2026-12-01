import { useEffect, useId, useRef, useState } from 'react'
import { preGradeClass, preGradeSummary } from '../lib/preGradeClass'
import type { PreGradeApi } from '../lib/preGradeClass'

const plural = (count: number, word: string) => `${count} ${count === 1 ? word : `${word}s`}`

type RunState = { status: 'idle' } | { status: 'running'; done: number } | { status: 'done'; summary: string } | { status: 'error' }

/** Task 19.1: instructors queue preliminary AI grading for the whole exam. The page keys it by exam. */
export default function PreGradeClassPanel({ submissionIds, api }: { submissionIds: readonly string[]; api: PreGradeApi }) {
  const prefix = useId()
  const [run, setRun] = useState<RunState>({ status: 'idle' })
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const start = () => {
    const current = controller.current = new AbortController()
    setRun({ status: 'running', done: 0 })
    preGradeClass(submissionIds, api, current.signal, (done) => setRun({ status: 'running', done })).then(
      (counts) => setRun({ status: 'done', summary: preGradeSummary(counts) }),
      () => { if (!current.signal.aborted) setRun({ status: 'error' }) })
  }

  return <section className="instructor-submissions__pregrade" aria-labelledby={`${prefix}-title`}>
    <h3 id={`${prefix}-title`}>AI pre-grading</h3>
    {submissionIds.length === 0 ? <p>No submissions to pre-grade yet.</p>
      : <p>Ask ARC for suggested scores on {plural(submissionIds.length, 'submission')}. Submissions it already graded are skipped.
        ARC grades one submission at a time, about a minute each; suggestions appear in each grading workspace.</p>}
    <button type="button" disabled={submissionIds.length === 0 || run.status === 'running'} onClick={start}>Pre-grade class</button>
    {run.status === 'running' && <p role="status">Queuing {run.done} of {submissionIds.length}…</p>}
    {run.status === 'done' && <p role="status">{run.summary}</p>}
    {run.status === 'error' && <p role="alert">Pre-grading stopped. Try again.</p>}
  </section>
}
