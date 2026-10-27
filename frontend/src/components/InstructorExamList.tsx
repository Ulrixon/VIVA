import { useEffect, useState } from 'react'
import { ApiClientError } from '../lib/authenticatedApiClient'
import type { CourseOption, ExamSummary } from '../lib/examBuilder'
import type { ExamBuilderApi } from '../lib/examBuilderApi'
import type { CoursesState } from './ExamBuilderForm'
import './ExamBuilderForm.css'

export type ExamListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; groups: { course: CourseOption; exams: ExamSummary[] }[] }

export interface InstructorExamListProps {
  courses: CoursesState
  onRetryCourses: (() => void) | null
  api: ExamBuilderApi | null
  onCreate: () => void
  onOpen: (examId: string) => void
  /** The exam being loaded for editing, if any. */
  opening: string | null
  openError: string | null
}

const LIST_FAILED = 'Your exams could not be loaded. Try again.'

/** Loads every course's exams (GET /exams?course_id=) and lists them for editing. */
export default function InstructorExamList(props: InstructorExamListProps) {
  const { courses, api } = props
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: unknown; state: ExamListState } | null>(null)
  useEffect(() => {
    if (courses.status !== 'ready' || !api) return
    const controller = new AbortController()
    Promise.all(courses.courses.map(async (course) => ({ course, exams: await api.list(course.id, controller.signal) }))).then(
      (groups) => setLoaded({ key: courses, state: { status: 'ready', groups } }),
      (failure) => {
        if (controller.signal.aborted) return
        setLoaded({ key: courses, state: { status: 'error', message: failure instanceof ApiClientError ? failure.message : LIST_FAILED } })
      },
    )
    return () => controller.abort()
  }, [courses, api, attempt])

  let state: ExamListState
  if (courses.status === 'error') state = { status: 'error', message: courses.message }
  else if (courses.status === 'ready' && !api) state = { status: 'error', message: 'The exam service is not configured. Ask the project maintainer to configure VITE_API_BASE_URL.' }
  else state = loaded?.key === courses ? loaded.state : { status: 'loading' }

  return <InstructorExamListView {...props} state={state}
    onRetry={courses.status === 'error' ? props.onRetryCourses : () => { setLoaded(null); setAttempt((value) => value + 1) }} />
}

export interface InstructorExamListViewProps extends InstructorExamListProps {
  state: ExamListState
  onRetry: (() => void) | null
}

/** Pure view so every state can be rendered in tests without a browser. */
export function InstructorExamListView({ state, onRetry, onCreate, onOpen, opening, openError, courses }: InstructorExamListViewProps) {
  const noCourses = courses.status === 'ready' && courses.courses.length === 0
  return (
    <section className="exam-builder" aria-labelledby="exam-list-heading" aria-busy={state.status === 'loading' || opening !== null}>
      <div className="exam-builder__list-header">
        <div>
          <h1 id="exam-list-heading">Your Exams</h1>
          <p className="exam-builder__description">Create an oral exam, or open one to edit its questions and rubric.</p>
        </div>
        <button type="button" className="exam-builder__primary" onClick={onCreate} disabled={noCourses}>+ New Exam</button>
      </div>
      {openError && <p className="exam-builder__alert" role="alert">{openError}</p>}
      {state.status === 'loading' && <p className="exam-builder__hint" role="status">Loading your exams…</p>}
      {state.status === 'error' && <div className="exam-builder__alert" role="alert">
        <p>{state.message}</p>
        {onRetry && <button type="button" className="exam-builder__secondary" onClick={onRetry}>Retry</button>}
      </div>}
      {noCourses && <p className="exam-builder__hint" role="status">You are not an instructor in any course yet. Ask an administrator to add you to a course.</p>}
      {state.status === 'ready' && state.groups.map(({ course, exams }) => (
        <div key={course.id} className="exam-builder__card exam-builder__course-exams">
          <h2>{course.label}</h2>
          {exams.length === 0
            ? <p className="exam-builder__hint">No exams in this course yet.</p>
            : <ul className="exam-builder__exam-list">
              {exams.map((exam) => <li key={exam.exam_id}>
                <span className="exam-builder__exam-title">{exam.title}</span>
                <span className="exam-builder__badge">{exam.is_published ? 'Published' : 'Draft'}</span>
                <button type="button" className="exam-builder__secondary" onClick={() => onOpen(exam.exam_id)}
                  disabled={opening !== null} aria-label={`Edit ${exam.title}`}>
                  {opening === exam.exam_id ? 'Opening…' : 'Edit'}</button>
              </li>)}
            </ul>}
        </div>
      ))}
    </section>
  )
}
