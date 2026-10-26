import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import ExamRecorder from '../components/ExamRecorder'
import { useExamRecorder } from '../hooks/useExamRecorder'
import type { RecordedExamTake } from '../hooks/useExamRecorder'
import { ApiClientError } from '../lib/authenticatedApiClient'
import { recordingSize, recordingTime } from '../lib/examRecorderPresentation'
import { studentExamDeadline } from '../lib/studentExamPresentation'
import type { StudentRecordingApi, StudentRecordingExam } from '../lib/studentRecordingApi'
import './StudentExamRecordingPage.css'

export interface StudentExamRecordingPageProps { studentId: string; examId: string; api: StudentRecordingApi | null }
type RecordingLoadState = { api: StudentRecordingApi; attempt: number; exam: StudentRecordingExam | null; error: string | null }

/** The real student role/session boundary is in App/StudentHome; only questions are mocked. */
export default function StudentExamRecordingPage({ studentId, examId, api }: StudentExamRecordingPageProps) {
  return <StudentRecordingLoader key={studentId + ':' + examId} examId={examId} api={api} />
}

function StudentRecordingLoader({ examId, api }: { examId: string; api: StudentRecordingApi | null }) {
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<RecordingLoadState | null>(null)
  useEffect(() => {
    if (!api) return
    const request = new AbortController()
    api.load(examId, request.signal).then((exam) => {
      if (request.signal.aborted) return
      if (exam.examId !== examId || exam.contentSource !== 'mock') {
        setLoaded({ api, attempt, exam: null, error: 'The exam response could not be verified. Return to My Exams and try again.' }); return
      }
      setLoaded({ api, attempt, exam, error: null })
    }, (failure) => {
      if (!request.signal.aborted) setLoaded({ api, attempt, exam: null, error: failure instanceof ApiClientError ? failure.message : 'The recording page could not be loaded. Try again.' })
    })
    return () => request.abort()
  }, [api, examId, attempt])
  const current = api && loaded?.api === api && loaded.attempt === attempt ? loaded : null
  if (current?.exam) return <StudentRecordingSession key={examId} exam={current.exam} />
  return <section className="student-recording"><Link to="/student">← My Exams</Link><h1>Take Your Oral Exam</h1>
    {!api ? <p role="alert">The exam service is not configured. Return to My Exams or use Practice recording.</p>
      : current?.error ? <><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry loading exam</button></>
      : <p role="status">Loading your exam…</p>}</section>
}

function StudentRecordingSession({ exam }: { exam: StudentRecordingExam }) {
  const recorder = useExamRecorder()
  return <section className="student-recording" data-node-id="10:205">
    <nav aria-label="Breadcrumb"><Link to="/student">My Exams</Link><span aria-hidden="true">›</span><span>{exam.title}</span></nav>
    <header className="student-recording__heading"><h1>Take Your Oral Exam</h1><p>Record your response, review it, and replace it with a new take before submitting.</p></header>
    <p className="student-recording__mock" role="note"><strong>{exam.notice}.</strong> Questions and instructions below are samples. Nothing here uploads a file or marks an exam Submitted.</p>
    <div className="student-recording__columns">
      <div className="student-recording__main">
        <section className="student-recording__card" aria-labelledby="recording-exam-title" data-node-id="10:212">
          <h2 id="recording-exam-title">{exam.title}</h2><p>{exam.examId === 'practice' ? 'Practice session' : `Course #${exam.courseId}`} · {exam.dueAt ? `Due ${studentExamDeadline(exam.dueAt)}` : 'No due date'}</p>
          <p>{exam.instructions}</p>
        </section>
        <section className="student-recording__card" aria-label="Sample exam questions"><h2>Exam prompts</h2><ol>{exam.questions.map((question, index) =>
          <li key={question.id}><span className="student-recording__question-label">Question {index + 1}</span><p>{question.prompt}</p></li>)}</ol></section>
        <ExamRecorder recorder={recorder} />
      </div>
      <aside className="student-recording__aside" aria-label="Recording selection and checklist">
        <RecordingHandoff take={recorder.take} />
        <section className="student-recording__card"><h2>Before you finish</h2><ul>
          <li>{recorder.take ? '✓ Latest video and audio take selected' : '○ Record your video response'}</li>
          <li>Play the preview to check that your voice is audible.</li><li>Re-record to replace the previous take.</li>
        </ul><p>Upload and final submission are not connected yet. Your exam status stays unchanged.</p></section>
        <section className="student-recording__card"><h2>Your recording stays local</h2><p>Camera and microphone are requested only when you press Record. Leaving the page, signing out, or switching tabs clears the recording and turns the devices off. Download your take before leaving if you want a copy.</p></section>
      </aside>
    </div>
  </section>
}

/** Task9.6 can consume this same take.file and metadata, with no new recording or encoding. */
export function RecordingHandoff({ take }: { take: RecordedExamTake | null }) {
  return <section className="student-recording__card" aria-labelledby="recording-selection-heading" data-node-id="10:269">
    <h2 id="recording-selection-heading">Your recording</h2><p role="status">{take ? 'Latest take selected · not submitted' : 'No recording selected'}</p>
    {take && <dl className="student-recording__metadata"><div><dt>File</dt><dd>{take.file.name}</dd></div>
      <div><dt>Duration</dt><dd>{recordingTime(take.durationMs)}</dd></div><div><dt>Size</dt><dd>{recordingSize(take.sizeBytes)}</dd></div>
      <div><dt>Recorded format</dt><dd>{take.mimeType}</dd></div></dl>}
    <p>Only the latest take is selected. Re-recording removes the previous selection.</p>
  </section>
}
