export interface ExamRecorderDeviceSelection {
  videoDeviceId?: string
  audioDeviceId?: string
}
export interface ExamMediaDevice { id: string; label: string }
export interface ExamMediaDeviceInfo { deviceId: string; label: string; kind: string }
export interface ExamMediaDevicesEnvironment {
  enumerateDevices(): Promise<readonly ExamMediaDeviceInfo[]>
  addEventListener?(type: 'devicechange', listener: () => void): void
  removeEventListener?(type: 'devicechange', listener: () => void): void
  supportsOutputSelection: boolean
}
export interface ExamMediaDevicesSnapshot {
  status: 'loading' | 'ready' | 'error' | 'unsupported'
  cameras: readonly ExamMediaDevice[]
  microphones: readonly ExamMediaDevice[]
  outputs: readonly ExamMediaDevice[]
  videoDeviceId: string
  audioDeviceId: string
  outputDeviceId: string
  supportsOutputSelection: boolean
  message: string | null
}
export type ExamMediaDeviceKind = 'camera' | 'microphone' | 'output'

function deviceId(value: unknown): string | undefined {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string' || value.length > 2048) throw new TypeError('Choose an available media source.')
  return value
}

/** Device IDs are opaque strings. A selected source is mandatory, not a preference. */
export function examCaptureConstraints(selection?: ExamRecorderDeviceSelection): MediaStreamConstraints {
  if (selection !== undefined && (!selection || typeof selection !== 'object' || Array.isArray(selection))) {
    throw new TypeError('Choose an available media source.')
  }
  const video = deviceId(selection?.videoDeviceId), audio = deviceId(selection?.audioDeviceId)
  return { video: video ? { deviceId: { exact: video } } : true, audio: audio ? { deviceId: { exact: audio } } : true }
}

export function examDeviceOptions(devices: readonly ExamMediaDeviceInfo[]) {
  const result = { cameras: [] as ExamMediaDevice[], microphones: [] as ExamMediaDevice[], outputs: [] as ExamMediaDevice[] }
  const seen = new Set<string>()
  for (const device of devices) {
    const group = device.kind === 'videoinput' ? 'cameras' : device.kind === 'audioinput' ? 'microphones' : device.kind === 'audiooutput' ? 'outputs' : null
    if (!group || typeof device.deviceId !== 'string' || !device.deviceId || device.deviceId === 'default' || device.deviceId.length > 2048) continue
    const key = device.kind + ':' + device.deviceId
    if (seen.has(key)) continue
    seen.add(key)
    const fallback = group === 'cameras' ? 'Camera' : group === 'microphones' ? 'Microphone' : 'Speaker'
    const label = typeof device.label === 'string' ? Array.from(device.label).filter((character) => {
      const code = character.codePointAt(0)!
      return code >= 32 && (code < 127 || code > 159)
    }).slice(0, 160).join('').trim() : ''
    result[group].push({ id: device.deviceId, label: label || fallback + ' ' + (result[group].length + 1) })
  }
  return result
}

export function browserExamMediaDevices(): ExamMediaDevicesEnvironment | null {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.enumerateDevices !== 'function') return null
    const devices = navigator.mediaDevices
    return { enumerateDevices: () => devices.enumerateDevices(),
      addEventListener: (type, listener) => devices.addEventListener?.(type, listener),
      removeEventListener: (type, listener) => devices.removeEventListener?.(type, listener),
      supportsOutputSelection: typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.setSinkId === 'function' }
  } catch { return null }
}

const INITIAL: ExamMediaDevicesSnapshot = Object.freeze({ status: 'loading', cameras: [], microphones: [], outputs: [],
  videoDeviceId: '', audioDeviceId: '', outputDeviceId: '', supportsOutputSelection: false, message: null })

