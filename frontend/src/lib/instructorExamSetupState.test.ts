import { describe, expect, it, vi } from 'vitest'
import { examSettingsFromSnapshot } from './examSettings'
import { ExamSettingsApiError } from './examSettingsApi'
import { createInstructorExamSetupController, settingsAreDirty, setupBusy } from './instructorExamSetupState'
import type { SavedExamSettings } from './examSettingsApi'
import type { InstructorExamSetupApi } from './instructorExamSetupApi'
import type { InstructorExamSetupCallbacks } from './instructorExamSetupState'
import type { StudentRosterApi, StudentRosterSnapshot } from './studentListTypes'

const grader = { id: '11111111-1111-4111-8111-111111111111', label: 'Synthetic grader', courseRole: 'ta' as const }
const exam = (examId = '1') => ({ examId, courseId: '10', title: `Synthetic exam ${examId}` })
const saved = (examId = '1'): SavedExamSettings => ({ examId, courseId: '10', dueAt: null,
  isPublished: false, graderIds: [grader.id], updatedAt: '2026-10-24T12:00:00.123456Z' })
const roster = (examId = '1'): StudentRosterSnapshot => ({ exam_id: examId, revision: 'a'.repeat(32),
  roster: [{ email: 'synthetic.existing@vt.edu', full_name: null, status: 'active' }] })
const settle = async () => { for (let n = 0; n < 8; n++) await Promise.resolve() }
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
function fixture(callbacks: InstructorExamSetupCallbacks = {}) {
  const api = {
    listExams: vi.fn(async () => [exam()]),
    loadSettings: vi.fn(async (id: string) => saved(id)),
    loadGraders: vi.fn(async () => [grader]),
    saveSettings: vi.fn(async (id: string) => ({ ...saved(id), isPublished: true, updatedAt: '2026-10-24T13:00:00Z' })),
  } satisfies InstructorExamSetupApi
  const rosterApi = { load: vi.fn(async (id: string) => roster(id)), upload: vi.fn() } satisfies StudentRosterApi
  const controller = createInstructorExamSetupController(api, rosterApi, callbacks)
  return { api, rosterApi, controller }
}

