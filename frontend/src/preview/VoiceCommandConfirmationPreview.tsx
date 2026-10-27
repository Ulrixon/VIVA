import { useEffect, useRef, useState } from 'react'
import VoiceCommandPreview from '../components/VoiceCommandPreview'
import type { VoiceCommandProposal } from '../lib/voiceCommandConfirmation'
import './VoiceCommandConfirmationPreview.css'

type Target = 'answer-a' | 'answer-b'
interface SampleGrade { points: number; revision: number; uncertain: boolean }
interface SampleModel { target: Target; grades: Record<Target, SampleGrade> }
const MAX_POINTS = 5

function initialModel(): SampleModel {
  return { target: 'answer-a', grades: {
    'answer-a': { points: 2, revision: 0, uncertain: false },
    'answer-b': { points: 1, revision: 0, uncertain: false },
  } }
}
function contextFor(model: SampleModel): string {
  return `sample-grader:${model.target}:criterion-2:revision-${model.grades[model.target].revision}`
}

/** Samples exercise confirmation only; no parser, Auth, API or persistence. */
export default function VoiceCommandConfirmationPreview() {
  const [model, setModel] = useState(initialModel)
  const live = useRef(model)
  const serial = useRef(0)
  const mounted = useRef(false)
  const [proposal, setProposal] = useState<VoiceCommandProposal | null>(null)
  const [outcome, setOutcome] = useState<'success' | 'reject'>('success')
  const [busy, setBusy] = useState(false)
  const [calls, setCalls] = useState(0)
  const [completed, setCompleted] = useState(0)
  const [notes, setNotes] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const grade = model.grades[model.target]

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  function update(next: SampleModel) {
    live.current = next
    setModel(next)
  }

  function changeTarget(target: Target) {
    if (busy) return
    update({ ...live.current, target })
    setProposal(null)
    setNotice('Sample target changed. Any unconfirmed action was discarded without calling the handler.')
  }

  function changePoints(points: number) {
    const current = live.current
    const saved = current.grades[current.target]
    if (busy || saved.uncertain || !Number.isFinite(points) || points < 0 || points > MAX_POINTS) return
    update({ ...current, grades: { ...current.grades,
      [current.target]: { ...saved, points, revision: saved.revision + 1 },
    } })
    setProposal(null)
    setNotice('Keyboard score changed in this tab. Any earlier unconfirmed action was discarded.')
  }

  function propose(invalid = false) {
    const current = live.current
    const saved = current.grades[current.target]
    if (busy || saved.uncertain || (!invalid && saved.points >= MAX_POINTS)) return
    setProposal(Object.freeze({
      id: `sample-command-${++serial.current}`,
      contextKey: contextFor(current), kind: 'change-criterion-score',
      criterionId: 'criterion-2', criterionLabel: 'criterion 2',
      fromPoints: saved.points, toPoints: invalid ? MAX_POINTS + 1 : Math.min(MAX_POINTS, saved.points + 1),
      maxPoints: MAX_POINTS,
    }))
    setNotice('Sample object proposed only. No confirmation handler has been called by proposing it.')
  }

  async function confirm(command: VoiceCommandProposal) {
    const current = live.current
    const target = current.target
    const before = current.grades[target]
    const mode = outcome
    setCalls((count) => count + 1)
    if (busy || command.contextKey !== contextFor(current) || command.fromPoints !== before.points || before.uncertain) {
      throw new Error('Synthetic stale command rejected')
    }
    setBusy(true)
    setNotice('The injected sample handler was called after Confirm. It has no backend or database connection.')
    try {
      // Deliberately delayed so reviewers can inspect the one-attempt lock.
      await new Promise<void>((resolve) => setTimeout(resolve, 600))
      if (!mounted.current) return
      const latest = live.current
      if (command.contextKey !== contextFor(latest) || latest.grades[target].points !== before.points) {
        throw new Error('Synthetic context changed')
      }
      if (mode === 'reject') throw new Error('Synthetic handler rejection')
      update({ ...latest, grades: { ...latest.grades,
        [target]: { points: command.toPoints, revision: before.revision + 1, uncertain: false },
      } })
      setCompleted((count) => count + 1)
      setProposal(null)
      setNotice('Sample handler completed in this tab only. No real grade, API or database was saved.')
    } catch {
      if (mounted.current) {
        const latest = live.current
        update({ ...latest, grades: { ...latest.grades,
          [target]: { ...latest.grades[target], uncertain: true },
        } })
        setNotice('Sample handler failed. Use Reload synthetic grade before proposing another action for this target; real saves would require authoritative reconciliation.')
      }
      throw new Error('Synthetic handler did not complete')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  function cancel(command: VoiceCommandProposal) {
    setProposal((current) => current?.id === command.id ? null : current)
    setNotice('Proposed action cancelled. The confirmation handler was not called by cancellation.')
  }

  function reloadSyntheticGrade() {
    if (busy) return
    const current = live.current
    const saved = current.grades[current.target]
    update({ ...current, grades: { ...current.grades,
      [current.target]: { ...saved, revision: saved.revision + 1, uncertain: false },
    } })
    setProposal(null)
    setNotice('Synthetic grade reloaded in memory with a fresh context revision. This is not a real backend reload or rollback.')
  }

  return (
    <section id="voice-command-confirmation" className="voice-command-demo" aria-labelledby="voice-command-demo-heading">
      <header className="voice-command-demo__header">
        <p className="voice-command-demo__badge">Task 14.3 · sample command confirmation</p>
        <h2 id="voice-command-demo-heading">Voice-command confirmation</h2>
        <p>Sample command objects only. Wei-Ju's task 14.2 parser is not connected, and recognized speech never automatically creates or confirms an action here. This demonstrates confirmation, not end-to-end grade persistence.</p>
      </header>
      <div className="voice-command-demo__controls">
        <div>
          <label htmlFor="voice-command-demo-target">Sample grading target</label>
          <select id="voice-command-demo-target" value={model.target} disabled={busy} onChange={(event) => changeTarget(event.target.value as Target)}>
            <option value="answer-a">Synthetic answer A</option><option value="answer-b">Synthetic answer B</option>
          </select>
        </div>
        <div>
          <label htmlFor="voice-command-demo-outcome">Injected confirmation outcome</label>
          <select id="voice-command-demo-outcome" value={outcome} disabled={busy} onChange={(event) => setOutcome(event.target.value as typeof outcome)}>
            <option value="success">Success in memory only</option><option value="reject">Reject · require synthetic reload</option>
          </select>
        </div>
      </div>
      <div className="voice-command-demo__layout">
        <div className="voice-command-demo__grading">
          <h3>Independent keyboard controls</h3>
          <label htmlFor="voice-command-demo-points">Criterion 2 points (keyboard)
            <input id="voice-command-demo-points" type="number" min="0" max={MAX_POINTS} step="0.5"
              value={grade.points} disabled={busy || grade.uncertain} onChange={(event) => changePoints(event.target.valueAsNumber)} />
          </label>
          <div className="voice-command-demo__notes">
            <label htmlFor="voice-command-demo-notes">Sample command-demo notes</label>
            <textarea id="voice-command-demo-notes" rows={4} value={notes} onChange={(event) => setNotes(event.target.value)} />
          </div>
          <p>Notes remain editable without speech or a pending proposal. Points are local sample state, not a grading API contract.</p>
        </div>
        <div className="voice-command-demo__confirmation">
          <div className="voice-command-demo__actions">
            <button type="button" disabled={busy || grade.uncertain || grade.points >= MAX_POINTS} onClick={() => propose()}>Propose sample increase</button>
            <button type="button" disabled={busy || grade.uncertain} onClick={() => propose(true)}>Propose out-of-range sample</button>
          </div>
          <VoiceCommandPreview proposal={proposal} contextKey={contextFor(model)} onConfirm={confirm} onCancel={cancel} />
        </div>
      </div>
      <div className="voice-command-demo__footer">
        <p>Injected confirmation handler calls: <strong data-testid="command-handler-calls">{calls}</strong>. Completed local score changes: <strong data-testid="command-completed">{completed}</strong>.</p>
        {notice && <p role="status" aria-live="polite">{notice}</p>}
        <button type="button" disabled={busy} onClick={reloadSyntheticGrade}>Reload synthetic grade</button>
        <p>Reload resets only this synthetic target's confirmation gate. A real grader must preserve per-target operation/reconciliation state, authorize the action and verify revisions/idempotency on the server. No real API, Auth, database, browser storage, audio or student data is used by this demo.</p>
      </div>
    </section>
  )
}
