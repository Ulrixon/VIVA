import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { createRecordingTranscriptController } from '../lib/recordingTranscript'
import type { RecordingTranscriptController, RecordingTranscriptControls } from '../lib/recordingTranscript'

export type { RecordingTranscriptControls, RecordingTranscriptSnapshot } from '../lib/recordingTranscript'

/** Hidden/leaving cancels immediately; BFCache restore can be used again without auto-start. */
export function attachRecordingTranscriptLifecycle(controller: Pick<RecordingTranscriptController, 'activate' | 'deactivate'> & Partial<Pick<RecordingTranscriptController, 'suspend'>>,
  windowTarget: EventTarget, documentTarget: EventTarget & Pick<Document, 'hidden' | 'visibilityState'>): () => void {
  const hide = () => controller.deactivate()
  const show = () => { if (!documentTarget.hidden && documentTarget.visibilityState !== 'hidden') controller.activate() }
  const visibility = () => {
    if (documentTarget.hidden || documentTarget.visibilityState === 'hidden') { if (controller.suspend) controller.suspend(); else hide() }
    else show()
  }
  windowTarget.addEventListener('pagehide', hide)
  windowTarget.addEventListener('pageshow', show)
  documentTarget.addEventListener('visibilitychange', visibility)
  if (documentTarget.hidden || documentTarget.visibilityState === 'hidden') visibility(); else show()
  return () => {
    windowTarget.removeEventListener('pagehide', hide)
    windowTarget.removeEventListener('pageshow', show)
    documentTarget.removeEventListener('visibilitychange', visibility)
    controller.deactivate()
  }
}

/** contextKey includes actor, exam/question/mode and the current take generation. */
export function useRecordingTranscript({ contextKey, lang }: { contextKey: string; lang?: string }): RecordingTranscriptControls {
  const controller = useMemo(() => createRecordingTranscriptController({ lang,
    // A missing take identity must not share speech with an anonymous context.
    ...(contextKey.trim() ? {} : { environment: null }),
  }), [contextKey, lang])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot)
  // Layout cleanup retires old-take callbacks before the next take can publish.
  useLayoutEffect(() => attachRecordingTranscriptLifecycle(controller, window, document), [controller])
  return useMemo(() => ({ ...snapshot, start: controller.start, stop: controller.stop,
    cancel: controller.cancel, reset: controller.reset }), [snapshot, controller])
}
