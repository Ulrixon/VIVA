import { useState } from 'react'
import './SectionComparison.css'

/** Dashboard integration model. The dashboard must supply only chair-authorized sections of one course and term. */
export interface ChairCourse {
  courseKey: string
  term: string
  title: string
  sections: readonly {
    id: string
    label: string
    criteria: readonly { criterionKey: string; name: string; average: number | null }[]
  }[]
}
type Section = ChairCourse['sections'][number]

export function comparisonRows(left: Section, right: Section) {
  const criteria = new Map<string, { key: string; name: string; left: number | null; right: number | null }>()
  for (const [side, section] of [['left', left], ['right', right]] as const) {
    const seen = new Set<string>()
    for (const c of section.criteria) {
      if (!c.criterionKey || seen.has(c.criterionKey) ||
          (c.average !== null && (!Number.isFinite(c.average) || c.average < 0))) throw Error('Invalid section averages')
      seen.add(c.criterionKey)
      const row = criteria.get(c.criterionKey) ?? { key: c.criterionKey, name: c.name, left: null, right: null }
      row[side] = c.average
      criteria.set(c.criterionKey, row)
    }
  }
  return [...criteria.values()]
}

export default function SectionComparison({ course }: { course: ChairCourse }) {
  if (new Set(course.sections.map(s => s.id)).size !== course.sections.length || course.sections.length < 2) return null
  return <Comparison key={JSON.stringify([course.courseKey, course.term])} course={course} />
}
function Comparison({ course }: { course: ChairCourse }) {
  const [ids, setIds] = useState(() => [course.sections[0].id, course.sections[1].id])
  const left = course.sections.find(s => s.id === ids[0]) ?? course.sections[0]
  const right = course.sections.find(s => s.id === ids[1] && s.id !== left.id) ?? course.sections.find(s => s.id !== left.id)!
  let rows
  try { rows = comparisonRows(left, right) }
  catch { return <p role="alert">These section averages could not be verified.</p> }
  return <section className="section-comparison" aria-label="Section comparison">
    <h2>Compare sections</h2><p>{course.title} · {course.term}</p>
    <div className="section-comparison__controls">{[left, right].map((section, index) =>
      <label key={index}>{index === 0 ? 'First section' : 'Second section'}
        <select value={section.id} onChange={e => setIds(index === 0 ? [e.target.value, right.id] : [left.id, e.target.value])}>
          {course.sections.map(s => <option key={s.id} value={s.id} disabled={s.id === (index === 0 ? right.id : left.id)}>{s.label}</option>)}
        </select></label>)}</div>
    <table><caption>Average points per criterion</caption><thead><tr><th scope="col">Rubric criterion</th>
      <th scope="col">{left.label}</th><th scope="col">{right.label}</th></tr></thead><tbody>
      {rows.map(row => <tr key={row.key}><th scope="row">{row.name}</th>
        <td>{row.left ?? 'No data'}</td><td>{row.right ?? 'No data'}</td></tr>)}</tbody></table>
    {!rows.length && <p>No criterion averages are available for these sections.</p>}
  </section>
}
