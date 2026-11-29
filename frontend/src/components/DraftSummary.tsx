import { useEffect, useRef, useState } from 'react'
import type { GradingView } from '../lib/preliminaryGrading'
import { active, reasonText, summaryErrorText, watchGradingJob } from '../lib/preliminaryGrading'
import type { SubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'
import './PreliminaryGrading.css'

export type SummaryApi = Required<Pick<SubmissionWorkspaceApi, 'startSummary' | 'summaryStatus'>>

/** Task 19.2: asks ARC for a draft feedback summary; the 19.3 panel below reviews it. */
export function DraftSummaryBanner({ view, onStart }: { view: GradingView; onStart: () => void }) {
  const { job, busy, error } = view
  const state = job?.state
  const message = error ?? (state === 'queued' ? 'The draft summary is queued.'
    : state === 'running' ? 'ARC is drafting a summary from your scores and comments.'
      : state === 'done' ? 'A draft summary is ready. Review it below.'
        : state === 'failed' ? ['The draft summary failed.', reasonText(job!.reason), 'Write the comment yourself or try again.'].filter(Boolean).join(' ') : null)
  return <div className="grading-workspace__preliminary">
    {message && <p role="status" aria-live="polite">{message}</p>}
    <button type="button" className="grading-workspace__reload" disabled={busy || active(job)} onClick={onStart}>
      {state === 'done' || state === 'failed' ? 'Draft summary again' : 'Draft summary'}</button>
  </div>
}

export default function DraftSummary({ submissionId, api, onDone }: { submissionId: string; api: SummaryApi; onDone: () => void }) {
  const [view, setView] = useState<GradingView>({ job: null, busy: true, error: null })
  const watcher = useRef<ReturnType<typeof watchGradingJob> | null>(null)
  const { startSummary, summaryStatus } = api
  useEffect(() => {
    const next = watchGradingJob(submissionId, { startGrading: startSummary, gradingStatus: summaryStatus }, setView, onDone, 5000, summaryErrorText)
    watcher.current = next
    return next.dispose
  }, [submissionId, startSummary, summaryStatus, onDone])
  return <DraftSummaryBanner view={view} onStart={() => watcher.current?.start()} />
}
