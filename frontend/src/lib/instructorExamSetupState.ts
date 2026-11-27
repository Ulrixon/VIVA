import { dueAtToLocalInput, examSettingsFromSnapshot, examSettingsToPayload, examTimestampMicros, settingsMatchPayload } from './examSettings'
import type { ExamSettingsPayload, ExamSettingsValue, GraderOption } from './examSettings'
import { ExamSettingsApiError } from './examSettingsApi'
import type { SavedExamSettings } from './examSettingsApi'
import type { InstructorExamReference, InstructorExamSetupApi, SavedExamReference } from './instructorExamSetupApi'
import type { StudentListUploadResult, StudentRosterApi, StudentRosterSnapshot } from './studentListTypes'

export interface SettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  saved: SavedExamSettings | null
  value: ExamSettingsValue
  graders: GraderOption[]
  graderStatus: 'loading' | 'ready' | 'error'
  saving: boolean
  refresh: { kind: 'content'; revision: string } | { kind: 'write'; sent: ExamSettingsPayload; revision?: string } | null
  previousEdits: ExamSettingsValue | null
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
export interface InstructorSettingsRevision {
  examId: string
  expectedRevision?: string
  updatedAt: string
  isPublished: boolean
}
export interface InstructorExamSetupCallbacks {
  onBusyChange?: (busy: boolean) => void
  onSettingsRevision?: (event: InstructorSettingsRevision) => void
}

const emptyValue = (): ExamSettingsValue => ({ dueAtLocal: '', isPublished: false, graderIds: [] })
const emptySettings = (): SettingsState => ({ status: 'idle', saved: null, value: emptyValue(), graders: [],
  graderStatus: 'loading', saving: false, refresh: null, previousEdits: null, error: null, message: null })
const emptyRoster = (): RosterState => ({ status: 'loading', saved: null, pending: false, uncertain: false, reconciliation: 0, error: null })
const key = (exam: InstructorExamReference) => `${exam.courseId}:${exam.examId}`
export const setupBusy = (state: InstructorSetupState) => state.settings.saving || state.roster.pending
export function settingsAreDirty(state: Pick<SettingsState, 'saved' | 'value'>): boolean {
  if (!state.saved) return false
  return state.value.dueAtLocal !== dueAtToLocalInput(state.saved.dueAt) ||
    state.value.isPublished !== state.saved.isPublished ||
    [...state.value.graderIds].sort().join(',') !== [...state.saved.graderIds].sort().join(',')
}

/** Carry only local edits onto a verified read, including individual grader additions/removals. */
function retainEdits(previous: SavedExamSettings | null, draft: ExamSettingsValue, latest: SavedExamSettings): ExamSettingsValue {
  const next = examSettingsFromSnapshot(latest)
  if (!previous) return next
  const original = examSettingsFromSnapshot(previous)
  if (draft.dueAtLocal !== original.dueAtLocal) next.dueAtLocal = draft.dueAtLocal
  if (draft.isPublished !== original.isPublished) next.isPublished = draft.isPublished
  const graders = new Set(next.graderIds)
  for (const id of original.graderIds) if (!draft.graderIds.includes(id)) graders.delete(id)
  for (const id of draft.graderIds) if (!original.graderIds.includes(id)) graders.add(id)
  return { ...next, graderIds: [...graders] }
}

