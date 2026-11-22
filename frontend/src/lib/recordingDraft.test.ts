import { describe, expect, it } from 'vitest'
import { createBrowserRecordingDraftStore, RecordingDraftError, validateRecordingDraft } from './recordingDraft'
import type { RecordingDraft } from './recordingDraft'

const studentId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const context = { studentId, examId: '41', questionIds: ['question-1', 'question-2'] }
function draft(): RecordingDraft {
  const file = new File(['synthetic video'], 'whole.webm', { type: 'video/webm' })
  return { ...context, mode: 'per-question', savedAt: '2026-10-28T12:00:00.000Z', answers: [
    { questionId: null, take: { file, mimeType: file.type, sizeBytes: file.size, durationMs: 1200, recordedAt: '2026-10-28T11:00:00.000Z' }, transcript: 'Whole take' },
    { questionId: 'question-1', take: null, transcript: '  An unfinished typed answer\n' },
  ] }
}

/** Deterministic transaction driver; real browser structured-clone tests are separate. */
class Request {
  result: unknown = undefined
  error: DOMException | null = null
  onsuccess: (() => void) | null = null
  onerror: (() => void) | null = null
  onupgradeneeded: (() => void) | null = null
  onblocked: (() => void) | null = null
  transaction: Transaction | null = null
}
class Transaction {
  oncomplete: (() => void) | null = null
  onabort: (() => void) | null = null
  onerror: (() => void) | null = null
  error: DOMException | null = null
  finished = false
  aborted = false
  staged: Map<string, unknown>
  readonly driver: Driver
  constructor(driver: Driver) { this.driver = driver; this.staged = new Map(driver.saved) }
  abort() {
    if (this.finished || this.aborted) throw new DOMException('Finished', 'InvalidStateError')
    this.aborted = true
    queueMicrotask(() => this.onabort?.())
  }
  operation(action: () => unknown, write = false) {
    const request = new Request()
    queueMicrotask(() => {
      if (this.aborted) return
      if (write && this.driver.writeError) {
        this.error = request.error = this.driver.writeError
        request.onerror?.(); this.onerror?.(); this.abort(); return
      }
      request.result = action(); request.onsuccess?.()
      const commit = () => {
        if (this.aborted) return
        this.finished = true; this.driver.saved = this.staged; this.oncomplete?.()
      }
      if (this.driver.pauseCommit) this.driver.commits.push(commit)
      else queueMicrotask(commit)
    })
    return request as unknown as IDBRequest
  }
  objectStore() {
    return {
      get: (key: string) => this.operation(() => this.staged.get(key)),
      put: (value: { key: string }) => this.operation(() => { this.staged.set(value.key, value); return value.key }, true),
      delete: (key: string) => this.operation(() => { this.staged.delete(key); return undefined }, true),
    }
  }
}
class Driver {
  saved = new Map<string, unknown>()
  writeError: DOMException | null = null
  openError: DOMException | null = null
  pauseOpen = false
  pauseCommit = false
  commits: (() => void)[] = []
  opens: (() => void)[] = []
  closeCount = 0
  openCount = 0
  factory = {
    open: () => {
      this.openCount++
      const request = new Request()
      const open = () => {
        if (this.openError) { request.error = this.openError; request.onerror?.(); return }
        request.result = { objectStoreNames: { contains: () => true }, onversionchange: null,
          close: () => this.closeCount++, transaction: () => new Transaction(this) }
        request.onsuccess?.()
      }
      if (this.pauseOpen) this.opens.push(open)
      else queueMicrotask(open)
      return request
    },
  } as unknown as IDBFactory
}

