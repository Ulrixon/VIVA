import { useMemo, useState } from 'react'
import StudentListUpload from '../components/StudentListUpload'
import { createStudentListApi } from '../lib/studentListApi'
import type { StudentListUploadPayload, StudentRosterEntry } from '../lib/studentListTypes'
import { mockStudentListResult, studentListMockResponse } from './studentListMockApi'
import type { StudentListMockOutcome } from './studentListMockApi'
import './StudentListUploadPreview.css'

const initialRoster = (): StudentRosterEntry[] => [
  { email: 'synthetic.existing@vt.edu', full_name: 'Synthetic existing student', status: 'active' },
  { email: 'synthetic.pending@vt.edu', full_name: null, status: 'invited' },
]
const initialRosters = (): Record<string, StudentRosterEntry[]> => ({
  '9007199254740993': initialRoster(),
  '2': [{ email: 'synthetic.other-exam@vt.edu', full_name: 'Synthetic other-exam student', status: 'active' }],
})
const EMPTY_ROSTER: readonly StudentRosterEntry[] = []

export default function StudentListUploadPreview() {
  const [rosters, setRosters] = useState(initialRosters)
  const [examId, setExamId] = useState('9007199254740993')
  const [rosterStatus, setRosterStatus] = useState<'ready' | 'loading' | 'error'>('ready')
  const [outcome, setOutcome] = useState<StudentListMockOutcome>('success')
  const [reset, setReset] = useState(0)
  const [calls, setCalls] = useState(0)
  const [failRefresh, setFailRefresh] = useState(false)
  const [payload, setPayload] = useState<StudentListUploadPayload | null>(null)
  const [epochs, setEpochs] = useState<Record<string, number>>({})
  const [pending, setPending] = useState(false)
  const roster = rosters[examId] ?? EMPTY_ROSTER
  const api = useMemo(() => createStudentListApi('https://mock.viva.invalid', async () => 'synthetic-preview-session',
    async (url, init) => {
      const parsed = new URL(String(url))
      if (parsed.origin === 'https://mock.viva.invalid' && parsed.pathname === '/StudentList' && init?.method === 'GET') {
        const selected = parsed.searchParams.get('exam_id') ?? ''
        const result = mockStudentListResult(rosters[selected] ?? [], { exam_id: selected, students: [] })
        return Response.json({ exam_id: result.exam_id, revision: result.revision, roster: result.roster })
      }
      if (String(url) !== 'https://mock.viva.invalid/UploadStudentList' || init?.method !== 'POST') {
        throw new Error('Only the mock student-list POST is allowed.')
      }
      const body = JSON.parse(String(init.body)) as StudentListUploadPayload
      setCalls((count) => count + 1)
      setPayload(body)
      const snapshot = { roster: roster.map((entry) => ({ ...entry })), outcome }
      await new Promise<void>((resolve, reject) => {
        if (init.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
        const timer = setTimeout(() => { init.signal?.removeEventListener('abort', abort); resolve() }, 650)
        function abort() { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
        init.signal?.addEventListener('abort', abort, { once: true })
      })
      return studentListMockResponse(snapshot.roster, body, snapshot.outcome)
    }), [roster, rosters, outcome])

  function resetPreview() {
    setReset((value) => value + 1)
    setRosters(initialRosters())
    setRosterStatus('ready')
    setExamId('9007199254740993')
    setOutcome('success')
    setCalls(0)
    setFailRefresh(false)
    setPayload(null)
    setEpochs({})
    setPending(false)
  }

  return (
    <main className="student-list-preview">
      <header>
        <p className="student-list-preview__banner">Task 7.5 · mock-only exam setup preview</p>
        <h1>Preview and confirm a student list</h1>
        <p>This is not the real Exam Builder. It exercises the reviewed roster API contract with synthetic responses only. No login, real API, student account, database or browser-storage writes occur. Refresh resets the demo.</p>
      </header>
      <section className="student-list-preview__controls" aria-label="Mock test controls">
        <label>Selected mock exam<select value={examId} disabled={pending || rosterStatus === 'loading'} onChange={(event) => setExamId(event.target.value)}>
          <option value="9007199254740993">Synthetic saved exam (BIGINT)</option><option value="2">Another synthetic exam</option><option value="">Unsaved exam</option>
        </select></label>
        <label>Mock upload response<select value={outcome} onChange={(event) => setOutcome(event.target.value as StudentListMockOutcome)}>
          <option value="success">Success · add pending invites</option><option value="forbidden">403 · permission denied</option><option value="invalid">200 · partial row rejection</option><option value="schema">422 · malformed request rejected</option><option value="network">Network · outcome unknown</option><option value="malformed">Malformed success · outcome unknown</option>
        </select></label>
        <label>Current roster loading<select value={rosterStatus} onChange={(event) => setRosterStatus(event.target.value as typeof rosterStatus)}>
          <option value="ready">Ready</option><option value="loading">Loading</option><option value="error">Load failed</option>
        </select></label>
        <label className="student-list-preview__checkbox"><input type="checkbox" checked={failRefresh} onChange={(event) => setFailRefresh(event.target.checked)} />Simulate roster refresh failure</label>
        <button type="button" disabled={!examId} onClick={() => setRosters((previous) => {
          const existing = previous[examId] ?? []
          if (existing.some((student) => student.email === 'synthetic.concurrent@vt.edu')) return previous
          return { ...previous, [examId]: [...existing, { email: 'synthetic.concurrent@vt.edu', full_name: 'Synthetic concurrent addition', status: 'active' }] }
        })}>Simulate concurrent roster addition</button>
        <button type="button" disabled={pending} onClick={resetPreview}>Reset mock preview</button>
        <button type="button" disabled={pending || !examId || rosterStatus === 'loading'} onClick={() => {
          const selected = examId
          setRosterStatus('loading')
          void api.load(selected).then((snapshot) => {
            setRosters((previous) => ({ ...previous, [selected]: snapshot.roster }))
            setEpochs((previous) => ({ ...previous, [selected]: (previous[selected] ?? 0) + 1 }))
            setRosterStatus('ready')
          }, () => setRosterStatus('error'))
        }}>Reload mock roster</button>
      </section>
      <StudentListUpload key={reset} examId={examId || null} roster={roster} rosterStatus={rosterStatus} api={api}
        reconciliationKey={`${examId}:${epochs[examId] ?? 0}`} onOperationChange={(_examId, value) => setPending(value)}
        onUploaded={(result) => {
          if (failRefresh) throw new Error('Synthetic parent refresh failure')
          setRosters((previous) => ({ ...previous, [result.exam_id]: result.roster }))
        }} />
      <aside className="student-list-preview__notes">
        <h2>Try a sample file</h2>
        <p>These files contain synthetic rows only. Select a downloaded file, inspect row feedback, and Confirm a valid list. Imports add or invite without removing the two saved rows.</p>
        <div className="student-list-preview__samples">
          <a href="./samples/valid.csv" download>Valid sample CSV</a><a href="./samples/invalid.csv" download>Invalid sample CSV</a>
        </div>
        <h2>Intercepted mock POST /UploadStudentList</h2>
        <p>Mock request count: <strong>{calls}</strong>. File selection and invalid rows must not send a request. No actual HTTP request is made.</p>
        <pre>{payload ? JSON.stringify(payload, null, 2) : 'No mock request yet.'}</pre>
        <p>On failed uploads the saved table and draft stay visible. An unknown outcome locks confirmation until Reload mock roster completes. Partial 200 responses retain rejected CSV-line feedback without automatically resending processed rows. Reset is synthetic, not a real rollback.</p>
        <p>This page cannot prove actual account lookup, pending invitations, transactional persistence or hosted authorization. Add/remove editing is outside this upload control.</p>
      </aside>
    </main>
  )
}
