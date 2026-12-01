import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import PreGradeClassPanel from './PreGradeClassPanel'
import { preGradeSummary } from '../lib/preGradeClass'

const api = () => ({ gradingStatus: vi.fn(), startGrading: vi.fn() })

describe('Pre-grade class panel (task 19.1)', () => {
  it('offers the button with the submission count and the ARC pace, without requesting anything', () => {
    const a = api()
    const html = renderToStaticMarkup(<PreGradeClassPanel submissionIds={['1', '2', '3']} api={a} />)
    expect(html).toContain('>Pre-grade class</button>')
    expect(html).toContain('3 submissions')
    expect(html).toContain('one submission at a time')
    expect(a.gradingStatus).not.toHaveBeenCalled()
  })

  it('disables the button when there is nothing to pre-grade', () => {
    const html = renderToStaticMarkup(<PreGradeClassPanel submissionIds={[]} api={api()} />)
    expect(html).toContain('disabled="">Pre-grade class</button>')
    expect(html).toContain('No submissions to pre-grade yet.')
  })

  it('summarizes a run, leaving out zero counts', () => {
    expect(preGradeSummary({ started: 8, skipped: 2, notReady: 1, failed: 0 }))
      .toBe('Queued 8 for AI grading. Skipped 2 already graded or waiting. 1 not ready (no transcript or rubric yet).')
    expect(preGradeSummary({ started: 0, skipped: 0, notReady: 0, failed: 1 }))
      .toBe('Queued 0 for AI grading. 1 could not be started; try again later.')
  })
})