describe('saved recording draft shape', () => {
  it('accepts incomplete answers in both modes, preserving typed whitespace and original immutable File bytes', () => {
    const value = draft()
    const saved = validateRecordingDraft(value, context)
    expect(saved.answers[0].questionId).toBe(null)
    expect(saved.answers[0].take?.file).toBe(value.answers[0].take?.file)
    expect(saved.answers[1]).toEqual({ questionId: 'question-1', take: null, transcript: '  An unfinished typed answer\n' })
    expect(Object.isFrozen(saved)).toBe(true)
    expect(Object.isFrozen(saved.answers)).toBe(true)
    expect(Object.isFrozen(saved.answers[0].take)).toBe(true)
    expect(Object.isFrozen(value)).toBe(false)
    expect(validateRecordingDraft({ ...value, answers: [] }, context).answers).toEqual([])
  })

  it('strips all preview URLs and unrelated properties rather than persisting them', () => {
    const original = draft()
    const value = { ...original, secret: 'PRIVATE unrelated value', answers: original.answers.map((answer) => ({ ...answer,
      take: answer.take ? { ...answer.take, previewUrl: 'blob:do-not-save', other: 'unrelated' } : null })) }
    const snapshot = validateRecordingDraft(value, context)
    expect(snapshot).not.toHaveProperty('secret')
    expect(snapshot.answers[0].take).not.toHaveProperty('previewUrl')
    expect(snapshot.answers[0].take).not.toHaveProperty('other')
  })

  it.each([
    { ...context, studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }, { ...context, examId: '42' },
    { ...context, questionIds: ['question-2', 'question-1'] },
  ])('refuses another actor/exam/question context without exposing its values', (changed) => {
    expect(() => validateRecordingDraft({ ...draft(), ...changed }, context)).toThrow('another student, exam, or question list')
  })

  it.each([null, {}, { ...draft(), mode: 'other' }, { ...draft(), savedAt: 'not-a-date' },
    { ...draft(), savedAt: '2026-10-28' },
    { ...draft(), answers: [{ questionId: 'wrong-question', take: null, transcript: '' }] },
    { ...draft(), answers: [{ questionId: null, take: null, transcript: '' }, { questionId: null, take: null, transcript: '' }] },
    { ...draft(), answers: [{ questionId: 'question-1', take: {}, transcript: '' }] },
    { ...draft(), answers: [{ questionId: 'question-1', take: null, transcript: 123 }] },
  ])('refuses malformed draft: %j', (value) => {
    expect(() => validateRecordingDraft(value, context)).toThrow(RecordingDraftError)
  })
})

