import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { createExamRecorderController } from '../lib/examRecorder'
import type { ExamRecorderController, ExamRecorderControls } from '../lib/examRecorder'

export type { ExamRecorderControls, ExamRecorderSnapshot, RecordedExamTake, ExamRecorderDeviceSelection } from '../lib/examRecorder'

/** Separate browser-event binding so cleanup/BFCache behavior is testable without a DOM emulator. */
export function attachExamRecorderLifecycle(controller: Pick<ExamRecorderController, 'activate' | 'deactivate'> & Partial<Pick<ExamRecorderController, 'suspend'>>,
  windowTarget: EventTarget, documentTarget: EventTarget & Pick<Document, 'hidden' | 'visibilityState'>): () => void {
  controller.activate()
  const hide = () => controller.deactivate()
  const show = () => { if (!documentTarget.hidden && documentTarget.visibilityState !== 'hidden') controller.activate() }
  const visibility = () => {
    if (documentTarget.hidden || documentTarget.visibilityState === 'hidden') { if (controller.suspend) controller.suspend(); else hide() }
    else show()
  }
  windowTarget.addEventListener('pagehide', hide)
  windowTarget.addEventListener('pageshow', show)
  documentTarget.addEventListener('visibilitychange', visibility)
  if (documentTarget.hidden || documentTarget.visibilityState === 'hidden') visibility()
  return () => {
    windowTarget.removeEventListener('pagehide', hide)
    windowTarget.removeEventListener('pageshow', show)
    documentTarget.removeEventListener('visibilitychange', visibility)
    controller.deactivate()
  }
}

/** Permission is requested only by an explicit start/reRecord control. */
export function useExamRecorder(): ExamRecorderControls {
  const controller = useMemo(() => createExamRecorderController(), [])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot)
  useEffect(() => attachExamRecorderLifecycle(controller, window, document), [controller])
  return useMemo(() => ({ ...snapshot, start: controller.start, stop: controller.stop, reRecord: controller.reRecord,
    discard: controller.discard, cancel: controller.cancel }), [snapshot, controller])
}
