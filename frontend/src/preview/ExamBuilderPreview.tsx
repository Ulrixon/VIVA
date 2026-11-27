import { useEffect, useMemo, useRef, useState } from 'react'
import AppShell from '../components/AppShell'
import ExamBuilderForm from '../components/ExamBuilderForm'
import InstructorExamList from '../components/InstructorExamList'
import InstructorExamSetup from '../components/InstructorExamSetup'
import type { InstructorExamReference, SavedExamReference } from '../lib/instructorExamSetupApi'
import type { ExamSetupRevision } from '../lib/examBuilderSetupRevision'
import type { CoursesState } from '../components/ExamBuilderForm'
import { ApiClientError, createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { CreateExamPayload, SavedExam, UpdateExamPayload } from '../lib/examBuilder'
import { examBuilderMockResponse, examBuilderMockUpdateResponse, mockSavedExam, MOCK_API_ORIGIN } from './examBuilderMockApi'
import { createInstructorExamSetupMock } from './instructorExamSetupMock'
import type { SetupSaveOutcome, SetupImportOutcome } from './instructorExamSetupMock'
import type { ExamBuilderMockOutcome } from './examBuilderMockApi'
import './ExamBuilderPreview.css'

const SYNTHETIC_COURSES = [
  { id: '2', label: 'CS 4520 – Synthetic Data Structures (Fall 2026, section 001)' },
  { id: '9007199254740993', label: 'BIO 3250 – Synthetic Human Physiology (Fall 2026, section 002)' },
]
type CourseScenario = 'ready' | 'loading' | 'error' | 'empty'
type MockRequest = { method: string; body: CreateExamPayload | UpdateExamPayload }
type Editor = { name: 'create' } | { name: 'edit'; exam: SavedExam }
type Screen = 'exams' | 'students'

function coursesFor(scenario: CourseScenario): CoursesState {
  if (scenario === 'loading') return { status: 'loading' }
  if (scenario === 'error') return { status: 'error', message: 'Your courses could not be loaded. Try again.' }
  return { status: 'ready', courses: scenario === 'empty' ? [] : SYNTHETIC_COURSES }
}

function createPreviewServices() {
  const setup = createInstructorExamSetupMock()
  const exams = new Map<string, { exam: SavedExam; version: number }>()
  for (const seed of [
    { id: 41, course: '2', title: 'Synthetic saved exam — configure settings and roster' },
    { id: 43, course: '9007199254740993', title: 'Synthetic exam in another course' },
  ]) {
    const payload: CreateExamPayload = { course_id: seed.course, title: seed.title, instructions: null,
      questions: [{ question_number: 1, prompt: 'Explain a synthetic concept.', sample_answer: null }], rubric: [] }
    const exam = mockSavedExam(payload, seed.id)
    exams.set(exam.exam_id, { exam, version: 0 })
    setup.addCreated({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title }, exam.updated_at, exam.is_published)
  }
  return { setup, exams, nextExamId: 42 }
}

/** All list/content/create/update requests stay in this component's memory. */
function mockFetch(services: ReturnType<typeof createPreviewServices>, outcome: ExamBuilderMockOutcome,
  onRequest: (request: MockRequest) => void): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input))
    if (url.origin !== MOCK_API_ORIGIN) throw new Error('Only the mock exam-builder requests are allowed.')
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (url.pathname === '/exams' && init?.method === 'GET' && url.searchParams.size === 1) {
      const courseId = url.searchParams.get('course_id')
      return Response.json(await Promise.all([...services.exams.values()]
        .filter(({ exam }) => exam.course_id === courseId)
        .map(async ({ exam }) => {
          const settings = await services.setup.setupApi.loadSettings(exam.exam_id, init.signal ?? undefined)
          return { exam_id: exam.exam_id, course_id: exam.course_id, title: exam.title,
            due_at: settings.dueAt, is_published: settings.isPublished }
        })))
    }
    const read = /^\/exams\/([1-9][0-9]*)\/content$/.exec(url.pathname)
    if (read && init?.method === 'GET' && !url.search) {
      const previous = services.exams.get(read[1])
      if (!previous) return Response.json({ detail: 'Synthetic exam not found' }, { status: 404 })
      // A lost settings reply may still have committed in memory. A content
      // read sees that same saved revision/publication, as the real API does.
      const settings = await services.setup.setupApi.loadSettings(read[1], init.signal ?? undefined)
      const exam = { ...previous.exam, updated_at: settings.updatedAt, is_published: settings.isPublished }
      services.exams.set(read[1], { ...previous, exam })
      return Response.json(exam)
    }
    const create = url.pathname === '/UploadAssignment' && init?.method === 'POST' && !url.search
    const update = url.pathname === '/UpdateAssignment' && init?.method === 'PUT' && !url.search
    if (!create && !update) throw new Error('Only the mock exam-builder requests are allowed.')
    const body = JSON.parse(String(init!.body)) as MockRequest['body']
    onRequest({ method: init!.method!, body })
    await new Promise<void>((resolve, reject) => {
      if (init!.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
      const done = () => { init!.signal?.removeEventListener('abort', abort); resolve() }
      const timer = setTimeout(done, 650)
      function abort() { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
      init!.signal?.addEventListener('abort', abort, { once: true })
    })
    const previous = update ? services.exams.get((body as UpdateExamPayload).exam_id) : null
    if (update && !previous) return Response.json({ detail: 'Synthetic exam not found' }, { status: 404 })
    while (services.exams.has(String(services.nextExamId))) services.nextExamId++
    const version = create ? 0 : previous!.version + 1
    const response = create
      ? examBuilderMockResponse(body as CreateExamPayload, outcome, services.nextExamId++)
      : examBuilderMockUpdateResponse(previous!.exam, body as UpdateExamPayload, outcome, version)
    if (response.ok && outcome === 'success') {
      const exam = await response.clone().json() as SavedExam
      services.exams.set(exam.exam_id, { exam, version })
      services.setup.addCreated({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title }, exam.updated_at, exam.is_published)
    }
    return response
  }
}

