import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router'
import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createStudentExamsApi } from '../lib/studentExamsApi'
import { createPracticeStudentRecordingApi, createStudentRecordingApi, isValidStudentRecordingExamId } from '../lib/studentRecordingApi'
import { createHostedSubmissionUploadApi } from '../lib/submissionApi'
import { createSubmissionWorkApi } from '../lib/submissionWorkApi'
import { supabase } from '../lib/supabase'
import StudentFeedbackPage from './StudentFeedbackPage'
import { createFeedbackReader } from '../lib/studentFeedback'
import StudentExamsPage from './StudentExamsPage'
import StudentExamRecordingPage from './StudentExamRecordingPage'

export default function StudentHome({ studentId, recordingExamId, feedback }: { studentId: string; recordingExamId?: string; feedback?: boolean }) {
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
      const account = import.meta.env.VITE_R2_ACCOUNT_ID ?? '9e218d6992d11d516d1047fae094426d'
      const configuredHosts = import.meta.env.VITE_R2_UPLOAD_HOSTS?.trim()
      let upload = null
      try { upload = createHostedSubmissionUploadApi(client, configuredHosts ||
        (/^[a-f0-9]{32}$/.test(account) ? account + '.r2.cloudflarestorage.com' : '')) } catch { /* Fail closed in the real recording page. */ }
      return { exams, feedback: createFeedbackReader(studentId, exams, client), recording: createStudentRecordingApi(studentId, client), upload, review: createSubmissionWorkApi(client) }
    } catch { return null }
  }, [studentId])
  const practiceApi = useMemo(() => {
    try { return createPracticeStudentRecordingApi(studentId) } catch { return null }
  }, [studentId])
  if (feedback && examId) return <StudentFeedbackPage studentId={studentId} examId={examId} read={apis?.feedback ?? null} />
  if (examId !== undefined) return <StudentExamRecordingPage key={studentId + ':' + (practiceRoute ? 'practice:' : 'exam:') + examId}
    studentId={studentId} examId={examId} api={practiceRoute ? practiceApi : apis?.recording ?? null} uploadApi={practiceRoute ? null : apis?.upload ?? null}
    reviewApi={practiceRoute ? null : apis?.review ?? null} />
  return <StudentExamsPage studentId={studentId} api={apis?.exams ?? null} onFeedback={id => navigate('/student/exams/' + id + '/feedback')} onRecordExam={(selectedId) => {
    if (isValidStudentRecordingExamId(selectedId)) navigate('/student/exams/' + selectedId + '/record')
  }} />
}
