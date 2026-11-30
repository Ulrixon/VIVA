import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ChangeEvent } from 'react'
import type { RecordingAnswer, RecordingMode } from '../lib/recordingSubmission'
import { createSubmissionUploadController, validateSubmissionFile } from '../lib/submissionUpload'
import type { SubmissionUploadApi, SubmissionUploadContext, SubmissionUploadInput, SubmissionUploadReceipt, SubmissionVideo } from '../lib/submissionUpload'
import { createMockSubmissionUploadApi } from '../lib/submissionApi'
import { recordingSize } from '../lib/examRecorderPresentation'
import SelectedSubmissionFilePreview from './SelectedSubmissionFilePreview'
import './SubmissionUpload.css'

export interface SubmissionUploadSelection {
  report: File | null
  externalVideo: File | null
  videoSource: 'recording' | 'file'
  questionFiles?: Readonly<Record<string, File>>
}
export interface SubmissionUploadProps {
  context: SubmissionUploadContext
  mode: RecordingMode
  recordings: readonly RecordingAnswer[]
  api?: SubmissionUploadApi
  disabled?: boolean
  disabledReason?: string
  initialSelection?: Partial<SubmissionUploadSelection>
  onSelectionChange?: (selection: SubmissionUploadSelection) => void
  onBusyChange?: (busy: boolean) => void
  onSubmitted?: (receipt: SubmissionUploadReceipt) => void
}

type SelectedAsset = { id: string; kind: 'video' | 'report'; file: File; questionNumber?: number; phase: string; loadedBytes: number; error: string | null; retryable: boolean }
const INITIAL_SELECTION: SubmissionUploadSelection = { report: null, externalVideo: null, videoSource: 'recording' }
function sameInput(left: SubmissionUploadInput | null, right: SubmissionUploadInput): boolean {
  return left !== null && left.studentId === right.studentId && left.examId === right.examId && left.mode === right.mode &&
    left.report === right.report && left.questionIds.length === right.questionIds.length &&
    left.questionIds.every((id, index) => id === right.questionIds[index]) && left.videos.length === right.videos.length &&
    left.videos.every((video, index) => {
      const other = right.videos[index]
      return video.id === other.id && video.questionId === other.questionId && video.file === other.file &&
        video.transcript === other.transcript && video.durationMs === other.durationMs
    })
}

/** Actor/exam changes remount local selection; no upload begins during render or loading a draft. */
export default function SubmissionUpload(props: SubmissionUploadProps) {
  if (!props.api && props.context.examId !== 'practice') return <section className="submission-upload" aria-label="Submission upload service">
    <h2>Upload and submit answers</h2>
    <p className="submission-upload__error" role="alert">The exam upload service is not configured. Your files have not been submitted. Return to My Exams or contact your instructor.</p>
  </section>
  return <SubmissionUploadSession key={JSON.stringify([props.context.studentId, props.context.examId, props.context.questionIds])} {...props} />
}

