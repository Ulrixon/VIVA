import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { isSubmissionId } from './submissionPlaybackApi'

export interface GraderPair { submissionId: string; student: string; a: string; b: string; gap: string }
export interface GraderEvidence { startMs: number; endMs?: number; text: string; segmentId?: string }
interface Result { points: string; comment: string | null; evidence: GraderEvidence[] }
export interface ComparedGrader { id: string; name: string; scores: Map<string,Result>; general: GraderEvidence[] }
export interface DisagreementReview { pairs: GraderPair[]; criteria: { id:string; name:string; max:string }[]; graders: ComparedGrader[] }
export type DisagreementsReader = (examId:string, submissionId?:string, signal?:AbortSignal)=>Promise<DisagreementReview>

function invalid(): never { throw Error('The completed grading results could not be verified.') }
function row(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string,unknown>
}
function list(value:unknown) { if(!Array.isArray(value)) return invalid(); return value.map(row) }
function id(value:unknown) { if(!isSubmissionId(value)) return invalid(); return value }
function label(value:unknown) { if(typeof value!=='string' || !value.trim()) return invalid(); return value }
function uid(value:unknown) { const s=label(value); if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(s)) return invalid(); return s }
function points(value:unknown) { const s=label(value); if(!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return invalid(); return s }
function ms(value:unknown) { if(typeof value!=='number' || !Number.isSafeInteger(value) || value<0) return invalid(); return value }
function optionalText(value:unknown) { if(value === null || typeof value === 'string') return value; return invalid() }

export function parseDisagreements(value:unknown, examId:string, submissionId?:string):DisagreementReview {
  const raw=row(value)
  if(raw.exam_id!==examId) return invalid()
  const pairs=list(raw.pairs).map(p=>({submissionId:id(p.submission_id),student:label(p.student),a:uid(p.grader_a),b:uid(p.grader_b),gap:points(p.gap)}))
  if(pairs.some(p=>p.a===p.b)) return invalid()
  // The API ranks exact decimal totals. A stable numeric sort also preserves its tiebreak order.
  pairs.sort((a,b)=>Number(b.gap)-Number(a.gap))
  if(!submissionId) {
    if(raw.detail!==null || list(raw.citations).length) return invalid()
    return {pairs,criteria:[],graders:[]}
  }
  const detail=row(raw.detail)
  if(!pairs.some(p=>p.submissionId===submissionId) || detail.exam_id!==examId || detail.submission_id!==submissionId ||
      detail.complete!==true || detail.double_graded!==true) return invalid()
  const criteria=list(detail.criteria).map(c=>({id:id(c.id),name:label(c.name),max:points(c.max_points)}))
  const citations=list(raw.citations).map(c=>({suggestion:id(c.suggestion_id),criterion:id(c.criterion_id),
    segmentId:id(c.segment_id),startMs:ms(c.start_ms),text:label(c.text)}))
  const graders=list(detail.graders).map(g=>{
    if(g.hidden!==false || g.finished!==true) return invalid()
    const intervals=list(g.intervals).map(i=>{
      const startMs=ms(i.start_ms),endMs=ms(i.end_ms)
      if(endMs<=startMs) return invalid()
      return {criterion:i.criterion_id===null?null:id(i.criterion_id),startMs,endMs,text:optionalText(i.note)??'Marked interval'}
    })
    const scores=new Map<string,Result>()
    for(const s of list(g.scores)){
      const cid=id(s.criterion_id), score=points(s.points), criterion=criteria.find(c=>c.id===cid)
      if(!criterion || scores.has(cid) || Number(score)>Number(criterion.max)) return invalid()
      const suggestion=s.ai_suggestion_id===null?null:id(s.ai_suggestion_id)
      scores.set(cid,{points:score,comment:optionalText(s.comment),evidence:[...intervals.filter(i=>i.criterion===cid),
        ...citations.filter(c=>c.criterion===cid && c.suggestion===suggestion)]})
    }
    if(scores.size!==criteria.length) return invalid()
    return {id:uid(g.grader_id),name:label(g.full_name??g.email),scores,general:intervals.filter(i=>i.criterion===null)}
  })
  const names=new Set(graders.map(g=>g.id))
  if(graders.length!==names.size || pairs.filter(p=>p.submissionId===submissionId).some(p=>!names.has(p.a)||!names.has(p.b))) return invalid()
  return {pairs,criteria,graders}
}
export function disagreementReader(client: Pick<AuthenticatedApiClient,'get'>):DisagreementsReader {
  return async(examId,submissionId,signal)=>parseDisagreements(await client.get('/GradingDisagreements',signal,
    submissionId?{exam_id:examId,submission_id:submissionId}:{exam_id:examId}),examId,submissionId)
}
