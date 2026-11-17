import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachExamRecorderLifecycle } from '../hooks/useExamRecorder'
import {
  createExamRecorderController, EXAM_RECORDING_MAX_BYTES, EXAM_RECORDER_REQUEST_TIMEOUT_MS,
  EXAM_RECORDER_START_TIMEOUT_MS, EXAM_RECORDER_STOP_TIMEOUT_MS,
} from './examRecorder'
import type { ExamAudioContextLike, ExamAnalyserLike, ExamMediaRecorderLike, ExamRecorderEnvironment } from './examRecorder'

class Track extends EventTarget {
  muted = false
  enabled = true
  readyState = 'live'
  readonly kind: 'audio' | 'video'
  constructor(kind: 'audio' | 'video') { super(); this.kind = kind }
  stop = vi.fn(() => { this.readyState = 'ended' })
}
class Stream {
  audio = new Track('audio')
  video = new Track('video')
  audioTracks = [this.audio]
  videoTracks = [this.video]
  getTracks() { return [...this.audioTracks, ...this.videoTracks] }
  getAudioTracks() { return this.audioTracks }
  getVideoTracks() { return this.videoTracks }
  media() { return this as unknown as MediaStream }
}
class Analyser implements ExamAnalyserLike {
  fftSize = 2048
  amplitude = 0.5
  disconnect = vi.fn()
  getFloatTimeDomainData = vi.fn((array: Float32Array<ArrayBuffer>) => { array.fill(this.amplitude) })
}
class Audio implements ExamAudioContextLike {
  static instances: Audio[] = []
  static initialState = 'running'
  static resumeOperation: (() => Promise<void>) | null = null
  state = Audio.initialState
  analyser = new Analyser()
  source = { connect: vi.fn(), disconnect: vi.fn() }
  resume = vi.fn(async () => {
    if (Audio.resumeOperation) await Audio.resumeOperation()
    if (this.state !== 'closed') this.state = 'running'
  })
  close = vi.fn(async () => { this.state = 'closed' })
  createAnalyser = vi.fn(() => this.analyser)
  createMediaStreamSource = vi.fn(() => this.source)
  constructor() { Audio.instances.push(this) }
}
class Recorder implements ExamMediaRecorderLike {
  static instances: Recorder[] = []
  static types: Set<string> | null = null
  static actualType: string | null = null
  static constructorError = false
  static startError = false
  static isTypeSupported = vi.fn((type: string) => Recorder.types === null || Recorder.types.has(type))
  state = 'inactive'
  mimeType: string
  onstart: (() => void) | null = null
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  start = vi.fn(() => { if (Recorder.startError) throw new Error('PRIVATE start failure'); this.state = 'recording' })
  stop = vi.fn(() => { this.state = 'inactive' })
  readonly stream: MediaStream
  readonly options?: MediaRecorderOptions
  constructor(stream: MediaStream, options?: MediaRecorderOptions) {
    if (Recorder.constructorError) throw new Error('PRIVATE encoding detail')
    this.mimeType = Recorder.actualType ?? options?.mimeType ?? ''
    this.stream = stream; this.options = options
    Recorder.instances.push(this)
  }
  started() { this.onstart?.() }
  data(text = 'synthetic-video', type = this.mimeType) { this.ondataavailable?.({ data: new Blob([text], { type }) }) }
  ended() { this.state = 'inactive'; this.onstop?.() }
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
const settle = async () => { for (let n = 0; n < 8; n++) await Promise.resolve() }
function setup(media?: () => Promise<MediaStream>) {
  const stream = new Stream()
  const frames = new Map<number, FrameRequestCallback>()
  let clock = 0, nextFrame = 0
  const trace: string[] = []
  const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => { trace.push('permission'); return media ? media() : stream.media() })
  const createObjectURL = vi.fn((_blob: Blob) => `blob:synthetic-take-${createObjectURL.mock.calls.length}`)
  const revokeObjectURL = vi.fn((_url: string) => { trace.push('revoke') })
  const environment: ExamRecorderEnvironment = { isSecureContext: true, getUserMedia, MediaRecorder: Recorder, AudioContext: Audio }
  const controller = createExamRecorderController({ environment, now: () => clock, wallNow: () => new Date('2026-10-26T12:34:56.123Z'),
    createObjectURL, revokeObjectURL,
    requestFrame: (callback) => { frames.set(++nextFrame, callback); return nextFrame }, cancelFrame: (id) => { frames.delete(id) },
  })
  const tick = (ms: number) => {
    clock += ms
    const callbacks = [...frames.values()]; frames.clear()
    for (const callback of callbacks) callback(clock)
  }
  return { controller, stream, getUserMedia, environment, createObjectURL, revokeObjectURL, frames, tick, trace }
}
async function begin(value: ReturnType<typeof setup>) {
  expect(value.controller.start()).toBe(true)
  await settle()
  const recorder = Recorder.instances.at(-1)!
  recorder.started()
  expect(value.controller.getSnapshot().status).toBe('recording')
  return recorder
}
async function ready(value: ReturnType<typeof setup>) {
  const recorder = await begin(value)
  value.tick(1234); value.controller.stop(); recorder.data(); recorder.ended()
  expect(value.controller.getSnapshot().status).toBe('ready')
  return recorder
}
beforeEach(() => {
  vi.useFakeTimers()
  Audio.instances = []; Audio.initialState = 'running'; Audio.resumeOperation = null
  Recorder.instances = []; Recorder.types = null; Recorder.actualType = null; Recorder.constructorError = false; Recorder.startError = false
  Recorder.isTypeSupported.mockClear()
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('actual local recorder lifecycle', () => {
  it('constructs no devices/audio/recorder and requests no permissions during creation/subscription', () => {
    const value = setup()
    expect(value.controller.getSnapshot()).toEqual({ status: 'idle', stream: null, take: null, elapsedMs: 0, audioLevel: 0, microphoneMuted: false, error: null })
    const unsubscribe = value.controller.subscribe(vi.fn()); unsubscribe()
    expect(value.getUserMedia).not.toHaveBeenCalled()
    expect(Audio.instances).toHaveLength(0); expect(Recorder.instances).toHaveLength(0)
    expect(value.frames.size).toBe(0); expect(vi.getTimerCount()).toBe(0)
  })
  it.each([null, { isSecureContext: false }, {}, { isSecureContext: true, MediaRecorder: {} }])('feature-detects unsupported/insecure environments without a permission request: %j', (environment) => {
    const controller = createExamRecorderController({ environment: environment as ExamRecorderEnvironment | null })
    expect(controller.getSnapshot().status).toBe('unsupported')
    expect(controller.start()).toBe(false); expect(controller.reRecord()).toBe(false)
    expect(Audio.instances).toHaveLength(0)
  })
  it('requests both devices exactly once and begins its timer only on recorder start, not permission wait', async () => {
    const value = setup()
    value.controller.start(); value.tick(7000); await settle()
    expect(value.getUserMedia).toHaveBeenCalledExactlyOnceWith({ video: true, audio: true })
    expect(value.controller.getSnapshot().status).toBe('requesting')
    expect(value.controller.getSnapshot().elapsedMs).toBe(0)
    const recorder = Recorder.instances[0]
    recorder.started(); value.tick(1500)
    expect(value.controller.getSnapshot().elapsedMs).toBe(1500)
    expect(recorder.start).toHaveBeenCalledExactlyOnceWith(1000)
    value.controller.cancel()
  })
  it('uses exact camera/microphone choices for the next capture and cannot switch mid-recording', async () => {
    const value = setup()
    expect(value.controller.start({ videoDeviceId: 'camera-b', audioDeviceId: 'mic-b' })).toBe(true)
    await settle(); Recorder.instances[0].started()
    expect(value.getUserMedia).toHaveBeenCalledExactlyOnceWith({ video: { deviceId: { exact: 'camera-b' } }, audio: { deviceId: { exact: 'mic-b' } } })
    expect(value.controller.start({ videoDeviceId: 'camera-c' })).toBe(false)
    expect(value.controller.reRecord({ audioDeviceId: 'mic-c' })).toBe(false)
    expect(value.getUserMedia).toHaveBeenCalledOnce()
    value.controller.cancel()
  })
  it('preserves the current take until an explicit rerecord, which uses the new device choices', async () => {
    const value = setup(); await ready(value)
    const previous = value.controller.getSnapshot().take
    expect(value.controller.start({ videoDeviceId: 'camera-b' })).toBe(false)
    expect(value.controller.getSnapshot().take).toBe(previous)
    expect(value.controller.reRecord({ videoDeviceId: 'camera-b', audioDeviceId: 'mic-b' })).toBe(true)
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.getUserMedia).toHaveBeenLastCalledWith({ video: { deviceId: { exact: 'camera-b' } }, audio: { deviceId: { exact: 'mic-b' } } })
    await settle(); value.controller.cancel()
  })
  it('fails an unplugged selected source actionably without exposing device identifiers', async () => {
    const value = setup(async () => { throw new DOMException('PRIVATE source ID', 'OverconstrainedError') })
    value.controller.start({ videoDeviceId: 'PRIVATE-camera-id' }); await settle()
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.controller.getSnapshot().error).toContain('Refresh devices')
    expect(value.controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(Audio.instances[0].close).toHaveBeenCalledOnce()
  })
  it('rejects malformed device selection before permission or audio construction', () => {
    const value = setup()
    expect(value.controller.start({ audioDeviceId: 42 as unknown as string })).toBe(false)
    expect(value.getUserMedia).not.toHaveBeenCalled(); expect(Audio.instances).toHaveLength(0)
  })
  it('samples actual PCM RMS, clamps the meter, and never connects to speakers', async () => {
    const value = setup(); await begin(value)
    const context = Audio.instances[0]
    expect(context.createMediaStreamSource).toHaveBeenCalledExactlyOnceWith(value.stream.media())
    expect(context.source.connect).toHaveBeenCalledExactlyOnceWith(context.analyser)
    expect(value.controller.getSnapshot().audioLevel).toBeCloseTo(0.5)
    context.analyser.amplitude = 2; value.tick(250)
    expect(value.controller.getSnapshot().audioLevel).toBe(1)
    value.stream.audio.muted = true; value.stream.audio.dispatchEvent(new Event('mute'))
    expect(value.controller.getSnapshot().microphoneMuted).toBe(true)
    expect(value.controller.getSnapshot().audioLevel).toBe(0)
    value.stream.audio.muted = false; value.stream.audio.dispatchEvent(new Event('unmute'))
    context.analyser.amplitude = 0.25; value.tick(250)
    expect(value.controller.getSnapshot().microphoneMuted).toBe(false)
    expect(value.controller.getSnapshot().audioLevel).toBeCloseTo(0.25)
    value.controller.cancel()
  })
  it('waits for final dataavailable and stop, measures start→stop, and releases devices immediately on stop', async () => {
    const value = setup(); const recorder = await begin(value)
    recorder.data('first')
    value.tick(1234); value.controller.stop()
    expect(value.controller.getSnapshot().status).toBe('stopping')
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce(); expect(value.stream.video.stop).toHaveBeenCalledOnce()
    expect(Audio.instances[0].close).toHaveBeenCalledOnce(); expect(value.frames.size).toBe(0)
    expect(value.controller.getSnapshot().stream).toBeNull()
    value.tick(6000); recorder.data('last'); recorder.ended()
    const take = value.controller.getSnapshot().take!
    expect(take.durationMs).toBe(1234)
    expect(take.recordedAt).toBe('2026-10-26T12:34:56.123Z')
    expect(take.file).toBeInstanceOf(File); expect(await take.file.text()).toBe('firstlast')
    expect(take.sizeBytes).toBe(9); expect(take.mimeType).toBe('video/webm;codecs=vp9,opus')
    expect(take.file.type).toBe(take.mimeType); expect(take.file.name).toBe('exam-recording.webm')
    expect(Object.isFrozen(take)).toBe(true); expect(value.controller.getSnapshot().status).toBe('ready')
    expect(vi.getTimerCount()).toBe(0)
    value.controller.discard()
    expect(value.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(take.previewUrl)
  })
  it('never duplicates a pending permission request, recording start, stop or ready take', async () => {
    const value = setup(); value.controller.start()
    expect(value.controller.start()).toBe(false); expect(value.controller.reRecord()).toBe(false)
    await settle(); const recorder = Recorder.instances[0]
    recorder.started(); value.tick(100); recorder.started(); value.tick(500)
    expect(value.frames.size).toBe(1)
    value.controller.stop(); value.controller.stop()
    expect(recorder.stop).toHaveBeenCalledOnce()
    recorder.data(); recorder.ended()
    expect(value.controller.getSnapshot().take?.durationMs).toBe(600)
    expect(value.controller.start()).toBe(false)
    value.controller.discard(); value.controller.discard()
    expect(value.revokeObjectURL).toHaveBeenCalledOnce()
  })
  it('revokes/discards a previous take before requesting replacement and never restores it on failure', async () => {
    const value = setup(); await ready(value)
    const prior = value.controller.getSnapshot().take!
    value.trace.length = 0
    value.getUserMedia.mockRejectedValueOnce(new DOMException('PRIVATE device detail', 'NotAllowedError'))
    expect(value.controller.reRecord()).toBe(true)
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(prior.previewUrl)
    await settle()
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.controller.getSnapshot().error).toContain('denied')
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(value.trace[0]).toBe('revoke')
  })
  it('stops all late permission-result tracks after cancellation while allowing a newer request', async () => {
    const pending = deferred<MediaStream>()
    const value = setup(() => pending.promise)
    value.controller.start(); value.controller.cancel()
    expect(Audio.instances[0].close).toHaveBeenCalledOnce()
    const newer = new Stream()
    value.getUserMedia.mockResolvedValueOnce(newer.media())
    expect(value.controller.start()).toBe(true); await settle()
    Recorder.instances[0].started()
    pending.resolve(value.stream.media()); await settle()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce(); expect(value.stream.video.stop).toHaveBeenCalledOnce()
    expect(newer.audio.stop).not.toHaveBeenCalled()
    expect(value.controller.getSnapshot().status).toBe('recording')
    value.controller.cancel()
  })
  it('cancel during finalization ignores late chunks/stops and clears the local answer', async () => {
    const value = setup(); const recorder = await begin(value)
    const data = recorder.ondataavailable!, stop = recorder.onstop!
    value.tick(1000); value.controller.stop(); value.controller.cancel()
    data({ data: new Blob(['late'], { type: 'video/webm' }) }); stop()
    expect(value.controller.getSnapshot().status).toBe('idle')
    expect(value.controller.getSnapshot().take).toBeNull(); expect(value.createObjectURL).not.toHaveBeenCalled()
  })
  it('stop while still requesting retires a recorder without later starting or producing a take', async () => {
    const value = setup(); value.controller.start(); await settle()
    const recorder = Recorder.instances[0], late = recorder.onstart!
    value.controller.stop(); late()
    expect(value.controller.getSnapshot().status).toBe('idle')
    expect(value.stream.video.stop).toHaveBeenCalledOnce()
    expect(value.createObjectURL).not.toHaveBeenCalled()
  })
  it.each(['NotAllowedError', 'SecurityError', 'NotFoundError', 'OverconstrainedError', 'NotReadableError', 'AbortError', 'UnknownError'])('sanitizes permission/device failure%s and closes its AudioContext', async (name) => {
    const value = setup(async () => { throw new DOMException('PRIVATE hardware name', name) })
    value.controller.start(); await settle()
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(Audio.instances[0].close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })
  it('resumes suspended WebAudio explicitly and can cancel before the resume settles', async () => {
    Audio.initialState = 'suspended'
    const resume = deferred<void>(); Audio.resumeOperation = () => resume.promise
    const value = setup(); value.controller.start(); await settle()
    expect(Audio.instances[0].resume).toHaveBeenCalledOnce()
    expect(Recorder.instances).toHaveLength(0)
    value.controller.cancel(); resume.resolve(); await settle()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce()
    expect(Audio.instances[0].close).toHaveBeenCalledOnce(); expect(Recorder.instances).toHaveLength(0)
  })
  it('releases late streams when AudioContext resume fails first', async () => {
    Audio.initialState = 'suspended'
    Audio.resumeOperation = async () => { throw new Error('PRIVATE audio failure') }
    const media = deferred<MediaStream>(), value = setup(() => media.promise)
    value.controller.start(); await settle()
    expect(value.controller.getSnapshot().status).toBe('error')
    media.resolve(value.stream.media()); await settle()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce(); expect(value.stream.video.stop).toHaveBeenCalledOnce()
    expect(value.controller.getSnapshot().error).not.toContain('PRIVATE')
  })
  it('bounds ignored permission prompts and stops a subsequently returned stream', async () => {
    const media = deferred<MediaStream>(), value = setup(() => media.promise)
    value.controller.start(); vi.advanceTimersByTime(EXAM_RECORDER_REQUEST_TIMEOUT_MS)
    expect(value.controller.getSnapshot().status).toBe('error')
    media.resolve(value.stream.media()); await settle()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce(); expect(value.stream.video.stop).toHaveBeenCalledOnce()
  })
  it('bounds start and finalization waits without accepting an incomplete recording', async () => {
    const value = setup(); value.controller.start(); await settle()
    vi.advanceTimersByTime(EXAM_RECORDER_START_TIMEOUT_MS)
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.stream.audio.stop).toHaveBeenCalledOnce()
    const next = setup(); await begin(next); next.tick(100); next.controller.stop()
    Recorder.instances.at(-1)!.data()
    vi.advanceTimersByTime(EXAM_RECORDER_STOP_TIMEOUT_MS)
    expect(next.controller.getSnapshot().status).toBe('error')
    expect(next.createObjectURL).not.toHaveBeenCalled()
  })
  it.each(['missing-audio', 'missing-video', 'ended', 'disabled', 'muted-video'] as const)('refuses unusable capture%s and closes every provided track', async (mode) => {
    const value = setup()
    if (mode === 'missing-audio') value.stream.audioTracks = []
    if (mode === 'missing-video') value.stream.videoTracks = []
    if (mode === 'ended') value.stream.audio.readyState = 'ended'
    if (mode === 'disabled') value.stream.video.enabled = false
    if (mode === 'muted-video') value.stream.video.muted = true
    value.controller.start(); await settle()
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(Recorder.instances).toHaveLength(0)
    expect(Audio.instances[0].close).toHaveBeenCalledOnce()
  })
  it.each(['ended', 'camera-mute', 'recorder-error', 'unexpected-stop', 'invalid-meter', 'suspended-monitor'] as const)('discards an interrupted take%s with full device cleanup', async (mode) => {
    const value = setup(); const recorder = await begin(value)
    if (mode === 'ended') value.stream.audio.dispatchEvent(new Event('ended'))
    if (mode === 'camera-mute') { value.stream.video.muted = true; value.stream.video.dispatchEvent(new Event('mute')) }
    if (mode === 'recorder-error') recorder.onerror?.({ error: new Error('PRIVATE') })
    if (mode === 'unexpected-stop') recorder.ended()
    if (mode === 'invalid-meter') { Audio.instances[0].analyser.amplitude = NaN; value.tick(100) }
    if (mode === 'suspended-monitor') { Audio.instances[0].state = 'suspended'; value.tick(100) }
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce(); expect(value.stream.video.stop).toHaveBeenCalledOnce()
    expect(value.frames.size).toBe(0); expect(vi.getTimerCount()).toBe(0)
    expect(value.controller.getSnapshot().error).not.toContain('PRIVATE')
  })
  it('fails safely when construction/start/stop throws', async () => {
    const value = setup(); Recorder.constructorError = true
    value.controller.start(); await settle()
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.stream.audio.stop).toHaveBeenCalledOnce()
    Recorder.constructorError = false
    Recorder.startError = true
    const failedStart = setup(); failedStart.controller.start(); await settle()
    expect(failedStart.controller.getSnapshot().status).toBe('error')
    expect(failedStart.stream.video.stop).toHaveBeenCalledOnce()
    Recorder.startError = false
    const next = setup(); const recorder = await begin(next)
    recorder.stop.mockImplementation(() => { throw new Error('PRIVATE stopping detail') })
    next.controller.stop()
    expect(next.controller.getSnapshot().status).toBe('error')
    expect(next.stream.video.stop).toHaveBeenCalledOnce()
  })
  it('cancels before permission dispatch when a requesting subscriber reenters', () => {
    const value = setup()
    value.controller.subscribe(() => { if (value.controller.getSnapshot().status === 'requesting') value.controller.cancel() })
    expect(value.controller.start()).toBe(false)
    expect(value.getUserMedia).not.toHaveBeenCalled(); expect(Audio.instances).toHaveLength(0)
  })
  it.each(['ready', 'stopping'])('preserves a %s take through PDF/tab hiding and releases it on unmount', async (phase) => {
    const value = setup(), win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' as DocumentVisibilityState })
    const cleanup = attachExamRecorderLifecycle(value.controller, win, doc)
    const recorder = await begin(value)
    value.tick(1234); value.controller.stop()
    if (phase === 'ready') { recorder.data(); recorder.ended() }
    doc.hidden = true; doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'))
    if (phase === 'stopping') { recorder.data(); recorder.ended() }
    expect(value.controller.getSnapshot().status).toBe('ready')
    const take = value.controller.getSnapshot().take
    expect(take).not.toBeNull()
    expect(value.revokeObjectURL).not.toHaveBeenCalled()
    expect(value.controller.start()).toBe(false)
    win.dispatchEvent(new Event('pagehide'))
    expect(value.controller.getSnapshot().take).toBe(take)
    doc.hidden = false; doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange'))
    expect(value.controller.getSnapshot().take).toBe(take)
    expect(value.getUserMedia).toHaveBeenCalledOnce()
    cleanup()
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.revokeObjectURL).toHaveBeenCalledOnce()
  })
  it('hiding an active recording still releases camera, microphone and pending callbacks', async () => {
    const value = setup(); await begin(value)
    value.controller.deactivate()
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.controller.getSnapshot().stream).toBeNull()
    expect(value.stream.audio.stop).toHaveBeenCalledOnce(); expect(value.stream.video.stop).toHaveBeenCalledOnce()
    expect(value.controller.start()).toBe(false)
  })
  it('StrictMode/BFCache cleanup is reusable but never restarts capture automatically', async () => {
    const value = setup(); value.controller.deactivate(); value.controller.activate()
    expect(value.getUserMedia).not.toHaveBeenCalled()
    await ready(value)
    value.controller.deactivate()
    expect(value.controller.getSnapshot()).toMatchObject({ status: 'ready' })
    expect(value.controller.getSnapshot().take).not.toBeNull()
    expect(value.controller.start()).toBe(false)
    value.controller.discard()
    expect(value.revokeObjectURL).toHaveBeenCalledOnce()
    expect(value.controller.getSnapshot().take).toBeNull()
    value.controller.activate()
    expect(value.getUserMedia).toHaveBeenCalledOnce()
    expect(value.controller.start()).toBe(true); await settle(); value.controller.cancel()
  })
})

