import { useEffect, useId, useState } from 'react'
import { administrationError } from '../lib/administration'
import type { Account, AccountRole, AdministrationApi } from '../lib/administration'

type UsersState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; users: readonly Account[]; truncated: boolean }
type RoleFilter = 'all' | AccountRole | 'inactive'
const ROLE_LABEL: Record<AccountRole, string> = { student: 'Student', instructor: 'Instructor', admin: 'Admin' }

/** Admin user management (docs/Roles and Permissions.pdf §6.3, §6.6). The admin's own row cannot change. */
export default function AdminUsersPanel({ api, actorId }: { api: Pick<AdministrationApi, 'listUsers' | 'updateRole' | 'setActive'>; actorId: string }) {
  const id = useId()
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ attempt: number; state: UsersState } | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<RoleFilter>('all')
  const [pending, setPending] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'error' | 'done'; text: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    api.listUsers(controller.signal).then(
      ({ users, truncated }) => setLoaded({ attempt, state: { status: 'ready', users, truncated } }),
      (error: unknown) => {
        if (!controller.signal.aborted) setLoaded({ attempt, state: { status: 'error', message: administrationError(error, 'The accounts could not be loaded.') } })
      },
    )
    return () => controller.abort()
  }, [api, attempt])
  const state: UsersState = loaded?.attempt === attempt ? loaded.state : { status: 'loading' }

  const query = search.trim().toLowerCase()
  const visible = state.status !== 'ready' ? [] : state.users.filter((user) =>
    (filter === 'all' || (filter === 'inactive' ? !user.isActive : user.role === filter)) &&
    (!query || user.email.toLowerCase().includes(query) || (user.fullName ?? '').toLowerCase().includes(query)))

  async function apply(user: Account, run: () => Promise<Account>, done: string) {
    setPending(user.userId)
    setNotice(null)
    try {
      const updated = await run()
      setLoaded((previous) => previous?.state.status === 'ready' ? { ...previous, state: {
        ...previous.state, users: previous.state.users.map((item) => item.userId === updated.userId ? updated : item),
      } } : previous)
      setNotice({ kind: 'done', text: done })
    } catch (error) {
      setNotice({ kind: 'error', text: administrationError(error) })
    } finally {
      setPending(null)
    }
  }

  if (state.status === 'loading') return <p role="status">Loading accounts…</p>
  if (state.status === 'error') return <div role="alert"><p>{state.message}</p>
    <button type="button" className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
  return <section aria-labelledby={`${id}-title`}>
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 id={`${id}-title`} className="text-2xl font-semibold">Users</h1>
        <p className="mt-1 text-sm text-slate-600">Change account roles and deactivate accounts. Course roles (TA, course instructor) are managed per course.</p></div>
      <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm" onClick={() => setAttempt((value) => value + 1)}>Refresh</button>
    </div>
    <div className="mt-4 flex flex-wrap gap-3">
      <div className="min-w-0 flex-1"><label htmlFor={`${id}-search`} className="block text-sm font-medium">Search</label>
        <input id={`${id}-search`} type="search" value={search} maxLength={320} onChange={(event) => setSearch(event.target.value)}
          placeholder="Name or email" className="mt-1 w-full min-h-11 rounded-md border border-slate-300 px-3" /></div>
      <div><label htmlFor={`${id}-filter`} className="block text-sm font-medium">Show</label>
        <select id={`${id}-filter`} value={filter} onChange={(event) => setFilter(event.target.value as RoleFilter)}
          className="mt-1 min-h-11 rounded-md border border-slate-300 px-3">
          <option value="all">All accounts</option><option value="student">Students</option><option value="instructor">Instructors</option>
          <option value="admin">Admins</option><option value="inactive">Deactivated</option>
        </select></div>
    </div>
    <p role="status" className="mt-3 text-sm text-slate-600">Showing {visible.length} of {state.users.length} accounts{state.truncated ? ' (first 1,000 only)' : ''}</p>
    {notice && <p role={notice.kind === 'error' ? 'alert' : 'status'}
      className={`mt-2 text-sm ${notice.kind === 'error' ? 'text-red-700' : 'text-emerald-700'}`}>{notice.text}</p>}
    <UsersTable users={visible} actorId={actorId} pending={pending}
      onRole={(user, role) => void apply(user, () => api.updateRole(user.userId, role), `${user.email} is now ${ROLE_LABEL[role].toLowerCase()}. They see the change after signing in again.`)}
      onActive={(user, active) => void apply(user, () => api.setActive(user.userId, active),
        `${user.email} ${active ? 'can sign in again' : 'is deactivated and signed out of VIVA'}.`)} />
  </section>
}

