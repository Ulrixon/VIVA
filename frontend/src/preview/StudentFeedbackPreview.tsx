import { createRoot } from 'react-dom/client'
import { useCallback, useState } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import AppShell from '../components/AppShell'
import StudentFeedbackPage from '../pages/StudentFeedbackPage'
import type { FeedbackReader } from '../lib/studentFeedback'
import ReviewRecording from './ReviewRecording'
import '../index.css'

export default function Preview({ recordingUrl }: { recordingUrl: string }) {
  const [exam, setExam] = useState('1')
  const read = useCallback<FeedbackReader>(async examId => {
    if (examId === '2') return { state: 'pending', title: 'Laboratory oral exam' }
    return {
      state: 'approved',
      title: 'Physiology oral exam',
      playback: {
        submissionId: '21', examId, status: 'approved', studentName: 'Demo student', durationMs: null,
        video: { url: recordingUrl, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), mimeType: 'video/mp4' },
      },
      criteria: [
        { id: '11', name: 'Clinical reasoning', score: '4', maxPoints: '5', comment: 'Your opening connects the observation to the diagnosis.', startMs: 0 },
        { id: '12', name: 'Use of evidence', score: '3', maxPoints: '4', comment: 'You explain how the results support your conclusion.', startMs: 2000 },
        { id: '13', name: 'Organization', score: '2', maxPoints: '3', comment: 'Group related ideas before moving to the next finding.', startMs: null },
      ],
    }
  }, [recordingUrl])
  return <MemoryRouter initialEntries={['/example']}><AppShell account="Student · Development preview"><label className="block mb-3">Example exam <select value={exam} onChange={e => setExam(e.target.value)}>
    <option value="1">Approved feedback</option><option value="2">Awaiting approval</option></select></label>
    <Routes><Route path="/example" element={<StudentFeedbackPage studentId="example" examId={exam} read={read}/>} />
      <Route path="/student" element={<section><h1 className="text-2xl font-bold">My Exams</h1><Link className="text-sky-700 underline" to="/example">Open example feedback</Link></section>}/></Routes></AppShell></MemoryRouter>
}
createRoot(document.getElementById('root')!).render(
  <ReviewRecording>{url => <Preview recordingUrl={url} />}</ReviewRecording>,
)
