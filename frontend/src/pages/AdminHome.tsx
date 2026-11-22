import { useMemo } from 'react'
import { Navigate, useLocation } from 'react-router'
import AdminCoursesPanel from '../components/AdminCoursesPanel'
import AdminUsersPanel from '../components/AdminUsersPanel'
import { createAdministrationApi } from '../lib/administration'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { supabase } from '../lib/supabase'

/** Admin views: user management (/admin) and course co-instructors (/admin/courses). */
export default function AdminHome({ adminId }: { adminId: string }) {
  const pathname = useLocation().pathname.replace(/\/$/, '')
  const api = useMemo(() => {
    try {
      return createAdministrationApi(createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== adminId) return null
        return data.session.access_token
      }))
    } catch { return null }
  }, [adminId])

  if (pathname !== '/admin' && pathname !== '/admin/courses') return <Navigate to="/admin" replace />
  if (!api) return <p role="alert">The administration service is not configured. Ask the project maintainer to check the API connection.</p>
  return pathname === '/admin/courses' ? <AdminCoursesPanel api={api} /> : <AdminUsersPanel api={api} actorId={adminId} />
}
