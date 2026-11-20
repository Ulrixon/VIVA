import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import './GradingScoreControls.css'
import GradingRubricPanel from './GradingRubricPanel'
import { useGradingWorkspace } from '../hooks/useGradingWorkspace'
import type { SavedCriterion } from '../lib/examBuilder'
import type { AiSuggestion, SavedScore, ScoreAction, ScoreRequest } from '../lib/gradingScores'
import { buildScoreRequest, decisionLabel, displayPoints, MAX_COMMENT_LENGTH, SCORE_SHORTCUTS, scoreErrorMessage, scoreFailure } from '../lib/gradingScores'
import type { SaveOutcome } from '../lib/gradingScores'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import VoiceGradingCommand from './VoiceGradingCommand'

interface Draft { readonly points: string; readonly comment: string }
interface Message { readonly text: string; readonly error: boolean }

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}
function savedTime(updatedAt: string): string {
  const date = new Date(updatedAt)
  return Number.isNaN(date.getTime()) ? '' : ` at ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}
function draftFrom(score: SavedScore | undefined): Draft {
  return { points: score ? displayPoints(score.points) : '', comment: score?.comment ?? '' }
}

/**
 * Task 12.3: Accept, Override and Annotate for each criterion, with keyboard shortcuts.
 * The rubric keeps every definition visible; the selected criterion shows the controls,
 * the others show the grader's saved score. Saves go to POST /SubmitScore (task 12.1/12.2).
 */
export default function GradingScoreControls({ submitScore, evidence, now = Date.now }: {
  submitScore: (request: ScoreRequest, signal?: AbortSignal) => Promise<SavedScore>
  /** Task 11.7: cited-evidence status, shown in the rubric panel. */
  evidence?: ReactNode
  /** Test seam for time spent. */
  now?: () => number
}) {
  const { submissionId, data, selectedCriterionId, selectCriterion } = useGradingWorkspace()
  const rubric = data.rubric
  const id = useId()
  const [saved, setSaved] = useState(() => new Map(data.myScores.map((score) => [score.criterionId, score])))
  const [drafts, setDrafts] = useState(() => new Map(rubric.map((criterion) => [criterion.criterion_id,
    draftFrom(data.myScores.find((score) => score.criterionId === criterion.criterion_id))])))
  const [busy, setBusy] = useState<string | null>(null)
  const [messages, setMessages] = useState<ReadonlyMap<string, Message>>(new Map())
  const suggestions = useMemo(() => new Map<string, AiSuggestion>(data.aiSuggestions.map((item) => [item.criterionId, item])), [data.aiSuggestions])
  const locked = data.status === 'approved'
  const pending = useRef<AbortController | null>(null)
  // Time spent on each criterion while it is selected, sent as time_spent_ms for the audit log (task 12.5).
  const timing = useRef({ id: null as string | null, since: 0, totals: new Map<string, number>() })

  useEffect(() => {
    const clock = timing.current, at = now()
    if (clock.id) clock.totals.set(clock.id, (clock.totals.get(clock.id) ?? 0) + at - clock.since)
    clock.id = selectedCriterionId; clock.since = at
  }, [selectedCriterionId, now])
  useEffect(() => () => pending.current?.abort(), [])

  const setMessage = (criterionId: string, message: Message | null) => setMessages((previous) => {
    const next = new Map(previous)
    if (message) next.set(criterionId, message); else next.delete(criterionId)
    return next
  })
  const setDraft = (criterionId: string, change: Partial<Draft>) => setDrafts((previous) => {
    const next = new Map(previous)
    next.set(criterionId, { ...(previous.get(criterionId) ?? { points: '', comment: '' }), ...change })
    return next
  })
  const elementId = (part: string, criterionId: string) => `${id}-${part}-${criterionId}`

  // One microphone for the workspace; the selected criterion's command box uses it (voice grading).
  const speech = useSpeechRecognition({ lang: 'en-US' })

  /** Saves one action. A voice command passes its own points or comment instead of the typed draft. */
  const save = (action: ScoreAction, criterion: SavedCriterion, from: Partial<Draft> = {}): Promise<SaveOutcome> => {
    const criterionId = criterion.criterion_id
    if (busy || locked) return Promise.resolve('skipped')
    const clock = timing.current, at = now()
    const spent = (clock.totals.get(criterionId) ?? 0) + (clock.id === criterionId ? at - clock.since : 0)
    const draft = { ...(drafts.get(criterionId) ?? { points: '', comment: '' }), ...from }
    const built = buildScoreRequest(action, { submissionId, criterion, suggestion: suggestions.get(criterionId) ?? null,
      saved: saved.get(criterionId) ?? null, pointsText: draft.points, comment: draft.comment, timeSpentMs: spent })
    if (!built.ok) { setMessage(criterionId, { text: built.error, error: true }); return Promise.resolve('invalid') }
    const abort = new AbortController()
    pending.current = abort
    setBusy(criterionId); setMessage(criterionId, null)
    return Promise.resolve().then(() => submitScore(built.body, abort.signal)).then((score): SaveOutcome => {
      if (abort.signal.aborted) return 'skipped'
      setSaved((previous) => new Map(previous).set(criterionId, score))
      setDraft(criterionId, draftFrom(score))
      clock.totals.set(criterionId, 0)
      if (clock.id === criterionId) clock.since = now()
      setMessage(criterionId, { text: `${decisionLabel(score.decision)}: ${displayPoints(score.points)} / ${displayPoints(criterion.max_points)} saved.`, error: false })
      return 'saved'
    }).catch((error: unknown): SaveOutcome => {
      if (abort.signal.aborted) return 'skipped'
      setMessage(criterionId, { text: scoreErrorMessage(error), error: true })
      return scoreFailure(error)
    }).finally(() => {
      if (pending.current === abort) { pending.current = null; setBusy(null) }
    })
  }

  const focusField = useCallback((part: 'points' | 'comment') => {
    if (!selectedCriterionId) return
    const field = document.getElementById(`${id}-${part}-${selectedCriterionId}`)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) { field.focus(); field.select() }
  }, [id, selectedCriterionId])
  const move = useCallback((step: 1 | -1) => {
    const index = rubric.findIndex((criterion) => criterion.criterion_id === selectedCriterionId)
    const next = rubric[Math.min(rubric.length - 1, Math.max(0, index + step))]
    if (!next) return
    selectCriterion(next.criterion_id)
    requestAnimationFrame(() => document.getElementById(`${id}-score-${next.criterion_id}`)?.scrollIntoView({ block: 'nearest' }))
  }, [id, rubric, selectedCriterionId, selectCriterion])

  // The handler changes every render (it reads current drafts), so keep the newest in a ref.
  const accept = useRef<() => void>(() => {})
  useEffect(() => {
    const criterion = rubric.find((item) => item.criterion_id === selectedCriterionId)
    accept.current = () => { if (criterion) void save('accept', criterion) }
  })
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return
      const key = event.key.toLowerCase()
      if (key === 'a') accept.current()
      else if (key === 'o') focusField('points')
      else if (key === 'c') focusField('comment')
      else if (key === 'j') move(1)
      else if (key === 'k') move(-1)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keyDown)
    return () => window.removeEventListener('keydown', keyDown)
  }, [focusField, move])

  const leaveField = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.currentTarget.blur()
  }

  const scored = rubric.filter((criterion) => saved.has(criterion.criterion_id))
  const total = scored.reduce((sum, criterion) => sum + Math.round(Number(saved.get(criterion.criterion_id)?.points ?? 0) * 100), 0)
  const summary = <div className="grading-score__summary">
    <p role="status">Scored {scored.length} of {rubric.length} · {displayPoints((total / 100).toFixed(2))} / {displayPoints(data.totalPoints)} points</p>
    {locked && <p className="grading-score__locked">Grades for this exam are approved. Scores are read-only.</p>}
    <p className="grading-score__keys" aria-label="Keyboard shortcuts">Keys:
      {SCORE_SHORTCUTS.map(([key, label]) => <span key={key}><kbd>{key}</kbd> {label}</span>)}
    </p>
  </div>

  const renderScore = (criterion: SavedCriterion, selected: boolean) => {
    const criterionId = criterion.criterion_id
    const score = saved.get(criterionId)
    const max = displayPoints(criterion.max_points)
    const status = score ? `Your score: ${displayPoints(score.points)} / ${max} · ${decisionLabel(score.decision)}` : 'Not scored yet'
    if (!selected) return <p id={elementId('score', criterionId)} className={`grading-score__line${score ? ' grading-score__line--saved' : ''}`}>{status}</p>
    const suggestion = suggestions.get(criterionId)
    const draft = drafts.get(criterionId) ?? { points: '', comment: '' }
    const message = messages.get(criterionId)
    const saving = busy === criterionId
    const disabled = locked || busy !== null
    return <div id={elementId('score', criterionId)} className="grading-score" role="group" aria-label={`Score criterion ${criterion.position}: ${criterion.name}`}>
      <p className={`grading-score__line${score ? ' grading-score__line--saved' : ''}`}>{status}{score && savedTime(score.updatedAt)}{score?.comment && <span className="grading-score__comment"> “{score.comment}”</span>}</p>
      <div className="grading-score__row">
        <p className="grading-score__suggestion">{suggestion
          ? <>AI suggests <strong>{displayPoints(suggestion.suggestedPoints)} / {max}</strong>{suggestion.rationale && <span>. {suggestion.rationale}</span>}</>
          : 'No AI suggestion for this criterion yet.'}</p>
        <button type="button" className="grading-score__primary" aria-keyshortcuts="A" disabled={disabled || !suggestion}
          onClick={() => { void save('accept', criterion) }}>Accept <kbd>A</kbd></button>
      </div>
      <div className="grading-score__row">
        <label className="grading-score__points" htmlFor={elementId('points', criterionId)}>Score
          <input id={elementId('points', criterionId)} type="text" inputMode="decimal" autoComplete="off" aria-keyshortcuts="O"
            aria-describedby={elementId('max', criterionId)} value={draft.points} disabled={locked} placeholder="0"
            onChange={(event) => setDraft(criterionId, { points: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); void save('override', criterion) } else leaveField(event)
            }} />
          <span id={elementId('max', criterionId)}>/ {max}</span></label>
        <button type="button" disabled={disabled} onClick={() => { void save('override', criterion) }}>Override <kbd>O</kbd></button>
      </div>
      <div className="grading-score__levels" role="group" aria-label="Fill the score from a level">
        {criterion.levels.map((level) => <button key={level.level_id} type="button" disabled={locked}
          aria-pressed={draft.points !== '' && Number(draft.points) === Number(level.points)}
          onClick={() => setDraft(criterionId, { points: displayPoints(level.points) })}>{level.label} {displayPoints(level.points)}</button>)}
      </div>
      <label className="grading-score__comment-field" htmlFor={elementId('comment', criterionId)}>Comment
        <textarea id={elementId('comment', criterionId)} rows={2} maxLength={MAX_COMMENT_LENGTH} value={draft.comment} disabled={locked}
          aria-keyshortcuts="C" placeholder="Optional with Accept or Override; required to annotate"
          onChange={(event) => setDraft(criterionId, { comment: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save('annotate', criterion) } else leaveField(event)
          }} /></label>
      <div className="grading-score__row grading-score__row--end">
        <p className="grading-score__hint">Enter saves an override. Ctrl+Enter or ⌘+Enter annotates. Esc leaves the field.</p>
        <button type="button" disabled={disabled} onClick={() => { void save('annotate', criterion) }}>Annotate <kbd>C</kbd></button>
      </div>
      <p className={message?.error ? 'grading-score__error' : 'grading-score__status'} role={message?.error ? 'alert' : 'status'}>
        {saving ? 'Saving…' : message?.text ?? ''}</p>
      <VoiceGradingCommand key={`voice:${criterionId}`} criterion={criterion} suggestion={suggestion ?? null} saved={score ?? null}
        contextKey={`${submissionId}:${criterionId}:${score?.updatedAt ?? 'unscored'}`} speech={speech} disabled={disabled}
        onSave={(action, from) => save(action, criterion, from)}
        onDraftComment={(comment) => {
          setDraft(criterionId, { comment })
          setMessage(criterionId, { text: 'Comment added to the draft. Save it with Accept or Override.', error: false })
        }} />
    </div>
  }

  return <GradingRubricPanel rubric={rubric} selectedCriterionId={selectedCriterionId} onSelect={selectCriterion}
    summary={summary} renderScore={renderScore} evidence={evidence} />
}
