import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachRecordingTranscriptLifecycle } from '../hooks/useRecordingTranscript'
import { createRecordingTranscriptController, RECORDING_TRANSCRIPT_MAX_CHARACTERS } from './recordingTranscript'
import { SPEECH_START_TIMEOUT_MS, SPEECH_STOP_TIMEOUT_MS } from './speechRecognition'
import type { RecognitionLike, RecognitionResultEventLike, RecognitionResultLike } from './speechRecognition'

class Recognition implements RecognitionLike {
  static instances: Recognition[] = []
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
  constructor() { Recognition.instances.push(this) }
}

function result(transcript: string, isFinal = false): RecognitionResultLike { return Object.assign([{ transcript }], { isFinal }) }
function words(...results: RecognitionResultLike[]): RecognitionResultEventLike { return { results } }
function setup() {
  const controller = createRecordingTranscriptController({ lang: 'en-US', environment: { isSecureContext: true, SpeechRecognition: Recognition } })
  const instance = () => Recognition.instances.at(-1)!
  function start() { controller.activate(); expect(controller.start()).toBe(true); instance().onstart!(); return instance() }
  return { controller, instance, start }
}

beforeEach(() => { vi.useFakeTimers(); Recognition.instances = [] })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('one-take recording transcript', () => {
  it('does not construct recognition, request media, fetch or start on creation/activation/subscription', () => {
    const fetcher = vi.fn(), getUserMedia = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    const { controller } = setup()
    const unsubscribe = controller.subscribe(vi.fn())
    controller.activate()
    expect(Recognition.instances).toHaveLength(0)
    expect(fetcher).not.toHaveBeenCalled(); expect(getUserMedia).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    unsubscribe()
  })

  it('requires an active lifecycle and refuses duplicate starts in every pending state', () => {
    const { controller, instance } = setup()
    expect(controller.start()).toBe(false)
    controller.activate(); expect(controller.start()).toBe(true)
    expect(controller.start()).toBe(false)
    instance().onstart!(); expect(controller.start()).toBe(false)
    controller.stop(); expect(controller.start()).toBe(false)
    expect(instance().stop).toHaveBeenCalledTimes(1)
    expect(instance().continuous).toBe(true); expect(instance().interimResults).toBe(true)
  })

  it('replaces interim hypotheses and avoids repeating cumulative final words', () => {
    const { controller, start } = setup(), recognition = start()
    recognition.onresult!(words(result('first guess')))
    recognition.onresult!(words(result('better guess')))
    expect(controller.getSnapshot()).toMatchObject({ transcript: '', interimTranscript: 'better guess' })
    recognition.onresult!(words(result('Final one.', true), result('second guess')))
    recognition.onresult!(words(result('Final one.', true), result('Final two.', true)))
    expect(controller.getSnapshot()).toMatchObject({ transcript: 'Final one. Final two.', interimTranscript: '' })
  })

  it('accepts final recognition after recording Stop, then keeps it after end', () => {
    const { controller, start } = setup(), recognition = start()
    recognition.onresult!(words(result('last words')))
    controller.stop(); controller.stop()
    expect(controller.getSnapshot().status).toBe('stopping')
    expect(recognition.abort).not.toHaveBeenCalled()
    recognition.onresult!(words(result('Last final words.', true)))
    recognition.onend!()
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: 'Last final words.', interimTranscript: '' })
    expect(recognition.stop).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('preserves earlier final words across manual retry after an error', () => {
    const { controller, start, instance } = setup(), first = start()
    first.onresult!(words(result('Earlier words.', true), result('unfinished')))
    first.onerror!({ error: 'network' })
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: 'Earlier words.', interimTranscript: '' })
    expect(controller.start()).toBe(true)
    const second = instance(); second.onstart!()
    second.onresult!(words(result('New words.', true)))
    expect(controller.getSnapshot().transcript).toBe('Earlier words. New words.')
    second.onresult!(words(result('New words.', true), result('More words.', true)))
    expect(controller.getSnapshot().transcript).toBe('Earlier words. New words. More words.')
  })

  it('never restarts automatically after silence or normal service end', () => {
    const { start, controller } = setup(), recognition = start()
    recognition.onresult!(words(result('Kept.', true)))
    recognition.onend!()
    vi.advanceTimersByTime(60_000)
    expect(Recognition.instances).toHaveLength(1)
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: 'Kept.' })
  })

  it('aborts a delayed permission start when the recording stops and rejects late results', () => {
    const { controller, instance } = setup()
    controller.activate(); controller.start()
    const recognition = instance(), oldStart = recognition.onstart!, oldResult = recognition.onresult!
    controller.stop()
    oldStart(); oldResult(words(result('Must not appear', true))); recognition.onstart!()
    expect(recognition.abort).toHaveBeenCalled()
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: '', interimTranscript: '' })
  })

  it('reset starts a new take with no old words and ignores already-queued callbacks', () => {
    const { controller, start, instance } = setup(), first = start()
    first.onresult!(words(result('Previous take', true)))
    const oldResult = first.onresult!, oldEnd = first.onend!
    controller.reset()
    expect(controller.getSnapshot().transcript).toBe('')
    controller.start(); const next = instance(); next.onstart!()
    next.onresult!(words(result('Current take', true)))
    oldResult(words(result('Old leak', true))); oldEnd()
    expect(controller.getSnapshot()).toMatchObject({ status: 'listening', transcript: 'Current take' })
  })

  it('preserves final words while a PDF tab is open, retires recognition and clears only on actual leave', () => {
    const { controller, start } = setup(), win = new EventTarget()
    const doc = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' as DocumentVisibilityState })
    const cleanup = attachRecordingTranscriptLifecycle(controller, win, doc), recognition = start()
    recognition.onresult!(words(result('Final answer words.', true), result('unfinished')))
    const late = recognition.onresult!
    controller.stop()
    doc.hidden = true; doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'))
    expect(controller.getSnapshot()).toMatchObject({ transcript: 'Final answer words.', interimTranscript: '', status: 'idle' })
    expect(recognition.abort).toHaveBeenCalledOnce()
    expect(controller.start()).toBe(false)
    late(words(result('Must not arrive.', true)))
    expect(controller.getSnapshot().transcript).toBe('Final answer words.')
    win.dispatchEvent(new Event('pagehide'))
    expect(controller.getSnapshot().transcript).toBe('Final answer words.')
    doc.hidden = false; doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange'))
    expect(controller.getSnapshot().transcript).toBe('Final answer words.')
    expect(Recognition.instances).toHaveLength(1)
    cleanup(); expect(controller.getSnapshot().transcript).toBe('')
  })
  it('context cleanup cancels immediately and StrictMode-style reactivation stays usable', () => {
    const { controller, start, instance } = setup(), old = start()
    old.onresult!(words(result('Old context', true)))
    const oldResult = old.onresult!
    controller.deactivate()
    expect(old.abort).toHaveBeenCalledTimes(1)
    expect(controller.start()).toBe(false)
    expect(controller.getSnapshot().transcript).toBe('')
    controller.activate(); expect(controller.start()).toBe(true); instance().onstart!()
    oldResult(words(result('Must not leak', true)))
    expect(controller.getSnapshot().transcript).toBe('')
  })

  it('keeps independent context controllers isolated during late stop completion', () => {
    const first = setup(), second = setup(), old = first.start()
    old.onresult!(words(result('Old exam', true))); first.controller.stop()
    // Context change: the lifecycle cleanup deactivates and then resets.
    first.controller.deactivate(); first.controller.reset()
    const current = second.start(); current.onresult!(words(result('New exam', true)))
    old.onstart!()
    expect(second.controller.getSnapshot().transcript).toBe('New exam')
    expect(first.controller.getSnapshot().transcript).toBe('')
  })

  it.each([
    ['not-allowed', 'permission was denied'], ['service-not-allowed', 'permission was denied'],
    ['network', 'speech service is unavailable'], ['audio-capture', 'No usable microphone'],
    ['no-speech', 'No speech was detected'], ['language-not-supported', 'language is not supported'],
    ['PRIVATE arbitrary service message', 'could not continue'],
  ])('sanitizes %s errors with recording-specific typing guidance', (code, expected) => {
    const { controller, start } = setup(), recognition = start()
    recognition.onresult!(words(result('Kept words', true)))
    recognition.onerror!({ error: code })
    expect(controller.getSnapshot().error).toContain(expected)
    expect(controller.getSnapshot().error).not.toContain('Hold the button')
    expect(controller.getSnapshot().error).not.toContain('PRIVATE')
    expect(controller.getSnapshot().transcript).toBe('Kept words')
  })

  it('bounds permission and stopping waits without deleting final words or retrying', () => {
    const { controller, instance } = setup()
    controller.activate(); controller.start(); vi.advanceTimersByTime(SPEECH_START_TIMEOUT_MS)
    expect(controller.getSnapshot().error).toContain('did not become ready')
    expect(instance().abort).toHaveBeenCalled()
    controller.start(); instance().onstart!(); instance().onresult!(words(result('Kept', true)))
    controller.stop(); vi.advanceTimersByTime(SPEECH_STOP_TIMEOUT_MS)
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: 'Kept' })
    expect(controller.getSnapshot().error).toContain('did not finish')
    expect(Recognition.instances).toHaveLength(2)
  })

  it('caps combined retry segments, retires capture and retains only the last valid final text', () => {
    const { controller, start, instance } = setup(), recognition = start()
    const firstWords = 'a'.repeat(RECORDING_TRANSCRIPT_MAX_CHARACTERS - 2)
    recognition.onresult!(words(result(firstWords, true))); recognition.onend!()
    controller.start(); const next = instance(); next.onstart!()
    next.onresult!(words(result('exceeds', true)))
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', transcript: firstWords, interimTranscript: '' })
    expect(controller.getSnapshot().error).toContain('text limit')
    expect(next.abort).toHaveBeenCalled()
    expect(controller.start()).toBe(false)
    controller.reset(); expect(controller.start()).toBe(true)
  })

  it('does not dispatch a start if a synchronous reset subscriber deactivates it', () => {
    const { controller, start } = setup(), recognition = start()
    recognition.onerror!({ error: 'network' })
    controller.subscribe(() => { if (controller.getSnapshot().status === 'idle') controller.deactivate() })
    expect(controller.start()).toBe(false)
    expect(Recognition.instances).toHaveLength(1)
  })

  it('supports prefixed browser APIs and deterministic unsupported SSR without any capture', () => {
    const controller = createRecordingTranscriptController({ environment: { isSecureContext: true, webkitSpeechRecognition: Recognition } })
    expect(controller.getServerSnapshot()).toMatchObject({ supported: false, status: 'unsupported', transcript: '' })
    controller.activate(); expect(controller.start()).toBe(true)
    const unsupported = createRecordingTranscriptController({ environment: null })
    unsupported.activate(); expect(unsupported.start()).toBe(false)
    expect(unsupported.getSnapshot()).toMatchObject({ status: 'unsupported', error: null })
  })
})

describe('hidden page', () => {
  it('keeps a finished transcript', () => {
    const { controller, start } = setup(), session = start()
    session.onresult!(words(result('Final answer', true))); controller.stop(); session.onend!()
    expect(controller.getSnapshot().status).toBe('idle')
    controller.deactivate()
    expect(controller.getSnapshot().transcript).toBe('Final answer')
  })

  it('keeps the transcript when hidden while speech is still finishing after Stop', () => {
    const { controller, start } = setup(), session = start()
    session.onresult!(words(result('Last words', true))); controller.stop()
    expect(controller.getSnapshot().status).toBe('stopping')
    controller.deactivate()
    expect(controller.getSnapshot()).toMatchObject({ status: 'idle', transcript: 'Last words' })
  })
})
