import { describe, expect, it, vi } from 'vitest'
import { createExamMediaDevicesController, createExamPlaybackOutputController, createExamRecordingObserver, examCaptureConstraints, examDeviceOptions } from './examMediaDevices'
import type { ExamMediaDeviceInfo, ExamMediaDevicesEnvironment } from './examMediaDevices'

const catalog: ExamMediaDeviceInfo[] = [
  { kind: 'videoinput', deviceId: 'camera-a', label: 'Camera A' }, { kind: 'videoinput', deviceId: 'camera-b', label: '' },
  { kind: 'audioinput', deviceId: 'mic-a', label: 'Microphone A' }, { kind: 'audiooutput', deviceId: 'speaker-a', label: 'Headphones' },
]
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
function setup() {
  const events = new EventTarget()
  const enumerateDevices = vi.fn(async () => catalog)
  const environment: ExamMediaDevicesEnvironment = { enumerateDevices, supportsOutputSelection: true,
    addEventListener: (type, listener) => events.addEventListener(type, listener),
    removeEventListener: (type, listener) => events.removeEventListener(type, listener) }
  return { controller: createExamMediaDevicesController(environment), environment, enumerateDevices, events }
}

describe('capture source constraints', () => {
  it('keeps default capture compatible without specifying a source', () => {
    expect(examCaptureConstraints()).toEqual({ video: true, audio: true })
    expect(examCaptureConstraints({ videoDeviceId: '', audioDeviceId: '' })).toEqual({ video: true, audio: true })
  })
  it('requires the exact selected opaque camera and microphone IDs', () => {
    expect(examCaptureConstraints({ videoDeviceId: 'arbitrary camera/id+==', audioDeviceId: 'microphone-b' })).toEqual({
      video: { deviceId: { exact: 'arbitrary camera/id+==' } }, audio: { deviceId: { exact: 'microphone-b' } },
    })
    expect(examCaptureConstraints({ audioDeviceId: 'mic-a' })).toEqual({ video: true, audio: { deviceId: { exact: 'mic-a' } } })
  })
  it.each([null, [], { videoDeviceId: 42 }, { audioDeviceId: {} }, { audioDeviceId: 'a'.repeat(2049) }])('rejects malformed source selection %j', (value) => {
    expect(() => examCaptureConstraints(value as Parameters<typeof examCaptureConstraints>[0])).toThrow(TypeError)
  })
})

describe('permission-free device catalog', () => {
  it('uses generic numbered labels when names are hidden and drops duplicate/default aliases', () => {
    const options = examDeviceOptions([...catalog, catalog[0], { kind: 'audioinput', deviceId: '', label: 'hidden' },
      { kind: 'audioinput', deviceId: 'default', label: 'Default' }, { kind: 'unknown', deviceId: 'other', label: 'Ignore' }])
    expect(options.cameras).toEqual([{ id: 'camera-a', label: 'Camera A' }, { id: 'camera-b', label: 'Camera 2' }])
    expect(options.microphones).toHaveLength(1)
    expect(options.outputs).toEqual([{ id: 'speaker-a', label: 'Headphones' }])
  })
  it('constructs without enumerating or requesting permission, then only enumerates on activation', async () => {
    const { controller, enumerateDevices } = setup()
    expect(enumerateDevices).not.toHaveBeenCalled()
    controller.activate(); await settle()
    expect(enumerateDevices).toHaveBeenCalledOnce()
    expect(controller.getSnapshot().status).toBe('ready')
    controller.deactivate()
  })
  it('lets known/default choices change only while unlocked', async () => {
    const { controller } = setup(); controller.activate(); await settle()
    expect(controller.select('camera', 'camera-b')).toBe(true)
    expect(controller.select('microphone', 'mic-a')).toBe(true)
    expect(controller.select('output', 'speaker-a')).toBe(true)
    controller.setLocked(true)
    expect(controller.select('camera', 'camera-a')).toBe(false)
    expect(controller.getSnapshot().videoDeviceId).toBe('camera-b')
    controller.setLocked(false)
    expect(controller.select('camera', '')).toBe(true)
    expect(controller.select('microphone', 'not-in-list')).toBe(false)
    controller.deactivate()
  })
  it('keeps defaults available when enumeration is denied and never leaks provider error text', async () => {
    const { controller, enumerateDevices } = setup()
    enumerateDevices.mockRejectedValueOnce(new Error('PRIVATE device labels'))
    controller.activate(); await settle()
    expect(controller.getSnapshot().status).toBe('error')
    expect(controller.getSnapshot().message).toContain('default camera and microphone')
    expect(controller.getSnapshot().message).not.toContain('PRIVATE')
    expect(controller.select('camera', '')).toBe(true)
    controller.deactivate()
  })
  it('clears an unplugged choice only after capture unlocks and reports the default fallback', async () => {
    const { controller, enumerateDevices, events } = setup(); controller.activate(); await settle()
    controller.select('camera', 'camera-b'); controller.setLocked(true)
    enumerateDevices.mockResolvedValueOnce(catalog.filter((device) => device.deviceId !== 'camera-b'))
    events.dispatchEvent(new Event('devicechange')); await settle()
    expect(controller.getSnapshot().videoDeviceId).toBe('camera-b')
    controller.setLocked(false)
    expect(controller.getSnapshot().videoDeviceId).toBe('')
    expect(controller.getSnapshot().message).toContain('no longer available')
    controller.deactivate()
  })
  it('does not clear a selected source merely because enumeration failed', async () => {
    const { controller, enumerateDevices } = setup(); controller.activate(); await settle()
    controller.select('microphone', 'mic-a')
    enumerateDevices.mockRejectedValueOnce(new Error('PRIVATE permission failure'))
    await controller.refresh()
    expect(controller.getSnapshot().audioDeviceId).toBe('mic-a')
    controller.deactivate()
  })
  it('retires earlier device responses and removes change listeners on cleanup/StrictMode reactivation', async () => {
    const { controller, enumerateDevices, events } = setup()
    const old = deferred<ExamMediaDeviceInfo[]>()
    enumerateDevices.mockImplementationOnce(() => old.promise)
    controller.activate(); controller.deactivate(); controller.activate(); await settle()
    old.resolve([]); await settle()
    expect(controller.getSnapshot().cameras).toHaveLength(2)
    controller.deactivate()
    const calls = enumerateDevices.mock.calls.length
    events.dispatchEvent(new Event('devicechange')); await settle()
    expect(enumerateDevices).toHaveBeenCalledTimes(calls)
  })
  it('explains unsupported enumeration without manufacturing a capture request', async () => {
    const controller = createExamMediaDevicesController(null); controller.activate(); await settle()
    expect(controller.getSnapshot().status).toBe('unsupported')
    expect(controller.getSnapshot().message).toContain('default camera and microphone')
    expect(controller.select('output', '')).toBe(false)
    controller.deactivate()
  })
})

