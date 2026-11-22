import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import type { CourseOption } from '../lib/examBuilder'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { loadTaCourses } from '../lib/instructorCourses'
import { createInstructorExamSetupApi } from '../lib/instructorExamSetupApi'
import type { SubmissionReviewApi } from '../lib/submissionReview'
import { createSubmissionReviewApi, unavailableSubmissionReviewApi } from '../lib/submissionReviewLiveApi'
import { createSubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import { createSubmissionWorkApi } from '../lib/submissionWorkApi'
import { createSubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'
import { supabase } from '../lib/supabase'
import InstructorSubmissionsPage from './InstructorSubmissionsPage'

type CoursesState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; courses: readonly CourseOption[] }

/**
 * Submission review for TAs: the exams they are assigned to grade, in the
 * courses where they are a TA. The API decides access (GET /exams lists
 * only exam_graders exams for a TA; /ClassSubmissions checks again).
 */
export default function GraderHome({ actorId }: { actorId: string }) {
  const { submissionId } = useParams<{ submissionId: string }>()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ attempt: number; state: CoursesState } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadTaCourses(supabase, actorId, controller.signal).then(
      (courses) => setLoaded({ attempt, state: { status: 'ready', courses } }),
      () => { if (!controller.signal.aborted) setLoaded({ attempt, state: { status: 'error' } }) },
    )
    return () => controller.abort()
  }, [actorId, attempt])
  const courses = useMemo<CoursesState>(() => loaded?.attempt === attempt ? loaded.state : { status: 'loading' }, [loaded, attempt])

  const services = useMemo(() => {
    try {
      const getAccessToken = async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== actorId) return null
        return data.session.access_token
      }
      const baseUrl = import.meta.env.VITE_API_BASE_URL ?? ''
      const client = createAuthenticatedApiClient(baseUrl, getAccessToken)
      return {
        client,
        workspace: createSubmissionWorkspaceApi(client),
        work: { ...createSubmissionWorkApi(client), transcript: createSubmissionTranscriptApi(client) },
        setup: createInstructorExamSetupApi(baseUrl, getAccessToken),
      }
    } catch { return null }
  }, [actorId])
  const reviewApi = useMemo<SubmissionReviewApi>(() => services && courses.status === 'ready'
    ? createSubmissionReviewApi({ client: services.client, setup: services.setup, courses: courses.courses, approval: false })
    : unavailableSubmissionReviewApi(services !== null && courses.status === 'loading'), [services, courses])

  return <>
    {courses.status === 'error' && <div role="alert"><p>Your courses could not be loaded.</p>
      <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry courses</button></div>}
    <InstructorSubmissionsPage actorId={actorId} basePath="/grader/submissions" api={reviewApi}
      workspaceApi={services?.workspace ?? null} workApi={services?.work} submissionId={submissionId} />
  </>
}
