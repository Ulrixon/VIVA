import { createRoot } from 'react-dom/client'
import { useMemo,useRef,useState } from 'react'
import AppShell from '../components/AppShell'
import SummaryReviewPanel from '../components/SummaryReviewPanel'
import type { SummaryApi, SummaryReview } from '../lib/summaryReview'
import '../index.css'

export default function Preview() {
  const [id,setId]=useState('21')
  const failureToggle=useRef<HTMLInputElement>(null)
  const api=useMemo<SummaryApi>(() => {
    const key=(id:string)=>'viva-review-example-'+id
    const load=(id:string):SummaryReview=>JSON.parse(sessionStorage.getItem(key(id))??'null') ?? {
      submissionId:id, locked:false, decision:null, savedComment:id==='21'?'Clear explanation of the initial finding.':null,
      draft:{id:'1',text:'You connected the observation to the diagnosis. Explain how the final measurement supports that interpretation.'}}
    return {read:async id=>load(id), decide:async(current,action,text)=>{
      if(failureToggle.current?.checked) throw Error('Synthetic failure')
      const result:SummaryReview={...current,draft:null,decision:action==='discard'?'Discarded':text===current.draft?.text?'Accepted':'Accepted with edits',
        savedComment:action==='discard'?current.savedComment:text}
      sessionStorage.setItem(key(current.submissionId),JSON.stringify(result));return result
    }}
  },[])
  return <AppShell account="Instructor · Development preview"><div className="max-w-4xl mx-auto">
    <h1 className="text-3xl font-bold mb-3">Grading workspace</h1>
    <label>Submission <select value={id} onChange={e=>setId(e.target.value)}><option value="21">Response 21 · Prior comment</option><option value="22">Response 22 · Empty comment</option></select></label>
    <label className="ml-4"><input type="checkbox" ref={failureToggle}/> Simulate a save failure</label>
    <SummaryReviewPanel key={id} submissionId={id} api={api}/>
    </div></AppShell>
}
createRoot(document.getElementById('root')!).render(<Preview />)