function SubmissionUploadSession({ context, mode, recordings, api, disabled = false, disabledReason, initialSelection,
  onSelectionChange, onBusyChange, onSubmitted }: SubmissionUploadProps) {
  const contextKey = JSON.stringify([context.studentId, context.examId, context.questionIds])
  const bound = useMemo<SubmissionUploadContext>(() => {
    const [studentId, examId, questionIds] = JSON.parse(contextKey) as [string, string, string[]]
    return { studentId, examId, questionIds }
  }, [contextKey])
  const mockApi = useMemo(() => createMockSubmissionUploadApi(), [])
  const controller = useMemo(() => createSubmissionUploadController({ context: bound, api: api ?? mockApi }), [bound, api, mockApi])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [selection, setSelection] = useState<SubmissionUploadSelection>(() => ({ ...INITIAL_SELECTION, ...initialSelection,
    videoSource: initialSelection?.videoSource ?? (initialSelection?.externalVideo ? 'file' : 'recording') }))
  const [localBusy, setLocalBusy] = useState(false)
  const [localError, setLocalError] = useState('')
  const [notice, setNotice] = useState('')
  const [lastInput, setLastInput] = useState<SubmissionUploadInput | null>(null)
  const [verifiedInput, setVerifiedInput] = useState<SubmissionUploadInput | null>(null)
  const [reviewedInput, setReviewedInput] = useState<SubmissionUploadInput | null>(null)
  const operation = useRef(false)
  const mounted = useRef(false)
  const request = useRef<AbortController | null>(null)
  const callbacks = useRef({ onSelectionChange, onBusyChange, onSubmitted })
  useLayoutEffect(() => { callbacks.current = { onSelectionChange, onBusyChange, onSubmitted } }, [onSelectionChange, onBusyChange, onSubmitted])
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; request.current?.abort(); controller.cancel() }
  }, [controller])
  const recorded = recordings.map((answer) => ({ id: answer.questionId ?? 'whole', questionId: answer.questionId,
    file: answer.take.file, transcript: answer.transcript, durationMs: answer.take.durationMs }))
  const videos: SubmissionVideo[] = mode === 'per-question' ? bound.questionIds.flatMap<SubmissionVideo>((id) => {
    const file = selection.questionFiles?.[id]
    return file ? [{ id, questionId: id, file, transcript: '', durationMs: null }] : recorded.filter(answer => answer.questionId === id)
  }) : selection.videoSource === 'file'
    ? selection.externalVideo ? [{ id: 'whole', questionId: null, file: selection.externalVideo, transcript: '', durationMs: null }] : []
    : recorded
  const input: SubmissionUploadInput = { ...bound, mode, videos, report: selection.report }
  const busy = localBusy || ['validating', 'uploading', 'finalizing'].includes(snapshot.status)
  const isCurrent = sameInput(lastInput, input)
  const reviewed = sameInput(reviewedInput, input)
  const assets: SelectedAsset[] = [...videos.map((video) => ({ id: video.id, kind: 'video' as const, file: video.file,
    questionNumber: video.questionId === null ? undefined : bound.questionIds.indexOf(video.questionId) + 1 })),
    ...(selection.report ? [{ id: 'report', kind: 'report' as const, file: selection.report }] : [])].map((asset) => {
      const prior = lastInput?.mode === mode && controller.matchesAsset(asset.id, asset.file) ? snapshot.assets.find((row) => row.id === asset.id) : undefined
      return { ...asset, phase: prior?.phase ?? 'idle', loadedBytes: prior?.loadedBytes ?? 0, error: prior?.error ?? null, retryable: prior?.retryable ?? false }
    })
  const expectedVideos = mode === 'whole-exam' ? 1 : bound.questionIds.length
  const complete = videos.length === expectedVideos && selection.report !== null
  const currentVerified = isCurrent && sameInput(verifiedInput, input) &&
    (snapshot.status === 'uploaded' || snapshot.status === 'submitted' || snapshot.errorStage === 'finalization')
  const allVerified = currentVerified && complete && assets.every((asset) => asset.phase === 'verified')
  const receipt = currentVerified ? snapshot.receipt : null

  async function run(action: () => Promise<void>) {
    if (disabled || operation.current) return
    operation.current = true
    let acquired = false
    try {
      try { callbacks.current.onBusyChange?.(true); acquired = true } catch {
        if (mounted.current) setLocalError('Another operation is pending. No upload was started; wait and try again.')
        return
      }
      setLocalBusy(true); setLocalError(''); setNotice('')
      await action()
    } catch (failure) {
      if (mounted.current && ((failure instanceof DOMException && failure.name === 'AbortError') || controller.getSnapshot().status === 'cancelled')) {
        setNotice('Upload cancelled. Your selected files and verified uploads are kept. Cancelling does not undo an operation that already completed.')
      } else if (mounted.current && !controller.getSnapshot().error) {
        setLocalError('The operation could not finish. Your selected files are retained. Review the file status and try again.')
      }
    } finally {
      operation.current = false
      if (mounted.current) setLocalBusy(false)
      if (acquired) {
        try { callbacks.current.onBusyChange?.(false) } catch {
          if (mounted.current) setLocalError('The screen could not release its operation lock. Reload before another upload.')
        }
      }
    }
  }
  function replaceSelection(next: SubmissionUploadSelection) {
    if (disabled || operation.current || busy) return
    try { callbacks.current.onSelectionChange?.({ ...next }) } catch {
      setLocalError('The draft selection could not be updated. Your previous files are retained. Try selecting the file again.'); return
    }
    setSelection(next); setReviewedInput(null); setLocalError(''); setNotice('')
  }
  function chooseFile(kind: 'video' | 'report', event: ChangeEvent<HTMLInputElement>, questionId?: string) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || disabled || operation.current || busy) return
    setReviewedInput(null)
    void run(async () => {
      const validation = new AbortController(); request.current = validation
      try {
        await validateSubmissionFile(file, kind, validation.signal)
        if (!mounted.current || validation.signal.aborted) return
        const next = questionId ? { ...selection, questionFiles: { ...selection.questionFiles, [questionId]: file } }
          : kind === 'report' ? { ...selection, report: file } : { ...selection, externalVideo: file, videoSource: 'file' as const }
        try { callbacks.current.onSelectionChange?.({ ...next }) } catch {
          setLocalError('The draft selection could not be updated. Your previous files are retained. Try selecting the file again.'); return
        }
        setSelection(next)
      } catch {
        if (mounted.current && !validation.signal.aborted) setLocalError(kind === 'report'
          ? 'Choose a non-empty PDF report up to 25 MiB with a valid PDF header. Your previous selection is retained.'
          : 'Choose a non-empty MP4 or WebM video up to 500 MiB. Your previous selection is retained.')
      } finally { if (request.current === validation) request.current = null }
    })
  }
  function upload() {
    void run(async () => {
      const sent = { ...input, questionIds: [...input.questionIds], videos: input.videos.map((video) => ({ ...video })) }
      setLastInput(sent); setReviewedInput(null)
      await controller.upload(sent)
      if (mounted.current) setVerifiedInput(sent)
    })
  }
  function retry() {
    if (!isCurrent || !lastInput) return
    const sent = lastInput
    void run(async () => { await controller.retry(); if (mounted.current) setVerifiedInput(sent) })
  }
  function submit() {
    if (!isCurrent || !allVerified || !reviewed) return
    void run(async () => {
      const result = await controller.finalize()
      if (!mounted.current) return
      try { callbacks.current.onSubmitted?.(result) } catch {
        setNotice('Submission was confirmed, but the screen could not refresh. Keep this receipt and do not submit again.')
      }
    })
  }

  return <SubmissionUploadView mode={mode} demo={(api ?? mockApi).demo} selection={selection} assets={assets} expectedVideos={expectedVideos}
    busy={busy} disabled={disabled} disabledReason={disabledReason} error={localError || (isCurrent ? snapshot.error ?? '' : '')} notice={notice}
    hasRecording={recordings.length > 0} receipt={receipt} reviewed={reviewed} canUpload={complete && !allVerified && !busy && !disabled && receipt === null}
    canRetry={isCurrent && snapshot.errorStage === 'upload' && assets.some((asset) => asset.retryable) && !busy && !disabled}
    canFinalize={isCurrent && allVerified && reviewed && !busy && !disabled && receipt === null}
    canReview={isCurrent && allVerified && !busy && !disabled && receipt === null}
    canCancel={['validating', 'uploading'].includes(snapshot.status)}
    onVideoFile={(event) => chooseFile('video', event)} onReportFile={(event) => chooseFile('report', event)}
    questionIds={bound.questionIds} onQuestionFile={(id, event) => chooseFile('video', event, id)}
    onRemoveQuestionFile={(id) => {
      const questionFiles = { ...selection.questionFiles }
      delete questionFiles[id]
      replaceSelection({ ...selection, questionFiles })
    }}
    onSource={(videoSource) => replaceSelection({ ...selection, videoSource })}
    onRemoveVideo={() => replaceSelection({ ...selection, externalVideo: null, videoSource: 'recording' })}
    onRemoveReport={() => replaceSelection({ ...selection, report: null })}
    onUpload={upload} onRetry={retry} onSubmit={submit} onCancel={() => controller.cancel()}
    onReview={(checked) => { if (!busy && !disabled) setReviewedInput(checked ? input : null) }} />
}

