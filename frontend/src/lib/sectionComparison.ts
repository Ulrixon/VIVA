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
