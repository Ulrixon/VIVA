import { useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import './GraderIntervalsPanel.css'
import { useGradingWorkspace } from '../hooks/useGradingWorkspace'
import type { DraftStore, IntervalAction, IntervalDraft, IntervalError } from '../lib/graderIntervals'
import {
  browserDraftStore, formatIntervalTime, intervalReducer, markEndError, MAX_INTERVALS, MAX_NOTE_LENGTH,
  parseDraft, serializeDraft, toMs,
} from '../lib/graderIntervals'

const ERRORS: Record<Exclude<IntervalError, null>, string> = {
  'no-start': 'Mark a start time first.',
  'end-before-start': 'The end must be after the start. Play forward, then mark the end again.',
  limit: `You can mark up to ${MAX_INTERVALS} intervals on one submission.`,
}
const NO_TIME = 'The video time is not available yet. Wait for the video to load.'

let fallbackId = 0
function newId(): string {
  try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID() } catch { /* fall through */ }
  fallbackId += 1
  return `interval-${Date.now()}-${fallbackId}`
}

/**
 * Task 11.8: the grader marks their own start/end intervals on the video.
 * Mark start / Mark end sit on the tab row under the video, and the interval list is a
 * tab beside the transcript, so the video and transcript keep their room. Marks stay
 * in this browser until /SubmitScore (task 12.2) saves them.
 */
