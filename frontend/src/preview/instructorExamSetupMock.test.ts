import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInstructorExamSetupMock } from './instructorExamSetupMock'
import { parseStudentListCsv } from '../lib/studentListCsv'

async function finish<T>(pending: Promise<T>): Promise<T> { await vi.runAllTimersAsync(); return pending }
afterEach(() => vi.useRealTimers())

describe('isolated saved-exam integration mock', () => {
  it('returns real-contract course summaries and saved settings without any global fetch', async () => {
    vi.useFakeTimers()
    const remote = vi.spyOn(globalThis, 'fetch')
    const mock = createInstructorExamSetupMock()
    expect(await finish(mock.setupApi.listExams('2'))).toEqual([{ examId: '41', courseId: '2', title: 'Synthetic saved exam — configure settings and roster' }])
    expect((await finish(mock.setupApi.loadSettings('41'))).isPublished).toBe(false)
    expect(remote).not.toHaveBeenCalled()
    remote.mockRestore()
  })
  it('saves then reloads the same mock values and exact advancing revision', async () => {
    vi.useFakeTimers()
    const { setupApi } = createInstructorExamSetupMock()
    const before = await finish(setupApi.loadSettings('41'))
    const saved = await finish(setupApi.saveSettings('41', { dueAtLocal: '', isPublished: true, graderIds: [] }, [], before))
    expect(saved.updatedAt).not.toBe(before.updatedAt)
    expect(await finish(setupApi.loadSettings('41'))).toEqual(saved)
  })
  it('shows why a lost response is not proof of rollback', async () => {
    vi.useFakeTimers()
    const mock = createInstructorExamSetupMock()
    const before = await finish(mock.setupApi.loadSettings('41'))
    mock.setSaveOutcome('network')
    const pending = mock.setupApi.saveSettings('41', { dueAtLocal: '', isPublished: true, graderIds: [] }, [], before).catch((error) => error)
    const error = await finish(pending)
    expect(error.outcome).toBe('unknown')
    expect((await finish(mock.setupApi.loadSettings('41'))).isPublished).toBe(true)
  })
  it('partial imports retain the saved roster and expose reviewed rejected indices', async () => {
    vi.useFakeTimers()
    const mock = createInstructorExamSetupMock()
    mock.setImportOutcome('partial')
    const result = await finish(mock.rosterApi.upload('41', parseStudentListCsv('email\nsynthetic.first@vt.edu\nsynthetic.second@vt.edu')))
    expect(result.rejected).toEqual([{ index: 0, code: 'ineligible_student' }])
    expect(result.invited).toBe(1)
    expect(result.roster.map((entry) => entry.email)).toEqual(['synthetic.existing@vt.edu', 'synthetic.second@vt.edu'])
    expect((await finish(mock.rosterApi.load('41'))).roster).toEqual(result.roster)
  })
  it('content saves align the settings revision without resetting settings or roster', async () => {
    vi.useFakeTimers()
    const mock = createInstructorExamSetupMock()
    const before = await finish(mock.setupApi.loadSettings('41'))
    const saved = await finish(mock.setupApi.saveSettings('41', { dueAtLocal: '', isPublished: true, graderIds: [] }, [], before))
    const roster = await finish(mock.rosterApi.upload('41', parseStudentListCsv('email\nsynthetic.new@vt.edu')))
    mock.addCreated({ examId: '41', courseId: '2', title: 'Updated synthetic title' }, '2026-10-24T14:00:00Z', true)
    expect(await finish(mock.setupApi.loadSettings('41'))).toEqual({ ...saved, updatedAt: '2026-10-24T14:00:00Z' })
    expect((await finish(mock.rosterApi.load('41'))).roster).toEqual(roster.roster)
    expect((await finish(mock.setupApi.listExams('2')))[0].title).toBe('Updated synthetic title')
  })
})
