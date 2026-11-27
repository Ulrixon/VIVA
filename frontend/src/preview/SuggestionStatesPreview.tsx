import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import AppShell from '../components/AppShell'
import GradingRubricPanel from '../components/GradingRubricPanel'
import type { SavedCriterion } from '../lib/examBuilder'
import '../index.css'
import '../components/GradingWorkspace.css'

const rubric: SavedCriterion[] = ['Clinical reasoning','Use of evidence','Organization'].map((name, i) => ({
  criterion_id:String(i+1), position:i+1, name, description:['Connect observations to a mechanism.','Support the conclusion with specific findings.','Structure the answer clearly.'][i],
  max_points:'4.00',levels:[{level_id:String(i+11),label:'Complete',points:'4.00',description:null}]
}))
const suggestions = {aiSuggestions:[{criterionId:'1',suggestionId:'81',suggestedPoints:'0.00',rationale:'The answer does not explain the mechanism behind the observation.',segmentIds:[]}],
  suggestionVerdicts:[{criterionId:'2',status:'unsupported' as const}]}
export default function Preview(){
  const [selected,setSelected] = useState<string>('1')
  return <AppShell account="Instructor · Development preview"><div className="max-w-3xl mx-auto">
    <h1 className="mb-4 text-3xl font-bold">Review rubric suggestions</h1>
    <GradingRubricPanel rubric={rubric} selectedCriterionId={selected} onSelect={setSelected} suggestions={suggestions}
      renderScore={criterion => <p className="text-sm font-semibold">{criterion.criterion_id === '2' ? 'Your saved score: 3 / 4' : 'No saved score'}</p>}/>
  </div></AppShell>
}
createRoot(document.getElementById('root')!).render(<Preview/>)
