import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import recording from '../assets/submission-review/demo-response-a.mp4'

/** Pages may serve a static MP4 without byte ranges. Buffer only this small synthetic review clip. */
export default function ReviewRecording({ children }: { children: (url: string) => ReactNode }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let objectUrl: string | undefined
    async function loadRecording() {
      try {
        const response = await fetch(recording, { signal: controller.signal })
        if (!response.ok) throw new Error('Example recording unavailable')
        const blob = await response.blob()
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void loadRecording()
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [])

  if (failed) return <p role="alert">The example recording could not load. Reload the preview to try again.</p>
  if (!url) return <p role="status">Loading the example recording…</p>
  return children(url)
}
