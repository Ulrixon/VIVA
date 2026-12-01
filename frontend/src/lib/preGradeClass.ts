import { ApiClientError } from './authenticatedApiClient'
import type { SubmissionWorkspaceApi } from './submissionWorkspaceApi'

export type PreGradeApi = Required<Pick<SubmissionWorkspaceApi, 'startGrading' | 'gradingStatus'>>
export interface PreGradeCounts { started: number; skipped: number; notReady: number; failed: number }

export function preGradeSummary({ started, skipped, notReady, failed }: PreGradeCounts): string {
  return [`Queued ${started} for AI grading.`,
    skipped && `Skipped ${skipped} already graded or waiting.`,
    notReady && `${notReady} not ready (no transcript or rubric yet).`,
    failed && `${failed} could not be started; try again later.`].filter(Boolean).join(' ')
}

/**
 * Task 19.1: queue preliminary AI grading for every listed submission that has no job or a failed one.
 * Done jobs are skipped because starting them again re-grades (viva_grading_start), and queued or
 * running ones are already waiting. One request at a time; the grading worker then calls ARC one
 * submission at a time, which keeps it within ARC's per-user limit.
 */
export async function preGradeClass(ids: readonly string[], api: PreGradeApi, signal: AbortSignal,
  onProgress?: (done: number) => void): Promise<PreGradeCounts> {
  const counts: PreGradeCounts = { started: 0, skipped: 0, notReady: 0, failed: 0 }
  for (const [index, id] of ids.entries()) {
    signal.throwIfAborted()
    try {
      const job = await api.gradingStatus(id, signal)
      if (job && job.state !== 'failed') counts.skipped++
      else { await api.startGrading(id, signal); counts.started++ }
    } catch (error) {
      if (signal.aborted) throw signal.reason
      // 409: no transcript yet, no rubric, or grades approved (viva_grading_start).
      if (error instanceof ApiClientError && error.status === 409) counts.notReady++
      else counts.failed++
    }
    onProgress?.(index + 1)
  }
  signal.throwIfAborted()
  return counts
}
