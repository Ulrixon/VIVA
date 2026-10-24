import { dueAtToLocalInput, examSettingsToPayload } from './examSettings'
import type { ExamSettingsValue, GraderOption } from './examSettings'
import { ExamSettingsApiError } from './examSettingsApi'
import type { SavedExamSettings } from './examSettingsApi'
import type { InstructorExamReference, InstructorExamSetupApi } from './instructorExamSetupApi'
import type { StudentListUploadResult, StudentRosterApi, StudentRosterSnapshot } from './studentListTypes'

export interface SettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  saved: SavedExamSettings | null
  value: ExamSettingsValue
  graders: GraderOption[]
  graderStatus: 'loading' | 'ready' | 'error'
  saving: boolean
  requiresReload: boolean
  error: string | null
  message: string | null
}
export interface RosterState {
  status: 'loading' | 'ready' | 'error'
  saved: StudentRosterSnapshot | null
  pending: boolean
  uncertain: boolean
  reconciliation: number
  error: string | null
}
export interface InstructorSetupState {
  exam: InstructorExamReference | null
  settings: SettingsState
  roster: RosterState
}
export interface InstructorSettingsSavedEvent {
  examId: string
  expectedRevision: string
  updatedAt: string
  isPublished: boolean
}
export interface InstructorExamSetupCallbacks {
  onBusyChange?: (busy: boolean) => void
  onSettingsSaved?: (event: InstructorSettingsSavedEvent) => void
}

const emptyValue = (): ExamSettingsValue => ({ dueAtLocal: '', isPublished: false, graderIds: [] })
const emptySettings = (): SettingsState => ({ status: 'idle', saved: null, value: emptyValue(), graders: [],
  graderStatus: 'loading', saving: false, requiresReload: false, error: null, message: null })
const emptyRoster = (): RosterState => ({ status: 'loading', saved: null, pending: false, uncertain: false, reconciliation: 0, error: null })
const valueFrom = (saved: SavedExamSettings): ExamSettingsValue => ({
  dueAtLocal: dueAtToLocalInput(saved.dueAt), isPublished: saved.isPublished, graderIds: [...saved.graderIds],
})
const key = (exam: InstructorExamReference) => `${exam.courseId}:${exam.examId}`
export const setupBusy = (state: InstructorSetupState) => state.settings.saving || state.roster.pending
export function settingsAreDirty(state: SettingsState): boolean {
  if (!state.saved) return false
  return state.value.dueAtLocal !== dueAtToLocalInput(state.saved.dueAt) ||
    state.value.isPublished !== state.saved.isPublished ||
    [...state.value.graderIds].sort().join(',') !== [...state.saved.graderIds].sort().join(',')
}

