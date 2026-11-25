import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import './GradingScoreControls.css'
import GradingRubricPanel from './GradingRubricPanel'
import { useGradingWorkspace } from '../hooks/useGradingWorkspace'
import type { SavedCriterion } from '../lib/examBuilder'
import type { AiSuggestion, SavedScore, ScoreAction, ScoreDraft, ScoreRequest } from '../lib/gradingScores'
import { buildScoreRequest, decisionLabel, displayPoints, draftAfterScoreSave, draftFromScore, hasScoreEdits,
  MAX_COMMENT_LENGTH, normalizePoints, SCORE_SHORTCUTS, scoreErrorMessage, scoreFailure } from '../lib/gradingScores'
import type { SaveOutcome } from '../lib/gradingScores'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import VoiceGradingCommand from './VoiceGradingCommand'

interface Message { readonly text: string; readonly error: boolean; readonly field?: 'points' | 'comment' }

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}
function savedTime(updatedAt: string): string {
  const date = new Date(updatedAt)
  return Number.isNaN(date.getTime()) ? '' : ` at ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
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
    draftFromScore(data.myScores.find((score) => score.criterionId === criterion.criterion_id))])))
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
  const setDraft = (criterionId: string, change: Partial<ScoreDraft>) => setDrafts((previous) => {
    const next = new Map(previous)
    next.set(criterionId, { ...(previous.get(criterionId) ?? { points: '', comment: '' }), ...change })
    return next
  })
  const elementId = (part: string, criterionId: string) => `${id}-${part}-${criterionId}`
  const editDraft = (criterionId: string, change: Partial<ScoreDraft>) => {
    setMessage(criterionId, null)
    setDraft(criterionId, change)
  }

  // One microphone for the workspace; the selected criterion's command box uses it (voice grading).
  const speech = useSpeechRecognition({ lang: 'en-US' })

  /** Saves one action. A voice command passes its own points or comment instead of the typed draft. */
  const save = (action: ScoreAction, criterion: SavedCriterion, from: Partial<ScoreDraft> = {}): Promise<SaveOutcome> => {
    const criterionId = criterion.criterion_id
    if (pending.current || locked) return Promise.resolve('skipped')
    const clock = timing.current, at = now()
    const spent = (clock.totals.get(criterionId) ?? 0) + (clock.id === criterionId ? at - clock.since : 0)
    const draft = { ...(drafts.get(criterionId) ?? { points: '', comment: '' }), ...from }
    const built = buildScoreRequest(action, { submissionId, criterion, suggestion: suggestions.get(criterionId) ?? null,
      saved: saved.get(criterionId) ?? null, pointsText: draft.points, comment: draft.comment, timeSpentMs: spent })
    if (!built.ok) {
      const field = action === 'override' ? 'points' : action === 'annotate' ? 'comment' : undefined
      setMessage(criterionId, { text: built.error, error: true, field })
      if (field) document.getElementById(elementId(field, criterionId))?.focus()
      return Promise.resolve('invalid')
    }
    const abort = new AbortController()
    pending.current = abort
    setBusy(criterionId); setMessage(criterionId, null)
    return Promise.resolve().then(() => submitScore(built.body, abort.signal)).then((score): SaveOutcome => {
      if (abort.signal.aborted) return 'skipped'
      setSaved((previous) => new Map(previous).set(criterionId, score))
      setDraft(criterionId, draftAfterScoreSave(action, draft, saved.get(criterionId), score))
      clock.totals.set(criterionId, 0)
      if (clock.id === criterionId) clock.since = now()
      const result = action === 'annotate' ? 'Comment saved' : action === 'accept' ? 'Suggested score saved' : 'Score saved'
      setMessage(criterionId, { text: `${result} for ${criterion.name}. ${displayPoints(score.points)} of ${displayPoints(criterion.max_points)} points.`, error: false })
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
  const openCriterion = useCallback((criterionId: string, focus = false) => {
    selectCriterion(criterionId)
    requestAnimationFrame(() => {
      const card = document.getElementById(`${id}-score-${criterionId}`)?.closest('article')
      const region = card?.closest<HTMLElement>('.grading-workspace__rubric-scroll')
      if (!card || !region) return
      region.scrollTop += card.getBoundingClientRect().top - region.getBoundingClientRect().top - region.clientTop
      if (focus) card.querySelector<HTMLButtonElement>('h3 button')?.focus()
    })
  }, [id, selectCriterion])
  const move = useCallback((step: 1 | -1) => {
    const index = rubric.findIndex((criterion) => criterion.criterion_id === selectedCriterionId)
    const next = rubric[Math.min(rubric.length - 1, Math.max(0, index + step))]
    if (next && next.criterion_id !== selectedCriterionId) openCriterion(next.criterion_id, true)
  }, [openCriterion, rubric, selectedCriterionId])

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
  const nextUnscored = rubric.find((criterion) => !saved.has(criterion.criterion_id))
  const summary = <div className="grading-score__summary">
    {rubric.length > 0 && <>
      <p className="grading-score__totals" role="status">
        <strong>{scored.length} of {rubric.length} {rubric.length === 1 ? 'criterion' : 'criteria'} scored</strong>
        <span>{displayPoints((total / 100).toFixed(2))} / {displayPoints(data.totalPoints)} points</span>
      </p>
      <progress aria-label="Criteria with saved scores" value={scored.length} max={rubric.length} />
      {rubric.length > 1 && <label className="grading-score__picker">Choose a criterion
        <select name="criterion" value={selectedCriterionId ?? ''} onChange={(event) => openCriterion(event.target.value)}>
          {rubric.map((criterion) => <option key={criterion.criterion_id} value={criterion.criterion_id}>
            {criterion.position}. {criterion.name}{saved.has(criterion.criterion_id) ? ' · Scored' : ''}
          </option>)}
        </select>
      </label>}
    </>}
    {locked ? <p className="grading-score__locked">Final grades are approved. Scores are read-only.</p>
      : rubric.length > 0 && !nextUnscored && <p className="grading-score__complete">All criteria have a saved score. {rubric.some((criterion) =>
        hasScoreEdits(drafts.get(criterion.criterion_id), saved.get(criterion.criterion_id), criterion.max_points))
        ? 'Save your edits before leaving.' : 'Return to student submissions to continue.'}</p>}
  </div>

  const renderScore = (criterion: SavedCriterion, selected: boolean) => {
    const criterionId = criterion.criterion_id
    const score = saved.get(criterionId)
    const max = displayPoints(criterion.max_points)
    const draft = drafts.get(criterionId) ?? draftFromScore(score)
    const dirty = hasScoreEdits(draft, score, criterion.max_points)
    const status = score ? `Saved score · ${displayPoints(score.points)} / ${max}` : 'Unscored'
    const receipt = <p className="grading-score__line">
      <span className={score ? 'grading-score__badge grading-score__badge--saved' : 'grading-score__badge'}>{status}</span>
      {!locked && dirty && <span className="grading-score__draft">Unsaved changes</span>}
      {score && <span>{decisionLabel(score.decision)}{selected && savedTime(score.updatedAt)}</span>}
    </p>
    if (!selected || locked) return <div id={elementId('score', criterionId)}>{receipt}
      {locked && score?.comment && <p className="grading-score__saved-comment">{score.comment}</p>}</div>
    const suggestion = suggestions.get(criterionId)
    const message = messages.get(criterionId)
    const saving = busy === criterionId
    const disabled = busy !== null
    const commentPoints = score?.points ?? suggestion?.suggestedPoints
    return <div id={elementId('score', criterionId)} className="grading-score" role="group" aria-label={`Score criterion ${criterion.position}: ${criterion.name}`}>
      {receipt}
      <div>
        <label className="grading-score__label" htmlFor={elementId('points', criterionId)}>Your points</label>
        <div className="grading-score__entry">
          <input id={elementId('points', criterionId)} name="points" type="text" inputMode="decimal" autoComplete="off" aria-keyshortcuts="O"
            aria-describedby={`${elementId('range', criterionId)} ${elementId('message', criterionId)}`} aria-invalid={message?.field === 'points' || undefined}
            value={draft.points} disabled={disabled} placeholder={`0–${max}`}
            onChange={(event) => editDraft(criterionId, { points: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); void save('override', criterion) } else leaveField(event)
            }} />
          <span id={elementId('range', criterionId)}>out of {max}</span>
          <button type="button" className="grading-score__primary" disabled={disabled} onClick={() => { void save('override', criterion) }}>Save score</button>
        </div>
      </div>
      <p id={elementId('message', criterionId)} className={message?.error ? 'grading-score__error' : 'grading-score__status'} role={message?.error ? 'alert' : 'status'}>
        {saving ? 'Saving…' : message?.text ?? ''}</p>
      {score && nextUnscored && <button type="button" className="grading-score__next" disabled={disabled}
        onClick={() => openCriterion(nextUnscored.criterion_id, true)}>Go to unscored criterion {nextUnscored.position} →</button>}
      {criterion.levels.length > 0 && <div>
        <p className="grading-score__hint" id={elementId('levels', criterionId)}>Or choose a level to fill in the points.</p>
        <div className="grading-score__levels" role="group" aria-labelledby={elementId('levels', criterionId)}>
          {criterion.levels.map((level) => <button key={level.level_id} type="button" disabled={disabled}
            aria-pressed={normalizePoints(draft.points, criterion.max_points) === level.points}
            onClick={() => editDraft(criterionId, { points: displayPoints(level.points) })}>{level.label} · {displayPoints(level.points)}</button>)}
        </div>
      </div>}
      <label className="grading-score__label" htmlFor={elementId('comment', criterionId)}>Comment <span>(optional)</span>
        <textarea id={elementId('comment', criterionId)} name="comment" rows={2} autoComplete="off" maxLength={MAX_COMMENT_LENGTH}
          value={draft.comment} disabled={disabled} aria-keyshortcuts="C" aria-invalid={message?.field === 'comment' || undefined}
          aria-describedby={elementId('message', criterionId)} onChange={(event) => editDraft(criterionId, { comment: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void save('annotate', criterion) } else leaveField(event)
          }} /></label>
      {commentPoints !== undefined && draft.comment.trim() && <button type="button" className="grading-score__secondary" disabled={disabled}
        onClick={() => { void save('annotate', criterion) }}>Save comment with {displayPoints(commentPoints)} points</button>}
      {suggestion ? <div className="grading-score__suggestion">
        <strong>AI suggestion · {displayPoints(suggestion.suggestedPoints)} / {max}</strong>
        {suggestion.rationale && <p>{suggestion.rationale}</p>}
        <button type="button" aria-keyshortcuts="A" disabled={disabled} onClick={() => { void save('accept', criterion) }}>
          Save suggested score</button>
      </div> : <p className="grading-score__hint">No AI suggestion is available for this criterion.</p>}
      <details className="grading-score__tools"><summary>Voice commands and keyboard shortcuts</summary>
        <p className="grading-score__keys" aria-label="Keyboard shortcuts">
          {SCORE_SHORTCUTS.map(([key, label]) => <span key={key}><kbd>{key}</kbd> {label}</span>)}
        </p>
        <p className="grading-score__hint">Enter in the points field saves your score and comment. Ctrl+Enter or ⌘+Enter in the comment field saves the comment with the current saved or suggested points.</p>
        <VoiceGradingCommand key={`voice:${criterionId}`} criterion={criterion} suggestion={suggestion ?? null} saved={score ?? null}
          contextKey={`${submissionId}:${criterionId}:${score?.updatedAt ?? 'unscored'}`} speech={speech} disabled={disabled}
          onSave={(action, from) => save(action, criterion, from)}
          onDraftComment={(comment) => {
            setDraft(criterionId, { comment })
            setMessage(criterionId, { text: 'Comment added to your draft. Choose Save score to keep it with your points.', error: false })
          }} />
      </details>
    </div>
  }

  return <GradingRubricPanel rubric={rubric} selectedCriterionId={selectedCriterionId} onSelect={selectCriterion}
    summary={summary} renderScore={renderScore} evidence={evidence} />
}
