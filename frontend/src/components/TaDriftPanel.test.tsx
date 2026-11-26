import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import TaDriftPanel from './TaDriftPanel'
import { parseTaDrift } from '../lib/taDrift'

const EXAM = '501'
const TA = '00000000-0000-4000-8000-000000000003'
const SAM = '00000000-0000-4000-8000-000000000009'
const CRITERIA = [
  { id: '7', name: 'Content', max_points: '10', threshold: '1', instructors: { scores: 3, mean: '6.3333' } },
  { id: '8', name: 'Delivery', max_points: '5', threshold: '0.5', instructors: { scores: 2, mean: '4' } },
]
const row = (criterion: string, scores: number, mean: string | null, gap: string | null, status: string) => ({ criterion_id: criterion, scores, mean, gap, status })
const TARA = { id: TA, full_name: 'Tara Synthetic', email: 'tara@vt.edu', alerts: 1,
  criteria: [row('7', 3, '8.3333', '2', 'alert'), row('8', 3, '4.5', '0.5', 'not_enough_scores')] }
const SAM_TA = { id: SAM, full_name: null, email: 'sam@vt.edu', alerts: 0,
  criteria: [row('7', 3, '6', '-0.3333', 'ok'), row('8', 0, null, null, 'not_enough_scores')] }
const drift = (extra: Record<string, unknown> = {}) => parseTaDrift({ exam_id: EXAM, viewer_role: 'instructor', threshold_ratio: '0.1',
  min_scores: 3, criteria: CRITERIA, tas: [TARA, SAM_TA], ...extra }, EXAM)
const api = () => ({ read: vi.fn() })
const render = (value = drift()) => renderToStaticMarkup(<TaDriftPanel examId={EXAM} api={api()} initial={value} />)

describe('TA drift panel (task 20.6)', () => {
  it('shows loading without requesting during server rendering', () => {
    const a = api()
    const html = renderToStaticMarkup(<TaDriftPanel examId={EXAM} api={a} />)
    expect(html).toContain('TA grading drift'); expect(html).toContain('Checking TA drift')
    expect(a.read).not.toHaveBeenCalled()
  })

  it('lists an instructor\'s alerts by TA and criterion, with each TA\'s table', () => {
    const html = render()
    expect(html).toContain('1 alert</span>')
    expect(html).toContain('<strong>Tara Synthetic · Content</strong>')
    expect(html).toContain('Their average is 8.33, 2 points higher than the instructors&#x27; 6.33.')
    expect(html).toContain('more than 10% of the criterion&#x27;s points, once each side has at least 3 scores')
    // Tara's details open because of the alert; Sam (no name, shown by email) stays closed.
    expect(html).toMatch(/<details class="ta-drift__ta" open="">\s*<summary>Tara Synthetic<small> tara@vt.edu<\/small>/)
    expect(html).toContain('<details class="ta-drift__ta"><summary>sam@vt.edu <span>No alerts</span>')
    expect(html).toContain('<td>+2</td>'); expect(html).toContain('<td>−0.33</td>')
    expect(html).toContain('Needs 3 scores (instructors)'); expect(html).toContain('Needs 3 scores (TA and instructors)')
    expect(html).toContain('Within 10%')
    expect(html).toContain('alert above ±1')
  })

  it('tells a TA about their own drift in the second person', () => {
    const html = render(drift({ viewer_role: 'ta', tas: [TARA] }))
    expect(html).toContain('Your grading compared with the instructors')
    expect(html).toContain('<strong>Content</strong>')
    expect(html).toContain('Your average is 8.33, 2 points higher than the instructors&#x27; 6.33. Check your recent scores against the rubric levels.')
    expect(html).toContain('<th scope="col">You</th>')
    expect(html).not.toContain('<details')
  })

  it('says when nobody drifts, and when no TA grades the exam', () => {
    const calm = render(drift({ tas: [SAM_TA] }))
    expect(calm).toContain('No drift</span>')
    expect(calm).toContain('Every TA&#x27;s averages are within 10% of')
    const own = render(drift({ viewer_role: 'ta', tas: [SAM_TA] }))
    expect(own).toContain('Your averages are within 10% of')
    expect(render(drift({ tas: [] }))).toContain('No TA grades this exam yet.')
  })

  it('describes a lower average as lower', () => {
    const lower = { ...TARA, criteria: [row('7', 3, '4.3333', '-2', 'alert'), TARA.criteria[1]] }
    expect(render(drift({ tas: [lower] }))).toContain('4.33, 2 points lower than the instructors&#x27; 6.33')
  })
})