/** Page-owned state: reads never save; uncertain writes require explicit reconciliation. */
export function createInstructorExamSetupController(api: InstructorExamSetupApi | null, rosterApi: StudentRosterApi | null,
  callbacks: InstructorExamSetupCallbacks = {}) {
  let state: InstructorSetupState = { exam: null, settings: emptySettings(), roster: emptyRoster() }
  const listeners = new Set<() => void>()
  const cache = new Map<string, Pick<InstructorSetupState, 'settings' | 'roster'>>()
  const blockedSettings = new Set<string>()
  const blockedRosters = new Set<string>()
  let active = true
  let externalBusy = false
  let announcingBusy = false
  let generation = 0
  let settingsRead = 0
  let gradersRead = 0
  let rosterRead = 0
  let settingsController: AbortController | null = null
  let gradersController: AbortController | null = null
  let rosterController: AbortController | null = null
  let saveController: AbortController | null = null

  function update(change: Partial<InstructorSetupState>) {
    const next = { ...state, ...change }
    if (setupBusy(next) !== setupBusy(state)) {
      if (setupBusy(next)) {
        // The page's navigation/write lock must succeed before any mutation or
        // request dispatch. Prevent callback re-entry before assigning state.
        announcingBusy = true
        try { callbacks.onBusyChange?.(true) } finally { announcingBusy = false }
      } else {
        // Releasing a completed operation cannot turn a committed save into a
        // failed save or leave this controller permanently pending.
        try { callbacks.onBusyChange?.(false) } catch { /* Parent must reconcile its own failed release. */ }
      }
    }
    state = next
    if (state.exam) cache.set(key(state.exam), { settings: state.settings, roster: state.roster })
    for (const listener of listeners) listener()
  }
  function settings(change: Partial<SettingsState>) { update({ settings: { ...state.settings, ...change } }) }
  function roster(change: Partial<RosterState>) { update({ roster: { ...state.roster, ...change } }) }
  function current(version: number, exam: InstructorExamReference) {
    return active && version === generation && state.exam !== null && key(state.exam) === key(exam)
  }
  function canStart() { return active && !externalBusy && !announcingBusy && !setupBusy(state) }
  function abortReads() {
    settingsController?.abort(); gradersController?.abort(); rosterController?.abort()
    settingsRead++; gradersRead++; rosterRead++
  }

  async function loadSettings(explicit = false) {
    const exam = state.exam
    if (!canStart() || !exam || !api) return
    // Opening a cached invalidated exam is not consent to discard its draft.
    if (!explicit && blockedSettings.has(key(exam))) return
    settingsController?.abort()
    const request = new AbortController()
    settingsController = request
    const version = generation, read = ++settingsRead
    settings({ status: 'loading', error: null, message: null })
    try {
      const saved = await api.loadSettings(exam.examId, request.signal)
      if (!current(version, exam) || read !== settingsRead || request.signal.aborted) return
      if (saved.examId !== exam.examId || saved.courseId !== exam.courseId) throw new Error('Wrong exam settings')
      if (explicit) blockedSettings.delete(key(exam))
      settings({ status: 'ready', saved, value: valueFrom(saved), requiresReload: blockedSettings.has(key(exam)),
        message: explicit ? 'Saved settings reloaded from the server. Local edits were replaced.' : null })
    } catch (failure) {
      if (current(version, exam) && read === settingsRead && !request.signal.aborted) settings({ status: 'error',
        error: failure instanceof ExamSettingsApiError ? failure.message : 'Saved settings could not be verified. Your existing edits are retained.' })
    }
  }

  async function loadGraders() {
    const exam = state.exam
    if (!canStart() || !exam || !api) return
    gradersController?.abort()
    const request = new AbortController()
    gradersController = request
    const version = generation, read = ++gradersRead
    settings({ graderStatus: 'loading' })
    try {
      const graders = await api.loadGraders(exam.examId, request.signal)
      if (current(version, exam) && read === gradersRead && !request.signal.aborted) settings({ graders, graderStatus: 'ready' })
    } catch {
      if (current(version, exam) && read === gradersRead && !request.signal.aborted) settings({ graderStatus: 'error' })
    }
  }

  async function loadRoster(explicit = false) {
    const exam = state.exam
    if (!canStart() || !exam || !rosterApi) return
    rosterController?.abort()
    const request = new AbortController()
    rosterController = request
    const version = generation, read = ++rosterRead
    roster({ status: 'loading', error: null })
    try {
      const saved = await rosterApi.load(exam.examId, request.signal)
      if (!current(version, exam) || read !== rosterRead || request.signal.aborted) return
      if (saved.exam_id !== exam.examId) throw new Error('Wrong exam roster')
      if (explicit) blockedRosters.delete(key(exam))
      roster({ saved, status: 'ready', uncertain: blockedRosters.has(key(exam)),
        reconciliation: state.roster.reconciliation + (explicit ? 1 : 0) })
    } catch {
      if (current(version, exam) && read === rosterRead && !request.signal.aborted) roster({ status: 'error',
        error: 'The current roster could not be loaded. Previously loaded students are retained. Try Reload current roster.' })
    }
  }

  function open(exam: InstructorExamReference): boolean {
    if (!canStart()) return false
    abortReads(); generation++
    const previous = cache.get(key(exam))
    update({ exam: { ...exam },
      settings: { ...(previous?.settings ?? emptySettings()), saving: false, requiresReload: blockedSettings.has(key(exam)) },
      roster: { ...(previous?.roster ?? emptyRoster()), pending: false, uncertain: blockedRosters.has(key(exam)) },
    })
    void loadSettings(); void loadGraders(); void loadRoster()
    return true
  }

  async function saveSettings() {
    const exam = state.exam, saved = state.settings.saved
    if (!canStart() || !exam || !saved || !api || state.settings.status !== 'ready' ||
        state.settings.graderStatus !== 'ready' || state.settings.requiresReload || !settingsAreDirty(state.settings)) return
    const value = { ...state.settings.value, graderIds: [...state.settings.value.graderIds] }
    const options = state.settings.graders.map((option) => ({ ...option }))
    try { examSettingsToPayload(value, options, saved) } catch {
      settings({ error: 'Review the date and grader selections before saving.' }); return
    }
    // Retire all earlier GETs before dispatching an explicit write.
    settingsController?.abort(); gradersController?.abort(); settingsRead++; gradersRead++
    const request = new AbortController()
    saveController = request
    const version = generation
    try { settings({ saving: true, error: null, message: null }) } catch {
      if (saveController === request) saveController = null
      settings({ error: 'The screen could not lock this operation safely. No settings save was sent; reload before trying again.' })
      return
    }
    try {
      const result = await api.saveSettings(exam.examId, value, options, saved, request.signal)
      if (!current(version, exam) || request.signal.aborted) return
      if (result.examId !== exam.examId || result.courseId !== exam.courseId) {
        throw new ExamSettingsApiError(503, 'The save result could not be verified. Reload before retrying.', 'unknown')
      }
      settings({ saved: result, value: valueFrom(result), status: 'ready', requiresReload: blockedSettings.has(key(exam)),
        message: 'Exam settings saved. Reload saved settings to verify the server state.' })
      try {
        callbacks.onSettingsSaved?.(Object.freeze({ examId: exam.examId, expectedRevision: saved.updatedAt,
          updatedAt: result.updatedAt, isPublished: result.isPublished }))
      } catch {
        settings({ message: 'Exam settings saved, but the content editor could not be notified. Reload the content before editing it.' })
      }
    } catch (failure) {
      const uncertain = !(failure instanceof ExamSettingsApiError) || failure.outcome === 'unknown'
      const conflict = failure instanceof ExamSettingsApiError && failure.status === 409
      if (uncertain || conflict) blockedSettings.add(key(exam))
      if (current(version, exam)) settings({ requiresReload: blockedSettings.has(key(exam)),
        error: failure instanceof ExamSettingsApiError ? failure.message : 'The save result is unknown. Keep your edits and reload before retrying.' })
    } finally {
      if (saveController === request) {
        saveController = null
        // Even a StrictMode cleanup/setup must keep the sent-operation lock
        // until its promise settles, without applying its stale result.
        if (state.exam && key(state.exam) === key(exam)) settings({ saving: false })
      }
    }
  }

  function rosterUncertain(examId: string) {
    const exam = state.exam
    if (!exam || exam.examId !== examId) return
    blockedRosters.add(key(exam)); roster({ uncertain: true })
  }
  function rosterOperation(examId: string, pending: boolean) {
    const exam = state.exam
    if (!exam || exam.examId !== examId || (pending && !canStart())) throw new Error('The exam setup context changed.')
    roster({ pending })
    if (pending) { rosterController?.abort(); rosterRead++ }
  }
  function uploaded(result: StudentListUploadResult) {
    const exam = state.exam
    if (!active || !exam || result.exam_id !== exam.examId) throw new Error('The roster context changed.')
    roster({ saved: { exam_id: result.exam_id, revision: result.revision, roster: result.roster.map((entry) => ({ ...entry })) },
      status: 'ready', error: null })
  }

  function contentSaved(exam: InstructorExamReference) {
    blockedSettings.add(key(exam))
    if (!active || !state.exam || key(state.exam) !== key(exam)) return
    settingsController?.abort(); gradersController?.abort(); settingsRead++; gradersRead++
    update({ exam: { ...state.exam, title: exam.title }, settings: { ...state.settings, requiresReload: true,
      // An aborted initial grader request needs an explicit, visible retry.
      graderStatus: state.settings.graderStatus === 'loading' ? 'error' : state.settings.graderStatus,
      message: 'Exam content changed. Your settings draft is retained. Reload saved settings before saving; reapply any local edits after reviewing the server state.' } })
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    open, loadSettings, loadGraders, loadRoster, saveSettings, rosterOperation, rosterUncertain, uploaded, contentSaved,
    setCallbacks(value: InstructorExamSetupCallbacks) { callbacks = value },
    setExternalBusy(value: boolean) { externalBusy = value },
    editSettings(value: ExamSettingsValue) {
      if (canStart() && state.settings.status === 'ready') settings({ value: { ...value, graderIds: [...value.graderIds] }, error: null, message: null })
    },
    activate() {
      active = true
      if (state.exam && !setupBusy(state)) {
        if (state.settings.status === 'loading') void loadSettings()
        if (state.settings.graderStatus === 'loading') void loadGraders()
        if (state.roster.status === 'loading') void loadRoster()
      }
    },
    deactivate() {
      active = false; generation++; abortReads()
      if (state.exam && state.settings.saving) {
        blockedSettings.add(key(state.exam)); saveController?.abort()
        settings({ requiresReload: true })
      }
      if (state.exam && state.roster.pending) {
        blockedRosters.add(key(state.exam)); roster({ uncertain: true })
      }
    },
  }
}
