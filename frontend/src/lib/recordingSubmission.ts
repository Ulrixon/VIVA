import { EXAM_RECORDING_MAX_BYTES } from './examRecorder'
import type { RecordedExamTake } from './examRecorder'
import { parseStudentExamsResponse } from './studentExamsApi'
import { isValidStudentRecordingExamId } from './studentRecordingApi'

/** Local demo shape only; the reviewed upload API currently accepts one exam video. */
export type RecordingMode = 'whole-exam' | 'per-question'
export interface RecordingAnswer {
  readonly questionId: string | null
  readonly take: RecordedExamTake
  readonly transcript: string
}
export interface RecordingSubmissionInput {
  readonly studentId: string
  readonly examId: string
  readonly mode: RecordingMode
  readonly questionIds: readonly string[]
  readonly answers: readonly RecordingAnswer[]
}
export interface RecordingSubmissionReceipt {
  readonly demo: true
  readonly submissionId: string
  readonly studentId: string
  readonly examId: string
  readonly mode: RecordingMode
  readonly submittedAt: string
  readonly answers: readonly {
    readonly questionIds: readonly string[]
    readonly fileName: string
    readonly mimeType: string
    readonly sizeBytes: number
    readonly durationMs: number
    readonly recordedAt: string
    readonly transcript: string
  }[]
}
export interface RecordingSubmissionApi {
  submit(input: RecordingSubmissionInput, signal?: AbortSignal): Promise<RecordingSubmissionReceipt>
}
export interface RecordingSubmissionContext {
  readonly studentId: string
  readonly examId: string
  readonly questionIds: readonly string[]
}
export type RecordingFile = Omit<RecordedExamTake, 'previewUrl'>
export interface MockRecordingSubmissionOptions {
  readonly delayMs?: number
  /** Fail this many initial requests; retrying the same answers keeps their identity. */
  readonly failAttempts?: number
  readonly now?: () => Date
}
export class RecordingSubmissionError extends Error {
  readonly code: 'invalid' | 'context' | 'busy' | 'unavailable'
  constructor(code: RecordingSubmissionError['code'], message: string) {
    super(message)
    this.name = 'RecordingSubmissionError'
    this.code = code
  }
}

export const RECORDING_TRANSCRIPT_MAX_LENGTH = 100_000
const MAX_QUESTIONS = 1000
const QUESTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const invalid = (message: string): never => { throw new RecordingSubmissionError('invalid', message) }

export function snapshotRecordingSubmissionContext(context: RecordingSubmissionContext): RecordingSubmissionContext {
  try { parseStudentExamsResponse({ student_id: context.studentId, exams: [] }, context.studentId) }
  catch { return invalid('Sign in with a valid student account before submitting answers.') }
  if (context.examId !== 'practice' && !isValidStudentRecordingExamId(context.examId)) {
    return invalid('Open a valid exam or the separate practice recording page.')
  }
  if (!Array.isArray(context.questionIds) || !context.questionIds.length || context.questionIds.length > MAX_QUESTIONS) {
    return invalid('The exam questions could not be verified. Reload the recording page.')
  }
  const questionIds: string[] = []
  for (const questionId of context.questionIds) {
    if (typeof questionId !== 'string' || !QUESTION_ID.test(questionId) || questionIds.includes(questionId)) {
      return invalid('The exam questions could not be verified. Reload the recording page.')
    }
    questionIds.push(questionId)
  }
  return Object.freeze({ studentId: context.studentId, examId: context.examId, questionIds: Object.freeze(questionIds) })
}

export function snapshotRecordingFile(take: RecordingFile): RecordingFile {
  if (!take || typeof File === 'undefined' || !(take.file instanceof File) || !take.file.size ||
      take.file.size > EXAM_RECORDING_MAX_BYTES || take.sizeBytes !== take.file.size || take.mimeType !== take.file.type ||
      !/^video\/(?:webm|mp4)(?:;|$)/.test(take.mimeType) || !Number.isInteger(take.durationMs) || take.durationMs <= 0 ||
      typeof take.recordedAt !== 'string' || !Number.isFinite(Date.parse(take.recordedAt))) {
    return invalid('A recording is missing or invalid. Record a new take before submitting.')
  }
  return Object.freeze({ file: take.file, mimeType: take.file.type,
    sizeBytes: take.file.size, durationMs: take.durationMs, recordedAt: take.recordedAt })
}

function takeSnapshot(take: RecordedExamTake): RecordedExamTake {
  const file = snapshotRecordingFile(take)
  if (typeof take.previewUrl !== 'string' || !take.previewUrl.startsWith('blob:')) return invalid('A recording is missing or invalid. Record a new take before submitting.')
  return Object.freeze({ ...file, previewUrl: take.previewUrl })
}