/** Reads can reconcile a write; only an explicit Update Exam can send one. */
export function createInstructorExamSetupController(api: InstructorExamSetupApi | null, rosterApi: StudentRosterApi | null,
  callbacks: InstructorExamSetupCallbacks = {}) {
  let state: InstructorSetupState = { exam: null, settings: emptySettings(), roster: emptyRoster() }
  const listeners = new Set<() => void>()
  const cache = new Map<string, Pick<InstructorSetupState, 'settings' | 'roster'>>()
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

  async function readSettings(discard = false) {
    const exam = state.exam
    if (!active || !exam || !api) return
    const prior = state.settings
    const refresh = prior.refresh
    settingsController?.abort()
    const request = new AbortController()
    settingsController = request
    const version = generation, read = ++settingsRead
    settings({ status: 'loading', error: null, message: null })
    try {
      const saved = await api.loadSettings(exam.examId, request.signal)
      if (!current(version, exam) || read !== settingsRead || request.signal.aborted) return
      if (saved.examId !== exam.examId || saved.courseId !== exam.courseId) throw new Error('Wrong exam settings')
      const minimum = refresh?.revision ?? prior.saved?.updatedAt
      const revision = examTimestampMicros(saved.updatedAt)
      if (minimum && revision < examTimestampMicros(minimum)) throw new Error('Stale settings read')
      if (refresh?.kind === 'write' && prior.saved && revision === examTimestampMicros(prior.saved.updatedAt) &&
          settingsMatchPayload(saved, refresh.sent)) throw new Error('Unchanged revision after settings edit')
      const latest = examSettingsFromSnapshot(saved)
      const draft = retainEdits(prior.saved, prior.previousEdits ?? prior.value, saved)
      let value = latest, previousEdits: ExamSettingsValue | null = null
      let message = discard ? 'Latest saved settings loaded.' : null
      if (!discard && refresh?.kind === 'write') {
        if (settingsMatchPayload(saved, refresh.sent)) {
          message = 'The server confirms your requested settings are saved.'
        } else {
          if (settingsAreDirty({ saved, value: draft })) previousEdits = draft
          message = previousEdits ? 'Latest saved settings are shown. You can restore your unsaved changes for review.'
            : 'Latest saved settings are shown. Review them before making further changes.'
        }
      } else if (!discard && (refresh?.kind === 'content' || prior.previousEdits)) {
        if (prior.previousEdits) previousEdits = settingsAreDirty({ saved, value: draft }) ? draft : null
        else value = draft
        if (refresh?.kind === 'content') message = settingsAreDirty({ saved, value })
          ? 'Exam content saved. Your settings edits are ready to review.' : 'Exam content saved. Settings are up to date.'
      }
      settings({ status: 'ready', saved, value, previousEdits, refresh: null, message })
      if (minimum && revision !== examTimestampMicros(minimum)) {
        // A GET can reflect other writers. The editor must read its content before accepting this revision.
        try { callbacks.onSettingsRevision?.({ examId: saved.examId, updatedAt: saved.updatedAt, isPublished: saved.isPublished }) } catch {
          settings({ message: 'Latest settings loaded. Check the content editor before saving other changes.' })
        }
      }
    } catch (failure) {
      if (current(version, exam) && read === settingsRead && !request.signal.aborted) settings({ status: 'error',
        error: failure instanceof ExamSettingsApiError ? failure.message : 'The latest settings could not be verified. Your edits are kept.' })
    }
  }

  function loadSettings(discard = false) {
    if (canStart()) return readSettings(discard)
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
      settings: { ...(previous?.settings ?? emptySettings()), saving: false },
      roster: { ...(previous?.roster ?? emptyRoster()), pending: false, uncertain: blockedRosters.has(key(exam)) },
    })
    void loadSettings(); void loadGraders(); void loadRoster()
    return true
  }

  async function saveSettings() {
    const exam = state.exam, saved = state.settings.saved
    if (!canStart() || !exam || !saved || !api || state.settings.status !== 'ready' ||
        state.settings.graderStatus !== 'ready' || state.settings.refresh || !settingsAreDirty(state.settings)) return
    const value = { ...state.settings.value, graderIds: [...state.settings.value.graderIds] }
    const options = state.settings.graders.map((option) => ({ ...option }))
    let sent: ExamSettingsPayload
    try { sent = examSettingsToPayload(value, options, saved) } catch {
      settings({ error: 'Review the date and grader selections before saving.' }); return
    }
    // Retire all earlier GETs before dispatching an explicit write.
    settingsController?.abort(); gradersController?.abort(); settingsRead++; gradersRead++
    const request = new AbortController()
    saveController = request
    const version = generation
    try { settings({ saving: true, refresh: { kind: 'write', sent }, previousEdits: null, error: null, message: null }) } catch {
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
      settings({ saved: result, value: examSettingsFromSnapshot(result), status: 'ready', refresh: null,
        message: 'Exam settings saved.' })
      try {
        callbacks.onSettingsRevision?.(Object.freeze({ examId: exam.examId, expectedRevision: saved.updatedAt,
          updatedAt: result.updatedAt, isPublished: result.isPublished }))
      } catch {
        settings({ message: 'Exam settings saved, but the content editor could not be notified. Reload the content before editing it.' })
      }
    } catch (failure) {
      if (!current(version, exam) || request.signal.aborted) return
      if (failure instanceof ExamSettingsApiError && failure.outcome === 'rejected' && failure.status !== 409) {
        settings({ refresh: null, error: failure.message })
      } else await readSettings()
    } finally {
      if (saveController === request) {
        saveController = null
        // Even a StrictMode cleanup/setup must keep the sent-operation lock
        // until its promise settles, without applying its stale result.
        if (state.exam && key(state.exam) === key(exam)) {
          settings({ saving: false })
          if (active && version !== generation && state.settings.refresh) void loadSettings()
        }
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

  function contentSaved(exam: SavedExamReference) {
    const afterContent = (settings: SettingsState): SettingsState => ({
      ...settings, refresh: settings.refresh?.kind === 'write' ? { ...settings.refresh, revision: exam.updatedAt }
        : { kind: 'content', revision: exam.updatedAt },
    })
    if (!active || !state.exam || key(state.exam) !== key(exam)) {
      const entry = cache.get(key(exam))
      if (entry) cache.set(key(exam), { ...entry, settings: afterContent(entry.settings) })
      return
    }
    update({ exam: { ...exam }, settings: afterContent(state.settings) })
    return loadSettings()
  }

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    open, loadSettings, loadGraders, loadRoster, saveSettings, rosterOperation, rosterUncertain, uploaded, contentSaved,
    setCallbacks(value: InstructorExamSetupCallbacks) { callbacks = value },
    setExternalBusy(value: boolean) { externalBusy = value },
    editSettings(value: ExamSettingsValue) {
      if (canStart() && state.settings.status === 'ready' && !state.settings.refresh) settings({
        value: { ...value, graderIds: [...value.graderIds] }, previousEdits: null, error: null, message: null,
      })
    },
    restoreEdits() {
      if (canStart() && state.settings.status === 'ready' && state.settings.previousEdits) {
        settings({ value: state.settings.previousEdits, previousEdits: null, message: 'Review your changes, then choose Update Exam to save.' })
      }
    },
    activate() {
      active = true
      if (state.exam && !setupBusy(state)) {
        if (state.settings.status === 'loading' || state.settings.refresh) void loadSettings()
        if (state.settings.graderStatus === 'loading') void loadGraders()
        if (state.roster.status === 'loading') void loadRoster()
      }
    },
    deactivate() {
      active = false; generation++; abortReads()
      if (state.exam && state.settings.saving) {
        saveController?.abort()
      }
      if (state.exam && state.roster.pending) {
        blockedRosters.add(key(state.exam)); roster({ uncertain: true })
      }
    },
  }
}
