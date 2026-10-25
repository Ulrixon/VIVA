import { describe, expect, it } from 'vitest'
import { mockStudentListResult, studentListMockResponse } from './studentListMockApi'
import type { StudentRosterEntry } from '../lib/studentListTypes'

const saved: StudentRosterEntry[] = [{ email: 'synthetic.existing@vt.edu', full_name: null, status: 'active' }]
const payload = { exam_id: '9007199254740993', students: [{ email: 'synthetic.new@vt.edu' }, { email: 'synthetic.existing@vt.edu' }] }
describe('synthetic add-only mock responses', () => {
  it('preserves the saved list and skips repeated imports without account creation', () => {
    const before = structuredClone(saved)
    const first = mockStudentListResult(saved, payload)
    expect(first).toMatchObject({ exam_id: payload.exam_id, added: 0, invited: 1, skipped: 1 })
    expect(first.roster).toEqual([...saved, { email: 'synthetic.new@vt.edu', full_name: null, status: 'invited' }])
    expect(first.revision).toMatch(/^synthetic-/)
    expect(first.rejected).toEqual([])
    const repeated = mockStudentListResult(first.roster, payload)
    expect(repeated).toMatchObject({ invited: 0, skipped: 2 })
    expect(saved).toEqual(before)
  })
  it.each(['forbidden', 'schema'] as const)('returns a rejected %s response without touching saved rows', (outcome) => {
    const before = structuredClone(saved)
    expect(studentListMockResponse(saved, payload, outcome).ok).toBe(false)
    expect(saved).toEqual(before)
  })
  it('models partial200 row rejections with original JSON indices rather than fake422 lines', async () => {
    const response = studentListMockResponse(saved, payload, 'invalid')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ added: 0, invited: 0, skipped: 1, rejected: [{ index: 0, code: 'ineligible_student' }] })
  })
  it('models an unknown outcome without clearing the displayed roster', () => {
    expect(() => studentListMockResponse(saved, payload, 'network')).toThrow('Synthetic connection interruption')
    expect(saved).toHaveLength(1)
  })
  it('can simulate a malformed success response for adapter rejection', async () => {
    expect(await studentListMockResponse(saved, payload, 'malformed').json()).toEqual({ exam_id: payload.exam_id, roster: [] })
  })
})
