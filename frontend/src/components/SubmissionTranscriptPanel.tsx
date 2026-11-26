import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatTranscriptTime, SPEAKER_LABELS, TranscriptApiError } from '../lib/submissionTranscriptApi'
import type { SpeakerCorrection, SubmissionTranscript, SubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import { activeTranscriptSegment, normalizeTranscriptTimeline, transcriptFollowScrollTop } from '../lib/transcriptTimeline'
import { evidenceScrollSegmentId } from '../lib/transcriptEvidenceScroll'
import type { EvidenceScrollRequest } from '../lib/transcriptEvidenceScroll'
import './SubmissionTranscriptPanel.css'

export type { EvidenceScrollRequest } from '../lib/transcriptEvidenceScroll'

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
 * The grader's transcript. Seeking and changing a speaker are separate actions.
 */
export default function SubmissionTranscriptPanel({ submissionId, api, onSeek, initial, onAccessFailure, submissionStatus,
  currentTime = null, citedSegmentIds = [], evidenceScrollRequest, onActiveSegmentChange, onTranscriptChange }: {
  submissionId: string
  api: SubmissionTranscriptApi
  onSeek?: (seconds: number) => void
  /** Server rendering and tests only; the panel otherwise loads on mount. */
  initial?: LoadState
  /** Workspace owners clear private rubric/media when authorization changes. */
  onAccessFailure?: (status: number) => void
  submissionStatus?: string
  /** Actual player seconds; null clears highlighting when no playable position exists. */
  currentTime?: number | null
  /** Evidence selection is independent from the blue current-playback segment. */
  citedSegmentIds?: readonly string[]
  /** Scroll once for a deliberate criterion activation; citation refreshes do not navigate. */
  evidenceScrollRequest?: EvidenceScrollRequest | null
  onActiveSegmentChange?: (segmentId: string | null) => void
  onTranscriptChange?: (transcript: SubmissionTranscript | null) => void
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
  const observers = useRef({ onActiveSegmentChange, onTranscriptChange })
  useLayoutEffect(() => { observers.current = { onActiveSegmentChange, onTranscriptChange } }, [onActiveSegmentChange, onTranscriptChange])
  const scrollRegion = useRef<HTMLOListElement>(null)
  const segmentElements = useRef(new Map<string, HTMLLIElement>())
  const consumedEvidenceScroll = useRef<{ owner: string; api: SubmissionTranscriptApi; activation: number } | null>(null)
  const [follow, setFollow] = useState({ owner: submissionId, api, paused: false, resumedEvidenceActivation: 0 })
  const ownFollow = follow.owner === submissionId && follow.api === api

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

  async function correctSpeakers(transcript: SubmissionTranscript, correction: SpeakerCorrection) {
    if (swapping.current || !transcript.canCorrectSpeakers || transcript.speakerRevision === undefined || swapState.error) return
    const controller = new AbortController()
    swapping.current = controller
    setSwap({ owner: submissionId, api, saving: true, error: null, message: '' })
    const timer = setTimeout(() => {
      if (swapping.current !== controller) return
      swapping.current = null; swapTimeout.current = null; controller.abort()
      setSwap({ owner: submissionId, api, saving: false, error: 'The speaker correction may not have been saved. Reload the transcript to check before trying again.', message: '' })
    }, 20000)
    swapTimeout.current = timer
    try {
      const saved = await api.correct(submissionId, transcript.speakerRevision, correction, controller.signal)
      if (controller.signal.aborted) return
      setView({ owner: submissionId, api, attempt, state: { status: 'ready', transcript: saved } })
      const row = correction.scope === 'segment' ? saved.segments.find(s => s.segmentId === correction.segmentId) : undefined
      const message = row ? `Segment ${row.segmentNo} ${row.originalSpeaker ? 'swapped' : 'restored'} to ${SPEAKER_LABELS[row.speaker]}.` : 'Saved. All segments are labeled Student.'
      setSwap({ owner: submissionId, api, saving: false, error: null, message })
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof TranscriptApiError && [401, 403, 404].includes(error.status)) accessFailure.current?.(error.status)
      setSwap({ owner: submissionId, api, saving: false, error: message(error, 'The speaker correction may not have been saved. Reload the transcript to check.'), message: '' })
    } finally {
      clearTimeout(timer)
      if (swapTimeout.current === timer) swapTimeout.current = null
      if (swapping.current === controller) swapping.current = null
    }
  }

  const reload = () => { setSwap({ owner: submissionId, api, saving: false, error: null, message: '' }); setAttempt((value) => value + 1) }
  const transcript = state.status === 'ready' && state.transcript.submissionId === submissionId ? state.transcript : null
  const timeline = useMemo(() => normalizeTranscriptTimeline(transcript?.segments), [transcript?.segments])
  const editable = !!transcript?.canCorrectSpeakers && transcript.speakerRevision !== undefined && submissionStatus !== 'approved'
  const editDisabled = swapState.saving || !!swapState.error
  const allStudent = useMemo(() => !!transcript?.segments.length && transcript.segments.every(segment => segment.speaker === 'student'), [transcript])
  const activeSegmentId = activeTranscriptSegment(timeline, currentTime)?.segmentId ?? null
  const cited = useMemo(() => new Set(citedSegmentIds), [citedSegmentIds])
  const timelineIds = useMemo(() => new Set(timeline.map((segment) => segment.segmentId)), [timeline])
  const evidenceTargetId = evidenceScrollSegmentId(evidenceScrollRequest, submissionId, cited, timelineIds)
  // A new explicit jump pauses following immediately, before layout is measured.
  // Resume acknowledges this activation so refreshed data cannot pause it again.
  const followPaused = (ownFollow && follow.paused) || (evidenceTargetId !== null && !!evidenceScrollRequest &&
    evidenceScrollRequest.activation > (ownFollow ? follow.resumedEvidenceActivation : 0))
  useEffect(() => { observers.current.onActiveSegmentChange?.(activeSegmentId) }, [activeSegmentId, submissionId, api])
  useEffect(() => { observers.current.onTranscriptChange?.(transcript) }, [transcript, state.status, submissionId, api, attempt])

  useLayoutEffect(() => {
    if (followPaused || !activeSegmentId) return
    const container = scrollRegion.current, row = segmentElements.current.get(activeSegmentId)
    if (!container || !row) return
    const viewport = container.getBoundingClientRect(), bounds = row.getBoundingClientRect()
    const target = transcriptFollowScrollTop({ scrollTop: container.scrollTop, viewportHeight: container.clientHeight,
      rowTop: Math.max(0, bounds.top - viewport.top - container.clientTop + container.scrollTop), rowHeight: bounds.height })
    // Set only this scroll region. scrollIntoView can move the document or
    // rubric panel, and focusing the active row would steal keyboard input.
    if (target !== null) container.scrollTop = target
  }, [activeSegmentId, followPaused, submissionId, api])

  useLayoutEffect(() => {
    const id = evidenceTargetId
    if (!id || !evidenceScrollRequest) return
    const consumed = consumedEvidenceScroll.current
    if (consumed?.owner === submissionId && consumed.api === api && consumed.activation >= evidenceScrollRequest.activation) return
    const container = scrollRegion.current, row = segmentElements.current.get(id)
    if (!container || !row) return
    // Only an explicit new activation navigates. The derived follow state has
    // already made room for Resume before these bounds are measured.
    consumedEvidenceScroll.current = { owner: submissionId, api, activation: evidenceScrollRequest.activation }
    const viewport = container.getBoundingClientRect(), bounds = row.getBoundingClientRect()
    const target = transcriptFollowScrollTop({ scrollTop: container.scrollTop, viewportHeight: container.clientHeight,
      rowTop: Math.max(0, bounds.top - viewport.top - container.clientTop + container.scrollTop), rowHeight: bounds.height })
    if (target !== null) container.scrollTop = target
  }, [evidenceScrollRequest, evidenceTargetId, submissionId, api])
  const pauseFollowing = () => setFollow({ owner: submissionId, api, paused: true,
    resumedEvidenceActivation: ownFollow ? follow.resumedEvidenceActivation : 0 })

  return <section className="submission-transcript" aria-labelledby={headingId} aria-busy={state.status === 'loading' || undefined}>
    <header>
      <div><p className="submission-transcript__eyebrow">Speaker-labelled transcript</p><h2 id={headingId}>Transcript</h2></div>
      <div className="submission-transcript__actions">
        {transcript && editable && timeline.length > 0 && <button type="button" disabled={editDisabled || allStudent}
          aria-describedby={`${headingId}-swap-help`} title="Label every segment Student for a self-recorded video"
          onClick={() => void correctSpeakers(transcript, { scope: 'all_student' })}>All Student Speaker</button>}
        <button type="button" disabled={state.status === 'loading' || swapState.saving} onClick={reload}>
          {state.status === 'not-ready' ? 'Check again' : 'Reload transcript'}</button>
      </div>
    </header>
    {state.status === 'loading' && <p role="status">Loading transcript…</p>}
    {state.status === 'not-ready' && <p role={submissionStatus === 'error' ? 'alert' : 'status'}>{state.message}</p>}
    {state.status === 'error' && <p className="submission-transcript__error" role="alert">{state.message}</p>}
    {state.status === 'ready' && !transcript && <p className="submission-transcript__error" role="alert">The transcript could not be matched to this submission. Reload the transcript.</p>}
    {transcript && <>
      {editable && <p id={`${headingId}-swap-help`} className="submission-transcript__help">
        Use All Student Speaker for a solo recording. Swap Speaker changes one segment.
      </p>}
      {transcript.speakersSwapped && <p className="submission-transcript__annotation-status">A grader swapped the recording-wide Student and Examiner labels.</p>}
      {!editable && <p className="submission-transcript__annotation-status">Speaker labels are read-only.</p>}
      {allStudent && !swapState.message && <p className="submission-transcript__annotation-status">All segments are labeled Student.</p>}
      {timeline.length === 0 ? <p className="submission-transcript__empty" role="status">No transcript segments are available.</p> : <>
        <div className="submission-transcript__follow">
          <p id={`${headingId}-follow-help`} role="status">{followPaused ? 'Following paused. Read or scroll freely.' : 'Following playback. Scroll to read freely.'}</p>
          {followPaused && <button type="button" onClick={() => setFollow({ owner: submissionId, api, paused: false,
            resumedEvidenceActivation: Math.max(ownFollow ? follow.resumedEvidenceActivation : 0,
              evidenceTargetId !== null && evidenceScrollRequest ? evidenceScrollRequest.activation : 0) })}>Resume following</button>}
        </div>
        <ol ref={scrollRegion} className="submission-transcript__segments" role="region" aria-label="Transcript segments" tabIndex={0}
          aria-describedby={`${headingId}-follow-help`} data-following={followPaused ? 'paused' : 'active'}
          onWheel={pauseFollowing} onTouchMove={pauseFollowing}
          onPointerDown={(event) => { if (event.target === event.currentTarget) pauseFollowing() }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
            if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Tab'].includes(event.key) ||
                (event.key === ' ' && event.target === event.currentTarget)) pauseFollowing()
          }}>
          {timeline.map((segment) => {
            const active = activeSegmentId === segment.segmentId, evidence = cited.has(segment.segmentId)
            const target = segment.speaker === 'student' ? 'examiner' : 'student'
            const setRole = (speaker: typeof segment.speaker) => void correctSpeakers(transcript, { scope: 'segment', segmentId: segment.segmentId, speaker })
            const content = <>
              <span id={`${headingId}-segment-${segment.segmentId}-meta`} className="submission-transcript__segment-meta">
                <span className="submission-transcript__time">{formatTranscriptTime(segment.startSeconds * 1000)} – {formatTranscriptTime(segment.endSeconds * 1000)}</span>
                <span className="submission-transcript__speaker">{SPEAKER_LABELS[segment.speaker]}</span>
                {segment.originalSpeaker && <span className="submission-transcript__corrected">Swapped · was {SPEAKER_LABELS[segment.originalSpeaker]}</span>}
                {active && <span className="submission-transcript__current">Current</span>}
                {evidence && <span className="submission-transcript__citation">Cited evidence</span>}
              </span>
              <span id={`${headingId}-segment-${segment.segmentId}`} className="submission-transcript__text">{segment.text}</span>
            </>
            return <li key={segment.segmentId} ref={(element) => {
              if (element) segmentElements.current.set(segment.segmentId, element)
              else segmentElements.current.delete(segment.segmentId)
            }} data-segment-id={segment.segmentId} data-active={active ? 'true' : undefined} data-cited={evidence ? 'true' : undefined}
              aria-current={active ? 'time' : undefined}
              className={`submission-transcript__segment submission-transcript__segment--${segment.speaker}${active ? ' submission-transcript__segment--active' : ''}${evidence ? ' submission-transcript__segment--cited' : ''}`}>
              {onSeek ? <button type="button" className="submission-transcript__row"
                aria-label={`Play from ${formatTranscriptTime(segment.startSeconds * 1000)}`}
                aria-describedby={`${headingId}-segment-${segment.segmentId}-meta ${headingId}-segment-${segment.segmentId}`}
                onClick={() => onSeek(segment.startSeconds)}>{content}</button>
                : <div className="submission-transcript__row">{content}</div>}
              {editable && <div className="submission-transcript__row-actions">
                <button type="button" disabled={editDisabled}
                  aria-label={`Swap Speaker for segment ${segment.segmentNo} to ${SPEAKER_LABELS[target]}`}
                  title={`Change this segment to ${SPEAKER_LABELS[target]}`} onClick={() => setRole(target)}>Swap Speaker</button>
                {segment.speaker === 'unknown' && <button type="button" disabled={editDisabled}
                  aria-label={`Set segment ${segment.segmentNo} to Examiner`} onClick={() => setRole('examiner')}>Set Examiner</button>}
                {segment.originalSpeaker === 'unknown' && <button type="button" disabled={editDisabled}
                  aria-label={`Restore Other speaker for segment ${segment.segmentNo}`} onClick={() => setRole('unknown')}>Restore Other speaker</button>}
              </div>}
            </li>
          })}
        </ol>
      </>}
    </>}
    {swapState.error && <p className="submission-transcript__error" role="alert">{swapState.error}</p>}
    <p className="submission-transcript__message" role="status">{swapState.saving ? 'Saving speaker labels…' : swapState.message}</p>
  </section>
}
