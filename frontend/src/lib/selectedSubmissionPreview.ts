export type SelectedPreviewKind = 'video' | 'report'
export interface SelectedPreviewState {
  readonly status: 'loading' | 'ready' | 'unavailable'
  readonly url: string | null
  readonly error: string | null
}

const INITIAL: SelectedPreviewState = Object.freeze({ status: 'loading', url: null, error: null })
const UNAVAILABLE: SelectedPreviewState = Object.freeze({ status: 'unavailable', url: null,
  error: 'This browser could not prepare the file preview. Your selected file is still available for upload.' })

/** Own exactly one local URL for one selected File. Upload state is deliberately not an input. */
export function createSelectedSubmissionPreview(file: File, kind: SelectedPreviewKind, environment: {
  createObjectURL?: (file: Blob) => string
  revokeObjectURL?: (url: string) => void
} = {}) {
  let state = INITIAL
  let active = false
  const listeners = new Set<() => void>()
  const createURL = environment.createObjectURL ?? ((value: Blob) => URL.createObjectURL(value))
  const revokeURL = environment.revokeObjectURL ?? ((value: string) => URL.revokeObjectURL(value))
  function publish(next: SelectedPreviewState) {
    state = next
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => state,
    getServerSnapshot: () => INITIAL,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    start() {
      if (active) return
      active = true
      const type = typeof file?.type === 'string' ? file.type.split(';', 1)[0].trim().toLowerCase() : ''
      if (typeof File === 'undefined' || !(file instanceof File) || file.size <= 0 ||
          (kind === 'video' ? !['video/mp4', 'video/webm'].includes(type)
            : kind !== 'report' || !(type === 'application/pdf' || (type === '' && /\.pdf$/i.test(file.name))))) {
        publish(UNAVAILABLE); return
      }
      try {
        const url = createURL(file)
        if (typeof url !== 'string' || !url.startsWith('blob:')) { publish(UNAVAILABLE); return }
        publish(Object.freeze({ status: 'ready', url, error: null }))
      } catch { publish(UNAVAILABLE) }
    },
    dispose() {
      if (!active) return
      active = false
      const url = state.url
      publish(INITIAL)
      listeners.clear()
      if (url) { try { revokeURL(url) } catch { /* Removing a preview never removes the selected File. */ } }
    },
  }
}
