import { useMemo, useState } from 'react'
import ExamBuilderForm from '../components/ExamBuilderForm'
import type { CoursesState } from '../components/ExamBuilderForm'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createExamBuilderApi } from '../lib/examBuilderApi'
import type { CreateExamPayload } from '../lib/examBuilder'
import { examBuilderMockResponse, MOCK_API_ORIGIN } from './examBuilderMockApi'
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
      return examBuilderMockResponse(body, outcome, nextExamId++)
    })), [outcome])

  function resetPreview() {
    setReset((value) => value + 1)
    setCourseScenario('ready')
    setOutcome('success')
    setCalls(0)
    setPayload(null)
  }

  return (
    <main className="exam-builder-preview">
      <header>
        <p className="exam-builder-preview__banner">Task 6.5 · mock-only Exam Builder preview</p>
        <p>The form is the real component. Courses are synthetic and <code>POST /UploadAssignment</code> is answered in memory: no login, real API, Supabase or database writes. The request shape is a proposal for Anil’s task 6.4, not an agreed contract. Refresh resets the demo.</p>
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
      </section>
      <ExamBuilderForm key={reset} courses={coursesFor(courseScenario)} api={api}
        onRetryCourses={() => setCourseScenario('ready')} />
      <aside className="exam-builder-preview__notes">
        <h2>Intercepted mock POST /UploadAssignment</h2>
        <p>Mock request count: <strong>{calls}</strong>. An invalid form must not send a request.</p>
        <pre>{payload ? JSON.stringify(payload, null, 2) : 'No mock request yet.'}</pre>
      </aside>
    </main>
  )
}
