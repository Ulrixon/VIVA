import { useEffect, useMemo, useState } from 'react'
import ExamBuilderForm from '../components/ExamBuilderForm'
import type { CoursesState } from '../components/ExamBuilderForm'
import InstructorExamList from '../components/InstructorExamList'
import { ApiClientError, createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { SavedExam } from '../lib/examBuilder'
import { COURSES_UNAVAILABLE, loadInstructorCourses } from '../lib/instructorCourses'
import { supabase } from '../lib/supabase'

type ListView = { name: 'list'; opening: string | null; openError: string | null }
type View = ListView | { name: 'create' } | { name: 'edit'; exam: SavedExam }

const LIST: ListView = { name: 'list', opening: null, openError: null }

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
  const onRetryCourses = () => setAttempt((value) => value + 1)
  const [view, setView] = useState<View>(LIST)

  // Opening an exam reads the saved version, so edits start from what the server stores.
  const opening = view.name === 'list' ? view.opening : null
  useEffect(() => {
    if (!opening || !api) return
    const controller = new AbortController()
    api.read(opening, controller.signal).then(
      (exam) => setView({ name: 'edit', exam }),
      (failure) => {
        if (controller.signal.aborted) return
        setView({ ...LIST, openError: failure instanceof ApiClientError ? failure.message : 'The exam could not be loaded. Try again later.' })
      },
    )
    return () => controller.abort()
  }, [opening, api])

  if (view.name === 'list') {
    return <InstructorExamList courses={courses} onRetryCourses={onRetryCourses} api={api}
      opening={view.opening} openError={view.openError}
      onCreate={() => setView({ name: 'create' })} onOpen={(examId) => setView({ ...LIST, opening: examId })} />
  }
  return <ExamBuilderForm key={view.name === 'edit' ? `edit-${view.exam.exam_id}` : 'create'}
    courses={courses} onRetryCourses={onRetryCourses} api={api}
    exam={view.name === 'edit' ? view.exam : undefined} onDone={() => setView(LIST)} />
}
