import { forwardRef, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import videojs from 'video.js'
import type Player from 'video.js/dist/types/player'
import 'video.js/dist/video-js.css'
import type { SubmissionPlaybackLoader } from '../lib/submissionPlaybackApi'
import { createSubmissionPlaybackController, SUBMISSION_PLAYBACK_RATES } from '../lib/submissionPlayback'
import type { PlaybackTimeListener, SubmissionPlaybackController, SubmissionPlaybackState, SubmissionVideoAdapter } from '../lib/submissionPlayback'
import { sanitizeVideoPlayerErrors } from '../lib/videoPlayerErrors'
import { videoPlayerSource } from '../lib/videoPlayerSource'
import './SubmissionVideoPlayer.css'

export interface SubmissionVideoPlayerHandle {
  getCurrentTime(): number
  /** A deferred evidence jump is applied only while its owner still validates it. */
  seekTo(seconds: number, isStillValid?: () => boolean): void
  refreshViewingLink(): void
}

export interface SubmissionVideoPlayerProps {
  submissionId: string
  loadPlayback: SubmissionPlaybackLoader
  title?: string
  /** Actual current-source time; null when playback ends or becomes unavailable. */
  onPlaybackTimeChange?: PlaybackTimeListener
}

const INITIAL: SubmissionPlaybackState = Object.freeze({ status: 'loading', error: null,
  message: 'Loading submission video…', retryable: false, submission: null })

function mediaAdapter(player: Player): SubmissionVideoAdapter {
  return {
    on: (event, callback) => { player.on(event, callback) },
    off: (event, callback) => { player.off(event, callback) },
    setSource: (url, mimeType) => {
      const video = player.el().querySelector('video')
      player.src(videoPlayerSource(url, mimeType, (type) => video?.canPlayType(type) ?? ''))
    },
    getSource: () => {
      // Video.js8's bundled declaration calls this Tech, while the runtime
      // method returns a source object (src/type).
      const source = player.currentSource() as unknown as { src?: string }
      return typeof source?.src === 'string' ? source.src : ''
    },
    reset: () => { if (!player.isDisposed()) player.reset() },
    play: () => player.play(),
    pause: () => { player.pause() },
    isPaused: () => player.paused(),
    isEnded: () => player.ended(),
    getCurrentTime: () => player.currentTime() ?? 0,
    setCurrentTime: (seconds) => { player.currentTime(seconds) },
    getDuration: () => player.duration() ?? Number.NaN,
    getRate: () => player.playbackRate() ?? 1,
    setRate: (value) => { player.playbackRate(value) },
    getErrorCode: () => player.error()?.code ?? null,
  }
}

/** Real Video.js controls; the caller injects the authenticated API or demo. */
const SubmissionVideoPlayer = forwardRef<SubmissionVideoPlayerHandle, SubmissionVideoPlayerProps>(function SubmissionVideoPlayer(
  { submissionId, loadPlayback, title = 'Student response video', onPlaybackTimeChange }, ref,
) {
  const host = useRef<HTMLDivElement>(null)
  const controller = useRef<SubmissionPlaybackController | null>(null)
  const headingId = useId()
  const [view, setView] = useState<{ owner: string; value: SubmissionPlaybackState }>({ owner: submissionId, value: INITIAL })
  const state = view.owner === submissionId ? view.value : INITIAL

  useImperativeHandle(ref, () => ({
    getCurrentTime: () => controller.current?.getCurrentTime() ?? 0,
    seekTo: (seconds, isStillValid) => { controller.current?.seekTo(seconds, isStillValid) },
    refreshViewingLink: () => { controller.current?.refreshViewingLink() },
  }), [])

  useLayoutEffect(() => {
    const container = host.current
    if (!container) return
    let disposed = false
    let player: Player | null = null
    let playback: SubmissionPlaybackController | null = null
    let unsubscribe: (() => void) | undefined
    queueMicrotask(() => { if (!disposed) setView({ owner: submissionId, value: INITIAL }) })
    // Video.js owns this child, React owns only its stable wrapper. Creating a
    // fresh child on every mount also supports React StrictMode's setup replay.
    const element = document.createElement('video-js')
    element.classList.add('video-js', 'vjs-big-play-centered')
    element.setAttribute('aria-label', title)
    element.setAttribute('playsinline', '')
    element.setAttribute('referrerpolicy', 'no-referrer')
    element.setAttribute('crossorigin', 'anonymous')
    container.appendChild(element)
    try {
      player = videojs(element, {
        controls: true, autoplay: false, preload: 'metadata', playsinline: true,
        responsive: true, fluid: true, aspectRatio: '16:9',
        playbackRates: [...SUBMISSION_PLAYBACK_RATES],
        errorDisplay: false,
        controlBar: { volumePanel: { inline: false }, pictureInPictureToggle: false },
        html5: { vhs: { withCredentials: false } },
      })
      sanitizeVideoPlayerErrors(player)
      // The native media element should never send application cookies or the
      // current page URL to storage. Authorization is the temporary signed URL.
      const video = player.el().querySelector('video')
      video?.setAttribute('referrerpolicy', 'no-referrer')
      video?.setAttribute('crossorigin', 'anonymous')
      playback = createSubmissionPlaybackController({ submissionId, loadPlayback, player: mediaAdapter(player) })
      controller.current = playback
      const current = playback
      unsubscribe = current.subscribe(() => { if (!disposed) setView({ owner: submissionId, value: current.getSnapshot() }) })
      player.ready(() => { if (!disposed) current.start() })
    } catch {
      queueMicrotask(() => { if (!disposed) setView({ owner: submissionId, value: { ...INITIAL, status: 'error', message: '',
        error: 'The video player could not start. Reload this page or try another browser.', retryable: false } }) })
    }
    return () => {
      disposed = true
      unsubscribe?.()
      playback?.dispose()
      if (controller.current === playback) controller.current = null
      if (player && !player.isDisposed()) player.dispose()
      container.replaceChildren()
    }
  }, [submissionId, loadPlayback, title])

  // A changing consumer callback only replaces the subscription, never the
  // Video.js instance, source, speed or playback position.
  useLayoutEffect(() => {
    if (!onPlaybackTimeChange) return
    if (!controller.current) { onPlaybackTimeChange(null); return }
    return controller.current.subscribeToTime(onPlaybackTimeChange)
  }, [onPlaybackTimeChange, submissionId, loadPlayback, title])

  const busy = state.status === 'loading' || state.status === 'refreshing'
  return <section className="submission-video" aria-label="Submission video player" aria-labelledby={headingId}>
    <div className="submission-video__header"><div><p className="submission-video__eyebrow">Submission {submissionId}</p>
      <h2 id={headingId}>{title}</h2>
      {state.submission && <p className="submission-video__student">{state.submission.studentName} · Exam {state.submission.examId}</p>}
    </div><button type="button" disabled={busy || !state.retryable} onClick={() => controller.current?.refreshViewingLink()}>
      {state.status === 'error' ? 'Retry video' : 'Refresh viewing link'}
    </button></div>
    <div data-vjs-player className={`submission-video__media${state.status === 'error' || state.status === 'missing' ? ' submission-video__media--blocked' : ''}`}>
      <div ref={host} />
    </div>
    {state.error && <p className="submission-video__error" role="alert">{state.error}</p>}
    <p className="submission-video__status" role="status" aria-live="polite">{state.message}</p>
    <p className="submission-video__help">Use the player controls to play, seek, adjust volume or open fullscreen.
      Playback speed: 0.5×–2×. Viewing links refresh without reloading this page.</p>
  </section>
})

export default SubmissionVideoPlayer
