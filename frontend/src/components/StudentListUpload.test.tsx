import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import StudentListUpload from './StudentListUpload'
import type { StudentListUploadProps } from './StudentListUpload'

const props: StudentListUploadProps = {
  examId: '9007199254740993',
  roster: [
    { email: 'synthetic.existing@vt.edu', full_name: 'Synthetic existing', status: 'active' },
    { email: 'synthetic.invited@vt.edu', full_name: null, status: 'invited' },
  ],
  rosterStatus: 'ready',
  api: { upload: vi.fn() },
  onUploaded: vi.fn(),
}
const render = (overrides: Partial<StudentListUploadProps> = {}) => renderToStaticMarkup(createElement(StudentListUpload, { ...props, ...overrides }))

describe('StudentListUpload initial accessible rendering', () => {
  it('labels the reviewed format, ignored optional metadata and explicit confirmation', () => {
    const html = render()
    expect(html).toContain('Student list upload')
    expect(html).not.toContain('Provisional mock contract')
    expect(html).toContain('accepted but not stored')
    expect(html).toContain('save eligible rows and reject others')
    expect(html).toContain('Required column: <code>email</code>')
    expect(html).toContain('type="file"')
    expect(html).toContain('accept=".csv,text/csv"')
    expect(html).toContain('Confirm student list')
    expect(html).toMatch(/class="student-list-upload__confirm" disabled/)
  })
  it('keeps the real saved roster visible independently from a draft', () => {
    const html = render()
    expect(html).toContain('Current roster')
    expect(html).toContain('synthetic.existing@vt.edu')
    expect(html).toContain('synthetic.invited@vt.edu')
    expect(html).toContain('Pending signup')
    expect(html).toContain('unchanged until a confirmed import')
    expect(html).not.toContain('Import preview')
  })
  it.each(['loading', 'error'] as const)('retains old roster while %s and prevents import', (rosterStatus) => {
    const html = render({ rosterStatus })
    expect(html).toContain('synthetic.existing@vt.edu')
    expect(html).toContain('Previously loaded students remain visible')
    expect(html).toMatch(/type="file"[^>]*disabled/)
    expect(html).toMatch(/class="student-list-upload__confirm" disabled/)
  })
  it.each([null, '', '0', '01', '9223372036854775808'])('requires a valid saved exam %s', (examId) => {
    const html = render({ examId })
    expect(html).toContain('Save or select an exam')
    expect(html).toMatch(/type="file"[^>]*disabled/)
    expect(html).toContain('synthetic.existing@vt.edu')
  })
  it('has no nested Builder form and never treats Confirm as a whole-form submit', () => {
    const html = render()
    expect(html).not.toContain('<form')
    expect(html).toMatch(/type="button" class="student-list-upload__confirm"/)
    expect(html).toContain('PUT /UpdateStudentList')
  })
  it('does not call the parser, API or parent update during rendering', () => {
    const upload = vi.fn()
    const parseFile = vi.fn()
    const onUploaded = vi.fn()
    render({ api: { upload }, parseFile, onUploaded })
    expect(upload).not.toHaveBeenCalled()
    expect(parseFile).not.toHaveBeenCalled()
    expect(onUploaded).not.toHaveBeenCalled()
  })
  it('does not pretend an unconfigured API can save a roster', () => {
    expect(render({ api: null })).toContain('student-list API is not configured')
    expect(render({ api: null })).toMatch(/class="student-list-upload__confirm" disabled/)
  })
  it('escapes roster names and does not execute imported markup', () => {
    const html = render({ roster: [{ email: 'synthetic@vt.edu', full_name: '<script>bad()</script>', status: 'active' }] })
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;')
    expect(html).not.toContain('<script>')
  })
  it('distinguishes a loaded-empty roster from an unavailable roster', () => {
    expect(render({ roster: [] })).toContain('No students are currently rostered.')
    expect(render({ roster: [], rosterStatus: 'loading' })).toContain('roster is not available yet')
  })
  it('keeps a parent-owned unknown-outcome gate locked without hiding existing roster rows', () => {
    const html = render({ uncertain: true, reconciliationKey: 'last-read-before-write' })
    expect(html).toContain('synthetic.existing@vt.edu')
    expect(html).toContain('Importing again is disabled')
    expect(html).toMatch(/type="file"[^>]*disabled/)
  })
})
