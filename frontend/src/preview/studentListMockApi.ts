import type { StudentListRejectedRow, StudentListUploadPayload, StudentListUploadResult, StudentRosterEntry } from '../lib/studentListTypes'

export type StudentListMockOutcome = 'success' | 'forbidden' | 'invalid' | 'schema' | 'network' | 'malformed'

/** Synthetic fixture builder, not a backend implementation or account lookup. Adds only. */
export function mockStudentListResult(
  existing: readonly StudentRosterEntry[], payload: StudentListUploadPayload, rejected: StudentListRejectedRow[] = [],
): StudentListUploadResult {
  const roster = existing.map((entry) => ({ ...entry }))
  const emails = new Set(roster.map((entry) => entry.email))
  let invited = 0
  let skipped = 0
  for (const [index, student] of payload.students.entries()) {
    if (rejected.some((row) => row.index === index)) continue
    if (emails.has(student.email)) { skipped += 1; continue }
    roster.push({ email: student.email, full_name: null, status: 'invited' })
    emails.add(student.email)
    invited += 1
  }
  roster.sort((a, b) => a.email < b.email ? -1 : a.email > b.email ? 1 : 0)
  let hash = 2166136261
  for (const character of JSON.stringify(roster.map(({ email, status }) => [email, status]))) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0
  }
  return { exam_id: payload.exam_id, revision: `synthetic-${hash.toString(16)}`, roster, added: 0, invited, skipped, rejected: rejected.map((row) => ({ ...row })) }
}

/** Intercepts the reviewed POST shape in memory; never delegates to real fetch. */
export function studentListMockResponse(
  existing: readonly StudentRosterEntry[], payload: StudentListUploadPayload, outcome: StudentListMockOutcome,
): Response {
  if (outcome === 'network') throw new TypeError('Synthetic connection interruption')
  if (outcome === 'forbidden') return Response.json({ detail: 'Synthetic permission rejection' }, { status: 403 })
  if (outcome === 'schema') return Response.json({ detail: [{ msg: 'Synthetic schema rejection' }] }, { status: 422 })
  if (outcome === 'malformed') return Response.json({ exam_id: payload.exam_id, roster: [] })
  return Response.json(mockStudentListResult(existing, payload, outcome === 'invalid' ? [{ index: 0, code: 'ineligible_student' }] : []))
}
