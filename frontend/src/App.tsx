import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Navigate, Route, Routes } from 'react-router'
import AppShell from './components/AppShell'
import AccountMenu from './components/AccountMenu'
import RequireRole from './components/RequireRole'
import AdminHome from './pages/AdminHome'
import InstructorHome from './pages/InstructorHome'
import InstructorNavigation from './components/InstructorNavigation'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import StudentHome from './pages/StudentHome'
import StudentNavigation from './components/StudentNavigation'
import { homePathFor, parseRole } from './lib/roles'
import { supabase } from './lib/supabase'

const UNKNOWN_ROLE_NOTICE =
  'Your account role is not recognized. Contact your instructor or an administrator.'
const SubmissionDetailsPage = lazy(() => import('./pages/SubmissionDetailsPage'))

export default function App() {
  // undefined: still checking for a saved session. null: signed out.
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [notice, setNotice] = useState<string | null>(null)
  const [showSignup, setShowSignup] = useState(false)
  const [instructorBusy, setInstructorBusy] = useState(false)

  useEffect(() => {
    // Fires once right away with the saved session (INITIAL_SESSION),
    // then on every sign-in, sign-out, and token refresh.
    const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (newSession && !parseRole(newSession.user.app_metadata.role)) {
        // Signed in with an unknown role: sign out instead of guessing one.
        setNotice(UNKNOWN_ROLE_NOTICE)
        setSession(null)
        // Supabase warns against calling its methods inside this callback,
        // so sign out after it returns.
        setTimeout(() => supabase.auth.signOut(), 0)
        return
      }
      if (newSession) setNotice(null)
      setSession(newSession)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  if (session === undefined) return null
  if (!session) {
    return showSignup ? (
      <SignupPage onBack={() => setShowSignup(false)} />
    ) : (
      <LoginPage notice={notice} onSignup={() => setShowSignup(true)} />
    )
  }

  const role = parseRole(session.user.app_metadata.role)
  // The auth listener never stores a session with an unknown role.
  if (!role) return null

  return (
    <AppShell
      navigation={role === 'instructor' ? <InstructorNavigation disabled={instructorBusy} />
        : role === 'student' ? <StudentNavigation /> : undefined}
      account={<AccountMenu key={session.user.id} email={session.user.email} role={role} onSignOut={async () => {
        const { error } = await supabase.auth.signOut()
        if (error) throw new Error('Sign out failed')
      }} />}
    >
      <Routes>
        {/* TA is a course role, so the API authorizes this shared signed-in reader. */}
        <Route path="/grader/submissions" element={<Suspense fallback={<p role="status">Loading submission review…</p>}>
          <SubmissionDetailsPage key={session.user.id} actorId={session.user.id} basePath="/grader/submissions" /></Suspense>} />
        <Route path="/grader/submissions/:submissionId" element={<Suspense fallback={<p role="status">Loading submission review…</p>}>
          <SubmissionDetailsPage key={session.user.id} actorId={session.user.id} basePath="/grader/submissions" /></Suspense>} />
        <Route element={<RequireRole allow="student" role={role} />}>
          <Route path="/student" element={<StudentHome key={session.user.id} studentId={session.user.id} />} />
          <Route path="/student/recording-demo" element={<StudentHome key={session.user.id} studentId={session.user.id} recordingExamId="practice" />} />
          <Route path="/student/exams/:examId/record" element={<StudentHome key={session.user.id} studentId={session.user.id} />} />
        </Route>
        <Route element={<RequireRole allow="instructor" role={role} />}>
          <Route path="/instructor/*" element={<InstructorHome key={session.user.id} instructorId={session.user.id} onBusyChange={setInstructorBusy} />} />
        </Route>
        <Route element={<RequireRole allow="admin" role={role} />}>
          <Route path="/admin" element={<AdminHome />} />
        </Route>
        <Route path="*" element={<Navigate to={homePathFor(role)} replace />} />
      </Routes>
    </AppShell>
  )
}
