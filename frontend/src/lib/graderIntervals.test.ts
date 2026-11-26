import { describe, expect, it } from 'vitest'
import {
  browserDraftStore, clearIntervalDraft, draftStorageKey, emptyDraft, formatIntervalTime, intervalReducer, loadIntervalDraft,
  markEndError, MAX_INTERVALS, MAX_MS, MAX_NOTE_LENGTH, parseDraft, saveDraft, serializeDraft, toIntervalPayload, toMs, withIntervals,
} from './graderIntervals'
import type { GraderInterval, IntervalDraft } from './graderIntervals'

function memoryStorage(): Storage {
  const items = new Map<string, string>()
  return {
    get length() { return items.size },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => { items.delete(key) },
    setItem: (key, value) => { items.set(key, String(value)) },
  }
}
const throwing = { getItem() { throw new Error('blocked') }, setItem() { throw new Error('quota') }, removeItem() { throw new Error('blocked') } } as unknown as Storage

function mark(draft: IntervalDraft, start: number, end: number, id: string, criterionId: string | null = '7'): IntervalDraft {
  return intervalReducer(intervalReducer(draft, { type: 'mark-start', ms: start }), { type: 'mark-end', ms: end, criterionId, id })
}

describe('marking intervals (task 11.8)', () => {
  it('marks a start then an end and links the interval to the selected criterion', () => {
    const started = intervalReducer(emptyDraft, { type: 'mark-start', ms: 65000 })
    expect(started.pendingStartMs).toBe(65000)
    const done = intervalReducer(started, { type: 'mark-end', ms: 72500, criterionId: '7', id: 'a' })
    expect(done).toEqual({ pendingStartMs: null, intervals: [{ id: 'a', startMs: 65000, endMs: 72500, criterionId: '7', note: '' }] })
  })
  it('refuses an end without a start, at the start, or before it', () => {
    expect(markEndError(emptyDraft, 1000)).toBe('no-start')
    const started = intervalReducer(emptyDraft, { type: 'mark-start', ms: 5000 })
    expect(markEndError(started, 5000)).toBe('end-before-start')
    expect(markEndError(started, 4000)).toBe('end-before-start')
    expect(intervalReducer(started, { type: 'mark-end', ms: 4000, criterionId: null, id: 'x' })).toBe(started)
    expect(markEndError(started, 5001)).toBeNull()
  })
  it('marking start again replaces the pending start; cancel clears it', () => {
    let draft = intervalReducer(emptyDraft, { type: 'mark-start', ms: 1000 })
    draft = intervalReducer(draft, { type: 'mark-start', ms: 3000 })
    expect(draft.pendingStartMs).toBe(3000)
    expect(intervalReducer(draft, { type: 'cancel' }).pendingStartMs).toBeNull()
  })
  it('keeps intervals in time order, allowing overlaps', () => {
    let draft = mark(emptyDraft, 50000, 60000, 'late')
    draft = mark(draft, 10000, 55000, 'early')
    expect(draft.intervals.map((interval) => interval.id)).toEqual(['early', 'late'])
  })
  it('stops at the interval limit', () => {
    let draft = emptyDraft
    for (let i = 0; i < MAX_INTERVALS; i += 1) draft = mark(draft, i * 10, i * 10 + 5, `i${i}`)
    const started = intervalReducer(draft, { type: 'mark-start', ms: 999999 })
    expect(markEndError(started, 1000000)).toBe('limit')
    expect(intervalReducer(started, { type: 'mark-end', ms: 1000000, criterionId: null, id: 'over' }).intervals).toHaveLength(MAX_INTERVALS)
  })
  it('edits note and criterion, and deletes one interval', () => {
    let draft = mark(mark(emptyDraft, 0, 1000, 'a'), 2000, 3000, 'b')
    draft = intervalReducer(draft, { type: 'set-note', id: 'a', note: 'x'.repeat(MAX_NOTE_LENGTH + 20) })
    draft = intervalReducer(draft, { type: 'set-criterion', id: 'b', criterionId: null })
    expect(draft.intervals[0].note).toHaveLength(MAX_NOTE_LENGTH)
    expect(draft.intervals[1].criterionId).toBeNull()
    expect(intervalReducer(draft, { type: 'remove', id: 'a' }).intervals.map((interval) => interval.id)).toEqual(['b'])
  })
})

describe('video time conversion and display', () => {
  it('rounds seconds to whole milliseconds and refuses unusable times', () => {
    expect(toMs(65.4321)).toBe(65432)
    expect(toMs(0)).toBe(0)
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, MAX_MS / 1000 + 1]) expect(toMs(bad)).toBeNull()
  })
  it('formats tenths of a second, with hours past an hour', () => {
    expect(formatIntervalTime(0)).toBe('0:00.0')
    expect(formatIntervalTime(65432)).toBe('1:05.4')
    expect(formatIntervalTime(3725900)).toBe('1:02:05.9')
  })
})