/** Copies answer meaning at dispatch while retaining the original immutable File bytes. */
export function buildRecordingSubmissionSnapshot(input: RecordingSubmissionInput): RecordingSubmissionInput {
  if (!input || typeof input !== 'object') return invalid('Record your answers before submitting.')
  const context = snapshotRecordingSubmissionContext(input)
  if (input.mode !== 'whole-exam' && input.mode !== 'per-question') return invalid('Choose a recording mode before submitting.')
  const expectedCount = input.mode === 'whole-exam' ? 1 : context.questionIds.length
  if (!Array.isArray(input.answers) || input.answers.length !== expectedCount) {
    return invalid(input.mode === 'whole-exam' ? 'Record one video answering the whole exam before submitting.'
      : 'Record one video for every question before submitting.')
  }
  const files = new Set<File>(), urls = new Set<string>()
  const answers: RecordingAnswer[] = []
  for (const answer of input.answers) {
    if (!answer || typeof answer !== 'object' || typeof answer.transcript !== 'string' || answer.transcript.length > RECORDING_TRANSCRIPT_MAX_LENGTH) {
      return invalid('Review the transcript for each recording before submitting.')
    }
    if (input.mode === 'whole-exam' ? answer.questionId !== null :
      typeof answer.questionId !== 'string' || !context.questionIds.includes(answer.questionId) || answers.some((item) => item.questionId === answer.questionId)) {
      return invalid('Each recording must belong to the selected exam questions.')
    }
    const take = takeSnapshot(answer.take)
    if (files.has(take.file) || urls.has(take.previewUrl)) return invalid('Use a separate recording for each question.')
    files.add(take.file); urls.add(take.previewUrl)
    answers.push(Object.freeze({ questionId: answer.questionId, take, transcript: answer.transcript.trim() }))
  }
  if (input.mode === 'per-question') answers.sort((left, right) => context.questionIds.indexOf(left.questionId!) - context.questionIds.indexOf(right.questionId!))
  return Object.freeze({ ...context, mode: input.mode, answers: Object.freeze(answers) })
}

function cancelled(): DOMException { return new DOMException('Demo submission cancelled.', 'AbortError') }
function wait(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(cancelled())
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(cancelled()) }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve() }, delayMs)
    signal?.addEventListener('abort', abort, { once: true })
  })
}

/**
 * In-memory mock only: no network, storage credentials, media persistence or backend status change.
 * Same-meaning duplicates join the first request (whose signal owns cancellation).
 * Receipts contain metadata only, so completed requests do not retain recordings.
 */
export function createMockRecordingSubmissionApi(context: RecordingSubmissionContext,
  { delayMs = 650, failAttempts = 0, now = () => new Date() }: MockRecordingSubmissionOptions = {}): RecordingSubmissionApi {
  const bound = snapshotRecordingSubmissionContext(context)
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 10_000 || !Number.isInteger(failAttempts) || failAttempts < 0 || failAttempts > 100) {
    throw new RecordingSubmissionError('invalid', 'Use valid demo submission settings.')
  }
  const files = new WeakMap<File, number>()
  const attempts = new Map<string, { id: string; receipt: RecordingSubmissionReceipt | null }>()
  let nextFileId = 0, nextSubmissionId = 0, remainingFailures = failAttempts
  let pending: { key: string; promise: Promise<RecordingSubmissionReceipt> } | null = null

  return {
    submit(input, signal) {
      let snapshot: RecordingSubmissionInput
      try {
        if (signal?.aborted) throw cancelled()
        snapshot = buildRecordingSubmissionSnapshot(input)
        if (snapshot.studentId !== bound.studentId || snapshot.examId !== bound.examId ||
            snapshot.questionIds.length !== bound.questionIds.length || snapshot.questionIds.some((id, index) => id !== bound.questionIds[index])) {
          throw new RecordingSubmissionError('context', 'These answers belong to another student or exam. Reopen the correct recording page.')
        }
      } catch (error) { return Promise.reject(error) }

      // Serializes metadata for identity only, never File bytes or preview URLs.
      const key = JSON.stringify([snapshot.mode, snapshot.answers.map((answer) => {
        let fileId = files.get(answer.take.file)
        if (fileId === undefined) { files.set(answer.take.file, ++nextFileId); fileId = nextFileId }
        return [answer.questionId, fileId, answer.take.file.name, answer.take.mimeType, answer.take.sizeBytes,
          answer.take.durationMs, answer.take.recordedAt, answer.transcript]
      })])
      if (pending) return pending.key === key ? pending.promise : Promise.reject(new RecordingSubmissionError('busy', 'A demo submission is already in progress. Wait for it to finish.'))
      const previous = attempts.get(key)
      if (previous?.receipt) return Promise.resolve(previous.receipt)
      const attempt = previous ?? { id: `demo-submission-${++nextSubmissionId}`, receipt: null }
      attempts.set(key, attempt)
      const run = async (): Promise<RecordingSubmissionReceipt> => {
        await wait(delayMs, signal)
        if (signal?.aborted) throw cancelled()
        if (remainingFailures > 0) {
          remainingFailures--
          throw new RecordingSubmissionError('unavailable', 'Demo submission failed. Your recordings are still selected; try again.')
        }
        const submittedAt = now().toISOString()
        const receipt: RecordingSubmissionReceipt = Object.freeze({ demo: true, submissionId: attempt.id,
          studentId: snapshot.studentId, examId: snapshot.examId, mode: snapshot.mode, submittedAt,
          answers: Object.freeze(snapshot.answers.map((answer) => Object.freeze({
            questionIds: Object.freeze(answer.questionId === null ? [...snapshot.questionIds] : [answer.questionId]),
            fileName: answer.take.file.name, mimeType: answer.take.mimeType, sizeBytes: answer.take.sizeBytes,
            durationMs: answer.take.durationMs, recordedAt: answer.take.recordedAt, transcript: answer.transcript,
          }))),
        })
        attempt.receipt = receipt
        return receipt
      }
      const promise = run().catch((error: unknown) => {
        if (error instanceof RecordingSubmissionError || (error instanceof DOMException && error.name === 'AbortError')) throw error
        throw new RecordingSubmissionError('unavailable', 'Demo submission failed. Your recordings are still selected; try again.')
      }).finally(() => { if (pending?.key === key) pending = null })
      pending = { key, promise }
      return promise
    },
  }
}