describe('actual recorded MIME/empty/size validation', () => {
  it('uses MP4 fallback and actual MIME metadata, not a hardcoded WebM file type', async () => {
    Recorder.types = new Set(['video/mp4'])
    const value = setup(); await ready(value)
    const take = value.controller.getSnapshot().take!
    expect(Recorder.instances[0].options?.mimeType).toBe('video/mp4')
    expect(take.mimeType).toBe('video/mp4'); expect(take.file.name).toBe('exam-recording.mp4')
    value.controller.cancel()
  })
  it('reports the finalized File MIME including browser-normalized codec spelling', async () => {
    Recorder.types = new Set(['video/mp4;codecs=avc1.42E01E,mp4a.40.2'])
    const value = setup(); await ready(value)
    const take = value.controller.getSnapshot().take!
    expect(take.mimeType).toBe(take.file.type)
    expect(take.mimeType).toBe('video/mp4;codecs=avc1.42e01e,mp4a.40.2')
    value.controller.cancel()
  })
  it('uses chunks when the recorder exposes no MIME, and rejects mismatching/audio-only metadata', async () => {
    Recorder.actualType = ''
    const value = setup(); const recorder = await begin(value)
    value.tick(100); value.controller.stop(); recorder.data('mp4-data', 'video/mp4'); recorder.ended()
    expect(value.controller.getSnapshot().take?.mimeType).toBe('video/mp4')
    value.controller.discard()
    Recorder.actualType = 'audio/webm'
    const audio = setup(); const audioRecorder = await begin(audio)
    audio.tick(100); audio.controller.stop(); audioRecorder.data('audio-data'); audioRecorder.ended()
    expect(audio.controller.getSnapshot().status).toBe('error')
  })
  it('does not ask for permissions when no supported WebM/MP4 format exists', () => {
    Recorder.types = new Set()
    const value = setup()
    expect(value.controller.start()).toBe(false)
    expect(value.controller.getSnapshot().status).toBe('unsupported')
    expect(value.getUserMedia).not.toHaveBeenCalled()
  })
  it.each(['empty', 'zero-duration', 'wrong-type', 'mixed-containers'] as const)('rejects unusable finalized video%s', async (mode) => {
    const value = setup(); const recorder = await begin(value)
    if (mode !== 'zero-duration') value.tick(100)
    value.controller.stop()
    if (mode === 'empty') recorder.data('')
    else if (mode === 'wrong-type') recorder.data('video', 'application/octet-stream')
    else if (mode === 'mixed-containers') { recorder.data('webm', 'video/webm'); recorder.data('mp4', 'video/mp4') }
    else recorder.data()
    recorder.ended()
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.createObjectURL).not.toHaveBeenCalled()
  })
  it('enforces the exact500MiB contract safety cap without allocating giant test buffers', async () => {
    expect(EXAM_RECORDING_MAX_BYTES).toBe(524288000)
    const value = setup(); const recorder = await begin(value)
    const oversize = new Blob(['synthetic'], { type: recorder.mimeType })
    Object.defineProperty(oversize, 'size', { value: EXAM_RECORDING_MAX_BYTES + 1 })
    recorder.ondataavailable?.({ data: oversize })
    expect(value.controller.getSnapshot().status).toBe('error')
    expect(value.controller.getSnapshot().error).toContain('500 MiB')
    expect(value.controller.getSnapshot().take).toBeNull()
    expect(value.stream.video.stop).toHaveBeenCalledOnce()
  })
})

describe('hidden page', () => {
  it('discards a take still recording but keeps a finished one', async () => {
    const recording = setup(); await begin(recording)
    recording.controller.deactivate()
    expect(recording.controller.getSnapshot()).toMatchObject({ status: 'idle', take: null })
    const finished = setup(); await ready(finished)
    finished.controller.deactivate()
    expect(finished.controller.getSnapshot().take).not.toBeNull()
    expect(finished.revokeObjectURL).not.toHaveBeenCalled()
  })
})
