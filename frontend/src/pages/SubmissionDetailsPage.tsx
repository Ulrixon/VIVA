import { useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import SubmissionVideoPlayer from '../components/SubmissionVideoPlayer'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createSubmissionPlaybackApi, isSubmissionId } from '../lib/submissionPlaybackApi'
import type { SubmissionPlaybackLoader } from '../lib/submissionPlaybackApi'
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
  const loadPlayback = useMemo<SubmissionPlaybackLoader | null>(() => {
    try {
      const client = createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== actorId) return null
        return data.session.access_token
      })
      return createSubmissionPlaybackApi(client).load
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
    {id && isSubmissionId(id) && (loadPlayback
      ? <SubmissionVideoPlayer key={`video:${actorId}:${id}`} submissionId={id} loadPlayback={loadPlayback} />
      : <p role="alert">The submission service is not configured. Ask the project maintainer to configure the API connection.</p>)}
    {!id && <p className="submission-details__help">Enter the submission ID supplied by your class submissions list or instructor. Class-list navigation is a separate feature; this page does not invent a submission or grant access.</p>}
  </section>
}

export function SubmissionOpenForm({ initialId = '', disabled = false, onOpen }: {
  initialId?: string; disabled?: boolean; onOpen: (submissionId: string) => void
}) {
  const inputId = useId()
  const [value, setValue] = useState(initialId)
  const [invalid, setInvalid] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    const candidate = value.trim()
    if (!isSubmissionId(candidate)) { setInvalid(true); return }
    setInvalid(false)
    onOpen(candidate)
  }
  return <form className="submission-details__open" onSubmit={submit} noValidate>
    <div><label htmlFor={inputId}>Submission ID</label>
      <input id={inputId} value={value} inputMode="numeric" autoComplete="off" maxLength={19}
        disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${inputId}-error` : undefined}
        onChange={(event) => { setValue(event.target.value); setInvalid(false) }} placeholder="e.g. 21" />
      {invalid && <p id={`${inputId}-error`} role="alert">Enter a positive submission ID, using digits only.</p>}</div>
    <button type="submit" disabled={disabled}>Open submission</button>
  </form>
}