describe('browser draft adapter', () => {
  it('really saves, loads and removes through the IndexedDB adapter with actor/exam isolation', async () => {
    const driver = new Driver()
    const store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    expect(await store.load()).toBe(null)
    const original = draft(), saved = await store.save(original)
    expect(await store.load()).toEqual(saved)
    const otherActor = createBrowserRecordingDraftStore({ ...context, studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }, { factory: driver.factory })
    const otherExam = createBrowserRecordingDraftStore({ ...context, examId: '42' }, { factory: driver.factory })
    expect(await otherActor.load()).toBe(null)
    expect(await otherExam.load()).toBe(null)
    await otherActor.remove()
    expect(await store.load()).toEqual(saved)
    await store.remove()
    expect(await store.load()).toBe(null)
    expect(driver.closeCount).toBe(driver.openCount)
  })

  it('restores selected files by question and rejects a selection belonging to another exam question', async () => {
    const store = createBrowserRecordingDraftStore(context, { factory: new Driver().factory })
    const file = new File(['clip'], 'q1.mp4', { type: 'video/mp4' })
    const uploadSelection = { report: null, externalVideo: null, videoSource: 'recording' as const, questionFiles: { 'question-1': file } }
    await store.save({ ...draft(), uploadSelection })
    expect((await store.load())?.uploadSelection?.questionFiles?.['question-1'].name).toBe('q1.mp4')
    await expect(store.save({ ...draft(), uploadSelection: { ...uploadSelection, questionFiles: { foreign: file } } })).rejects.toMatchObject({ code: 'invalid' })
    expect((await store.load())?.uploadSelection?.questionFiles?.['question-1'].name).toBe('q1.mp4')
  })
  it('waits for commit instead of reporting Save success after only a put request', async () => {
    const driver = new Driver(); driver.pauseCommit = true
    const store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    let complete = false
    const saved = store.save(draft()).then((value) => { complete = true; return value })
    for (let count = 0; count < 8; count++) await Promise.resolve()
    expect(complete).toBe(false)
    expect(driver.saved.size).toBe(0)
    driver.commits.shift()!()
    expect((await saved).mode).toBe('per-question')
    expect(driver.saved.size).toBe(1)
  })

  it('retains the previous draft on a failed atomic replacement and permits explicit retry', async () => {
    const driver = new Driver(), store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    const first = await store.save(draft())
    driver.writeError = new DOMException('PRIVATE quota details', 'QuotaExceededError')
    const changed = { ...draft(), answers: [] }
    await expect(store.save(changed)).rejects.toMatchObject({ code: 'quota', message: expect.not.stringContaining('PRIVATE') })
    expect(await store.load()).toEqual(first)
    expect(changed.answers).toEqual([])
    driver.writeError = null
    expect((await store.save(changed)).answers).toEqual([])
    expect((await store.load())?.answers).toEqual([])
  })

  it('does not erase the previous draft when removal fails', async () => {
    const driver = new Driver(), store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    const saved = await store.save(draft())
    driver.writeError = new DOMException('PRIVATE access details', 'SecurityError')
    await expect(store.remove()).rejects.toMatchObject({ code: 'unavailable', message: expect.not.stringContaining('PRIVATE') })
    expect(await store.load()).toEqual(saved)
  })

  it('refuses a tampered saved record and validates before requesting any write', async () => {
    const driver = new Driver(), store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    driver.saved.set(`${studentId}:41`, { key: `${studentId}:41`, draft: { ...draft(), examId: '42' } })
    await expect(store.load()).rejects.toMatchObject({ code: 'context' })
    const count = driver.openCount
    await expect(store.save({ ...draft(), studentId: 'wrong' })).rejects.toMatchObject({ code: 'context' })
    expect(driver.openCount).toBe(count)
    expect(driver.saved.size).toBe(1)
  })

  it('never claims a saved draft when IndexedDB is unavailable or blocked', async () => {
    const unavailable = createBrowserRecordingDraftStore(context, { factory: null })
    await expect(unavailable.save(draft())).rejects.toMatchObject({ code: 'unavailable' })
    await expect(unavailable.load()).rejects.toMatchObject({ code: 'unavailable' })
    const driver = new Driver(); driver.openError = new DOMException('PRIVATE blocked details', 'SecurityError')
    await expect(createBrowserRecordingDraftStore(context, { factory: driver.factory }).save(draft())).rejects.toMatchObject({ code: 'unavailable', message: expect.not.stringContaining('PRIVATE') })
    expect(driver.saved.size).toBe(0)
  })

  it('aborts during opening without allowing a late database result to save', async () => {
    const driver = new Driver(); driver.pauseOpen = true
    const controller = new AbortController(), store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    const pending = store.save(draft(), controller.signal)
    controller.abort(new Error('PRIVATE abort reason'))
    await expect(pending).rejects.toMatchObject({ name: 'AbortError', message: 'Draft operation cancelled.' })
    driver.opens.shift()!()
    expect(driver.saved.size).toBe(0)
    expect(driver.closeCount).toBe(1)
  })

  it('aborts an uncommitted replacement, preserving the previous saved take', async () => {
    const driver = new Driver(), store = createBrowserRecordingDraftStore(context, { factory: driver.factory })
    const saved = await store.save(draft())
    driver.pauseCommit = true
    const controller = new AbortController(), pending = store.save({ ...draft(), answers: [] }, controller.signal)
    for (let count = 0; count < 8; count++) await Promise.resolve()
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    driver.commits.shift()!()
    driver.pauseCommit = false
    expect(await store.load()).toEqual(saved)
  })
})
