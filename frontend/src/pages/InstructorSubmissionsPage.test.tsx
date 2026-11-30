import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import InstructorSubmissionsPage, { InstructorSubmissionsList } from './InstructorSubmissionsPage'
import { unavailableSubmissionReviewApi } from '../lib/submissionReviewLiveApi'
import type { ReviewListState } from './InstructorSubmissionsPage'
import type { SubmissionReviewFilter, SubmissionReviewRow } from '../lib/submissionReview'

const rows: readonly SubmissionReviewRow[] = [
  { studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', fullName: 'Synthetic Amber', email: 'synthetic.amber@vt.edu',
    submission: { submissionId: '21', studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', status: 'ready_for_grading', errorMessage: null, uploadedAt: '2026-11-02T12:00:00Z', durationMs: 24000, hasReport: true } },
  { studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', fullName: 'Synthetic Blake', email: 'synthetic.blake@vt.edu', submission: null },
]
function render(state: ReviewListState, filter: SubmissionReviewFilter = 'all', search = '', disabled = false) {
  return renderToStaticMarkup(<InstructorSubmissionsList state={state} filter={filter} search={search} disabled={disabled}
    onFilterChange={vi.fn()} onSearchChange={vi.fn()} onReview={vi.fn()} onRetry={vi.fn()} />)
}

describe('instructor submission overview states', () => {
  it('shows pending invites as a count only, and hides it when there are none', () => {
    const html = render({ status: 'ready', rows, invited: 3 })
    expect(html).toContain('Invited, not signed up')
    expect(html).toMatch(/Invited, not signed up<\/dt><dd>3<\/dd>/)
    expect(render({ status: 'ready', rows, invited: 0 })).not.toContain('Invited, not signed up')
    expect(render({ status: 'ready', rows })).not.toContain('Invited, not signed up')
  })
  it('shows loading without prematurely labelling students as missing', () => {
    const html = render({ status: 'loading' })
    expect(html).toContain('Loading students and submissions')
    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('Not submitted')
    expect(html).not.toContain('Submission summary')
  })
  it('shows useful retry and explicitly refuses to infer missing work after a failed read', () => {
    const html = render({ status: 'error' })
    expect(html).toContain('role="alert"')
    expect(html).toContain('We cannot determine who has not submitted')
    expect(html).toContain('Retry submissions')
    expect(html).not.toContain('Submission summary')
    expect(html).not.toContain('Awaiting submission')
  })
  it('shows submitted and non-submitted roster students together, only offering review for real records', () => {
    const html = render({ status: 'ready', rows })
    expect(html).toContain('Synthetic Amber')
    expect(html).toContain('Synthetic Blake')
    expect(html).toContain('Ready for review')
    expect(html).toContain('Not submitted')
    expect(html).toContain('PDF attached')
    expect(html).toContain('Grade submission<span class="sr-only"> for Synthetic Amber')
    expect(html).not.toContain('for Synthetic Blake</span>')
    expect(html).toContain('Awaiting submission')
    expect(html).toContain('Showing 2 of 2 students')
    expect(html).toMatch(/datetime="2026-11-02T12:00:00Z"/i)
  })
  it('filters unsubmitted rows without leaving a fake review button', () => {
    const html = render({ status: 'ready', rows }, 'not-submitted')
    expect(html).toContain('Synthetic Blake')
    expect(html).not.toContain('Synthetic Amber')
    expect(html).not.toContain('Grade submission')
    expect(html).toContain('Showing 1 of 2 students')
  })
  it('shows a clear no-match result without claiming the roster is empty', () => {
    const html = render({ status: 'ready', rows }, 'all', 'nobody')
    expect(html).toContain('No students match these filters')
    expect(html).not.toContain('No students on this exam roster')
  })
  it('shows a successful empty roster separately from failures', () => {
    const html = render({ status: 'ready', rows: [] })
    expect(html).toContain('No students on this exam roster')
    expect(html).not.toContain('Unable to load')
    expect(html).not.toContain('Retry submissions')
  })
  it('keeps processing failures as received work that instructors can inspect', () => {
    const html = render({ status: 'ready', rows: [{ ...rows[0], submission: { ...rows[0].submission!, status: 'error', hasReport: false } }] })
    expect(html).toContain('Processing failed')
    expect(html).toContain('No report attached')
    expect(html).toContain('Grade submission')
  })
  it('labels approved submissions as view-only in the roster', () => {
    const html = render({ status: 'ready', rows: [{ ...rows[0], submission: { ...rows[0].submission!, status: 'approved' } }] })
    expect(html).toContain('View approved work<span class="sr-only"> for Synthetic Amber')
    expect(html).not.toContain('Grade submission')
  })
  it('shows the processing failure reason when the API supplies one', () => {
    const html = render({ status: 'ready', rows: [{ ...rows[0], submission: { ...rows[0].submission!, status: 'error', errorMessage: 'Transcription failed' } }] })
    expect(html).toContain('Transcription failed')
  })
  it('offers each submission status with its count alongside the roster groups', () => {
    const html = render({ status: 'ready', rows })
    for (const label of ['All students', 'Submitted', 'Not submitted', 'Needs attention']) expect(html).toContain(`>${label}</option>`)
    expect(html).toContain('<optgroup label="By status">')
    expect(html).toContain('>Ready for review (1)</option>')
    expect(html).toContain('>Transcribing (0)</option>')
    expect(html).toContain('>Processing failed (0)</option>')
  })
  it('filters by one exact status', () => {
    const html = render({ status: 'ready', rows }, 'ready_for_grading')
    expect(html).toContain('Synthetic Amber')
    expect(html).not.toContain('Synthetic Blake')
    expect(html).toContain('Showing 1 of 2 students')
    expect(render({ status: 'ready', rows }, 'graded')).toContain('No students match these filters')
  })
  it('respects the existing instructor operation lock', () => {
    const html = render({ status: 'ready', rows }, 'all', '', true)
    expect(html).toMatch(/<button[^>]*disabled="">Grade submission<span class="sr-only"> for Synthetic Amber/)
  })
  it('escapes student labels rather than executing their content', () => {
    const html = render({ status: 'ready', rows: [{ ...rows[1], fullName: '<script>synthetic()</script>' }] })
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })
})

describe('grader base path', () => {
  const page = (basePath?: '/instructor/submissions' | '/grader/submissions') => renderToStaticMarkup(<MemoryRouter>
    <InstructorSubmissionsPage actorId="11111111-1111-4111-8111-111111111111" submissionId="21" basePath={basePath}
      api={unavailableSubmissionReviewApi(true)} workspaceApi={null} />
  </MemoryRouter>)

  it('keeps a TA\'s links under /grader/submissions', () => {
    const html = page('/grader/submissions')
    expect(html).toContain('Grader workspace')
    expect(html).toContain('href="/grader/submissions"')
    expect(html).not.toContain('/instructor/submissions')
  })

  it('defaults to the instructor path', () => {
    const html = page()
    expect(html).toContain('Instructor workspace')
    expect(html).toContain('href="/instructor/submissions"')
  })
})

describe('cited evidence on the real grading page', () => {
  it('reads citations from the workspace API instead of showing them as unavailable', () => {
    const workspaceApi = { load: vi.fn(() => new Promise<never>(() => {})) }
    const html = renderToStaticMarkup(<MemoryRouter>
      <InstructorSubmissionsPage actorId="11111111-1111-4111-8111-111111111111" submissionId="21"
        api={unavailableSubmissionReviewApi(false)} workspaceApi={workspaceApi} />
    </MemoryRouter>)
    expect(html).not.toContain('Cited evidence is currently unavailable.')
  })
})
