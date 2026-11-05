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
