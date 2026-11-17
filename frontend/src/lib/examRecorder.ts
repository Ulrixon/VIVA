import { examCaptureConstraints } from './examMediaDevices'
import type { ExamRecorderDeviceSelection } from './examMediaDevices'
export type { ExamRecorderDeviceSelection } from './examMediaDevices'

export interface RecordedExamTake {
  readonly file: File
  readonly previewUrl: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly durationMs: number
  readonly recordedAt: string
}
export interface ExamRecorderSnapshot {
  readonly status: 'idle' | 'requesting' | 'recording' | 'stopping' | 'ready' | 'error' | 'unsupported'
  readonly stream: MediaStream | null
  readonly take: RecordedExamTake | null
  readonly elapsedMs: number
  readonly audioLevel: number
  readonly microphoneMuted: boolean
  readonly error: string | null
}
export interface ExamRecorderControls extends ExamRecorderSnapshot {
  start(selection?: ExamRecorderDeviceSelection): boolean
  stop(): void
  reRecord(selection?: ExamRecorderDeviceSelection): boolean
  discard(): void
  cancel(): void
}
export interface ExamMediaRecorderLike {
  readonly state: string
  readonly mimeType: string
  onstart: (() => void) | null
  ondataavailable: ((event: { data: Blob }) => void) | null
  onstop: (() => void) | null
  onerror: ((event: unknown) => void) | null
  start(timeslice?: number): void
  stop(): void
}
export interface ExamMediaRecorderConstructor {
  new(stream: MediaStream, options?: MediaRecorderOptions): ExamMediaRecorderLike
  isTypeSupported(type: string): boolean
}
export interface ExamAudioNodeLike { disconnect(): void }
export interface ExamAnalyserLike extends ExamAudioNodeLike {
  fftSize: number
  getFloatTimeDomainData(samples: Float32Array<ArrayBuffer>): void
}
export interface ExamAudioContextLike {
  readonly state: string
  resume(): Promise<void>
  close(): Promise<void>
  createMediaStreamSource(stream: MediaStream): ExamAudioNodeLike & { connect(node: ExamAnalyserLike): unknown }
  createAnalyser(): ExamAnalyserLike
}
export interface ExamRecorderEnvironment {
  readonly isSecureContext: boolean
  readonly getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>
  readonly MediaRecorder: ExamMediaRecorderConstructor
  readonly AudioContext: new() => ExamAudioContextLike
}
export interface ExamRecorderOptions {
  environment?: ExamRecorderEnvironment | null
  now?: () => number
  wallNow?: () => Date
  requestFrame?: (callback: FrameRequestCallback) => number
  cancelFrame?: (handle: number) => void
  createObjectURL?: (blob: Blob) => string
  revokeObjectURL?: (url: string) => void
}
export interface ExamRecorderController {
  getSnapshot(): ExamRecorderSnapshot
  getServerSnapshot(): ExamRecorderSnapshot
  subscribe(listener: () => void): () => void
  start(selection?: ExamRecorderDeviceSelection): boolean
  stop(): void
  reRecord(selection?: ExamRecorderDeviceSelection): boolean
  discard(): void
  cancel(): void
  activate(): void
  deactivate(): void
}

// Reviewed upload contract's configurable video default; no network is used here.
export const EXAM_RECORDING_MAX_BYTES = 524_288_000
export const EXAM_RECORDER_REQUEST_TIMEOUT_MS = 60_000
export const EXAM_RECORDER_START_TIMEOUT_MS = 10_000
export const EXAM_RECORDER_STOP_TIMEOUT_MS = 10_000
export const EXAM_RECORDING_MIME_TYPES = [
  'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4',
] as const

const EMPTY = Object.freeze({ stream: null, take: null, elapsedMs: 0, audioLevel: 0, microphoneMuted: false, error: null })
const SERVER: ExamRecorderSnapshot = Object.freeze({ ...EMPTY, status: 'unsupported' })

