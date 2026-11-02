import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildRecordingSubmissionSnapshot, createMockRecordingSubmissionApi, RecordingSubmissionError, RECORDING_TRANSCRIPT_MAX_LENGTH } from './recordingSubmission'
import type { RecordingSubmissionInput } from './recordingSubmission'
import type { RecordedExamTake } from './examRecorder'

const studentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const questionIds = ['mock-question-1', 'mock-question-2']
const context = { studentId, examId: '41', questionIds }
function take(name = 'take.webm', content = 'synthetic video'): RecordedExamTake {
  const file = new File([content], name, { type: 'video/webm;codecs=vp9,opus' })
  return { file, previewUrl: 'blob:synthetic-' + name, mimeType: file.type, sizeBytes: file.size,
    durationMs: 15_000, recordedAt: '2026-10-28T12:00:00.000Z' }
}
function input(): RecordingSubmissionInput {
  return { ...context, mode: 'whole-exam', answers: [{ questionId: null, take: take(), transcript: 'A synthetic answer.' }] }
}
function perQuestion(): RecordingSubmissionInput {
  return { ...context, mode: 'per-question', answers: questionIds.map((questionId, index) => ({
    questionId, take: take(`take-${index}.webm`), transcript: `Answer ${index + 1}.`,
  })) }
}
const unsafe = (value: unknown) => value as RecordingSubmissionInput

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('recording submission snapshot', () => {
  it('freezes reviewed meaning, keeps original File and copies metadata without freezing caller-owned objects', () => {
    const original = input()
    const snapshot = buildRecordingSubmissionSnapshot(original)
    expect(snapshot).not.toBe(original)
    expect(snapshot.answers[0]).not.toBe(original.answers[0])
    expect(snapshot.answers[0].take).not.toBe(original.answers[0].take)
    expect(snapshot.answers[0].take.file).toBe(original.answers[0].take.file)
    expect(Object.isFrozen(snapshot)).toBe(true)
    expect(Object.isFrozen(snapshot.questionIds)).toBe(true)
    expect(Object.isFrozen(snapshot.answers)).toBe(true)
    expect(Object.isFrozen(snapshot.answers[0])).toBe(true)
    expect(Object.isFrozen(snapshot.answers[0].take)).toBe(true)
    expect(Object.isFrozen(original)).toBe(false)
    expect(Object.isFrozen(original.answers[0])).toBe(false)
  })

  it('normalizes per-question order and harmless outer transcript whitespace', () => {
    const original = perQuestion()
    const snapshot = buildRecordingSubmissionSnapshot({ ...original, answers: [...original.answers].reverse().map((answer) => ({ ...answer, transcript: '  ' + answer.transcript + '\n' })) })
    expect(snapshot.answers.map((answer) => answer.questionId)).toEqual(questionIds)
    expect(snapshot.answers.map((answer) => answer.transcript)).toEqual(['Answer 1.', 'Answer 2.'])
  })

  it('allows a separately scoped practice exam and an empty transcript when speech is unavailable', () => {
    const original = input()
    expect(buildRecordingSubmissionSnapshot({ ...original, examId: 'practice', answers: [{ ...original.answers[0], transcript: '' }] }).examId).toBe('practice')
  })

  it.each([null, undefined, {}, { ...context, mode: 'unrecognized', answers: [] }, { ...context, studentId: 'wrong', mode: 'whole-exam', answers: [] },
    { ...context, examId: '0', mode: 'whole-exam', answers: [] }, { ...context, examId: '9223372036854775808', mode: 'whole-exam', answers: [] },
    { ...context, questionIds: [], mode: 'whole-exam', answers: [] },
    { ...context, questionIds: ['duplicate', 'duplicate'], mode: 'whole-exam', answers: [] },
    { ...context, questionIds: ['invalid question'], mode: 'whole-exam', answers: [] }])('rejects invalid context/mode before submission: %j', (value) => {
    expect(() => buildRecordingSubmissionSnapshot(unsafe(value))).toThrow(RecordingSubmissionError)
  })

  it('requires the whole-exam take or every unique question take, without extras', () => {
    const whole = input(), parts = perQuestion()
    for (const value of [{ ...whole, answers: [] }, { ...whole, answers: [...whole.answers, ...whole.answers] },
      { ...whole, answers: [{ ...whole.answers[0], questionId: questionIds[0] }] },
      { ...parts, answers: parts.answers.slice(0, 1) },
      { ...parts, answers: [parts.answers[0], { ...parts.answers[1], questionId: questionIds[0] }] },
      { ...parts, answers: [parts.answers[0], { ...parts.answers[1], questionId: 'another-question' }] }]) {
      expect(() => buildRecordingSubmissionSnapshot(value)).toThrow(RecordingSubmissionError)
    }
  })

  it('rejects reusing one recording or preview URL for two question answers', () => {
    const parts = perQuestion()
    expect(() => buildRecordingSubmissionSnapshot({ ...parts, answers: parts.answers.map((answer) => ({ ...answer, take: parts.answers[0].take })) })).toThrow('separate recording')
    expect(() => buildRecordingSubmissionSnapshot({ ...parts, answers: parts.answers.map((answer) => ({ ...answer, take: { ...answer.take, previewUrl: 'blob:shared' } })) })).toThrow('separate recording')
  })

  it.each([
    (original: RecordedExamTake) => ({ ...original, sizeBytes: original.sizeBytes + 1 }),
    (original: RecordedExamTake) => ({ ...original, file: new File([], 'empty.webm', { type: original.mimeType }), sizeBytes: 0 }),
    (original: RecordedExamTake) => ({ ...original, mimeType: 'video/mp4' }),
    (original: RecordedExamTake) => ({ ...original, file: new File(['x'], 'bad.txt', { type: 'text/plain' }), mimeType: 'text/plain', sizeBytes: 1 }),
    (original: RecordedExamTake) => ({ ...original, durationMs: 0 }),
    (original: RecordedExamTake) => ({ ...original, durationMs: Infinity }),
    (original: RecordedExamTake) => ({ ...original, durationMs: 1.5 }),
    (original: RecordedExamTake) => ({ ...original, recordedAt: 'invalid' }),
    (original: RecordedExamTake) => ({ ...original, previewUrl: 'https://unrelated.example/video' }),
  ])('refuses invalid or inconsistent recorded file metadata', (change) => {
    const original = input()
    expect(() => buildRecordingSubmissionSnapshot({ ...original, answers: [{ ...original.answers[0], take: change(original.answers[0].take) }] })).toThrow('recording is missing or invalid')
  })

  it('bounds transcript size without returning its contents in the error', () => {
    const original = input()
    const excessive = 'PRIVATE speech'.repeat(RECORDING_TRANSCRIPT_MAX_LENGTH)
    expect(() => buildRecordingSubmissionSnapshot({ ...original, answers: [{ ...original.answers[0], transcript: excessive }] })).toThrow('Review the transcript')
  })
})