export function UsersTable({ users, actorId, pending, onRole, onActive }: {
  users: readonly Account[]
  actorId: string
  pending: string | null
  onRole: (user: Account, role: AccountRole) => void
  onActive: (user: Account, active: boolean) => void
}) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, AccountRole>>>({})
  const [confirming, setConfirming] = useState<string | null>(null)
  if (users.length === 0) return <p className="mt-4 text-sm text-slate-600">No accounts match.</p>
  return <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
    <caption className="sr-only">Accounts</caption>
    <thead><tr className="border-b border-slate-200 text-slate-500"><th scope="col" className="py-2">Account</th>
      <th scope="col" className="py-2">Account role</th><th scope="col" className="py-2">Status</th>
      <th scope="col" className="py-2"><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{users.map((user) => {
      const self = user.userId === actorId
      const busy = pending !== null
      const draft = drafts[user.userId] ?? user.role
      const label = user.fullName ?? user.email
      return <tr key={user.userId} className="border-b border-slate-100 align-middle">
        <th scope="row" className="py-2 font-normal"><span className="block font-medium">{label}{self ? ' (you)' : ''}</span>
          <span className="block text-xs text-slate-500">{user.email}</span></th>
        <td className="py-2"><span className="inline-flex items-center gap-2">
          <select aria-label={`Account role for ${label}`} value={draft} disabled={self || busy}
            onChange={(event) => setDrafts((previous) => ({ ...previous, [user.userId]: event.target.value as AccountRole }))}
            className="min-h-9 rounded-md border border-slate-300 px-2">
            {(Object.keys(ROLE_LABEL) as AccountRole[]).map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
          </select>
          {draft !== user.role && <button type="button" disabled={busy}
            onClick={() => { onRole(user, draft); setDrafts((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== user.userId))) }}
            className="rounded-md bg-sky-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-60">Save role</button>}
        </span></td>
        <td className="py-2">{user.isActive ? 'Active' : <span className="text-red-700">Deactivated</span>}</td>
        <td className="py-2 text-right">{!self && (user.isActive ? (confirming === user.userId ? <span className="inline-flex gap-2">
          <button type="button" disabled={busy} onClick={() => { setConfirming(null); onActive(user, false) }}
            className="rounded-md bg-red-700 px-3 py-1 text-sm font-semibold text-white disabled:opacity-60">Confirm deactivate</button>
          <button type="button" onClick={() => setConfirming(null)} className="rounded-md border border-slate-300 px-3 py-1 text-sm">Cancel</button>
        </span> : <button type="button" disabled={busy} aria-label={`Deactivate ${label}`} onClick={() => setConfirming(user.userId)}
          className="rounded-md border border-slate-300 px-3 py-1 text-sm disabled:opacity-60">Deactivate</button>)
          : <button type="button" disabled={busy} aria-label={`Reactivate ${label}`} onClick={() => onActive(user, true)}
            className="rounded-md border border-slate-300 px-3 py-1 text-sm disabled:opacity-60">Reactivate</button>)}
          {pending === user.userId && <span role="status" className="ml-2 text-xs text-slate-500">Saving…</span>}</td>
      </tr>
    })}</tbody>
  </table></div>
}
