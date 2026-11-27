import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import AppShell from '../components/AppShell'
import SubmissionVideoPlayer from '../components/SubmissionVideoPlayer'
import type { SubmissionVideoPlayerHandle } from '../components/SubmissionVideoPlayer'
import { PlaybackApiError } from '../lib/submissionPlaybackApi'
import type { SubmissionPlaybackLoader } from '../lib/submissionPlaybackApi'
import InstructorSubmissionsPage from '../pages/InstructorSubmissionsPage'
import InstructorDashboardPage from '../pages/InstructorDashboardPage'
import { createMockSubmissionReviewApi } from '../lib/submissionReviewApi'
import { createDemoExamStatisticsApi } from '../lib/examStatisticsDemo'
import fixture from '../assets/submission-review/demo-response-a.mp4'
import fixtureB from '../assets/submission-review/demo-response-b.mp4'
import './SubmissionVideoPreview.css'

type Outcome = 'ready' | 'forbidden' | 'not-found' | 'network' | 'missing' | 'media-error'
const PREVIEW_ACTOR = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function OverviewPreviewRoute() {
  const params = useParams()
  return <InstructorSubmissionsPage actorId={PREVIEW_ACTOR} submissionId={params['*'] || undefined} />
}

/** Task 17.3: the class dashboard with demo statistics built from the demo final grades. */
function DashboardPreviewRoute() {
  const api = useMemo(() => createMockSubmissionReviewApi(PREVIEW_ACTOR), [])
  const statistics = useMemo(() => createDemoExamStatisticsApi(api.approval!), [api])
  useEffect(() => () => api.dispose(), [api])
  return <InstructorDashboardPage exams={api} statistics={statistics} />
}

