import { ApiClientError } from './authenticatedApiClient'
import type { GradingJob, SubmissionWorkspaceApi } from './submissionWorkspaceApi'

export type GradingApi = Required<Pick<SubmissionWorkspaceApi, 'startGrading' | 'gradingStatus'>>
export interface GradingView { readonly job: GradingJob | null; readonly busy: boolean; readonly error: string | null }

const REASONS: Record<string, string> = {
  arc_timeout: 'ARC took too long to answer.',
  arc_unreachable: 'ARC could not be reached.',
  arc_bad_json: "ARC's reply could not be read.",
  bad_job: 'The grading request was rejected before ARC was called.',
}
export function reasonText(reason: string | null): string {
  if (!reason) return ''
  return REASONS[reason] ?? (reason.startsWith('arc_http_') ? 'ARC returned an error.' : '')
}
function errorText(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to use preliminary grading.'
  if (status === 403) return 'You do not have permission to run preliminary grading for this submission.'
  return 'Preliminary grading could not be reached. Check your connection and try again.'
}
/** Both methods, or null so the controls stay hidden (the real client until slice B adds the routes). */
export function gradingApi(api: SubmissionWorkspaceApi): GradingApi | null {
  const { startGrading, gradingStatus } = api
  return startGrading && gradingStatus ? { startGrading, gradingStatus } : null
}
export const active = (job: GradingJob | null) => job?.state === 'queued' || job?.state === 'running'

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
