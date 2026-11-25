import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GradingRubricPanel from './GradingRubricPanel'
import type { SavedCriterion } from '../lib/examBuilder'

const rubric: SavedCriterion[] = [
  { criterion_id: '11', position: 1, name: 'Reasoning', description: 'Explains the reasoning clearly.', max_points: '10.00', levels: [
    { level_id: '111', label: 'Strong', points: '10.00', description: 'Complete reasoning with evidence.' },
    { level_id: '112', label: 'Developing', points: '5.50', description: 'Some reasoning is missing.' },
  ] },
  { criterion_id: '12', position: 2, name: 'Accuracy', description: null, max_points: '4.00', levels: [
    { level_id: '121', label: 'Accurate', points: '4.00', description: null },
  ] },
]

describe('grading rubric definitions', () => {
  it('shows every saved definition and level while selecting only the controlled criterion', () => {
    const onSelect = vi.fn(), html = renderToStaticMarkup(<GradingRubricPanel rubric={rubric} selectedCriterionId="12" onSelect={onSelect} />)
    expect(html).toContain('2 criteria'); expect(html).toContain('Explains the reasoning clearly.')
    expect(html).toContain('Complete reasoning with evidence.'); expect(html).toContain('Some reasoning is missing.')
    expect(html).toContain('5.5 points'); expect(html).toContain('10 points'); expect(html).not.toContain('10.00 points')
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1); expect(html.match(/aria-pressed="false"/g)).toHaveLength(1)
    expect(html).toMatch(/aria-pressed="true"><span class="sr-only">Select criterion <\/span><span[^>]*>2<\/span><span[^>]*>Accuracy<\/span><span[^>]*>4 points/)
    expect(html).toContain('grading-workspace__criterion--selected'); expect(onSelect).not.toHaveBeenCalled()
  })
  it('provides a keyboard-focusable scrolling region and leaves definitions visible outside select buttons', () => {
    const html = renderToStaticMarkup(<GradingRubricPanel rubric={rubric} selectedCriterionId="11" onSelect={vi.fn()} />)
    expect(html).toContain('aria-label="Rubric definitions" tabindex="0"')
    expect(html.indexOf('Complete reasoning with evidence.')).toBeGreaterThan(html.indexOf('</button>'))
    expect(html).not.toContain('<input'); expect(html).not.toContain('Save score'); expect(html).not.toContain('<select')
    expect(html).toContain('No criterion description provided.'); expect(html).toContain('No level description provided.')
  })
  it('renders an honest empty state without selecting or inventing a criterion', () => {
    const html = renderToStaticMarkup(<GradingRubricPanel rubric={[]} selectedCriterionId={null} onSelect={vi.fn()} />)
    expect(html).toContain('0 criteria'); expect(html).toContain('No rubric definitions are available')
    expect(html).not.toContain('aria-pressed')
  })
  it('retains definitions during reload/error and offers only the supplied refresh action', () => {
    const onRetry = vi.fn(), html = renderToStaticMarkup(<GradingRubricPanel rubric={rubric} selectedCriterionId="11" onSelect={vi.fn()} loading error="Could not refresh rubric." onRetry={onRetry} />)
    expect(html).toContain('Loading rubric definitions'); expect(html).toContain('role="alert">Could not refresh rubric.')
    expect(html).toContain('Explains the reasoning clearly.'); expect(html).toContain('aria-busy="true"')
    expect(html).toMatch(/disabled=""[^>]*>Refresh rubric/); expect(onRetry).not.toHaveBeenCalled()
  })
  it('escapes saved text and reports the singular criterion count', () => {
    const html = renderToStaticMarkup(<GradingRubricPanel rubric={[{ ...rubric[0], name: '<script>Criterion</script>' }]} selectedCriterionId="11" onSelect={vi.fn()} />)
    expect(html).toContain('1 criterion'); expect(html).toContain('&lt;script&gt;Criterion&lt;/script&gt;'); expect(html).not.toContain('<script>')
  })
})
