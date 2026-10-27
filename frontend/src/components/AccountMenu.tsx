import { useEffect, useRef, useState } from 'react'
import type { Role } from '../lib/roles'

type AccountMenuProps = {
  email?: string
  role: Role
  onSignOut: () => Promise<void>
}

export default function AccountMenu({ email, role, onSignOut }: AccountMenuProps) {
  const details = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  const signingOut = useRef(false)
  const mounted = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    mounted.current = true
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !details.current?.contains(event.target) && details.current) {
        details.current.open = false
      }
    }
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && details.current?.open) {
        event.preventDefault()
        details.current.open = false
        summary.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('keydown', dismissWithEscape)
    return () => {
      mounted.current = false
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('keydown', dismissWithEscape)
    }
  }, [])

  const signOut = async () => {
    if (signingOut.current) return
    signingOut.current = true
    setPending(true)
    setError(false)
    try {
      await onSignOut()
    } catch {
      if (mounted.current) setError(true)
    } finally {
      signingOut.current = false
      if (mounted.current) setPending(false)
    }
  }

  return (
    <details ref={details} className="relative min-w-0 max-w-full">
      <summary
        ref={summary}
        aria-label="Account menu"
        title={`${email ?? 'Signed-in account'} (${role})`}
        className="flex min-h-11 min-w-0 cursor-pointer list-none items-center gap-2 rounded-md px-2 text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 [&::-webkit-details-marker]:hidden"
      >
        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sm font-semibold text-sky-800">
          {(email?.[0] ?? role[0]).toUpperCase()}
        </span>
        <span className="min-w-0 text-left">
          <span className="block max-w-56 truncate text-sm font-medium">{email ?? 'Signed-in account'}</span>
          <span className="block text-xs capitalize text-slate-500">{role}</span>
        </span>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-104px)] rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
        <p className="break-words px-3 py-2 text-sm text-slate-600">
          Signed in as <strong className="block text-slate-900">{email ?? 'Signed-in account'}</strong>
          <span className="capitalize">{role}</span>
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={signOut}
          className="min-h-11 w-full rounded-md px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-wait disabled:opacity-60"
        >
          {pending ? 'Signing out…' : 'Sign out'}
        </button>
        {error && <p role="alert" className="px-3 py-2 text-sm text-red-700">Could not sign out. Try again.</p>}
      </div>
    </details>
  )
}
