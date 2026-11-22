import type { SubmissionPlayback, SubmissionPlaybackLoader } from './submissionPlaybackApi'

export const SUBMISSION_PLAYBACK_RATES = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 2])
export const SUBMISSION_PLAYBACK_TIMEOUT_MS = 20_000
export type PlaybackTimeListener = (seconds: number | null) => void

/** The small media boundary makes refresh/recovery independently testable. */
export interface SubmissionVideoAdapter {
  on(event: string, callback: () => void): void
  off(event: string, callback: () => void): void
  setSource(url: string, mimeType?: string): void
  getSource(): string
  reset(): void
  play(): Promise<void> | void
  pause(): void
  isPaused(): boolean
  /** Native ended state disambiguates queued events from a replaced source. */
  isEnded?(): boolean
  getCurrentTime(): number
  setCurrentTime(seconds: number): void
  getDuration(): number
  getRate(): number
  setRate(rate: number): void
  getErrorCode(): number | null
}

export interface SubmissionPlaybackState {
  readonly status: 'loading' | 'refreshing' | 'ready' | 'expired' | 'error' | 'missing'
  readonly error: string | null
  readonly message: string
  readonly retryable: boolean
  /** Signed links stay private to the controller and media element. */
  readonly submission: Omit<SubmissionPlayback, 'video'> | null
}

interface RestorePoint { position: number; rate: number; playing: boolean }

const INITIAL: SubmissionPlaybackState = Object.freeze({
  status: 'loading', error: null, message: 'Loading submission video…', retryable: false, submission: null,
})
const finiteTime = (value: number) => Number.isFinite(value) && value >= 0 ? value : 0
const rate = (value: number) => SUBMISSION_PLAYBACK_RATES.includes(value) ? value : 1

function safeFailure(error: unknown): { message: string; retryable: boolean; removeSource: boolean } {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : null
  if (status === 401) return { message: 'Your session has expired. Sign in again to view this submission.', retryable: false, removeSource: true }
  if (status === 403) return { message: 'You do not have permission to view this submission.', retryable: false, removeSource: true }
  if (status === 404) return { message: 'This submission or its video is no longer available.', retryable: false, removeSource: true }
  return { message: 'The viewing link could not be loaded. Check your connection and retry.', retryable: true, removeSource: false }
}

