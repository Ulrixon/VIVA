import { useEffect, useId, useMemo, useState } from 'react'
import './VoiceGradingCommand.css'
import PushToTalkButton from './PushToTalkButton'
import VoiceCommandPreview from './VoiceCommandPreview'
import type { SpeechRecognitionControls } from '../hooks/useSpeechRecognition'
import type { SavedCriterion } from '../lib/examBuilder'
import { MAX_COMMAND_LENGTH, parseGradingCommand, toScoreProposal } from '../lib/gradingCommandParser'
import type { GradingCommand } from '../lib/gradingCommandParser'
import type { AiSuggestion, SavedScore, SaveOutcome, ScoreAction } from '../lib/gradingScores'
import { displayPoints } from '../lib/gradingScores'
import type { VoiceCommandProposal } from '../lib/voiceCommandConfirmation'

function describe(command: GradingCommand, max: string): string {
  if (command.kind === 'accept') return `Accept the AI suggestion: ${command.points} / ${max}`
  if (command.kind === 'set-score') return `Override the score: ${command.points} / ${max}`
  return `Comment: “${command.text}”`
}

/**
 * Voice grading: hold to speak (task 14.1), or type, a command for the selected criterion.
 * The 14.2 parser reads "accept", "set score to 4" or "add comment …". Nothing is saved until
 * the grader confirms (task 14.3); the save then goes through the 12.3 Accept/Override/Annotate path.
 */
export default function VoiceGradingCommand({ criterion, suggestion, saved, contextKey, speech, disabled, onSave, onDraftComment }: {
  criterion: SavedCriterion
  suggestion: AiSuggestion | null
  saved: SavedScore | null
  /** Changes whenever the criterion's saved score changes, so an old proposal cannot be confirmed. */
  contextKey: string
  speech: SpeechRecognitionControls
  disabled: boolean
  onSave: (action: ScoreAction, from: { points?: string; comment?: string }) => Promise<SaveOutcome>
  /** A comment before any score exists goes into the typed draft. */
  onDraftComment: (comment: string) => void
}) {
  const id = useId()
  // null: show the recognized words. A string: the grader typed or corrected the command.
  const [typed, setTyped] = useState<string | null>(null)
  const [edit, setEdit] = useState(0)
  // A definite refusal remounts the confirmation, so the grader can correct and try again.
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const { reset } = speech
  useEffect(() => () => reset(), [reset])

  const text = typed ?? speech.transcript
  const max = displayPoints(criterion.max_points)
  const parsed = useMemo(() => text.trim() ? parseGradingCommand(text, {
    maxPoints: Number(criterion.max_points), suggestedPoints: suggestion ? Number(suggestion.suggestedPoints) : null,
  }) : null, [text, criterion.max_points, suggestion])
  const command = parsed?.ok ? parsed.command : null
  const proposal = useMemo<VoiceCommandProposal | null>(() => command && toScoreProposal(command, {
    id: `voice-${criterion.criterion_id}-${edit}-${text.length}`, contextKey, criterionId: criterion.criterion_id,
    criterionLabel: `${criterion.position}. ${criterion.name}`, fromPoints: saved ? Number(saved.points) : 0,
    maxPoints: Number(criterion.max_points),
  }), [command, criterion, contextKey, edit, text.length, saved])

  const change = (value: string | null) => { setTyped(value); setEdit((count) => count + 1) }
  const clear = () => { change(null); reset() }

  const confirmScore = async () => {
    if (!command || command.kind === 'add-comment') return
    const outcome = await onSave(command.kind === 'accept' ? 'accept' : 'override',
      command.kind === 'set-score' ? { points: String(command.points) } : {})
    if (outcome === 'saved') { clear(); return }
    // An unknown result may have been saved: the 14.3 panel then blocks this proposal until the grade is checked.
    if (outcome === 'unknown') throw new Error('The save result is unknown.')
    setAttempt((count) => count + 1)
  }
  const confirmComment = async (comment: string) => {
    if (!saved && !suggestion) { onDraftComment(comment); clear(); return }
    setBusy(true)
    try { if (await onSave('annotate', { comment }) === 'saved') clear() } finally { setBusy(false) }
  }

  const listening = ['starting', 'listening', 'stopping'].includes(speech.status)
  return <div className="voice-grading" role="group" aria-labelledby={`${id}-label`}>
    <p id={`${id}-label`} className="voice-grading__label">Voice command <span>(“accept”, “set score to 4”, “add comment …”)</span></p>
    <div className="voice-grading__row">
      {speech.supported && <PushToTalkButton speech={speech} disabled={disabled} id={`${id}-talk`} compact />}
      <input type="text" aria-label={`Command for criterion ${criterion.position}`} value={text} maxLength={MAX_COMMAND_LENGTH}
        autoComplete="off" disabled={disabled} placeholder={speech.supported ? 'Hold the button and speak, or type' : 'Type a command'}
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); clear(); event.currentTarget.blur() } }} />
      {typed !== null && speech.transcript.trim() && speech.transcript !== typed &&
        <button type="button" onClick={() => change(null)}>Use recognized words</button>}
    </div>
    <p className="voice-grading__muted">{speech.supported
      ? 'Hold the button (or Space) while you speak. Your browser may send the audio to its speech provider. Nothing is saved until you confirm.'
      : 'Voice input needs Chrome or Edge. Typed commands work here too.'}</p>
    {listening && speech.interimTranscript && <p className="voice-grading__muted" aria-live="polite">Hearing: {speech.interimTranscript}</p>}
    {speech.error && <p className="voice-grading__error" role="alert">{speech.error}</p>}
    {parsed && !parsed.ok && <p className="voice-grading__error" role="status">{parsed.message}</p>}
    {command && <p className="voice-grading__command" role="status"><strong>{describe(command, max)}</strong>
      {!saved && command.kind !== 'add-comment' && <span> (not scored yet)</span>}</p>}
    {proposal && <VoiceCommandPreview key={`${contextKey}:${attempt}`} proposal={proposal} contextKey={contextKey}
      onConfirm={confirmScore} onCancel={clear} disabled={disabled} />}
    {command?.kind === 'add-comment' && <div className="voice-grading__review" role="region" aria-label="Review voice comment">
      <p>{saved || suggestion ? `Annotate criterion ${criterion.position} with this comment, keeping the score?` : 'Add this comment to the draft? Nothing is scored yet.'}</p>
      <div className="voice-grading__actions">
        <button type="button" onClick={clear}>Cancel</button>
        <button type="button" className="voice-grading__confirm" disabled={disabled || busy}
          onClick={() => { void confirmComment(command.text) }}>Confirm</button>
      </div>
    </div>}
  </div>
}
