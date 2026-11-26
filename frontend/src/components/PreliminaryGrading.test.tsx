import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiClientError } from '../lib/authenticatedApiClient'
import { createMockSubmissionReviewApi } from '../lib/submissionReviewApi'
import type { GradingView } from '../lib/preliminaryGrading'
import { gradingApi, watchGradingJob } from '../lib/preliminaryGrading'
import { PreliminaryGradingBanner } from './PreliminaryGrading'
import { createSubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'

const actor = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const POLL = 5000

function setup(submissionId = '23') {
  const demo = createMockSubmissionReviewApi(actor, { delayMs: 0 })
  const api = { startGrading: vi.fn(demo.workspace.startGrading!), gradingStatus: vi.fn(demo.workspace.gradingStatus!) }
  const views: GradingView[] = []
  const onDone = vi.fn()
  const watcher = watchGradingJob(submissionId, api, (view) => views.push(view), onDone, POLL)
  return { demo, api, views, onDone, watcher, last: () => views.at(-1)! }
}
const flush = () => vi.advanceTimersByTimeAsync(0)
const banner = (view: GradingView) => renderToStaticMarkup(<PreliminaryGradingBanner view={view} onStart={() => {}} />)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('preliminary grading watcher (task 13.2 slice C)', () => {
  it('reads the status on open, and start shows the queued job', async () => {
    const { watcher, last, api } = setup()
    await flush()
    expect(last()).toEqual({ job: null, busy: false, error: null })
    watcher.start()
    expect(last().busy).toBe(true)
    await flush()
    expect(last()).toMatchObject({ job: { state: 'queued', reason: null }, busy: false, error: null })
    expect(api.startGrading).toHaveBeenCalledTimes(1)
    watcher.dispose()
  })
  it('polls until done, calls onDone once, then stops polling', async () => {
    const { watcher, last, api, onDone } = setup()
    await flush(); watcher.start(); await flush()
    await vi.advanceTimersByTimeAsync(POLL)
    expect(last().job?.state).toBe('running')
    expect(onDone).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(POLL)
    expect(last().job?.state).toBe('done')
    expect(onDone).toHaveBeenCalledTimes(1)
    const reads = api.gradingStatus.mock.calls.length
    await vi.advanceTimersByTimeAsync(POLL * 4)
    expect(api.gradingStatus).toHaveBeenCalledTimes(reads)
    expect(onDone).toHaveBeenCalledTimes(1)
    watcher.dispose()
  })
  it('does not refresh evidence for a job that was already done when the workspace opened', async () => {
    const first = setup()
    await flush(); first.watcher.start(); await flush()
    await vi.advanceTimersByTimeAsync(POLL * 2)
    first.watcher.dispose()
    const onDone = vi.fn()
    const views: GradingView[] = []
    const again = watchGradingJob('23', first.api, (view) => views.push(view), onDone, POLL)
    await flush()
    expect(views.at(-1)?.job?.state).toBe('done')
    expect(onDone).not.toHaveBeenCalled()
    again.dispose()
  })
  it('shows a failed job with its reason and allows a restart that creates a new job', async () => {
    const { watcher, last, api } = setup('24')
    await flush(); watcher.start(); await flush()
    await vi.advanceTimersByTimeAsync(POLL * 2)
    const failed = last()
    expect(failed.job).toMatchObject({ state: 'failed', reason: 'arc_timeout' })
    const html = banner(failed)
    expect(html).toContain('ARC took too long to answer.')
    expect(html).toContain('arc_timeout')
    expect(html).toContain('Restart preliminary grading')
    watcher.start(); await flush()
    expect(last().job).toMatchObject({ state: 'queued', reason: null })
    expect(last().job?.jobId).not.toBe(failed.job?.jobId)
    expect(api.startGrading).toHaveBeenCalledTimes(2)
    watcher.dispose()
  })
  it('stops polling and publishes nothing after dispose (unmount)', async () => {
    const { watcher, views, api } = setup()
    await flush(); watcher.start(); await flush()
    const reads = api.gradingStatus.mock.calls.length
    const published = views.length
    watcher.dispose()
    await vi.advanceTimersByTimeAsync(POLL * 4)
    expect(api.gradingStatus).toHaveBeenCalledTimes(reads)
    expect(views).toHaveLength(published)
  })
  it('ignores a status reply that arrives after a submission change', async () => {
    let release: (value: null) => void = () => {}
    const gradingStatus = vi.fn((_id: string, signal?: AbortSignal) => new Promise<null>((resolve) => { release = resolve; void signal }))
    const views: GradingView[] = []
    const old = watchGradingJob('23', { startGrading: vi.fn(), gradingStatus }, (view) => views.push(view), vi.fn(), POLL)
    expect(gradingStatus.mock.calls[0][1]?.aborted).toBe(false)
    old.dispose()
    expect(gradingStatus.mock.calls[0][1]?.aborted).toBe(true)
    const published = views.length
    release(null); await flush()
    expect(views).toHaveLength(published)
    const next = setup('21')
    await flush()
    expect(next.api.gradingStatus).toHaveBeenCalledWith('21', expect.any(AbortSignal))
    next.watcher.dispose()
  })
  it('a second start while one is pending or queued does not create a second job', async () => {
    const { watcher, last, api } = setup()
    await flush()
    watcher.start(); watcher.start()
    await flush()
    const job = last().job
    watcher.start(); await flush()
    expect(api.startGrading).toHaveBeenCalledTimes(1)
    expect(last().job).toEqual(job)
    watcher.dispose()
  })
  it('stops polling on a status error and lets the grader try again', async () => {
    const startGrading = vi.fn(async () => ({ jobId: '1', state: 'queued' as const, reason: null }))
    const gradingStatus = vi.fn().mockResolvedValueOnce(null).mockRejectedValue(new ApiClientError(503, 'down'))
    const views: GradingView[] = []
    const watcher = watchGradingJob('23', { startGrading, gradingStatus }, (view) => views.push(view), vi.fn(), POLL)
    await flush(); watcher.start(); await flush()
    await vi.advanceTimersByTimeAsync(POLL)
    expect(views.at(-1)?.error).toMatch(/could not/i)
    await vi.advanceTimersByTimeAsync(POLL * 4)
    expect(gradingStatus).toHaveBeenCalledTimes(2)
    expect(banner(views.at(-1)!)).toContain('Start preliminary grading')
    watcher.dispose()
  })
  it('explains a permission refusal', async () => {
    const gradingStatus = vi.fn().mockRejectedValue(new ApiClientError(403, 'no'))
    const views: GradingView[] = []
    const watcher = watchGradingJob('23', { startGrading: vi.fn(), gradingStatus }, (view) => views.push(view), vi.fn(), POLL)
    await flush()
    expect(views.at(-1)?.error).toMatch(/permission/i)
    watcher.dispose()
  })
  it('explains a refused start (transcript or rubric not ready, or grades approved) instead of blaming the connection', async () => {
    const startGrading = vi.fn().mockRejectedValue(new ApiClientError(409, 'Transcript is not ready'))
    const views: GradingView[] = []
    const watcher = watchGradingJob('23', { startGrading, gradingStatus: vi.fn().mockResolvedValue(null) }, (view) => views.push(view), vi.fn(), POLL)
    await flush()
    watcher.start()
    await flush()
    expect(views.at(-1)?.error).toBe("Preliminary grading can't start yet: the transcript or rubric isn't ready, or grades are approved.")
    watcher.dispose()
  })
})

describe('preliminary grading banner', () => {
  it('says the worker may be down when a job has waited in the queue for over 5 minutes', () => {
    const now = Date.parse('2026-11-22T12:00:00Z')
    const waited = (minutes: number) => renderToStaticMarkup(<PreliminaryGradingBanner now={now} onStart={() => {}}
      view={{ job: { jobId: '7001', state: 'queued', reason: null, requestedAt: new Date(now - minutes * 60000).toISOString() }, busy: false, error: null }} />)
    expect(waited(6)).toContain('Still waiting for the grading worker. If this lasts, tell the course staff.')
    expect(waited(4)).not.toContain('Still waiting')
  })
  const job = (state: 'queued' | 'running' | 'done' | 'failed', reason: string | null = null) => ({ job: { jobId: '7001', state, reason }, busy: false, error: null })
  it('offers the start button when no job exists', () => {
    const html = banner({ job: null, busy: false, error: null })
    expect(html).toContain('Start preliminary grading')
    expect(html).not.toContain('disabled')
  })
  it('disables the button while queued or running and announces the state', () => {
    for (const [state, text] of [['queued', 'queued'], ['running', 'ARC is grading']] as const) {
      const html = banner(job(state))
      expect(html).toContain(text)
      expect(html).toContain('disabled')
      expect(html).toContain('role="status"')
    }
  })
  it('offers to grade again when done (re-grade) and shows no per-criterion scores', () => {
    const html = banner(job('done'))
    expect(html).toContain('Preliminary grading finished.</p>')
    expect(html).toMatch(/<button[^>]*>Run preliminary grading again<\/button>/)
    expect(html).not.toContain('disabled')
    expect(html).not.toMatch(/points|score of/i)
  })
  it('explains the reason codes the API sets (task 13.2 slice B)', () => {
    expect(banner(job('failed', 'not_gradable'))).toContain('The submission changed or its grades were approved.')
    expect(banner(job('failed', 'truncated'))).toContain("ARC&#x27;s reply was cut off.")
    expect(banner(job('failed', 'arc_http_502'))).toContain('ARC returned an error.')
  })
  it('does not read a reason text from Object.prototype', () => {
    expect(banner(job('failed', 'constructor'))).not.toContain('function')
  })
  it('shows an unknown reason code as-is', () => {
    const html = banner(job('failed', 'citation_unsupported'))
    expect(html).toContain('citation_unsupported')
    expect(html).toContain('Restart preliminary grading')
  })
})

describe('mounting in the grading workspace', () => {
  it('is shown with the real client once it can write (task 13.2 slice B)', () => {
    const real = createSubmissionWorkspaceApi({ get: vi.fn(), post200: vi.fn() })
    expect(gradingApi(real)).toEqual({ startGrading: real.startGrading, gradingStatus: real.gradingStatus })
  })
  it('is hidden when the workspace API lacks either method', () => {
    expect(gradingApi(createSubmissionWorkspaceApi({ get: vi.fn() }))).toBeNull()
    expect(gradingApi({ load: vi.fn(), gradingStatus: vi.fn() })).toBeNull()
    expect(gradingApi({ load: vi.fn(), startGrading: vi.fn() })).toBeNull()
  })
  it('is shown with the demo client, which has both methods', () => {
    const demo = createMockSubmissionReviewApi(actor, { delayMs: 0 })
    expect(gradingApi(demo.workspace)).toEqual({ startGrading: demo.workspace.startGrading, gradingStatus: demo.workspace.gradingStatus })
  })
})
