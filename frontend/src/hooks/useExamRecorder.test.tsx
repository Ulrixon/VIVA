import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { attachExamRecorderLifecycle, useExamRecorder } from './useExamRecorder'

class Visibility extends EventTarget {
  hidden = false
  visibilityState: DocumentVisibilityState = 'visible'
}
describe('exam recorder hook lifecycle', () => {
  it('renders safely on the server with no permission/device side effects', () => {
    function Probe() {
      const recorder = useExamRecorder()
      return createElement('span', null, `${recorder.status}:${recorder.take === null}:${recorder.elapsedMs}`)
    }
    expect(renderToStaticMarkup(createElement(Probe))).toBe('<span>unsupported:true:0</span>')
  })
  it('binds immediate hidden/pagehide cleanup and pageshow reactivation without starting capture', () => {
    const controller = { activate: vi.fn(), deactivate: vi.fn(), start: vi.fn() }
    const windowTarget = new EventTarget(), documentTarget = new Visibility()
    const detach = attachExamRecorderLifecycle(controller, windowTarget, documentTarget)
    expect(controller.activate).toHaveBeenCalledOnce()
    documentTarget.hidden = true; documentTarget.visibilityState = 'hidden'
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    expect(controller.deactivate).toHaveBeenCalledOnce()
    windowTarget.dispatchEvent(new Event('pagehide'))
    expect(controller.deactivate).toHaveBeenCalledTimes(2)
    windowTarget.dispatchEvent(new Event('pageshow'))
    expect(controller.activate).toHaveBeenCalledOnce()
    documentTarget.hidden = false; documentTarget.visibilityState = 'visible'
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    windowTarget.dispatchEvent(new Event('pageshow'))
    expect(controller.activate).toHaveBeenCalledTimes(3)
    expect(controller.start).not.toHaveBeenCalled()
    detach()
    expect(controller.deactivate).toHaveBeenCalledTimes(3)
    windowTarget.dispatchEvent(new Event('pagehide')); documentTarget.dispatchEvent(new Event('visibilitychange'))
    expect(controller.deactivate).toHaveBeenCalledTimes(3)
    expect(controller.activate).toHaveBeenCalledTimes(3)
  })
  it('keeps an initially hidden page inactive and supports StrictMode bind/cleanup/bind', () => {
    const controller = { activate: vi.fn(), deactivate: vi.fn() }
    const windowTarget = new EventTarget(), documentTarget = new Visibility()
    documentTarget.hidden = true; documentTarget.visibilityState = 'hidden'
    const first = attachExamRecorderLifecycle(controller, windowTarget, documentTarget)
    expect(controller.deactivate).toHaveBeenCalledOnce()
    first()
    documentTarget.hidden = false; documentTarget.visibilityState = 'visible'
    const second = attachExamRecorderLifecycle(controller, windowTarget, documentTarget)
    expect(controller.activate).toHaveBeenCalledTimes(2)
    second()
    expect(controller.deactivate).toHaveBeenCalledTimes(3)
  })
  it('uses suspension for temporary tab hiding and full disposal only for leaving/unmounting', () => {
    const controller = { activate: vi.fn(), deactivate: vi.fn(), suspend: vi.fn() }
    const windowTarget = new EventTarget(), documentTarget = new Visibility()
    const detach = attachExamRecorderLifecycle(controller, windowTarget, documentTarget)
    documentTarget.hidden = true; documentTarget.visibilityState = 'hidden'
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    expect(controller.suspend).toHaveBeenCalledOnce(); expect(controller.deactivate).not.toHaveBeenCalled()
    documentTarget.hidden = false; documentTarget.visibilityState = 'visible'
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    expect(controller.activate).toHaveBeenCalledTimes(2)
    windowTarget.dispatchEvent(new Event('pagehide'))
    expect(controller.deactivate).toHaveBeenCalledOnce()
    detach(); expect(controller.deactivate).toHaveBeenCalledTimes(2)
  })

})