export default function ExamBuilderPreview() {
  const [courseScenario, setCourseScenario] = useState<CourseScenario>('ready')
  const courses = useMemo(() => coursesFor(courseScenario), [courseScenario])
  const [outcome, setOutcome] = useState<ExamBuilderMockOutcome>('success')
  const [calls, setCalls] = useState(0)
  const [request, setRequest] = useState<MockRequest | null>(null)
  const [reset, setReset] = useState(0)
  const [services, setServices] = useState(createPreviewServices)
  const [screen, setScreen] = useState<Screen>('exams')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const [listRevision, setListRevision] = useState(0)
  const [settingsEpoch, setSettingsEpoch] = useState(0)
  const [boundExam, setBoundExam] = useState<InstructorExamReference | null>(null)
  const [recentlySaved, setRecentlySaved] = useState<SavedExamReference | null>(null)
  const [saveOutcome, setSaveOutcome] = useState<SetupSaveOutcome>('success')
  const [importOutcome, setImportOutcome] = useState<SetupImportOutcome>('success')
  const [contentPending, setContentPending] = useState(false)
  const [setupPending, setSetupPending] = useState(false)
  const contentLock = useRef(false)
  const setupLock = useRef(false)
  const [latestSetupRevision, setLatestSetupRevision] = useState<ExamSetupRevision | null>(null)
  const api = useMemo(() => createExamBuilderApi(createAuthenticatedApiClient(MOCK_API_ORIGIN, async () => 'synthetic-preview-session',
    mockFetch(services, outcome, (sent) => { setCalls((count) => count + 1); setRequest(sent) }))), [outcome, services])
  const busy = contentPending || setupPending || opening !== null

  useEffect(() => {
    if (!opening || courses.status !== 'ready') return
    const request = new AbortController()
    api.read(opening, request.signal).then((exam) => {
      if (request.signal.aborted) return
      if (!courses.courses.some((course) => course.id === exam.course_id)) {
        setOpenError('The requested synthetic exam is unavailable in this course.')
      } else {
        setBoundExam({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title })
        setRecentlySaved(null); setSettingsEpoch((value) => value + 1)
        setEditor({ name: 'edit', exam })
      }
      setOpening(null)
    }, (error) => {
      if (request.signal.aborted) return
      setOpenError(error instanceof ApiClientError ? error.message : 'The synthetic exam could not be opened.')
      setOpening(null)
    })
    return () => request.abort()
  }, [opening, api, courses])

  function contentSaving(pending: boolean) {
    if (pending && (setupLock.current || contentLock.current)) throw new Error('Synthetic setup operation is pending')
    contentLock.current = pending; setContentPending(pending)
  }
  function setupSaving(pending: boolean) {
    if (pending && (contentLock.current || setupLock.current)) throw new Error('Synthetic content or setup operation is pending')
    setupLock.current = pending; setSetupPending(pending)
  }
  function contentSaved(exam: Pick<SavedExam, 'exam_id' | 'course_id' | 'title' | 'updated_at'>) {
    const reference = { examId: exam.exam_id, courseId: exam.course_id, title: exam.title, updatedAt: exam.updated_at }
    services.setup.addCreated(reference, exam.updated_at, services.exams.get(exam.exam_id)?.exam.is_published)
    setBoundExam(reference); setRecentlySaved(reference); setListRevision((value) => value + 1)
  }
  function settingsChanged(event: ExamSetupRevision) {
    const previous = services.exams.get(event.examId)
    if (previous && previous.exam.updated_at === event.expectedRevision) {
      services.exams.set(event.examId, { ...previous, exam: { ...previous.exam, updated_at: event.updatedAt,
        ...(event.isPublished === undefined ? {} : { is_published: event.isPublished }) } })
    }
    setLatestSetupRevision(event); setListRevision((value) => value + 1)
  }
  function startNew() {
    if (contentLock.current || setupLock.current || opening) return
    setBoundExam(null); setRecentlySaved(null); setLatestSetupRevision(null)
    setSettingsEpoch((value) => value + 1); setOpenError(null); setEditor({ name: 'create' })
  }
  function backToExams() {
    if (contentLock.current || setupLock.current || opening) return
    setEditor(null); setListRevision((value) => value + 1)
  }
  function resetPreview() {
    if (contentLock.current || setupLock.current || opening) return
    setReset((value) => value + 1); setServices(createPreviewServices())
    setCourseScenario('ready'); setOutcome('success'); setCalls(0); setRequest(null)
    setScreen('exams'); setEditor(null); setOpenError(null)
    setBoundExam(null); setRecentlySaved(null); setLatestSetupRevision(null)
    setSettingsEpoch((value) => value + 1); setListRevision((value) => value + 1)
    setSaveOutcome('success'); setImportOutcome('success')
  }
  const navigation = <ul className="flex flex-col gap-1">
    {([{ name: 'exams', label: 'Exams', shortLabel: 'Exams' }, { name: 'students', label: 'Student List Upload', shortLabel: 'Students' }] as const).map((item) =>
      <li key={item.name}><button type="button" disabled={busy} aria-current={screen === item.name ? 'page' : undefined}
        aria-label={item.label} title={item.label}
        className={'exam-builder-preview__nav-button' + (screen === item.name ? ' exam-builder-preview__nav-button--active' : '')}
        onClick={() => { if (!contentLock.current && !setupLock.current && !opening) setScreen(item.name) }}>
        <span className="md:hidden" aria-hidden="true">{item.shortLabel}</span>
        <span className="hidden md:inline" aria-hidden="true">{item.label}</span>
      </button></li>)}
  </ul>
  const settings = <InstructorExamSetup key={'settings-' + reset + '-' + settingsEpoch} mode="settings" targetExam={boundExam}
    courses={courses} api={services.setup.setupApi} rosterApi={null} recentlySaved={recentlySaved}
    externalBusy={contentPending} onBusyChange={setupSaving} onSettingsRevision={settingsChanged} />

  return <AppShell navigation={navigation}><div className="exam-builder-preview">
    <header className="exam-builder-preview__header">
      <p className="exam-builder-preview__banner">Task 6.5 · mock-only Exam Builder preview, with the task 6.6 rubric editor</p>
      <p>The real list, Builder and setup controls use synthetic courses and in-memory API responses. Choose <strong>+ New Exam</strong> or edit a saved exam; its settings stay inside the Builder. Use <strong>Student List Upload</strong> in the navigation for the separate CSV screen. Navigation preserves local drafts. No login, real API, Supabase or database writes; refresh resets the demo. Use /instructor while signed in to exercise real services.</p>
    </header>
    <section className="exam-builder-preview__controls" aria-label="Mock test controls">
      <label>Instructor courses<select value={courseScenario} disabled={busy} onChange={(event) => setCourseScenario(event.target.value as CourseScenario)}>
        <option value="ready">Two synthetic courses</option><option value="loading">Loading</option>
        <option value="error">Load failed</option><option value="empty">No courses</option>
      </select></label>
      <label>Mock save response<select value={outcome} disabled={busy} onChange={(event) => setOutcome(event.target.value as ExamBuilderMockOutcome)}>
        <option value="success">Success · exam saved</option><option value="invalid">422 · field rejected</option>
        <option value="forbidden">403 · not an instructor of this course</option><option value="conflict">409 · changed elsewhere</option>
        <option value="network">Network · result unknown</option><option value="malformed">Malformed success · unverified</option>
      </select></label>
      <button type="button" disabled={busy} onClick={resetPreview}>Reset mock preview</button>
      <label>Setup settings response<select value={saveOutcome} disabled={busy} onChange={(event) => {
        const value = event.target.value as SetupSaveOutcome; setSaveOutcome(value); services.setup.setSaveOutcome(value)
      }}><option value="success">Success in memory</option><option value="conflict">409 · revision conflict</option><option value="network">Commit in memory · response lost</option></select></label>
      <label>Setup roster response<select value={importOutcome} disabled={busy} onChange={(event) => {
        const value = event.target.value as SetupImportOutcome; setImportOutcome(value); services.setup.setImportOutcome(value)
      }}><option value="success">All eligible</option><option value="partial">200 · first row rejected</option><option value="forbidden">403 · forbidden</option><option value="network">Commit in memory · response lost</option></select></label>
    </section>
    <div data-preview-screen="exams" hidden={screen !== 'exams'}>
      {editor === null ? <fieldset className="exam-builder-preview__list" disabled={busy}>
        <InstructorExamList key={listRevision} courses={courses} onRetryCourses={() => setCourseScenario('ready')} api={api}
          opening={opening} openError={openError} onCreate={startNew}
          onOpen={(examId) => { if (!contentLock.current && !setupLock.current && !opening) { setOpenError(null); setOpening(examId) } }} />
      </fieldset> : <ExamBuilderForm key={reset + '-' + (editor.name === 'edit' ? editor.exam.exam_id : 'create')}
        courses={courses} api={api} exam={editor.name === 'edit' ? editor.exam : undefined}
        onRetryCourses={() => setCourseScenario('ready')} onSaved={contentSaved} onDone={backToExams}
        disabled={setupPending} onSavingChange={contentSaving} latestSetupRevision={latestSetupRevision}
        setup={settings} onStartNew={startNew} />}
    </div>
    <div data-preview-screen="students" hidden={screen !== 'students'}>
      <h1 className="exam-builder-preview__student-heading">Student List Upload</h1>
      <p>Choose a saved exam, preview a CSV and confirm its eligible students. Imports keep existing students.</p>
      <InstructorExamSetup key={'roster-' + reset} mode="roster" courses={courses} api={services.setup.setupApi}
        rosterApi={services.setup.rosterApi} externalBusy={contentPending || opening !== null}
        onBusyChange={setupSaving} onSettingsRevision={settingsChanged} />
    </div>
    <aside className="exam-builder-preview__notes">
      <h2>Intercepted mock request</h2>
      <p>Mock request count: <strong>{calls}</strong>. An invalid form must not send a request. Content preflight GETs are read-only and not counted as writes.</p>
      <pre>{request ? request.method + ' ' + (request.method === 'POST' ? '/UploadAssignment' : '/UpdateAssignment') + '\n' + JSON.stringify(request.body, null, 2) : 'No mock request yet.'}</pre>
    </aside>
  </div></AppShell>
}
