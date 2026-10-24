import { useMemo, useState } from 'react'
import ExamBuilderForm from '../components/ExamBuilderForm'
import InstructorExamSetup from '../components/InstructorExamSetup'
import type { InstructorExamReference } from '../lib/instructorExamSetupApi'
import type { CoursesState } from '../components/ExamBuilderForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { CreateExamPayload } from '../lib/examBuilder'
import { examBuilderMockResponse, mockCreatedExam, MOCK_API_ORIGIN } from './examBuilderMockApi'
import { createInstructorExamSetupMock } from './instructorExamSetupMock'
import type { SetupSaveOutcome, SetupImportOutcome } from './instructorExamSetupMock'
import type { ExamBuilderMockOutcome } from './examBuilderMockApi'
import './ExamBuilderPreview.css'

const SYNTHETIC_COURSES = [
  { id: '2', label: 'CS 4520 – Synthetic Data Structures (Fall 2026, section 001)' },
  { id: '9007199254740993', label: 'BIO 3250 – Synthetic Human Physiology (Fall 2026, section 002)' },
]
type CourseScenario = 'ready' | 'loading' | 'error' | 'empty'
// Synthetic exam id sequence for this demo page only.
let nextExamId = 42

function coursesFor(scenario: CourseScenario): CoursesState {
  if (scenario === 'loading') return { status: 'loading' }
  if (scenario === 'error') return { status: 'error', message: 'Your courses could not be loaded. Try again.' }
  return { status: 'ready', courses: scenario === 'empty' ? [] : SYNTHETIC_COURSES }
}

export default function ExamBuilderPreview() {
  const [courseScenario, setCourseScenario] = useState<CourseScenario>('ready')
  const [outcome, setOutcome] = useState<ExamBuilderMockOutcome>('success')
  const [calls, setCalls] = useState(0)
  const [payload, setPayload] = useState<CreateExamPayload | null>(null)
  const [reset, setReset] = useState(0)
  const [recentlySaved, setRecentlySaved] = useState<InstructorExamReference | null>(null)
  const [saveOutcome, setSaveOutcome] = useState<SetupSaveOutcome>('success')
  const [importOutcome, setImportOutcome] = useState<SetupImportOutcome>('success')
  const [setup, setSetup] = useState(createInstructorExamSetupMock)
  const api = useMemo(() => createExamBuilderApi(createAuthenticatedApiClient(MOCK_API_ORIGIN, async () => 'synthetic-preview-session',
    async (url, init) => {
      if (String(url) !== `${MOCK_API_ORIGIN}/UploadAssignment` || init?.method !== 'POST') {
        throw new Error('Only the mock exam-builder POST is allowed.')
      }
      const body = JSON.parse(String(init.body)) as CreateExamPayload
      setCalls((count) => count + 1)
      setPayload(body)
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 650)
        init.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
      })
      const id = nextExamId++
      if (outcome === 'success') {
        const created = mockCreatedExam(body, id)
        setup.addCreated({ examId: created.exam_id, courseId: created.course_id, title: created.title })
      }
      return examBuilderMockResponse(body, outcome, id)
    })), [outcome, setup])

  function resetPreview() {
    setReset((value) => value + 1)
    setCourseScenario('ready')
    setOutcome('success')
    setCalls(0)
    setPayload(null)
    setRecentlySaved(null)
    setSetup(createInstructorExamSetupMock())
    setSaveOutcome('success'); setImportOutcome('success')
  }

  return (
    <main className="exam-builder-preview">
      <header>
        <p className="exam-builder-preview__banner">Task 6.5 · mock-only Exam Builder preview</p>
        <p>The form and saved-exam setup are the real components, with synthetic courses and in-memory API responses. No login, real API, Supabase or database writes. Refresh resets the demo; use /instructor while signed in to exercise real services.</p>
      </header>
      <section className="exam-builder-preview__controls" aria-label="Mock test controls">
        <label>Instructor courses<select value={courseScenario} onChange={(event) => setCourseScenario(event.target.value as CourseScenario)}>
          <option value="ready">Two synthetic courses</option><option value="loading">Loading</option>
          <option value="error">Load failed</option><option value="empty">No courses</option>
        </select></label>
        <label>Mock create response<select value={outcome} onChange={(event) => setOutcome(event.target.value as ExamBuilderMockOutcome)}>
          <option value="success">201 · exam created</option><option value="invalid">422 · field rejected</option>
          <option value="forbidden">403 · not an instructor of this course</option><option value="network">Network · result unknown</option>
          <option value="malformed">Malformed 201 · unverified</option>
        </select></label>
        <button type="button" onClick={resetPreview}>Reset mock preview</button>
        <label htmlFor="setup-mock-save">Setup settings response</label>
        <select id="setup-mock-save" value={saveOutcome} onChange={(event) => {
          const value = event.target.value as SetupSaveOutcome; setSaveOutcome(value); setup.setSaveOutcome(value)
        }}><option value="success">Success in memory</option><option value="conflict">409 · revision conflict</option><option value="network">Commit in memory · response lost</option></select>
        <label htmlFor="setup-mock-import">Setup roster response</label>
        <select id="setup-mock-import" value={importOutcome} onChange={(event) => {
          const value = event.target.value as SetupImportOutcome; setImportOutcome(value); setup.setImportOutcome(value)
        }}><option value="success">All eligible</option><option value="partial">200 · first row rejected</option><option value="forbidden">403 · forbidden</option><option value="network">Commit in memory · response lost</option></select>
      </section>
      <ExamBuilderForm key={reset} courses={coursesFor(courseScenario)} api={api}
        onRetryCourses={() => setCourseScenario('ready')} onSaved={(exam) => setRecentlySaved({ examId: exam.exam_id, courseId: exam.course_id, title: exam.title })} />
      <InstructorExamSetup key={`setup-${reset}`} courses={coursesFor(courseScenario)} api={setup.setupApi}
        rosterApi={setup.rosterApi} recentlySaved={recentlySaved} />
      <aside className="exam-builder-preview__notes">
        <h2>Intercepted mock POST /UploadAssignment</h2>
        <p>Mock request count: <strong>{calls}</strong>. An invalid form must not send a request.</p>
        <pre>{payload ? JSON.stringify(payload, null, 2) : 'No mock request yet.'}</pre>
      </aside>
    </main>
  )
}
