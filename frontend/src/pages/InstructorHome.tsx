import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import ExamBuilderForm from '../components/ExamBuilderForm'
import InstructorExamSetup from '../components/InstructorExamSetup'
import type { CoursesState } from '../components/ExamBuilderForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import { COURSES_UNAVAILABLE, loadInstructorCourses } from '../lib/instructorCourses'
import { createInstructorExamSetupApi } from '../lib/instructorExamSetupApi'
import type { InstructorExamReference } from '../lib/instructorExamSetupApi'
import { createStudentListApi } from '../lib/studentListApi'
import { supabase } from '../lib/supabase'

export default function InstructorHome({ instructorId }: { instructorId: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [initialSelection] = useState(() => {
    const courseId = searchParams.get('setup_course'), examId = searchParams.get('setup_exam')
    return courseId && examId ? { courseId, examId } : null
  })
  const [recentlySaved, setRecentlySaved] = useState<InstructorExamReference | null>(null)
  const services = useMemo(() => {
    try {
      const getAccessToken = async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== instructorId) return null
        return data.session.access_token
      }
      const baseUrl = import.meta.env.VITE_API_BASE_URL ?? ''
      return {
        builder: createExamBuilderApi(createAuthenticatedApiClient(baseUrl, getAccessToken)),
        setup: createInstructorExamSetupApi(baseUrl, getAccessToken),
        roster: createStudentListApi(baseUrl, getAccessToken),
      }
    } catch { return null }
  }, [instructorId])
  const onSaved = useCallback((exam: { exam_id: string; course_id: string; title: string }) => {
    setRecentlySaved({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title })
  }, [])
  const onOpened = useCallback((exam: InstructorExamReference) => {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      next.set('setup_course', exam.courseId); next.set('setup_exam', exam.examId)
      return next
    }, { replace: true })
  }, [setSearchParams])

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
  return <>
    <ExamBuilderForm courses={courses} onRetryCourses={() => setAttempt((value) => value + 1)} api={services?.builder ?? null} onSaved={onSaved} />
    <InstructorExamSetup courses={courses} api={services?.setup ?? null} rosterApi={services?.roster ?? null}
      initialSelection={initialSelection} recentlySaved={recentlySaved} onOpened={onOpened} />
  </>
}
