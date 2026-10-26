import { describe, expect, it } from 'vitest'
import { rebaseExamAfterSettings, sameExamContentBaseline } from './examBuilderSetupRevision'

const before = '2026-10-24T12:00:00.123456Z'
const after = '2026-10-24T12:00:01.123456Z'
const exam = { exam_id: '42', course_id: '2', updated_at: before, is_published: false, content_locked: false,
  title: 'Synthetic saved exam', questions: [{ prompt: 'Keep content' }], rubric: [{ name: 'Keep rubric' }] }
const handoff = { examId: '42', expectedRevision: before, updatedAt: after, isPublished: true }

describe('settings/content revision handoff', () => {
  it('rebases only the matching known baseline without replacing content or mutating the saved input', () => {
    const result = rebaseExamAfterSettings(exam, handoff)
    expect(result.status).toBe('applied')
    expect(result.exam.updated_at).toBe(after)
    expect(result.exam.is_published).toBe(true)
    expect(result.exam.questions).toBe(exam.questions)
    expect(result.exam.rubric).toBe(exam.rubric)
    expect(result.exam.title).toBe(exam.title)
    expect(exam.updated_at).toBe(before)
    expect(exam.is_published).toBe(false)
  })
  it('ignores a different exam rather than changing the edit target', () => {
    expect(rebaseExamAfterSettings(exam, { ...handoff, examId: '43' })).toEqual({ status: 'unrelated', exam })
  })
  it('refuses a stale baseline, even if the revision being offered is newer', () => {
    expect(rebaseExamAfterSettings(exam, { ...handoff, expectedRevision: '2026-10-24T11:00:00Z' })).toEqual({ status: 'stale', exam })
  })
  it('makes an already applied handoff idempotent', () => {
    const applied = rebaseExamAfterSettings(exam, handoff).exam
    expect(rebaseExamAfterSettings(applied, handoff)).toEqual({ status: 'unchanged', exam: applied })
  })
  it('supports successive independently verified settings saves', () => {
    const applied = rebaseExamAfterSettings(exam, handoff).exam
    const next = rebaseExamAfterSettings(applied, { ...handoff, expectedRevision: after, updatedAt: '2026-10-24T12:00:02Z' })
    expect(next.status).toBe('applied')
    expect(next.exam.updated_at).toBe('2026-10-24T12:00:02Z')
  })
  it('does not change publication without an explicit publication field', () => {
    const result = rebaseExamAfterSettings(exam, { examId: '42', expectedRevision: before, updatedAt: after })
    expect(result.exam.is_published).toBe(false)
  })
  it.each(['not a timestamp', '', '2026-02-30T00:00:00Z', `${after}\n`, `${after}\r`, `${after}\u2028`, `${after}\u2029`])('rejects invalid revision %j', (value) => {
    expect(rebaseExamAfterSettings(exam, { ...handoff, updatedAt: value }).status).toBe('stale')
    expect(rebaseExamAfterSettings(exam, { ...handoff, expectedRevision: value }).status).toBe('stale')
  })
  it('rejects nonboolean publication instead of rebasing it into the summary', () => {
    expect(rebaseExamAfterSettings(exam, { ...handoff, isPublished: 'true' as unknown as boolean }).status).toBe('stale')
  })
})

describe('fresh content preflight', () => {
  it('accepts exactly the revision and content lock the editor loaded', () => {
    expect(sameExamContentBaseline(exam, { ...exam })).toBe(true)
  })
  it.each([
    { exam_id: '43' }, { course_id: '3' }, { updated_at: after }, { content_locked: true },
    { content_locked: 'false' as unknown as boolean },
  ])('blocks a changed target, revision or lock before a PUT: %j', (change) => {
    expect(sameExamContentBaseline(exam, { ...exam, ...change })).toBe(false)
  })
  it('also rechecks a previously locked editor before a title-only update', () => {
    const locked = { ...exam, content_locked: true }
    expect(sameExamContentBaseline(locked, { ...locked })).toBe(true)
    expect(sameExamContentBaseline(locked, exam)).toBe(false)
  })
})
