import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GraderIntervalsPanel from './GraderIntervalsPanel'
import { GradingWorkspaceContext } from '../hooks/useGradingWorkspace'
import type { GradingWorkspaceContextValue } from '../hooks/useGradingWorkspace'
import type { SavedCriterion } from '../lib/examBuilder'
import { serializeDraft } from '../lib/graderIntervals'
import type { IntervalDraft } from '../lib/graderIntervals'

const criterion = (id: string, position: number, name: string): SavedCriterion =>
  ({ criterion_id: id, position, name, description: null, max_points: '10.00', levels: [] })
const rubric = [criterion('7', 1, 'Explains stacks'), criterion('8', 2, 'Uses examples')]

function context(selectedCriterionId: string | null = '7'): GradingWorkspaceContextValue {
  return { submissionId: '21', selectedCriterionId, selectedCriterion: rubric.find((c) => c.criterion_id === selectedCriterionId) ?? null,
    data: { submissionId: '21', examId: '3', examTitle: 'Exam', status: 'transcribed', rubric, totalPoints: '20.00', myScores: [], aiSuggestions: [] },
    selectCriterion: vi.fn(), getCurrentTime: () => 0, seekTo: vi.fn(), refreshCriterionEvidence: vi.fn(),
    transcriptSegments: [], activeTranscriptSegmentId: null, citedTranscriptSegmentIds: [], setCitedTranscriptSegmentIds: vi.fn(), seekToTranscriptSegment: () => false }
}
function render(props: { initial?: IntervalDraft; stored?: string | null; save?: boolean; selected?: string | null; tab?: 'transcript' | 'intervals' }) {
  const store = { load: vi.fn(() => props.stored ?? null), save: vi.fn(() => props.save ?? true) }
  const html = renderToStaticMarkup(<GradingWorkspaceContext.Provider value={context(props.selected === undefined ? '7' : props.selected)}>
    <GraderIntervalsPanel actorId="grader-1" store={store} initial={props.initial} initialTab={props.tab ?? 'intervals'}
      transcript={<div className="grading-workspace__transcript-panel">TRANSCRIPT-SLOT</div>} />
  </GradingWorkspaceContext.Provider>)
  return { html, store }
}
const saved: IntervalDraft = { pendingStartMs: null, intervals: [
  { id: 'a', startMs: 65000, endMs: 72500, criterionId: '7', note: 'explains LIFO' },
  { id: 'b', startMs: 120000, endMs: 131200, criterionId: null, note: '' },
] }

describe('grader intervals panel (task 11.8)', () => {
  it('starts empty with Mark start enabled and Mark end disabled', () => {
    const { html } = render({})
    expect(html).toContain('My marked intervals'); expect(html).toContain('No intervals yet')
    expect(html).toMatch(/<button type="button">Mark start<\/button>/)
    expect(html).toMatch(/<button type="button" disabled="">Mark end<\/button>/)
    expect(html).toContain('New intervals link to criterion 1. Explains stacks')
    expect(html).toContain('My intervals (0)')
  })
  it('links new intervals to the whole submission when no criterion is selected', () => {
    expect(render({ selected: null }).html).toContain('New intervals link to the whole submission')
  })
  it('shows saved start/end times after a reload, read from browser storage', () => {
    const { html, store } = render({ stored: serializeDraft(saved) })
    expect(store.load).toHaveBeenCalled()
    expect(html).toContain('My intervals (2)')
    expect(html).toContain('1:05.0–1:12.5'); expect(html).toContain('2:00.0–2:11.2')
    expect(html).toContain('aria-label="Play from 1:05.0, interval 1:05.0–1:12.5"')
    expect(html).toContain('value="explains LIFO"'); expect(html).toContain('Whole submission')
    expect(html).toContain('grader-intervals__item--selected')
  })
  it('shows a pending start with Mark end and Cancel', () => {
    const { html } = render({ initial: { ...saved, pendingStartMs: 90000 } })
    expect(html).toContain('Start at 1:30.0'); expect(html).toContain('Mark start again')
    expect(html).toMatch(/<button type="button">Mark end<\/button>/); expect(html).toContain('Cancel')
  })
  it('offers delete, criterion and note controls for each interval', () => {
    const { html } = render({ initial: saved })
    expect(html).toContain('aria-label="Delete interval 1:05.0–1:12.5"')
    expect(html).toContain('aria-label="Criterion for interval 2:00.0–2:11.2"')
    expect(html).toContain('aria-label="Note for interval 1:05.0–1:12.5"')
    expect(html).toContain('2. Uses examples')
  })
  it('keeps the transcript mounted but hidden on the intervals tab, and shows it by default', () => {
    const onIntervals = render({ initial: saved }).html
    expect(onIntervals).toContain('TRANSCRIPT-SLOT')
    expect(onIntervals).toMatch(/role="tabpanel"[^>]*hidden=""[^>]*>.{0,80}TRANSCRIPT-SLOT/)
    expect(onIntervals).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>My intervals \(2\)/)
    const onTranscript = render({ initial: saved, tab: 'transcript' }).html
    expect(onTranscript).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Transcript</)
    expect(onTranscript).not.toMatch(/role="tabpanel"[^>]*hidden=""[^>]*>.{0,80}TRANSCRIPT-SLOT/)
  })
})
