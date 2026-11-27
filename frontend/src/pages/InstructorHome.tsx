import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router'
import ExamBuilderForm from '../components/ExamBuilderForm'
import InstructorExamSetup from '../components/InstructorExamSetup'
import type { CoursesState } from '../components/ExamBuilderForm'
import InstructorExamList from '../components/InstructorExamList'
import { createAdministrationApi } from '../lib/administration'
import { ApiClientError, createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { SavedExam } from '../lib/examBuilder'
import { COURSES_UNAVAILABLE, loadInstructorCourses } from '../lib/instructorCourses'
import { createInstructorExamSetupApi } from '../lib/instructorExamSetupApi'
import type { InstructorExamReference, SavedExamReference } from '../lib/instructorExamSetupApi'
import type { InstructorSettingsRevision } from '../lib/instructorExamSetupState'
import { createStudentListApi } from '../lib/studentListApi'
import type { SubmissionReviewApi } from '../lib/submissionReview'
import { createExamStatisticsApi } from '../lib/examStatistics'
import { createSubmissionReviewApi, unavailableSubmissionReviewApi } from '../lib/submissionReviewLiveApi'
import { createSubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'
import { createSubmissionWorkApi } from '../lib/submissionWorkApi'
import { createSubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import { supabase } from '../lib/supabase'

type ListView = { name: 'list'; opening: string | null; openError: string | null; courseId?: string }
type View = ListView | { name: 'create' } | { name: 'edit'; exam: SavedExam }

const LIST: ListView = { name: 'list', opening: null, openError: null }
const InstructorSubmissionsPage = lazy(() => import('./InstructorSubmissionsPage'))
const InstructorCoursesPage = lazy(() => import('./InstructorCoursesPage'))
const InstructorDashboardPage = lazy(() => import('./InstructorDashboardPage'))

export default function InstructorHome({ instructorId, onBusyChange }: { instructorId: string; onBusyChange?: (busy: boolean) => void }) {
  const pathname = useLocation().pathname.replace(/\/$/, '')
  const rosterPage = pathname === '/instructor/students'
  const coursesPage = pathname === '/instructor/courses'
  const dashboardPage = pathname === '/instructor/dashboard'
  const submissionMatch = /^\/instructor\/submissions(?:\/([^/]+))?$/.exec(pathname)
  const submissionPage = submissionMatch !== null
  const [searchParams, setSearchParams] = useSearchParams()
  const [initialSelection] = useState(() => {
    const courseId = searchParams.get('setup_course'), examId = searchParams.get('setup_exam')
    return courseId && examId ? { courseId, examId } : null
  })
  const [recentlySaved, setRecentlySaved] = useState<SavedExamReference | null>(null)
  const [boundExam, setBoundExam] = useState<InstructorExamReference | null>(null)
  const [settingsEpoch, setSettingsEpoch] = useState(0)
  const writeOwner = useRef<'content' | 'setup' | null>(null)
  const [contentPending, setContentPending] = useState(false)
  const [setupPending, setSetupPending] = useState(false)
  const [listRevision, setListRevision] = useState(0)
  const [latestSetupRevision, setLatestSetupRevision] = useState<InstructorSettingsRevision | null>(null)
  const onContentSaving = useCallback((pending: boolean) => {
    if (pending && writeOwner.current !== null) throw new Error('Another exam operation is pending.')
    if (pending) writeOwner.current = 'content'
    else if (writeOwner.current === 'content') writeOwner.current = null
    setContentPending(pending)
    onBusyChange?.(writeOwner.current !== null)
  }, [onBusyChange])
  const onSetupBusy = useCallback((pending: boolean) => {
    if (pending && writeOwner.current !== null) throw new Error('Another exam operation is pending.')
    if (pending) writeOwner.current = 'setup'
    else if (writeOwner.current === 'setup') writeOwner.current = null
    setSetupPending(pending)
    onBusyChange?.(writeOwner.current !== null)
  }, [onBusyChange])
  useEffect(() => () => onBusyChange?.(false), [onBusyChange])
  const onSettingsRevision = useCallback((event: NonNullable<typeof latestSetupRevision>) => {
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
      const client = createAuthenticatedApiClient(baseUrl, getAccessToken)
      return {
        client,
        workspace: createSubmissionWorkspaceApi(client),
        work: { ...createSubmissionWorkApi(client), transcript: createSubmissionTranscriptApi(client) },
        statistics: createExamStatisticsApi(client),
        builder: createExamBuilderApi(client),
        setup: createInstructorExamSetupApi(baseUrl, getAccessToken),
        roster: createStudentListApi(baseUrl, getAccessToken),
        administration: createAdministrationApi(client),
      }
    } catch { return null }
  }, [instructorId])
  const onSaved = useCallback((exam: Pick<SavedExam, 'exam_id' | 'course_id' | 'title' | 'updated_at'>) => {
    const reference = { examId: exam.exam_id, courseId: exam.course_id, title: exam.title, updatedAt: exam.updated_at }
    setBoundExam(reference)
    setRecentlySaved(reference)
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
  const courses = useMemo<CoursesState>(() => loaded?.attempt === attempt ? loaded.state : { status: 'loading' }, [loaded, attempt])
  const reviewApi = useMemo<SubmissionReviewApi>(() => services && courses.status === 'ready'
    ? createSubmissionReviewApi({ client: services.client, setup: services.setup, courses: courses.courses })
    : unavailableSubmissionReviewApi(services !== null && courses.status === 'loading'), [services, courses])
  const onRetryCourses = () => setAttempt((value) => value + 1)
  const [view, setView] = useState<View>(() => !rosterPage && initialSelection
    ? { ...LIST, opening: initialSelection.examId, courseId: initialSelection.courseId } : LIST)
  const api = services?.builder ?? null

  // Opening an exam reads the saved version, so edits start from what the server stores.
  const opening = view.name === 'list' ? view.opening : null
  const requestedCourse = view.name === 'list' ? view.courseId : undefined
  useEffect(() => {
    if (!opening || !api || courses.status !== 'ready') return
    const controller = new AbortController()
    api.read(opening, controller.signal).then(
      (exam) => {
        if (controller.signal.aborted) return
        if (!courses.courses.some((course) => course.id === exam.course_id) || (requestedCourse && requestedCourse !== exam.course_id)) {
          setView({ ...LIST, openError: 'The requested exam is unavailable in this course.' }); return
        }
        setBoundExam({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title })
        setRecentlySaved(null)
        setSettingsEpoch((value) => value + 1)
        setView({ name: 'edit', exam })
      },
      (failure) => {
        if (controller.signal.aborted) return
        setView({ ...LIST, openError: failure instanceof ApiClientError ? failure.message : 'The exam could not be loaded. Try again later.' })
      },
    )
    return () => controller.abort()
  }, [opening, api, courses, requestedCourse])

  function startNew() {
    if (writeOwner.current) throw new Error('An exam operation is still pending.')
    setBoundExam(null); setRecentlySaved(null); setLatestSetupRevision(null)
    setSettingsEpoch((value) => value + 1)
    setSearchParams((previous) => { const next = new URLSearchParams(previous); next.delete('setup_course'); next.delete('setup_exam'); return next }, { replace: true })
    setView({ name: 'create' })
  }
  function backToExams() {
    if (writeOwner.current) return
    setSearchParams((previous) => { const next = new URLSearchParams(previous); next.delete('setup_course'); next.delete('setup_exam'); return next }, { replace: true })
    setView(LIST)
  }
  if (pathname !== '/instructor' && !rosterPage && !submissionPage && !coursesPage && !dashboardPage) return <Navigate to="/instructor" replace />

  const settings = <InstructorExamSetup key={`settings-${settingsEpoch}`} mode="settings" targetExam={boundExam}
    courses={courses} api={services?.setup ?? null} rosterApi={null}
    recentlySaved={recentlySaved} onOpened={onOpened} externalBusy={contentPending}
    onBusyChange={onSetupBusy} onSettingsRevision={onSettingsRevision} />

  return <>
    {submissionPage && <Suspense fallback={<p role="status">Loading submission review…</p>}>
      <InstructorSubmissionsPage actorId={instructorId} api={reviewApi}
        workspaceApi={services?.workspace ?? null} workApi={services?.work}
        submissionId={submissionMatch[1]} disabled={contentPending || setupPending} /></Suspense>}
    {coursesPage && <Suspense fallback={<p role="status">Loading courses…</p>}>
      <InstructorCoursesPage courses={courses} api={services?.administration ?? null}
        onRetryCourses={onRetryCourses} onCourseCreated={onRetryCourses} /></Suspense>}
    {dashboardPage && <Suspense fallback={<p role="status">Loading the class dashboard…</p>}>
      <InstructorDashboardPage exams={reviewApi} statistics={services?.statistics ?? null} /></Suspense>}
    <div hidden={rosterPage || submissionPage || coursesPage || dashboardPage}>
    {view.name === 'list' ? <fieldset disabled={contentPending || setupPending} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <InstructorExamList key={listRevision} courses={courses} onRetryCourses={onRetryCourses} api={api}
      opening={view.opening} openError={view.openError}
      onCreate={() => { if (!writeOwner.current) startNew() }}
      onOpen={(examId) => { if (!writeOwner.current) setView({ ...LIST, opening: examId }) }} />
    </fieldset> : <ExamBuilderForm key={view.name === 'edit' ? `edit-${view.exam.exam_id}` : 'create'}
      courses={courses} onRetryCourses={onRetryCourses} api={api}
      exam={view.name === 'edit' ? view.exam : undefined}
      disabled={setupPending} onSavingChange={onContentSaving} latestSetupRevision={latestSetupRevision}
      setup={settings} onStartNew={startNew} onSaved={onSaved} onDone={backToExams} />}
    </div>
    <div hidden={!rosterPage}>
      <h1 className="text-2xl font-semibold">Student List Upload</h1>
      <p className="mt-2 text-slate-600">Choose an exam to manage its student roster. Imports add eligible students; they do not remove existing students.</p>
      {courses.status === 'error' && <button type="button" onClick={onRetryCourses}>Retry courses</button>}
    <InstructorExamSetup mode="roster" courses={courses} api={services?.setup ?? null} rosterApi={services?.roster ?? null}
      initialSelection={rosterPage ? initialSelection : null} onOpened={onOpened}
      externalBusy={contentPending || opening !== null} onBusyChange={onSetupBusy} onSettingsRevision={onSettingsRevision} />
    </div>
  </>
}