/** Enumeration never requests capture permission and never persists labels/IDs. */
export function createExamMediaDevicesController(environment: ExamMediaDevicesEnvironment | null = browserExamMediaDevices()) {
  let snapshot: ExamMediaDevicesSnapshot = { ...INITIAL, supportsOutputSelection: environment?.supportsOutputSelection ?? false }
  let active = false, locked = false, serial = 0, listening = false
  const listeners = new Set<() => void>()
  function update(change: Partial<ExamMediaDevicesSnapshot>) {
    snapshot = { ...snapshot, ...change }
    for (const listener of listeners) listener()
  }
  function reconcileMissing() {
    if (locked || snapshot.status !== 'ready') return
    const change: Partial<ExamMediaDevicesSnapshot> = {}
    const missing: string[] = []
    for (const [field, options, label] of [
      ['videoDeviceId', snapshot.cameras, 'camera'], ['audioDeviceId', snapshot.microphones, 'microphone'], ['outputDeviceId', snapshot.outputs, 'speaker'],
    ] as const) {
      if (snapshot[field] && !options.some((option) => option.id === snapshot[field])) { change[field] = ''; missing.push(label) }
    }
    if (missing.length) update({ ...change, message: 'The selected ' + missing.join(' and ') + ' is no longer available. Default will be used next; choose another device if needed.' })
  }
  async function refresh() {
    if (!active) return
    const current = ++serial
    if (!environment) { update({ status: 'unsupported', message: 'Device selection is unavailable in this browser. Recording can still use its default camera and microphone.' }); return }
    update({ status: 'loading' })
    try {
      const devices = await environment.enumerateDevices()
      if (!active || current !== serial) return
      if (!Array.isArray(devices)) throw new Error('Invalid device list')
      update({ ...examDeviceOptions(devices), status: 'ready', message: null })
      reconcileMissing()
    } catch {
      if (active && current === serial) update({ status: 'error', message: 'Device names could not be read. Refresh devices or record using the default camera and microphone.' })
    }
  }
  const changed = () => { void refresh() }
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => INITIAL,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    refresh,
    select(kind: ExamMediaDeviceKind, id: string): boolean {
      if (!active || locked || typeof id !== 'string') return false
      const options = kind === 'camera' ? snapshot.cameras : kind === 'microphone' ? snapshot.microphones : snapshot.outputs
      if (id !== '' && !options.some((option) => option.id === id)) return false
      if (kind === 'output' && !snapshot.supportsOutputSelection) return false
      update({ [kind === 'camera' ? 'videoDeviceId' : kind === 'microphone' ? 'audioDeviceId' : 'outputDeviceId']: id, message: null })
      return true
    },
    setLocked(value: boolean) { locked = value; reconcileMissing() },
    activate() {
      active = true
      if (!listening) { environment?.addEventListener?.('devicechange', changed); listening = true }
      void refresh()
    },
    deactivate() {
      active = false; serial++
      if (listening) environment?.removeEventListener?.('devicechange', changed)
      listening = false
    },
  }
}

export interface ExamPlaybackSink { setSinkId?(deviceId: string): Promise<void>; pause?(): void }

/** Each preview element gets its own sink; stale completions never change the new preview UI. */
export function createExamPlaybackOutputController() {
  let target: ExamPlaybackSink | null = null
  let desired = ''
  let version = 0
  let message: string | null = null
  let ready = true
  const queues = new WeakMap<ExamPlaybackSink, Promise<void>>()
  const listeners = new Set<() => void>()
  const announce = (value: string | null) => { message = value; for (const listener of listeners) listener() }
  function apply() {
    const current = ++version, element = target, id = desired
    if (!element) { ready = true; announce(null); return }
    ready = false
    try { element.pause?.() } catch { /* Output changes never keep playback running on an uncertain sink. */ }
    announce(null)
    if (typeof element.setSinkId !== 'function') { ready = true; return }
    const previous = queues.get(element) ?? Promise.resolve()
    const operation = previous.catch(() => {}).then(async () => {
      if (current !== version || element !== target) return
      try {
        await element.setSinkId!(id)
        if (current === version && element === target) { ready = true; announce(null) }
      } catch {
        if (current !== version || element !== target) return
        announce('The selected speaker could not be used. Playback is paused; choose Default or another speaker, or use system audio output.')
      }
    })
    queues.set(element, operation)
  }
  return {
    getSnapshot: () => message,
    getServerSnapshot: () => null,
    canPlay: () => ready,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    setTarget(value: ExamPlaybackSink | null) { target = value; void apply() },
    select(value: string) { desired = value; void apply() },
    dispose() { version++; ready = false; try { target?.pause?.() } catch { /* Already detached. */ }; target = null },
  }
}

export function createExamRecordingObserver() {
  let recording = false
  let callbacks: { onRecordingStart?: () => unknown; onRecordingStop?: () => unknown } = {}
  function invoke(callback?: () => unknown) {
    try { void Promise.resolve(callback?.()).catch(() => {}) } catch { /* UI observers cannot disrupt capture or cleanup. */ }
  }
  return {
    setCallbacks(value: typeof callbacks) { callbacks = value },
    update(status: string) {
      const next = status === 'recording'
      if (next === recording) return
      recording = next
      invoke(next ? callbacks.onRecordingStart : callbacks.onRecordingStop)
    },
    dispose() {
      if (!recording) return
      recording = false
      invoke(callbacks.onRecordingStop)
    },
  }
}
