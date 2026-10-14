import { describe, expect, it } from 'vitest'
import { parseStudentListCsv } from './studentListCsv'
import { confirmedStudentListRoster, isStudentListPreviewForDisplay } from './studentListUploadState'
import type { StudentListUploadResult, StudentRosterEntry } from './studentListTypes'

const existing: StudentRosterEntry[] = [{ email: 'synthetic.existing@vt.edu', status: 'active' }]
const preview = () => parseStudentListCsv('email\nsynthetic.new@vt.edu')
const result = (): StudentListUploadResult => ({
  exam_id: '1', roster: [...existing, { email: 'synthetic.new@vt.edu', status: 'invited' }], added: 0, invited: 1, skipped: 0,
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
    const response = { ...result(), roster: [{ email: 'synthetic.new@vt.edu', status: 'invited' as const }] }
    expect(() => confirmedStudentListRoster('1', existing, preview(), response)).toThrow('preserve the complete roster')
    expect(existing).toEqual([{ email: 'synthetic.existing@vt.edu', status: 'active' }])
  })
  it('cannot silently demote an existing active student into an invite', () => {
    const response = result()
    response.roster[0] = { ...response.roster[0], status: 'invited' }
    expect(() => confirmedStudentListRoster('1', existing, preview(), response)).toThrow()
  })
  it('allows an existing pending invite to become active without removing it', () => {
    const old: StudentRosterEntry[] = [{ email: 'synthetic.existing@vt.edu', status: 'invited' }]
    expect(confirmedStudentListRoster('1', old, preview(), result())[0].status).toBe('active')
  })
  it('does not overwrite saved student metadata as a side effect of this add-only import', () => {
    const old: StudentRosterEntry[] = [{ ...existing[0], full_name: 'Saved synthetic name', sis_user_id: 'SYNTHETIC-1' }]
    expect(() => confirmedStudentListRoster('1', old, preview(), result())).toThrow()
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
    const latest: StudentRosterEntry[] = [...existing, { email: 'synthetic.concurrent@vt.edu', status: 'active' }]
    expect(() => confirmedStudentListRoster('1', latest, preview(), result())).toThrow()
  })
  it('blocks invalid drafts even when a mock returns success', () => {
    const draft = parseStudentListCsv('email\nnot-an-email')
    expect(() => confirmedStudentListRoster('1', existing, draft, result())).toThrow()
  })
})
