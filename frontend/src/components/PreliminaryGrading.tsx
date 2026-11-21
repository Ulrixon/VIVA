import { useEffect, useState } from 'react'
import { ApiClientError } from '../lib/authenticatedApiClient'
import type { GradingJob, SubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'

type GradingApi = Required<Pick<SubmissionWorkspaceApi, 'startGrading' | 'gradingStatus'>>
export interface GradingView { readonly job: GradingJob | null; readonly busy: boolean; readonly error: string | null }

const REASONS: Record<string, string> = {
  arc_timeout: 'ARC took too long to answer.',
  arc_unreachable: 'ARC could not be reached.',
  arc_bad_json: "ARC's reply could not be read.",
  bad_job: 'The grading request was rejected before ARC was called.',
}
function reasonText(reason: string | null): string {
  if (!reason) return ''
  return REASONS[reason] ?? (reason.startsWith('arc_http_') ? 'ARC returned an error.' : '')
}
function errorText(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to use preliminary grading.'
  if (status === 403) return 'You do not have permission to run preliminary grading for this submission.'
  return 'Preliminary grading could not be reached. Check your connection and try again.'
}
const active = (job: GradingJob | null) => job?.state === 'queued' || job?.state === 'running'

/** Task 13.2 slice C: reads the job once, polls only while queued or running, and calls onDone once when this view sees a job finish. */
export function watchGradingJob(submissionId: string, api: GradingApi, onView: (view: GradingView) => void, onDone: () => void,
  pollMs = 5000): { start(): void; dispose(): void } {
  const abort = new AbortController()
  let view: GradingView = { job: null, busy: true, error: null }
  let timer: ReturnType<typeof setTimeout> | undefined
  const publish = (next: GradingView) => { if (!abort.signal.aborted) { view = next; onView(next) } }
  const settle = (job: GradingJob | null) => {
    if (abort.signal.aborted) return
    if (job?.state === 'done' && active(view.job) && view.job?.jobId === job.jobId) onDone()
    publish({ job, busy: false, error: null })
    if (active(job)) timer = setTimeout(read, pollMs)
  }
  const fail = (error: unknown) => { if (!abort.signal.aborted) publish({ job: view.job, busy: false, error: errorText(error) }) }
  function read() { api.gradingStatus(submissionId, abort.signal).then(settle, fail) }
  read()
  return {
    start() {
      if (view.busy || active(view.job) || abort.signal.aborted) return
      clearTimeout(timer)
      publish({ ...view, busy: true, error: null })
      api.startGrading(submissionId, abort.signal).then(settle, fail)
    },
    dispose() { abort.abort(); clearTimeout(timer) },
  }
}

export function PreliminaryGradingBanner({ view, onStart }: { view: GradingView; onStart: () => void }) {
  const { job, busy, error } = view
  const state = job?.state
  const message = error ?? (state === 'queued' ? 'Preliminary grading is queued.'
    : state === 'running' ? 'ARC is grading this submission. This can take up to 3 minutes.'
      : state === 'done' ? 'Preliminary grading finished. Cited evidence was refreshed.'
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
  const [watcher, setWatcher] = useState<ReturnType<typeof watchGradingJob> | null>(null)
  const { startGrading, gradingStatus } = api
  useEffect(() => {
    const next = watchGradingJob(submissionId, { startGrading, gradingStatus }, setView, onDone)
    setWatcher(next)
    return next.dispose
  }, [submissionId, startGrading, gradingStatus, onDone])
  return <PreliminaryGradingBanner view={view} onStart={() => watcher?.start()} />
}