export interface SubmissionUploadViewProps {
  mode: RecordingMode
  demo: boolean
  selection: SubmissionUploadSelection
  assets: readonly SelectedAsset[]
  expectedVideos: number
  hasRecording?: boolean
  busy: boolean
  disabled: boolean
  disabledReason?: string
  error: string
  notice: string
  receipt: SubmissionUploadReceipt | null
  reviewed: boolean
  canUpload: boolean
  canRetry: boolean
  canFinalize: boolean
  canReview: boolean
  canCancel: boolean
  onVideoFile(event: ChangeEvent<HTMLInputElement>): void
  questionIds?: readonly string[]
  onQuestionFile?(id: string, event: ChangeEvent<HTMLInputElement>): void
  onRemoveQuestionFile?(id: string): void
  onReportFile(event: ChangeEvent<HTMLInputElement>): void
  onSource(source: 'recording' | 'file'): void
  onRemoveVideo(): void
  onRemoveReport(): void
  onUpload(): void
  onRetry(): void
  onSubmit(): void
  onCancel(): void
  onReview(checked: boolean): void
}
const phaseLabel = (phase: string) => phase === 'verified' ? 'Uploaded and verified' : phase === 'verifying' ? 'Verifying upload'
  : phase === 'uploading' ? 'Uploading' : phase === 'requesting' ? 'Requesting upload access' : phase === 'error' ? 'Upload failed' : 'Waiting to upload'

