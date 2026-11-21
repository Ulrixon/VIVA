/**
 * Task 11.8: a grader's own marked video intervals.
 *
 * Intervals stay in this browser (one draft per grader and submission) until
 * POST /SubmitScore (task 12.2) saves them. The shape matches the
 * `grader_intervals` table: start_ms, end_ms, criterion_id (optional), note.
 */
import type { ScoreRequest } from './gradingScores'

export interface GraderInterval {
  readonly id: string
  readonly startMs: number
  readonly endMs: number
  /** The criterion the interval supports, or null for the whole submission. */
  readonly criterionId: string | null
  readonly note: string
}

export interface IntervalDraft {
  readonly intervals: readonly GraderInterval[]
  /** Start time marked but not yet closed with an end time. */
  readonly pendingStartMs: number | null
}

/** One interval as /SubmitScore will receive it (grader_intervals columns). */
export interface IntervalPayload {
  start_ms: number
  end_ms: number
  criterion_id: string | null
  note: string | null
}

export const MAX_INTERVALS = 100
export const MAX_NOTE_LENGTH = 500
/** grader_intervals.start_ms / end_ms are INTEGER columns. */
export const MAX_MS = 2147483647
const STORAGE_VERSION = 1

export const emptyDraft: IntervalDraft = { intervals: [], pendingStartMs: null }

export type IntervalAction =
  | { type: 'mark-start'; ms: number }
  | { type: 'mark-end'; ms: number; criterionId: string | null; id: string }
  | { type: 'cancel' }
  | { type: 'remove'; id: string }
  | { type: 'set-note'; id: string; note: string }
  | { type: 'set-criterion'; id: string; criterionId: string | null }
  | { type: 'replace'; draft: IntervalDraft }

export type IntervalError = 'no-start' | 'end-before-start' | 'limit' | null

export function toMs(seconds: number): number | null {
  if (!Number.isFinite(seconds) || seconds < 0) return null
  const ms = Math.round(seconds * 1000)
  return ms <= MAX_MS ? ms : null
}

function sorted(intervals: readonly GraderInterval[]): GraderInterval[] {
  return [...intervals].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.id.localeCompare(b.id))
}

/** Why a mark-end at `ms` would be refused, or null when it would be added. */
export function markEndError(draft: IntervalDraft, ms: number): IntervalError {
  if (draft.pendingStartMs === null) return 'no-start'
  if (ms <= draft.pendingStartMs) return 'end-before-start'
  if (draft.intervals.length >= MAX_INTERVALS) return 'limit'
  return null
}

export function intervalReducer(draft: IntervalDraft, action: IntervalAction): IntervalDraft {
  switch (action.type) {
    case 'mark-start':
      return { ...draft, pendingStartMs: action.ms }
    case 'mark-end': {
      if (markEndError(draft, action.ms) || draft.pendingStartMs === null) return draft
      const interval: GraderInterval = { id: action.id, startMs: draft.pendingStartMs, endMs: action.ms, criterionId: action.criterionId, note: '' }
      return { intervals: sorted([...draft.intervals, interval]), pendingStartMs: null }
    }
    case 'cancel':
      return draft.pendingStartMs === null ? draft : { ...draft, pendingStartMs: null }
    case 'remove':
      return { ...draft, intervals: draft.intervals.filter((interval) => interval.id !== action.id) }
    case 'set-note':
      return { ...draft, intervals: draft.intervals.map((interval) => interval.id === action.id
        ? { ...interval, note: action.note.slice(0, MAX_NOTE_LENGTH) } : interval) }
    case 'set-criterion':
      return { ...draft, intervals: draft.intervals.map((interval) => interval.id === action.id
        ? { ...interval, criterionId: action.criterionId } : interval) }
    case 'replace':
      return action.draft
  }
}

/** "1:05.3", or "1:02:05.3" past an hour. Tenths, so short intervals stay distinct. */
export function formatIntervalTime(ms: number): string {
  const tenths = Math.floor(ms / 100)
  const hours = Math.floor(tenths / 36000)
  const minutes = Math.floor((tenths % 36000) / 600)
  const seconds = Math.floor((tenths % 600) / 10)
  const rest = `${String(seconds).padStart(2, '0')}.${tenths % 10}`
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

export function draftStorageKey(actorId: string, submissionId: string): string {
  return `viva:grader-intervals:v${STORAGE_VERSION}:${actorId}:${submissionId}`
}

function isMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_MS
}

