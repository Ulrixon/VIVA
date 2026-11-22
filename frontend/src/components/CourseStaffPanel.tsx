import { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import { administrationError, courseLabel } from '../lib/administration'
import type { AdministrationApi, CourseStaff, StaffMember, StaffRole } from '../lib/administration'

type StaffState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; staff: CourseStaff }
const ROLE_LABEL: Record<StaffRole, string> = { instructor: 'Instructor', ta: 'TA' }

/**
 * One course's instructors and TAs. manageRole decides what this caller may
 * change: a course instructor manages TAs, an admin manages co-instructors.
 * The API checks the same rule.
 */
export default function CourseStaffPanel({ api, courseId, manageRole }: {
  api: Pick<AdministrationApi, 'readStaff' | 'updateStaff'>
  courseId: string
  manageRole: StaffRole
}) {
  const id = useId()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; state: StaffState } | null>(null)
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'error' | 'done'; text: string } | null>(null)
  const key = `${courseId}:${attempt}`

  useEffect(() => {
    const controller = new AbortController()
    api.readStaff(courseId, controller.signal).then(
      (staff) => setLoaded({ key, state: { status: 'ready', staff } }),
      (error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ key, state: { status: 'error', message: administrationError(error, 'The course staff could not be loaded.') } })
      },
    )
    return () => controller.abort()
  }, [api, courseId, key])
  const state: StaffState = loaded?.key === key ? loaded.state : { status: 'loading' }

  async function change(target: string, action: 'add' | 'remove') {
    setPending(true)
    setNotice(null)
    try {
      const staff = await api.updateStaff(courseId, target, manageRole, action)
      setLoaded({ key, state: { status: 'ready', staff } })
      if (action === 'add') setEmail('')
      setNotice({ kind: 'done', text: action === 'add' ? `${target.trim()} added as ${ROLE_LABEL[manageRole]}.` : `${target} removed.` })
    } catch (error) {
      setNotice({ kind: 'error', text: administrationError(error) })
    } finally {
      setPending(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!pending && email.trim()) void change(email, 'add')
  }

  if (state.status === 'loading') return <p role="status">Loading course staff…</p>
  if (state.status === 'error') return <div role="alert"><p>{state.message}</p>
    <button type="button" className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
  return <section aria-labelledby={`${id}-title`} className="rounded-lg border border-slate-200 bg-white p-4">
    <h2 id={`${id}-title`} className="text-lg font-semibold">{courseLabel(state.staff)}</h2>
    <StaffList staff={state.staff.staff} manageRole={manageRole} disabled={pending} onRemove={(member) => void change(member.email, 'remove')} />
    <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={submit} noValidate>
      <div className="min-w-0 flex-1">
        <label htmlFor={`${id}-email`} className="block text-sm font-medium">Add {manageRole === 'ta' ? 'a TA' : 'a co-instructor'} by vt.edu email</label>
        <input id={`${id}-email`} type="email" value={email} maxLength={320} autoComplete="off" disabled={pending}
          onChange={(event) => setEmail(event.target.value)} placeholder="name@vt.edu"
          className="mt-1 w-full min-h-11 rounded-md border border-slate-300 px-3" />
      </div>
      <button type="submit" disabled={pending || !email.trim()}
        className="min-h-11 rounded-md bg-sky-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
        {pending ? 'Saving…' : `Add ${ROLE_LABEL[manageRole]}`}</button>
    </form>
    <p className="mt-2 text-xs text-slate-500">{manageRole === 'ta'
      ? 'The person needs an active VIVA account. Removing a TA keeps every score they entered.'
      : 'A co-instructor needs an active account with the instructor account role.'}</p>
    {notice && <p role={notice.kind === 'error' ? 'alert' : 'status'}
      className={`mt-3 text-sm ${notice.kind === 'error' ? 'text-red-700' : 'text-emerald-700'}`}>{notice.text}</p>}
  </section>
}

export function StaffList({ staff, manageRole, disabled = false, onRemove }: {
  staff: readonly StaffMember[]
  manageRole: StaffRole
  disabled?: boolean
  onRemove: (member: StaffMember) => void
}) {
  const instructors = staff.filter((member) => member.courseRole === 'instructor').length
  const [confirming, setConfirming] = useState<string | null>(null)
  return <table className="mt-3 w-full text-left text-sm">
    <caption className="sr-only">Course staff</caption>
    <thead><tr className="border-b border-slate-200 text-slate-500"><th scope="col" className="py-2">Name</th>
      <th scope="col" className="py-2">Course role</th><th scope="col" className="py-2"><span className="sr-only">Action</span></th></tr></thead>
    <tbody>{staff.map((member) => {
      // The API refuses removing the last instructor; the button says so first.
      const removable = member.courseRole === manageRole && !(member.courseRole === 'instructor' && instructors <= 1)
      return <tr key={member.userId} className="border-b border-slate-100">
        <th scope="row" className="py-2 font-normal"><span className="block font-medium">{member.fullName ?? member.email}</span>
          <span className="block text-xs text-slate-500">{member.email}{member.isActive ? '' : ' · deactivated'}</span></th>
        <td className="py-2">{ROLE_LABEL[member.courseRole]}</td>
        <td className="py-2 text-right">{removable && (confirming === member.userId ? <span className="inline-flex gap-2">
          <button type="button" disabled={disabled} onClick={() => { setConfirming(null); onRemove(member) }}
            className="rounded-md bg-red-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-60">Confirm remove</button>
          <button type="button" onClick={() => setConfirming(null)} className="rounded-md border border-slate-300 px-3 py-1 text-sm">Cancel</button>
        </span> : <button type="button" disabled={disabled}
          aria-label={`Remove ${member.fullName ?? member.email}`} onClick={() => setConfirming(member.userId)}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm disabled:opacity-60">Remove</button>)}</td>
      </tr>
    })}</tbody>
  </table>
}
