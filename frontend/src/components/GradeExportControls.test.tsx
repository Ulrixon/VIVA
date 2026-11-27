import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GradeApprovalPanel from './GradeApprovalPanel'
import GradeExportControls from './GradeExportControls'
import { parseGradeApproval } from '../lib/gradeApproval'

const row = (id: string, status: string) => ({ submission_id: id, student_id: `00000000-0000-4000-8000-0000000000${id}`,
  full_name: `Student ${id}`, email: `s${id}@example.test`, status, scored: 1, score: '4', complete: true })
const state = (approved: boolean) => parseGradeApproval({ exam_id: '504', title: 'Graded oral exam', criteria_count: 1,
  points_possible: '5', rostered: 1, submissions: [row('31', approved ? 'approved' : 'graded')],
  approval: approved ? { approved_at: '2026-11-20T15:04:05Z', approved_by: null } : null }, '504')
const exportApi = () => ({ download: vi.fn() })

describe('grade export controls', () => {
  it('offers both files and explains the Canvas import', () => {
    const api = exportApi()
    const html = renderToStaticMarkup(<GradeExportControls examId="504" api={api} />)
    expect(html).toContain('Export to Canvas'); expect(html).toContain('Grades → Import')
    expect(html).toContain('>Export Canvas CSV</button>'); expect(html).toContain('>Export comments CSV</button>')
    expect(api.download).not.toHaveBeenCalled()
  })

  it('appears in the approval panel only after approval', () => {
    const approval = { read: vi.fn(), approve: vi.fn() }
    const approved = renderToStaticMarkup(<GradeApprovalPanel examId="504" api={approval} exportApi={exportApi()} initial={state(true)} />)
    expect(approved).toContain('Export Canvas CSV')
    const pending = renderToStaticMarkup(<GradeApprovalPanel examId="504" api={approval} exportApi={exportApi()} initial={state(false)} />)
    expect(pending).not.toContain('Export Canvas CSV')
    expect(pending).toContain('Export to Canvas becomes available after you approve the final grades.')
    const noExport = renderToStaticMarkup(<GradeApprovalPanel examId="504" api={approval} initial={state(false)} />)
    expect(noExport).not.toContain('Export to Canvas')
  })
})
