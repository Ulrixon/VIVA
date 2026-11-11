import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachRecordingTranscriptLifecycle, useRecordingTranscript } from './useRecordingTranscript'

afterEach(() => vi.unstubAllGlobals())

describe('recording transcript lifecycle binding', () => {
  it('activates without starting, discards on hidden/pagehide, restores without starting and removes all listeners', () => {
    const windowTarget = new EventTarget()
    const documentTarget = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' as DocumentVisibilityState })
    const controller = { activate: vi.fn(), deactivate: vi.fn(), start: vi.fn() }
    const cleanup = attachRecordingTranscriptLifecycle(controller, windowTarget, documentTarget)
    expect(controller.activate).toHaveBeenCalledTimes(1)
    windowTarget.dispatchEvent(new Event('blur'))
    expect(controller.deactivate).not.toHaveBeenCalled()
    documentTarget.hidden = true; documentTarget.visibilityState = 'hidden'
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    windowTarget.dispatchEvent(new Event('pagehide'))
    expect(controller.deactivate).toHaveBeenCalledTimes(2)
    documentTarget.hidden = false; documentTarget.visibilityState = 'visible'
    windowTarget.dispatchEvent(new Event('pageshow'))
    expect(controller.activate).toHaveBeenCalledTimes(2)
    cleanup()
    expect(controller.deactivate).toHaveBeenCalledTimes(3)
    windowTarget.dispatchEvent(new Event('pagehide'))
    windowTarget.dispatchEvent(new Event('pageshow'))
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    expect(controller.deactivate).toHaveBeenCalledTimes(3)
    expect(controller.activate).toHaveBeenCalledTimes(2)
    expect(controller.start).not.toHaveBeenCalled()
  })

  it('begins inactive for an already hidden page and supports StrictMode cleanup/replay', () => {
    const windowTarget = new EventTarget()
    const documentTarget = Object.assign(new EventTarget(), { hidden: true, visibilityState: 'hidden' as DocumentVisibilityState })
    const controller = { activate: vi.fn(), deactivate: vi.fn() }
    const first = attachRecordingTranscriptLifecycle(controller, windowTarget, documentTarget)
    expect(controller.activate).not.toHaveBeenCalled()
    expect(controller.deactivate).toHaveBeenCalledTimes(1)
    first(); documentTarget.hidden = false; documentTarget.visibilityState = 'visible'
    const replay = attachRecordingTranscriptLifecycle(controller, windowTarget, documentTarget)
    expect(controller.activate).toHaveBeenCalledTimes(1)
    replay()
  })

  it('server renders an unsupported snapshot without constructing recognition or accessing capture', () => {
    const recognition = vi.fn(), fetcher = vi.fn()
    vi.stubGlobal('window', { isSecureContext: true, SpeechRecognition: recognition })
    vi.stubGlobal('fetch', fetcher)
    function Probe() {
      const value = useRecordingTranscript({ contextKey: 'synthetic-exam:question-1:take-1' })
      return createElement('output', null, JSON.stringify({ status: value.status, transcript: value.transcript,
        controls: [value.start, value.stop, value.cancel, value.reset].every((item) => typeof item === 'function') }))
    }
    const html = renderToStaticMarkup(createElement(Probe))
    expect(html).toContain('&quot;status&quot;:&quot;unsupported&quot;')
    expect(html).toContain('&quot;controls&quot;:true')
    expect(recognition).not.toHaveBeenCalled(); expect(fetcher).not.toHaveBeenCalled()
  })
  it('suspends final words only for a hidden tab and fully disposes on leave', () => {
    const win = new EventTarget(), doc = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' as DocumentVisibilityState })
    const controller = { activate: vi.fn(), deactivate: vi.fn(), suspend: vi.fn() }
    const cleanup = attachRecordingTranscriptLifecycle(controller, win, doc)
    doc.hidden = true; doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'))
    expect(controller.suspend).toHaveBeenCalledOnce(); expect(controller.deactivate).not.toHaveBeenCalled()
    win.dispatchEvent(new Event('pagehide')); expect(controller.deactivate).toHaveBeenCalledOnce()
    cleanup(); expect(controller.deactivate).toHaveBeenCalledTimes(2)
  })

})
