import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { preGradeClass } from './preGradeClass'
import type { GradingJob, GradingJobState } from './submissionWorkspaceApi'

const job = (state: GradingJobState): GradingJob => ({ jobId: '9', state, reason: state === 'failed' ? 'arc_timeout' : null })

function api(statuses: Record<string, GradingJob | null | Error>, starts: Record<string, Error> = {}) {
  const log: string[] = []
  return { log, api: {
    gradingStatus: vi.fn(async (id: string) => {
      log.push(`status ${id}`)
      const value = statuses[id]
      if (value instanceof Error) throw value
      return value ?? null
    }),
    startGrading: vi.fn(async (id: string) => {
      log.push(`start ${id}`)
      if (starts[id]) throw starts[id]
      return job('queued')
    }),
  } }
}

describe('preGradeClass (task 19.1)', () => {
  it('starts submissions with no job or a failed job, and never re-grades done or waiting ones', async () => {
    const { api: a } = api({ '1': null, '2': job('failed'), '3': job('done'), '4': job('queued'), '5': job('running') })
    const counts = await preGradeClass(['1', '2', '3', '4', '5'], a, new AbortController().signal)
    expect(counts).toEqual({ started: 2, skipped: 3, notReady: 0, failed: 0 })
    expect(a.startGrading.mock.calls.map(([id]) => id)).toEqual(['1', '2'])
  })

  it('counts a 409 start (no transcript, no rubric, approved) as not ready and keeps going', async () => {
    const { api: a } = api({ '1': null, '2': null }, { '1': new ApiClientError(409, 'Transcript is not ready', 'transcript_not_ready') })
    expect(await preGradeClass(['1', '2'], a, new AbortController().signal)).toEqual({ started: 1, skipped: 0, notReady: 1, failed: 0 })
  })

  it('counts other errors as failed and keeps going', async () => {
    const { api: a } = api({ '1': new ApiClientError(503, 'down'), '2': null }, { '2': new ApiClientError(403, 'no') })
    expect(await preGradeClass(['1', '2', '3'], a, new AbortController().signal)).toEqual({ started: 1, skipped: 0, notReady: 0, failed: 2 })
  })

  it('makes one request at a time and reports progress', async () => {
    const { api: a, log } = api({ '2': job('done') })
    const progress: number[] = []
    await preGradeClass(['1', '2'], a, new AbortController().signal, (done) => progress.push(done))
    expect(log).toEqual(['status 1', 'start 1', 'status 2'])
    expect(progress).toEqual([1, 2])
  })

  it('stops when aborted', async () => {
    const controller = new AbortController()
    const { api: a } = api({})
    a.startGrading.mockImplementation(async () => { controller.abort(); return job('queued') })
    await expect(preGradeClass(['1', '2'], a, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(a.gradingStatus).toHaveBeenCalledTimes(1)
  })
})
