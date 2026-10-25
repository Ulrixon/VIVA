import { describe, expect, it } from 'vitest'
import { parseStudentListCsv } from './studentListCsv'
import { confirmedStudentListRoster, createStudentListRecoveryTracker, isStudentListPreviewForDisplay } from './studentListUploadState'
import type { StudentListUploadResult, StudentRosterEntry } from './studentListTypes'

const existing: StudentRosterEntry[] = [{ email: 'synthetic.existing@vt.edu', full_name: null, status: 'active' }]
const preview = () => parseStudentListCsv('email\nsynthetic.new@vt.edu')
const result = (): StudentListUploadResult => ({
  exam_id: '1', revision: 'opaque-1', roster: [...existing, { email: 'synthetic.new@vt.edu', full_name: null, status: 'invited' }], added: 0, invited: 1, skipped: 0, rejected: [],
})
describe('confirmed roster updates', () => {
  it('accepts useful invalid-row previews without requiring them to be uploadable', () => {
    expect(isStudentListPreviewForDisplay(parseStudentListCsv('email\nnot-an-email'))).toBe(true)
    expect(isStudentListPreviewForDisplay(parseStudentListCsv('missing\nsynthetic@vt.edu'))).toBe(true)
  })
  it.each([null, {}, { fileName: 'mock.csv', errors: [], rows: null },
    { fileName: 'mock.csv', errors: [], rows: [{ rowNumber: 2, errors: [], student: { email: {} } }] },
    { fileName: 'mock.csv', errors: [null], rows: [] },
    { fileName: 'mock.csv', errors: [], rows: [{ rowNumber: 2, errors: [], student: { email: 'synthetic@vt.edu', full_name: [] } }] },
  ])('rejects broken injected parser output %j before React rendering', (value) => {
    expect(isStudentListPreviewForDisplay(value)).toBe(false)
  })
  it('returns a separate complete roster without mutating saved rows or draft', () => {
    const response = result()
    const draft = preview()
    const before = structuredClone({ existing, draft, response })
    const saved = confirmedStudentListRoster('1', existing, draft, response)
    expect(saved).toEqual(response.roster)
    expect(saved).not.toBe(response.roster)
    expect(saved[0]).not.toBe(existing[0])
    expect({ existing, draft, response }).toEqual(before)
  })
  it('does not clear the roster for a success response that omitted existing students', () => {
    const response = { ...result(), roster: [{ email: 'synthetic.new@vt.edu', full_name: null, status: 'invited' as const }] }
    expect(() => confirmedStudentListRoster('1', existing, preview(), response)).toThrow('preserve the complete roster')
    expect(existing).toEqual([{ email: 'synthetic.existing@vt.edu', full_name: null, status: 'active' }])
  })
  it('cannot silently demote an existing active student into an invite', () => {
    const response = result()
    response.roster[0] = { ...response.roster[0], status: 'invited' }
    expect(() => confirmedStudentListRoster('1', existing, preview(), response)).toThrow()
  })
  it('allows an existing pending invite to become active without removing it', () => {
    const old: StudentRosterEntry[] = [{ email: 'synthetic.existing@vt.edu', full_name: null, status: 'invited' }]
    expect(confirmedStudentListRoster('1', old, preview(), result())[0].status).toBe('active')
  })
  it('accepts authoritative profile name changes/null rather than pretending imported metadata is stored', () => {
    const old: StudentRosterEntry[] = [{ ...existing[0], full_name: 'Saved synthetic name' }]
    expect(confirmedStudentListRoster('1', old, preview(), result())[0].full_name).toBeNull()
    expect(old[0].full_name).toBe('Saved synthetic name')
  })
  it.each(['wrong-exam', 'duplicate', 'missing-input'] as const)('rejects %s confirmed results', (mode) => {
    const response = result()
    if (mode === 'wrong-exam') response.exam_id = '2'
    if (mode === 'duplicate') response.roster.push({ ...response.roster[0] })
    if (mode === 'missing-input') response.roster = [...existing]
    expect(() => confirmedStudentListRoster('1', existing, preview(), response)).toThrow()
  })
  it('compares against the latest parent roster rather than a stale import-time snapshot', () => {
    const latest: StudentRosterEntry[] = [...existing, { email: 'synthetic.concurrent@vt.edu', full_name: null, status: 'active' }]
    expect(() => confirmedStudentListRoster('1', latest, preview(), result())).toThrow()
  })
  it('blocks invalid drafts even when a mock returns success', () => {
    const draft = parseStudentListCsv('email\nnot-an-email')
    expect(() => confirmedStudentListRoster('1', existing, draft, result())).toThrow()
  })
  it('preserves existing students for partial/all-rejected successes without requiring rejected emails to be added', () => {
    const partial = result()
    partial.roster = [...existing]
    partial.invited = 0
    partial.rejected = [{ index: 0, code: 'ineligible_student' }]
    expect(confirmedStudentListRoster('1', existing, preview(), partial)).toEqual(existing)
    partial.roster = []
    expect(() => confirmedStudentListRoster('1', existing, preview(), partial)).toThrow('preserve the complete roster')
  })
})

