import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import ExamSettingsPanel from './ExamSettingsPanel'
import StudentListUpload from './StudentListUpload'
import type { CoursesState } from './ExamBuilderForm'
import type { InstructorExamReference, InstructorExamSetupApi, SavedExamReference } from '../lib/instructorExamSetupApi'
import { createInstructorExamSetupController, settingsAreDirty, setupBusy } from '../lib/instructorExamSetupState'
import type { InstructorSettingsRevision } from '../lib/instructorExamSetupState'
import type { StudentRosterApi } from '../lib/studentListTypes'
import './InstructorExamSetup.css'

export interface InstructorExamSetupProps {
  mode?: 'settings' | 'roster' | 'both'
  /** A verified content read/create binds Builder settings to this exam. */
  targetExam?: InstructorExamReference | null
  courses: CoursesState
  api: InstructorExamSetupApi | null
  rosterApi: StudentRosterApi | null
  recentlySaved?: SavedExamReference | null
  initialSelection?: { courseId: string; examId: string } | null
  onOpened?: (exam: InstructorExamReference) => void
  externalBusy?: boolean
  onBusyChange?: (busy: boolean) => void
  onSettingsRevision?: (event: InstructorSettingsRevision) => void
}
type ExamOptions = { courseId: string; attempt: number; status: 'ready' | 'error'; exams: InstructorExamReference[] }
const ID = /^[1-9][0-9]{0,18}$/
const validId = (value: string) => ID.test(value) && BigInt(value) <= 9223372036854775807n

