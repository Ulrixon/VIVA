import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ApiClientError } from '../lib/authenticatedApiClient'
import { GradingWorkspaceContext } from '../hooks/useGradingWorkspace'
import type { GradingWorkspaceContextValue } from '../hooks/useGradingWorkspace'
import type { SubmissionWorkspaceApi, SubmissionWorkspaceDetail } from '../lib/submissionWorkspaceApi'
import { workspaceErrorMessage } from '../lib/submissionWorkspaceApi'
import type { SubmissionWorkApi, SubmissionWorkDetail } from '../lib/submissionWorkApi'
import type { SubmissionVideoPlayerHandle } from './SubmissionVideoPlayer'
import type { SubmissionTranscript, SubmissionTranscriptApi, TranscriptSegment } from '../lib/submissionTranscriptApi'
import { normalizeTranscriptTimeline } from '../lib/transcriptTimeline'
import SubmissionTranscriptPanel from './SubmissionTranscriptPanel'
import GradingRubricPanel from './GradingRubricPanel'
import GraderIntervalsPanel from './GraderIntervalsPanel'
import GradingScoreControls from './GradingScoreControls'
import SubmissionWorkDetails from './SubmissionWorkDetails'
import './GradingWorkspace.css'

function createScope(submissionId: string, workspaceApi: SubmissionWorkspaceApi, reviewApi: SubmissionWorkApi) {
  const state: { denied: boolean; request: AbortController | null } = { denied: false, request: null }
  return { submissionId, workspaceApi, reviewApi,
    get denied() { return state.denied },
    request(abort: AbortController) { state.request = abort },
    clearRequest(abort: AbortController) { if (state.request === abort) state.request = null },
    deny() { state.denied = true; state.request?.abort() },
  }
}
interface View { scope: object; data: SubmissionWorkspaceDetail | null; error: string | null; terminal: boolean; loading: boolean }
const NO_SEGMENTS: readonly TranscriptSegment[] = Object.freeze([])
const NO_CITATIONS: readonly string[] = Object.freeze([])

