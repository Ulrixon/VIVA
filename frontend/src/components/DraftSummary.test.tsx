import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiClientError } from '../lib/authenticatedApiClient'
import type { GradingJob } from '../lib/submissionWorkspaceApi'
import type { GradingView } from '../lib/preliminaryGrading'
import { summaryErrorText, watchGradingJob } from '../lib/preliminaryGrading'
import { DraftSummaryBanner } from './DraftSummary'

const job = (state: GradingJob['state'], reason: string | null = null): GradingJob => ({ jobId: '7', state, reason })
const banner = (view: GradingView) => renderToStaticMarkup(<DraftSummaryBanner view={view} onStart={() => {}} />)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('draft summary (task 19.2)', () => {
  it('shows each job state and the matching button', () => {
    expect(banner({ job: null, busy: false, error: null })).toContain('>Draft summary<')
    expect(banner({ job: job('queued'), busy: false, error: null })).toContain('queued')
    expect(banner({ job: job('running'), busy: false, error: null })).toContain('ARC is drafting')
    expect(banner({ job: job('done'), busy: false, error: null })).toContain('Review it below')
    const failed = banner({ job: job('failed', 'bad_summary'), busy: false, error: null })
    expect(failed).toContain("ARC&#x27;s summary could not be used.")
    expect(failed).toContain('Draft summary again')
    expect(banner({ job: job('running'), busy: false, error: null })).toContain('disabled')
  })
  it('explains a start the server refused', () => {
    expect(summaryErrorText(new ApiClientError(409, 'x'))).toContain('Score every criterion')
    expect(summaryErrorText(new ApiClientError(403, 'x'))).toContain('permission')
  })
  it('polls with the summary API and reports a finished draft once', async () => {
    const states = [job('queued'), job('running'), job('done')]
    const api = { startGrading: vi.fn().mockResolvedValue(states[0]), gradingStatus: vi.fn().mockResolvedValueOnce(null)
      .mockResolvedValueOnce(states[1]).mockResolvedValue(states[2]) }
    const views: GradingView[] = []
    const onDone = vi.fn()
    const watcher = watchGradingJob('21', api, (view) => views.push(view), onDone, 5000, summaryErrorText)
    await vi.advanceTimersByTimeAsync(0)
    watcher.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(views.at(-1)?.job?.state).toBe('done')
    expect(onDone).toHaveBeenCalledTimes(1)
    api.startGrading.mockRejectedValueOnce(new ApiClientError(409, 'x'))
    watcher.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(views.at(-1)?.error).toContain('Score every criterion')
    watcher.dispose()
  })
})
