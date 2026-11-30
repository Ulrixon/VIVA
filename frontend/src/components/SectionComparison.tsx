import { useState } from 'react'
import './SectionComparison.css'

import { comparisonRows } from '../lib/sectionComparison'
import type { ChairCourse } from '../lib/sectionComparison'

export default function SectionComparison({ course }: { course: ChairCourse }) {
  if (new Set(course.sections.map(s => s.id)).size !== course.sections.length || course.sections.length < 2) return null
  return <Comparison key={JSON.stringify([course.courseKey, course.term])} course={course} />
}
function Comparison({ course }: { course: ChairCourse }) {
  const [ids, setIds] = useState(() => [course.sections[0].id, course.sections[1].id])
  const left = course.sections.find(s => s.id === ids[0]) ?? course.sections[0]
  const right = course.sections.find(s => s.id === ids[1] && s.id !== left.id) ?? course.sections.find(s => s.id !== left.id)!
  function choose(side: number, id: string) {
    if (id === (side === 0 ? right.id : left.id)) setIds([right.id, left.id])
    else setIds(side === 0 ? [id, right.id] : [left.id, id])
  }
  let rows
  try { rows = comparisonRows(left, right) }
  catch { return <p role="alert">These section averages could not be verified.</p> }
  return <section className="section-comparison" aria-label="Section comparison">
    <h2>Compare sections</h2><p>{course.title} · {course.term}</p>
    <div className="section-comparison__controls">{[left, right].map((section, index) =>
      <label key={index}>{index === 0 ? 'First section' : 'Second section'}
        <select value={section.id} onChange={e => choose(index, e.target.value)}>
          {course.sections.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select></label>)}</div>
    <table><caption>Average points per criterion</caption><thead><tr><th scope="col">Rubric criterion</th>
      <th scope="col">{left.label}</th><th scope="col">{right.label}</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.key}><th scope="row">{row.name}</th>
        <td>{row.left ?? 'No data'}</td><td>{row.right ?? 'No data'}</td></tr>)}</tbody></table>
    {!rows.length && <p>No criterion averages are available for these sections.</p>}
  </section>
}
