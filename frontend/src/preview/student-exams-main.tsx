import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Route, Routes } from 'react-router'
import StudentExamsPreview from './StudentExamsPreview'
import StudentExamRecordingPage from '../pages/StudentExamRecordingPage'
import { createPracticeStudentRecordingApi } from '../lib/studentRecordingApi'
import '../index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Student exams preview root not found.')
// Use a dedicated synthetic identity for this opt-in preview's local drafts.
const practiceStudent = '00000000-0000-4000-8000-000000000084'
const practiceApi = createPracticeStudentRecordingApi(practiceStudent)
createRoot(root).render(<StrictMode><HashRouter><Routes>
  <Route path="/student/recording-demo" element={<main className="student-exams-practice-preview">
    <StudentExamRecordingPage studentId={practiceStudent} examId="practice" api={practiceApi} />
  </main>} />
  <Route path="*" element={<StudentExamsPreview />} />
</Routes></HashRouter></StrictMode>)
