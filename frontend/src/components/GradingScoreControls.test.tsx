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

describe('grading an individual submission', () => {
  const firstScore = { criterionId: '7', points: '6.50', decision: 'overridden' as const, comment: 'Missed why', aiSuggestionId: null, updatedAt: 'bad-date' }
  const secondScore = { criterionId: '8', points: '5.00', decision: 'accepted' as const, comment: null, aiSuggestionId: '302', updatedAt: '2026-11-13T15:00:00Z' }

  it('keeps the progress summary and evidence status available outside the scrollable rubric', () => {
    const { html } = render({}, '7', <p role="status">2 cited segments.</p>)
    const evidenceAt = html.indexOf('<p role="status">2 cited segments.</p>')
    expect(evidenceAt).toBeGreaterThan(html.indexOf('0 of 2 criteria scored'))
    expect(evidenceAt).toBeLessThan(html.indexOf('aria-label="Rubric definitions"'))
  })
  it('offers manual scoring first, also when no AI suggestion exists', () => {
    const { html, submitScore } = render()
    expect(html.match(/role="group" aria-label="Score criterion/g)).toHaveLength(1)
    expect(html).toContain('aria-label="Score criterion 1: Explains stacks"')
    expect(html).toContain('>Your points</label>')
    expect(html).toContain('>Save score</button>')
    expect(html).toContain('Full · 10'); expect(html).toContain('None · 0')
    expect(html).toContain('No AI suggestion for this criterion yet.')
    expect(html).not.toContain('aria-keyshortcuts="A"')
    expect(html).not.toContain('Save comment with')
    expect(html).not.toContain('All criteria have a saved score')
    expect(html).toContain('Voice commands and keyboard shortcuts')
    expect(html).toContain('<kbd>O</kbd> Focus points')
    expect(html).toContain('<kbd>J</kbd> Next criterion')
    expect(submitScore).not.toHaveBeenCalled()
  })
  it('offers the supported AI score separately and explains the suggested points', () => {
    const { html } = render({ aiSuggestions: [{ suggestionId: '301', criterionId: '7', suggestedPoints: '8.00', rationale: 'Says LIFO', segmentIds: [] }] })
    expect(html).toContain('AI suggests <strong>8 / 10</strong>')
    expect(html.match(/Says LIFO/g)).toHaveLength(1)
    expect(html).toMatch(/aria-keyshortcuts="A">Save suggested score/)
    expect(html.indexOf('>Save score</button>')).toBeLessThan(html.indexOf('>Save suggested score</button>'))
  })
  it('uses confirmed scores to count progress and direct the grader to a remaining criterion', () => {
    const { html } = render({ myScores: [firstScore] })
    expect(html).toContain('1 of 2 criteria scored')
    expect(html).toContain('6.5 / 15 points')
    expect(html).toContain('Go to unscored criterion 2')
    expect(html).toContain('Save comment with 6.5 points')
    expect(html).toContain('>Missed why</textarea>')
    expect(html).not.toContain('Unsaved changes')
  })
  it('shows confirmed completion and saved points for every criterion after reopening', () => {
    const { html } = render({ myScores: [firstScore, secondScore] })
    expect(html).toContain('2 of 2 criteria scored')
    expect(html).toContain('11.5 / 15 points')
    expect(html).toContain('Saved score · 6.5 / 10'); expect(html).toContain('Manually scored')
    expect(html).toContain('Saved score · 5 / 5'); expect(html).toContain('AI score accepted')
    expect(html).toContain('All criteria have a saved score')
    expect(html).not.toContain('Go to unscored criterion')
  })
  it('keeps approved scores and comments readable without offering writes', () => {
    const { html } = render({ status: 'approved', myScores: [firstScore] })
    expect(html).toContain('Scores are read-only'); expect(html).toContain('Missed why')
    expect(html).toContain('Saved score · 6.5 / 10')
    expect(html).not.toContain('>Save score</button>'); expect(html).not.toContain('<textarea')
    expect(html).not.toContain('Voice commands and keyboard shortcuts')
  })
  it('shows an empty rubric without suggesting grading is complete', () => {
    const { html } = render({ rubric: [], totalPoints: '0.00' })
    expect(html).toContain('No rubric definitions are available')
    expect(html).not.toContain('<progress'); expect(html).not.toContain('All criteria have a saved score')
    expect(html).not.toContain('>Save score</button>')
  })
})

it('keeps a supported zero, a rejected suggestion and a saved human grade independent', () => {
  const { html, submitScore } = render({ aiSuggestions: [{ suggestionId: '41', criterionId: '7', suggestedPoints: '0.00', rationale: 'No correct examples.', segmentIds: [] }],
    suggestionVerdicts: [{ criterionId: '8', status: 'unsupported' }],
    myScores: [{ criterionId: '8', points: '3.00', decision: 'overridden', comment: null, aiSuggestionId: null, updatedAt: '2026-11-25T12:00:00Z' }] })
  expect(html).toContain('AI suggests <strong>0 / 10</strong>')
  expect(html).toContain('Unsupported')
  expect(html).toContain('No suggested score')
  expect(html).toContain('Saved score · 3 / 5')
  expect(submitScore).not.toHaveBeenCalled()
})
