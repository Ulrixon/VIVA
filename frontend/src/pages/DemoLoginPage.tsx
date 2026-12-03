import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { DEMO_ROLE_LABELS } from '../lib/demoLogin'
import type { DemoAccount, DemoRole } from '../lib/demoLogin'

export interface DemoAuth {
  signOut(): Promise<unknown>
  signIn(account: DemoAccount): Promise<{ error: unknown }>
}

/**
 * Expo demo: signs out any current session, signs in to the role's demo account, then opens VIVA's
 * start page for that account. Without an account for the role it explains that the demo is off.
 */
export default function DemoLoginPage({ role, account, auth }: { role: DemoRole | 'unknown'; account: DemoAccount | null; auth: DemoAuth }) {
  const navigate = useNavigate()
  const started = useRef(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // Once per visit: StrictMode runs effects twice in development.
    if (!account || started.current) return
    started.current = true
    void (async () => {
      try {
        await auth.signOut()
        const { error } = await auth.signIn(account)
        if (error) throw error
        navigate('/', { replace: true })
      } catch {
        setFailed(true)
      }
    })()
  }, [account, auth, navigate])

  return <main className="mx-auto max-w-md px-4 py-16 text-slate-800">
    <h1 className="text-2xl font-semibold">VIVA demo</h1>
    {!account
      ? <div role="alert" className="mt-4"><p>This demo link is not available right now.</p>
        <Link className="mt-3 inline-block font-semibold text-sky-700 underline" to="/" replace>Go to sign in</Link></div>
      : failed
        ? <div role="alert" className="mt-4"><p>The demo sign-in did not work. Try the link again in a moment.</p>
          <Link className="mt-3 inline-block font-semibold text-sky-700 underline" to="/" replace>Go to sign in</Link></div>
        : <p role="status" className="mt-4">Opening VIVA as {DEMO_ROLE_LABELS[role as DemoRole]}…</p>}
  </main>
}