function nextSubmissionStep(props: SubmissionUploadViewProps, videoCount: number, hasReport: boolean): string {
  if (props.receipt) return 'Your submission is confirmed. Keep the receipt below.'
  if (props.busy) return 'Please wait for the current step to finish. Keep this page open.'
  if (props.disabled) return props.disabledReason ?? 'Stop recording and finish the live transcript, or wait for draft saving to finish, before uploading.'
  if (videoCount !== props.expectedVideos) return props.mode === 'per-question'
    ? `Choose a file for each unanswered question below, or record it in Prepare response (${videoCount} of ${props.expectedVideos} ready).`
    : 'Choose a video file below, or record in Prepare response.'
  if (!hasReport) return 'Choose your required PDF report in step 2 to continue.'
  if (props.canRetry) return 'Choose Retry failed files in step 3. Files already verified will be kept.'
  if (!props.canReview && !props.canFinalize) return 'Choose Upload files in step 3 and wait until every file says Uploaded and verified.'
  if (!props.reviewed) return 'Your files are verified. Tick the review checkbox in step 4 to enable Submit answers.'
  if (props.error) return 'Your files are verified, but submission was not confirmed. Choose Submit answers to try again.'
  return 'You are ready. Choose Submit answers below, then wait for your confirmation receipt.'
}

