import { describe, expect, it } from 'vitest'
import { activeTranscriptSegment, normalizeTranscriptTimeline, transcriptFollowScrollTop } from './transcriptTimeline'

const row = (segmentId: string, startMs: number, endMs: number, segmentNo = Number(segmentId)) => ({
  segmentId, segmentNo, startMs, endMs, speaker: 'student', rawSpeaker: 'SPEAKER_00', text: `Synthetic words ${segmentId}`,
})

describe('normalized transcript timeline', () => {
  it('converts milliseconds once, sorts chronologically, preserves backend identity/role/text and never mutates input', () => {
    const input = Object.freeze([Object.freeze(row('12', 1500, 2750, 2)), Object.freeze({ ...row('11', 0, 1000, 1), speaker: 'examiner' })])
    const timeline = normalizeTranscriptTimeline(input)
    expect(timeline).toEqual([
      { segmentId: '11', segmentNo: 1, startSeconds: 0, endSeconds: 1, speaker: 'examiner', text: 'Synthetic words 11' },
      { segmentId: '12', segmentNo: 2, startSeconds: 1.5, endSeconds: 2.75, speaker: 'student', text: 'Synthetic words 12' },
    ])
    expect(input[0].segmentId).toBe('12')
    expect(Object.isFrozen(timeline)).toBe(true); expect(Object.isFrozen(timeline[0])).toBe(true)
    expect(timeline[0]).not.toHaveProperty('rawSpeaker'); expect(timeline[0]).not.toHaveProperty('startMs')
  })

  it('keeps unknown roles mapped by the backend without using raw speaker names to infer them', () => {
    expect(normalizeTranscriptTimeline([{ ...row('1', 0, 500), speaker: 'unknown', rawSpeaker: 'EXAMINER' }])[0].speaker).toBe('unknown')
  })

  it.each([undefined, null, {}, 'segments', 0])('handles a non-array injected value safely: %j', (input) => {
    expect(normalizeTranscriptTimeline(input)).toEqual([])
  })

  it.each([
    { startMs: -1 }, { startMs: NaN }, { startMs: Infinity }, { startMs: '100' }, { startMs: 0.5 },
    { endMs: 0 }, { endMs: -1 }, { endMs: 1000, startMs: 1000 }, { endMs: 999, startMs: 1000 },
    { endMs: Infinity }, { endMs: 2_147_483_648 }, { endMs: 1000.5 },
    { segmentId: '' }, { segmentId: ' bad ' }, { segmentId: '\u0000' }, { segmentNo: 0 }, { segmentNo: 1.5 },
    { speaker: 'SPEAKER_00' }, { speaker: null }, { text: null }, { text: '  ' },
  ])('omits unsafe rows without producing invalid seek targets: %j', (changes) => {
    expect(normalizeTranscriptTimeline([{ ...row('1', 0, 1000), ...changes }, row('2', 2000, 3000)])).toHaveLength(1)
    expect(normalizeTranscriptTimeline([{ ...row('1', 0, 1000), ...changes }, row('2', 2000, 3000)])[0].segmentId).toBe('2')
  })

  it('drops every copy of a duplicated ID even when one duplicate has invalid timing', () => {
    expect(normalizeTranscriptTimeline([row('1', 0, 1000), row('1', NaN, 2000), row('2', 2000, 3000)])).toEqual([
      expect.objectContaining({ segmentId: '2' }),
    ])
    expect(normalizeTranscriptTimeline([row('1', 0, 1000), row('1', 1000, 2000)])).toEqual([])
  })

  it('sorts equal starts by segment order then stable lexical ID independently of injected array order', () => {
    const input = [row('b', 1000, 3000, 2), row('z', 1000, 3000, 1), row('a', 1000, 3000, 2)]
    expect(normalizeTranscriptTimeline(input).map((segment) => segment.segmentId)).toEqual(['z', 'a', 'b'])
    expect(normalizeTranscriptTimeline([...input].reverse()).map((segment) => segment.segmentId)).toEqual(['z', 'a', 'b'])
  })
})

