import SummaryReviewPanel from './SummaryReviewPanel'
import DraftSummary from './DraftSummary'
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
import { resolveCriterionEvidence } from '../lib/criterionEvidence'
import type { CriterionEvidenceApi, SubmissionCriterionEvidence } from '../lib/criterionEvidence'
import type { EvidenceScrollRequest } from './SubmissionTranscriptPanel'
import SubmissionTranscriptPanel from './SubmissionTranscriptPanel'
import GradingRubricPanel from './GradingRubricPanel'
import GraderIntervalsPanel from './GraderIntervalsPanel'
import { withIntervals } from '../lib/graderIntervals'
import type { ScoreRequest } from '../lib/gradingScores'
import GradingScoreControls from './GradingScoreControls'
import PreliminaryGrading from './PreliminaryGrading'
import { gradingApi } from '../lib/preliminaryGrading'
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
interface EvidenceView { owner: object; attempt: number; snapshot: SubmissionCriterionEvidence | null; error: boolean }

export default function GradingWorkspace({ submissionId, workspaceApi, reviewApi, evidenceApi, onWorkLoaded, actorId, children }: {
  submissionId: string
  /** The signed-in grader; enables their own interval marks (task 11.8), kept per grader and submission. */
  actorId?: string
  workspaceApi: SubmissionWorkspaceApi
  reviewApi: SubmissionWorkApi & { transcript?: SubmissionTranscriptApi }
  /** Normalized citation/checker boundary. No production read endpoint exists yet. */
  evidenceApi?: CriterionEvidenceApi
  onWorkLoaded?: (work: SubmissionWorkDetail) => void
  /** Future grading/interval controls share selection and the existing player through context. */
  children?: ReactNode
}) {
  const scope = useMemo(() => createScope(submissionId, workspaceApi, reviewApi), [submissionId, workspaceApi, reviewApi])
  const evidenceOwner = useMemo(() => ({ scope, evidenceApi }), [scope, evidenceApi])
  const [view, setView] = useState<View | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [selection, setSelection] = useState<{ scope: object; id: string } | null>(null)
  const [clock, setClock] = useState<{ scope: object; seconds: number | null } | null>(null)
  const [transcriptView, setTranscriptView] = useState<{ scope: object; transcript: SubmissionTranscript | null } | null>(null)
  const [activeSegment, setActiveSegment] = useState<{ scope: object; id: string | null } | null>(null)
  const [citations, setCitations] = useState<{ owner: object; snapshot: object; criterionId: string; ids: readonly string[] } | null>(null)
  const [evidenceView, setEvidenceView] = useState<EvidenceView | null>(null)
  const [evidenceAttempt, setEvidenceAttempt] = useState(0)
  const [evidenceJump, setEvidenceJump] = useState<{ owner: object; criterionId: string; request: EvidenceScrollRequest } | null>(null)
  const activation = useRef(0)
  const evidenceIntent = useRef<object | null>(null)
  const currentScope = useRef(scope)
  useLayoutEffect(() => { currentScope.current = scope }, [scope])
  const player = useRef<SubmissionVideoPlayerHandle>(null)
  const host = useRef<HTMLDivElement>(null)
  const current = view?.scope === scope ? view : null
  const data = current?.data ?? null
  const ready = data !== null
  const selectedCriterionId = data?.rubric.find((criterion) => criterion.criterion_id === (selection?.scope === scope ? selection.id : null))?.criterion_id ?? data?.rubric[0]?.criterion_id ?? null
  // The first rubric definition remains selected for existing scoring consumers,
  // but evidence requires deliberate activation in this submission.
  const evidenceCriterionId = selection?.scope === scope && selection.id === selectedCriterionId ? selectedCriterionId : null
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
  const refreshCriterionEvidence = useCallback(() => {
    if (currentScope.current !== scope || scope.denied) return
    evidenceIntent.current = null
    setEvidenceJump(null)
    setEvidenceAttempt((value) => value + 1)
  }, [scope])
  // The AI scores live in the workspace data, the citations in the evidence: reload both. Drafts stay (the score controls keep them).
  const gradingDone = useCallback(() => { retry(); refreshCriterionEvidence() }, [retry, refreshCriterionEvidence])
  // Task 19.2: a finished draft summary remounts the 19.3 review panel so it reads the new draft.
  const [summaryDrafts, setSummaryDrafts] = useState(0)
  const summaryDone = useCallback(() => setSummaryDrafts((count) => count + 1), [])
  useEffect(() => {
    // Access comes from the existing workspace before any private evidence read.
    if (!ready || scope.denied || !evidenceApi || !['backend', 'development-fixture'].includes(evidenceApi.kind)) return
    const abort = new AbortController()
    let active = true
    const timer = setTimeout(() => {
      active = false; abort.abort()
      setEvidenceView({ owner: evidenceOwner, attempt: evidenceAttempt, snapshot: null, error: true })
    }, 20000)
    Promise.resolve().then(() => evidenceApi.load(submissionId, abort.signal)).then((snapshot) => {
      if (!active || abort.signal.aborted || scope.denied || currentScope.current !== scope) return
      if (snapshot?.submissionId !== submissionId) throw new ApiClientError(503, 'Mismatched evidence')
      setEvidenceView({ owner: evidenceOwner, attempt: evidenceAttempt, snapshot, error: false })
    }).catch((error: unknown) => {
      if (!active || abort.signal.aborted || scope.denied || currentScope.current !== scope) return
      if (error instanceof ApiClientError && [401, 403, 404].includes(error.status)) onAccessFailure(error.status)
      setEvidenceView({ owner: evidenceOwner, attempt: evidenceAttempt, snapshot: null, error: true })
    }).finally(() => clearTimeout(timer))
    return () => { active = false; abort.abort(); clearTimeout(timer) }
  }, [scope, evidenceOwner, ready, evidenceApi, submissionId, evidenceAttempt, onAccessFailure])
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
  const evidence = evidenceView?.owner === evidenceOwner && evidenceView.attempt === evidenceAttempt ? evidenceView : null
  const snapshot = evidence?.snapshot ?? null
  const criterionEvidence = useMemo(() => resolveCriterionEvidence(snapshot, submissionId, evidenceCriterionId,
    transcriptView?.scope === scope && transcriptView.transcript ? transcriptSegments : undefined),
  [snapshot, submissionId, evidenceCriterionId, transcriptSegments, transcriptView, scope])
  const citedTranscriptSegmentIds = useMemo(() => {
    if (criterionEvidence.status !== 'cited') return NO_CITATIONS
    // Legacy context consumers can narrow the validated current set, never add
    // an unvalidated/rejected ID or retain another criterion's highlights.
    const subset = citations?.owner === evidenceOwner && citations.snapshot === snapshot && citations.criterionId === selectedCriterionId
      ? new Set(citations.ids) : null
    return subset ? criterionEvidence.segmentIds.filter((id) => subset.has(id)) : criterionEvidence.segmentIds
  }, [criterionEvidence, citations, evidenceOwner, snapshot, selectedCriterionId])
  const navigation = useRef({ scope, evidenceOwner, data, snapshot, transcriptSegments, selectedCriterionId, criterionEvidence })
  useLayoutEffect(() => { navigation.current = { scope, evidenceOwner, data, snapshot, transcriptSegments, selectedCriterionId, criterionEvidence } },
    [scope, evidenceOwner, data, snapshot, transcriptSegments, selectedCriterionId, criterionEvidence])
  const setCitedTranscriptSegmentIds = useCallback((ids: readonly string[]) => {
    if (currentScope.current !== scope || scope.denied) return
    const current = navigation.current
    if (current.scope !== scope || !current.snapshot || !current.selectedCriterionId) return
    const allowed = new Set(current.criterionEvidence.segmentIds)
    setCitations({ owner: current.evidenceOwner, snapshot: current.snapshot, criterionId: current.selectedCriterionId,
      ids: Object.freeze([...new Set(ids.filter((id) => allowed.has(id)))]) })
  }, [scope])
  const selectCriterion = useCallback((id: string) => {
    const current = navigation.current
    if (currentScope.current !== scope || current.scope !== scope || scope.denied ||
        !current.data?.rubric.some((criterion) => criterion.criterion_id === id)) return
    setSelection({ scope, id }); setCitations(null); setEvidenceJump(null); evidenceIntent.current = null
    const resolved = resolveCriterionEvidence(current.snapshot, submissionId, id, current.transcriptSegments)
    // Only explicit activation navigates. Loading/refreshing a snapshot merely
    // changes the derived highlights and cannot move or start the video.
    if (resolved.status !== 'cited' || resolved.firstStartSeconds === null || !resolved.firstSegmentId) return
    const chosenOwner = current.evidenceOwner
    const chosenSegment = resolved.firstSegmentId
    const chosenTime = resolved.firstStartSeconds
    const intent = {}
    evidenceIntent.current = intent
    player.current?.seekTo(resolved.firstStartSeconds, () => {
      const latest = navigation.current
      if (evidenceIntent.current !== intent || latest.scope !== scope || scope.denied || latest.evidenceOwner !== chosenOwner ||
          !latest.data?.rubric.some((criterion) => criterion.criterion_id === id)) return false
      const valid = resolveCriterionEvidence(latest.snapshot, submissionId, id, latest.transcriptSegments)
      return valid.status === 'cited' && valid.firstSegmentId === chosenSegment && valid.firstStartSeconds === chosenTime
    })
    setEvidenceJump({ owner: current.evidenceOwner, criterionId: id,
      request: { submissionId, segmentId: resolved.firstSegmentId, activation: ++activation.current } })
  }, [scope, submissionId])
  const evidenceScrollRequest = evidenceJump?.owner === evidenceOwner && evidenceJump.criterionId === selectedCriterionId &&
    citedTranscriptSegmentIds.includes(evidenceJump.request.segmentId) ? evidenceJump.request : null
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
    refreshCriterionEvidence,
  } : null, [submissionId, data, selectedCriterionId, selectCriterion, getCurrentTime, seekTo,
    transcriptSegments, activeTranscriptSegmentId, citedTranscriptSegmentIds, setCitedTranscriptSegmentIds, seekToTranscriptSegment, refreshCriterionEvidence])
  // Task 13.2 slice C: hidden until the workspace API offers both grading-job methods.
  const grading = data && data.status !== 'approved' ? gradingApi(workspaceApi) : null
  const evidenceStatus = <div className="grading-workspace__citation-status">
    {evidenceApi?.kind === 'development-fixture' && <p className="grading-workspace__citation-demo">Development citation fixtures. Production citation API is not connected.</p>}
    <p role="status" aria-live="polite">{!evidenceApi ? 'Cited evidence is currently unavailable.'
      : !evidence ? 'Loading cited evidence…' : evidence.error ? 'Cited evidence could not be loaded. Try refreshing evidence.'
        : !evidenceCriterionId ? 'Activate a rubric criterion to show its cited evidence.'
          : !transcriptView?.transcript || transcriptView.scope !== scope ? 'The transcript is not ready for evidence navigation.'
          : criterionEvidence.status === 'cited' ? `${citedTranscriptSegmentIds.length} cited ${citedTranscriptSegmentIds.length === 1 ? 'segment' : 'segments'}. Activate the criterion to jump to the first.`
            : criterionEvidence.status === 'none' || criterionEvidence.status === 'unsupported' ? 'No cited evidence for this criterion.'
              : criterionEvidence.status === 'pending' ? 'Cited evidence is awaiting validation.'
                : 'Validated cited evidence is unavailable for this criterion.'}</p>
    {criterionEvidence.ignoredCount > 0 && <p>Unavailable or unvalidated references were not used.</p>}
    {data?.status === 'approved' && <p>Preliminary grading is closed for this approved submission.</p>}
    {(evidenceApi || grading) && <details className="grading-workspace__evidence-tools">
      <summary>{grading ? 'Evidence and AI tools' : 'Evidence tools'}</summary>
      {evidenceApi && <button type="button" className="grading-workspace__reload" disabled={!evidence || !ready}
        onClick={refreshCriterionEvidence}>Refresh cited evidence</button>}
      {grading && <PreliminaryGrading key={submissionId} submissionId={submissionId} api={grading} onDone={gradingDone} />}
    </details>}
  </div>
  // Task 12.2: each score save also sends the grader's marked intervals (task 11.8 keeps them in this browser).
  const rubricIds = useMemo(() => data?.rubric.map((criterion) => criterion.criterion_id) ?? [], [data])
  const submitScore = useMemo(() => {
    const save = workspaceApi.submitScore
    return save && actorId ? (request: ScoreRequest, signal?: AbortSignal) => save(withIntervals(request, actorId, rubricIds), signal) : save
  }, [workspaceApi, actorId, rubricIds])
  // Task 12.3: Accept / Override / Annotate per criterion once the workspace has loaded and the client can save.
  const rubric = data && submitScore ? <GradingScoreControls key={`scores:${actorId ?? ''}:${submissionId}`} submitScore={submitScore} evidence={evidenceStatus} />
    : <GradingRubricPanel suggestions={data ?? undefined} rubric={data?.rubric ?? []} selectedCriterionId={selectedCriterionId}
      onSelect={selectCriterion} loading={!data && (!current || current.loading)} evidence={evidenceStatus} />
  const transcriptPanel = <div className="grading-workspace__transcript-panel">
    {!data ? <section className="grading-workspace__loading"><h2>Transcript</h2><p role="status">Checking submission access…</p></section>
      : reviewApi.transcript ? <SubmissionTranscriptPanel key={`transcript:${submissionId}`} submissionId={submissionId}
        api={reviewApi.transcript} onSeek={seekTo} onAccessFailure={onAccessFailure} submissionStatus={data.status}
        currentTime={clock?.scope === scope ? clock.seconds : null} citedSegmentIds={citedTranscriptSegmentIds}
        evidenceScrollRequest={evidenceScrollRequest}
        onTranscriptChange={onTranscriptChange} onActiveSegmentChange={onActiveSegmentChange} />
        : <section className="grading-workspace__loading"><h2>Transcript</h2><p role="status">The transcript service is not configured for this submission.</p></section>}
  </div>

  // Task 11.8: the grader's marking bar, and their intervals as a tab beside the transcript.
  const transcript = actorId && data ? <GraderIntervalsPanel key={`intervals:${actorId}:${submissionId}`} actorId={actorId} transcript={transcriptPanel} />
    : transcriptPanel

  return <div ref={host} className="grading-workspace" aria-label="Grading workspace">
    {data && submitScore && data.rubric.length > 0 && data.status !== 'approved' &&
      <ol className="grading-workspace__steps" aria-label="How to grade a submission">
        <li><strong>Review the response</strong><span>Watch the video or read the transcript.</span></li>
        <li><strong>Choose a criterion</strong><span>Pick a rubric level or enter your own points.</span></li>
        <li><strong>Save each score</strong><span><b>Save score</b> records your points and optional comment.</span></li>
      </ol>}
    {current?.error && <div className="grading-workspace__error" role="alert"><p>{current.error}</p>
      {!current.terminal && <button type="button" onClick={retry} disabled={current.loading}>Retry workspace</button>}</div>}
    {!data ? !current?.error && <div className="grading-workspace__panels" aria-busy="true">
      {rubric}<div className="grading-workspace__evidence"><section className="grading-workspace__loading"><h2>Student response video</h2><p role="status">Checking submission access…</p></section>{transcript}</div>
    </div> : <GradingWorkspaceContext.Provider value={context}>
      <SubmissionWorkDetails submissionId={submissionId} reviewApi={reviewApi} examId={data.examId} examTitle={data.examTitle}
        onWorkLoaded={onWorkLoaded} onAccessFailure={onAccessFailure} onPlaybackTimeChange={onPlaybackTimeChange}
        playerRef={player} panels={{ rubric, transcript }} />
      {workspaceApi.summaries && data.status !== 'approved' && workspaceApi.startSummary && workspaceApi.summaryStatus &&
        <DraftSummary key={submissionId} submissionId={submissionId} onDone={summaryDone}
          api={{ startSummary: workspaceApi.startSummary, summaryStatus: workspaceApi.summaryStatus }} />}
      {workspaceApi.summaries && <SummaryReviewPanel key={JSON.stringify([actorId,submissionId,summaryDrafts])} submissionId={submissionId} api={workspaceApi.summaries} />}
      {children}
    </GradingWorkspaceContext.Provider>}
  </div>
}
