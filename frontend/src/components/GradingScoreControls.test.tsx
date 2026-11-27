import type React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GradingScoreControls from './GradingScoreControls'
import { GradingWorkspaceContext } from '../hooks/useGradingWorkspace'
import type { SavedCriterion } from '../lib/examBuilder'
import type { SubmissionWorkspaceDetail } from '../lib/submissionWorkspaceApi'

const criterion = (id: string, position: number, name: string, max: string): SavedCriterion => ({ criterion_id: id, position, name,
  description: null, max_points: max, levels: [{ level_id: `${id}1`, label: 'Full', points: max, description: null }, { level_id: `${id}2`, label: 'None', points: '0.00', description: null }] })
const rubric = [criterion('7', 1, 'Explains stacks', '10.00'), criterion('8', 2, 'Uses examples', '5.00')]

function render(changes: Partial<SubmissionWorkspaceDetail> = {}, selected = '7', evidence?: React.ReactNode) {
  const data: SubmissionWorkspaceDetail = { submissionId: '21', examId: '3', examTitle: 'Exam', status: 'ready_for_grading', rubric, totalPoints: '15.00',
    myScores: [], aiSuggestions: [], ...changes }
  const submitScore = vi.fn()
  const html = renderToStaticMarkup(<GradingWorkspaceContext.Provider value={{ submissionId: '21', data, selectedCriterionId: selected,
    selectedCriterion: rubric.find((item) => item.criterion_id === selected) ?? null, selectCriterion: vi.fn(), getCurrentTime: () => 0, seekTo: vi.fn(),
    transcriptSegments: [], activeTranscriptSegmentId: null, citedTranscriptSegmentIds: [], setCitedTranscriptSegmentIds: vi.fn(), seekToTranscriptSegment: () => false,
    refreshCriterionEvidence: vi.fn() }}>
    <GradingScoreControls submitScore={submitScore} evidence={evidence} />
  </GradingWorkspaceContext.Provider>)
  return { html, submitScore }
}

describe('score controls (task 12.3)', () => {
  it('keeps the task 11.7 cited-evidence status in the rubric panel', () => {
    const { html } = render({}, '7', <p role="status">2 cited segments.</p>)
    expect(html).toContain('<p role="status">2 cited segments.</p>')
    expect(html.indexOf('2 cited segments.')).toBeLessThan(html.indexOf('Scored 0 of 2'))
  })
  it('shows Accept, Override and Annotate with shortcuts on the selected criterion only', () => {
    const { html, submitScore } = render()
    expect(html.match(/role="group" aria-label="Score criterion/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Score criterion 1: Explains stacks"')
    expect(html).toMatch(/aria-keyshortcuts="A" disabled="">Accept <kbd>A<\/kbd>/)
    expect(html).toContain('Override <kbd>O</kbd>'); expect(html).toContain('Annotate <kbd>C</kbd>')
    expect(html).toContain('No AI suggestion for this criterion yet.')
    expect(html).toContain('Scored 0 of 2 · 0 / 15 points'); expect(html).toContain('Not scored yet')
    expect(html).toContain('aria-label="Keyboard shortcuts"'); expect(html).toContain('<kbd>J</kbd> Next')
    expect(html).toContain('Full 10'); expect(html).toContain('None 0')
    expect(submitScore).not.toHaveBeenCalled()
    expect(html.match(/aria-label="Command for criterion/g)).toHaveLength(1)
  })
  it('enables Accept when a suggestion exists and shows its points and rationale', () => {
    const { html } = render({ aiSuggestions: [{ suggestionId: '301', criterionId: '7', suggestedPoints: '8.00', rationale: 'Says LIFO', segmentIds: [] }] })
    expect(html).toContain('AI suggests <strong>8 / 10</strong>'); expect(html).toContain('Says LIFO')
    expect(html).toMatch(/aria-keyshortcuts="A">Accept/)
  })
  it('shows saved scores after a reload, on the selected and the other criteria', () => {
    const { html } = render({ myScores: [
      { criterionId: '7', points: '6.50', decision: 'overridden', comment: 'Missed why', aiSuggestionId: null, updatedAt: 'bad-date' },
      { criterionId: '8', points: '5.00', decision: 'accepted', comment: null, aiSuggestionId: '302', updatedAt: '2026-11-13T15:00:00Z' }] })
    expect(html).toContain('Scored 2 of 2 · 11.5 / 15 points')
    expect(html).toContain('Your score: 6.5 / 10 · Overridden'); expect(html).toContain('“Missed why”')
    expect(html).toContain('Your score: 5 / 5 · Accepted')
    expect(html).toContain('value="6.5"'); expect(html).toContain('>Missed why</textarea>')
  })
  it('makes approved grades read-only', () => {
    const { html } = render({ status: 'approved' })
    expect(html).toContain('Scores are read-only')
    expect(html).toMatch(/disabled="">Override/); expect(html).toMatch(/<textarea[^>]*disabled=""/)
  })
})

it('keeps a supported zero, a rejected suggestion and a saved human grade independent', () => {
  const { html } = render({ aiSuggestions: [{ suggestionId: '41', criterionId: '7', suggestedPoints: '0.00', rationale: 'No correct examples.', segmentIds: [] }],
    suggestionVerdicts: [{ criterionId: '8', status: 'unsupported' }],
    myScores: [{ criterionId: '8', points: '3.00', decision: 'overridden', comment: null, aiSuggestionId: null, updatedAt: '2026-11-25T12:00:00Z' }] })
  expect(html).toContain('AI suggests <strong>0 / 10</strong>')
  expect(html).toContain('Unsupported')
  expect(html).toContain('No suggested score')
  expect(html).toContain('Your score: 3 / 5')
})