export default function GradingWorkspace({ submissionId, workspaceApi, reviewApi, onWorkLoaded, actorId, children }: {
  submissionId: string
  /** The signed-in grader; enables their own interval marks (task 11.8), kept per grader and submission. */
  actorId?: string
  workspaceApi: SubmissionWorkspaceApi
  reviewApi: SubmissionWorkApi & { transcript?: SubmissionTranscriptApi }
  onWorkLoaded?: (work: SubmissionWorkDetail) => void
  /** Future grading/interval controls share selection and the existing player through context. */
  children?: ReactNode
}) {
  const scope = useMemo(() => createScope(submissionId, workspaceApi, reviewApi), [submissionId, workspaceApi, reviewApi])
  const [view, setView] = useState<View | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [selection, setSelection] = useState<{ scope: object; id: string } | null>(null)
  const [clock, setClock] = useState<{ scope: object; seconds: number | null } | null>(null)
  const [transcriptView, setTranscriptView] = useState<{ scope: object; transcript: SubmissionTranscript | null } | null>(null)
  const [activeSegment, setActiveSegment] = useState<{ scope: object; id: string | null } | null>(null)
  const [citations, setCitations] = useState<{ scope: object; ids: readonly string[] } | null>(null)
  const currentScope = useRef(scope)
  useLayoutEffect(() => { currentScope.current = scope }, [scope])
  const player = useRef<SubmissionVideoPlayerHandle>(null)
  const host = useRef<HTMLDivElement>(null)
  const current = view?.scope === scope ? view : null
  const data = current?.data ?? null
  const ready = data !== null
  const selectedCriterionId = data?.rubric.find((criterion) => criterion.criterion_id === (selection?.scope === scope ? selection.id : null))?.criterion_id ?? data?.rubric[0]?.criterion_id ?? null
  const selectCriterion = useCallback((id: string) => setSelection({ scope, id }), [scope])
  const retry = useCallback(() => {
    if (scope.denied) return
    setView((previous) => ({ scope, data: previous?.scope === scope ? previous.data : null, error: null, terminal: false, loading: true }))
    setAttempt((value) => value + 1)
  }, [scope])

  useLayoutEffect(() => {
    const element = host.current
    if (!element || !ready || scope.denied) return
    const panels = element.querySelector<HTMLElement>('.grading-workspace__panels')
    if (!panels) return
    let lastHeight = 0
    const measure = () => {
      // Measure the document offset so ordinary page scrolling does not resize
      // a panel. Metadata/font changes and viewport resize can change the room.
      const top = panels.getBoundingClientRect().top + window.scrollY
      // When the first screen leaves too little room (a short window, or a page header
      // above the workspace), use most of one screen instead and let the page scroll,
      // so the video, transcript and interval tabs (11.8) stay usable.
      const fit = Math.floor(window.innerHeight - top - 16)
      const height = fit >= 560 ? fit : Math.max(420, Math.min(Math.floor(window.innerHeight - 24), 760))
      if (height !== lastHeight) { panels.style.setProperty('--workspace-height', `${height}px`); lastHeight = height }
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    window.addEventListener('resize', measure)
    measure()
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [scope, ready])

  useEffect(() => {
    if (scope.denied) return
    const abort = new AbortController()
    scope.request(abort)
    let active = true
    const timer = setTimeout(() => {
      if (scope.denied) return
      active = false; abort.abort()
      setView((previous) => ({ scope, data: previous?.scope === scope ? previous.data : null,
        error: 'Loading the grading workspace timed out. Check your connection and retry.', terminal: false, loading: false }))
    }, 20000)
    Promise.resolve().then(() => workspaceApi.load(submissionId, abort.signal)).then((result) => {
      if (!active || abort.signal.aborted || scope.denied) return
      if (result.submissionId !== submissionId) throw new ApiClientError(503, 'Mismatched workspace')
      setView({ scope, data: result, error: null, terminal: false, loading: false })
    }).catch((error: unknown) => {
      if (!active || abort.signal.aborted || scope.denied) return
      const terminal = error instanceof ApiClientError && [401, 403, 404].includes(error.status)
      setView((previous) => ({ scope, data: terminal ? null : previous?.scope === scope ? previous.data : null,
        error: workspaceErrorMessage(error), terminal, loading: false }))
    }).finally(() => { clearTimeout(timer); scope.clearRequest(abort) })
    return () => { active = false; abort.abort(); clearTimeout(timer); scope.clearRequest(abort) }
  }, [scope, submissionId, workspaceApi, attempt])

  const onAccessFailure = useCallback((status: number) => {
    if (currentScope.current !== scope) return
    scope.deny()
    setView({ scope, data: null, error: workspaceErrorMessage(new ApiClientError(status, 'Access changed')), terminal: true, loading: false })
  }, [scope])
  const getCurrentTime = useCallback(() => currentScope.current === scope && !scope.denied ? player.current?.getCurrentTime() ?? 0 : 0, [scope])
  const seekTo = useCallback((seconds: number) => {
    if (currentScope.current === scope && !scope.denied) player.current?.seekTo(seconds)
  }, [scope])
  const onPlaybackTimeChange = useCallback((seconds: number | null) => {
    if (currentScope.current !== scope || scope.denied) return
    setClock((previous) => previous?.scope === scope && previous.seconds === seconds ? previous : { scope, seconds })
  }, [scope])
  const onTranscriptChange = useCallback((transcript: SubmissionTranscript | null) => {
    if (currentScope.current !== scope || scope.denied) return
    const verified = transcript?.submissionId === submissionId ? transcript : null
    setTranscriptView((previous) => previous?.scope === scope && previous.transcript === verified ? previous : { scope, transcript: verified })
  }, [scope, submissionId])
  const onActiveSegmentChange = useCallback((id: string | null) => {
    if (currentScope.current !== scope || scope.denied) return
    setActiveSegment((previous) => previous?.scope === scope && previous.id === id ? previous : { scope, id })
  }, [scope])
  const transcriptSegments = useMemo(() => {
    const segments = transcriptView?.scope === scope ? transcriptView.transcript?.segments : null
    if (!segments || !Array.isArray(segments)) return NO_SEGMENTS
    const byId = new Map(segments.map((segment) => [segment?.segmentId, segment]))
    return normalizeTranscriptTimeline(segments).map((segment) => byId.get(segment.segmentId)!)
  }, [scope, transcriptView])
  const segmentsById = useMemo(() => new Map(transcriptSegments.map((segment) => [segment.segmentId, segment])), [transcriptSegments])
  const activeTranscriptSegmentId = activeSegment?.scope === scope && activeSegment.id && segmentsById.has(activeSegment.id) ? activeSegment.id : null
  const citedTranscriptSegmentIds = useMemo(() => citations?.scope === scope
    ? citations.ids.filter((id) => segmentsById.has(id)) : NO_CITATIONS, [scope, citations, segmentsById])
  const setCitedTranscriptSegmentIds = useCallback((ids: readonly string[]) => {
    if (currentScope.current !== scope || scope.denied) return
    setCitations({ scope, ids: Object.freeze([...new Set(ids.filter((id) => segmentsById.has(id)))]) })
  }, [scope, segmentsById])
  const seekToTranscriptSegment = useCallback((id: string) => {
    if (currentScope.current !== scope || scope.denied) return false
    const segment = segmentsById.get(id)
    if (!segment || !Number.isFinite(segment.startMs) || segment.startMs < 0 || segment.endMs <= segment.startMs) return false
    seekTo(segment.startMs / 1000)
    return true
  }, [scope, segmentsById, seekTo])
  const context = useMemo<GradingWorkspaceContextValue | null>(() => data ? {
    submissionId, data, selectedCriterionId,
    selectedCriterion: data.rubric.find((criterion) => criterion.criterion_id === selectedCriterionId) ?? null,
    selectCriterion,
    getCurrentTime, seekTo,
    transcriptSegments, activeTranscriptSegmentId, citedTranscriptSegmentIds, setCitedTranscriptSegmentIds, seekToTranscriptSegment,
  } : null, [submissionId, data, selectedCriterionId, selectCriterion, getCurrentTime, seekTo,
    transcriptSegments, activeTranscriptSegmentId, citedTranscriptSegmentIds, setCitedTranscriptSegmentIds, seekToTranscriptSegment])
  const submitScore = workspaceApi.submitScore
  // Task 12.3: Accept / Override / Annotate per criterion once the workspace has loaded and the client can save.
  const rubric = data && submitScore ? <GradingScoreControls key={`scores:${actorId ?? ''}:${submissionId}`} submitScore={submitScore} />
    : <GradingRubricPanel rubric={data?.rubric ?? []} selectedCriterionId={selectedCriterionId}
      onSelect={selectCriterion} loading={!data && (!current || current.loading)} />
  const transcriptPanel = <div className="grading-workspace__transcript-panel">
    {!data ? <section className="grading-workspace__loading"><h2>Transcript</h2><p role="status">Checking submission access…</p></section>
      : reviewApi.transcript ? <SubmissionTranscriptPanel key={`transcript:${submissionId}`} submissionId={submissionId}
        api={reviewApi.transcript} onSeek={seekTo} onAccessFailure={onAccessFailure} submissionStatus={data.status}
        currentTime={clock?.scope === scope ? clock.seconds : null} citedSegmentIds={citedTranscriptSegmentIds}
        onTranscriptChange={onTranscriptChange} onActiveSegmentChange={onActiveSegmentChange} />
        : <section className="grading-workspace__loading"><h2>Transcript</h2><p role="status">The transcript service is not configured for this submission.</p></section>}
  </div>

  // Task 11.8: the grader's marking bar, and their intervals as a tab beside the transcript.
  const transcript = actorId && data ? <GraderIntervalsPanel key={`intervals:${actorId}:${submissionId}`} actorId={actorId} transcript={transcriptPanel} />
    : transcriptPanel

  return <div ref={host} className="grading-workspace" aria-label="Grading workspace">
    {current?.error && <div className="grading-workspace__error" role="alert"><p>{current.error}</p>
      {!current.terminal && <button type="button" onClick={retry} disabled={current.loading}>Retry workspace</button>}</div>}
    {!data ? !current?.error && <div className="grading-workspace__panels" aria-busy="true">
      {rubric}<div className="grading-workspace__evidence"><section className="grading-workspace__loading"><h2>Student response video</h2><p role="status">Checking submission access…</p></section>{transcript}</div>
    </div> : <GradingWorkspaceContext.Provider value={context}>
      <SubmissionWorkDetails submissionId={submissionId} reviewApi={reviewApi} examId={data.examId} examTitle={data.examTitle}
        onWorkLoaded={onWorkLoaded} onAccessFailure={onAccessFailure} onPlaybackTimeChange={onPlaybackTimeChange}
        playerRef={player} panels={{ rubric, transcript }} />
      {children}
    </GradingWorkspaceContext.Provider>}
  </div>
}
