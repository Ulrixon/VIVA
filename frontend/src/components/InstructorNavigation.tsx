import { NavLink } from 'react-router'

function NavigationIcon({ students, submissions, dashboard }: { students: boolean; submissions?: boolean; dashboard?: boolean }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0">
    {dashboard ? <>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </> : submissions ? <>
      <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3V9Z" />
    </> : students ? <>
      <circle cx="9" cy="8" r="3" /><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M21 20v-2a6 6 0 0 0-4-5.65" />
    </> : <>
      <rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" />
    </>}
  </svg>
}

/** grading: the instructor is also a TA in another course. */
export default function InstructorNavigation({ disabled = false, grading = false }: { disabled?: boolean; grading?: boolean }) {
  return <ul className="flex flex-col gap-1">
    {[
      { to: '/instructor', label: 'Exams', shortLabel: 'Exams', end: true },
      { to: '/instructor/students', label: 'Student List Upload', shortLabel: 'Students', end: false },
      { to: '/instructor/submissions', label: 'Submissions', shortLabel: 'Review', end: false },
      { to: '/instructor/dashboard', label: 'Dashboard', shortLabel: 'Stats', end: false },
      { to: '/instructor/courses', label: 'Courses', shortLabel: 'Courses', end: false },
      ...(grading ? [{ to: '/grader/submissions', label: 'Grading (TA)', shortLabel: 'Grade', end: false }] : []),
    ].map((item) => <li key={item.to}>
      <NavLink to={item.to} end={item.end} aria-label={item.label} title={item.label}
        aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : undefined}
        onClick={(event) => { if (disabled) event.preventDefault() }}
        className={({ isActive }) => `flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 py-2 text-center text-[11px] font-medium leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 md:min-h-11 md:flex-row md:justify-start md:gap-3 md:px-3 md:text-left md:text-sm ${isActive ? 'bg-sky-100 text-sky-800' : 'text-slate-600 hover:bg-slate-100'} ${disabled ? 'cursor-wait opacity-60' : ''}`}>
        <NavigationIcon students={item.to === '/instructor/students'} submissions={item.to === '/instructor/submissions' || item.to === '/grader/submissions'} dashboard={item.to === '/instructor/dashboard'} />
        <span className="md:hidden" aria-hidden="true">{item.shortLabel}</span>
        <span className="hidden md:inline" aria-hidden="true">{item.label}</span>
      </NavLink>
    </li>)}
  </ul>
}
