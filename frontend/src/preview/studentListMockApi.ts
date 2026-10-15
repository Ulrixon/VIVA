import type { StudentListUploadPayload, StudentListUploadResult, StudentRosterEntry } from '../lib/studentListTypes'

export type StudentListMockOutcome = 'success' | 'forbidden' | 'invalid' | 'network' | 'malformed'

/** Synthetic fixture builder, not a backend implementation or account lookup. Adds only. */
export function mockStudentListResult(
  existing: readonly StudentRosterEntry[], payload: StudentListUploadPayload,
): StudentListUploadResult {
  const roster = existing.map((entry) => ({ ...entry }))
  const emails = new Set(roster.map((entry) => entry.email))
  let invited = 0
  let skipped = 0
  for (const student of payload.students) {
    if (emails.has(student.email)) { skipped += 1; continue }
    roster.push({ ...student, status: 'invited' })
    emails.add(student.email)
    invited += 1
  }
  return { exam_id: payload.exam_id, roster, added: 0, invited, skipped }
}

/** Intercepts a proposed POST in memory: this function never delegates to real fetch. */
export function studentListMockResponse(
  existing: readonly StudentRosterEntry[], payload: StudentListUploadPayload, outcome: StudentListMockOutcome,
): Response {
  if (outcome === 'network') throw new TypeError('Synthetic connection interruption')
  if (outcome === 'forbidden') return Response.json({ detail: 'Synthetic permission rejection' }, { status: 403 })
  if (outcome === 'invalid') return Response.json({
    errors: [{ row_number: 2, code: 'ineligible_student' }],
  }, { status: 422 })
  if (outcome === 'malformed') return Response.json({ exam_id: payload.exam_id, roster: [] })
  return Response.json(mockStudentListResult(existing, payload))
}
