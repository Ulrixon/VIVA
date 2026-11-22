import { useEffect, useId, useState } from 'react'
import { administrationError, courseLabel } from '../lib/administration'
import type { AdminCourse, AdministrationApi } from '../lib/administration'
import CourseStaffPanel from './CourseStaffPanel'

type CoursesState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; courses: readonly AdminCourse[]; truncated: boolean }

/** Admin view of every course; an admin adds or removes co-instructors (roles §4.1). */
export default function AdminCoursesPanel({ api }: { api: Pick<AdministrationApi, 'listCourses' | 'readStaff' | 'updateStaff'> }) {
  const id = useId()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ attempt: number; state: CoursesState } | null>(null)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    api.listCourses(controller.signal).then(
      ({ courses, truncated }) => setLoaded({ attempt, state: { status: 'ready', courses, truncated } }),
      (error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ attempt, state: { status: 'error', message: administrationError(error, 'The courses could not be loaded.') } })
      },
    )
    return () => controller.abort()
  }, [api, attempt])
  const state: CoursesState = loaded?.attempt === attempt ? loaded.state : { status: 'loading' }

  const query = search.trim().toLowerCase()
  const visible = state.status !== 'ready' ? [] : state.courses.filter((course) => !query || courseLabel(course).toLowerCase().includes(query) ||
    course.instructors.some((person) => person.email.toLowerCase().includes(query) || (person.fullName ?? '').toLowerCase().includes(query)))

  return <section aria-labelledby={`${id}-title`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 id={`${id}-title`} className="text-2xl font-semibold">Courses</h1>
        <p className="mt-1 text-sm text-slate-600">Instructors create courses. Here an admin adds or removes co-instructors.</p></div>
      <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setAttempt((value) => value + 1)}>Refresh</button>
    </div>
    {state.status === 'loading' && <p role="status" className="mt-4">Loading courses…</p>}
    {state.status === 'error' && <div role="alert" className="mt-4"><p>{state.message}</p>
      <button type="button" className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>}
    {state.status === 'ready' && <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <div>
        <label htmlFor={`${id}-search`} className="block text-sm font-medium">Search courses</label>
        <input id={`${id}-search`} type="search" value={search} maxLength={320} onChange={(event) => setSearch(event.target.value)}
          placeholder="Code, title, term or instructor" className="mt-1 w-full min-h-11 rounded-md border border-slate-300 px-3" />
        <p role="status" className="mt-2 text-sm text-slate-600">Showing {visible.length} of {state.courses.length} courses{state.truncated ? ' (first 1,000 only)' : ''}</p>
        <CourseList courses={visible} selected={selected} onSelect={setSelected} />
      </div>
      <div>{selected ? <CourseStaffPanel key={selected} api={api} courseId={selected} manageRole="instructor" />
        : <p className="text-sm text-slate-600">Choose a course to see its staff.</p>}</div>
    </div>}
  </section>
}

export function CourseList({ courses, selected, onSelect }: {
  courses: readonly AdminCourse[]
  selected: string | null
  onSelect: (courseId: string) => void
}) {
  if (courses.length === 0) return <p className="mt-3 text-sm text-slate-600">No courses match.</p>
  return <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">{courses.map((course) =>
    <li key={course.courseId}><button type="button" aria-pressed={selected === course.courseId} onClick={() => onSelect(course.courseId)}
      className={`block w-full px-3 py-2 text-left text-sm ${selected === course.courseId ? 'bg-sky-50' : 'hover:bg-slate-50'}`}>
      <span className="block font-medium">{courseLabel(course)}</span>
      <span className="block text-xs text-slate-500">{course.instructors.length
        ? course.instructors.map((person) => person.fullName ?? person.email).join(', ') : 'No instructor'}</span>
    </button></li>)}
  </ul>
}
