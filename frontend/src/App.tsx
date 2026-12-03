import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import AppShell from './components/AppShell'
import AccountMenu from './components/AccountMenu'
import RequireRole from './components/RequireRole'
import AdminHome from './pages/AdminHome'
import InstructorHome from './pages/InstructorHome'
import InstructorNavigation from './components/InstructorNavigation'
import AdminNavigation from './components/AdminNavigation'
import LoginPage from './pages/LoginPage'
import SignupPage from './pages/SignupPage'
import DemoLoginPage from './pages/DemoLoginPage'
import type { DemoAuth } from './pages/DemoLoginPage'
import { demoRoleFromPath, readDemoAccounts } from './lib/demoLogin'
import StudentHome from './pages/StudentHome'
import StudentNavigation from './components/StudentNavigation'
import { loadStudentCourses, loadTaCourses } from './lib/instructorCourses'
import { parseRole, startPathFor } from './lib/roles'
import { supabase } from './lib/supabase'

const UNKNOWN_ROLE_NOTICE =
  'Your account role is not recognized. Contact your instructor or an administrator.'
const GraderHome = lazy(() => import('./pages/GraderHome'))
// Expo demo links (/demo/instructor, /demo/ta, /demo/student). Each value is read by name, and only when the
// flag is on, so a build without the flag carries no demo account.
const DEMO_ACCOUNTS = readDemoAccounts(import.meta.env.VITE_DEMO_LOGIN === 'true' ? {
  VITE_DEMO_LOGIN: 'true',
  VITE_DEMO_INSTRUCTOR_EMAIL: import.meta.env.VITE_DEMO_INSTRUCTOR_EMAIL,
  VITE_DEMO_INSTRUCTOR_PASSWORD: import.meta.env.VITE_DEMO_INSTRUCTOR_PASSWORD,
  VITE_DEMO_TA_EMAIL: import.meta.env.VITE_DEMO_TA_EMAIL,
  VITE_DEMO_TA_PASSWORD: import.meta.env.VITE_DEMO_TA_PASSWORD,
  VITE_DEMO_STUDENT_EMAIL: import.meta.env.VITE_DEMO_STUDENT_EMAIL,
  VITE_DEMO_STUDENT_PASSWORD: import.meta.env.VITE_DEMO_STUDENT_PASSWORD,
} : {})
const demoAuth: DemoAuth = {
  signOut: () => supabase.auth.signOut({ scope: 'local' }),
  signIn: (account) => supabase.auth.signInWithPassword(account),
}

export default function App() {
  // undefined: still checking for a saved session. null: signed out.
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const demoRole = demoRoleFromPath(useLocation().pathname)
  const [notice, setNotice] = useState<string | null>(null)
  const [showSignup, setShowSignup] = useState(false)
  const [instructorBusy, setInstructorBusy] = useState(false)
  // TA is a course role, so a student or instructor account may also grade.
  // ta: show the Grading link. student: false for a TA who takes no course,
  // whose start page is then Grading instead of an empty My Exams.
  const [courseRoles, setCourseRoles] = useState<{ userId: string; ta: boolean; student: boolean } | null>(null)
  const userId = session?.user.id
  const accountRole = session ? parseRole(session.user.app_metadata.role) : null
  useEffect(() => {
    if (!userId || (accountRole !== 'student' && accountRole !== 'instructor')) return
    const controller = new AbortController()
    Promise.all([
      loadTaCourses(supabase, userId, controller.signal),
      accountRole === 'student' ? loadStudentCourses(supabase, userId, controller.signal) : [],
    ]).then(
      ([ta, student]) => setCourseRoles({ userId, ta: ta.length > 0, student: student.length > 0 }),
      // Unknown: no Grading link, and the usual start page.
      () => { if (!controller.signal.aborted) setCourseRoles({ userId, ta: false, student: true }) },
    )
    return () => controller.abort()
  }, [userId, accountRole])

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

  if (demoRole) {
    return <DemoLoginPage role={demoRole} account={demoRole === 'unknown' ? null : DEMO_ACCOUNTS[demoRole] ?? null} auth={demoAuth} />
  }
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
  const roles = courseRoles?.userId === session.user.id ? courseRoles : null
  const home = startPathFor(role, roles)

  return (
    <AppShell
      navigation={role === 'instructor' ? <InstructorNavigation disabled={instructorBusy} grading={roles?.ta ?? false} />
        : role === 'student' ? <StudentNavigation grading={roles?.ta ?? false} /> : <AdminNavigation />}
      account={<AccountMenu key={session.user.id} email={session.user.email} role={role} onSignOut={async () => {
        const { error } = await supabase.auth.signOut()
        if (error) throw new Error('Sign out failed')
      }} />}
    >
      <Routes>
        {/* TA is a course role, so the API authorizes this shared signed-in reader. */}
        <Route path="/grader/submissions" element={<Suspense fallback={<p role="status">Loading submission review…</p>}>
          <GraderHome key={session.user.id} actorId={session.user.id} /></Suspense>} />
        <Route path="/grader/submissions/:submissionId" element={<Suspense fallback={<p role="status">Loading submission review…</p>}>
          <GraderHome key={session.user.id} actorId={session.user.id} /></Suspense>} />
        <Route element={<RequireRole allow="student" role={role} />}>
          <Route path="/student" element={<StudentHome key={session.user.id} studentId={session.user.id} />} />
          <Route path="/student/recording-demo" element={<StudentHome key={session.user.id} studentId={session.user.id} recordingExamId="practice" />} />
          <Route path="/student/exams/:examId/feedback" element={<StudentHome key={session.user.id} studentId={session.user.id} feedback />} />
          <Route path="/student/exams/:examId/record" element={<StudentHome key={session.user.id} studentId={session.user.id} />} />
        </Route>
        <Route element={<RequireRole allow="instructor" role={role} />}>
          <Route path="/instructor/*" element={<InstructorHome key={session.user.id} instructorId={session.user.id} onBusyChange={setInstructorBusy} />} />
        </Route>
        <Route element={<RequireRole allow="admin" role={role} />}>
          <Route path="/admin/*" element={<AdminHome key={session.user.id} adminId={session.user.id} />} />
        </Route>
        {/* A student account waits for its course roles, so a TA-only account starts on Grading. */}
        <Route path="*" element={role === 'student' && !roles ? null : <Navigate to={home} replace />} />
      </Routes>
    </AppShell>
  )
}
