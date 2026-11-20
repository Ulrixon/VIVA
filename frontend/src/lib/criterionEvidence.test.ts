import { describe, expect, it } from 'vitest'
import { resolveCriterionEvidence } from './criterionEvidence'
import type { EvidenceCitation, SubmissionCriterionEvidence } from './criterionEvidence'

const segment = (segmentId: string, startMs: number, endMs: number, segmentNo = Number(segmentId)) => ({
  segmentId, segmentNo, startMs, endMs, speaker: 'student', rawSpeaker: 'SPEAKER_00', text: 'Synthetic transcript words.',
})
const segments = [segment('901', 0, 2000, 1), segment('902', 6500, 10000, 2), segment('903', 12_000, 15_000, 3)]
const accepted = (segmentId: string): EvidenceCitation => ({ segmentId, validation: 'accepted' })
const snapshot = (citations: readonly EvidenceCitation[] = [accepted('902')]): SubmissionCriterionEvidence => ({
  submissionId: '21', criteria: [{ criterionId: '31', suggestionStatus: 'supported', citations }],
})
const resolve = (value: unknown = snapshot(), transcript: unknown = segments, criterionId: string | null = '31') =>
  resolveCriterionEvidence(value, '21', criterionId, transcript)

describe('criterion evidence normalized frontend boundary', () => {
  it('resolves one accepted backend ID and normalizes milliseconds to player seconds once', () => {
    expect(resolve()).toEqual({ status: 'cited', segmentIds: ['902'], firstSegmentId: '902', firstStartSeconds: 6.5, ignoredCount: 0 })
  })

  it('highlights every accepted segment and chooses the chronological first, not citation or array order', () => {
    const result = resolve(snapshot([accepted('903'), accepted('902'), accepted('901')]), [...segments].reverse())
    expect(result.segmentIds).toEqual(['901', '902', '903'])
    expect(result.firstSegmentId).toBe('901'); expect(result.firstStartSeconds).toBe(0)
  })

  it('breaks equal-start ties by the existing transcript timeline order', () => {
    const rows = [segment('903', 2000, 4000, 2), segment('902', 2000, 3000, 1), segment('901', 2000, 3000, 2)]
    expect(resolve(snapshot([accepted('903'), accepted('901'), accepted('902')]), rows).segmentIds).toEqual(['902', '901', '903'])
  })

  it('deduplicates accepted IDs without duplicate highlights or navigations', () => {
    expect(resolve(snapshot([accepted('902'), accepted('902'), accepted('903')]))).toEqual({
      status: 'cited', segmentIds: ['902', '903'], firstSegmentId: '902', firstStartSeconds: 6.5, ignoredCount: 0,
    })
  })

  it('returns a clear empty resolution for an explicitly validated criterion without citations', () => {
    expect(resolve(snapshot([]))).toEqual({ status: 'none', segmentIds: [], firstSegmentId: null, firstStartSeconds: null, ignoredCount: 0 })
  })

  it.each(['unsupported', 'failed', 'pending'] as const)('never navigates a %s suggestion even if it contains accepted references', (suggestionStatus) => {
    expect(resolve({ ...snapshot(), criteria: [{ ...snapshot().criteria[0], suggestionStatus }] })).toEqual({
      status: suggestionStatus, segmentIds: [], firstSegmentId: null, firstStartSeconds: null, ignoredCount: 0,
    })
  })

  it.each(['rejected', 'pending', 'unknown', undefined, null])('a %s duplicate verdict overrides an accepted reference in either order', (validation) => {
    const conflicting = { segmentId: '902', validation }
    for (const citations of [[accepted('902'), conflicting], [conflicting, accepted('902')]]) {
      expect(resolve({ ...snapshot(), criteria: [{ ...snapshot().criteria[0], citations }] })).toEqual({
        status: 'none', segmentIds: [], firstSegmentId: null, firstStartSeconds: null, ignoredCount: 1,
      })
    }
  })

  it('omits rejected, unvalidated and missing references while retaining other valid evidence', () => {
    const citations = [accepted('902'), { segmentId: '901', validation: 'rejected' }, { segmentId: '903', validation: 'pending' }, accepted('999')]
    const result = resolve({ ...snapshot(), criteria: [{ ...snapshot().criteria[0], citations }] })
    expect(result.segmentIds).toEqual(['902']); expect(result.firstStartSeconds).toBe(6.5); expect(result.ignoredCount).toBe(3)
  })

  it.each([null, 7, '902', {}, { segmentId: 902, validation: 'accepted' },
    { segmentId: '0', validation: 'accepted' }, { segmentId: ' 902', validation: 'accepted' },
    { segmentId: '9223372036854775808', validation: 'accepted' }, { segmentId: 'other:902', validation: 'accepted' }])(
    'handles malformed citation entries without a crash or seek: %j', (bad) => {
      const result = resolve({ ...snapshot(), criteria: [{ ...snapshot().criteria[0], citations: [bad] }] })
      expect(result.status).toBe('none'); expect(result.firstStartSeconds).toBeNull(); expect(result.ignoredCount).toBe(1)
    },
  )

  it('never substitutes a nearby text match for a nonexistent citation ID', () => {
    const result = resolve(snapshot([accepted('999')]), [{ ...segments[0], text: 'The citation words match exactly.' }])
    expect(result.status).toBe('none'); expect(result.segmentIds).toEqual([])
  })

  it('rejects a snapshot belonging to another submission even if its segment IDs happen to match', () => {
    expect(resolve({ ...snapshot(), submissionId: '22' }).status).toBe('invalid')
    expect(resolveCriterionEvidence(snapshot(), '22', '31', segments).firstSegmentId).toBeNull()
  })

  it('clears prior evidence when switching to another criterion instead of accumulating IDs', () => {
    const value = { ...snapshot(), criteria: [...snapshot().criteria, { criterionId: '32', suggestionStatus: 'supported', citations: [accepted('903')] },
      { criterionId: '33', suggestionStatus: 'supported', citations: [] }] }
    expect(resolve(value).segmentIds).toEqual(['902'])
    expect(resolve(value, segments, '32').segmentIds).toEqual(['903'])
    expect(resolve(value, segments, '33').segmentIds).toEqual([])
  })

  it('refreshes the current mapping without mutating the previous snapshot or implying a seek side effect', () => {
    const before = Object.freeze({ submissionId: '21', criteria: Object.freeze([Object.freeze({ criterionId: '31', suggestionStatus: 'supported', citations: Object.freeze([accepted('902')]) })]) })
    expect(resolve(before).segmentIds).toEqual(['902'])
    expect(resolve(snapshot([accepted('903')])).segmentIds).toEqual(['903'])
    expect(before.criteria[0].citations).toEqual([accepted('902')])
  })

  it('does not claim a missing criterion or not-yet-loaded source has zero citations', () => {
    expect(resolveCriterionEvidence(undefined, '21', '31', segments).status).toBe('unavailable')
    expect(resolve(null).status).toBe('unavailable')
    expect(resolve(snapshot(), segments, null).status).toBe('unavailable')
    expect(resolve(snapshot(), segments, '32').status).toBe('unavailable')
  })

  it('rejects duplicate rows for a criterion rather than silently choosing one suggestion', () => {
    expect(resolve({ ...snapshot(), criteria: [...snapshot().criteria, ...snapshot().criteria] }).status).toBe('invalid')
  })

  it.each([{}, [], 'citations', { ...snapshot(), criteria: {} },
    { ...snapshot(), criteria: [{ ...snapshot().criteria[0], citations: null }] },
    { ...snapshot(), criteria: [{ ...snapshot().criteria[0], suggestionStatus: 'accepted' }] }])('fails closed on invalid source structure: %j', (value) => {
    expect(resolve(value).status).toBe('invalid')
    expect(resolve(value).firstStartSeconds).toBeNull()
  })

  it('ignores unrelated malformed criterion rows without choosing their citations', () => {
    expect(resolve({ ...snapshot(), criteria: [null, {}, ...snapshot().criteria] }).segmentIds).toEqual(['902'])
  })

  it.each(['0', '01', ' 21', '21\n', '9223372036854775808'])('rejects an invalid requested submission ID: %s', (id) => {
    expect(resolveCriterionEvidence(snapshot(), id, '31', segments).status).toBe('invalid')
  })

  it.each(['0', '03', '31\n', '9223372036854775808'])('rejects an invalid requested criterion ID: %s', (id) => {
    expect(resolveCriterionEvidence(snapshot(), '21', id, segments).status).toBe('invalid')
  })

  it.each([undefined, null, {}, 'segments'])('does not invent a seek while the transcript is unavailable: %j', (rows) => {
    expect(resolveCriterionEvidence(snapshot(), '21', '31', rows).status).toBe('unavailable')
  })

  it('does not use ambiguous duplicate transcript IDs, including an invalid duplicate', () => {
    const rows = [...segments, { ...segments[1], startMs: NaN }]
    expect(resolve(snapshot(), rows)).toEqual({ status: 'none', segmentIds: [], firstSegmentId: null, firstStartSeconds: null, ignoredCount: 1 })
  })

  it.each([{ startMs: -1 }, { startMs: NaN }, { startMs: Infinity }, { startMs: '6500' },
    { endMs: 6500 }, { endMs: 2_147_483_648 }, { segmentNo: 0 }, { text: '' }])('never navigates a cited segment with invalid transcript data: %j', (bad) => {
    expect(resolve(snapshot(), [{ ...segments[1], ...bad }]).status).toBe('none')
  })

  it('rejects oversized payloads before normalizing or searching unbounded arrays', () => {
    expect(resolve({ ...snapshot(), criteria: Array.from({ length: 1001 }, () => snapshot().criteria[0]) }).status).toBe('invalid')
    expect(resolve(snapshot(Array.from({ length: 10_001 }, () => accepted('902')))).status).toBe('invalid')
    expect(resolve(snapshot(), Array(100_001)).status).toBe('unavailable')
  })

  it('returns immutable projections so downstream highlights cannot modify navigation results', () => {
    const result = resolve()
    expect(Object.isFrozen(result)).toBe(true); expect(Object.isFrozen(result.segmentIds)).toBe(true)
    expect(Object.isFrozen(resolve(snapshot([])))).toBe(true)
  })
})
