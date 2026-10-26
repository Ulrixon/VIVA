import { NavLink } from 'react-router'

export default function InstructorNavigation({ disabled = false }: { disabled?: boolean }) {
  return <ul className="flex flex-wrap gap-1 md:flex-col">
    {[
      { to: '/instructor', label: 'Exams', end: true },
      { to: '/instructor/students', label: 'Student List Upload', end: false },
    ].map((item) => <li key={item.to}>
      <NavLink to={item.to} end={item.end} aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : undefined}
        onClick={(event) => { if (disabled) event.preventDefault() }}
        className={({ isActive }) => `block rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-sky-100 text-sky-800' : 'text-slate-600 hover:bg-slate-100'} ${disabled ? 'cursor-wait opacity-60' : ''}`}>
        {item.label}
      </NavLink>
    </li>)}
  </ul>
}
