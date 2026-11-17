import { createSpeechRecognitionController } from './speechRecognition'
import type { RecognitionEnvironment, SpeechRecognitionSnapshot } from './speechRecognition'

export type RecordingTranscriptSnapshot = SpeechRecognitionSnapshot
export interface RecordingTranscriptControls extends RecordingTranscriptSnapshot {
  start(): boolean
  stop(): void
  cancel(): void
  reset(): void
}
export interface RecordingTranscriptController {
  getSnapshot(): RecordingTranscriptSnapshot
  getServerSnapshot(): RecordingTranscriptSnapshot
  subscribe(listener: () => void): () => void
  activate(): void
  deactivate(): void
  start(): boolean
  stop(): void
  cancel(): void
  reset(): void
}

export const RECORDING_TRANSCRIPT_MAX_CHARACTERS = 20_000

function recordingError(message: string | null): string | null {
  if (!message) return null
  if (message.includes('denied or blocked')) return 'Live transcript microphone permission was denied or blocked. Your video recording and typed response remain separate.'
  if (message.includes('No usable microphone')) return 'No usable microphone is available for live transcription. You can keep typing.'
  if (message.includes('No speech was detected')) return 'No speech was detected. Retry live transcription while recording, or keep typing.'
  if (message.includes('speech service is unavailable')) return 'The browser speech service is unavailable. Your video recording can continue; you can keep typing.'
  if (message.includes('language is not supported')) return 'This speech language is not supported by your browser. You can keep typing.'
  if (message.includes('did not become ready')) return 'Live transcription did not become ready. Retry while recording, or keep typing.'
  if (message.includes('did not finish')) return 'Live transcription did not finish. The last final words were kept; you can keep typing.'
  if (message.includes('result could not be read')) return 'The speech result could not be read. The last final words were kept; you can keep typing.'
  return 'Live transcription could not continue. The last final words were kept. Retry while recording, or keep typing.'
}

/**
 * One take's optional browser transcript. Creating/activating never opens a
 * microphone. The recording owner explicitly starts after a user-requested
 * recording begins, stops normally for late final results, and resets for a new
 * take. Explicit retries append new segments; they never erase earlier finals.
 */
export function createRecordingTranscriptController(options: {
  lang?: string
  environment?: RecognitionEnvironment | null
} = {}): RecordingTranscriptController {
  const speech = createSpeechRecognitionController(options)
  let snapshot: RecordingTranscriptSnapshot = speech.getSnapshot()
  let active = false
  let prefix = ''
  let overflowFinal: string | null = null
  const listeners = new Set<() => void>()

  function update(next: RecordingTranscriptSnapshot): void {
    if ((Object.keys(next) as (keyof RecordingTranscriptSnapshot)[]).every((key) => next[key] === snapshot[key])) return
    snapshot = Object.freeze(next)
    for (const listener of listeners) listener()
  }

  function sync(): void {
    const source = speech.getSnapshot()
    if (overflowFinal !== null) {
      update({ ...source, status: 'error', transcript: overflowFinal, interimTranscript: '',
        error: 'The live transcript reached its text limit. The last final words were kept; continue in the typed response.' })
      return
    }
    const transcript = [prefix, source.transcript].filter(Boolean).join(' ')
    if (transcript.length + source.interimTranscript.length > RECORDING_TRANSCRIPT_MAX_CHARACTERS) {
      overflowFinal = snapshot.transcript
      // Set the guard first: cancel synchronously notifies this subscriber.
      speech.cancel()
      sync()
      return
    }
    update({ ...source, transcript, error: recordingError(source.error) })
  }
  speech.subscribe(sync)

  function reset(): void {
    prefix = ''
    overflowFinal = null
    speech.reset()
    sync()
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: speech.getServerSnapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    activate() { active = true },
    // Hidden page: drop speech of a take still recording (the recorder discards it too); keep text once Stop was pressed.
    deactivate() { active = false; if (['starting', 'listening'].includes(snapshot.status)) reset(); else speech.cancel() },
    start() {
      if (!active || !snapshot.supported || overflowFinal !== null || ['starting', 'listening', 'stopping'].includes(snapshot.status)) return false
      prefix = snapshot.transcript
      // reset retires the old recognition instance and makes stale events inert.
      speech.reset()
      if (!active) return false
      return speech.start()
    },
    stop: speech.stop,
    cancel: speech.cancel,
    reset,
  }
}