describe('explicit per-exam authoritative-GET recovery', () => {
  it('does not unlock from status/array changes or a reused key', () => {
    const gate = createStudentListRecoveryTracker()
    gate.observe('1', 'get-1', true)
    gate.markUncertain('1')
    expect(gate.observe('1', null, true)).toBe(false)
    expect(gate.observe('1', 'get-1', false)).toBe(false)
    expect(gate.observe('1', 'get-1', true)).toBe(false)
    expect(gate.isBlocked('1')).toBe(true)
    expect(gate.begin('1')).toBe(false)
  })
  it('unlocks a matching exam with a fresh successful GET epoch even if its opaque revision did not change', () => {
    const gate = createStudentListRecoveryTracker()
    gate.observe('1', 'epoch-1:unchanged-revision', true)
    gate.markUncertain('1')
    expect(gate.observe('1', 'epoch-2:unchanged-revision', true)).toBe(true)
    expect(gate.isBlocked('1')).toBe(false)
    expect(gate.begin('1')).toBe(true)
  })
  it('retains exam A’s block through switches and reads of B', () => {
    const gate = createStudentListRecoveryTracker()
    gate.observe('1', 'a1', true); gate.markUncertain('1')
    expect(gate.observe('2', 'b1', true)).toBe(false)
    expect(gate.begin('2')).toBe(true)
    gate.finish('2')
    gate.observe('1', 'a1', true)
    expect(gate.isBlocked('1')).toBe(true)
    gate.observe('1', 'a2', true)
    expect(gate.isBlocked('1')).toBe(false)
  })
  it('consumes a GET epoch received while POST is pending so it cannot clear the later unknown result', () => {
    const gate = createStudentListRecoveryTracker()
    gate.observe('1', 'get-1', true)
    expect(gate.begin('1')).toBe(true)
    expect(gate.begin('2')).toBe(false)
    expect(gate.observe('1', 'get-overlapped', true)).toBe(false)
    gate.markUncertain('1'); gate.finish('1')
    expect(gate.observe('1', 'get-overlapped', true)).toBe(false)
    expect(gate.isBlocked('1')).toBe(true)
    expect(gate.observe('1', 'get-after-post', true)).toBe(true)
  })
  it('does not let a failed/loading GET epoch become reconciliation simply by becoming ready', () => {
    const gate = createStudentListRecoveryTracker()
    gate.markUncertain('1')
    expect(gate.observe('1', 'failed-get', false)).toBe(false)
    expect(gate.observe('1', 'failed-get', true)).toBe(false)
    expect(gate.isBlocked('1')).toBe(true)
    expect(gate.observe('1', 'successful-get', true)).toBe(true)
  })
  it('does not finish a different exam’s pending operation', () => {
    const gate = createStudentListRecoveryTracker()
    gate.begin('1'); gate.finish('2')
    gate.markUncertain('1')
    expect(gate.observe('1', 'too-early', true)).toBe(false)
    gate.finish('1')
    expect(gate.observe('1', 'fresh-read', true)).toBe(true)
  })
})