describe('in-memory demo submission', () => {
  it('does not complete until the mock request resolves and returns metadata for all covered questions', async () => {
    const api = createMockRecordingSubmissionApi(context, { delayMs: 300, now: () => new Date('2026-10-28T13:00:00Z') })
    let complete = false
    const promise = api.submit(input()).then((receipt) => { complete = true; return receipt })
    await vi.advanceTimersByTimeAsync(299)
    expect(complete).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const receipt = await promise
    expect(receipt).toMatchObject({ demo: true, studentId, examId: '41', mode: 'whole-exam', submittedAt: '2026-10-28T13:00:00.000Z' })
    expect(receipt.answers).toHaveLength(1)
    expect(receipt.answers[0]).toMatchObject({ questionIds, fileName: 'take.webm', durationMs: 15_000, transcript: 'A synthetic answer.' })
    expect(Object.isFrozen(receipt)).toBe(true)
    expect(Object.isFrozen(receipt.answers[0].questionIds)).toBe(true)
    expect(JSON.stringify(receipt)).not.toContain('blob:')
    expect(receipt.answers[0]).not.toHaveProperty('file')
    expect(receipt).not.toHaveProperty('status', 'submitted')
  })

  it('returns one separate receipt entry for each question, preserving original metadata', async () => {
    const api = createMockRecordingSubmissionApi(context, { delayMs: 0 })
    const original = perQuestion()
    const pending = api.submit(original)
    await vi.runAllTimersAsync()
    const receipt = await pending
    expect(receipt.answers.map((answer) => answer.questionIds)).toEqual(questionIds.map((id) => [id]))
    expect(receipt.answers.map((answer) => answer.fileName)).toEqual(['take-0.webm', 'take-1.webm'])
    expect(receipt.answers.map((answer) => answer.transcript)).toEqual(['Answer 1.', 'Answer 2.'])
  })

  it('joins simultaneous duplicate calls and reuses the receipt after completion', async () => {
    const api = createMockRecordingSubmissionApi(context)
    const original = input()
    const first = api.submit(original), second = api.submit(original)
    expect(first).toBe(second)
    await vi.runAllTimersAsync()
    const receipt = await first
    expect(await second).toBe(receipt)
    expect(await api.submit(original)).toBe(receipt)
  })

  it('treats reordered per-question rows as the same request, but changed transcripts as a new revision', async () => {
    const api = createMockRecordingSubmissionApi(context)
    const original = perQuestion()
    const first = api.submit(original)
    expect(api.submit({ ...original, answers: [...original.answers].reverse() })).toBe(first)
    await vi.runAllTimersAsync()
    const receipt = await first
    const changed = api.submit({ ...original, answers: original.answers.map((answer) => ({ ...answer, transcript: 'Corrected' })) })
    await vi.runAllTimersAsync()
    expect((await changed).submissionId).not.toBe(receipt.submissionId)
  })

  it('rejects changed payloads while another request is pending and keeps the first snapshot intact', async () => {
    const api = createMockRecordingSubmissionApi(context)
    const original = input()
    const first = api.submit(original)
    await expect(api.submit({ ...original, answers: [{ ...original.answers[0], transcript: 'Different meaning' }] })).rejects.toMatchObject({ code: 'busy' })
    ;(original.answers[0] as { transcript: string }).transcript = 'Mutation after confirmation'
    await vi.runAllTimersAsync()
    expect((await first).answers[0].transcript).toBe('A synthetic answer.')
  })

  it.each(['student', 'exam', 'questions'] as const)('rejects stale%s context before any mock completion', async (changed) => {
    const api = createMockRecordingSubmissionApi(context)
    const original = input()
    const value = changed === 'student' ? { ...original, studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }
      : changed === 'exam' ? { ...original, examId: '42' } : { ...original, questionIds: [...questionIds].reverse() }
    await expect(api.submit(value)).rejects.toMatchObject({ code: 'context' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails safely, retains selected files, and reuses the submission identity on explicit retry', async () => {
    const api = createMockRecordingSubmissionApi(context, { failAttempts: 1 })
    const original = input(), file = original.answers[0].take.file
    const first = api.submit(original)
    const assertion = expect(first).rejects.toMatchObject({ code: 'unavailable', message: 'Demo submission failed. Your recordings are still selected; try again.' })
    await vi.runAllTimersAsync(); await assertion
    expect(original.answers[0].take.file).toBe(file)
    expect(await file.text()).toBe('synthetic video')
    const retry = api.submit(original)
    await vi.runAllTimersAsync()
    expect((await retry).submissionId).toBe('demo-submission-1')
  })

  it('aborts without caching a receipt and keeps files available for retry', async () => {
    const api = createMockRecordingSubmissionApi(context)
    const original = input(), controller = new AbortController()
    const first = api.submit(original, controller.signal)
    const assertion = expect(first).rejects.toMatchObject({ name: 'AbortError', message: 'Demo submission cancelled.' })
    controller.abort(new Error('PRIVATE reason'))
    await assertion
    expect(vi.getTimerCount()).toBe(0)
    const retry = api.submit(original)
    await vi.runAllTimersAsync()
    expect((await retry).submissionId).toBe('demo-submission-1')
    expect(original.answers[0].take.file.size).toBeGreaterThan(0)
  })

  it('rejects already-aborted calls and sanitizes unexpected mock failures', async () => {
    const controller = new AbortController(); controller.abort(new Error('PRIVATE reason'))
    await expect(createMockRecordingSubmissionApi(context).submit(input(), controller.signal)).rejects.toMatchObject({ name: 'AbortError', message: 'Demo submission cancelled.' })
    const api = createMockRecordingSubmissionApi(context, { now: () => { throw new Error('PRIVATE infrastructure detail') } })
    const pending = api.submit(input())
    const assertion = expect(pending).rejects.toMatchObject({ message: 'Demo submission failed. Your recordings are still selected; try again.' })
    await vi.runAllTimersAsync(); await assertion
  })

  it.each([{ delayMs: -1 }, { delayMs: Infinity }, { failAttempts: -1 }, { failAttempts: 1.1 }])('rejects malformed mock settings: %j', (options) => {
    expect(() => createMockRecordingSubmissionApi(context, options)).toThrow('valid demo submission settings')
  })
})
