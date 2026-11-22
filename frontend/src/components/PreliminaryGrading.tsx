import { useEffect, useRef, useState } from 'react'
import type { GradingApi, GradingView } from '../lib/preliminaryGrading'
import { active, reasonText, watchGradingJob } from '../lib/preliminaryGrading'
import './PreliminaryGrading.css'

// Queued jobs are claimed within 30 s; this long means the CS Launch worker is down or cannot reach the API.
const STALE_QUEUE_MS = 5 * 60_000

export function PreliminaryGradingBanner({ view, onStart, now = Date.now() }: { view: GradingView; onStart: () => void; now?: number }) {
  const { job, busy, error } = view
  const state = job?.state
  const stale = state === 'queued' && job?.requestedAt !== undefined && now - Date.parse(job.requestedAt) > STALE_QUEUE_MS
  const message = error ?? (stale ? 'Preliminary grading is queued. Still waiting for the grading worker. If this lasts, tell the course staff.'
    : state === 'queued' ? 'Preliminary grading is queued.'
    : state === 'running' ? 'ARC is grading this submission. This can take up to 3 minutes.'
      : state === 'done' ? 'Preliminary grading finished.'
        : state === 'failed' ? ['Preliminary grading failed.', reasonText(job!.reason), 'Score by hand or restart.'].filter(Boolean).join(' ') : null)
  return <div className="grading-workspace__preliminary">
    {message && <p role="status" aria-live="polite">{message}
      {!error && state === 'failed' && job!.reason && <> <code>{job!.reason}</code></>}</p>}
    <button type="button" className="grading-workspace__reload" disabled={busy || active(job)} onClick={onStart}>
      {state === 'failed' ? 'Restart preliminary grading' : state === 'done' ? 'Run preliminary grading again' : 'Start preliminary grading'}</button>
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
