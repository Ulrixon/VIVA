import { useMemo, useRef, useState } from 'react'
import ExamBuilderForm from '../components/ExamBuilderForm'
import InstructorExamSetup from '../components/InstructorExamSetup'
import type { InstructorExamReference } from '../lib/instructorExamSetupApi'
import type { ExamSetupRevision } from '../lib/examBuilderSetupRevision'
import type { CoursesState } from '../components/ExamBuilderForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { CreateExamPayload, SavedExam, UpdateExamPayload } from '../lib/examBuilder'
import { examBuilderMockResponse, examBuilderMockUpdateResponse, MOCK_API_ORIGIN } from './examBuilderMockApi'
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
let nextExamId = 42
let savedVersion: { exam: SavedExam; version: number } | null = null

function coursesFor(scenario: CourseScenario): CoursesState {
  if (scenario === 'loading') return { status: 'loading' }
  if (scenario === 'error') return { status: 'error', message: 'Your courses could not be loaded. Try again.' }
  return { status: 'ready', courses: scenario === 'empty' ? [] : SYNTHETIC_COURSES }
}

/** Read/edit/create are intercepted in memory. This never delegates to fetch. */
function mockFetch(outcome: ExamBuilderMockOutcome, onRequest: (request: MockRequest) => void): typeof fetch {
  return async (url, init) => {
    const previous = savedVersion
    const read = previous && String(url) === MOCK_API_ORIGIN + '/exams/' + previous.exam.exam_id + '/content' && init?.method === 'GET'
    if (read) return Response.json(previous.exam)
    const create = String(url) === MOCK_API_ORIGIN + '/UploadAssignment' && init?.method === 'POST'
    const update = String(url) === MOCK_API_ORIGIN + '/UpdateAssignment' && init?.method === 'PUT' && previous !== null
    if (!create && !update) throw new Error('Only the mock exam-builder requests are allowed.')
    const body = JSON.parse(String(init!.body)) as MockRequest['body']
    onRequest({ method: init!.method!, body })
    await new Promise<void>((resolve, reject) => {
      if (init!.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
      const timer = setTimeout(resolve, 650)
      init!.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
    })
    const version = create ? 0 : previous!.version + 1
    const response = create
      ? examBuilderMockResponse(body as CreateExamPayload, outcome, nextExamId++)
      : examBuilderMockUpdateResponse(previous!.exam, body as UpdateExamPayload, outcome, version)
    if (response.ok && outcome === 'success') savedVersion = { exam: await response.clone().json() as SavedExam, version }
    return response
  }
}

export default function ExamBuilderPreview() {
  const [courseScenario, setCourseScenario] = useState<CourseScenario>('ready')
  const [outcome, setOutcome] = useState<ExamBuilderMockOutcome>('success')
  const [calls, setCalls] = useState(0)
  const [request, setRequest] = useState<MockRequest | null>(null)
  const [reset, setReset] = useState(0)
  const [recentlySaved, setRecentlySaved] = useState<InstructorExamReference | null>(null)
  const [saveOutcome, setSaveOutcome] = useState<SetupSaveOutcome>('success')
  const [importOutcome, setImportOutcome] = useState<SetupImportOutcome>('success')
  const [setup, setSetup] = useState(createInstructorExamSetupMock)
  const [contentPending, setContentPending] = useState(false)
  const [setupPending, setSetupPending] = useState(false)
  const contentLock = useRef(false)
  const setupLock = useRef(false)
  const [latestSetupRevision, setLatestSetupRevision] = useState<ExamSetupRevision | null>(null)
  const api = useMemo(() => createExamBuilderApi(createAuthenticatedApiClient(MOCK_API_ORIGIN, async () => 'synthetic-preview-session',
    mockFetch(outcome, (sent) => {
      setCalls((count) => count + 1)
      setRequest(sent)
    }))), [outcome])

  function contentSaving(pending: boolean) {
    if (pending && (setupLock.current || contentLock.current)) throw new Error('Synthetic setup operation is pending')
    contentLock.current = pending
    setContentPending(pending)
  }
  function setupSaving(pending: boolean) {
    if (pending && contentLock.current) throw new Error('Synthetic content operation is pending')
    setupLock.current = pending
    setSetupPending(pending)
  }
  function contentSaved(exam: Pick<SavedExam, 'exam_id' | 'course_id' | 'title' | 'updated_at'>) {
    const reference = { examId: exam.exam_id, courseId: exam.course_id, title: exam.title }
    const stored = savedVersion?.exam
    setup.addCreated(reference, exam.updated_at, stored?.is_published)
    setRecentlySaved(reference)
  }
  function settingsSaved(event: ExamSetupRevision) {
    if (savedVersion?.exam.exam_id === event.examId && savedVersion.exam.updated_at === event.expectedRevision) {
      savedVersion = { ...savedVersion, exam: { ...savedVersion.exam, updated_at: event.updatedAt,
        ...(event.isPublished === undefined ? {} : { is_published: event.isPublished }) } }
    }
    setLatestSetupRevision(event)
  }
  function resetPreview() {
    if (contentLock.current || setupLock.current) return
    setReset((value) => value + 1)
    setCourseScenario('ready')
    setOutcome('success')
    setCalls(0)
    setRequest(null)
    savedVersion = null
    setRecentlySaved(null)
    setLatestSetupRevision(null)
    setSetup(createInstructorExamSetupMock())
    setSaveOutcome('success')
    setImportOutcome('success')
  }

  return (
    <main className="exam-builder-preview">
      <header>
        <p className="exam-builder-preview__banner">Task 6.5 · mock-only Exam Builder preview, with the task 6.6 rubric editor</p>
        <p>The form and saved-exam setup are the real components, with synthetic courses and in-memory API responses. Create an exam, choose <strong>Edit Exam</strong> to reopen it, edit sample answers/rubric and save. Settings and student-list actions use the panels below. No login, real API, Supabase or database writes; refresh resets the demo. Use /instructor while signed in to exercise real services.</p>
      </header>
      <section className="exam-builder-preview__controls" aria-label="Mock test controls">
        <label>Instructor courses<select value={courseScenario} disabled={contentPending || setupPending} onChange={(event) => setCourseScenario(event.target.value as CourseScenario)}>
          <option value="ready">Two synthetic courses</option><option value="loading">Loading</option>
          <option value="error">Load failed</option><option value="empty">No courses</option>
        </select></label>
        <label>Mock save response<select value={outcome} disabled={contentPending || setupPending} onChange={(event) => setOutcome(event.target.value as ExamBuilderMockOutcome)}>
          <option value="success">Success · exam saved</option><option value="invalid">422 · field rejected</option>
          <option value="forbidden">403 · not an instructor of this course</option><option value="conflict">409 · changed elsewhere</option>
          <option value="network">Network · result unknown</option><option value="malformed">Malformed success · unverified</option>
        </select></label>
        <button type="button" disabled={contentPending || setupPending} onClick={resetPreview}>Reset mock preview</button>
        <label htmlFor="setup-mock-save">Setup settings response</label>
        <select id="setup-mock-save" value={saveOutcome} disabled={contentPending || setupPending} onChange={(event) => {
          const value = event.target.value as SetupSaveOutcome; setSaveOutcome(value); setup.setSaveOutcome(value)
        }}><option value="success">Success in memory</option><option value="conflict">409 · revision conflict</option><option value="network">Commit in memory · response lost</option></select>
        <label htmlFor="setup-mock-import">Setup roster response</label>
        <select id="setup-mock-import" value={importOutcome} disabled={contentPending || setupPending} onChange={(event) => {
          const value = event.target.value as SetupImportOutcome; setImportOutcome(value); setup.setImportOutcome(value)
        }}><option value="success">All eligible</option><option value="partial">200 · first row rejected</option><option value="forbidden">403 · forbidden</option><option value="network">Commit in memory · response lost</option></select>
      </section>
      <ExamBuilderForm key={reset} courses={coursesFor(courseScenario)} api={api}
        onRetryCourses={() => setCourseScenario('ready')} onSaved={contentSaved}
        disabled={setupPending} onSavingChange={contentSaving} latestSetupRevision={latestSetupRevision} />
      <InstructorExamSetup key={'setup-' + reset} courses={coursesFor(courseScenario)} api={setup.setupApi}
        rosterApi={setup.rosterApi} recentlySaved={recentlySaved} externalBusy={contentPending}
        onBusyChange={setupSaving} onSettingsSaved={settingsSaved} />
      <aside className="exam-builder-preview__notes">
        <h2>Intercepted mock request</h2>
        <p>Mock request count: <strong>{calls}</strong>. An invalid form must not send a request. Content preflight GETs are read-only and not counted as writes.</p>
        <pre>{request ? request.method + ' ' + (request.method === 'POST' ? '/UploadAssignment' : '/UpdateAssignment') + '\n' + JSON.stringify(request.body, null, 2) : 'No mock request yet.'}</pre>
      </aside>
    </main>
  )
}
