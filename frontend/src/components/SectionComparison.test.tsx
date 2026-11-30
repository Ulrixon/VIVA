import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import SectionComparison from './SectionComparison'
import { comparisonRows } from '../lib/sectionComparison'
const a = { id:'1', label:'Section A', criteria:[{ criterionKey:'logic',name:'Reasoning',average:0 }] }
const b = { id:'2', label:'Section B', criteria:[{ criterionKey:'different',name:'Reasoning',average:3 },{ criterionKey:'logic',name:'Logic',average:2.5 }] }
const course = { courseKey:'BIO',term:'Fall',title:'Physiology',sections:[a,b] }
describe('chair comparison', () => {
  it('matches by stable key even across renamed criteria and retains real zero and missing values', () => {
    expect(comparisonRows(a,b)).toEqual([{key:'logic',name:'Reasoning',left:0,right:2.5},{key:'different',name:'Reasoning',left:null,right:3}])
    const html = renderToStaticMarkup(<SectionComparison course={course} />)
    expect(html).toContain('>0</td>'); expect(html).toContain('No data')
  })
  it('omits controls for zero, one, or duplicate sections', () => {
    for(const sections of [[],[a],[a,a]]) expect(renderToStaticMarkup(<SectionComparison course={{...course, sections}} />)).toBe('')
  })
  it('fails closed on duplicates and invalid numbers', () => {
    expect(() => comparisonRows({...a, criteria:[...a.criteria,...a.criteria]},b)).toThrow()
    expect(() => comparisonRows(a,{...b, criteria:[{...a.criteria[0],average:NaN}]})).toThrow()
  })
})
