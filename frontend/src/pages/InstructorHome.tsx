import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import ExamBuilderForm from '../components/ExamBuilderForm'
import InstructorExamSetup from '../components/InstructorExamSetup'
import type { CoursesState } from '../components/ExamBuilderForm'
import InstructorExamList from '../components/InstructorExamList'
import { ApiClientError, createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { SavedExam } from '../lib/examBuilder'
import { COURSES_UNAVAILABLE, loadInstructorCourses } from '../lib/instructorCourses'
import { createInstructorExamSetupApi } from '../lib/instructorExamSetupApi'
import type { InstructorExamReference } from '../lib/instructorExamSetupApi'
import { createStudentListApi } from '../lib/studentListApi'
import { supabase } from '../lib/supabase'

type ListView = { name: 'list'; opening: string | null; openError: string | null }
type View = ListView | { name: 'create' } | { name: 'edit'; exam: SavedExam }

const LIST: ListView = { name: 'list', opening: null, openError: null }

export default function InstructorHome({ instructorId }: { instructorId: string }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const [initialSelection] = useState(() => {
    const courseId = searchParams.get('setup_course'), examId = searchParams.get('setup_exam')
    return courseId && examId ? { courseId, examId } : null
  })
  const [recentlySaved, setRecentlySaved] = useState<InstructorExamReference | null>(null)
  const writeOwner = useRef<'content' | 'setup' | null>(null)
  const [contentPending, setContentPending] = useState(false)
  const [setupPending, setSetupPending] = useState(false)
  const [listRevision, setListRevision] = useState(0)
  const [latestSetupRevision, setLatestSetupRevision] = useState<{
    examId: string; expectedRevision: string; updatedAt: string; isPublished: boolean
  } | null>(null)
  const onContentSaving = useCallback((pending: boolean) => {
    if (pending && writeOwner.current !== null) throw new Error('Another exam operation is pending.')
    if (pending) writeOwner.current = 'content'
    else if (writeOwner.current === 'content') writeOwner.current = null
    setContentPending(pending)
  }, [])
  const onSetupBusy = useCallback((pending: boolean) => {
    if (pending && writeOwner.current !== null) throw new Error('Another exam operation is pending.')
    if (pending) writeOwner.current = 'setup'
    else if (writeOwner.current === 'setup') writeOwner.current = null
    setSetupPending(pending)
  }, [])
  const onSettingsSaved = useCallback((event: NonNullable<typeof latestSetupRevision>) => {
    setLatestSetupRevision(event)
    setListRevision((value) => value + 1)
  }, [])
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
    setListRevision((value) => value + 1)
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
  const onRetryCourses = () => setAttempt((value) => value + 1)
  const [view, setView] = useState<View>(LIST)
  const api = services?.builder ?? null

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

  return <>
    {view.name === 'list' ? <fieldset disabled={contentPending || setupPending} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <InstructorExamList key={listRevision} courses={courses} onRetryCourses={onRetryCourses} api={api}
      opening={view.opening} openError={view.openError}
      onCreate={() => { if (!writeOwner.current) setView({ name: 'create' }) }}
      onOpen={(examId) => { if (!writeOwner.current) setView({ ...LIST, opening: examId }) }} />
    </fieldset> : <ExamBuilderForm key={view.name === 'edit' ? `edit-${view.exam.exam_id}` : 'create'}
      courses={courses} onRetryCourses={onRetryCourses} api={api}
      exam={view.name === 'edit' ? view.exam : undefined}
      disabled={setupPending} onSavingChange={onContentSaving} latestSetupRevision={latestSetupRevision}
      onSaved={onSaved} onDone={() => { if (!writeOwner.current) setView(LIST) }} />}
    <InstructorExamSetup courses={courses} api={services?.setup ?? null} rosterApi={services?.roster ?? null}
      initialSelection={initialSelection} recentlySaved={recentlySaved} onOpened={onOpened}
      externalBusy={contentPending || opening !== null} onBusyChange={onSetupBusy} onSettingsSaved={onSettingsSaved} />
  </>
}
