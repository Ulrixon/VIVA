import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { ReactNode, Ref } from 'react'
import SubmissionTranscriptPanel from './SubmissionTranscriptPanel'
import SubmissionVideoPlayer from './SubmissionVideoPlayer'
import type { SubmissionVideoPlayerHandle } from './SubmissionVideoPlayer'
import { PlaybackApiError } from '../lib/submissionPlaybackApi'
import { fetchSubmissionReport, reportFilename, reportLinkExpired, ReportDownloadError } from '../lib/submissionReport'
import type { SubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import type { SubmissionWorkApi, SubmissionWorkDetail } from '../lib/submissionWorkApi'
import './SubmissionWorkDetails.css'

interface ScopeState {
  active: boolean; blocked: boolean; sequence: number; work: SubmissionWorkDetail | null
  refresh: AbortController | null; download: AbortController | null
  urls: Set<string>; timers: Set<ReturnType<typeof setTimeout>>
}
function createScope(id: string, api: SubmissionWorkApi) {
  const state: ScopeState = { active: true, blocked: false, sequence: 0, work: null,
    refresh: null, download: null, urls: new Set(), timers: new Set() }
  return { id, api,
    get active() { return state.active }, get blocked() { return state.blocked }, get sequence() { return state.sequence },
    get work() { return state.work }, get refresh() { return state.refresh }, get download() { return state.download },
    get urls() { return state.urls }, get timers() { return state.timers },
    patch(change: Partial<ScopeState>) { Object.assign(state, change) },
  }
}
type Scope = ReturnType<typeof createScope>
interface WorkView { scope: Scope; work: SubmissionWorkDetail | null; error: string | null; blocked: boolean; refreshing: boolean; downloading: boolean; message: string; refreshRequired: boolean }
function empty(scope: Scope): WorkView { return { scope, work: null, error: null, blocked: false, refreshing: false, downloading: false, message: '', refreshRequired: false } }
function accessFailure(error: unknown): boolean { return !!error && typeof error === 'object' && 'status' in error && [401, 403, 404].includes(Number(error.status)) }
function errorMessage(error: unknown): string {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to view this submission.'
  if (status === 403) return 'You do not have permission to view this submission.'
  if (status === 404) return 'This submission is no longer available.'
  return 'The submission details could not be loaded. Check your connection and retry.'
}

/** One initial detail request, shared by video, metadata and report controls. */
export default function SubmissionWorkDetails({ submissionId, reviewApi, onWorkLoaded, onAccessFailure, onPlaybackTimeChange, panels, playerRef, examTitle, examId }: {
  submissionId: string; reviewApi: SubmissionWorkApi & { transcript?: SubmissionTranscriptApi }; onWorkLoaded?: (work: SubmissionWorkDetail) => void
  onAccessFailure?: (status: number) => void
  onPlaybackTimeChange?: (seconds: number | null) => void
  panels?: { rubric: ReactNode; transcript: ReactNode }
  playerRef?: Ref<SubmissionVideoPlayerHandle>
  examTitle?: string
  examId?: string
}) {
  const player = useRef<SubmissionVideoPlayerHandle>(null)
  useImperativeHandle(playerRef, () => ({
    getCurrentTime: () => player.current?.getCurrentTime() ?? 0,
    seekTo: (seconds, isStillValid) => player.current?.seekTo(seconds, isStillValid),
    refreshViewingLink: () => player.current?.refreshViewingLink(),
  }), [])
  const scope = useMemo(() => createScope(submissionId, reviewApi), [submissionId, reviewApi])
  const [clock, setClock] = useState<{ scope: Scope; seconds: number | null } | null>(null)
  const currentScope = useRef(scope)
  const timeCallback = useRef(onPlaybackTimeChange)
  useLayoutEffect(() => { currentScope.current = scope; timeCallback.current = onPlaybackTimeChange }, [scope, onPlaybackTimeChange])
  const onTimeChange = useCallback((seconds: number | null) => {
    if (currentScope.current !== scope || !scope.active) return
    const valid = !scope.blocked && seconds !== null && Number.isFinite(seconds) && seconds >= 0 ? seconds : null
    setClock((previous) => previous?.scope === scope && previous.seconds === valid ? previous : { scope, seconds: valid })
    timeCallback.current?.(valid)
  }, [scope])
  const callback = useRef(onWorkLoaded)
  useLayoutEffect(() => { callback.current = onWorkLoaded }, [onWorkLoaded])
  const accessCallback = useRef(onAccessFailure)
  useLayoutEffect(() => { accessCallback.current = onAccessFailure }, [onAccessFailure])
  const [view, setView] = useState<WorkView>(() => empty(scope))
  const reportHeadingId = useId()
  const [, tick] = useReducer((value: number) => value + 1, 0)
  const current = view.scope === scope ? view : empty(scope)
  const work = current.work, report = work?.report ?? null
  const expired = !!report && reportLinkExpired(report)
  function update(change: Partial<WorkView>) { if (scope.active) setView((value) => ({ ...(value.scope === scope ? value : empty(scope)), ...change, scope })) }

  const loadPlayback = useMemo(() => async (id: string, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    if (scope.blocked) throw new PlaybackApiError(403, 'forbidden', 'You do not have permission to view this submission.')
    const operation = scope.sequence + 1; scope.patch({ sequence: operation })
    try {
      const result = await reviewApi.loadWork(id, signal)
      signal?.throwIfAborted()
      if (!scope.active || scope.blocked) throw new DOMException('The request was cancelled.', 'AbortError')
      if (id !== submissionId || result.playback.submissionId !== submissionId || (examId && result.playback.examId !== examId)) throw new PlaybackApiError(503, 'invalid', 'The submission response could not be verified.')
      if (operation === scope.sequence) {
        scope.patch({ work: result })
        setView((value) => ({ ...(value.scope === scope ? value : empty(scope)), work: result, error: null, refreshRequired: false, scope }))
        try { callback.current?.(result) } catch { /* Navigation metadata never changes playback authorization. */ }
      }
      return result.playback
    } catch (error) {
      signal?.throwIfAborted()
      if (scope.active && accessFailure(error)) {
        scope.patch({ blocked: true, work: null }); scope.refresh?.abort(); scope.download?.abort()
        setView({ ...empty(scope), blocked: true, error: errorMessage(error) })
        accessCallback.current?.(Number((error as { status: number }).status))
      } else if (scope.active && operation === scope.sequence) {
        setView((value) => ({ ...(value.scope === scope ? value : empty(scope)), error: errorMessage(error), scope }))
      }
      throw error
    }
  }, [scope, reviewApi, submissionId, examId])

  useEffect(() => {
    scope.patch({ active: true })
    return () => {
      scope.patch({ active: false, sequence: scope.sequence + 1 }); scope.refresh?.abort(); scope.download?.abort()
      for (const timer of scope.timers) clearTimeout(timer)
      for (const url of scope.urls) URL.revokeObjectURL(url)
      scope.timers.clear(); scope.urls.clear(); scope.patch({ work: null })
    }
  }, [scope])
  useEffect(() => {
    if (!report || current.blocked) return
    const delay = Date.parse(report.expiresAt) - Date.now()
    if (!(delay > 0)) return
    const timer = setTimeout(() => tick(), Math.min(delay, 2_147_483_647))
    return () => clearTimeout(timer)
  }, [report, current.blocked])

  async function refreshReport(forQuestions = false) {
    if (scope.refresh || scope.blocked || !scope.active) return
    const abort = new AbortController(), operation = scope.sequence + 1
    scope.patch({ refresh: abort, sequence: operation }); update({ refreshing: true, error: null, message: '' })
    const timeout = setTimeout(() => {
      scope.timers.delete(timeout)
      if (scope.refresh !== abort) return
      // An injected service can ignore cancellation. Retire its lease now so
      // the user can retry, and its eventual completion cannot replace work.
      scope.patch({ refresh: null, sequence: scope.sequence + 1 })
      abort.abort()
      update({ refreshing: false, error: 'The report link could not be refreshed. Check your connection and retry.' })
    }, 20000)
    scope.timers.add(timeout)
    try {
      const result = await reviewApi.loadWork(submissionId, abort.signal)
      if (!scope.active || abort.signal.aborted || scope.blocked || operation !== scope.sequence) return
      if (result.playback.submissionId !== submissionId || (examId && result.playback.examId !== examId)) throw new Error('Mismatched submission')
      scope.patch({ work: result })
      update({ work: result, error: null, message: forQuestions ? 'Question video links refreshed.' : result.report ? 'Report viewing link refreshed.' : 'No written report attached.', refreshRequired: false })
      try { callback.current?.(result) } catch { /* Navigation metadata never changes playback authorization. */ }
    } catch (error) {
      if (!scope.active || abort.signal.aborted) return
      if (accessFailure(error)) {
        scope.patch({ blocked: true, work: null }); scope.download?.abort()
        update({ work: null, blocked: true, error: errorMessage(error) })
        accessCallback.current?.(Number((error as { status: number }).status))
      } else if (operation === scope.sequence) update({ error: errorMessage(error) })
    } finally {
      clearTimeout(timeout); scope.timers.delete(timeout)
      if (scope.refresh === abort) { scope.patch({ refresh: null }); update({ refreshing: false }) }
    }
  }
  async function downloadReport() {
    const selected = scope.work?.report
    if (!scope.active || scope.blocked || scope.download || !selected) return
    if (reportLinkExpired(selected)) { update({ refreshRequired: true, error: 'The report link has expired. Refresh the report link before downloading.' }); return }
    const abort = new AbortController(); scope.patch({ download: abort })
    update({ downloading: true, error: null, message: '' })
    const timeout = setTimeout(() => {
      scope.timers.delete(timeout)
      if (scope.download !== abort) return
      scope.patch({ download: null }); abort.abort()
      update({ downloading: false, error: 'The report download timed out. Check your connection and retry.' })
    }, 20000)
    scope.timers.add(timeout)
    try {
      const file = await fetchSubmissionReport(selected, abort.signal)
      if (!scope.active || abort.signal.aborted || scope.blocked || scope.download !== abort) return
      if (scope.work?.report?.url !== selected.url) { update({ message: 'The report link changed. Download the current report again.' }); return }
      const url = URL.createObjectURL(file); scope.urls.add(url)
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = reportFilename(selected.filename)
      document.body.appendChild(anchor); anchor.click(); anchor.remove()
      const revoke = setTimeout(() => { URL.revokeObjectURL(url); scope.urls.delete(url); scope.timers.delete(revoke) }, 60000)
      scope.timers.add(revoke)
      update({ message: 'PDF download started.' })
    } catch (error) {
      if (!scope.active || abort.signal.aborted) return
      update({ error: error instanceof ReportDownloadError ? error.message : 'The report could not be downloaded. Try again.',
        refreshRequired: error instanceof ReportDownloadError && error.refreshRequired })
    } finally {
      clearTimeout(timeout); scope.timers.delete(timeout)
      if (scope.download === abort) { scope.patch({ download: null }); update({ downloading: false }) }
    }
  }

  return <div className="submission-work" aria-label="Submitted work">
    {work && !current.blocked && <dl className="submission-work__metadata"><div><dt>Student</dt><dd>{work.playback.studentName}</dd></div>
      <div><dt>Exam</dt><dd>{examTitle ?? work.playback.examId}</dd></div><div><dt>Submission status</dt><dd>{work.playback.status.replaceAll('_', ' ')}</dd></div>
      <div><dt>Uploaded</dt><dd>{work.uploadedAt ? new Date(work.uploadedAt).toLocaleString() : 'Not available'}</dd></div></dl>}
    {!current.blocked && (panels ? <div className="grading-workspace__panels">
      {panels.rubric}<div className="grading-workspace__evidence">
        <SubmissionVideoPlayer ref={player} key={submissionId} submissionId={submissionId} loadPlayback={loadPlayback} onPlaybackTimeChange={onTimeChange} />
        {panels.transcript}
      </div>
    </div> : <>
      <SubmissionVideoPlayer ref={player} key={submissionId} submissionId={submissionId} loadPlayback={loadPlayback} onPlaybackTimeChange={onTimeChange} />
      {reviewApi.transcript && <SubmissionTranscriptPanel key={`transcript:${submissionId}`} submissionId={submissionId}
        api={reviewApi.transcript} currentTime={clock?.scope === scope ? clock.seconds : null}
        onSeek={(seconds) => player.current?.seekTo(seconds)} onAccessFailure={onAccessFailure} submissionStatus={work?.playback.status} />}
    </>)}
    {current.blocked && current.error && <p className="submission-work__error" role="alert">{current.error}</p>}
    {!current.blocked && !!work?.questionVideos?.length && <section className="submission-work__report" aria-label="Submitted question videos">
      <header><h2>Question videos</h2><button type="button" disabled={current.refreshing} onClick={() => void refreshReport(true)}>Refresh question video links</button></header>
      <ol className="submission-work__clip-list">{work.questionVideos.map((clip, index) => <li key={clip.questionId}>
        <a href={clip.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
          onClick={event => { if (reportLinkExpired(clip) || scope.blocked) { event.preventDefault(); update({ error: 'The question video link expired. Refresh question video links and open it again.' }) } }}>
          Play question {index + 1} video</a>
      </li>)}</ol>
    </section>}
    {!current.blocked && <section className="submission-work__report" aria-labelledby={reportHeadingId}>
      <header><div><p className="submission-work__eyebrow">Report attachment</p><h2 id={reportHeadingId}>Written report</h2></div>
        <button type="button" disabled={!work || current.refreshing || current.downloading} onClick={() => void refreshReport()}>{current.refreshing ? 'Refreshing report link…' : 'Refresh report link'}</button></header>
      {!work ? <p>{current.error ? 'Submission details are unavailable.' : 'Loading report information…'}</p>
        : !report ? <p>No written report attached.</p> : <>
          <p>{reportFilename(report.filename)} · PDF</p>
          <div className="submission-work__actions">
            {!expired && !current.refreshRequired ? <a href={report.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
              onClick={(event) => { if (reportLinkExpired(report) || scope.blocked) { event.preventDefault(); update({ refreshRequired: true, error: 'The report link has expired. Refresh the report link to continue.' }) } }}>Open PDF report</a>
              : <span aria-disabled="true">Open PDF report</span>}
            <button type="button" disabled={expired || current.refreshRequired || current.downloading || current.refreshing}
              onClick={() => void downloadReport()}>{current.downloading ? 'Downloading PDF…' : 'Download PDF report'}</button>
          </div>
          {(expired || current.refreshRequired) && <p>The report link is unavailable or expired. Refresh the report link to check access and continue.</p>}
        </>}
      {current.error && <p className="submission-work__error" role="alert">{current.error}</p>}
      <p className="submission-work__message" role="status">{current.message}</p>
    </section>}
  </div>
}