export default function GraderIntervalsPanel({ actorId, transcript, store, initial, initialTab = 'transcript' }: {
  actorId: string
  /** The transcript panel; kept mounted while the intervals tab is shown. */
  transcript: ReactNode
  /** Test seam; defaults to localStorage keyed by grader and submission. */
  store?: DraftStore
  /** Test seam for server rendering. */
  initial?: IntervalDraft
  initialTab?: 'transcript' | 'intervals'
}) {
  const { submissionId, data, selectedCriterionId, getCurrentTime, seekTo } = useGradingWorkspace()
  const criteria = data.rubric
  const criterionIds = useMemo(() => criteria.map((criterion) => criterion.criterion_id), [criteria])
  const draftStore = useMemo(() => store ?? browserDraftStore(actorId, submissionId), [store, actorId, submissionId])
  const [draft, setDraft] = useState<IntervalDraft>(() => initial ?? parseDraft(draftStore.load(), criterionIds))
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [tab, setTab] = useState(initialTab)
  const id = useId()
  const names = useMemo(() => new Map(criteria.map((criterion, index) => [criterion.criterion_id, `${index + 1}. ${criterion.name}`])), [criteria])

  // Save on every change, so a reload shows the same marks.
  const dispatch = (action: IntervalAction) => {
    const next = intervalReducer(draft, action)
    if (next === draft) return next
    setDraft(next)
    const empty = next.intervals.length === 0 && next.pendingStartMs === null
    setSaveFailed(!draftStore.save(empty ? null : serializeDraft(next)))
    return next
  }
  const markStart = () => {
    const ms = toMs(getCurrentTime())
    if (ms === null) { setMessage({ text: NO_TIME, error: true }); return }
    setMessage(null); dispatch({ type: 'mark-start', ms })
  }
  const markEnd = () => {
    const ms = toMs(getCurrentTime())
    if (ms === null) { setMessage({ text: NO_TIME, error: true }); return }
    const refused = markEndError(draft, ms)
    if (refused) { setMessage({ text: ERRORS[refused], error: true }); return }
    const start = draft.pendingStartMs ?? 0
    const next = dispatch({ type: 'mark-end', ms, criterionId: selectedCriterionId, id: newId() })
    setMessage({ text: `Added ${formatIntervalTime(start)}–${formatIntervalTime(ms)}. ${next.intervals.length} marked.`, error: false })
  }
  const pending = draft.pendingStartMs
  const selectedName = selectedCriterionId ? names.get(selectedCriterionId) : null
  const status = message?.text ?? (pending !== null
    ? `Start at ${formatIntervalTime(pending)}. Play to the end of the evidence, then Mark end.`
    : `New intervals link to ${selectedName ? `criterion ${selectedName}` : 'the whole submission'}.`)
  const count = draft.intervals.length

  return <div className="grader-evidence-tabs">
    <div className="grader-evidence-tabs__header">
      <div className="grader-evidence-tabs__list" role="tablist" aria-label="Transcript and marked intervals">
        <button type="button" role="tab" id={`${id}-transcript-tab`} aria-controls={`${id}-transcript`} aria-selected={tab === 'transcript'}
          tabIndex={tab === 'transcript' ? 0 : -1} onClick={() => setTab('transcript')}>Transcript</button>
        <button type="button" role="tab" id={`${id}-intervals-tab`} aria-controls={`${id}-intervals`} aria-selected={tab === 'intervals'}
          tabIndex={tab === 'intervals' ? 0 : -1} onClick={() => setTab('intervals')}>My intervals ({count})</button>
      </div>
      <p className={message?.error ? 'grader-intervals__error' : 'grader-intervals__status'} role={message?.error ? 'alert' : 'status'} title={status}>{status}</p>
      <div className="grader-intervals__actions" role="group" aria-label="Mark a video interval">
        <button type="button" onClick={markStart}>{pending === null ? 'Mark start' : 'Mark start again'}</button>
        <button type="button" onClick={markEnd} disabled={pending === null}>Mark end</button>
        {pending !== null && <button type="button" onClick={() => { setMessage(null); dispatch({ type: 'cancel' }) }}>Cancel</button>}
      </div>
    </div>
    {saveFailed && <p className="grader-intervals__error" role="alert">This browser could not save your intervals. They will be lost if you reload before submitting the score.</p>}
    <div role="tabpanel" id={`${id}-transcript`} aria-labelledby={`${id}-transcript-tab`} hidden={tab !== 'transcript'} className="grader-evidence-tabs__panel">
        {transcript}
      </div>
    <section role="tabpanel" id={`${id}-intervals`} aria-labelledby={`${id}-intervals-tab`} hidden={tab !== 'intervals'}
        className="grader-evidence-tabs__panel grader-intervals">
        <h2>My marked intervals</h2>
        {count === 0
          ? <p className="grader-intervals__empty">No intervals yet. Use Mark start and Mark end under the video while it plays.</p>
          : <ol className="grader-intervals__list" aria-label="Marked intervals">
            {draft.intervals.map((interval) => {
              const range = `${formatIntervalTime(interval.startMs)}–${formatIntervalTime(interval.endMs)}`
              const linked = interval.criterionId !== null && interval.criterionId === selectedCriterionId
              return <li key={interval.id} className={`grader-intervals__item${linked ? ' grader-intervals__item--selected' : ''}`}>
                <button type="button" className="grader-intervals__time" onClick={() => seekTo(interval.startMs / 1000)}
                  aria-label={`Play from ${formatIntervalTime(interval.startMs)}, interval ${range}`}>{range}</button>
                <select aria-label={`Criterion for interval ${range}`} value={interval.criterionId ?? ''}
                  onChange={(event) => dispatch({ type: 'set-criterion', id: interval.id, criterionId: event.target.value || null })}>
                  <option value="">Whole submission</option>
                  {criteria.map((criterion) => <option key={criterion.criterion_id} value={criterion.criterion_id}>{names.get(criterion.criterion_id)}</option>)}
                </select>
                <input type="text" aria-label={`Note for interval ${range}`} placeholder="Note (optional)" maxLength={MAX_NOTE_LENGTH}
                  value={interval.note} onChange={(event) => dispatch({ type: 'set-note', id: interval.id, note: event.target.value })} />
                <button type="button" className="grader-intervals__remove" onClick={() => dispatch({ type: 'remove', id: interval.id })}
                  aria-label={`Delete interval ${range}`}>Delete</button>
              </li>
            })}
          </ol>}
        <p className="grader-intervals__help">Only you see your intervals. They are kept in this browser and saved with each score you submit for this submission.</p>
    </section>
  </div>
}
