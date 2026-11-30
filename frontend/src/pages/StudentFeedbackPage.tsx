import { formatTranscriptTime } from '../lib/submissionTranscriptApi'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import SubmissionVideoPlayer from '../components/SubmissionVideoPlayer'
import type { SubmissionVideoPlayerHandle } from '../components/SubmissionVideoPlayer'
import { ApiClientError } from '../lib/authenticatedApiClient'
import type { FeedbackReader, StudentFeedback } from '../lib/studentFeedback'
import { PlaybackApiError } from '../lib/submissionPlaybackApi'
import { displayPoints } from '../lib/gradingScores'
import { revealRecording } from '../lib/revealRecording'
import './StudentFeedbackPage.css'

export default function StudentFeedbackPage({ studentId, examId, read }: { studentId: string; examId: string; read: FeedbackReader | null }) {
  return <FeedbackSession key={studentId + '/' + examId} examId={examId} read={read} />
}

function FeedbackSession({ examId, read }: { examId: string; read: FeedbackReader | null }) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<StudentFeedback | string | null>(null)
  const initial = useRef<StudentFeedback | null>(null)
  const player = useRef<SubmissionVideoPlayerHandle>(null)
  const recording = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!read) return
    const controller = new AbortController()
    read(examId, controller.signal).then(data => { if (!controller.signal.aborted) { initial.current = data; setResult(data) } },
      () => { if (!controller.signal.aborted) setResult('Your feedback could not be opened. Check your connection or return to My Exams.') })
    return () => controller.abort()
  }, [examId, read, attempt])
  const playback = useCallback(async (id: string, signal?: AbortSignal) => {
    if (initial.current?.state === 'approved' && initial.current.playback.submissionId === id) {
      const snapshot = initial.current; initial.current = null; return snapshot.playback
    }
    try {
      const refreshed = await read!(examId, signal)
      signal?.throwIfAborted()
      if (refreshed.state !== 'approved' || refreshed.playback.submissionId !== id) {
        setResult(refreshed.state === 'pending' ? refreshed : 'Your submission has changed. Reopen feedback from My Exams.')
        throw new PlaybackApiError(403, 'forbidden', 'This feedback is unavailable.')
      }
      return refreshed.playback
    } catch (error) {
      if (!signal?.aborted && error instanceof ApiClientError && [401, 403, 404].includes(error.status)) {
        setResult('Feedback is unavailable for this account. Return to My Exams.')
        throw new PlaybackApiError(error.status, 'forbidden', 'Feedback is unavailable.')
      }
      throw error
    }
  }, [read, examId])
  return <section className="student-feedback"><Link className="student-feedback__back" to="/student">← My Exams</Link>
    <h1>Exam feedback</h1>
    {typeof result === 'object' && result && <h2>{result.title}</h2>}
    {!read || typeof result === 'string' ? <div role="alert"><p>{typeof result === 'string' ? result : 'The feedback service is unavailable.'}</p>
      {read && <button onClick={() => { setResult(null); setAttempt(n => n + 1) }}>Retry feedback</button>}</div>
      : !result ? <p role="status">Loading your feedback…</p>
      : result.state === 'pending' ? <div role="status"><h3>Grading in progress</h3><p>Your scores and comments will appear after your instructor approves them.</p></div>
      : <div className="student-feedback__layout"><div className="student-feedback__criteria"><h3>Approved feedback</h3>
        {result.criteria.length === 0 && <p>No criterion feedback is available.</p>}
        {result.criteria.map(c => <article key={c.id}><div className="student-feedback__score"><h4>{c.name}</h4>
          <strong>{displayPoints(c.score)} / {displayPoints(c.maxPoints)}</strong></div>{c.comment && <p>{c.comment}</p>}
          {c.startMs !== null && result.playback.video && <button type="button" aria-label={`Jump to evidence for ${c.name} at ${formatTranscriptTime(c.startMs)}`}
            onClick={() => { player.current?.seekTo(c.startMs! / 1000); revealRecording(recording.current) }}>Jump to {formatTranscriptTime(c.startMs)}</button>}</article>)}</div>
        <div ref={recording} className="student-feedback__recording"><h3>Your recording</h3>{result.playback.video ? <SubmissionVideoPlayer ref={player} submissionId={result.playback.submissionId}
          loadPlayback={playback} title="Your exam recording" /> : <p>Your recording is unavailable.</p>}</div></div>}
  </section>
}
