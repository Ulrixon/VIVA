import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dueAtToLocalInput,
  dueDateError,
  examSettingsFromSnapshot,
  examSettingsToPayload,
  graderSelectionError,
  localDueAtToUtc,
  localTimeZoneLabel,
  toggleGraderSelection,
} from './examSettings'

const instructorId = '11111111-1111-4111-8111-111111111111'
const taId = '22222222-2222-4222-8222-222222222222'
const options = [
  { id: instructorId, label: 'Test instructor', courseRole: 'instructor' as const },
  { id: taId, label: 'Test teaching assistant', courseRole: 'ta' as const },
]

beforeEach(() => vi.stubEnv('TZ', 'UTC'))
afterEach(() => vi.unstubAllEnvs())

describe('exam settings date conversion', () => {
  it('allows a blank deadline and uses local input rather than slicing a UTC date', () => {
    expect(dueAtToLocalInput(null)).toBe('')
    expect(localDueAtToUtc('')).toBeNull()
    vi.stubEnv('TZ', 'America/New_York')
    expect(dueAtToLocalInput('2026-10-13T01:30:00Z')).toBe('2026-10-12T21:30')
    expect(localDueAtToUtc('2026-10-12T21:30')).toBe('2026-10-13T01:30:00.000Z')
    expect(localTimeZoneLabel()).toBe('America/New_York')
  })

  it('round-trips an unchanged server timestamp without losing seconds or microseconds', () => {
    const saved = '2026-10-12T09:30:12.123456+00:00'
    expect(localDueAtToUtc(dueAtToLocalInput(saved), saved)).toBe(saved)
  })

  it('keeps the second occurrence of an unchanged DST-overlap minute', () => {
    vi.stubEnv('TZ', 'America/New_York')
    const secondOccurrence = '2026-11-01T06:30:12.123456Z'
    expect(dueAtToLocalInput(secondOccurrence)).toBe('2026-11-01T01:30')
    expect(localDueAtToUtc('2026-11-01T01:30', secondOccurrence)).toBe(secondOccurrence)
  })

  it('rejects an edited ambiguous DST-overlap minute instead of silently choosing an offset', () => {
    vi.stubEnv('TZ', 'America/New_York')
    expect(() => localDueAtToUtc('2026-11-01T01:30')).toThrow(/occurs twice/)
  })

  it('rejects a DST-gap minute instead of coercing it an hour forward', () => {
    vi.stubEnv('TZ', 'America/New_York')
    expect(() => localDueAtToUtc('2026-03-08T02:30')).toThrow(/does not exist/)
  })

  it('handles half-hour DST changes, not just one-hour changes', () => {
    vi.stubEnv('TZ', 'Australia/Lord_Howe')
    expect(() => localDueAtToUtc('2026-04-05T01:45')).toThrow(/occurs twice/)
    expect(() => localDueAtToUtc('2026-10-04T02:15')).toThrow(/does not exist/)
  })

  it.each([
    '2026-02-29T12:00', '2026-04-31T12:00', '2026-00-01T12:00',
    '2026-13-01T12:00', '2026-01-00T12:00', '2026-01-01T24:00',
    '2026-01-01T12:60', '2026-01-01', '2026-01-01T12:00Z',
    '2026-01-01T12:00:00', '0000-01-01T12:00', 'not a date',
  ])('rejects an invalid calendar/input value: %s', (value) => {
    expect(() => localDueAtToUtc(value)).toThrow(/valid due date/)
    expect(dueDateError(value)).not.toBeNull()
  })

  it('accepts a real leap day and does not invent a future-date requirement', () => {
    expect(localDueAtToUtc('2024-02-29T12:00')).toBe('2024-02-29T12:00:00.000Z')
    expect(dueDateError('2024-02-29T12:00')).toBeNull()
  })

  it.each(['2026-02-30T12:00:00Z', '2026-01-01T12:00:00', 'not a date']) (
    'rejects an invalid or timezone-less saved instant: %s',
    (value) => expect(() => dueAtToLocalInput(value)).toThrow(/saved due date is invalid/),
  )
})

describe('controlled grader selection and payload', () => {
  it('copies snapshot fields without sharing the parent assignment array', () => {
    const snapshot = { dueAt: '2026-10-12T12:00:00Z', isPublished: false, graderIds: [instructorId] }
    const value = examSettingsFromSnapshot(snapshot)
    expect(value).toEqual({ dueAtLocal: '2026-10-12T12:00', isPublished: false, graderIds: [instructorId] })
    expect(value.graderIds).not.toBe(snapshot.graderIds)
  })

  it('adds/removes one grader without mutating or clearing other assignments', () => {
    const current = Object.freeze([instructorId])
    expect(toggleGraderSelection(current, taId)).toEqual([instructorId, taId])
    expect(toggleGraderSelection(current, instructorId)).toEqual([])
    expect(current).toEqual([instructorId])
  })

  it('accepts an empty selection but rejects invalid, duplicate, or unavailable IDs', () => {
    expect(graderSelectionError([], [])).toBeNull()
    expect(graderSelectionError([instructorId, taId], options)).toBeNull()
    expect(graderSelectionError(['not-a-user-id'], options)).toMatch(/ID is invalid/)
    expect(graderSelectionError([instructorId, instructorId], options)).toMatch(/more than once/)
    expect(graderSelectionError([taId], options.slice(0, 1))).toMatch(/no longer available/)
  })

  it('merges proposed fields without silently changing an untouched deadline/revision', () => {
    const saved = {
      dueAt: '2026-10-12T12:00:12.123456+00:00',
      isPublished: false,
      graderIds: [instructorId],
      updatedAt: '2026-10-12T09:00:12.987654+00:00',
    }
    const value = { ...examSettingsFromSnapshot(saved), isPublished: true, graderIds: [instructorId, taId] }
    expect(examSettingsToPayload(value, options, saved)).toEqual({
      due_at: saved.dueAt,
      is_published: true,
      grader_ids: [instructorId, taId],
      expected_updated_at: saved.updatedAt,
    })
    expect(saved.isPublished).toBe(false)
    expect(saved.graderIds).toEqual([instructorId])
  })

  it('allows intentional deadline/assignment clearing', () => {
    expect(examSettingsToPayload({ dueAtLocal: '', isPublished: false, graderIds: [] }, [])).toEqual({
      due_at: null, is_published: false, grader_ids: [],
    })
  })

  it('does not produce a payload with invalid course assignments', () => {
    expect(() => examSettingsToPayload({ dueAtLocal: '', isPublished: true, graderIds: [taId] }, options.slice(0, 1))).toThrow(/no longer available/)
  })
})
