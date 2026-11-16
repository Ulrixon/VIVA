import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createHostedSubmissionUploadApi } from '../lib/submissionApi'
import type { SubmissionUploadApi } from '../lib/submissionUpload'
import { createStudentExamsApi } from '../lib/studentExamsApi'
import { createPracticeStudentRecordingApi, createStudentRecordingApi, isValidStudentRecordingExamId } from '../lib/studentRecordingApi'
import { supabase } from '../lib/supabase'
import StudentExamsPage from './StudentExamsPage'
import StudentExamRecordingPage from './StudentExamRecordingPage'

export default function StudentHome({ studentId, recordingExamId }: { studentId: string; recordingExamId?: string }) {
  const params = useParams<{ examId: string }>()
  const navigate = useNavigate()
  const examId = recordingExamId ?? params.examId
  const practiceRoute = recordingExamId === 'practice'
  const apis = useMemo(() => {
    try {
      const client = createAuthenticatedApiClient(import.meta.env.VITE_API_BASE_URL ?? '', async () => {
        const { data, error } = await supabase.auth.getSession()
        if (error || data.session?.user.id !== studentId) return null
        return data.session.access_token
      })
      const exams = createStudentExamsApi(client)
      let uploads: SubmissionUploadApi | null = null
      // A misconfigured host list falls back to the demo uploader, which says so on screen.
      try { uploads = createHostedSubmissionUploadApi(client, import.meta.env.VITE_R2_UPLOAD_HOSTS) } catch { uploads = null }
      const content = (examId: string, signal?: AbortSignal) => client.get('/StudentExam', signal, { exam_id: examId })
      return { exams, recording: createStudentRecordingApi(studentId, exams, { content }), uploads }
    } catch { return null }
  }, [studentId])
  const practiceApi = useMemo(() => {
    try { return createPracticeStudentRecordingApi(studentId) } catch { return null }
  }, [studentId])
  if (examId !== undefined) return <StudentExamRecordingPage key={studentId + ':' + (practiceRoute ? 'practice:' : 'exam:') + examId}
    studentId={studentId} examId={examId} api={practiceRoute ? practiceApi : apis?.recording ?? null}
    uploadApi={practiceRoute ? null : apis?.uploads ?? null} />
  return <StudentExamsPage studentId={studentId} api={apis?.exams ?? null} onRecordExam={(selectedId) => {
    if (isValidStudentRecordingExamId(selectedId)) navigate('/student/exams/' + selectedId + '/record')
  }} />
}
