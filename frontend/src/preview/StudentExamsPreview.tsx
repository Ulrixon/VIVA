import { useMemo, useState } from 'react'
import StudentExamsPage from '../pages/StudentExamsPage'
import { STUDENT_EXAM_SAMPLE_ACCOUNTS } from './studentExamsSamples'
import { createStudentExamsSampleApi } from './studentExamsMockApi'
import type { StudentExamsSampleMode } from './studentExamsMockApi'
import './StudentExamsPreview.css'

export default function StudentExamsPreview() {
  const [studentId, setStudentId] = useState<string>(STUDENT_EXAM_SAMPLE_ACCOUNTS[0].id)
  const [mode, setMode] = useState<StudentExamsSampleMode>('ready')
  const [calls, setCalls] = useState(0)
  const [reset, setReset] = useState(0)
  const api = useMemo(() => createStudentExamsSampleApi(studentId, mode, () => setCalls((previous) => previous + 1)), [studentId, mode])

  return (
    <main className="student-exams-preview">
      <header><p className="student-exams-preview__banner">Task 8.4 · synthetic student preview</p><h1>Student exam list review</h1>
        <p>The actual My Exams page uses proposed sample responses here, not real accounts or the hosted backend. Rahil/Anil have not yet agreed this JSON contract. No login, external API, database or browser-storage calls; refresh resets the demo.</p></header>
      <section className="student-exams-preview__controls" aria-label="Sample response controls">
        <label>Sample student account<select value={studentId} onChange={(event) => setStudentId(event.target.value)}>{STUDENT_EXAM_SAMPLE_ACCOUNTS.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}</select></label>
        <label>Sample API behavior<select value={mode} onChange={(event) => setMode(event.target.value as StudentExamsSampleMode)}>
          <option value="ready">Successful eligible list</option><option value="slow">Slow response · loading</option><option value="retry">Fail once · retry succeeds</option><option value="unavailable">503 · service unavailable</option><option value="forbidden">403 · permission denied</option><option value="wrong-account">Invalid · another student response</option><option value="unpublished">Invalid · unpublished exam response</option>
        </select></label>
        <button type="button" onClick={() => { setCalls(0); setReset((value) => value + 1); setStudentId(STUDENT_EXAM_SAMPLE_ACCOUNTS[0].id); setMode('ready') }}>Reset student preview</button>
      </section>
      <div className="student-exams-preview__surface"><StudentExamsPage key={reset} studentId={studentId} api={api} /></div>
      <aside><h2>What this verifies</h2><p>Two synthetic accounts receive different eligible lists and their own active submission states. A third receives a successful empty list. Hidden unpublished/removed/un-enrolled fixture exams are excluded by the mock server model, not frontend filtering.</p>
        <p>Mock GET attempts: <strong>{calls}</strong>. React StrictMode may issue and cancel an initial development request; cancellation is not an auth or empty-list result. Retry is explicit, with a fresh token lookup.</p>
        <p>These samples do not prove hosted student-account isolation. The real page at /student uses the existing Supabase session and GET /Exams; missing endpoint/configuration shows an error, never sample data.</p></aside>
    </main>
  )
}
