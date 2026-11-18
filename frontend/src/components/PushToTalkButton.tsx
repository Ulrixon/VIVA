import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { SpeechRecognitionControls } from '../hooks/useSpeechRecognition'
import { createPushToTalkHoldController, isPushToTalkKey } from '../lib/pushToTalkHold'
import './PushToTalkButton.css'

export interface PushToTalkButtonProps {
  /** The parent owns recognition and decides whether/how to use its final words. */
  speech: SpeechRecognitionControls
  disabled?: boolean
  id?: string
  /** Only the button (voice grading): the help and status stay for screen readers; the parent shows the words. */
  compact?: boolean
}

const GESTURE_ERROR = 'Speech capture stopped unexpectedly. Release the button and try again, or keep typing.'

const STATUS_TEXT: Record<SpeechRecognitionControls['status'], string> = {
  unsupported: 'Speech recognition is unavailable in this browser. You can keep typing.',
  idle: 'Ready. Hold the button to dictate.',
  starting: 'Starting speech recognition. Release to cancel if permission is still pending.',
  listening: 'Listening while held. Release to finish, or press Escape to cancel.',
  stopping: 'Finishing the last words. Wait before starting another hold.',
  error: 'Speech recognition needs attention. You can keep typing.',
}

/** Dictation only: no commands, grade edits, saving, or microphone start on render. */
export default function PushToTalkButton({ speech, disabled = false, id, compact = false }: PushToTalkButtonProps) {
  const generatedId = useId()
  const [held, setHeld] = useState(false)
  const [gestureError, setGestureError] = useState<string | null>(null)
  const [hold] = useState(() => createPushToTalkHoldController(setHeld, () => setGestureError(GESTURE_ERROR)))
  const capture = useRef<{ element: HTMLButtonElement; pointerId: number } | null>(null)
  const busy = ['starting', 'listening', 'stopping'].includes(speech.status)
  const unavailable = disabled || !speech.supported || busy

  const releaseCapture = useCallback(() => {
    const current = capture.current
    capture.current = null
    if (!current) return
    try {
      if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId)
    } catch { /* The browser may already have released capture. */ }
  }, [])

  const cancelHold = useCallback(() => {
    hold.cancel()
    releaseCapture()
  }, [hold, releaseCapture])

  useEffect(() => {
    if (disabled || !speech.supported) cancelHold()
  }, [disabled, speech.supported, cancelHold])

  useEffect(() => () => {
    hold.dispose()
    releaseCapture()
  }, [hold, releaseCapture])

  useEffect(() => {
    if (!held) return
    const keyUp = (event: KeyboardEvent) => {
      if ((event.key === ' ' || event.key === 'Enter') && hold.release({ kind: 'keyboard', key: event.key })) {
        event.preventDefault()
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault()
        cancelHold()
      }
    }
    const pointerUp = (event: PointerEvent) => {
      if (hold.release({ kind: 'pointer', pointerId: event.pointerId })) releaseCapture()
    }
    const pointerCancel = (event: PointerEvent) => {
      if (hold.cancel({ kind: 'pointer', pointerId: event.pointerId })) releaseCapture()
    }
    const visibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') cancelHold()
    }
    window.addEventListener('keyup', keyUp, true)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('pointerup', pointerUp, true)
    window.addEventListener('pointercancel', pointerCancel, true)
    window.addEventListener('blur', cancelHold)
    window.addEventListener('pagehide', cancelHold)
    document.addEventListener('visibilitychange', visibilityChange)
    return () => {
      window.removeEventListener('keyup', keyUp, true)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('pointerup', pointerUp, true)
      window.removeEventListener('pointercancel', pointerCancel, true)
      window.removeEventListener('blur', cancelHold)
      window.removeEventListener('pagehide', cancelHold)
      document.removeEventListener('visibilitychange', visibilityChange)
    }
  }, [held, hold, cancelHold, releaseCapture])

  function begin(): boolean {
    return !disabled && speech.supported && !busy && !hold.current()
  }

  function pointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (!event.isPrimary || event.button !== 0 || !begin()) return
    event.preventDefault()
    const element = event.currentTarget
    element.focus({ preventScroll: true })
    try {
      element.setPointerCapture(event.pointerId)
      if (!element.hasPointerCapture(event.pointerId)) throw new Error('Capture unavailable')
    } catch {
      setGestureError('Pointer capture is unavailable. Focus the button and hold Space or Enter, or keep typing.')
      return
    }
    capture.current = { element, pointerId: event.pointerId }
    setGestureError(null)
    if (!hold.begin({ kind: 'pointer', pointerId: event.pointerId }, speech)) releaseCapture()
  }

  function keyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Escape' && hold.current()) {
      event.preventDefault()
      cancelHold()
      return
    }
    if (event.key !== ' ' && event.key !== 'Enter') return
    // Prevent button activation/scroll, but never treat repeats or modified keys as a new hold.
    event.preventDefault()
    if (!isPushToTalkKey({ ...event, isComposing: event.nativeEvent.isComposing }) || !begin()) return
    setGestureError(null)
    hold.begin({ kind: 'keyboard', key: event.key }, speech)
  }

  const hidden = compact ? ' push-to-talk__hidden' : ''
  return (
    <section className={`push-to-talk${compact ? ' push-to-talk--compact' : ''}`} aria-labelledby={`${generatedId}-heading`}>
      <h2 id={`${generatedId}-heading`} className={`push-to-talk__heading${hidden}`}>Dictate words</h2>
      <p id={`${generatedId}-privacy`} className={`push-to-talk__privacy${hidden}`}>
        Your browser may send audio to its speech provider; use only approved content
      </p>
      <button
        id={id ?? `${generatedId}-button`}
        className="push-to-talk__button"
        type="button"
        disabled={!speech.supported}
        aria-disabled={unavailable}
        aria-pressed={held}
        aria-describedby={`${generatedId}-privacy ${generatedId}-instructions ${generatedId}-status`}
        onPointerDown={pointerDown}
        onPointerUp={(event) => {
          if (hold.release({ kind: 'pointer', pointerId: event.pointerId })) releaseCapture()
        }}
        onPointerCancel={(event) => {
          if (hold.cancel({ kind: 'pointer', pointerId: event.pointerId })) releaseCapture()
        }}
        onLostPointerCapture={(event) => {
          if (hold.cancel({ kind: 'pointer', pointerId: event.pointerId })) releaseCapture()
        }}
        onKeyDown={keyDown}
        onKeyUp={(event) => {
          if ((event.key === ' ' || event.key === 'Enter') && hold.release({ kind: 'keyboard', key: event.key })) {
            event.preventDefault()
          }
        }}
        onBlur={cancelHold}
        onContextMenu={(event) => { if (hold.current()) event.preventDefault() }}
      >
        <span aria-hidden="true" className="push-to-talk__indicator" />
        {held ? 'Release to finish' : 'Hold to talk'}
      </button>
      <p id={`${generatedId}-instructions`} className={`push-to-talk__help${hidden}`}>
        Focus the button, then hold Space or Enter. Release to finish. Press Escape to cancel.
        {' '}You can always type comments and enter scores using the keyboard.
      </p>
      <p id={`${generatedId}-status`} className={`push-to-talk__status${hidden}`} role="status" aria-live="polite" aria-atomic="true">
        {disabled ? 'Speech capture is disabled. You can keep typing.' : STATUS_TEXT[speech.status]}
      </p>
      {(gestureError || speech.error) && (
        <p className="push-to-talk__error" role="alert">{gestureError || speech.error}</p>
      )}
      {!compact && <>
        <div className="push-to-talk__words" aria-live="polite" aria-atomic="true">
          <h3 className="push-to-talk__label">Recognized words</h3>
          <p className="push-to-talk__transcript">{speech.transcript || 'No final words yet.'}</p>
        </div>
        <div className="push-to-talk__interim">
          <h3 className="push-to-talk__label">Interim words — not final</h3>
          <p className="push-to-talk__transcript">{speech.interimTranscript || 'No interim words.'}</p>
        </div>
        <p className="push-to-talk__help">Review recognized words before using them. Dictation does not change a score or save grading.</p>
      </>}
    </section>
  )
}
