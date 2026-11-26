import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import CourseStaffPanel from '../components/CourseStaffPanel'
import type { CoursesState } from '../components/ExamBuilderForm'
import { administrationError, courseLabel } from '../lib/administration'
import type { AdministrationApi, NewCourse } from '../lib/administration'

const EMPTY: NewCourse = { code: '', title: '', term: '', section: '001' }

/** An instructor creates courses and manages each course's TAs (roles §4.1, §6.4). */
export default function InstructorCoursesPage({ courses, api, onRetryCourses, onCourseCreated }: {
  courses: CoursesState
  api: Pick<AdministrationApi, 'createCourse' | 'readStaff' | 'updateStaff'> | null
  onRetryCourses: () => void
  /** Reloads the instructor's course list, so the Builder and roster pages see the new course. */
  onCourseCreated: () => void
}) {
  const id = useId()
  const [selected, setSelected] = useState<string | null>(null)
  const [form, setForm] = useState<NewCourse>(EMPTY)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'error' | 'done'; text: string } | null>(null)
  const ready = form.code.trim() && form.title.trim() && form.term.trim()

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!api || pending || !ready) return
    setPending(true)
    setNotice(null)
    try {
      const course = await api.createCourse(form)
      setForm(EMPTY)
      setCreating(false)
      setSelected(course.courseId)
      setNotice({ kind: 'done', text: `${courseLabel(course)} created. You are its instructor.` })
      onCourseCreated()
    } catch (error) {
      setNotice({ kind: 'error', text: administrationError(error) })
    } finally {
      setPending(false)
    }
  }

  const field = (key: keyof NewCourse, label: string, max: number, placeholder: string) => <div>
    <label htmlFor={`${id}-${key}`} className="block text-sm font-medium">{label}</label>
    <input id={`${id}-${key}`} value={form[key]} maxLength={max} disabled={pending} placeholder={placeholder}
      onChange={(event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))}
      className="mt-1 w-full min-h-11 rounded-md border border-slate-300 px-3" />
  </div>

  return <section aria-labelledby={`${id}-title`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 id={`${id}-title`} className="text-2xl font-semibold">Courses</h1>
        <p className="mt-1 text-sm text-slate-600">Create a course, then add its TAs. Assign TAs to exams under each exam’s settings.</p></div>
      {!creating && <button type="button" disabled={!api} onClick={() => { setCreating(true); setNotice(null) }}
        className="min-h-11 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white disabled:opacity-60">New course</button>}
    </div>
    {!api && <p role="alert" className="mt-3">The course service is not configured. Ask the project maintainer to check the API connection.</p>}
    {creating && <form onSubmit={submit} noValidate className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2">
      {field('code', 'Course code', 40, 'CS 5934')}
      {field('title', 'Title', 255, 'Capstone Project')}
      {field('term', 'Term', 40, 'Fall 2026')}
      {field('section', 'Section', 20, '001')}
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={pending || !ready} className="min-h-11 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
          {pending ? 'Creating…' : 'Create course'}</button>
        <button type="button" disabled={pending} onClick={() => { setCreating(false); setForm(EMPTY) }}
          className="min-h-11 rounded-md border border-slate-300 px-4 text-sm">Cancel</button>
      </div>
    </form>}
    {notice && <p role={notice.kind === 'error' ? 'alert' : 'status'}
      className={`mt-3 text-sm ${notice.kind === 'error' ? 'text-red-700' : 'text-emerald-700'}`}>{notice.text}</p>}
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <div>
        <h2 className="text-lg font-semibold">Your courses</h2>
        {courses.status === 'loading' && <p role="status">Loading your courses…</p>}
        {courses.status === 'error' && <div role="alert"><p>{courses.message}</p>
          <button type="button" onClick={onRetryCourses} className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm">Retry courses</button></div>}
        {courses.status === 'ready' && (courses.courses.length === 0
          ? <p className="mt-2 text-sm text-slate-600">You have no courses yet. Create one to start building exams.</p>
          : <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">{courses.courses.map((course) =>
            <li key={course.id}><button type="button" aria-pressed={selected === course.id} onClick={() => setSelected(course.id)}
              className={`block w-full px-3 py-2 text-left text-sm ${selected === course.id ? 'bg-sky-50' : 'hover:bg-slate-50'}`}>{course.label}</button></li>)}
          </ul>)}
      </div>
      <div>{selected && api ? <CourseStaffPanel key={selected} api={api} courseId={selected} manageRole="ta" />
        : <p className="text-sm text-slate-600">Choose a course to manage its TAs.</p>}</div>
    </div>
  </section>
}