/** Reads a stored draft, keeping only well-formed intervals; anything else is an empty draft. */
export function parseDraft(text: string | null, criterionIds: readonly string[]): IntervalDraft {
  if (!text) return emptyDraft
  let value: unknown
  try { value = JSON.parse(text) } catch { return emptyDraft }
  if (!value || typeof value !== 'object' || (value as { version?: unknown }).version !== STORAGE_VERSION) return emptyDraft
  const { intervals, pendingStartMs } = value as { intervals?: unknown; pendingStartMs?: unknown }
  const known = new Set(criterionIds)
  const seen = new Set<string>()
  const kept: GraderInterval[] = []
  for (const item of Array.isArray(intervals) ? intervals.slice(0, MAX_INTERVALS) : []) {
    if (!item || typeof item !== 'object') continue
    const { id, startMs, endMs, criterionId, note } = item as Record<string, unknown>
    if (typeof id !== 'string' || !id || seen.has(id) || !isMs(startMs) || !isMs(endMs) || endMs <= startMs) continue
    seen.add(id)
    // A criterion removed from the rubric falls back to the whole submission.
    kept.push({ id, startMs, endMs, note: typeof note === 'string' ? note.slice(0, MAX_NOTE_LENGTH) : '',
      criterionId: typeof criterionId === 'string' && known.has(criterionId) ? criterionId : null })
  }
  return { intervals: sorted(kept), pendingStartMs: isMs(pendingStartMs) ? pendingStartMs : null }
}

export function serializeDraft(draft: IntervalDraft): string {
  return JSON.stringify({ version: STORAGE_VERSION, ...draft })
}

/** Browser storage can be missing or throw (private windows, blocked site data). */
export interface DraftStore {
  load(): string | null
  save(text: string | null): boolean
}

export function browserDraftStore(actorId: string, submissionId: string, storage?: Storage): DraftStore {
  const key = draftStorageKey(actorId, submissionId)
  const target = () => storage ?? window.localStorage
  return {
    load() { try { return target().getItem(key) } catch { return null } },
    save(text) {
      try { if (text === null) target().removeItem(key); else target().setItem(key, text); return true } catch { return false }
    },
  }
}

/** Stores the draft, empty or not: an emptied draft tells withIntervals to clear the saved intervals. */
export function saveDraft(store: DraftStore, draft: IntervalDraft): boolean {
  return store.save(serializeDraft(draft))
}

/** The intervals for POST /SubmitScore (task 12.2), in time order. */
export function toIntervalPayload(draft: IntervalDraft): IntervalPayload[] {
  return sorted(draft.intervals).map((interval) => ({ start_ms: interval.startMs, end_ms: interval.endMs,
    criterion_id: interval.criterionId, note: interval.note.trim() || null }))
}

/** Loads a grader's draft for submission (task 12.2), e.g. to send with /SubmitScore and then clear. */
export function loadIntervalDraft(actorId: string, submissionId: string, criterionIds: readonly string[], storage?: Storage): IntervalDraft {
  return parseDraft(browserDraftStore(actorId, submissionId, storage).load(), criterionIds)
}

/** A stored draft with an empty interval list: the grader removed every interval in this browser. */
function isClearedDraft(text: string | null): boolean {
  try {
    const value = text ? JSON.parse(text) as { version?: unknown; intervals?: unknown } : null
    return value?.version === STORAGE_VERSION && Array.isArray(value.intervals) && value.intervals.length === 0
  } catch { return false }
}

/** Task 12.2: the /SubmitScore body with the grader's saved intervals for that submission. The draft stays,
 * because saved intervals are not read back yet. A browser with no draft (or an unreadable one) sends no
 * intervals, so it never clears marks saved from another browser; a draft emptied here sends [] to clear them. */
export function withIntervals(request: ScoreRequest, actorId: string, criterionIds: readonly string[], storage?: Storage): ScoreRequest {
  const text = browserDraftStore(actorId, request.submission_id, storage).load()
  const intervals = toIntervalPayload(parseDraft(text, criterionIds))
  return intervals.length || isClearedDraft(text) ? { ...request, intervals } : request
}

export function clearIntervalDraft(actorId: string, submissionId: string, storage?: Storage): boolean {
  return browserDraftStore(actorId, submissionId, storage).save(null)
}
