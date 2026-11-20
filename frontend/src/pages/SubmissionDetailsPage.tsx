import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import GradingWorkspace from '../components/GradingWorkspace'
import SubmissionOpenForm from '../components/SubmissionOpenForm'
export { default as SubmissionOpenForm } from '../components/SubmissionOpenForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { isSubmissionId } from '../lib/submissionPlaybackApi'
import { createSubmissionWorkApi } from '../lib/submissionWorkApi'
import { createSubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'
import { createSubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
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
  const services = useMemo(() => {
    try {
      const client = createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== actorId) return null
        return data.session.access_token
      })
      return { work: { ...createSubmissionWorkApi(client), transcript: createSubmissionTranscriptApi(client) }, workspace: createSubmissionWorkspaceApi(client) }
    } catch { return null }
  }, [actorId])

  return <section className="submission-details" aria-labelledby="submission-details-title">
    <header className="submission-details__heading">
      <div><p className="submission-details__eyebrow">Submission review</p>
        <h1 id="submission-details-title">{id ? 'Grading workspace' : 'Open a submission'}</h1></div>
      {id && <Link to={basePath} aria-disabled={disabled || undefined}
        onClick={(event) => { if (disabled) event.preventDefault() }}>Choose another submission</Link>}
    </header>
    <p className="submission-details__intro">Keep rubric definitions beside the recording and transcript as you review evidence.</p>
    {!id && <SubmissionOpenForm key={`open:${actorId}`} disabled={disabled}
      onOpen={(value) => navigate(`${basePath}/${value}`)} />}
    {id !== undefined && !isSubmissionId(id) && <p role="alert">This submission ID is invalid. Enter a positive numeric ID to open a submission.</p>}
    {id && isSubmissionId(id) && (services
      ? <GradingWorkspace key={`workspace:${actorId}:${id}`} actorId={actorId} submissionId={id} workspaceApi={services.workspace} reviewApi={services.work} />
      : <p role="alert">The submission service is not configured. Ask the project maintainer to configure the API connection.</p>)}
    {!id && <p className="submission-details__help">Enter the submission ID supplied by your class submissions list or instructor. Class-list navigation is a separate feature; this page does not invent a submission or grant access.</p>}
  </section>
}