function browserEnvironment(): ExamRecorderEnvironment | null {
  try {
    if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null
    const browser = window as unknown as { MediaRecorder?: ExamMediaRecorderConstructor; AudioContext?: new() => ExamAudioContextLike; webkitAudioContext?: new() => ExamAudioContextLike }
    const Audio = browser.AudioContext ?? browser.webkitAudioContext
    if (!browser.MediaRecorder || !Audio) return null
    return { isSecureContext: window.isSecureContext, getUserMedia: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
      MediaRecorder: browser.MediaRecorder, AudioContext: Audio }
  } catch { return null }
}
function supported(environment: ExamRecorderEnvironment | null): environment is ExamRecorderEnvironment {
  try { return environment?.isSecureContext === true && typeof environment.getUserMedia === 'function' &&
    typeof environment.MediaRecorder === 'function' && typeof environment.MediaRecorder.isTypeSupported === 'function' && typeof environment.AudioContext === 'function' }
  catch { return false }
}
function baseMime(type: string): 'video/webm' | 'video/mp4' | null {
  const base = type.split(';', 1)[0].trim().toLowerCase()
  return base === 'video/webm' || base === 'video/mp4' ? base : null
}
function stopStream(stream: MediaStream | null) {
  try { for (const track of stream?.getTracks() ?? []) { try { track.stop() } catch { /* Continue closing other devices. */ } } }
  catch { /* No track names or device details are logged. */ }
}
function deviceError(error: unknown): string {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera or microphone access was denied. Allow both devices in your browser and try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'A usable camera and microphone are both required. Connect or select both devices and try again.'
  if (name === 'NotReadableError' || name === 'AbortError') return 'The camera or microphone could not be opened. Close other apps using them and try again.'
  return 'Recording could not start. Check your camera and microphone, then try again.'
}

interface Session {
  stream: MediaStream | null
  recorder: ExamMediaRecorderLike | null
  context: ExamAudioContextLike | null
  source: (ExamAudioNodeLike & { connect(node: ExamAnalyserLike): unknown }) | null
  analyser: ExamAnalyserLike | null
  audioReady: boolean
  chunks: Blob[]
  bytes: number
  startedAt: number | null
  stoppedAt: number | null
  recordedAt: string | null
  stopping: boolean
  frame: number | null
  timer: ReturnType<typeof setTimeout> | null
  unlisten: Array<() => void>
}

