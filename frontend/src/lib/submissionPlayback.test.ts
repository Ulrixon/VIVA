import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSubmissionPlaybackController, SUBMISSION_PLAYBACK_RATES, SUBMISSION_PLAYBACK_TIMEOUT_MS } from './submissionPlayback'
import type { SubmissionVideoAdapter } from './submissionPlayback'
import type { SubmissionPlayback, SubmissionPlaybackLoader } from './submissionPlaybackApi'

class Media implements SubmissionVideoAdapter {
  listeners = new Map<string, Set<() => void>>()
  source = ''; time = 0; duration = 60; rate = 1; paused = true; error = 2
  on(event: string, callback: () => void) { if (!this.listeners.has(event)) this.listeners.set(event, new Set()); this.listeners.get(event)!.add(callback) }
  off(event: string, callback: () => void) { this.listeners.get(event)?.delete(callback) }
  emit(event: string) { for (const callback of [...(this.listeners.get(event) ?? [])]) callback() }
  setSource = vi.fn((url: string) => { this.source = url; this.time = 0; this.rate = 1; this.paused = true })
  getSource = () => this.source
  reset = vi.fn(() => { this.source = ''; this.time = 0; this.paused = true })
  play = vi.fn(() => { this.paused = false; this.emit('play'); return Promise.resolve() })
  pause = vi.fn(() => { this.paused = true; this.emit('pause') })
  isPaused = () => this.paused
  isEnded?: () => boolean
  getCurrentTime = () => this.time
  setCurrentTime = vi.fn((value: number) => { this.time = value })
  getDuration = () => this.duration
  getRate = () => this.rate
  setRate = vi.fn((value: number) => { this.rate = value })
  getErrorCode = () => this.error
}
function playback(change: Partial<SubmissionPlayback> = {}): SubmissionPlayback {
  return { submissionId: '21', examId: '7', studentName: 'Synthetic Student', status: 'uploaded', durationMs: 60000,
    video: { url: 'https://storage.invalid/video.mp4?signature=private-first', expiresAt: new Date(Date.now() + 900000).toISOString(), mimeType: 'video/mp4' }, ...change }
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
async function flush() { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() }
function setup(loader: SubmissionPlaybackLoader = async () => playback()) {
  const media = new Media(), load = vi.fn(loader)
  const controller = createSubmissionPlaybackController({ submissionId: '21', loadPlayback: load, player: media })
  async function ready() { controller.start(); await flush(); media.emit('loadedmetadata') }
  return { media, load, controller, ready }
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-02T12:00:00Z')) })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

describe('submission playback and signed-link renewal', () => {
  it('publishes the actual ready-source clock for metadata, progress and seeks', async () => {
    const { media, controller, ready } = setup(), clock = vi.fn()
    controller.subscribeToTime(clock)
    expect(clock.mock.calls).toEqual([[null]])
    await ready(); expect(clock).toHaveBeenLastCalledWith(0)
    media.time = 3.25; media.emit('timeupdate')
    media.time = 17.5; media.emit('seeking')
    media.time = 17.75; media.emit('seeked')
    expect(clock.mock.calls).toEqual([[null], [0], [3.25], [17.5], [17.75]])
    media.emit('timeupdate'); expect(clock).toHaveBeenCalledTimes(5)
    media.time = Number.NaN; media.emit('timeupdate'); expect(clock).toHaveBeenLastCalledWith(null)
    media.time = 0; media.emit('loadedmetadata'); expect(clock).toHaveBeenLastCalledWith(0)
  })

  it('keeps the latest seek before startup or metadata without reporting an unplayed target', async () => {
    const pending = deferred<SubmissionPlayback>()
    const { media, controller } = setup(() => pending.promise), clock = vi.fn()
    controller.subscribeToTime(clock)
    media.duration = 2 // An old/placeholder duration must not truncate the queued seek.
    controller.seekTo(12); controller.start(); controller.seekTo(24)
    media.emit('seeking'); media.emit('seeked')
    expect(clock.mock.calls).toEqual([[null]])
    pending.resolve(playback()); await flush(); controller.seekTo(31.5)
    expect(media.setCurrentTime).not.toHaveBeenCalled()
    media.duration = 60
    media.emit('loadedmetadata')
    expect(media.time).toBe(31.5); expect(media.paused).toBe(true)
    expect(clock.mock.calls).toEqual([[null], [31.5]])
    expect(media.play).not.toHaveBeenCalled()
  })

  it('defers an accepted evidence seek until metadata without forcing playback', async () => {
    const { media, controller } = setup(), current = vi.fn(() => true)
    controller.seekTo(14.5, current); controller.start(); await flush()
    expect(media.setCurrentTime).not.toHaveBeenCalled()
    media.emit('loadedmetadata')
    expect(media.time).toBe(14.5); expect(media.paused).toBe(true)
    expect(current).toHaveBeenCalledTimes(2)
    expect(media.play).not.toHaveBeenCalled()
  })

  it.each(['no-citations', 'rejected-after-refresh'])('revokes deferred evidence for %s without moving the video', async () => {
    const pending = deferred<SubmissionPlayback>()
    const { media, controller } = setup(() => pending.promise)
    let accepted = true
    controller.start(); controller.seekTo(24, () => accepted)
    accepted = false
    pending.resolve(playback()); await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(0); expect(media.setCurrentTime).toHaveBeenCalledWith(0)
    expect(media.setCurrentTime).not.toHaveBeenCalledWith(24)
    expect(media.paused).toBe(true); expect(media.play).not.toHaveBeenCalled()
  })

  it('keeps the original pending manual position if newer evidence loses validation', async () => {
    const { media, controller } = setup()
    let accepted = true
    controller.seekTo(9); controller.seekTo(24, () => accepted)
    controller.start(); await flush(); accepted = false; media.emit('loadedmetadata')
    expect(media.time).toBe(9)
  })

  it.each([true, false])('preserves signed-link restore position, speed and paused state when evidence is revoked; paused=%s', async (paused) => {
    let grant = 0
    const { media, controller, ready } = setup(async () => playback({ video: {
      url: `https://storage.invalid/${++grant}.mp4`, expiresAt: new Date(Date.now() + 900000).toISOString(),
    } }))
    await ready(); media.time = 18; media.rate = 1.5
    if (!paused) await media.play()
    controller.refreshViewingLink()
    let accepted = true
    controller.seekTo(37, () => accepted)
    accepted = false
    await flush(); media.emit('loadedmetadata'); await flush()
    expect(media.time).toBe(18); expect(media.rate).toBe(1.5); expect(media.paused).toBe(paused)
  })

  it('applies an accepted evidence seek during renewal while retaining speed and playing state', async () => {
    const { media, controller, ready } = setup()
    await ready(); media.time = 18; media.rate = 2; await media.play()
    controller.refreshViewingLink(); controller.seekTo(37, () => true)
    await flush(); media.emit('loadedmetadata'); await flush()
    expect(media.time).toBe(37); expect(media.rate).toBe(2); expect(media.paused).toBe(false)
  })

  it.each([true, false])('a later generic seek supersedes deferred evidence regardless of its eventual verdict: %s', async (accepted) => {
    const { media, controller } = setup()
    let currentVerdict = true
    controller.seekTo(24, () => currentVerdict); controller.start(); controller.seekTo(11)
    currentVerdict = accepted
    await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(11)
    media.emit('loadedmetadata'); expect(media.time).toBe(11)
  })

  it('a manual seek during signed-link renewal is not cancelled by a previously queued evidence guard', async () => {
    const { media, controller, ready } = setup()
    await ready(); media.time = 15; media.rate = 1.5
    controller.refreshViewingLink()
    let accepted = true
    controller.seekTo(28, () => accepted); controller.seekTo(6); accepted = false
    await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(6); expect(media.rate).toBe(1.5)
  })

  it('the newest accepted evidence target replaces an older pending evidence target', async () => {
    const { media, controller } = setup()
    controller.start(); controller.seekTo(24, () => true); controller.seekTo(8, () => true)
    await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(8)
  })

  it('fails closed for throwing guards at request time and at deferred application', async () => {
    const { media, controller } = setup()
    const throws = () => { throw new Error('Synthetic expired evidence lease') }
    expect(() => controller.seekTo(20, throws)).not.toThrow()
    let revoked = false
    controller.seekTo(30, () => { if (revoked) throw new Error('Synthetic stale evidence'); return true })
    controller.start(); await flush(); revoked = true
    expect(() => media.emit('loadedmetadata')).not.toThrow()
    expect(media.time).toBe(0)
  })

  it('checks an immediate guard again at the actual seek and leaves speed/paused state unchanged', async () => {
    const { media, controller, ready } = setup()
    await ready(); media.time = 13; media.rate = 2
    const stale = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
    controller.seekTo(24, stale)
    expect(media.time).toBe(13); expect(media.rate).toBe(2); expect(media.paused).toBe(true)
    controller.seekTo(7, () => true)
    expect(media.time).toBe(7); expect(media.rate).toBe(2); expect(media.paused).toBe(true)
  })

  it('does not rewind an already-applied evidence seek when later metadata finds its old guard revoked', async () => {
    const { media, controller, ready } = setup()
    await ready()
    let accepted = true
    controller.seekTo(24, () => accepted); accepted = false
    media.time = 25; media.emit('loadedmetadata')
    expect(media.time).toBe(25)
  })

  it('a revoked pending seek after a metadata application failure still restores the original baseline', async () => {
    const { media, controller, ready } = setup()
    await ready(); media.time = 12; media.rate = 1.5
    controller.refreshViewingLink()
    let accepted = true
    controller.seekTo(29, () => accepted)
    await flush(); media.setCurrentTime.mockImplementationOnce(() => { throw new Error('Synthetic metadata race') })
    media.emit('loadedmetadata'); expect(controller.getSnapshot().status).toBe('error')
    accepted = false; controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(12); expect(media.rate).toBe(1.5)
  })

  it('preserves the reported clock across signed-link replacement and publishes restored seeks', async () => {
    let grant = 0
    const { media, controller, ready } = setup(async () => playback({ video: {
      url: `https://storage.invalid/${++grant}.mp4`, expiresAt: new Date(Date.now() + 900000).toISOString(),
    } })), clock = vi.fn()
    controller.subscribeToTime(clock); await ready()
    media.time = 18; media.rate = 1.5; await media.play(); media.emit('timeupdate')
    controller.refreshViewingLink()
    media.time = 0; media.emit('timeupdate'); media.emit('seeked'); media.emit('ended')
    await flush(); media.emit('timeupdate'); media.emit('seeking'); media.emit('seeked')
    expect(clock.mock.calls).toEqual([[null], [0], [18]])
    controller.seekTo(22); media.emit('loadedmetadata'); await flush()
    expect(clock).toHaveBeenLastCalledWith(22)
    expect(media.time).toBe(22); expect(media.rate).toBe(1.5); expect(media.paused).toBe(false)
  })

  it('clears the active clock at the end and requires a new seek or Play to restore it', async () => {
    const { media, controller, ready } = setup(), clock = vi.fn()
    controller.subscribeToTime(clock); await ready()
    media.time = 60; media.paused = true; media.emit('ended')
    expect(clock).toHaveBeenLastCalledWith(null)
    const calls = clock.mock.calls.length
    media.emit('timeupdate'); media.emit('seeked'); media.emit('loadedmetadata')
    expect(clock).toHaveBeenCalledTimes(calls)
    controller.seekTo(6.75)
    expect(clock).toHaveBeenLastCalledWith(6.75); expect(media.paused).toBe(true)
  })

  it('ignores a queued old ended event after renewal and accepts only the current native end', async () => {
    let grant = 0, nativeEnded = false
    const { media, controller, ready } = setup(async () => playback({ video: {
      url: `https://storage.invalid/${++grant}.mp4`, expiresAt: new Date(Date.now() + 900000).toISOString(),
    } })), clock = vi.fn()
    media.isEnded = () => nativeEnded
    controller.subscribeToTime(clock); await ready(); media.time = 10; await media.play()
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    const calls = clock.mock.calls.length
    media.emit('ended') // The previous source ended; the current source is playing at 10s.
    expect(clock).toHaveBeenLastCalledWith(10); expect(clock).toHaveBeenCalledTimes(calls)
    media.time = 11; media.emit('timeupdate'); expect(clock).toHaveBeenLastCalledWith(11)
    nativeEnded = true; media.time = 60; media.paused = true; media.emit('ended')
    expect(clock).toHaveBeenLastCalledWith(null)
    media.emit('seeking'); media.emit('timeupdate') // Old queued seeks cannot revive an actually ended video.
    expect(clock).toHaveBeenLastCalledWith(null)
    nativeEnded = false; media.time = 0; await media.play()
    expect(clock).toHaveBeenLastCalledWith(0)
  })

  it('replays the current clock to a replacement subscriber without fetching or replacing media', async () => {
    const { media, controller, ready, load } = setup(), first = vi.fn(), second = vi.fn()
    const off = controller.subscribeToTime(first); await ready()
    media.time = 11; media.emit('timeupdate'); off()
    const firstCalls = first.mock.calls.length
    const offSecond = controller.subscribeToTime(second)
    expect(second.mock.calls).toEqual([[11]])
    media.time = 12; media.emit('timeupdate')
    expect(first).toHaveBeenCalledTimes(firstCalls); expect(second).toHaveBeenLastCalledWith(12)
    expect(load).toHaveBeenCalledTimes(1); expect(media.setSource).toHaveBeenCalledTimes(1)
    offSecond(); media.time = 13; media.emit('timeupdate')
    expect(second.mock.calls).toEqual([[11], [12]])
  })

  it.each([401, 403, 404, 503])('clears the clock on failed renewal%s and ignores late native events', async (status) => {
    let reads = 0
    const { media, controller, ready } = setup(async () => {
      if (++reads > 1) throw Object.assign(new Error('Private error'), { status })
      return playback()
    }), clock = vi.fn()
    controller.subscribeToTime(clock); await ready(); media.time = 8; media.emit('timeupdate')
    controller.refreshViewingLink(); await flush()
    expect(clock).toHaveBeenLastCalledWith(null)
    const calls = clock.mock.calls.length
    media.time = 9; media.emit('timeupdate'); media.emit('seeked'); media.emit('loadedmetadata')
    expect(clock).toHaveBeenCalledTimes(calls)
  })

  it('clears clocks for missing media, unmatched sources, paused expiration and disposal', async () => {
    const missing = setup(async () => playback({ video: null })), missingClock = vi.fn()
    missing.controller.subscribeToTime(missingClock); await missing.ready()
    expect(missingClock.mock.calls).toEqual([[null]])
    const { media, controller, ready } = setup(async () => playback({ video: {
      url: 'https://storage.invalid/current.mp4', expiresAt: new Date(Date.now() + 5000).toISOString(),
    } })), clock = vi.fn()
    controller.subscribeToTime(clock); await ready(); media.time = 4; media.emit('timeupdate')
    media.source = 'https://storage.invalid/another-student.mp4'; media.emit('timeupdate')
    expect(clock).toHaveBeenLastCalledWith(null)
    media.source = 'https://storage.invalid/current.mp4'; media.emit('timeupdate')
    expect(clock).toHaveBeenLastCalledWith(4)
    vi.advanceTimersByTime(5000); expect(clock).toHaveBeenLastCalledWith(null)
    controller.dispose(); expect([...media.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true)
    const retired = vi.fn(); controller.subscribeToTime(retired)
    media.emit('timeupdate'); expect(retired.mock.calls).toEqual([[null]])
  })

  it('publishes null on disposal and never lets captured old events update the new submission', async () => {
    const { media, controller, ready } = setup(), clock = vi.fn()
    controller.subscribeToTime(clock); await ready(); media.time = 5; media.emit('timeupdate')
    const lateProgress = [...media.listeners.get('timeupdate')!][0]
    const lateSeek = [...media.listeners.get('seeked')!][0]
    controller.dispose(); expect(clock).toHaveBeenLastCalledWith(null)
    const calls = clock.mock.calls.length
    media.time = 19; lateProgress(); lateSeek(); controller.seekTo(23)
    expect(clock).toHaveBeenCalledTimes(calls)
    const next = setup(), nextClock = vi.fn()
    next.controller.subscribeToTime(nextClock); await next.ready()
    expect(nextClock.mock.calls).toEqual([[null], [0]])
  })

  it('does not fetch or play until started and starts only once', async () => {
    const { media, load, controller } = setup()
    const listener = vi.fn(), off = controller.subscribe(listener)
    expect(load).not.toHaveBeenCalled(); expect(media.play).not.toHaveBeenCalled()
    expect(controller.getServerSnapshot().status).toBe('loading')
    controller.start(); controller.start(); await flush()
    expect(load).toHaveBeenCalledTimes(1)
    expect(load.mock.calls[0][0]).toBe('21'); expect(load.mock.calls[0][1]).toBeInstanceOf(AbortSignal)
    expect(media.setSource).toHaveBeenCalledWith(expect.stringContaining('signature='), 'video/mp4')
    media.emit('loadedmetadata')
    expect(controller.getSnapshot().status).toBe('ready'); expect(media.play).not.toHaveBeenCalled()
    expect(controller.getSnapshot().submission?.studentName).toBe('Synthetic Student')
    expect(JSON.stringify(controller.getSnapshot())).not.toMatch(/signature|storage.invalid|expiresAt/)
    off(); const before = listener.mock.calls.length; controller.dispose(); expect(listener).toHaveBeenCalledTimes(before)
  })

  it.each(SUBMISSION_PLAYBACK_RATES)('retains%sx and position/playing state across a refreshed source', async (speed) => {
    let count = 0
    const { media, controller, ready, load } = setup(async () => playback({ video: { url: `https://storage.invalid/${++count}.mp4?signature=private`, expiresAt: new Date(Date.now() + 900000).toISOString() } }))
    await ready(); media.time = 23.75; media.rate = speed; await media.play()
    controller.refreshViewingLink(); controller.refreshViewingLink()
    expect(controller.getSnapshot().status).toBe('refreshing'); expect(media.paused).toBe(true)
    await flush(); expect(load).toHaveBeenCalledTimes(2); expect(media.time).toBe(0)
    media.emit('loadedmetadata'); await flush()
    expect(media.time).toBe(23.75); expect(media.rate).toBe(speed); expect(media.paused).toBe(false)
    expect(controller.getSnapshot().status).toBe('ready')
    expect(media.source).toContain('/2.mp4')
  })

  it('retains paused state without unexpectedly starting audio', async () => {
    const { media, controller, ready } = setup()
    await ready(); media.time = 12; media.rate = 1.5
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(12); expect(media.rate).toBe(1.5); expect(media.paused).toBe(true)
    expect(media.play).not.toHaveBeenCalled()
  })

  it('requests a fresh signed link automatically at expiry while playing, without a document reload', async () => {
    let count = 0
    const { media, controller, ready, load } = setup(async () => playback({ video: { url: `https://storage.invalid/${++count}`, expiresAt: new Date(Date.now() + 5000).toISOString() } }))
    await ready(); media.time = 14; media.rate = 1.5; await media.play()
    vi.advanceTimersByTime(5000); await flush()
    expect(load).toHaveBeenCalledTimes(2); expect(controller.getSnapshot().status).toBe('refreshing')
    media.emit('loadedmetadata'); expect(media.time).toBe(14); expect(media.rate).toBe(1.5); expect(media.paused).toBe(false)
  })

  it('defers a paused link expiry until Play to avoid background renewal traffic', async () => {
    const { media, controller, ready, load } = setup(async () => playback({ video: { url: 'https://storage.invalid/video', expiresAt: new Date(Date.now() + 5000).toISOString() } }))
    await ready(); media.time = 12; vi.advanceTimersByTime(5000)
    expect(load).toHaveBeenCalledTimes(1); expect(controller.getSnapshot().status).toBe('expired')
    await media.play(); await flush(); expect(load).toHaveBeenCalledTimes(2)
    media.emit('loadedmetadata'); expect(media.time).toBe(12); expect(media.paused).toBe(false)
  })

  it('recovers a network failure once and refuses an immediate refresh loop', async () => {
    const { media, controller, ready, load } = setup()
    await ready(); media.time = 18; media.rate = 2; await media.play()
    media.emit('error'); await flush(); expect(load).toHaveBeenCalledTimes(2)
    media.emit('loadedmetadata'); media.emit('error'); await flush()
    expect(load).toHaveBeenCalledTimes(2)
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', retryable: true })
    expect(controller.getSnapshot().error).toContain('after refreshing')
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    expect(load).toHaveBeenCalledTimes(3); expect(media.time).toBe(18); expect(media.rate).toBe(2)
  })

  it('allows a later independent recovery after real playback progress', async () => {
    const { media, ready, load } = setup()
    await ready(); await media.play(); media.emit('error'); await flush(); media.emit('loadedmetadata')
    media.time += 1; media.emit('timeupdate'); media.emit('error'); await flush()
    expect(load).toHaveBeenCalledTimes(3)
  })

  it.each([401, 403, 404])('stops recovery, clears the old video and disables retry on API%s', async (status) => {
    let first = true
    const { media, controller, ready, load } = setup(async () => { if (first) { first = false; return playback() }; throw Object.assign(new Error('SECRET signed URL and raw server payload'), { status }) })
    await ready(); await media.play(); media.emit('error'); await flush()
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', retryable: false, submission: null })
    expect(controller.getSnapshot().error).not.toContain('SECRET'); expect(media.source).toBe(''); expect(media.paused).toBe(true)
    controller.refreshViewingLink(); media.emit('error'); vi.advanceTimersByTime(900000); await flush()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps the selected video position on transient API failure and retries without reloading the page', async () => {
    let count = 0
    const { media, controller, ready } = setup(async () => { if (++count === 2) throw new TypeError('Network unavailable and signed private URL'); return playback() })
    await ready(); media.time = 22; media.rate = 1.5; await media.play()
    controller.refreshViewingLink(); await flush()
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', retryable: true })
    expect(controller.getCurrentTime()).toBe(22)
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(22); expect(media.rate).toBe(1.5); expect(media.paused).toBe(false)
  })

  it('shows missing video without requesting endless links', async () => {
    const { media, controller, ready, load } = setup(async () => playback({ video: null }))
    await ready()
    expect(controller.getSnapshot()).toMatchObject({ status: 'missing', retryable: false })
    expect(controller.getSnapshot().error).toContain('No video')
    expect(media.setSource).not.toHaveBeenCalled(); expect(media.paused).toBe(true)
    media.emit('error'); vi.advanceTimersByTime(900000); expect(load).toHaveBeenCalledTimes(1)
  })

  it('does not retry a decode error automatically', async () => {
    const { media, controller, ready, load } = setup()
    await ready(); media.error = 3; media.time = 4; media.emit('error'); await flush()
    expect(load).toHaveBeenCalledTimes(1); expect(controller.getSnapshot().error).toContain('decoded')
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata'); expect(media.time).toBe(4)
  })

  it('bounds a hung API request, aborts it and ignores its late success', async () => {
    const pending = deferred<SubmissionPlayback>()
    const { media, controller, load } = setup(() => pending.promise)
    controller.start(); vi.advanceTimersByTime(SUBMISSION_PLAYBACK_TIMEOUT_MS)
    expect(load.mock.calls[0][1]?.aborted).toBe(true)
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', retryable: true })
    pending.resolve(playback()); await flush(); expect(media.setSource).not.toHaveBeenCalled()
  })

  it('bounds media readiness and preserves the restoration target for explicit retry', async () => {
    const { media, controller, ready } = setup()
    await ready(); media.time = 19; media.rate = 0.5
    controller.refreshViewingLink(); await flush(); vi.advanceTimersByTime(SUBMISSION_PLAYBACK_TIMEOUT_MS)
    expect(controller.getSnapshot().error).toContain('did not become ready'); expect(controller.getCurrentTime()).toBe(19)
    media.emit('loadedmetadata'); expect(controller.getSnapshot().status).toBe('error')
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    expect(media.time).toBe(19); expect(media.rate).toBe(0.5)
  })

  it('does not revive an old source on late metadata after refresh authorization failed', async () => {
    let count = 0
    const { media, controller, ready } = setup(async () => { if (++count === 2) throw new Error('Offline'); return playback() })
    await ready(); media.time = 18; await media.play()
    controller.refreshViewingLink(); await flush(); const plays = media.play.mock.calls.length
    media.emit('loadedmetadata')
    expect(controller.getSnapshot().status).toBe('error'); expect(media.play).toHaveBeenCalledTimes(plays)
    expect(media.paused).toBe(true)
  })

  it('ignores an old play-promise rejection after another source was authorized', async () => {
    const oldPlay = deferred<void>()
    const { media, controller, ready } = setup()
    await ready(); await media.play(); media.time = 8
    media.play.mockImplementationOnce(() => oldPlay.promise)
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata')
    const message = controller.getSnapshot().message
    oldPlay.reject(new Error('Private old failure')); await flush()
    expect(controller.getSnapshot().message).toBe(message)
  })

  it('ignores a queued old pause event if the replacement source is already playing', async () => {
    const { media, controller, ready, load } = setup(async () => playback({ video: { url: 'https://storage.invalid/video', expiresAt: new Date(Date.now() + 5000).toISOString() } }))
    await ready(); await media.play(); media.time = 4
    media.emit('pause') // native state is playing, so this is an obsolete event
    vi.advanceTimersByTime(5000); await flush()
    expect(load).toHaveBeenCalledTimes(2); expect(controller.getSnapshot().status).toBe('refreshing')
  })

  it.each([
    { submissionId: '22' },
    { video: { url: 'https://storage.invalid/video', expiresAt: 'yesterday' } },
    { video: { url: 'https://storage.invalid/video', expiresAt: '2026-11-02T11:59:00Z' } },
  ])('rejects a mismatched submission or unusable grant %o', async (change) => {
    const { media, controller, ready } = setup(async () => playback(change))
    await ready(); expect(media.setSource).not.toHaveBeenCalled(); expect(controller.getSnapshot().status).toBe('error')
  })

  it('clamps restoration to a shorter duration and exposes safe current-time/seek methods', async () => {
    const { media, controller, ready } = setup()
    await ready(); controller.seekTo(20); expect(controller.getCurrentTime()).toBe(20)
    controller.seekTo(-1); controller.seekTo(Number.NaN); controller.seekTo(Number.POSITIVE_INFINITY)
    expect(media.time).toBe(20)
    controller.seekTo(900); expect(media.time).toBe(60)
    controller.refreshViewingLink(); controller.seekTo(32); await flush(); media.duration = 25; media.emit('loadedmetadata')
    expect(media.time).toBeCloseTo(24.95)
    controller.dispose(); expect(controller.getCurrentTime()).toBe(0); controller.seekTo(5); expect(media.time).toBe(0)
  })

  it('keeps paused on browser automatic-play rejection and offers a user gesture', async () => {
    const { media, controller, ready } = setup()
    await ready(); await media.play(); media.time = 5
    media.play.mockImplementationOnce(() => Promise.reject(new Error('NotAllowedError with private URL')))
    controller.refreshViewingLink(); await flush(); media.emit('loadedmetadata'); await flush()
    expect(controller.getSnapshot().status).toBe('ready'); expect(controller.getSnapshot().message).toContain('Press Play')
    expect(controller.getSnapshot().message).not.toContain('private')
  })

  it('disposes every media listener, timer and request; late callbacks cannot revive an old student', async () => {
    const pending = deferred<SubmissionPlayback>()
    const { media, controller, load } = setup(() => pending.promise)
    controller.start(); const oldMetadata = [...media.listeners.get('loadedmetadata')!][0]
    expect(vi.getTimerCount()).toBe(1)
    controller.dispose(); controller.dispose()
    expect(load.mock.calls[0][1]?.aborted).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    expect([...media.listeners.values()].reduce((sum, callbacks) => sum + callbacks.size, 0)).toBe(0)
    pending.resolve(playback()); await flush(); oldMetadata(); media.emit('play')
    expect(media.setSource).not.toHaveBeenCalled(); expect(media.play).not.toHaveBeenCalled()
    const next = setup(async () => playback({ studentName: 'Synthetic next student' })); await next.ready()
    expect(next.controller.getSnapshot().submission?.studentName).toBe('Synthetic next student')
    expect(next.media.time).toBe(0); expect(next.media.rate).toBe(1); expect(next.media.paused).toBe(true)
  })

  it('ignores metadata from the previous source during authorization', async () => {
    const pending = deferred<SubmissionPlayback>(); let first = true
    const { media, controller, ready } = setup(() => { if (first) { first = false; return Promise.resolve(playback()) }; return pending.promise })
    await ready(); media.time = 9; media.rate = 1.5
    controller.refreshViewingLink(); media.emit('loadedmetadata')
    expect(controller.getSnapshot().status).toBe('refreshing')
    pending.resolve(playback({ video: { url: 'https://storage.invalid/next', expiresAt: new Date(Date.now() + 900000).toISOString() } }))
    await flush(); media.emit('loadedmetadata'); expect(media.time).toBe(9); expect(media.rate).toBe(1.5)
  })
})
