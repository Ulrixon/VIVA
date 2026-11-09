import { useEffect, useId, useRef, useState } from 'react'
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
export default function SubmissionTranscriptPanel({ submissionId, api, onSeek, initial }: {
  submissionId: string
  api: SubmissionTranscriptApi
  onSeek?: (seconds: number) => void
  /** Server rendering and tests only; the panel otherwise loads on mount. */
  initial?: LoadState
}) {
  const headingId = useId()
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState<{ owner: string; attempt: number; state: LoadState } | null>(null)
  const state: LoadState = view?.owner === submissionId && view.attempt === attempt ? view.state : initial ?? { status: 'loading' }
  const [swap, setSwap] = useState<{ owner: string; saving: boolean; error: string | null; message: string }>({ owner: submissionId, saving: false, error: null, message: '' })
  const swapState = swap.owner === submissionId ? swap : { saving: false, error: null, message: '' }
  const swapping = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const publish = (next: LoadState) => { if (!controller.signal.aborted) setView({ owner: submissionId, attempt, state: next }) }
    api.load(submissionId, controller.signal).then(
      (transcript) => publish({ status: 'ready', transcript }),
      (error: unknown) => {
        if (controller.signal.aborted) return
        const text = message(error, 'The transcript could not be loaded. Check your connection and retry.')
        publish(error instanceof TranscriptApiError && error.kind === 'not-ready' ? { status: 'not-ready', message: text } : { status: 'error', message: text })
      },
    )
    return () => { controller.abort(); swapping.current?.abort(); swapping.current = null }
  }, [api, submissionId, attempt])

  async function swapSpeakers(transcript: SubmissionTranscript) {
    if (swapping.current) return
    const controller = new AbortController()
    swapping.current = controller
    const want = !transcript.speakersSwapped
    setSwap({ owner: submissionId, saving: true, error: null, message: '' })
    try {
      const mapping = await api.swap(submissionId, want, controller.signal)
      if (controller.signal.aborted) return
      setView({ owner: submissionId, attempt, state: { status: 'ready', transcript: applySpeakerMapping(transcript, mapping) } })
      setSwap({ owner: submissionId, saving: false, error: null, message: want ? 'Speaker labels swapped.' : 'Original speaker labels restored.' })
    } catch (error) {
      if (controller.signal.aborted) return
      setSwap({ owner: submissionId, saving: false, error: message(error, 'The speaker swap may not have been saved. Reload the transcript to check.'), message: '' })
    } finally {
      if (swapping.current === controller) swapping.current = null
    }
  }

  const reload = () => { setSwap({ owner: submissionId, saving: false, error: null, message: '' }); setAttempt((value) => value + 1) }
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
    {state.status === 'not-ready' && <p role="status">{state.message}</p>}
    {state.status === 'error' && <p className="submission-transcript__error" role="alert">{state.message}</p>}
    {transcript && <>
      <p id={`${headingId}-swap-help`} className="submission-transcript__help">
        {transcript.speakersSwapped
          ? 'A grader swapped the Examiner and Student labels on this recording. Swap again to restore the original labels.'
          : 'Labels were assigned automatically: the person who speaks most is the student. If they are reversed, swap them.'}
      </p>
      <ol className="submission-transcript__segments">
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
