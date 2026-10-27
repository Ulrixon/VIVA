/** Provisional UI proposal only; not a speech-parser, persistence or API contract. */
export interface VoiceCommandProposal {
  readonly id: string
  readonly contextKey: string
  readonly kind: 'change-criterion-score'
  readonly criterionId: string
  readonly criterionLabel: string
  readonly fromPoints: number
  readonly toPoints: number
  readonly maxPoints: number
}

export type VoiceCommandConfirmationStatus = 'empty' | 'invalid' | 'ready' | 'pending' | 'confirmed' | 'cancelled' | 'error' | 'stale'
export interface VoiceCommandConfirmationSnapshot {
  readonly status: VoiceCommandConfirmationStatus
  readonly proposal: VoiceCommandProposal | null
  readonly contextChanged: boolean
  readonly error: string | null
}
export interface VoiceCommandConfirmationController {
  getSnapshot(): VoiceCommandConfirmationSnapshot
  subscribe(listener: () => void): () => void
  review(proposal: VoiceCommandProposal | null, contextKey: string): void
  confirm(proposal: VoiceCommandProposal | null, contextKey: string, onConfirm: (reviewed: VoiceCommandProposal) => void | Promise<void>): boolean
  cancel(proposal: VoiceCommandProposal | null, contextKey: string, onCancel: (reviewed: VoiceCommandProposal) => void): boolean
  dismissInvalid(proposal: VoiceCommandProposal | null, contextKey: string): boolean
  activate(): void
  deactivate(): void
}

const INVALID = 'This proposed change could not be verified. No confirmation was requested. Keep grading by keyboard.'
const REPLACED = 'This proposal changed after it was reviewed. Discard it and request a new proposal; no confirmation was requested.'
const UNKNOWN = 'The confirmation result could not be verified. Do not retry this proposal. Check the authoritative grade before reviewing another command.'
const BLOCKED = 'A previous confirmation in this grading context has an unknown outcome. Check the authoritative grade and reload its revision before confirming another command.'

function safeText(value: unknown, max: number, canonical: boolean): value is string {
  if (typeof value !== 'string' || value.length > max * 2 || !value.trim() || (canonical && value !== value.trim())) return false
  let length = 0
  for (const character of value) {
    const point = character.codePointAt(0)!
    if (point < 32 || (point >= 127 && point <= 159) || (point >= 0xd800 && point <= 0xdfff) ||
      (point >= 0x202a && point <= 0x202e) || (point >= 0x2066 && point <= 0x2069)) return false
    if (++length > max) return false
  }
  return true
}

