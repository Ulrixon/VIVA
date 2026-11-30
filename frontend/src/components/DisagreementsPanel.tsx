import { useEffect,useRef,useState } from 'react'
import type { DisagreementsReader,DisagreementReview,GraderPair,GraderEvidence } from '../lib/disagreements'
import type { SubmissionPlaybackLoader } from '../lib/submissionPlaybackApi'
import { formatTranscriptTime } from '../lib/submissionTranscriptApi'
import SubmissionVideoPlayer from './SubmissionVideoPlayer'
import type { SubmissionVideoPlayerHandle } from './SubmissionVideoPlayer'
import './DisagreementsPanel.css'

function Marks({items,seek}:{items:GraderEvidence[];seek:(ms:number)=>void}) {
  return <ul>{items.map(e=><li key={JSON.stringify([e.segmentId,e.startMs,e.endMs,e.text])}>
    <button type="button" onClick={()=>seek(e.startMs)}>{e.segmentId?'Cited transcript':'Marked interval'} · {formatTranscriptTime(e.startMs)}
      {e.endMs!==undefined && ' – '+formatTranscriptTime(e.endMs)}</button><p>{e.text}</p></li>)}</ul>
}
export default function DisagreementsPanel({examId,read,playback}:{examId:string;read:DisagreementsReader;playback:SubmissionPlaybackLoader}) {
  const [open,setOpen]=useState(false)
  return <section className="disagreements"><h3><button aria-expanded={open} onClick={()=>setOpen(!open)}>Review grading disagreements</button></h3>
    {open && <Review key={examId} examId={examId} read={read} playback={playback}/>}</section>
}
function Review({examId,read,playback}:{examId:string;read:DisagreementsReader;playback:SubmissionPlaybackLoader}) {
  const [pair,setPair]=useState<GraderPair|null>(null)
  const [attempt,setAttempt]=useState(0)
  const [loaded,setLoaded]=useState<{key:string;result:DisagreementReview|null}|null>(null)
  const player=useRef<SubmissionVideoPlayerHandle>(null)
  const sub=pair?.submissionId, key=JSON.stringify([examId,sub,attempt])
  useEffect(()=>{
    const abort=new AbortController()
    read(examId,sub,abort.signal).then(result=>{if(!abort.signal.aborted)setLoaded({key,result})},
      ()=>{if(!abort.signal.aborted)setLoaded({key,result:null})})
    return ()=>abort.abort()
  },[examId,sub,key,read])
  const result=loaded?.key===key?loaded.result:undefined
  const seek=(time:number)=>player.current?.seekTo(time/1000)
  if(result===undefined) return <p role="status">Loading completed grading pairs…</p>
  if(result===null) return <div role="alert">Completed grading results are unavailable. <button onClick={()=>setAttempt(n=>n+1)}>Retry</button>
    {pair && <button onClick={()=>setPair(null)}>Back to completed pairs</button>}</div>
  if(!pair) return <><h4>Completed pairs</h4>
    {!result.pairs.length?<p>No completed double-graded submissions. Both assigned graders must save a score on every rubric criterion.
      Use Exam Builder to assign exam graders. The current application has no control for assigning a second grader to an individual submission.</p>
    :<><p>Largest difference between the graders’ total scores first.</p><ol>{result.pairs.map(p=>
      <li key={JSON.stringify([p.submissionId,p.a,p.b])}><button onClick={()=>setPair(p)}>{p.student} · Submission {p.submissionId} · {p.gap}-point gap</button></li>)}</ol></>}</>
  const graders=[pair.a,pair.b].map(id=>result.graders.find(g=>g.id===id))
  if(graders.some(g=>!g)) return <p role="alert">This grading pair is no longer available. <button onClick={()=>setPair(null)}>Back to completed pairs</button></p>
  return <><button onClick={()=>setPair(null)}>← Completed pairs</button><h4>{pair.student} · Submission {pair.submissionId}</h4>
    <p>Total score gap: {result.pairs.find(p=>p.submissionId===sub && p.a===pair.a && p.b===pair.b)?.gap} points</p>
    <SubmissionVideoPlayer ref={player} submissionId={pair.submissionId} loadPlayback={playback} title="Compare evidence in the recording" />
    {result.criteria.map(c=><section key={c.id} className="disagreements__criterion"><h5>{c.name} · {c.max} points possible</h5>
      <div className="disagreements__pair">{graders.map(grader=>{
        const g=grader!,score=g.scores.get(c.id)!
        return <div key={g.id}><h6>{g.name} <strong>{score.points} / {c.max}</strong></h6>
          <p>{score.comment??'No grader comment.'}</p><Marks items={score.evidence} seek={seek}/></div>
      })}</div></section>)}
    {graders.some(g=>g!.general.length>0) && <section><h5>Intervals without a criterion</h5><div className="disagreements__pair">
      {graders.map(g=><div key={g!.id}><h6>{g!.name}</h6><Marks items={g!.general} seek={seek}/></div>)}</div></section>}</>
}
