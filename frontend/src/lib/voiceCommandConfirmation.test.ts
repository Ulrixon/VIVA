import { describe, expect, it, vi } from 'vitest'
import {
  createVoiceCommandConfirmationController, isVoiceCommandCancelKey,
  snapshotVoiceCommandProposal, voiceCommandAction, voiceCommandProposalSignature,
} from './voiceCommandConfirmation'
import type { VoiceCommandProposal } from './voiceCommandConfirmation'

const CONTEXT = 'synthetic-grader:submission-a:criterion-2:revision-1'
function proposal(overrides: Partial<VoiceCommandProposal> = {}): VoiceCommandProposal {
  return {
    id: 'proposal-1', contextKey: CONTEXT, kind: 'change-criterion-score',
    criterionId: 'criterion-2', criterionLabel: 'criterion 2', fromPoints: 2, toPoints: 3, maxPoints: 5,
    ...overrides,
  }
}
function deferred() {
  let resolve!: () => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
const settle = async () => { await Promise.resolve(); await Promise.resolve() }

describe('provisional score proposal validation', () => {
  it('copies and freezes the exact plain-data proposal, without changing the parent object', () => {
    const input = proposal({ criterionLabel: '  criterion 2  ' })
    const copied = snapshotVoiceCommandProposal(input, CONTEXT)!
    expect(copied).toEqual(proposal())
    expect(copied).not.toBe(input)
    expect(Object.isFrozen(copied)).toBe(true)
    expect(input.criterionLabel).toBe('  criterion 2  ')
    expect(voiceCommandAction(copied)).toBe('Change criterion 2 from 2 points to 3 points?')
    expect(voiceCommandProposalSignature(copied)).toBe(voiceCommandProposalSignature(proposal()))
    expect(voiceCommandProposalSignature(null)).toBeNull()
  })

  it.each([
    { fromPoints: 0, toPoints: 0, maxPoints: 0 },
    { fromPoints: 1.25, toPoints: 2.5, maxPoints: 3.75 },
    { fromPoints: 5, toPoints: 5, maxPoints: 5 },
  ])('accepts finite in-range scores without inventing rubric business rules: %j', (values) => {
    expect(snapshotVoiceCommandProposal(proposal(values), CONTEXT)).toEqual(proposal(values))
  })

  it.each([
    null, [], {}, 'command',
    { ...proposal(), contextKey: 'another-target' },
    { ...proposal(), kind: 'save-all-grades' },
    { ...proposal(), id: '' }, { ...proposal(), id: ' padded ' },
    { ...proposal(), criterionId: 'x\ny' }, { ...proposal(), criterionLabel: '  ' },
    { ...proposal(), criterionLabel: 'x\u0000y' }, { ...proposal(), criterionLabel: 'x\u0085y' },
    { ...proposal(), criterionLabel: 'x\ud800y' }, { ...proposal(), criterionLabel: 'x\u202ey' },
    { ...proposal(), criterionLabel: 'x\u2067y' }, { ...proposal(), criterionLabel: 'a'.repeat(256) },
    { ...proposal(), id: 'a'.repeat(257) }, { ...proposal(), criterionId: 'a'.repeat(257) },
    { ...proposal(), fromPoints: '2' }, { ...proposal(), fromPoints: NaN },
    { ...proposal(), toPoints: Infinity }, { ...proposal(), maxPoints: -Infinity },
    { ...proposal(), maxPoints: -1 }, { ...proposal(), fromPoints: -1 },
    { ...proposal(), toPoints: -1 }, { ...proposal(), fromPoints: 6 }, { ...proposal(), toPoints: 6 },
  ])('fails closed for malformed or unsafe data: %j', (input) => {
    expect(snapshotVoiceCommandProposal(input, CONTEXT)).toBeNull()
  })

  it('rejects invalid context keys and hostile getters without leaking exception text', () => {
    for (const context of ['', ' padded ', 'x\n', 'x'.repeat(513)]) {
      expect(snapshotVoiceCommandProposal(proposal({ contextKey: context }), context)).toBeNull()
    }
    const hostile = { get id(): never { throw new Error('PRIVATE server data') } }
    expect(snapshotVoiceCommandProposal(hostile, CONTEXT)).toBeNull()
  })

  it('counts Unicode code points and leaves HTML-like labels as plain data for React escaping', () => {
    const label = '🧪'.repeat(255)
    expect(snapshotVoiceCommandProposal(proposal({ criterionLabel: label }), CONTEXT)?.criterionLabel).toBe(label)
    expect(snapshotVoiceCommandProposal(proposal({ criterionLabel: `${label}x` }), CONTEXT)).toBeNull()
    const plain = '<img src=x onerror=alert(1)>'
    expect(snapshotVoiceCommandProposal(proposal({ criterionLabel: plain }), CONTEXT)?.criterionLabel).toBe(plain)
  })

  it.each([
    [{ key: 'Escape' }, true], [{ key: 'Escape', isComposing: false, keyCode: 27 }, true],
    [{ key: 'Escape', isComposing: true }, false], [{ key: 'Escape', keyCode: 229 }, false],
    [{ key: 'Enter' }, false], [{ key: ' ' }, false], [{ key: 'Esc' }, false],
  ] as const)('only treats a non-composing Escape as cancellation: %j', (event, expected) => {
    expect(isVoiceCommandCancelKey(event)).toBe(expected)
  })
})

describe('explicit one-attempt confirmation owner', () => {
  it('does not dispatch when created, reviewed, cleared, or given invalid/cross-context input', () => {
    const confirm = vi.fn()
    const cancel = vi.fn()
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    expect(controller.getSnapshot().status).toBe('ready')
    controller.review(proposal(), CONTEXT)
    controller.review(null, CONTEXT)
    controller.review(command, CONTEXT)
    expect(controller.confirm(command, 'wrong-context', confirm)).toBe(false)
    expect(controller.cancel(null, CONTEXT, cancel)).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
  })

  it('sets the one-attempt lock before invoking the handler and passes only the frozen reviewed snapshot', async () => {
    const input = { ...proposal() }
    const pending = deferred()
    const controller = createVoiceCommandConfirmationController(input, CONTEXT)
    const repeat = vi.fn()
    const handler = vi.fn((reviewed: VoiceCommandProposal) => {
      expect(controller.getSnapshot().status).toBe('pending')
      expect(controller.confirm(input, CONTEXT, repeat)).toBe(false)
      expect(Object.isFrozen(reviewed)).toBe(true)
      expect(reviewed).not.toBe(input)
      return pending.promise
    })
    expect(controller.confirm(input, CONTEXT, handler)).toBe(true)
    input.toPoints = 4
    expect(handler.mock.calls[0][0].toPoints).toBe(3)
    expect(controller.confirm(input, CONTEXT, repeat)).toBe(false)
    expect(controller.cancel(input, CONTEXT, vi.fn())).toBe(false)
    pending.resolve(); await settle()
    expect(controller.getSnapshot().status).toBe('confirmed')
    controller.review(proposal(), CONTEXT)
    expect(controller.confirm(proposal(), CONTEXT, repeat)).toBe(false)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(repeat).not.toHaveBeenCalled()
  })

  it('fails closed when an existing proposal ID is silently retargeted', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const handler = vi.fn()
    const changed = proposal({ toPoints: 4, criterionId: 'another-criterion', criterionLabel: 'another criterion' })
    controller.review(changed, CONTEXT)
    expect(controller.getSnapshot().status).toBe('invalid')
    expect(controller.getSnapshot().proposal).toEqual(command)
    expect(controller.getSnapshot().error).toContain('changed after it was reviewed')
    expect(controller.confirm(changed, CONTEXT, handler)).toBe(false)
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    const fresh = proposal({ id: 'proposal-2', toPoints: 4 })
    controller.review(fresh, CONTEXT)
    expect(controller.getSnapshot().status).toBe('ready')
    expect(handler).not.toHaveBeenCalled()
  })

  it('also rejects a mutation occurring after render but before the Confirm event', () => {
    const command = { ...proposal() }
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    command.toPoints = 4
    const handler = vi.fn()
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    expect(handler).not.toHaveBeenCalled()
    expect(controller.getSnapshot().proposal?.toPoints).toBe(3)
  })

  it('locally dismisses malformed proposals without sending any malformed value to callbacks', () => {
    const invalid = proposal({ toPoints: 6 })
    const controller = createVoiceCommandConfirmationController(invalid, CONTEXT)
    const callback = vi.fn()
    expect(controller.getSnapshot().status).toBe('invalid')
    expect(controller.confirm(invalid, CONTEXT, callback)).toBe(false)
    expect(controller.cancel(invalid, CONTEXT, callback)).toBe(false)
    expect(controller.dismissInvalid(invalid, CONTEXT)).toBe(true)
    expect(controller.getSnapshot().status).toBe('empty')
    expect(controller.dismissInvalid(invalid, CONTEXT)).toBe(false)
    controller.review({ ...invalid }, CONTEXT)
    expect(controller.getSnapshot().status).toBe('empty')
    controller.review(null, CONTEXT)
    controller.review({ ...invalid }, CONTEXT)
    expect(controller.getSnapshot().status).toBe('empty')
    controller.review({ ...invalid, id: 'new-invalid-proposal' }, CONTEXT)
    expect(controller.getSnapshot().status).toBe('invalid')
    expect(callback).not.toHaveBeenCalled()
  })

  it('does not dismiss an unseen changed invalid proposal or a pending/uncertain write', async () => {
    const invalid = proposal({ toPoints: 6 })
    const controller = createVoiceCommandConfirmationController(invalid, CONTEXT)
    expect(controller.dismissInvalid({ ...invalid, id: 'different' }, CONTEXT)).toBe(false)
    expect(controller.dismissInvalid(invalid, 'different-context')).toBe(false)
    controller.deactivate()
    expect(controller.dismissInvalid(invalid, CONTEXT)).toBe(false)
    controller.activate()
    const valid = proposal({ id: 'valid' })
    controller.review(valid, CONTEXT)
    const pending = deferred()
    controller.confirm(valid, CONTEXT, () => pending.promise)
    controller.review(invalid, CONTEXT)
    expect(controller.dismissInvalid(invalid, CONTEXT)).toBe(false)
    pending.reject(); await settle()
    expect(controller.getSnapshot().status).toBe('invalid')
    expect(controller.dismissInvalid(invalid, CONTEXT)).toBe(true)
    controller.review(proposal({ id: 'another-valid' }), CONTEXT)
    expect(controller.getSnapshot().status).toBe('error')
  })

  it('can dismiss a rejected same-ID retarget without invoking the old valid Cancel callback', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const changed = proposal({ toPoints: 4 })
    controller.review(changed, CONTEXT)
    const cancel = vi.fn()
    expect(controller.cancel(changed, CONTEXT, cancel)).toBe(false)
    expect(controller.dismissInvalid(changed, CONTEXT)).toBe(true)
    controller.review({ ...changed }, CONTEXT)
    expect(controller.getSnapshot().status).toBe('empty')
    expect(cancel).not.toHaveBeenCalled()
  })

  it('Cancel is a one-time discard callback and can never confirm that proposal', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const onCancel = vi.fn()
    const handler = vi.fn()
    expect(controller.cancel(command, CONTEXT, onCancel)).toBe(true)
    expect(onCancel).toHaveBeenCalledExactlyOnceWith(controller.getSnapshot().proposal)
    expect(Object.isFrozen(onCancel.mock.calls[0][0])).toBe(true)
    expect(controller.getSnapshot().status).toBe('cancelled')
    expect(controller.cancel(command, CONTEXT, onCancel)).toBe(false)
    controller.review(null, CONTEXT)
    controller.review(command, CONTEXT)
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    expect(handler).not.toHaveBeenCalled()
  })

  it('a failing cancellation acknowledgement stays discarded and hides raw errors', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    expect(controller.cancel(command, CONTEXT, () => { throw new Error('PRIVATE secret') })).toBe(true)
    expect(controller.getSnapshot().status).toBe('cancelled')
    expect(controller.getSnapshot().error).toContain('No confirmation was requested')
    expect(JSON.stringify(controller.getSnapshot())).not.toContain('PRIVATE')
    expect(controller.confirm(command, CONTEXT, vi.fn())).toBe(false)
  })

  it.each(['reject', 'throw'] as const)('a handler %s locks the entire original context without automatic retry', async (failure) => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const handler = vi.fn(() => {
      if (failure === 'throw') throw new Error('PRIVATE error text')
      return Promise.reject(new Error('PRIVATE error text'))
    })
    expect(controller.confirm(command, CONTEXT, handler)).toBe(true)
    await settle()
    expect(controller.getSnapshot().status).toBe('error')
    expect(controller.getSnapshot().error).toContain('Do not retry')
    expect(JSON.stringify(controller.getSnapshot())).not.toContain('PRIVATE')
    controller.review(null, CONTEXT)
    expect(controller.getSnapshot().status).toBe('error')
    const retry = proposal({ id: 'different-id' })
    controller.review(retry, CONTEXT)
    expect(controller.getSnapshot().error).toContain('reload its revision')
    expect(controller.confirm(retry, CONTEXT, vi.fn())).toBe(false)
    const revision = `${CONTEXT}:verified-revision-2`
    controller.review(null, revision)
    expect(controller.getSnapshot().status).toBe('empty')
    controller.review(proposal({ contextKey: revision }), revision)
    expect(controller.getSnapshot().status).toBe('ready')
    controller.review(retry, CONTEXT)
    expect(controller.getSnapshot().status).toBe('error')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('does not let Escape/Cancel, a new proposal, or a new context cancel an already-dispatched handler', async () => {
    const first = proposal()
    const nextContext = `${CONTEXT}:different-target`
    const next = proposal({ id: 'next-proposal', contextKey: nextContext, criterionLabel: 'criterion 4' })
    const pending = deferred()
    const handler = vi.fn(() => pending.promise)
    const secondHandler = vi.fn()
    const controller = createVoiceCommandConfirmationController(first, CONTEXT)
    controller.confirm(first, CONTEXT, handler)
    controller.review(next, nextContext)
    expect(controller.getSnapshot().status).toBe('pending')
    expect(controller.getSnapshot().proposal).toEqual(first)
    expect(controller.getSnapshot().contextChanged).toBe(true)
    expect(controller.confirm(next, nextContext, secondHandler)).toBe(false)
    expect(controller.cancel(first, CONTEXT, vi.fn())).toBe(false)
    pending.resolve(); await settle()
    expect(controller.getSnapshot().status).toBe('ready')
    expect(controller.getSnapshot().proposal).toEqual(next)
    expect(secondHandler).not.toHaveBeenCalled()
    controller.review(first, CONTEXT)
    expect(controller.getSnapshot().status).toBe('stale')
    expect(controller.confirm(first, CONTEXT, secondHandler)).toBe(false)
  })

  it('remembers a pending context excursion even if the parent switches back before settlement', async () => {
    const command = proposal()
    const pending = deferred()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    controller.confirm(command, CONTEXT, () => pending.promise)
    controller.review(null, 'another-context')
    controller.review(command, CONTEXT)
    expect(controller.getSnapshot().contextChanged).toBe(true)
    pending.resolve(); await settle()
    expect(controller.getSnapshot().status).toBe('stale')
    expect(controller.confirm(command, CONTEXT, vi.fn())).toBe(false)
  })

  it('does not resurrect the old proposal when a successful parent clears it and advances its saved revision', async () => {
    const command = proposal()
    const pending = deferred()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    controller.confirm(command, CONTEXT, () => pending.promise)
    controller.review(null, `${CONTEXT}:saved-revision-2`)
    pending.resolve(); await settle()
    expect(controller.getSnapshot()).toEqual({ status: 'empty', proposal: null, contextChanged: false, error: null })
    controller.review(command, CONTEXT)
    expect(controller.confirm(command, CONTEXT, vi.fn())).toBe(false)
  })

  it('an old rejection does not replace a new context, while returning to the uncertain target stays blocked', async () => {
    const command = proposal()
    const pending = deferred()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    controller.confirm(command, CONTEXT, () => pending.promise)
    const next = proposal({ id: 'next', contextKey: 'different-target' })
    controller.review(next, next.contextKey)
    pending.reject(new Error('PRIVATE error')); await settle()
    expect(controller.getSnapshot().status).toBe('ready')
    expect(controller.getSnapshot().proposal).toEqual(next)
    controller.review(proposal({ id: 'new-id-for-old-target' }), CONTEXT)
    expect(controller.getSnapshot().status).toBe('error')
    expect(controller.confirm(controller.getSnapshot().proposal, CONTEXT, vi.fn())).toBe(false)
  })

  it('does not hide an unknown outcome just because the parent cleared a draft in the same context', async () => {
    const command = proposal()
    const pending = deferred()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    controller.confirm(command, CONTEXT, () => pending.promise)
    controller.review(null, CONTEXT)
    pending.reject(); await settle()
    expect(controller.getSnapshot().status).toBe('error')
    expect(controller.getSnapshot().error).toContain('Do not retry')
  })

  it('does not dispatch if a synchronous pending subscriber changes the reviewed context', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const handler = vi.fn()
    const remove = controller.subscribe(() => {
      if (controller.getSnapshot().status === 'pending' && !controller.getSnapshot().contextChanged) controller.review(null, 'another-context')
    })
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    expect(handler).not.toHaveBeenCalled()
    expect(controller.getSnapshot().status).toBe('empty')
    remove()
  })

  it('does not dispatch after a synchronous context excursion followed by switching back', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const handler = vi.fn()
    let changed = false
    const remove = controller.subscribe(() => {
      if (controller.getSnapshot().status === 'pending' && !changed) {
        changed = true
        controller.review(null, 'another-context')
        controller.review(command, CONTEXT)
      }
    })
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    expect(handler).not.toHaveBeenCalled()
    expect(controller.getSnapshot().status).toBe('stale')
    remove()
  })

  it('uses a synchronous lock even when subscribers immediately attempt another confirmation', async () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const duplicate = vi.fn()
    const remove = controller.subscribe(() => { controller.confirm(command, CONTEXT, duplicate) })
    const handler = vi.fn()
    expect(controller.confirm(command, CONTEXT, handler)).toBe(true)
    await settle()
    expect(handler).toHaveBeenCalledTimes(1)
    expect(duplicate).not.toHaveBeenCalled()
    remove()
  })

  it('StrictMode-style cleanup/setup does not disable an undispatched proposal', async () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    controller.deactivate()
    expect(controller.confirm(command, CONTEXT, vi.fn())).toBe(false)
    expect(controller.cancel(command, CONTEXT, vi.fn())).toBe(false)
    controller.activate()
    const handler = vi.fn()
    expect(controller.confirm(command, CONTEXT, handler)).toBe(true)
    await settle()
    expect(controller.getSnapshot().status).toBe('confirmed')
  })

  it('unmount/deactivation cannot authorize another call or present an old completion as current', async () => {
    const command = proposal()
    const pending = deferred()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const handler = vi.fn(() => pending.promise)
    controller.confirm(command, CONTEXT, handler)
    controller.deactivate()
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    pending.resolve(); await settle()
    expect(controller.getSnapshot().status).toBe('stale')
    controller.activate()
    expect(controller.confirm(command, CONTEXT, handler)).toBe(false)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('publishes immutable stable snapshots and correctly removes subscribers', () => {
    const command = proposal()
    const controller = createVoiceCommandConfirmationController(command, CONTEXT)
    const initial = controller.getSnapshot()
    const listener = vi.fn()
    const remove = controller.subscribe(listener)
    controller.review(proposal(), CONTEXT)
    expect(controller.getSnapshot()).toBe(initial)
    expect(Object.isFrozen(initial)).toBe(true)
    expect(listener).not.toHaveBeenCalled()
    controller.cancel(command, CONTEXT, vi.fn())
    expect(listener).toHaveBeenCalledTimes(1)
    remove()
    controller.review(null, CONTEXT)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
