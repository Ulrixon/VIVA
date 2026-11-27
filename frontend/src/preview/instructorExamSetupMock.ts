import { createInstructorExamSetupApi } from '../lib/instructorExamSetupApi'
import type { InstructorExamReference } from '../lib/instructorExamSetupApi'
import { createStudentListApi } from '../lib/studentListApi'
import type { StudentListUploadPayload, StudentRosterEntry } from '../lib/studentListTypes'
import { mockStudentListResult } from './studentListMockApi'

export type SetupSaveOutcome = 'success' | 'conflict' | 'network'
export type SetupImportOutcome = 'success' | 'partial' | 'forbidden' | 'network'
const ORIGIN = 'https://mock.viva.invalid'
const graders = [
  { id: '11111111-1111-4111-8111-111111111111', label: 'Synthetic instructor', course_role: 'instructor' },
  { id: '22222222-2222-4222-8222-222222222222', label: 'Synthetic teaching assistant', course_role: 'ta' },
]
interface Stored {
  exam: InstructorExamReference
  settings: { due_at: string | null; is_published: boolean; grader_ids: string[]; updated_at: string }
  roster: StudentRosterEntry[]
}

/** Review artifact only. Every request is intercepted; no Auth/API/database call. */
export function createInstructorExamSetupMock() {
  const exams = new Map<string, Stored>()
  let saveOutcome: SetupSaveOutcome = 'success'
  let importOutcome: SetupImportOutcome = 'success'
  let revision = 0
  const nextRevision = (after?: string) => new Date(Math.max(Date.UTC(2026, 9, 24, 12, 0, ++revision),
    after ? Date.parse(after) + 1 : 0)).toISOString()
  function add(exam: InstructorExamReference, updatedAt?: string, isPublished?: boolean) {
    const existing = exams.get(exam.examId)
    if (existing) {
      existing.exam = { ...exam }
      existing.settings = { ...existing.settings, updated_at: updatedAt ?? existing.settings.updated_at,
        is_published: isPublished ?? existing.settings.is_published }
      return
    }
    exams.set(exam.examId, { exam: { ...exam }, settings: { due_at: null, is_published: false,
      grader_ids: [], updated_at: updatedAt ?? nextRevision(), ...(isPublished === undefined ? {} : { is_published: isPublished }) },
      roster: [{ email: 'synthetic.existing@vt.edu', full_name: 'Synthetic existing student', status: 'active' }] })
  }
  add({ examId: '41', courseId: '2', title: 'Synthetic saved exam — configure settings and roster' })
  add({ examId: '43', courseId: '9007199254740993', title: 'Synthetic exam in another course' })
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.origin !== ORIGIN) throw new Error('Saved exam integration mock never calls external services.')
    await new Promise<void>((resolve, reject) => {
      if (init?.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
      const done = () => { init?.signal?.removeEventListener('abort', abort); resolve() }
      const timer = setTimeout(done, init?.method === 'GET' ? 120 : 600)
      function abort() { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
      init?.signal?.addEventListener('abort', abort, { once: true })
    })
    if (url.pathname === '/exams' && init?.method === 'GET') {
      return Response.json([...exams.values()].filter((entry) => entry.exam.courseId === url.searchParams.get('course_id')).map(({ exam, settings }) => ({
        exam_id: exam.examId, course_id: exam.courseId, title: exam.title, instructions: null,
        due_at: settings.due_at, is_published: settings.is_published,
      })))
    }
    const match = /^\/exams\/([1-9][0-9]*)\/(settings|graders)$/.exec(url.pathname)
    if (match) {
      const stored = exams.get(match[1])
      if (!stored) return Response.json({ detail: 'Synthetic exam not found' }, { status: 404 })
      if (match[2] === 'graders' && init?.method === 'GET') return Response.json(graders)
      if (match[2] === 'settings') {
        if (init?.method === 'PUT') {
          const body = JSON.parse(String(init.body))
          if (saveOutcome === 'conflict' || body.expected_updated_at !== stored.settings.updated_at) {
            return Response.json({ detail: 'Synthetic revision conflict' }, { status: 409 })
          }
          stored.settings = { due_at: body.due_at, is_published: body.is_published,
            grader_ids: [...body.grader_ids], updated_at: nextRevision(stored.settings.updated_at) }
          // Deliberately commit in memory then lose the reply: unknown is not rollback.
          if (saveOutcome === 'network') throw new TypeError('Synthetic lost settings response')
        }
        return Response.json({ exam_id: stored.exam.examId, course_id: stored.exam.courseId, ...stored.settings })
      }
    }
    if (url.pathname === '/StudentList' && init?.method === 'GET') {
      const id = url.searchParams.get('exam_id') ?? ''
      const stored = exams.get(id)
      if (!stored) return Response.json({ detail: 'Synthetic exam not found' }, { status: 404 })
      const result = mockStudentListResult(stored.roster, { exam_id: id, students: [] })
      return Response.json({ exam_id: id, revision: result.revision, roster: result.roster })
    }
    if (url.pathname === '/UploadStudentList' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as StudentListUploadPayload
      const stored = exams.get(body.exam_id)
      if (!stored) return Response.json({ detail: 'Synthetic exam not found' }, { status: 404 })
      if (importOutcome === 'forbidden') return Response.json({ detail: 'Synthetic permission rejection' }, { status: 403 })
      const result = mockStudentListResult(stored.roster, body, importOutcome === 'partial' ? [{ index: 0, code: 'ineligible_student' }] : [])
      stored.roster = result.roster
      if (importOutcome === 'network') throw new TypeError('Synthetic lost roster response')
      return Response.json(result)
    }
    throw new Error('Saved exam integration mock received an unexpected endpoint.')
  }
  const getToken = async () => 'synthetic-preview-session'
  return {
    setupApi: createInstructorExamSetupApi(ORIGIN, getToken, fetcher),
    rosterApi: createStudentListApi(ORIGIN, getToken, fetcher),
    addCreated: add,
    setSaveOutcome(value: SetupSaveOutcome) { saveOutcome = value },
    setImportOutcome(value: SetupImportOutcome) { importOutcome = value },
  }
}
