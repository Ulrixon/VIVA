import { useEffect, useMemo, useState } from 'react'
import VoiceCommandPreview from '../components/VoiceCommandPreview'
import { parseGradingCommand, toScoreProposal } from '../lib/gradingCommandParser'
import type { GradingCommand, GradingCommandContext } from '../lib/gradingCommandParser'
import { AI_UNAVAILABLE_MESSAGE, needsInterpreter, resolveGradingCommand } from '../lib/gradingCommandInterpreter'
import type { CommandInterpretation, GradingCommandInterpreter, ResolvedGradingCommand } from '../lib/gradingCommandInterpreter'
import type { VoiceCommandProposal } from '../lib/voiceCommandConfirmation'
import './GradingCommandParserPreview.css'

type AiMode = 'off' | 'understands' | 'not-understood' | 'unavailable'
const MAX_POINTS = 5
const EXAMPLES = ['give her 4', 'set score to three and a half', 'accept', 'add comment Clear explanation of recursion.',
  'set score to 7', 'give her 4 and add comment good job', 'she nailed it, full marks', 'hmm let me think']

// Stand-in for a backend AI interpreter: a few fixed readings, never a real model or network call.
const SAMPLE_READINGS: readonly [RegExp, (context: GradingCommandContext) => unknown][] = [
  [/nailed it|perfect answer|flawless/i, (context) => ({ kind: 'set-score', points: context.maxPoints })],
  [/half (?:credit|marks)/i, (context) => ({ kind: 'set-score', points: context.maxPoints / 2 })],
  [/go with (?:what )?the ai|the ai (?:is|was) right/i, () => ({ kind: 'accept' })],
]
function sampleInterpreter(mode: AiMode): GradingCommandInterpreter {
  return (text, context, signal) => new Promise<CommandInterpretation>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (mode === 'unavailable') return resolve({ status: 'unavailable' })
      const reading = mode === 'understands' ? SAMPLE_READINGS.find(([pattern]) => pattern.test(text)) : undefined
      resolve(reading ? { status: 'understood', command: reading[1](context) } : { status: 'not-understood' })
    }, mode === 'unavailable' ? 1500 : 900)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  })
}

function summary(command: GradingCommand): string {
  if (command.kind === 'accept') return `Accept the AI-suggested ${command.points} points`
  if (command.kind === 'set-score') return `Set the score to ${command.points} points`
  return `Add comment: “${command.text}”`
}

interface GradingCommandParserPreviewProps {
  /** Finalized words from the page's push-to-talk control, if any. */
  recognizedText?: string
  onRecognizedUsed?: () => void
}

