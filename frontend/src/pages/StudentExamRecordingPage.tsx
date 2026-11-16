import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import RecordingAnswerCard from '../components/RecordingAnswerCard'
import SubmissionUpload from '../components/SubmissionUpload'
import type { SubmissionUploadSelection } from '../components/SubmissionUpload'
import type { RecordingAnswerState, RestoredRecordingAnswer } from '../components/RecordingAnswerCard'
import type { RecordedExamTake } from '../hooks/useExamRecorder'
import { ApiClientError } from '../lib/authenticatedApiClient'
import { recordingSize, recordingTime } from '../lib/examRecorderPresentation'
import { studentExamDeadline } from '../lib/studentExamPresentation'
import type { StudentRecordingApi, StudentRecordingExam } from '../lib/studentRecordingApi'
import type { RecordingAnswer, RecordingMode } from '../lib/recordingSubmission'
import { createBrowserRecordingDraftStore, RecordingDraftError } from '../lib/recordingDraft'
import type { RecordingDraft } from '../lib/recordingDraft'
import { createMockSubmissionUploadApi } from '../lib/submissionApi'
import { createDemoSubmissionReceiptStore } from '../lib/submissionReceiptStore'
import type { SubmissionUploadApi, SubmissionUploadReceipt } from '../lib/submissionUpload'
import './StudentExamRecordingPage.css'

export interface StudentExamRecordingPageProps {
  studentId: string; examId: string; api: StudentRecordingApi | null
  /** The hosted uploader; null or absent keeps the local demo uploader. */
  uploadApi?: SubmissionUploadApi | null
}
type RecordingLoadState = { api: StudentRecordingApi; attempt: number; exam: StudentRecordingExam | null; error: string | null }

/** The real student role/session boundary is in App/StudentHome; only questions are mocked. */
export default function StudentExamRecordingPage({ studentId, examId, api, uploadApi = null }: StudentExamRecordingPageProps) {
  return <StudentRecordingLoader key={studentId + ':' + examId} studentId={studentId} examId={examId} api={api} uploadApi={uploadApi} />
}

function StudentRecordingLoader({ studentId, examId, api, uploadApi }: StudentExamRecordingPageProps & { uploadApi: SubmissionUploadApi | null }) {
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<RecordingLoadState | null>(null)
  useEffect(() => {
    if (!api) return
    const request = new AbortController()
    api.load(examId, request.signal).then((exam) => {
      if (request.signal.aborted) return
      // Practice is always synthetic; an assigned exam may carry its saved questions.
      if (exam.examId !== examId || (exam.contentSource !== 'mock' && (exam.contentSource !== 'exam' || examId === 'practice'))) {
        setLoaded({ api, attempt, exam: null, error: 'The exam response could not be verified. Return to My Exams and try again.' }); return
      }
      setLoaded({ api, attempt, exam, error: null })
    }, (failure) => {
      if (!request.signal.aborted) setLoaded({ api, attempt, exam: null, error: failure instanceof ApiClientError ? failure.message : 'The recording page could not be loaded. Try again.' })
    })
    return () => request.abort()
  }, [api, examId, attempt])
  const current = api && loaded?.api === api && loaded.attempt === attempt ? loaded : null
  if (current?.exam) return <RecordingAnswers key={studentId + ':' + examId} studentId={studentId} exam={current.exam} hostedUploads={uploadApi} />
  return <section className="student-recording"><Link to="/student">← My Exams</Link><h1>Take Your Oral Exam</h1>
    {!api ? <p role="alert">The exam service is not configured. Return to My Exams or use Practice recording.</p>
      : current?.error ? <><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry loading exam</button></>
      : <p role="status">Loading your exam…</p>}</section>
}

