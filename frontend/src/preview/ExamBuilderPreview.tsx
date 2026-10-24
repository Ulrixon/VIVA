import { useMemo, useState } from 'react'
import ExamBuilderForm from '../components/ExamBuilderForm'
import type { CoursesState } from '../components/ExamBuilderForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { CreateExamPayload, SavedExam, UpdateExamPayload } from '../lib/examBuilder'
import { examBuilderMockResponse, examBuilderMockUpdateResponse, MOCK_API_ORIGIN } from './examBuilderMockApi'
import type { ExamBuilderMockOutcome } from './examBuilderMockApi'
import './ExamBuilderPreview.css'

const SYNTHETIC_COURSES = [
  { id: '2', label: 'CS 4520 – Synthetic Data Structures (Fall 2026, section 001)' },
  { id: '9007199254740993', label: 'BIO 3250 – Synthetic Human Physiology (Fall 2026, section 002)' },
]
type CourseScenario = 'ready' | 'loading' | 'error' | 'empty'
type MockRequest = { method: string; body: CreateExamPayload | UpdateExamPayload }
// Synthetic exam id sequence for this demo page only.
let nextExamId = 42
// The last stored version, so "Edit Exam" and a PUT behave like the real API.
let savedVersion: { exam: SavedExam; version: number } | null = null

function coursesFor(scenario: CourseScenario): CoursesState {
  if (scenario === 'loading') return { status: 'loading' }
  if (scenario === 'error') return { status: 'error', message: 'Your courses could not be loaded. Try again.' }
  return { status: 'ready', courses: scenario === 'empty' ? [] : SYNTHETIC_COURSES }
}

function resetMockStore() {
  savedVersion = null
}

/** Answers the two Builder writes in memory; never delegates to real fetch. */
function mockFetch(outcome: ExamBuilderMockOutcome, onRequest: (request: MockRequest) => void): typeof fetch {
  return async (url, init) => {
    const previous = savedVersion
    const create = String(url) === `${MOCK_API_ORIGIN}/UploadAssignment` && init?.method === 'POST'
    const update = String(url) === `${MOCK_API_ORIGIN}/UpdateAssignment` && init?.method === 'PUT' && previous !== null
    if (!create && !update) throw new Error('Only the mock exam-builder requests are allowed.')
    const body = JSON.parse(String(init!.body)) as MockRequest['body']
    onRequest({ method: init!.method!, body })
    await new Promise<void>((resolve, reject) => {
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
  const api = useMemo(() => createExamBuilderApi(createAuthenticatedApiClient(MOCK_API_ORIGIN, async () => 'synthetic-preview-session',
    mockFetch(outcome, (sent) => {
      setCalls((count) => count + 1)
      setRequest(sent)
    }))), [outcome])

  function resetPreview() {
    setReset((value) => value + 1)
    setCourseScenario('ready')
    setOutcome('success')
    setCalls(0)
    setRequest(null)
    resetMockStore()
  }

  return (
    <main className="exam-builder-preview">
      <header>
        <p className="exam-builder-preview__banner">Task 6.5 · mock-only Exam Builder preview, with the task 6.6 rubric editor</p>
        <p>The form is the real component. Courses are synthetic, and <code>POST /UploadAssignment</code> and <code>PUT /UpdateAssignment</code> are answered in memory: no login, real API, Supabase or database writes. Create an exam, choose <strong>Edit Exam</strong> to reopen it, change the rubric and save. Refresh resets the demo.</p>
      </header>
      <section className="exam-builder-preview__controls" aria-label="Mock test controls">
        <label>Instructor courses<select value={courseScenario} onChange={(event) => setCourseScenario(event.target.value as CourseScenario)}>
          <option value="ready">Two synthetic courses</option><option value="loading">Loading</option>
          <option value="error">Load failed</option><option value="empty">No courses</option>
        </select></label>
        <label>Mock save response<select value={outcome} onChange={(event) => setOutcome(event.target.value as ExamBuilderMockOutcome)}>
          <option value="success">Success · exam saved</option><option value="invalid">422 · field rejected</option>
          <option value="forbidden">403 · not an instructor of this course</option><option value="conflict">409 · changed elsewhere</option>
          <option value="network">Network · result unknown</option><option value="malformed">Malformed success · unverified</option>
        </select></label>
        <button type="button" onClick={resetPreview}>Reset mock preview</button>
      </section>
      <ExamBuilderForm key={reset} courses={coursesFor(courseScenario)} api={api}
        onRetryCourses={() => setCourseScenario('ready')} />
      <aside className="exam-builder-preview__notes">
        <h2>Intercepted mock request</h2>
        <p>Mock request count: <strong>{calls}</strong>. An invalid form must not send a request.</p>
        <pre>{request ? `${request.method} ${request.method === 'POST' ? '/UploadAssignment' : '/UpdateAssignment'}\n${JSON.stringify(request.body, null, 2)}` : 'No mock request yet.'}</pre>
      </aside>
    </main>
  )
}
