import { describe, expect, it, vi } from 'vitest'
import { createPushToTalkHoldController, isPushToTalkKey } from './pushToTalkHold'
import type { PushToTalkHoldInput } from './pushToTalkHold'

const pointer = (pointerId = 1): PushToTalkHoldInput => ({ kind: 'pointer', pointerId })
const space: PushToTalkHoldInput = { kind: 'keyboard', key: ' ' }
const enter: PushToTalkHoldInput = { kind: 'keyboard', key: 'Enter' }

function actions() {
  return { start: vi.fn(() => true), stop: vi.fn(), cancel: vi.fn() }
}

describe('single-owner hold lifecycle', () => {
  it.each([pointer(), space, enter])('starts only on explicit begin, then normal release stops once: %j', (input) => {
    const changes = vi.fn()
    const controls = actions()
    const hold = createPushToTalkHoldController(changes)
    expect(controls.start).not.toHaveBeenCalled()
    expect(hold.current()).toBeNull()
    expect(hold.begin(input, controls)).toBe(true)
    expect(controls.start).toHaveBeenCalledTimes(1)
    expect(changes).toHaveBeenLastCalledWith(true)
    expect(hold.current()).toEqual(input)
    expect(hold.release(input)).toBe(true)
    expect(hold.current()).toBeNull()
    expect(changes).toHaveBeenLastCalledWith(false)
    expect(controls.stop).toHaveBeenCalledTimes(1)
    expect(controls.cancel).not.toHaveBeenCalled()
    expect(hold.release(input)).toBe(false)
    expect(controls.stop).toHaveBeenCalledTimes(1)
  })

  it.each([
    [pointer(1), pointer(2)], [pointer(), space], [space, pointer()], [space, enter], [enter, space],
  ])('ignores second pointers, mixed input, or a different release: %j / %j', (first, second) => {
    const controls = actions()
    const another = actions()
    const hold = createPushToTalkHoldController(vi.fn())
    expect(hold.begin(first, controls)).toBe(true)
    expect(hold.begin(second, another)).toBe(false)
    expect(hold.release(second)).toBe(false)
    expect(hold.cancel(second)).toBe(false)
    expect(hold.current()).toEqual(first)
    expect(another.start).not.toHaveBeenCalled()
    expect(controls.stop).not.toHaveBeenCalled()
    expect(controls.cancel).not.toHaveBeenCalled()
    expect(hold.release(first)).toBe(true)
  })

  it('ignores repeated begins from the same key or pointer while held', () => {
    for (const input of [space, enter, pointer()]) {
      const controls = actions()
      const hold = createPushToTalkHoldController(vi.fn())
      expect(hold.begin(input, controls)).toBe(true)
      expect(hold.begin(input, controls)).toBe(false)
      expect(controls.start).toHaveBeenCalledTimes(1)
      hold.cancel()
    }
  })

  it.each([pointer(), space, enter])('cancellation aborts once without asking for finalization: %j', (input) => {
    const controls = actions()
    const changes = vi.fn()
    const hold = createPushToTalkHoldController(changes)
    hold.begin(input, controls)
    expect(hold.cancel()).toBe(true)
    expect(controls.cancel).toHaveBeenCalledTimes(1)
    expect(controls.stop).not.toHaveBeenCalled()
    expect(changes).toHaveBeenLastCalledWith(false)
    expect(hold.current()).toBeNull()
    expect(hold.cancel()).toBe(false)
    expect(hold.release(input)).toBe(false)
  })

  it('normal release retires ownership before lost capture and cannot cancel late final results', () => {
    const controls = actions()
    const hold = createPushToTalkHoldController(vi.fn())
    controls.stop.mockImplementation(() => {
      expect(hold.current()).toBeNull()
      expect(hold.cancel(pointer())).toBe(false)
    })
    hold.begin(pointer(), controls)
    hold.release(pointer())
    expect(controls.stop).toHaveBeenCalledTimes(1)
    expect(controls.cancel).not.toHaveBeenCalled()
  })

  it('does not show a held state if start is busy, unsupported, or rejected', () => {
    const controls = actions()
    controls.start.mockReturnValue(false)
    const changes = vi.fn()
    const hold = createPushToTalkHoldController(changes)
    expect(hold.begin(space, controls)).toBe(false)
    expect(hold.current()).toBeNull()
    expect(changes).not.toHaveBeenCalled()
    expect(hold.release(space)).toBe(false)
    expect(controls.stop).not.toHaveBeenCalled()
  })

  it.each([-1, 1.1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects an invalid pointer identifier %s without recognition', (pointerId) => {
      const controls = actions()
      const hold = createPushToTalkHoldController(vi.fn())
      expect(hold.begin(pointer(pointerId), controls)).toBe(false)
      expect(controls.start).not.toHaveBeenCalled()
    },
  )

  it('snapshots input and session callbacks instead of letting changing props hijack a held session', () => {
    const input = { kind: 'pointer' as const, pointerId: 5 }
    const controls = actions()
    const originalStop = controls.stop
    const hold = createPushToTalkHoldController(vi.fn())
    hold.begin(input, controls)
    input.pointerId = 8
    controls.stop = vi.fn()
    const exposed = hold.current()
    if (exposed?.kind === 'pointer') Object.assign(exposed, { pointerId: 9 })
    expect(hold.current()).toEqual(pointer(5))
    hold.release(pointer(5))
    expect(originalStop).toHaveBeenCalledTimes(1)
    expect(controls.stop).not.toHaveBeenCalled()
  })

  it('cancels a thrown start and reports only through the safe failure callback', () => {
    const controls = actions()
    controls.start.mockImplementation(() => { throw new Error('Untrusted provider detail') })
    const failure = vi.fn()
    const hold = createPushToTalkHoldController(vi.fn(), failure)
    expect(hold.begin(space, controls)).toBe(false)
    expect(hold.current()).toBeNull()
    expect(controls.cancel).toHaveBeenCalledTimes(1)
    expect(failure).toHaveBeenCalledExactlyOnceWith()
  })

  it('falls back to cancel when stop throws, without leaving the gesture active', () => {
    const controls = actions()
    controls.stop.mockImplementation(() => { throw new Error('Already ended') })
    const failure = vi.fn()
    const hold = createPushToTalkHoldController(vi.fn(), failure)
    hold.begin(space, controls)
    expect(hold.release(space)).toBe(true)
    expect(hold.current()).toBeNull()
    expect(controls.cancel).toHaveBeenCalledTimes(1)
    expect(failure).toHaveBeenCalledExactlyOnceWith()
  })

  it('swallows a failed abort after retiring the hold without retrying', () => {
    const controls = actions()
    controls.cancel.mockImplementation(() => { throw new Error('Already ended') })
    const failure = vi.fn()
    const hold = createPushToTalkHoldController(vi.fn(), failure)
    hold.begin(enter, controls)
    expect(hold.cancel()).toBe(true)
    expect(hold.current()).toBeNull()
    expect(failure).toHaveBeenCalledOnce()
    expect(hold.cancel()).toBe(false)
    expect(controls.cancel).toHaveBeenCalledOnce()
  })

  it('unmount disposal aborts an active hold without React state updates, and remains StrictMode-reusable', () => {
    const controls = actions()
    const changes = vi.fn()
    const hold = createPushToTalkHoldController(changes)
    hold.begin(space, controls)
    changes.mockClear()
    hold.dispose()
    expect(controls.cancel).toHaveBeenCalledOnce()
    expect(changes).not.toHaveBeenCalled()
    expect(hold.current()).toBeNull()
    hold.dispose()
    expect(controls.cancel).toHaveBeenCalledOnce()
    expect(hold.begin(enter, controls)).toBe(true)
  })

  it('disposal after normal release preserves a stopping session’s finalization', () => {
    const controls = actions()
    const hold = createPushToTalkHoldController(vi.fn())
    hold.begin(pointer(), controls)
    hold.release(pointer())
    hold.dispose()
    expect(controls.stop).toHaveBeenCalledOnce()
    expect(controls.cancel).not.toHaveBeenCalled()
  })

  it('does not become held again if the session is synchronously cancelled during start', () => {
    const controls = actions()
    const changes = vi.fn()
    const hold = createPushToTalkHoldController(changes)
    controls.start.mockImplementation(() => { hold.cancel(); return true })
    expect(hold.begin(space, controls)).toBe(false)
    expect(hold.current()).toBeNull()
    expect(changes).not.toHaveBeenCalledWith(true)
    expect(controls.cancel).toHaveBeenCalledOnce()
  })

  it('rejects a reentrant start from a competing input', () => {
    const controls = actions()
    const competing = actions()
    const hold = createPushToTalkHoldController(vi.fn())
    controls.start.mockImplementation(() => {
      expect(hold.begin(pointer(9), competing)).toBe(false)
      return true
    })
    expect(hold.begin(space, controls)).toBe(true)
    expect(competing.start).not.toHaveBeenCalled()
  })
})

describe('focused keyboard hold filter', () => {
  it.each([' ', 'Enter'])('accepts an unmodified initial %j key', (key) => {
    expect(isPushToTalkKey({ key })).toBe(true)
  })

  it.each(['Space', 'Spacebar', 'Escape', 'a', 'Tab', 'ArrowDown', ''])('rejects non-hold key %j', (key) => {
    expect(isPushToTalkKey({ key })).toBe(false)
  })

  it.each(['repeat', 'isComposing', 'altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const)(
    'rejects repeat/composition/modifier %s', (flag) => {
      expect(isPushToTalkKey({ key: ' ', [flag]: true })).toBe(false)
      expect(isPushToTalkKey({ key: 'Enter', [flag]: true })).toBe(false)
    },
  )
})
