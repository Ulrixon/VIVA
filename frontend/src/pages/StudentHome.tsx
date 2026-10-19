import { useMemo } from 'react'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createStudentExamsApi } from '../lib/studentExamsApi'
import { supabase } from '../lib/supabase'
import StudentExamsPage from './StudentExamsPage'

export default function StudentHome({ studentId }: { studentId: string }) {
  const api = useMemo(() => {
    try {
      const client = createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== studentId) return null
        return data.session.access_token
      })
      return createStudentExamsApi(client)
    } catch { return null }
  }, [studentId])
  return <StudentExamsPage studentId={studentId} api={api} />
}