describe('current transcript interval', () => {
  const timeline = normalizeTranscriptTimeline([row('1', 0, 1000), row('2', 1000, 2000), row('3', 3500, 4000)])
  it.each([[0, '1'], [0.999, '1'], [1, '2'], [1.999, '2'], [2, null], [3.499, null], [3.5, '3'], [4, null], [999, null]])(
    'uses [start,end) boundaries and clears gaps at %s seconds', (time, id) => {
      expect(activeTranscriptSegment(timeline, time)?.segmentId ?? null).toBe(id)
    })
  it.each([null, undefined, NaN, Infinity, -Infinity, -1, '1', {}])('clears an absent/ended/invalid player time: %j', (time) => {
    expect(activeTranscriptSegment(timeline, time)).toBeNull()
  })
  it('uses the latest overlapping start and deterministic same-start tie-break, then returns to an earlier still-active interval', () => {
    const overlaps = normalizeTranscriptTimeline([row('long', 0, 10000, 1), row('b', 2000, 4000, 3), row('a', 2000, 4000, 2), row('latest', 3000, 3500, 4)])
    expect(activeTranscriptSegment(overlaps, 2.5)?.segmentId).toBe('a')
    expect(activeTranscriptSegment([...overlaps].reverse(), 2.5)?.segmentId).toBe('a')
    expect(activeTranscriptSegment(overlaps, 3.2)?.segmentId).toBe('latest')
    expect(activeTranscriptSegment(overlaps, 3.5)?.segmentId).toBe('a')
    expect(activeTranscriptSegment(overlaps, 4)?.segmentId).toBe('long')
    expect(activeTranscriptSegment(overlaps, 10)).toBeNull()
  })
  it('has a stable lexical tie-break when start and segment number both match', () => {
    const matches = normalizeTranscriptTimeline([row('b', 0, 1000, 1), row('a', 0, 1000, 1)])
    expect(activeTranscriptSegment(matches, 0)?.segmentId).toBe('a')
  })
  it('supports millisecond precision and hour-long intervals without rounding before matching', () => {
    const matches = normalizeTranscriptTimeline([row('1', 3_600_123, 3_600_999)])
    expect(activeTranscriptSegment(matches, 3600.122)).toBeNull()
    expect(activeTranscriptSegment(matches, 3600.123)?.segmentId).toBe('1')
    expect(activeTranscriptSegment(matches, 3600.999)).toBeNull()
  })
})

describe('transcript-only follow geometry', () => {
  it('leaves a visible active row in place', () => {
    expect(transcriptFollowScrollTop({ scrollTop: 100, viewportHeight: 300, rowTop: 140, rowHeight: 50 })).toBeNull()
  })
  it('moves only enough to reveal a row below/above the transcript viewport', () => {
    expect(transcriptFollowScrollTop({ scrollTop: 100, viewportHeight: 300, rowTop: 380, rowHeight: 50 })).toBe(138)
    expect(transcriptFollowScrollTop({ scrollTop: 100, viewportHeight: 300, rowTop: 60, rowHeight: 50 })).toBe(52)
    expect(transcriptFollowScrollTop({ scrollTop: 100, viewportHeight: 300, rowTop: 0, rowHeight: 50 })).toBe(0)
  })
  it('aligns an unusually long segment to its start without trying to center it', () => {
    expect(transcriptFollowScrollTop({ scrollTop: 100, viewportHeight: 300, rowTop: 380, rowHeight: 500 })).toBe(372)
  })
  it.each([
    { scrollTop: NaN }, { scrollTop: -1 }, { viewportHeight: 0 }, { rowTop: -1 }, { rowHeight: 0 }, { inset: Infinity },
  ])('ignores invalid or hidden layout measurements: %j', (changes) => {
    expect(transcriptFollowScrollTop({ scrollTop: 0, viewportHeight: 300, rowTop: 400, rowHeight: 50, ...changes })).toBeNull()
  })
})
