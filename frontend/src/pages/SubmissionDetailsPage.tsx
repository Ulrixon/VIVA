import { useMemo, useRef } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import SubmissionTranscriptPanel from '../components/SubmissionTranscriptPanel'
import SubmissionVideoPlayer from '../components/SubmissionVideoPlayer'
import type { SubmissionVideoPlayerHandle } from '../components/SubmissionVideoPlayer'
import SubmissionOpenForm from '../components/SubmissionOpenForm'
export { default as SubmissionOpenForm } from '../components/SubmissionOpenForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createSubmissionPlaybackApi, isSubmissionId } from '../lib/submissionPlaybackApi'
import type { SubmissionPlaybackLoader } from '../lib/submissionPlaybackApi'
import { createSubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import type { SubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import { supabase } from '../lib/supabase'
import './SubmissionDetailsPage.css'

interface SubmissionDetailsPageProps {
  actorId: string
  submissionId?: string
  basePath: '/instructor/submissions' | '/grader/submissions'
  disabled?: boolean
}

/** Authenticated readers share this view; course/submission access is enforced by the API. */
export default function SubmissionDetailsPage({ actorId, submissionId, basePath, disabled = false }: SubmissionDetailsPageProps) {
  const params = useParams<{ submissionId: string }>()
  const id = submissionId ?? params.submissionId
  const navigate = useNavigate()
  const player = useRef<SubmissionVideoPlayerHandle>(null)
  const services = useMemo<{ loadPlayback: SubmissionPlaybackLoader; transcript: SubmissionTranscriptApi } | null>(() => {
    try {
      const client = createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== actorId) return null
        return data.session.access_token
      })
      return { loadPlayback: createSubmissionPlaybackApi(client).load, transcript: createSubmissionTranscriptApi(client) }
    } catch { return null }
  }, [actorId])

  return <section className="submission-details" aria-labelledby="submission-details-title">
    <header className="submission-details__heading">
      <div><p className="submission-details__eyebrow">Submission review</p>
        <h1 id="submission-details-title">{id ? 'Submission video' : 'Open a submission'}</h1></div>
      {id && <Link to={basePath} aria-disabled={disabled || undefined}
        onClick={(event) => { if (disabled) event.preventDefault() }}>Choose another submission</Link>}
    </header>
    <p className="submission-details__intro">Review a student’s response using the video controls. Viewing access is checked with your current account each time a link is requested.</p>
    <SubmissionOpenForm key={`open:${actorId}:${id ?? ''}`} initialId={id ?? ''} disabled={disabled}
      onOpen={(value) => navigate(`${basePath}/${value}`)} />
    {id !== undefined && !isSubmissionId(id) && <p role="alert">This submission ID is invalid. Enter a positive numeric ID to open a submission.</p>}
    {id && isSubmissionId(id) && (services
      ? <>
        <SubmissionVideoPlayer key={`video:${actorId}:${id}`} ref={player} submissionId={id} loadPlayback={services.loadPlayback} />
        <SubmissionTranscriptPanel key={`transcript:${actorId}:${id}`} submissionId={id} api={services.transcript}
          onSeek={(seconds) => player.current?.seekTo(seconds)} />
      </>
      : <p role="alert">The submission service is not configured. Ask the project maintainer to configure the API connection.</p>)}
    {!id && <p className="submission-details__help">Enter the submission ID supplied by your class submissions list or instructor. Class-list navigation is a separate feature; this page does not invent a submission or grant access.</p>}
  </section>
}
