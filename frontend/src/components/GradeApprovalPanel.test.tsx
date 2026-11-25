import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GradeApprovalPanel, { GradeApprovalSummary } from './GradeApprovalPanel'
import { parseGradeApproval } from '../lib/gradeApproval'

const EXAM = '501'
const row = (id: string, name: string | null, extra: Record<string, unknown> = {}) => ({ submission_id: id,
  student_id: `00000000-0000-4000-8000-0000000000${id}`, full_name: name, email: `s${id}@example.test`, status: 'graded',
  scored: 2, score: '12', complete: true, ...extra })
const state = (submissions: unknown[], extra: Record<string, unknown> = {}) => parseGradeApproval({ exam_id: EXAM, title: 'Algorithms oral exam',
  criteria_count: 2, points_possible: '15', rostered: 4, approval: null, submissions, ...extra }, EXAM)
const api = () => ({ read: vi.fn(), approve: vi.fn() })
const summary = (value: ReturnType<typeof state>, confirming = false) => renderToStaticMarkup(<GradeApprovalSummary state={value} prefix="t"
  disabled={false} confirming={confirming} busy={false} cancelRef={{ current: null }} onAsk={vi.fn()} onCancel={vi.fn()}
  onConfirm={vi.fn()} onReload={vi.fn()} onReview={vi.fn()} />)

describe('grade approval panel', () => {
  it('shows loading without requesting during server rendering', () => {
    const a = api()
    const html = renderToStaticMarkup(<GradeApprovalPanel examId={EXAM} api={a} />)
    expect(html).toContain('Final grades'); expect(html).toContain('Loading final grades')
    expect(html).not.toContain('Approve final grades'); expect(a.read).not.toHaveBeenCalled()
  })

  it('lists unfinished grading and keeps Approve disabled', () => {
    const html = renderToStaticMarkup(<GradeApprovalPanel examId={EXAM} api={api()} onReview={vi.fn()} initial={state([
      row('21', 'Ada'), row('22', 'Ben', { status: 'ready_for_grading', scored: 1, score: '7', complete: false }),
      row('23', null, { status: 'transcribing', scored: 0, score: null, complete: false }),
    ])} />)
    expect(html).toContain('Not approved')
    expect(html).toContain('<strong>1 of 3 submissions</strong> fully scored on 2 criteria')
    expect(html).toContain('1 rostered student without a submission')
    expect(html).toContain('<strong>Ben</strong> · Ready for review · 1 of 2 criteria scored')
    expect(html).toContain('<strong>s23@example.test</strong> · Transcribing · not scored yet')
    expect(html).toContain('aria-label="Grade submission for Ben"')
    expect(html).not.toContain('Grade submission for Ada')
    expect(html).toMatch(/<button type="button" class="grade-approval__primary" disabled="">Approve final grades…<\/button>/)
    expect(html).toContain('7 / 15 (incomplete)'); expect(html).toContain('—')
  })

  it('enables Approve when every submission is complete', () => {
    const html = summary(state([row('21', 'Ada'), row('22', 'Ben')]))
    expect(html).toMatch(/<button type="button" class="grade-approval__primary">Approve final grades…<\/button>/)
    expect(html).not.toContain('Still to finish')
    expect(html).toContain('Scores so far (2)'); expect(html).toContain('12 / 15')
  })

  it('asks before approving and says what approval locks', () => {
    const html = summary(state([row('21', 'Ada'), row('22', 'Ben')]), true)
    expect(html).toContain('Approve final grades for 2 students in Algorithms oral exam?')
    expect(html).toContain('no grader can change a score afterwards')
    expect(html).toContain('Students can no longer submit or replace their work.')
    expect(html).toContain('2 rostered students without a submission will get no grade.')
    expect(html).toContain('>Cancel</button>'); expect(html).toContain('>Approve final grades</button>')
  })

  it('explains an exam with nothing to approve', () => {
    expect(summary(state([]))).toContain('No student has submitted yet')
    expect(summary(state([row('21', 'Ada', { scored: 0, score: '0', complete: false })], { criteria_count: 0, points_possible: '0' })))
      .toContain('This exam has no rubric yet')
  })

  it('shows the approved result with who approved and the final scores', () => {
    const html = renderToStaticMarkup(<GradeApprovalPanel examId={EXAM} api={api()} initial={state([
      row('21', 'Ada', { status: 'approved' }), row('22', 'Ben', { status: 'approved', score: '15' }),
    ], { approval: { approved_at: '2026-11-20T15:04:05Z', approved_by: { full_name: 'Demo Instructor', email: 'i@example.test' } } })} />)
    expect(html).toContain('grade-approval__badge--approved">Approved')
    expect(html).toContain('by Demo Instructor. 2 students received a final grade')
    expect(html).toContain('2 rostered students did not submit and have no grade.')
    expect(html).toContain('<details class="grade-approval__scores" open="">')
    expect(html).toContain('Final scores (2)'); expect(html).toContain('15 / 15')
    expect(html).not.toContain('Approve final grades')
  })
})
