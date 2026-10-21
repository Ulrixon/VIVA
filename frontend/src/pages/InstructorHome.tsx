import { useEffect, useMemo, useState } from 'react'
import ExamBuilderForm from '../components/ExamBuilderForm'
import type { CoursesState } from '../components/ExamBuilderForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import { COURSES_UNAVAILABLE, loadInstructorCourses } from '../lib/instructorCourses'
import { supabase } from '../lib/supabase'

export default function InstructorHome({ instructorId }: { instructorId: string }) {
  const api = useMemo(() => {
    try {
      const client = createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== instructorId) return null
        return data.session.access_token
      })
      return createExamBuilderApi(client)
    } catch { return null }
  }, [instructorId])

  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ attempt: number; state: CoursesState } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    loadInstructorCourses(supabase, instructorId, controller.signal).then(
      (courses) => setLoaded({ attempt, state: { status: 'ready', courses } }),
      () => { if (!controller.signal.aborted) setLoaded({ attempt, state: { status: 'error', message: COURSES_UNAVAILABLE } }) },
    )
    return () => controller.abort()
  }, [instructorId, attempt])

  // A retry shows loading rather than the previous failure.
  const courses: CoursesState = loaded?.attempt === attempt ? loaded.state : { status: 'loading' }
  return <ExamBuilderForm courses={courses} onRetryCourses={() => setAttempt((value) => value + 1)} api={api} />
}