/** Actual device capture with local-only in-memory take ownership. Never auto-starts or uploads. */
export function createExamRecorderController(options: ExamRecorderOptions = {}): ExamRecorderController {
  const environment = options.environment === undefined ? browserEnvironment() : options.environment
  const usable = supported(environment)
  const now = options.now ?? (() => performance.now())
  const wallNow = options.wallNow ?? (() => new Date())
  const requestFrame = options.requestFrame ?? ((callback: FrameRequestCallback) => requestAnimationFrame(callback))
  const cancelFrame = options.cancelFrame ?? ((handle: number) => cancelAnimationFrame(handle))
  const createURL = options.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob))
  const revokeURL = options.revokeObjectURL ?? ((url: string) => URL.revokeObjectURL(url))
  let active = true
  let snapshot: ExamRecorderSnapshot = Object.freeze({ ...EMPTY, status: usable ? 'idle' : 'unsupported' })
  let current: Session | null = null
  const listeners = new Set<() => void>()

  function update(change: Partial<ExamRecorderSnapshot>) {
    const next = Object.freeze({ ...snapshot, ...change })
    if ((Object.keys(next) as (keyof ExamRecorderSnapshot)[]).every((key) => snapshot[key] === next[key])) return
    snapshot = next
    for (const listener of listeners) listener()
  }
  function clearTimer(session: Session) {
    if (session.timer !== null) clearTimeout(session.timer)
    session.timer = null
  }
  function devicesOff(session: Session) {
    if (session.frame !== null) { cancelFrame(session.frame); session.frame = null }
    for (const remove of session.unlisten.splice(0)) remove()
    try { session.source?.disconnect() } catch { /* Already disconnected. */ }
    try { session.analyser?.disconnect() } catch { /* Already disconnected. */ }
    session.source = null; session.analyser = null
    stopStream(session.stream)
    session.stream = null
    if (session.context) {
      try { void session.context.close().catch(() => {}) } catch { /* Already closed. */ }
      session.context = null
    }
  }
  function retire(session: Session) {
    clearTimer(session)
    const recorder = session.recorder
    if (recorder) {
      recorder.onstart = null; recorder.ondataavailable = null; recorder.onstop = null; recorder.onerror = null
      try { if (recorder.state !== 'inactive') recorder.stop() } catch { /* Devices are still closed below. */ }
    }
    devicesOff(session)
    session.chunks = []
    if (current === session) current = null
  }
  function revokeTake() {
    if (snapshot.take) { try { revokeURL(snapshot.take.previewUrl) } catch { /* Do not retain a stale take. */ } }
  }
  function fail(session: Session, message: string) {
    if (current !== session) return
    retire(session)
    revokeTake()
    update({ ...EMPTY, status: 'error', error: message })
  }
  function discard() {
    if (current) retire(current)
    revokeTake()
    update({ ...EMPTY, status: usable ? 'idle' : 'unsupported' })
  }
  function microphoneMuted(session: Session) {
    return session.stream?.getAudioTracks().some((track) => track.muted || !track.enabled) ?? false
  }
  function meter(session: Session) {
    if (current !== session || snapshot.status !== 'recording' || !session.analyser || session.startedAt === null) return
    try {
      if (session.context?.state !== 'running') throw new Error('Audio monitor interrupted')
      const samples = new Float32Array(session.analyser.fftSize)
      session.analyser.getFloatTimeDomainData(samples)
      let square = 0
      for (const value of samples) { if (!Number.isFinite(value)) throw new Error('Invalid meter data'); square += value * value }
      const muted = microphoneMuted(session)
      update({ elapsedMs: Math.max(0, Math.round(now() - session.startedAt)), microphoneMuted: muted,
        audioLevel: muted ? 0 : Math.min(1, Math.sqrt(square / samples.length)) })
      if (current === session && snapshot.status === 'recording') session.frame = requestFrame(() => meter(session))
    } catch { fail(session, 'The microphone level could not be monitored. This take was discarded; check your devices and record again.') }
  }
  function finalize(session: Session) {
    if (current !== session) return
    if (!session.stopping || session.startedAt === null || session.stoppedAt === null) {
      fail(session, 'Recording stopped unexpectedly. This take was discarded; check your devices and record again.'); return
    }
    const durationMs = Math.max(0, Math.round(session.stoppedAt - session.startedAt))
    const recorderType = session.recorder?.mimeType ?? ''
    const mimeType = recorderType || session.chunks.find((chunk) => chunk.type)?.type || ''
    const container = baseMime(mimeType)
    if (!container || session.chunks.some((chunk) => chunk.type && baseMime(chunk.type) !== container) ||
      !Number.isFinite(durationMs) || durationMs <= 0 || session.bytes <= 0 || !session.recordedAt) {
      fail(session, 'The recording was empty or its video format could not be verified. Record a new take.'); return
    }
    try {
      const blob = new Blob(session.chunks, { type: mimeType })
      const file = new File([blob], `exam-recording.${container === 'video/mp4' ? 'mp4' : 'webm'}`, { type: mimeType, lastModified: wallNow().getTime() })
      if (file.size <= 0 || file.size > EXAM_RECORDING_MAX_BYTES || file.size !== session.bytes) throw new Error('Invalid recording bytes')
      const previewUrl = createURL(file)
      const take = Object.freeze({ file, previewUrl, mimeType: file.type, sizeBytes: file.size, durationMs, recordedAt: session.recordedAt })
      retire(session)
      update({ ...EMPTY, status: 'ready', take, elapsedMs: durationMs })
    } catch { fail(session, 'The local recording could not be prepared for preview. Record a new take.') }
  }
  function prepare(session: Session, mimeType: string) {
    if (current !== session || !active || !session.stream || !session.context || !session.audioReady || session.recorder) return
    try {
      const stream = session.stream
      const audio = stream.getAudioTracks(), video = stream.getVideoTracks()
      if (!audio.length || !video.length || [...audio, ...video].some((track) => track.readyState !== 'live' || !track.enabled) || video.some((track) => track.muted)) {
        fail(session, 'A live camera and microphone are both required. This take was discarded; check both devices and try again.'); return
      }
      const analyser = session.context.createAnalyser()
      analyser.fftSize = 1024
      session.analyser = analyser
      session.source = session.context.createMediaStreamSource(stream)
      session.source.connect(analyser) // Never connect to AudioContext.destination: no speaker feedback.
      const recorder = new environment!.MediaRecorder(stream, { mimeType })
      session.recorder = recorder
      recorder.onstart = () => {
        if (current !== session || !active) { try { recorder.stop() } catch { /* Retired. */ }; return }
        if (session.startedAt !== null || session.stopping || snapshot.status !== 'requesting') return
        clearTimer(session)
        try {
          session.startedAt = now(); session.recordedAt = wallNow().toISOString()
          update({ status: 'recording', stream, error: null, microphoneMuted: microphoneMuted(session) })
          meter(session)
        } catch { fail(session, 'The recording timer could not start. Record a new take.') }
      }
      recorder.ondataavailable = ({ data }) => {
        if (current !== session) return
        if (!(data instanceof Blob) || !Number.isSafeInteger(data.size) || data.size < 0) { fail(session, 'The recorded video data could not be read. Record a new take.'); return }
        if (data.size === 0) return
        if (session.bytes + data.size > EXAM_RECORDING_MAX_BYTES) { fail(session, 'The recording exceeded the 500 MiB local video limit and was discarded. Record a shorter take.'); return }
        session.chunks.push(data); session.bytes += data.size
      }
      recorder.onerror = () => fail(session, 'The browser could not finish recording. This take was discarded; check your devices and record again.')
      recorder.onstop = () => finalize(session)
      clearTimer(session)
      session.timer = setTimeout(() => fail(session, 'Recording did not start. Check your camera and microphone and try again.'), EXAM_RECORDER_START_TIMEOUT_MS)
      recorder.start(1000)
    } catch (error) { fail(session, deviceError(error)) }
  }
  function start(selection?: ExamRecorderDeviceSelection): boolean {
    if (!usable || !active || current || snapshot.take) return false
    let constraints: MediaStreamConstraints
    try { constraints = examCaptureConstraints(selection) } catch {
      update({ status: 'error', error: 'Choose an available camera and microphone, or use the default devices.' }); return false
    }
    let mimeType: string | undefined
    try { mimeType = EXAM_RECORDING_MIME_TYPES.find((type) => environment!.MediaRecorder.isTypeSupported(type)) } catch { /* Unsupported format API. */ }
    if (!mimeType) { update({ status: 'unsupported', error: 'This browser cannot record supported WebM or MP4 video. Use another supported browser.' }); return false }
    const session: Session = { stream: null, recorder: null, context: null, source: null, analyser: null, audioReady: false,
      chunks: [], bytes: 0, startedAt: null, stoppedAt: null, recordedAt: null, stopping: false, frame: null, timer: null, unlisten: [] }
    current = session
    update({ ...EMPTY, status: 'requesting' })
    if (current !== session || !active) return false
    try {
      const audio = new environment!.AudioContext()
      session.context = audio
      session.timer = setTimeout(() => fail(session, 'Camera or microphone permission did not finish. Cancel the browser prompt and try again when ready.'), EXAM_RECORDER_REQUEST_TIMEOUT_MS)
      // Initiated inside the explicit user event, not after the permission await.
      const resumed = audio.state === 'running' ? Promise.resolve() : audio.resume()
      void resumed.then(() => {
        if (current !== session) return
        if (audio.state !== 'running') { fail(session, 'The microphone meter is blocked. Allow audio in this browser and try recording again.'); return }
        session.audioReady = true; prepare(session, mimeType!)
      }, () => fail(session, 'The microphone meter could not start. Allow audio in this browser and try recording again.'))
      void environment!.getUserMedia(constraints).then((stream) => {
        if (current !== session || !active) { stopStream(stream); return }
        session.stream = stream
        for (const track of stream.getTracks()) {
          const ended = () => fail(session, 'A camera or microphone disconnected. This take was discarded; reconnect both devices and record again.')
          const muted = () => {
            if (current !== session) return
            if (track.kind === 'video' && track.muted) { fail(session, 'The camera stopped providing video. This take was discarded; check the camera and record again.'); return }
            update({ microphoneMuted: microphoneMuted(session), audioLevel: 0 })
          }
          track.addEventListener('ended', ended); track.addEventListener('mute', muted); track.addEventListener('unmute', muted)
          session.unlisten.push(() => { track.removeEventListener('ended', ended); track.removeEventListener('mute', muted); track.removeEventListener('unmute', muted) })
        }
        update({ stream, microphoneMuted: microphoneMuted(session) })
        prepare(session, mimeType!)
      }, (error: unknown) => {
        const unavailable = error && typeof error === 'object' && 'name' in error && (error.name === 'NotFoundError' || error.name === 'OverconstrainedError')
        fail(session, unavailable && (selection?.videoDeviceId || selection?.audioDeviceId)
          ? 'The selected camera or microphone is unavailable. Refresh devices, choose another source or Default, and record again.' : deviceError(error))
      }).catch(() => fail(session, 'The camera or microphone stream could not be read. Record a new take.'))
    } catch (error) { fail(session, deviceError(error)); return false }
    return current === session
  }
  function stop() {
    const session = current
    if (!session) return
    if (snapshot.status === 'requesting') { discard(); return }
    if (snapshot.status !== 'recording' || session.stopping) return
    session.stopping = true; session.stoppedAt = now()
    clearTimer(session)
    session.timer = setTimeout(() => fail(session, 'The recording did not finish. This take was discarded; record again.'), EXAM_RECORDER_STOP_TIMEOUT_MS)
    update({ status: 'stopping', elapsedMs: Math.max(0, Math.round(session.stoppedAt - session.startedAt!)), audioLevel: 0 })
    if (current !== session) return
    try { session.recorder!.stop() } catch { fail(session, 'The browser could not stop recording safely. This take was discarded; record again.'); return }
    devicesOff(session)
    if (current === session) update({ stream: null, microphoneMuted: false })
  }
  return {
    getSnapshot: () => snapshot, getServerSnapshot: () => SERVER,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    start, stop, discard, cancel: discard,
    reRecord(selection) { if (current || !active) return false; discard(); return start(selection) },
    activate() { active = true },
    // Hidden page: drop only a take still being captured; a finished take survives a tab switch or file picker.
    deactivate() { active = false; if (snapshot.status === 'requesting' || snapshot.status === 'recording') discard() },
  }
}
