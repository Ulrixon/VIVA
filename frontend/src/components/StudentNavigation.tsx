import { NavLink } from 'react-router'

export default function StudentNavigation() {
  return <ul className="flex flex-wrap gap-1 md:flex-col">
    {[
      { to: '/student', label: 'My Exams', end: true },
      { to: '/student/recording-demo', label: 'Practice recording', end: false },
    ].map((item) => <li key={item.to}>
      <NavLink to={item.to} end={item.end}
        className={({ isActive }) => `block rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-sky-100 text-sky-800' : 'text-slate-600 hover:bg-slate-100'}`}>
        {item.label}
      </NavLink>
    </li>)}
  </ul>
}
