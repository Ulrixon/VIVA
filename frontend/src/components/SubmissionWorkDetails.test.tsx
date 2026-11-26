import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import SubmissionWorkDetails from './SubmissionWorkDetails'

describe('submitted-work composition', () => {
  it('composes the real player and optional report without a second metadata request during rendering', () => {
    const loadWork = vi.fn(), onWorkLoaded = vi.fn()
    const html = renderToStaticMarkup(<SubmissionWorkDetails submissionId="21" reviewApi={{ loadWork }} onWorkLoaded={onWorkLoaded} />)
    expect(loadWork).not.toHaveBeenCalled(); expect(onWorkLoaded).not.toHaveBeenCalled()
    expect(html).toContain('Student response video'); expect(html).toContain('Written report')
    expect(html).toContain('Loading report information'); expect(html).toContain('Refresh report link')
    expect(html).not.toContain('href='); expect(html).not.toContain('Download PDF report')
  })
  it('adds the transcript panel when the review service offers one', () => {
    const transcript = { load: vi.fn(), swap: vi.fn(), correct: vi.fn() }
    const html = renderToStaticMarkup(<SubmissionWorkDetails submissionId="21" reviewApi={{ loadWork: vi.fn(), transcript }} />)
    expect(html).toContain('Transcript'); expect(html).toContain('Loading transcript'); expect(transcript.load).not.toHaveBeenCalled()
    expect(renderToStaticMarkup(<SubmissionWorkDetails submissionId="21" reviewApi={{ loadWork: vi.fn() }} />)).not.toContain('Loading transcript')
  })
  it('renders a supplied workspace transcript once instead of adding the default reader underneath', () => {
    const transcript = { load: vi.fn(), swap: vi.fn(), correct: vi.fn() }
    const html = renderToStaticMarkup(<SubmissionWorkDetails submissionId="21" reviewApi={{ loadWork: vi.fn(), transcript }}
      panels={{ rubric: <section>Rubric definitions</section>, transcript: <section aria-label="Single transcript">Existing transcript controls</section> }} />)
    expect(html).toContain('Rubric definitions')
    expect(html.match(/aria-label="Single transcript"/g)).toHaveLength(1)
    expect(html).not.toContain('Loading transcript')
    expect(html.match(/data-vjs-player/g)).toHaveLength(1)
    expect(transcript.load).not.toHaveBeenCalled()
  })
})