/** Task 14.2 sample: parse a typed or recognized sentence, then confirm through 14.3. Local state only. */
export default function GradingCommandParserPreview({ recognizedText = '', onRecognizedUsed }: GradingCommandParserPreviewProps) {
  const [text, setText] = useState('')
  const [edit, setEdit] = useState(0)
  const [aiMode, setAiMode] = useState<AiMode>('off')
  const [suggested, setSuggested] = useState<number | null>(4)
  const [points, setPoints] = useState(3)
  const [revision, setRevision] = useState(0)
  const [comments, setComments] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [aiResult, setAiResult] = useState<{ edit: number; mode: AiMode; result: ResolvedGradingCommand } | null>(null)
  const [stopped, setStopped] = useState(-1)
  const context = useMemo<GradingCommandContext>(() => ({ maxPoints: MAX_POINTS, suggestedPoints: suggested }), [suggested])
  const contextKey = `command-demo:criterion-accuracy:revision-${revision}`
  const rules = useMemo(() => parseGradingCommand(text, context), [text, context])
  const wantsAi = !rules.ok && needsInterpreter(rules.reason) && aiMode !== 'off' && stopped !== edit

  useEffect(() => {
    if (!wantsAi) return
    const controller = new AbortController()
    // Short pause so typing does not send a request per keystroke.
    const timer = setTimeout(() => {
      resolveGradingCommand(text, context, sampleInterpreter(aiMode), controller.signal)
        .then((result) => setAiResult({ edit, mode: aiMode, result }), () => {})
    }, 400)
    return () => { clearTimeout(timer); controller.abort() }
  }, [wantsAi, text, context, aiMode, edit])

  const ai = wantsAi && aiResult?.edit === edit && aiResult.mode === aiMode ? aiResult.result : null
  const interpreting = wantsAi && ai === null
  const resolved: ResolvedGradingCommand | null = !text.trim() ? null
    : rules.ok ? { status: 'parsed', source: 'rules', command: rules.command }
      : ai ?? (interpreting ? null : { status: 'rejected', reason: rules.reason, message: rules.message, aiUnavailable: false })
  const command = resolved?.status === 'parsed' ? resolved.command : null
  const source = resolved?.status === 'parsed' ? resolved.source : null
  const proposal = useMemo<VoiceCommandProposal | null>(() => command && toScoreProposal(command, {
    id: `parsed-command-${edit}`, contextKey, criterionId: 'criterion-accuracy', criterionLabel: 'Accuracy',
    fromPoints: points, maxPoints: MAX_POINTS,
  }), [command, edit, contextKey, points])

  function change(next: string) {
    setText(next)
    setEdit((value) => value + 1)
  }
  function finish(message: string) {
    change('')
    setNotice(message)
  }
  function confirmScore(reviewed: VoiceCommandProposal) {
    if (reviewed.contextKey !== contextKey) throw new Error('Sample grade changed')
    setPoints(reviewed.toPoints)
    setRevision((value) => value + 1)
    finish(`Score set to ${reviewed.toPoints} in this tab only. No grade was saved.`)
  }

  return (
    <section id="grading-command-parser" className="grading-command-demo" aria-labelledby="grading-command-demo-heading">
      <header>
        <p className="grading-command-demo__badge">Task 14.2 · grading command parser</p>
        <h2 id="grading-command-demo-heading">Typed and spoken grading commands</h2>
        <p>Type a command, or hold the speech control above and use the recognized words. The parser turns the sentence into a structured command; nothing changes until you confirm it. Edit the text to correct a misheard command. Scores and comments here are local sample state, not saved grades.</p>
      </header>

      <div className="grading-command-demo__controls">
        <div><label htmlFor="grading-command-demo-suggestion">AI suggestion for Accuracy</label>
          <select id="grading-command-demo-suggestion" value={suggested === null ? 'none' : String(suggested)}
            onChange={(event) => setSuggested(event.target.value === 'none' ? null : Number(event.target.value))}>
            <option value="4">AI suggests 4 points</option><option value="none">No supported AI suggestion</option>
          </select></div>
        <div><label htmlFor="grading-command-demo-ai">AI fallback (sample)</label>
          <select id="grading-command-demo-ai" value={aiMode} onChange={(event) => setAiMode(event.target.value as AiMode)}>
            <option value="off">Off · standard commands only</option>
            <option value="understands">Sample AI · understands a few phrases</option>
            <option value="not-understood">Sample AI · does not understand</option>
            <option value="unavailable">Sample AI · service unavailable</option>
          </select></div>
        <div><label htmlFor="grading-command-demo-points">Accuracy points (keyboard)</label>
          <input id="grading-command-demo-points" type="number" min="0" max={MAX_POINTS} step="0.5" value={points}
            onChange={(event) => {
              const value = event.target.valueAsNumber
              if (Number.isFinite(value) && value >= 0 && value <= MAX_POINTS) { setPoints(value); setRevision((current) => current + 1) }
            }} /></div>
      </div>
      <p className="grading-command-demo__hint">The sample AI is a fixed list of readings in this page, not a model. Off matches the current deployment, where VIVA's backend cannot reach VT ARC.</p>

      <label htmlFor="grading-command-demo-text" className="grading-command-demo__label">Command</label>
      <div className="grading-command-demo__input">
        <input id="grading-command-demo-text" type="text" value={text} maxLength={1200} autoComplete="off"
          placeholder="e.g. give her 4" onChange={(event) => change(event.target.value)} />
        <button type="button" disabled={!recognizedText.trim()} onClick={() => { change(recognizedText.trim()); onRecognizedUsed?.() }}>Use recognized words</button>
      </div>
      <div className="grading-command-demo__examples" aria-label="Example commands">
        {EXAMPLES.map((example) => <button key={example} type="button" onClick={() => change(example)}>{example}</button>)}
      </div>

      <div className="grading-command-demo__result" role="status" aria-live="polite">
        {!text.trim() && <p>Say or type a command: “set score to 4”, “accept” or “add comment …”.</p>}
        {interpreting && <p className="grading-command-demo__working">Interpreting your command… <button type="button" onClick={() => setStopped(edit)}>Stop</button></p>}
        {resolved?.status === 'rejected' && <>
          <p className="grading-command-demo__error">{resolved.message}</p>
          {resolved.aiUnavailable && <p className="grading-command-demo__muted">{AI_UNAVAILABLE_MESSAGE}</p>}
        </>}
        {command && <>
          {source === 'ai' && <p className="grading-command-demo__ai">AI interpreted — check before confirming</p>}
          <p><strong>{summary(command)}</strong></p>
          <pre aria-label="Structured command">{JSON.stringify(command)}</pre>
        </>}
      </div>

      {proposal && <VoiceCommandPreview proposal={proposal} contextKey={contextKey} onConfirm={confirmScore}
        onCancel={() => finish('Command cancelled. Nothing changed.')} />}
      {command?.kind === 'add-comment' && <div className="grading-command-demo__comment" role="region" aria-label="Review comment">
        <p>Add this comment to Accuracy? (The 14.3 panel handles score changes only, so comments use this sample review.)</p>
        <div><button type="button" onClick={() => finish('Command cancelled. Nothing changed.')}>Cancel</button>
          <button type="button" className="grading-command-demo__confirm" onClick={() => {
            setComments((current) => [...current, command.text])
            finish('Comment added in this tab only. No grade was saved.')
          }}>Confirm</button></div>
      </div>}

      <div className="grading-command-demo__footer">
        <p>Accuracy: <strong data-testid="command-demo-points">{points}</strong> / {MAX_POINTS} points. Comments: <strong data-testid="command-demo-comments">{comments.length}</strong></p>
        {comments.length > 0 && <ul>{comments.map((comment, index) => <li key={index}>{comment}</li>)}</ul>}
        {notice && <p>{notice}</p>}
      </div>
    </section>
  )
}
