import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { createExamMediaDevicesController } from '../lib/examMediaDevices'

/** Only enumeration runs automatically. Capture permission remains on Record. */
export function useExamMediaDevices(locked: boolean, permissionRevision: unknown) {
  const [controller] = useState(() => createExamMediaDevicesController())
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot)
  useLayoutEffect(() => { controller.setLocked(locked) }, [controller, locked])
  useEffect(() => { controller.activate(); return () => controller.deactivate() }, [controller])
  useEffect(() => { void controller.refresh() }, [controller, permissionRevision])
  return { ...state, select: controller.select, refresh: controller.refresh }
}