describe('recorded preview speaker routing', () => {
  it('applies a selected sink separately to each new preview and pauses on switching', async () => {
    const first = { setSinkId: vi.fn(async (_id: string) => {}), pause: vi.fn() }
    const second = { setSinkId: vi.fn(async (_id: string) => {}), pause: vi.fn() }
    const output = createExamPlaybackOutputController()
    output.select('speaker-a'); output.setTarget(first); await settle()
    expect(first.setSinkId).toHaveBeenCalledExactlyOnceWith('speaker-a')
    expect(output.canPlay()).toBe(true)
    output.setTarget(second); await settle()
    expect(second.setSinkId).toHaveBeenCalledExactlyOnceWith('speaker-a')
    expect(first.pause).toHaveBeenCalled()
    expect(second.pause).toHaveBeenCalled()
  })
  it('serializes changes on the same preview so a late earlier sink cannot overwrite the latest choice', async () => {
    const pending = deferred<void>()
    const setSinkId = vi.fn(async (_id: string) => {}).mockImplementationOnce(() => pending.promise)
    const output = createExamPlaybackOutputController()
    output.setTarget({ setSinkId, pause: vi.fn() }); await settle()
    output.select('speaker-a'); output.select('speaker-b')
    expect(output.canPlay()).toBe(false)
    pending.resolve(); await settle()
    expect(setSinkId.mock.calls.map(([id]) => id)).toEqual(['', 'speaker-b'])
    expect(output.canPlay()).toBe(true)
  })
  it('does not let an old preview error overwrite the new preview output state', async () => {
    const pending = deferred<void>()
    const output = createExamPlaybackOutputController()
    output.setTarget({ setSinkId: () => pending.promise }); await settle()
    output.setTarget({ setSinkId: vi.fn(async () => {}) }); await settle()
    pending.reject(new Error('PRIVATE old device'))
    await settle()
    expect(output.getSnapshot()).toBeNull()
    expect(output.canPlay()).toBe(true)
  })
  it('reports a fixed paused error after output failure and permits an explicit default retry', async () => {
    const setSinkId = vi.fn(async (_id: string) => {}).mockRejectedValueOnce(new Error('PRIVATE speaker details'))
    const output = createExamPlaybackOutputController(); output.setTarget({ setSinkId, pause: vi.fn() }); await settle()
    expect(output.canPlay()).toBe(false)
    expect(output.getSnapshot()).toContain('Playback is paused')
    expect(output.getSnapshot()).not.toContain('PRIVATE')
    output.select(''); await settle()
    expect(output.canPlay()).toBe(true); expect(output.getSnapshot()).toBeNull()
  })
  it('allows native/system output when setSinkId is unsupported and ignores disposed completions', async () => {
    const output = createExamPlaybackOutputController(); output.setTarget({ pause: vi.fn() }); await settle()
    expect(output.canPlay()).toBe(true); expect(output.getSnapshot()).toBeNull()
    const pending = deferred<void>(); output.setTarget({ setSinkId: () => pending.promise }); await settle()
    output.dispose(); pending.reject(new Error('PRIVATE late speaker failure')); await settle()
    expect(output.getSnapshot()).toBeNull()
  })
})

describe('recording-only transcript notifications', () => {
  it('notifies only actual capture entry/exit, not permission wait or repeated status/callback updates', () => {
    const start = vi.fn(), stop = vi.fn(), observer = createExamRecordingObserver()
    observer.setCallbacks({ onRecordingStart: start, onRecordingStop: stop })
    observer.update('idle'); observer.update('requesting'); expect(start).not.toHaveBeenCalled()
    observer.update('recording'); observer.update('recording'); expect(start).toHaveBeenCalledOnce()
    observer.update('stopping'); observer.update('ready'); expect(stop).toHaveBeenCalledOnce()
    observer.dispose(); expect(stop).toHaveBeenCalledOnce()
  })
  it('stops an active observer on unmount and isolates thrown/rejected callbacks from capture', async () => {
    const stop = vi.fn(() => Promise.reject(new Error('PRIVATE transcript failure')))
    const observer = createExamRecordingObserver()
    observer.setCallbacks({ onRecordingStart: () => { throw new Error('PRIVATE recognizer error') }, onRecordingStop: stop })
    expect(() => observer.update('recording')).not.toThrow()
    observer.dispose(); await settle()
    expect(stop).toHaveBeenCalledOnce()
  })
})
