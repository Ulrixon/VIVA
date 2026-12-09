import { ApiClientError } from './authenticatedApiClient'
import type { GradingJob, SubmissionWorkspaceApi } from './submissionWorkspaceApi'

export type GradingApi = Required<Pick<SubmissionWorkspaceApi, 'startGrading' | 'gradingStatus'>>
export interface GradingView { readonly job: GradingJob | null; readonly busy: boolean; readonly error: string | null }

const REASONS: Record<string, string> = {
  arc_timeout: 'ARC took too long to answer.',
  arc_unreachable: 'ARC could not be reached.',
  arc_bad_json: "ARC's reply could not be read.",
  bad_job: 'The grading request was rejected before ARC was called.',
  // Set by the API (task 13.2 slice B, schema section 29).
  gave_up: 'Grading stopped after 3 tries.',
  not_gradable: 'The submission changed or its grades were approved.',
  prompt_too_large: 'This exam is too long for preliminary grading.',
  invalid_suggestions: "ARC's suggestions did not match the transcript.",
  // check_reply (task 13.1): ARC answered, but its reply was not usable.
  truncated: "ARC's reply was cut off.",
  invalid_json: "ARC's reply could not be read.",
  invalid_shape: "ARC's reply could not be read.",
  criteria_mismatch: "ARC's reply did not cover the rubric.",
  illegal_score: 'ARC gave a score outside the rubric.',
  bad_citations: "ARC's evidence could not be read.",
  bad_rationale: "ARC's explanation could not be read.",
  // Draft summaries (task 19.2).
  bad_summary: "ARC's summary could not be used.",
  not_scored: 'A criterion has no score.',
}
export function reasonText(reason: string | null): string {
  if (!reason) return ''
  // hasOwn: a code such as `constructor` must not read Object.prototype.
  if (Object.hasOwn(REASONS, reason)) return REASONS[reason]
  return reason.startsWith('arc_http_') ? 'ARC returned an error.' : ''
}
function errorText(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to use preliminary grading.'
  if (status === 403) return 'You do not have permission to run preliminary grading for this submission.'
  if (status === 409) return "Preliminary grading can't start yet: the transcript or rubric isn't ready, or grades are approved."
  return 'Preliminary grading could not be reached. Check your connection and try again.'
}
/** Task 19.2: the same statuses, worded for a draft summary. */
export function summaryErrorText(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to draft a summary.'
  if (status === 403) return 'You do not have permission to draft a summary for this submission.'
  if (status === 409) return "A summary can't be drafted yet: Score every criterion first, and grades must not be approved."
  return 'The draft summary service could not be reached. Check your connection and try again.'
}
/** Both methods, or null so the controls stay hidden (the real client until slice B adds the routes). */
export function gradingApi(api: SubmissionWorkspaceApi): GradingApi | null {
  const { startGrading, gradingStatus } = api
  return startGrading && gradingStatus ? { startGrading, gradingStatus } : null
}
export const active = (job: GradingJob | null) => job?.state === 'queued' || job?.state === 'running'

/** Task 13.2 slice C: reads the job once, polls only while queued or running, and calls onDone once when this view sees a job finish. */
export function watchGradingJob(submissionId: string, api: GradingApi, onView: (view: GradingView) => void, onDone: () => void,
  pollMs = 5000, describe: (error: unknown) => string = errorText): { start(): void; dispose(): void } {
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
  const fail = (error: unknown) => { if (!abort.signal.aborted) publish({ job: view.job, busy: false, error: describe(error) }) }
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