/** Copy once and freeze primitives: later parent mutation cannot retarget a review. */
export function snapshotVoiceCommandProposal(value: unknown, contextKey: string): VoiceCommandProposal | null {
  try {
    if (!safeText(contextKey, 512, true) || typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const { id, contextKey: proposalContext, kind, criterionId, criterionLabel, fromPoints, toPoints, maxPoints } = value as Record<string, unknown>
    if (!safeText(id, 256, true) || proposalContext !== contextKey || kind !== 'change-criterion-score' ||
      !safeText(criterionId, 256, true) || !safeText(criterionLabel, 255, false) ||
      typeof fromPoints !== 'number' || typeof toPoints !== 'number' || typeof maxPoints !== 'number' ||
      !Number.isFinite(fromPoints) || !Number.isFinite(toPoints) || !Number.isFinite(maxPoints) ||
      maxPoints < 0 || fromPoints < 0 || toPoints < 0 || fromPoints > maxPoints || toPoints > maxPoints) return null
    return Object.freeze({ id, contextKey, kind, criterionId, criterionLabel: criterionLabel.trim(), fromPoints, toPoints, maxPoints })
  } catch { return null }
}

export function voiceCommandProposalSignature(proposal: VoiceCommandProposal | null): string | null {
  return proposal === null ? null : JSON.stringify([
    proposal.contextKey, proposal.id, proposal.kind, proposal.criterionId, proposal.criterionLabel,
    proposal.fromPoints, proposal.toPoints, proposal.maxPoints,
  ])
}

export function voiceCommandAction(proposal: VoiceCommandProposal): string {
  return `Change ${proposal.criterionLabel} from ${proposal.fromPoints} points to ${proposal.toPoints} points?`
}

export function isVoiceCommandCancelKey(event: { key: string; isComposing?: boolean; keyCode?: number }): boolean {
  return event.key === 'Escape' && event.isComposing !== true && event.keyCode !== 229
}

const keyFor = (proposal: VoiceCommandProposal) => JSON.stringify([proposal.contextKey, proposal.id])

// Invalid drafts cannot be passed to application callbacks. A bounded primitive
// fingerprint nevertheless lets a local dismissal survive cloned prop objects.
function invalidReviewKey(value: unknown, context: string): string {
  const contextValue = typeof context === 'string' ? context.slice(0, 2048) : 'invalid context'
  try {
    const fields = ['id', 'contextKey', 'kind', 'criterionId', 'criterionLabel', 'fromPoints', 'toPoints', 'maxPoints']
    if (typeof value !== 'object' || value === null) return JSON.stringify([contextValue, typeof value])
    return JSON.stringify([contextValue, ...fields.map((field) => {
      const item: unknown = (value as Record<string, unknown>)[field]
      if (typeof item === 'string') return ['string', item.slice(0, 2048)]
      if (typeof item === 'number') return ['number', String(item)]
      return [typeof item]
    })])
  } catch { return JSON.stringify([contextValue, 'unreadable invalid proposal']) }
}

/**
 * One-attempt guard for this mounted review owner. The parent must retain
 * uncertain-write/reconciliation state across full unmounts or page reloads.
 */
export function createVoiceCommandConfirmationController(
  proposal: VoiceCommandProposal | null,
  contextKey: string,
): VoiceCommandConfirmationController {
  const reviewed = new Map<string, { proposal: VoiceCommandProposal; signature: string }>()
  const attempts = new Map<string, VoiceCommandConfirmationStatus>()
  const blockedContexts = new Set<string>()
  const dismissedInvalid = new Set<string>()
  const listeners = new Set<() => void>()
  let active = true
  let inputSignature: string | null = null
  let inputContext = contextKey
  let inputCandidate: VoiceCommandProposal | null = null
  let inputCleared = true
  let inputReviewKey: string | null = null
  let pending: { proposal: VoiceCommandProposal; signature: string; interrupted: boolean } | null = null
  let snapshot: VoiceCommandConfirmationSnapshot = Object.freeze({ status: 'empty', proposal: null, contextChanged: false, error: null })

  function update(next: VoiceCommandConfirmationSnapshot): void {
    if (snapshot.status === next.status && snapshot.proposal === next.proposal &&
      snapshot.contextChanged === next.contextChanged && snapshot.error === next.error) return
    snapshot = Object.freeze(next)
    for (const listener of listeners) listener()
  }

  function review(candidate: VoiceCommandProposal | null, context: string): void {
    const copied = snapshotVoiceCommandProposal(candidate, context)
    inputContext = context
    inputCandidate = copied
    inputCleared = candidate === null
    inputSignature = voiceCommandProposalSignature(copied)
    inputReviewKey = candidate === null ? null : invalidReviewKey(candidate, context)
    if (pending) {
      if (inputSignature !== pending.signature) pending.interrupted = true
      update({ ...snapshot, contextChanged: pending.interrupted })
      return
    }
    if (candidate === null) {
      // A parent clearing its draft is not reconciliation of a sent write.
      if (snapshot.status === 'error' && snapshot.proposal?.contextKey === context) return
      update({ status: 'empty', proposal: null, contextChanged: false, error: null })
      return
    }
    if (inputReviewKey !== null && dismissedInvalid.has(inputReviewKey)) {
      update({ status: 'empty', proposal: null, contextChanged: false, error: null })
      return
    }
    if (!copied) { update({ status: 'invalid', proposal: null, contextChanged: false, error: INVALID }); return }
    const key = keyFor(copied)
    const existing = reviewed.get(key)
    if (existing && existing.signature !== inputSignature) {
      update({ status: 'invalid', proposal: existing.proposal, contextChanged: true, error: REPLACED })
      return
    }
    const accepted = existing?.proposal ?? copied
    if (!existing) reviewed.set(key, { proposal: accepted, signature: inputSignature! })
    if (blockedContexts.has(context)) {
      update({ status: 'error', proposal: accepted, contextChanged: false, error: BLOCKED })
      return
    }
    update({ status: attempts.get(key) ?? 'ready', proposal: accepted, contextChanged: false, error: null })
  }

  // A handler can retire its draft and advance the saved revision before its
  // promise resolves. Never resurrect that old proposal over the current UI.
  function settleVisible(completed: VoiceCommandProposal, status: 'confirmed' | 'stale' | 'error', error: string | null): void {
    if (inputCleared && (status !== 'error' || inputContext !== completed.contextKey)) {
      update({ status: 'empty', proposal: null, contextChanged: false, error: null })
    } else if (!inputCleared && inputSignature !== voiceCommandProposalSignature(completed)) {
      if (inputCandidate) review(inputCandidate, inputContext)
      else if (inputReviewKey !== null && dismissedInvalid.has(inputReviewKey)) update({ status: 'empty', proposal: null, contextChanged: false, error: null })
      else update({ status: 'invalid', proposal: null, contextChanged: false, error: INVALID })
    } else {
      update({ status, proposal: completed, contextChanged: status === 'stale' || inputSignature !== voiceCommandProposalSignature(completed), error })
    }
  }

  function matches(candidate: VoiceCommandProposal | null, context: string): boolean {
    const copied = snapshotVoiceCommandProposal(candidate, context)
    const signature = voiceCommandProposalSignature(copied)
    if (!copied || !snapshot.proposal || signature !== voiceCommandProposalSignature(snapshot.proposal)) return false
    return inputSignature === signature && snapshot.status === 'ready' && !attempts.has(keyFor(copied)) && !blockedContexts.has(context)
  }

  function confirm(candidate: VoiceCommandProposal | null, context: string,
    onConfirm: (reviewed: VoiceCommandProposal) => void | Promise<void>): boolean {
    if (!active || pending || !matches(candidate, context)) return false
    const accepted = snapshot.proposal!
    const signature = voiceCommandProposalSignature(accepted)!
    const key = keyFor(accepted)
    const attempt = { proposal: accepted, signature, interrupted: false }
    pending = attempt
    attempts.set(key, 'pending')
    update({ status: 'pending', proposal: accepted, contextChanged: false, error: null })
    // A synchronous subscriber/context/unmount change must not dispatch a save
    // for a proposal no longer being reviewed at this explicit Confirm event.
    if (!active || pending !== attempt || inputSignature !== signature || attempt.interrupted) {
      pending = null
      attempts.set(key, 'stale')
      settleVisible(accepted, 'stale', null)
      return false
    }
    function rejected(): void {
      if (pending !== attempt) return
      pending = null
      attempts.set(key, 'error')
      blockedContexts.add(accepted.contextKey)
      settleVisible(accepted, 'error', UNKNOWN)
    }
    try {
      Promise.resolve(onConfirm(accepted)).then(() => {
        if (pending !== attempt) return
        pending = null
        const stale = attempt.interrupted || inputSignature !== signature
        attempts.set(key, stale ? 'stale' : 'confirmed')
        settleVisible(accepted, stale ? 'stale' : 'confirmed', null)
      }, rejected)
    } catch { rejected() }
    return true
  }

  function cancel(candidate: VoiceCommandProposal | null, context: string,
    onCancel: (reviewed: VoiceCommandProposal) => void): boolean {
    if (!active || pending || !matches(candidate, context)) return false
    const accepted = snapshot.proposal!
    attempts.set(keyFor(accepted), 'cancelled')
    update({ status: 'cancelled', proposal: accepted, contextChanged: false, error: null })
    try { onCancel(accepted) } catch {
      update({ status: 'cancelled', proposal: accepted, contextChanged: false,
        error: 'The proposal was discarded locally, but the screen could not acknowledge cancellation. No confirmation was requested.' })
    }
    return true
  }

  function dismissInvalid(candidate: VoiceCommandProposal | null, context: string): boolean {
    if (!active || pending || snapshot.status !== 'invalid' || candidate === null || context !== inputContext ||
      inputReviewKey === null || invalidReviewKey(candidate, context) !== inputReviewKey) return false
    dismissedInvalid.add(inputReviewKey)
    update({ status: 'empty', proposal: null, contextChanged: false, error: null })
    return true
  }

  review(proposal, contextKey)
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    review, confirm, cancel, dismissInvalid,
    activate() { active = true },
    deactivate() { active = false; if (pending) pending.interrupted = true },
  }
}
