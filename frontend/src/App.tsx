import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import AppShell from './components/AppShell'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import { supabase } from './lib/supabase'

export default function App() {
  // undefined: still checking for a saved session. null: signed out.
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [showSignup, setShowSignup] = useState(false)

  useEffect(() => {
    // Fires once right away with the saved session (INITIAL_SESSION),
    // then on every sign-in, sign-out, and token refresh.
    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (session === undefined) return null
  if (!session) {
    return showSignup ? (
      <SignupPage onBack={() => setShowSignup(false)} />
    ) : (
      <LoginPage onSignup={() => setShowSignup(true)} />
    )
  }

  const role = session.user.app_metadata.role ?? 'no role'

  return (
    <AppShell>
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <p className="text-slate-700">
          Signed in as <strong>{session.user.email}</strong> ({role})
        </p>
        <button
          type="button"
          onClick={() => supabase.auth.signOut()}
          className="mt-4 rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Sign out
        </button>
      </div>
    </AppShell>
  )
}