/** Real saved-exam settings/roster owner; no preview provider or stored credentials. */
export default function InstructorExamSetup({ courses, api, rosterApi, mode = 'both', targetExam = null,
  recentlySaved = null, initialSelection = null, onOpened,
  externalBusy = false, onBusyChange, onSettingsRevision }: InstructorExamSetupProps) {
  const [controller] = useState(() => createInstructorExamSetupController(mode === 'roster' ? null : api, mode === 'settings' ? null : rosterApi))
  useLayoutEffect(() => { controller.setCallbacks({ onBusyChange, onSettingsRevision }) }, [controller, onBusyChange, onSettingsRevision])
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const [courseId, setCourseId] = useState(() => initialSelection && validId(initialSelection.courseId) ? initialSelection.courseId : '')
  const [examId, setExamId] = useState(() => initialSelection && validId(initialSelection.examId) ? initialSelection.examId : '')
  const [listAttempt, setListAttempt] = useState(0)
  const [options, setOptions] = useState<ExamOptions | null>(null)
  const [pendingOpen, setPendingOpen] = useState<InstructorExamReference | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const savedSeen = useRef<InstructorExamReference | null>(null)
  const initialPending = useRef(initialSelection)
  const openedCallback = useRef(onOpened)
  useLayoutEffect(() => { openedCallback.current = onOpened }, [onOpened])
  useLayoutEffect(() => { controller.activate(); return () => controller.deactivate() }, [controller])
  useLayoutEffect(() => { controller.setExternalBusy(externalBusy) }, [controller, externalBusy])
  const busy = setupBusy(state) || externalBusy

  function notifyOpened(exam: InstructorExamReference) {
    try { openedCallback.current?.(exam) } catch { /* URL synchronization cannot invalidate an opened exam. */ }
  }
  function openNow(exam: InstructorExamReference) {
    if (!controller.open(exam)) return
    setPendingOpen(null)
    notifyOpened(exam)
  }

  useEffect(() => {
    if (!recentlySaved || externalBusy || savedSeen.current === recentlySaved) return
    savedSeen.current = recentlySaved
    initialPending.current = null
    setCourseId(recentlySaved.courseId); setExamId(recentlySaved.examId); setListAttempt((value) => value + 1)
    setSavedNotice('The exam was saved. Its settings and student roster can be configured below.')
    if (controller.getSnapshot().exam) controller.contentSaved(recentlySaved)
    // Never silently replace another exam's draft or interrupt a sent write.
    if (!controller.getSnapshot().exam && !setupBusy(controller.getSnapshot())) {
      if (controller.open(recentlySaved)) notifyOpened(recentlySaved)
    }
  }, [controller, recentlySaved, externalBusy])

  useEffect(() => {
    if (mode !== 'settings' || !targetExam || externalBusy) return
    const active = controller.getSnapshot().exam
    if (!active || active.examId !== targetExam.examId || active.courseId !== targetExam.courseId) {
      if (controller.open(targetExam)) notifyOpened(targetExam)
    }
  }, [controller, mode, targetExam, externalBusy])

  useEffect(() => {
    if (mode === 'settings' || !api || !courseId || courses.status !== 'ready' || !courses.courses.some((course) => course.id === courseId)) return
    const request = new AbortController()
    let retired = false
    api.listExams(courseId, request.signal).then((exams) => {
      if (retired || request.signal.aborted) return
      setOptions({ courseId, attempt: listAttempt, status: 'ready', exams })
      const initial = initialPending.current
      if (initial?.courseId === courseId) {
        initialPending.current = null
        const found = exams.find((exam) => exam.examId === initial.examId)
        if (found && controller.open(found)) notifyOpened(found)
        else setSavedNotice('The requested exam is unavailable in this course. Select a saved exam to continue.')
      }
    }, () => {
      if (!retired && !request.signal.aborted) setOptions({ courseId, attempt: listAttempt, status: 'error', exams: [] })
    })
    return () => { retired = true; request.abort() }
  }, [api, controller, courseId, courses, listAttempt, mode])

  const ownCourse = courses.status === 'ready' && courses.courses.some((course) => course.id === courseId)
  const list = options?.courseId === courseId && options.attempt === listAttempt ? options : null
  const exams = list?.status === 'ready' ? [...list.exams] : []
  const created = recentlySaved
  if (created?.courseId === courseId && !exams.some((exam) => exam.examId === created.examId)) exams.push(created)
  const selected = exams.find((exam) => exam.examId === examId)
  const active = state.exam
  const settings = state.settings
  const roster = state.roster
  const targetMatches = mode !== 'settings' || (!!targetExam && active?.examId === targetExam.examId && active.courseId === targetExam.courseId)

  return <section className={`instructor-setup instructor-setup--${mode}`} aria-label={mode === 'settings' ? 'Exam setup' : undefined}
    aria-labelledby={mode === 'settings' ? undefined : 'instructor-setup-heading'}>
    {mode !== 'settings' && <header>
      <h2 id="instructor-setup-heading">Exam setup</h2>
      <p>{mode === 'roster' ? 'Choose a saved exam, then preview and confirm its student list.' : 'Set the due date, publication and graders, then preview and confirm a student list for a saved exam.'}</p>
    </header>}
    {mode !== 'settings' && <div className="instructor-setup__picker" aria-label="Open saved exam setup">
      <div><label htmlFor="setup-course">Setup course</label>
        <select id="setup-course" value={courseId} disabled={busy || courses.status !== 'ready'} onChange={(event) => {
          setCourseId(event.target.value); setExamId(''); setPendingOpen(null); initialPending.current = null
        }}>
          <option value="">Select one of your courses</option>
          {courses.status === 'ready' && courses.courses.map((course) => <option key={course.id} value={course.id}>{course.label}</option>)}
        </select>
      </div>
      <div><label htmlFor="setup-exam">Saved exam</label>
        <select id="setup-exam" value={examId} disabled={busy || !ownCourse || exams.length === 0} onChange={(event) => {
          setExamId(event.target.value); setPendingOpen(null); initialPending.current = null
        }}>
          <option value="">{ownCourse && !list ? 'Loading saved exams…' : 'Select a saved exam'}</option>
          {exams.map((exam) => <option key={exam.examId} value={exam.examId}>{exam.title} (#{exam.examId})</option>)}
        </select>
      </div>
      <button type="button" disabled={busy || !selected} onClick={() => {
        if (!selected) return
        if (active) setPendingOpen(selected)
        else openNow(selected)
      }}>Open selected exam</button>
      <button type="button" disabled={busy || !ownCourse || !api} onClick={() => setListAttempt((value) => value + 1)}>Refresh saved exams</button>
    </div>}
    {!api || (mode !== 'settings' && !rosterApi) ? <p role="alert">The exam setup service is not configured. Ask the maintainer to configure VITE_API_BASE_URL.</p> : null}
    {courseId && courses.status === 'ready' && !ownCourse && <p role="alert">This course is not in your instructor course list.</p>}
    {list?.status === 'error' && <p role="alert">Saved exams could not be loaded. Use Refresh saved exams. Any active setup below is retained.</p>}
    {list?.status === 'ready' && exams.length === 0 && <p>No saved exams in this course yet. Create an exam above first.</p>}
    {savedNotice && mode !== 'settings' && <p role="status">{savedNotice}</p>}
    {pendingOpen && <div className="instructor-setup__confirmation" role="region" aria-label="Confirm opening another setup">
      <p>Open {pendingOpen.title}? This replaces local settings edits and resets any unconfirmed CSV selection. It does not remove saved students.</p>
      <button type="button" disabled={busy} onClick={() => openNow(pendingOpen)}>Discard local edits and open</button>
      <button type="button" onClick={() => setPendingOpen(null)}>Keep editing current exam</button>
    </div>}
    <p className="instructor-setup__active" role="status">{active && targetMatches ? `Active setup: ${active.title} (#${active.examId})` : mode === 'settings'
      ? 'Create the exam first. Its settings will open here automatically after a verified save.' : 'Create or open a saved exam to enable these controls.'}</p>
    {busy && <p role="status">A save or import is pending. Wait before switching exams or reloading. Cancelling navigation cannot undo a sent request.</p>}
    <div className="instructor-setup__panels">
      {mode !== 'roster' && <div className="instructor-setup__settings">
        <ExamSettingsPanel value={settings.value} savedValue={settings.saved} onChange={controller.editSettings}
          graderOptions={settings.graders} graderStatus={settings.graderStatus} onSave={() => void controller.saveSettings()}
          saving={settings.saving} dirty={settingsAreDirty(settings)} error={settings.error}
          disabled={!active || !targetMatches || settings.status !== 'ready' || !!settings.refresh || roster.pending || externalBusy} />
        {settings.status === 'loading' && active && <p role="status">Checking the latest saved settings…</p>}
        {settings.message && <p role="status">{settings.message}</p>}
        {settings.previousEdits && <button type="button" disabled={busy || settings.status !== 'ready'} onClick={controller.restoreEdits}>Restore my unsaved changes</button>}
        {settings.status === 'error' ? <button type="button" disabled={!active || !targetMatches || busy || !api}
          onClick={() => void controller.loadSettings()}>Retry checking saved settings</button>
          : <button type="button" disabled={!active || !targetMatches || busy || !api || settings.status === 'loading'}
            onClick={() => void controller.loadSettings(true)}>Reload saved settings (discard edits)</button>}
        {settings.graderStatus === 'error' && <button type="button" disabled={!active || busy || !api} onClick={() => void controller.loadGraders()}>Retry eligible graders</button>}
      </div>}
      {mode !== 'settings' && <div className="instructor-setup__roster">
        <StudentListUpload examId={active?.examId ?? null} roster={roster.saved?.roster ?? []} rosterStatus={roster.status}
          api={rosterApi} onUploaded={controller.uploaded} disabled={settings.saving || !active || externalBusy}
          reconciliationKey={roster.saved && active ? `${active.examId}:${roster.reconciliation}` : null}
          onOperationChange={controller.rosterOperation} onUncertain={controller.rosterUncertain} uncertain={roster.uncertain} />
        {roster.error && <p role="alert">{roster.error}</p>}
        <button type="button" disabled={!active || busy || !rosterApi} onClick={() => void controller.loadRoster(true)}>Reload current roster</button>
        <p>Reload only after the previous import settles. A verified GET reconciles the display; it does not promise that an earlier write rolled back.</p>
      </div>}
    </div>
  </section>
}