export function RecordingAnswers({ studentId, exam, hostedUploads = null }: { studentId: string; exam: StudentRecordingExam; hostedUploads?: SubmissionUploadApi | null }) {
  const [mode, setMode] = useState<RecordingMode>('whole-exam')
  const [questionIndex, setQuestionIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, RecordingAnswerState>>({})
  const [transcriptionEnabled, setTranscriptionEnabled] = useState(false)
  const [operation, setOperation] = useState<'save' | 'delete' | 'clear-receipt' | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const uploadLock = useRef(false)
  const [uploadSelection, setUploadSelection] = useState<SubmissionUploadSelection>({ report: null, externalVideo: null, videoSource: 'recording' })
  const [initialUploadSelection, setInitialUploadSelection] = useState<SubmissionUploadSelection>({ report: null, externalVideo: null, videoSource: 'recording' })
  const [savedReceipt, setSavedReceipt] = useState<SubmissionUploadReceipt | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<RecordingDraft | null>(null)
  const [draftLoading, setDraftLoading] = useState(true)
  const [initial, setInitial] = useState<Record<string, RestoredRecordingAnswer>>({})
  const [epoch, setEpoch] = useState(0)
  const [replaceSaved, setReplaceSaved] = useState(false)
  const lock = useRef(false)
  const captureOwner = useRef<string | null>(null)
  const mounted = useRef(false)
  const request = useRef<AbortController | null>(null)
  const questionIds = useMemo(() => exam.questions.map((question) => question.id), [exam.questions])
  const context = useMemo(() => ({ studentId, examId: exam.examId, questionIds }), [studentId, exam.examId, questionIds])
  const store = useMemo(() => createBrowserRecordingDraftStore(context), [context])
  const receiptStore = useMemo(() => createDemoSubmissionReceiptStore(context), [context])
  const uploadApi = useMemo(() => hostedUploads ?? createMockSubmissionUploadApi({ persistReceipt: async (receipt, signal) => { await receiptStore.save(receipt, signal) } }), [hostedUploads, receiptStore])
  // Hosted submissions live in the database; the browser keeps no receipt of them.
  const hosted = !uploadApi.demo
  const perQuestion = uploadApi.supportsPerQuestion
  const savedQuestions = exam.contentSource === 'exam'
  useEffect(() => {
    mounted.current = true
    const load = new AbortController()
    store.load(load.signal).then((draft) => { if (!load.signal.aborted) { setSaved(draft); setDraftLoading(false) } }, () => {
      if (!load.signal.aborted) { setMessage('Saved drafts could not be checked. You can still record and submit the demo.'); setDraftLoading(false) }
    })
    if (!hosted) receiptStore.load(load.signal).then((receipt) => { if (!load.signal.aborted) setSavedReceipt(receipt) }, () => { /* Recording and explicit draft save remain usable when receipt storage is unavailable. */ })
    return () => { mounted.current = false; load.abort(); request.current?.abort() }
  }, [store, receiptStore, hosted])

  const report = useCallback((key: string, value: RecordingAnswerState) => {
    if (!['requesting', 'recording', 'stopping'].includes(value.status) && captureOwner.current === key) captureOwner.current = null
    setAnswers((previous) => {
    const old = previous[key]
    if (old?.take === value.take && old.transcript === value.transcript && old.status === value.status && old.speechBusy === value.speechBusy) return previous
    return { ...previous, [key]: value }
    })
  }, [])
  const claimCapture = useCallback((key: string) => {
    if (lock.current || uploadLock.current || captureOwner.current !== null) return false
    captureOwner.current = key; return true
  }, [])
  const releaseCapture = useCallback((key: string) => { if (captureOwner.current === key) captureOwner.current = null }, [])
  const recordingBusy = Object.values(answers).some((answer) => ['requesting', 'recording', 'stopping'].includes(answer.status))
  const speechBusy = Object.values(answers).some((answer) => answer.speechBusy)
  const busy = draftLoading || operation !== null || uploadBusy || recordingBusy || speechBusy
  const activeKey = mode === 'whole-exam' ? 'whole' : questionIds[questionIndex]
  const selected = answers[activeKey]
  function selectMode(next: RecordingMode) {
    if (next === 'per-question' && !perQuestion) return
    if (!busy && !captureOwner.current && !lock.current && !uploadLock.current) { setMode(next); setError('') }
  }
  function selectQuestion(index: number) { if (!busy && !captureOwner.current && !lock.current && !uploadLock.current) setQuestionIndex(index) }

  const recordings = useMemo<RecordingAnswer[]>(() => {
    const keys = mode === 'whole-exam' ? ['whole'] : questionIds
    return keys.flatMap((key) => {
      const answer = answers[key]
      return answer?.take ? [{ questionId: key === 'whole' ? null : key, take: answer.take, transcript: answer.transcript }] : []
    })
  }, [mode, questionIds, answers])
  function draft(): RecordingDraft {
    return { ...context, mode, savedAt: new Date().toISOString(), answers: Object.entries(answers).map(([key, answer]) => ({
      questionId: key === 'whole' ? null : key,
      take: answer.take ? { file: answer.take.file, mimeType: answer.take.mimeType, sizeBytes: answer.take.sizeBytes,
        durationMs: answer.take.durationMs, recordedAt: answer.take.recordedAt } : null,
      transcript: answer.transcript,
    })), uploadSelection }
  }
  async function perform(kind: 'save' | 'delete' | 'clear-receipt') {
    if (lock.current || uploadLock.current || captureOwner.current || busy) return
    lock.current = true; setOperation(kind); setError(''); setMessage('')
    const controller = new AbortController(); request.current = controller
    try {
      if (kind === 'save') {
        const result = await store.save(draft(), controller.signal)
        if (mounted.current && !controller.signal.aborted) { setSaved(result); setMessage('Draft saved on this device. It has not been submitted.') }
      } else if (kind === 'delete') {
        await store.remove(controller.signal)
        if (mounted.current && !controller.signal.aborted) { setSaved(null); setMessage('Saved draft deleted from this device. Current recordings are still selected.') }
      } else {
        await receiptStore.remove(controller.signal)
        if (mounted.current && !controller.signal.aborted) { setSavedReceipt(null); setMessage('Local demo receipt cleared. Hosted exam records are unchanged.') }
      }
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) setError(failure instanceof RecordingDraftError ? failure.message
        : 'Browser storage could not be changed. Your current recordings are still selected. Check site storage and try again.')
    } finally {
      lock.current = false
      if (mounted.current && !controller.signal.aborted) setOperation(null)
    }
  }
  function loadSaved() {
    if (!saved || busy || lock.current || captureOwner.current || uploadLock.current) return
    if (!replaceSaved && Object.values(answers).some((answer) => answer.take || answer.transcript)) { setReplaceSaved(true); return }
    setInitial(Object.fromEntries(saved.answers.map((answer) => [answer.questionId ?? 'whole', { take: answer.take, transcript: answer.transcript }])))
    const selection = saved.uploadSelection ?? { report: null, externalVideo: null, videoSource: 'recording' as const }
    setUploadSelection(selection); setInitialUploadSelection(selection)
    setAnswers({}); setMode(perQuestion ? saved.mode : 'whole-exam'); setQuestionIndex(0); setEpoch((value) => value + 1)
    setReplaceSaved(false); setError(''); setMessage('Saved draft loaded. Review the recordings and report before uploading.')
  }
  const uploadBusyChange = useCallback((pending: boolean) => {
    if (pending && (lock.current || captureOwner.current || uploadLock.current)) throw new Error('Another operation is pending')
    uploadLock.current = pending
    if (mounted.current) setUploadBusy(pending)
  }, [])

  return <section className="student-recording" data-node-id="10:205">
    <nav aria-label="Breadcrumb"><Link to="/student">My Exams</Link><span aria-hidden="true">›</span><span>{exam.title}</span></nav>
    <header className="student-recording__heading"><h1>Take Your Oral Exam</h1><p>Choose how to record, review each answer, save a draft, then submit your answers.</p></header>
    {hosted
      ? <p className="student-recording__mock" role="note"><strong>{savedQuestions ? 'Real submission.' : 'Sample questions · real submission.'}</strong>{' '}
        {savedQuestions ? '' : 'The questions are samples, but '}Submit answers uploads your video and PDF report and submits this exam.</p>
      : <p className="student-recording__mock" role="note"><strong>{savedQuestions ? 'Demo submission.' : 'Demo exam · mock submission.'}</strong>{' '}
        {savedQuestions ? 'These are your instructor’s questions. ' : 'Questions are samples. '}Submit answers returns a mock receipt; it does not upload to R2 or change your hosted exam status.</p>}
    <fieldset className="student-recording__mode" disabled={busy}>
      <legend>How would you like to answer?</legend>
      <label><input type="radio" name="recording-mode" value="whole-exam" checked={mode === 'whole-exam'} onChange={() => selectMode('whole-exam')} /> One video for the whole exam</label>
      <label><input type="radio" name="recording-mode" value="per-question" checked={mode === 'per-question'} disabled={!perQuestion}
        onChange={() => selectMode('per-question')} /> Separate video for each question</label>
      <p>{perQuestion ? 'Each mode keeps its own recordings. Stop recording and finish transcription before switching.'
        : 'Submitted exams take one video for the whole exam, so separate videos per question are not available.'}</p>
    </fieldset>
    <label className="student-recording__transcription"><input type="checkbox" checked={transcriptionEnabled} disabled={operation !== null}
      onChange={(event) => setTranscriptionEnabled(event.currentTarget.checked)} /> Enable live transcript while recording</label>
    <p className="student-recording__privacy">Optional speech recognition may process audio through your browser provider and may use the browser’s default microphone. You can always type instead.</p>
    <div className="student-recording__columns">
      <div className="student-recording__main">
        <section className="student-recording__card" aria-labelledby="recording-exam-title" data-node-id="10:212">
          <h2 id="recording-exam-title">{exam.title}</h2><p>{exam.examId === 'practice' ? 'Practice session' : `Course #${exam.courseId}`} · {exam.dueAt ? `Due ${studentExamDeadline(exam.dueAt)}` : 'No due date'}</p>
          <p>{exam.instructions}</p>
        </section>
        <section className="student-recording__card" aria-label={savedQuestions ? 'Exam questions' : 'Sample exam questions'}><h2>Exam prompts</h2><ol>{exam.questions.map((question, index) =>
          <li key={question.id}><span className="student-recording__question-label">Question {index + 1}</span><p>{question.prompt}</p>
            {mode === 'per-question' && <button type="button" disabled={busy} aria-current={questionIndex === index ? 'step' : undefined}
              onClick={() => selectQuestion(index)}>{answers[question.id]?.take ? 'Review' : 'Answer'} question {index + 1}</button>}</li>)}</ol></section>
        {mode === 'per-question' && <nav className="student-recording__question-nav" aria-label="Question recording navigation">
          <button type="button" disabled={busy || questionIndex === 0} onClick={() => selectQuestion(questionIndex - 1)}>Previous question</button>
          <strong>Question {questionIndex + 1} of {questionIds.length}</strong>
          <button type="button" disabled={busy || questionIndex === questionIds.length - 1} onClick={() => selectQuestion(questionIndex + 1)}>Next question</button>
        </nav>}
        {['whole', ...questionIds].map((key) => <div key={key + ':' + epoch} hidden={activeKey !== key} className="student-recording__answer">
          <RecordingAnswerCard answerKey={key} contextKey={studentId + ':' + exam.examId + ':' + epoch}
            description={key === 'whole' ? 'One video answers every question. Stop and review the sound and picture.'
              : `Record only question ${questionIds.indexOf(key) + 1}: ${exam.questions.find((question) => question.id === key)?.prompt}`}
            active={activeKey === key} disabled={draftLoading || uploadBusy || operation !== null || (recordingBusy && !['recording', 'requesting', 'stopping'].includes(answers[key]?.status))}
            transcriptionEnabled={transcriptionEnabled} initial={initial[key]} onChange={report} claimCapture={claimCapture} releaseCapture={releaseCapture} />
        </div>)}
      </div>
      <aside className="student-recording__aside" aria-label="Recording selection and checklist">
        <RecordingHandoff take={selected?.take ?? null} />
        <SubmissionUpload key={'upload:' + epoch} context={context} mode={mode} recordings={recordings} api={uploadApi}
          disabled={draftLoading || operation !== null || recordingBusy || speechBusy} initialSelection={initialUploadSelection}
          onSelectionChange={setUploadSelection} onBusyChange={uploadBusyChange} onSubmitted={setSavedReceipt} />
        <section className="student-recording__card"><h2>Save your progress</h2>
          <p>Save draft keeps videos, transcripts and selected report in this browser for this student and exam, including both recording modes. It does not submit them. On a shared device, delete the saved draft when finished.</p>
          <button type="button" disabled={busy} onClick={() => void perform('save')}>{operation === 'save' ? 'Saving draft…' : 'Save draft'}</button>
          {draftLoading && <p role="status">Checking saved draft…</p>}
          {saved && <><p>Saved draft available · {new Date(saved.savedAt).toLocaleString()}</p>
            <button type="button" disabled={busy} onClick={loadSaved}>{replaceSaved ? 'Replace current work with saved draft' : 'Load saved draft'}</button>
            {replaceSaved && <button type="button" disabled={busy} onClick={() => setReplaceSaved(false)}>Cancel loading draft</button>}
            <button type="button" disabled={busy} onClick={() => void perform('delete')}>{operation === 'delete' ? 'Deleting…' : 'Delete saved draft'}</button></>}
        </section>
        {error && <p role="alert" className="student-recording__feedback">{error}</p>}
        {message && <p role="status" className="student-recording__feedback">{message}</p>}
        {savedReceipt && !savedReceipt.demo && <section className="student-recording__card student-recording__receipt" aria-label="Submitted exam"><h2>Submitted</h2>
          <p>{savedReceipt.uploads.length} verified files · submission #{savedReceipt.submissionId}</p>
          <p>Submitted {new Date(savedReceipt.submittedAt).toLocaleString()}. Transcription starts automatically; check My Exams for your status.</p>
        </section>}
        {savedReceipt?.demo && <section className="student-recording__card student-recording__receipt" aria-label="Saved demo submission"><h2>Submitted (demo)</h2>
          <p>{savedReceipt.uploads.length} verified files · {savedReceipt.submissionId}</p>
          <p>Latest demo receipt: {new Date(savedReceipt.submittedAt).toLocaleString()}. Saved on this device and restored after refresh. Your hosted exam status is unchanged.</p>
          <button type="button" disabled={busy} onClick={() => void perform('clear-receipt')}>Clear local demo receipt</button>
        </section>}
        <section className="student-recording__card"><h2>Your devices and recordings</h2><p>Camera and microphone turn on only after Record. Leaving, signing out or switching tabs stops capture. Unsaved takes may be cleared; use Save draft or Download before leaving.</p></section>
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
