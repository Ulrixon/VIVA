import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { createSpeechRecognitionController } from '../lib/speechRecognition'
import type { SpeechRecognitionControls } from '../lib/speechRecognition'

export type { SpeechRecognitionControls, SpeechRecognitionSnapshot } from '../lib/speechRecognition'

export function useSpeechRecognition({ lang }: { lang?: string } = {}): SpeechRecognitionControls {
  const controller = useMemo(() => createSpeechRecognitionController({ lang }), [lang])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot)

  useEffect(() => {
    const cancel = () => controller.cancel()
    const visibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') controller.cancel()
    }
    window.addEventListener('blur', cancel)
    window.addEventListener('pagehide', cancel)
    document.addEventListener('visibilitychange', visibilityChange)
    return () => {
      window.removeEventListener('blur', cancel)
      window.removeEventListener('pagehide', cancel)
      document.removeEventListener('visibilitychange', visibilityChange)
      // Cancellation is reusable, not disposal: StrictMode replays effects.
      controller.cancel()
    }
  }, [controller])

  return useMemo(() => ({
    ...snapshot, start: controller.start, stop: controller.stop, cancel: controller.cancel, reset: controller.reset,
  }), [snapshot, controller])
}
