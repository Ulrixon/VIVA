export type PushToTalkHoldInput =
  | { readonly kind: 'pointer'; readonly pointerId: number }
  | { readonly kind: 'keyboard'; readonly key: ' ' | 'Enter' }

interface HoldActions {
  start: () => boolean
  stop: () => void
  cancel: () => void
}

function sameInput(left: PushToTalkHoldInput, right: PushToTalkHoldInput): boolean {
  return left.kind === 'pointer'
    ? right.kind === 'pointer' && left.pointerId === right.pointerId
    : right.kind === 'keyboard' && left.key === right.key
}

/** One explicit physical hold owns one recognition session; never auto-restarts. */
export function createPushToTalkHoldController(
  onHeldChange: (held: boolean) => void,
  onFailure: () => void = () => {},
) {
  let active: { input: PushToTalkHoldInput; actions: HoldActions } | null = null

  function finish(input: PushToTalkHoldInput | undefined, cancel: boolean, notify = true): boolean {
    const current = active
    if (!current || (input && !sameInput(current.input, input))) return false
    // Retire before callbacks: a late/lost capture cannot cancel normal finalization.
    active = null
    if (notify) onHeldChange(false)
    try {
      if (cancel) current.actions.cancel()
      else current.actions.stop()
    } catch {
      if (!cancel) {
        try { current.actions.cancel() } catch { /* No retry or automatic restart. */ }
      }
      if (notify) onFailure()
    }
    return true
  }

  return {
    current: (): PushToTalkHoldInput | null => active ? { ...active.input } : null,
    begin(input: PushToTalkHoldInput, actions: HoldActions): boolean {
      if (active || (input.kind === 'pointer'
        ? !Number.isSafeInteger(input.pointerId) || input.pointerId < 0
        : input.key !== ' ' && input.key !== 'Enter')) return false
      const next = { input: { ...input }, actions: { ...actions } }
      active = next
      try {
        if (!next.actions.start()) {
          if (active === next) active = null
          return false
        }
      } catch {
        if (active === next) active = null
        try { next.actions.cancel() } catch { /* A failed start must not be retried. */ }
        onFailure()
        return false
      }
      if (active !== next) return false
      onHeldChange(true)
      return true
    },
    release: (input: PushToTalkHoldInput): boolean => finish(input, false),
    cancel: (input?: PushToTalkHoldInput): boolean => finish(input, true),
    // No React updates during unmount. Reusable for StrictMode's effect replay.
    dispose: (): void => { finish(undefined, true, false) },
  }
}

export function isPushToTalkKey(event: {
  key: string
  repeat?: boolean
  isComposing?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}): event is typeof event & { key: ' ' | 'Enter' } {
  return (event.key === ' ' || event.key === 'Enter') && !event.repeat && !event.isComposing
    && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
}
