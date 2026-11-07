import { useState } from 'react'
import type { FormEvent } from 'react'
import PushToTalkButton from '../components/PushToTalkButton'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import GradingCommandParserPreview from './GradingCommandParserPreview'
import VoiceCommandConfirmationPreview from './VoiceCommandConfirmationPreview'
import './SpeechCapturePreview.css'

/** Local review surface, not the missing production grader or a grading API. */
export default function SpeechCapturePreview() {
  const speech = useSpeechRecognition({ lang: 'en-US' })
  const [notes, setNotes] = useState('')
  const [score, setScore] = useState('')
  const [saved, setSaved] = useState<{ notes: string; score: number } | null>(null)
  const [disabled, setDisabled] = useState(false)
  const busy = ['starting', 'listening', 'stopping'].includes(speech.status)

  function saveSample(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const numeric = Number(score)
    if (score.trim() !== '' && Number.isFinite(numeric) && numeric >= 0 && numeric <= 5) {
      setSaved({ notes, score: numeric })
    }
  }

  function insertWords() {
    if (busy || !speech.transcript.trim()) return
    setNotes((current) => `${current}${current && !/\s$/.test(current) ? ' ' : ''}${speech.transcript.trim()}`)
    speech.reset()
    setSaved(null)
  }

  return (
    <main className="speech-capture-preview">
      <header>
        <p className="speech-capture-preview__eyebrow">Task 14.1 · grader input preview</p>
        <h1>Push-to-talk speech capture</h1>
        <p>This uses your browser's real speech service only when you hold the control. Use synthetic speech for testing, not real student information. Nothing is submitted to VIVA, and refreshing clears this page's draft.</p>
        <p>The production grader interface is not on main yet. This page demonstrates the reusable hook/button and ordinary keyboard grading inputs; it is not a production grading screen or a hosted persistence test.</p>
      </header>

      <section className="speech-capture-preview__panel" aria-labelledby="speech-capture-heading">
        <h2 id="speech-capture-heading">Optional speech input</h2>
        <label className="speech-capture-preview__check"><input type="checkbox" checked={disabled} onChange={(event) => setDisabled(event.target.checked)} /> Disable speech control (keyboard inputs stay available)</label>
        <PushToTalkButton speech={speech} disabled={disabled} />
        <div className="speech-capture-preview__actions">
          <button type="button" disabled={busy || !speech.transcript.trim()} onClick={insertWords}>Insert recognized words into notes</button>
          <button type="button" onClick={speech.reset} disabled={!speech.transcript && !speech.interimTranscript && !speech.error}>Clear recognized words</button>
        </div>
        <p>Recognition never executes grading commands or changes a score. Only finalized words can be inserted; review and edit them before saving. Typing is always available, including when microphone permission is denied.</p>
      </section>

      <section className="speech-capture-preview__panel" aria-labelledby="sample-grading-heading">
        <h2 id="sample-grading-heading">Keyboard grading example</h2>
        <form onSubmit={saveSample}>
          <label htmlFor="sample-grading-notes">Grading notes (keyboard fallback)</label>
          <textarea id="sample-grading-notes" rows={6} value={notes} onChange={(event) => { setNotes(event.target.value); setSaved(null) }} placeholder="Type feedback here, with or without speech support." />
          <label htmlFor="sample-grading-score">Sample rubric score (0–5)</label>
          <input id="sample-grading-score" type="number" min="0" max="5" step="0.5" required value={score} onChange={(event) => { setScore(event.target.value); setSaved(null) }} />
          <button type="submit">Save sample grade</button>
        </form>
        <p>This save is React memory only: no API, authentication, student record, browser storage or database write. The 0–5 example is not a proposed grading API contract.</p>
        {saved && <div role="status"><p>Sample saved locally for this preview only.</p><pre aria-label="Saved sample grade">{JSON.stringify(saved, null, 2)}</pre></div>}
      </section>
      <VoiceCommandConfirmationPreview />
      <GradingCommandParserPreview recognizedText={busy ? '' : speech.transcript} onRecognizedUsed={speech.reset} />
    </main>
  )
}
