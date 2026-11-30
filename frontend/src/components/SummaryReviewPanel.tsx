import { useEffect, useId, useRef, useState } from 'react'
import { ApiClientError } from '../lib/authenticatedApiClient'
import type { SummaryApi, SummaryReview } from '../lib/summaryReview'
import './SummaryReviewPanel.css'

export default function SummaryReviewPanel({ submissionId, api }: { submissionId: string; api: SummaryApi }) {
  const id = useId()
  const [value,setValue] = useState<SummaryReview | null>(null)
  const [text,setText] = useState('')
  const [busy,setBusy] = useState(false)
  const [reading,setReading] = useState(true)
  const [error,setError] = useState('')
  const [denied,setDenied] = useState(false)
  const [retry,setRetry] = useState(0)
  const pending = useRef(false)
  useEffect(() => {
    const abort = new AbortController()
    api.read(submissionId,abort.signal).then(v => {
      if (!abort.signal.aborted) { setValue(v); setText(v.draft?.text ?? ''); setError(''); setReading(false) }
    },e => {
      if (!abort.signal.aborted) {
        setReading(false)
        if (e instanceof ApiClientError && (e.status === 401 || e.status === 403)) { setDenied(true); setValue(null); setText('') }
        else setError('The summary could not be loaded.')
      }
    })
    return () => abort.abort()
  }, [submissionId,api,retry])
  async function decide(action: 'accept'|'discard') {
    if (pending.current || reading || !value?.draft) return
    pending.current=true; setBusy(true); setError('')
    try {
      const confirmed=await api.decide(value,action,text)
      setValue(confirmed); setText('')
    } catch (e) {
      if (e instanceof ApiClientError && [401,403].includes(e.status)) { setDenied(true); setValue(null); setText('') }
      else setError('The decision could not be confirmed. Your edited draft is still here. Retry or reload the saved review.')
    } finally { pending.current=false; setBusy(false) }
  }
  if (denied) return null
  return <section className="summary-review" aria-labelledby={id}><h2 id={id}>Submission comment</h2>
    {value && <><h3>Saved comment</h3><p className="summary-review__saved">{value.savedComment ?? 'No saved comment.'}</p></>}
    {error && <div role="alert"><p>{error}</p><button disabled={busy || reading} onClick={()=>{ setReading(true); setRetry(r=>r+1) }}>Reload saved review</button></div>}
    {!value && !error && <p role="status">Loading summary…</p>}
    {value?.draft && <><label htmlFor={id+'-text'}>Draft summary</label>
      <p id={id+'-hint'}>Review and edit before accepting. Only the saved comment is included in the comments CSV.</p>
      <textarea id={id+'-text'} aria-describedby={id+'-hint'} rows={4} maxLength={4000} disabled={busy || reading}
        value={text} onChange={e=>setText(e.target.value)} />
      <div className="summary-review__actions"><button className="summary-review__accept" disabled={busy || reading || !text.trim()} onClick={()=>void decide('accept')}>
        {busy?'Saving…':'Accept as submission comment'}</button>
        <button disabled={busy || reading} onClick={()=>void decide('discard')}>Discard draft</button></div></>}
    {value && !value.draft && <p role="status">{value.decision ?? (value.locked?'Grades are approved.':'No draft summary has been generated.')}</p>}
  </section>
}
