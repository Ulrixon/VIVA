import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSpeechRecognitionController, SPEECH_START_TIMEOUT_MS, SPEECH_STOP_TIMEOUT_MS } from './speechRecognition'
import type { RecognitionLike, RecognitionResultEventLike, RecognitionResultLike } from './speechRecognition'

class FakeRecognition implements RecognitionLike {
  static instances: FakeRecognition[] = []
  continuous = false
  interimResults = false
  lang = ''
  onstart: RecognitionLike['onstart'] = null
  onend: RecognitionLike['onend'] = null
  onresult: RecognitionLike['onresult'] = null
  onerror: RecognitionLike['onerror'] = null
  start = vi.fn()
  stop = vi.fn()
  abort = vi.fn()
  constructor() { FakeRecognition.instances.push(this) }
}

function result(text: string, isFinal = false): RecognitionResultLike {
  return Object.assign([{ transcript: text }], { isFinal })
}
function event(...results: RecognitionResultLike[]): RecognitionResultEventLike { return { results, resultIndex: 0 } }
function setup() {
  const controller = createSpeechRecognitionController({ environment: { isSecureContext: true, SpeechRecognition: FakeRecognition } })
  return { controller, instance: () => FakeRecognition.instances.at(-1)! }
}

beforeEach(() => { FakeRecognition.instances = []; vi.useFakeTimers() })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('explicit hold-to-talk speech lifecycle', () => {
  it('detects support without constructing or starting recognition, microphone preflight, storage or network', () => {
    const fetcher = vi.fn()
    const getUserMedia = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    const { controller } = setup()
    expect(controller.getSnapshot()).toEqual({ supported: true, status: 'idle', transcript: '', interimTranscript: '', error: null })
    expect(FakeRecognition.instances).toHaveLength(0)
    expect(fetcher).not.toHaveBeenCalled()
    expect(getUserMedia).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([null, {}, { isSecureContext: false, SpeechRecognition: FakeRecognition }])('is unsupported without an available secure browser API: %j', (environment) => {
    const controller = createSpeechRecognitionController({ environment })
    const initial = controller.getSnapshot()
    expect(initial.status).toBe('unsupported')
    expect(controller.start()).toBe(false)
    controller.stop(); controller.cancel(); controller.reset()
    expect(controller.getSnapshot()).toBe(initial)
    expect(FakeRecognition.instances).toHaveLength(0)
  })

  it('detects the standard browser constructor and prefers it to the prefixed one', () => {
    const prefixed = vi.fn()
    vi.stubGlobal('window', { isSecureContext: true, SpeechRecognition: FakeRecognition, webkitSpeechRecognition: prefixed })
    const controller = createSpeechRecognitionController()
    expect(controller.start()).toBe(true)
    expect(FakeRecognition.instances).toHaveLength(1)
    expect(prefixed).not.toHaveBeenCalled()
    controller.cancel()
  })

  it('supports the WebKit-prefixed constructor without user-agent sniffing', () => {
    vi.stubGlobal('window', { isSecureContext: true, webkitSpeechRecognition: FakeRecognition })
    const controller = createSpeechRecognitionController({ lang: 'zh-TW' })
    expect(controller.start()).toBe(true)
    const recognition = FakeRecognition.instances[0]
    expect(recognition.lang).toBe('zh-TW')
    expect(recognition.continuous).toBe(true)
    expect(recognition.interimResults).toBe(true)
    expect(recognition.start).toHaveBeenCalledTimes(1)
    controller.cancel()
  })

  it('handles restricted browser feature getters safely', () => {
    const environment = { get SpeechRecognition(): never { throw new Error('PRIVATE browser policy') } }
    expect(createSpeechRecognitionController({ environment }).getSnapshot().status).toBe('unsupported')
  })

  it('starts only explicitly and refuses a second hold while starting, listening or stopping', () => {
    const { controller, instance } = setup()
    expect(controller.start()).toBe(true)
    expect(controller.getSnapshot().status).toBe('starting')
    expect(controller.start()).toBe(false)
    instance().onstart!()
    expect(controller.getSnapshot().status).toBe('listening')
    expect(controller.start()).toBe(false)
    controller.stop()
    expect(controller.getSnapshot().status).toBe('stopping')
    expect(controller.start()).toBe(false)
    expect(FakeRecognition.instances).toHaveLength(1)
    expect(instance().stop).toHaveBeenCalledTimes(1)
    controller.stop()
    expect(instance().stop).toHaveBeenCalledTimes(1)
    instance().onend!()
    expect(controller.getSnapshot().status).toBe('idle')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('normal release calls stop, accepts a delayed final result and retains it after end', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    instance().onresult!(event(result('draft')))
    controller.stop()
    expect(instance().abort).not.toHaveBeenCalled()
    expect(controller.getSnapshot()).toMatchObject({ status: 'stopping', interimTranscript: 'draft' })
    instance().onresult!(event(result('Final words', true)))
    instance().onend!()
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: 'Final words', interimTranscript: '', error: null })
    expect(instance().abort).not.toHaveBeenCalled()
  })

  it('release during permission/start aborts immediately and aborts a late start again', () => {
    const { controller, instance } = setup()
    controller.start()
    const recognition = instance()
    const oldStart = recognition.onstart!
    const oldResults = recognition.onresult!
    controller.stop()
    expect(controller.getSnapshot().status).toBe('idle')
    expect(recognition.abort).toHaveBeenCalledTimes(1)
    expect(recognition.stop).not.toHaveBeenCalled()
    oldStart()
    recognition.onstart!()
    oldResults(event(result('Must not appear', true)))
    expect(recognition.abort).toHaveBeenCalledTimes(3)
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: '', interimTranscript: '' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('replaces cumulative interim hypotheses and never duplicates previously returned finals', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    instance().onresult!(event(result('First', true), result('wo')))
    expect(controller.getSnapshot()).toMatchObject({ transcript: 'First', interimTranscript: 'wo' })
    instance().onresult!(event(result('First', true), result('word')))
    expect(controller.getSnapshot()).toMatchObject({ transcript: 'First', interimTranscript: 'word' })
    instance().onresult!(event(result('First', true), result('word', true), result('next')))
    expect(controller.getSnapshot()).toMatchObject({ transcript: 'First word', interimTranscript: 'next' })
    instance().onresult!(event(result('First', true), result('word', true)))
    expect(controller.getSnapshot()).toMatchObject({ transcript: 'First word', interimTranscript: '' })
    instance().onresult!(event(result('First', true), result('word', true)))
    expect(controller.getSnapshot().transcript).toBe('First word')
    controller.stop(); instance().onend!()
  })

  it('keeps only the latest hold transcript, and stale events cannot change a subsequent hold', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    const old = instance()
    const callbacks = { result: old.onresult!, error: old.onerror!, end: old.onend!, start: old.onstart! }
    old.onresult!(event(result('Earlier hold', true)))
    controller.stop(); old.onend!()
    controller.start()
    expect(controller.getSnapshot().transcript).toBe('')
    const current = instance()
    current.onstart!()
    callbacks.result(event(result('Late text', true))); callbacks.error({ error: 'network' }); callbacks.end(); callbacks.start()
    expect(old.abort).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot()).toMatchObject({ status: 'listening', transcript: '', error: null })
    current.onresult!(event(result('Latest hold', true)))
    controller.stop(); current.onend!()
    expect(controller.getSnapshot().transcript).toBe('Latest hold')
    expect(FakeRecognition.instances).toHaveLength(2)
  })

  it('cancel aborts and ignores late results but preserves the last final transcript', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    const late = instance().onresult!
    instance().onresult!(event(result('Keep final', true), result('discard interim')))
    controller.cancel()
    late(event(result('Not kept', true)))
    expect(instance().abort).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: 'Keep final', interimTranscript: '', error: null })
    controller.reset()
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: '', interimTranscript: '', error: null })
  })

  it('cleanup cancellation is reusable for StrictMode setup/cleanup/setup, not permanent disposal', () => {
    const { controller, instance } = setup()
    controller.cancel()
    expect(controller.start()).toBe(true)
    const abandoned = instance()
    controller.cancel()
    expect(abandoned.abort).toHaveBeenCalledTimes(1)
    expect(controller.start()).toBe(true)
    instance().onstart!()
    expect(controller.getSnapshot().status).toBe('listening')
    controller.cancel()
  })

  it('clears the starting timeout on start, and never automatically restarts after a natural end', () => {
    const { controller, instance } = setup()
    controller.start()
    expect(vi.getTimerCount()).toBe(1)
    instance().onstart!()
    expect(vi.getTimerCount()).toBe(0)
    instance().onend!()
    vi.runAllTimers()
    expect(FakeRecognition.instances).toHaveLength(1)
    expect(instance().start).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot().status).toBe('idle')
  })

  it('bounds a hanging permission/start and guards its late start without automatic retries', () => {
    const { controller, instance } = setup()
    controller.start()
    const oldStart = instance().onstart!
    vi.advanceTimersByTime(SPEECH_START_TIMEOUT_MS)
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: '' })
    expect(controller.getSnapshot().error).toContain('microphone did not become ready')
    expect(instance().abort).toHaveBeenCalledTimes(1)
    oldStart()
    expect(instance().abort).toHaveBeenCalledTimes(2)
    expect(FakeRecognition.instances).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds a hanging stop, preserves finals and ignores late completion', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    instance().onresult!(event(result('Last final', true)))
    const late = instance().onresult!
    controller.stop()
    vi.advanceTimersByTime(SPEECH_STOP_TIMEOUT_MS)
    expect(instance().abort).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: 'Last final', interimTranscript: '' })
    late(event(result('Too late', true)))
    expect(controller.getSnapshot().transcript).toBe('Last final')
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'no-speech', 'language-not-supported', 'aborted', 'PRIVATE arbitrary detail'])('sanitizes recognition error %s, aborts and does not restart', (error) => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    const lateEnd = instance().onend!
    instance().onerror!({ error })
    expect(controller.getSnapshot().status).toBe('error')
    expect(controller.getSnapshot().error).toContain('typing')
    expect(controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(instance().abort).toHaveBeenCalledTimes(1)
    lateEnd()
    expect(controller.getSnapshot().status).toBe('error')
    vi.runAllTimers()
    expect(FakeRecognition.instances).toHaveLength(1)
  })

  it('returns false and sanitizes a throwing constructor without starting anything', () => {
    class ThrowingRecognition extends FakeRecognition { constructor() { super(); throw new Error('PRIVATE constructor details') } }
    const controller = createSpeechRecognitionController({ environment: { SpeechRecognition: ThrowingRecognition } })
    expect(controller.start()).toBe(false)
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: '' })
    expect(controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['NotAllowedError', 'SecurityError', 'InvalidStateError'])('sanitizes start exception %s and releases the session', (name) => {
    class ThrowingRecognition extends FakeRecognition {
      override start = vi.fn(() => { throw new DOMException('PRIVATE start details', name) })
    }
    const controller = createSpeechRecognitionController({ environment: { SpeechRecognition: ThrowingRecognition } })
    expect(controller.start()).toBe(false)
    expect(controller.getSnapshot().status).toBe('error')
    expect(controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(FakeRecognition.instances[0].abort).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('sanitizes a stop exception while keeping the already final text', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    instance().onresult!(event(result('Keep this', true)))
    instance().stop.mockImplementation(() => { throw new Error('PRIVATE stop details') })
    controller.stop()
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: 'Keep this' })
    expect(controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(instance().abort).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('can reset/rearm after abort itself throws and cannot be interrupted by stale callbacks', () => {
    const { controller, instance } = setup()
    controller.start()
    const abandoned = instance()
    abandoned.abort.mockImplementation(() => { throw new Error('PRIVATE abort details') })
    expect(() => controller.reset()).not.toThrow()
    expect(controller.start()).toBe(true)
    abandoned.onstart!()
    expect(controller.getSnapshot().status).toBe('starting')
    controller.cancel()
  })

  it('guards subscriber cancellation while start is being announced', () => {
    const { controller, instance } = setup()
    const unsubscribe = controller.subscribe(() => {
      if (controller.getSnapshot().status === 'starting') controller.cancel()
    })
    expect(controller.start()).toBe(false)
    expect(instance().start).not.toHaveBeenCalled()
    expect(instance().abort).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    unsubscribe()
  })

  it('guards subscriber cancellation while stop is being announced', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    const unsubscribe = controller.subscribe(() => {
      if (controller.getSnapshot().status === 'stopping') controller.cancel()
    })
    controller.stop()
    expect(instance().stop).not.toHaveBeenCalled()
    expect(instance().abort).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    unsubscribe()
  })

  it('keeps stable snapshots until state changes, notifies subscribers and permits unsubscribe', () => {
    const { controller, instance } = setup()
    const listener = vi.fn()
    const initial = controller.getSnapshot()
    const unsubscribe = controller.subscribe(listener)
    expect(controller.getSnapshot()).toBe(initial)
    controller.cancel()
    expect(listener).not.toHaveBeenCalled()
    controller.start()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(Object.isFrozen(controller.getSnapshot())).toBe(true)
    expect(controller.getServerSnapshot()).toMatchObject({ supported: false, status: 'unsupported' })
    instance().onstart!()
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe(); controller.cancel()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('rejects malformed or oversized result data safely and preserves last good finals', () => {
    const { controller, instance } = setup()
    controller.start(); instance().onstart!()
    instance().onresult!(event(result('Good final', true)))
    instance().onresult!(event(result('x'.repeat(20_001), true)))
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: 'Good final', interimTranscript: '' })
    expect(instance().abort).toHaveBeenCalledTimes(1)
    controller.start(); instance().onstart!()
    instance().onresult!({ results: { length: 1001 } })
    expect(controller.getSnapshot().status).toBe('error')
    expect(vi.getTimerCount()).toBe(0)
  })
})
