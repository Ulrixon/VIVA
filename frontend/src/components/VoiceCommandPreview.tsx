import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  createVoiceCommandConfirmationController, isVoiceCommandCancelKey, snapshotVoiceCommandProposal,
  voiceCommandAction, voiceCommandProposalSignature,
} from '../lib/voiceCommandConfirmation'
import type { VoiceCommandConfirmationStatus, VoiceCommandProposal } from '../lib/voiceCommandConfirmation'
import './VoiceCommandPreview.css'

export interface VoiceCommandPreviewProps {
  proposal: VoiceCommandProposal | null
  contextKey: string
  onConfirm: (reviewed: VoiceCommandProposal) => void | Promise<void>
  onCancel: (reviewed: VoiceCommandProposal) => void
  disabled?: boolean
}

const STATUS: Record<VoiceCommandConfirmationStatus, string> = {
  empty: '', invalid: 'Proposal unavailable.', ready: 'Review the exact change before confirming.',
  pending: 'Confirming change… This request has already been dispatched; Cancel or Escape cannot undo it.',
  confirmed: 'Confirmed. This proposal cannot be applied again.',
  cancelled: 'Cancelled. No confirmation was requested.',
  error: 'Confirmation needs verification before another command in this context.',
  stale: 'The proposal or grading context changed. No current target was confirmed by this earlier completion. Check the grade before reviewing a new command.',
}

/** Explicit, non-modal review only. Never parses speech or saves during render. */
export default function VoiceCommandPreview({ proposal, contextKey, onConfirm, onCancel, disabled = false }: VoiceCommandPreviewProps) {
  const id = useId()
  const cancelButton = useRef<HTMLButtonElement>(null)
  const focusedSignature = useRef<string | null>(null)
  const [controller] = useState(() => createVoiceCommandConfirmationController(proposal, contextKey))
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const candidate = snapshotVoiceCommandProposal(proposal, contextKey)
  const signature = voiceCommandProposalSignature(candidate)
  const matches = signature !== null && signature === voiceCommandProposalSignature(snapshot.proposal)
  const actionable = snapshot.status === 'ready' && matches && !disabled
  const cancellable = snapshot.status === 'ready' && matches
  const dismissable = snapshot.status === 'invalid'
  const pending = snapshot.status === 'pending'

  useLayoutEffect(() => {
    controller.activate()
    return () => controller.deactivate()
  }, [controller])

  useLayoutEffect(() => {
    controller.review(proposal, contextKey)
  }, [controller, contextKey, signature, proposal])

  useLayoutEffect(() => {
    if (cancellable && cancelButton.current && signature !== focusedSignature.current) {
      focusedSignature.current = signature
      cancelButton.current.focus({ preventScroll: true })
    }
  }, [cancellable, signature])

  useLayoutEffect(() => {
    function keyDown(event: globalThis.KeyboardEvent): void {
      if (!isVoiceCommandCancelKey(event)) return
      // Dictation's own Escape handler may already preventDefault. Both drafts
      // can still be discarded; neither Escape handler authorizes a save.
      if (controller.cancel(proposal, contextKey, onCancel) || controller.dismissInvalid(proposal, contextKey)) event.preventDefault()
    }
    window.addEventListener('keydown', keyDown)
    return () => window.removeEventListener('keydown', keyDown)
  }, [controller, proposal, contextKey, onCancel])

  function cancel(): boolean {
    return (cancellable && controller.cancel(proposal, contextKey, onCancel)) ||
      (dismissable && controller.dismissInvalid(proposal, contextKey))
  }

  if (snapshot.status === 'empty') return null
  return (
    <section className="voice-command-preview" role="region" aria-labelledby={`${id}-heading`}
      aria-describedby={`${id}-status ${id}-keyboard`} aria-busy={pending}>
      <h2 id={`${id}-heading`}>Review voice command</h2>
      {snapshot.proposal && <>
        <p className="voice-command-preview__action"><bdi>{voiceCommandAction(snapshot.proposal)}</bdi></p>
        <p className="voice-command-preview__limit">Criterion maximum: {snapshot.proposal.maxPoints} points.</p>
      </>}
      <p id={`${id}-status`} className="voice-command-preview__status" role="status" aria-live="polite" aria-atomic="true">{STATUS[snapshot.status]}</p>
      {snapshot.contextChanged && pending && <p className="voice-command-preview__warning">
        A different proposal or grading context arrived. The pending request still concerns only the earlier change shown above; no new proposal can be confirmed here yet.
      </p>}
      {snapshot.status === 'ready' && !matches && <p className="voice-command-preview__warning">The proposal changed. Review its current version before confirming.</p>}
      {snapshot.error && <p className="voice-command-preview__error" role="alert">{snapshot.error}</p>}
      {disabled && snapshot.status === 'ready' && <p className="voice-command-preview__warning">Confirmation is disabled by the grading screen.</p>}
      <div className="voice-command-preview__actions">
        <button ref={cancelButton} type="button" className="voice-command-preview__cancel" disabled={!cancellable && !dismissable} onClick={() => { cancel() }}>{dismissable ? 'Dismiss' : 'Cancel'}</button>
        <button type="button" className="voice-command-preview__confirm" disabled={!actionable}
          onClick={() => { if (actionable) controller.confirm(proposal, contextKey, onConfirm) }}>{pending ? 'Confirming…' : 'Confirm'}</button>
      </div>
      <p id={`${id}-keyboard`} className="voice-command-preview__keyboard">{dismissable
        ? 'Use Dismiss or Escape to close this invalid proposal. No confirmation handler will be called.'
        : 'Only Confirm requests this change. Before confirming, use Cancel or Escape to discard it.'} Your keyboard grading draft stays independent.</p>
    </section>
  )
}
