import { useId } from 'react'
import type { RecordingTranscriptControls } from '../hooks/useRecordingTranscript'
import './RecordingTranscript.css'

export interface RecordingTranscriptProps {
  speech: RecordingTranscriptControls
  recording: boolean
  typedValue: string
  onTypedChange(value: string): void
  enabled?: boolean
  disabled?: boolean
}

function statusText(speech: RecordingTranscriptControls, recording: boolean, enabled: boolean): string {
  if (!enabled) return 'Live transcription is off. You can still type your response.'
  if (!speech.supported) return 'Live transcription is unavailable in this browser. You can still record video and type your response.'
  switch (speech.status) {
    case 'starting': return 'Starting live transcription…'
    case 'listening': return 'Listening for live transcript…'
    case 'stopping': return 'Finishing the last words…'
    case 'error': return 'Live transcription stopped. Final words and typed notes are kept.'
    default: return recording ? 'Live transcription is paused. Start it to continue.'
      : speech.transcript ? 'Transcript kept for this take.' : 'Live transcription starts only after you begin recording.'
  }
}

/** Controlled, local-only transcript display. Recognition never replaces typed text. */
export default function RecordingTranscript({ speech, recording, typedValue, onTypedChange,
  enabled = true, disabled = false }: RecordingTranscriptProps) {
  const id = useId()
  const busy = ['starting', 'listening', 'stopping'].includes(speech.status)
  const canStart = recording && enabled && !disabled && speech.supported && !busy
  return <section className="recording-transcript" aria-labelledby={`${id}-heading`}>
    <header><h3 id={`${id}-heading`}>Live transcript</h3>
      <p className="recording-transcript__privacy">Optional browser speech recognition may send audio to your browser provider for processing. It may use your browser’s default microphone, even when you select a different microphone for video.</p>
      <p className="recording-transcript__status" role="status">{statusText(speech, recording, enabled)}</p>
    </header>
    <div className="recording-transcript__buttons">
      <button type="button" disabled={!canStart} onClick={() => { if (canStart) speech.start() }}>
        {speech.status === 'error' ? 'Retry live transcript' : 'Start live transcript'}
      </button>
      <button type="button" disabled={!enabled || disabled || !['starting', 'listening'].includes(speech.status)} onClick={speech.stop}>Stop live transcript</button>
    </div>
    {speech.error && <p className="recording-transcript__error" role="alert">{speech.error}</p>}
    <div className="recording-transcript__words" role="log" aria-label="Final transcript" aria-live="polite" aria-relevant="text" aria-atomic="true">
      {speech.transcript || <span className="recording-transcript__empty">Final words will appear here.</span>}
    </div>
    {speech.interimTranscript && <p className="recording-transcript__interim" aria-label="Interim transcript">{speech.interimTranscript} <span>(interim)</span></p>}
    <label htmlFor={`${id}-typed`}>Typed response (optional)</label>
    <textarea id={`${id}-typed`} rows={4} value={typedValue} disabled={disabled}
      aria-describedby={`${id}-help`} onChange={(event) => onTypedChange(event.currentTarget.value)} />
    <p id={`${id}-help`} className="recording-transcript__help">Typing stays separate from recognized words. Check the transcript for mistakes. These words are local to this take and are not saved to the backend.</p>
  </section>
}
