import { useCallback, useEffect, useRef, useState } from 'react'
import ExamRecorder from './ExamRecorder'
import RecordingTranscript from './RecordingTranscript'
import { useExamRecorder } from '../hooks/useExamRecorder'
import type { ExamRecorderControls, RecordedExamTake } from '../hooks/useExamRecorder'
import { useRecordingTranscript } from '../hooks/useRecordingTranscript'
import type { RecordingFile } from '../lib/recordingSubmission'

export interface RecordingAnswerState {
  take: RecordedExamTake | null
  transcript: string
  status: ExamRecorderControls['status']
  speechBusy: boolean
}
export interface RestoredRecordingAnswer { take: RecordingFile | null; transcript: string }
interface Props {
  answerKey: string
  contextKey: string
  description: string
  active: boolean
  disabled: boolean
  transcriptionEnabled: boolean
  initial?: RestoredRecordingAnswer
  onChange(key: string, value: RecordingAnswerState): void
  claimCapture?(key: string): boolean
  releaseCapture?(key: string): void
}

/** Each answer owns its devices, preview URL and speech lifecycle. Hidden answers never start capture. */
export default function RecordingAnswerCard({ answerKey, contextKey, description, active, disabled,
  transcriptionEnabled, initial, onChange, claimCapture, releaseCapture }: Props) {
  const recorder = useExamRecorder()
  const [generation, setGeneration] = useState(0)
  const [typed, setTyped] = useState(initial?.transcript ?? '')
  const [restored, setRestored] = useState<RecordedExamTake | null>(null)
  const restoredUrl = useRef<string | null>(null)
  const speech = useRecordingTranscript({ contextKey: `${contextKey}:${answerKey}:${generation}` })
  const { start: startSpeech, stop: stopSpeech, cancel: cancelSpeech, reset: resetSpeech } = speech
  useEffect(() => () => releaseCapture?.(answerKey), [releaseCapture, answerKey])

  useEffect(() => {
    if (!initial?.take) return
    const initialTake = initial.take
    const previewUrl = URL.createObjectURL(initialTake.file)
    let active = true
    restoredUrl.current = previewUrl
    // Publish after commit; a retired StrictMode effect cannot publish its revoked URL.
    queueMicrotask(() => { if (active) setRestored({ ...initialTake, previewUrl }) })
    return () => {
      active = false
      if (restoredUrl.current === previewUrl) {
        URL.revokeObjectURL(previewUrl)
        restoredUrl.current = null
      }
    }
  }, [initial?.take])

  const clearRestored = () => {
    if (restoredUrl.current) URL.revokeObjectURL(restoredUrl.current)
    restoredUrl.current = null
    setRestored(null)
  }
  const replace = () => {
    clearRestored()
    resetSpeech()
    setTyped('')
    setGeneration((value) => value + 1)
  }
  const take = recorder.take ?? restored
  const status = restored && recorder.status === 'idle' ? 'ready' : recorder.status
  const controls: ExamRecorderControls = {
    ...recorder, take, status, elapsedMs: restored ? restored.durationMs : recorder.elapsedMs,
    start: (selection) => {
      if (disabled || !active || claimCapture?.(answerKey) === false) return false
      replace(); const started = recorder.start(selection)
      if (!started) releaseCapture?.(answerKey)
      return started
    },
    reRecord: (selection) => {
      if (disabled || !active || claimCapture?.(answerKey) === false) return false
      replace(); const started = recorder.reRecord(selection)
      if (!started) releaseCapture?.(answerKey)
      return started
    },
    discard: () => { if (disabled || !active) return; replace(); recorder.discard() },
    cancel: () => { cancelSpeech(); recorder.cancel() },
  }
  const recordingStart = useCallback(() => { if (transcriptionEnabled && active) startSpeech() }, [transcriptionEnabled, active, startSpeech])
  const recordingStop = useCallback(() => stopSpeech(), [stopSpeech])
  useEffect(() => { if (!transcriptionEnabled || !active) cancelSpeech() }, [transcriptionEnabled, active, cancelSpeech])
  const transcript = [speech.transcript.trim(), typed.trim()].filter(Boolean).join('\n\n')
  const speechBusy = ['starting', 'listening', 'stopping'].includes(speech.status)
  useEffect(() => { onChange(answerKey, { take, transcript, status, speechBusy }) }, [onChange, answerKey, take, transcript, status, speechBusy])

  return <>
    <ExamRecorder recorder={controls} description={description} disabled={disabled || !active}
      onRecordingStart={recordingStart} onRecordingStop={recordingStop} />
    <RecordingTranscript speech={speech} recording={recorder.status === 'recording'} enabled={transcriptionEnabled && active}
      typedValue={typed} onTypedChange={setTyped} disabled={disabled || !active} />
  </>
}
