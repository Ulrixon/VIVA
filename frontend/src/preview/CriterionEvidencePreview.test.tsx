import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import CriterionEvidencePreview from './CriterionEvidencePreview'
import { evidencePreviewSnapshot, evidencePreviewTranscript } from './criterionEvidenceFixtures'

describe('criterion evidence development preview', () => {
  it('labels fixture-only integration and reuses the actual loading workspace without grading inputs', () => {
    const html = renderToStaticMarkup(<CriterionEvidencePreview />)
    expect(html).toContain('Development citation fixtures — production citation API is not connected.')
    expect(html).toContain('Criterion evidence navigation')
    expect(html).toContain('Checking submission access')
    expect(html).toContain('Next submission')
    expect(html).not.toContain('<input')
    expect(html).not.toContain('Save score')
  })
  it('provides multiple, none, single and unsupported cases using current submission IDs', () => {
    const transcript = evidencePreviewTranscript('21'), snapshot = evidencePreviewSnapshot('21')
    expect(transcript.segments).toHaveLength(20)
    expect(snapshot.criteria[0].citations.map((citation) => citation.segmentId)).toEqual(['913', '905', '905'])
    expect(snapshot.criteria[1].citations).toEqual([])
    expect(snapshot.criteria[2].citations[0]).toEqual({ segmentId: '910', validation: 'accepted' })
    expect(snapshot.criteria[3].suggestionStatus).toBe('unsupported')
    expect(transcript.segments.find((segment) => segment.segmentId === '905')?.startMs).toBe(4000)
  })
  it('changes refreshed mappings and isolates a second submission without borrowing the first transcript', () => {
    expect(evidencePreviewSnapshot('21', true).criteria[0].citations).toEqual([{ segmentId: '915', validation: 'accepted' }])
    const first = new Set(evidencePreviewTranscript('21').segments.map((segment) => segment.segmentId))
    const second = evidencePreviewTranscript('22')
    expect(second.segments.every((segment) => !first.has(segment.segmentId))).toBe(true)
    expect(evidencePreviewSnapshot('22').criteria[0].citations.map((citation) => citation.segmentId)).toEqual(['1913', '1905', '1905'])
  })
})
