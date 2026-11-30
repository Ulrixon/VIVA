import { useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AppShell from '../components/AppShell'
import DisagreementsPanel from '../components/DisagreementsPanel'
import { parseDisagreements } from '../lib/disagreements'
import type { DisagreementsReader } from '../lib/disagreements'
import type { SubmissionPlaybackLoader } from '../lib/submissionPlaybackApi'
import ReviewRecording from './ReviewRecording'
import '../index.css'

const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002'
const pairs=[{submission_id:'21',student:'Demo learner A',grader_a:a,grader_b:b,gap:'3'},{submission_id:'22',student:'Demo learner B',grader_a:a,grader_b:b,gap:'1'}]
const read:DisagreementsReader=async(exam,sub)=>{
  const list=exam==='5'?pairs:[]
  const grader=(id:string)=>({grader_id:id,full_name:id===a?'Morgan Lee':'Jordan Vale',finished:true,hidden:false,
    scores:[{criterion_id:'1',points:id===a?'4':sub==='21'?'1':'3',comment:id===a?'Connects the observation to the mechanism.':'The supporting example needs more explanation.',
      ai_suggestion_id:id===a?'51':'52'}],intervals:[{criterion_id:'1',start_ms:id===a?1000:3000,end_ms:id===a?2200:4500,note:'Review the reasoning here.'}]})
  return parseDisagreements({exam_id:exam,pairs:list,
    detail:sub?{exam_id:exam,submission_id:sub,double_graded:true,complete:true,criteria:[{id:'1',name:'Clinical reasoning',max_points:'5'}],graders:[grader(a),grader(b)]}:null,
    citations:sub?[{suggestion_id:'51',criterion_id:'1',segment_id:'71',start_ms:0,text:'My first observation was a change in pressure.'},
      {suggestion_id:'52',criterion_id:'1',segment_id:'72',start_ms:2000,text:'I compared this result with the second measurement.'}]:[]},exam,sub)
}
export default function Preview({ recordingUrl }: { recordingUrl: string }) {
  const [exam, setExam] = useState('5')
  const playback = useCallback<SubmissionPlaybackLoader>(async id => ({
    submissionId: id, examId: '5', studentName: 'Demo learner', status: 'graded', durationMs: null,
    video: { url: recordingUrl, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), mimeType: 'video/mp4' },
  }), [recordingUrl])
  return <AppShell account="Instructor · Development preview"><div className="mx-auto max-w-5xl"><h1 className="text-3xl font-bold">Exam submissions</h1>
    <label>Exam <select value={exam} onChange={e=>setExam(e.target.value)}><option value="5">Physiology oral exam</option><option value="6">Clinical practicum</option></select></label>
    <DisagreementsPanel examId={exam} read={read} playback={playback}/></div></AppShell>
}
createRoot(document.getElementById('root')!).render(
  <ReviewRecording>{url => <Preview recordingUrl={url} />}</ReviewRecording>,
)
