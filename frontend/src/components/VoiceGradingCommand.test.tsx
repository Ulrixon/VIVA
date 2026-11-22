import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import VoiceGradingCommand from './VoiceGradingCommand'
import type { SpeechRecognitionControls } from '../hooks/useSpeechRecognition'
import type { SavedCriterion } from '../lib/examBuilder'
import type { AiSuggestion, SavedScore } from '../lib/gradingScores'

const criterion: SavedCriterion = { criterion_id: '7', position: 1, name: 'Explains stacks', description: null, max_points: '10.00',
  levels: [{ level_id: '71', label: 'Full', points: '10.00', description: null }] }
const suggestion: AiSuggestion = { suggestionId: '301', criterionId: '7', suggestedPoints: '8.00', rationale: null, segmentIds: [] }
const saved: SavedScore = { criterionId: '7', points: '6.00', decision: 'overridden', comment: null, aiSuggestionId: null, updatedAt: 'x' }

function speech(transcript = '', supported = true): SpeechRecognitionControls {
  return { supported, status: supported ? 'idle' : 'unsupported', transcript, interimTranscript: '', error: null,
    start: vi.fn(() => true), stop: vi.fn(), cancel: vi.fn(), reset: vi.fn() }
}
function render(props: { transcript?: string; supported?: boolean; suggestion?: AiSuggestion | null; saved?: SavedScore | null }) {
  const onSave = vi.fn()
  const html = renderToStaticMarkup(<VoiceGradingCommand criterion={criterion} suggestion={props.suggestion ?? null} saved={props.saved ?? null}
    contextKey="21:7:unscored" speech={speech(props.transcript, props.supported)} disabled={false} onSave={onSave} onDraftComment={vi.fn()} />)
  return { html, onSave }
}

describe('voice grading command', () => {
  it('offers hold-to-speak and a command box, and saves nothing on render', () => {
    const { html, onSave } = render({})
    expect(html).toContain('Voice command'); expect(html).toContain('aria-label="Command for criterion 1"')
    expect(html).toContain('Hold the button and speak, or type')
    expect(onSave).not.toHaveBeenCalled()
  })
  it('falls back to typed commands when the browser has no speech recognition', () => {
    const { html } = render({ supported: false })
    expect(html).toContain('Voice input needs Chrome or Edge'); expect(html).toContain('placeholder="Type a command"')
  })
  it('turns recognized “set score to 4” into a score change that must be confirmed', () => {
    const { html } = render({ transcript: 'set score to 4' })
    expect(html).toContain('Override the score: 4 / 10'); expect(html).toContain('(not scored yet)')
    expect(html).toContain('Review voice command'); expect(html).toContain('Change 1. Explains stacks from 0 points to 4 points?')
    expect(html).toMatch(/>Confirm</)
  })
  it('accepts only when there is an AI suggestion', () => {
    expect(render({ transcript: 'accept' }).html).toContain('voice-grading__error')
    const { html } = render({ transcript: 'accept', suggestion, saved })
    expect(html).toContain('Accept the AI suggestion: 8 / 10'); expect(html).toContain('from 6 points to 8 points?')
  })
  it('reviews a spoken comment: annotate when scored, draft when not', () => {
    expect(render({ transcript: 'add comment good reasoning', saved }).html).toContain('Annotate criterion 1 with this comment, keeping the score?')
    expect(render({ transcript: 'add comment good reasoning' }).html).toContain('Add this comment to the draft?')
  })
  it('rejects a score above the maximum without a confirmation', () => {
    const { html } = render({ transcript: 'set score to 12' })
    expect(html).toContain('voice-grading__error'); expect(html).not.toContain('Review voice command')
  })
})