/** One submission, one player, cancellable authorization and bounded recovery. */
export function createSubmissionPlaybackController({ submissionId, loadPlayback, player, now = Date.now }: {
  submissionId: string; loadPlayback: SubmissionPlaybackLoader; player: SubmissionVideoAdapter; now?: () => number
}) {
  let state = INITIAL
  let active = true
  let started = false
  let generation = 0
  let request: AbortController | null = null
  let requestTimer: ReturnType<typeof setTimeout> | null = null
  let mediaTimer: ReturnType<typeof setTimeout> | null = null
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  let link: SubmissionPlayback['video'] = null
  let restore: RestorePoint | null = null
  let intendedPlaying = false
  let automaticRecoveryUsed = false
  let lastSuccessfulPosition = 0
  let replacingSource = false
  let playbackTime: number | null = null
  let queuedPosition: number | null = null
  // Evidence can be revoked while metadata or a renewed viewing link loads.
  // Keep its target separate from the original restoration point so revocation
  // cannot overwrite a legitimate playback position, speed or playing state.
  let guardedPosition: { position: number; isStillValid: () => boolean } | null = null
  let ended = false
  const subscribers = new Set<() => void>()
  const timeSubscribers = new Set<PlaybackTimeListener>()

  function publishTime(seconds: number | null) {
    if (Object.is(playbackTime, seconds)) return
    playbackTime = seconds
    for (const notify of [...timeSubscribers]) notify(seconds)
  }

  function publish(change: Partial<SubmissionPlaybackState>) {
    if (!active) return
    state = Object.freeze({ ...state, ...change })
    if (state.status === 'error' || state.status === 'missing' || state.status === 'expired') publishTime(null)
    for (const notify of [...subscribers]) notify()
  }
  function clearRequestTimer() { if (requestTimer !== null) clearTimeout(requestTimer); requestTimer = null }
  function clearMediaTimer() { if (mediaTimer !== null) clearTimeout(mediaTimer); mediaTimer = null }
  function clearExpiryTimer() { if (expiryTimer !== null) clearTimeout(expiryTimer); expiryTimer = null }
  function pause() {
    replacingSource = true
    try { player.pause() } catch { /* The player may have been removed by its owner. */ }
    replacingSource = false
  }
  function guardAllows(check: () => boolean): boolean {
    try { return check() === true } catch { return false }
  }
  function pendingGuardedPosition() {
    const pending = guardedPosition
    if (pending && !guardAllows(pending.isStillValid)) {
      guardedPosition = null
      return null
    }
    return pending
  }
  function snapshot(): RestorePoint {
    return restore ?? { position: finiteTime(player.getCurrentTime()), rate: rate(player.getRate()), playing: intendedPlaying }
  }
  function removeSource() {
    clearMediaTimer(); clearExpiryTimer(); pause(); link = null; restore = null; intendedPlaying = false
    guardedPosition = null
    ended = false; publishTime(null)
    replacingSource = true
    try { player.reset() } catch { /* Cleanup never discloses media errors. */ }
    replacingSource = false
  }
  function fail(error: unknown) {
    const failure = safeFailure(error)
    clearRequestTimer(); clearMediaTimer(); clearExpiryTimer(); pause()
    if (failure.removeSource) removeSource()
    publish({ status: 'error', error: failure.message, message: '', retryable: failure.retryable,
      ...(failure.removeSource ? { submission: null } : {}) })
  }
  const expired = () => !!link && Date.parse(link.expiresAt) <= now()
  function scheduleExpiry() {
    clearExpiryTimer()
    if (!active || !link) return
    const delay = Math.max(0, Date.parse(link.expiresAt) - now())
    expiryTimer = setTimeout(() => {
      expiryTimer = null
      if (!active || !link) return
      if (!expired()) { scheduleExpiry(); return }
      if (request || state.status === 'refreshing') return
      if (intendedPlaying && !player.isPaused()) recoverAutomatically()
      else publish({ status: 'expired', error: null, message: 'This viewing link has expired. Press Play or refresh the link to continue.', retryable: true })
    }, Math.min(delay, 2_147_483_647))
  }

  async function load(preserve: boolean, automatic = false) {
    if (!active || request || (!state.retryable && state.status === 'error')) return false
    if (automatic && automaticRecoveryUsed) return false
    if (automatic) automaticRecoveryUsed = true
    else automaticRecoveryUsed = false
    const saved = preserve ? snapshot() : { position: queuedPosition ?? 0, rate: 1, playing: false }
    queuedPosition = null
    restore = saved
    pause(); clearExpiryTimer(); clearMediaTimer()
    const operation = ++generation
    const abort = new AbortController()
    request = abort
    publish({ status: preserve ? 'refreshing' : 'loading', error: null, retryable: false,
      message: preserve ? 'Refreshing viewing link… Your playback position is kept.' : 'Loading submission video…' })
    if (!active) return false
    requestTimer = setTimeout(() => {
      if (!active || operation !== generation) return
      request = null; ++generation; abort.abort(); fail(null)
    }, SUBMISSION_PLAYBACK_TIMEOUT_MS)
    try {
      const result = await loadPlayback(submissionId, abort.signal)
      if (!active || operation !== generation || abort.signal.aborted) return false
      clearRequestTimer(); request = null
      // Defend injected loaders too: never show another student's media.
      if (!result || result.submissionId !== submissionId || (result.video &&
        (!Number.isFinite(Date.parse(result.video.expiresAt)) || Date.parse(result.video.expiresAt) <= now()))) {
        fail(null); return false
      }
      const { video, ...metadata } = result
      publish({ submission: Object.freeze(metadata) })
      if (!active) return false
      if (!video) {
        removeSource()
        publish(result.hasQuestionVideos
          ? { status: 'missing', error: null, message: 'Open the individual question videos below. The combined video becomes available after processing.', retryable: true }
          : { status: 'missing', error: 'No video is available for this submission.', message: '', retryable: false })
        return true
      }
      link = video
      replacingSource = true
      try { player.setSource(video.url, video.mimeType) }
      finally { replacingSource = false }
      if (!active) return false
      if (restore) mediaTimer = setTimeout(() => {
        if (!active || operation !== generation) return
        clearMediaTimer(); pause()
        publish({ status: 'error', error: 'The video did not become ready. Check your connection and retry.', message: '', retryable: true })
      }, SUBMISSION_PLAYBACK_TIMEOUT_MS)
      return true
    } catch (error) {
      if (!active || operation !== generation || abort.signal.aborted) return false
      request = null; fail(error); return false
    }
  }

  function recoverAutomatically() {
    if (automaticRecoveryUsed) {
      pause(); clearMediaTimer(); clearExpiryTimer()
      publish({ status: 'error', error: 'The video could not be played after refreshing its link. Check your connection or ask the instructor to check the video, then retry.', message: '', retryable: true })
      return
    }
    void load(true, true)
  }
  function currentSource() { return !!link && player.getSource() === link.url }
  function reportCurrentTime() {
    // Source replacement briefly resets native currentTime to zero. Keep the
    // previous valid clock until metadata restores the requested position.
    if (!active || replacingSource || request || restore || state.status === 'loading' || state.status === 'refreshing') return
    if (player.isEnded?.()) ended = true
    if (ended || state.status !== 'ready' || !currentSource() || expired()) { publishTime(null); return }
    const seconds = player.getCurrentTime()
    publishTime(Number.isFinite(seconds) && seconds >= 0 ? seconds : null)
  }
  function metadataReady() {
    if (!active || !currentSource()) return
    if (!restore) {
      // A native seek can fail before metadata is available even after the
      // source was installed. Retry only a still-authorized evidence target.
      const pending = state.status === 'ready' ? pendingGuardedPosition() : null
      if (pending) {
        const duration = player.getDuration()
        const target = Number.isFinite(duration) && duration > 0 ? Math.min(pending.position, duration) : pending.position
        try {
          if (guardAllows(pending.isStillValid)) { player.setCurrentTime(target); ended = false }
          if (guardedPosition === pending) guardedPosition = null
        } catch { /* A later metadata event can retry without altering playback. */ }
      }
      reportCurrentTime(); return
    }
    if (request || (state.status !== 'loading' && state.status !== 'refreshing')) return
    clearMediaTimer()
    const saved = restore
    restore = null
    const duration = player.getDuration()
    let target = saved.position
    try {
      player.setRate(saved.rate)
      const pending = pendingGuardedPosition()
      const position = pending?.position ?? saved.position
      target = Number.isFinite(duration) && duration > 0 ? Math.min(position, Math.max(0, duration - 0.05)) : position
      player.setCurrentTime(target)
      if (guardedPosition === pending) guardedPosition = null
    } catch {
      restore = saved
      pause()
      publish({ status: 'error', error: 'The video position could not be restored. Retry loading the video.', message: '', retryable: true })
      return
    }
    lastSuccessfulPosition = target
    intendedPlaying = saved.playing
    ended = false
    publish({ status: 'ready', error: null, message: started && saved.position > 0 ? 'Viewing link ready. Playback position and speed restored.' : 'Video ready. Press Play to watch the response.', retryable: true })
    if (!active) return
    reportCurrentTime()
    if (!active) return
    scheduleExpiry()
    if (expired()) { recoverAutomatically(); return }
    if (saved.playing) {
      const playGeneration = generation
      try {
        const play = player.play()
        if (play && typeof play.catch === 'function') void play.catch(() => {
          if (!active || playGeneration !== generation || !currentSource() || state.status !== 'ready') return
          intendedPlaying = false
          publish({ message: 'Playback is ready. Press Play to continue; your browser blocked automatic playback.' })
        })
      } catch {
        intendedPlaying = false
        publish({ message: 'Playback is ready. Press Play to continue.' })
      }
    } else pause()
  }
  function mediaError() {
    if (!active || replacingSource || request || !currentSource() || state.status === 'error' || state.status === 'missing') return
    // Media elements do not reliably expose the HTTP status of a signed GET.
    // Re-authorize once for a network/source failure; API401/403 stops recovery.
    const code = player.getErrorCode()
    if (expired() || code === 2 || code === 4) recoverAutomatically()
    else {
      clearMediaTimer(); clearExpiryTimer(); restore = snapshot(); pause()
      publish({ status: 'error', error: code === 3 ? 'This video could not be decoded. Try another browser or ask the instructor to check the video.' : 'Video playback was interrupted. Check your connection and retry.', message: '', retryable: true })
    }
  }
  function playingRequested() {
    if (!active || replacingSource || request || !link) return
    if (state.status === 'error' || state.status === 'missing') { pause(); return }
    intendedPlaying = true
    ended = false
    if (expired()) recoverAutomatically()
    else reportCurrentTime()
  }
  function paused() { if (active && !replacingSource && !request && !restore && player.isPaused()) intendedPlaying = false }
  function progressed() {
    if (!active) return
    reportCurrentTime()
    if (!currentSource() || restore || state.status !== 'ready') return
    // Only successful playback progress opens a new recovery incident.
    if (intendedPlaying && !player.isPaused() && player.getCurrentTime() > lastSuccessfulPosition + 0.5) {
      automaticRecoveryUsed = false
      lastSuccessfulPosition = player.getCurrentTime()
    }
  }
  function seeking() {
    if (!active || replacingSource || request || restore) return
    ended = false
    if (expired()) recoverAutomatically()
    else reportCurrentTime()
  }
  function playbackEnded() {
    if (!active || replacingSource || request || restore || !currentSource() || state.status !== 'ready') return
    const actuallyEnded = player.isEnded?.()
    // Video.js can deliver an old source's queued event after a replacement is
    // already playing. Trust the current native state, not that event alone.
    if (actuallyEnded === false) return
    if (actuallyEnded === undefined) {
      const duration = player.getDuration(), position = player.getCurrentTime()
      if (!player.isPaused() || !Number.isFinite(duration) || duration <= 0 ||
          !Number.isFinite(position) || position < duration - 0.05) return
    }
    ended = true; intendedPlaying = false; publishTime(null)
  }
  const listeners: [string, () => void][] = [['loadedmetadata', metadataReady], ['error', mediaError], ['play', playingRequested],
    ['pause', paused], ['timeupdate', progressed], ['seeking', seeking], ['seeked', reportCurrentTime], ['ended', playbackEnded]]
  for (const [name, callback] of listeners) player.on(name, callback)

  return {
    getSnapshot: () => state,
    getServerSnapshot: () => INITIAL,
    subscribe(listener: () => void) { subscribers.add(listener); return () => { subscribers.delete(listener) } },
    /** Immediately replays the clock; replacing a listener never replaces the player. */
    subscribeToTime(listener: PlaybackTimeListener) {
      if (!active) { listener(null); return () => {} }
      timeSubscribers.add(listener)
      listener(playbackTime)
      return () => { timeSubscribers.delete(listener) }
    },
    start() { if (active && !started) { started = true; void load(false) } },
    refreshViewingLink() { void load(!!link || !!restore) },
    getCurrentTime() { return active ? finiteTime(restore?.position ?? player.getCurrentTime()) : 0 },
    seekTo(seconds: number, isStillValid?: () => boolean) {
      if (!active || !Number.isFinite(seconds) || seconds < 0 || state.status === 'error' || state.status === 'missing') return
      if (isStillValid !== undefined) {
        if (!guardAllows(isStillValid)) return
        const pending = { position: seconds, isStillValid }
        if (restore || request || !link) { guardedPosition = pending; return }
        if (expired()) { guardedPosition = pending; recoverAutomatically(); return }
        const duration = currentSource() ? player.getDuration() : Number.NaN
        const position = Number.isFinite(duration) && duration > 0 ? Math.min(seconds, duration) : seconds
        try {
          // Recheck at the actual operation as well as when it was requested.
          if (!guardAllows(isStillValid)) return
          guardedPosition = null
          player.setCurrentTime(position); ended = false; reportCurrentTime()
        } catch { guardedPosition = pending }
        return
      }
      // A new manual/generic seek always wins over older deferred evidence.
      guardedPosition = null
      // A pending replacement can have a different duration. Clamp against its
      // own metadata, rather than a previous source's duration or placeholder.
      const duration = link && !restore && currentSource() ? player.getDuration() : Number.NaN
      const position = Number.isFinite(duration) && duration > 0 ? Math.min(seconds, duration) : seconds
      if (restore) restore = { ...restore, position }
      else if (link) {
        if (expired()) { restore = { ...snapshot(), position }; recoverAutomatically() }
        else try { player.setCurrentTime(position); ended = false; reportCurrentTime() } catch { /* Metadata may not be ready yet. */ }
      } else queuedPosition = seconds
    },
    dispose() {
      if (!active) return
      active = false; ++generation; request?.abort(); request = null
      publishTime(null); timeSubscribers.clear()
      clearRequestTimer(); clearMediaTimer(); clearExpiryTimer()
      for (const [name, callback] of listeners) player.off(name, callback)
      subscribers.clear(); removeSource()
    },
  }
}

export type SubmissionPlaybackController = ReturnType<typeof createSubmissionPlaybackController>
