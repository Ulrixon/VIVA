import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router'
import SubmissionWorkDetails from '../components/SubmissionWorkDetails'
import type { SubmissionWorkApi, SubmissionWorkDetail } from '../lib/submissionWorkApi'
import RecordingAnswerCard from '../components/RecordingAnswerCard'
import SubmissionUpload from '../components/SubmissionUpload'
import type { SubmissionUploadSelection } from '../components/SubmissionUpload'
import type { RecordingAnswerState, RestoredRecordingAnswer } from '../components/RecordingAnswerCard'
import type { RecordedExamTake } from '../hooks/useExamRecorder'
import { reportLinkExpired } from '../lib/submissionReport'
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

export interface StudentExamRecordingPageProps { studentId: string; examId: string; api: StudentRecordingApi | null; uploadApi?: SubmissionUploadApi | null; reviewApi?: SubmissionWorkApi | null }
type RecordingLoadState = { api: StudentRecordingApi; attempt: number; exam: StudentRecordingExam | null; error: string | null }

/** Normal exams use real student-safe content and authenticated cloud upload; practice is explicit. */
export default function StudentExamRecordingPage(props: StudentExamRecordingPageProps) {
  return <StudentRecordingLoader key={props.studentId + ':' + props.examId} {...props} />
}

function StudentRecordingLoader({ studentId, examId, api, uploadApi, reviewApi }: StudentExamRecordingPageProps) {
  const [confirmed, setConfirmed] = useState<SubmissionUploadReceipt | null>(null)
  const [replacing, setReplacing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<RecordingLoadState | null>(null)
  useEffect(() => {
    if (!api) return
    const request = new AbortController()
    api.load(examId, request.signal).then((exam) => {
      if (request.signal.aborted) return
      if (exam.examId !== examId || (examId === 'practice' ? exam.contentSource !== 'mock' : exam.contentSource !== 'api')) {
        setLoaded({ api, attempt, exam: null, error: 'The exam response could not be verified. Return to My Exams and try again.' }); return
      }
      setLoaded({ api, attempt, exam, error: null })
    }, (failure) => {
      if (!request.signal.aborted) setLoaded({ api, attempt, exam: null, error: failure instanceof ApiClientError ? failure.message : 'The recording page could not be loaded. Try again.' })
    })
    return () => request.abort()
  }, [api, examId, attempt])
  const current = api && loaded?.api === api && loaded.attempt === attempt ? loaded : null
  if (current?.exam) {
    const exam = current.exam
    const saved = confirmed ? { submissionId: confirmed.submissionId, status: confirmed.backendStatus ?? 'uploaded',
      submittedAt: confirmed.submittedAt, hasReport: true } as NonNullable<StudentRecordingExam['submission']> : exam.submission
    if (saved && !replacing) return <StudentSubmittedWork exam={exam} submission={saved} reviewApi={reviewApi ?? null}
      onReplace={exam.allowMultipleAttempts && exam.canSubmit && !confirmed ? () => setReplacing(true) : undefined} />
    return <RecordingAnswers key={studentId + ':' + examId} studentId={studentId} exam={exam}
      cloudUploadApi={uploadApi ?? null} onCloudSubmitted={(receipt) => { setConfirmed(receipt); setReplacing(false) }} />
  }
  return <section className="student-recording"><Link to="/student">← My Exams</Link><h1>Take Your Oral Exam</h1>
    {!api ? <p role="alert">The exam service is not configured. Return to My Exams or use Practice recording.</p>
      : current?.error ? <><p role="alert">{current.error}</p><button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry loading exam</button></>
      : <p role="status">Loading your exam…</p>}</section>
}

/** Re-read saved cloud work; no local receipt or selected File can masquerade as this view. */
export function StudentSubmittedWork({ exam, submission, reviewApi, onReplace }: {
  exam: StudentRecordingExam
  submission: NonNullable<StudentRecordingExam['submission']>
  reviewApi: SubmissionWorkApi | null
  onReplace?: () => void
}) {
  const scope = useMemo(() => ({ reviewApi, id: submission.submissionId }), [reviewApi, submission.submissionId])
  const current = useRef(scope)
  const receiptHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { receiptHeading.current?.focus() }, [submission.submissionId])
  useLayoutEffect(() => { current.current = scope }, [scope])
  const [view, setView] = useState<{ scope: object; work: SubmissionWorkDetail | null; denied: boolean } | null>(null)
  const [, refreshClock] = useState(0)
  const work = view?.scope === scope && !view.denied ? view.work : null
  const report = work?.report ?? null
  const onLoaded = useCallback((value: SubmissionWorkDetail) => {
    if (current.current !== scope || value.playback.submissionId !== scope.id || value.playback.examId !== exam.examId) return
    setView({ scope, work: value, denied: false })
  }, [scope, exam.examId])
  const onDenied = useCallback(() => {
    if (current.current === scope) setView({ scope, work: null, denied: true })
  }, [scope])
  useEffect(() => {
    if (!report) return
    const wait = Date.parse(report.expiresAt) - Date.now()
    if (wait <= 0) return
    const timer = setTimeout(() => refreshClock((value) => value + 1), Math.min(wait, 2_147_483_647))
    return () => clearTimeout(timer)
  }, [report])
  return <section className="student-recording">
    <Link to="/student">← My Exams</Link><h1 tabIndex={-1} ref={receiptHeading}>Submitted</h1>
    <p>Your video{submission.hasReport ? ' and report have' : ' has'} been recorded for {exam.title}. Submission #{submission.submissionId}.</p>
    <p>Submitted {new Date(submission.submittedAt).toLocaleString()} · {submission.status.replaceAll('_', ' ')}.</p>
    <p>Processing and grading happen after submission. You do not need to submit again while they run.</p>
    {reviewApi ? <SubmissionWorkDetails key={submission.submissionId} submissionId={submission.submissionId} reviewApi={reviewApi}
      examTitle={exam.title} examId={exam.examId} onWorkLoaded={onLoaded} onAccessFailure={onDenied} />
      : <p role="alert">Your submission is saved, but its viewing service is unavailable. Return to My Exams to check its status.</p>}
    {report && <section className="student-recording__card" aria-label="Final submitted PDF preview"><h2>Final PDF report</h2>
      {!reportLinkExpired(report) ? <iframe src={report.url} title="Final submitted PDF report" referrerPolicy="no-referrer"
        className="student-recording__submitted-pdf" />
        : <p>The PDF viewing link has expired. Use Refresh report link above to view it again.</p>}
      <p>If the inline viewer is unavailable, use Open PDF report or Download PDF report above. These show the saved cloud file.</p>
    </section>}
    {onReplace && <button type="button" onClick={onReplace}>Record a replacement response</button>}
  </section>
}

