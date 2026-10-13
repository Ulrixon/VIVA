import { Navigate, Outlet } from 'react-router'
import { homePathFor, type Role } from '../lib/roles'

type RequireRoleProps = {
  allow: Role
  role: Role
}

// Layout route guard: renders the nested route only for the allowed role and
// sends everyone else to their own home. This is UX only; the backend still
// checks the role on every API call.
export default function RequireRole({ allow, role }: RequireRoleProps) {
  if (role !== allow) {
    return <Navigate to={homePathFor(role)} replace />
  }
  return <Outlet />
}
