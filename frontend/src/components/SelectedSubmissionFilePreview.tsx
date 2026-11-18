import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createSelectedSubmissionPreview } from '../lib/selectedSubmissionPreview'
import type { SelectedPreviewKind, SelectedPreviewState } from '../lib/selectedSubmissionPreview'

export interface SelectedSubmissionFilePreviewProps {
  file: File
  kind: SelectedPreviewKind
  label: string
}

/** Preview the exact current File, independently of uploading, verification and receipt renders. */
export default function SelectedSubmissionFilePreview({ file, kind, label }: SelectedSubmissionFilePreviewProps) {
  const controller = useMemo(() => createSelectedSubmissionPreview(file, kind), [file, kind])
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot)
  const [mediaFailure, setMediaFailure] = useState<object | null>(null)
  useEffect(() => {
    controller.start()
    return () => controller.dispose()
  }, [controller])
  return <SelectedSubmissionFilePreviewView kind={kind} label={label} fileName={file.name} state={state}
    videoFailed={mediaFailure === controller} onVideoError={() => setMediaFailure(controller)} />
}

export interface SelectedSubmissionFilePreviewViewProps {
  kind: SelectedPreviewKind
  label: string
  fileName: string
  state: SelectedPreviewState
  videoFailed?: boolean
  onVideoError?: () => void
}

export function SelectedSubmissionFilePreviewView({ kind, label, fileName, state, videoFailed = false, onVideoError }: SelectedSubmissionFilePreviewViewProps) {
  const id = useId()
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const element = video.current
    return () => {
      if (!element) return
      try { element.pause(); element.removeAttribute('src'); element.load() } catch { /* Media may already be detached. */ }
    }
  }, [state.url])
  const media = kind === 'video' ? 'video' : 'PDF'
  return <section className="submission-upload__preview" aria-labelledby={id + '-heading'} data-preview-kind={kind}>
    <h4 id={id + '-heading'}>{label}</h4>
    <p className="submission-upload__preview-filename">{fileName}</p>
    {state.status === 'loading' && <p role="status">Preparing selected {media} preview…</p>}
    {state.error && <p role="alert">{state.error}</p>}
    {state.status === 'ready' && state.url && <>
      {kind === 'video' ? <>
        <video key={state.url} ref={video} className="submission-upload__preview-video" src={state.url} controls playsInline preload="metadata"
          aria-label={label} onError={onVideoError}>
          Your browser cannot play this video here. Open or download the selected file below.
        </video>
        {videoFailed && <p role="alert">This browser could not play the selected video. Open or download it to review it before submitting.</p>}
      </> : <>
        <iframe className="submission-upload__preview-pdf" src={state.url} title={label} loading="lazy" referrerPolicy="no-referrer" />
        <p className="submission-upload__preview-help">If the PDF preview does not appear, open or download the selected report below.</p>
      </>}
      <div className="submission-upload__preview-links">
        <a href={state.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open selected {media}</a>
        <a href={state.url} download={fileName}>Download selected {media}</a>
      </div>
    </>}
  </section>
}
