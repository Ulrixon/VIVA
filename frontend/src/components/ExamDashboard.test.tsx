import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ExamDashboard from './ExamDashboard'
import { parseExamStatistics } from '../lib/examStatistics'
import { NOTHING_GRADED, REPLY } from '../lib/examStatistics.fixtures'

const render = (reply: unknown = REPLY, onOpen = vi.fn()) =>
  renderToStaticMarkup(<ExamDashboard examId="17" api={{ read: vi.fn() }} onOpen={onOpen} initial={parseExamStatistics(reply, '17')} />)

describe('class dashboard (task 17.3)', () => {
  it('shows loading without requesting during server rendering', () => {
    const api = { read: vi.fn() }
    const html = renderToStaticMarkup(<ExamDashboard examId="17" api={api} />)
    expect(html).toContain('Loading class statistics'); expect(api.read).not.toHaveBeenCalled()
  })

  it('shows the summary cards', () => {
    const html = render()
    expect(html).toContain('<h2 id=')
    expect(html).toContain('Oral exam 1'); expect(html).toContain('Grades not approved')
    expect(html).toContain('<strong>2 of 4</strong><span>4 submissions from 5 rostered students</span>')
    expect(html).toContain('<strong>13.5 / 15</strong><span>90%</span>')
    expect(html).toContain('<strong>13.5</strong><span>12–15, standard deviation 1.5</span>')
    expect(html).toContain('<strong>55 s</strong><span>Mean per graded submission (2 submissions timed)</span>')
    expect(html).toContain('<strong>2 of 4</strong><span>scores started from an AI suggestion: 1 accepted, 1 overridden, 0 annotated; mean change 0.5 points</span>')
  })

  it('draws both charts with text alternatives', () => {
    const html = render()
    expect(html).toContain('Score distribution')
    expect(html.match(/class="exam-dashboard__bar" style="height:(\d+)%"/g)).toEqual([
      ...Array(8).fill('class="exam-dashboard__bar" style="height:0%"'),
      'class="exam-dashboard__bar" style="height:100%"', 'class="exam-dashboard__bar" style="height:100%"'])
    expect(html).toContain('<th scope="row">80–90%</th><td>1</td>')
    expect(html).toContain('Average per criterion')
    expect(html).toContain('<span>1. Content</span><strong>9 / 10</strong>')
    expect(html).toContain('style="width:90%"')
    expect(html).toContain('90% · range 8–10 · 2 students')
  })

  it('lists every student, with Open for a submission', () => {
    const html = render()
    const cells = (status: string, score: string) => `<td class="exam-dashboard__status">${status}</td><td class="exam-dashboard__score">${score}</td>`
    expect(html).toContain('<th scope="row">Aaron Synthetic<small>aaron@vt.edu</small></th>' + cells('Graded', '12 / 15'))
    expect(html).toContain('<th scope="row">beth@vt.edu</th>' + cells('Approved', '15 / 15'))
    expect(html).toContain('<th scope="row">Eve Synthetic<small>eve@vt.edu</small></th>' + cells('Not submitted', '—') + '<td class="exam-dashboard__action"></td>')
    expect(html.match(/>Open<\/button>/g)).toHaveLength(4)
    expect(html).toContain('aria-label="Open Aaron Synthetic&#x27;s submission"')
  })

  it('explains an exam with nothing graded and hides the charts', () => {
    const html = render(NOTHING_GRADED)
    expect(html).toContain('No graded submissions yet.')
    expect(html).not.toContain('Score distribution')
    expect(html).toContain('<strong>0 of 4</strong>')
    expect(html).toContain('No review time recorded')
  })

  it('shows approved grades', () => {
    expect(render({ ...REPLY, summary: { ...REPLY.summary, approved: true } })).toContain('Grades approved')
  })
})
