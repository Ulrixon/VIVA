import { NavLink } from 'react-router'

/** grading: the account is a TA in some course, so it also reviews submissions. */
export default function StudentNavigation({ grading = false }: { grading?: boolean }) {
  return <ul className="flex flex-col gap-1">
    {[
      { to: '/student', label: 'My Exams', shortLabel: 'Exams', end: true },
      { to: '/student/recording-demo', label: 'Practice recording', shortLabel: 'Practice', end: false },
      ...(grading ? [{ to: '/grader/submissions', label: 'Grading', shortLabel: 'Grade', end: false }] : []),
    ].map((item) => <li key={item.to}>
      <NavLink to={item.to} end={item.end} aria-label={item.label} title={item.label}
        className={({ isActive }) => `flex min-h-14 items-center justify-center rounded-md px-1 py-2 text-center text-[11px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 md:min-h-11 md:justify-start md:px-3 md:text-left md:text-sm ${isActive ? 'bg-sky-100 text-sky-800' : 'text-slate-600 hover:bg-slate-100'}`}>
        <span className="md:hidden" aria-hidden="true">{item.shortLabel}</span>
        <span className="hidden md:inline" aria-hidden="true">{item.label}</span>
      </NavLink>
    </li>)}
  </ul>
}
