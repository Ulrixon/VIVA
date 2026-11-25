import { expect,it } from 'vitest'
import { parseDisagreements } from './disagreements'
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002'
const pair={submission_id:'21',student:'Example',grader_a:a,grader_b:b,gap:'0'}
const body={exam_id:'5',pairs:[pair,{...pair,submission_id:'22',gap:'5'}],detail:null,citations:[]}
it('orders pairs by total gap and distinguishes zero',()=>{
  expect(parseDisagreements(body,'5').pairs.map(p=>p.gap)).toEqual(['5','0'])
})
it('rejects incomplete, hidden and cross-submission results before returning comments',()=>{
  const detail={complete:false,double_graded:true,exam_id:'5',submission_id:'21',criteria:[],graders:[]}
  for(const d of [detail,{...detail,complete:true,submission_id:'22'},{...detail,complete:true,graders:[{finished:true,hidden:true}]}])
    expect(()=>parseDisagreements({...body,detail:d},'5','21')).toThrow()
  expect(()=>parseDisagreements({...body,citations:[{text:'private'}]},'5')).toThrow()
})