/** All transfers and finalization require an explicit student action. */
export function SubmissionUploadView(props: SubmissionUploadViewProps) {
  const id = useId(), locked = props.busy || props.disabled
  const videoInput = useRef<HTMLInputElement>(null), reportInput = useRef<HTMLInputElement>(null)
  const videos = props.assets.filter((asset) => asset.kind === 'video')
  const report = props.assets.find((asset) => asset.kind === 'report')
  const hasRecording = props.hasRecording ?? (props.selection.videoSource === 'recording' && videos.length > 0)
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const receiptHeading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (props.receipt) receiptHeading.current?.focus() }, [props.receipt])
  const goToReview = useRef(false)
  useEffect(() => {
    if (goToReview.current && props.canReview) {
      goToReview.current = false
      reviewHeading.current?.focus()
    }
  }, [props.canReview])
  const verified = props.canReview || props.canFinalize || !!props.receipt
  return <section className="submission-upload" aria-labelledby={id + '-heading'} aria-busy={props.busy}>
    <header><h2 id={id + '-heading'} tabIndex={-1}>Upload and submit answers</h2>
      <p>You need {props.mode === 'per-question' ? 'a video for every question' : 'one video'} and a PDF report. You can review both before submitting.</p>
    </header>
    {props.demo && <p className="submission-upload__demo" role="note">Practice upload is simulated. Your receipt stays in this browser.</p>}
    <p id={id + '-next-step'} className="submission-upload__next-step" role="status"><strong>Next step </strong>{nextSubmissionStep(props, videos.length, !!report)}</p>
    {props.error && !verified && <p className="submission-upload__error" role="alert">{props.error}</p>}
    {props.notice && <p role="status">{props.notice}</p>}
    <div className="submission-upload__pickers">
      {props.mode === 'whole-exam' && <fieldset className="submission-upload__selection" disabled={locked}>
        <legend>1. Choose your video</legend>
        {hasRecording && (props.selection.externalVideo || props.selection.videoSource === 'file') && <>
          <label><input type="radio" name={id + '-source'} checked={props.selection.videoSource === 'recording'} onChange={() => props.onSource('recording')} /> Use current recording</label>
          {props.selection.externalVideo && <label><input type="radio" name={id + '-source'} checked={props.selection.videoSource === 'file'} onChange={() => props.onSource('file')} /> Use selected video file</label>}
        </>}
        <input ref={videoInput} id={id + '-video'} type="file" hidden aria-label="Existing video file" accept="video/mp4,video/webm,.mp4,.webm" onChange={props.onVideoFile} />
        <button type="button" className="submission-upload__choose-file" aria-describedby={id + '-video-help ' + id + '-video-selection'}
          onClick={() => videoInput.current?.click()}>{props.selection.externalVideo ? 'Replace video file' : 'Choose video file'}</button>
        <p id={id + '-video-help'} className="submission-upload__file-help">MP4/WebM · up to 500 MiB</p>
        {!props.selection.externalVideo && <p id={id + '-video-selection'}>{videos[0] ? 'Using your recording · ' + videos[0].file.name : 'No video selected yet.'}</p>}
        {props.selection.externalVideo && <div className="submission-upload__chosen"><span>Selected video: {props.selection.externalVideo.name}</span>
          <span id={id + '-video-selection'}>{props.selection.videoSource === 'file' ? 'This is the video selected for your submission.' : 'Current recording selected for upload. This file is kept as an alternative.'}</span>
          <button type="button" onClick={props.onRemoveVideo}>Remove selected video file</button></div>}
      </fieldset>}
      {props.mode === 'per-question' && <section className="submission-upload__question-help" aria-labelledby={id + '-video-step'}>
        <h3 id={id + '-video-step'}>1. Finish your question videos</h3>
        <p>Record in Prepare response or choose an MP4 or WebM for each question here. The videos together can total up to 500 MiB. {videos.length} of {props.expectedVideos} videos are ready.</p>
        {props.questionIds?.map((questionId, i) => <fieldset className="submission-upload__selection submission-upload__question-file" key={questionId} disabled={locked}>
          <legend>Question {i + 1}</legend>
          <label className="submission-upload__question-picker">{props.selection.questionFiles?.[questionId] ? 'Replace video file' : 'Choose video file'}
            <input type="file" className="sr-only" aria-label={`Choose video for question ${i + 1}`} accept="video/mp4,video/webm,.mp4,.webm" onChange={(event) => props.onQuestionFile?.(questionId, event)} />
          </label>
          <p>{props.selection.questionFiles?.[questionId] ? <>Selected file · <strong>{props.selection.questionFiles[questionId].name}</strong></>
            : videos.some(video => video.id === questionId) ? 'Using your recording' : 'Awaiting a video'}</p>
          {props.selection.questionFiles?.[questionId] && <button type="button" onClick={() => props.onRemoveQuestionFile?.(questionId)}>Remove selected file for question {i + 1}</button>}
        </fieldset>)}
      </section>}
      <fieldset className="submission-upload__selection" disabled={locked}>
        <legend>2. Add your written report</legend>
        <input ref={reportInput} id={id + '-report'} type="file" hidden aria-label="PDF report" accept="application/pdf,.pdf" onChange={props.onReportFile} />
        <button type="button" className="submission-upload__choose-file" aria-describedby={id + '-report-help ' + id + '-report-selection'}
          onClick={() => reportInput.current?.click()}>{props.selection.report ? 'Replace PDF report' : 'Choose PDF report'}</button>
        <p id={id + '-report-help'} className="submission-upload__file-help">PDF report (required · up to 25 MiB)</p>
        {!props.selection.report && <p id={id + '-report-selection'} className="submission-upload__empty-selection">No PDF report selected yet.</p>}
        {props.selection.report && <div className="submission-upload__chosen"><span>Selected report: {props.selection.report.name}</span>
          <span id={id + '-report-selection'}>This PDF is selected for your submission.</span>
          <button type="button" onClick={props.onRemoveReport}>Remove report</button></div>}
      </fieldset>
    </div>
    <section className="submission-upload__step" aria-labelledby={id + '-upload-step'}>
    <h3 id={id + '-upload-step'}>3. Upload your files</h3>
    <p>Keep this page open until every file is uploaded and verified.</p>
    <ul className="submission-upload__checklist" aria-label="Upload checklist">
      <li>{videos.length === props.expectedVideos ? '✓' : '○'} {videos.length} of {props.expectedVideos} required videos selected</li>
      <li>{report ? '✓ PDF report selected' : '○ Select a PDF report'}</li>
      <li>{props.assets.length > 0 && props.assets.every((asset) => asset.phase === 'verified') ? '✓ Selected files verified' : '○ Upload and verify every selected file'}</li>
    </ul>
    {props.assets.length > 0 && <ul className="submission-upload__files" aria-label="Selected upload files">
      {props.assets.map((asset) => <li key={asset.id}>
        <div><strong>{asset.kind === 'report' ? 'PDF report' : props.mode === 'per-question' ? 'Question ' + (asset.questionNumber ?? videos.findIndex((video) => video.id === asset.id) + 1) + ' video' : 'Whole-exam video'}</strong>
          <span>{asset.file.name} · {recordingSize(asset.file.size)}</span></div>
        <p role="status">{phaseLabel(asset.phase)}</p>
        <progress aria-label={'Upload progress for ' + (props.mode === 'per-question' && asset.kind === 'video' ? 'question ' + (asset.questionNumber ?? videos.findIndex((video) => video.id === asset.id) + 1) + ' video: ' : '') + asset.file.name}
          max={Math.max(1, asset.file.size)} value={asset.phase === 'verified' ? asset.file.size : Math.max(0, Math.min(asset.file.size, asset.loadedBytes))} />
        {asset.error && <p role="alert">{asset.error}</p>}
      </li>)}
    </ul>}
    <div className="submission-upload__actions"><button type="button" disabled={verified || (!props.canUpload && !props.canRetry)} aria-describedby={id + '-next-step'}
      onClick={() => { goToReview.current = true; if (props.canRetry) props.onRetry(); else props.onUpload() }}>
      {verified ? 'Files verified' : props.busy ? 'Working…' : props.canRetry ? 'Retry failed files' : 'Upload files'}</button>
      {props.canCancel && <button type="button" onClick={props.onCancel}>Cancel upload</button>}
    </div>
    <details className="submission-upload__recovery"><summary>What if an upload fails?</summary>
      <p className="submission-upload__help">Your selected files and successful uploads are kept. Reconnect, then choose Retry failed files. Cancelling does not undo a file already verified. If only final submission fails, choose Submit answers again.</p>
    </details>
    </section>
    <section className="submission-upload__step" aria-labelledby={id + '-submit-step'}>
    <h3 ref={reviewHeading} tabIndex={-1} id={id + '-submit-step'}>4. Review and submit</h3>
    <p>Preview {props.mode === 'per-question' ? 'each question video' : 'the final selected video'} and PDF below. After every file is verified, tick the box to confirm that these are the answers you want to submit.</p>
    {props.assets.length > 0 ? <div className="submission-upload__previews" aria-label="Final selected files">
      {props.assets.map((asset) => <SelectedSubmissionFilePreview key={asset.id} file={asset.file} kind={asset.kind}
        label={asset.kind === 'report' ? 'Final PDF report preview' : props.mode === 'per-question'
          ? 'Final question ' + (asset.questionNumber ?? videos.findIndex((video) => video.id === asset.id) + 1) + ' video preview'
          : 'Final video preview'} />)}
    </div> : <p className="submission-upload__preview-help">Choose your video and PDF report to preview the final files here.</p>}
    <label className="submission-upload__review"><input type="checkbox" checked={props.reviewed} disabled={!props.canReview} onChange={(event) => props.onReview(event.currentTarget.checked)} /> I reviewed the uploaded videos and report.</label>
    <button type="button" className="submission-upload__submit" disabled={!props.canFinalize} aria-describedby={id + '-next-step'} onClick={props.onSubmit}>Submit answers</button>
    {props.error && verified && <p className="submission-upload__error" role="alert">{props.error}</p>}
    {props.receipt && <section className="submission-upload__receipt" aria-label="Submission receipt"><h3 tabIndex={-1} ref={receiptHeading}>{props.receipt.demo ? 'Demo submission confirmed' : 'Submission confirmed'}</h3>
      <p>{props.receipt.submissionId}</p><p>{props.receipt.demo ? 'No files were uploaded to hosted storage and the hosted exam status is unchanged.' : 'The upload service confirmed the selected files.'}</p>
    </section>}
    </section>
  </section>
}
