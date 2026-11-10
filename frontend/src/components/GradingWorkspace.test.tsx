import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GradingWorkspace from './GradingWorkspace'

describe('grading workspace composition', () => {
  it('shows three loading regions without loading media before grading authorization succeeds', () => {
    const load = vi.fn(), loadWork = vi.fn()
    const html = renderToStaticMarkup(<GradingWorkspace submissionId="21" workspaceApi={{ load }} reviewApi={{ loadWork }} />)
    expect(html).toContain('Rubric'); expect(html).toContain('Student response video'); expect(html).toContain('Transcript')
    expect(html).toContain('Checking submission access')
    expect(html).not.toContain('data-vjs-player')
    expect(load).not.toHaveBeenCalled(); expect(loadWork).not.toHaveBeenCalled()
  })
})