/** Local synthetic service, excluded from ordinary production builds. */
export default function SubmissionVideoPreview() {
  const player = useRef<SubmissionVideoPlayerHandle>(null)
  const [submissionId, setSubmissionId] = useState('21')
  const [mounted, setMounted] = useState(true)
  const [requestCount, setRequestCount] = useState(0)
  const [lastRequest, setLastRequest] = useState('Waiting for the first request')
  const [outcome, setOutcome] = useState<Outcome>('ready')
  const nextOutcome = useRef<Outcome>('ready')
  const shortLink = useRef(false)
  const sequence = useRef(0)
  const fixtureBlobs = useRef(new Map<string, Blob>())
  const fixtureUrls = useRef(new Set<string>())
  const [position, setPosition] = useState<number | null>(null)
  const [tab, setTab] = useState<'overview' | 'dashboard' | 'player'>(() =>
    window.location.hash === '#overview' ? 'overview' : window.location.hash === '#dashboard' ? 'dashboard' : 'player')
  const overview = tab === 'overview'
  useEffect(() => () => {
    for (const url of fixtureUrls.current) URL.revokeObjectURL(url)
    fixtureUrls.current.clear()
    fixtureBlobs.current.clear()
  }, [])
  const loadPlayback = useCallback<SubmissionPlaybackLoader>(async (id, signal) => {
    signal?.throwIfAborted()
    await new Promise<void>((resolve, reject) => {
      const finish = () => { signal?.removeEventListener('abort', cancel); resolve() }
      const timer = setTimeout(finish, 160)
      const cancel = () => { clearTimeout(timer); reject(new DOMException('Request cancelled', 'AbortError')) }
      signal?.addEventListener('abort', cancel, { once: true })
    })
    signal?.throwIfAborted()
    const grant = ++sequence.current
    setRequestCount(grant)
    setLastRequest(`GET /IndividualSubmission?submission_id=${id} (mock)`)
    if (nextOutcome.current === 'forbidden') throw new PlaybackApiError(403, 'forbidden', 'You do not have permission to view this submission. Ask the instructor to check your assignment.')
    if (nextOutcome.current === 'not-found') throw new PlaybackApiError(404, 'not-found', 'The submission was not found.')
    if (nextOutcome.current === 'network') throw new PlaybackApiError(503, 'unavailable', 'The video information could not be loaded. Check your connection and try again.')
    const seconds = shortLink.current ? 5 : 900
    shortLink.current = false
    let url: string | null = null
    if (nextOutcome.current !== 'missing') {
      // Pages does not consistently serve ranged media. Only this synthetic
      // demo uses local object URLs; production keeps the signed HTTPS source.
      let blob: Blob
      if (nextOutcome.current === 'media-error') blob = new Blob(['Unavailable synthetic video'], { type: 'video/mp4' })
      else {
        const asset = id === '21' ? fixture : fixtureB
        const cached = fixtureBlobs.current.get(asset)
        if (cached) blob = cached
        else {
          const response = await fetch(asset, { signal, credentials: 'omit', redirect: 'error' })
          if (!response.ok) throw new PlaybackApiError(503, 'unavailable', 'The synthetic video could not be loaded. Check your connection and retry.')
          blob = await response.blob()
          signal?.throwIfAborted()
          fixtureBlobs.current.set(asset, blob)
        }
      }
      signal?.throwIfAborted()
      url = URL.createObjectURL(blob)
      fixtureUrls.current.add(url)
    }
    return {
      submissionId: id, examId: '7', studentName: id === '21' ? 'Synthetic Student A' : 'Synthetic Student B',
      status: 'uploaded', durationMs: id === '21' ? 24_000 : 18_000,
      video: url === null ? null : {
        url,
        expiresAt: new Date(Date.now() + seconds * 1000).toISOString(), mimeType: 'video/mp4',
      },
    }
  }, [])

  function chooseOutcome(value: Outcome) {
    nextOutcome.current = value
    setOutcome(value)
  }

  return <AppShell navigation={<ul className="flex flex-col gap-2 text-sm"><li>Exams</li><li className="rounded-md bg-sky-100 px-1 py-3 text-sky-800 md:px-3">Videos</li></ul>}
    account={<span className="text-xs text-slate-500">Synthetic grader · review demo</span>}>
    <div className="submission-video-preview">
      <p className="submission-video-preview__eyebrow">Task 11.4 · Video playback</p>
      <h1>{overview ? 'Instructor submission review' : tab === 'dashboard' ? 'Class dashboard' : 'Submission video review'}</h1>
      <p className="submission-video-preview__notice">Synthetic video preview. Playback is real; viewing-link responses are mocked. No student data, grading changes or cloud storage requests.</p>
      <div className="submission-video-preview__tabs" aria-label="Review demonstrations">
        <button type="button" aria-pressed={overview} onClick={() => { setTab('overview'); window.history.replaceState(null, '', '#overview') }}>Student submissions overview</button>
        <button type="button" aria-pressed={tab === 'dashboard'} onClick={() => { setTab('dashboard'); window.history.replaceState(null, '', '#dashboard') }}>Class dashboard</button>
        <button type="button" aria-pressed={tab === 'player'} onClick={() => { setTab('player'); window.history.replaceState(null, '', window.location.pathname) }}>Player link recovery demo</button>
      </div>
      {overview ? <MemoryRouter initialEntries={['/instructor/submissions']}><Routes>
        <Route path="/instructor/submissions/*" element={<OverviewPreviewRoute />} />
      </Routes></MemoryRouter> : tab === 'dashboard' ? <MemoryRouter initialEntries={['/instructor/dashboard']}><Routes>
        <Route path="/instructor/dashboard" element={<DashboardPreviewRoute />} />
        <Route path="/instructor/submissions/*" element={<OverviewPreviewRoute />} />
      </Routes></MemoryRouter> : <>
      <div className="submission-video-preview__layout">
        <div>{mounted ? <SubmissionVideoPlayer ref={player} submissionId={submissionId} loadPlayback={loadPlayback} />
          : <section className="submission-video-preview__panel"><h2>Player closed</h2><p>The player and its media resources have been disposed.</p></section>}</div>
        <aside className="submission-video-preview__panel" aria-label="Playback demo controls">
          <h2>Try link recovery</h2>
          <p>Play at 1.5×, then use a short link. After five seconds the player requests a replacement without reloading this page.</p>
          <button type="button" disabled={!mounted || outcome !== 'ready'} onClick={() => { shortLink.current = true; player.current?.refreshViewingLink() }}>Use a 5-second viewing link</button>
          <label>Next viewing-link response<select value={outcome} onChange={(event) => chooseOutcome(event.target.value as Outcome)}>
            <option value="ready">Available video</option><option value="forbidden">Access denied (403)</option>
            <option value="not-found">Submission missing (404)</option><option value="network">Network failure (503)</option>
            <option value="missing">No video attached</option>
            <option value="media-error">Video transfer/playback failure</option>
          </select></label>
          <p>Select a response, then press Refresh viewing link in the player. Permission denial stops automatic retries. To start a new authorized session, select Available video and reopen the player.</p>
          <p role="status">Viewing-link requests: <strong>{requestCount}</strong></p><p className="submission-video-preview__request">{lastRequest}</p>
          <h2>Playback interface</h2>
          <p>These methods are ready for the later transcript and evidence tools.</p>
          <button type="button" disabled={!mounted} onClick={() => setPosition(player.current?.getCurrentTime() ?? null)}>Read playback time</button>
          <output>{position === null ? 'No time read yet' : `Playback time: ${position.toFixed(1)} seconds`}</output>
          <button type="button" disabled={!mounted} onClick={() => player.current?.seekTo(7)}>Seek to 00:07</button>
          <button type="button" onClick={() => { setSubmissionId((id) => id === '21' ? '22' : '21'); setPosition(null) }}>Next submission</button>
          <button type="button" onClick={() => setMounted((value) => !value)}>{mounted ? 'Unmount player' : 'Mount player'}</button>
          <p>This preview does not implement the rubric, transcript synchronization or grading workspace.</p>
        </aside>
      </div>
      </>}
    </div>
  </AppShell>
}