export function RecordingAnswers({ studentId, exam, cloudUploadApi = null, onCloudSubmitted }: { studentId: string; exam: StudentRecordingExam; cloudUploadApi?: SubmissionUploadApi | null; onCloudSubmitted?: (receipt: SubmissionUploadReceipt) => void }) {
  const practice = exam.contentSource === 'mock' && exam.examId === 'practice'
  const [mode, setMode] = useState<RecordingMode>('whole-exam')
  const [stage, setStage] = useState<'prepare' | 'upload'>('prepare')
  const preparePanel = useRef<HTMLElement>(null)
  const activeAnswerPanel = useRef<HTMLDivElement>(null)
  const uploadPanel = useRef<HTMLElement>(null)
  const movedStage = useRef(false)
  useLayoutEffect(() => {
    if (!movedStage.current) return
    const panel = (stage === 'prepare' ? preparePanel : uploadPanel).current
    const focusTarget = panel?.querySelector<HTMLElement>('h2[tabindex="-1"]') ?? panel
    focusTarget?.focus()
  }, [stage])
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
  const receiptStore = useMemo(() => practice ? createDemoSubmissionReceiptStore(context) : null, [context, practice])
  const uploadApi = useMemo(() => receiptStore ? createMockSubmissionUploadApi({ persistReceipt: async (receipt, signal) => { await receiptStore.save(receipt, signal) } }) : cloudUploadApi, [receiptStore, cloudUploadApi])
  useEffect(() => {
    mounted.current = true
    const load = new AbortController()
    store.load(load.signal).then((draft) => { if (!load.signal.aborted) { setSaved(draft); setDraftLoading(false) } }, () => {
      if (!load.signal.aborted) { setMessage('Saved drafts could not be checked. Your current files are retained. You can still record, select files and submit when the service is available.'); setDraftLoading(false) }
    })
    receiptStore?.load(load.signal).then((receipt) => { if (!load.signal.aborted) setSavedReceipt(receipt) }, () => { /* Recording and explicit draft save remain usable when receipt storage is unavailable. */ })
    return () => { mounted.current = false; load.abort(); request.current?.abort() }
  }, [store, receiptStore])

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
  function showStage(next: typeof stage) {
    if (next === stage || busy || lock.current || uploadLock.current || captureOwner.current) return
    const leaving = stage === 'prepare' ? preparePanel : uploadPanel
    leaving.current?.querySelectorAll('video').forEach((video) => video.pause())
    movedStage.current = true
    setStage(next)
  }
  const activeKey = mode === 'whole-exam' ? 'whole' : questionIds[questionIndex]
  const selected = answers[activeKey]
  const useWholeFile = mode === 'whole-exam' && uploadSelection.videoSource === 'file'
  const selectedFile = mode === 'per-question' ? uploadSelection.questionFiles?.[activeKey]
    : useWholeFile ? uploadSelection.externalVideo : null
  const supportsQuestions = practice || !!uploadApi?.supportsPerQuestion
  function selectMode(next: RecordingMode) { if (!busy && !captureOwner.current && !lock.current && !uploadLock.current) { setMode(next); setError('') } }
  function selectQuestion(index: number, revealRecorder = false) {
    if (busy || captureOwner.current || lock.current || uploadLock.current) return
    if (!revealRecorder) { setQuestionIndex(index); return }

    // Reveal the selected card before focusing it, including when this question is already current.
    flushSync(() => setQuestionIndex(index))
    const heading = activeAnswerPanel.current?.querySelector('h2')
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: 'start' })
  }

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
        await receiptStore?.remove(controller.signal)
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
    if (!supportsQuestions && saved.mode === 'per-question') { setError('Question-video uploads are unavailable. Your saved draft is retained.'); return }
    if (!replaceSaved && (Object.values(answers).some((answer) => answer.take || answer.transcript) ||
      uploadSelection.report || uploadSelection.externalVideo || Object.keys(uploadSelection.questionFiles ?? {}).length)) { setReplaceSaved(true); return }
    setInitial(Object.fromEntries(saved.answers.map((answer) => [answer.questionId ?? 'whole', { take: answer.take, transcript: answer.transcript }])))
    const selection = saved.uploadSelection ?? { report: null, externalVideo: null, videoSource: 'recording' as const }
    setUploadSelection(selection); setInitialUploadSelection(selection)
    setAnswers({}); setMode(saved.mode); setQuestionIndex(0); setEpoch((value) => value + 1)
    setReplaceSaved(false); setError(''); setMessage('Saved draft loaded. Review the recordings and report before uploading.')
  }
  const uploadBusyChange = useCallback((pending: boolean) => {
    if (pending && (lock.current || captureOwner.current || uploadLock.current)) throw new Error('Another operation is pending')
    uploadLock.current = pending
    if (mounted.current) setUploadBusy(pending)
  }, [])

  return <section className="student-recording" data-node-id="10:205">
    <nav aria-label="Breadcrumb"><Link to="/student">My Exams</Link><span aria-hidden="true">›</span><span>Exam response</span></nav>
    <header className="student-recording__heading"><h1>{exam.title}</h1>
      <p>{practice ? 'Practice exam' : `Course #${exam.courseId}`} · {exam.dueAt ? `Due ${studentExamDeadline(exam.dueAt)}` : 'No due date'}</p></header>
    {practice && <p className="student-recording__mock" role="note"><strong>Practice submission.</strong> Try every step here. Only this browser keeps the practice receipt.</p>}
    {!practice && !exam.canSubmit && <p role="alert">This exam is currently closed for new submissions. Your saved draft is kept. Return to My Exams or contact your instructor.</p>}
    <div className="student-recording__stages" role="group" aria-label="Submission steps">
      <button type="button" aria-current={stage === 'prepare' ? 'step' : undefined} aria-controls="response-prepare"
        disabled={busy && stage !== 'prepare'} onClick={() => showStage('prepare')}>Prepare response</button>
      <button type="button" aria-current={stage === 'upload' ? 'step' : undefined} aria-controls="response-upload"
        disabled={busy && stage !== 'upload'} onClick={() => showStage('upload')}>Upload and submit</button>
    </div>
    {(recordingBusy || speechBusy) && <p role="status">Stop recording and let the transcript finish to continue to upload.</p>}
    <section ref={preparePanel} id="response-prepare" hidden={stage !== 'prepare'} tabIndex={-1} aria-labelledby="prepare-title">
      <div className="student-recording__instructions">
        <h2 id="prepare-title" tabIndex={-1}>Prepare response</h2>
        <p>{exam.instructions}</p>
        <p>Already have your video files? Choose your answer format, then open <strong>Upload and submit</strong> to attach them.</p>
      </div>
      <div className="student-recording__columns">
        <div className="student-recording__main">
          <section className="student-recording__card" aria-label={practice ? "Sample exam questions" : "Exam questions"}><h2>Exam prompts</h2><ol>{exam.questions.map((question, index) =>
            <li key={question.id}><span className="student-recording__question-label">Question {index + 1}</span><p>{question.prompt}</p>
              {mode === 'per-question' && <button type="button" disabled={busy} aria-current={questionIndex === index ? 'step' : undefined}
                onClick={() => selectQuestion(index, true)}>{answers[question.id]?.take || uploadSelection.questionFiles?.[question.id] ? 'Review' : 'Answer'} question {index + 1}</button>}</li>)}</ol></section>
          {supportsQuestions && <fieldset className="student-recording__mode" disabled={busy}>
            <legend>How would you like to answer?</legend>
            <label><input type="radio" name="recording-mode" value="whole-exam" checked={mode === 'whole-exam'} onChange={() => selectMode('whole-exam')} /> One video for the whole exam</label>
            <label><input type="radio" name="recording-mode" value="per-question" checked={mode === 'per-question'} onChange={() => selectMode('per-question')} /> Separate video for each question</label>
            <p>Each mode keeps its own recordings. Stop recording and finish transcription before switching.</p>
          </fieldset>}
          <label className="student-recording__transcription"><input type="checkbox" checked={transcriptionEnabled} disabled={operation !== null}
            onChange={(event) => setTranscriptionEnabled(event.currentTarget.checked)} /> Enable live transcript while recording</label>
          <p className="student-recording__privacy">Optional speech recognition may process audio through your browser provider and may use the browser’s default microphone. You can always type instead.</p>
          {mode === 'per-question' && <nav className="student-recording__question-nav" aria-label="Question recording navigation">
            <button type="button" disabled={busy || questionIndex === 0} onClick={() => selectQuestion(questionIndex - 1)}>Previous question</button>
            <strong>Question {questionIndex + 1} of {questionIds.length}</strong>
            <button type="button" disabled={busy || questionIndex === questionIds.length - 1} onClick={() => selectQuestion(questionIndex + 1)}>Next question</button>
          </nav>}
          {['whole', ...questionIds].map((key) => <div key={key + ':' + epoch} ref={activeKey === key ? activeAnswerPanel : undefined} hidden={activeKey !== key} className="student-recording__answer">
            <RecordingAnswerCard answerKey={key} contextKey={studentId + ':' + exam.examId + ':' + epoch}
              description={key === 'whole' ? 'One video answers every question. Stop and review the sound and picture.'
                : `Record only question ${questionIds.indexOf(key) + 1}: ${exam.questions.find((question) => question.id === key)?.prompt}`}
              active={stage === 'prepare' && activeKey === key} disabled={draftLoading || uploadBusy || operation !== null || (recordingBusy && !['recording', 'requesting', 'stopping'].includes(answers[key]?.status))}
              transcriptionEnabled={transcriptionEnabled} initial={initial[key]} onChange={report} claimCapture={claimCapture} releaseCapture={releaseCapture} />
          </div>)}
        </div>
        <aside className="student-recording__aside" aria-label="Recording selection and checklist">
          <RecordingHandoff take={useWholeFile ? null : selected?.take ?? null} selectedFile={selectedFile}
            questionNumber={mode === 'per-question' ? questionIndex + 1 : undefined} />
          <section className="student-recording__card"><h2>Your devices and recordings</h2><p>Camera and microphone turn on when you choose Record. Switching tabs stops active capture. Save your draft before leaving to keep a completed take.</p></section>
        </aside>
      </div>
      <button className="student-recording__continue" type="button" disabled={busy} onClick={() => showStage('upload')}>Continue to upload</button>
    </section>
    <section ref={uploadPanel} id="response-upload" hidden={stage !== 'upload'} tabIndex={-1} aria-label="Upload and submit">
      {uploadApi ? <SubmissionUpload key={'upload:' + epoch} context={context} mode={mode} recordings={recordings} api={uploadApi}
        disabled={draftLoading || operation !== null || recordingBusy || speechBusy || (!practice && !exam.canSubmit)}
        disabledReason={!practice && !exam.canSubmit ? 'This exam is closed for new submissions. You can save a local draft or return to My Exams.' : undefined}
        initialSelection={initialUploadSelection}
        onSelectionChange={setUploadSelection} onBusyChange={uploadBusyChange} onSubmitted={(receipt) => {
          if (practice) setSavedReceipt(receipt); else onCloudSubmitted?.(receipt)
        }} /> : <p role="alert">The cloud upload service is not configured. Your local draft can still be saved; no submission has been made.</p>}
    </section>
    <section className="student-recording__card student-recording__draft"><h2>Save your progress</h2>
      <p>Save a draft to return on this device. {practice ? 'Practice drafts and receipts stay in this browser.' :
        <>Your instructor receives your work after you choose <strong>Submit answers</strong> and see your receipt.</>}</p>
      <button type="button" disabled={busy} onClick={() => void perform('save')}>{operation === 'save' ? 'Saving draft…' : 'Save draft'}</button>
      {draftLoading && <p role="status">Checking saved draft…</p>}
      {saved && <><p>Saved draft available · {new Date(saved.savedAt).toLocaleString()}</p>
        <button type="button" disabled={busy} onClick={loadSaved}>{replaceSaved ? 'Replace current work with saved draft' : 'Load saved draft'}</button>
        {replaceSaved && <button type="button" disabled={busy} onClick={() => setReplaceSaved(false)}>Cancel loading draft</button>}
        <button type="button" disabled={busy} onClick={() => void perform('delete')}>{operation === 'delete' ? 'Deleting…' : 'Delete saved draft'}</button></>}
    </section>
    {error && <p role="alert" className="student-recording__feedback">{error}</p>}
    {message && <p role="status" className="student-recording__feedback">{message}</p>}
    {savedReceipt && <section className="student-recording__card student-recording__receipt" aria-label="Saved demo submission"><h2>Submitted (demo)</h2>
      <p>{savedReceipt.uploads.length} verified files · {savedReceipt.submissionId}</p>
      <p>Latest demo receipt: {new Date(savedReceipt.submittedAt).toLocaleString()}. Saved on this device and restored after refresh. Your hosted exam status is unchanged.</p>
      <button type="button" disabled={busy} onClick={() => void perform('clear-receipt')}>Clear local demo receipt</button>
    </section>}
  </section>
}

export function RecordingHandoff({ take, selectedFile, questionNumber }: {
  take: RecordedExamTake | null; selectedFile?: File | null; questionNumber?: number
}) {
  return <section className="student-recording__card" aria-labelledby="recording-selection-heading" data-node-id="10:269">
    <h2 id="recording-selection-heading">{questionNumber ? `Your video for question ${questionNumber}` : 'Your video'}</h2>
    {selectedFile ? <>
      <p role="status">Selected file · {selectedFile.name}</p>
      <p>{recordingSize(selectedFile.size)} · Preview it in Upload and submit.</p>
    </> : <>
      <p role="status">{take ? 'Latest take selected · not submitted' : 'No recording selected'}</p>
      {take && <dl className="student-recording__metadata"><div><dt>File</dt><dd>{take.file.name}</dd></div>
        <div><dt>Duration</dt><dd>{recordingTime(take.durationMs)}</dd></div><div><dt>Size</dt><dd>{recordingSize(take.sizeBytes)}</dd></div>
        <div><dt>Recorded format</dt><dd>{take.mimeType}</dd></div></dl>}
      <p>Only the latest take is selected. Re-recording removes the previous selection.</p>
    </>}
  </section>
}