describe('reload: the draft survives in browser storage', () => {
  const draft = mark(intervalReducer(mark(emptyDraft, 65000, 72500, 'a'), { type: 'set-note', id: 'a', note: 'explains LIFO' }), 1000, 2000, 'b', null)

  it('reads back the same start/end times, criteria and notes', () => {
    expect(parseDraft(serializeDraft(draft), ['7'])).toEqual(draft)
  })
  it('keeps a pending start across reloads', () => {
    const pending = intervalReducer(draft, { type: 'mark-start', ms: 90000 })
    expect(parseDraft(serializeDraft(pending), ['7']).pendingStartMs).toBe(90000)
  })
  it('keys drafts by grader and submission, so graders and submissions do not share marks', () => {
    const storage = memoryStorage()
    expect(browserDraftStore('grader-1', '21', storage).save(serializeDraft(draft))).toBe(true)
    expect(loadIntervalDraft('grader-1', '21', ['7'], storage)).toEqual(draft)
    expect(loadIntervalDraft('grader-2', '21', ['7'], storage)).toEqual(emptyDraft)
    expect(loadIntervalDraft('grader-1', '22', ['7'], storage)).toEqual(emptyDraft)
    expect(storage.getItem(draftStorageKey('grader-1', '21'))).not.toBeNull()
    expect(clearIntervalDraft('grader-1', '21', storage)).toBe(true)
    expect(loadIntervalDraft('grader-1', '21', ['7'], storage)).toEqual(emptyDraft)
  })
  it('reports blocked storage instead of throwing', () => {
    const store = browserDraftStore('grader-1', '21', throwing)
    expect(store.load()).toBeNull()
    expect(store.save('{}')).toBe(false)
    expect(clearIntervalDraft('grader-1', '21', throwing)).toBe(false)
  })
  it('ignores corrupt, foreign-version and malformed data', () => {
    for (const text of [null, '', 'not json', '[]', '{"version":2,"intervals":[]}', '{"intervals":[]}']) expect(parseDraft(text, ['7'])).toEqual(emptyDraft)
    const good: GraderInterval = { id: 'ok', startMs: 0, endMs: 10, criterionId: '7', note: '' }
    const text = JSON.stringify({ version: 1, pendingStartMs: -5, intervals: [
      good, { ...good }, { ...good, id: 'reverse', startMs: 10, endMs: 10 }, { ...good, id: 'frac', startMs: 1.5 },
      { ...good, id: 'huge', endMs: MAX_MS + 1 }, { ...good, id: '' }, null, 'x',
    ] })
    expect(parseDraft(text, ['7'])).toEqual({ pendingStartMs: null, intervals: [good] })
  })
  it('unlinks a criterion that is no longer in the rubric', () => {
    expect(parseDraft(serializeDraft(draft), []).intervals.map((interval) => interval.criterionId)).toEqual([null, null])
  })
})

describe('payload for /SubmitScore (task 12.2)', () => {
  it('matches grader_intervals columns, in time order, with blank notes as null', () => {
    let draft = mark(mark(emptyDraft, 5000, 9000, 'b', null), 1000, 2000, 'a')
    draft = intervalReducer(draft, { type: 'set-note', id: 'b', note: '  strong example  ' })
    draft = intervalReducer(draft, { type: 'set-note', id: 'a', note: '   ' })
    expect(toIntervalPayload(draft)).toEqual([
      { start_ms: 1000, end_ms: 2000, criterion_id: '7', note: null },
      { start_ms: 5000, end_ms: 9000, criterion_id: null, note: 'strong example' },
    ])
  })
})

describe('intervals sent with a score (task 12.2)', () => {
  const request = { submission_id: '21', criterion_id: '7', points: '8.00', decision: 'accepted' as const, comment: null, ai_suggestion_id: null }
  const draft: IntervalDraft = { pendingStartMs: 9000, intervals: [
    { id: 'b', startMs: 5000, endMs: 6000, criterionId: null, note: '  ' },
    { id: 'a', startMs: 1000, endMs: 2000, criterionId: '7', note: ' LIFO ' },
  ] }
  it("adds the grader's saved intervals for that submission, in time order", () => {
    const storage = memoryStorage()
    storage.setItem(draftStorageKey('grader-1', '21'), serializeDraft(draft))
    expect(withIntervals(request, 'grader-1', ['7'], storage)).toEqual({ ...request, intervals: [
      { start_ms: 1000, end_ms: 2000, criterion_id: '7', note: 'LIFO' },
      { start_ms: 5000, end_ms: 6000, criterion_id: null, note: null },
    ] })
    expect(storage.getItem(draftStorageKey('grader-1', '21'))).not.toBeNull()
  })
  it('leaves intervals out when this browser has no draft, so saved intervals are not cleared', () => {
    expect(withIntervals(request, 'grader-1', ['7'], memoryStorage())).toEqual(request)
    expect(withIntervals(request, 'grader-1', ['7'], throwing)).toEqual(request)
  })
  it('sends an empty list when the grader removed every interval in this browser', () => {
    const storage = memoryStorage()
    storage.setItem(draftStorageKey('grader-1', '21'), serializeDraft(emptyDraft))
    expect(withIntervals(request, 'grader-1', ['7'], storage)).toEqual({ ...request, intervals: [] })
  })
  it('keeps an emptied draft stored, so the next score save clears the saved intervals', () => {
    const storage = memoryStorage()
    const store = browserDraftStore('grader-1', '21', storage)
    const marked = mark(emptyDraft, 1000, 2000, 'a')
    expect(saveDraft(store, marked)).toBe(true)
    expect(saveDraft(store, intervalReducer(marked, { type: 'remove', id: 'a' }))).toBe(true)
    expect(withIntervals(request, 'grader-1', ['7'], storage)).toEqual({ ...request, intervals: [] })
    expect(saveDraft(browserDraftStore('grader-1', '21', throwing), marked)).toBe(false)
  })
  it('leaves intervals out when the stored draft cannot be read', () => {
    for (const text of ['not json', '{"version":99,"intervals":[]}', '{"version":1}']) {
      const storage = memoryStorage()
      storage.setItem(draftStorageKey('grader-1', '21'), text)
      expect(withIntervals(request, 'grader-1', ['7'], storage)).toEqual(request)
    }
  })
})
