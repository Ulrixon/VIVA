import { useEffect, useRef, useState } from 'react'
import type { GradingApi, GradingView } from '../lib/preliminaryGrading'
import { active, reasonText, watchGradingJob } from '../lib/preliminaryGrading'
import './PreliminaryGrading.css'

export function PreliminaryGradingBanner({ view, onStart }: { view: GradingView; onStart: () => void }) {
  const { job, busy, error } = view
  const state = job?.state
  const message = error ?? (state === 'queued' ? 'Preliminary grading is queued.'
    : state === 'running' ? 'ARC is grading this submission. This can take up to 3 minutes.'
      : state === 'done' ? 'Preliminary grading finished.'
        : state === 'failed' ? ['Preliminary grading failed.', reasonText(job!.reason), 'Score by hand or restart.'].filter(Boolean).join(' ') : null)
  return <div className="grading-workspace__preliminary">
    {message && <p role="status" aria-live="polite">{message}
      {!error && state === 'failed' && job!.reason && <> <code>{job!.reason}</code></>}</p>}
    {state !== 'done' && <button type="button" className="grading-workspace__reload" disabled={busy || active(job)} onClick={onStart}>
      {state === 'failed' ? 'Restart preliminary grading' : 'Start preliminary grading'}</button>}
  </div>
}

export default function PreliminaryGrading({ submissionId, api, onDone }: { submissionId: string; api: GradingApi; onDone: () => void }) {
  const [view, setView] = useState<GradingView>({ job: null, busy: true, error: null })
  const watcher = useRef<ReturnType<typeof watchGradingJob> | null>(null)
  const { startGrading, gradingStatus } = api
  useEffect(() => {
    const next = watchGradingJob(submissionId, { startGrading, gradingStatus }, setView, onDone)
    watcher.current = next
    return next.dispose
  }, [submissionId, startGrading, gradingStatus, onDone])
  return <PreliminaryGradingBanner view={view} onStart={() => watcher.current?.start()} />
}
