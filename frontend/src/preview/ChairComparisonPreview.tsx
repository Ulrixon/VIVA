import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import AppShell from '../components/AppShell'
import SectionComparison from '../components/SectionComparison'
import '../index.css'

const group = (id: string, label: string, accuracy: number, reasoning: number | null) => ({ id, label, criteria: [
  { criterionKey: 'accuracy', name: 'Conceptual accuracy', average: accuracy },
  { criterionKey: 'reasoning', name: 'Clinical reasoning', average: reasoning }] })
const sections = [group('11','Section 001',3.5,0), group('12','Section 002',3,2.75), group('13','Section 003',2.5,null)]
export default function Preview() {
  const [single,setSingle] = useState(false)
  return <AppShell account="Department chair · Development preview"><div className="max-w-4xl mx-auto">
    <h1 className="text-3xl font-bold mb-3">Course results</h1>
    <label className="block mb-5">Course <select className="ml-2 rounded border p-2" value={single ? 'one' : 'three'} onChange={e => setSingle(e.target.value === 'one')}>
      <option value="three">BIO 325 · Human Physiology</option><option value="one">BIO 420 · Seminar</option></select></label>
    {single && <p>BIO 420 · Section 001</p>}
    <SectionComparison course={{ courseKey:single?'BIO420':'BIO325', term:'Fall 2026', title:single?'Seminar':'Human Physiology', sections:single?sections.slice(0,1):sections }} />
    </div></AppShell>
}
createRoot(document.getElementById('root')!).render(<Preview />)
