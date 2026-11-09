import { useId } from 'react'
import type { WorkspaceTranscript } from '../lib/submissionWorkspaceApi'

interface GradingTranscriptPanelProps {
  transcript: WorkspaceTranscript | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

function timestamp(milliseconds: number): string {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000)
  const minutes = Math.floor(seconds / 60), remaining = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`
}
const SPEAKERS = { student: 'Student', examiner: 'Examiner', unknown: 'Unknown speaker' } as const

/** Read-only transcript display; synchronization and seeking belong to later tasks. */
export default function GradingTranscriptPanel({ transcript, loading = false, error = null, onRetry }: GradingTranscriptPanelProps) {
  const id = useId()
  const segments = transcript?.segments ?? []
  return <section className="grading-workspace__transcript-panel" aria-labelledby={`${id}-transcript-heading`}>
    <header className="grading-workspace__panel-heading"><div><h2 id={`${id}-transcript-heading`}>Transcript</h2>
      <p className="grading-workspace__panel-count">{segments.length} {segments.length === 1 ? 'segment' : 'segments'}</p></div>
      {onRetry && <button type="button" className="grading-workspace__reload" disabled={loading} onClick={onRetry}>Refresh transcript</button>}
    </header>
    <div className="grading-workspace__transcript-scroll" role="region" aria-label="Transcript segments" tabIndex={0} aria-busy={loading || undefined}>
      {loading && <p className="grading-workspace__panel-status" role="status">Loading transcript…</p>}
      {error && <p className="grading-workspace__panel-error" role="alert">{error}</p>}
      {!loading && !error && (!transcript || transcript.status === 'unavailable') &&
        <p className="grading-workspace__panel-status">A transcript is not available for this submission.</p>}
      {!loading && !error && transcript?.status === 'pending' &&
        <p className="grading-workspace__panel-status" role="status">Waiting for transcription. Refresh to check for updates.</p>}
      {!loading && !error && transcript?.status === 'processing' &&
        <p className="grading-workspace__panel-status" role="status">Transcript processing. Refresh to check for updates.</p>}
      {!loading && !error && transcript?.status === 'failed' &&
        <p className="grading-workspace__panel-error" role="alert">Transcription failed. Refresh to check for updated results.</p>}
      {!loading && !error && transcript?.status === 'ready' && segments.length === 0 &&
        <p className="grading-workspace__panel-status">No transcript segments are available.</p>}
      {segments.map((segment) => <article key={segment.segmentId} className={`grading-workspace__segment grading-workspace__segment--${segment.speaker}`}>
        <header className="grading-workspace__segment-heading"><span className="grading-workspace__speaker">{SPEAKERS[segment.speaker]}</span>
          <span className="grading-workspace__timestamp">{timestamp(segment.startMs)}–{timestamp(segment.endMs)}</span></header>
        <p className="grading-workspace__segment-text">{segment.text}</p>
      </article>)}
    </div>
  </section>
}
