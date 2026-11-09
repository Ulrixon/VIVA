import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { applySpeakerMapping, formatTranscriptTime, SPEAKER_LABELS, TranscriptApiError } from '../lib/submissionTranscriptApi'
import type { SubmissionTranscript, SubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import './SubmissionTranscriptPanel.css'

export type TranscriptLoadState =
  | { status: 'loading' }
  | { status: 'ready'; transcript: SubmissionTranscript }
  | { status: 'not-ready'; message: string }
  | { status: 'error'; message: string }

type LoadState = TranscriptLoadState

function message(error: unknown, fallback: string): string {
  return error instanceof TranscriptApiError ? error.message : fallback
}

/**
 * Task 10.3/10.5: the speaker-labelled transcript next to the video. Clicking
 * a segment seeks the video to it; "Swap speakers" fixes reversed Examiner and
 * Student labels through POST /SwapSpeakers. Access is decided by the API.
 */
export default function SubmissionTranscriptPanel({ submissionId, api, onSeek, initial, onAccessFailure, submissionStatus }: {
  submissionId: string
  api: SubmissionTranscriptApi
  onSeek?: (seconds: number) => void
  /** Server rendering and tests only; the panel otherwise loads on mount. */
  initial?: LoadState
  /** Workspace owners clear private rubric/media when authorization changes. */
  onAccessFailure?: (status: number) => void
  submissionStatus?: string
}) {
  const headingId = useId()
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<{ owner: string; api: SubmissionTranscriptApi; attempt: number; state: LoadState } | null>(null)
  const state: LoadState = view?.owner === submissionId && view.api === api && view.attempt === attempt ? view.state : initial ?? { status: 'loading' }
  const [swap, setSwap] = useState<{ owner: string; api: SubmissionTranscriptApi; saving: boolean; error: string | null; message: string }>({ owner: submissionId, api, saving: false, error: null, message: '' })
  const swapState = swap.owner === submissionId && swap.api === api ? swap : { saving: false, error: null, message: '' }
  const swapping = useRef<AbortController | null>(null)
  const swapTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const accessFailure = useRef(onAccessFailure)
  const currentStatus = useRef(submissionStatus)
  useLayoutEffect(() => { accessFailure.current = onAccessFailure; currentStatus.current = submissionStatus }, [onAccessFailure, submissionStatus])

  useEffect(() => {
    const controller = new AbortController()
    const publish = (next: LoadState) => { if (!controller.signal.aborted) setView({ owner: submissionId, api, attempt, state: next }) }
    queueMicrotask(() => { if (!controller.signal.aborted) setSwap({ owner: submissionId, api, saving: false, error: null, message: '' }) })
    const timer = setTimeout(() => {
      controller.abort()
      setView({ owner: submissionId, api, attempt, state: { status: 'error', message: 'Loading the transcript timed out. Check your connection and reload the transcript.' } })
    }, 20000)
    api.load(submissionId, controller.signal).then(
      (transcript) => publish({ status: 'ready', transcript }),
      (error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof TranscriptApiError && [401, 403, 404].includes(error.status)) accessFailure.current?.(error.status)
        const text = message(error, 'The transcript could not be loaded. Check your connection and retry.')
        const notReady = error instanceof TranscriptApiError && error.kind === 'not-ready'
        const pendingMessage = currentStatus.current === 'error' ? 'Transcription failed. Check again for updated results or ask your instructor for help.'
          : currentStatus.current === 'transcribing' ? 'Transcript processing. Check again for updates.'
            : currentStatus.current === 'uploaded' ? 'Waiting for transcription. Check again for updates.' : text
        publish(notReady ? { status: 'not-ready', message: pendingMessage } : { status: 'error', message: text })
      },
    ).finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer); controller.abort(); swapping.current?.abort(); swapping.current = null
      if (swapTimeout.current !== null) clearTimeout(swapTimeout.current)
      swapTimeout.current = null
    }
  }, [api, submissionId, attempt])

  async function swapSpeakers(transcript: SubmissionTranscript) {
    if (swapping.current) return
    const controller = new AbortController()
    swapping.current = controller
    const want = !transcript.speakersSwapped
    setSwap({ owner: submissionId, api, saving: true, error: null, message: '' })
    const timer = setTimeout(() => {
      if (swapping.current !== controller) return
      swapping.current = null; swapTimeout.current = null; controller.abort()
      setSwap({ owner: submissionId, api, saving: false, error: 'The speaker swap may not have been saved. Reload the transcript to check before trying again.', message: '' })
    }, 20000)
    swapTimeout.current = timer
    try {
      const mapping = await api.swap(submissionId, want, controller.signal)
      if (controller.signal.aborted) return
      setView({ owner: submissionId, api, attempt, state: { status: 'ready', transcript: applySpeakerMapping(transcript, mapping) } })
      setSwap({ owner: submissionId, api, saving: false, error: null, message: want ? 'Speaker labels swapped.' : 'Original speaker labels restored.' })
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof TranscriptApiError && [401, 403, 404].includes(error.status)) accessFailure.current?.(error.status)
      setSwap({ owner: submissionId, api, saving: false, error: message(error, 'The speaker swap may not have been saved. Reload the transcript to check.'), message: '' })
    } finally {
      clearTimeout(timer)
      if (swapTimeout.current === timer) swapTimeout.current = null
      if (swapping.current === controller) swapping.current = null
    }
  }

  const reload = () => { setSwap({ owner: submissionId, api, saving: false, error: null, message: '' }); setAttempt((value) => value + 1) }
  const transcript = state.status === 'ready' ? state.transcript : null

  return <section className="submission-transcript" aria-labelledby={headingId} aria-busy={state.status === 'loading' || undefined}>
    <header>
      <div><p className="submission-transcript__eyebrow">Speaker-labelled transcript</p><h2 id={headingId}>Transcript</h2></div>
      <div className="submission-transcript__actions">
        {transcript && <button type="button" disabled={swapState.saving} aria-describedby={`${headingId}-swap-help`}
          onClick={() => void swapSpeakers(transcript)}>{swapState.saving ? 'Swapping speakers…' : 'Swap speakers'}</button>}
        <button type="button" disabled={state.status === 'loading' || swapState.saving} onClick={reload}>
          {state.status === 'not-ready' ? 'Check again' : 'Reload transcript'}</button>
      </div>
    </header>
    {state.status === 'loading' && <p role="status">Loading transcript…</p>}
    {state.status === 'not-ready' && <p role={submissionStatus === 'error' ? 'alert' : 'status'}>{state.message}</p>}
    {state.status === 'error' && <p className="submission-transcript__error" role="alert">{state.message}</p>}
    {transcript && <>
      <p id={`${headingId}-swap-help`} className="submission-transcript__help">
        {transcript.speakersSwapped
          ? 'A grader swapped the Examiner and Student labels on this recording. Swap again to restore the original labels.'
          : 'Labels were assigned automatically: the person who speaks most is the student. If they are reversed, swap them.'}
      </p>
      <ol className="submission-transcript__segments" role="region" aria-label="Transcript segments" tabIndex={0}>
        {transcript.segments.map((segment) => <li key={segment.segmentId} className={`submission-transcript__segment submission-transcript__segment--${segment.speaker}`}>
          {onSeek
            ? <button type="button" className="submission-transcript__time" aria-label={`Play from ${formatTranscriptTime(segment.startMs)}`}
              onClick={() => onSeek(segment.startMs / 1000)}>{formatTranscriptTime(segment.startMs)}</button>
            : <span className="submission-transcript__time">{formatTranscriptTime(segment.startMs)}</span>}
          <span className="submission-transcript__speaker">{SPEAKER_LABELS[segment.speaker]}</span>
          <p>{segment.text}</p>
        </li>)}
      </ol>
    </>}
    {swapState.error && <p className="submission-transcript__error" role="alert">{swapState.error}</p>}
    <p className="submission-transcript__message" role="status">{swapState.message}</p>
  </section>
}