describe('saved-exam setup owner', () => {
  it('starts visible but unsaved, with no reads or automatic writes', () => {
    const { controller, api, rosterApi } = fixture()
    expect(controller.getSnapshot().exam).toBeNull()
    expect(controller.getSnapshot().settings.saved).toBeNull()
    expect(api.loadSettings).not.toHaveBeenCalled()
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(rosterApi.upload).not.toHaveBeenCalled()
  })
  it('opens only the chosen saved exam and loads independent settings, graders and roster', async () => {
    const { controller, api, rosterApi } = fixture()
    expect(controller.open(exam())).toBe(true)
    await settle()
    expect(controller.getSnapshot().settings.status).toBe('ready')
    expect(controller.getSnapshot().settings.value.graderIds).toEqual([grader.id])
    expect(controller.getSnapshot().roster.saved).toEqual(roster())
    expect(api.loadSettings.mock.calls[0][0]).toBe('1')
    expect(rosterApi.load.mock.calls[0][0]).toBe('1')
    expect(api.saveSettings).not.toHaveBeenCalled()
  })
  it('refuses wrong-course settings and wrong-exam rosters rather than displaying them', async () => {
    const { controller, api, rosterApi } = fixture()
    api.loadSettings.mockResolvedValue({ ...saved(), courseId: '99' })
    rosterApi.load.mockResolvedValue(roster('99'))
    controller.open(exam()); await settle()
    expect(controller.getSnapshot().settings.status).toBe('error')
    expect(controller.getSnapshot().settings.saved).toBeNull()
    expect(controller.getSnapshot().roster.status).toBe('error')
    expect(controller.getSnapshot().roster.saved).toBeNull()
  })
  it('retire stale settings/roster completions when switching between exams', async () => {
    const { controller, api, rosterApi } = fixture()
    const first = deferred<SavedExamSettings>(), firstRoster = deferred<StudentRosterSnapshot>()
    api.loadSettings.mockImplementationOnce(() => first.promise)
    rosterApi.load.mockImplementationOnce(() => firstRoster.promise)
    controller.open(exam()); controller.open(exam('2')); await settle()
    first.resolve(saved()); firstRoster.resolve(roster()); await settle()
    expect(controller.getSnapshot().exam?.examId).toBe('2')
    expect(controller.getSnapshot().settings.saved?.examId).toBe('2')
    expect(controller.getSnapshot().roster.saved?.exam_id).toBe('2')
  })
  it('writes only explicitly, carrying the exact saved revision and reviewed values', async () => {
    const { controller, api } = fixture()
    controller.open(exam()); await settle()
    expect(settingsAreDirty(controller.getSnapshot().settings)).toBe(false)
    await controller.saveSettings(); expect(api.saveSettings).not.toHaveBeenCalled()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    expect(settingsAreDirty(controller.getSnapshot().settings)).toBe(true)
    expect(api.saveSettings).not.toHaveBeenCalled()
    await controller.saveSettings()
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
    expect(api.saveSettings.mock.calls[0]).toEqual(['1', { dueAtLocal: '', isPublished: true, graderIds: [grader.id] },
      [grader], saved(), expect.any(AbortSignal)])
    expect(controller.getSnapshot().settings.saved?.updatedAt).toBe('2026-10-24T13:00:00Z')
    expect(settingsAreDirty(controller.getSnapshot().settings)).toBe(false)
  })
  it('locks repeated saves, navigation and reload during an in-flight settings PUT', async () => {
    const { controller, api, rosterApi } = fixture()
    controller.open(exam()); await settle()
    const pending = deferred<SavedExamSettings>()
    api.saveSettings.mockImplementationOnce(() => pending.promise)
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    const writing = controller.saveSettings()
    expect(setupBusy(controller.getSnapshot())).toBe(true)
    expect(controller.open(exam('2'))).toBe(false)
    await controller.saveSettings(); await controller.loadSettings(true); await controller.loadRoster(true)
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
    expect(api.loadSettings).toHaveBeenCalledTimes(1)
    expect(rosterApi.load).toHaveBeenCalledTimes(1)
    expect(() => controller.rosterOperation('1', true)).toThrow()
    pending.resolve({ ...saved(), isPublished: true }); await writing
    expect(setupBusy(controller.getSnapshot())).toBe(false)
  })
  it.each(['unknown', 'conflict'] as const)('reads back a %s write and offers the unsaved draft without resending it', async (mode) => {
    const { controller, api } = fixture()
    controller.open(exam()); await settle()
    const latest = { ...saved(), dueAt: '2026-11-01T10:00:00Z', updatedAt: '2026-10-24T14:00:00Z' }
    api.loadSettings.mockResolvedValueOnce(latest)
    api.saveSettings.mockRejectedValueOnce(new ExamSettingsApiError(mode === 'unknown' ? 503 : 409, 'Unavailable', mode === 'unknown' ? 'unknown' : 'rejected'))
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await controller.saveSettings()
    expect(controller.getSnapshot().settings.saved).toEqual(latest)
    expect(controller.getSnapshot().settings.value.isPublished).toBe(false)
    expect(controller.getSnapshot().settings.previousEdits?.isPublished).toBe(true)
    await controller.saveSettings()
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
    controller.restoreEdits()
    expect(controller.getSnapshot().settings.value.dueAtLocal).toBe(examSettingsFromSnapshot(latest).dueAtLocal)
    await controller.saveSettings()
    expect(api.saveSettings).toHaveBeenLastCalledWith('1', expect.objectContaining({ isPublished: true }),
      [grader], latest, expect.any(AbortSignal))
  })

  it('confirms a lost write response from a matching GET without a second PUT', async () => {
    const onSettingsRevision = vi.fn()
    const { controller, api } = fixture({ onSettingsRevision })
    controller.open(exam()); await settle()
    api.saveSettings.mockRejectedValueOnce(new ExamSettingsApiError(503, 'Lost response', 'unknown'))
    api.loadSettings.mockResolvedValueOnce({ ...saved(), isPublished: true, updatedAt: '2026-10-24T14:00:00Z' })
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await controller.saveSettings()
    expect(controller.getSnapshot().settings.message).toBe('The server confirms your requested settings are saved.')
    expect(settingsAreDirty(controller.getSnapshot().settings)).toBe(false)
    expect(controller.getSnapshot().settings.previousEdits).toBeNull()
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
    expect(onSettingsRevision).toHaveBeenCalledExactlyOnceWith({ examId: '1', updatedAt: '2026-10-24T14:00:00Z', isPublished: true })
  })

  it.each([401, 403, 422])('retains the draft after a confirmed HTTP %i rejection without reporting a save', async (status) => {
    const { controller, api } = fixture()
    controller.open(exam()); await settle()
    api.saveSettings.mockRejectedValueOnce(new ExamSettingsApiError(status, 'Settings rejected'))
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await controller.saveSettings()
    expect(api.loadSettings).toHaveBeenCalledTimes(1)
    expect(controller.getSnapshot().settings).toMatchObject({ message: null, error: 'Settings rejected', refresh: null })
    expect(settingsAreDirty(controller.getSnapshot().settings)).toBe(true)
  })

  it('keeps edits if verification fails or returns the wrong exam; Retry checks only the read', async () => {
    const { controller, api } = fixture()
    controller.open(exam()); await settle()
    api.saveSettings.mockResolvedValueOnce(saved('2'))
    api.loadSettings.mockRejectedValueOnce(new Error('PRIVATE details'))
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await controller.saveSettings()
    expect(controller.getSnapshot().settings.status).toBe('error')
    expect(controller.getSnapshot().settings.value.isPublished).toBe(true)
    expect(controller.getSnapshot().settings.error).not.toContain('PRIVATE')
    await controller.saveSettings()
    api.loadSettings.mockResolvedValueOnce(saved('2'))
    await controller.loadSettings()
    expect(controller.getSnapshot().settings.saved).toEqual(saved())
    await controller.loadSettings()
    expect(controller.getSnapshot().settings.previousEdits?.isPublished).toBe(true)
    expect(controller.getSnapshot().settings.refresh).toBeNull()
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
  })
  it('retains selected graders and dirty dates when eligible graders fail and recover', async () => {
    const { controller, api } = fixture()
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, dueAtLocal: '2026-11-01T12:00' })
    api.loadGraders.mockRejectedValueOnce(new Error('PRIVATE roster failure'))
    await controller.loadGraders()
    expect(controller.getSnapshot().settings.graderStatus).toBe('error')
    expect(controller.getSnapshot().settings.value.graderIds).toEqual([grader.id])
    await controller.saveSettings(); expect(api.saveSettings).not.toHaveBeenCalled()
    await controller.loadGraders()
    expect(controller.getSnapshot().settings.value.dueAtLocal).toBe('2026-11-01T12:00')
  })
  it('retains the existing roster on GET failure, then explicitly reloads and reconciles it', async () => {
    const { controller, rosterApi } = fixture()
    controller.open(exam()); await settle()
    controller.rosterUncertain('1')
    rosterApi.load.mockRejectedValueOnce(new Error('PRIVATE read'))
    await controller.loadRoster(true)
    expect(controller.getSnapshot().roster.saved).toEqual(roster())
    expect(controller.getSnapshot().roster.uncertain).toBe(true)
    expect(controller.getSnapshot().roster.reconciliation).toBe(0)
    await controller.loadRoster(true)
    expect(controller.getSnapshot().roster.uncertain).toBe(false)
    expect(controller.getSnapshot().roster.reconciliation).toBe(1)
  })
  it('unknown roster state survives switching away/back; automatic GET does not unlock it', async () => {
    const { controller } = fixture()
    controller.open(exam()); await settle(); controller.rosterUncertain('1')
    controller.open(exam('2')); await settle(); controller.open(exam()); await settle()
    expect(controller.getSnapshot().roster.uncertain).toBe(true)
    expect(controller.getSnapshot().roster.reconciliation).toBe(0)
    await controller.loadRoster(true)
    expect(controller.getSnapshot().roster.uncertain).toBe(false)
  })
  it('an upload lock prevents reload/navigation/settings writes and old GET cannot overwrite the import', async () => {
    const { controller, rosterApi, api } = fixture()
    controller.open(exam()); await settle()
    const delayed = deferred<StudentRosterSnapshot>()
    rosterApi.load.mockImplementationOnce(() => delayed.promise)
    const reading = controller.loadRoster(true)
    controller.rosterOperation('1', true)
    expect(controller.open(exam('2'))).toBe(false)
    await controller.loadRoster(true); await controller.saveSettings()
    expect(api.saveSettings).not.toHaveBeenCalled()
    controller.uploaded({ ...roster(), revision: 'b'.repeat(32), added: 0, invited: 1, skipped: 0, rejected: [],
      roster: [...roster().roster, { email: 'synthetic.new@vt.edu', full_name: null, status: 'invited' }] })
    controller.rosterOperation('1', false)
    delayed.resolve(roster()); await reading
    expect(controller.getSnapshot().roster.saved?.roster).toHaveLength(2)
    expect(controller.getSnapshot().roster.saved?.revision).toBe('b'.repeat(32))
  })
  it('refuses wrong-target upload callbacks and never removes existing rows from them', async () => {
    const { controller } = fixture()
    controller.open(exam()); await settle()
    expect(() => controller.rosterOperation('2', true)).toThrow()
    expect(() => controller.uploaded({ ...roster('2'), added: 0, invited: 0, skipped: 0, rejected: [] })).toThrow()
    expect(controller.getSnapshot().roster.saved).toEqual(roster())
  })
  it('StrictMode cleanup/setup permits future reads but never re-dispatches a write', async () => {
    const { controller, api } = fixture()
    controller.deactivate(); controller.activate(); controller.open(exam()); await settle()
    const pending = deferred<SavedExamSettings>()
    api.saveSettings.mockImplementationOnce(() => pending.promise)
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    const writing = controller.saveSettings()
    controller.deactivate(); controller.activate()
    expect(setupBusy(controller.getSnapshot())).toBe(true)
    await controller.loadSettings(true)
    expect(api.loadSettings).toHaveBeenCalledTimes(1)
    pending.resolve({ ...saved(), isPublished: true }); await writing
    await settle()
    expect(controller.getSnapshot().settings.previousEdits?.isPublished).toBe(true)
    expect(controller.getSnapshot().settings.saved?.isPublished).toBe(false)
    await controller.saveSettings(); expect(api.saveSettings).toHaveBeenCalledTimes(1)
  })

  it('keeps external content-operation locks separate while blocking every setup entry point', async () => {
    const onBusyChange = vi.fn()
    const { controller, api, rosterApi } = fixture({ onBusyChange })
    controller.setExternalBusy(true)
    expect(controller.open(exam())).toBe(false)
    expect(api.loadSettings).not.toHaveBeenCalled()
    expect(setupBusy(controller.getSnapshot())).toBe(false)
    controller.setExternalBusy(false)
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    const before = controller.getSnapshot()
    controller.setExternalBusy(true)
    controller.editSettings({ ...before.settings.value, isPublished: false })
    await controller.saveSettings(); await controller.loadSettings(true); await controller.loadGraders(); await controller.loadRoster(true)
    expect(controller.open(exam('2'))).toBe(false)
    expect(() => controller.rosterOperation('1', true)).toThrow()
    expect(controller.getSnapshot()).toBe(before)
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(api.loadSettings).toHaveBeenCalledTimes(1)
    expect(api.loadGraders).toHaveBeenCalledTimes(1)
    expect(rosterApi.load).toHaveBeenCalledTimes(1)
    expect(onBusyChange).not.toHaveBeenCalled()
    controller.setExternalBusy(false)
    await controller.saveSettings()
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
  })

  it('publishes a synchronous busy transition only when owned busy state changes', async () => {
    const onBusyChange = vi.fn()
    const { controller, api } = fixture({ onBusyChange })
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    const pending = deferred<SavedExamSettings>()
    api.saveSettings.mockImplementationOnce(() => pending.promise)
    const writing = controller.saveSettings()
    expect(onBusyChange.mock.calls).toEqual([[true]])
    await controller.saveSettings()
    expect(onBusyChange.mock.calls).toEqual([[true]])
    pending.resolve({ ...saved(), isPublished: true }); await writing
    expect(onBusyChange.mock.calls).toEqual([[true], [false]])
    controller.rosterOperation('1', true)
    controller.rosterUncertain('1')
    expect(onBusyChange.mock.calls).toEqual([[true], [false], [true]])
    controller.rosterOperation('1', false)
    controller.rosterOperation('1', false)
    expect(onBusyChange.mock.calls).toEqual([[true], [false], [true], [false]])
  })

  it('a parent lock failure prevents settings dispatch without mutating the saved snapshot or dropping edits', async () => {
    const { controller, api } = fixture({ onBusyChange: (busy) => { if (busy) throw new Error('PRIVATE page lock failure') } })
    controller.open(exam()); await settle()
    const previous = controller.getSnapshot().settings.saved
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await expect(controller.saveSettings()).resolves.toBeUndefined()
    expect(api.saveSettings).not.toHaveBeenCalled()
    expect(controller.getSnapshot().settings.saved).toBe(previous)
    expect(controller.getSnapshot().settings.value.isPublished).toBe(true)
    expect(setupBusy(controller.getSnapshot())).toBe(false)
    expect(controller.getSnapshot().settings.error).toContain('No settings save was sent')
    expect(controller.getSnapshot().settings.error).not.toContain('PRIVATE')
    const before = controller.getSnapshot()
    expect(() => controller.rosterOperation('1', true)).toThrow()
    expect(controller.getSnapshot()).toBe(before)
  })

  it('a busy callback cannot synchronously reenter and dispatch a second setup write', async () => {
    let reenter: (() => void) | undefined
    const onBusyChange = vi.fn((busy: boolean) => { if (busy) reenter?.() })
    const { controller, api } = fixture({ onBusyChange })
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    reenter = () => {
      void controller.saveSettings()
      expect(controller.open(exam('2'))).toBe(false)
      expect(() => controller.rosterOperation('1', true)).toThrow()
    }
    await controller.saveSettings()
    expect(api.saveSettings).toHaveBeenCalledTimes(1)
    expect(onBusyChange.mock.calls).toEqual([[true], [false]])
  })

  it('notifies the parent of the exact verified prior/new revision without parsing away precision', async () => {
    const onSettingsRevision = vi.fn()
    const { controller, api } = fixture({ onSettingsRevision })
    controller.open(exam()); await settle()
    const next = { ...saved(), isPublished: true, updatedAt: '2026-10-24T12:00:00.123457Z' }
    api.saveSettings.mockResolvedValueOnce(next)
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await controller.saveSettings()
    expect(onSettingsRevision).toHaveBeenCalledExactlyOnceWith({ examId: '1', expectedRevision: saved().updatedAt,
      updatedAt: next.updatedAt, isPublished: true })
    expect(Object.isFrozen(onSettingsRevision.mock.calls[0][0])).toBe(true)
  })

  it('never announces failed/unverified settings writes as saved', async () => {
    const onSettingsRevision = vi.fn()
    const { controller, api } = fixture({ onSettingsRevision })
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    api.saveSettings.mockResolvedValueOnce(saved('2'))
    await controller.saveSettings()
    expect(onSettingsRevision).not.toHaveBeenCalled()
    expect(controller.getSnapshot().settings.previousEdits?.isPublished).toBe(true)
  })

  it('callback/release failures do not mislabel a verified committed settings write as failed', async () => {
    const { controller } = fixture({
      onBusyChange: (busy) => { if (!busy) throw new Error('PRIVATE release failure') },
      onSettingsRevision: () => { throw new Error('PRIVATE editor notification failure') },
    })
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true })
    await controller.saveSettings()
    expect(controller.getSnapshot().settings.saved?.isPublished).toBe(true)
    expect(controller.getSnapshot().settings.error).toBeNull()
    expect(controller.getSnapshot().settings.message).toContain('Exam settings saved, but the content editor could not be notified')
    expect(controller.getSnapshot().settings.message).not.toContain('PRIVATE')
    expect(setupBusy(controller.getSnapshot())).toBe(false)
  })

  it('refreshes settings after content is saved, keeping local edits and other graders newly assigned on the server', async () => {
    const { controller, api, rosterApi } = fixture()
    controller.open(exam()); await settle()
    controller.editSettings({ ...controller.getSnapshot().settings.value, isPublished: true, graderIds: [] })
    const latest = { ...saved(), graderIds: [grader.id, '22222222-2222-4222-8222-222222222222'], updatedAt: '2026-10-24T12:00:00.123457Z' }
    api.loadSettings.mockResolvedValueOnce(latest)
    await controller.contentSaved({ ...exam(), updatedAt: latest.updatedAt, title: 'New exam title' })
    expect(controller.getSnapshot().exam?.title).toBe('New exam title')
    expect(controller.getSnapshot().settings.saved).toBe(latest)
    expect(controller.getSnapshot().settings.value).toEqual({ dueAtLocal: '', isPublished: true, graderIds: [latest.graderIds[1]] })
    expect(controller.getSnapshot().settings.refresh).toBeNull()
    expect(rosterApi.load).toHaveBeenCalledTimes(1)
    expect(api.saveSettings).not.toHaveBeenCalled()
  })

  it('rejects a read one microsecond older than the confirmed content receipt and retries in place', async () => {
    const { controller, api } = fixture()
    controller.open(exam()); await settle()
    const revision = '2026-10-24T12:00:00.123457Z'
    await controller.contentSaved({ ...exam(), updatedAt: revision })
    expect(controller.getSnapshot().settings.status).toBe('error')
    api.loadSettings.mockResolvedValueOnce({ ...saved(), updatedAt: revision })
    await controller.loadSettings()
    expect(controller.getSnapshot().settings.saved?.updatedAt).toBe(revision)
    expect(controller.getSnapshot().settings.refresh).toBeNull()
  })

  it('ignores a late same-exam read before the content update and a late read after switching exams', async () => {
    const { controller, api } = fixture()
    const stale = deferred<SavedExamSettings>(), verification = deferred<SavedExamSettings>()
    api.loadSettings.mockImplementationOnce(() => stale.promise).mockImplementationOnce(() => verification.promise)
    controller.open(exam())
    const fresh = { ...saved(), isPublished: true, updatedAt: '2026-10-24T12:00:01Z' }
    const reading = controller.contentSaved({ ...exam(), updatedAt: fresh.updatedAt })
    stale.resolve(saved()); await settle()
    expect(controller.getSnapshot().settings.saved).toBeNull()
    controller.open(exam('2'))
    verification.resolve(fresh); await reading; await settle()
    expect(controller.getSnapshot().settings.saved?.examId).toBe('2')
    api.loadSettings.mockResolvedValueOnce(fresh)
    controller.open(exam()); await settle()
    expect(controller.getSnapshot().settings.saved).toBe(fresh)
    expect(controller.getSnapshot().settings.graderStatus).toBe('ready')
  })
})
